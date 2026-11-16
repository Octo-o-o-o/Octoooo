#if os(iOS)
import SwiftUI
import UIKit
import OctoCore

struct UsagePane: View {
    @ObservedObject var store: SurfaceStore
    var onOpenInbox: () -> Void
    var onVoice: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .body) private var featuredCardHeight: CGFloat = 216
    @ScaledMetric(relativeTo: .body) private var compactCardHeight: CGFloat = 192
    @State private var containerWidth: CGFloat = 0
    @State private var titleCollapsed = false

    private var cards: [UsageBoard.Card] { UsageBoard.cards(store.usage) }
    private var columnCount: Int {
        guard !typeSize.isAccessibilitySize else { return 1 }
        let width = containerWidth > 0 ? containerWidth : (UIDevice.current.userInterfaceIdiom == .pad ? 768 : 390)
        if width >= 920 { return 3 }
        if width >= 560 { return 2 }
        return 1
    }
    private var unread: [SyncItem] { store.activities.filter { !activityClosed($0) } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: columnCount >= 2 ? 16 : 20) {
                AnyviaLargeTitle(title: "用量", collapsed: $titleCollapsed)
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
                        let cols = Array(repeating: GridItem(.flexible(minimum: 0), spacing: 16, alignment: .top), count: columnCount)
                        LazyVGrid(columns: cols, alignment: .leading, spacing: 16) {
                            ForEach(cards) { card in
                                providerCard(card, featured: columnCount <= 2)
                            }
                        }
                        Text("已用比例按账号与窗口分别显示。重置时间到达后等待新采样，不自动归零。")
                            .font(.footnote)
                            .foregroundStyle(AnyviaTheme.muted)
                    }
                }
            }
            .padding(20)
            .frame(maxWidth: 1280, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .background {
            GeometryReader { proxy in
                Color.clear
                    .onAppear { containerWidth = proxy.size.width }
                    .onChange(of: proxy.size.width) { _, next in containerWidth = next }
            }
        }
        .background(AnyviaTheme.canvas)
        .anyviaScrollTracking(collapsed: $titleCollapsed, reduceMotion: reduceMotion)
        .anyviaCollapsingNavigation(title: "用量", collapsed: $titleCollapsed)
        .refreshable { await store.refresh() }
    }

    private func providerCard(_ card: UsageBoard.Card, featured: Bool) -> some View {
        let fixedHeight = featured ? featuredCardHeight : compactCardHeight
        return VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                ProviderMark(id: card.id, name: card.name, size: featured ? 26 : 22)
                Text(card.name).font(featured ? .title3.weight(.semibold) : .headline).lineLimit(1)
                if !card.account.isEmpty {
                    Text(card.account).font(.subheadline).foregroundStyle(AnyviaTheme.muted).lineLimit(1)
                }
                Spacer(minLength: 0)
            }
            Spacer(minLength: featured ? 14 : 10)
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(card.rows.enumerated()), id: \.element.item.id) { index, row in
                    if index > 0 {
                        Spacer(minLength: 8)
                        Divider().opacity(0.45)
                        Spacer(minLength: 8)
                    }
                    quotaRow(row.item, label: row.label, compact: !featured)
                }
                if card.rows.count < 2 {
                    Spacer(minLength: 0)
                }
            }
            .frame(maxHeight: .infinity, alignment: .top)
        }
        .padding(.horizontal, featured ? 20 : 16)
        .padding(.vertical, featured ? 18 : 14)
        .frame(
            maxWidth: .infinity,
            minHeight: fixedHeight,
            maxHeight: typeSize.isAccessibilitySize ? nil : fixedHeight,
            alignment: .topLeading
        )
        .background(AnyviaTheme.card, in: RoundedRectangle(cornerRadius: 22))
    }

    private func quotaRow(_ item: SyncItem, label: String, compact: Bool) -> some View {
        let percent = UsageText.percent(item)
        let stale = UsageFormatting.stale(item)
        let token = item.value.text("metric") == "token_count"
        let countdown = UsageText.resetCountdown(item)
        return VStack(alignment: .leading, spacing: 5) {
            HStack {
                Text(label)
                    .font(compact ? .caption.weight(.medium) : .subheadline.weight(.medium))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                Spacer(minLength: 8)
                Text(UsageFormatting.label(item))
                    .font((compact ? Font.subheadline : Font.title3).weight(.semibold).monospacedDigit())
                    .foregroundStyle(usageTone(percent: percent, stale: stale))
                    .lineLimit(1)
                    .accessibilityIdentifier("usage-value")
            }
            HStack(spacing: 8) {
                Text(countdown.isEmpty ? " " : countdown)
                    .lineLimit(1)
                    .foregroundStyle(AnyviaTheme.muted)
                Spacer(minLength: 0)
                if stale {
                    Text("旧采样 · 非实时")
                        .lineLimit(1)
                        .foregroundStyle(AnyviaTheme.error)
                }
            }
            .font(.caption)
            if !token {
                ProgressView(value: min(max(percent ?? 0, 0), 100), total: 100)
                    .tint(usageTone(percent: percent, stale: stale))
                    .accessibilityLabel(percent == nil ? "未知" : "已用 \(Int(percent!)) 百分比")
            } else {
                Capsule()
                    .fill(AnyviaTheme.muted.opacity(0.18))
                    .frame(height: 4)
                    .accessibilityHidden(true)
            }
        }
    }
}
#endif
