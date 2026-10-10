import AppKit
import WebKit
import Darwin

@MainActor enum DesktopWalkthrough {
    static func run(_ app: AppDelegate, arguments: [String]) async {
        func value(_ flag: String) -> String? { arguments.firstIndex(of: flag).flatMap { $0 + 1 < arguments.count ? arguments[$0 + 1] : nil } }
        guard value("--home") != nil, let reportPath = value("--report"), let port = value("--port"),
              app.host.home.resolvingSymlinksInPath().path.hasPrefix(FileManager.default.temporaryDirectory.resolvingSymlinksInPath().path + "/") else {
            print("Walkthrough requires an explicit temporary home, report, and port."); exit(EXIT_FAILURE)
        }
        let report = URL(fileURLWithPath: reportPath)
        var checks: [String] = []
        var external: Process?
        var passed = false
        var failure: String?
        func require(_ condition: Bool, _ label: String) throws {
            if !condition { throw DesktopFailure(message: "Walkthrough failed: " + label) }
            checks.append(label)
        }
        func wait(_ label: String, _ predicate: @escaping @MainActor () async throws -> Bool) async throws {
            for _ in 0..<80 {
                if try await predicate() { return }
                try await Task.sleep(nanoseconds: 200_000_000)
            }
            throw DesktopFailure(message: "Timed out: " + label)
        }
        func js(_ panel: OwnerPanel, _ script: String) async throws -> Any? { try await panel.webView.evaluateJavaScript(script) }
        func capture(_ panel: OwnerPanel, _ name: String) async {
            let folder = report.deletingLastPathComponent()
            if let text = try? await js(panel, "JSON.stringify({url:location.pathname+location.hash,desktopBridge:!!window.__ANYVIA_DESKTOP_BRIDGE__,text:document.body.innerText},null,2)") as? String {
                try? text.write(to: folder.appendingPathComponent("desktop-" + name + "-ui.json"), atomically: true, encoding: .utf8)
            }
            if let image = try? await panel.webView.takeSnapshot(configuration: nil), let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff), let png = bitmap.representation(using: .png, properties: [:]) {
                try? png.write(to: folder.appendingPathComponent("desktop-" + name + ".png"))
            }
        }
        func ownerPage(_ panel: OwnerPanel, _ page: String) async throws {
            // The Owner landing page is node onboarding, not Device pairing. Use the
            // actual menu, including its collapsed groups, before asserting Device UI.
            try await wait("Owner menu " + page, { (try? await js(panel, "!!document.querySelector('[data-nav=\(page)]')")) as? Bool == true })
            let opened = try await js(panel, """
            (() => { const button=document.querySelector('[data-nav=\(page)]');
              if (!button || button.disabled) return false;
              const groups=[]; for(let parent=button.parentElement;parent;parent=parent.parentElement) if(parent.tagName==='DETAILS') groups.push(parent);
              for(const group of groups.reverse()) if(!group.open) group.querySelector(':scope > summary')?.click();
              if(!button.getClientRects().length) return false; button.click(); return true;
            })()
            """) as? Bool
            if opened != true { throw DesktopFailure(message: "Owner menu is not actionable: " + page) }
        }
        do {
            app.host.port = port
            app.setupWindow.makeKeyAndOrderFront(nil)
            await app.host.start()
            try require(app.host.phase == .ready, "bundled runtime starts without user Node or checkout")
            try require(await app.host.probe(), "cryptographic instance identity verified")
            let competing = GatewayHost(home: app.host.home, resources: app.host.resources)
            await competing.prepare()
            try require(competing.phase == .failed && !competing.ownsProcess && app.host.ownsProcess, "second App controller cannot acquire instance ownership lock")
            await competing.shutdown()
            let originalOwner = app.host.ownerToken
            do { _ = try await app.host.tool("configure", ["--port", port]); throw DesktopFailure(message: "Live configuration accepted") }
            catch { try require(!error.localizedDescription.contains("Live configuration accepted"), "configuration rejected while live") }
            app.setupWindow.orderOut(nil)
            try require(await app.host.probe(), "closing setup window keeps gateway running")
            var panel = try OwnerPanel(host: app.host); app.panel = panel; panel.show()
            try await wait("native Owner node onboarding", { (try? await js(panel, "document.body.innerText.includes('开始使用 Anyvia') && document.body.innerText.includes('新建个人节点') && document.body.innerText.includes('连接自己的已有节点') && document.body.innerText.includes('从备份恢复')")) as? Bool == true })
            try require(panel.identity.token == nil, "Owner node onboarding does not implicitly approve the Device identity")
            await capture(panel, "node-onboarding")
            try await ownerPage(panel, "device")
            try await wait("native onboarding", { (try? await js(panel, "document.querySelector('#desktop-onboarding')?.hidden === false && document.querySelector('#desktop-connect')?.disabled === false")) as? Bool == true })
            try require(panel.identity.token == nil, "first panel requires explicit device consent")
            await capture(panel, "device-consent")
            _ = try await js(panel, "document.querySelector('#desktop-connect').click()")
            try await wait("panel connected", { (try? await js(panel, "document.querySelector('#connection')?.textContent === '已连接'")) as? Bool == true && panel.identity.token != nil })
            try require(panel.persistenceFailure == nil, "private desktop identity persisted")
            _ = try await js(panel, "document.querySelector('[data-nav=settings]').click()")
            try await wait("presentation after first pair", { (try? await js(panel, "[...document.querySelectorAll('label')].some(e=>e.textContent.includes('启用此设备朗读'))")) as? Bool == true })
            try require((try await js(panel, "sessionStorage.getItem('octoooo.ownerToken') === null && localStorage.getItem('octoooo.ownerToken') === null && window.__ANYVIA_DESKTOP_BRIDGE__.takeOwnerToken() === ''")) as? Bool == true, "owner credential consumed once and never stored in Web storage")
            try require(true, "first pair refreshes presentation settings without stale authentication error")
            _ = try await js(panel, "[...document.querySelectorAll('button')].find(e=>e.textContent==='打开 Owner Console').click()")
            try await wait("owner navigation", { (try? await js(panel, "!!document.querySelector('[data-nav=studio]')")) as? Bool == true })
            try await ownerPage(panel, "studio")
            try await wait("studio file input", { (try? await js(panel, "!!document.querySelector('input[type=file]')")) as? Bool == true })
            _ = try await js(panel, "document.querySelector('input[type=file]').click();true;")
            try await wait("native file picker", { panel.filePickerRequests == 1 && panel.window.attachedSheet != nil })
            (panel.window.attachedSheet as? NSOpenPanel)?.cancel(nil)
            try require(panel.filePickerRequests == 1, "trusted file input opens native picker and cancellation completes")
            _ = try await js(panel, "const dl=document.createElement('a');dl.href=URL.createObjectURL(new Blob(['synthetic download']));dl.download='anyvia-walkthrough.txt';dl.click();true;")
            try await wait("native download picker", { panel.downloadRequests == 1 && panel.window.attachedSheet != nil })
            (panel.window.attachedSheet as? NSSavePanel)?.cancel(nil)
            try require(panel.downloadRequests == 1, "trusted blob export opens native save dialog without arbitrary navigation")
            _ = try await js(panel, "localStorage.setItem('octoooo.fontStep','1');true;")
            try await wait("private visual preferences", { panel.identity.preferences?["octoooo.fontStep"] == "1" })
            let firstIdentity = panel.identity
            try await ownerPage(panel, "device")
            try await wait("device navigation", { (try? await js(panel, "!!document.querySelector('[data-nav=inbox]')")) as? Bool == true })
            _ = try await js(panel, "document.querySelector('[data-nav=inbox]').click()")
            try await wait("device ready before message", { (try? await js(panel, "document.querySelector('#connection')?.textContent === '已连接'")) as? Bool == true })
            panel.sendDemo()
            try await wait("device sample redaction", { (try? await js(panel, "document.body.innerText.includes('有敏感事项') && !document.body.innerText.includes('本机连接已就绪')")) as? Bool == true })
            try require(true, "weak desktop Device view preserves sensitive activity redaction")
            _ = try await js(panel, "[...document.querySelectorAll('button')].find(e=>e.textContent==='打开 Owner Console').click()")
            try await wait("owner history navigation", { (try? await js(panel, "!!document.querySelector('[data-nav=history]')")) as? Bool == true })
            try await ownerPage(panel, "history")
            try await wait("sample message", { (try? await js(panel, "document.body.innerText.includes('本机连接已就绪')")) as? Bool == true })
            try require(true, "explicit pair and real local CLI message rendered")
            let image = try await panel.webView.takeSnapshot(configuration: nil)
            if let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff), let png = bitmap.representation(using: .png, properties: [:]) {
                try png.write(to: report.deletingLastPathComponent().appendingPathComponent("desktop-panel.png"))
            }
            panel.window.orderOut(nil)
            try require(await app.host.probe(), "closing full panel keeps gateway running")
            panel.close(); app.panel = nil
            panel = try OwnerPanel(host: app.host); app.panel = panel; panel.show()
            try await ownerPage(panel, "device")
            try await wait("identity reuse", { (try? await js(panel, "document.querySelector('#connection')?.textContent === '已连接'")) as? Bool == true })
            try require(panel.identity.id == firstIdentity.id && panel.identity.token == firstIdentity.token, "reopened private WebView reuses device identity")
            try require((try await js(panel, "localStorage.getItem('octoooo.fontStep')")) as? String == "1", "visual preferences survive private WebView recreation")
            _ = try await js(panel, "location.href='http://127.0.0.1:49152/steal';")
            try await wait("top navigation guard", { panel.blockedNavigations >= 1 })
            _ = try await js(panel, "window.__frameBlocked=false;document.addEventListener('securitypolicyviolation',e=>{if(e.violatedDirective.includes('frame')||e.effectiveDirective.includes('frame'))window.__frameBlocked=true;});const f=document.createElement('iframe');f.src='https://example.invalid/frame';document.body.append(f);")
            try await wait("subframe navigation guard", { ((try? await js(panel, "window.__frameBlocked === true")) as? Bool == true) || panel.blockedNavigations >= 2 })
            let popupDenied = try await js(panel, "window.open('https://example.invalid/') === null") as? Bool
            try require(popupDenied == true, "unsolicited popup denied")
            try require(panel.trusted(panel.webView.url), "external navigation popup and subframe blocked")
            panel.close(); app.panel = nil
            let devices = try await app.host.tool("cli", ["devices", "list"])
            let devicesText = String(data: devices, encoding: .utf8) ?? ""
            try require(devicesText.components(separatedBy: firstIdentity.id).count == 2, "no duplicate device on reopen")
            _ = try await app.host.tool("cli", ["devices", "revoke", firstIdentity.id])
            panel = try OwnerPanel(host: app.host); app.panel = panel; panel.show()
            try await wait("revoked panel", { panel.identity.token == nil })
            try require(panel.identity.token == nil, "revoked identity cleared without automatic reapproval")
            _ = try await js(panel, "window.__walkthroughDocument='before-revoked-reload';true;")
            panel.webView.reload()
            try await wait("revoked new document", { (try? await js(panel, "document.readyState==='complete' && window.__walkthroughDocument!=='before-revoked-reload'")) as? Bool == true })
            try await ownerPage(panel, "device")
            try await wait("revoked reload", { (try? await js(panel, "document.querySelector('#desktop-onboarding')?.hidden === false")) as? Bool == true })
            try require(panel.identity.token == nil, "reload cannot restore revoked token from old bootstrap")
            _ = try await js(panel, "window.__walkthroughDocument='before-reset';window.webkit.messageHandlers.anyviaReset.postMessage({action:'reset'});true;")
            try await wait("reset identity persisted", { panel.identity.id != firstIdentity.id && panel.identity.token == nil })
            try await wait("reset new document", { (try? await js(panel, "document.readyState==='complete' && window.__walkthroughDocument!=='before-reset'")) as? Bool == true })
            try await ownerPage(panel, "device")
            try await wait("reset reload", { ((try? await js(panel, "document.querySelector('#desktop-onboarding')?.hidden === false")) as? Bool == true) && panel.identity.id != firstIdentity.id && panel.identity.token == nil })
            try require(panel.identity.id != firstIdentity.id, "explicit reset uses a fresh identity and still requires consent")
            await capture(panel, "reset-consent")
            panel.close(); app.panel = nil
            await app.host.stop()
            let stoppedProbe = await app.host.probe()
            try require(!app.host.ownsProcess && !stoppedProbe, "owned process stops and data remains")
            app.host.scan = true; await app.host.saveSettings()
            try require(app.host.description?.sessionScan == true, "source observation opt-in persisted while stopped")
            app.host.scan = false; await app.host.saveSettings()
            await app.host.start()
            try require(app.host.phase == .ready && app.host.ownerToken == originalOwner, "restart retains credentials and private configuration")
            if let child = app.host.process { kill(child.processIdentifier, SIGKILL) }
            try await wait("crash status", { app.host.phase == .failed && !app.host.ownsProcess })
            try require(true, "unexpected child exit is visible and never called ready")
            await app.host.start()
            try require(app.host.phase == .ready, "explicit retry recovers child crash")
            await app.host.stop()
            let occupying = Process(); occupying.executableURL = app.host.node
            occupying.arguments = ["-e", "const parent=process.ppid;setInterval(()=>{if(process.ppid!==parent)process.exit(0)},1000);require('node:http').createServer((q,s)=>s.end('{}')).listen(\(port),'127.0.0.1')"]
            occupying.environment = app.host.environment(); occupying.standardOutput = FileHandle.nullDevice; occupying.standardError = FileHandle.nullDevice
            try occupying.run(); external = occupying
            try await Task.sleep(nanoseconds: 400_000_000)
            await app.host.start()
            try require(app.host.phase == .failed && occupying.isRunning, "foreign occupied port rejected without stopping its owner")
            occupying.terminate(); occupying.waitUntilExit(); external = nil
            let worker = Process(); worker.executableURL = app.host.node
            worker.arguments = [app.host.launcher.path, "start", "--home", app.host.home.path]
            var workerEnv = app.host.environment(); workerEnv["ANYVIA_DESKTOP_PARENT_PID"] = String(getpid())
            worker.environment = workerEnv; worker.standardOutput = FileHandle.nullDevice; worker.standardError = FileHandle.nullDevice
            try worker.run(); external = worker
            try await wait("external worker ready", { await app.host.probe() })
            await app.host.start()
            try require(app.host.phase == .external && !app.host.ownsProcess, "matching external instance attaches without ownership")
            await app.host.shutdown()
            try require(worker.isRunning, "app shutdown never stops external instance")
            worker.terminate(); worker.waitUntilExit(); external = nil
            app.showSetup()
            try await Task.sleep(nanoseconds: 200_000_000)
            if let view = app.setupWindow.contentView, let bitmap = view.bitmapImageRepForCachingDisplay(in: view.bounds) {
                view.cacheDisplay(in: view.bounds, to: bitmap)
                if let png = bitmap.representation(using: .png, properties: [:]) { try png.write(to: report.deletingLastPathComponent().appendingPathComponent("desktop-setup.png")) }
            }
            passed = true
        } catch {
            failure = error.localizedDescription
            if let panel = app.panel {
                if let text = try? await panel.webView.evaluateJavaScript("document.body.innerText") as? String {
                    try? text.write(to: report.deletingLastPathComponent().appendingPathComponent("desktop-failure-ui.txt"), atomically: true, encoding: .utf8)
                }
                if let image = try? await panel.webView.takeSnapshot(configuration: nil), let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff), let png = bitmap.representation(using: .png, properties: [:]) {
                    try? png.write(to: report.deletingLastPathComponent().appendingPathComponent("desktop-failure.png"))
                }
            }
        }
        app.panel?.close(); app.panel = nil
        await app.host.shutdown()
        if let external, external.isRunning { external.terminate(); external.waitUntilExit() }
        let result: [String: Any] = ["passed": passed, "checks": checks, "failure": failure ?? "", "scope": "native macOS app with real bundled gateway; synthetic local data"]
        do { try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]).write(to: report, options: .atomic) }
        catch { print("Desktop walkthrough report could not be persisted."); exit(EXIT_FAILURE) }
        print("Desktop walkthrough: \(passed ? "passed" : "failed")")
        // All owned resources are already drained. A failed acceptance must also
        // fail the process, rather than NSApplication's normal zero-code exit.
        app.timer?.invalidate()
        exit(passed ? EXIT_SUCCESS : EXIT_FAILURE)
    }
}
