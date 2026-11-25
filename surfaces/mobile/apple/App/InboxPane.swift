#if os(iOS)
import SwiftUI
import OctoCore

struct InboxPane: View {
    @ObservedObject var store: SurfaceStore
    @Binding var selectedActivity: String
    @Binding var mode: InboxMode
    var onVoice: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var expanded: Set<String> = []
    @State private var selectedTaskID = ""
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
    private var selectedTaskGroup: DisplayAmbient.SourceTaskGroup? {
        guard showsTasks, !selectedTaskID.isEmpty else { return nil }
        return visibleGroups.first { group in
            group.parent.id == selectedTaskID || group.children.contains { $0.id == selectedTaskID }
        }
    }

    var body: some View {
        let hasActiveDetail = (!showsTasks && !selectedActivity.isEmpty) || (showsTasks && selectedTaskGroup != nil)
        let collapsedBinding = Binding<Bool>(
            get: { hasActiveDetail && detailCollapsed ? true : listCollapsed },
            set: { listCollapsed = $0 }
        )
        let activeHeaderTitle = hasActiveDetail && detailCollapsed ? detailTitle : "事项"
        GeometryReader { geometry in
            let isSplit = geometry.size.width >= 700 && !typeSize.isAccessibilitySize && store.presentationReady && store.scopes.contains("activity:view")
            if isSplit {
                HStack(spacing: 0) {
                    list.frame(width: geometry.size.width * 0.42)
                    Divider()
                    splitDetailPane
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                .accessibilityIdentifier("activity-split")
            } else if !showsTasks && !selectedActivity.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    Button { selectedActivity = "" } label: { Label("返回事项", systemImage: "chevron.left") }
                        .padding(.horizontal, 20)
                        .padding(.vertical, 12)
                        .accessibilityIdentifier("activity-back")
                    ActivityDetailView(store: store, id: selectedActivity, collapsed: $detailCollapsed, currentTitle: $detailTitle)
                }
            } else {
                list
                    .frame(maxWidth: geometry.size.width >= 760 ? 960 : .infinity)
                    .frame(maxWidth: .infinity)
            }
        }
        .background(AnyviaTheme.canvas)
        .onChange(of: selectedActivity) { _, next in
            detailCollapsed = false
            if next.isEmpty { detailTitle = "详情" }
        }
        .onChange(of: mode) { _, _ in
            detailCollapsed = false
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

    @ViewBuilder
    private var splitDetailPane: some View {
        if showsTasks {
            if let group = selectedTaskGroup {
                SourceTaskDetailView(
                    group: group,
                    selectedID: selectedTaskID,
                    collapsed: $detailCollapsed,
                    currentTitle: $detailTitle,
                    onContinue: { id in
                        store.voiceTaskKey = id
                        onVoice()
                    }
                )
            } else if !selectedActivity.isEmpty {
                ActivityDetailView(store: store, id: selectedActivity, collapsed: $detailCollapsed, currentTitle: $detailTitle)
            } else {
                EmptyHint(
                    title: "选择一个任务或事项",
                    detail: "在左侧选择任务查看详情，或切换至未读事项处理待办。"
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
            }
        } else if selectedActivity.isEmpty {
            EmptyHint(
                title: "选择一个事项",
                detail: "在左侧选择一条事项查看详情。"
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
        } else {
            ActivityDetailView(store: store, id: selectedActivity, collapsed: $detailCollapsed, currentTitle: $detailTitle)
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
                    .listRowBackground(AnyviaTheme.card)
                }
                Section {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 8) {
                            chip("未读", unread.count, selected: mode == .unread) { mode = .unread; selectedTaskID = "" }
                            chip("待确认", store.sources.filter { $0.value.text("status") == "needs_attention" }.count, selected: mode == .attention) { mode = .attention; selectedActivity = "" }
                            chip("运行中", store.sources.filter { $0.value.text("status") == "running" }.count, selected: mode == .running) { mode = .running; selectedActivity = "" }
                            chip("任务", groups.count, selected: mode == .tasks) { mode = .tasks; selectedActivity = "" }
                            chip("历史", store.activities.count, selected: mode == .history) { mode = .history; selectedTaskID = "" }
                        }
                    }
                }
                .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
                .listRowBackground(Color.clear)
                if showsTasks {
                    if visibleGroups.isEmpty {
                        SurfaceStateCard(symbol: "checklist", title: emptyCopy, detail: "已授权来源的新任务会同步到这里。")
                            .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
                    } else {
                        Section {
                            ForEach(visibleGroups) { group in
                                taskRow(group.parent, childCount: group.children.count, expanded: expanded.contains(group.parent.id), observedAt: group.observedAt) {
                                    if expanded.contains(group.parent.id) { expanded.remove(group.parent.id) } else { expanded.insert(group.parent.id) }
                                }
                                if expanded.contains(group.parent.id) {
                                    ForEach(group.children) { child in taskRow(child, indent: true) }
                                }
                            }
                        }
                        .listRowBackground(AnyviaTheme.card)
                    }
                } else if visibleActivities.isEmpty {
                    SurfaceStateCard(symbol: "tray", title: emptyCopy, detail: "有新事项时会同步到这里。")
                        .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
                } else {
                    Section {
                        ForEach(visibleActivities) { item in
                            Button { selectedActivity = item.id } label: {
                                activityRow(item, selected: selectedActivity == item.id).contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .listRowBackground(selectedActivity == item.id ? AnyviaTheme.selection : AnyviaTheme.card)
                            .accessibilityIdentifier("activity-\(item.id)")
                        }
                    }
                }
            }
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
        case .history: return "暂时没有历史事项"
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

    private func activityRow(_ item: SyncItem, selected: Bool) -> some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text(item.value.text("title", default: "有事项待查看"))
                    .font(.headline)
                    .foregroundStyle(selected ? AnyviaTheme.onSelection : AnyviaTheme.ink)
                Text(item.value.missing("read_at") ? "待查看" : "已读")
                    .font(.caption)
                    .foregroundStyle(item.value.missing("read_at") ? AnyviaTheme.accent : AnyviaTheme.muted)
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }

    private func taskRow(_ item: SyncItem, childCount: Int = 0, expanded: Bool = false, indent: Bool = false, observedAt: String? = nil, onToggle: (() -> Void)? = nil) -> some View {
        let title = DisplayAmbient.lockTaskTitle(item.value.text("title", default: "来源任务"))
        let observed = observedAt ?? DisplayAmbient.observedAt(of: item)
        return VStack(alignment: .leading, spacing: 10) {
            Button {
                selectedTaskID = item.id
            } label: {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(alignment: .top, spacing: 12) {
                        ProviderMark(id: item.value.text("source_id").ifEmpty(item.value.text("source")), name: title.0, size: indent ? 22 : 28)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(title.0).font(indent ? .body : .headline)
                                .foregroundStyle(AnyviaTheme.ink)
                                .fixedSize(horizontal: false, vertical: true)
                                .accessibilityIdentifier("source-\(item.id)")
                            if !title.1.isEmpty { Text(title.1).font(.caption).foregroundStyle(AnyviaTheme.muted) }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    Text("\(DisplayAmbient.sourceLabel(item.value.text("status"))) · \(DisplayTime.relative(observed))")
                        .font(.caption).foregroundStyle(AnyviaTheme.muted)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) { taskActions(item, childCount: childCount, expanded: expanded, onToggle: onToggle) }
                VStack(alignment: .leading, spacing: 8) { taskActions(item, childCount: childCount, expanded: expanded, onToggle: onToggle) }
            }
        }
        .padding(.vertical, 8)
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

private struct SourceTaskDetailView: View {
    let group: DisplayAmbient.SourceTaskGroup
    let selectedID: String
    @Binding var collapsed: Bool
    @Binding var currentTitle: String
    var onContinue: (String) -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var focusedItem: SyncItem {
        if group.parent.id == selectedID { return group.parent }
        return group.children.first { $0.id == selectedID } ?? group.parent
    }

    var body: some View {
        let parsed = DisplayAmbient.lockTaskTitle(focusedItem.value.text("title", default: "来源任务"))
        let observed = DisplayAmbient.observedAt(of: focusedItem)
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack(spacing: 12) {
                    ProviderMark(
                        id: focusedItem.value.text("source_id").ifEmpty(focusedItem.value.text("source")),
                        name: parsed.0,
                        size: 32
                    )
                    Text("\(DisplayAmbient.sourceLabel(focusedItem.value.text("status"))) · \(DisplayTime.relative(observed))")
                        .font(.subheadline)
                        .foregroundStyle(AnyviaTheme.muted)
                }
                AnyviaLargeTitle(title: parsed.0, collapsed: $collapsed)
                if !parsed.1.isEmpty {
                    Text(parsed.1)
                        .font(.body)
                        .foregroundStyle(AnyviaTheme.muted)
                }
                Button("继续提问") { onContinue(focusedItem.id) }
                    .buttonStyle(.borderedProminent)
                    .foregroundStyle(AnyviaTheme.onAccent)
                    .accessibilityIdentifier("detail-task-continue")
                if !group.children.isEmpty {
                    Divider()
                    Text("子任务（\(group.children.count)）")
                        .font(.headline)
                    ForEach(group.children) { child in
                        let childTitle = DisplayAmbient.lockTaskTitle(child.value.text("title", default: "子任务"))
                        HStack(spacing: 10) {
                            Text(childTitle.0)
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(AnyviaTheme.ink)
                            Spacer(minLength: 8)
                            Text(DisplayAmbient.sourceLabel(child.value.text("status")))
                                .font(.caption)
                                .foregroundStyle(AnyviaTheme.muted)
                        }
                        .padding(14)
                        .background(AnyviaTheme.card, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    }
                }
            }
            .padding(24)
            .frame(maxWidth: 850, alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .anyviaScrollTracking(collapsed: $collapsed, reduceMotion: reduceMotion)
        .onAppear { currentTitle = parsed.0 }
        .onChange(of: parsed.0) { _, next in currentTitle = next }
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
                VStack(alignment: .leading, spacing: 20) {
                    AnyviaLargeTitle(title: heading, collapsed: $collapsed)
                    Text(item.value.text("body", default: "请在受信设备查看"))
                        .font(.body)
                        .foregroundStyle(AnyviaTheme.ink)
                    if !store.readonly && store.scopes.contains("activity:read") {
                        HStack(spacing: 12) {
                            Button(item.value.missing("read_at") ? "标为已读" : "已读") {
                                Task { await store.markRead(item) }
                            }
                            .buttonStyle(.borderedProminent)
                            .foregroundStyle(AnyviaTheme.onAccent)
                            .disabled(!item.value.missing("read_at"))
                            .accessibilityIdentifier("mark-read")

                            Button(item.value.text("status") == "dismissed" ? "已忽略" : "忽略") {
                                Task { await store.dismiss(item) }
                            }
                            .buttonStyle(.bordered)
                            .disabled(item.value.text("status") == "dismissed")
                            .accessibilityIdentifier("dismiss")
                        }
                    }
                }
                .padding(24)
                .frame(maxWidth: 850, alignment: .leading)
                .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    Text("内容已移除").font(.headline)
                    Text("当前授权范围内不可见").font(.footnote).foregroundStyle(AnyviaTheme.muted)
                }
                .padding(24)
                .frame(maxWidth: .infinity, alignment: .leading)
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
