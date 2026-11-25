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
    @ScaledMetric(relativeTo: .body) private var cardHeight: CGFloat = 212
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
    private var runningCount: Int { store.sources.filter { $0.value.text("status") == "running" }.count }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    AnyviaLargeTitle(title: "用量", collapsed: $titleCollapsed)
                    if store.presentationReady && runningCount > 0 {
                        Text("\(runningCount) 个来源任务运行中")
                            .font(.subheadline)
                            .foregroundStyle(AnyviaTheme.muted)
                            .lineLimit(1)
                            .fixedSize(horizontal: true, vertical: false)
                            .accessibilityIdentifier("usage-running-count")
                    }
                }
                if !store.presentationReady {
                    SurfaceConnectionPanel(store: store)
                } else if !store.scopes.contains("quota:view") {
                    SurfacePermissionPanel(subject: "用量")
                } else {
                    if !unread.isEmpty {
                        Button(action: onOpenInbox) {
                            HStack(spacing: 10) {
                                Circle().fill(AnyviaTheme.accent).frame(width: 8, height: 8)
                                Text("有事项待查看")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(AnyviaTheme.ink)
                                Spacer(minLength: 0)
                                Image(systemName: "chevron.right")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(AnyviaTheme.muted)
                            }
                            .padding(.horizontal, 18)
                            .padding(.vertical, 14)
                            .background(AnyviaTheme.card, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                            .overlay {
                                RoundedRectangle(cornerRadius: 18, style: .continuous)
                                    .strokeBorder(AnyviaTheme.border.opacity(0.75), lineWidth: 1)
                            }
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("attention-banner")
                    }
                    if store.usage.isEmpty {
                        SurfaceStateCard(symbol: "chart.bar", title: "还没有用量采样",
                                         detail: "产生有效采样后会自动显示在这里，也可以下拉刷新。")
                    } else {
                        let cols = Array(repeating: GridItem(.flexible(minimum: 0), spacing: 16, alignment: .top), count: columnCount)
                        LazyVGrid(columns: cols, alignment: .leading, spacing: 16) {
                            ForEach(cards, id: \.cardKey) { card in
                                providerCard(card)
                            }
                        }
                    }
                }
            }
            .padding(.horizontal, 24)
            .padding(.top, 16)
            .padding(.bottom, columnCount >= 2 ? 92 : 24)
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

    private func providerCard(_ card: UsageBoard.Card) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                ProviderMark(id: card.id, name: card.name, size: 24)
                Text(card.name)
                    .font(.headline.weight(.semibold))
                    .foregroundStyle(AnyviaTheme.ink)
                    .lineLimit(1)
                Spacer(minLength: 4)
                if !card.account.isEmpty {
                    Text(card.account)
                        .font(.subheadline)
                        .foregroundStyle(AnyviaTheme.muted)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 14)
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(card.rows.enumerated()), id: \.element.item.id) { index, row in
                    if index > 0 {
                        Spacer(minLength: 8)
                        Divider().opacity(0.45)
                        Spacer(minLength: 8)
                    }
                    quotaRow(row.item, label: row.label)
                }
                if card.rows.count < 2 {
                    Spacer(minLength: 0)
                }
            }
            .frame(maxHeight: .infinity, alignment: .top)
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 18)
        .frame(
            maxWidth: .infinity,
            minHeight: cardHeight,
            maxHeight: typeSize.isAccessibilitySize ? nil : cardHeight,
            alignment: .topLeading
        )
        .background(AnyviaTheme.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
    }

    private func quotaRow(_ item: SyncItem, label: String) -> some View {
        let percent = UsageText.percent(item)
        let stale = UsageFormatting.stale(item)
        let isMeteredPercent = percent != nil && !item.value.text("window").hasPrefix("money:")
        let countdown = UsageText.resetCountdown(item)
        return VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Text(label)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(AnyviaTheme.muted)
                    .lineLimit(1)
                Spacer(minLength: 8)
                Text(UsageText.label(item))
                    .font(.headline.weight(.semibold).monospacedDigit())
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
            if isMeteredPercent {
                ProgressView(value: min(max(percent ?? 0, 0), 100), total: 100)
                    .tint(usageTone(percent: percent, stale: stale))
                    .accessibilityLabel(percent == nil ? "未知" : "已用 \(Int(percent!)) 百分比")
            } else {
                Capsule()
                    .fill(AnyviaTheme.muted.opacity(0.18))
                    .frame(height: 5)
                    .accessibilityHidden(true)
            }
        }
    }
}

private extension UsageBoard.Card {
    var cardKey: String { "\(id):\(account):\(name)" }
}
#endif
