import XCTest
import AVFoundation
import UIKit
import OctoCore
@testable import Octoooo

private final class PresentationProtocol: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var hangEnvelope = false
    nonisolated(unsafe) static var hangRenew = false
    nonisolated(unsafe) static var staticAvatar = false
    private static let seenLock = NSLock()
    nonisolated(unsafe) private static var seen = Set<String>()
    static func observed(_ path: String) -> Bool {
        seenLock.lock(); defer { seenLock.unlock() }; return seen.contains(path)
    }
    static func resetObserved() { seenLock.lock(); defer { seenLock.unlock() }; seen = [] }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        let path = request.url!.path
        Self.seenLock.lock(); Self.seen.insert(path); Self.seenLock.unlock()
        if path.contains("/envelopes/") && Self.hangEnvelope { return }
        if path.hasSuffix("/renew") && Self.hangRenew { return }
        if path.contains("/assets/") {
            let png = Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==")!
            client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": "image/png"])!, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: png)
            client?.urlProtocolDidFinishLoading(self)
            return
        }
        var object: [String: Any] = [:]
        if path.hasSuffix("/bootstrap") { object = ["avatar": ["desired_enabled": true, "effective_enabled": true, "id": "fixture", "version": 1]] }
        if path.hasSuffix("/manifest") { object = ["version": 1, "poster": "poster.png", "assets": [["path": "poster.png"]], "states": ["mouth_open": ["asset": "poster.png", "fallback": Self.staticAvatar ? "static" : "image"], "mouth_closed": ["asset": "poster.png", "fallback": Self.staticAvatar ? "static" : "image"]]] }
        if path.contains("/envelopes/") { object = ["hop_ms": 20, "values": Array(repeating: 0.5, count: 500)] }
        if path.hasSuffix("/renew") { object = ["expires_at": Date().timeIntervalSince1970 * 1000 + 1500] }
        let data = try! JSONSerialization.data(withJSONObject: object)
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: ["Content-Type": "application/json"])!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: data)
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

@MainActor
final class PresentationRuntimeTests: XCTestCase {
    func testReplyPlaybackDoesNotStealRecordingOrInterruption() {
        let runtime = PresentationRuntime()
        for owner in [AudioOccupant.recording, .interruption] {
            XCTAssertTrue(AudioCoordinator.shared.claim(owner))
            runtime.speakReply(turnID: "synthetic", text: "测试")
            XCTAssertNil(runtime.speakingReplyID)
            XCTAssertTrue(AudioCoordinator.shared.occupant == owner)
            XCTAssertFalse(runtime.replyPlaybackMessage.isEmpty)
            AudioCoordinator.shared.release(owner)
        }
    }

    func testIdleCaptureCleanupDoesNotReleaseAnotherAudioOwner() {
        let capture = SpeechCapture()
        for owner in [AudioOccupant.speech, .music, .recording] {
            XCTAssertTrue(AudioCoordinator.shared.claim(owner))
            _ = capture.stop()
            XCTAssertTrue(AudioCoordinator.shared.occupant == owner)
            AudioCoordinator.shared.release(owner)
        }
    }

