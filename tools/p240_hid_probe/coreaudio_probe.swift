import Foundation
import CoreAudio

let target = "Plantronics Calisto P240"

func stringProp(_ id: AudioObjectID, _ sel: AudioObjectPropertySelector, scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) -> String? {
    var address = AudioObjectPropertyAddress(mSelector: sel, mScope: scope, mElement: kAudioObjectPropertyElementMain)
    var size: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(id, &address, 0, nil, &size) == noErr else { return nil }
    var cf: CFString?
    var dummy = cf
    let status = withUnsafeMutablePointer(to: &dummy) { ptr -> OSStatus in
        AudioObjectGetPropertyData(id, &address, 0, nil, &size, ptr)
    }
    guard status == noErr, let value = dummy as String? else { return nil }
    return value
}

func u32Prop(_ id: AudioObjectID, _ sel: AudioObjectPropertySelector, scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) -> UInt32? {
    var address = AudioObjectPropertyAddress(mSelector: sel, mScope: scope, mElement: kAudioObjectPropertyElementMain)
    var size = UInt32(MemoryLayout<UInt32>.size)
    var value: UInt32 = 0
    guard AudioObjectGetPropertyData(id, &address, 0, nil, &size, &value) == noErr else { return nil }
    return value
}

func f64Prop(_ id: AudioObjectID, _ sel: AudioObjectPropertySelector, scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) -> Float64? {
    var address = AudioObjectPropertyAddress(mSelector: sel, mScope: scope, mElement: kAudioObjectPropertyElementMain)
    var size = UInt32(MemoryLayout<Float64>.size)
    var value: Float64 = 0
    guard AudioObjectGetPropertyData(id, &address, 0, nil, &size, &value) == noErr else { return nil }
    return value
}

var address = AudioObjectPropertyAddress(
    mSelector: kAudioHardwarePropertyDevices,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain
)
var size: UInt32 = 0
AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size)
let count = Int(size) / MemoryLayout<AudioDeviceID>.size
var devices = [AudioDeviceID](repeating: 0, count: count)
AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &devices)

