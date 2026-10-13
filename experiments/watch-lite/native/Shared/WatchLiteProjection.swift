import Foundation

struct WatchLiteProjection: Codable, Equatable {
  struct InputInfo: Codable, Equatable {
    var accepted: Bool
    var version: String
    var error: String?
    var usedPrevious: Bool
  }

  struct Freshness: Codable, Equatable {
    var kind: String
    var sourceSampledAt: String?
    var taskSourceSampledAt: String?
    var generatedAt: String?
    var hostSeenAt: String?
    var lastValidAt: String?
    var generatedAtIsNotSourceFresh: Bool
    var hostSeenIsNotSourceFresh: Bool
  }

  struct Quota: Codable, Equatable {
    var opaqueId: String
    var publicAlias: String
    var pct: Double?
    var direction: String?
    var windowLabel: String?
    var windowMs: Double?
    var resetsAt: String?
    var confidence: String
    var lastValidPct: Double?
    var lastValidAt: String?
    var lastValidConfidence: String?
    var lastValidDirection: String?
    var lastValidWindowLabel: String?
    var lastValidWindowMs: Double?
    var evidenceMissing: Bool
  }

  struct Task: Codable, Equatable {
    var opaqueId: String
    var publicAlias: String
    var state: String
    var stateConfidence: String
    var waitReason: String?
    var waitIsPermissionApproval: Bool
    var idleIsSuccess: Bool
    var lastActivityAt: String?
  }

  struct Counts: Codable, Equatable {
    var active: Int?
    var waitingInput: Int?
    var countsAre: String
  }

  var schema: String
  var demo: Bool
  var clockMode: String
  var evaluatedAt: String
  var availability: String
  var input: InputInfo
  var freshness: Freshness
  var quota: Quota?
  var tasks: [Task]
  var counts: Counts
}

enum DemoScenario: String, CaseIterable, Identifiable {
  case fresh
  case stale
  case offline
  case unknown

  var id: String { rawValue }

  var title: String {
    switch self {
    case .fresh: return "新鲜"
    case .stale: return "过期"
    case .offline: return "离线"
    case .unknown: return "未知"
    }
  }
}

enum ClockMode: String {
  case real
  case demo
}

struct WatchLiteDisplay: Equatable {
  var scenario: DemoScenario
  var projection: WatchLiteProjection
  var now: Date
  var clockMode: ClockMode
  var kind: String
  var countsAre: String

  var isDemo: Bool { projection.demo }

  var freshnessCopy: String {
    DemoScenario(rawValue: kind)?.title ?? "未知"
  }

  var quotaPercentText: String {
    guard let pct = projection.quota?.pct else { return "未知" }
    let value = pct.rounded() == pct ? String(Int(pct)) : String(pct)
    return "\(value)%"
  }

  var complicationPercentText: String {
    if kind == "unknown" { return "未知" }
    if projection.quota?.evidenceMissing == true { return "未知" }
    return quotaPercentText
  }

  var waitingText: String {
    if countsAre == "unknown" { return "未知" }
    let count = projection.counts.waitingInput ?? 0
    switch countsAre {
    case "historical":
      return "\(count)（历史，非当前）"
    default:
      return "\(count)"
    }
  }

  var complicationWaitingText: String {
    if countsAre == "unknown" { return "待输入 未知" }
    let count = projection.counts.waitingInput ?? 0
    if countsAre == "historical" {
      return "待输入 \(count)·史"
    }
    return "待输入 \(count)"
  }

  var lastValidLine: String {
    guard let quota = projection.quota else { return "无" }
    guard let pct = quota.lastValidPct else { return "无" }
    let direction = quota.lastValidDirection ?? (quota.evidenceMissing ? nil : quota.direction)
    let window = quota.lastValidWindowLabel ?? (quota.evidenceMissing ? nil : quota.windowLabel)
    guard let direction, let window, !direction.isEmpty, !window.isEmpty else {
      return "无完整窗口/方向"
    }
    let pctText = pct.rounded() == pct ? String(Int(pct)) : String(pct)
    let dirText = direction == "remaining" ? "剩余" : "已用"
    return "\(dirText) \(pctText)% · \(window) @ \(quota.lastValidAt ?? "无")"
  }
}
