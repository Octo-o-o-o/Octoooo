#if os(iOS)
import SwiftUI
import OctoCore

enum SurfaceTab: String, Hashable, CaseIterable {
    case standby, usage, inbox, consumption, settings
    var title: String {
        switch self {
        case .standby: return "待机"
        case .usage: return "用量"
        case .inbox: return "事项"
        case .consumption: return "消耗"
        case .settings: return "设置"
        }
    }
    var symbol: String {
        switch self {
        case .standby: return "moon.haze.fill"
        case .usage: return "chart.bar.fill"
        case .inbox: return "checklist"
        case .consumption: return "chart.xyaxis.line"
        case .settings: return "gearshape"
        }
    }
}

enum InboxMode: String, Hashable {
    case tasks, unread, history, attention, running
}

extension View {
    @ViewBuilder
    func anyviaGlass(cornerRadius: CGFloat = 22, interactive: Bool = false) -> some View {
        if #available(iOS 26.0, *) {
            if interactive {
                self.glassEffect(.regular.interactive(), in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            } else {
                self.glassEffect(.regular, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            }
        } else {
            self.background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
        }
    }

    @ViewBuilder
    func navigationBarHiddenCompat() -> some View {
        self.toolbar(.hidden, for: .navigationBar)
    }
}

struct ConnectionStatus: View {
    @ObservedObject var store: SurfaceStore
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(store.status).font(.caption).foregroundStyle(store.connected ? Color.secondary : Color.orange)
            if let sync = store.lastSync {
                Text("同步于 \(sync.formatted(date: .omitted, time: .standard))").font(.caption2).foregroundStyle(.secondary)
            }
        }.accessibilityIdentifier("connection-status")
    }
}

struct ProviderMark: View {
    let id: String
    let name: String
    var size: CGFloat = 28
    var body: some View {
        Text(String(name.prefix(1)).uppercased())
            .font(.system(size: size * 0.42, weight: .semibold, design: .rounded))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(tone, in: Circle())
    }
    private var tone: Color {
        switch (id.lowercased().split(separator: ":").first.map(String.init) ?? id.lowercased()) {
        case "claude": return Color(red: 0.85, green: 0.45, blue: 0.28)
        case "codex": return Color(red: 0.20, green: 0.62, blue: 0.45)
        case "cursor": return Color(red: 0.18, green: 0.20, blue: 0.24)
        case "grok": return Color(red: 0.55, green: 0.38, blue: 0.85)
        case "kimi": return Color(red: 0.25, green: 0.48, blue: 0.90)
        case "zai", "glm": return Color(red: 0.18, green: 0.62, blue: 0.68)
        case "devin": return Color(red: 0.35, green: 0.32, blue: 0.78)
        case "grok-bot": return Color(red: 0.72, green: 0.32, blue: 0.55)
        default: return Color.accentColor
        }
    }
}

struct EmptyHint: View {
    let title: String
    let detail: String
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.headline)
            Text(detail).font(.footnote).foregroundStyle(.secondary)
        }.padding(.vertical, 24)
    }
}

struct VoiceToolbarButton: View {
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Image(systemName: "mic")
        }
        .accessibilityLabel("问 Anyvia")
        .accessibilityIdentifier("voice-fab")
    }
}

func usageTone(percent: Double?, stale: Bool) -> Color {
    if stale { return .secondary }
    guard let percent else { return .secondary }
    if percent >= 100 { return .red }
    if percent > 90 { return .orange }
    return Color(red: 0.20, green: 0.55, blue: 0.48)
}
#endif