var results: [[String: Any]] = []
for id in devices {
    let name = stringProp(id, kAudioObjectPropertyName) ?? ""
    guard name.contains(target) else { continue }
    let uid = stringProp(id, kAudioDevicePropertyDeviceUID) ?? ""
    let manufacturer = stringProp(id, kAudioObjectPropertyManufacturer) ?? ""
    var streamsIn = 0
    var streamsOut = 0
    var inAddr = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyStreams, mScope: kAudioDevicePropertyScopeInput, mElement: kAudioObjectPropertyElementMain)
    var outAddr = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyStreams, mScope: kAudioDevicePropertyScopeOutput, mElement: kAudioObjectPropertyElementMain)
    var inSize: UInt32 = 0
    var outSize: UInt32 = 0
    if AudioObjectGetPropertyDataSize(id, &inAddr, 0, nil, &inSize) == noErr { streamsIn = Int(inSize) / MemoryLayout<AudioStreamID>.size }
    if AudioObjectGetPropertyDataSize(id, &outAddr, 0, nil, &outSize) == noErr { streamsOut = Int(outSize) / MemoryLayout<AudioStreamID>.size }

    func formats(scope: AudioObjectPropertyScope) -> [[String: Any]] {
        var addr = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyStreamConfiguration, mScope: scope, mElement: kAudioObjectPropertyElementMain)
        var cfgSize: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(id, &addr, 0, nil, &cfgSize) == noErr, cfgSize > 0 else { return [] }
        let raw = UnsafeMutableRawPointer.allocate(byteCount: Int(cfgSize), alignment: 8)
        defer { raw.deallocate() }
        guard AudioObjectGetPropertyData(id, &addr, 0, nil, &cfgSize, raw) == noErr else { return [] }
        let bufList = raw.bindMemory(to: AudioBufferList.self, capacity: 1)
        let buffers = UnsafeMutableAudioBufferListPointer(bufList)
        return buffers.map { buf in
            [
                "channels": Int(buf.mNumberChannels),
                "dataByteSize": Int(buf.mDataByteSize),
            ]
        }
    }

    func nominalRates(scope: AudioObjectPropertyScope) -> [Float64] {
        var addr = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyAvailableNominalSampleRates, mScope: scope, mElement: kAudioObjectPropertyElementMain)
        var rateSize: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(id, &addr, 0, nil, &rateSize) == noErr, rateSize > 0 else { return [] }
        let n = Int(rateSize) / MemoryLayout<AudioValueRange>.size
        let raw = UnsafeMutablePointer<AudioValueRange>.allocate(capacity: n)
        defer { raw.deallocate() }
        guard AudioObjectGetPropertyData(id, &addr, 0, nil, &rateSize, raw) == noErr else { return [] }
        return (0..<n).map { raw[$0].mMinimum }
    }

    func streamDescs(scope: AudioObjectPropertyScope) -> [[String: Any]] {
        var addr = AudioObjectPropertyAddress(mSelector: kAudioDevicePropertyStreams, mScope: scope, mElement: kAudioObjectPropertyElementMain)
        var sSize: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(id, &addr, 0, nil, &sSize) == noErr, sSize > 0 else { return [] }
        let n = Int(sSize) / MemoryLayout<AudioStreamID>.size
        var streamIDs = [AudioStreamID](repeating: 0, count: n)
        guard AudioObjectGetPropertyData(id, &addr, 0, nil, &sSize, &streamIDs) == noErr else { return [] }
        return streamIDs.compactMap { sid -> [String: Any]? in
            var asbdAddr = AudioObjectPropertyAddress(mSelector: kAudioStreamPropertyVirtualFormat, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
            var asbd = AudioStreamBasicDescription()
            var asbdSize = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
            guard AudioObjectGetPropertyData(sid, &asbdAddr, 0, nil, &asbdSize, &asbd) == noErr else { return nil }
            let fourcc = String(bytes: [
                UInt8((asbd.mFormatID >> 24) & 0xFF),
                UInt8((asbd.mFormatID >> 16) & 0xFF),
                UInt8((asbd.mFormatID >> 8) & 0xFF),
                UInt8(asbd.mFormatID & 0xFF),
            ], encoding: .ascii) ?? String(asbd.mFormatID)
            return [
                "streamID": sid,
                "sampleRate": asbd.mSampleRate,
                "formatID": fourcc,
                "flags": asbd.mFormatFlags,
                "bytesPerPacket": asbd.mBytesPerPacket,
                "framesPerPacket": asbd.mFramesPerPacket,
                "bytesPerFrame": asbd.mBytesPerFrame,
                "channelsPerFrame": asbd.mChannelsPerFrame,
                "bitsPerChannel": asbd.mBitsPerChannel,
            ]
        }
    }

    var latencyIn = u32Prop(id, kAudioDevicePropertyLatency, scope: kAudioDevicePropertyScopeInput) ?? 0
    var latencyOut = u32Prop(id, kAudioDevicePropertyLatency, scope: kAudioDevicePropertyScopeOutput) ?? 0
    var safetyIn = u32Prop(id, kAudioDevicePropertySafetyOffset, scope: kAudioDevicePropertyScopeInput) ?? 0
    var safetyOut = u32Prop(id, kAudioDevicePropertySafetyOffset, scope: kAudioDevicePropertyScopeOutput) ?? 0
    var buf = u32Prop(id, kAudioDevicePropertyBufferFrameSize) ?? 0
    let rateIn = f64Prop(id, kAudioDevicePropertyNominalSampleRate, scope: kAudioDevicePropertyScopeInput)
    let rateOut = f64Prop(id, kAudioDevicePropertyNominalSampleRate, scope: kAudioDevicePropertyScopeOutput)

    results.append([
        "id": id,
        "name": name,
        "uid": uid,
        "manufacturer": manufacturer,
        "inputStreams": streamsIn,
        "outputStreams": streamsOut,
        "inputBuffers": formats(scope: kAudioDevicePropertyScopeInput),
        "outputBuffers": formats(scope: kAudioDevicePropertyScopeOutput),
        "availableInputRates": nominalRates(scope: kAudioDevicePropertyScopeInput),
        "availableOutputRates": nominalRates(scope: kAudioDevicePropertyScopeOutput),
        "nominalInputRate": rateIn as Any,
        "nominalOutputRate": rateOut as Any,
        "inputVirtualFormats": streamDescs(scope: kAudioDevicePropertyScopeInput),
        "outputVirtualFormats": streamDescs(scope: kAudioDevicePropertyScopeOutput),
        "latencyInputFrames": latencyIn,
        "latencyOutputFrames": latencyOut,
        "safetyOffsetInput": safetyIn,
        "safetyOffsetOutput": safetyOut,
        "bufferFrameSize": buf,
    ])
}

let data = try JSONSerialization.data(withJSONObject: results, options: [.prettyPrinted, .sortedKeys])
let dest = URL(fileURLWithPath: "\(FileManager.default.currentDirectoryPath)/artifacts/p240/coreaudio.json")
try data.write(to: dest)
print(String(data: data, encoding: .utf8)!)
