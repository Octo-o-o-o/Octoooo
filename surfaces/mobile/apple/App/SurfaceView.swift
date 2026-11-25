import SwiftUI
import OctoCore
#if os(iOS)
import AppIntents
import UIKit
#endif

struct SurfaceView: View {
    @ObservedObject var store: SurfaceStore
    @AppStorage("anyvia.experience.focus") private var focusExperience = false
    #if os(iOS)
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var media = DisplayMedia()
    @StateObject private var stage = PresentationRuntime()
    @AppStorage("anyvia.reply.autoSpeak") private var autoSpeakReplies = false
    @AppStorage("octoooo.standby.amber") private var standbyAmber = false
    @AppStorage(AnyviaTheme.defaultsKey) private var appearance = "light"
    @State private var tab = SurfaceView.initialTab
    @State private var showingFocusHome = SurfaceView.initialFocusHome
    @State private var pages = SurfacePageConfig.load()
    @State private var selectedActivity = ""
    @State private var address = ""
    @State private var inboxMode = InboxMode.tasks
    @State private var voice = false
    @State private var voiceKeyboard = false
    @State private var shellWidth: CGFloat = UIDevice.current.userInterfaceIdiom == .pad ? 1024 : 390
    @State private var inputPermission = ""
    @State private var inputConsent = false
    @ObservedObject private var personalEntry = PersonalDraftEntry.shared
    @ObservedObject private var watchRelay = PersonalWatchHandoff.shared
    @State private var entryPersonalVisible = false
    @State private var focusCollapsed = false
    @State private var personalCollapsed = false
    @State private var personalWidth: CGFloat = 0
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorSchemeContrast) private var colorContrast
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.dynamicTypeSize) private var systemTypeSize
    #else
    @Environment(\.isLuminanceReduced) private var isLuminanceReduced
    @State private var settings = false
    @AppStorage("presentation.watch.avatar") private var watchAvatarOn = false
    @State private var watchPoster: UIImage?
    #endif
    @AppStorage(FontStep.defaultsKey) private var fontStepRaw = 0
    private var suppressTopNotice: Bool {
        #if os(iOS)
        return isAmbientStandby
        #else
        return isLuminanceReduced
        #endif
    }
    private var blue: Color {
        #if os(iOS)
        AnyviaTheme.accent
        #else
        Color(red: 0.85, green: 0.57, blue: 0.44)
        #endif
    }

    private var fontStep: FontStep { FontStep(rawValue: fontStepRaw) ?? .base }

    var body: some View {
        Group {
            #if os(watchOS)
            NavigationStack { watchContent }
                .onChange(of: store.pairingInProgress) { _, active in if active { settings = false } }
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
            iosShell
            #endif
        }
        .safeAreaInset(edge: .top) {
            if store.attentionNotice && !suppressTopNotice {
                HStack {
                    Text("有事项需要查看。Agent 操作请回到原工具处理。")
                    Button("知道了") { store.attentionNotice = false }
                }.padding().background(.regularMaterial).accessibilityIdentifier("agent-attention-notice")
            }
        }
        .tint(blue)
        .environment(\.fontStep, fontStep)
        #if os(iOS)
        .dynamicTypeSize(fontStepRaw == 0 || systemTypeSize.isAccessibilitySize ? systemTypeSize : fontStep.dynamicTypeSize)
        .environment(\.openSurfaceSettings, {
            showingFocusHome = false
            voice = false
            tab = .settings
        })
        .preferredColorScheme(store.isMock && ProcessInfo.processInfo.arguments.contains("--ui-dark") ? .dark : (appearance == "dark" ? .dark : .light))
        .foregroundStyle(AnyviaTheme.ink)
        .background(AnyviaTheme.canvas)
        #else
        .dynamicTypeSize(fontStep.dynamicTypeSize)
        #endif
        #if os(iOS)
        .sheet(isPresented: Binding(
            get: { voice && !wideShell },
            set: { shown in if !shown && !wideShell { voice = false } }
        )) {
            VoiceSheet(store: store, media: media, stage: stage, origin: tab.title, startsWithKeyboard: voiceKeyboard)
        }
        .fullScreenCover(isPresented: Binding(get: { store.pairingInProgress || store.pairingCompleted }, set: { shown in
            if !shown && store.pairingInProgress { store.cancelPairing() }
        })) {
            PairingFeedbackView(store: store, onDone: {
                store.acknowledgePairing()
                showingFocusHome = false
                voice = false
                tab = coerceTab(.usage)
            })
            .interactiveDismissDisabled()
        }
        .onChange(of: voice) { _, shown in if !shown { voiceKeyboard = false } }
        .onChange(of: store.agentConversationID) { _, id in
            if id != nil {
                voice = false
                showingFocusHome = false
                tab = coerceTab(.inbox)
            }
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
            tab = coerceTab(tab)
            if address.isEmpty {
                address = store.lastEndpoint
            }
            if store.connected { stage.armHitl(store); Task { await stage.reloadAvatar() } }
        }
        .onChange(of: personalEntry.pending, initial: true) { _, _ in openPersonalEntry() }
        .onChange(of: scenePhase) { _, phase in if phase == .active { openPersonalEntry() } }
        .onChange(of: tab) { _, value in
            if value != .personal { entryPersonalVisible = false }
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
            if showingFocusHome && !voice { stage.stop(); return }
            let admitted = batch.filter { $0.admittedForDevice(autoReplies: autoSpeakReplies, localReplyPlayback: voice) }
            stage.enqueue(admitted, store: store)
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didEnterBackgroundNotification)) { _ in
            stage.stop()
        }
        .onChange(of: store.pairingCode) { _, code in
            if code != nil && !store.isMock {
                showingFocusHome = false
                tab = .settings
            }
        }
        .statusBarHidden(isAmbientStandby)
        .persistentSystemOverlays(isAmbientStandby ? .hidden : .automatic)
        #endif
    }

    #if os(iOS)
    private static var initialTab: SurfaceTab {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        if let index = args.firstIndex(of: "--tab"), args.count > index + 1, let tab = SurfaceTab(rawValue: args[index + 1]) { return tab }
        if args.contains("--scenario") || args.contains("--mock-gateway") { return .usage }
        if args.contains("--endpoint") { return .settings }
        #endif
        return .usage
    }

    private static var initialFocusHome: Bool {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("--tab") { return false }
        #endif
        return UserDefaults.standard.bool(forKey: "anyvia.experience.focus")
    }

    private var wideShell: Bool { shellWidth >= 680 }
    private var isAmbientStandby: Bool { !showingFocusHome && tab == .standby }

    private var visibleTabs: [SurfaceTab] {
        if entryPersonalVisible && !pages.visible.contains(.personal) {
            return pages.visible + [.personal]
        }
        return pages.visible
    }

    private var navTabs: [SurfaceTab] {
        let primary = visibleTabs.filter(\.isPrimaryNavigation)
        return primary.isEmpty ? [.settings] : primary
    }

    // 目标页被反选时回落到第一个可见主编排页；设置页恒可见兜底。
    private func coerceTab(_ wanted: SurfaceTab) -> SurfaceTab {
        if wanted == .standby && visibleTabs.contains(.standby) { return .standby }
        if navTabs.contains(wanted) { return wanted }
        return navTabs.first ?? .settings
    }

    private var pagesBinding: Binding<SurfacePageConfig> {
        Binding(get: { pages }, set: { next in
            pages = next
            next.save()
            tab = coerceTab(tab)
        })
    }

    private func selectTab(_ next: SurfaceTab) {
        showingFocusHome = false
        voice = false
        if tab == .standby && next != .standby {
            media.playWakeIfNeeded()
        }
        tab = coerceTab(next)
    }

    // MARK: - Responsive Shell (Wide Sidebar Rail >= 680pt | Compact Bottom Bar < 680pt)

    private var iosShell: some View {
        GeometryReader { proxy in
            let isWide = proxy.size.width >= 680
            Group {
                if showingFocusHome {
                    NavigationStack { focusContent }
                        .environment(\.anyviaShowBrand, true)
                } else if tab == .standby {
                    standbyShell
                } else if isWide {
                    wideNavigationShell
                } else {
                    compactNavigationShell
                }
            }
            .frame(width: proxy.size.width, height: proxy.size.height)
            .onAppear { shellWidth = proxy.size.width }
            .onChange(of: proxy.size.width) { _, next in shellWidth = next }
        }
        .background(AnyviaTheme.canvas)
    }

    private var standbyShell: some View {
        let amberTint = Color(red: 0.784, green: 0.392, blue: 0.231)
        let fg: Color = standbyAmber ? amberTint.opacity(0.84) : Color.white.opacity(0.76)
        let bg: Color = standbyAmber ? amberTint.opacity(0.12) : Color.white.opacity(0.10)
        return ZStack(alignment: .bottom) {
            StandbyView(
                store: store,
                media: media,
                onOpenUsage: { leaveStandby(.usage) },
                onOpenTasks: { leaveStandby(.inbox) },
                onOpenSettings: { leaveStandby(.settings) }
            )
            HStack(spacing: 12) {
                Button {
                    leaveStandby(.usage)
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "chevron.up")
                            .font(.caption.weight(.semibold))
                        Text("进入应用")
                            .font(.subheadline.weight(.medium))
                            .lineLimit(1)
                    }
                    .foregroundStyle(fg)
                    .padding(.horizontal, 16)
                    .frame(minHeight: 48)
                    .background(bg, in: Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("standby-exit")

                Spacer(minLength: 8)

                if media.playing {
                    Button(action: media.toggle) {
                        Image(systemName: "pause.fill")
                            .foregroundStyle(fg)
                            .frame(width: 48, height: 48)
                            .background(bg, in: Circle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("暂停背景音乐")
                    .accessibilityIdentifier("dock-pause-music")
                }

                if !voice {
                    AnyviaVoiceButton(floating: true, photographic: true, nightstandAmber: standbyAmber) {
                        stage.stop()
                        voiceKeyboard = false
                        voice = true
                    }
                }
            }
            .padding(.horizontal, 24)
            .padding(.bottom, 16)
        }
        .overlay {
            if voice && wideShell {
                VoiceSheet(
                    store: store,
                    media: media,
                    stage: stage,
                    origin: SurfaceTab.standby.title,
                    startsWithKeyboard: voiceKeyboard,
                    inline: true,
                    onClose: { voice = false }
                )
                .background(AnyviaTheme.canvas)
            }
        }
    }

    private var wideNavigationShell: some View {
        HStack(spacing: 0) {
            sidebarRail
            Divider()
            ZStack(alignment: .bottomTrailing) {
                Group {
                    if voice {
                        VoiceSheet(
                            store: store,
                            media: media,
                            stage: stage,
                            origin: tab.title,
                            startsWithKeyboard: voiceKeyboard,
                            inline: true,
                            onClose: { voice = false }
                        )
                    } else {
                        NavigationStack { tabPage(tab) }
                    }
                }
                .environment(\.anyviaShowBrand, false)
                .frame(maxWidth: .infinity, maxHeight: .infinity)

                if !voice {
                    HStack(spacing: 10) {
                        if media.playing {
                            Button(action: media.toggle) {
                                Image(systemName: "pause.fill")
                                    .font(.headline)
                                    .foregroundStyle(AnyviaTheme.ink)
                                    .frame(width: 50, height: 50)
                                    .background(AnyviaTheme.card, in: Circle())
                                    .overlay(Circle().strokeBorder(AnyviaTheme.border, lineWidth: 1))
                                    .shadow(color: .black.opacity(0.12), radius: 8, y: 3)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("暂停背景音乐")
                            .accessibilityIdentifier("dock-pause-music")
                        }
                        AnyviaVoiceButton(floating: true) {
                            stage.stop()
                            voiceKeyboard = false
                            voice = true
                        }
                    }
                    .padding(.trailing, 24)
                    .padding(.bottom, 24)
                }
            }
        }
    }

    private var sidebarRail: some View {
        VStack(spacing: 6) {
            VStack(spacing: 4) {
                AnyviaMark(size: 26)
                Text("Anyvia")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(AnyviaTheme.ink)
                    .lineLimit(1)
            }
            .padding(.top, 14)
            .padding(.bottom, 8)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("rail-brand")

            ScrollView(.vertical, showsIndicators: false) {
                VStack(spacing: 6) {
                    ForEach(navTabs, id: \.self) { item in
                        railTabButton(item, selected: !voice && tab == item) {
                            selectTab(item)
                        }
                    }
                }
                .padding(.vertical, 2)
            }

            Spacer(minLength: 4)

            if let frame = stage.frame, !voice {
                Image(uiImage: frame)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 44, height: 44)
                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    .accessibilityLabel("当前形象")
                    .allowsHitTesting(false)
            }

            if !pages.isHidden(.standby) {
                railTabButton(.standby, selected: false) {
                    voice = false
                    showingFocusHome = false
                    tab = .standby
                }
                .padding(.bottom, 8)
            }
        }
        .padding(.horizontal, 8)
        .frame(width: 100)
        .frame(maxHeight: .infinity)
        .background(AnyviaTheme.card.opacity(0.65))
    }

    private func railTabButton(_ item: SurfaceTab, selected: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 4) {
                Image(systemName: item.symbol)
                    .font(.system(size: 18, weight: selected ? .semibold : .regular))
                Text(item.title)
                    .font(.caption.weight(selected ? .semibold : .medium))
                    .lineLimit(1)
            }
            .foregroundStyle(selected ? AnyviaTheme.onSelection : AnyviaTheme.muted)
            .frame(maxWidth: .infinity, minHeight: 50)
            .padding(.vertical, 4)
            .background(
                selected ? AnyviaTheme.selection : Color.clear,
                in: RoundedRectangle(cornerRadius: 14, style: .continuous)
            )
            .contentShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(item.title)
        .accessibilityIdentifier("tab-\(item.rawValue)")
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private var compactNavigationShell: some View {
        NavigationStack { tabPage(tab) }
            .environment(\.anyviaShowBrand, true)
            .overlay(alignment: .topTrailing) {
                if let frame = stage.frame, !voice {
                    Image(uiImage: frame)
                        .resizable()
                        .scaledToFit()
                        .frame(width: 36, height: 36)
                        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                        .padding(.top, 8)
                        .padding(.trailing, 16)
                        .accessibilityLabel("当前形象")
                        .allowsHitTesting(false)
                }
            }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                VStack(spacing: 0) {
                    if !voice {
                        HStack(spacing: 10) {
                            AnyviaVoiceButton(floating: false) {
                                stage.stop()
                                voiceKeyboard = false
                                voice = true
                            }
                            if media.playing {
                                Button(action: media.toggle) {
                                    Image(systemName: "pause.fill")
                                        .font(.headline)
                                        .foregroundStyle(AnyviaTheme.ink)
                                        .frame(width: 50, height: 50)
                                        .background(AnyviaTheme.card, in: Circle())
                                        .overlay(Circle().strokeBorder(AnyviaTheme.border, lineWidth: 1))
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel("暂停背景音乐")
                                .accessibilityIdentifier("dock-pause-music")
                            }
                        }
                        .padding(.horizontal, 20)
                        .padding(.top, 8)
                        .padding(.bottom, 8)
                    }

                    Divider()

                    HStack(spacing: 0) {
                        ForEach(navTabs, id: \.self) { item in
                            let selected = !voice && tab == item
                            Button {
                                selectTab(item)
                            } label: {
                                VStack(spacing: 3) {
                                    Image(systemName: item.symbol)
                                        .font(.system(size: 18, weight: selected ? .semibold : .regular))
                                    Text(item.title)
                                        .font(.caption2.weight(selected ? .semibold : .medium))
                                        .lineLimit(1)
                                }
                                .foregroundStyle(selected ? AnyviaTheme.accent : AnyviaTheme.muted)
                                .frame(maxWidth: .infinity, minHeight: 50)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(item.title)
                            .accessibilityIdentifier("tab-\(item.rawValue)")
                            .accessibilityAddTraits(selected ? .isSelected : [])
                        }
                    }
                    .padding(.horizontal, 6)
                    .padding(.top, 2)
                }
                .background(AnyviaTheme.card.opacity(0.95).ignoresSafeArea(edges: .bottom))
            }
    }

    // MARK: - Focus Home

    private var focusContent: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                Text("现在").font(.subheadline).foregroundStyle(AnyviaTheme.muted)
                AnyviaLargeTitle(title: "接着，说。", collapsed: $focusCollapsed)
                if !store.connected { SurfaceConnectionPanel(store: store) }
                personalDraftCard(prominentVoice: true)
                Button {
                    stage.stop()
                    voiceKeyboard = false
                    voice = true
                } label: {
                    Label("向已授权会话说一句", systemImage: "mic.fill")
                        .font(.title3)
                        .frame(maxWidth: .infinity, minHeight: 60)
                }
                .buttonStyle(.borderedProminent)
                .foregroundStyle(AnyviaTheme.onAccent)
                .accessibilityIdentifier("focus-session-voice")
            }
            .padding(24)
            .frame(maxWidth: 840, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .background(AnyviaTheme.canvas)
        .anyviaScrollTracking(collapsed: $focusCollapsed, reduceMotion: reduceMotion)
        .anyviaCollapsingNavigation(title: "接着，说。", collapsed: $focusCollapsed)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu("其他功能") {
                    ForEach(navTabs, id: \.self) { item in
                        Button(item.title) { selectTab(item) }
                    }
                    Button("返回原首页") {
                        focusExperience = false
                        showingFocusHome = false
                        tab = coerceTab(.usage)
                    }
                }
            }
        }
        .onAppear { stage.stop(); inputConsent = false; store.openPersonalInput() }
        .onDisappear { inputConsent = false; store.clearPersonalInput() }
        .accessibilityIdentifier("focus-home")
    }

    // MARK: - Tab Pages

    @ViewBuilder
    private func tabPage(_ item: SurfaceTab) -> some View {
        switch item {
        case .standby:
            StandbyView(store: store, media: media, onOpenUsage: { leaveStandby(.usage) }, onOpenTasks: { leaveStandby(.inbox) }, onOpenSettings: { leaveStandby(.settings) })
        case .usage:
            usagePane
        case .inbox:
            inboxPane
        case .personal:
            personalTabPane
        case .consumption:
            consumptionPane
        case .settings:
            SettingsPane(
                store: store,
                media: media,
                address: $address,
                pages: pagesBinding,
                onVoice: { voice = true },
                onEnterStandby: {
                    voice = false
                    showingFocusHome = false
                    tab = .standby
                },
                onEnableFocusHome: {
                    focusExperience = true
                    showingFocusHome = true
                    voice = false
                }
            )
        }
    }

    private var consumptionPane: some View {
        ConsumptionPane(store: store, active: tab == .consumption && scenePhase == .active)
    }

    private var usagePane: some View {
        UsagePane(store: store, onOpenInbox: {
            inboxMode = .unread
            selectTab(.inbox)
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

    // MARK: - First-Class "我的" (.personal) Tab

    private var personalTabPane: some View {
        TimelineView(.periodic(from: .now, by: 1)) { timeline in
            let twoCol = (personalWidth > 0 ? personalWidth : shellWidth) >= 680 && !systemTypeSize.isAccessibilitySize
            let activeSummaries = store.personalSummaries.filter { $0.expiresAt > timeline.date.timeIntervalSince1970 * 1000 }
            let caseItems = activeSummaries.flatMap { summary in
                summary.cases.map { PersonalCaseCardItem(id: "\(summary.grantId)::\($0.caseId)", entry: $0) }
            }
            let pendingWatch = watchRelay.records.filter { $0.phase != "opened" }

            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    AnyviaLargeTitle(title: "我的", collapsed: $personalCollapsed)

                    if !store.presentationReady {
                        SurfaceConnectionPanel(store: store)
                    }

                    if !store.readonly {
                        if twoCol {
                            HStack(alignment: .top, spacing: 16) {
                                personalDraftCard(prominentVoice: false)
                                PersonalArtifactsPane(store: store)
                            }
                        } else {
                            personalDraftCard(prominentVoice: false)
                            PersonalArtifactsPane(store: store)
                        }

                        if !pendingWatch.isEmpty {
                            PersonalWatchInboxPane(store: store)
                        }
                    }

                    VStack(alignment: .leading, spacing: 12) {
                        HStack(alignment: .center) {
                            Text("共享事项")
                                .font(.title3.weight(.semibold))
                                .foregroundStyle(AnyviaTheme.ink)
                            Spacer(minLength: 8)
                            Button("刷新") { store.refreshPersonalSummaries() }
                                .font(.subheadline)
                                .buttonStyle(.borderless)
                                .disabled(!store.connected || store.isMock)
                        }

                        if caseItems.isEmpty {
                            if store.presentationReady {
                                SurfaceStateCard(
                                    symbol: "folder.badge.person.crop",
                                    title: "还没有共享事项",
                                    detail: "共享给此设备的事项会显示在这里。"
                                )
                            } else {
                                Text("连接网关后可查看已共享给此设备的事项。")
                                    .font(.subheadline)
                                    .foregroundStyle(AnyviaTheme.muted)
                            }
                        } else {
                            let columns = Array(repeating: GridItem(.flexible(minimum: 0), spacing: 16, alignment: .top), count: twoCol ? 2 : 1)
                            LazyVGrid(columns: columns, alignment: .leading, spacing: 16) {
                                ForEach(caseItems) { item in
                                    VStack(alignment: .leading, spacing: 6) {
                                        Text(item.entry.label)
                                            .font(.headline)
                                            .foregroundStyle(AnyviaTheme.ink)
                                        Text("\(personalStateLabel(item.entry.state)) · 版本 \(item.entry.revision)")
                                            .font(.subheadline)
                                            .foregroundStyle(AnyviaTheme.muted)
                                    }
                                    .padding(18)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                                    .background(AnyviaTheme.card, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                                    .accessibilityElement(children: .combine)
                                }
                            }
                        }
                    }
                    .accessibilityElement(children: .contain)
                    .accessibilityIdentifier("personal-device-summary")
                }
                .padding(.horizontal, 24)
                .padding(.top, 16)
                .padding(.bottom, twoCol ? 96 : 24)
                .frame(maxWidth: 1160, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .background {
                GeometryReader { proxy in
                    Color.clear
                        .onAppear { personalWidth = proxy.size.width }
                        .onChange(of: proxy.size.width) { _, next in personalWidth = next }
                }
            }
            .background(AnyviaTheme.canvas)
            .anyviaScrollTracking(collapsed: $personalCollapsed, reduceMotion: reduceMotion)
            .anyviaCollapsingNavigation(title: "我的", collapsed: $personalCollapsed)
            .task(id: "\(store.connectionEpoch):\(store.connected)") {
                guard store.connected, !store.isMock else { store.clearPersonalSummaries(); return }
                while !Task.isCancelled {
                    store.refreshPersonalSummaries()
                    do { try await Task.sleep(for: .seconds(8)) } catch { break }
                }
            }
            .onDisappear { store.clearPersonalSummaries() }
        }
    }

    private func personalDraftCard(prominentVoice: Bool) -> some View {
        let mediaReady = store.personalMediaReference == nil || (
            store.personalMediaUpload?.state == "ready" &&
            store.personalMediaContexts.contains { $0.id == store.personalMediaContextID }
        )
        return VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .center) {
                Text("本机草稿")
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(AnyviaTheme.ink)
                Spacer(minLength: 8)
                Button("新建") {
                    store.newPersonalInputDraft()
                    inputPermission = ""
                    inputConsent = false
                }
                .font(.subheadline)
                .buttonStyle(.borderless)
                .disabled(store.personalInputBusy)

                if !store.personalInputDraftIDs.isEmpty {
                    Menu("旧稿") {
                        ForEach(store.personalInputDraftIDs, id: \.self) { id in
                            Button(String(id.uuidString.prefix(8))) {
                                store.selectPersonalInputDraft(id)
                                inputPermission = ""
                                inputConsent = false
                            }
                        }
                    }
                    .font(.subheadline)
                    .disabled(store.personalInputBusy)
                }
            }

            TextEditor(text: Binding(
                get: { store.personalInputText },
                set: { store.editPersonalInput($0); inputConsent = false }
            ))
            .scrollContentBackground(.hidden)
            .padding(10)
            .frame(minHeight: 96, maxHeight: 150)
            .background(AnyviaTheme.inset, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .accessibilityLabel("本机加密文字草稿")
            .disabled(store.personalInputBusy || store.personalInputHasRequest || store.personalMediaReference != nil)

            HStack(spacing: 10) {
                PersonalVoiceDraftPane(store: store, onEdit: { inputConsent = false }, prominent: prominentVoice)
            }

            PersonalImageDraftPane(
                store: store,
                permissionID: inputPermission,
                onEdit: { inputConsent = false }
            )

            Divider().opacity(0.55)

            HStack(spacing: 10) {
                Button("选择发送目标") {
                    store.refreshPersonalInputPermissions()
                    inputPermission = ""
                    inputConsent = false
                }
                .font(.subheadline)
                .buttonStyle(.bordered)
                .disabled(!store.connected || store.personalInputBusy)

                if !store.personalInputPermissions.isEmpty {
                    Picker("发送目标", selection: $inputPermission) {
                        Text("未选择").tag("")
                        ForEach(store.personalInputPermissions, id: \.id) { permission in
                            Text(permission.label).tag(permission.id)
                        }
                    }
                    .onChange(of: inputPermission) { _, _ in inputConsent = false }
                }
                Spacer(minLength: 0)
            }

            if let permission = store.personalInputPermissions.first(where: { $0.id == inputPermission }) {
                Text("\(permission.target.provider) · 事项 \(permission.caseScope.caseId)")
                    .font(.caption)
                    .foregroundStyle(AnyviaTheme.muted)
                if let model = permission.target.modelTarget {
                    Text("\(model.modelId) · 单次上限 $\(String(format: "%.4f", Double(permission.perSubmission.maxCostMicros) / 1_000_000)) · 最多 \(permission.maxSubmissions) 次")
                        .font(.caption)
                        .foregroundStyle(AnyviaTheme.muted)
                } else {
                    Text("最多 \(permission.maxSubmissions) 次请求")
                        .font(.caption)
                        .foregroundStyle(AnyviaTheme.muted)
                }
                Toggle("确认目标与费用范围", isOn: $inputConsent)
                    .font(.subheadline)
            }

            if !inputPermission.isEmpty || store.personalInputHasRequest {
                HStack(spacing: 12) {
                    Button("发送请求") {
                        store.submitPersonalInput(permissionID: inputPermission)
                        inputConsent = false
                    }
                    .buttonStyle(.borderedProminent)
                    .foregroundStyle(AnyviaTheme.onAccent)
                    .disabled(
                        !store.connected ||
                        !inputConsent ||
                        inputPermission.isEmpty ||
                        store.personalInputText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
                        store.personalInputBusy ||
                        store.personalInputHasRequest ||
                        !mediaReady
                    )

                    if store.personalInputHasRequest {
                        Button("核对请求状态") { store.reconcilePersonalInput() }
                            .buttonStyle(.bordered)
                            .disabled(!store.connected || store.personalInputBusy)
                    }
                }
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity, alignment: .topLeading)
        .background(AnyviaTheme.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("personal-device-input")
        .task { store.openPersonalInput() }
        .onChange(of: scenePhase) { _, phase in
            inputConsent = false
            if phase == .active {
                store.openPersonalInput()
            } else {
                store.clearPersonalInput()
                inputPermission = ""
            }
        }
    }

    private func openPersonalEntry() {
        guard scenePhase == .active, let request = personalEntry.pending else { return }
        voice = false
        showingFocusHome = false
        store.agentConversationID = nil
        entryPersonalVisible = true
        tab = .personal
        inputConsent = false
        inputPermission = ""
        store.openPersonalInput()
        store.refreshPersonalSummaries()
        personalEntry.consume(request)
    }

    private func leaveStandby(_ next: SurfaceTab) {
        media.playWakeIfNeeded()
        showingFocusHome = false
        tab = coerceTab(next)
        if next == .inbox {
            let hasUnread = store.activities.contains { !activityClosed($0) }
            let hasAttention = DisplayAmbient.sourceTaskGroups(store.sources).contains {
                $0.familyStatus == "needs_attention" || $0.familyStatus == "waiting"
            }
            inboxMode = (!hasUnread && hasAttention) ? .attention : .unread
        }
    }
    #endif

    private func personalStateLabel(_ state: String) -> String {
        ["open": "待安排", "active": "进行中", "waiting": "等待", "paused": "已暂停", "closed": "已结项", "abandoned": "已放弃"][state] ?? "未知状态"
    }

    #if os(watchOS)
    private static let watchObsidian = Color(red: 0x26 / 255.0, green: 0x23 / 255.0, blue: 0x21 / 255.0)
    private static let watchCopper = Color(red: 0xE5 / 255.0, green: 0xAD / 255.0, blue: 0x91 / 255.0)
    private static let watchAmber = Color(red: 0xF4 / 255.0, green: 0xB9 / 255.0, blue: 0x6B / 255.0)

    private var watchUnreadCount: Int {
        guard store.presentationReady else { return 0 }
        return store.activities.filter { !activityClosed($0) }.count
    }

    private var watchWaitingCount: Int {
        guard store.presentationReady else { return 0 }
        let waitingActs = store.activities.filter {
            !activityClosed($0) && ["waiting", "needs_attention", "action_required", "hitl"].contains($0.value.text("status"))
        }.count
        let waitingSrcs = DisplayAmbient.sourceTaskGroups(store.sources).filter {
            $0.familyStatus == "needs_attention" || $0.familyStatus == "waiting"
        }.count
        return max(waitingActs, waitingSrcs)
    }

    private var watchHorologyAOD: some View {
        TimelineView(.everyMinute) { context in
            let synced = Calendar.current.component(.year, from: context.date) >= 2025
            let clock = synced ? DisplayTime.nowClock(context.date) : "--:--"
            let subline = synced ? DisplayTime.nowWeekday(context.date) : "等待校时"
            let minute = Calendar.current.component(.minute, from: context.date)
            let angle = Double(minute % 12) * (.pi / 6.0)
            let dx = CGFloat(cos(angle) * 2.0)
            let dy = CGFloat(sin(angle) * 2.0)

            ZStack {
                Color.black.ignoresSafeArea()
                VStack(spacing: 4) {
                    if watchUnreadCount > 0 || watchWaitingCount > 0 {
                        Circle()
                            .fill(Self.watchCopper)
                            .frame(width: 5, height: 5)
                            .padding(.bottom, 2)
                            .accessibilityIdentifier("watch-aod-beacon")
                    }
                    Text(clock)
                        .font(.system(size: 46, weight: .thin))
                        .monospacedDigit()
                        .foregroundStyle(Color(red: 0xF0 / 255.0, green: 0xED / 255.0, blue: 0xE8 / 255.0))
                        .lineLimit(1)
                        .minimumScaleFactor(0.72)
                        .accessibilityIdentifier("watch-aod-clock")
                    Text(subline)
                        .font(.system(size: 13, weight: .regular))
                        .foregroundStyle(Color(red: 0xAD / 255.0, green: 0xA7 / 255.0, blue: 0xA0 / 255.0))
                        .lineLimit(1)
                }
                .offset(x: dx, y: dy)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Color.black.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier("watch-horology-aod")
        }
    }

    private var personalSummaryPane: some View {
        TimelineView(.periodic(from: .now, by: 1)) { timeline in
            VStack(alignment: .leading, spacing: 8) {
                Text("本人共享的事项").font(.headline)
                Text(store.personalSummaryStatus).font(.caption).foregroundStyle(.secondary)
                ForEach(store.personalSummaries.filter { $0.expiresAt > timeline.date.timeIntervalSince1970 * 1000 }, id: \.grantId) { summary in
                    ForEach(summary.cases, id: \.caseId) { item in
                        VStack(alignment: .leading) {
                            Text(item.label)
                            Text("\(personalStateLabel(item.state)) · 版本 \(item.revision)").font(.caption)
                        }.accessibilityElement(children: .combine)
                    }
                }
                Button("刷新共享事项") { store.refreshPersonalSummaries() }.disabled(!store.connected || store.isMock)
            }.padding(12).accessibilityIdentifier("personal-device-summary")
            .task(id: "\(store.connectionEpoch):\(store.connected)") {
                guard store.connected, !store.isMock else { store.clearPersonalSummaries(); return }
                while !Task.isCancelled { store.refreshPersonalSummaries(); do { try await Task.sleep(for: .seconds(8)) } catch { break } }
            }
            .onDisappear { store.clearPersonalSummaries() }
        }
    }

    @ViewBuilder private var watchContent: some View {
        if store.pairingCompleted {
            VStack(spacing: 10) {
                Image(systemName: "checkmark.circle").font(.title)
                Text("配对成功").font(.headline)
                Button("完成") { store.acknowledgePairing() }.accessibilityIdentifier("pairing-done")
            }.accessibilityIdentifier("pairing-success")
        } else if store.pairingInProgress {
            ScrollView {
                VStack(spacing: 8) {
                    Text(store.pairingCode == nil ? "正在连接网关" : "等待网关同意").font(.headline)
                    if let code = store.pairingCode { Text(code).monospaced().accessibilityIdentifier("pairing-code") }
                    Text(store.status).font(.caption2)
                    Button("取消配对") { store.cancelPairing() }.accessibilityIdentifier("pairing-cancel")
                    Button("关闭") { store.cancelPairing() }.accessibilityIdentifier("pairing-close")
                }
            }.accessibilityIdentifier("pairing-waiting")
        } else if isLuminanceReduced {
            watchHorologyAOD
        } else if focusExperience {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    Text("ANYVIA / 现在").font(.caption2).foregroundStyle(blue)
                    PersonalWatchDraftPane(embedded: true)
                    NavigationLink("展开共享事项") { ScrollView { personalSummaryPane.padding(12) } }
                    Button("其他功能") { focusExperience = false }
                    Button("连接设置") { settings = true }
                }.padding(.horizontal, 8)
            }.background(Self.watchObsidian)
                .accessibilityIdentifier("focus-watch-home")
        } else { legacyWatchContent }
    }

    private var legacyWatchContent: some View {
        TabView {
            PersonalWatchDraftPane()
            ScrollView {
                VStack(spacing: 8) {
                    HStack(spacing: 6) {
                        Text("ANYVIA").font(.caption2.weight(.semibold)).foregroundStyle(Self.watchCopper)
                        Spacer(minLength: 4)
                        if watchWaitingCount > 0 {
                            Text("● \(watchWaitingCount) 待确认")
                                .font(.caption2.weight(.medium))
                                .foregroundStyle(Self.watchCopper)
                        } else if watchUnreadCount > 0 {
                            Circle()
                                .fill(Self.watchCopper)
                                .frame(width: 6, height: 6)
                        }
                    }
                    if watchAvatarOn, let watchPoster { Image(uiImage: watchPoster).resizable().scaledToFit().frame(width: 64, height: 64).accessibilityLabel("已授权形象") }
                    Toggle("形象", isOn: $watchAvatarOn).font(.caption)
                    TimelineView(.everyMinute) { context in
                        let synced = Calendar.current.component(.year, from: context.date) >= 2025
                        Text(synced ? DisplayTime.nowClock(context.date) : "--:--")
                            .scaledFont(size: 38, weight: .light)
                            .monospacedDigit()
                            .lineLimit(1)
                    }
                    ForEach(store.usage.prefix(2)) { item in
                        let isMoney = item.value.text("window").hasPrefix("money:")
                        let pct = isMoney ? nil : UsageText.percent(item)
                        let stale = UsageFormatting.stale(item)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(item.value["provider"].string ?? "订阅").font(.caption).foregroundStyle(.secondary)
                            Text(UsageFormatting.label(item)).font(.title3.monospacedDigit()).accessibilityIdentifier("watch-usage")
                            if let pct, pct > 0 {
                                ProgressView(value: min(pct, 100), total: 100)
                                    .tint(!stale && pct >= 90 ? Self.watchAmber : Self.watchCopper)
                            }
                            if stale { Text("旧采样").font(.caption2).foregroundStyle(Self.watchAmber) }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    if store.usage.isEmpty { Text("暂无授权用量").font(.caption).foregroundStyle(.secondary) }
                    Button("连接设置") { settings = true }.font(.caption)
                }.padding(.horizontal, 16)
            }
            .background(Self.watchObsidian)
            ScrollView {
                VStack(spacing: 12) {
                    Text("事项 · 只读").font(.headline)
                    personalSummaryPane
                    if store.activities.isEmpty { Text("暂无事项").font(.caption) }
                    if !store.activities.isEmpty {
                        Text("\(store.activities.count) 项待查看\n请在手机查看").font(.caption).multilineTextAlignment(.center).accessibilityIdentifier("watch-count")
                    }
                    Text(store.status).font(.caption2).foregroundStyle(.secondary)
                }.padding(16)
            }
            .background(Self.watchObsidian)
            VStack(spacing: 12) {
                Text("消耗").font(.headline)
                Text("请在手机查看").font(.caption).multilineTextAlignment(.center)
                Button("连接设置") { settings = true }.font(.caption)
            }.padding(16)
            .background(Self.watchObsidian)
        }.tabViewStyle(.page)
    }

    private var settingsContent: some View {
        NavigationStack {
            Form {
                Section("字体大小") {
                    Toggle("当前意图首页", isOn: $focusExperience)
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
private struct PersonalCaseCardItem: Identifiable {
    let id: String
    let entry: PersonalDeviceSummary.Entry
}

private struct ConsumptionDay: Equatable { var day: String; var tokens: Double?; var micro: String? }

private struct ConsumptionPlot: View {
    let series: [ConsumptionDay]
    @State private var focus: Int?
    private func monthDay(_ day: String) -> String {
        guard day.count >= 10 else { return "" }
        let month = Int(day.dropFirst(5).prefix(2)) ?? 0
        let date = Int(day.dropFirst(8).prefix(2)) ?? 0
        return "\(month)/\(date)"
    }
    private func compact(_ value: Double) -> String {
        let units: [(Double, String)] = [(1_000_000_000, "B"), (1_000_000, "M"), (1_000, "K")]
        for (scale, suffix) in units where value >= scale {
            return (value / scale >= 10 ? String(format: "%.0f", value / scale) : String(format: "%.1f", value / scale)) + suffix
        }
        return String(format: "%.0f", value)
    }
    var body: some View {
        let last = max(series.count - 1, 0)
        let marks = Array(Set([0, last / 2, last])).sorted()
        let tokenMax = max(1, series.compactMap(\.tokens).max() ?? 1)
        let moneyMax = max(1, series.compactMap { $0.micro.flatMap(Double.init) }.max() ?? 1)
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 14) {
                RoundedRectangle(cornerRadius: 2).fill(Color.accentColor).frame(width: 14, height: 10)
                Text("Token").font(.subheadline).foregroundStyle(.secondary)
                Capsule().fill(Color.primary).frame(width: 18, height: 2)
                Text("金额").font(.subheadline).foregroundStyle(.secondary)
            }
            GeometryReader { geometry in
                let left: CGFloat = 64
                let right: CGFloat = 76
                let plotWidth = max(1, geometry.size.width - left - right)
                let step = plotWidth / CGFloat(max(series.count, 1))
                ZStack(alignment: .topLeading) {
                    HStack(alignment: .top, spacing: 0) {
                        VStack(alignment: .trailing) {
                            Text(compact(tokenMax)); Spacer(); Text(compact(tokenMax / 2)); Spacer(); Text("0")
                        }.frame(width: left, height: 180).font(.caption2).foregroundStyle(Color.accentColor)
                        Canvas { context, size in
                            let inner = size.height
                            for mark in [0, 0.5, 1] as [CGFloat] {
                                var grid = Path()
                                grid.move(to: CGPoint(x: 0, y: inner * mark))
                                grid.addLine(to: CGPoint(x: size.width, y: inner * mark))
                                context.stroke(grid, with: .color(Color.primary.opacity(0.12)), lineWidth: 1)
                            }
                            for (index, slot) in series.enumerated() {
                                guard let value = slot.tokens else { continue }
                                let bar = max(3, CGFloat(value / tokenMax) * inner)
                                let barWidth = max(2, step * 0.46)
                                let rect = CGRect(x: CGFloat(index) * step + (step - barWidth) / 2, y: inner - bar, width: barWidth, height: bar)
                                context.fill(Path(roundedRect: rect, cornerRadius: 2), with: .color(Color.accentColor.opacity(focus == nil || focus == index ? 1 : 0.35)))
                            }
                            var path = Path()
                            var drawing = false
                            for (index, slot) in series.enumerated() {
                                guard let raw = slot.micro, let value = Double(raw) else { drawing = false; continue }
                                let point = CGPoint(x: CGFloat(index) * step + step / 2, y: inner - CGFloat(value / moneyMax) * inner)
                                if drawing { path.addLine(to: point) } else { path.move(to: point); drawing = true }
                            }
                            context.stroke(path, with: .color(Color.primary), style: StrokeStyle(lineWidth: 2.6, lineCap: .round, lineJoin: .round))
                            for (index, slot) in series.enumerated() {
                                guard let raw = slot.micro, let value = Double(raw) else { continue }
                                let point = CGPoint(x: CGFloat(index) * step + step / 2, y: inner - CGFloat(value / moneyMax) * inner)
                                let radius: CGFloat = focus == index ? 5 : 3.2
                                context.fill(Path(ellipseIn: CGRect(x: point.x - radius, y: point.y - radius, width: radius * 2, height: radius * 2)), with: .color(Color.primary))
                            }
                            if let focus, series.indices.contains(focus) {
                                let x = CGFloat(focus) * step + step / 2
                                var cursor = Path()
                                cursor.move(to: CGPoint(x: x, y: 0))
                                cursor.addLine(to: CGPoint(x: x, y: inner))
                                context.stroke(cursor, with: .color(Color.primary.opacity(0.35)), lineWidth: 1.5)
                            }
                        }.frame(height: 180)
                        VStack(alignment: .leading) {
                            Text(moneyText(moneyMax)); Spacer(); Text(moneyText(moneyMax / 2)); Spacer(); Text("$0")
                        }.frame(width: right, height: 180).font(.caption2)
                    }
                    if let focus, series.indices.contains(focus) {
                        let slot = series[focus]
                        let caption = monthDay(slot.day).isEmpty ? (focus == last ? "今天" : "当天") : monthDay(slot.day)
                        let x = left + (CGFloat(focus) + 0.5) * step - 84
                        VStack(alignment: .leading, spacing: 2) {
                            Text(caption).font(.caption).foregroundStyle(.secondary)
                            HStack {
                                Text(slot.tokens.map { compact($0) } ?? "—").foregroundStyle(Color.accentColor)
                                Spacer()
                                Text(moneyText(slot.micro.flatMap(Double.init))).foregroundStyle(.primary)
                            }.font(.subheadline.weight(.medium))
                        }
                        .padding(.horizontal, 12).padding(.vertical, 6)
                        .frame(width: 168, alignment: .leading)
                        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
                        .offset(x: min(max(left, x), geometry.size.width - right - 168), y: 8)
                    }
                }
                .contentShape(Rectangle())
                .gesture(DragGesture(minimumDistance: 0).onEnded { value in
                    let x = value.location.x - left
                    guard x >= 0, x <= plotWidth, !series.isEmpty else { return }
                    let index = min(series.count - 1, max(0, Int(x / step)))
                    focus = focus == index ? nil : index
                })
            }.frame(height: 180)
            HStack {
                ForEach(Array(marks.enumerated()), id: \.offset) { index, slot in
                    if index > 0 { Spacer() }
                    let fallback = slot == 0 ? "30日前" : slot == last ? "今天" : "15日前"
                    Text(monthDay(series.indices.contains(slot) ? series[slot].day : "").isEmpty ? fallback : monthDay(series[slot].day))
                        .font(.caption).foregroundStyle(.secondary)
                }
            }.padding(.leading, 64).padding(.trailing, 76)
        }
    }
    private func moneyText(_ value: Double?) -> String {
        guard let value, value.isFinite else { return "—" }
        let raw = String(Int64(value))
        guard !raw.isEmpty, raw.allSatisfy(\.isNumber) else { return "—" }
        let padded = String(repeating: "0", count: max(0, 7 - raw.count)) + raw
        var fraction = String(padded.suffix(6))
        while fraction.count > 2 && fraction.last == "0" { fraction.removeLast() }
        return "$" + padded.dropLast(6) + "." + fraction
    }
}

private struct ConsumptionPane: View {
    @ObservedObject var store: SurfaceStore
    let active: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @State private var source = "all"
    @State private var titleCollapsed = false
    private func count(_ value: Double?) -> String {
        guard let value, value.isFinite else { return "—" }
        return value.formatted(.number.precision(.fractionLength(0)))
    }
    private func money(_ raw: String?) -> String {
        guard let raw, !raw.isEmpty, raw.allSatisfy(\.isNumber) else { return "—" }
        let padded = String(repeating: "0", count: max(0, 7 - raw.count)) + raw
        var fraction = String(padded.suffix(6))
        while fraction.count > 2 && fraction.last == "0" { fraction.removeLast() }
        return "$" + padded.dropLast(6) + "." + fraction
    }
    private func name(_ tool: String) -> String {
        if tool.lowercased() == "zcode" { return "Zcode" }
        return UsageBoard.displayName(tool)
    }
    private func shift(_ day: String, _ delta: Int) -> String? {
        let format = DateFormatter()
        format.calendar = Calendar(identifier: .gregorian)
        format.locale = Locale(identifier: "en_US_POSIX")
        format.timeZone = TimeZone(secondsFromGMT: 0)
        format.dateFormat = "yyyy-MM-dd"
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0)!
        guard let date = format.date(from: day), let next = calendar.date(byAdding: .day, value: delta, to: date) else { return nil }
        return format.string(from: next)
    }
    private func window(_ facts: [JSONValue]) -> [ConsumptionDay] {
        guard let end = facts.compactMap({ $0["to"].string }).filter({ $0.count == 10 }).sorted().last else {
            return Array(repeating: ConsumptionDay(day: "", tokens: nil, micro: nil), count: 30)
        }
        return (1...30).reversed().map { offset in
            let day = shift(end, -offset) ?? ""
            var tokens: Double?
            var micro: Int64?
            for fact in facts {
                guard case .array(let rows) = fact["days"] else { continue }
                for row in rows where row["day"].string == day {
                    if let value = row["total_tokens"].number { tokens = (tokens ?? 0) + value }
                    if let raw = row["reference_cost_microusd"].string, let value = Int64(raw) { micro = (micro ?? 0) + value }
                }
            }
            return ConsumptionDay(day: day, tokens: tokens, micro: micro.map(String.init))
        }
    }
    var body: some View {
        let tools = Array(Set(store.consumption.compactMap { $0["tool"].string })).sorted()
        let selected = source == "all" || tools.contains(source) ? source : "all"
        let facts = selected == "all" ? store.consumption : store.consumption.filter { $0["tool"].string == selected }
        let series = window(facts)
        let today = series.last ?? ConsumptionDay(day: "", tokens: nil, micro: nil)
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                AnyviaLargeTitle(title: "消耗", collapsed: $titleCollapsed)
                if !store.presentationReady {
                    SurfaceConnectionPanel(store: store)
                } else if !store.scopes.contains("consumption:view") {
                    SurfacePermissionPanel(subject: "消耗")
                } else if store.consumption.isEmpty {
                    SurfaceStateCard(
                        symbol: "chart.xyaxis.line",
                        title: store.consumptionStatus.contains("读取") ? "正在读取消耗" : (store.consumptionStatus.contains("不可用") ? "暂时无法读取消耗" : "还没有消耗记录"),
                        detail: store.consumptionStatus,
                        busy: store.consumptionStatus.contains("读取")
                    )
                } else {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            sourceChip("全部", "all", selected)
                            ForEach(tools, id: \.self) { tool in sourceChip(name(tool), tool, selected) }
                        }
                    }
                    HStack(alignment: .top, spacing: 16) {
                        figure("今日 Token", count(today.tokens), "consumption-today-token", carded: horizontalSizeClass == .regular)
                        figure("今日参考金额", money(today.micro), "consumption-today-money", carded: horizontalSizeClass == .regular)
                    }
                    ConsumptionPlot(series: series)
                }
            }
            .padding(.horizontal, 24)
            .padding(.top, 16)
            .padding(.bottom, horizontalSizeClass == .regular ? 96 : 24)
            .frame(maxWidth: 1080, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .background(AnyviaTheme.canvas)
        .anyviaScrollTracking(collapsed: $titleCollapsed, reduceMotion: reduceMotion)
        .anyviaCollapsingNavigation(title: "消耗", collapsed: $titleCollapsed)
        .accessibilityIdentifier("consumption-page")
        .task(id: "\(active):\(store.connected)") {
            guard active else { store.clearConsumption(); return }
            while !Task.isCancelled {
                await store.refreshConsumption(days: 30)
                do { try await Task.sleep(for: .seconds(60)) } catch { return }
            }
        }
        .onChange(of: active) { _, value in if !value { store.clearConsumption() } }
        .onDisappear { store.clearConsumption() }
    }
    private func sourceChip(_ label: String, _ id: String, _ selected: String) -> some View {
        Button(label) { source = id }
            .buttonStyle(.borderedProminent)
            .tint(selected == id ? AnyviaTheme.accent : AnyviaTheme.inset)
            .foregroundStyle(selected == id ? AnyviaTheme.onAccent : AnyviaTheme.ink)
            .accessibilityIdentifier("consumption-source-\(id)")
    }
    private func figure(_ label: String, _ value: String, _ identifier: String, carded: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(.subheadline).foregroundStyle(.secondary)
            Text(value).font(.system(size: 40, weight: .medium, design: .rounded)).monospacedDigit().accessibilityIdentifier(identifier)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(carded ? 18 : 0)
        .background {
            if carded {
                RoundedRectangle(cornerRadius: 18, style: .continuous).fill(AnyviaTheme.card)
            }
        }
    }
}
#endif
