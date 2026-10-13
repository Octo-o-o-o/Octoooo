import XCTest
@testable import OctoCore

final class AssistantURLProtocol: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var handler: ((URLRequest) throws -> (Int, Data))?
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        do {
            let (status, data) = try Self.handler!(request)
            let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": "application/json"])!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: data)
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }
    override func stopLoading() {}
}

final class AssistantClientTests: XCTestCase {
    private func client() -> AssistantClient {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [AssistantURLProtocol.self]
        return AssistantClient(session: URLSession(configuration: configuration), timeout: 7)
    }

    func testTurnDecodesSpeechAndSendsDeviceHeadersWithoutLeakingTokenInBody() async throws {
        let credentials = DeviceCredentials(endpoint: "https://example.org", deviceID: "apple-1", token: "secret-token-value")
        AssistantURLProtocol.handler = { request in
            XCTAssertEqual(request.url?.path, "/v1/assistant/turns")
            XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer secret-token-value")
            XCTAssertEqual(request.value(forHTTPHeaderField: "x-octo-device-id"), "apple-1")
            let payload = requestBody(request)
            let body = try JSONSerialization.jsonObject(with: payload) as! [String: String]
            XCTAssertEqual(body["text"], "查看未读事项")
            XCTAssertEqual(body["channel"], "siri")
            XCTAssertNil(body["token"])
            let json = """
            {"type":"assistant.reply","conversation_id":"00000000-0000-4000-8000-000000000001","turn_id":"00000000-0000-4000-8000-000000000002","status":"completed","intent":"activities.unread","text":"现在没有未读事项。","speech":"现在没有未读事项。"}
            """
            return (200, Data(json.utf8))
        }
        let reply = try await client().turn(credentials: credentials, conversationID: "00000000-0000-4000-8000-000000000001", turnID: "00000000-0000-4000-8000-000000000002", text: "查看未读事项", channel: "siri")
        XCTAssertEqual(reply.spoken, "现在没有未读事项。")
        XCTAssertEqual(reply.status, "completed")
    }

    func testSpeechFallsBackToTruncatedText() throws {
        let json = """
        {"type":"assistant.reply","conversation_id":"00000000-0000-4000-8000-000000000001","turn_id":"00000000-0000-4000-8000-000000000002","status":"completed","text":"屏幕上的完整长文案"}
        """
        let reply = try JSONDecoder().decode(AssistantReply.self, from: Data(json.utf8))
        XCTAssertEqual(reply.spoken, "屏幕上的完整长文案")
        XCTAssertTrue(truncateUtf8(String(repeating: "项", count: 200), 300).lengthOfBytes(using: .utf8) <= 300)
        XCTAssertLessThanOrEqual(AssistantReply.spoken(speech: String(repeating: "项", count: 200), text: "fallback").lengthOfBytes(using: .utf8), 300)
        XCTAssertFalse(PresentationCapability.cloudSpeechAllowed(channel: "siri"))
        XCTAssertEqual(PresentationCapability.watchAudio, "unsupported")
    }

    func testMapsUnauthorizedForbiddenTimeoutAndRateLimit() async {
        let credentials = DeviceCredentials(endpoint: "https://example.org", deviceID: "apple-1", token: "secret-token-value")
        AssistantURLProtocol.handler = { _ in (401, Data("{}".utf8)) }
        await XCTAssertAsyncThrows(try await client().turn(credentials: credentials, conversationID: "00000000-0000-4000-8000-000000000001", turnID: "00000000-0000-4000-8000-000000000002", text: "查看未读事项", channel: "siri")) {
            XCTAssertEqual($0 as? AssistantClientError, .unauthorized)
        }
        AssistantURLProtocol.handler = { _ in (403, Data("{}".utf8)) }
        await XCTAssertAsyncThrows(try await client().turn(credentials: credentials, conversationID: "00000000-0000-4000-8000-000000000001", turnID: "00000000-0000-4000-8000-000000000002", text: "查看未读事项", channel: "siri")) {
            XCTAssertEqual($0 as? AssistantClientError, .forbidden)
        }
        AssistantURLProtocol.handler = { _ in (429, Data("{}".utf8)) }
        await XCTAssertAsyncThrows(try await client().turn(credentials: credentials, conversationID: "00000000-0000-4000-8000-000000000001", turnID: "00000000-0000-4000-8000-000000000002", text: "查看未读事项", channel: "siri")) {
            XCTAssertEqual($0 as? AssistantClientError, .rateLimited)
        }
        AssistantURLProtocol.handler = { _ in throw URLError(.timedOut) }
        await XCTAssertAsyncThrows(try await client().turn(credentials: credentials, conversationID: "00000000-0000-4000-8000-000000000001", turnID: "00000000-0000-4000-8000-000000000002", text: "查看未读事项", channel: "siri")) {
            XCTAssertEqual($0 as? AssistantClientError, .timeout)
        }
        XCTAssertEqual(assistantErrorText(.forbidden), "授权不足")
        XCTAssertEqual(assistantErrorText(.failed(code: "ambiguous_target", message: "x")), "请说清第几条")
    }

