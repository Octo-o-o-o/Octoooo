import Foundation

public struct AssistantClient: Sendable {
    public var session: URLSession
    public var timeout: TimeInterval

    public init(session: URLSession = URLSession(configuration: .ephemeral), timeout: TimeInterval = 7) {
        self.session = session
        self.timeout = timeout
    }

    public func turn(credentials: DeviceCredentials, conversationID: String, turnID: String, text: String, channel: String) async throws -> AssistantReply {
        try await post(credentials: credentials, path: "/v1/assistant/turns", body: [
            "conversation_id": conversationID, "turn_id": turnID, "text": text, "channel": channel,
        ], decode: AssistantReply.self)
    }

    public func confirm(credentials: DeviceCredentials, conversationID: String, turnID: String, confirmationID: String, option: String, channel: String) async throws -> AssistantActionResult {
        try await post(credentials: credentials, path: "/v1/assistant/confirmations", body: [
            "conversation_id": conversationID, "turn_id": turnID, "confirmation_id": confirmationID, "option": option, "channel": channel,
        ], decode: AssistantActionResult.self)
    }

    private func post<T: Decodable>(credentials: DeviceCredentials, path: String, body: [String: String], decode: T.Type) async throws -> T {
        let endpoint: DeviceEndpoint
        do { endpoint = try DeviceEndpoint(credentials.endpoint, allowLoopback: true) }
        catch { throw AssistantClientError.transport }
        var request = URLRequest(url: endpoint.url(path: path))
        request.httpMethod = "POST"
        request.timeoutInterval = timeout
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(credentials.token)", forHTTPHeaderField: "Authorization")
        request.setValue(credentials.deviceID, forHTTPHeaderField: "x-octo-device-id")
        request.setValue("1.1.0", forHTTPHeaderField: "Octoooo-Protocol-Version")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch let error as URLError where error.code == .timedOut {
            throw AssistantClientError.timeout
        } catch {
            throw AssistantClientError.transport
        }
        guard let http = response as? HTTPURLResponse else { throw AssistantClientError.transport }
        if http.statusCode == 401 { throw AssistantClientError.unauthorized }
        if http.statusCode == 403 { throw AssistantClientError.forbidden }
        if http.statusCode == 429 { throw AssistantClientError.rateLimited }
        if http.statusCode == 400 {
            throw AssistantClientError.failed(code: "bad_request", message: "请求无效")
        }
        guard http.statusCode == 200 else { throw AssistantClientError.transport }
        do { return try JSONDecoder().decode(T.self, from: data) }
        catch { throw AssistantClientError.transport }
    }
}

public func assistantErrorText(_ error: AssistantClientError) -> String {
    switch error {
    case .unpaired: return "Anyvia 尚未配对，请先在 App 内完成配对"
    case .timeout: return "网关没有及时响应，请稍后再试"
    case .unauthorized: return "尚未配对或授权已撤销"
    case .forbidden: return "授权不足"
    case .rateLimited: return "请求太频繁，请稍后再试"
    case .failed(let code, let message):
        if code == "not_found" || code == "ambiguous_target" { return "请说清第几条" }
        if code == "forbidden" { return "授权不足" }
        return message
    case .transport: return "网关没有及时响应，请稍后再试"
    }
}
