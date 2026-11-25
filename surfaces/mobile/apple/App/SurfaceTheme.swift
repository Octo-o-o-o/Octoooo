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
    static let border = adaptive(AnyviaUiColors.light["border"]!, AnyviaUiColors.dark["border"]!)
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

private struct AnyviaShowBrandKey: EnvironmentKey {
    static let defaultValue = true
}

extension EnvironmentValues {
    var anyviaShowBrand: Bool {
        get { self[AnyviaShowBrandKey.self] }
        set { self[AnyviaShowBrandKey.self] = newValue }
    }
}

enum SurfaceTab: String, Hashable, CaseIterable {
    case usage, inbox, personal, consumption, settings, standby
    var title: String {
        switch self {
        case .usage: return "用量"
        case .inbox: return "事项"
        case .personal: return "我的"
        case .consumption: return "消耗"
        case .settings: return "设置"
        case .standby: return "待机"
        }
    }
    var symbol: String {
        switch self {
        case .usage: return "chart.bar.fill"
        case .inbox: return "checklist"
        case .personal: return "folder.fill"
        case .consumption: return "chart.xyaxis.line"
        case .settings: return "gearshape"
        case .standby: return "moon.haze.fill"
        }
    }
    var canHide: Bool { self != .settings }
    var isPrimaryNavigation: Bool { self != .standby }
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
    @Environment(\.anyviaShowBrand) private var showBrand
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        let hidesBar = isRoot && !showBrand && !collapsed
        content
            .navigationTitle("")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar(hidesBar ? .hidden : .visible, for: .navigationBar)
            .toolbarBackground(collapsed ? .visible : .hidden, for: .navigationBar)
            .toolbar {
                if showBrand || (collapsed && !title.isEmpty) {
                    if #available(iOS 26.0, *) {
                        navigationItem.sharedBackgroundVisibility(.hidden)
                    } else {
                        navigationItem
                    }
                }
            }
    }

    private var navigationItem: some ToolbarContent {
        ToolbarItem(placement: isRoot ? .topBarLeading : .principal) {
            HStack(spacing: 8) {
                if showBrand {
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
                        .lineLimit(1)
                        .accessibilityHidden(!isRoot)
                }
                if collapsed && !title.isEmpty {
                    if showBrand {
                        Text("·")
                            .font(.subheadline)
                            .foregroundStyle(AnyviaTheme.muted)
                            .accessibilityHidden(true)
                    }
                    Text(title)
                        .font(.headline.weight(showBrand ? .medium : .semibold))
                        .foregroundStyle(AnyviaTheme.ink)
                        .lineLimit(1)
                        .accessibilityHidden(true)
                        .transition(reduceMotion ? .opacity : .opacity.combined(with: .move(edge: .bottom)))
                }
            }
            .fixedSize(horizontal: true, vertical: false)
        }
    }
}