    func testSettingsDoNotStoreToken() {
        final class Storage: AssistantSettingsStorage { var data: Data?; func read() -> Data? { data }; func write(_ value: Data) { data = value } }
        let storage = Storage(); AssistantSettings.testStorage = storage
        defer { AssistantSettings.testStorage = nil }
        AssistantSettings.setAllowLockScreenActions(true)
        AssistantSettings.remember(conversationID: "00000000-0000-4000-8000-000000000001", titles: ["事项"])
        XCTAssertTrue(AssistantSettings.allowLockScreenActions)
        XCTAssertFalse(String(data: storage.data ?? Data(), encoding: .utf8)?.contains("secret-token-value") ?? true)
        let standard = String(describing: UserDefaults.standard.dictionaryRepresentation())
        XCTAssertFalse(standard.contains("secret-token-value"))
        if let suite = UserDefaults(suiteName: AssistantSettings.suiteName) {
            XCTAssertFalse(String(describing: suite.dictionaryRepresentation()).contains("secret-token-value"))
        }
    }

    func testSpeechQueuesClampZeroCapacityAndStayBounded() {
        var inbox = SpeechInbox(limit: 0)
        let first = SpeechCue.hitl(jobID: "first", clientGeneration: 1, generation: 1)
        let second = SpeechCue.hitl(jobID: "second", clientGeneration: 1, generation: 1)
        inbox.push(first)
        inbox.push(second)
        XCTAssertEqual(inbox.drain(), [second])
        var admission = HitlAdmission(limit: 0)
        XCTAssertFalse(admission.offer("first"))
        XCTAssertFalse(admission.offer("second"))
        XCTAssertEqual(admission.baseline(["historical", "second"]), ["second"])
        XCTAssertFalse(admission.offer("historical"))
        admission.reset()
        XCTAssertFalse(admission.ready)
        XCTAssertTrue(admission.pending.isEmpty)
    }

    func testSpriteClockAndSpeechCueDoNotTreatManualAsAutomatic() {
        let energy = [0.01, 0.10, 0.40]
        XCTAssertEqual(SpriteClock.pose(positionMs: 40, hopMs: 20, energies: energy, mouthImages: false, playing: true), .idle)
        XCTAssertEqual(SpriteClock.pose(positionMs: 20, hopMs: 20, energies: energy, mouthImages: true, playing: true), .mouthHalf)
        XCTAssertEqual(SpriteClock.pose(positionMs: 40, hopMs: 20, energies: energy, mouthImages: true, playing: true), .mouthOpen)
        XCTAssertEqual(SpriteClock.pose(positionMs: 40, hopMs: 20, energies: energy, mouthImages: true, playing: false), .mouthClosed)
        let turn = "22222222-2222-4222-8222-222222222222"
        let auto = SpeechCue.decode(.object([
            "type": .string("presentation.speech"),
            "intent": .string("auto"),
            "generation": .number(3),
            "opaque_ref": .string(String(repeating: "a", count: 32)),
            "origin": .object(["turn": .string(turn), "result_kind": .string("reply")]),
        ]))
        XCTAssertEqual(auto, .auto(turn: turn, resultKind: "reply", opaqueRef: String(repeating: "a", count: 32), generation: 3))
        XCTAssertEqual(SpeechCue.autoNonce(turn: turn, resultKind: "reply"), "ar22222222222242228222222222222222")
        let hitl = SpeechCue.decode(.object([
            "type": .string("presentation.speech"),
            "intent": .string("hitl"),
            "job_id": .string("job-1"),
            "client_generation": .number(0),
            "generation": .number(1),
        ]))
        XCTAssertEqual(hitl, .hitl(jobID: "job-1", clientGeneration: 0, generation: 1))
        XCTAssertNil(SpeechCue.decode(.object(["type": .string("assistant.reply"), "intent": .string("manual")])))
        XCTAssertEqual(SpeechHandoff.terminal(claimed: false, started: false), "cancel")
        XCTAssertEqual(SpeechHandoff.terminal(claimed: false, started: true), "playback_cancelled")
        XCTAssertEqual(SpeechHandoff.terminal(claimed: true, started: true), "play")
    }

    func testSpeechInboxKeepsEventsThatASingleSerialChangeWouldCoalesce() {
        var inbox = SpeechInbox(limit: 2)
        inbox.push(.hitl(jobID: "one", clientGeneration: 0, generation: 1))
        inbox.push(.hitl(jobID: "two", clientGeneration: 0, generation: 1))
        inbox.push(.hitl(jobID: "three", clientGeneration: 0, generation: 1))
        let drained = inbox.drain()
        XCTAssertEqual(drained.map { if case .hitl(let id, _, _) = $0 { return id } else { return "" } }, ["two", "three"])
        XCTAssertTrue(inbox.drain().isEmpty)
        var hitl = HitlAdmission(limit: 2)
        XCTAssertFalse(hitl.offer("live"))
        XCTAssertFalse(hitl.baseline(["old", "live"]).contains("old"))
        XCTAssertEqual(hitl.baseline([]), [])
        var failed = HitlAdmission()
        XCTAssertFalse(failed.offer("during"))
        XCTAssertFalse(failed.ready)
        XCTAssertEqual(failed.pending, ["during"])
    }
}

private func requestBody(_ request: URLRequest) -> Data {
    if let body = request.httpBody { return body }
    guard let stream = request.httpBodyStream else { return Data() }
    stream.open()
    defer { stream.close() }
    var data = Data()
    let buffer = UnsafeMutablePointer<UInt8>.allocate(capacity: 1024)
    defer { buffer.deallocate() }
    while stream.hasBytesAvailable {
        let count = stream.read(buffer, maxLength: 1024)
        if count <= 0 { break }
        data.append(buffer, count: count)
    }
    return data
}

private func XCTAssertAsyncThrows<T>(_ expression: @autoclosure () async throws -> T, _ message: (Error) -> Void) async {
    do {
        _ = try await expression()
        XCTFail("expected throw")
    } catch { message(error) }


}
