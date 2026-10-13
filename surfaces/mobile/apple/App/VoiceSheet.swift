#if os(iOS)
import AVFoundation
import Speech
import SwiftUI
import OctoCore

struct VoiceSheet: View {
    @ObservedObject var store: SurfaceStore
    @ObservedObject var media: DisplayMedia
    @ObservedObject var stage: PresentationRuntime
    @Environment(\.dismiss) private var dismiss
    @State private var projectMode = false
    @State private var draft = ""
    @State private var reply = ""
    @State private var status = "想了解哪项任务？"
    @State private var listening = false
    @State private var busy = false
    @State private var pending: AssistantReply?
    @State private var recognizer = SpeechCapture()

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 20) {
                Picker("提问对象", selection: $projectMode) {
                    Text("问 Anyvia").tag(false)
                    Text(store.voiceTaskKey == nil ? "问项目" : "继续此任务").tag(true)
                }.pickerStyle(.segmented).disabled(listening || busy || store.voiceTaskKey != nil)
                if projectMode {
                    ProjectQuestionView(store: store, media: media).id(store.agentPendingKey(scope: store.voiceTaskKey ?? "global"))
                } else {
                Text(status).font(.title2.weight(.semibold))
                if let frame = stage.frame {
                    Image(uiImage: frame)
                        .resizable()
                        .frame(width: 96, height: 96)
                        .accessibilityLabel("当前形象")
                        .accessibilityIdentifier("voice-avatar")
                }
                Button(stage.avatarConfigurable ? (stage.avatarDesired ? "形象开" : "形象关") : "形象由主人端设置") { Task { await stage.toggleAvatar() } }
                    .disabled(!stage.avatarConfigurable)
                    .accessibilityIdentifier("voice-avatar-toggle")
                Text(stage.avatarNote).font(.footnote).foregroundStyle(.secondary)
                if !reply.isEmpty {
                    ScrollView {
                        Text(reply).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .anyviaGlass(cornerRadius: 20)
                    .padding(4)
                }
                if !reply.isEmpty && pending == nil {
                    Button("朗读回复（可能计费）") { Task { await stage.speakManual(store) } }
                        .disabled(busy || listening)
                }
                if let pending {
                    HStack {
                        Button("确认") { Task { await confirm(pending, "confirm") } }.buttonStyle(.borderedProminent)
                        Button("取消") { Task { await confirm(pending, "cancel") } }
                    }
                }
                HStack(spacing: 12) {
                    TextField("查看任务、未读事项或用量", text: $draft, axis: .vertical)
                        .textFieldStyle(.roundedBorder)
                        .lineLimit(3...6)
                        .accessibilityIdentifier("voice-text")
                    Button {
                        Task { await capture() }
                    } label: {
                        Image(systemName: listening ? "stop.circle.fill" : "mic.circle.fill")
                            .font(.largeTitle)
                    }
                    .accessibilityIdentifier("voice-mic")
                    .disabled(busy)
                }
                Button("提问") { Task { await ask() } }
                    .buttonStyle(.borderedProminent)
                    .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || busy || listening)
                    .accessibilityIdentifier("voice-send")
                Text("口述后请确认文字再发送，不会自动提交识别结果。朗读这页文字回复会另行合成，可能计费。")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Spacer()
                }
            }
            .padding(24)
            .navigationTitle("问 Anyvia")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("完成") { dismiss() }.accessibilityIdentifier("voice-cancel") } }
        }
        .onAppear { projectMode = store.voiceTaskKey != nil }
        .onDisappear { stage.stop(); media.setRecording(false); _ = recognizer.stop(); store.voiceTaskKey = nil }
    }

    private func capture() async {
        if listening {
            listening = false
            media.setRecording(false)
            busy = true
            draft = await recognizer.finish()
            busy = false
            return
        }
        do {
            try await recognizer.start()
            listening = true
            stage.stop()
            AudioCoordinator.shared.claim(.recording)
            media.setRecording(true)
            status = "正在听写"
        } catch {
            status = "无法开始听写，请直接输入"
        }
    }

    private func ask() async {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !busy, !listening else { return }
        stage.stop()
        busy = true
        status = "正在处理"
        switch await store.ask(text) {
        case .text(let value):
            reply = value
            status = "已完成"
            pending = nil

        case .confirm(let value):
            reply = value.text
            pending = value
            status = "需要你确认"
        case .failed(let value):
            reply = value
            status = "没有完成"
            pending = nil
        }
        busy = false
    }

    private func confirm(_ value: AssistantReply, _ option: String) async {
        busy = true
        reply = await store.confirmAssistant(value, option: option)
        pending = nil
        status = option == "confirm" ? "已完成" : "已取消"
        busy = false
    }
}

