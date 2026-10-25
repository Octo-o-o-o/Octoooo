import AppKit

struct PairingReminder: Decodable {
    let code: String
    let deviceId: String
    let expiresAt: String
    let ignored: Bool
    let notificationKey: String
    var expiry: Date? {
        let format = ISO8601DateFormatter(); format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return format.date(from: expiresAt) ?? ISO8601DateFormatter().date(from: expiresAt)
    }
}
struct PairingAttentionSummary: Decodable {
    let schemaVersion: Int
    let pendingCount: Int
    let ignoredCount: Int
    let complete: Bool
    let requests: [PairingReminder]
    func validate() throws {
        let count = requests.filter { !$0.ignored }.count
        guard schemaVersion == 1, pendingCount >= 0, ignoredCount >= 0, requests.count <= 64,
              Set(requests.map(\.notificationKey)).count == requests.count,
              complete ? pendingCount == count : pendingCount >= count,
              requests.allSatisfy({ $0.code.range(of: "^[0-9]{6}$", options: .regularExpression) != nil &&
                  $0.notificationKey.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil &&
                  !$0.deviceId.isEmpty && $0.deviceId.count <= 63 && $0.expiry != nil }) else { throw DesktopFailure(message: "设备授权提醒无效") }
    }
}
@MainActor final class PairingAttention {
    private let now: () -> Date
    init(clock: @escaping () -> Date = { Date() }) { now = clock }
    private var seen: [String: Date] = [:]
    private var requests: [PairingReminder] = []
    private var identity = ""
    private var nextPoll = Date.distantPast
    private var acceptedAt = Date.distantPast
    private var polling = false
    private var disposed = false
    private(set) var pendingCount = 0
    private(set) var failures = 0
    private(set) var complete = true
    private(set) var fresh = false
    var newKeys: [String] {
        guard fresh, now().timeIntervalSince(acceptedAt) < 15 else { return [] }
        return requests.filter { !$0.ignored && ($0.expiry ?? .distantPast) > now() && seen[$0.notificationKey] == nil }.map(\.notificationKey)
    }
    func acknowledge(_ keys: [String]) {
        for key in keys { if let row = requests.first(where: { $0.notificationKey == key }) { seen[key] = row.expiry } }
    }
    func accept(_ value: PairingAttentionSummary) throws {
        try value.validate(); requests = value.requests; pendingCount = value.pendingCount; complete = value.complete
        fresh = true; failures = 0; acceptedAt = now(); seen = seen.filter { $0.value > now() }
    }
    func observe(_ host: any TrayHost) {
        let current = (host.trayOrigin ?? "") + "\n" + host.ownerToken
        if identity != current { identity = current; seen = [:]; requests = []; pendingCount = 0; failures = 0; complete = true; fresh = false; nextPoll = .distantPast }
        if !host.available { fresh = false; pendingCount = 0; failures = 0; complete = true }
    }
    func poll(_ host: any TrayHost, read: () async throws -> PairingAttentionSummary) async {
        observe(host)
        guard !disposed, !polling, host.available, now() >= nextPoll else { return }
        polling = true; nextPoll = now().addingTimeInterval(2)
        defer { polling = false }
        let generation = host.stateGeneration, token = host.ownerToken, origin = host.trayOrigin
        func current() -> Bool { !disposed && host.available && generation == host.stateGeneration && token == host.ownerToken && origin == host.trayOrigin }
        do {
            guard await host.probe() else { throw DesktopFailure(message: "网关身份未验证") }
            guard current() else { return }
            let value = try await read(); if current() { try accept(value) }
        } catch { if current() { fresh = false; failures += 1 } }
    }
    func dispose() { disposed = true; fresh = false }
}