    private func context() -> (SurfaceStore, PresentationRuntime, SurfaceStore.PresentationBinding) {
        PresentationProtocol.hangEnvelope = false
        PresentationProtocol.hangRenew = false
        PresentationProtocol.staticAvatar = false
        PresentationProtocol.resetObserved()
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [PresentationProtocol.self]
        let store = SurfaceStore(presentationSession: URLSession(configuration: config))
        let runtime = PresentationRuntime()
        runtime.bind(store)
        let binding = SurfaceStore.PresentationBinding(endpoint: try! DeviceEndpoint("https://127.0.0.1:19439"), token: "synthetic-only", deviceID: "runtime-test")
        return (store, runtime, binding)
    }
    private func wav(seconds: Int = 4) -> Data {
        let samples = 24000 * seconds
        var data = Data()
        func u16(_ n: UInt16) { var value = n.littleEndian; withUnsafeBytes(of: &value) { data.append(contentsOf: $0) } }
        func u32(_ n: UInt32) { var value = n.littleEndian; withUnsafeBytes(of: &value) { data.append(contentsOf: $0) } }
        data.append(Data("RIFF".utf8)); u32(UInt32(36 + samples * 2)); data.append(Data("WAVEfmt ".utf8)); u32(16); u16(1); u16(1); u32(24000); u32(48000); u16(2); u16(16); data.append(Data("data".utf8)); u32(UInt32(samples * 2))
        // Silent PCM exercises the native clock without disrupting the user's audio.
        data.append(Data(count: samples * 2))
        return data
    }
    private func clip(_ binding: SurfaceStore.PresentationBinding, lifetime: Double, id: String = "fixture-job") -> SurfaceStore.PresentationClip {
        .init(wav: wav(), jobID: id, fenceID: "fixture-fence", expiresAt: Date().timeIntervalSince1970 * 1000 + lifetime, binding: binding, started: true)
    }
    func testAuthorizedPosterTracksNativeClockAndClosesMouth() async throws {
        let (store, runtime, binding) = context()
        let remembered = UserDefaults.standard.object(forKey: "octoooo.endpoint")
        defer {
            if let remembered { UserDefaults.standard.set(remembered, forKey: "octoooo.endpoint") }
            else { UserDefaults.standard.removeObject(forKey: "octoooo.endpoint") }
        }
        let address = "https://127.0.0.1:19439"
        store.connect(address, existing: DeviceCredentials(endpoint: address, deviceID: "runtime-test", token: "synthetic-only"))
        defer { store.stop(); runtime.stop() }
        await runtime.reloadAvatar()
        XCTAssertNotNil(runtime.frame)
        XCTAssertTrue(runtime.avatarDesired)
        let envelope = await store.presentationExchange(binding, path: "/v2/presentation/envelopes/fixture-job")
        XCTAssertNotNil(envelope)
        if let envelope { XCTAssertEqual((try JSONSerialization.jsonObject(with: envelope) as? [String: Any])?["values"] as? [Double], Array(repeating: 0.5, count: 500)) }
        await runtime.play { _ in self.clip(binding, lifetime: 1500) }
        for _ in 0..<20 where runtime.pose != .mouthOpen { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertTrue(runtime.isPlaying)
        XCTAssertEqual(runtime.pose, .mouthOpen)
        runtime.stop()
        XCTAssertEqual(runtime.pose, .mouthClosed)
        runtime.clearAvatar()
        XCTAssertNil(runtime.frame)
    }

    func testStaticFallbackDoesNotAdvertiseAnimatedMouth() async throws {
        let (store, runtime, _) = context()
        let remembered = UserDefaults.standard.object(forKey: "octoooo.endpoint")
        defer {
            store.stop(); runtime.stop()
            if let remembered { UserDefaults.standard.set(remembered, forKey: "octoooo.endpoint") }
            else { UserDefaults.standard.removeObject(forKey: "octoooo.endpoint") }
        }
        PresentationProtocol.staticAvatar = true
        let address = "https://127.0.0.1:19439"
        store.connect(address, existing: DeviceCredentials(endpoint: address, deviceID: "runtime-test", token: "synthetic-only"))
        await runtime.reloadAvatar()
        XCTAssertNotNil(runtime.frame)
        XCTAssertEqual(runtime.avatarNote, "静态形象")
        XCTAssertEqual(runtime.pose, .idle)
    }

    func testHungEnvelopeDoesNotDelayPlaybackOrCancellation() async throws {
        let (store, runtime, binding) = context()
        defer { store.stop() }
        PresentationProtocol.hangEnvelope = true
        await runtime.play { _ in self.clip(binding, lifetime: 1500) }
        for _ in 0..<10 where !PresentationProtocol.observed("/v2/presentation/envelopes/fixture-job") { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertTrue(PresentationProtocol.observed("/v2/presentation/envelopes/fixture-job"))
        XCTAssertTrue(runtime.isPlaying)
        runtime.stop()
        XCTAssertFalse(runtime.isPlaying)
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertFalse(runtime.isPlaying)
    }
    func testHungRenewStopsAtLeaseDeadline() async throws {
        let (store, runtime, binding) = context()
        defer { store.stop() }
        PresentationProtocol.hangRenew = true
        await runtime.play { _ in self.clip(binding, lifetime: 1400) }
        XCTAssertTrue(runtime.isPlaying)
        try await Task.sleep(for: .milliseconds(1800))
        XCTAssertTrue(PresentationProtocol.observed("/v2/presentation/speech-jobs/fixture-job/renew"))
        XCTAssertFalse(runtime.isPlaying)
    }
    func testExpiredPermitNeverStartsAudio() async {
        let (store, runtime, binding) = context()
        defer { store.stop() }
        await runtime.play { _ in self.clip(binding, lifetime: -10) }
        XCTAssertFalse(runtime.isPlaying)
    }
    func testCancelledDelayedClipDoesNotStopNewPlayer() async throws {
        let (store, runtime, binding) = context()
        defer { store.stop() }
        let old = Task { await runtime.play { _ in
            try? await Task.sleep(for: .milliseconds(250))
            return self.clip(binding, lifetime: 2000, id: "old")
        } }
        try await Task.sleep(for: .milliseconds(50))
        runtime.stop()
        await runtime.play { _ in self.clip(binding, lifetime: 2000, id: "new") }
        await old.value
        XCTAssertTrue(runtime.isPlaying)
        runtime.stop()
    }
}
