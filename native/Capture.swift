import AppKit
import ScreenCaptureKit
import Vision
import ImageIO
import UniformTypeIdentifiers

struct Source: Codable, Equatable {
    let id: CGWindowID
    let pid: pid_t
    let bundle: String
    let app: String
    let title: String

    init?(_ window: SCWindow) {
        guard let owner = window.owningApplication, window.windowLayer == 0,
              window.isOnScreen, window.frame.width > 60, window.frame.height > 40,
              let title = window.title, !title.trimmingCharacters(in: .whitespaces).isEmpty else { return nil }
        self.id = window.windowID
        pid = owner.processID
        bundle = owner.bundleIdentifier
        app = owner.applicationName
        self.title = title
    }
}

struct Request: Decodable {
    let sources: [Source]
    let quality: Double
    let previous: [String: String]
}

func output<T: Encodable>(_ value: T) throws {
    FileHandle.standardOutput.write(try JSONEncoder().encode(value))
}

func windows() async throws -> [SCWindow] {
    try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true).windows
}

func foreground(_ source: Source) -> Bool {
    guard NSWorkspace.shared.frontmostApplication?.processIdentifier == source.pid,
          let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID)
            as? [[String: Any]] else { return false }
    let first = list.first { $0[kCGWindowLayer as String] as? Int == 0 }
    return first?[kCGWindowNumber as String] as? CGWindowID == source.id
}

// Compare small luminance maps before doing OCR or JPEG encoding.
func fingerprint(_ image: CGImage) -> Data {
    var bytes = [UInt8](repeating: 0, count: 128 * 72)
    bytes.withUnsafeMutableBytes { ptr in
        let context = CGContext(data: ptr.baseAddress, width: 128, height: 72, bitsPerComponent: 8,
                                bytesPerRow: 128, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: 0)!
        context.interpolationQuality = .high
        context.draw(image, in: CGRect(x: 0, y: 0, width: 128, height: 72))
    }
    return Data(bytes)
}

func process(_ image: CGImage, quality: Double, previous: String?) throws -> [String: String] {
    let hash = fingerprint(image)
    if let previous, let other = Data(base64Encoded: previous), other.count == hash.count,
       zip(hash, other).filter({ abs(Int($0) - Int($1)) > 7 }).count < 9 { return ["skip":"unchanged"] }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .fast
    request.usesLanguageCorrection = false
    request.preferBackgroundProcessing = true
    try VNImageRequestHandler(cgImage: image).perform([request])
    let text = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
    let data = NSMutableData()
    guard let dest = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { exit(4) }
    CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
    guard CGImageDestinationFinalize(dest) else { exit(4) }
    return ["image":data.base64EncodedString(), "text":text, "hash":hash.base64EncodedString()]
}

func snapshot(_ window: SCWindow) async throws -> CGImage {
    let filter = SCContentFilter(desktopIndependentWindow: window)
    let config = SCStreamConfiguration()
    let scale = min(CGFloat(filter.pointPixelScale), 1920 / max(window.frame.width, window.frame.height))
    config.width = Int(window.frame.width * scale)
    config.height = Int(window.frame.height * scale)
    config.showsCursor = false
    config.ignoreShadowsSingleWindow = true
    config.includeChildWindows = false
    return try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
}

@main struct Capture {
    @MainActor static func main() async {
        do {
            switch CommandLine.arguments.last {
            #if TEST_WINDOW
            case "window-test":
                guard #available(macOS 14.4, *) else { exit(6) }
                try await testOwnWindow()
            #endif
            case "selftest":
                let img = NSImage(size: NSSize(width: 960, height: 480))
                img.lockFocus()
                NSColor.white.setFill()
                NSRect(x: 0, y: 0, width: 960, height: 480).fill()
                ("ORCHARD REPORT 2026" as NSString).draw(at: NSPoint(x: 45,y: 240),
                    withAttributes: [.font: NSFont.systemFont(ofSize: 56), .foregroundColor: NSColor.black])
                img.unlockFocus()
                let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil)!
                let sample = try process(cg, quality: 0.7, previous: nil)
                guard sample["text"]!.contains("ORCHARD"),
                      try process(cg, quality: 0.7, previous: sample["hash"])["skip"] == "unchanged" else { exit(5) }
                try output(sample)
            case "list":
                guard CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess() else { exit(3) }
                try output(try await windows().compactMap(Source.init))
            case "capture":
                guard CGPreflightScreenCaptureAccess() else { exit(3) }
                let req = try JSONDecoder().decode(Request.self, from: FileHandle.standardInput.readDataToEndOfFile())
                guard let source = req.sources.first(where: foreground),
                      let window = try await windows().first(where: { Source($0) == source }),
                      foreground(source) else { try output(["skip":"focus"]); return }
                let image = try await snapshot(window)
                guard foreground(source), try await windows().contains(where: { Source($0) == source }) else {
                    try output(["skip":"focus"]); return
                }
                let key = String(source.id)
                var result = try process(image, quality: req.quality, previous: req.previous[key])
                result["id"] = key
                try output(result)
            default: exit(2)
            }
        } catch { exit(4) }
    }
}
