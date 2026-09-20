import SwiftUI
import OctoCore
#if os(iOS)
import AppIntents
#endif
struct SurfaceView: View {
    @ObservedObject var store: SurfaceStore
    @State private var tab = 0
    @State private var settings = false
    @State private var selectedActivity = ""
    @State private var address = ""
    #if os(iOS)
    @State private var allowLockScreenActions = AssistantSettings.allowLockScreenActions
    #endif
    private let blue = Color(red:0.39, green:0.56, blue:1)
    var body: some View {
        Group {
            #if os(watchOS)
            NavigationStack { watchContent }
            #else
            TabView(selection:$tab) {
                NavigationStack { usageContent }.tabItem { Label("用量", systemImage:"chart.bar.fill") }.tag(0)
                NavigationStack { activityContent }.tabItem { Label("事项", systemImage:"square.stack.3d.up") }.tag(1)
                NavigationStack { sourceContent }.tabItem { Label("来源", systemImage:"point.3.connected.trianglepath.dotted") }.tag(2)
            }
            #endif
        }.tint(blue).preferredColorScheme(.dark).sheet(isPresented:$settings) { settingsContent }
        .alert("请求未完成", isPresented:Binding(get:{store.error != nil}, set:{if !$0 { store.error = nil }})) { Button("知道了") { store.error = nil } } message: { Text(store.error ?? "") }
    }
    private var usageContent: some View {
        ScrollView {
            VStack(alignment:.leading, spacing:24) {
                HStack {
                    VStack(alignment:.leading, spacing:6) { Text("OCTOOOO").font(.caption.weight(.semibold)).tracking(3).foregroundStyle(blue); Text("此刻，留给自己").font(.largeTitle.weight(.semibold)) }
                    Spacer(); Button { settings = true } label: { Image(systemName:"gearshape").font(.title2) }.accessibilityLabel("连接设置")
                }
                TimelineView(.periodic(from:.now, by:60)) { context in
                    VStack(alignment:.leading, spacing:4) {
                        Text(context.date, style:.time).font(.system(size:60, weight:.light, design:.rounded)).monospacedDigit()
                        Text(context.date, format:.dateTime.month().day().weekday()).foregroundStyle(.secondary)
                    }
                }
                statusLine
                if !store.activities.filter({$0.value["read_at"] == .null}).isEmpty {
                    Button { tab = 1 } label: { Label("有事项待查看", systemImage:"circle.fill").frame(maxWidth:.infinity, alignment:.leading).padding().background(blue.opacity(0.14), in:RoundedRectangle(cornerRadius:16)) }.accessibilityIdentifier("attention-banner")
                }
                if !store.sources.isEmpty { Text("\(store.sources.filter {$0.value["status"].string == "running"}.count) 个来源任务运行中").font(.subheadline).foregroundStyle(.secondary) }
                Text("订阅窗口").font(.title3.weight(.semibold))
                if store.usage.isEmpty { empty("暂无已授权用量", detail:"账号未授权、未配置或暂时不可用") }
                ForEach(store.usage) { item in usageCard(item) }
                Text("已用比例按账号与窗口分别显示。重置时间到达后等待新采样，不自动归零。").font(.footnote).foregroundStyle(.secondary)
            }.padding(24).frame(maxWidth:850).frame(maxWidth:.infinity)
        }.background(Color(red:0.045, green:0.065, blue:0.11)).navigationBarHiddenCompat().refreshable { await store.refresh() }
    }
    private func usageCard(_ item: SyncItem) -> some View {
        VStack(alignment:.leading, spacing:16) {
            HStack { Text(item.value["provider"].string ?? "订阅").font(.headline); Spacer(); Text(item.value["window"].string ?? "窗口未知").foregroundStyle(.secondary) }
            Text(UsageFormatting.label(item)).font(.system(size:38, weight:.medium, design:.rounded)).accessibilityIdentifier("usage-value")
            if (item.value["metric"].string ?? "used_percent") == "used_percent", let value = item.value["value"].number, value.isFinite, value >= 0 {
                ProgressView(value:min(value,100), total:100).tint(blue).accessibilityLabel(UsageFormatting.label(item))
            }
            HStack { Text(item.value["account"].string ?? "受限账号"); Spacer(); Text(UsageFormatting.stale(item) ? "旧采样 · 非实时" : "采样有效") }.font(.caption).foregroundStyle(.secondary)
        }.padding(22).background(Color.white.opacity(0.05), in:RoundedRectangle(cornerRadius:20))
    }
    private var statusLine: some View {
        VStack(alignment:.leading, spacing:4) {
            Text(store.status).font(.caption).foregroundStyle(store.connected ? Color.secondary : Color.orange)
            if let sync = store.lastSync { Text("同步于 \(sync.formatted(date:.omitted,time:.standard))").font(.caption2).foregroundStyle(.secondary) }
        }.accessibilityIdentifier("connection-status")
    }
    private var activityContent: some View {
        GeometryReader { geometry in
            if geometry.size.width >= 700 {
                HStack(spacing:0) {
                    activityRows.frame(width:min(360, geometry.size.width * 0.4))
                    Divider()
                    if selectedActivity.isEmpty { empty("选择一个事项", detail:"列表与详情共享当前授权范围").frame(maxWidth:.infinity, maxHeight:.infinity) }
                    else { detail(selectedActivity).frame(maxWidth:.infinity, maxHeight:.infinity) }
                }.accessibilityIdentifier("activity-split")
            } else if selectedActivity.isEmpty { activityRows }
            else {
                VStack(alignment:.leading, spacing:0) {
                    Button { selectedActivity = "" } label: { Label("返回事项", systemImage:"chevron.left") }.padding().accessibilityIdentifier("activity-back")
                    detail(selectedActivity)
                }
            }
        }.navigationTitle("事项")
    }
    private var activityRows: some View {
        List {
            Section { statusLine }
            if store.activities.isEmpty { empty("暂时没有待查看事项", detail:"已读不会改变来源任务状态") }
            ForEach(store.activities) { item in
                Button { selectedActivity = item.id } label: {
                    VStack(alignment:.leading, spacing:8) {
                        Text(item.value["title"].string ?? "有事项待查看").font(.headline).foregroundStyle(.primary)
                        Text(item.value["read_at"] == .null ? "待查看" : "已读").font(.caption).foregroundStyle(.secondary)
                    }.padding(.vertical, 8).frame(maxWidth:.infinity, alignment:.leading)
                }.accessibilityIdentifier("activity-\(item.id)")
            }
        }.refreshable { await store.refresh() }
    }
    private func detail(_ id: String) -> some View { ActivityDetailView(store:store, id:id) }
    private var sourceContent: some View {
        List {
            Section { Text("来源拥有任务状态，Anyvia 仅记录事项读态。").font(.footnote).foregroundStyle(.secondary) }
            if store.sources.isEmpty { empty("暂无已授权来源", detail:"同名不代表同一来源身份") }
            ForEach(store.sources) { item in
                VStack(alignment:.leading, spacing:8) { Text(item.value["title"].string ?? "受限来源").font(.headline); Text(sourceLabel(item.value["status"].string)).foregroundStyle(.secondary); Text(item.value["availability"].string ?? "合成观测").font(.caption) }
            }
        }.navigationTitle("来源").refreshable { await store.refresh() }
    }
    private var settingsContent: some View {
        NavigationStack {
            Form {
                Section("设备配对") {
                    Text("连接受控网关后，在主人端核对配对码并批准来源和用量范围。").font(.footnote)
                    TextField("https://网关地址", text:$address).autocorrectionDisabled().accessibilityIdentifier("gateway-address")
                    Button("请求配对") { store.connect(address) }.accessibilityIdentifier("pair-device")
                    if let code = store.pairingCode { Text(code).font(.largeTitle.monospaced()).accessibilityIdentifier("pairing-code") }
                    Button("恢复本机配对") { store.restore() }
                    Button("清除本机配对", role:.destructive) { Task { await store.clearPairing() } }
                    statusLine
                }
                #if os(iOS)
                Section("Siri 与快捷指令") {
                    Text("App 快捷指令不会出现在「所有快捷指令」的色块里。请点下面的链接，或在快捷指令搜索框输入 Anyvia。对 Siri 说「问 Anyvia」或「Anyvia 播报」。").font(.footnote)
                    SiriTipView(intent: BriefingIntent())
                    ShortcutsLink()
                    Toggle("允许锁屏执行已读和忽略", isOn: $allowLockScreenActions)
                        .onChange(of: allowLockScreenActions) { _, value in AssistantSettings.setAllowLockScreenActions(value) }
                        .accessibilityIdentifier("siri-lock-screen-actions")
                    Text("默认查询可在锁屏完成；已读和忽略需要解锁。HomePod 个人请求会转发到本机，开启上一项后才能口头确认。").font(.footnote)
                    Link("添加定时播报模板", destination: URL(string: "shortcuts://create-shortcut")!)
                    Link("添加到快捷指令：听写后提问", destination: URL(string: "shortcuts://create-shortcut")!)
                }
                Section("后台提醒") {
                    Text(store.pushStatus).font(.footnote).accessibilityIdentifier("push-status")
                    Button("启用系统提醒") { store.requestNotifications?() }.disabled(store.isMock || !store.connected).accessibilityIdentifier("enable-push")
                    Button("停用系统提醒") { Task { await store.disablePush(); store.stopNotifications?() } }.accessibilityIdentifier("disable-push")
                    Text("提醒仅显示有更新。打开后重新读取授权内容，不自动标为已读。手表沿用手机镜像。").font(.footnote)
                }
                #endif
                Section("合成演示") {
                    Text("不读取真实来源，不触发系统通知。").font(.footnote)
                    ForEach([("calm","平静用量"),("running","任务运行"),("attention","需要查看"),("stale","过期采样"),("unknown","未知用量")], id:\.0) { state in
                        Button(state.1) { store.mock(state:state.0); settings = false }.accessibilityIdentifier("mock-\(state.0)")
                    }
                }
                if store.readonly { Section { Text("此表使用独立设备身份。请在主人端绑定父设备并授予只读范围；翻页不改变读态。") } }
            }.navigationTitle("连接设置").toolbar { ToolbarItem(placement:.confirmationAction) { Button("完成") { settings = false } } }
        }
    }
    #if os(watchOS)
    private var watchContent: some View {
        TabView {
            ScrollView {
                VStack(spacing:8) {
                    Text("OCTOOOO").font(.caption2).foregroundStyle(blue)
                    TimelineView(.periodic(from:.now, by:60)) { context in Text(context.date, style:.time).font(.system(size:32,weight:.light,design:.rounded)) }
                    ForEach(store.usage.prefix(2)) { item in
                        Text(item.value["provider"].string ?? "订阅").font(.caption); Text(UsageFormatting.label(item)).font(.title3).accessibilityIdentifier("watch-usage")
                        if UsageFormatting.stale(item) { Text("旧采样").font(.caption2).foregroundStyle(.orange) }
                    }
                    if store.usage.isEmpty { Text("暂无授权用量").font(.caption) }
                    Button("连接设置") { settings = true }.font(.caption)
                }.padding(.horizontal,16)
            }
            ScrollView {
                VStack(spacing:12) { Text("事项 · 只读").font(.headline); if store.activities.isEmpty { Text("暂无事项").font(.caption) }; if !store.activities.isEmpty { Text("\(store.activities.count) 项待查看\n请在手机查看").font(.caption).multilineTextAlignment(.center).accessibilityIdentifier("watch-count") }; Text(store.status).font(.caption2).foregroundStyle(.secondary) }.padding(16)
            }
        }.tabViewStyle(.page)
    }
    #endif
    private func empty(_ title: String, detail: String) -> some View { VStack(alignment:.leading,spacing:12) { Text(title).font(.headline); Text(detail).font(.footnote).foregroundStyle(.secondary) }.padding(.vertical,24) }
    private func sourceLabel(_ status: String?) -> String { ["running":"运行中", "needs_attention":"需要查看", "idle":"空闲", "completed":"已完成", "failed":"来源任务失败", "unknown":"未知"][status ?? ""] ?? "未知" }
}
private extension View {
    @ViewBuilder func navigationBarHiddenCompat() -> some View {
        #if os(iOS)
        self.toolbar(.hidden, for:.navigationBar)
        #else
        self
        #endif
    }
}

