import AppKit
import ScreenCaptureKit

@available(macOS 14.4, *)
@MainActor func testOwnWindow() async throws {
    let app = NSApplication.shared
    app.setActivationPolicy(.regular)
    app.finishLaunching()
    let fixture = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 700, height: 260),
                           styleMask: [.titled], backing: .buffered, defer: false)
    fixture.title = "AI Rewind • Capturing only this test window"
    let label = NSTextField(labelWithString: "ORCHARD REPORT 2026")
    label.font = .systemFont(ofSize: 44)
    label.frame = NSRect(x: 60,y: 100,width: 600,height: 64)
    fixture.contentView!.addSubview(label)
    fixture.center()
    fixture.makeKeyAndOrderFront(nil)
    app.activate()
    try await Task.sleep(for: .seconds(1))
    let own = try await SCShareableContent.currentProcess
    guard let w = own.windows.first(where: { $0.windowID == CGWindowID(fixture.windowNumber)
        && $0.owningApplication?.processID == getpid() }) else { print("Window unavailable"); exit(6) }
    guard let source = Source(w), foreground(source) else { print("Own window not foreground"); exit(7) }
    let image = try await snapshot(w)
    let result = try process(image, quality: 0.72, previous: nil)
    guard result["text"]?.contains("ORCHARD") == true else { print("OCR failed"); exit(8) }
    fixture.title = "Different synthetic document"
    try await Task.sleep(for: .milliseconds(400))
    let changed = try await SCShareableContent.currentProcess
    guard !changed.windows.contains(where: {Source($0) == source}) else { exit(9) }
    print("PASS own window capture, text recognition and title mismatch")
}