@MainActor
final class SpeechCapture {
    private var recognizer = SFSpeechRecognizer(locale: Locale(identifier: "zh-CN"))
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private let engine = AVAudioEngine()
    private var transcript = ""
    private var finalText: CheckedContinuation<String, Never>?
    private var finishTimeout: Task<Void, Never>?
    private var captureGeneration = 0

    func start() async throws {
        let granted = await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
        }
        guard granted == .authorized else { throw URLError(.userAuthenticationRequired) }
        guard recognizer?.isAvailable == true else { throw URLError(.cannotConnectToHost) }
        captureGeneration += 1
        let generation = captureGeneration
        transcript = ""
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        self.request = request
        let session = AVAudioSession.sharedInstance()
        AudioCoordinator.shared.claim(.recording)
        try session.setCategory(.playAndRecord, mode: .measurement, options: [.duckOthers, .allowBluetooth])
        try session.setActive(true, options: .notifyOthersOnDeactivation)
        let input = engine.inputNode
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0)) { buffer, _ in
            request.append(buffer)
        }
        engine.prepare()
        try engine.start()
        task = recognizer?.recognitionTask(with: request) { [weak self] result, error in
            let text = result?.bestTranscription.formattedString
            let finished = result?.isFinal == true || error != nil
            Task { @MainActor [weak self] in
                guard let self, self.captureGeneration == generation else { return }
                if let text { self.transcript = text }
                if finished, self.finalText != nil { _ = self.stop() }
            }
        }
    }

    func finish() async -> String {
        request?.endAudio()
        engine.stop()
        return await withCheckedContinuation { continuation in
            finalText = continuation
            finishTimeout = Task { @MainActor [weak self] in
                try? await Task.sleep(for: .milliseconds(1500))
                if !Task.isCancelled { _ = self?.stop() }
            }
        }
    }
    func stop() -> String {
        captureGeneration += 1
        finishTimeout?.cancel(); finishTimeout = nil
        let waiter = finalText; finalText = nil
        waiter?.resume(returning: transcript)
        request?.endAudio()
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        task?.cancel()
        request = nil
        task = nil
        AudioCoordinator.shared.release(.recording)
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        return transcript
    }
}

