import AppKit

enum TrayBadge: String { case none, pending, warning }
@MainActor protocol TrayHost: AnyObject {
    var available: Bool { get }
    var connectionLost: Bool { get }
    var stateGeneration: Int { get }
    var ownerToken: String { get }
    var trayOrigin: String? { get }
    func probe() async -> Bool
    func readTraySummary() async throws -> TraySummary
    func markConnectionLost()
    func markConnectionRestored()
}
struct TraySummary: Decodable {
    let schemaVersion: Int
    let nodeId: String?
    let availability: String
    let pendingCount: Int
    let warningCount: Int
    let mcpPendingCount: Int
    let mcpRequestId: String?
    let complete: Bool
    func validate() throws {
        guard schemaVersion == 1, ["ready", "locked", "setup"].contains(availability),
              pendingCount >= 0, warningCount >= 0, mcpPendingCount >= 0, mcpPendingCount <= pendingCount,
              (mcpPendingCount > 0) == (mcpRequestId != nil),
              mcpRequestId == nil || UUID(uuidString: mcpRequestId!) != nil else { throw DesktopFailure(message: "待处理摘要无效") }
    }
}
@MainActor final class TrayState {
    private let now: () -> Date
    init(clock: @escaping () -> Date = { Date() }) { now = clock }
    private(set) var pendingCount = 0
    private(set) var warningCount = 0
    private(set) var mcpPendingCount = 0
    private(set) var mcpRequestId: String?
    private(set) var fresh = false
    private(set) var complete = false
    private(set) var availability = "unknown"
    private(set) var failures = 0
    private var identity = ""
    private var healthFailures = 0
    private var polling = false
    private var disposed = false
    private var nextPoll = Date.distantPast
    func badge(gatewayWarning: Bool) -> TrayBadge {
        if gatewayWarning || warningCount > 0 || failures >= 3 || (availability == "ready" && !complete) { return .warning }
        return pendingCount > 0 ? .pending : .none
    }
    var detail: String {
        if availability == "unknown" { return "待处理待同步" }
        if availability == "locked" { return "资料库已锁定 · 待处理待同步" }
        if availability == "setup" { return "待初始化资料库" }
        var text = "\(pendingCount)\(complete ? "" : "+") 项待处理"
        if warningCount > 0 { text += " · \(warningCount)\(complete ? "" : "+") 项异常" }
        if !fresh { return text + " · 待同步" }
        if !complete { return text + " · 摘要未完整" }
        return text
    }
    func invalidate() { fresh = false }
    func suspend() { fresh = false; failures = 0; healthFailures = 0 }
    func accept(_ value: TraySummary) throws {
        try value.validate(); availability = value.availability; failures = 0
        fresh = value.availability == "ready"; complete = value.complete
        pendingCount = value.pendingCount; warningCount = value.warningCount
        mcpPendingCount = value.mcpPendingCount; mcpRequestId = value.mcpRequestId
    }
    func failed() { fresh = false; failures += 1 }
    func dispose() { disposed = true }
    func observeIdentity(_ token: String) {
        guard identity != token else { return }
        identity = token; pendingCount = 0; warningCount = 0; mcpPendingCount = 0; failures = 0; healthFailures = 0
        mcpRequestId = nil; availability = "unknown"; complete = false; nextPoll = .distantPast; invalidate()
    }
    func poll(_ host: any TrayHost) async {
        guard !disposed, !polling else { return }
        observeIdentity(host.ownerToken)
        guard host.available || host.connectionLost else { fresh = false; return }
        guard now() >= nextPoll else { return }
        polling = true; nextPoll = now().addingTimeInterval(5)
        defer { polling = false }
        var generation = host.stateGeneration
        let token = host.ownerToken, origin = host.trayOrigin
        func current() -> Bool { !disposed && generation == host.stateGeneration && token == host.ownerToken && origin == host.trayOrigin }
        do {
            guard await host.probe() else {
                if current() { failed(); healthFailures += 1; if healthFailures >= 3 { host.markConnectionLost() } }
                return
            }
            guard current() else { return }
            healthFailures = 0
            if host.connectionLost { host.markConnectionRestored(); generation = host.stateGeneration }
            let value = try await host.readTraySummary()
            if current() { try accept(value) }
        } catch { if current() { failed() } }
    }
}

extension GatewayHost: TrayHost {
    var trayOrigin: String? { description?.url }
    func readTraySummary() async throws -> TraySummary { try await readOwnerSummary("/v3/owner/personal/tray-status") }
    func readOwnerSummary<T: Decodable>(_ path: String, limit: Int = 8192) async throws -> T {
        guard let origin = trayOrigin, let url = URL(string: origin + path) else { throw DesktopFailure(message: "网关地址不可用") }
        let config = URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest = 2; config.timeoutIntervalForResource = 2
        let session = URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        var request = URLRequest(url: url)
        request.setValue("Bearer " + ownerToken, forHTTPHeaderField: "Authorization")
        request.setValue("1.1.0", forHTTPHeaderField: "Octoooo-Protocol-Version")
        let (bytes, response) = try await session.bytes(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw DesktopFailure(message: "待处理摘要读取失败") }
        var data = Data()
        for try await byte in bytes {
            guard data.count < limit else { throw DesktopFailure(message: "待处理摘要过大") }
            data.append(byte)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }
}

enum TrayArtwork {
    static func image(running: Bool, badge: TrayBadge) -> NSImage {
        let image = NSImage(size: NSSize(width: 20, height: 18), flipped: false) { _ in
            let source = AnyviaBrand.image(size: 16, monochrome: true)
            source.draw(in: NSRect(x: 1, y: 1, width: 16, height: 16), from: .zero, operation: .sourceOver, fraction: running ? 1 : 0.45)
            if badge != .none {
                // Clear separation keeps a monochrome badge legible in both menu-bar themes.
                NSGraphicsContext.saveGraphicsState()
                NSGraphicsContext.current?.compositingOperation = .clear
                NSBezierPath(ovalIn: NSRect(x: 11, y: 0, width: 9, height: 9)).fill()
                NSGraphicsContext.restoreGraphicsState()
                NSColor.black.setFill()
                if badge == .pending { NSBezierPath(ovalIn: NSRect(x: 13, y: 1, width: 6, height: 6)).fill() }
                else {
                    let path = NSBezierPath(); path.move(to: NSPoint(x: 15.5, y: 8)); path.line(to: NSPoint(x: 20, y: 0)); path.line(to: NSPoint(x: 11, y: 0)); path.close(); path.fill()
                    NSGraphicsContext.saveGraphicsState(); NSGraphicsContext.current?.compositingOperation = .clear
                    NSBezierPath(rect: NSRect(x: 15, y: 3, width: 1, height: 2.5)).fill()
                    NSBezierPath(rect: NSRect(x: 15, y: 1, width: 1, height: 1)).fill()
                    NSGraphicsContext.restoreGraphicsState()
                }
            }
            return true
        }
        image.isTemplate = true
        return image
    }
}
