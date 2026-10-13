import AudioToolbox
import Foundation

let expectedUID = "AppleUSBAudioEngine:Plantronics:Plantronics Calisto P240:AE040520220101000000000000001758:1"

guard CommandLine.arguments.count >= 2 else {
    fputs("usage: p240-play <wav-path>\n", stderr)
    exit(2)
}

let path = CommandLine.arguments[1]
var audioFile: AudioFileID?
var status = AudioFileOpenURL(
    URL(fileURLWithPath: path) as CFURL,
    .readPermission,
    0,
    &audioFile
)
guard status == noErr, let audioFile else {
    fputs("open wav failed \(status)\n", stderr)
    exit(1)
}
defer { AudioFileClose(audioFile) }

var desc = AudioStreamBasicDescription()
var descSize = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
status = AudioFileGetProperty(audioFile, kAudioFilePropertyDataFormat, &descSize, &desc)
guard status == noErr else {
    fputs("get format failed \(status)\n", stderr)
    exit(1)
}

var packetCount: UInt64 = 0
var packetCountSize = UInt32(MemoryLayout<UInt64>.size)
AudioFileGetProperty(audioFile, kAudioFilePropertyAudioDataPacketCount, &packetCountSize, &packetCount)

var packetMax: UInt32 = 0
var packetMaxSize = UInt32(MemoryLayout<UInt32>.size)
AudioFileGetProperty(audioFile, kAudioFilePropertyMaximumPacketSize, &packetMaxSize, &packetMax)
if packetMax == 0 { packetMax = UInt32(desc.mBytesPerPacket == 0 ? 4 : desc.mBytesPerPacket) }

let totalBytes = Int(packetCount) * Int(packetMax)
var data = [UInt8](repeating: 0, count: max(totalBytes, 1))
var ioNumBytes = UInt32(data.count)
var ioNumPackets = UInt32(packetCount)
status = data.withUnsafeMutableBytes { raw in
    AudioFileReadPacketData(audioFile, false, &ioNumBytes, nil, 0, &ioNumPackets, raw.baseAddress)
}
guard status == noErr, ioNumBytes > 0 else {
    fputs("read wav failed \(status)\n", stderr)
    exit(1)
}

var queue: AudioQueueRef?
status = AudioQueueNewOutput(&desc, { _, _, _ in }, nil, nil, nil, 0, &queue)
guard status == noErr, let queue else {
    fputs("queue create failed \(status)\n", stderr)
    exit(1)
}
defer {
    AudioQueueStop(queue, true)
    AudioQueueDispose(queue, true)
}

let cfUID = expectedUID as CFString
var uidRef = Unmanaged.passUnretained(cfUID).toOpaque()
status = AudioQueueSetProperty(
    queue,
    kAudioQueueProperty_CurrentDevice,
    &uidRef,
    UInt32(MemoryLayout<UnsafeMutableRawPointer>.size)
)
if status != noErr {
    fputs("set device UID failed \(status)\n", stderr)
    exit(1)
}

var buffer: AudioQueueBufferRef?
status = AudioQueueAllocateBuffer(queue, ioNumBytes, &buffer)
guard status == noErr, let buffer else {
    fputs("alloc buffer failed \(status)\n", stderr)
    exit(1)
}
memcpy(buffer.pointee.mAudioData, data, Int(ioNumBytes))
buffer.pointee.mAudioDataByteSize = ioNumBytes
status = AudioQueueEnqueueBuffer(queue, buffer, 0, nil)
guard status == noErr else {
    fputs("enqueue failed \(status)\n", stderr)
    exit(1)
}

status = AudioQueueStart(queue, nil)
guard status == noErr else {
    fputs("start failed \(status)\n", stderr)
    exit(1)
}

let seconds = Double(ioNumBytes) / max(Double(desc.mBytesPerFrame) * desc.mSampleRate, 1)
usleep(UInt32((seconds + 0.35) * 1_000_000))
print("played \(path) duration=\(String(format: "%.2f", seconds))s -> P240")
