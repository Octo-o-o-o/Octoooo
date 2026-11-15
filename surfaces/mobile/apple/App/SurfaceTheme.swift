#if os(iOS)
import SwiftUI
import OctoCore
import UIKit


// Tokens shared with the public Anyvia website. Dynamic colors follow the
// explicitly selected SwiftUI color scheme, including presented sheets.
enum AnyviaTheme {
    static let defaultsKey = "anyvia.appearance"
    static func adaptive(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(uiColor: UIColor { traits in
            let value = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(red: CGFloat((value >> 16) & 255) / 255,
                           green: CGFloat((value >> 8) & 255) / 255,
                           blue: CGFloat(value & 255) / 255, alpha: 1)
        })
    }
    static let canvas = adaptive(AnyviaUiColors.light["canvas"]!, AnyviaUiColors.dark["canvas"]!)
    static let card = adaptive(AnyviaUiColors.light["surface"]!, AnyviaUiColors.dark["surface"]!)
    static let inset = adaptive(AnyviaUiColors.light["inset"]!, AnyviaUiColors.dark["inset"]!)
    static let ink = adaptive(AnyviaUiColors.light["text"]!, AnyviaUiColors.dark["text"]!)
    static let muted = adaptive(AnyviaUiColors.light["muted"]!, AnyviaUiColors.dark["muted"]!)
    static let accent = adaptive(AnyviaUiColors.light["action"]!, AnyviaUiColors.dark["action"]!)
    static let onAccent = adaptive(AnyviaUiColors.light["onAction"]!, AnyviaUiColors.dark["onAction"]!)
    static let link = adaptive(AnyviaUiColors.light["link"]!, AnyviaUiColors.dark["link"]!)
    static let selection = adaptive(AnyviaUiColors.light["selection"]!, AnyviaUiColors.dark["selection"]!)
    static let onSelection = adaptive(AnyviaUiColors.light["onSelection"]!, AnyviaUiColors.dark["onSelection"]!)
    static let success = adaptive(AnyviaUiColors.light["success"]!, AnyviaUiColors.dark["success"]!)
    static let warning = adaptive(AnyviaUiColors.light["warning"]!, AnyviaUiColors.dark["warning"]!)
    static let error = adaptive(AnyviaUiColors.light["error"]!, AnyviaUiColors.dark["error"]!)
    static let information = adaptive(AnyviaUiColors.light["information"]!, AnyviaUiColors.dark["information"]!)
}

enum SurfaceTab: String, Hashable, CaseIterable {
    case standby, usage, inbox, consumption, settings
    var title: String {
        switch self {
        case .standby: return "首页"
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
    var canHide: Bool { self != .settings }
}

// 页面配置：order 存用户排过的页面 id，hidden 存被反选的页面 id。
// SurfaceTab.allCases 声明序即默认顺序；新增 case 自动进入设置页（默认展示、补尾）。
struct SurfacePageConfig: Codable, Equatable {
    var order: [String] = []
    var hidden: [String] = []

    static let defaultsKey = "octoooo.pages"

    static func load() -> SurfacePageConfig {
        guard let raw = UserDefaults.standard.string(forKey: defaultsKey),
              let config = try? JSONDecoder().decode(SurfacePageConfig.self, from: Data(raw.utf8)) else {
            return SurfacePageConfig()
        }
        return config
    }

    func save() {
        guard let data = try? JSONEncoder().encode(self),
              let raw = String(data: data, encoding: .utf8) else { return }
        UserDefaults.standard.set(raw, forKey: Self.defaultsKey)
    }

    // 生效顺序 = 已存顺序中的合法项在前 + 注册表新增页按声明序补尾。
    var effectiveOrder: [SurfaceTab] {
        var out: [SurfaceTab] = []
        for id in order {
            if let tab = SurfaceTab(rawValue: id), !out.contains(tab) { out.append(tab) }
        }
        for tab in SurfaceTab.allCases where !out.contains(tab) { out.append(tab) }
        return out
    }

    func isHidden(_ tab: SurfaceTab) -> Bool { tab.canHide && hidden.contains(tab.rawValue) }

    var visible: [SurfaceTab] { effectiveOrder.filter { !isHidden($0) } }

    mutating func setHidden(_ tab: SurfaceTab, _ flag: Bool) {
        guard tab.canHide else { return }
        if flag {
            if !hidden.contains(tab.rawValue) { hidden.append(tab.rawValue) }
        } else {
            hidden.removeAll { $0 == tab.rawValue }
        }
    }

    mutating func move(_ tab: SurfaceTab, by delta: Int) {
        var ids = effectiveOrder.map(\.rawValue)
        guard let from = ids.firstIndex(of: tab.rawValue) else { return }
        let to = from + delta
        guard to >= 0, to < ids.count else { return }
        ids.swapAt(from, to)
        order = ids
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
        HStack(spacing: 8) {
            Image(systemName: store.connected ? "checkmark.shield" : "network")
                .foregroundStyle(store.connected ? Color.green : Color.secondary)
            Text(store.status).font(.footnote).foregroundStyle(AnyviaTheme.muted)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }.accessibilityElement(children: .combine).accessibilityIdentifier("connection-status")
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
        case "antigravity": return Color(red: 0.26, green: 0.52, blue: 0.96)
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
            Text(detail).font(.footnote).foregroundStyle(AnyviaTheme.muted)
        }.padding(.vertical, 24)
    }
}

struct VoiceToolbarButton: View {
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Label("问 Anyvia", systemImage: "mic.fill")
                .font(.callout.weight(.semibold))
                .padding(.horizontal, 12).padding(.vertical, 10)
                .background(Color.accentColor.opacity(0.12), in: Capsule())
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
