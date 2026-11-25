import Foundation

extension JSONValue {
    public var isNull: Bool { if case .null = self { return true }; return false }
    public func text(_ key: String, default fallback: String = "") -> String {
        if case .string(let value) = self[key] { return value }
        return fallback
    }
    public func number(_ key: String) -> Double? {
        if case .number(let value) = self[key] { return value }
        return nil
    }
    public func int(_ key: String, default fallback: Int = 0) -> Int {
        if case .number(let value) = self[key] { return Int(value) }
        return fallback
    }
    public func flag(_ key: String, default fallback: Bool = false) -> Bool {
        if case .bool(let value) = self[key] { return value }
        return fallback
    }
    public func missing(_ key: String) -> Bool { self[key].isNull }
}

public enum UsageText {
    public enum CursorLane: Sendable { case own, thirdParty }
    private static let thirdPartyMarks = [
        "grok", "claude", "gemini", "gpt", "openai", "sonnet", "haiku", "opus",
        "kimi", "qwen", "deepseek", "llama", "mistral", "fable", "devin",
    ]

    public static func label(_ item: SyncItem) -> String {
        guard let value = item.value.number("value"), value.isFinite, value >= 0 else { return "未知" }
        let window = item.value.text("window")
        if window.hasPrefix("money:") {
            return (window.hasSuffix(":usd") ? "$" : "¥") + String(format: "%.2f", locale: Locale(identifier: "en_US_POSIX"), value)
        }
        if item.value.text("metric") == "token_count" { return tokenLabel(value) }
        let text = value.truncatingRemainder(dividingBy: 1) == 0
            ? String(Int(value))
            : String(format: "%.1f", value)
        return "已用 \(text)%"
    }

    private static func tokenLabel(_ value: Double) -> String {
        let n = value.rounded()
        if n >= 10_000 {
            let wan = n / 10_000
            let text = wan >= 100 ? String(Int(wan.rounded())) : String(format: "%.1f", wan).replacingOccurrences(of: ".0", with: "")
            return "\(text) 万 token"
        }
        return "\(Int(n)) token"
    }

    public static func windowRank(_ item: SyncItem) -> Int {
        let window = item.value.text("window")
        if window == "token:24h" || window == "primary" { return 0 }
        if window == "token:7d" || window == "secondary" { return 1 }
        if window == "tertiary" { return 2 }
        if window.hasPrefix("extra:") { return 10 }
        return 5
    }

    public static func isScopedExtra(_ item: SyncItem) -> Bool {
        let window = item.value.text("window")
        guard window.hasPrefix("extra:") else { return false }
        let hay = "\(window) \(item.value.text("title"))".lowercased()
        return ["fable", "scoped", "spark", "reserve", "bot"].contains { hay.contains($0) }
    }

    public static func featured(provider: String, windows: [SyncItem]) -> [UsageRow] {
        guard !windows.isEmpty else { return [] }
        if provider.lowercased() == "cursor" {
            let own = windows.filter { cursorLane($0) != .thirdParty }
            let pick = own.first { $0.value.text("window") == "primary" }
                ?? own.max { lhs, rhs in (lhs.value.number("value") ?? -.infinity) < (rhs.value.number("value") ?? -.infinity) }
            return pick.map { [UsageRow(label: "自有", item: $0)] } ?? []
        }
        return windows
            .filter { !isScopedExtra($0) }
            .sorted {
                let rank = windowRank($0) - windowRank($1)
                if rank != 0 { return rank < 0 }
                return ($0.value.number("value") ?? -1) > ($1.value.number("value") ?? -1)
            }
            .prefix(2)
            .sorted {
                let left = $0.value.missing("window_minutes") ? Int.max : $0.value.int("window_minutes")
                let right = $1.value.missing("window_minutes") ? Int.max : $1.value.int("window_minutes")
                return left < right
            }
            .map { UsageRow(label: windowName($0), item: $0) }
    }

    public static func cursorLane(_ item: SyncItem) -> CursorLane? {
        guard item.value.text("provider").lowercased() == "cursor" else { return nil }
        let window = item.value.text("window")
        let hay = "\(window) \(item.value.text("title"))".lowercased()
        if window.hasPrefix("extra:") || thirdPartyMarks.contains(where: { hay.contains($0) }) { return .thirdParty }
        return .own
    }

