import SwiftUI
import WidgetKit

struct WatchLiteProvider: TimelineProvider {
  func placeholder(in context: Context) -> WatchLiteEntry {
    entry(now: Date())
  }

  func getSnapshot(in context: Context, completion: @escaping (WatchLiteEntry) -> Void) {
    completion(entry(now: Date()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<WatchLiteEntry>) -> Void) {
    let now = Date()
    let next = now.addingTimeInterval(15 * 60)
    completion(Timeline(entries: [entry(now: now)], policy: .after(next)))
  }

  private func entry(now: Date) -> WatchLiteEntry {
    let launch = DemoLaunch(scenario: .fresh, now: nil, clockMode: .real)
    let display = DemoStore.display(for: launch)
    return WatchLiteEntry(date: now, display: display)
  }
}

struct WatchLiteEntry: TimelineEntry {
  let date: Date
  let display: WatchLiteDisplay
}

struct WatchLiteWidgetView: View {
  @Environment(\.widgetFamily) private var family
  var entry: WatchLiteEntry

  var body: some View {
    switch family {
    case .accessoryCircular:
      circular
    case .accessoryCorner:
      circular
        .widgetLabel {
          Text(entry.display.complicationWaitingText)
        }
    case .accessoryInline:
      Text("DEMO \(entry.display.complicationWaitingText)")
    default:
      rectangular
    }
  }

  private var circular: some View {
    VStack(spacing: 1) {
      Text("DEMO")
        .font(.caption2)
        .fontWeight(.bold)
      Text(entry.display.complicationPercentText)
        .font(.headline)
        .minimumScaleFactor(0.6)
        .lineLimit(1)
    }
  }

  private var rectangular: some View {
    VStack(alignment: .leading, spacing: 2) {
      Text("DEMO · \(entry.display.freshnessCopy)")
        .font(.headline)
        .minimumScaleFactor(0.7)
        .lineLimit(1)
      Text(quotaSummary)
        .font(.caption)
        .lineLimit(2)
      Text(entry.display.complicationWaitingText)
        .font(.caption2)
        .lineLimit(2)
    }
  }

  private var quotaSummary: String {
    if entry.display.kind == "unknown" || entry.display.projection.quota?.evidenceMissing == true {
      return "额度未知"
    }
    let direction = entry.display.projection.quota?.direction == "remaining" ? "剩余" : "已用"
    return "\(direction) \(entry.display.quotaPercentText) · \(entry.display.projection.quota?.windowLabel ?? "")"
  }
}

struct WatchLiteWidget: Widget {
  let kind = "WatchLiteWidget"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: WatchLiteProvider()) { entry in
      WatchLiteWidgetView(entry: entry)
        .containerBackground(.fill.tertiary, for: .widget)
        .widgetURL(URL(string: "watchlite-demo://open"))
    }
    .configurationDisplayName("Watch Lite")
    .description("只读演示：额度或待输入。点击打开 App。")
    .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryInline, .accessoryRectangular])
  }
}
