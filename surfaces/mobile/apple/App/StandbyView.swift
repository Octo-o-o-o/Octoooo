#if os(iOS)
import SwiftUI
import UIKit
import OctoCore

struct StandbyView: View {
    @ObservedObject var store: SurfaceStore
    @ObservedObject var media: DisplayMedia
    var onOpenUsage: () -> Void
    var onOpenTasks: () -> Void
    var onOpenSettings: () -> Void = {}
    @State private var photoIndex = 0
    @Environment(\.fontStep) private var fontStep

    private var unread: Int { store.activities.filter { !activityClosed($0) }.count }
    private var cutout: LockInsets {
        let inset = Self.windowSafeArea
        return LockInsets(leading: inset.left, trailing: inset.right, top: inset.top, bottom: inset.bottom)
    }
    private static var keyWindow: UIWindow? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? scenes.first?.windows.first
    }
    private static var windowSafeArea: UIEdgeInsets { keyWindow?.safeAreaInsets ?? .zero }
    private var photographic: Bool { media.photosOn && !media.photos.isEmpty }
    private var minimalOn: Bool { media.lockMinimal && photographic }
    private var cover: URL? { photographic ? media.photos[safe: photoIndex % max(media.photos.count, 1)] : nil }

    var body: some View {
        GeometryReader { geo in
            let canvas = StandbyCanvas(size: geo.size, cutout: cutout)
            let usage = DisplayAmbient.saverRows(UsageBoard.cards(store.usage), limit: fontStep.rowLimit(canvas.usageLimit))
            let tasks = DisplayAmbient.lockTasks(store.sources, limit: fontStep.rowLimit(canvas.taskLimit))
            Group {
                if UIDevice.current.userInterfaceIdiom == .phone {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 24) {
                            timepiece(canvas)
                            if !store.presentationReady {
                                SurfaceConnectionPanel(store: store).environment(\.colorScheme, .dark)
                            } else if !minimalOn {
                                usagePanel(canvas, usage: usage)
                                taskPanel(tasks, compact: true, hug: true)
                            }
                        }
                        .padding(.horizontal, 20).padding(.top, 16).padding(.bottom, 24)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                } else if !store.presentationReady {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 28) {
                            timepiece(canvas)
                            SurfaceConnectionPanel(store: store).environment(\.colorScheme, .dark)
                                .frame(maxWidth: 560, alignment: .leading)
                        }.padding(32).frame(maxWidth: .infinity, alignment: .leading)
                    }
                } else {
                    lockBoard(canvas: canvas, usage: usage, tasks: tasks)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
            .background {
                GeometryReader { backdrop in
                    background.frame(width: backdrop.size.width, height: backdrop.size.height).clipped()
                }.ignoresSafeArea()
            }
        }
        .navigationBarHiddenCompat()
        .task(id: media.photos.count) {
            guard photographic, media.photos.count > 1 else { return }
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(DisplayAmbient.photoInterval))
                photoIndex = (photoIndex + 1) % media.photos.count
            }
        }
        .accessibilityIdentifier("lock-screen")
        .onAppear { UIDevice.current.isBatteryMonitoringEnabled = true }
    }

    private func batteryInk(_ value: LockBattery) -> Color {
        switch value.tone {
        case "charging": return Color(red: 0.23, green: 0.66, blue: 0.62)
        case "low": return Color(red: 0.90, green: 0.64, blue: 0.35)
        default: return meta
        }
    }

    private func currentBattery() -> LockBattery {
        let device = UIDevice.current
        if !device.isBatteryMonitoringEnabled { device.isBatteryMonitoringEnabled = true }
        let level = device.batteryLevel
        let charging = device.batteryState == .charging || device.batteryState == .full
        if level < 0 {
            return LockBattery(present: true, percent: 0, charging: charging, known: false)
        }
        return LockBattery(present: true, percent: Int((level * 100).rounded()), charging: charging)
    }

    private var isiOS26Accessory: Bool {
        if #available(iOS 26.0, *) { return true }
        return false
    }

    @ViewBuilder
    private var background: some View {
        if let cover, let image = UIImage(contentsOfFile: cover.path) {
            Image(uiImage: image)
                .resizable()
                .scaledToFill()
                .ignoresSafeArea()
            LinearGradient(
                colors: [Color.black.opacity(0.28), Color.black.opacity(0.16), Color.black.opacity(0.62)],
                startPoint: .top,
                endPoint: .bottom
            ).ignoresSafeArea()
        } else {
            Color(red: 0.055, green: 0.06, blue: 0.075).ignoresSafeArea()
        }
    }

    private var ink: Color { photographic ? .white : Color(red: 0.96, green: 0.95, blue: 0.92) }
    private var meta: Color { photographic ? Color.white.opacity(0.68) : Color.white.opacity(0.52) }

    @ViewBuilder
    private func lockBoard(canvas: StandbyCanvas, usage: [DisplayAmbient.SaverRow], tasks: [DisplayAmbient.LockTask]) -> some View {
        let showTasks = !minimalOn
        Group {
            if canvas.landscape {
                HStack(alignment: .top, spacing: 0) {
                    leftColumn(canvas, usage: usage)
                        .frame(width: canvas.usageWidth, alignment: .topLeading)
                        .frame(maxHeight: .infinity, alignment: .topLeading)
                    Spacer(minLength: canvas.artGap)
                    if showTasks {
                        taskPanel(tasks, compact: canvas.wide, hug: true)
                            .frame(width: canvas.taskWidth)
                            .frame(maxHeight: .infinity, alignment: .topLeading)
                    }
                }
            } else if canvas.portraitSplit {
                let stacked = canvas.stacksPortraitUsage(taskCount: tasks.count, usageCount: usage.count)
                VStack(alignment: .leading, spacing: 0) {
                    if stacked && !minimalOn {
                        VStack(alignment: .leading, spacing: 20) {
                            timepiece(canvas)
                            usagePanel(canvas, usage: usage, stacked: true)
                        }
                    } else {
                        HStack(alignment: .top, spacing: canvas.gap) {
                            timepiece(canvas)
                                .frame(maxWidth: canvas.timeWidth, alignment: .topLeading)
                            if !minimalOn {
                                usagePanel(canvas, usage: usage, stacked: false)
                            }
                            Spacer(minLength: 0)
                        }
                    }
                    Spacer(minLength: 16)
                    if showTasks {
                        taskPanel(tasks, compact: true, hug: true)
                            .padding(.bottom, 12)
                    }
                }
            } else {
                VStack(alignment: .leading, spacing: 20) {
                    timepiece(canvas)
                    if !minimalOn { usagePanel(canvas, usage: usage) }
                    if showTasks { taskPanel(tasks, compact: true, hug: true) }
                    Spacer(minLength: 0)
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding(.leading, canvas.insetX)
        .padding(.trailing, canvas.insetEnd)
        .padding(.top, canvas.insetTop)
        .padding(.bottom, canvas.insetBottom)
        .contentShape(Rectangle())
        .onTapGesture(perform: onOpenUsage)
        .gesture(
            DragGesture(minimumDistance: 36).onEnded { value in
                if value.translation.width < -56 { onOpenUsage() }
                else if value.translation.width > 56 { onOpenSettings() }
            }
        )
    }

    private func leftColumn(_ canvas: StandbyCanvas, usage: [DisplayAmbient.SaverRow]) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            timepiece(canvas)
            if !minimalOn {
                usagePanel(canvas, usage: usage)
                    .padding(.top, canvas.usageGap)
            }
            Spacer(minLength: 8)
        }
    }

    private func timepiece(_ canvas: StandbyCanvas) -> some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let clock = DisplayTime.nowClock(context.date)
            let parts = clock.split(separator: ":")
            let shown = currentBattery()
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 0) {
                    Text(DisplayAmbient.joinMeta(DisplayTime.airDate(DisplayTime.nowLockDate(context.date)), DisplayTime.nowWeekday(context.date)))
                    if shown.visible && !media.hideBattery {
                        Text("  ·  ")
                        Text(shown.text)
                            .foregroundStyle(batteryInk(shown))
                            .accessibilityIdentifier("lock-battery")
                    }
                }
                .scaledFont(size: canvas.metaSize, weight: .medium)
                .tracking(1.8)
                .foregroundStyle(meta)
                HStack(alignment: .firstTextBaseline, spacing: 2) {
                    Text(parts.first.map(String.init) ?? "--")
                        .font(.system(size: canvas.clock, weight: .ultraLight, design: .serif))
                        .foregroundStyle(ink)
                        .accessibilityIdentifier("lock-clock")
                    Text(":")
                        .font(.system(size: canvas.colon, weight: .ultraLight, design: .serif))
                        .foregroundStyle(meta)
                    Text(parts.dropFirst().first.map(String.init) ?? "--")
                        .font(.system(size: canvas.clock, weight: .ultraLight, design: .serif))
                        .foregroundStyle(ink)
                }
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.72)
                .frame(maxWidth: .infinity, alignment: .leading)
                if !media.weather.isEmpty {
                    Text(media.weather)
                        .scaledFont(size: canvas.weatherSize, weight: .light)
                        .tracking(1.4)
                        .foregroundStyle(photographic ? Color.white.opacity(0.84) : Color.white.opacity(0.72))
                        .accessibilityIdentifier("lock-meta")
                }

            }
        }
        .onTapGesture(perform: onOpenUsage)
    }

    private func usagePanel(_ canvas: StandbyCanvas, usage: [DisplayAmbient.SaverRow], stacked: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: canvas.portraitSplit ? 8 : 10) {
            Text("用量 · 7 天")
                .scaledFont(size: 12, weight: .semibold)
                .tracking(1.6)
                .foregroundStyle(meta)
            if usage.isEmpty {
                Text(store.lastSync == nil && store.connected ? store.status : (store.connected ? "暂无已授权用量" : store.status))
                    .font(.subheadline)
                    .foregroundStyle(meta)
            } else {
                ForEach(usage) { row in
                    lockUsageRow(row, compact: canvas.portraitSplit && !stacked, hideAccount: canvas.portraitSplit && !stacked)
                }
            }
        }
        .frame(width: canvas.portraitSplit ? canvas.usageWidth(stacked: stacked) : canvas.usageWidth, alignment: .leading)
        .onTapGesture(perform: onOpenUsage)
        .accessibilityIdentifier("lock-usage")
    }

    private func lockUsageRow(_ row: DisplayAmbient.SaverRow, compact: Bool, hideAccount: Bool = false) -> some View {
        let token = row.item.value.text("metric") == "token_count"
        let percent = UsageText.percent(row.item)
        let stale = UsageText.stale(row.item)
        let title = hideAccount ? row.name : [row.name, row.account].filter { !$0.isEmpty }.joined(separator: " · ")
        return VStack(alignment: .leading, spacing: compact ? 5 : 7) {
            HStack(spacing: 8) {
                ProviderMark(id: row.id, name: row.name, size: compact ? 18 : 20)
                Text(title)
                    .font(compact ? .footnote : .subheadline)
                    .foregroundStyle(stale ? meta : ink)
                    .lineLimit(1)
                Spacer(minLength: 6)
                if token {
                    Text(UsageFormatting.label(row.item)).font(.subheadline).foregroundStyle(ink)
                } else {
                    HStack(alignment: .firstTextBaseline, spacing: 2) {
                        Text(percent == nil ? "—" : "\(Int(percent!))")
                            .scaledFont(size: compact ? 16 : 18, weight: .light)
                            .foregroundStyle(stale ? meta : ink)
                        if percent != nil {
                            Text("%").font(.caption2).foregroundStyle(meta)
                        }
                    }
                }
            }
            if !token {
                ProgressView(value: min(percent ?? 0, 100), total: 100)
                    .tint(usageTone(percent: percent, stale: stale))
            }
        }
    }

    private func taskPanel(_ tasks: [DisplayAmbient.LockTask], compact: Bool, hug: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("任务")
                .scaledFont(size: 12, weight: .semibold)
                .tracking(1.8)
                .foregroundStyle(meta)
                .padding(.bottom, 4)
            if tasks.isEmpty {
                Text(store.connected ? "暂无进行中事项" : "连接后显示已授权事项").font(.subheadline).foregroundStyle(meta)
            } else {
                ForEach(Array(tasks.enumerated()), id: \.element.id) { index, task in
                    if index > 0 { Divider().opacity(0.22) }
                    lockTaskRow(task, compact: compact)
                }
            }
            if !hug { Spacer(minLength: 0) }
        }
        .padding(compact ? 16 : 20)
        .frame(maxWidth: .infinity, maxHeight: hug ? nil : .infinity, alignment: .topLeading)
        .fixedSize(horizontal: false, vertical: hug)
        .background(Color.black.opacity(0.24), in: RoundedRectangle(cornerRadius: 22))
        .onTapGesture(perform: onOpenTasks)
        .accessibilityIdentifier("lock-tasks")
    }

    private func lockTaskRow(_ task: DisplayAmbient.LockTask, compact: Bool) -> some View {
        let tone: Color = {
            switch task.status {
            case "needs_attention": return .orange
            case "completed": return meta
            default: return Color(red: 0.35, green: 0.78, blue: 0.72)
            }
        }()
        return HStack(spacing: 10) {
            ProviderMark(id: task.source, name: task.source, size: 20)
            VStack(alignment: .leading, spacing: 2) {
                Text(task.name)
                    .font(compact ? .footnote : .subheadline)
                    .foregroundStyle(task.status == "completed" ? meta : ink)
                    .lineLimit(1)
                let sub = DisplayAmbient.joinMeta(task.detail, DisplayTime.relative(task.observedAt))
                if !sub.isEmpty { Text(sub).font(.caption).foregroundStyle(meta).lineLimit(1) }
            }
            .layoutPriority(0)
            Spacer(minLength: 8)
            Text(task.statusLabel)
                .font(.caption.weight(.medium))
                .foregroundStyle(tone)
                .lineLimit(1)
                .layoutPriority(1)
        }
        .padding(.vertical, compact ? 5 : 6)
    }

    private func dock(_ canvas: StandbyCanvas) -> some View {
        VStack(spacing: 0) {
            Rectangle().fill(Color.white.opacity(0.18)).frame(height: 1)
            HStack(spacing: 12) {
                dockJump("用量", canvas: canvas, action: onOpenUsage)
                dockJump("事项", canvas: canvas, action: onOpenTasks)
                VStack(alignment: .leading, spacing: 4) {
                    Text(DisplayAmbient.trackTitle(media.track).ifEmpty(media.status))
                        .scaledFont(size: canvas.landscape ? 18 : 16, weight: .regular)
                        .lineLimit(1)
                    Text(DisplayAmbient.joinMeta(media.available ? (media.filterAll ? "全部" : media.folder) : "等待导入", media.available ? (media.playing ? "正在播放" : "已暂停") : media.status))
                        .scaledFont(size: canvas.landscape ? 13 : 12)
                        .tracking(1.2)
                        .foregroundStyle(meta)
                        .lineLimit(1)
                }
                .foregroundStyle(ink)
                .onTapGesture { if media.available { media.toggle() } }
                .accessibilityIdentifier("lock-nowplaying")
                Spacer(minLength: 16)
                if unread > 0 {
                    HStack(spacing: 8) {
                        Circle().fill(Color(red: 0.23, green: 0.66, blue: 0.62)).frame(width: 6, height: 6)
                        Text("未读 \(unread)").scaledFont(size: 15, weight: .medium).foregroundStyle(ink)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                    .background(Color.white.opacity(0.14), in: Capsule())
                    .overlay(Capsule().stroke(Color.white.opacity(0.16), lineWidth: 1))
                    .onTapGesture(perform: onOpenTasks)
                    .accessibilityIdentifier("lock-unread")
                }
                dockPlayMark
                    .frame(width: canvas.landscape ? 44 : 36, height: canvas.landscape ? 44 : 36)
                    .contentShape(Rectangle())
                    .onTapGesture { media.toggle() }
                    .accessibilityIdentifier("lock-play")
                    .accessibilityAddTraits(.isButton)
                dockNextMark
                    .frame(width: canvas.landscape ? 44 : 36, height: canvas.landscape ? 44 : 36)
                    .contentShape(Rectangle())
                    .onTapGesture { media.nextTrack() }
                    .accessibilityIdentifier("lock-next")
                    .accessibilityAddTraits(.isButton)
            }
            .padding(.leading, canvas.dockPadX)
            .padding(.trailing, canvas.dockPadEnd)
            .frame(maxWidth: .infinity, minHeight: canvas.dockHeight, alignment: .center)
            .padding(.bottom, canvas.dockBottom)
        }
        .frame(maxWidth: .infinity)
        .background(Color.black.opacity(photographic ? 0.42 : 0.56))
    }

    private func dockJump(_ title: String, canvas: StandbyCanvas, action: @escaping () -> Void) -> some View {
        Text(title)
            .scaledFont(size: canvas.landscape ? 15 : 13, weight: .medium)
            .foregroundStyle(ink)
            .padding(.horizontal, canvas.landscape ? 12 : 10)
            .padding(.vertical, 7)
            .background(Color.white.opacity(0.14), in: Capsule())
            .contentShape(Capsule())
            .onTapGesture(perform: action)
            .accessibilityAddTraits(.isButton)
            .accessibilityIdentifier(title == "用量" ? "lock-open-usage" : "lock-open-tasks")
    }

    @ViewBuilder
    private var dockPlayMark: some View {
        if media.playing {
            HStack(spacing: 4) {
                Capsule().fill(Color.white).frame(width: 4, height: 18)
                Capsule().fill(Color.white).frame(width: 4, height: 18)
            }
        } else {
            Text("▶").scaledFont(size: 18, weight: .medium).foregroundStyle(Color.white)
        }
    }

    private var dockNextMark: some View {
        HStack(spacing: 1) {
            Text("▶").scaledFont(size: 16, weight: .medium).foregroundStyle(Color.white)
            Capsule().fill(Color.white).frame(width: 3, height: 16)
        }
    }
}

