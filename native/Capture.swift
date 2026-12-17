import AppKit
import ScreenCaptureKit
import Vision
import ImageIO
import UniformTypeIdentifiers

struct Display: Codable, Equatable {
    let id: CGDirectDisplayID
    let width: Int
    let height: Int
    let main: Bool
}

struct Request: Decodable {
    let sources: [Display]
    let quality: Double
    let previous: [String: String]
}

enum CaptureError: Error { case displaysChanged, unavailable }

func output<T: Encodable>(_ value: T) throws {
    FileHandle.standardOutput.write(try JSONEncoder().encode(value))
}

// Enumerating display geometry does not require access to any window or pixels.
func activeDisplays() throws -> [Display] {
    var count: UInt32 = 0
    guard CGGetActiveDisplayList(0, nil, &count) == .success, count > 0 else {
        throw CaptureError.unavailable
    }
    var ids = [CGDirectDisplayID](repeating: 0, count: Int(count))
    guard CGGetActiveDisplayList(count, &ids, &count) == .success, count == ids.count else {
        throw CaptureError.displaysChanged
    }
    return ids.filter { CGDisplayMirrorsDisplay($0) == kCGNullDirectDisplay }
        .map { id in
            let mode = CGDisplayCopyDisplayMode(id)
            return Display(id: id, width: mode?.pixelWidth ?? CGDisplayPixelsWide(id),
                           height: mode?.pixelHeight ?? CGDisplayPixelsHigh(id), main: id == CGMainDisplayID())
        }.sorted { a, b in a.main == b.main ? a.id < b.id : a.main }
}

func requireSameDisplays(_ expected: [Display], _ actual: [Display]) throws {
    guard !expected.isEmpty, expected == actual else { throw CaptureError.displaysChanged }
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

// Read the visible menu bar from the same pixels, without querying other apps.
func menuText(_ image: CGImage) -> String {
    let band = CGRect(x: 0, y: 0, width: min(image.width, 1200),
                      height: min(72, max(32, image.height / 30)))
    guard let strip = image.cropping(to: band) else { return "" }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false
    request.preferBackgroundProcessing = true
    do { try VNImageRequestHandler(cgImage: strip).perform([request]) }
    catch { return "" }
    return (request.results ?? []).filter { $0.boundingBox.midY > 0.4 }
        .sorted { $0.boundingBox.minX < $1.boundingBox.minX }
        .compactMap { $0.topCandidates(1).first?.string }.joined(separator: " ")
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
    let body = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
    let menu = menuText(image)
    let text = menu.isEmpty ? body : menu + "\n" + body
    let data = NSMutableData()
    guard let dest = CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil) else { exit(4) }
    CGImageDestinationAddImage(dest, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
    guard CGImageDestinationFinalize(dest) else { exit(4) }
    return ["image":data.base64EncodedString(), "text":text, "hash":hash.base64EncodedString()]
}

func displayFilter(_ display: SCDisplay) -> SCContentFilter {
    let filter = SCContentFilter(display: display, excludingWindows: [])
    filter.includeMenuBar = true
    return filter
}

func snapshot(_ display: SCDisplay) async throws -> CGImage {
    let filter = displayFilter(display)
    let config = SCStreamConfiguration()
    let frame = display.frame
    let scale = min(CGFloat(filter.pointPixelScale), 2560 / max(frame.width, frame.height))
    config.width = Int((frame.width * scale).rounded())
    config.height = Int((frame.height * scale).rounded())
    config.showsCursor = true
    config.capturesAudio = false
    return try await SCScreenshotManager.captureImage(contentFilter: filter, configuration: config)
}

// Collect each display before starting OCR, so slow OCR cannot skew the next display's timestamp.
func collect(_ req: Request, current: () throws -> [Display],
             grab: (Display) async throws -> CGImage) async throws -> [[String:String]] {
    try requireSameDisplays(req.sources, current())
    var images: [(String,CGImage)] = []
    for source in req.sources {
        images.append((String(source.id), try await grab(source)))
    }
    try requireSameDisplays(req.sources, current())
    let frames = try images.map { id, image in
        try autoreleasepool {
            var result = try process(image, quality: req.quality, previous: req.previous[id])
            result["id"] = id
            return result
        }
    }
    try requireSameDisplays(req.sources, current())
    return frames
}

func fixture(_ text: String) -> CGImage {
    let img = NSImage(size: NSSize(width: 960, height: 480))
    img.lockFocus()
    NSColor.white.setFill()
    NSRect(x: 0, y: 0, width: 960, height: 480).fill()
    (text as NSString).draw(at: NSPoint(x: 45,y: 240),
        withAttributes: [.font: NSFont.systemFont(ofSize: 56), .foregroundColor: NSColor.black])
    img.unlockFocus()
    return img.cgImage(forProposedRect: nil, context: nil, hints: nil)!
}

@main struct Capture {
    @MainActor static func main() async {
        do {
            switch CommandLine.arguments.last {
            #if TEST_DISPLAYS
            case "display-test":
                try await testDisplays()
            #endif
            case "selftest":
                let cg = fixture("ORCHARD REPORT 2026")
                let sample = try process(cg, quality: 0.7, previous: nil)
                guard sample["text"]!.contains("ORCHARD"),
                      try process(cg, quality: 0.7, previous: sample["hash"])["skip"] == "unchanged" else { exit(5) }
                try output(sample)
            case "list":
                try output(try activeDisplays())
            case "read-menu":
                let data = FileHandle.standardInput.readDataToEndOfFile()
                guard let source = CGImageSourceCreateWithData(data as CFData, nil),
                      let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { exit(4) }
                try output(menuText(image))
            case "authorize":
                guard CGPreflightScreenCaptureAccess() || CGRequestScreenCaptureAccess() else { exit(3) }
                try output(try activeDisplays())
            case "capture":
                guard CGPreflightScreenCaptureAccess() else { exit(3) }
                let req = try JSONDecoder().decode(Request.self, from: FileHandle.standardInput.readDataToEndOfFile())
                let available = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
                let frames = try await collect(req, current: activeDisplays) { source in
                    guard let display = available.displays.first(where: { $0.displayID == source.id }) else {
                        throw CaptureError.displaysChanged
                    }
                    return try await snapshot(display)
                }
                guard CGPreflightScreenCaptureAccess() else { exit(3) }
                try output(frames)
            default: exit(2)
            }
        } catch CaptureError.displaysChanged { exit(6) }
          catch { exit(4) }
    }
}
