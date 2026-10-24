import AppKit
import WebKit

struct PanelIdentity: Codable {
    var instance: String
    var id: String
    var token: String?
    var preferences: [String: String]?
}
@MainActor final class OwnerPanel: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate, NSWindowDelegate {
    static let preferenceKeys: Set<String> = ["octoooo.skin", "octoooo.eink", "octoooo.fontStep", "octoooo.deviceLabel", "octoooo.deskWidgets", "octoooo.pages"]
    let origin: URL
    let identityFile: URL
    var identity: PanelIdentity
    let window: NSWindow
    let webView: WKWebView
    var blockedNavigations = 0
    var filePickerRequests = 0
    var downloadRequests = 0
    var persistenceFailure: String?
    weak var host: GatewayHost?
    private var ownerToken = ""
    private let focused: Bool
    private var closed = false
    private var escapeMonitor: Any?
    private var openFullPanel: (() -> Void)?
    private var openSettings: (() -> Void)?
    var onClose: (() -> Void)?
    init(host: GatewayHost, focused: Bool = false, openFullPanel: (() -> Void)? = nil, openSettings: (() -> Void)? = nil) throws {
        self.focused = focused; self.openFullPanel = openFullPanel; self.openSettings = openSettings
        guard let description = host.description, let origin = URL(string: description.url), origin.host == "127.0.0.1", host.available else {
            throw DesktopFailure(message: "本机网关尚未通过实例核验。")
        }
        self.origin = origin
        identityFile = host.home.appendingPathComponent("desktop-device.json")
        if let data = try privateData(identityFile), let saved = try? JSONDecoder().decode(PanelIdentity.self, from: data), saved.instance == description.instance {
            identity = saved
            identity.preferences = saved.preferences?.filter { Self.preferenceKeys.contains($0.key) && $0.value.utf8.count <= 8192 }
        } else {
            identity = PanelIdentity(instance: description.instance, id: "web-desktop-" + UUID().uuidString.lowercased(), token: nil)
        }
        try writePrivateData(try JSONEncoder().encode(identity), identityFile)
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .nonPersistent()
        webView = WKWebView(frame: .zero, configuration: configuration)
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1180, height: 790), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        super.init()
        self.host = host
        ownerToken = host.ownerToken
        configuration.userContentController.add(self, name: "anyviaIdentity")
        configuration.userContentController.add(self, name: "anyviaReset")
        configuration.userContentController.add(self, name: "anyviaSettings")
        configuration.userContentController.add(self, name: "anyviaPreference")
        try updateBootstrap()
        webView.navigationDelegate = self; webView.uiDelegate = self
        window.title = focused ? "Anyvia · 现在" : "Anyvia · 完整面板"
        window.isReleasedWhenClosed = false; window.minSize = NSSize(width: 900, height: 650)
        window.contentView = webView; window.center()
        if focused {
            window.minSize = NSSize(width: 400, height: 560)
            window.setContentSize(NSSize(width: 520, height: 740)); window.center(); window.delegate = self
            escapeMonitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
                guard let self, event.window === self.window, event.keyCode == 53 else { return event }
                self.close(); return nil
            }
        }
        let accessory = NSTitlebarAccessoryViewController()
        let sample = NSButton(title: focused ? "打开完整面板" : "发送测试消息", target: self, action: focused ? #selector(openFull) : #selector(sendDemo))
        sample.bezelStyle = .rounded; sample.setAccessibilityIdentifier("send-demo")
        sample.frame = NSRect(x: 0, y: 0, width: 140, height: 30)
        accessory.view = sample; accessory.layoutAttribute = .right
        window.addTitlebarAccessoryViewController(accessory)
        var entry = URLComponents(url: origin.appendingPathComponent("owner"), resolvingAgainstBaseURL: false)!
        if focused { entry.queryItems = [URLQueryItem(name: "experience", value: "focus")] }
        webView.load(URLRequest(url: entry.url!))
    }
    private func updateBootstrap() throws {
        webView.configuration.userContentController.removeAllUserScripts()
        let literal: (Any) throws -> String = { value in
            String(data: try JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed, .sortedKeys]), encoding: .utf8)!
        }
        let source = """
        if (location.origin === \(try literal(origin.absoluteString)) && location.pathname === '/owner' && window.top === window) {
          Object.defineProperty(window, '__ANYVIA_DESKTOP__', {value: true});
          let credential = \(try literal(ownerToken));
          Object.defineProperty(window, '__ANYVIA_DESKTOP_BRIDGE__', {value: Object.freeze({
            takeOwnerToken: () => { const value = credential; credential = ''; return value; },
            reset: () => window.webkit.messageHandlers.anyviaReset.postMessage({action:'reset'}),
            openSettings: () => window.webkit.messageHandlers.anyviaSettings.postMessage({action:'settings'})
          })});
          const identityKey = 'anyvia.device.v1:' + location.origin;
          localStorage.setItem(identityKey, JSON.stringify({id: \(try literal(identity.id)), token: \(try literal(identity.token as Any? ?? NSNull()))}));
          localStorage.setItem('octoooo.deviceId', \(try literal(identity.id)));
          \(identity.token == nil ? "localStorage.removeItem('octoooo.deviceToken');" : "localStorage.setItem('octoooo.deviceToken', \(try literal(identity.token!)));")
          const preferences = \(try literal(identity.preferences ?? [:]));
          for (const [key,value] of Object.entries(preferences)) localStorage.setItem(key,value);
          const preferenceKeys = \(try literal(Self.preferenceKeys.sorted()));
          const put = Storage.prototype.setItem, remove = Storage.prototype.removeItem;
          const reportPreference = key => { if(preferenceKeys.includes(key)) window.webkit.messageHandlers.anyviaPreference.postMessage({key,value:localStorage.getItem(key)}); };
          const report = () => { try { const value=JSON.parse(localStorage.getItem(identityKey)); window.webkit.messageHandlers.anyviaIdentity.postMessage({id:value.id,token:value.token ?? null}); } catch {} };
          Storage.prototype.setItem = function(key,value) { put.call(this,key,value); if(this===localStorage) reportPreference(key); if(this===localStorage && key===identityKey) report(); };
          Storage.prototype.removeItem = function(key) { remove.call(this,key); if(this===localStorage) reportPreference(key); if(this===localStorage && key===identityKey) report(); };
        }
        """
        webView.configuration.userContentController.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }
    @objc func sendDemo() {
        Task {
            do { _ = try await host?.tool("cli", ["send", "欢迎使用 Anyvia：这是一条本机测试消息。", "--title", "本机连接已就绪"]) }
            catch {
                let alert = NSAlert(); alert.messageText = "测试消息未发送"; alert.informativeText = error.localizedDescription
                await alert.beginSheetModal(for: window)
            }
        }
    }
    func trusted(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme == "http" && url.host == origin.host && url.port == origin.port && url.path == "/owner" && url.user == nil && url.password == nil
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard !closed, ["anyviaIdentity", "anyviaReset", "anyviaPreference", "anyviaSettings"].contains(message.name), message.frameInfo.isMainFrame, trusted(message.frameInfo.request.url), trusted(webView.url),
              message.frameInfo.securityOrigin.protocol == "http", message.frameInfo.securityOrigin.host == "127.0.0.1",
              message.frameInfo.securityOrigin.port == origin.port,
              let body = message.body as? [String: Any] else { return }
        if message.name == "anyviaSettings" { guard Set(body.keys) == ["action"], body["action"] as? String == "settings" else { return }; openSettings?(); return }
        var nextIdentity = identity
        if message.name == "anyviaPreference" {
            guard Set(body.keys) == ["key", "value"], let key = body["key"] as? String, Self.preferenceKeys.contains(key) else { return }
            var preferences = identity.preferences ?? [:]
            if let value = body["value"] as? String, value.utf8.count <= 8192 { preferences[key] = value }
            else if body["value"] is NSNull { preferences.removeValue(forKey: key) }
            else { return }
            guard preferences != identity.preferences else { return }
            nextIdentity.preferences = preferences
        } else if message.name == "anyviaReset" {
            guard Set(body.keys) == ["action"], body["action"] as? String == "reset" else { return }
            nextIdentity.id = "web-desktop-" + UUID().uuidString.lowercased(); nextIdentity.token = nil
        } else {
            guard Set(body.keys) == ["id", "token"], body["id"] as? String == identity.id else { return }
            if let token = body["token"] as? String, token.count >= 16 && token.count <= 256 { nextIdentity.token = token }
            else if body["token"] is NSNull { nextIdentity.token = nil }
            else { return }
        }
        do {
            try writePrivateData(try JSONEncoder().encode(nextIdentity), identityFile)
            identity = nextIdentity
            try updateBootstrap()
            if message.name == "anyviaReset" { webView.reload() }
        } catch {
            if persistenceFailure == nil {
                persistenceFailure = "面板连接信息未能保存，下次需要重新连接。"
                host?.message = persistenceFailure!
                let alert = NSAlert(); alert.messageText = "连接信息未保存"; alert.informativeText = persistenceFailure!
                alert.beginSheetModal(for: window, completionHandler: nil)
            }
        }
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.shouldPerformDownload, navigationAction.sourceFrame.isMainFrame,
           trusted(navigationAction.sourceFrame.request.url), trusted(webView.url),
           navigationAction.request.url?.absoluteString.hasPrefix("blob:" + origin.absoluteString + "/") == true {
            decisionHandler(.download); return
        }
        guard navigationAction.targetFrame?.isMainFrame == true, trusted(navigationAction.request.url) else {
            blockedNavigations += 1; decisionHandler(.cancel); return
        }
        decisionHandler(.allow)
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        decisionHandler(navigationResponse.isForMainFrame && trusted(navigationResponse.response.url) ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        blockedNavigations += 1; return nil
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        guard frame.isMainFrame && trusted(frame.request.url) else { completionHandler(); return }
        let alert = NSAlert(); alert.messageText = String(message.prefix(500)); alert.beginSheetModal(for: window) { _ in completionHandler() }
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        guard frame.isMainFrame && trusted(frame.request.url) else { completionHandler(false); return }
        let alert = NSAlert(); alert.messageText = String(message.prefix(500)); alert.addButton(withTitle: "确认"); alert.addButton(withTitle: "取消")
        alert.beginSheetModal(for: window) { completionHandler($0 == .alertFirstButtonReturn) }
    }
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard frame.isMainFrame && trusted(frame.request.url) && trusted(webView.url) else { completionHandler(nil); return }
        filePickerRequests += 1
        let picker = NSOpenPanel(); picker.canChooseDirectories = false; picker.canChooseFiles = true
        picker.allowsMultipleSelection = parameters.allowsMultipleSelection
        picker.beginSheetModal(for: window) { response in completionHandler(response == .OK ? picker.urls : nil) }
    }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        guard trusted(webView.url) else { completionHandler(nil); return }
        downloadRequests += 1
        let picker = NSSavePanel(); picker.nameFieldStringValue = URL(fileURLWithPath: suggestedFilename).lastPathComponent
        picker.beginSheetModal(for: window) { response in completionHandler(response == .OK ? picker.url : nil) }
    }
    private var pendingConsent: String?
    func openDeviceAuthorization() { pendingConsent = "o-devices"; if !webView.isLoading { navigatePendingConsent() } }
    func showForDeviceAuthorization() {
        if window.isMiniaturized { window.deminiaturize(nil) }; window.makeKeyAndOrderFront(nil)
        if #available(macOS 14.0, *) { NSApp.activate() } else { NSApp.activate(ignoringOtherApps: true) }
        if !NSApp.isActive { NSApp.requestUserAttention(.informationalRequest) }
    }
    func openCurrentMatter() { pendingConsent = "o-now"; if !webView.isLoading { navigatePendingConsent() } }
    func openMcpConsent(_ id: String) {
        guard UUID(uuidString: id) != nil, !closed else { return }
        pendingConsent = "mcp-consent=" + id
        if !webView.isLoading { navigatePendingConsent() }
    }
    private func navigatePendingConsent() {
        guard let id = pendingConsent, trusted(webView.url), !closed else { return }
        pendingConsent = nil
        webView.evaluateJavaScript("location.hash = '\(id)';" + (id == "o-devices" ? "window.dispatchEvent(new Event('anyvia:device-authorization'))" : ""))
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { navigatePendingConsent() }
    func show() { window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true) }
    @objc private func openFull() { let action = openFullPanel; close(); action?() }
    func windowDidResignKey(_ notification: Notification) { if focused { close() } }
    func windowWillClose(_ notification: Notification) { if focused { close() } }
    func close() {
        guard !closed else { return }; closed = true
        if let escapeMonitor { NSEvent.removeMonitor(escapeMonitor); self.escapeMonitor = nil }
        webView.stopLoading(); webView.configuration.userContentController.removeAllUserScripts()
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "anyviaIdentity")
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "anyviaReset")
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "anyviaSettings")
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "anyviaPreference")
        window.close(); webView.loadHTMLString("", baseURL: nil)
        onClose?()
    }
}
