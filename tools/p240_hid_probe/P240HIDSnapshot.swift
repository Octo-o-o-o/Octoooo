import Foundation
import IOKit.hid

func label(page: UInt32, usage: UInt32) -> String {
    switch (page, usage) {
    case (0x0B, 0x07): return "PROGRAMMABLE_BUTTON"
    case (0x0B, 0x20): return "HOOK_SWITCH"
    case (0x0B, 0x21): return "FLASH"
    case (0x0B, 0x24): return "REDIAL"
    case (0x0B, 0x2F): return "PHONE_MUTE"
    case (0x0B, 0xB0): return "PHONE_KEY_0"
    case (0x0B, 0xB1): return "PHONE_KEY_1"
    case (0x0B, 0xB2): return "PHONE_KEY_2"
    case (0x0B, 0xB3): return "PHONE_KEY_3"
    case (0x0B, 0xB4): return "PHONE_KEY_4"
    case (0x0B, 0xB5): return "PHONE_KEY_5"
    case (0x0B, 0xB6): return "PHONE_KEY_6"
    case (0x0B, 0xB7): return "PHONE_KEY_7"
    case (0x0B, 0xB8): return "PHONE_KEY_8"
    case (0x0B, 0xB9): return "PHONE_KEY_9"
    case (0x0B, 0xBA): return "PHONE_KEY_STAR"
    case (0x0B, 0xBB): return "PHONE_KEY_POUND"
    case (0x0C, 0xE9): return "VOLUME_INCREMENT"
    case (0x0C, 0xEA): return "VOLUME_DECREMENT"
    case (0x09, 0x01): return "BUTTON_1"
    default:
        if page >= 0xFF00 { return String(format: "VENDOR_%04X_%04X", page, usage) }
        return String(format: "PAGE_%04X_USAGE_%04X", page, usage)
    }
}

let manager = IOHIDManagerCreate(kCFAllocatorDefault, IOOptionBits(kIOHIDOptionsTypeNone))
let match: [[String: Any]] = [[kIOHIDVendorIDKey: 0x047F, kIOHIDProductIDKey: 0xAE04]]
IOHIDManagerSetDeviceMatchingMultiple(manager, match as CFArray)
let openStatus = IOHIDManagerOpen(manager, IOOptionBits(kIOHIDOptionsTypeNone))
print("open=\(openStatus == kIOReturnSuccess ? "OK" : String(format:"0x%08X", openStatus))")

guard let devices = IOHIDManagerCopyDevices(manager) as? Set<IOHIDDevice>, !devices.isEmpty else {
    print("NO_DEVICE")
    exit(1)
}

for device in devices {
    let product = IOHIDDeviceGetProperty(device, kIOHIDProductKey as CFString) as? String ?? "?"
    print("DEVICE \(product)")
    guard let elems = IOHIDDeviceCopyMatchingElements(device, nil, IOOptionBits(kIOHIDOptionsTypeNone)) as? [IOHIDElement] else { continue }
    var rows: [(String, String)] = []
    for el in elems {
        let type = IOHIDElementGetType(el)
        let isInput = type == kIOHIDElementTypeInput_Misc
            || type == kIOHIDElementTypeInput_Button
            || type == kIOHIDElementTypeInput_Axis
            || type == kIOHIDElementTypeInput_ScanCodes
        guard isInput else { continue }
        let page = IOHIDElementGetUsagePage(el)
        let usage = IOHIDElementGetUsage(el)
        if page == 0 { continue }
        let valuePtr = UnsafeMutablePointer<Unmanaged<IOHIDValue>>.allocate(capacity: 1)
        defer { valuePtr.deallocate() }
        let st = IOHIDDeviceGetValue(device, el, valuePtr)
        let intVal: String
        if st == kIOReturnSuccess {
            intVal = String(IOHIDValueGetIntegerValue(valuePtr.pointee.takeUnretainedValue()))
        } else {
            intVal = String(format: "get=0x%08X", st)
        }
        let name = label(page: page, usage: usage)
        let rid = IOHIDElementGetReportID(el)
        rows.append((name, "usage=\(name) page=0x\(String(format:"%04X", page)) usage_id=0x\(String(format:"%04X", usage)) report_id=\(rid) value=\(intVal)"))
    }
    let interesting = rows.filter { row in
        let n = row.0
        return n.contains("HOOK") || n.contains("FLASH") || n.contains("MUTE") || n.contains("VOLUME")
            || n.contains("PHONE_KEY") || n.contains("REDIAL") || n.contains("PROGRAM") || n.contains("BUTTON_1")
            || n.contains("VENDOR_")
    }
    print("-- interesting current values --")
    for row in interesting { print(row.1) }
}

_ = IOHIDManagerClose(manager, IOOptionBits(kIOHIDOptionsTypeNone))