struct ConnectionStatus: View {
    @ObservedObject var store: SurfaceStore
    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: store.connected ? "checkmark.shield" : "network")
                .foregroundStyle(store.connected ? AnyviaTheme.success : AnyviaTheme.muted)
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
    var onDark: Bool? = nil

    private var monoInk: Color {
        if let onDark {
            return onDark ? Color(red: 0.96, green: 0.96, blue: 0.95) : Color(red: 0.10, green: 0.11, blue: 0.10)
        }
        return AnyviaTheme.ink
    }

    private func matchKey(_ raw: String) -> String? {
        let hay = raw.lowercased()
        guard !hay.isEmpty else { return nil }
        if hay.contains("anyvia") { return "anyvia" }
        if hay.contains("antigravity") || hay.contains("agy") { return "antigravity" }
        if hay.contains("grok-bot") || (hay.contains("grok") && hay.contains("bot")) { return "grok-bot" }
        if hay.contains("cursor") { return "cursor" }
        if hay.contains("claude") || hay.contains("anthropic") { return "claude" }
        if hay.contains("chatgpt") || hay.contains("openai") || hay.contains("codex") { return "codex" }
        if hay.contains("kimi") || hay.contains("moonshot") { return "kimi" }
        if hay.contains("grok") || hay.contains("xai") { return "grok" }
        if hay.contains("glm") || hay.contains("zai") || hay.contains("zhipu") || hay.contains("zcode") { return "glm" }
        if hay.contains("devin") || hay.contains("cognition") { return "devin" }
        if hay.contains("gemini") { return "gemini" }
        if hay.contains("perplexity") { return "perplexity" }
        if hay.contains("qwen") || hay.contains("tongyi") { return "qwen" }
        if hay.contains("deepseek") || hay.contains("dsh") || hay.contains("harness") { return "deepseek" }
        if hay.contains("opencode") { return "opencode" }
        if hay.contains("windsurf") || hay.contains("codeium") { return "windsurf" }
        if hay.contains("codebuddy") { return "codebuddy" }
        if hay.contains("workbuddy") { return "workbuddy" }
        if hay.contains("qoder") { return "qoder" }
        if hay.contains("copilot") || hay.contains("github") { return "copilot" }
        if hay.contains("doubao") || hay.contains("volc") { return "doubao" }
        if hay.contains("minimax") { return "minimax" }
        if hay.contains("mistral") { return "mistral" }
        if hay.contains("openrouter") { return "openrouter" }
        if hay.contains("ollama") { return "ollama" }
        return nil
    }

    private var brandKey: String {
        if id.lowercased().hasPrefix("cursor:") {
            return matchKey(name) ?? matchKey(id) ?? id.lowercased()
        }
        return matchKey(id) ?? matchKey(name) ?? id.lowercased()
    }

    private var spec: (asset: String?, keepColors: Bool, tint: Color, monogram: String?) {
        switch brandKey {
        case "anyvia": return ("AnyviaMarkSmall", true, AnyviaTheme.accent, nil)
        case "antigravity": return ("AgentAntigravity", true, Color(red: 0.19, green: 0.53, blue: 1.0), nil)
        case "claude": return ("AgentClaude", false, Color(red: 0.85, green: 0.47, blue: 0.34), nil)
        case "codex": return ("AgentCodex", false, Color(red: 0.06, green: 0.64, blue: 0.50), nil)
        case "kimi": return ("AgentKimi", true, Color(red: 0.09, green: 0.51, blue: 1.0), nil)
        case "grok", "grok-bot": return ("AgentGrok", false, monoInk, nil)
        case "glm": return ("AgentGlm", false, monoInk, nil)
        case "devin": return ("AgentDevin", false, monoInk, nil)
        case "gemini": return ("AgentGemini", true, Color(red: 0.19, green: 0.53, blue: 1.0), nil)
        case "perplexity": return ("AgentPerplexity", false, Color(red: 0.13, green: 0.50, blue: 0.55), nil)
        case "qwen": return ("AgentQwen", false, Color(red: 0.38, green: 0.36, blue: 0.93), nil)
        case "deepseek": return ("AgentDeepseek", false, Color(red: 0.30, green: 0.42, blue: 1.0), nil)
        case "opencode": return ("AgentOpencode", false, monoInk, nil)
        case "cursor": return ("AgentCursor", false, monoInk, nil)
        case "windsurf": return (nil, false, Color(red: 0.00, green: 0.66, blue: 0.56), "W")
        case "codebuddy": return (nil, false, Color(red: 0.17, green: 0.42, blue: 0.69), "CB")
        case "workbuddy": return (nil, false, Color(red: 0.18, green: 0.52, blue: 0.35), "WB")
        case "qoder": return (nil, false, Color(red: 0.42, green: 0.27, blue: 0.76), "Q")
        case "copilot": return (nil, false, Color(red: 0.43, green: 0.25, blue: 0.79), "GH")
        case "doubao": return (nil, false, Color(red: 0.16, green: 0.50, blue: 0.96), "D")
        case "minimax": return (nil, false, Color(red: 0.90, green: 0.33, blue: 0.31), "M")
        case "mistral": return (nil, false, Color(red: 0.93, green: 0.45, blue: 0.16), "M")
        case "openrouter": return (nil, false, Color(red: 0.36, green: 0.40, blue: 0.88), "OR")
        case "ollama": return (nil, false, Color(red: 0.22, green: 0.25, blue: 0.28), "O")
        default:
            let fallbackSource = name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? id : name
            let glyph = fallbackSource.trimmingCharacters(in: .whitespacesAndNewlines).prefix(1).uppercased()
            return (nil, false, AnyviaTheme.accent, glyph.isEmpty ? "A" : glyph)
        }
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
            let label = resolved.monogram ?? "A"
            Text(label)
                .font(.system(size: size * (label.count > 1 ? 0.34 : 0.42), weight: .bold, design: .rounded))
                .foregroundStyle(.white)
                .lineLimit(1)
                .frame(width: size, height: size)
                .background(resolved.tint, in: RoundedRectangle(cornerRadius: size * 0.26, style: .continuous))
                .accessibilityHidden(true)
        }
    }
}

struct EmptyHint: View {
    let title: String
    let detail: String
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.headline).foregroundStyle(AnyviaTheme.ink)
            Text(detail).font(.subheadline).foregroundStyle(AnyviaTheme.muted)
        }.padding(24)
    }
}

/// Global adaptive voice entry button following `docs/brand/multi-device-spec.md` §2:
/// 1) Label is strictly `"Anyvia"` (no leading verb prefix).
/// 2) Never wraps (`lineLimit(1)` + `fixedSize`); automatically degrades to icon-only mic when narrow or under huge accessibility font scale.
struct AnyviaVoiceButton: View {
    var floating = false
    var photographic = false
    var nightstandAmber = false
    let action: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    private static let amberInk = Color(red: 0.784, green: 0.392, blue: 0.231)

    var body: some View {
        let fg: Color = nightstandAmber ? Self.amberInk : (photographic ? Color.white.opacity(0.86) : AnyviaTheme.onAccent)
        let bg: Color = nightstandAmber ? Self.amberInk.opacity(0.14) : (photographic ? Color.white.opacity(0.12) : AnyviaTheme.accent)
        Button(action: action) {
            Group {
                if floating && typeSize.isAccessibilitySize {
                    Image(systemName: "mic.fill")
                        .font(.system(size: 22, weight: .semibold))
                        .padding(.horizontal, 15)
                } else {
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 8) {
                            Image(systemName: "mic.fill")
                            Text("Anyvia")
                                .lineLimit(1)
                                .fixedSize(horizontal: true, vertical: false)
                        }
                        .padding(.horizontal, 20)

                        Image(systemName: "mic.fill")
                            .padding(.horizontal, 15)
                    }
                    .font(.headline)
                }
            }
            .foregroundStyle(fg)
            .frame(maxWidth: floating ? nil : .infinity, minHeight: 50)
            .frame(minWidth: 50)
            .background(bg, in: Capsule())
            .shadow(color: floating && !photographic && !nightstandAmber ? Color.black.opacity(0.16) : .clear, radius: 10, y: 4)
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Anyvia")
        .accessibilityIdentifier("voice-fab")
    }
}

struct VoiceToolbarButton: View {
    let action: () -> Void
    var body: some View {
        AnyviaVoiceButton(floating: true, action: action)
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
