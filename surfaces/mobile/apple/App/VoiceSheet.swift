#if os(iOS)
import AVFoundation
import Speech
import SwiftUI
import OctoCore

struct VoiceSheet: View {
    @ObservedObject var store: SurfaceStore
    @ObservedObject var media: DisplayMedia
    @Environment(\.dismiss) private var dismiss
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
                Text(status).font(.title2.weight(.semibold))
                if !reply.isEmpty {
                    ScrollView {
                        Text(reply).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .anyviaGlass(cornerRadius: 20)
                    .padding(4)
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
                    .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || busy)
                    .accessibilityIdentifier("voice-send")
                Text("口述后请确认文字再发送，不会自动提交识别结果。")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Spacer()
            }
            .padding(24)
            .navigationTitle("问 Anyvia")
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("完成") { dismiss() }.accessibilityIdentifier("voice-cancel") } }
        }
        .onDisappear { media.setRecording(false); recognizer.stop() }
    }

    private func capture() async {
        if listening {
            listening = false
            media.setRecording(false)
            draft = recognizer.stop()
            return
        }
        do {
            try await recognizer.start()
            listening = true
            media.setRecording(true)
            status = "正在听写"
        } catch {
            status = "无法开始听写，请直接输入"
        }
    }

    private func ask() async {
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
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

    func start() async throws {
        let granted = await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
        }
        guard granted == .authorized else { throw URLError(.userAuthenticationRequired) }
        transcript = ""
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        self.request = request
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.record, mode: .measurement, options: .duckOthers)
        try session.setActive(true, options: .notifyOthersOnDeactivation)
        let input = engine.inputNode
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0)) { buffer, _ in
            request.append(buffer)
        }
        engine.prepare()
        try engine.start()
        task = recognizer?.recognitionTask(with: request) { [weak self] result, _ in
            if let text = result?.bestTranscription.formattedString { self?.transcript = text }
        }
    }

    func stop() -> String {
        request?.endAudio()
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        task?.cancel()
        request = nil
        task = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        return transcript
    }
}
#endif
