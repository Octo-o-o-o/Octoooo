import Foundation
import SwiftUI
import OctoCore

private final class NoRedirectDelegate: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

@MainActor final class SurfaceStore: ObservableObject {
    @Published var items: [SyncItem] = []
    @Published var status = "尚未配对"
    @Published var pairingCode: String?
    @Published var scopes: Set<String> = []
    @Published var connected = false
    @Published var isMock = true
    @Published var error: String?
    @Published var lastSync: Date?
    @Published var pushStatus = "后台提醒尚未启用"
    @Published var lastEndpoint = UserDefaults.standard.string(forKey: "octoooo.endpoint") ?? ""
    var requestNotifications: (() -> Void)?
    var stopNotifications: (() -> Void)?
    var binding: DeviceCredentials? { credentials }
    private var pushOperation: Task<Void, Never>?
    private var pushToken: String?
    private var transport = URLSession(configuration: .ephemeral, delegate: NoRedirectDelegate(), delegateQueue: nil)
    private var cache = SyncCache()
    private var socket: URLSessionWebSocketTask?
    private var receiver: Task<Void, Never>?
    private var poller: Task<Void, Never>?
    private var syncing = false
    private var session = 0
    private var credentials: DeviceCredentials?
    private var endpoint: DeviceEndpoint?
    private var pendingID = ""
    let readonly: Bool
    let formFactor: String
    init(readonly: Bool = false, formFactor: String = "mobile") {
        self.readonly = readonly; self.formFactor = formFactor
        isMock = false
        connected = false
        status = "尚未配对"
    }
    var activities: [SyncItem] { items.filter { $0.kind == "activity" } }
    var sources: [SyncItem] { items.filter { $0.kind == "source" } }
    var usage: [SyncItem] { items.filter { $0.kind == "usage" } }
    func mock(state: String = "calm") {
        stop(); isMock = true; status = "合成演示 · 未连接真实来源"; connected = true
        scopes = readonly ? ["activity:view", "quota:view"] : ["activity:view", "activity:read", "quota:view"]
        let stamp = ISO8601DateFormatter().string(from: state == "stale" ? Date().addingTimeInterval(-600) : Date())
        items = [SyncItem(kind:"usage", id:"fixture-usage", value:.object(["provider":.string("Codex"), "account":.string("演示账号"), "window":.string("5 小时"), "value":state == "unknown" ? .null : .number(42), "observed_at":.string(stamp), "stale":.bool(state == "stale")]))]
        if state == "running" || state == "attention" {
            items.append(SyncItem(kind:"source", id:"fixture-source", value:.object(["status":.string(state == "attention" ? "needs_attention" : "running"), "title":.string("合成任务"), "source_observed_at":.string(stamp)])))
        }
        if state == "attention" {
            items.append(SyncItem(kind:"activity", id:"00000000-0000-4000-8000-000000000001", value:.object(["title":.string(readonly ? "有事项待查看" : "设计方案等待查看"), "body":.string(readonly ? "请在手机查看" : "合成来源已完成整理。查看内容后可显式标为已读。"), "status":.string("unread"), "read_at":.null])))
        }
        lastSync = Date()
    }
    func stop() {
        session += 1; transport.invalidateAndCancel(); transport = URLSession(configuration: .ephemeral, delegate: NoRedirectDelegate(), delegateQueue: nil); receiver?.cancel(); poller?.cancel(); socket?.cancel(with:.goingAway, reason:nil)
        receiver = nil; poller = nil; socket = nil; syncing = false; connected = false
        cache.invalidate(); items = []; scopes = []; pairingCode = nil; lastSync = nil
    }
    func clearPairing() async { await disablePush(clearPairing: true) }
    func disconnect() { pushToken = nil; stop(); credentials = nil; endpoint = nil; CredentialVault.clear(); status = "已清除本机配对" }
    func restoreIfPaired() {
        if CredentialVault.load() != nil { restore() }
        else { stop(); isMock = false; status = "尚未配对" }
    }
    func rememberEndpoint(_ text: String) {
        lastEndpoint = text
        UserDefaults.standard.set(text, forKey: "octoooo.endpoint")
    }
    enum VoiceOutcome { case text(String), confirm(AssistantReply), failed(String) }
    func ask(_ text: String) async -> VoiceOutcome {
        guard let credentials else { return .failed("尚未配对") }
        do {
            let reply = try await AssistantClient(timeout: 20).turn(
                credentials: credentials,
                conversationID: AssistantSettings.conversationID(),
                turnID: UUID().uuidString.lowercased(),
                text: text,
                channel: "device"
            )
            AssistantSettings.remember(conversationID: reply.conversation_id, titles: reply.items?.map(\.title) ?? [])
            if reply.status == "needs_confirmation" { return .confirm(reply) }
            return .text(reply.text)
        } catch let error as AssistantClientError {
            return .failed(assistantErrorText(error))
        } catch {
            return .failed("网关没有及时响应，请稍后再试")
        }
    }
    func confirmAssistant(_ reply: AssistantReply, option: String) async -> String {
        guard let credentials else { return "尚未配对" }
        do {
            let result = try await AssistantClient(timeout: 20).confirm(
                credentials: credentials,
                conversationID: reply.conversation_id,
                turnID: reply.turn_id,
                confirmationID: reply.confirmation?.id ?? "",
                option: option,
                channel: "device"
            )
            return result.text
        } catch let error as AssistantClientError {
            return assistantErrorText(error)
        } catch {
            return "网关没有及时响应，请稍后再试"
        }
    }
    func restore() {
        guard let saved = CredentialVault.load() else { stop(); isMock = false; status = "尚未配对"; return }
        connect(saved.endpoint, existing: saved)
    }
    func connect(_ text: String, existing: DeviceCredentials? = nil) {
        stop(); isMock = false; error = nil; credentials = nil
        #if DEBUG
        let allowLoopback = ProcessInfo.processInfo.arguments.contains("--mock-gateway")
        #else
        let allowLoopback = false
        #endif
        do { endpoint = try DeviceEndpoint(text, allowLoopback: allowLoopback) }
        catch { status = "地址无效"; self.error = "请输入 HTTPS 网关根地址"; return }
        rememberEndpoint(text)
        credentials = existing
        pendingID = existing?.deviceID ?? "apple-\(UUID().uuidString.lowercased())"
        let generation = session
        let task = transport.webSocketTask(with: endpoint!.socket); socket = task; task.resume()
        status = existing == nil ? "等待主人批准配对" : "正在验证设备授权"
        receiver = Task { [weak self] in
            guard let self else { return }
            do {
                if let existing { try await self.send(["type":"auth", "device_id":existing.deviceID, "token":existing.token, "protocol_version":"1.1.0", "capabilities":["device_profile", "presentation_tiers"]], task:task) }
                else { try await self.send(["type":"pair.request", "device_id":self.pendingID, "label":self.readonly ? "Anyvia Apple Watch" : "Anyvia Apple", "protocol_version":"1.1.0", "capabilities":["device_profile", "presentation_tiers"], "profile":["form_factor":self.formFactor, "occasion":"mixed", "mobility":"mobile", "presentation_cap":self.readonly ? "summary" : "full", "auth_class":self.readonly ? "weak" : "strong"]], task:task) }
                while !Task.isCancelled {
                    let message = try await task.receive()
                    guard generation == self.session else { return }
                    let data: Data
                    switch message { case .data(let d): data = d; case .string(let s): data = Data(s.utf8); @unknown default: continue }
                    let value = try JSONDecoder().decode(JSONValue.self, from:data)
                    await self.handle(value, generation:generation, task:task, endpointText:text)
                }
            } catch {
                guard generation == self.session, !Task.isCancelled else { return }
                self.cache.invalidate(); self.items = []; self.scopes = []; self.connected = false
                self.status = "连接中断 · 内容已清除"; self.poller?.cancel()
            }
        }
    }
    private func send(_ object: [String:Any], task: URLSessionWebSocketTask) async throws {
        let data = try JSONSerialization.data(withJSONObject:object)
        try await task.send(.data(data))
    }
    private func handle(_ value: JSONValue, generation: Int, task: URLSessionWebSocketTask, endpointText: String) async {
        switch value["type"].string {
        case "pairing.required": pairingCode = value["code"].string
        case "pairing.approved":
            guard let token = value["token"].string, let id = value["device_id"].string, id == pendingID else { return }
            let saved = DeviceCredentials(endpoint:endpointText, deviceID:id, token:token)
            do { try CredentialVault.save(saved) }
            catch { stop(); status = "设备凭据存储不可用（\((error as NSError).code)）"; return }
            credentials = saved; pairingCode = nil
            do { try await send(["type":"auth", "device_id":id, "token":token, "protocol_version":"1.1.0", "capabilities":["device_profile", "presentation_tiers"]], task:task) }
            catch { stop(); status = "配对已保存，请恢复本机连接" }
        case "auth.ok":
            if case .array(let values) = value["device"]["scopes"] { scopes = Set(values.compactMap(\.string)) }
            connected = true; status = "已连接 · 仅设备授权范围"
            if !readonly, !UserDefaults.standard.bool(forKey:"octoooo.push.enabled") { Task { await disablePush() } }
            else if let pushToken { Task { await registerPush(pushToken) } }
            poller?.cancel()
            poller = Task { [weak self] in
                while !Task.isCancelled {
                    guard let self, generation == self.session else { return }
                    await self.refresh()
                    try? await Task.sleep(for:.seconds(15))
                }
            }
        case "error":
            let code = value["code"].string
            if ["authorization_changed", "auth_failed", "device_revoked", "scope_denied"].contains(code ?? "") {
                let saved = credentials; stop()
                if code == "authorization_changed", let saved { connect(saved.endpoint, existing:saved) }
                else { credentials = nil; CredentialVault.clear(); status = "授权已失效，请重新配对" }
            } else { error = "请求未完成，请检查授权或重试" }
        case "activity.created", "activity.updated", "quota.updated", "sync": await refresh()
        default: break
        }
    }
    private func request(_ path: String, query: [URLQueryItem] = [], method: String = "GET", body: Data? = nil) async throws -> Data {
        guard let endpoint, let credentials else { throw URLError(.userAuthenticationRequired) }
        var r = URLRequest(url:endpoint.url(path:path, query:query)); r.httpMethod = method; r.timeoutInterval = 15
        r.httpBody = body
        if body != nil { r.setValue("application/json", forHTTPHeaderField:"Content-Type") }
        r.setValue("Bearer \(credentials.token)", forHTTPHeaderField:"Authorization")
        r.setValue(credentials.deviceID, forHTTPHeaderField:"x-octo-device-id")
        r.setValue("1.1.0", forHTTPHeaderField:"Octoooo-Protocol-Version")
        let (data, response) = try await transport.data(for:r)
        guard let response = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        if [401,403,409].contains(response.statusCode) { throw HTTPFailure(status:response.statusCode) }
        guard response.statusCode == 200 else { throw URLError(.badServerResponse) }
        return data
    }
    func pushAvailable() async -> Bool {
        guard !readonly, !isMock, connected else { pushStatus = "请先连接已配对的手机或平板"; return false }
        let generation = session
        do {
            let value = try JSONDecoder().decode(JSONValue.self, from: await request("/v2/device/push"))
            guard generation == session else { return false }
            if case .array(let providers) = value["configured"], providers.contains(.string("apns")) { return true }
            pushStatus = "核心尚未配置 APNs"; return false
        } catch { if generation == session { pushStatus = "无法核对后台提醒配置" }; return false }
    }
    private func pushRequest(_ binding: DeviceCredentials, method: String, body: Data? = nil) async throws -> Data {
        let remote = try DeviceEndpoint(binding.endpoint)
        var request = URLRequest(url:remote.url(path:"/v2/device/push")); request.httpMethod = method; request.httpBody = body; request.timeoutInterval = 15
        request.setValue("Bearer \(binding.token)", forHTTPHeaderField:"Authorization")
        request.setValue(binding.deviceID, forHTTPHeaderField:"x-octo-device-id")
        if body != nil { request.setValue("application/json", forHTTPHeaderField:"Content-Type") }
        let client = URLSession(configuration:.ephemeral, delegate:NoRedirectDelegate(), delegateQueue:nil)
        defer { client.finishTasksAndInvalidate() }
        let (data, response) = try await client.data(for:request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return data
    }
    func registerPush(_ token: String) async {
        guard UserDefaults.standard.bool(forKey:"octoooo.push.enabled") else { return }
        pushToken = token
        guard !readonly, !isMock, connected else { return }
        let generation = session
        let binding = credentials
        let previous = pushOperation
        let operation = Task { [weak self] in
            await previous?.value
            guard let self, let binding, generation == self.session, UserDefaults.standard.bool(forKey:"octoooo.push.enabled") else { return }
            do {
                let body = try JSONSerialization.data(withJSONObject:["provider":"apns", "token":token])
                _ = try await self.pushRequest(binding, method:"POST", body:body)
                if generation == self.session, UserDefaults.standard.bool(forKey:"octoooo.push.enabled") { self.pushStatus = "已注册 APNs · 实际到达待验证" }
            } catch { if generation == self.session, UserDefaults.standard.bool(forKey:"octoooo.push.enabled") { self.pushStatus = "APNs 注册未完成，请重试" } }
        }
        pushOperation = operation
        await operation.value
    }
    func disablePush(clearPairing: Bool = false) async {
        UserDefaults.standard.set(false, forKey:"octoooo.push.enabled")
        pushToken = nil
        stopNotifications?()
        let generation = session
        let binding = credentials
        if clearPairing { disconnect() }
        let previous = pushOperation
        let operation = Task { [weak self] in
            await previous?.value
            guard let self else { return }
            guard let binding else { self.pushStatus = "本机提醒已关闭"; return }
            do { _ = try await self.pushRequest(binding, method:"DELETE"); if generation == self.session { self.pushStatus = "后台提醒已取消注册" } }
            catch { if generation == self.session { self.pushStatus = "本机提醒已关闭；核心取消注册未完成" } }
        }
        pushOperation = operation
        await operation.value
    }
    func refresh() async {
        guard !isMock, connected, !syncing else { return }
        syncing = true; let generation = session; let epoch = cache.epoch
        defer { if generation == session { syncing = false } }
        do {
            if cache.cursor == nil {
                var next: String?
                repeat {
                    var query = [URLQueryItem(name:"limit", value:"50")]
                    if let next { query.append(URLQueryItem(name:"page", value:next)) }
                    let page = try JSONDecoder().decode(SnapshotPage.self, from:await request("/v2/sync/snapshot", query:query))
                    guard generation == session else { return }
                    guard cache.snapshot(page, epoch:epoch) else { items = []; throw URLError(.cannotParseResponse) }
                    next = page.next_page
                } while next != nil
            } else {
                var more = false
                repeat {
                    guard let cursor = cache.cursor else { break }
                    let page = try JSONDecoder().decode(DeltaPage.self, from:await request("/v2/sync/delta", query:[URLQueryItem(name:"cursor", value:cursor)]))
                    guard generation == session else { return }
                    guard cache.delta(page, epoch:epoch, requestedCursor:cursor) else { items = []; throw URLError(.cannotParseResponse) }
                    more = page.has_more
                } while more
            }
            guard generation == session else { return }
            items = cache.items; lastSync = Date(); status = "已同步 · 设备授权范围"
        } catch {
            guard generation == session else { return }
            cache.invalidate(); items = []; lastSync = nil
            if let failure = error as? HTTPFailure, failure.status != 409 {
                stop(); credentials = nil; CredentialVault.clear(); status = "授权失效，请重新配对"
            } else { status = "同步未完成 · 内容已清除，请重试" }
        }
    }
    func markRead(_ item: SyncItem) async { await updateReadState(item, dismiss:false) }
    func dismiss(_ item: SyncItem) async { await updateReadState(item, dismiss:true) }
    private func updateReadState(_ item: SyncItem, dismiss:Bool) async {
        guard !readonly, scopes.contains("activity:read"), item.kind == "activity" else { return }
        if isMock {
            items = items.map { current in
                guard current.key == item.key, case .object(var v) = current.value else { return current }
                if !dismiss { v["read_at"] = .string(ISO8601DateFormatter().string(from:Date())) }; v["status"] = .string(dismiss ? "dismissed" : "read")
                return SyncItem(kind:current.kind, id:current.id, value:.object(v))
            }; return
        }
        guard UUID(uuidString:item.id) != nil else { return }
        let generation = session
        let action = dismiss ? "dismiss" : "read"
        do { _ = try await request("/v1/activities/\(item.id)/\(action)", method:"POST"); guard generation == session else { return }; await refresh() }
        catch { guard generation == session else { return }; cache.invalidate(); items = []; self.error = "未确认读态更新，请重新同步" }
    }
}
private struct HTTPFailure: Error { let status: Int }
