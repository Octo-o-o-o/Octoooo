#if os(iOS)
import SwiftUI
import OctoCore

struct InboxPane: View {
    @ObservedObject var store: SurfaceStore
    @Binding var selectedActivity: String
    @Binding var mode: InboxMode
    var onVoice: () -> Void
    @State private var expanded: Set<String> = []
    @State private var conversations: [JSONValue] = []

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
        GeometryReader { geometry in
            if geometry.size.width >= 700 {
                HStack(spacing: 0) {
                    list.frame(width: min(420, geometry.size.width * 0.4))
                    Divider()
                    if selectedActivity.isEmpty {
                        EmptyHint(title: "选择一个事项", detail: "列表与详情共享当前授权范围").frame(maxWidth: .infinity, maxHeight: .infinity)
                    } else {
                        ActivityDetailView(store: store, id: selectedActivity).frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                }.accessibilityIdentifier("activity-split")
            } else if selectedActivity.isEmpty {
                list
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    Button { selectedActivity = "" } label: { Label("返回事项", systemImage: "chevron.left") }
                        .padding()
                        .accessibilityIdentifier("activity-back")
                    ActivityDetailView(store: store, id: selectedActivity)
                }
            }
        }
        .background(Color(.systemGroupedBackground))
        .navigationTitle("事项")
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
        .toolbar { ToolbarItem(placement: .primaryAction) { VoiceToolbarButton(action: onVoice) } }
    }

    private var list: some View {
        List {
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
                    EmptyHint(title: emptyCopy, detail: "来源任务来自已授权观测")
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
                EmptyHint(title: emptyCopy, detail: "已读不会改变来源任务状态")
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
            .anyviaGlass(cornerRadius: 16, interactive: true)
            .opacity(selected ? 1 : 0.72)
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier(identifier ?? "inbox-\(title)")
    }

    private func activityRow(_ item: SyncItem) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(item.value.text("title", default: "有事项待查看")).font(.headline).foregroundStyle(.primary)
            Text(item.value.missing("read_at") ? "待查看" : "已读").font(.caption).foregroundStyle(.secondary)
        }
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }

    private func taskRow(_ item: SyncItem, childCount: Int = 0, expanded: Bool = false, indent: Bool = false, observedAt: String? = nil, onToggle: (() -> Void)? = nil) -> some View {
        let title = DisplayAmbient.lockTaskTitle(item.value.text("title", default: "来源任务"))
        let observed = observedAt ?? DisplayAmbient.observedAt(of: item)
        return HStack(spacing: 12) {
            ProviderMark(id: item.value.text("source_id").ifEmpty(item.value.text("source")), name: title.0, size: indent ? 22 : 28)
            if childCount > 0 {
                Text(expanded ? "▾" : "▸ \(childCount)").foregroundStyle(.secondary)
                    .onTapGesture { onToggle?() }
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(title.0).font(indent ? .body : .headline).lineLimit(1)
                    .accessibilityIdentifier("source-\(item.id)")
                if !title.1.isEmpty { Text(title.1).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
            }
            .onTapGesture { onToggle?() }
            Spacer()
            Button("继续提问") { store.voiceTaskKey = item.id; onVoice() }
                .font(.caption)
                .buttonStyle(.bordered)
                .accessibilityIdentifier("task-continue")
            VStack(alignment: .trailing, spacing: 2) {
                Text(DisplayTime.relative(observed)).font(.caption).foregroundStyle(.secondary)
                Text(DisplayAmbient.sourceLabel(item.value.text("status"))).font(.caption2).foregroundStyle(.secondary)
            }
        }
        .padding(.leading, indent ? 20 : 0)
    }
}

struct ActivityDetailView: View {
    @ObservedObject var store: SurfaceStore
    let id: String
    var body: some View {
        ScrollView {
            if let item = store.activities.first(where: { $0.id == id }) {
                VStack(alignment: .leading, spacing: 24) {
                    Text(item.value.text("title", default: "有事项待查看")).font(.largeTitle.weight(.semibold))
                    Text(item.value.text("body", default: "请在受信设备查看")).font(.body)
                    Text("查看页面不会自动标为已读，也不会执行来源任务。").font(.footnote).foregroundStyle(.secondary)
                    if !store.readonly && store.scopes.contains("activity:read") {
                        Button(item.value.missing("read_at") ? "标为已读" : "已读") { Task { await store.markRead(item) } }
                            .buttonStyle(.borderedProminent)
                            .disabled(!item.value.missing("read_at"))
                            .accessibilityIdentifier("mark-read")
                        Button(item.value.text("status") == "dismissed" ? "已忽略" : "忽略此提醒") { Task { await store.dismiss(item) } }
                            .disabled(item.value.text("status") == "dismissed")
                            .accessibilityIdentifier("dismiss")
                    }
                }.padding(24).frame(maxWidth: 850, alignment: .leading)
            } else {
                VStack(spacing: 12) { Text("内容已移除").font(.headline); Text("当前授权范围内不可见").font(.footnote).foregroundStyle(.secondary) }.padding(24)
            }
        }.navigationTitle("详情")
    }
}

private extension String {
    func ifEmpty(_ fallback: String) -> String { isEmpty ? fallback : self }
}
#endif
