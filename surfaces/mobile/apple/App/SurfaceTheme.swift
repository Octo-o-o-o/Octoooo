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

    @ViewBuilder
    func anyviaScrollTracking(collapsed: Binding<Bool>, reduceMotion: Bool) -> some View {
        if #available(iOS 18.0, *) {
            self.onScrollGeometryChange(for: Bool.self) { geo in
                geo.contentOffset.y + geo.contentInsets.top > 38
            } action: { _, next in
                guard collapsed.wrappedValue != next else { return }
                if reduceMotion {
                    collapsed.wrappedValue = next
                } else {
                    withAnimation(.easeInOut(duration: 0.18)) { collapsed.wrappedValue = next }
                }
            }
        } else {
            self.coordinateSpace(name: "anyviaScroll")
        }
    }

    func anyviaCollapsingNavigation(title: String, collapsed: Binding<Bool>, isRoot: Bool = true) -> some View {
        modifier(AnyviaCollapsingNavigationModifier(title: title, collapsed: collapsed, isRoot: isRoot))
    }
}

struct AnyviaLargeTitle: View {
    let title: String
    @Binding var collapsed: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var active = false

    var body: some View {
        Text(title)
            .font(.largeTitle.weight(.bold))
            .foregroundStyle(AnyviaTheme.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background {
                if #unavailable(iOS 18.0) {
                    GeometryReader { proxy in
                        Color.clear
                            .onAppear {
                                active = true
                                setCollapsed(proxy.frame(in: .named("anyviaScroll")).maxY < 12)
                            }
                            .onDisappear {
                                if active { setCollapsed(true) }
                            }
                            .onChange(of: proxy.frame(in: .named("anyviaScroll")).maxY) { _, maxY in
                                setCollapsed(maxY < 12)
                            }
                    }
                }
            }
    }

    private func setCollapsed(_ next: Bool) {
        guard collapsed != next else { return }
        if reduceMotion {
            collapsed = next
        } else {
            withAnimation(.easeInOut(duration: 0.18)) { collapsed = next }
        }
    }
}

private struct AnyviaCollapsingNavigationModifier: ViewModifier {
    let title: String
    @Binding var collapsed: Bool
    let isRoot: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .navigationTitle("")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(collapsed ? .visible : .hidden, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: isRoot ? .topBarLeading : .principal) {
                    HStack(spacing: 8) {
                        if isRoot {
                            Image("AnyviaMarkMicro")
                                .resizable()
                                .scaledToFit()
                                .frame(width: 20, height: 16)
                                .accessibilityHidden(true)
                        }
                        Text("Anyvia")
                            .font((isRoot ? Font.headline : Font.subheadline).weight(.semibold))
                            .foregroundStyle(isRoot ? AnyviaTheme.ink : AnyviaTheme.muted)
                            .accessibilityHidden(!isRoot)
                        if collapsed && !title.isEmpty {
                            Text("·")
                                .font(.subheadline)
                                .foregroundStyle(AnyviaTheme.muted)
                                .accessibilityHidden(true)
                            Text(title)
                                .font(.headline.weight(.medium))
                                .foregroundStyle(AnyviaTheme.ink)
                                .lineLimit(1)
                                .accessibilityHidden(true)
                                .transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .bottom)))
                        }
                    }
                }
            }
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

    private var spec: (asset: String?, keepColors: Bool, tint: Color) {
        let hay = "\(id) \(name)".lowercased()
        if hay.contains("antigravity") || hay.contains("agy") { return ("AgentAntigravity", true, Color(red: 0.19, green: 0.53, blue: 1.0)) }
        if hay.contains("claude") || hay.contains("anthropic") { return ("AgentClaude", false, Color(red: 0.85, green: 0.47, blue: 0.34)) }
        if hay.contains("chatgpt") || hay.contains("openai") || hay.contains("codex") { return ("AgentCodex", false, Color(red: 0.06, green: 0.64, blue: 0.50)) }
        if hay.contains("kimi") || hay.contains("moonshot") { return ("AgentKimi", true, Color(red: 0.09, green: 0.51, blue: 1.0)) }
        if hay.contains("grok") || hay.contains("xai") { return ("AgentGrok", false, AnyviaTheme.ink) }
        if hay.contains("glm") || hay.contains("zai") || hay.contains("zhipu") || hay.contains("zcode") { return ("AgentGlm", false, AnyviaTheme.ink) }
        if hay.contains("devin") || hay.contains("cognition") { return ("AgentDevin", false, AnyviaTheme.ink) }
        if hay.contains("gemini") { return ("AgentGemini", true, Color(red: 0.19, green: 0.53, blue: 1.0)) }
        if hay.contains("perplexity") { return ("AgentPerplexity", false, Color(red: 0.13, green: 0.50, blue: 0.55)) }
        if hay.contains("qwen") || hay.contains("tongyi") { return ("AgentQwen", false, Color(red: 0.38, green: 0.36, blue: 0.93)) }
        if hay.contains("deepseek") || hay.contains("dsh") || hay.contains("harness") { return ("AgentDeepseek", false, Color(red: 0.30, green: 0.42, blue: 1.0)) }
        if hay.contains("opencode") { return ("AgentOpencode", false, AnyviaTheme.ink) }
        if hay.contains("cursor") { return ("AgentCursor", false, AnyviaTheme.ink) }
        return (nil, false, Color.accentColor)
    }

    var body: some View {
        let resolved = spec
        if let asset = resolved.asset {
            Image(asset)
                .renderingMode(resolved.keepColors ? .original : .template)
                .resizable()
                .scaledToFit()
                .foregroundStyle(resolved.tint)
                .frame(width: size, height: size)
                .accessibilityHidden(true)
        } else {
            Text(String(name.prefix(1)).uppercased())
                .font(.system(size: size * 0.42, weight: .semibold, design: .rounded))
                .foregroundStyle(.white)
                .frame(width: size, height: size)
                .background(resolved.tint, in: RoundedRectangle(cornerRadius: size * 0.25, style: .continuous))
                .accessibilityHidden(true)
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