    public static func windowName(_ item: SyncItem) -> String {
        let window = item.value.text("window")
        if window.hasPrefix("money:balance:") { return "余额" }
        if window.hasPrefix("money:today:") { return "今日费用" }
        if window == "token:24h" { return "24 小时" }
        if window == "token:7d" { return "7 天" }
        let title = item.value.text("title").trimmingCharacters(in: .whitespacesAndNewlines)
        if !title.isEmpty { return title }
        let duration = minutesLabel(item)
        let provider = item.value.text("provider").lowercased()
        if provider == "antigravity" {
            if window.hasPrefix("extra:") {
                return duration == "窗口未知" ? humanizeExtra(window) : "Claude/GPT · \(duration)"
            }
            if window == "primary" || window == "secondary" {
                return duration == "窗口未知" ? "Gemini" : "Gemini · \(duration)"
            }
        }
        if provider == "cursor" {
            if window.hasPrefix("extra:") { return humanizeExtra(window) }
            let slot: String? = switch window {
            case "primary": "主要"
            case "secondary": "第二"
            case "tertiary": "第三"
            default: nil
            }
            if let slot { return duration == "窗口未知" ? slot : "\(slot) · \(duration)" }
            return duration
        }
        if window.hasPrefix("extra:") { return humanizeExtra(window) }
        return duration == "窗口未知" ? "额度" : duration
    }

    public static func durationLabel(_ item: SyncItem) -> String {
        let duration = minutesLabel(item)
        return duration == "窗口未知" ? "额度" : duration
    }

    private static func minutesLabel(_ item: SyncItem) -> String {
        guard !item.value.missing("window_minutes") else { return "窗口未知" }
        let minutes = item.value.int("window_minutes")
        guard minutes > 0 else { return "窗口未知" }
        if minutes == 1440 { return "今日" }
        if minutes % 1440 == 0 { return "\(minutes / 1440) 天" }
        if minutes < 1440 && minutes % 60 == 0 { return "\(minutes / 60) 小时" }
        return "\(minutes) 分钟"
    }

    private static func humanizeExtra(_ window: String) -> String {
        let id = window.replacingOccurrences(of: "extra:", with: "", options: [.anchored])
        if id.lowercased() == "mcp" { return "MCP" }
        if id == "antigravity-3p-5h" { return "Claude/GPT · 5 小时" }
        if id == "antigravity-3p-weekly" { return "Claude/GPT · 7 天" }
        let trimmed = id.replacingOccurrences(of: "^(antigravity|cursor|codex|claude|kimi|devin|grok)-", with: "", options: .regularExpression)
        let words = trimmed.split(separator: "-").filter { !$0.isEmpty }
        if words.isEmpty { return id.isEmpty ? "窗口未知" : id }
        return words.map { part in
            part.prefix(1).uppercased() + part.dropFirst()
        }.joined(separator: " ")
    }

    public static func resetCountdown(_ item: SyncItem, now: Date = Date()) -> String {
        guard let stamp = item.value.text("resets_at").nilIfEmpty, let reset = parsedDate(stamp) else { return "" }
        let diff = reset.timeIntervalSince(now)
        if diff <= 0 { return "已到期，等待重置" }
        let totalHours = Int(diff) / 3600
        let minutes = (Int(diff) % 3600) / 60
        if totalHours >= 24 {
            let days = totalHours / 24
            let hours = totalHours % 24
            return hours > 0 ? "\(days) 天 \(hours) 时后重置" : "\(days) 天后重置"
        }
        if totalHours > 0 { return "\(totalHours) 时 \(minutes) 分后重置" }
        return "\(max(minutes, 1)) 分后重置"
    }

    public static func stale(_ item: SyncItem, now: Date = Date()) -> Bool {
        UsageFormatting.stale(item, now: now)
    }

    public static func percent(_ item: SyncItem) -> Double? {
        guard item.value.text("metric") != "token_count", let value = item.value.number("value"), value.isFinite else { return nil }
        return value
    }
}

public struct UsageRow: Sendable, Equatable {
    public let label: String
    public let item: SyncItem
    public init(label: String, item: SyncItem) { self.label = label; self.item = item }
}

public enum UsageBoard {
    public struct Card: Sendable, Equatable, Identifiable {
        public let id: String
        public let name: String
        public let rows: [UsageRow]
        public let account: String
        public init(id: String, name: String, rows: [UsageRow], account: String = "") {
            self.id = id; self.name = name; self.rows = rows; self.account = account
        }
    }

