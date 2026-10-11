#if os(iOS)
import AVFoundation
import SwiftUI
import OctoCore
import UIKit

private final class PlayGate: @unchecked Sendable {
    private let lock = NSLock()
    private var value = true
    var alive: Bool {
        get { lock.lock(); defer { lock.unlock() }; return value }
        set { lock.lock(); defer { lock.unlock() }; value = newValue }
    }
}

@MainActor
final class PresentationRuntime: NSObject, ObservableObject, AVAudioPlayerDelegate, AVSpeechSynthesizerDelegate {
    @Published var frame: UIImage?
    @Published var pose: SpritePose = .idle
    @Published var avatarDesired = false
    @Published var avatarConfigurable = false
    @Published var avatarNote = "形象默认关闭"
    @Published private(set) var speakingReplyID: String?
    @Published private(set) var replyPlaybackMessage = ""
    private let replySynthesizer = AVSpeechSynthesizer()
    private var replyUtterance: AVSpeechUtterance?
    private var replyStartWatch: Task<Void, Never>?
    private var player: AVAudioPlayer?
    private var leaseTask: Task<Void, Never>?
    private var renewTask: Task<Void, Never>?
    private var envelopeTask: Task<Void, Never>?
    private var linkEpoch = 0
    private var gate: PlayGate?
    private var playEpoch = 0
    private var avatarEpoch = 0
    private var active: SurfaceStore.PresentationClip?
    private var images: [String: UIImage] = [:]
    private var poster = ""
    private var mouths: Set<String> = []
    private var states: [String: String] = [:]
    private var energies: [Double] = []
    private var hopMs = 20.0
    private var avatarID = ""
    private var avatarVersion = 0
    private var hitl = HitlAdmission()
    private var hitlGeneration: [String: Int] = [:]
    private var armTask: Task<Void, Never>?
    private var queueTask: Task<Void, Never>?
    private var queueID = UUID()
    private var queue: [(cue: SpeechCue, admitted: Bool)] = []
    private var hitlCues: [String: SpeechCue] = [:]
    private weak var store: SurfaceStore?

    var isPlaying: Bool { player?.isPlaying == true || replySynthesizer.isSpeaking }

    override init() {
        super.init()
        replySynthesizer.delegate = self
    }

