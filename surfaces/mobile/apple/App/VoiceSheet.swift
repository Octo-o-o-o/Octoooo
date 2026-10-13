#if os(iOS)
import AVFoundation
import Speech
import SwiftUI
import OctoCore

private enum VoiceDestination: Hashable {
    case projects, conversation(String), preferences
}

struct VoiceSheet: View {
    @ObservedObject var store: SurfaceStore
    @ObservedObject var media: DisplayMedia
    @ObservedObject var stage: PresentationRuntime
    var origin = "原页面"
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.scenePhase) private var scenePhase
    @State private var path: [VoiceDestination] = []
    @State private var draft = ""
    @State private var question = ""
    @State private var reply = ""
    @State private var status = "说说你想了解什么"
    @State private var listening = false
    @State private var busy = false
    @State private var pending: AssistantReply?
    @State private var startedAt = Date()
    @State private var closing = false
    @State private var captureTask: Task<Void, Never>?
    @State private var capturing = false
    @StateObject private var recognizer = SpeechCapture()
    @FocusState private var editing: Bool
    private let ink = Color(red: 0.20, green: 0.36, blue: 0.78)

    var body: some View {
        NavigationStack(path: $path) {
            GeometryReader { geometry in
                ScrollView {
                    if geometry.size.width > 850 && geometry.size.width > geometry.size.height {
                        HStack(alignment: .top, spacing: 48) {
                            voiceControl.frame(width: 300)
                            conversation.frame(maxWidth: 620)
                        }
                        .frame(maxWidth: .infinity)
                        .frame(minHeight: geometry.size.height, alignment: .center)
                    } else {
                        VStack(spacing: 28) {
                            voiceControl
                            conversation
                        }
                        .frame(maxWidth: 640)
                        .frame(maxWidth: .infinity)
                        .frame(minHeight: geometry.size.height, alignment: .center)
                    }
                }
                .scrollDismissesKeyboard(.interactively)
                .padding(.horizontal, geometry.size.width > 600 ? 40 : 20)
            }
            .safeAreaInset(edge: .bottom, spacing: 0) { composer }
            .background(Color(uiColor: .systemBackground))
            .navigationTitle("问 Anyvia")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { closeButton }
                ToolbarItem(placement: .topBarTrailing) {
                    NavigationLink(value: VoiceDestination.preferences) {
                        Image(systemName: "slider.horizontal.3").frame(minWidth: 44, minHeight: 44)
                    }.accessibilityLabel("呈现选项").accessibilityIdentifier("voice-options")
                        .disabled(listening || busy)
                }
            }
            .navigationDestination(for: VoiceDestination.self) { destination in
                switch destination {
                case .preferences:
                    Form {
                        Section("形象") {
                            Button(stage.avatarConfigurable ? (stage.avatarDesired ? "形象开" : "形象关") : "形象由主人端设置") {
                                Task { await stage.toggleAvatar() }
                            }.disabled(!stage.avatarConfigurable).accessibilityIdentifier("voice-avatar-toggle")
                            Text(stage.avatarNote).foregroundStyle(.secondary)
                        }
                        Section("朗读") {
                            Text("朗读与形象独立。回复后可手动朗读，云端合成可能计费。")
                        }
                    }.navigationTitle("呈现选项")
                case .projects:
                    ProjectQuestionView(store: store, media: media, onOpenConversation: { id in
                        path.append(.conversation(id))
                    })
                    .padding(24)
                    .navigationTitle(store.voiceTaskKey == nil ? "问项目" : "继续此任务")
                    .toolbar { ToolbarItem(placement: .topBarTrailing) { closeButton } }
                case .conversation(let id):
                    ProjectQuestionView(store: store, media: media, initialSession: id)
                        .id(id).padding(24).navigationTitle("项目会话")
                        .navigationBarBackButtonHidden()
                        .toolbar { ToolbarItem(placement: .topBarLeading) {
                            Button("返回项目") { path.removeLast() }.accessibilityIdentifier("conversation-back")
                        } }
                        .accessibilityElement(children: .contain)
                        .accessibilityIdentifier("conversation-detail")
                        .toolbar { ToolbarItem(placement: .topBarTrailing) { closeButton } }
                }
            }
        }
        .tint(colorScheme == .dark ? Color(red: 0.52, green: 0.66, blue: 1) : ink)
        .interactiveDismissDisabled()
        .alert("离开语音界面？", isPresented: $closing) {
            Button("离开并丢弃未发送文字", role: .destructive) { dismiss() }
            Button("继续编辑", role: .cancel) {}
        } message: { Text("已提交的任务会继续运行，离开不会撤回。") }
        .onAppear { if store.voiceTaskKey != nil { path = [.projects] } }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background {
                captureTask?.cancel()
                let text = recognizer.stop()
                if listening || capturing {
                    if !text.isEmpty { draft = text }
                    status = "录音已暂停，请确认文字"
                }
                listening = false
                media.setRecording(false)
            }
        }
        .onDisappear {
            captureTask?.cancel(); stage.stop(); media.setRecording(false)
            _ = recognizer.stop(); store.voiceTaskKey = nil
        }
    }

    private var closeButton: some View {
        Button {
            if !draft.isEmpty || listening { closing = true } else { dismiss() }
        } label: { HStack(spacing: 6) { Image(systemName: "xmark"); Text("返回" + origin) } }
            .accessibilityIdentifier("voice-cancel")
    }

    private var voiceControl: some View {
        VStack(spacing: 18) {
            if let frame = stage.frame {
                Image(uiImage: frame).resizable().scaledToFit().frame(width: 80, height: 80)
                    .accessibilityLabel("当前形象").accessibilityIdentifier("voice-avatar")
            }
            Button {
                editing = false
                captureTask = Task { await capture() }
            } label: {
                Image(systemName: listening ? "stop.fill" : "mic.fill")
                    .font(.system(size: listening ? 30 : 40, weight: .medium))
                    .foregroundStyle(.white)
                    .frame(width: 108, height: 108)
                    .background(listening ? Color(red: 0.74, green: 0.22, blue: 0.29) : ink, in: Circle())
                    .padding(18)
                    .background(ink.opacity(0.07), in: Circle())
                    .overlay(Circle().strokeBorder(ink.opacity(0.12), lineWidth: 1))
            }
            .buttonStyle(.plain).disabled(busy || pending != nil)
            .accessibilityLabel(listening ? "结束录音" : draft.isEmpty ? "开始说话" : "重新录音")
            .accessibilityIdentifier("voice-mic")
            Text(status).font(.title2.weight(.semibold)).multilineTextAlignment(.center)
            if listening {
                TimelineView(.periodic(from: startedAt, by: 1)) { context in
                    let elapsed = max(0, Int(context.date.timeIntervalSince(startedAt)))
                    Text(String(format: "%02d:%02d", elapsed / 60, elapsed % 60))
                        .monospacedDigit().font(.body).foregroundStyle(.secondary)
                }
                Text("说完后，点上方按钮结束录音").font(.callout).foregroundStyle(.secondary)
            } else if busy {
                ProgressView().accessibilityLabel(status)
            } else {
                Text(draft.isEmpty ? "点麦克风开始，也可以直接打字" : "可编辑文字，确认后再发送")
                    .font(.callout).foregroundStyle(.secondary).multilineTextAlignment(.center)
            }
            if !listening && !busy && pending == nil {
                NavigationLink("问项目", value: VoiceDestination.projects)
                    .font(.callout.weight(.medium)).padding(.vertical, 10)
            }
        }.frame(maxWidth: .infinity).padding(.bottom, 12)
    }

    private var conversation: some View {
        VStack(alignment: .leading, spacing: 20) {
            if listening {
                Text("正在转写").font(.subheadline).foregroundStyle(.secondary)
                Text(recognizer.liveTranscript.isEmpty ? "听到的内容会显示在这里…" : recognizer.liveTranscript)
                    .font(.title3).frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityIdentifier("voice-transcript")
            } else if !reply.isEmpty {
                Text(question).font(.callout).foregroundStyle(.secondary)
                Text(reply).font(.title3).textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if let pending {
                    HStack {
                        Button("确认") { Task { await confirm(pending, "confirm") } }.buttonStyle(.borderedProminent)
                        Button("取消") { Task { await confirm(pending, "cancel") } }.buttonStyle(.bordered)
                    }.disabled(busy)
                } else {
                    Button("朗读回复（可能计费）", systemImage: "speaker.wave.2") {
                        Task { await stage.speakManual(store) }
                    }.disabled(busy || listening)
                    Button("停止朗读", systemImage: "stop.circle") { stage.stop() }
                }
            } else if !busy {
                Text("从一件事开始").font(.headline)
                ForEach(["查看未读事项", "任务进行得怎么样", "查看用量"], id: \.self) { suggestion in
                    Button { draft = suggestion; editing = true } label: {
                        HStack {
                            Text(suggestion)
                            Spacer()
                            Image(systemName: "plus").font(.callout)
                        }.padding(.vertical, 12)
                    }.buttonStyle(.plain)
                    Divider()
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.bottom, 24)
    }

    private var composer: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .bottom, spacing: 12) {
                TextField("输入或核对你想说的话", text: $draft, axis: .vertical)
                    .lineLimit(1...5).focused($editing)
                    .padding(14).background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
                    .disabled(listening || busy || pending != nil)
                    .accessibilityIdentifier("voice-text")
                Button { editing = false; Task { await ask() } } label: {
                    Label("发送", systemImage: "arrow.up").font(.body.weight(.semibold))
                        .padding(.horizontal, 18).frame(minHeight: 50)
                }
                .buttonStyle(.borderedProminent).clipShape(Capsule())
                .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || busy || listening || pending != nil)
                .accessibilityIdentifier("voice-send")
            }
            Text("听写后由你确认发送，不会自动提交。")
                .font(.footnote).foregroundStyle(.secondary)
        }
        .frame(maxWidth: 900)
        .padding(.horizontal, 24).padding(.vertical, 16)
        .frame(maxWidth: .infinity)
        .background(.bar)
    }

    private func capture() async {
        guard !busy else { return }
        busy = true; capturing = true
        defer { busy = false; capturing = false }
        if listening {
            listening = false
            media.setRecording(false)
            status = "正在整理文字"
            let text = await recognizer.finish()
            guard !Task.isCancelled else { return }
            if !text.isEmpty { draft = text }
            status = "听写已结束，请确认文字"
            return
        }
        do {
            status = "正在准备麦克风"
            stage.stop()
            try await recognizer.start()
            try Task.checkCancellation()
            listening = true
            startedAt = Date()
            media.setRecording(true)
            status = "正在听写"
        } catch {
            _ = recognizer.stop()
            status = Task.isCancelled ? "录音已暂停" : "无法开始听写，请直接输入"
        }
    }

    private func ask() async {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !busy, !listening, pending == nil else { return }
        stage.stop(); busy = true; status = "正在处理"
        question = text
        switch await store.ask(text) {
        case .text(let value): reply = value; status = "已完成"; pending = nil; draft = ""
        case .confirm(let value): reply = value.text; pending = value; status = "需要你确认"; draft = ""
        case .failed(let value): reply = value; status = "没有完成"; pending = nil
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

private final class SpeechAudioInput: @unchecked Sendable {
    let request = SFSpeechAudioBufferRecognitionRequest()
    private let lock = NSLock()
    private var ended = false

    func append(_ buffer: AVAudioPCMBuffer) {
        lock.lock(); defer { lock.unlock() }
        if !ended { request.append(buffer) }
    }

    func endAudio() {
        lock.lock(); defer { lock.unlock() }
        guard !ended else { return }
        ended = true
        request.endAudio()
    }
}

@MainActor
final class SpeechCapture: ObservableObject {
    @Published private(set) var liveTranscript = ""
    private var recognizer = SFSpeechRecognizer(locale: Locale(identifier: "zh-CN"))
    private var request: SpeechAudioInput?
    private var task: SFSpeechRecognitionTask?
    private let engine = AVAudioEngine()
    private var transcript = ""
    private var finalText: CheckedContinuation<String, Never>?
    private var finishTimeout: Task<Void, Never>?
    private var captureGeneration = 0
    private var ownsAudioSession = false
    private var tapInstalled = false

    func start() async throws {
        captureGeneration += 1
        let generation = captureGeneration
        let granted = await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { @Sendable status in
                continuation.resume(returning: status)
            }
        }
        try Task.checkCancellation()
        guard generation == captureGeneration else { throw CancellationError() }
        guard granted == .authorized else { throw URLError(.userAuthenticationRequired) }
        guard await AVAudioApplication.requestRecordPermission() else { throw URLError(.userAuthenticationRequired) }
        try Task.checkCancellation()
        guard generation == captureGeneration else { throw CancellationError() }
        guard recognizer?.isAvailable == true else { throw URLError(.cannotConnectToHost) }
        var started = false
        defer { if !started { _ = stop() } }
        transcript = ""
        liveTranscript = ""
        let request = SpeechAudioInput()
        request.request.shouldReportPartialResults = true
        self.request = request
        let session = AVAudioSession.sharedInstance()
        ownsAudioSession = AudioCoordinator.shared.claim(.recording)
        try session.setCategory(.playAndRecord, mode: .measurement, options: [.duckOthers, .allowBluetooth])
        try session.setActive(true, options: .notifyOthersOnDeactivation)
        let input = engine.inputNode
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0)) { @Sendable buffer, _ in
            request.append(buffer)
        }
        tapInstalled = true
        engine.prepare()
        try engine.start()
        task = recognizer?.recognitionTask(with: request.request) { @Sendable [weak self] result, error in
            let text = result?.bestTranscription.formattedString
            let finished = result?.isFinal == true || error != nil
            Task { @MainActor [weak self] in
                guard let self, self.captureGeneration == generation else { return }
                if let text { self.transcript = text; self.liveTranscript = text }
                if finished, self.finalText != nil { _ = self.stop() }
            }
        }
        started = true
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
        if tapInstalled { engine.inputNode.removeTap(onBus: 0); tapInstalled = false }
        task?.cancel()
        request = nil
        task = nil
        if ownsAudioSession {
            ownsAudioSession = false
            if AudioCoordinator.shared.occupant == .recording {
                AudioCoordinator.shared.release(.recording)
                try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            }
        }
        return transcript
    }
}