    private static let priority = [
        "claude", "codex", "antigravity", "cursor", "grok", "kimi", "glm", "zai", "devin", "grok-bot",
        "dsh", "opencode", "codebuddy", "qwen", "qoder", "workbuddy",
    ]
    private static let subscriptionProviders: Set<String> = [
        "antigravity", "kimi", "glm", "zai", "claude", "codex", "cursor", "grok", "devin",
    ]

    public static func displayName(_ provider: String) -> String {
        switch provider.lowercased() {
        case "antigravity": return "Antigravity"
        case "grok": return "Grok Build"
        case "grok-bot": return "Grok Bot"
        case "glm", "zai": return "GLM"
        case "dsh": return "DeepSeek Harness"
        case "deepseek": return "DeepSeek"
        case "codebuddy": return "CodeBuddy"
        case "workbuddy": return "WorkBuddy"
        case "opencode": return "OpenCode"
        case "windsurf": return "Windsurf"
        case "perplexity": return "Perplexity"
        case "qwen": return "Qwen"
        case "qoder": return "Qoder"
        default:
            guard let first = provider.first else { return provider }
            return String(first).uppercased() + provider.dropFirst()
        }
    }

    private static func opaqueAccount(_ value: String) -> Bool {
        let parts = value.split(separator: "@", maxSplits: 1, omittingEmptySubsequences: false)
        let local = String(parts.first ?? "")
        let domain = parts.count > 1 ? String(parts[1]).lowercased() : ""
        if domain == "privaterelay.appleid.com" || domain.hasPrefix("privaterelay.appleid.com") || domain.hasSuffix(".privaterelay.appleid.com") {
            return true
        }
        if local.range(of: "^[0-9a-fA-F]{32,}$", options: .regularExpression) != nil { return true }
        if local.range(of: "^user_[0-9A-Za-z_-]{6,}$", options: [.regularExpression, .caseInsensitive]) != nil { return true }
        return local.range(of: "^[0-9][a-zA-Z0-9]{7,}$", options: .regularExpression) != nil
    }

    public static func accountLabel(_ item: SyncItem) -> String {
        let labeled = item.value.text("account_label").trimmingCharacters(in: .whitespacesAndNewlines)
        if !labeled.isEmpty && !opaqueAccount(labeled) { return labeled }
        let raw = item.value.text("account").trimmingCharacters(in: .whitespacesAndNewlines)
        if raw.isEmpty || raw.lowercased() == "default" || opaqueAccount(raw) { return "" }
        let cut = raw.split(separator: "@", maxSplits: 1).first.map(String.init) ?? raw
        let provider = item.value.text("provider")
        if opaqueAccount(cut) || cut.lowercased() == provider.lowercased() || cut.lowercased() == displayName(provider).lowercased() { return "" }
        return cut
    }

    public static func rowSizes(_ count: Int) -> [Int] {
        guard count > 0 else { return [] }
        var sizes = [0, 0, 0]
        var left = count
        for index in 0...2 {
            let take = min(2, left)
            sizes[index] = take
            left -= take
        }
        for row in [2, 1, 0] {
            while left > 0 && (1...3).contains(sizes[row]) {
                sizes[row] += 1
                left -= 1
            }
        }
        var packed = sizes.filter { $0 > 0 }
        while left > 0 {
            let take = min(4, left)
            packed.append(take)
            left -= take
        }
        return packed
    }

