import Foundation
import IOKit.hid

// Read only the Feature reports declared by this P240's descriptor.
let manager = IOHIDManagerCreate(kCFAllocatorDefault, IOOptionBits(kIOHIDOptionsTypeNone))
IOHIDManagerSetDeviceMatching(manager, [kIOHIDVendorIDKey: 0x047F,
                                      kIOHIDProductIDKey: 0xAE04] as CFDictionary)
let status = IOHIDManagerOpen(manager, IOOptionBits(kIOHIDOptionsTypeNone))
guard status == kIOReturnSuccess else { print("open failed: \(status)"); exit(1) }
defer { IOHIDManagerClose(manager, IOOptionBits(kIOHIDOptionsTypeNone)) }
guard let devices = IOHIDManagerCopyDevices(manager) as? Set<IOHIDDevice>,
      devices.count == 1, let device = devices.first else {
    print("Expected exactly one P240")
    exit(1)
}
guard let elements = IOHIDDeviceCopyMatchingElements(device, nil, 0) as? [IOHIDElement] else {
    print("No elements")
    exit(1)
}
let ids = Set(elements.filter { IOHIDElementGetType($0) == kIOHIDElementTypeFeature }
    .map { IOHIDElementGetReportID($0) })
var failed = false
let reportLengths: [UInt32: Int] = [17: 5, 18: 5, 23: 5, 24: 2, 25: 3, 29: 3]
for id in ids.sorted() {
    guard let expected = reportLengths[id] else {
        print("Undeclared length for report \(id); skipped")
        failed = true
        continue
    }
    var buffer = [UInt8](repeating: 0, count: expected)
    var length = buffer.count
    buffer[0] = UInt8(id)
    let result = buffer.withUnsafeMutableBufferPointer { bytes in
        IOHIDDeviceGetReport(device, kIOHIDReportTypeFeature, CFIndex(id), bytes.baseAddress!, &length)
    }
    failed = failed || result != kIOReturnSuccess
    let hex = result == kIOReturnSuccess
        ? buffer.prefix(length).map { String(format: "%02X", $0) }.joined(separator: " ") : ""
    print(String(format: "GET_FEATURE report=%u status=0x%08X length=%d bytes=%@", id, result, length, hex))
}
exit(failed ? 1 : 0)
