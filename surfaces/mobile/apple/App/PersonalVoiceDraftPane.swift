#if os(iOS)
import SwiftUI
import AVFoundation
import OctoCore

/// On-device transcript stays in review memory until explicit insertion into the original encrypted draft.
struct PersonalVoiceDraftPane: View {
    @ObservedObject var store: SurfaceStore
    let onEdit: () -> Void
    var prominent = false
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var speech = SpeechCapture()
    @State private var capture: Task<Void, Never>?
    @State private var generation = 0
    @State private var recording = false
    @State private var finishing = false
    @State private var originalID = UUID()
    @State private var originalText = ""
    @State private var reviewed = ""
    @State private var status = ""

    private func cancel() {
        generation += 1
        capture?.cancel()
        capture = nil
        _ = speech.stop()
        recording = false
        finishing = false
        reviewed = ""
    }

    private func start() {
        cancel()
        let ticket = generation
        originalID = store.personalInputDraftID
        originalText = store.personalInputText
        onEdit()
        recording = true
        status = "正在申请本机语音与麦克风许可…"
        capture = Task { @MainActor in
            do {
                try await speech.start(onDeviceOnly: true)
                guard !Task.isCancelled, generation == ticket, scenePhase == .active else { _ = speech.stop(); return }
                status = "正在本机识别；结束后先核对文字"
                try await Task.sleep(for: .seconds(45))
                guard generation == ticket else { return }
                cancel()
                status = "已达到45秒上限；未修改草稿"
            } catch {
                guard !Task.isCancelled, generation == ticket else { return }
                _ = speech.stop()
                recording = false
                status = "本机识别不可用或许可未授予，可继续打字"
            }
        }
    }

    private func finish() {
        guard recording && !finishing else { return }
        finishing = true
        let ticket = generation
        Task { @MainActor in
            let result = await speech.finish()
            guard generation == ticket, scenePhase == .active else { return }
            capture?.cancel()
            capture = nil
            recording = false
            finishing = false
            guard speech.recognitionFinal && !speech.recognitionFailed && !result.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && result.utf8.count <= 16384 else {
                status = "未获得完整转写，草稿未修改"
                return
            }
            reviewed = result
            status = "请核对转写文字后插入草稿"
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button(action: start) {
                Label("开始本机语音草稿", systemImage: "mic.fill")
                    .font(prominent ? .title3 : .subheadline.weight(.medium))
                    .frame(maxWidth: prominent ? .infinity : nil, minHeight: prominent ? 64 : 40)
            }
            .buttonStyle(.borderedProminent)
            .foregroundStyle(AnyviaTheme.onAccent)
            .accessibilityIdentifier("personal-voice-start")
            .disabled(recording || store.personalInputBusy || store.personalInputHasRequest)

            if !status.isEmpty {
                Text(status)
                    .font(.caption)
                    .foregroundStyle(AnyviaTheme.muted)
            }
            if recording {
                if !speech.liveTranscript.isEmpty {
                    Text(speech.liveTranscript)
                        .font(.subheadline)
                        .lineLimit(8)
                }
                HStack(spacing: 12) {
                    Button("完成录音", action: finish).buttonStyle(.bordered).disabled(finishing)
                    Button("取消") { cancel(); status = "已取消录音" }.buttonStyle(.borderless)
                }
            }
            if !reviewed.isEmpty {
                Text(reviewed)
                    .font(.subheadline)
                    .padding(10)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(AnyviaTheme.inset, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                HStack(spacing: 12) {
                    Button(store.personalMediaReference == nil ? "插入草稿" : "另存新图文稿") {
                        let merged = originalText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? reviewed : originalText + "\n" + reviewed
                        guard store.personalInputDraftID == originalID, store.personalInputText == originalText, !store.personalInputHasRequest else {
                            status = "原草稿已变化，请重新核对"
                            return
                        }
                        guard merged.utf8.count <= 16384 else {
                            status = "内容超过 16KiB 上限"
                            return
                        }
                        if store.personalMediaReference != nil {
                            store.continuePersonalImageDraft(merged)
                        } else {
                            store.editPersonalInput(merged)
                        }
                        onEdit()
                        reviewed = ""
                        status = "已保存到本机草稿"
                    }
                    .buttonStyle(.borderedProminent)
                    .foregroundStyle(AnyviaTheme.onAccent)
                    .disabled(store.personalInputBusy)

                    Button("丢弃") { cancel(); status = "" }
                        .buttonStyle(.borderless)
                }
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.interruptionNotification)) { _ in
            if recording { cancel(); status = "音频中断，录音已停止" }
        }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.routeChangeNotification)) { notification in
            if recording,
               let raw = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
               AVAudioSession.RouteChangeReason(rawValue: raw) == .oldDeviceUnavailable {
                cancel()
                status = "音频设备已断开"
            }
        }
        .onChange(of: speech.recognitionFinal) { _, final in if final && recording { finish() } }
        .onChange(of: speech.recognitionFailed) { _, failed in if failed && recording { cancel(); status = "本机识别失败" } }
        .onChange(of: scenePhase) { _, phase in if phase != .active { cancel() } }
        .onChange(of: store.personalInputDraftID) { _, _ in cancel(); status = "" }
        .onDisappear { cancel() }
    }
}
#endif