private struct StandbyCanvas {
    let lock: LockCanvas
    init(size: CGSize, cutout: LockInsets = .zero) {
        lock = LockCanvas(width: size.width, height: size.height, cutout: cutout)
    }
    var width: CGFloat { lock.width }
    var height: CGFloat { lock.height }
    var landscape: Bool { lock.landscape }
    var portraitSplit: Bool { lock.portraitSplit }
    var wide: Bool { lock.wide }
    var insetX: CGFloat { lock.insetX }
    var insetEnd: CGFloat { lock.insetEnd }
    var insetTop: CGFloat { lock.insetTop }
    var insetBottom: CGFloat { lock.insetBottom }
    var gap: CGFloat { lock.gap }
    var usageGap: CGFloat { lock.usageGap }
    var artGap: CGFloat { max(lock.artGap, lock.gap) }
    var clock: CGFloat { lock.clock }
    var colon: CGFloat { lock.colon }
    var metaSize: CGFloat { lock.metaSize }
    var weatherSize: CGFloat { lock.weatherSize }
    var taskWidth: CGFloat { lock.taskWidth }
    var usageWidth: CGFloat { lock.usageWidth }
    func usageWidth(stacked: Bool) -> CGFloat { lock.usageWidth(stacked: stacked) }
    func stacksPortraitUsage(taskCount: Int, usageCount: Int) -> Bool {
        lock.stacksPortraitUsage(taskCount: taskCount, usageCount: usageCount)
    }
    var timeWidth: CGFloat { lock.timeWidth }
    var usageLimit: Int { lock.usageLimit }
    var taskLimit: Int { lock.taskLimit }
    var dockPadX: CGFloat { lock.dockPadX }
    var dockPadEnd: CGFloat { lock.dockPadEnd }
    var dockBottom: CGFloat { lock.dockBottom }
    var dockHeight: CGFloat { lock.dockHeight }
}

struct MusicAccessory: View {
    @ObservedObject var media: DisplayMedia
    var body: some View {
        HStack(spacing: 16) {
            Button(action: media.toggle) {
                Image(systemName: media.playing ? "pause.fill" : "play.fill")
            }
            .accessibilityIdentifier("lock-play")
            VStack(alignment: .leading, spacing: 2) {
                Text(DisplayAmbient.trackTitle(media.track).ifEmpty(media.status)).lineLimit(1)
                Text(DisplayAmbient.joinMeta(media.filterAll ? "全部" : media.folder, media.playing ? "正在播放" : "已暂停"))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            Button(action: media.nextTrack) {
                Image(systemName: "forward.fill")
            }
            .accessibilityIdentifier("lock-next")
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 8)
    }
}

private extension Array {
    subscript(safe index: Int) -> Element? {
        indices.contains(index) ? self[index] : nil
    }
}

private extension String {
    func ifEmpty(_ fallback: String) -> String { isEmpty ? fallback : self }
}
#endif
