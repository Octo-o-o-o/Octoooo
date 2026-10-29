import AppKit

@MainActor enum TrayCheck {
    struct Case: Decodable {
        let name: String; let running: Bool; let gatewayWarning: Bool
        let summary: TraySummary; let failures: Int; let stale: Bool; let expected: String
    }
    static func run(_ fixture: String, _ output: String) throws {
        _ = NSApplication.shared
        let cases = try JSONDecoder().decode([Case].self, from: Data(contentsOf: URL(fileURLWithPath: fixture)))
        try FileManager.default.createDirectory(atPath: output, withIntermediateDirectories: true)
        var results: [[String: Any]] = []
        let canvas = NSImage(size: NSSize(width: 540, height: cases.count * 48 + 20))
        canvas.lockFocus()
        NSColor.white.setFill(); NSBezierPath(rect: NSRect(origin: .zero, size: canvas.size)).fill()
        for (index, item) in cases.enumerated() {
            let state = TrayState(); try state.accept(item.summary)
            if item.stale { state.invalidate() }
            for _ in 0..<item.failures { state.failed() }
            let badge = state.badge(gatewayWarning: item.gatewayWarning)
            guard badge.rawValue == item.expected.lowercased() else { throw DesktopFailure(message: "Priority mismatch: " + item.name) }
            let y = CGFloat(cases.count - index - 1) * 48 + 10
            (item.name as NSString).draw(at: NSPoint(x: 8, y: y + 10), withAttributes: [.font: NSFont.systemFont(ofSize: 12), .foregroundColor: NSColor.black])
            for dark in [false, true] {
                let x: CGFloat = dark ? 360 : 230
                (dark ? NSColor.darkGray : NSColor.white).setFill(); NSBezierPath(rect: NSRect(x: x, y: y, width: 160, height: 44)).fill()
                // Render the actual template mask at 1x and 2x using native template tinting.
                for (offset, scale) in [(0, 1), (60, 2)] {
                    let icon = TrayArtwork.image(running: item.running, badge: badge)
                    let tinted = NSImage(size: icon.size)
                    tinted.lockFocus(); icon.draw(at: .zero, from: .zero, operation: .sourceOver, fraction: 1)
                    (dark ? NSColor.white : NSColor.black).setFill()
                    NSRect(origin: .zero, size: icon.size).fill(using: .sourceAtop); tinted.unlockFocus()
                    tinted.draw(in: NSRect(x: x + CGFloat(offset) + 12, y: y + 4, width: CGFloat(20 * scale), height: CGFloat(18 * scale)))
                }
            }
            results.append(["name": item.name, "badge": badge.rawValue, "fresh": state.fresh, "passed": true])
        }
        canvas.unlockFocus()
        guard let data = canvas.tiffRepresentation, let bitmap = NSBitmapImageRep(data: data), let png = bitmap.representation(using: .png, properties: [:]) else { throw DesktopFailure(message: "Cannot render tray matrix") }
        try png.write(to: URL(fileURLWithPath: output + "/tray-states.png"))
        let state = TrayState()
        try state.accept(TraySummary(schemaVersion: 1, nodeId: "fixture", availability: "ready", pendingCount: 3, warningCount: 1, mcpPendingCount: 0, mcpRequestId: nil, complete: true))
        try state.accept(TraySummary(schemaVersion: 1, nodeId: "fixture", availability: "ready", pendingCount: 3, warningCount: 0, mcpPendingCount: 0, mcpRequestId: nil, complete: true))
        guard state.badge(gatewayWarning: false) == .pending else { throw DesktopFailure(message: "Warning recovery lost pending") }
        state.failed(); state.failed(); state.failed()
        try state.accept(TraySummary(schemaVersion: 1, nodeId: "fixture", availability: "ready", pendingCount: 0, warningCount: 0, mcpPendingCount: 0, mcpRequestId: nil, complete: true))
        guard state.badge(gatewayWarning: false) == .none, state.fresh else { throw DesktopFailure(message: "Reconnect left stale warning") }
        var rejected = false
        do { try state.accept(TraySummary(schemaVersion: 1, nodeId: "fixture", availability: "ready", pendingCount: -1, warningCount: 0, mcpPendingCount: 0, mcpRequestId: nil, complete: true)) } catch { rejected = true }
        guard rejected else { throw DesktopFailure(message: "Accepted malformed summary") }
        try checkDetails()
        let result: [String: Any] = ["passed": false, "cases": results, "transitions": true, "malformedRejected": true, "detailChecks": true]
        try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]).write(to: URL(fileURLWithPath: output + "/results.json"))
    }
    static func checkDetails() throws {
        let initial = TrayState()
        guard initial.detail == "待处理待同步" else { throw DesktopFailure(message: "Initial detail must remain unknown") }
        let cases: [(availability: String, pending: Int, warnings: Int, complete: Bool, stale: Bool, expected: String)] = [
            ("ready", 0, 0, true, false, "0 项待处理"),
            ("ready", 3, 0, true, false, "3 项待处理"),
            ("ready", 3, 1, true, false, "3 项待处理 · 1 项异常"),
            ("ready", 3, 0, false, false, "3+ 项待处理 · 摘要未完整"),
            ("ready", 3, 1, false, false, "3+ 项待处理 · 1+ 项异常 · 摘要未完整"),
            ("ready", 3, 1, false, true, "3+ 项待处理 · 1+ 项异常 · 待同步"),
            ("ready", 3, 1, true, true, "3 项待处理 · 1 项异常 · 待同步"),
            ("locked", 3, 1, false, false, "资料库已锁定 · 待处理待同步"),
            ("setup", 3, 1, false, false, "待初始化资料库"),
        ]
        for item in cases {
            let state = TrayState()
            try state.accept(TraySummary(schemaVersion: 1, nodeId: "fixture", availability: item.availability, pendingCount: item.pending, warningCount: item.warnings, mcpPendingCount: 0, mcpRequestId: nil, complete: item.complete))
            if item.stale { state.invalidate() }
            guard state.detail == item.expected else { throw DesktopFailure(message: "Wrong tray detail: " + item.expected) }
        }
        try initial.accept(TraySummary(schemaVersion: 1, nodeId: "fixture", availability: "ready", pendingCount: 3, warningCount: 1, mcpPendingCount: 0, mcpRequestId: nil, complete: true))
        initial.observeIdentity("changed")
        guard initial.detail == "待处理待同步" else { throw DesktopFailure(message: "Changed identity retained tray detail") }
    }
    final class Host: TrayHost {
        var available = true
        var connectionLost = false
        var stateGeneration = 0
        var ownerToken = "fixture-one"
        var trayOrigin: String? { "http://127.0.0.1:12345" }
        var probeResult: () async -> Bool = { true }
        var readResult: () async throws -> TraySummary = { TraySummary(schemaVersion: 1, nodeId: "fixture", availability: "ready", pendingCount: 3, warningCount: 0, mcpPendingCount: 0, mcpRequestId: nil, complete: true) }
        var reads = 0
        func probe() async -> Bool { await probeResult() }
        func readTraySummary() async throws -> TraySummary { reads += 1; return try await readResult() }
        func markConnectionLost() { connectionLost = true; available = false; stateGeneration += 1 }
        func markConnectionRestored() { connectionLost = false; available = true; stateGeneration += 1 }
    }
    static func checkPairing() async throws {
        func check(_ value: Bool, _ message: String) throws { if !value { throw DesktopFailure(message: message) } }
        var now = Date(); let host = Host(), state = PairingAttention(clock: { now }); state.observe(host)
        let expiry = ISO8601DateFormatter().string(from: now.addingTimeInterval(120))
        func summary(_ key: String = "a", _ ignored: Bool = false) -> PairingAttentionSummary {
            PairingAttentionSummary(schemaVersion: 1, pendingCount: ignored ? 0 : 1, ignoredCount: ignored ? 1 : 0, complete: true,
                requests: [PairingReminder(code: "123456", deviceId: "fixture-device", expiresAt: expiry, ignored: ignored, notificationKey: String(repeating: key, count: 64))])
        }
        try state.accept(summary()); try check(state.newKeys.count == 1, "New request did not notify"); state.acknowledge(state.newKeys)
        try state.accept(summary()); try check(state.newKeys.isEmpty, "Repeat poll steals focus")
        try state.accept(PairingAttentionSummary(schemaVersion: 1, pendingCount: 0, ignoredCount: 0, complete: true, requests: []))
        try state.accept(summary()); try check(state.newKeys.isEmpty, "Reconnect reannounced same request")
        try state.accept(summary("a", true)); try check(state.newKeys.isEmpty, "Ignored device notified")
        try state.accept(summary("b")); try check(state.newKeys.count == 1, "Clear did not reannounce")
        now.addTimeInterval(180); try state.accept(summary("b")); try check(state.newKeys.isEmpty, "Expired request notified")
        var rejected = false
        do { try state.accept(PairingAttentionSummary(schemaVersion: 1, pendingCount: -1, ignoredCount: 0, complete: true, requests: [])) } catch { rejected = true }
        try check(rejected, "Malformed pairing summary accepted")
        now = Date(); host.ownerToken = "changed"; state.observe(host); try check(!state.fresh && state.pendingCount == 0, "Identity leaked reminders")
        var response: CheckedContinuation<PairingAttentionSummary, Never>?; var reads = 0
        let read: () async -> PairingAttentionSummary = { reads += 1; return await withCheckedContinuation { response = $0 } }
        let first = Task { await state.poll(host, read: read) }; while response == nil { await Task.yield() }
        await state.poll(host, read: read); try check(reads == 1, "Pairing poll overlapped")
        host.available = false; host.stateGeneration += 1; response?.resume(returning: summary()); await first.value
        try check(!state.fresh, "Stop accepted pairing response")
        host.available = true; host.stateGeneration += 1; now.addTimeInterval(6); await state.poll(host) { summary() }
        try check(state.newKeys.count == 1, "Restart lost request"); state.dispose(); try check(state.newKeys.isEmpty, "Disposed state notified")
    }
    static func checkPolling(_ output: String) async throws {
        func check(_ value: Bool, _ message: String) throws { if !value { throw DesktopFailure(message: message) } }
        var now = Date(); let host = Host(), state = TrayState(clock: { now })
        let summary = TraySummary(schemaVersion: 1, nodeId: "fixture", availability: "ready", pendingCount: 3, warningCount: 0, mcpPendingCount: 0, mcpRequestId: nil, complete: true)
        var response: CheckedContinuation<TraySummary, Never>?
        host.readResult = { await withCheckedContinuation { response = $0 } }
        let first = Task { await state.poll(host) }
        while response == nil { await Task.yield() }
        await state.poll(host); try check(host.reads == 1, "Overlapping polls")
        host.available = false; host.stateGeneration += 1; response?.resume(returning: summary); await first.value
        try check(!state.fresh && state.pendingCount == 0, "Stop accepted stale response")
        host.available = true; host.stateGeneration += 1; now.addTimeInterval(6); host.readResult = { summary }; await state.poll(host)
        try check(state.fresh && state.pendingCount == 3, "Restart did not refresh")
        now.addTimeInterval(6); response = nil; host.readResult = { await withCheckedContinuation { response = $0 } }
        let changed = Task { await state.poll(host) }; while response == nil { await Task.yield() }
        host.ownerToken = "fixture-two"; response?.resume(returning: TraySummary(schemaVersion: 1, nodeId: "fixture", availability: "ready", pendingCount: 9, warningCount: 0, mcpPendingCount: 0, mcpRequestId: nil, complete: true)); await changed.value
        try check(state.pendingCount == 3, "Old identity overwrote snapshot")
        host.probeResult = { false }; await state.poll(host)
        try check(state.pendingCount == 0 && !host.connectionLost, "Identity cache or first failure")
        now.addTimeInterval(6); await state.poll(host); try check(!host.connectionLost, "Second failure disconnected host")
        now.addTimeInterval(6); await state.poll(host); try check(host.connectionLost && state.badge(gatewayWarning: false) == .warning, "Third failure missing warning")
        host.probeResult = { true }; host.readResult = { summary }; now.addTimeInterval(6); await state.poll(host)
        try check(host.available && state.fresh && state.pendingCount == 3, "Reconnect failed")
        host.readResult = { throw DesktopFailure(message: "fixture summary failure") }
        for _ in 0..<3 { now.addTimeInterval(6); await state.poll(host) }
        try check(host.available && state.badge(gatewayWarning: false) == .warning, "Summary failure changed gateway state")
        host.probeResult = { false }; now.addTimeInterval(6); await state.poll(host)
        try check(!host.connectionLost, "Summary failures counted as health failures")
        state.dispose(); now.addTimeInterval(6); let reads = host.reads; await state.poll(host); try check(host.reads == reads, "Disposed poll reads")
        let url = URL(fileURLWithPath: output + "/results.json")
        var result = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as! [String: Any]
        try await checkPairing(); result["pairingReminders"] = true
        result["passed"] = true; result["asyncPolling"] = true
        try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]).write(to: url)
    }
}
