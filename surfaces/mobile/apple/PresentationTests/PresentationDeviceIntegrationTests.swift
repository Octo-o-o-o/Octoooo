import XCTest
import Network
import OctoCore
@testable import Octoooo

private final class DeviceTestRelay: @unchecked Sendable {
    let listener: NWListener
    private var usbListener: NWListener?
    private let queue = DispatchQueue(label: "presentation.device.relay")
    private var connections: [NWConnection] = []
    private var pending: [NWConnection] = []
    private var usbPeers: [NWConnection] = []
    init(host: String, port: UInt16) throws {
        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: 19341)
        listener = try NWListener(using: parameters)
        if host == "usb" {
            let usb = try NWListener(using: .tcp, on: 19342)
            usbListener = usb
            usb.newConnectionHandler = { [weak self] peer in
                guard let self else { return }
                self.connections.append(peer); peer.start(queue: self.queue)
                self.usbPeers.append(peer); self.pairUSB()
            }
            usb.start(queue: queue)
        }
        listener.newConnectionHandler = { [weak self] incoming in
            guard let self else { return }
            self.connections.append(incoming); incoming.start(queue: self.queue)
            if host == "usb" { self.pending.append(incoming); self.pairUSB(); return }
            let outgoing = NWConnection(host: NWEndpoint.Host(host), port: NWEndpoint.Port(rawValue: port)!, using: .tcp)
            self.connections.append(outgoing)
            outgoing.stateUpdateHandler = { state in
                print("PRESENTATION_RELAY=" + String(describing: state))
                if case .ready = state { self.forward(incoming, outgoing); self.forward(outgoing, incoming) }
            }
            outgoing.start(queue: self.queue)
        }
        listener.start(queue: queue)
    }
    private func pairUSB() {
        while !pending.isEmpty && !usbPeers.isEmpty {
            let incoming = pending.removeFirst(), peer = usbPeers.removeFirst()
            peer.send(content: Data([1]), completion: .contentProcessed { [weak self] error in
                guard let self, error == nil else { incoming.cancel(); peer.cancel(); return }
                self.forward(incoming, peer); self.forward(peer, incoming)
            })
        }
    }
    private func forward(_ input: NWConnection, _ output: NWConnection) {
        input.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, ended, error in
            if let data, !data.isEmpty { output.send(content: data, completion: .contentProcessed { _ in }) }
            if ended || error != nil { input.cancel(); output.cancel() }
            else { self?.forward(input, output) }
        }
    }
    func stop() { queue.sync { listener.cancel(); usbListener?.cancel(); connections.forEach { $0.cancel() }; connections = []; pending = []; usbPeers = [] } }
}

@MainActor
final class PresentationDeviceIntegrationTests: XCTestCase {
    func testRealGatewayAssignedSpeechAndAvatar() async throws {
        guard let host = ProcessInfo.processInfo.environment["PRESENTATION_HARDWARE_HOST"] else { throw XCTSkip("Explicit hardware gateway required") }
        let saved = try XCTUnwrap(CredentialVault.load(), "Pair the iPad before this test")
        print("PRESENTATION_DEVICE_ID=" + saved.deviceID)
        let relay = try DeviceTestRelay(host: host, port: 18788)
        let store = SurfaceStore()
        let runtime = PresentationRuntime()
        runtime.bind(store)
        defer {
            runtime.resetLink(); store.stop(); relay.stop()
            UserDefaults.standard.set(saved.endpoint, forKey: "octoooo.endpoint")
        }
        try await Task.sleep(for: .milliseconds(300))
        store.connect("http://127.0.0.1:19341", existing: DeviceCredentials(endpoint: "http://127.0.0.1:19341", deviceID: saved.deviceID, token: saved.token))
        var epoch = -1
        var played = false
        var displayed = false
        let deadline = Date().addingTimeInterval(90)
        var refreshAt = Date.distantPast
        while Date() < deadline {
            if store.connected {
                if epoch != store.connectionEpoch {
                    epoch = store.connectionEpoch
                    runtime.resetLink(); runtime.armHitl(store)
                }
                if Date() > refreshAt {
                    await runtime.reloadAvatar(); refreshAt = Date().addingTimeInterval(3)
                }
                displayed = displayed || runtime.frame != nil
                runtime.enqueue(store.drainSpeech(), store: store)
                if runtime.isPlaying { played = true }
                if played && !runtime.isPlaying { break }
            }
            try await Task.sleep(for: .milliseconds(50))
        }
        XCTAssertTrue(displayed, "Authorized real gateway image loaded")
        XCTAssertTrue(played, "Actual AVAudioPlayer played a server-assigned cloud job")
        print("PRESENTATION_DEVICE_RESULT image=\(displayed) playback=\(played)")
    }
}