    /// Read the reply the user selected. It does not create a cloud synthesis job.
    func speakReply(turnID: String, text: String) {
        stop()
        guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            replyPlaybackMessage = "这条回复没有可朗读的内容"; return
        }
        guard AudioCoordinator.shared.claim(.speech) else {
            replyPlaybackMessage = "请先结束录音，再播放回复"; return
        }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
            try session.setActive(true)
        } catch {
            AudioCoordinator.shared.release(.speech)
            replyPlaybackMessage = "无法打开声音，请检查音频输出后重试"; return
        }
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = AVSpeechSynthesisVoice(language: "zh-CN")
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate
        replyUtterance = utterance
        speakingReplyID = turnID
        replyPlaybackMessage = "正在准备朗读"
        replySynthesizer.speak(utterance)
        replyStartWatch = Task { [weak self] in
            try? await Task.sleep(for: .seconds(5))
            guard !Task.isCancelled, let self, self.replyUtterance === utterance,
                  !self.replySynthesizer.isSpeaking else { return }
            self.stop()
            self.replyPlaybackMessage = "系统朗读未启动，请检查声音设置后重试"
        }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didStart utterance: AVSpeechUtterance) {
        let identity = ObjectIdentifier(utterance)
        Task { @MainActor [weak self] in
            guard let self, let current = self.replyUtterance, ObjectIdentifier(current) == identity else { return }
            self.replyStartWatch?.cancel()
            self.replyPlaybackMessage = "正在朗读"
        }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        completeReplySpeech(ObjectIdentifier(utterance))
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        completeReplySpeech(ObjectIdentifier(utterance))
    }

    nonisolated private func completeReplySpeech(_ identity: ObjectIdentifier) {
        Task { @MainActor [weak self] in
            guard let self, let current = self.replyUtterance, ObjectIdentifier(current) == identity else { return }
            self.replyStartWatch?.cancel()
            self.replyUtterance = nil
            if AudioCoordinator.shared.occupant == .speech {
                AudioCoordinator.shared.release(.speech)
                try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            }
            self.speakingReplyID = nil
            self.replyPlaybackMessage = "朗读已结束"
        }
    }

    func bind(_ store: SurfaceStore) {
        self.store = store
    }

    func enqueue(_ cues: [SpeechCue], store: SurfaceStore, admitted: Bool = false) {
        for cue in cues {
            if queue.count >= 64 { queue.removeFirst() }
            queue.append((cue, admitted))
        }
        guard queueTask == nil else { return }
        let id = UUID()
        queueID = id
        queueTask = Task { [weak self] in
            guard let self else { return }
            defer { if self.queueID == id { self.queueTask = nil } }
            while !Task.isCancelled, self.queueID == id, !self.queue.isEmpty {
                let item = self.queue.removeFirst()
                await self.consume(item.cue, store: store, admitted: item.admitted)
                while !Task.isCancelled, self.queueID == id, self.player != nil {
                    try? await Task.sleep(for: .milliseconds(50))
                }
            }
        }
    }

    func stop(discardQueue: Bool = true) {
        replyStartWatch?.cancel()
        let hadReply = replyUtterance != nil
        replyUtterance = nil
        replySynthesizer.stopSpeaking(at: .immediate)
        if hadReply && AudioCoordinator.shared.occupant == .speech {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
        speakingReplyID = nil
        replyPlaybackMessage = ""
        if discardQueue {
            queueID = UUID()
            queueTask?.cancel()
            queueTask = nil
            queue = []
        }
        gate?.alive = false
        playEpoch += 1
        leaseTask?.cancel()
        renewTask?.cancel()
        envelopeTask?.cancel()
        leaseTask = nil
        renewTask = nil
        player?.stop()
        player = nil
        AudioCoordinator.shared.release(.speech)
        let clip = active
        active = nil
        closeMouth()
        guard let clip else { return }
        Task { await store?.reportPresentation(binding: clip.binding, jobID: clip.jobID, state: "cancelled", started: clip.started) }
    }

    func resetLink() {
        linkEpoch += 1
        stop()
        clearAvatar()
        armTask?.cancel()
        armTask = nil
        hitl.reset()
        hitlGeneration = [:]
        hitlCues = [:]
    }

    func clearAvatar() {
        avatarEpoch += 1
        wipeAvatar()
    }

    private func wipeAvatar() {
        images = [:]
        poster = ""
        mouths = []
        states = [:]
        avatarID = ""
        avatarVersion = 0
        frame = nil
        pose = .idle
        avatarDesired = false
        avatarConfigurable = false
    }

    func reloadAvatar() async {
        guard let store, let binding = store.presentationBinding() else { clearAvatar(); return }
        avatarEpoch += 1
        let epoch = avatarEpoch
        guard let data = await store.presentationExchange(binding, path: "/v2/presentation/bootstrap"),
              let body = try? JSONDecoder().decode(AvatarBootstrap.self, from: data) else {
            if epoch == avatarEpoch { wipeAvatar(); avatarNote = "读不到形象" }
            return
        }
        guard epoch == avatarEpoch else { return }
        avatarDesired = body.avatar?.desired_enabled == true
        avatarConfigurable = body.preferences_writable == true
        guard body.avatar?.effective_enabled == true, let id = body.avatar?.id, !id.isEmpty, (body.avatar?.version ?? 0) > 0 else {
            wipeAvatar()
            avatarDesired = body.avatar?.desired_enabled == true
            avatarConfigurable = body.preferences_writable == true
            avatarNote = body.avatar?.desired_enabled == true ? "形象尚未授权" : "形象默认关闭"
            return
        }
        guard let manifestData = await store.presentationExchange(binding, path: "/v2/presentation/avatars/\(id)/manifest"),
              let manifest = try? JSONDecoder().decode(AvatarManifest.self, from: manifestData),
              manifest.version == body.avatar?.version else {
            if epoch == avatarEpoch { wipeAvatar(); avatarNote = "形象加载失败" }
            return
        }
        var loaded: [String: UIImage] = [:]
        for asset in manifest.assets ?? [] {
            guard epoch == avatarEpoch, let path = asset.path else { return }
            if path.hasSuffix(".rgb565") { continue }
            guard let bytes = await store.presentationExchange(binding, path: "/v2/presentation/avatars/\(id)/assets/\(path)"),
                  let image = UIImage(data: bytes) else {
                if epoch == avatarEpoch { wipeAvatar(); avatarNote = "形象加载失败" }
                return
            }
            loaded[path] = image
        }
        guard epoch == avatarEpoch else { return }
        images = loaded
        poster = manifest.poster ?? ""
        states = Dictionary(uniqueKeysWithValues: (manifest.states ?? [:]).map { ($0.key, $0.value.asset ?? "") })
        mouths = Set(states.filter { $0.key.hasPrefix("mouth_") && manifest.states?[$0.key]?.fallback != "static" && loaded[$0.value] != nil }.map(\.key))
        avatarID = id
        avatarVersion = manifest.version ?? 0
        avatarNote = mouths.isEmpty ? "静态形象" : "形象跟播放时钟"
        show(pose: .idle)
    }

    func toggleAvatar() async {
        guard let store, let binding = store.presentationBinding(),
              let prefs = await store.presentationExchange(binding, path: "/v2/presentation/preferences"),
              let pref = try? JSONDecoder().decode(AvatarBootstrap.self, from: prefs),
              let revision = pref.revision, pref.preferences_writable == true else { return }
        let next = pref.avatar?.desired_enabled != true
        let payload = #"{"expected_revision":\#(revision),"desired_avatar":\#(next)}"#
        _ = await store.presentationExchange(binding, path: "/v2/presentation/preferences", method: "PATCH", body: Data(payload.utf8))
        await reloadAvatar()
    }

    private func consume(_ cue: SpeechCue, store: SurfaceStore, admitted: Bool = false) async {
        guard await generationMatches(cue, store: store) else { return }
        switch cue {
        case .auto(let turn, let kind, _, _):
            await play {
                await store.presentationAudio(turnID: turn, resultKind: kind, intent: "auto", stillCurrent: $0)
            }
        case .hitl(let jobID, let generation, _):
            hitlGeneration[jobID] = generation
            if !admitted && !hitl.offer(jobID) {
                hitlCues[jobID] = cue
                hitlCues = hitlCues.filter { hitl.pending.contains($0.key) }
                hitlGeneration = hitlGeneration.filter { hitl.pending.contains($0.key) }
                return
            }
            await play {
                await store.presentationHitl(jobID: jobID, clientGeneration: generation, stillCurrent: $0)
            }
        }
    }

    func armHitl(_ store: SurfaceStore) {
        armTask?.cancel()
        let epoch = linkEpoch
        armTask = Task { [weak self] in
            guard let self else { return }
            for _ in 0..<4 {
                guard epoch == self.linkEpoch, !Task.isCancelled else { return }
                guard let binding = store.presentationBinding(),
                      let data = await store.presentationExchange(binding, path: "/v2/presentation/speech-jobs"),
                      let listed = try? JSONDecoder().decode(HitlJobList.self, from: data) else {
                    try? await Task.sleep(for: .milliseconds(800))
                    continue
                }
                guard epoch == self.linkEpoch, !Task.isCancelled else { return }
                let queued = self.hitl.baseline((listed.jobs ?? []).map(\.id))
                for id in queued {
                    guard epoch == self.linkEpoch, !Task.isCancelled else { return }
                    if let cue = self.hitlCues.removeValue(forKey: id) {
                        self.hitlGeneration.removeValue(forKey: id)
                        self.enqueue([cue], store: store, admitted: true)
                    }
                }
                return
            }
        }
    }

    private func generationMatches(_ cue: SpeechCue, store: SurfaceStore) async -> Bool {
        let link = linkEpoch
        let playback = playEpoch
        let connection = store.connectionEpoch
        let event: Int
        switch cue {
        case .auto(_, _, _, let generation), .hitl(_, _, let generation): event = generation
        }
        guard event >= 0, let binding = store.presentationBinding(),
              let data = await store.presentationExchange(binding, path: "/v2/presentation/bootstrap"),
              let boot = try? JSONDecoder().decode(GenerationBootstrap.self, from: data),
              boot.generation == event else { return false }
        return link == linkEpoch && playback == playEpoch && connection == store.connectionEpoch && !Task.isCancelled
    }

    func speakManual(_ store: SurfaceStore) async {
        let turn = store.lastAssistantTurn
        let kind = store.lastSpeechKind
        guard !turn.isEmpty else { return }
        await play {
            await store.presentationAudio(turnID: turn, resultKind: kind, intent: "manual", stillCurrent: $0)
        }
    }

    func play(_ load: (@escaping @Sendable () -> Bool) async -> SurfaceStore.PresentationClip?) async {
        stop(discardQueue: false)
        let epoch = playEpoch
        let next = PlayGate()
        gate = next
        let current: @Sendable () -> Bool = { next.alive }
        guard let clip = await load(current) else { return }
        guard current() else {
            await store?.reportPresentation(binding: clip.binding, jobID: clip.jobID, state: "cancelled", started: clip.started)
            return
        }
        guard let player = try? AVAudioPlayer(data: clip.wav), current() else {
            if current() { AudioCoordinator.shared.release(.speech) }
            await store?.reportPresentation(binding: clip.binding, jobID: clip.jobID, state: "playback_unknown", started: true)
            return
        }
        self.player = player
        player.delegate = self
        active = clip
        energies = []
        hopMs = 20
        var expires = min(clip.expiresAt, Date().timeIntervalSince1970 * 1000 + 5000)
        guard current(), expires.isFinite, expires > Date().timeIntervalSince1970 * 1000,
              player.play() else {
            await finish(clip, state: "cancelled", epoch: epoch)
            return
        }
        // Optional animation must never postpone playback or its lease watchdog.
        envelopeTask = Task { [weak self] in
            guard let self,
                  let envelope = await self.store?.presentationExchange(clip.binding, path: "/v2/presentation/envelopes/\(clip.jobID)"),
                  epoch == self.playEpoch, !Task.isCancelled,
                  let parsed = try? JSONDecoder().decode(SpeechEnvelope.self, from: envelope) else { return }
            self.energies = parsed.values ?? []
            self.hopMs = parsed.hop_ms ?? 20
        }
        leaseTask = Task { [weak self] in
            while !Task.isCancelled {
                guard let self, epoch == self.playEpoch else { return }
                if Date().timeIntervalSince1970 * 1000 >= expires {
                    await self.finish(clip, state: "cancelled", epoch: epoch)
                    return
                }
                self.tickMouth()
                try? await Task.sleep(for: .milliseconds(50))
            }
        }
        renewTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(1000))
                guard let self, epoch == self.playEpoch else { return }
                guard let next = await self.store?.renewPresentation(binding: clip.binding, jobID: clip.jobID, fenceID: clip.fenceID),
                      next > Date().timeIntervalSince1970 * 1000 else {
                    await self.finish(clip, state: "cancelled", epoch: epoch)
                    return
                }
                guard epoch == self.playEpoch, !Task.isCancelled else { return }
                expires = min(next, Date().timeIntervalSince1970 * 1000 + 5000)
            }
        }
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        let identity = ObjectIdentifier(player)
        Task { @MainActor [weak self] in
            guard let self, let current = self.player, ObjectIdentifier(current) == identity, let clip = self.active else { return }
            await self.finish(clip, state: flag ? "done" : "playback_unknown", epoch: self.playEpoch)
        }
    }

    nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        let identity = ObjectIdentifier(player)
        Task { @MainActor [weak self] in
            guard let self, let current = self.player, ObjectIdentifier(current) == identity, let clip = self.active else { return }
            await self.finish(clip, state: "playback_unknown", epoch: self.playEpoch)
        }
    }

    private func finish(_ clip: SurfaceStore.PresentationClip, state: String, epoch: Int) async {
        guard epoch == playEpoch else { return }
        gate?.alive = false
        playEpoch += 1
        leaseTask?.cancel()
        renewTask?.cancel()
        envelopeTask?.cancel()
        player?.stop()
        player = nil
        AudioCoordinator.shared.release(.speech)
        active = nil
        closeMouth()
        await store?.reportPresentation(binding: clip.binding, jobID: clip.jobID, state: state, started: true)
    }

    private func tickMouth() {
        let playing = player?.isPlaying == true
        let position = (player?.currentTime ?? 0) * 1000
        show(pose: SpriteClock.pose(positionMs: position, hopMs: hopMs, energies: energies, mouthImages: !mouths.isEmpty, playing: playing))
    }

    private func closeMouth() {
        show(pose: SpriteClock.pose(positionMs: 0, hopMs: hopMs, energies: energies, mouthImages: !mouths.isEmpty, playing: false))
    }

    private func show(pose next: SpritePose) {
        pose = next
        let asset = states[next.rawValue] ?? poster
        frame = images[asset] ?? images[poster]
    }
}

private struct AvatarFlag: Decodable { var desired_enabled: Bool?; var effective_enabled: Bool?; var id: String?; var version: Int? }
private struct AvatarBootstrap: Decodable { var preferences_writable: Bool?; var revision: Int?; var avatar: AvatarFlag? }
private struct AvatarAsset: Decodable { var path: String? }
private struct AvatarState: Decodable { var asset: String?; var fallback: String? }
private struct AvatarManifest: Decodable { var version: Int?; var poster: String?; var assets: [AvatarAsset]?; var states: [String: AvatarState]? }
private struct SpeechEnvelope: Decodable { var hop_ms: Double?; var values: [Double]? }
private struct GenerationBootstrap: Decodable { var generation: Int? }
private struct HitlJob: Decodable { var id: String }
private struct HitlJobList: Decodable { var jobs: [HitlJob]? }
#endif
