import AppKit
import SwiftUI
import ServiceManagement

@MainActor final class AppDelegate: NSObject, NSApplicationDelegate {
    var host: GatewayHost!
    var statusItem: NSStatusItem!
    let attention = TrayState()
    let pairingAttention = PairingAttention()
    var presentingPairing = false
    var nextPairingAttempt = Date.distantPast
    var renderedTray: String?
    var setupWindow: NSWindow!
    var panel: OwnerPanel?
    var intentPanel: OwnerPanel?
    var intentHotKey: IntentHotKey?
    var timer: Timer?
    var terminating = false
    var walkthrough = false
    func applicationDidFinishLaunching(_ notification: Notification) {
        umask(0o077)
        let arguments = ProcessInfo.processInfo.arguments
        walkthrough = arguments.contains("--walkthrough")
        let homeFlag = arguments.firstIndex(of: "--home").flatMap { $0 + 1 < arguments.count ? arguments[$0 + 1] : nil }
        let home = URL(fileURLWithPath: homeFlag ?? ProcessInfo.processInfo.environment["ANYVIA_HOME"] ?? NSHomeDirectory() + "/.anyvia", isDirectory: true)
        host = GatewayHost(home: home, resources: Bundle.main.resourceURL!)
        host.onUnavailable = { [weak self] in self?.panel?.close(); self?.panel = nil; self?.intentPanel?.close(); self?.intentPanel = nil }
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        statusItem.button?.image = AnyviaBrand.image(size: 20, monochrome: true)
        statusItem.button?.image?.isTemplate = true
        statusItem.button?.toolTip = "Anyvia 网关"
        setupWindow = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 680, height: 720), styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        setupWindow.title = "Anyvia · 本机网关"; setupWindow.isReleasedWhenClosed = false
        setupWindow.contentView = NSHostingView(rootView: SetupView(host: host, openPanel: { [weak self] in self?.openPanel() }))
        setupWindow.center(); installApplicationMenu(); rebuildMenu()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in Task { @MainActor in guard let self, !self.terminating else { return }; await self.attention.poll(self.host); await self.pairingAttention.poll(self.host) { try await self.host.readOwnerSummary("/v1/pairing-attention", limit: 32768) }; if !self.terminating { self.rebuildMenu(); await self.presentPairing() } } }
        showSetup()
        Task {
            if arguments.contains("--settings-walkthrough") { await SettingsWalkthrough.run(self, arguments: arguments) }
            else if walkthrough { await DesktopWalkthrough.run(self, arguments: arguments) }
            else { await host.prepare() }
        }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool { showSetup(); return true }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if terminating { return .terminateNow }
        terminating = true; attention.dispose(); pairingAttention.dispose()
        intentHotKey?.stop(); intentHotKey = nil; intentPanel?.close(); intentPanel = nil
        timer?.invalidate(); panel?.close(); panel = nil
        if !host.ownsProcess && !host.hasMaintenance { return .terminateNow }
        DispatchQueue.main.async {
            Task { await self.host.shutdown(); NSApp.reply(toApplicationShouldTerminate: true) }
        }
        return .terminateLater
    }
    func rebuildMenu() {
        guard let host else { return }
        attention.observeIdentity(host.ownerToken); pairingAttention.observe(host)
        if !host.available { attention.invalidate(); if !host.connectionLost { attention.suspend() } }
        let original = attention.badge(gatewayWarning: host.phase == .failed || host.recovery != nil || pairingAttention.failures >= 3 || !pairingAttention.complete)
        let badge: TrayBadge = original == .none && pairingAttention.pendingCount > 0 ? .pending : original
        let visual = "\(host.available)-\(badge.rawValue)"
        if renderedTray != visual { statusItem.button?.image = TrayArtwork.image(running: host.available, badge: badge); renderedTray = visual }
        statusItem.button?.title = ""
        let summary = "Anyvia · " + host.title + " · 设备待授权 \(pairingAttention.pendingCount) · " + attention.detail
        statusItem.button?.toolTip = summary
        statusItem.button?.setAccessibilityLabel(summary)
        let menu = NSMenu()
        let status = NSMenuItem(title: summary, action: nil, keyEquivalent: ""); status.isEnabled = false; menu.addItem(status)
        let pending = NSMenuItem(title: "待处理事项（\(attention.pendingCount)\(attention.complete ? "" : "+")）", action: #selector(openIntent), keyEquivalent: ""); pending.target = self; pending.isEnabled = host.available; menu.addItem(pending)
        if pairingAttention.pendingCount > 0 {
            let devices = NSMenuItem(title: "设备待授权（\(pairingAttention.pendingCount)）", action: #selector(openDeviceAuthorization), keyEquivalent: "")
            devices.target = self; devices.isEnabled = host.available; menu.addItem(devices)
        }
        if attention.mcpPendingCount > 0 {
            let consent = NSMenuItem(title: "MCP 待授权（\(attention.mcpPendingCount)）", action: #selector(openMcpConsent), keyEquivalent: ""); consent.target = self; consent.isEnabled = host.available && attention.fresh; menu.addItem(consent)
        }
        if badge == .warning {
            let warning = NSMenuItem(title: host.phase == .failed || host.recovery != nil ? "查看网关异常" : attention.failures >= 3 || pairingAttention.failures >= 3 ? "待处理同步异常 · 查看连接" : !pairingAttention.complete ? "设备授权摘要未完整 · 查看设备" : !attention.complete ? "摘要未完整 · 查看事项" : "查看事项异常", action: #selector(openTrayWarning), keyEquivalent: ""); warning.target = self; menu.addItem(warning)
        }
        let open = NSMenuItem(title: "打开完整面板", action: #selector(openPanel), keyEquivalent: "o"); open.target = self; open.isEnabled = host.available; menu.addItem(open)
        let intent = NSMenuItem(title: "接续当前事项", action: #selector(openIntent), keyEquivalent: ""); intent.target = self; intent.isEnabled = host.available; menu.addItem(intent)
        let shortcut = NSMenuItem(title: "启用快捷入口 ⇧⌘空格", action: #selector(toggleIntentShortcut), keyEquivalent: ""); shortcut.target = self; shortcut.state = intentHotKey == nil ? .off : .on; menu.addItem(shortcut)
        let setup = NSMenuItem(title: "网关设置与连接引导…", action: #selector(showSetup), keyEquivalent: ","); setup.target = self; menu.addItem(setup)
        menu.addItem(.separator())
        let toggle = NSMenuItem(title: host.ownsProcess ? "停止网关" : "启动 / 重新连接", action: #selector(toggleGateway), keyEquivalent: ""); toggle.target = self
        toggle.isEnabled = !host.busy && host.recovery == nil && host.phase != .external && host.phase != .stopping; menu.addItem(toggle)
        let folder = NSMenuItem(title: "打开数据与日志目录", action: #selector(showData), keyEquivalent: ""); folder.target = self; menu.addItem(folder)
        menu.addItem(.separator())
        let quit = NSMenuItem(title: host.ownsProcess ? "退出并停止本机网关" : "退出 Anyvia", action: #selector(quitApp), keyEquivalent: "q"); quit.target = self; menu.addItem(quit)
        statusItem.menu = menu
    }
    func installApplicationMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem(); let appMenu = NSMenu(title: "Anyvia")
        let about = NSMenuItem(title: "关于 Anyvia", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: ""); about.target = NSApp
        appMenu.addItem(about); appMenu.addItem(.separator())
        let quit = NSMenuItem(title: "退出 Anyvia", action: #selector(quitApp), keyEquivalent: "q"); quit.target = self; appMenu.addItem(quit)
        appItem.submenu = appMenu; main.addItem(appItem)
        let editItem = NSMenuItem(); let edit = NSMenu(title: "编辑")
        for (title, action, key) in [("撤销", "undo:", "z"), ("剪切", "cut:", "x"), ("复制", "copy:", "c"), ("粘贴", "paste:", "v"), ("全选", "selectAll:", "a")] {
            edit.addItem(NSMenuItem(title: title, action: Selector(action), keyEquivalent: key))
        }
        editItem.submenu = edit; main.addItem(editItem); NSApp.mainMenu = main
    }
    private func showDeviceAuthorization(requiredKeys: [String]? = nil) async throws -> Bool {
        guard !terminating, !host.busy, NSApp.modalWindow == nil, setupWindow.attachedSheet == nil, panel?.window.attachedSheet == nil else { return false }
        let generation = host.stateGeneration
        guard await host.probe(), host.available, generation == host.stateGeneration else { return false }
        if let requiredKeys, Set(requiredKeys).isDisjoint(with: pairingAttention.newKeys) { return false }
        intentPanel?.close(); intentPanel = nil
        if panel == nil { panel = try OwnerPanel(host: host, openSettings: { [weak self] in self?.showSetup() }) }
        panel?.openDeviceAuthorization(); panel?.showForDeviceAuthorization(); return true
    }
    @objc func openDeviceAuthorization() { Task { do { _ = try await showDeviceAuthorization() } catch { host.reportOperationError(error) } } }
    func presentPairing() async {
        let keys = pairingAttention.newKeys
        guard !keys.isEmpty, !presentingPairing, Date() >= nextPairingAttempt else { return }
        presentingPairing = true; nextPairingAttempt = Date().addingTimeInterval(5)
        defer { presentingPairing = false }
        do { if try await showDeviceAuthorization(requiredKeys: keys) { pairingAttention.acknowledge(keys) } }
        catch { /* Keep unread and retry without a modal error loop. */ }
    }
    @objc func openTrayWarning() { if host.available && pairingAttention.failures < 3 && !pairingAttention.complete { openDeviceAuthorization() } else if host.available && host.recovery == nil && attention.failures < 3 && pairingAttention.failures < 3 { openIntent() } else { showSetup() } }
    @objc func openMcpConsent() {
        guard let id = attention.mcpRequestId, attention.fresh else { return }
        Task {
            guard await host.probe() else { return }
            do { intentPanel?.close(); intentPanel = nil; if panel == nil { panel = try OwnerPanel(host: host, openSettings: { [weak self] in self?.showSetup() }) }; panel?.show(); panel?.openMcpConsent(id) }
            catch { host.fail(error) }
        }
    }
    @objc func showSetup() { setupWindow.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true) }
    @objc func showData() { NSWorkspace.shared.open(host.home) }
    @objc func toggleGateway() { Task { if host.ownsProcess { await host.stop() } else { await host.start() } } }
    @objc func quitApp() { NSApp.terminate(nil) }
    @objc func openPanel() {
        Task {
            guard await host.probe() else { host.fail(DesktopFailure(message: "网关身份或就绪状态已变化，请重新连接。")); return }
            intentPanel?.close(); intentPanel = nil
            do { if panel == nil { panel = try OwnerPanel(host: host, openSettings: { [weak self] in self?.showSetup() }) }; panel?.show() }
            catch { host.fail(error) }
        }
    }
    @objc func toggleIntentShortcut() {
        if let intentHotKey { intentHotKey.stop(); self.intentHotKey = nil; return }
        let key = IntentHotKey { [weak self] in self?.openIntent() }
        guard key.registered else { key.stop(); let alert = NSAlert(); alert.messageText = "快捷键已被占用，仍可从菜单打开当前事项。"; alert.runModal(); return }
        intentHotKey = key
    }
    @objc func openIntent() {
        Task {
            guard !terminating, await host.probe() else { return }
            // Avoid a second cached identity writer and preserve drafts in an open full panel.
            if let panel { panel.show(); panel.openCurrentMatter(); return }
            do {
                if intentPanel == nil {
                    intentPanel = try OwnerPanel(host: host, focused: true, openFullPanel: { [weak self] in self?.openPanel() }, openSettings: { [weak self] in self?.showSetup() })
                    intentPanel?.onClose = { [weak self] in self?.intentPanel = nil }
                }
                intentPanel?.show()
            } catch { host.fail(error) }
        }
    }
}

struct SetupView: View {
    @Environment(\.colorScheme) private var colorScheme
    @State private var agentProfiles = false
    @State private var backupSchedule = false
    @State private var nodeSettings = false
    @ObservedObject var host: GatewayHost
    var openPanel: () -> Void
    private func brandColor(_ role: String) -> Color {
        let value = (colorScheme == .dark ? AnyviaUiColors.dark : AnyviaUiColors.light)[role]!
        return Color(red: Double((value >> 16) & 255)/255, green: Double((value >> 8) & 255)/255, blue: Double(value & 255)/255)
    }
    private var brandAction: Color { brandColor("action") }
    private var brandOnAction: Color { brandColor("onAction") }
    private func restorePhase(_ phase: String) -> String {
        switch phase { case "preparing": return "准备副本"; case "prepared": return "副本已核验"; case "selected": return "已选择副本"; case "started": return "等待新实例核验"; case "blocked": return "需要处理"; default: return "尚未确认" }
    }
    @MainActor private func backupSecrets(export: Bool, legacy: Bool = false) -> (String, String)? {
        let alert = NSAlert(); alert.messageText = export ? "设置独立备份文件口令" : "验证恢复口令"
        alert.informativeText = export ? "至少 12 个字符。请独立保管；遗失后无法解密。下方再次输入同一口令。" : legacy ? "输入资料库口令。验证完成前不会停止当前节点。" : "第一项为备份文件口令，第二项为资料库口令。验证完成前不会停止当前节点。"
        let first = NSSecureTextField(frame: NSRect(x: 0, y: 42, width: 340, height: 24)), second = NSSecureTextField(frame: NSRect(x: 0, y: 4, width: 340, height: 24))
        let fields = NSView(frame: NSRect(x: 0, y: 0, width: 340, height: 72)); fields.addSubview(first); if !legacy { fields.addSubview(second) }
        alert.accessoryView = fields; alert.addButton(withTitle: export ? "创建备份" : "验证"); alert.addButton(withTitle: "取消")
        defer { first.stringValue = ""; second.stringValue = "" }
        guard alert.runModal() == .alertFirstButtonReturn, first.stringValue.count >= 12, !export || first.stringValue == second.stringValue else { return nil }
        return (first.stringValue, second.stringValue)
    }
    @MainActor private func chooseBackup() {
        let picker = NSSavePanel(); picker.title = "保存 Anyvia 加密备份"; picker.nameFieldStringValue = "Anyvia-\(Int(Date().timeIntervalSince1970)).avb"
        guard picker.runModal() == .OK, let target = picker.url, !FileManager.default.fileExists(atPath: target.path), let secrets = backupSecrets(export: true) else { return }
        Task { do { _ = try await host.backupFile(["action": "export", "path": target.standardizedFileURL.path, "phrase": secrets.0, "confirmation": secrets.1]); let alert = NSAlert(); alert.messageText = "备份已保存并完成解密完整性校验"; alert.informativeText = "恢复仍需要原资料库口令。"; alert.runModal() } catch { host.reportOperationError(error) } }
    }
    @MainActor private func chooseRestore(legacy: Bool = false) {
        let picker = NSOpenPanel(); picker.canChooseDirectories = legacy; picker.canChooseFiles = !legacy; picker.allowsMultipleSelection = false
        picker.title = legacy ? "选择旧版 Anyvia 备份目录" : "选择 Anyvia 加密备份文件 (.avb)"
        guard picker.runModal() == .OK, let selected = picker.url, let secrets = backupSecrets(export: false, legacy: legacy) else { return }
        Task { do {
            var body: [String: Any] = ["action": legacy ? "inspect" : "import", "path": selected.standardizedFileURL.path, "vaultPhrase": legacy ? secrets.0 : secrets.1]; if !legacy { body["phrase"] = secrets.0 }
            let data = try await host.backupFile(body)
            guard let result = try JSONSerialization.jsonObject(with: data) as? [String: Any], let source = result["activationSourceDirectory"] as? String, let hash = result["databaseSha256"] as? String else { throw DesktopFailure(message: "恢复验证结果不完整。") }
            let alert = NSAlert(); alert.messageText = "口令与备份已验证，继续恢复？"; alert.informativeText = "停止此 App 拥有的网关，在新目录恢复。原资料保留，旧授权隔离。"; alert.addButton(withTitle: "确认恢复"); alert.addButton(withTitle: "取消")
            if alert.runModal() == .alertFirstButtonReturn { await host.restore(URL(fileURLWithPath: source), databaseHash: hash) }
        } catch { host.reportOperationError(error) } }
    }
    @MainActor private func confirmRollback() {
        let alert = NSAlert(); alert.messageText = "回到原配置？"; alert.informativeText = "只允许新实例尚未启动的恢复任务回退。恢复副本保留，不自动启动原实例。"
        alert.addButton(withTitle: "确认回到原配置"); alert.addButton(withTitle: "取消")
        if alert.runModal() == .alertFirstButtonReturn { Task { await host.rollbackRecovery() } }
    }

    var body: some View {
        ScrollView { VStack(alignment: .leading, spacing: 22) {
            HStack(alignment: .top, spacing: 16) {
                Image(nsImage: AnyviaBrand.image(size: 48, dark: colorScheme == .dark)).resizable().frame(width: 48, height: 48).padding(.top, 4)
                VStack(alignment: .leading, spacing: 7) {
                    Text("把 Agent 放到手边").font(.system(size: 27, weight: .semibold))
                    Text("Anyvia 在本机连接你的 Agent 与设备。日常留在菜单栏，需要时打开完整面板。").font(.system(size: 14)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                }
            }
            Divider()
            HStack {
                Circle().fill(host.available ? Color.green : host.phase == .failed ? Color.orange : Color.secondary).frame(width: 9, height: 9)
                Text(host.title).font(.headline)
                Spacer()
                if host.busy { ProgressView().controlSize(.small) }
            }
            Text(host.message).font(.system(size: 13)).foregroundStyle(.secondary).frame(minHeight: 34, alignment: .topLeading).textSelection(.enabled)
            VStack(alignment: .leading, spacing: 13) {
                Label("数据留在这台 Mac", systemImage: "externaldrive").font(.headline)
                Text(host.home.path).font(.system(size: 12)).foregroundStyle(.secondary).textSelection(.enabled)
                HStack {
                    Text("本机端口")
                    TextField("8787", text: $host.port).frame(width: 90).textFieldStyle(.roundedBorder).accessibilityIdentifier("gateway-port")
                    Text("仅本机连接").font(.caption).foregroundStyle(.secondary)
                }
                Toggle("读取本机 Agent 的会话状态", isOn: $host.scan).accessibilityIdentifier("session-scan")
                Text("开启后读取本机支持的 Agent 会话记录并提取任务状态与标题；不会安装 hook、接管 Agent 或批准工具。原始会话可能包含敏感内容。默认关闭，可随时停止网关后更改。").font(.system(size: 12)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }.disabled(host.available || host.busy || host.ownsProcess)
            HStack(spacing: 12) {
                if host.available {
                    Button("打开完整面板", action: openPanel).buttonStyle(.borderedProminent).tint(brandAction).foregroundStyle(brandOnAction).keyboardShortcut(.defaultAction).accessibilityIdentifier("open-panel")
                    if host.ownsProcess { Button("停止网关") { Task { await host.stop() } }.accessibilityIdentifier("stop-gateway") }
                } else if host.ownsProcess {
                    Button("停止故障实例") { Task { await host.stop() } }.buttonStyle(.borderedProminent).tint(brandAction).foregroundStyle(brandOnAction)
                } else {
                    Button(host.description == nil ? "初始化并启动" : "保存并启动 / 重试") { Task { await host.start() } }.buttonStyle(.borderedProminent).tint(brandAction).foregroundStyle(brandOnAction).keyboardShortcut(.defaultAction).accessibilityIdentifier("start-gateway")
                    Button("保存设置") { Task { await host.saveSettings() } }.accessibilityIdentifier("save-settings")
                }
            }.disabled(host.busy || host.phase == .stopping || host.recovery != nil)
            Divider()
            VStack(alignment: .leading, spacing: 9) {
                Button("备份所选参数…") { Task { do { try await SettingsFiles.export(host) } catch { host.reportOperationError(error) } } }.disabled(host.busy)
                Button("恢复所选参数…") { Task { do { try await SettingsFiles.restore(host) } catch { host.reportOperationError(error) } } }.disabled(host.busy)
                Button("Tailscale 接入…") { Task { do { try await SettingsFiles.tailscale(host) } catch { host.reportOperationError(error) } } }.disabled(host.busy || host.recovery != nil)
                Button("Agent profiles…") { agentProfiles = true }.disabled(host.busy || host.recovery != nil)
                Button("自动备份与口令托管…") { backupSchedule = true }.disabled(host.busy || host.recovery != nil)
                Button("节点参数…") { nodeSettings = true }.disabled(host.busy || host.recovery != nil)
                    .sheet(isPresented: $agentProfiles) { AgentProfilesView(host: host) }
        .sheet(isPresented: $backupSchedule) { BackupScheduleView(host: host) }
        .sheet(isPresented: $nodeSettings) { NodeSettingsView(host: host) }
                Text("备份与恢复").font(.headline)
                Text("选择本机可访问的备份目录。原资料保留，新实例须独立恢复口令；旧授权与作业保持隔离，不会自动重发。").font(.system(size: 12)).foregroundStyle(.secondary)
                if let recovery = host.recovery {
                    Text("有未完成的恢复任务，请核对后继续。当前阶段：" + restorePhase(recovery.phase)).font(.caption)
                    HStack {
                        Button("核对并继续恢复") { Task { await host.resumeRecovery() } }.disabled(host.busy)
                        Button("回到启动前的原配置") { confirmRollback() }.disabled(host.busy || !["preparing", "prepared", "selected"].contains(recovery.phase))
                    }
                } else { HStack { Button("备份到文件…") { chooseBackup() }.disabled(host.busy || !host.available); Button("从加密文件恢复…") { chooseRestore() }; Button("恢复旧版目录…") { chooseRestore(legacy: true) } }.disabled(host.busy || host.phase == .external) }
                if host.busy { Button("暂停恢复并保留现场") { host.cancelRecovery() } }
            }
            Divider()
            VStack(alignment: .leading, spacing: 9) {
                Text("接下来怎么用").font(.headline)
                Text("打开完整面板 → 点击「连接本机面板」 → 接收一条测试消息 → 在「设备」批准其他设备。来源、用量、语音与权限都在同一个面板管理。").font(.system(size: 13)).fixedSize(horizontal: false, vertical: true)
                Text("远端设备还需单独设置 LAN/TLS。语音、模型和外部通知只在你配置后启用。").font(.system(size: 12)).foregroundStyle(.secondary)
            }
            Toggle("登录 Mac 时打开 Anyvia", isOn: Binding(get: { host.loginEnabled }, set: { host.setLogin($0) })).font(.system(size: 13))
            if !host.loginMessage.isEmpty { Text(host.loginMessage).font(.caption).foregroundStyle(.secondary) }
            Text("关闭此窗口会继续运行。退出 App 只停止它自己启动的网关；程序更新或删除不会删除数据。").font(.system(size: 12)).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
        }
        .padding(32).frame(width: 680, alignment: .leading)
        .background(Color(nsColor: .windowBackgroundColor))
        }
    }
}

@main enum AnyviaDesktopApp {
    @MainActor static func main() {
        if CommandLine.arguments.count == 4 && CommandLine.arguments[1] == "--tray-check" {
            do { try TrayCheck.run(CommandLine.arguments[2], CommandLine.arguments[3]) } catch { fputs("\(error)\n", stderr); exit(1) }
            Task { do { try await TrayCheck.checkPolling(CommandLine.arguments[3]); exit(0) } catch { fputs("\(error)\n", stderr); exit(1) } }
            NSApplication.shared.run(); return
        }
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        let delegate = AppDelegate()
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }
}
