import Foundation
import CoreAudio

func u32(_ id: AudioObjectID, _ sel: AudioObjectPropertySelector, scope: AudioObjectPropertyScope) -> UInt32? {
    var address = AudioObjectPropertyAddress(mSelector: sel, mScope: scope, mElement: kAudioObjectPropertyElementMain)
    var size = UInt32(MemoryLayout<UInt32>.size)
    var value: UInt32 = 0
    guard AudioObjectGetPropertyData(id, &address, 0, nil, &size, &value) == noErr else { return nil }
    return value
}

func f32(_ id: AudioObjectID, _ sel: AudioObjectPropertySelector, scope: AudioObjectPropertyScope) -> Float32? {
    var address = AudioObjectPropertyAddress(mSelector: sel, mScope: scope, mElement: kAudioObjectPropertyElementMain)
    var size = UInt32(MemoryLayout<Float32>.size)
    var value: Float32 = 0
    guard AudioObjectGetPropertyData(id, &address, 0, nil, &size, &value) == noErr else { return nil }
    return value
}

func name(_ id: AudioObjectID) -> String {
    var address = AudioObjectPropertyAddress(mSelector: kAudioObjectPropertyName, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var size: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(id, &address, 0, nil, &size) == noErr else { return "?" }
    var cf: Unmanaged<CFString>?
    guard AudioObjectGetPropertyData(id, &address, 0, nil, &size, &cf) == noErr, let cf else { return "?" }
    return cf.takeUnretainedValue() as String
}

var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDevices, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
var size: UInt32 = 0
AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size)
let count = Int(size) / MemoryLayout<AudioDeviceID>.size
var devices = [AudioDeviceID](repeating: 0, count: count)
AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &size, &devices)

var defOut: AudioDeviceID = 0
var defIn: AudioDeviceID = 0
var outAddr = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultOutputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
var inAddr = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDefaultInputDevice, mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
var idSize = UInt32(MemoryLayout<AudioDeviceID>.size)
AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &outAddr, 0, nil, &idSize, &defOut)
AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &inAddr, 0, nil, &idSize, &defIn)
print("default_output=\(name(defOut)) id=\(defOut)")
print("default_input=\(name(defIn)) id=\(defIn)")

for id in devices {
    let n = name(id)
    guard n.contains("P240") || id == defOut || id == defIn else { continue }
    let volOut = f32(id, kAudioDevicePropertyVolumeScalar, scope: kAudioDevicePropertyScopeOutput)
    let muteOut = u32(id, kAudioDevicePropertyMute, scope: kAudioDevicePropertyScopeOutput)
    let volIn = f32(id, kAudioDevicePropertyVolumeScalar, scope: kAudioDevicePropertyScopeInput)
    let muteIn = u32(id, kAudioDevicePropertyMute, scope: kAudioDevicePropertyScopeInput)
    print("device=\(n) id=\(id) outVol=\(String(describing: volOut)) outMute=\(String(describing: muteOut)) inVol=\(String(describing: volIn)) inMute=\(String(describing: muteIn))")
}
