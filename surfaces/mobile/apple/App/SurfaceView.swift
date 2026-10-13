import SwiftUI
import OctoCore
#if os(iOS)
import AppIntents
import UIKit
#endif

struct SurfaceView: View {
    @ObservedObject var store: SurfaceStore
    #if os(iOS)
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var media = DisplayMedia()
    @StateObject private var stage = PresentationRuntime()
    @State private var tab = SurfaceView.initialTab
    @State private var selectedActivity = ""
    @State private var address = ""
    @State private var inboxMode = InboxMode.tasks
    @State private var voice = false
    @State private var idleTick = 0
    #else
    @State private var settings = false
    @AppStorage("presentation.watch.avatar") private var watchAvatarOn = false
    @State private var watchPoster: UIImage?
    #endif
    @AppStorage(FontStep.defaultsKey) private var fontStepRaw = 0
    private let blue = Color(red: 0.39, green: 0.56, blue: 1)

    private var fontStep: FontStep { FontStep(rawValue: fontStepRaw) ?? .base }

    var body: some View {
        Group {
            #if os(watchOS)
            NavigationStack { watchContent }
                .task(id: "\(store.connectionEpoch):\(store.connected):\(watchAvatarOn)") {
                    watchPoster = nil
                    guard watchAvatarOn, store.connected, !store.isMock else { return }
                    while !Task.isCancelled {
                        let data = await store.authorizedWatchPoster()
                        guard !Task.isCancelled else { return }
                        watchPoster = data.flatMap { UIImage(data: $0) }
                        try? await Task.sleep(for: .seconds(10))
                    }
                }
            #else
            padContent
            #endif
        }
        .tint(blue)
        .environment(\.fontStep, fontStep)
        .dynamicTypeSize(fontStep.dynamicTypeSize)
        #if os(iOS)
        .sheet(isPresented: $voice) { VoiceSheet(store: store, media: media, stage: stage) }
        .overlay(alignment: .topLeading) {
            if let frame = stage.frame, !voice {
                Image(uiImage: frame)
                    .resizable()
                    .frame(width: 72, height: 72)
                    .padding(.top, 72)
                    .padding(.leading, 16)
                    .accessibilityLabel("当前形象")
                    .allowsHitTesting(false)
            }
        }
        .onChange(of: store.agentConversationID) { _, id in
            if id != nil { voice = false; tab = .inbox; idleTick = 0 }
        }
        #else
        .sheet(isPresented: $settings) { settingsContent }
        #endif
        .alert("请求未完成", isPresented: Binding(get: { store.error != nil }, set: { if !$0 { store.error = nil } })) {
            Button("知道了") { store.error = nil }
        } message: { Text(store.error ?? "") }
        #if os(iOS)
        .onAppear {
            stage.bind(store)
            if address.isEmpty {
                address = store.lastEndpoint.isEmpty ? "https://macbook-pro.tail5fc6fc.ts.net:10000" : store.lastEndpoint
            }
            if store.connected { stage.armHitl(store); Task { await stage.reloadAvatar() } }
        }
        .onChange(of: store.connected) { _, connected in
            if connected { stage.armHitl(store); Task { await stage.reloadAvatar() } }
            else { stage.resetLink() }
        }
        .task(id: store.connected) {
            while store.connected, !Task.isCancelled {
                await stage.reloadAvatar()
                try? await Task.sleep(for: .seconds(10))
            }
        }
        .onChange(of: store.speechSerial) { _, _ in
            let batch = store.drainSpeech()
            stage.enqueue(batch, store: store)
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didEnterBackgroundNotification)) { _ in
            stage.stop()
        }
        .onChange(of: store.pairingCode) { _, code in
            if code != nil { tab = .settings }
        }
        .onReceive(Timer.publish(every: 1, on: .main, in: .common).autoconnect()) { _ in
            guard idleEnabled, media.idleSec > 0, tab != .standby, !voice, store.agentConversationID == nil else { return }
            idleTick += 1
            if idleTick >= media.idleSec { tab = .standby; idleTick = 0 }
        }
        .simultaneousGesture(TapGesture().onEnded { idleTick = 0 })
        .statusBarHidden(isPad)
        .persistentSystemOverlays(isPad ? .hidden : .automatic)
        .defersSystemGestures(on: isPad ? .bottom : [])
        .background { if isPad { ImmersiveChrome() } }
        #endif
    }

    #if os(iOS)
    private static var initialTab: SurfaceTab {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        if args.contains("--scenario") || args.contains("--mock-gateway") { return .usage }
        if args.contains("--endpoint") { return .settings }
        #endif
        return .standby
    }

    private var idleEnabled: Bool {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        if args.contains("--scenario") || args.contains("--mock-gateway") { return false }
        #endif
        return true
    }

    private var isPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }

    @ViewBuilder
    private var padContent: some View {
        if isPad {
            padPager
        } else if #available(iOS 18.0, *) {
            modernTabs
        } else {
            legacyTabs
        }
    }

    private var padPager: some View {
        VStack(spacing: 0) {
            TabView(selection: $tab) {
                StandbyView(store: store, media: media, onOpenUsage: { leaveStandby(.usage) }, onOpenTasks: { leaveStandby(.inbox) }, onOpenSettings: { leaveStandby(.settings) })
                    .tag(SurfaceTab.standby)
                NavigationStack { usagePane }
                    .tag(SurfaceTab.usage)
                NavigationStack { inboxPane }
                    .tag(SurfaceTab.inbox)
                NavigationStack { consumptionPane }.tag(SurfaceTab.consumption)
                NavigationStack { SettingsPane(store: store, media: media, address: $address, onVoice: { voice = true }) }
                    .tag(SurfaceTab.settings)
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .ignoresSafeArea(edges: tab == .standby ? .all : [])
            if tab != .standby {
                HStack(spacing: 0) {
                    ForEach([SurfaceTab.usage, .inbox, .consumption, .settings], id: \.self) { item in
                        Button(item.title) { leaveStandby(item) }
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .foregroundStyle(tab == item ? Color(red: 0.39, green: 0.56, blue: 1) : Color.secondary)
                    }
                }
                .background(.bar)
            }
        }
    }

    @available(iOS 18.0, *)
    private var modernTabs: some View {
        TabView(selection: $tab) {
            Tab("待机", systemImage: SurfaceTab.standby.symbol, value: SurfaceTab.standby) {
                StandbyView(store: store, media: media, onOpenUsage: { leaveStandby(.usage) }, onOpenTasks: { leaveStandby(.inbox) }, onOpenSettings: { leaveStandby(.settings) })
            }
            Tab("用量", systemImage: SurfaceTab.usage.symbol, value: SurfaceTab.usage) {
                NavigationStack { usagePane }
            }
            Tab("事项", systemImage: SurfaceTab.inbox.symbol, value: SurfaceTab.inbox) {
                NavigationStack { inboxPane }
            }
            Tab("消耗", systemImage: SurfaceTab.consumption.symbol, value: SurfaceTab.consumption) { NavigationStack { consumptionPane } }
            Tab("设置", systemImage: SurfaceTab.settings.symbol, value: SurfaceTab.settings) {
                NavigationStack { SettingsPane(store: store, media: media, address: $address, onVoice: { voice = true }) }
            }
        }
        .tabViewStyle(.sidebarAdaptable)
        .defaultAdaptableTabBarPlacement(.sidebar)
        .modifier(LiquidTabChrome(media: media))
    }

    private var legacyTabs: some View {
        TabView(selection: $tab) {
            StandbyView(store: store, media: media, onOpenUsage: { leaveStandby(.usage) }, onOpenTasks: { leaveStandby(.inbox) }, onOpenSettings: { leaveStandby(.settings) })
                .tabItem { Label("待机", systemImage: SurfaceTab.standby.symbol) }
                .tag(SurfaceTab.standby)
            NavigationStack { usagePane }
                .tabItem { Label("用量", systemImage: SurfaceTab.usage.symbol) }
                .tag(SurfaceTab.usage)
            NavigationStack { inboxPane }
                .tabItem { Label("事项", systemImage: SurfaceTab.inbox.symbol) }
                .tag(SurfaceTab.inbox)
            NavigationStack { consumptionPane }
                .tabItem { Label("消耗", systemImage: SurfaceTab.consumption.symbol) }
                .tag(SurfaceTab.consumption)
            NavigationStack { SettingsPane(store: store, media: media, address: $address, onVoice: { voice = true }) }
                .tabItem { Label("设置", systemImage: SurfaceTab.settings.symbol) }
                .tag(SurfaceTab.settings)
        }
    }

    private var consumptionPane: some View {
        ConsumptionPane(store: store, active: tab == .consumption && scenePhase == .active)
    }

    private var usagePane: some View {
        UsagePane(store: store, onOpenInbox: {
            inboxMode = .unread
            tab = .inbox
        }, onVoice: { voice = true })
    }

    private var inboxPane: some View {
        Group {
            if let id = store.agentConversationID {
                VStack(alignment: .leading, spacing: 12) {
                    Button("返回事项") { store.agentConversationID = nil }
                        .accessibilityIdentifier("conversation-back")
                    ProjectQuestionView(store: store, media: media, initialSession: id)
                        .id("conversation-" + id + (store.agentPendingKey(scope: id) ?? ""))
                }
                .padding()
                .navigationTitle("会话详情")
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("conversation-detail")
            } else {
                InboxPane(store: store, selectedActivity: $selectedActivity, mode: $inboxMode, onVoice: { voice = true })
            }
        }
    }

    private func leaveStandby(_ next: SurfaceTab) {
        media.playWakeIfNeeded()
        tab = next
        idleTick = 0
        if next == .inbox { inboxMode = .unread }
    }
    #endif

    #if os(watchOS)
    private var watchContent: some View {
        TabView {
            ScrollView {
                VStack(spacing: 8) {
                    Text("OCTOOOO").font(.caption2).foregroundStyle(blue)
                    if watchAvatarOn, let watchPoster { Image(uiImage: watchPoster).resizable().scaledToFit().frame(width: 64, height: 64).accessibilityLabel("已授权形象") }
                    Toggle("形象", isOn: $watchAvatarOn).font(.caption)
                    TimelineView(.periodic(from: .now, by: 60)) { context in
                        Text(context.date, style: .time).scaledFont(size: 32, weight: .light, design: .rounded)
                    }
                    ForEach(store.usage.prefix(2)) { item in
                        Text(item.value["provider"].string ?? "订阅").font(.caption)
                        Text(UsageFormatting.label(item)).font(.title3).accessibilityIdentifier("watch-usage")
                        if UsageFormatting.stale(item) { Text("旧采样").font(.caption2).foregroundStyle(.orange) }
                    }
                    if store.usage.isEmpty { Text("暂无授权用量").font(.caption) }
                    Button("连接设置") { settings = true }.font(.caption)
                }.padding(.horizontal, 16)
            }
            ScrollView {
                VStack(spacing: 12) {
                    Text("事项 · 只读").font(.headline)
                    if store.activities.isEmpty { Text("暂无事项").font(.caption) }
                    if !store.activities.isEmpty {
                        Text("\(store.activities.count) 项待查看\n请在手机查看").font(.caption).multilineTextAlignment(.center).accessibilityIdentifier("watch-count")
                    }
                    Text(store.status).font(.caption2).foregroundStyle(.secondary)
                }.padding(16)
            }
            VStack(spacing: 12) {
                Text("AI 消耗").font(.headline)
                Text("请在受信任的手机或电脑查看 token 与参考成本").font(.caption).multilineTextAlignment(.center)
                Button("连接设置") { settings = true }.font(.caption)
            }.padding(16)
        }.tabViewStyle(.page)
    }

    private var settingsContent: some View {
        NavigationStack {
            Form {
                Section("字体大小") {
                    Picker("档位", selection: $fontStepRaw) {
                        ForEach(FontStep.allCases, id: \.rawValue) { step in
                            Text(step.label).tag(step.rawValue)
                        }
                    }
                    Text("0 为默认；-1 更紧凑，+1~+3 逐级放大。").font(.caption2).foregroundStyle(.secondary)
                }
                Section("设备配对") {
                    Text("连接受控网关后，在主人端核对配对码并批准来源和用量范围。").font(.footnote)
                    Button("恢复本机配对") { store.restore() }
                    Button("清除本机配对", role: .destructive) { Task { await store.clearPairing() } }
                    Text(store.status).font(.caption).foregroundStyle(.secondary)
                }
            }.navigationTitle("连接设置").toolbar { ToolbarItem(placement: .confirmationAction) { Button("完成") { settings = false } } }
        }
    }
    #endif
}

