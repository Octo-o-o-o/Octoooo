#if os(iOS)
import SwiftUI
import OctoCore

struct InboxPane<Accessories: View>: View {
    @ObservedObject var store: SurfaceStore
    @Binding var selectedActivity: String
    @Binding var mode: InboxMode
    var onVoice: () -> Void
    @ViewBuilder var accessories: () -> Accessories
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var expanded: Set<String> = []
    @State private var conversations: [JSONValue] = []
    @State private var listCollapsed = false
    @State private var detailCollapsed = false
    @State private var detailTitle = "详情"

    private var unread: [SyncItem] { store.activities.filter { !activityClosed($0) } }
    private var groups: [DisplayAmbient.SourceTaskGroup] { DisplayAmbient.sourceTaskGroups(store.sources) }
    private var visibleGroups: [DisplayAmbient.SourceTaskGroup] {
        switch mode {
        case .attention: return groups.filter { $0.hasStatus("needs_attention") }
        case .running: return groups.filter { $0.hasStatus("running") }
        default: return groups
        }
    }
    private var visibleActivities: [SyncItem] { mode == .history ? store.activities : unread }

    var body: some View {
        let collapsedBinding = Binding<Bool>(
            get: { !selectedActivity.isEmpty && detailCollapsed ? true : listCollapsed },
            set: { listCollapsed = $0 }
        )
        let activeHeaderTitle = !selectedActivity.isEmpty && detailCollapsed ? detailTitle : "事项"
        GeometryReader { geometry in
            if geometry.size.width >= 700 && !typeSize.isAccessibilitySize && store.presentationReady && mode != .tasks && mode != .running && mode != .attention {
                HStack(spacing: 0) {
                    list.frame(width: min(420, geometry.size.width * 0.4))
                    Divider()
                    if selectedActivity.isEmpty {
                        EmptyHint(title: "选择一个事项", detail: "列表与详情共享当前授权范围").frame(maxWidth: .infinity, maxHeight: .infinity)
                    } else {
                        ActivityDetailView(store: store, id: selectedActivity, collapsed: $detailCollapsed, currentTitle: $detailTitle).frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                }.accessibilityIdentifier("activity-split")
            } else if selectedActivity.isEmpty {
                list
                    .frame(maxWidth: geometry.size.width >= 760 ? 960 : .infinity)
                    .frame(maxWidth: .infinity)
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    Button { selectedActivity = "" } label: { Label("返回事项", systemImage: "chevron.left") }
                        .padding()
                        .accessibilityIdentifier("activity-back")
                    ActivityDetailView(store: store, id: selectedActivity, collapsed: $detailCollapsed, currentTitle: $detailTitle)
                }
            }
        }
        .background(AnyviaTheme.canvas)
        .onChange(of: selectedActivity) { _, next in
            detailCollapsed = false
            if next.isEmpty { detailTitle = "详情" }
        }
        .anyviaCollapsingNavigation(title: activeHeaderTitle, collapsed: collapsedBinding)
        .task(id: store.connected) {
            guard store.connected else { conversations = []; return }
            while !Task.isCancelled {
                do {
                    let catalog = try await store.agentRequest("catalog")
                    if case .array(let values) = catalog["sessions"] { conversations = values }
                } catch { conversations = [] }
                do { try await Task.sleep(for: .seconds(15)) } catch { return }
            }
        }

    }

    private var list: some View {
        List {
            Section {
                AnyviaLargeTitle(title: "事项", collapsed: $listCollapsed)
            }
            .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
            .listRowBackground(Color.clear)
            if !store.presentationReady {
                Section {
                    SurfaceConnectionPanel(store: store)
                }.listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
            } else if !store.scopes.contains("activity:view") {
                Section {
                    SurfacePermissionPanel(subject: "事项")
                }.listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
            } else {
            Section { ConnectionStatus(store: store) }
            if !conversations.isEmpty {
                Section("项目会话") {
                    ForEach(conversations.indices, id: \.self) { i in
                        let conversation = conversations[i]
                        Button { store.agentConversationID = conversation.text("id") } label: {
                            Label(conversation.text("title"), systemImage: "bubble.left.and.bubble.right")
                                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                                .contentShape(Rectangle())
                        }.buttonStyle(.plain).accessibilityIdentifier("conversation-open")
                    }
                }
            }
            Section {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        chip("未读", unread.count, selected: mode == .unread) { mode = .unread; selectedActivity = "" }
                        chip("待确认", store.sources.filter { $0.value.text("status") == "needs_attention" }.count, selected: mode == .attention) { mode = .attention }
                        chip("运行中", store.sources.filter { $0.value.text("status") == "running" }.count, selected: mode == .running) { mode = .running }
                        chip("任务", groups.count, selected: mode == .tasks) { mode = .tasks }
                        chip("历史", store.activities.count, selected: mode == .history) { mode = .history }
                    }
                }
            }
            if showsTasks {
                if visibleGroups.isEmpty {
                    SurfaceStateCard(symbol: "checklist", title: emptyCopy, detail: "这里显示你已授权来源的任务。新的任务出现后会同步到这里。")
                        .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
                } else {
                    ForEach(visibleGroups) { group in
                        taskRow(group.parent, childCount: group.children.count, expanded: expanded.contains(group.parent.id), observedAt: group.observedAt) {
                            if expanded.contains(group.parent.id) { expanded.remove(group.parent.id) } else { expanded.insert(group.parent.id) }
                        }
                        if expanded.contains(group.parent.id) {
                            ForEach(group.children) { child in taskRow(child, indent: true) }
                        }
                    }
                }
            } else if visibleActivities.isEmpty {
                SurfaceStateCard(symbol: "tray", title: emptyCopy, detail: "有新事项时会显示在这里。查看与标记已读不会执行来源任务。")
                    .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
            } else {
                ForEach(visibleActivities) { item in
                    Button { selectedActivity = item.id } label: {
                        activityRow(item).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("activity-\(item.id)")
                }
            }
            }
            accessories()
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .anyviaScrollTracking(collapsed: $listCollapsed, reduceMotion: reduceMotion)
        .refreshable { await store.refresh() }
    }

