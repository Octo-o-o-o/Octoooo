import Foundation
import IOKit.hid

func usageLabel(page: UInt32, usage: UInt32) -> String {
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

func nowStamp() -> String {
    let f = DateFormatter()
    f.dateFormat = "HH:mm:ss.SSS"
    return f.string(from: Date())
}

func hexBytes(_ data: Data) -> String {
    data.map { String(format: "%02X", $0) }.joined(separator: " ")
}

struct Watched {
    let device: IOHIDDevice
    let element: IOHIDElement
    let key: String
}

final class Probe {
    let manager: IOHIDManager
    let handle: FileHandle
    var reportBuffers: [UnsafeMutablePointer<UInt8>] = []
    var watched: [Watched] = []
    var lastPoll: [String: String] = [:]
    var attachedIDs: Set<UInt64> = []
    var rawCount = 0

    init(logPath: String) {
        manager = IOHIDManagerCreate(kCFAllocatorDefault, IOOptionBits(kIOHIDOptionsTypeNone))
        FileManager.default.createFile(atPath: logPath, contents: nil)
        handle = try! FileHandle(forWritingTo: URL(fileURLWithPath: logPath))
    }

    func writeLine(_ line: String) {
        print(line)
        if let data = (line + "\n").data(using: .utf8) {
            handle.write(data)
        }
        fflush(stdout)
    }

    func start() {
        let match: [[String: Any]] = [[
            kIOHIDVendorIDKey: 0x047F,
            kIOHIDProductIDKey: 0xAE04,
        ]]
        IOHIDManagerSetDeviceMatchingMultiple(manager, match as CFArray)
        let ctx = Unmanaged.passUnretained(self).toOpaque()
        IOHIDManagerRegisterDeviceMatchingCallback(manager, { context, _, _, device in
            guard let context else { return }
            Unmanaged<Probe>.fromOpaque(context).takeUnretainedValue().attach(device)
        }, ctx)
        IOHIDManagerScheduleWithRunLoop(manager, CFRunLoopGetCurrent(), CFRunLoopMode.defaultMode.rawValue)
        let options = CommandLine.arguments.contains("--seize")
            ? IOOptionBits(kIOHIDOptionsTypeSeizeDevice)
            : IOOptionBits(kIOHIDOptionsTypeNone)
        let open = IOHIDManagerOpen(manager, options)
        writeLine("P240 HID probe VID=0x047F PID=0xAE04 seize=\(CommandLine.arguments.contains("--seize")) open=\(open == kIOReturnSuccess ? "OK" : String(format:"err=0x%08X", open))")
        if let set = IOHIDManagerCopyDevices(manager) as? Set<IOHIDDevice> {
            for device in set { attach(device) }
        }
        let timer = Timer(timeInterval: 0.02, repeats: true) { [weak self] _ in
            self?.poll()
        }
        RunLoop.current.add(timer, forMode: .common)
        writeLine("Ready. callback+20ms poll. Press one P240 key. Ctrl-C to stop.")
        if let index = CommandLine.arguments.firstIndex(of: "--seconds"),
           index + 1 < CommandLine.arguments.count,
           let seconds = Double(CommandLine.arguments[index + 1]), seconds > 0 {
            CFRunLoopRunInMode(CFRunLoopMode.defaultMode, seconds, false)
        } else {
            CFRunLoopRun()
        }
        writeLine("STOP devices=\(attachedIDs.count) raw_reports=\(rawCount)")
        IOHIDManagerClose(manager, IOOptionBits(kIOHIDOptionsTypeNone))
    }

    func attach(_ device: IOHIDDevice) {
        var registryID: UInt64 = 0
        guard IORegistryEntryGetRegistryEntryID(IOHIDDeviceGetService(device), &registryID) == KERN_SUCCESS,
              attachedIDs.insert(registryID).inserted else { return }
        let product = IOHIDDeviceGetProperty(device, kIOHIDProductKey as CFString) as? String ?? "?"
        let maxIn = IOHIDDeviceGetProperty(device, kIOHIDMaxInputReportSizeKey as CFString) as? Int ?? 64
        writeLine("DEVICE \(product) registryID=\(registryID) maxInput=\(maxIn)")
        let buf = UnsafeMutablePointer<UInt8>.allocate(capacity: max(maxIn, 64))
        buf.initialize(repeating: 0, count: max(maxIn, 64))
        reportBuffers.append(buf)
        let ctx = Unmanaged.passUnretained(self).toOpaque()
        IOHIDDeviceRegisterInputReportCallback(device, buf, max(maxIn, 64), { context, result, _, _, reportID, report, reportLength in
            guard let context else { return }
            let probe = Unmanaged<Probe>.fromOpaque(context).takeUnretainedValue()
            let data = Data(bytes: report, count: reportLength)
            probe.onRaw(result: result, reportID: reportID, data: data)
        }, ctx)
        IOHIDDeviceRegisterInputValueCallback(device, { context, result, _, value in
            guard let context else { return }
            Unmanaged<Probe>.fromOpaque(context).takeUnretainedValue().onValue(result: result, value: value)
        }, ctx)
        if let elems = IOHIDDeviceCopyMatchingElements(device, nil, IOOptionBits(kIOHIDOptionsTypeNone)) as? [IOHIDElement] {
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
                let key = String(format: "%04X:%04X:%u", page, usage, IOHIDElementGetReportID(el))
                watched.append(Watched(device: device, element: el, key: key))
            }
        }
        writeLine("watching \(watched.count) input elements")
    }

    func onRaw(result: IOReturn, reportID: UInt32, data: Data) {
        let raw = hexBytes(data)
        rawCount += 1
        writeLine("\(nowStamp()) RAW count=\(rawCount) result=\(result == kIOReturnSuccess ? "OK" : String(format:"0x%08X", result)) report_id=\(reportID) raw=\(raw)")
    }

    func onValue(result: IOReturn, value: IOHIDValue) {
        guard result == kIOReturnSuccess else { return }
        let element = IOHIDValueGetElement(value)
        let page = IOHIDElementGetUsagePage(element)
        let usage = IOHIDElementGetUsage(element)
        if page == 0 { return }
        let intValue = IOHIDValueGetIntegerValue(value)
        let name = usageLabel(page: page, usage: usage)
        writeLine("\(nowStamp()) CB usage=\(name) value=\(intValue) report_id=\(IOHIDElementGetReportID(element))")
    }

    func poll() {
        for item in watched {
            let valuePtr = UnsafeMutablePointer<Unmanaged<IOHIDValue>>.allocate(capacity: 1)
            defer { valuePtr.deallocate() }
            let st = IOHIDDeviceGetValue(item.device, item.element, valuePtr)
            let current: String
            if st == kIOReturnSuccess {
                current = String(IOHIDValueGetIntegerValue(valuePtr.pointee.takeUnretainedValue()))
            } else {
                current = String(format: "err_%08X", st)
            }
            if lastPoll[item.key] != current {
                let prev = lastPoll[item.key] ?? "nil"
                lastPoll[item.key] = current
                if prev == "nil" && current == "0" { continue }
                let page = IOHIDElementGetUsagePage(item.element)
                let usage = IOHIDElementGetUsage(item.element)
                let name = usageLabel(page: page, usage: usage)
                writeLine("\(nowStamp()) POLL usage=\(name) \(item.key) \(prev)->\(current) report_id=\(IOHIDElementGetReportID(item.element))")
            }
        }
    }
}

var args = Array(CommandLine.arguments.dropFirst().filter { $0 != "--seize" })
if let index = args.firstIndex(of: "--seconds") {
    guard index + 1 < args.count, let seconds = Double(args[index + 1]), seconds.isFinite, seconds > 0 else {
        fputs("--seconds requires a finite positive duration\n", stderr)
        exit(2)
    }
    args.removeSubrange(index...index + 1)
}
let logPath = args.first ?? "\(FileManager.default.currentDirectoryPath)/artifacts/p240/hid-live.log"
let probe = Probe(logPath: logPath)
probe.start()
