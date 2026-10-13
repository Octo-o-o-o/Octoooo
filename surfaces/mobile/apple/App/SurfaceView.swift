import SwiftUI
import OctoCore
#if os(iOS)
import AppIntents
import UIKit
#endif

struct SurfaceView: View {
    @ObservedObject var store: SurfaceStore
    #if os(iOS)
    @StateObject private var media = DisplayMedia()
    @State private var tab = SurfaceView.initialTab
    @State private var selectedActivity = ""
    @State private var address = ""
    @State private var inboxMode = InboxMode.tasks
    @State private var voice = false
    @State private var idleTick = 0
    #else
    @State private var settings = false
    #endif
    private let blue = Color(red: 0.39, green: 0.56, blue: 1)

    var body: some View {
        Group {
            #if os(watchOS)
            NavigationStack { watchContent }
            #else
            padContent
            #endif
        }
        .tint(blue)
        #if os(iOS)
        .sheet(isPresented: $voice) { VoiceSheet(store: store, media: media) }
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
            if address.isEmpty {
                address = store.lastEndpoint.isEmpty ? "https://macbook-pro.tail5fc6fc.ts.net:10000" : store.lastEndpoint
            }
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
                NavigationStack { SettingsPane(store: store, media: media, address: $address, onVoice: { voice = true }) }
                    .tag(SurfaceTab.settings)
            }
            .tabViewStyle(.page(indexDisplayMode: .never))
            .ignoresSafeArea(edges: tab == .standby ? .all : [])
            if tab != .standby {
                HStack(spacing: 0) {
                    ForEach([SurfaceTab.usage, .inbox, .settings], id: \.self) { item in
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
            NavigationStack { SettingsPane(store: store, media: media, address: $address, onVoice: { voice = true }) }
                .tabItem { Label("设置", systemImage: SurfaceTab.settings.symbol) }
                .tag(SurfaceTab.settings)
        }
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
                    TimelineView(.periodic(from: .now, by: 60)) { context in
                        Text(context.date, style: .time).font(.system(size: 32, weight: .light, design: .rounded))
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
        }.tabViewStyle(.page)
    }

    private var settingsContent: some View {
        NavigationStack {
            Form {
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
