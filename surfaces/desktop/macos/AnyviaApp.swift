import AppKit
import SwiftUI
import ServiceManagement

@MainActor final class AppDelegate: NSObject, NSApplicationDelegate {
    var host: GatewayHost!
    var statusItem: NSStatusItem!
    var setupWindow: NSWindow!
    var panel: OwnerPanel?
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
        host.onUnavailable = { [weak self] in self?.panel?.close(); self?.panel = nil }
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        statusItem.button?.image = NSImage(systemSymbolName: "circle.hexagongrid.fill", accessibilityDescription: "Anyvia 网关")
        statusItem.button?.image?.isTemplate = true
        statusItem.button?.toolTip = "Anyvia 网关"
        setupWindow = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 680, height: 720), styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        setupWindow.title = "Anyvia · 本机网关"; setupWindow.isReleasedWhenClosed = false
        setupWindow.contentView = NSHostingView(rootView: SetupView(host: host, openPanel: { [weak self] in self?.openPanel() }))
        setupWindow.center(); installApplicationMenu(); rebuildMenu()
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in Task { @MainActor in self?.rebuildMenu() } }
        showSetup()
        Task {
            if walkthrough { await DesktopWalkthrough.run(self, arguments: arguments) }
            else { await host.prepare() }
        }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool { showSetup(); return true }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        if terminating { return .terminateNow }
        terminating = true
        timer?.invalidate(); panel?.close(); panel = nil
        if !host.ownsProcess { return .terminateNow }
        DispatchQueue.main.async {
            Task { await self.host.shutdown(); NSApp.reply(toApplicationShouldTerminate: true) }
        }
        return .terminateLater
    }
    func rebuildMenu() {
        guard let host else { return }
        statusItem.button?.title = host.phase == .failed ? " !" : ""
        let menu = NSMenu()
        let status = NSMenuItem(title: "Anyvia · " + host.title, action: nil, keyEquivalent: ""); status.isEnabled = false; menu.addItem(status)
        let open = NSMenuItem(title: "打开完整面板", action: #selector(openPanel), keyEquivalent: "o"); open.target = self; open.isEnabled = host.available; menu.addItem(open)
        let setup = NSMenuItem(title: "网关设置与连接引导…", action: #selector(showSetup), keyEquivalent: ","); setup.target = self; menu.addItem(setup)
        menu.addItem(.separator())
        let toggle = NSMenuItem(title: host.ownsProcess ? "停止网关" : "启动 / 重新连接", action: #selector(toggleGateway), keyEquivalent: ""); toggle.target = self
        toggle.isEnabled = !host.busy && host.phase != .external && host.phase != .stopping; menu.addItem(toggle)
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
    @objc func showSetup() { setupWindow.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true) }
    @objc func showData() { NSWorkspace.shared.open(host.home) }
    @objc func toggleGateway() { Task { if host.ownsProcess { await host.stop() } else { await host.start() } } }
    @objc func quitApp() { NSApp.terminate(nil) }
    @objc func openPanel() {
        Task {
            guard await host.probe() else { host.fail(DesktopFailure(message: "网关身份或就绪状态已变化，请重新连接。")); return }
            do { if panel == nil { panel = try OwnerPanel(host: host) }; panel?.show() }
            catch { host.fail(error) }
        }
    }
}

struct SetupView: View {
    @ObservedObject var host: GatewayHost
    var openPanel: () -> Void
    let blue = Color(red: 0.24, green: 0.49, blue: 0.82)
    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            HStack(alignment: .top, spacing: 16) {
                Image(systemName: "circle.hexagongrid.fill").font(.system(size: 42)).foregroundStyle(blue).padding(.top, 4)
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
                    Button("打开完整面板", action: openPanel).buttonStyle(.borderedProminent).tint(blue).keyboardShortcut(.defaultAction).accessibilityIdentifier("open-panel")
                    if host.ownsProcess { Button("停止网关") { Task { await host.stop() } }.accessibilityIdentifier("stop-gateway") }
                } else if host.ownsProcess {
                    Button("停止故障实例") { Task { await host.stop() } }.buttonStyle(.borderedProminent)
                } else {
                    Button(host.description == nil ? "初始化并启动" : "保存并启动 / 重试") { Task { await host.start() } }.buttonStyle(.borderedProminent).tint(blue).keyboardShortcut(.defaultAction).accessibilityIdentifier("start-gateway")
                    Button("保存设置") { Task { await host.saveSettings() } }.accessibilityIdentifier("save-settings")
                }
            }.disabled(host.busy || host.phase == .stopping)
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

@main enum AnyviaDesktopApp {
    @MainActor static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        let delegate = AppDelegate()
        app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    }
}
