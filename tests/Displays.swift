import AppKit
import ScreenCaptureKit

// Exercise the same collection and OCR loop using generated pixels exclusively.
@MainActor func testDisplays() async throws {
    let pair = [Display(id: 101, width: 1920, height: 1080, main: true),
                Display(id: 909, width: 1080, height: 1920, main: false)]
    let first = fixture("ORCHARD REPORT 2026")
    let second = fixture("GARDEN PLAN 2025")
    let request = Request(sources: pair, quality: 0.72, previous: [:])
    var visits = [CGDirectDisplayID]()
    let frames = try await collect(request, current: { pair }) { source in
        visits.append(source.id)
        return source.main ? first : second
    }
    precondition(visits == [101,909])
    precondition(frames[0]["text"]!.contains("ORCHARD") && frames[1]["text"]!.contains("GARDEN"))
    precondition(frames[0]["id"] == "101" && frames[1]["id"] == "909")
    precondition(frames[0]["image"] != frames[1]["image"])
    let previous = ["101": frames[0]["hash"]!, "909": frames[1]["hash"]!]
    let next = Request(sources: pair, quality: 0.72, previous: previous)
    let changed = try await collect(next, current: { pair }) { _ in first }
    precondition(changed[0]["skip"] == "unchanged" && changed[1]["image"] != nil)
    var checks = 0
    do {
        _ = try await collect(next, current: {
            checks += 1
            return checks == 1 ? pair : [pair[0]]
        }) { _ in first }
        fatalError("changed displays accepted")
    } catch CaptureError.displaysChanged {}
    if #available(macOS 14.4, *) {
        // Read only the current-process inventory. Do not request permission or sample screens.
        let own = try await SCShareableContent.currentProcess
        for display in own.displays {
            let filter = displayFilter(display)
            precondition(filter.includeMenuBar)
        }
        print("ScreenCaptureKit display filters checked:",own.displays.count)
    }
    print("PASS two synthetic displays, OCR, independent deduplication and disconnection")
}
