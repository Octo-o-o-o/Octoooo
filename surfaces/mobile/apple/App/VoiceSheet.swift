#if os(iOS)
import AVFoundation
import Speech
import SwiftUI
import OctoCore

private func projectMessageStateLabel(_ message: JSONValue) -> String {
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

private enum VoiceDestination: Hashable {
    case preferences
}

private enum VoiceTarget: Hashable {
    case general
    case project(String)
    case session(String)
    case unavailable
}

private enum PrimaryState: Equatable {
    case startTalk, preparing, endTalk, recognizing
    case send, sendQueue, waiting, blocked, retryPending, deliveryUnknown, noTarget
}

private struct VoiceTurn: Identifiable {
    let id = UUID()
    var question = ""
    var voice = false
    var reply: AssistantReply?
    var failure = ""
    var confirmResult = ""
}

struct VoiceSheet: View {
    @ObservedObject var store: SurfaceStore
    @ObservedObject var media: DisplayMedia
    @ObservedObject var stage: PresentationRuntime
    var origin = "原页面"
    var startsWithKeyboard = false
    var inline = false
    var onClose: (() -> Void)? = nil
    @AppStorage("anyvia.reply.autoSpeak") private var autoSpeakReplies = false
    @State private var volumeToastID: UUID?
    @State private var copiedTurnID: String?
    @State private var replyActionTurnID: String?
    @State private var expanded = false
    @State private var sheetHeight: PresentationDetent = .height(390)
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.scenePhase) private var scenePhase
    @State private var path: [VoiceDestination] = []

    @State private var target: VoiceTarget = .general
    @State private var draft = ""
    @State private var status = "待命"
    @State private var picking = false
    @State private var closing = false
    @State private var boundKey: String?

    @State private var turns: [VoiceTurn] = []
    @State private var pending: AssistantReply?
    @State private var asking = false

    @State private var projects: [JSONValue] = []
    @State private var sessions: [JSONValue] = []
    @State private var catalogError = ""
    @State private var session = ""
    @State private var messages: [JSONValue] = []
    @State private var canSteer = false
    @State private var paused = false
    @State private var pendingRequest: [String: JSONValue]?
    @State private var pendingKey: String?
    @State private var steer: JSONValue?
    @State private var steerExpected = ""
    @State private var sending = false

    @State private var preparingCapture = false
    @State private var listening = false
    @State private var recognizing = false
    @State private var attempt = UUID()
    @State private var attemptTarget: VoiceTarget = .general
    @State private var attemptCancelled = false
    @State private var captureTask: Task<Void, Never>?
    @State private var startedAt = Date()

    @State private var pinned = true
    @State private var freshContent = false

    @FocusState private var editing: Bool
    @StateObject private var recognizer = SpeechCapture()

    private var accent: Color { AnyviaTheme.accent }
    private var recordRed: Color { Color(red: 0.71, green: 0.29, blue: 0.30) }
    private var disabledTone: Color { Color(uiColor: .tertiarySystemFill) }
    private var projectMode: Bool { target != .general }
    private var draftText: String { draft.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var projectID: String? {
        if case .project(let id) = target { return id }
        return nil
    }
    private var sessionBusy: Bool {
        messages.contains { ["delivered", "dispatching"].contains($0.text("state")) }
    }
    private var hasUnknownDelivery: Bool {
        messages.contains { $0.text("state") == "delivery_unknown" }
    }
    private var queuedCount: Int {
        messages.filter { $0.text("state") == "queued" }.count
    }
    private var canSwitchTarget: Bool {
        !listening && !recognizing && pending == nil && pendingRequest == nil
    }
    private var canRecord: Bool {
        guard !asking, !sending, pending == nil, pendingRequest == nil else { return false }
        if projectMode && hasUnknownDelivery { return false }
        switch target {
        case .general: return true
        case .unavailable: return false
        case .session: return !session.isEmpty
        case .project(let id): return projects.contains { $0.text("id") == id }
        }
    }
    private var inputDisabled: Bool {
        listening || recognizing || asking || pending != nil || pendingRequest != nil || target == .unavailable || (projectMode && hasUnknownDelivery)
    }

    private var primaryState: PrimaryState {
        if preparingCapture { return .preparing }
        if listening { return .endTalk }
        if recognizing { return .recognizing }
        if pending != nil { return .blocked }
        if target == .unavailable { return .noTarget }
        if pendingRequest != nil { return .retryPending }
        if projectMode && hasUnknownDelivery { return .deliveryUnknown }
        if asking { return .waiting }
        if !draftText.isEmpty { return projectMode && sessionBusy ? .sendQueue : .send }
        return .startTalk
    }

    private var transcriptStamp: String {
        "\(turns.count).\(messages.count).\(messages.last?.text("result").count ?? 0).\(turns.last?.reply?.text.count ?? 0).\(turns.last?.confirmResult.count ?? 0)"
    }

    var body: some View {
        NavigationStack(path: $path) {
            VStack(spacing: 0) {
                if expanded {
                    targetBar
                    transcript
                } else {
                    compactVoice
                }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if expanded { composer } else { compactCaptureAction }
            }
            .background(AnyviaTheme.canvas)
            .navigationTitle(inline ? "语音" : "Anyvia")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { closeButton }
                ToolbarItem(placement: .topBarTrailing) {
                    NavigationLink(value: VoiceDestination.preferences) {
                        Image(systemName: "slider.horizontal.3").frame(minWidth: 44, minHeight: 44)
                    }.accessibilityLabel("呈现选项").accessibilityIdentifier("voice-options")
                        .disabled(listening || recognizing || asking)
                }
            }
            .navigationDestination(for: VoiceDestination.self) { _ in
                Form {
                    Section("形象") {
                        Button(stage.avatarConfigurable ? (stage.avatarDesired ? "形象开" : "形象关") : "形象由主人端设置") {
                            Task { await stage.toggleAvatar() }
                        }.disabled(!stage.avatarConfigurable).accessibilityIdentifier("voice-avatar-toggle")
                        Text(stage.avatarNote).foregroundStyle(.secondary)
                    }
                    Section("朗读") {
                        Toggle("默认语音回复", isOn: $autoSpeakReplies)
                            .accessibilityIdentifier("voice-auto-speak")
                        Text("使用本机系统声音。关闭自动朗读后，仍可用回复下方的播放按钮。")
                    }
                }.navigationTitle("呈现选项")
            }
        }
        .tint(accent)
        .modifier(VoicePresentationChromeModifier(inline: inline, typeSize: typeSize, sheetHeight: $sheetHeight))
        .overlay(alignment: .top) {
            if volumeToastID != nil {
                Text("媒体音量为 0，请调大音量")
                    .font(.subheadline.weight(.medium))
                    .padding(.horizontal, 18).padding(.vertical, 12)
                    .background(.regularMaterial, in: Capsule())
                    .padding(.top, 12)
                    .accessibilityIdentifier("reply-volume-toast")
                    .allowsHitTesting(false)
            }
        }
        .task(id: volumeToastID) {
            guard volumeToastID != nil else { return }
            do { try await Task.sleep(for: .seconds(3)) } catch { return }
            volumeToastID = nil
        }
        .sheet(isPresented: $picking) { targetPicker }
        .alert("离开语音界面？", isPresented: $closing) {
            Button("离开并丢弃未发送文字", role: .destructive) { finishClose() }
            Button("继续编辑", role: .cancel) {}
        } message: { Text("已提交的任务会继续运行，离开不会撤回。") }
        .confirmationDialog("将这条问题补充到当前轮？", isPresented: Binding(get: { steer != nil }, set: { if !$0 { steer = nil } })) {
            Button("确认补充") { if let m = steer { let expected = steerExpected; steer = nil; Task { await action(m, "steer", expected: expected) } } }
        }
        .onAppear {
            boundKey = store.voiceTaskKey
            let previewRecordingOnly = ProcessInfo.processInfo.arguments.contains("--voice-preview-recording") && !ProcessInfo.processInfo.arguments.contains("--voice-preview-expanded")
            if startsWithKeyboard || boundKey != nil || typeSize.isAccessibilitySize || (inline && !previewRecordingOnly) {
                expandVoice(keyboard: startsWithKeyboard)
            }
            #if DEBUG
            if store.isMock && ProcessInfo.processInfo.arguments.contains("--voice-preview-replies") {
                let fixtures = [("reply-one", "第一条回复的复制验证。"), ("reply-two", "第二条回复用于验证播放目标。" )]
                turns = fixtures.compactMap { id, text in
                    let json: [String: Any] = ["type":"assistant.reply", "conversation_id":"preview", "turn_id":id, "status":"completed", "text":text]
                    guard let data = try? JSONSerialization.data(withJSONObject: json), let reply = try? JSONDecoder().decode(AssistantReply.self, from: data) else { return nil }
                    return VoiceTurn(question: "演示问题", reply: reply)
                }
                expandVoice()
            }
            // Layout-only recording fixture; never used by a paired device or an audio acceptance test.
            if store.isMock && ProcessInfo.processInfo.arguments.contains("--voice-preview-recording") {
                listening = true
                startedAt = Date()
                if ProcessInfo.processInfo.arguments.contains("--voice-preview-expanded") { expandVoice() }
            }
            #endif
        }
        .onChange(of: turns.count) { _, _ in expandVoice() }
        .onChange(of: autoSpeakReplies) { _, enabled in if !enabled { stage.stop() } }
        .onChange(of: stage.speakingReplyID) { _, id in media.setReplySpeaking(id != nil) }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.interruptionNotification)) { _ in stage.stop() }
        .task(id: copiedTurnID) {
            guard copiedTurnID != nil else { return }
            try? await Task.sleep(for: .seconds(2))
            if !Task.isCancelled { copiedTurnID = nil }
        }
        .onChange(of: projectMode) { _, value in if value { expandVoice() } }
        .onChange(of: pendingRequest != nil) { _, value in if value { expandVoice() } }
        .onChange(of: sheetHeight) { _, value in if value == .large { expanded = true } }
        .task(id: store.connected) { await loadCatalog() }
        .task(id: session) { await pollQueue() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background {
                cancelCapture()
            }
        }
        .onDisappear {
            captureTask?.cancel(); stage.stop(); media.setRecording(false)
            _ = recognizer.stop(); store.voiceTaskKey = nil
        }
    }

    private func expandVoice(keyboard: Bool = false) {
        expanded = true
        sheetHeight = .large
        if keyboard { editing = true }
    }

    private var compactVoice: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("当前页面 · " + origin).font(.caption).foregroundStyle(AnyviaTheme.muted)
                Text(preparingCapture ? "正在准备麦克风" : listening ? "正在聆听" : recognizing ? "正在识别" : asking ? "等待回复" : "想了解什么？")
                    .font(.system(.title, design: .serif)).accessibilityIdentifier("voice-state-title")
                if preparingCapture || listening || recognizing {
                    recordPanel
                } else {
                    Text(status == "待命" ? "点击麦克风开始，说完后点击停止并发送。" : status)
                        .font(.callout).foregroundStyle(AnyviaTheme.muted)
                }
                HStack {
                    Button {
                        if preparingCapture || listening || recognizing { cancelCapture() }
                        expandVoice(keyboard: true)
                    } label: { Image(systemName: "keyboard").font(.title3).frame(width: 48, height: 48) }
                        .accessibilityLabel("文字输入").accessibilityIdentifier("voice-keyboard")
                    Spacer()
                    Button { expandVoice() } label: {
                        Image(systemName: "arrow.up.left.and.arrow.down.right").font(.title3).frame(width: 48, height: 48)
                    }.accessibilityLabel("展开完整对话").accessibilityIdentifier("voice-expand")
                }.font(.callout).buttonStyle(.plain)

            }.padding(.horizontal, 24).padding(.vertical, 12)
        }
    }

    private var compactCaptureAction: some View {
        HStack {
            Spacer()
            Button {
                if listening { endCapture() } else { beginCapture() }
            } label: {
                Image(systemName: preparingCapture || recognizing ? "ellipsis" : listening ? "stop.fill" : "mic")
                    .font(.system(size: 23, weight: .medium)).frame(width: 56, height: 56)
                    .foregroundStyle(AnyviaTheme.onAccent)
                    .background(listening ? recordRed : accent, in: Circle())
            }
            .disabled(preparingCapture || recognizing || asking || !canRecord)
            .accessibilityLabel(preparingCapture ? "正在准备麦克风" : listening ? "停止并发送" : recognizing ? "正在识别" : "开始说话")
            .accessibilityIdentifier("voice-capture-toggle")
            Spacer()
        }
        .padding(.horizontal, 24).padding(.vertical, 12)
        .frame(maxWidth: .infinity)
        .background(AnyviaTheme.canvas)
    }


    private func finishClose() {
        if let onClose { onClose() } else { dismiss() }
    }

    private var closeButton: some View {
        Button {
            if !draft.isEmpty || listening { closing = true } else { finishClose() }
        } label: { Image(systemName: "xmark").frame(width: 44, height: 44) }
            .accessibilityLabel("返回" + origin).accessibilityIdentifier("voice-cancel")
    }

    // MARK: - 目标栏

    private var targetTitle: String {
        switch target {
        case .general: return "通用助手"
        case .unavailable: return "所选任务"
        case .project(let id): return projects.first { $0.text("id") == id }?.text("name") ?? "所选项目"
        case .session(let id):
            let title = sessions.first { $0.text("id") == id }?.text("title") ?? ""
            return title.isEmpty ? "所选会话" : title
        }
    }

    private var scopeLabel: String {
        switch target {
        case .general: return "仅查询本设备已授权的信息"
        case .unavailable: return "任务仅可查看"
        case .project: return session.isEmpty ? "项目 · 新会话" : "项目 · 当前会话"
        case .session: return "绑定原会话"
        }
    }

    private var targetIcon: String {
        switch target {
        case .general: return "sparkles"
        case .unavailable: return "eye"
        case .project: return "folder"
        case .session: return "bubble.left.and.bubble.right"
        }
    }

    private var targetBar: some View {
        HStack(spacing: 10) {
            Button { picking = true } label: {
                HStack(spacing: 6) {
                    Image(systemName: targetIcon)
                    Text(targetTitle).font(.callout.weight(.semibold)).lineLimit(1)
                    Image(systemName: "chevron.down").font(.caption2)
                }
                .padding(.horizontal, 12).padding(.vertical, 8)
                .background(Color(uiColor: .secondarySystemBackground), in: Capsule())
            }
            .buttonStyle(.plain)
            .disabled(!canSwitchTarget)
            .accessibilityIdentifier("voice-target")
            Text(scopeLabel).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            Spacer()
            Text(status).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            Button {
                newChat()
            } label: { Image(systemName: "square.and.pencil").frame(minWidth: 32, minHeight: 32) }
                .accessibilityLabel("新对话")
                .accessibilityIdentifier("voice-new-chat")
                .disabled(listening || recognizing || asking)
        }
        .padding(.horizontal, 20).padding(.vertical, 8)
    }

    private func newChat() {
        stage.stop()
        switch target {
        case .general:
            turns = []; pending = nil; status = "待命"
        case .project(let id):
            session = ""; messages = []; status = "项目 · 新会话"
            target = .project(id)
        case .session(let id):
            let project = sessions.first { $0.text("id") == id }?.text("project_id") ?? ""
            target = project.isEmpty ? .unavailable : .project(project)
            session = ""; messages = []; status = "项目 · 新会话"
        case .unavailable:
            break
        }
    }

    private var targetPicker: some View {
        NavigationStack {
            List {
                Section {
                    targetRow(.general, title: "通用助手", detail: "仅查询本设备已授权的信息", icon: "sparkles")
                }
                if !catalogError.isEmpty {
                    Section { Text(catalogError).foregroundStyle(.secondary) }
                }
                if !projects.isEmpty {
                    Section("已授权项目") {
                        ForEach(projects.indices, id: \.self) { i in
                            let project = projects[i]
                            targetRow(.project(project.text("id")), title: project.text("name"),
                                      detail: [project.text("provider"), project.text("host"), "新会话"].filter { !$0.isEmpty }.joined(separator: " · "),
                                      icon: "folder")
                                .accessibilityIdentifier("project-choice")
                        }
                    }
                }
                if !sessions.isEmpty {
                    Section("已绑定原会话") {
                        ForEach(sessions.indices, id: \.self) { i in
                            let s = sessions[i]
                            let project = sessions[i].text("project_id")
                            let name = projects.first { $0.text("id") == project }?.text("name") ?? ""
                            targetRow(.session(s.text("id")), title: s.text("title"), detail: name, icon: "bubble.left.and.bubble.right")
                        }
                    }
                }
                if projects.isEmpty && sessions.isEmpty && catalogError.isEmpty {
                    Section { Text("尚无项目提问授权，请在主人端登记项目和控制实例。").foregroundStyle(.secondary) }
                }
                Section { Text("此处只展示已授权目标，不在此添加项目授权。").font(.caption).foregroundStyle(.secondary) }
            }
            .navigationTitle("问谁，在哪里继续？")
            .toolbar { ToolbarItem(placement: .topBarTrailing) { Button("完成") { picking = false } } }
        }
        .presentationDetents([.medium, .large])
    }

    private func targetRow(_ value: VoiceTarget, title: String, detail: String, icon: String) -> some View {
        Button {
            target = value
            switch value {
            case .session(let id): session = id
            case .project: session = ""
            case .general, .unavailable: break
            }
            if !draftText.isEmpty || !messages.isEmpty { status = "待命" }
            picking = false
        } label: {
            HStack(spacing: 12) {
                Image(systemName: icon).foregroundStyle(.secondary)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                    if !detail.isEmpty { Text(detail).font(.caption).foregroundStyle(.secondary) }
                }
                Spacer()
                if target == value { Image(systemName: "checkmark").foregroundStyle(accent) }
            }
        }
        .disabled(!canSwitchTarget)
    }

    // MARK: - 阅读区

    private var transcript: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if !catalogError.isEmpty && projectMode {
                        Text(catalogError).font(.callout).foregroundStyle(.secondary)
                    }
                    if projectMode { projectContent } else { generalContent }
                    Color.clear.frame(height: 1)
                        .id("voice-bottom")
                        .onAppear { pinned = true; freshContent = false }
                        .onDisappear { pinned = false }
                }
                .frame(maxWidth: 860, alignment: .leading)
                .frame(maxWidth: .infinity)
                .padding(.horizontal, 20).padding(.vertical, 16)
            }
            .scrollDismissesKeyboard(.interactively)
            .overlay(alignment: .bottom) {
                if freshContent && !pinned {
                    Button {
                        withAnimation { proxy.scrollTo("voice-bottom") }
                        freshContent = false
                    } label: {
                        Label("有新内容 · 回到最新", systemImage: "arrow.down")
                            .font(.callout.weight(.medium))
                            .padding(.horizontal, 14).padding(.vertical, 8)
                            .background(.regularMaterial, in: Capsule())
                    }
                    .accessibilityIdentifier("voice-jump-latest")
                    .padding(.bottom, 8)
                }
            }
            .onChange(of: transcriptStamp) { _, _ in
                if pinned {
                    proxy.scrollTo("voice-bottom")
                } else {
                    freshContent = true
                }
            }
        }
    }

    private func userBubble(_ text: String, voice: Bool, tag: String = "") -> some View {
        HStack {
            Spacer(minLength: 40)
            VStack(alignment: .trailing, spacing: 4) {
                Text(text).textSelection(.enabled)
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .background(accent.opacity(colorScheme == .dark ? 0.28 : 0.14), in: RoundedRectangle(cornerRadius: 16))
                Text([voice ? "语音" : "文字", tag].filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.caption2).foregroundStyle(.secondary)
            }
        }
    }

    private func statusTag(_ text: String) -> some View {
        Text(text).font(.caption2.weight(.medium))
            .padding(.horizontal, 8).padding(.vertical, 3)
            .background(Color(uiColor: .secondarySystemBackground), in: Capsule())
    }

    @ViewBuilder
    private var generalContent: some View {
        if turns.isEmpty && !asking {
            Text("从一件事开始").font(.headline)
            ForEach(["查看未读事项", "任务进行得怎么样", "查看用量"], id: \.self) { suggestion in
                Button { draft = suggestion; editing = true } label: {
                    HStack {
                        Text(suggestion)
                        Spacer()
                        Image(systemName: "plus").font(.callout)
                    }.padding(.vertical, 12)
                }
                .buttonStyle(.plain)
                Divider()
            }
        }
        ForEach(turns) { turn in
            VStack(alignment: .leading, spacing: 10) {
                userBubble(turn.question, voice: turn.voice)
                if let reply = turn.reply {
                    assistantBlock(reply, turn: turn)
                } else if !turn.failure.isEmpty {
                    HStack(alignment: .top, spacing: 8) {
                        AnyviaMark(size: 22)
                        Text(turn.failure).foregroundStyle(.secondary).textSelection(.enabled)
                    }
                }
            }
        }
        if asking {
            HStack(spacing: 8) {
                AnyviaMark(size: 22)
                ProgressView().controlSize(.small)
                Text("等待回复").font(.callout).foregroundStyle(.secondary)
            }
        }
    }

    private func assistantBlock(_ reply: AssistantReply, turn: VoiceTurn) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                if let frame = stage.frame {
                    Image(uiImage: frame).resizable().scaledToFit().frame(width: 24, height: 24)
                        .accessibilityLabel("当前形象")
                } else {
                    AnyviaMark(size: 20)
                }
                Text("Anyvia").font(.subheadline.weight(.semibold))
                statusTag(reply.status == "needs_confirmation" ? "需要你确认" : reply.status == "failed" || reply.status == "cancelled" ? "没有完成" : "已完成")
            }
            VoiceBlocks(text: reply.text)
            if let items = reply.items, !items.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(items, id: \.ref) { item in
                        Label(item.title, systemImage: item.status == "done" ? "checkmark.circle.fill" : "circle")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }
            }
            if reply.status == "needs_confirmation", pending?.turn_id == reply.turn_id {
                Text(reply.confirmation?.prompt ?? "需要你确认").font(.callout)
                HStack {
                    Button("确认") { Task { await confirm(reply, "confirm") } }.buttonStyle(.borderedProminent).foregroundStyle(AnyviaTheme.onAccent)
                    Button("取消") { Task { await confirm(reply, "cancel") } }.buttonStyle(.bordered)
                }.disabled(asking)
            }
            if !turn.confirmResult.isEmpty {
                Text(turn.confirmResult).textSelection(.enabled)
            }
            if reply.status != "needs_confirmation" {
                HStack(spacing: 8) {
                    Button {
                        replyActionTurnID = reply.turn_id
                        if stage.speakingReplyID == reply.turn_id { stage.stop() }
                        else {
                            stage.speakReply(turnID: reply.turn_id, text: reply.text)
                            var muted = AVAudioSession.sharedInstance().outputVolume <= 0.001
                            #if DEBUG
                            if store.isMock && ProcessInfo.processInfo.arguments.contains("--voice-preview-muted") { muted = true }
                            #endif
                            if muted, stage.speakingReplyID != nil {
                                volumeToastID = UUID()
                                UIAccessibility.post(notification: .announcement, argument: "媒体音量为 0，请调大音量")
                            }
                        }
                    } label: {
                        Image(systemName: stage.speakingReplyID == reply.turn_id ? "stop.fill" : "speaker.wave.2")
                            .frame(width: 48, height: 48)
                    }
                    .accessibilityLabel(stage.speakingReplyID == reply.turn_id ? "停止朗读" : "朗读这条回复")
                    .accessibilityIdentifier("reply-play-" + reply.turn_id)
                    Button {
                        UIPasteboard.general.string = reply.text
                        copiedTurnID = reply.turn_id
                        UIAccessibility.post(notification: .announcement, argument: "已复制")
                    } label: {
                        Image(systemName: copiedTurnID == reply.turn_id ? "checkmark" : "doc.on.doc")
                            .frame(width: 48, height: 48)
                    }
                    .accessibilityLabel(copiedTurnID == reply.turn_id ? "已复制" : "复制这条回复")
                    .accessibilityIdentifier("reply-copy-" + reply.turn_id)
                }
                .buttonStyle(.plain).font(.system(size: 19)).foregroundStyle(accent)
                .disabled(asking || preparingCapture || listening || recognizing)
                if replyActionTurnID == reply.turn_id && !stage.replyPlaybackMessage.isEmpty {
                    Text(stage.replyPlaybackMessage).font(.caption).foregroundStyle(.secondary)
                        .accessibilityIdentifier("reply-playback-status")
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private var projectContent: some View {
        if let pendingRequest {
            Text("提交结果尚未确认，请重试原请求或稍后回来核对。关闭页面会保留请求，不代表撤回。请求 " + (pendingRequest["request_id"]?.string ?? ""))
                .font(.caption).foregroundStyle(.secondary)
                .accessibilityIdentifier("project-pending-retained")
        }
        if queuedCount > 0 {
            Text("\(queuedCount) 条已排队 · 等待当前轮结束")
                .font(.caption).foregroundStyle(.secondary)
        }
        if messages.isEmpty && pendingRequest == nil {
            if case .session = target {
                Text("在此查看回答并继续提问；执行中默认排队。").foregroundStyle(.secondary)
            } else {
                Text(projectID == nil ? "先在上方选择已授权项目。" : "选择项目后，语音说完会自动发送。")
                    .foregroundStyle(.secondary)
            }
        }
        ForEach(messages.indices, id: \.self) { i in
            let m = messages[i]
            VStack(alignment: .leading, spacing: 10) {
                userBubble(m.text("text"), voice: false, tag: projectName(for: m))
                HStack(alignment: .top, spacing: 8) {
                    AnyviaMark(size: 22)
                    VStack(alignment: .leading, spacing: 8) {
                        statusTag(projectMessageStateLabel(m))
                        if !m.text("result").isEmpty { VoiceBlocks(text: m.text("result")) }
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
                            }.buttonStyle(.bordered).disabled(sending)
                        }
                    }
                }
            }
        }
        if sending {
            HStack(spacing: 8) {
                ProgressView().controlSize(.small)
                Text("正在发送").font(.callout).foregroundStyle(.secondary)
            }
        }
    }

    private func projectName(for message: JSONValue) -> String {
        let id = message["session_id"].string ?? ""
        let pid = sessions.first { $0.text("id") == id }?.text("project_id") ?? projectID ?? ""
        return projects.first { $0.text("id") == pid }?.text("name") ?? ""
    }

    // MARK: - Composer

    private var composer: some View {
        VStack(alignment: .leading, spacing: 10) {
            if preparingCapture || listening || recognizing {
                recordPanel
                HStack { Spacer(minLength: 0); primaryAction }
            } else if typeSize.isAccessibilitySize {
                textInput
                HStack { Spacer(minLength: 0); primaryAction }
            } else {
                HStack(alignment: .bottom, spacing: 12) {
                    textInput
                    primaryAction
                }
            }
            Text(footnote).font(.footnote).foregroundStyle(.secondary)
        }
        .frame(maxWidth: 900)
        .padding(.horizontal, 24).padding(.vertical, 16)
        .frame(maxWidth: .infinity)
        .background(.bar)
    }

    private var textInput: some View {
        TextField(projectMode ? "输入问题或语音补充" : "输入问题，或用语音继续…", text: $draft, axis: .vertical)
            .lineLimit(1...5).focused($editing)
            .padding(14).background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
            .disabled(inputDisabled)
            .accessibilityIdentifier(projectMode ? "project-question" : "voice-text")
            .onKeyPress(phases: .down) { press in
                guard press.key == .return, press.modifiers.contains(.command) else { return .ignored }
                tapPrimary()
                return .handled
            }
    }

    private var footnote: String {
        if preparingCapture { return "正在准备麦克风；可点取消退出" }
        if listening { return "点击停止并发送；点击取消则丢弃这段录音，不发送" }
        if recognizing { return "正在识别，请稍候" }
        if pending != nil { return "回复需要你确认；业务确认不会自动批准" }
        if pendingRequest != nil { return "提交结果尚未确认；重试复用原请求" }
        if hasUnknownDelivery && projectMode { return "有消息送达状态未知；请先在队列中核对" }
        if target == .unavailable { return "此任务仅能查看，尚未连接原会话控制通道" }
        if !draftText.isEmpty { return "文字内容需点击发送，不会自动提交" }
        return "点击开始说话，再点停止并发送；录音时可随时取消"
    }

    private var recordPanel: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Circle().fill(recordRed).frame(width: 10, height: 10)
                Text(preparingCapture ? "正在准备麦克风" : recognizing ? "正在识别" : "正在聆听").font(.callout.weight(.semibold))
                if listening && !typeSize.isAccessibilitySize {
                    TimelineView(.periodic(from: startedAt, by: 1)) { context in
                        let elapsed = max(0, Int(context.date.timeIntervalSince(startedAt)))
                        Text(String(format: "%02d:%02d", elapsed / 60, elapsed % 60))
                            .monospacedDigit().font(.callout).foregroundStyle(.secondary)
                    }
                }
                if listening && !typeSize.isAccessibilitySize {
                    Image(systemName: "waveform")
                        .font(.system(size: 20)).foregroundStyle(recordRed)
                        .frame(width: 32, height: 24).accessibilityHidden(true)
                }
                Spacer()
                Button(action: cancelCapture) {
                    Image(systemName: "xmark").font(.system(size: 17, weight: .medium)).frame(width: 44, height: 44)
                }.buttonStyle(.plain).accessibilityLabel("取消录音，不发送")
                    .accessibilityIdentifier("voice-record-cancel")
            }
            Text(recognizer.liveTranscript.isEmpty ? "请说出你的问题…" : recognizer.liveTranscript)
                .font(.body).foregroundStyle(recognizer.liveTranscript.isEmpty ? .secondary : .primary)
                .lineLimit(3).truncationMode(.head)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityIdentifier(projectMode ? "project-transcript" : "voice-transcript")
        }
        .padding(14).background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
    }

    private var primaryPresentation: (label: String, icon: String, tone: Color, enabled: Bool) {
        switch primaryState {
        case .startTalk: return ("开始说话", "mic.fill", accent, canRecord)
        case .preparing: return ("正在准备", "mic", disabledTone, false)
        case .endTalk: return ("停止并发送", "stop.fill", recordRed, true)
        case .recognizing: return ("正在识别", "text.bubble", disabledTone, false)
        case .send: return ("发送", "arrow.up", accent, true)
        case .sendQueue: return ("发送并排队", "arrow.up", accent, true)
        case .waiting: return ("等待回复", "ellipsis", disabledTone, false)
        case .blocked: return ("请先处理上方动作", "exclamationmark.circle", disabledTone, false)
        case .retryPending: return ("核对并重试原请求", "arrow.clockwise", accent, true)
        case .deliveryUnknown: return ("送达待核对", "questionmark.circle", disabledTone, false)
        case .noTarget: return ("暂不可用", "mic.slash", disabledTone, false)
        }
    }

    private var primaryIdentifier: String {
        if projectMode { return "project-send" }
        switch primaryState {
        case .send, .sendQueue: return "voice-send"
        default: return "voice-mic"
        }
    }

    private var primaryLabel: some View {
        let p = primaryPresentation
        return Image(systemName: p.icon)
            .font(.system(size: 22, weight: .semibold)).frame(width: 54, height: 54)
            .foregroundStyle(p.enabled ? AnyviaTheme.onAccent : Color.secondary)
            .background(p.tone, in: Circle())
            .contentShape(Circle())
    }

    private var primaryAction: some View {
        Button { tapPrimary() } label: { primaryLabel }
            .disabled(!primaryPresentation.enabled)
            .accessibilityIdentifier(primaryIdentifier)
            .accessibilityLabel(primaryPresentation.label)
    }

    private func tapPrimary() {
        switch primaryState {
        case .startTalk:
            editing = false
            beginCapture()
        case .send, .sendQueue:
            editing = false
            let text = draft
            Task { await submit(text, viaVoice: false) }
        case .retryPending:
            editing = false
            Task { await sendProject(draft, viaVoice: false) }
        case .endTalk:
            endCapture()
        default:
            break
        }
    }

    // MARK: - 录音协调（只提交一次）

    private func beginCapture() {
        guard canRecord, !preparingCapture, !listening, !recognizing else { return }
        preparingCapture = true
        attempt = UUID()
        attemptTarget = target
        attemptCancelled = false
        captureTask = Task {
            defer { preparingCapture = false }
            status = "正在准备麦克风"
            stage.stop()
            do {
                try await recognizer.start()
                try Task.checkCancellation()
                listening = true
                startedAt = Date()
                media.setRecording(true)
                status = "正在聆听"
            } catch {
                _ = recognizer.stop()
                media.setRecording(false)
                status = Task.isCancelled || attemptCancelled ? "已取消，没有发送" : "无法开始听写，请直接输入"
            }
        }
    }

    private func endCapture() {
        let started = captureTask
        let current = attempt
        captureTask = Task {
            _ = await started?.value
            guard current == attempt, !attemptCancelled, listening else { return }
            listening = false
            media.setRecording(false)
            recognizing = true
            status = "正在识别"
            let text = await recognizer.finish()
            recognizing = false
            guard !Task.isCancelled, current == attempt, !attemptCancelled, attemptTarget == target else { return }
            if recognizer.recognitionFailed {
                status = "识别未完成，没有发送"
                return
            }
            await submit(text, viaVoice: true)
        }
    }

    private func cancelCapture() {
        attemptCancelled = true
        attempt = UUID()
        captureTask?.cancel()
        _ = recognizer.stop()
        listening = false
        recognizing = false
        media.setRecording(false)
        status = "已取消，没有发送"
    }

    // MARK: - 提交

    private func submit(_ text: String, viaVoice: Bool) async {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { status = "没有听清，请再说一次"; return }
        switch target {
        case .general: await askGeneral(trimmed, viaVoice: viaVoice)
        case .project, .session: await sendProject(trimmed, viaVoice: viaVoice)
        case .unavailable: break
        }
    }

    private func askGeneral(_ text: String, viaVoice: Bool) async {
        stage.stop()
        asking = true
        status = "等待回复"
        var turn = VoiceTurn(question: text, voice: viaVoice)
        defer { asking = false }
        switch await store.askReply(text) {
        case .reply(let reply):
            turn.reply = reply
            turns.append(turn)
            draft = ""
            if autoSpeakReplies && scenePhase == .active && reply.status != "needs_confirmation" {
                replyActionTurnID = reply.turn_id
                stage.speakReply(turnID: reply.turn_id, text: reply.text)
            }
            if reply.status == "needs_confirmation" {
                pending = reply
                status = "需要你确认"
            } else if reply.status == "failed" || reply.status == "cancelled" {
                status = "没有完成"
            } else {
                status = "已完成"
            }
        case .failed(let message):
            turn.failure = message
            turns.append(turn)
            status = "没有完成"
        }
    }

    private func confirm(_ reply: AssistantReply, _ option: String) async {
        asking = true
        defer { asking = false }
        let text = await store.confirmAssistant(reply, option: option)
        if let i = turns.lastIndex(where: { $0.reply?.turn_id == reply.turn_id }) {
            turns[i].confirmResult = text
        }
        pending = nil
        status = option == "confirm" ? "已完成" : "已取消"
    }

    // MARK: - 项目

    private func loadCatalog() async {
        guard store.connected || store.isMock else {
            catalogError = "连接中断，恢复连接后将重新读取。"
            return
        }
        do {
            let catalog = try await store.agentRequest("catalog")
            if case .array(let values) = catalog["projects"] { projects = values }
            if case .array(let values) = catalog["sessions"] { sessions = values }
            catalogError = ""
            if let key = boundKey {
                if let bound = sessions.first(where: { $0.text("source_key") == key }) {
                    target = .session(bound.text("id"))
                    session = bound.text("id")
                    status = "继续所选任务的原会话"
                } else {
                    target = .unavailable
                    status = "此任务目前仅能查看，尚未连接原会话控制通道。"
                }
            }
            pendingKey = store.agentPendingKey(scope: boundKey ?? "global")
            if let saved = store.savedAgentRequest(key: pendingKey) {
                pendingRequest = saved
                draft = saved["text"]?.string ?? ""
                session = saved["session_id"]?.string ?? ""
                let pid = saved["project_id"]?.string ?? ""
                if !session.isEmpty { target = .session(session) }
                else if !pid.isEmpty { target = .project(pid) }
                status = "有一条提交结果需要核对；重试会复用原请求ID。"
            }
        } catch {
            projects = []; sessions = []
            catalogError = "项目列表不可用，请检查连接与控制授权。"
        }
    }

    private func pollQueue() async {
        guard !session.isEmpty else { return }
        while !Task.isCancelled {
            do {
                try await refreshQueue()
            } catch {
                if Task.isCancelled { return }
                status = "队列暂不可用，请检查连接与授权。"
                messages = []
            }
            do { try await Task.sleep(for: .seconds(2)) } catch { return }
        }
    }

    private func refreshQueue() async throws {
        let value = try await store.agentRequest("queue?session_id=" + session)
        if case .array(let values) = value["messages"] { messages = values }
        canSteer = value.flag("steer")
        paused = value["session"].number("paused") == 1
    }

    private func sendProject(_ text: String, viaVoice: Bool) async {
        guard !sending, target != .unavailable else { return }
        sending = true
        defer { sending = false }
        status = "正在发送"
        var body = pendingRequest ?? ["request_id": .string(UUID().uuidString.lowercased()), "text": .string(text)]
        if pendingRequest == nil {
            if session.isEmpty {
                guard let id = projectID, let project = projects.first(where: { $0.text("id") == id }) else {
                    status = "项目不可用，请重新选择目标"
                    return
                }
                body["project_id"] = .string(id)
                body["workspace_revision"] = .string(project.text("workspace_revision"))
            } else {
                body["session_id"] = .string(session)
            }
            pendingRequest = body
            store.saveAgentRequest(body, key: pendingKey)
        }
        do {
            let result = try await store.agentRequest("requests", body: body)
            session = result.text("session_id")
            draft = ""
            pendingRequest = nil
            store.saveAgentRequest(nil, key: pendingKey)
            status = "提问已保存；原生接收与执行结果见下方。"
            try? await refreshQueue()
        } catch {
            status = "提交结果待核对。请重试原请求，避免重复新建会话。"
        }
    }

    private func action(_ m: JSONValue, _ kind: String, expected: String? = nil) async {
        guard !sending else { return }
        sending = true
        defer { sending = false }
        var body: [String: JSONValue] = ["action_id": .string(UUID().uuidString.lowercased()), "request_id": .string(m.text("id")), "revision": .number(m.number("revision") ?? 0), "action": .string(kind)]
        if kind == "steer" {
            guard let expected, !expected.isEmpty else { return }
            body["expected_turn_id"] = .string(expected)
        }
        do {
            _ = try await store.agentRequest("actions", body: body)
            try await refreshQueue()
        } catch {
            status = "操作结果需要刷新核对；不会自动中断任务。"
        }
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
    private static var activeCapture: UUID?
    private var captureToken: UUID?
    @Published private(set) var liveTranscript = ""
    /// 识别以错误收尾（非取消）时置位；自动提交路径据此丢弃结果。
    @Published private(set) var recognitionFailed = false
    @Published private(set) var recognitionFinal = false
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

    func start(onDeviceOnly: Bool = false) async throws {
        if onDeviceOnly && recognizer?.supportsOnDeviceRecognition != true { throw URLError(.unsupportedURL) }
        guard Self.activeCapture == nil else { throw URLError(.resourceUnavailable) }
        let token=UUID();Self.activeCapture=token;captureToken=token
        var completedStart=false
        defer { if !completedStart && captureToken == token { _ = stop() } }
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
        recognitionFailed = false
        recognitionFinal = false
        let request = SpeechAudioInput()
        request.request.requiresOnDeviceRecognition = onDeviceOnly
        request.request.shouldReportPartialResults = true
        self.request = request
        let session = AVAudioSession.sharedInstance()
        ownsAudioSession = AudioCoordinator.shared.claim(.recording)
        if onDeviceOnly && !ownsAudioSession { throw URLError(.cannotConnectToHost) }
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
            let isFinal = result?.isFinal == true
            let finished = isFinal || error != nil
            Task { @MainActor [weak self] in
                guard let self, self.captureGeneration == generation else { return }
                if onDeviceOnly, let text, text.utf8.count > 16384 { self.recognitionFailed=true; _ = self.stop(); return }
                if let text { self.transcript = text; self.liveTranscript = text }
                if isFinal { self.recognitionFinal = true }
                if error != nil { self.recognitionFailed = true }
                if finished && (self.finalText != nil || onDeviceOnly) { _ = self.stop() }
            }
        }
        started = true
        completedStart = true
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
        if let token=captureToken,Self.activeCapture==token{Self.activeCapture=nil};captureToken=nil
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

private struct VoicePresentationChromeModifier: ViewModifier {
    let inline: Bool
    let typeSize: DynamicTypeSize
    @Binding var sheetHeight: PresentationDetent

    func body(content: Content) -> some View {
        if inline {
            content
        } else {
            content
                .presentationDetents(typeSize.isAccessibilitySize ? [.large] : [.height(390), .large], selection: $sheetHeight)
                .presentationDragIndicator(.visible)
                .presentationCornerRadius(28)
                .interactiveDismissDisabled()
        }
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
                        }
                        .buttonStyle(.plain)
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
                    Text(projectMessageStateLabel(m)).font(.caption)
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
                TextField("输入问题或语音补充", text: $draft, axis: .vertical).lineLimit(1...5).focused($editing)
                    .padding(14).background(Color(uiColor: .secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16)).disabled(busy || listening || pending != nil)
                    .accessibilityIdentifier("project-question")
                if listening { Text(speech.liveTranscript.isEmpty ? "正在听写…" : speech.liveTranscript).font(.callout).accessibilityIdentifier("project-transcript") }
                HStack {
                    Button(listening ? "结束录音" : "语音输入") {
                        editing = false
                        Task {
                            if listening {
                                listening = false; media.setRecording(false)
                                let text = await speech.finish()
                                let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
                                if !trimmed.isEmpty && !speech.recognitionFailed {
                                    draft = trimmed
                                    await send()
                                } else {
                                    status = trimmed.isEmpty ? "没有听清，请再说一次" : "识别未完成，没有发送"
                                }
                            } else {
                                busy = true
                                defer { busy = false }
                                do { try await speech.start(); listening = true; media.setRecording(true) }
                                catch { status = "无法开始听写，请直接输入" }
                            }
                        }
                    }.disabled(busy || project.isEmpty || pending != nil)
                    Spacer()
                    Button(pending != nil ? "核对并重试原请求" : session.isEmpty ? "新建会话并发送" : "发送（忙时排队）") { Task { await send() } }
                        .disabled(busy || listening || (pending == nil && (draft.isEmpty || project.isEmpty)))
                        .buttonStyle(.borderedProminent).foregroundStyle(AnyviaTheme.onAccent).accessibilityIdentifier("project-send")
                }
                    if let pending {
                        Text("提交结果尚未确认，请重试原请求或稍后回来核对。关闭页面会保留请求，不代表撤回。请求 " + (pending["request_id"]?.string ?? ""))
                            .font(.caption).accessibilityIdentifier("project-pending-retained")
                    }
                Text("关闭页面不会停止已提交的任务。语音说完会自动发送。新会话使用只读文件沙箱；其他工具权限仍由原生实例配置决定。").font(.caption).foregroundStyle(.secondary)
            }.frame(maxWidth: 820).padding(.vertical, 16).frame(maxWidth: .infinity).background(.bar)
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background {
                _ = speech.stop()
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
                } else { status = projects.isEmpty ? "尚无项目提问授权，请在主人端登记项目和控制实例。" : "选择项目，语音说完会自动发送。" }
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
}
#endif
