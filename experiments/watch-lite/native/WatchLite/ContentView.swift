import SwiftUI

struct ContentView: View {
  let display: WatchLiteDisplay

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 10) {
        demoBanner
        header
        freshnessSection
        quotaSection
        taskSection
        notes
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, 8)
      .padding(.bottom, 12)
    }
  }

  private var demoBanner: some View {
    Text("DEMO")
      .font(.headline)
      .fontWeight(.heavy)
      .tracking(1.2)
      .foregroundStyle(.black)
      .frame(maxWidth: .infinity)
      .padding(.vertical, 6)
      .background(Color.orange)
      .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
      .accessibilityLabel("演示")
  }

  private var header: some View {
    VStack(alignment: .leading, spacing: 2) {
      Text("Watch Lite")
        .font(.headline)
      Text("场景 · \(display.scenario.title)")
        .font(.body)
      Text(display.clockMode == .demo ? "演示时钟（固定采样）" : "真实时钟")
        .font(.caption)
        .foregroundStyle(.secondary)
    }
  }

  private var freshnessSection: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text("数据有效性")
        .font(.headline)
      Text(freshnessTitle)
        .font(.body)
      Text("源采样 \(display.projection.freshness.sourceSampledAt ?? "无")")
        .font(.caption)
        .lineLimit(3)
      Text("generatedAt / 主机 seen 不是源新鲜度")
        .font(.caption2)
        .foregroundStyle(.secondary)
        .lineLimit(3)
    }
  }

  private var quotaSection: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text("额度")
        .font(.headline)
      if let quota = display.projection.quota {
        Text(quota.publicAlias)
          .font(.body)
        Text(quotaLine(quota))
          .font(.title3)
          .minimumScaleFactor(0.7)
          .lineLimit(2)
        Text("置信 \(quota.confidence)")
          .font(.caption)
        Text("上次有效 \(display.lastValidLine)")
          .font(.caption)
          .foregroundStyle(.secondary)
          .fixedSize(horizontal: false, vertical: true)
      } else {
        Text("未知")
          .font(.title3)
      }
    }
  }

  private var taskSection: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text("任务 / 待输入")
        .font(.headline)
      Text("待输入 \(display.waitingText)")
        .font(.body)
      Text("进行中 \(activeText)")
        .font(.body)
      ForEach(display.projection.tasks, id: \.opaqueId) { task in
        VStack(alignment: .leading, spacing: 1) {
          Text(task.publicAlias)
            .font(.body)
          Text(taskLine(task))
            .font(.caption)
            .foregroundStyle(.secondary)
            .lineLimit(4)
        }
        .padding(.top, 2)
      }
    }
  }

  private var notes: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text("说明")
        .font(.headline)
      Text("只读演示。wait/needs_input 不是权限批准。idle 不是成功。最近活动不是进度。无审批或 handoff。")
        .font(.caption)
        .foregroundStyle(.secondary)
        .lineLimit(8)
    }
  }

  private var freshnessTitle: String {
    switch display.kind {
    case "fresh": return "新鲜"
    case "stale": return "过期（历史值，不是当前）"
    case "offline": return "离线（上次有效值）"
    default: return "未知"
    }
  }

  private var activeText: String {
    if display.countsAre == "unknown" { return "未知" }
    let count = display.projection.counts.active ?? 0
    if display.countsAre == "historical" {
      return "\(count)（历史，非当前）"
    }
    return "\(count)"
  }

  private func quotaLine(_ quota: WatchLiteProjection.Quota) -> String {
    if quota.evidenceMissing || quota.pct == nil || quota.direction == nil || quota.windowLabel == nil {
      return "未知（缺方向或窗口证据）"
    }
    let direction = quota.direction == "remaining" ? "剩余" : "已用"
    return "\(direction) \(display.quotaPercentText) · \(quota.windowLabel ?? "")"
  }

  private func taskLine(_ task: WatchLiteProjection.Task) -> String {
    let confidence = task.stateConfidence == "direct" ? "直接" : task.stateConfidence == "derived" ? "推测" : "未知来源"
    switch task.state {
    case "wait":
      return "待输入（不是权限批准）· \(confidence)"
    case "idle":
      return "空闲（不是成功）· \(confidence)"
    case "active":
      return "进行中 · \(confidence)"
    case "done":
      return "结束 · \(confidence)"
    case "fail":
      return "失败 · \(confidence)"
    default:
      return "未知状态 · \(confidence)"
    }
  }
}
