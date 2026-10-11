#if os(iOS)
import SwiftUI
import UIKit
import OctoCore

struct UsagePane: View {
    @ObservedObject var store: SurfaceStore
    var onOpenInbox: () -> Void
    var onVoice: () -> Void
    private var cards: [UsageBoard.Card] { UsageBoard.cards(store.usage) }
    private var shortWide: Bool {
        UIDevice.current.userInterfaceIdiom == .pad && UIScreen.main.bounds.width > UIScreen.main.bounds.height
    }
    private var packedRows: [[UsageBoard.Card]] {
        if UIDevice.current.userInterfaceIdiom == .phone { return cards.map { [$0] } }
        if !shortWide { return UsageBoard.pack(cards) }
        return stride(from: 0, to: cards.count, by: 3).map { Array(cards[$0 ..< min($0 + 3, cards.count)]) }
    }
    private var unread: [SyncItem] { store.activities.filter { !activityClosed($0) } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: shortWide ? 14 : 20) {
                if !store.presentationReady {
                    SurfaceConnectionPanel(store: store)
                } else if !store.scopes.contains("quota:view") {
                    SurfacePermissionPanel(subject: "用量")
                } else {
                ConnectionStatus(store: store)
                if !unread.isEmpty {
                    Button(action: onOpenInbox) {
                        Label("有事项待查看", systemImage: "circle.fill")
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding()
                    }
                    .buttonStyle(.plain)
                    .anyviaGlass(cornerRadius: 18, interactive: true)
                    .accessibilityIdentifier("attention-banner")
                }
                if store.usage.isEmpty {
                    SurfaceStateCard(symbol: "chart.bar", title: "还没有用量采样",
                                     detail: "当前查看权限已就绪。来源产生有效采样后会显示在这里，也可以下拉刷新。")
                } else {
                    ForEach(Array(packedRows.enumerated()), id: \.offset) { _, row in
                        HStack(alignment: .top, spacing: 12) {
                            ForEach(row) { card in providerCard(card, featured: row.count <= 2 && !shortWide) }
                            if UIDevice.current.userInterfaceIdiom == .pad && row.count < (shortWide ? 3 : 2) { Spacer(minLength: 0) }
                        }
                    }
                    Text("已用比例按账号与窗口分别显示。重置时间到达后等待新采样，不自动归零。")
                        .font(.footnote)
                        .foregroundStyle(AnyviaTheme.muted)
                }
                }
            }
            .padding(shortWide ? 20 : 20)
            .frame(maxWidth: shortWide ? .infinity : 1100)
            .frame(maxWidth: .infinity)
        }
        .background(AnyviaTheme.canvas)
        .navigationTitle("用量")
        .refreshable { await store.refresh() }
    }

    private func providerCard(_ card: UsageBoard.Card, featured: Bool) -> some View {
        VStack(alignment: .leading, spacing: featured ? 14 : 10) {
            HStack(spacing: 10) {
                ProviderMark(id: card.id, name: card.name, size: featured ? 32 : 22)
                Text(card.name).font(featured ? .title3.weight(.semibold) : .headline).lineLimit(1)
                if !card.account.isEmpty {
                    Text(card.account).font(.subheadline).foregroundStyle(AnyviaTheme.muted).lineLimit(1)
                }
                Spacer()
            }
            ForEach(card.rows, id: \.item.id) { row in
                quotaRow(row.item, label: row.label, compact: !featured)
            }
        }
        .padding(featured ? 22 : 16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(AnyviaTheme.card, in: RoundedRectangle(cornerRadius: 22))
    }

    private func quotaRow(_ item: SyncItem, label: String, compact: Bool) -> some View {
        let percent = UsageText.percent(item)
        let stale = UsageFormatting.stale(item)
        let token = item.value.text("metric") == "token_count"
        return VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(label)
                    .font(compact ? .caption : .subheadline)
                    .foregroundStyle(stale ? .secondary : .secondary)
                    .frame(width: compact ? 62 : 72, alignment: .leading)
                Spacer()
                Text(UsageFormatting.label(item))
                    .font(compact ? .subheadline.weight(.medium) : .title3.weight(.medium))
                    .foregroundStyle(usageTone(percent: percent, stale: stale))
                    .accessibilityIdentifier("usage-value")
            }
            if !token {
                ProgressView(value: min(percent ?? 0, 100), total: 100)
                    .tint(usageTone(percent: percent, stale: stale))
                    .accessibilityLabel(percent == nil ? "未知" : "已用 \(Int(percent!)) 百分比")
            }
            HStack {
                Text(UsageBoard.accountLabel(item).ifEmpty(item.value.text("account").ifEmpty("受限账号")))
                Spacer()
                Text(stale ? "旧采样 · 非实时" : "采样有效")
            }
            .font(.caption)
            .foregroundStyle(AnyviaTheme.muted)
        }
    }
}

private extension String {
    func ifEmpty(_ fallback: String) -> String { isEmpty ? fallback : self }
}
#endif
