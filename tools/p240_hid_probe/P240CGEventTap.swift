import Foundation
import CoreGraphics

let mask = CGEventMask(1 << CGEventType.systemDefined.rawValue)
let tap = CGEvent.tapCreate(
    tap: .cgSessionEventTap,
    place: .headInsertEventTap,
    options: .listenOnly,
    eventsOfInterest: mask,
    callback: { _, type, event, _ in
        if type == .systemDefined {
            let subtype = event.getIntegerValueField(.eventSourceUserData)
            let data1 = event.getIntegerValueField(.scrollWheelEventDeltaAxis1)
            print("\(ISO8601DateFormatter().string(from: Date())) SYSDEFINED subtype=\(event.getIntegerValueField(.mouseEventSubtype)) data1=\(event.getIntegerValueField(.keyboardEventKeycode))")
            let ns = NSEvent(cgEvent: event)
            if let ns {
                print("  NSEvent type=\(ns.type.rawValue) subtype=\(ns.subtype.rawValue) data1=\(ns.data1) data2=\(ns.data2)")
            }
        }
        return Unmanaged.passUnretained(event)
    },
    userInfo: nil
)

guard let tap else {
    fputs("CGEvent tap failed (likely missing Accessibility permission)\n", stderr)
    exit(2)
}
let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
CFRunLoopAddSource(CFRunLoopGetCurrent(), source, .commonModes)
CGEvent.tapEnable(tap: tap, enable: true)
print("CGEvent tap listening for systemDefined (volume HUD path). Ctrl-C to stop.")
CFRunLoopRun()