    private var showsTasks: Bool { mode == .tasks || mode == .attention || mode == .running }
    private var emptyCopy: String {
        switch mode {
        case .attention: return "当前没有待确认任务"
        case .running: return "当前没有运行中的任务"
        case .tasks: return "近三天没有来源任务"
        case .history: return "暂时没有待查看事项"
        case .unread: return "暂时没有待查看事项"
        }
    }

    private func chip(_ title: String, _ value: Int, selected: Bool, identifier: String? = nil, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Text(title)
                Text("\(value)").fontWeight(.medium)
            }
            .font(.subheadline)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .foregroundStyle(selected ? AnyviaTheme.onAccent : AnyviaTheme.ink)
            .background(selected ? AnyviaTheme.accent : AnyviaTheme.inset, in: Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier(identifier ?? "inbox-\(title)")
    }

    private func activityRow(_ item: SyncItem) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(item.value.text("title", default: "有事项待查看")).font(.headline).foregroundStyle(.primary)
            Text(item.value.missing("read_at") ? "待查看" : "已读").font(.caption).foregroundStyle(AnyviaTheme.muted)
        }
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }

    private func taskRow(_ item: SyncItem, childCount: Int = 0, expanded: Bool = false, indent: Bool = false, observedAt: String? = nil, onToggle: (() -> Void)? = nil) -> some View {
        let title = DisplayAmbient.lockTaskTitle(item.value.text("title", default: "来源任务"))
        let observed = observedAt ?? DisplayAmbient.observedAt(of: item)
        return VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                ProviderMark(id: item.value.text("source_id").ifEmpty(item.value.text("source")), name: title.0, size: indent ? 22 : 28)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 5) {
                    Text(title.0).font(indent ? .body : .headline)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier("source-\(item.id)")
                    if !title.1.isEmpty { Text(title.1).font(.caption).foregroundStyle(AnyviaTheme.muted) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            Text("\(DisplayAmbient.sourceLabel(item.value.text("status"))) · \(DisplayTime.relative(observed))")
                .font(.caption).foregroundStyle(AnyviaTheme.muted)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) { taskActions(item, childCount: childCount, expanded: expanded, onToggle: onToggle) }
                VStack(alignment: .leading, spacing: 8) { taskActions(item, childCount: childCount, expanded: expanded, onToggle: onToggle) }
            }
        }
        .padding(.vertical, 10)
        .padding(.leading, indent ? 20 : 0)
    }

    @ViewBuilder private func taskActions(_ item: SyncItem, childCount: Int, expanded: Bool, onToggle: (() -> Void)?) -> some View {
        Button("继续提问") { store.voiceTaskKey = item.id; onVoice() }
            .font(.subheadline).buttonStyle(.bordered)
            .accessibilityIdentifier("task-continue")
        if childCount > 0 {
            Button(expanded ? "收起子任务" : "查看 \(childCount) 个子任务") { onToggle?() }
                .font(.subheadline).buttonStyle(.borderless)
        }
    }
}

struct ActivityDetailView: View {
    @ObservedObject var store: SurfaceStore
    let id: String
    @Binding var collapsed: Bool
    @Binding var currentTitle: String
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let item = store.activities.first(where: { $0.id == id })
        let heading = item?.value.text("title", default: "有事项待查看") ?? "详情"
        ScrollView {
            if let item {
                VStack(alignment: .leading, spacing: 24) {
                    AnyviaLargeTitle(title: heading, collapsed: $collapsed)
                    Text(item.value.text("body", default: "请在受信设备查看")).font(.body)
                    Text("查看页面不会自动标为已读，也不会执行来源任务。").font(.footnote).foregroundStyle(AnyviaTheme.muted)
                    if !store.readonly && store.scopes.contains("activity:read") {
                        Button(item.value.missing("read_at") ? "标为已读" : "已读") { Task { await store.markRead(item) } }
                            .buttonStyle(.borderedProminent)
                            .foregroundStyle(AnyviaTheme.onAccent)
                            .disabled(!item.value.missing("read_at"))
                            .accessibilityIdentifier("mark-read")
                        Button(item.value.text("status") == "dismissed" ? "已忽略" : "忽略此提醒") { Task { await store.dismiss(item) } }
                            .disabled(item.value.text("status") == "dismissed")
                            .accessibilityIdentifier("dismiss")
                    }
                }.padding(24).frame(maxWidth: 850, alignment: .leading)
            } else {
                VStack(spacing: 12) { Text("内容已移除").font(.headline); Text("当前授权范围内不可见").font(.footnote).foregroundStyle(AnyviaTheme.muted) }.padding(24)
            }
        }
        .anyviaScrollTracking(collapsed: $collapsed, reduceMotion: reduceMotion)
        .onAppear { currentTitle = heading }
        .onChange(of: heading) { _, next in currentTitle = next }
    }
}

private extension String {
    func ifEmpty(_ fallback: String) -> String { isEmpty ? fallback : self }
}
#endif
