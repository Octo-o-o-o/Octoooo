import Foundation

struct DemoLaunch: Equatable {
  var scenario: DemoScenario
  var now: Date?
  var clockMode: ClockMode

  func evaluationDate() -> Date {
    now ?? Date()
  }

  static func parse(arguments: [String], url: URL?) -> DemoLaunch {
    var scenario = DemoScenario.fresh
    var now: Date?
    var index = 0
    while index < arguments.count {
      let argument = arguments[index]
      if argument == "--demo-scenario", index + 1 < arguments.count {
        if let parsed = DemoScenario(rawValue: arguments[index + 1]) {
          scenario = parsed
        }
        index += 2
        continue
      }
      if argument == "--demo-now", index + 1 < arguments.count {
        now = ISODate.parse(arguments[index + 1])
        index += 2
        continue
      }
      index += 1
    }

    if let url, url.scheme == "watchlite-demo" {
      let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
      if let value = items.first(where: { $0.name == "scenario" })?.value,
         let parsed = DemoScenario(rawValue: value) {
        scenario = parsed
      }
      if let value = items.first(where: { $0.name == "now" })?.value {
        now = ISODate.parse(value)
      }
    }

    return DemoLaunch(
      scenario: scenario,
      now: now,
      clockMode: now == nil ? .real : .demo
    )
  }
}