    public static func cards(_ items: [SyncItem]) -> [Card] {
        var out: [Card] = []
        let groups = Dictionary(grouping: items) { boardId($0.value.text("provider", default: "订阅")) }
        for (provider, windows) in groups {
            let byAccount = Dictionary(grouping: windows) { $0.value.text("account") }
            for accountWindows in byAccount.values {
                let account = accountLabel(accountWindows[0])
                let percents = accountWindows.filter { $0.value.text("metric") != "token_count" }
                let money = accountWindows.filter { $0.value.text("window").hasPrefix("money:") }
                if !money.isEmpty {
                    out.append(Card(id: "\(provider):money", name: displayName(provider), rows: money.sorted { $0.value.text("window") < $1.value.text("window") }.map { UsageRow(label: UsageText.windowName($0), item: $0) }, account: account))
                }
                let tokens = accountWindows.filter {
                    $0.value.text("metric") == "token_count" && !$0.value.text("window").hasPrefix("money:") && !subscriptionProviders.contains(provider)
                }
                let percentAccount = percents.first.map(accountLabel) ?? account
                if provider == "antigravity" {
                    let gemini = percents.filter { !$0.value.text("window").hasPrefix("extra:") }
                        .sorted { $0.value.int("window_minutes", default: Int.max) < $1.value.int("window_minutes", default: Int.max) }
                    let thirdParty = percents.filter { $0.value.text("window").hasPrefix("extra:") }
                        .sorted { $0.value.int("window_minutes", default: Int.max) < $1.value.int("window_minutes", default: Int.max) }
                    if !gemini.isEmpty {
                        let title = thirdParty.isEmpty ? displayName("antigravity") : "Antigravity · Gemini"
                        out.append(Card(id: "antigravity", name: title, rows: gemini.map { UsageRow(label: UsageText.durationLabel($0), item: $0) }, account: percentAccount))
                    }
                    if !thirdParty.isEmpty {
                        out.append(Card(id: "antigravity:3p", name: "Antigravity · Claude/GPT", rows: thirdParty.map { UsageRow(label: UsageText.durationLabel($0), item: $0) }, account: percentAccount))
                    }
                } else if provider == "cursor" {
                    let featuredRows = UsageText.featured(provider: provider, windows: percents)
                    if !featuredRows.isEmpty {
                        out.append(Card(id: "cursor", name: displayName("cursor"), rows: featuredRows, account: percentAccount))
                    }
                    let extras = Dictionary(grouping: percents.filter { UsageText.cursorLane($0) == .thirdParty }) {
                        $0.value.text("window")
                    }
                    for (window, extraRows) in extras {
                        let name = UsageText.windowName(extraRows[0])
                        let id = name.lowercased() == "grok bot" ? "grok-bot" : "cursor:\(window)"
                        out.append(Card(
                            id: id,
                            name: name,
                            rows: extraRows.prefix(2).map { UsageRow(label: UsageText.durationLabel($0), item: $0) },
                            account: percentAccount
                        ))
                    }
                } else {
                    let featuredRows = UsageText.featured(provider: provider, windows: percents)
                    if !featuredRows.isEmpty {
                        out.append(Card(id: provider, name: displayName(provider), rows: featuredRows, account: percentAccount))
                    }
                }
                if !tokens.isEmpty {
                    let rows = tokens
                        .sorted {
                            let rank = UsageText.windowRank($0) - UsageText.windowRank($1)
                            if rank != 0 { return rank < 0 }
                            return $0.value.int("window_minutes", default: Int.max) < $1.value.int("window_minutes", default: Int.max)
                        }
                        .map { UsageRow(label: UsageText.windowName($0), item: $0) }
                    let inner = accountLabel(tokens[0])
                    let tokenAccount: String = {
                        if !percents.isEmpty && !inner.isEmpty && inner != "本机 token" { return "本机 token · \(inner)" }
                        if !percents.isEmpty { return "本机 token" }
                        return inner
                    }()
                    out.append(Card(id: "\(provider):tokens", name: displayName(provider), rows: rows, account: tokenAccount))
                }
            }
        }
        return out.sorted {
            if rank($0.id) != rank($1.id) { return rank($0.id) < rank($1.id) }
            if $0.account.lowercased() != $1.account.lowercased() { return $0.account.lowercased() < $1.account.lowercased() }
            if subRank($0.id) != subRank($1.id) { return subRank($0.id) < subRank($1.id) }
            return $0.name.lowercased() < $1.name.lowercased()
        }
    }

    public static func pack(_ cards: [Card]) -> [[Card]] {
        let sizes = rowSizes(cards.count)
        var offset = 0
        return sizes.map { size in
            let row = Array(cards[offset ..< offset + size])
            offset += size
            return row
        }
    }

    private static func boardId(_ provider: String) -> String {
        switch provider.lowercased() {
        case "glm", "zai": return "zai"
        default: return provider.lowercased()
        }
    }

    private static func rank(_ id: String) -> Int {
        let key = id.lowercased().split(separator: ":", maxSplits: 1).first.map(String.init) ?? id.lowercased()
        return priority.firstIndex(of: key) ?? 100
    }

    private static func subRank(_ id: String) -> Int {
        if !id.contains(":") { return 0 }
        if id.hasSuffix(":3p") { return 1 }
        if id.hasSuffix(":money") { return 2 }
        if id.hasSuffix(":tokens") { return 3 }
        return 1
    }
}

private extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}
