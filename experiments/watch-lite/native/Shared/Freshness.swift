import Foundation

enum FreshnessRules {
  static var freshMaxMs: Double {
    guard
      let url = Bundle.main.url(forResource: "freshness-rules", withExtension: "json"),
      let data = try? Data(contentsOf: url),
      let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
      let value = object["freshMaxMs"] as? Double
    else {
      return 300_000
    }
    return value
  }

  static func kind(
    sourceSampledAt: String?,
    availability: String,
    now: Date,
    usedPrevious: Bool
  ) -> String {
    if availability == "offline" {
      return "offline"
    }
    guard let sampled = ISODate.parse(sourceSampledAt) else {
      return "unknown"
    }
    let ageMs = now.timeIntervalSince(sampled) * 1000
    var value: String
    if ageMs > freshMaxMs || ageMs < 0 {
      value = "stale"
    } else {
      value = "fresh"
    }
    if usedPrevious && value == "fresh" {
      return availability == "offline" ? "offline" : "stale"
    }
    return value
  }

  static func countsAre(_ kind: String) -> String {
    switch kind {
    case "fresh": return "current"
    case "unknown": return "unknown"
    default: return "historical"
    }
  }
}
