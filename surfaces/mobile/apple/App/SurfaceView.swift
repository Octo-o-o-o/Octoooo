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
    @State private var pages = SurfacePageConfig.load()
    @State private var selectedActivity = ""
    @State private var address = ""
    @State private var inboxMode = InboxMode.tasks
    @State private var voice = false
    @State private var inputExpanded = false
    @State private var inputPermission = ""
    @State private var inputConsent = false
    @ObservedObject private var personalEntry=PersonalDraftEntry.shared
    @State private var entryInboxVisible=false
    @State private var idleTick = 0
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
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
        .safeAreaInset(edge: .top) {
            if store.attentionNotice {
                HStack {
                    Text("有事项需要查看。Agent 操作请回到原工具处理。")
                    Button("知道了") { store.attentionNotice = false }
                }.padding().background(.regularMaterial).accessibilityIdentifier("agent-attention-notice")
            }
        }
        .tint(blue)
        .environment(\.fontStep, fontStep)
        .dynamicTypeSize(fontStep.dynamicTypeSize)
        #if os(iOS)
        .fullScreenCover(isPresented: $voice) { VoiceSheet(store: store, media: media, stage: stage, origin: tab.title) }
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
            if id != nil { voice = false; tab = coerceTab(.inbox); idleTick = 0 }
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
                address = store.lastEndpoint.isEmpty ? "https://macbook-pro.tail5fc6fc.ts.net:10000" : store.lastEndpoint
            }
            if store.connected { stage.armHitl(store); Task { await stage.reloadAvatar() } }
        }
        .onChange(of:personalEntry.pending,initial:true){_,_ in openPersonalEntry()}
        .onChange(of:scenePhase){_,phase in if phase == .active{openPersonalEntry()}}
        .onChange(of:tab){_,value in if value != .inbox{entryInboxVisible=false}}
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
            if idleTick >= media.idleSec {
                if visibleTabs.contains(.standby) { tab = .standby }
                idleTick = 0
            }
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
        if isPad && horizontalSizeClass == .regular {
            padPager
        } else if #available(iOS 18.0, *) {
            modernTabs
        } else {
            legacyTabs
        }
    }

    private var visibleTabs: [SurfaceTab] { entryInboxVisible && !pages.visible.contains(.inbox) ? pages.visible+[.inbox] : pages.visible }

    // 目标页被反选时回落到第一个可见页；设置页恒可见兜底。
    private func coerceTab(_ wanted: SurfaceTab) -> SurfaceTab {
        visibleTabs.contains(wanted) ? wanted : (visibleTabs.first ?? .settings)
    }

    private var pagesBinding: Binding<SurfacePageConfig> {
        Binding(get: { pages }, set: { next in
            pages = next
            next.save()
            tab = coerceTab(tab)
        })
    }

    @ViewBuilder
    private func tabPage(_ item: SurfaceTab) -> some View {
        switch item {
        case .standby:
            StandbyView(store: store, media: media, onOpenUsage: { leaveStandby(.usage) }, onOpenTasks: { leaveStandby(.inbox) }, onOpenSettings: { leaveStandby(.settings) })
        case .usage:
            usagePane
        case .inbox:
            inboxPane
        case .consumption:
            consumptionPane
        case .settings:
            SettingsPane(store: store, media: media, address: $address, pages: pagesBinding, onVoice: { voice = true })
        }
    }

    private var padPager: some View {
        NavigationStack {
            VStack(spacing: 0) {
                TabView(selection: $tab) {
                    ForEach(visibleTabs, id: \.self) { item in
                        tabPage(item).tag(item)
                    }
                }
                .tabViewStyle(.page(indexDisplayMode: .never))
                .ignoresSafeArea(edges: tab == .standby ? .all : [])
                if tab != .standby {
                    HStack(spacing: 0) {
                        ForEach(visibleTabs.filter { $0 != .standby }, id: \.self) { item in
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
    }

    @available(iOS 18.0, *)
    private var modernTabs: some View {
        TabView(selection: $tab) {
            ForEach(visibleTabs, id: \.self) { item in
                Tab(item.title, systemImage: item.symbol, value: item) {
                    if item == .standby { tabPage(item) }
                    else { NavigationStack { tabPage(item) } }
                }
            }
        }
        .tabViewStyle(.sidebarAdaptable)
        .defaultAdaptableTabBarPlacement(.sidebar)
        .modifier(LiquidTabChrome(media: media))
    }

    private var legacyTabs: some View {
        TabView(selection: $tab) {
            ForEach(visibleTabs, id: \.self) { item in
                Group {
                    if item == .standby { tabPage(item) }
                    else { NavigationStack { tabPage(item) } }
                }
                .tabItem { Label(item.title, systemImage: item.symbol) }
                .tag(item)
            }
        }
    }

    private var consumptionPane: some View {
        ConsumptionPane(store: store, active: tab == .consumption && scenePhase == .active)
    }

    private var usagePane: some View {
        UsagePane(store: store, onOpenInbox: {
            inboxMode = .unread
            tab = coerceTab(.inbox)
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
                VStack(spacing: 8) { personalSummaryPane
                PersonalArtifactsPane(store:store)
                PersonalWatchInboxPane(store:store)
                personalInputPane
                InboxPane(store: store, selectedActivity: $selectedActivity, mode: $inboxMode, onVoice: { voice = true })
                }
            }
        }
    }

    private func openPersonalEntry(){
        guard scenePhase == .active,let request=personalEntry.pending else{return}
        voice=false;store.agentConversationID=nil;entryInboxVisible=true;tab = .inbox
        inputExpanded=personalEntry.opensDraft;inputConsent=false;inputPermission="";idleTick=0
        store.refreshPersonalSummaries()
        personalEntry.consume(request)
    }

    private var personalInputPane: some View {
        DisclosureGroup("本机草稿与明确授权的任务输入",isExpanded:$inputExpanded) {
            VStack(alignment:.leading,spacing:8) {
                if personalEntry.kind=="voice"{Text("语音入口：点击下方“开始本机语音草稿”，录音在前台明确开始。").font(.caption)}
                if personalEntry.kind=="camera"{Text("相机入口：点击“拍一张并核对”，拍完再补充文字或语音意图。").font(.caption)}
                Text(store.personalInputStatus).font(.caption)
                PersonalVoiceDraftPane(store:store,onEdit:{inputConsent=false})
                TextEditor(text:Binding(get:{store.personalInputText},set:{store.editPersonalInput($0);inputConsent=false}))
                    .frame(minHeight:90,maxHeight:140).accessibilityLabel("本机加密文字草稿")
                    .disabled(store.personalInputBusy || store.personalInputHasRequest)
                HStack {
                    Button("新建本机草稿") {store.newPersonalInputDraft();inputPermission="";inputConsent=false}.disabled(store.personalInputBusy)
                    Menu("恢复旧稿") {ForEach(store.personalInputDraftIDs,id:\.self){id in Button(String(id.uuidString.prefix(8))){store.selectPersonalInputDraft(id);inputPermission="";inputConsent=false}}}
                }
                Button("读取本人授予此设备的输入范围") {store.refreshPersonalInputPermissions();inputPermission="";inputConsent=false}.disabled(!store.connected || store.personalInputBusy)
                Picker("原授权目标",selection:$inputPermission) {
                    Text("请选择").tag("")
                    ForEach(store.personalInputPermissions,id:\.id) {permission in Text(permission.label).tag(permission.id)}
                }.onChange(of:inputPermission){_,_ in inputConsent=false}
                if let permission=store.personalInputPermissions.first(where:{$0.id==inputPermission}) {
                    Text("\(permission.target.provider) · 事项 \(permission.caseScope.caseId) · 连接 \(permission.target.connectionId)").font(.caption2)
                    if let model=permission.target.modelTarget {Text("模型 \(model.modelId)；接收方 \(model.recipientId)；每次税前 USD \(String(format: "%.6f", Double(permission.perSubmission.maxCostMicros)/1_000_000)) 上限，最多 \(permission.maxSubmissions) 次；账户整体账单不在此保证内。").font(.caption)}
                    else {
                    Text("每次 1 个请求，最多 \(permission.maxSubmissions) 次。金额未知；请求次数不是货币上限。仅文字，不含资料读取、批准或媒体上传权限。").font(.caption)
                    }
                    Toggle("我已核对这次原目标与请求费用范围",isOn:$inputConsent)
                }
                Button("保存并发送一次原请求") {store.submitPersonalInput(permissionID:inputPermission);inputConsent=false}
                    .disabled(!store.connected || !inputConsent || inputPermission.isEmpty || store.personalInputText.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || store.personalInputBusy || store.personalInputHasRequest)
                if store.personalInputHasRequest {Button("只读核对原请求") {store.reconcilePersonalInput()}.disabled(!store.connected || store.personalInputBusy)}
                Text("离线可保留草稿；不会自动发送。图片/音频附件、远端转写和新建事项尚未在此入口接通。手表不提供任务派发。").font(.caption2).foregroundStyle(.secondary)
            }.task {store.openPersonalInput()}
        }.padding(12).accessibilityIdentifier("personal-device-input")
        .onChange(of:scenePhase) {_,phase in
            inputConsent=false
            if phase == .active {if inputExpanded {store.openPersonalInput()}}
            else {store.clearPersonalInput();inputPermission=""}
        }
    }

    private func leaveStandby(_ next: SurfaceTab) {
        media.playWakeIfNeeded()
        tab = coerceTab(next)
        idleTick = 0
        if next == .inbox { inboxMode = .unread }
    }
    #endif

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
                        Text("摘要不代表远端已执行。完整内容与批准请在可信手机或电脑核对。").font(.caption2).foregroundStyle(.secondary)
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
    private func personalStateLabel(_ state: String) -> String {
        ["open":"待安排","active":"进行中","waiting":"等待","paused":"已暂停","closed":"已结项","abandoned":"已放弃"][state] ?? "未知状态"
    }

    #if os(watchOS)
    private var watchContent: some View {
        TabView {
            PersonalWatchDraftPane()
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
                    personalSummaryPane
                    if store.activities.isEmpty { Text("暂无事项").font(.caption) }
                    if !store.activities.isEmpty {
                        Text("\(store.activities.count) 项待查看\n请在手机查看").font(.caption).multilineTextAlignment(.center).accessibilityIdentifier("watch-count")
                    }
                    Text(store.status).font(.caption2).foregroundStyle(.secondary)
                }.padding(16)
            }
            VStack(spacing: 12) {
                Text("消耗").font(.headline)
                Text("请在手机查看").font(.caption).multilineTextAlignment(.center)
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
    @State private var source = "all"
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
        switch tool {
        case "codex": return "Codex"
        case "claude": return "Claude"
        case "cursor": return "Cursor"
        case "antigravity": return "Antigravity"
        case "grok": return "Grok"
        case "zcode": return "Zcode"
        case "kimi": return "Kimi"
        case "devin": return "Devin"
        case "opencode": return "OpenCode"
        default: return tool.prefix(1).uppercased() + tool.dropFirst()
        }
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
                Text("消耗").font(.largeTitle.weight(.semibold))
                if store.consumption.isEmpty {
                    Text(store.consumptionStatus).font(.body).foregroundStyle(.secondary)
                } else {
                    HStack(spacing: 8) {
                        sourceChip("全部", "all", selected)
                        ForEach(tools, id: \.self) { tool in sourceChip(name(tool), tool, selected) }
                    }
                    HStack(alignment: .top, spacing: 28) {
                        figure("Today · Token", count(today.tokens), "consumption-today-token")
                        figure("Today · 金额", money(today.micro), "consumption-today-money")
                    }
                    ConsumptionPlot(series: series)
                }
            }.padding(24).frame(maxWidth: 980, alignment: .leading).frame(maxWidth: .infinity)
        }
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
            .tint(selected == id ? Color.accentColor : Color.primary.opacity(0.08))
            .foregroundStyle(selected == id ? Color.white : Color.primary)
            .accessibilityIdentifier("consumption-source-\(id)")
    }
    private func figure(_ label: String, _ value: String, _ identifier: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(.subheadline).foregroundStyle(.secondary)
            Text(value).font(.system(size: 40, weight: .medium, design: .rounded)).monospacedDigit().accessibilityIdentifier(identifier)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }
}
#endif