#if os(iOS)
private struct ImmersiveChrome: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> UIViewController { ImmersiveController() }
    func updateUIViewController(_: UIViewController, context: Context) {}
}

private final class ImmersiveController: UIViewController {
    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { [.bottom] }
    override func viewDidLoad() {
        super.viewDidLoad()
        view.isUserInteractionEnabled = false
        view.backgroundColor = .clear
    }
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        setNeedsStatusBarAppearanceUpdate()
        setNeedsUpdateOfHomeIndicatorAutoHidden()
        setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
    }
}

private struct LiquidTabChrome: ViewModifier {
    @ObservedObject var media: DisplayMedia
    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            if media.hasNowPlaying {
                content
                    .tabBarMinimizeBehavior(.onScrollDown)
                    .tabViewBottomAccessory { MusicAccessory(media: media) }
            } else {
                content.tabBarMinimizeBehavior(.onScrollDown)
            }
        } else {
            content
        }
    }
}
#endif

#if os(iOS)
private struct ConsumptionPane: View {
    @ObservedObject var store: SurfaceStore
    let active: Bool
    @State private var days = 30
    private func count(_ value: JSONValue) -> String {
        if case .number(let number) = value, number.isFinite { return number.formatted(.number.precision(.fractionLength(0))) }
        return "未知"
    }
    private func money(_ value: JSONValue) -> String {
        guard let raw = value.string, !raw.isEmpty, raw.allSatisfy(\.isNumber) else { return "未知" }
        let padded = String(repeating: "0", count: max(0, 7 - raw.count)) + raw
        var fraction = String(padded.suffix(6))
        while fraction.count > 2 && fraction.last == "0" { fraction.removeLast() }
        return "$" + padded.dropLast(6) + "." + fraction
    }
    private func timestamp(_ value: JSONValue) -> String {
        guard let raw = value.string else { return "未知" }
        let format = ISO8601DateFormatter(); format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        guard let date = format.date(from: raw) else { return raw }
        return date.formatted(date: .abbreviated, time: .standard)
    }
    private func rows(_ fact: JSONValue) -> [JSONValue] {
        if case .array(let rows) = fact["days"] { return rows.reversed() }
        return []
    }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text("AI 消耗").font(.largeTitle.weight(.semibold))
                Picker("统计范围", selection: $days) {
                    ForEach([7, 30, 90], id: \.self) { Text("\($0) 日").tag($0) }
                }.pickerStyle(.segmented).accessibilityIdentifier("consumption-range")
                Text(store.consumptionStatus).font(.footnote).foregroundStyle(.secondary)
                ForEach(Array(store.consumption.enumerated()), id: \.offset) { _, fact in
                    VStack(alignment: .leading, spacing: 16) {
                        Text(fact["tool"].string == "codex" ? "Codex" : "Claude Code").font(.title2.weight(.semibold))
                        Text("\(fact["from"].string ?? "") 至 \(fact["to"].string ?? "")（结束日不含） · \(fact["time_zone"].string ?? "")").font(.caption).foregroundStyle(.secondary)
                        LazyVGrid(columns: [GridItem(.flexible(), alignment: .leading), GridItem(.flexible(), alignment: .leading)], alignment: .leading, spacing: 16) {
                            metric("已观测 token", count(fact["summary"]["total_tokens"]))
                            metric("USD 参考小计", money(fact["summary"]["reference_cost_microusd"]))
                            metric("输入（含缓存）", count(fact["summary"]["input_tokens"]))
                            metric("输出", count(fact["summary"]["output_tokens"]))
                        }
                        if fact["stale"] == .bool(true) { Text("采样已过期，请勿作为当前消耗").foregroundStyle(.orange).font(.footnote) }
                        if let _ = fact["failure"].string { Text("来源读取失败，保留上次数据").foregroundStyle(.orange).font(.footnote) }
                        Text("本机原生日志；历史完整性未知").font(.caption).foregroundStyle(.secondary)
                        Text(fact["requested_range_coverage"]["cost"].string == "complete" ? "所选日期计价覆盖完整" : "所选日期计价覆盖未完整确认") .font(.caption).foregroundStyle(.secondary)
                        if fact["source_coverage"]["cost"].string == "partial" { Text("来源中存在未计价或估算记录").font(.caption).foregroundStyle(.secondary) }
                        Text("来源采样：\(timestamp(fact["observed_at"]))\n最近成功读取：\(timestamp(fact["last_success_at"]))").font(.caption).foregroundStyle(.secondary)
                        Text("仅汇总已观测与已计价记录；缺失日不代表零，金额不代表实际账单。").font(.footnote).foregroundStyle(.secondary)
                        DisclosureGroup("按日记录（\(rows(fact).count) 天）") {
                            ForEach(Array(rows(fact).enumerated()), id: \.offset) { _, row in
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(row["day"].string ?? "").font(.subheadline)
                                    Text("\(count(row["total_tokens"])) token · \(money(row["reference_cost_microusd"]))").font(.caption).foregroundStyle(.secondary)
                                }.frame(maxWidth: .infinity, alignment: .leading).padding(.vertical, 5)
                            }
                        }
                    }.padding(20).anyviaGlass(cornerRadius: 22)
                }
                Button("刷新消耗") { Task { await store.refreshConsumption(days: days) } }.disabled(!active || !store.connected)
            }.padding(24).frame(maxWidth: 900, alignment: .leading).frame(maxWidth: .infinity)
        }
        .accessibilityIdentifier("consumption-page")
        .task(id: "\(active):\(store.connected):\(days)") {
            guard active else { store.clearConsumption(); return }
            while !Task.isCancelled {
                await store.refreshConsumption(days: days)
                do { try await Task.sleep(for: .seconds(60)) } catch { return }
            }
        }
        .onChange(of: active) { _, value in if !value { store.clearConsumption() } }
        .onDisappear { store.clearConsumption() }
    }
    private func metric(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            Text(value).font(.title3).monospacedDigit().textSelection(.enabled)
        }
    }
}
#endif