struct ProjectQuestionView: View {
    @ObservedObject var store: SurfaceStore
    @ObservedObject var media: DisplayMedia
    let initialSession: String
    init(store: SurfaceStore, media: DisplayMedia, initialSession: String = "") {
        self.store = store; self.media = media; self.initialSession = initialSession
        _session = State(initialValue: initialSession)
    }
    @State private var projects: [JSONValue] = []
    @State private var sessions: [JSONValue] = []
    @State private var project = ""
    @State private var session = ""
    @State private var draft = ""
    @State private var status = "正在读取已授权项目"
    @State private var messages: [JSONValue] = []
    @State private var pending: [String: JSONValue]?
    @State private var busy = false
    @State private var listening = false
    @State private var speech = SpeechCapture()
    @State private var steer: JSONValue?
    @State private var steerExpected = ""
    @State private var canSteer = false
    @State private var paused = false
    @State private var pendingKey: String?
    private func list(_ value: JSONValue, _ key: String) -> [JSONValue] {
        if case .array(let values) = value[key] { return values }; return []
    }
    private var selected: JSONValue? { projects.first { $0.text("id") == project } }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text(status).font(.callout)
                if !store.connected && !store.isMock {
                    Button("重新连接") { store.restoreIfPaired() }
                }
                if project.isEmpty && !projects.isEmpty {
                    Text("请先点击下方项目，再发送问题。")
                        .font(.callout).foregroundStyle(.secondary)
                }
                if store.voiceTaskKey == nil && session.isEmpty {
                    ForEach(projects.indices, id: \.self) { i in
                        Button((project == projects[i].text("id") ? "✓ " : "") + projects[i].text("name")) { project = projects[i].text("id") }
                            .disabled(busy || listening || pending != nil)
                            .accessibilityIdentifier("project-choice")
                    }
                    ForEach(sessions.indices, id: \.self) { i in
                        let s = sessions[i]
                        Button("继续：" + s.text("title")) { store.agentConversationID = s.text("id") }
                            .disabled(busy || listening || pending != nil)
                    }
                }
                if let selected { Text(selected.text("name") + " · Codex · " + (session.isEmpty ? "新会话" : "继续原会话")) }
                TextField("核对转写或输入问题", text: $draft, axis: .vertical).lineLimit(3...8)
                    .textFieldStyle(.roundedBorder).disabled(busy || listening || pending != nil)
                    .accessibilityIdentifier("project-question")
                HStack {
                    Button(listening ? "结束录音" : "语音输入") {
                        Task {
                            if listening { busy = true; draft = await speech.finish(); listening = false; media.setRecording(false); busy = false }
                            else {
                                do { try await speech.start(); listening = true; media.setRecording(true) }
                                catch { status = "无法开始听写，请直接输入" }
                            }
                        }
                    }.disabled(busy || project.isEmpty || pending != nil)
                    Button(pending != nil ? "核对并重试原请求" : session.isEmpty ? "新建会话并发送" : "发送（忙时排队）") { Task { await send() } }
                        .disabled(busy || listening || (pending == nil && (draft.isEmpty || project.isEmpty)))
                        .accessibilityIdentifier("project-send")
                }
                    if let pending {
                        Text("提交结果尚未确认，请重试原请求或稍后回来核对。关闭页面会保留请求，不代表撤回。请求 " + (pending["request_id"]?.string ?? ""))
                            .font(.caption).accessibilityIdentifier("project-pending-retained")
                    }
                Text("关闭页面不会停止已提交的任务。新会话使用只读文件沙箱；其他工具权限仍由原生实例配置决定。").font(.caption).foregroundStyle(.secondary)
                if !session.isEmpty && store.voiceTaskKey == nil && initialSession.isEmpty {
                    Button("另开新会话") { session = ""; messages = []; draft = "" }.disabled(busy || listening || pending != nil)
                }
                ForEach(messages.indices, id: \.self) { i in
                    let m = messages[i]
                    Divider()
                    Text(m.text("text"))
                    Text(stateLabel(m)).font(.caption)
                    if !m.text("result").isEmpty { Text(m.text("result")) }
                    if m.text("state") == "queued" {
                        HStack {
                            if paused { Button("恢复队列") { Task { await action(m, "resume") } } }
                            Button("优先下一条") { Task { await action(m, "promote") } }.accessibilityIdentifier("project-promote")
                            Button("撤回") { Task { await action(m, "cancel") } }
                            if canSteer && messages.contains(where: { $0.text("state") == "delivered" }) {
                                Button("立即补充") {
                                    steerExpected = messages.last(where: { $0.text("state") == "delivered" })?.text("native_turn") ?? ""
                                    steer = m
                                }
                            }
                        }.disabled(busy)
                    }
                }
            }
        }
        .task(id: store.connected) {
            guard store.connected || store.isMock else { status = "连接中断，恢复连接后将重新读取会话。"; return }
            do {
                let catalog = try await store.agentRequest("catalog")
                projects = list(catalog, "projects"); sessions = list(catalog, "sessions")
                if !initialSession.isEmpty {
                    if let target = sessions.first(where: { $0.text("id") == initialSession }) {
                        project = target.text("project_id"); status = "在此查看回答并继续提问；执行中默认排队。"
                    } else { status = "会话暂不可用，请检查连接与授权。" }
                } else if let key = store.voiceTaskKey {
                    if let target = sessions.first(where: { $0.text("source_key") == key }) {
                        project = target.text("project_id"); session = target.text("id"); status = "继续所选任务的原会话"
                    } else { status = "此任务目前仅能查看，尚未连接原会话控制通道。" }
                } else { status = projects.isEmpty ? "尚无项目提问授权，请在主人端登记项目和控制实例。" : "选择项目，核对文字后发送。" }
                pendingKey = store.agentPendingKey(scope: initialSession.isEmpty ? (store.voiceTaskKey ?? "global") : initialSession)
                if let saved = store.savedAgentRequest(key: pendingKey) {
                    pending = saved; draft = saved["text"]?.string ?? ""
                    session = saved["session_id"]?.string ?? ""
                    project = saved["project_id"]?.string ?? sessions.first(where: { $0.text("id") == session })?.text("project_id") ?? ""
                    status = "有一条提交结果需要核对；重试会复用原请求ID。"
                }
            } catch { status = "项目列表不可用，请检查连接与控制授权。" }
        }
        .task(id: session) {
            guard !session.isEmpty else { return }
            while !Task.isCancelled {
                do { try await refresh() }
                catch { if Task.isCancelled { return }; status = "队列暂不可用，请检查连接与授权。"; messages = [] }
                do { try await Task.sleep(for: .seconds(2)) } catch { return }
            }
        }
        .confirmationDialog("将这条问题补充到当前轮？", isPresented: Binding(get: { steer != nil }, set: { if !$0 { steer = nil } })) {
            Button("确认补充") { if let m = steer { let expected = steerExpected; steer = nil; Task { await action(m, "steer", expected: expected) } } }
        }
        .onDisappear { _ = speech.stop(); media.setRecording(false) }
    }
    private func refresh() async throws {
        let value = try await store.agentRequest("queue?session_id=" + session)
        messages = list(value, "messages"); canSteer = value.flag("steer"); paused = value["session"].number("paused") == 1
    }
    private func send() async {
        guard !busy, !listening else { return }
        busy = true; defer { busy = false }
        var body = pending ?? ["request_id": .string(UUID().uuidString.lowercased()), "text": .string(draft)]
        if pending == nil {
            if session.isEmpty { body["project_id"] = .string(project); body["workspace_revision"] = .string(selected?.text("workspace_revision") ?? "") }
            else { body["session_id"] = .string(session) }
            pending = body
            store.saveAgentRequest(body, key: pendingKey)
        }
        do {
            let result = try await store.agentRequest("requests", body: body)
            session = result.text("session_id"); draft = ""; pending = nil; store.saveAgentRequest(nil, key: pendingKey)
            status = "提问已保存；原生接收与执行结果见下方。"
            if initialSession.isEmpty { store.agentConversationID = session }
            else { try await refresh() }
        } catch { status = "提交结果待核对。请重试原请求，避免重复新建会话。" }
    }
    private func action(_ m: JSONValue, _ kind: String, expected: String? = nil) async {
        guard !busy else { return }; busy = true; defer { busy = false }
        var body: [String: JSONValue] = ["action_id": .string(UUID().uuidString.lowercased()), "request_id": .string(m.text("id")), "revision": .number(m.number("revision") ?? 0), "action": .string(kind)]
        if kind == "steer" {
            guard let expected, !expected.isEmpty else { return }
            body["expected_turn_id"] = .string(expected)
        }
        do { _ = try await store.agentRequest("actions", body: body); try await refresh() }
        catch { status = "操作结果需要刷新核对；不会自动中断任务。" }
    }
    private func stateLabel(_ message: JSONValue) -> String {
        switch message.text("state") {
        case "queued": return "已排队，等待当前轮结束"
        case "delivered": return "原生已接收，等待执行结果"
        case "completed": return "原生轮次已结束"
        case "dispatching": return "正在发送"
        case "delivery_unknown": return "送达结果未知，不会自动重发。请求 \(message.text("id")) · \(message.text("reason"))"
        case "cancelled": return "已撤回"
        case "expired": return "已过期，未发送"
        default: return "未完成，请核对来源状态"
        }
    }
}
#endif
