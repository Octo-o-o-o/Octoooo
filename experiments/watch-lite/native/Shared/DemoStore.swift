import Foundation

enum DemoStore {
  static func loadProjection(_ scenario: DemoScenario) -> WatchLiteProjection {
    guard let url = Bundle.main.url(forResource: scenario.rawValue, withExtension: "json") else {
      return missingProjection()
    }
    do {
      let data = try Data(contentsOf: url)
      return try JSONDecoder().decode(WatchLiteProjection.self, from: data)
    } catch {
      return missingProjection()
    }
  }

  static func display(for launch: DemoLaunch) -> WatchLiteDisplay {
    let projection = loadProjection(launch.scenario)
    let now = launch.evaluationDate()
    let kind = FreshnessRules.kind(
      sourceSampledAt: projection.freshness.sourceSampledAt,
      availability: projection.availability,
      now: now,
      usedPrevious: projection.input.usedPrevious
    )
    let taskKind = FreshnessRules.kind(
      sourceSampledAt: projection.freshness.taskSourceSampledAt,
      availability: projection.availability,
      now: now,
      usedPrevious: projection.input.usedPrevious
    )
    return WatchLiteDisplay(
      scenario: launch.scenario,
      projection: projection,
      now: now,
      clockMode: launch.clockMode,
      kind: kind,
      countsAre: FreshnessRules.countsAre(taskKind)
    )
  }

  private static func missingProjection() -> WatchLiteProjection {
    WatchLiteProjection(
      schema: "octoooo.watch-lite.projection.v1",
      demo: true,
      clockMode: "demo",
      evaluatedAt: "1970-01-01T00:00:00.000Z",
      availability: "unknown",
      input: .init(accepted: false, version: "unknown", error: "malformed", usedPrevious: false),
      freshness: .init(
        kind: "unknown",
        sourceSampledAt: nil,
        taskSourceSampledAt: nil,
        generatedAt: nil,
        hostSeenAt: nil,
        lastValidAt: nil,
        generatedAtIsNotSourceFresh: true,
        hostSeenIsNotSourceFresh: true
      ),
      quota: nil,
      tasks: [],
      counts: .init(active: nil, waitingInput: nil, countsAre: "unknown")
    )
  }
}
