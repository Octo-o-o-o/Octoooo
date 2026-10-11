import Foundation

public enum PresentationCapability {
    public static let contract = "anyvia.presentation/1"
    public static func cloudSpeechAllowed(channel: String) -> Bool { channel == "device" }
    public static let watchAudio = "unsupported"
    public static let watchAvatar = "static"
}

public enum SpritePose: String, Equatable, Sendable {
    case idle
    case mouthClosed = "mouth_closed"
    case mouthHalf = "mouth_half"
    case mouthOpen = "mouth_open"
}

public enum SpriteClock {
    /// 播放位置是毫秒。没有嘴图时保持静态 poster；停播闭嘴，不用到达时间代替时钟。
    public static func pose(positionMs: Double, hopMs: Double, energies: [Double], mouthImages: Bool, playing: Bool) -> SpritePose {
        guard mouthImages else { return .idle }
        guard playing, hopMs > 0, !energies.isEmpty, positionMs.isFinite else { return .mouthClosed }
        let index = min(energies.count - 1, max(0, Int(positionMs / hopMs)))
        let energy = energies[index]
        if energy > 0.18 { return .mouthOpen }
        if energy > 0.06 { return .mouthHalf }
        return .mouthClosed
    }
}

public enum SpeechCue: Equatable, Sendable {
    case auto(turn: String, resultKind: String, opaqueRef: String, generation: Int)
    case hitl(jobID: String, clientGeneration: Int, generation: Int)

    /// Local reply speech and gateway auto cues share one device preference.
    /// Human approval cues keep their separate admission checks.
    public func admittedForDevice(autoReplies: Bool, localReplyPlayback: Bool) -> Bool {
        switch self {
        case .auto: return autoReplies && !localReplyPlayback
        case .hitl: return true
        }
    }

    public static func decode(_ value: JSONValue) -> SpeechCue? {
        guard value["type"].string == "presentation.speech" else { return nil }
        let generation = Int(value["generation"].number ?? -1)
        if value["intent"].string == "hitl" {
            guard let job = value["job_id"].string, !job.isEmpty else { return nil }
            return .hitl(jobID: job, clientGeneration: Int(value["client_generation"].number ?? 0), generation: generation)
        }
        guard value["intent"].string == "auto",
              let ref = value["opaque_ref"].string, !ref.isEmpty,
              let turn = value["origin"]["turn"].string, !turn.isEmpty else { return nil }
        let kind = value["origin"]["result_kind"].string == "action_result" ? "action_result" : "reply"
        return .auto(turn: turn, resultKind: kind, opaqueRef: ref, generation: generation)
    }

    public static func autoNonce(turn: String, resultKind: String) -> String {
        let compact = turn.replacingOccurrences(of: "-", with: "")
        let prefix = resultKind == "action_result" ? "ax" : "ar"
        return String((prefix + compact).prefix(80))
    }
}

public struct SpeechInbox: Equatable, Sendable {
    public private(set) var items: [SpeechCue] = []
    public let limit: Int
    public init(limit: Int = 64) { self.limit = max(1, limit) }
    public mutating func push(_ cue: SpeechCue) {
        if items.count >= limit { items.removeFirst() }
        items.append(cue)
    }
    public mutating func drain() -> [SpeechCue] {
        let batch = items
        items = []
        return batch
    }
}

public struct HitlAdmission: Equatable, Sendable {
    public private(set) var seen: Set<String> = []
    public private(set) var pending: [String] = []
    public private(set) var ready = false
    public let limit: Int
    public init(limit: Int = 64) { self.limit = max(1, limit) }
    public mutating func reset() {
        seen = []
        pending = []
        ready = false
    }
    public mutating func offer(_ id: String) -> Bool {
        guard !id.isEmpty else { return false }
        if !ready {
            if !pending.contains(id) {
                if pending.count >= limit { pending.removeFirst() }
                pending.append(id)
            }
            return false
        }
        return seen.insert(id).inserted
    }
    /// 失败时不调用。成功后历史 id 进入 seen，排队中的新 id 返回且可播放。
    public mutating func baseline(_ ids: [String]) -> [String] {
        let live = Set(pending)
        for id in ids where !id.isEmpty && !live.contains(id) {
            seen.insert(id)
        }
        ready = true
        let queued = pending
        pending = []
        return queued.filter { seen.insert($0).inserted }
    }
}

public enum SpeechHandoff {
    /// 交给播放器之前没拿到音频焦点：还没 start 就取消作业；已经 start 则上报取消，不能留下 start_committed。
    public static func terminal(claimed: Bool, started: Bool) -> String {
        if claimed { return "play" }
        return started ? "playback_cancelled" : "cancel"
    }
}
