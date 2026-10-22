import AppKit
import SwiftUI

/// Runs only against an explicitly supplied synthetic temporary home. Launch via
/// LaunchServices to exercise the same login Keychain session as the desktop app.
@MainActor enum SettingsWalkthrough {
    static func run(_ app: AppDelegate, arguments: [String]) async {
        func value(_ flag: String) -> String? { arguments.firstIndex(of: flag).flatMap { $0 + 1 < arguments.count ? arguments[$0 + 1] : nil } }
        guard let reportPath = value("--report"), value("--home") != nil,
              app.host.home.resolvingSymlinksInPath().path.hasPrefix(URL(fileURLWithPath: "/tmp").resolvingSymlinksInPath().path + "/"),
              FileManager.default.fileExists(atPath: app.host.home.appendingPathComponent("fixture.json").path) else { exit(2) }
        let report = URL(fileURLWithPath: reportPath)
        var checks: [String] = []; var failure: String?
        func require(_ condition: Bool, _ label: String) throws {
            guard condition else { throw DesktopFailure(message: label) }; checks.append(label)
        }
        func call(_ command: String, _ input: [String: Any]) async throws -> [String: Any] {
            let data = try await app.host.localConfiguration(command, input)
            return try JSONSerialization.jsonObject(with: data) as! [String: Any]
        }
        func capture<V: View>(_ view: V, _ name: String) async throws {
            let content = NSHostingView(rootView: view.environment(\.colorScheme, .light).background(Color.white))
            let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 760, height: 720), styleMask: [.titled, .closable], backing: .buffered, defer: false)
            window.appearance = NSAppearance(named: .aqua); window.isReleasedWhenClosed = false; window.title = name; window.contentView = content
            window.center(); window.makeKeyAndOrderFront(nil)
            defer { window.orderOut(nil) }
            try await Task.sleep(nanoseconds: 3_000_000_000)
            content.layoutSubtreeIfNeeded(); window.displayIfNeeded()
            guard let bitmap = content.bitmapImageRepForCachingDisplay(in: content.bounds) else { throw DesktopFailure(message: "Native capture unavailable") }
            window.effectiveAppearance.performAsCurrentDrawingAppearance { content.cacheDisplay(in: content.bounds, to: bitmap) }
            guard let png = bitmap.representation(using: .png, properties: [:]) else { throw DesktopFailure(message: "Native capture failed") }
            try png.write(to: report.deletingLastPathComponent().appendingPathComponent(name + ".png"))
            checks.append(name + " native SwiftUI rendered")
        }
        do {
            await app.host.prepare(); await app.host.start()
            try require(app.host.ownsProcess && app.host.available, "native app owns synthetic gateway")
            try await capture(AgentProfilesView(host: app.host), "mac-agent-profiles")
            let key = "ANYVIA_OPENCLAW_CONNECTION_FILE"
            let profile = try await call("agent-profile", ["action": "read", "key": key])
            var document = profile["document"] as! [String: Any]; document["hostId"] = "mac-native-fixture"
            document["token"] = "public-synthetic-profile-token"
            document["bindingKey"] = String(repeating: "a", count: 64)
            let staged = try await call("agent-profile", ["action": "stage", "key": key, "expectedRevision": profile["revision"]!, "document": document])
            try await app.host.applyNodeSettings(staged)
            let saved = try await call("agent-profile", ["action": "read", "key": key])
            try require((saved["document"] as? [String: Any])?["hostId"] as? String == "mac-native-fixture" && app.host.available, "structured profile validates, persists and restarts owned gateway")
            try await capture(BackupScheduleView(host: app.host), "mac-backup-schedule")
            let initial = try await call("backup-schedule", ["action": "read"])
            let directory = app.host.home.appendingPathComponent("native-archives").path
            let phrase = "public synthetic unattended archive phrase"
            _ = try await call("backup-schedule", ["action": "save", "expectedRevision": initial["revision"]!, "enabled": true, "intervalHours": 24, "keep": 2, "directory": directory, "phrase": phrase, "confirmation": phrase])
            // Simulate an overdue policy in this marked fixture, preserving mode.
            await app.host.stop()
            let stateURL = app.host.home.appendingPathComponent("backup-schedule.json")
            var state = try JSONSerialization.jsonObject(with: Data(contentsOf: stateURL)) as! [String: Any]; state["nextRun"] = 0
            let handle = try FileHandle(forWritingTo: stateURL); try handle.truncate(atOffset: 0); try handle.write(contentsOf: JSONSerialization.data(withJSONObject: state)); try handle.close()
            await app.host.start()
            var result: [String: Any] = [:]
            for _ in 0..<90 {
                try await Task.sleep(nanoseconds: 1_000_000_000)
                result = try await call("backup-schedule", ["action": "read"])
                if result["state"] as? String == "verified", (result["lastSuccess"] as? Double ?? 0) > (initial["lastSuccess"] as? Double ?? 0) { break }
            }
            try require(result["state"] as? String == "verified", "Keychain-backed unattended startup backup verified")
            state = try JSONSerialization.jsonObject(with: Data(contentsOf: stateURL)) as! [String: Any]
            let path = (state["files"] as! [[String: Any]])[0]["path"] as! String
            let imported = try await app.host.backupFile(["action": "import", "path": path, "phrase": phrase, "vaultPhrase": "public synthetic vault recovery phrase"])
            let verified = try JSONSerialization.jsonObject(with: imported) as! [String: Any]
            try require(verified["vaultPhraseVerified"] as? Bool == true, "scheduled archive decrypts with independent archive and vault phrases")
            let disabled = try await call("backup-schedule", ["action": "save", "expectedRevision": result["revision"]!, "enabled": false, "intervalHours": 24, "keep": 2, "directory": directory])
            let removed = try await call("backup-schedule", ["action": "forget", "expectedRevision": disabled["revision"]!])
            try require(removed["credentialConfigured"] as? Bool == false, "synthetic Keychain credential removed")
        } catch { failure = error.localizedDescription }
        await app.host.shutdown()
        let output: [String: Any] = ["passed": failure == nil, "checks": checks, "failure": failure ?? "", "interaction": "in-process native views and production callbacks; not physical input"]
        do { try JSONSerialization.data(withJSONObject: output, options: [.prettyPrinted, .sortedKeys]).write(to: report) } catch { exit(1) }
        exit(failure == nil ? 0 : 1)
    }
}
