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
    @AppStorage("octoooo.standby.amber") private var standbyAmber = false
    @State private var photoIndex = 0
    @State private var photoLuma: Double = 0.25
    @Environment(\.fontStep) private var fontStep

    private static let obsidian = Color(red: 0x26 / 255.0, green: 0x23 / 255.0, blue: 0x21 / 255.0)
    private static let nightstandCopper = Color(red: 0.784, green: 0.392, blue: 0.231)
    private static let solidCopper = Color(red: 0xA6 / 255.0, green: 0x53 / 255.0, blue: 0x36 / 255.0)
    private static let darkSkyCopper = Color(red: 0xE5 / 255.0, green: 0xAD / 255.0, blue: 0x91 / 255.0)
    private static let criticalAmber = Color(red: 0xF4 / 255.0, green: 0xB9 / 255.0, blue: 0x6B / 255.0)

    private var unread: Int {
        guard store.presentationReady else { return 0 }
        return store.activities.filter { !activityClosed($0) }.count
    }

    private var waitingCount: Int {
        guard store.presentationReady else { return 0 }
        let waitingActs = store.activities.filter {
            !activityClosed($0) && ["waiting", "needs_attention", "action_required", "hitl"].contains($0.value.text("status"))
        }.count
        let waitingSrcs = DisplayAmbient.sourceTaskGroups(store.sources).filter {
            $0.familyStatus == "needs_attention" || $0.familyStatus == "waiting"
        }.count
        return max(waitingActs, waitingSrcs)
    }

    private var cutout: LockInsets {
        let inset = Self.windowSafeArea
        return LockInsets(leading: inset.left, trailing: inset.right, top: inset.top, bottom: inset.bottom)
    }
    private static var keyWindow: UIWindow? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? scenes.first?.windows.first
    }
    private static var windowSafeArea: UIEdgeInsets { keyWindow?.safeAreaInsets ?? .zero }
    private var photographic: Bool { !standbyAmber && media.photosOn && !media.photos.isEmpty }
    private var minimalOn: Bool { media.lockMinimal }
    private var cover: URL? { photographic ? media.photos[safe: photoIndex % max(media.photos.count, 1)] : nil }
    private var isPhone: Bool { UIDevice.current.userInterfaceIdiom == .phone }
    private var offlineReconnecting: Bool { !store.presentationReady && store.linkPhase == .reconnecting }
    private var showsActiveConnectionCard: Bool {
        !store.presentationReady && [.connecting, .verifying, .pairing, .failed].contains(store.linkPhase)
    }

    private func isNightWindow(_ now: Date) -> Bool {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = DisplayTime.zone
        let comps = cal.dateComponents([.hour, .minute], from: now)
        let mins = (comps.hour ?? 0) * 60 + (comps.minute ?? 0)
        return mins >= (22 * 60 + 30) || mins < (6 * 60 + 30)
    }

    private func isAmberPhase(canvas: StandbyCanvas, now: Date) -> Bool {
        if standbyAmber { return true }
        guard isPhone, canvas.landscape, !photographic else { return false }
        let lowAmbient = (Self.keyWindow?.windowScene?.screen.brightness ?? 0.5) < 0.14
        return isNightWindow(now) || lowAmbient
    }

    var body: some View {
        TimelineView(.everyMinute) { timeline in
            GeometryReader { geo in
                let canvas = StandbyCanvas(size: geo.size, cutout: cutout)
                let amber = isAmberPhase(canvas: canvas, now: timeline.date)
                let rowCap = min(2, fontStep.rowLimit(2))
                let usage = store.presentationReady
                    ? DisplayAmbient.saverRows(UsageBoard.cards(store.usage), limit: rowCap)
                    : []
                let tasks = store.presentationReady
                    ? DisplayAmbient.lockTasks(store.sources, limit: rowCap)
                    : []
                ZStack(alignment: .topTrailing) {
                    Group {
                        if showsActiveConnectionCard {
                            ScrollView {
                                VStack(alignment: .leading, spacing: isPhone ? 24 : 28) {
                                    timepiece(canvas, now: timeline.date, amber: amber)
                                    SurfaceConnectionPanel(store: store)
                                        .environment(\.colorScheme, .dark)
                                        .frame(maxWidth: 560, alignment: .leading)
                                }
                                .padding(.leading, canvas.insetX)
                                .padding(.trailing, canvas.insetEnd)
                                .padding(.top, canvas.insetTop)
                                .padding(.bottom, 84)
                                .frame(maxWidth: .infinity, alignment: .leading)
                            }
                        } else if amber {
                            amberBedsideBoard(canvas: canvas, now: timeline.date)
                        } else {
                            folioBoard(canvas: canvas, now: timeline.date, usage: usage, tasks: tasks)
                        }
                    }
                    .frame(width: geo.size.width, height: geo.size.height)

                    cornerControls(canvas: canvas, amber: amber)
                }
                .frame(width: geo.size.width, height: geo.size.height)
                .background {
                    GeometryReader { backdrop in
                        background(amber: amber)
                            .frame(width: backdrop.size.width, height: backdrop.size.height)
                            .clipped()
                    }.ignoresSafeArea()
                }
            }
        }
        .navigationBarHiddenCompat()
        .onChange(of: cover, initial: true) { _, nextURL in
            if let nextURL, let image = UIImage(contentsOfFile: nextURL.path) {
                photoLuma = Self.sampleLuminance(image)
            } else {
                photoLuma = 0.25
            }
        }
        .task(id: "\(photographic):\(media.photos.count)") {
            guard photographic, media.photos.count > 1 else { return }
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(DisplayAmbient.photoInterval))
                guard !Task.isCancelled, !media.photos.isEmpty else { return }
                photoIndex = (photoIndex + 1) % media.photos.count
            }
        }
        .accessibilityIdentifier("lock-screen")
        .onAppear { UIDevice.current.isBatteryMonitoringEnabled = true }
    }

    private func cornerControls(canvas: StandbyCanvas, amber: Bool) -> some View {
        HStack(spacing: 8) {
            if isPhone && canvas.landscape || standbyAmber {
                Button {
                    standbyAmber.toggle()
                } label: {
                    Text(amber ? "微光" : "红珀")
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(amber ? Self.nightstandCopper.opacity(0.76) : meta(amber: false))
                        .padding(.horizontal, 12)
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(amber ? "切换至桌边微光相" : "切换至床头红珀护眼相")
                .accessibilityIdentifier("standby-amber-toggle")
            }

            if !amber {
                Button {
                    media.toggleMinimal()
                } label: {
                    Text(media.lockMinimal ? "伴侣双栏" : "极简画框")
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(meta(amber: false))
                        .padding(.horizontal, 12)
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(media.lockMinimal ? "切换至伴侣双栏" : "切换至极简画框")
                .accessibilityIdentifier("standby-minimal-toggle")
            }
        }
        .padding(.top, max(8, canvas.insetTop - 6))
        .padding(.trailing, canvas.insetEnd)
    }

    private func batteryInk(_ value: LockBattery, amber: Bool) -> Color {
        if amber { return Self.nightstandCopper.opacity(0.76) }
        switch value.tone {
        case "charging": return Color(red: 0.23, green: 0.66, blue: 0.62)
        case "low": return Self.criticalAmber
        default: return meta(amber: false)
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

    @ViewBuilder
    private func background(amber: Bool) -> some View {
        if amber {
            Color.black.ignoresSafeArea()
        } else if let cover, let image = UIImage(contentsOfFile: cover.path) {
            let topVeil = min(0.62, max(0.24, 0.20 + photoLuma * 0.56))
            let midVeil = min(0.56, max(0.16, 0.12 + photoLuma * 0.52))
            let botVeil = min(0.70, max(0.48, 0.44 + photoLuma * 0.32))
            Image(uiImage: image)
                .resizable()
                .scaledToFill()
                .ignoresSafeArea()
            LinearGradient(
                colors: [Color.black.opacity(topVeil), Color.black.opacity(midVeil), Color.black.opacity(botVeil)],
                startPoint: .top,
                endPoint: .bottom
            ).ignoresSafeArea()
        } else {
            Self.obsidian.ignoresSafeArea()
        }
    }

    private func ink(amber: Bool) -> Color {
        if amber { return Self.nightstandCopper }
        return photographic ? .white : Color(red: 0.96, green: 0.95, blue: 0.92)
    }

    private func meta(amber: Bool) -> Color {
        if amber { return Self.nightstandCopper.opacity(0.68) }
        return photographic ? Color.white.opacity(0.72) : Color.white.opacity(0.56)
    }

    private func amberBedsideBoard(canvas: StandbyCanvas, now: Date) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Spacer(minLength: 12)
            timepiece(canvas, now: now, amber: true, clockOverride: isPhone && canvas.landscape ? min(92, canvas.height * 0.26) : nil)
            Spacer(minLength: 48)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .padding(.leading, canvas.insetX)
        .padding(.trailing, canvas.insetEnd)
        .padding(.top, canvas.insetTop)
        .padding(.bottom, max(canvas.insetBottom, 72))
        .contentShape(Rectangle())
        .onTapGesture(perform: onOpenUsage)
        .gesture(
            DragGesture(minimumDistance: 36).onEnded { value in
                if value.translation.width < -56 { onOpenUsage() }
                else if value.translation.width > 56 { onOpenSettings() }
            }
        )
    }

    @ViewBuilder
    private func folioBoard(canvas: StandbyCanvas, now: Date, usage: [DisplayAmbient.SaverRow], tasks: [DisplayAmbient.LockTask]) -> some View {
        let hasUsage = !minimalOn && !usage.isEmpty
        let hasTasks = !minimalOn && !tasks.isEmpty
        Group {
            if isPhone && canvas.landscape {
                HStack(alignment: .center, spacing: max(20, canvas.width * 0.06)) {
                    VStack(alignment: .leading, spacing: 12) {
                        timepiece(canvas, now: now, amber: false, clockOverride: min(92, canvas.height * 0.24))
                        unpairedHintIfNeeded
                    }
                    .frame(maxWidth: (hasUsage || hasTasks) ? canvas.width * 0.54 : .infinity, alignment: .leading)

                    if hasUsage || hasTasks {
                        VStack(alignment: .leading, spacing: 14) {
                            if hasUsage {
                                usagePanel(canvas, usage: usage, widthOverride: min(260, canvas.width * 0.36))
                            }
                            if hasTasks {
                                taskPanel(Array(tasks.prefix(1)), compact: true, hug: true)
                            }
                        }
                        .frame(maxWidth: min(300, canvas.width * 0.38), alignment: .leading)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
            } else if canvas.landscape {
                let folioUsageW = min(canvas.usageWidth, 260)
                let artCorridor = max(canvas.artGap, canvas.width * 0.28)
                let folioTaskW = min(canvas.taskWidth, max(240, canvas.width - canvas.insetX - canvas.insetEnd - folioUsageW - artCorridor))
                HStack(alignment: .top, spacing: 0) {
                    VStack(alignment: .leading, spacing: 0) {
                        timepiece(canvas, now: now, amber: false)
                        unpairedHintIfNeeded
                            .padding(.top, 10)
                        Spacer(minLength: 16)
                        if hasUsage {
                            usagePanel(canvas, usage: usage, widthOverride: folioUsageW)
                        }
                    }
                    .frame(width: hasUsage || hasTasks ? max(folioUsageW, 280) : nil, alignment: .topLeading)
                    .frame(maxHeight: .infinity, alignment: .topLeading)

                    Spacer(minLength: hasTasks ? artCorridor : 0)

                    if hasTasks {
                        VStack(alignment: .trailing, spacing: 0) {
                            Spacer(minLength: 16)
                            taskPanel(tasks, compact: canvas.wide, hug: true)
                                .frame(width: folioTaskW)
                        }
                        .frame(width: folioTaskW)
                        .frame(maxHeight: .infinity, alignment: .bottomTrailing)
                    }
                }
            } else if canvas.portraitSplit {
                let stacked = canvas.stacksPortraitUsage(taskCount: tasks.count, usageCount: usage.count)
                VStack(alignment: .leading, spacing: 0) {
                    if stacked && hasUsage {
                        VStack(alignment: .leading, spacing: 20) {
                            timepiece(canvas, now: now, amber: false)
                            unpairedHintIfNeeded
                            usagePanel(canvas, usage: usage, stacked: true)
                        }
                    } else {
                        HStack(alignment: .top, spacing: canvas.gap) {
                            VStack(alignment: .leading, spacing: 10) {
                                timepiece(canvas, now: now, amber: false)
                                unpairedHintIfNeeded
                            }
                            .frame(maxWidth: hasUsage ? canvas.timeWidth : .infinity, alignment: .topLeading)
                            if hasUsage {
                                usagePanel(canvas, usage: usage, stacked: false)
                            }
                            Spacer(minLength: 0)
                        }
                    }
                    Spacer(minLength: 16)
                    if hasTasks {
                        taskPanel(tasks, compact: true, hug: true)
                    }
                }
            } else {
                VStack(alignment: .leading, spacing: 20) {
                    timepiece(canvas, now: now, amber: false)
                    unpairedHintIfNeeded
                    if hasUsage {
                        usagePanel(canvas, usage: usage)
                    }
                    Spacer(minLength: 12)
                    if hasTasks {
                        taskPanel(tasks, compact: true, hug: true)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding(.leading, canvas.insetX)
        .padding(.trailing, canvas.insetEnd)
        .padding(.top, canvas.insetTop)
        .padding(.bottom, max(canvas.insetBottom, 76))
        .contentShape(Rectangle())
        .onTapGesture(perform: onOpenUsage)
        .gesture(
            DragGesture(minimumDistance: 36).onEnded { value in
                if value.translation.width < -56 { onOpenUsage() }
                else if value.translation.width > 56 { onOpenSettings() }
            }
        )
    }

    @ViewBuilder
    private var unpairedHintIfNeeded: some View {
        if !store.presentationReady && !offlineReconnecting && !showsActiveConnectionCard {
            Button(action: onOpenSettings) {
                Text(store.linkPhase == .revoked ? "设备授权已失效 · 重新配对" : "尚未连接网关 · 前往设置")
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(meta(amber: false))
                    .padding(.vertical, 6)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("state-primary-action")
        }
    }

    private func timepiece(_ canvas: StandbyCanvas, now: Date, amber: Bool, clockOverride: CGFloat? = nil) -> some View {
        let synced = Calendar.current.component(.year, from: now) >= 2025
        let clock = synced ? DisplayTime.nowClock(now) : "--:--"
        let parts = clock.split(separator: ":")
        let shown = currentBattery()
        let clockPt = clockOverride ?? canvas.clock
        let colonPt = clockPt * 0.80
        let baseDate = synced
            ? DisplayAmbient.joinMeta(DisplayTime.nowLockDate(now), DisplayTime.nowWeekday(now), media.weather)
            : "等待校时"
        let subline = offlineReconnecting ? DisplayAmbient.joinMeta(baseDate, "等待重连") : baseDate

        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                Text(parts.first.map(String.init) ?? "--")
                    .font(.system(size: clockPt, weight: .light))
                    .kerning(-clockPt * 0.02)
                    .foregroundStyle(ink(amber: amber))
                    .accessibilityIdentifier("lock-clock")
                Text(":")
                    .font(.system(size: colonPt, weight: .light))
                    .foregroundStyle(meta(amber: amber))
                    .baselineOffset(clockPt * 0.06)
                Text(parts.dropFirst().first.map(String.init) ?? "--")
                    .font(.system(size: clockPt, weight: .light))
                    .kerning(-clockPt * 0.02)
                    .foregroundStyle(ink(amber: amber))
            }
            .monospacedDigit()
            .lineLimit(1)
            .minimumScaleFactor(0.70)
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle())
            .onTapGesture(perform: onOpenUsage)

            HStack(spacing: 0) {
                Text(subline)
                    .lineLimit(1)
                    .accessibilityIdentifier("lock-meta")
                if shown.visible && !media.hideBattery && (!amber || shown.charging) {
                    Text(" · ")
                    Text(shown.text)
                        .monospacedDigit()
                        .foregroundStyle(batteryInk(shown, amber: amber))
                        .accessibilityIdentifier("lock-battery")
                }
            }
            .scaledFont(size: canvas.metaSize, weight: .regular)
            .tracking(0.8)
            .foregroundStyle(meta(amber: amber))
            .contentShape(Rectangle())
            .onTapGesture(perform: onOpenUsage)

            presenceCue(amber: amber)
        }
    }

    @ViewBuilder
    private func presenceCue(amber: Bool) -> some View {
        if store.presentationReady && waitingCount > 0 {
            Button(action: onOpenTasks) {
                Text("● 等待你确认 · \(waitingCount)")
                    .scaledFont(size: 14, weight: .medium)
                    .monospacedDigit()
                    .foregroundStyle(amber ? Self.nightstandCopper : Color.white)
                    .lineLimit(1)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 8)
                    .frame(minHeight: 40)
                    .background(
                        amber ? Self.nightstandCopper.opacity(0.16) : Self.solidCopper,
                        in: Capsule()
                    )
                    .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .padding(.top, 4)
            .accessibilityIdentifier("lock-waiting")
        } else if store.presentationReady && unread > 0 {
            Button(action: onOpenTasks) {
                HStack(spacing: 6) {
                    Text("⟋")
                        .foregroundStyle(amber ? Self.nightstandCopper : Self.darkSkyCopper)
                    Text("\(unread) 项待查看")
                        .foregroundStyle(ink(amber: amber))
                }
                .scaledFont(size: 13.5, weight: .medium)
                .monospacedDigit()
                .lineLimit(1)
                .padding(.horizontal, 14)
                .padding(.vertical, 7)
                .frame(minHeight: 38)
                .background(
                    amber ? Self.nightstandCopper.opacity(0.12) : Color.white.opacity(0.12),
                    in: Capsule()
                )
                .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .padding(.top, 4)
            .accessibilityIdentifier("lock-unread")
        }
    }

    private func usagePanel(_ canvas: StandbyCanvas, usage: [DisplayAmbient.SaverRow], stacked: Bool = false, widthOverride: CGFloat? = nil) -> some View {
        let targetWidth = widthOverride ?? (canvas.portraitSplit ? canvas.usageWidth(stacked: stacked) : min(canvas.usageWidth, 260))
        return VStack(alignment: .leading, spacing: canvas.portraitSplit ? 8 : 10) {
            ForEach(usage) { row in
                lockUsageRow(row, compact: canvas.portraitSplit && !stacked)
            }
        }
        .frame(width: targetWidth, alignment: .leading)
        .contentShape(Rectangle())
        .onTapGesture(perform: onOpenUsage)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("lock-usage")
    }

    private func standbyUsageTone(percent: Double?, stale: Bool) -> Color {
        if stale { return meta(amber: false) }
        if let percent, percent >= 90 { return Self.criticalAmber }
        return Color.white.opacity(0.72)
    }

    private func lockUsageRow(_ row: DisplayAmbient.SaverRow, compact: Bool) -> some View {
        let isMoney = row.item.value.text("window").hasPrefix("money:")
        let token = row.item.value.text("metric") == "token_count" || isMoney
        let percent = token ? nil : UsageText.percent(row.item)
        let stale = UsageText.stale(row.item)
        let fg = ink(amber: false)
        let mutedFg = meta(amber: false)
        return VStack(alignment: .leading, spacing: compact ? 5 : 6) {
            HStack(spacing: 8) {
                ProviderMark(id: row.id, name: row.name, size: compact ? 16 : 18, onDark: true)
                Text(row.name)
                    .font(compact ? .footnote : .subheadline)
                    .foregroundStyle(stale ? mutedFg : fg)
                    .lineLimit(1)
                Spacer(minLength: 6)
                if stale {
                    Text("旧")
                        .font(.caption2.weight(.medium))
                        .foregroundStyle(Self.criticalAmber)
                }
                if token {
                    Text(UsageFormatting.label(row.item))
                        .font(.subheadline.monospacedDigit())
                        .foregroundStyle(fg)
                } else {
                    HStack(alignment: .firstTextBaseline, spacing: 1) {
                        if let pct = percent {
                            Text("\(Int(pct.rounded()))")
                                .scaledFont(size: compact ? 15 : 17, weight: .light)
                                .monospacedDigit()
                                .foregroundStyle(stale ? mutedFg : fg)
                            Text("%").font(.caption2).foregroundStyle(mutedFg)
                        } else {
                            Text("—")
                                .scaledFont(size: compact ? 15 : 17, weight: .light)
                                .foregroundStyle(mutedFg)
                        }
                    }
                }
            }
            if !token {
                GeometryReader { barGeo in
                    ZStack(alignment: .leading) {
                        Capsule()
                            .fill(Color.white.opacity(0.16))
                            .frame(height: 2)
                        if let percent, percent > 0 {
                            Capsule()
                                .fill(standbyUsageTone(percent: percent, stale: stale))
                                .frame(width: barGeo.size.width * CGFloat(min(max(percent, 2), 100) / 100.0), height: 2)
                        }
                    }
                }
                .frame(height: 2)
            }
        }
    }

    private func taskPanel(_ tasks: [DisplayAmbient.LockTask], compact: Bool, hug: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(Array(tasks.enumerated()), id: \.element.id) { index, task in
                if index > 0 { Divider().opacity(0.18) }
                lockTaskRow(task, compact: compact)
            }
            if !hug { Spacer(minLength: 0) }
        }
        .padding(compact ? 14 : 18)
        .frame(maxWidth: .infinity, maxHeight: hug ? nil : .infinity, alignment: .topLeading)
        .fixedSize(horizontal: false, vertical: hug)
        .background(Color.black.opacity(0.28), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .contentShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
        .onTapGesture(perform: onOpenTasks)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("lock-tasks")
    }

    private func lockTaskRow(_ task: DisplayAmbient.LockTask, compact: Bool) -> some View {
        let tone: Color = task.status == "needs_attention" ? Self.criticalAmber : meta(amber: false)
        return HStack(spacing: 10) {
            ProviderMark(id: task.source, name: task.source, size: 18, onDark: true)
            VStack(alignment: .leading, spacing: 2) {
                Text(task.name)
                    .font(compact ? .footnote : .subheadline)
                    .foregroundStyle(task.status == "completed" ? meta(amber: false) : ink(amber: false))
                    .lineLimit(1)
                let sub = DisplayAmbient.joinMeta(task.detail, DisplayTime.relative(task.observedAt))
                if !sub.isEmpty { Text(sub).font(.caption2).foregroundStyle(meta(amber: false)).lineLimit(1) }
            }
            .layoutPriority(0)
            Spacer(minLength: 8)
            Text(task.statusLabel)
                .font(.caption2.weight(.medium))
                .foregroundStyle(tone)
                .lineLimit(1)
                .layoutPriority(1)
        }
        .padding(.vertical, compact ? 4 : 5)
    }

    private static func sampleLuminance(_ image: UIImage) -> Double {
        guard let cg = image.cgImage else { return 0.25 }
        let side = 16
        var pixels = [UInt8](repeating: 0, count: side * side * 4)
        let space = CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: &pixels,
            width: side,
            height: side,
            bitsPerComponent: 8,
            bytesPerRow: side * 4,
            space: space,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return 0.25 }
        ctx.interpolationQuality = .low
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: side, height: side))
        var sum = 0.0
        for i in stride(from: 0, to: pixels.count, by: 4) {
            let r = Double(pixels[i]) / 255.0
            let g = Double(pixels[i + 1]) / 255.0
            let b = Double(pixels[i + 2]) / 255.0
            let rl = r <= 0.04045 ? r / 12.92 : pow((r + 0.055) / 1.055, 2.4)
            let gl = g <= 0.04045 ? g / 12.92 : pow((g + 0.055) / 1.055, 2.4)
            let bl = b <= 0.04045 ? b / 12.92 : pow((b + 0.055) / 1.055, 2.4)
            sum += 0.2126 * rl + 0.7152 * gl + 0.0722 * bl
        }
        return sum / Double(side * side)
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
    var artGap: CGFloat { max(lock.artGap, lock.gap) }
    var clock: CGFloat { lock.clock }
    var metaSize: CGFloat { lock.metaSize }
    var taskWidth: CGFloat { lock.taskWidth }
    var usageWidth: CGFloat { lock.usageWidth }
    func usageWidth(stacked: Bool) -> CGFloat { lock.usageWidth(stacked: stacked) }
    func stacksPortraitUsage(taskCount: Int, usageCount: Int) -> Bool {
        lock.stacksPortraitUsage(taskCount: taskCount, usageCount: usageCount)
    }
    var timeWidth: CGFloat { lock.timeWidth }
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
