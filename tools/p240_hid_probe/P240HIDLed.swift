import Foundation
import IOKit.hid

let reportID: UInt32 = UInt32(CommandLine.arguments.dropFirst().first.flatMap(UInt32.init) ?? 6)
let value: Int = CommandLine.arguments.dropFirst().dropFirst().first.flatMap(Int.init) ?? 1

let manager = IOHIDManagerCreate(kCFAllocatorDefault, IOOptionBits(kIOHIDOptionsTypeNone))
IOHIDManagerSetDeviceMatching(manager, [
    kIOHIDVendorIDKey: 0x047F,
    kIOHIDProductIDKey: 0xAE04,
] as CFDictionary)

let open = IOHIDManagerOpen(manager, IOOptionBits(kIOHIDOptionsTypeNone))
guard open == kIOReturnSuccess else {
    fputs(String(format: "open failed 0x%08X\n", open), stderr)
    exit(1)
}

guard let set = IOHIDManagerCopyDevices(manager) as? Set<IOHIDDevice>, let device = set.first else {
    fputs("no P240 HID device\n", stderr)
    exit(1)
}

var target: IOHIDElement?
if let elems = IOHIDDeviceCopyMatchingElements(device, nil, IOOptionBits(kIOHIDOptionsTypeNone)) as? [IOHIDElement] {
    for el in elems {
        guard IOHIDElementGetType(el) == kIOHIDElementTypeOutput else { continue }
        guard IOHIDElementGetReportID(el) == reportID else { continue }
        let page = IOHIDElementGetUsagePage(el)
        let usage = IOHIDElementGetUsage(el)
        print(String(format: "output element page=0x%04X usage=0x%04X report=%u size=%u count=%u",
                     page, usage, reportID, IOHIDElementGetReportSize(el), IOHIDElementGetReportCount(el)))
        if target == nil { target = el }
    }
}

guard let target else {
    fputs("no output element for report \(reportID)\n", stderr)
    exit(1)
}

let hidValue = IOHIDValueCreateWithIntegerValue(kCFAllocatorDefault, target, mach_absolute_time(), value)
let setVal = IOHIDDeviceSetValue(device, target, hidValue)
print(String(format: "SetValue report=%u value=%d -> %@", reportID, value, setVal == kIOReturnSuccess ? "OK" : String(format: "err=0x%08X", setVal)))
if setVal != kIOReturnSuccess { exit(1) }