private struct ActivityDetailView: View {
    @ObservedObject var store: SurfaceStore
    let id: String
    var body: some View {
        ScrollView {
            if let item = store.activities.first(where:{$0.id == id}) {
                VStack(alignment:.leading, spacing:24) {
                    Text(item.value["title"].string ?? "有事项待查看").font(.largeTitle.weight(.semibold))
                    Text(item.value["body"].string ?? "请在受信设备查看").font(.body)
                    Text("查看页面不会自动标为已读，也不会执行来源任务。").font(.footnote).foregroundStyle(.secondary)
                    if !store.readonly && store.scopes.contains("activity:read") {
                        Button(item.value["read_at"] == .null ? "标为已读" : "已读") { Task { await store.markRead(item) } }.buttonStyle(.borderedProminent).disabled(item.value["read_at"] != .null).accessibilityIdentifier("mark-read")
                        Button(item.value["status"].string == "dismissed" ? "已忽略" : "忽略此提醒") { Task { await store.dismiss(item) } }.disabled(item.value["status"].string == "dismissed").accessibilityIdentifier("dismiss")
                    }
                }.padding(24).frame(maxWidth:850, alignment:.leading)
            } else {
                VStack(spacing:12) { Text("内容已移除").font(.headline); Text("当前授权范围内不可见").font(.footnote).foregroundStyle(.secondary) }.padding(24)
            }
        }.navigationTitle("详情")
    }
}