struct ProjectQuestionView: View {
    @ObservedObject var store: SurfaceStore
    @ObservedObject var media: DisplayMedia
    let initialSession: String
    let onOpenConversation: ((String) -> Void)?
    init(store: SurfaceStore, media: DisplayMedia, initialSession: String = "", onOpenConversation: ((String) -> Void)? = nil) {
        self.onOpenConversation = onOpenConversation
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
    @FocusState private var editing: Bool
    @State private var busy = false
    @State private var listening = false
    @StateObject private var speech = SpeechCapture()
    @Environment(\.scenePhase) private var scenePhase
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
                Text(status).font(.callout).foregroundStyle(.secondary)
                if !store.connected && !store.isMock {
                    Button("重新连接") { store.restoreIfPaired() }
                }
                if project.isEmpty && !projects.isEmpty {
                    Text("请先点击下方项目，再发送问题。")
                        .font(.callout).foregroundStyle(.secondary)
                }
                if store.voiceTaskKey == nil && session.isEmpty {
                    ForEach(projects.indices, id: \.self) { i in
                        Button { project = projects[i].text("id") } label: {
                            HStack(spacing: 12) {
                                Image(systemName: "folder")
                                Text(projects[i].text("name")).font(.headline)
                                Spacer()
                                Image(systemName: project == projects[i].text("id") ? "checkmark.circle.fill" : "circle")
                            }.padding(16).background(Color.accentColor.opacity(project == projects[i].text("id") ? 0.12 : 0.04), in: RoundedRectangle(cornerRadius: 14))
                        }.buttonStyle(.plain)
                            .disabled(busy || listening || pending != nil)
                            .accessibilityIdentifier("project-choice")
                    }
                    ForEach(sessions.indices, id: \.self) { i in
                        let s = sessions[i]
                        Button("继续：" + s.text("title")) { openConversation(s.text("id")) }
                            .disabled(busy || listening || pending != nil)
                    }
                }
                if let selected { Label(selected.text("name") + (session.isEmpty ? " / 新会话" : " / 当前会话"), systemImage: "folder").font(.headline).padding(.vertical, 8) }
                if !session.isEmpty && store.voiceTaskKey == nil && initialSession.isEmpty {
                    Button("另开新会话") { session = ""; messages = []; draft = "" }.disabled(busy || listening || pending != nil)
                }
                ForEach(messages.indices, id: \.self) { i in
                    let m = messages[i]
                    Divider()
                    Text(m.text("text")).font(.body).padding(12).background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 14))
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
                        }.buttonStyle(.bordered).disabled(busy)
                    }
                }
            }.frame(maxWidth: 820, alignment: .leading).frame(maxWidth: .infinity).padding(.bottom, 16)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(alignment: .leading, spacing: 12) {
                TextField("核对转写或输入问题", text: $draft, axis: .vertical).lineLimit(1...5).focused($editing)
                    .padding(14).background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16)).disabled(busy || listening || pending != nil)
                    .accessibilityIdentifier("project-question")
                if listening { Text(speech.liveTranscript.isEmpty ? "正在听写…" : speech.liveTranscript).font(.callout).accessibilityIdentifier("project-transcript") }
                HStack {
                    Button(listening ? "结束录音" : "语音输入") {
                        editing = false
                        Task {
                            busy = true; defer { busy = false }
                            if listening { busy = true; draft = await speech.finish(); listening = false; media.setRecording(false); busy = false }
                            else {
                                do { try await speech.start(); listening = true; media.setRecording(true) }
                                catch { status = "无法开始听写，请直接输入" }
                            }
                        }
                    }.disabled(busy || project.isEmpty || pending != nil)
                    Spacer()
                    Button(pending != nil ? "核对并重试原请求" : session.isEmpty ? "新建会话并发送" : "发送（忙时排队）") { Task { await send() } }
                        .disabled(busy || listening || (pending == nil && (draft.isEmpty || project.isEmpty)))
                        .buttonStyle(.borderedProminent).accessibilityIdentifier("project-send")
                }
                    if let pending {
                        Text("提交结果尚未确认，请重试原请求或稍后回来核对。关闭页面会保留请求，不代表撤回。请求 " + (pending["request_id"]?.string ?? ""))
                            .font(.caption).accessibilityIdentifier("project-pending-retained")
                    }
                Text("关闭页面不会停止已提交的任务。新会话使用只读文件沙箱；其他工具权限仍由原生实例配置决定。").font(.caption).foregroundStyle(.secondary)
            }.frame(maxWidth: 820).padding(.vertical, 16).frame(maxWidth: .infinity).background(.bar)
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background {
                let text = speech.stop()
                if listening && !text.isEmpty { draft = text }
                listening = false; media.setRecording(false)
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
    private func openConversation(_ id: String) {
        if let onOpenConversation { onOpenConversation(id) } else { store.agentConversationID = id }
    }
    private func refresh() async throws {
        let value = try await store.agentRequest("queue?session_id=" + session)
        messages = list(value, "messages"); canSteer = value.flag("steer"); paused = value["session"].number("paused") == 1
    }
    private func send() async {
        guard !busy, !listening else { return }
        editing = false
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
            if initialSession.isEmpty { openConversation(session) }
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
