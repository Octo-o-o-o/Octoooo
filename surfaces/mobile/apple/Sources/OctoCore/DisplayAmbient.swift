import Foundation

public enum DisplayTime {
    public static let zone = TimeZone(identifier: "Asia/Shanghai")!

    public static func nowClock(_ now: Date = Date()) -> String {
        format(now, "HH:mm")
    }

    public static func nowDate(_ now: Date = Date()) -> String {
        let local = calendar.dateComponents([.month, .day, .weekday], from: now)
        let weekday = weekdayName(local.weekday)
        return String(format: "%02d-%02d 周%@", local.month ?? 0, local.day ?? 0, weekday)
    }

    public static func nowLockDate(_ now: Date = Date()) -> String {
        let local = calendar.dateComponents([.month, .day], from: now)
        return "\(local.month ?? 0)月\(local.day ?? 0)日"
    }

    public static func nowWeekday(_ now: Date = Date()) -> String {
        "周" + weekdayName(calendar.component(.weekday, from: now))
    }

    public static func hhmm(_ iso: String) -> String {
        guard let date = parsedDate(iso) else { return iso.isEmpty ? "—" : iso }
        return format(date, "HH:mm")
    }

    public static func relative(_ iso: String, now: Date = Date()) -> String {
        guard let then = parsedDate(iso) else { return iso.isEmpty ? "—" : iso }
        let minutes = Int(now.timeIntervalSince(then) / 60)
        if minutes < 1 { return "刚刚" }
        if minutes < 60 { return "\(minutes)分钟前" }
        if minutes < 24 * 60 { return "\(minutes / 60)小时前" }
        if minutes < 7 * 24 * 60 { return "\(minutes / (24 * 60))天前" }
        return hhmm(iso)
    }

    public static func airDate(_ date: String) -> String {
        guard let match = date.wholeMatch(of: /(\d+)月(\d+)日/) else { return date }
        return "\(match.1) 月 \(match.2) 日"
    }

    private static var calendar: Calendar {
        var value = Calendar(identifier: .gregorian)
        value.timeZone = zone
        return value
    }

    private static func weekdayName(_ weekday: Int?) -> String {
        let names = ["日", "一", "二", "三", "四", "五", "六"]
        let index = max(1, min(weekday ?? 1, 7)) - 1
        return names[index]
    }

    private static func format(_ date: Date, _ pattern: String) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = zone
        formatter.dateFormat = pattern
        return formatter.string(from: date)
    }
}

public enum DisplayAmbient {
    public static let idleOptions = [30, 60, 90, 0]
    public static let idleDefault = 60
    public static let photoInterval: TimeInterval = 20
    public static let photoMax = 50
    public static let volumeDefault = 36
    public static let volumeStep = 5
    public static let volumeMax = 100
    public static let filterAll = "*"
    public static let weatherLat = "31.23"
    public static let weatherLon = "121.47"

    public static func idleLabel(_ sec: Int) -> String {
        switch sec {
        case 30: return "30秒"
        case 90: return "90秒"
        case 0: return "常亮"
        default: return "60秒"
        }
    }

    public static func cycleIdle(_ sec: Int) -> Int {
        let index = idleOptions.firstIndex(of: sec) ?? 1
        return idleOptions[(index + 1) % idleOptions.count]
    }

    public static func clampVolume(_ value: Int) -> Int { min(max(value, 0), volumeMax) }

    public static func isLibraryName(_ name: String) -> Bool {
        if name.isEmpty || name.hasPrefix(".") || name.contains("/") || name.count > 80 { return false }
        return name.unicodeScalars.allSatisfy { CharacterSet.alphanumerics.contains($0) || "-_. ".unicodeScalars.contains($0) }
    }

    public static func isPhotoName(_ name: String) -> Bool {
        mediaName(name, [".jpg", ".jpeg", ".png", ".webp"])
    }

    public static func isTrackName(_ name: String) -> Bool {
        mediaName(name, [".wav", ".mp3", ".m4a", ".aac", ".ogg", ".flac"])
    }

    private static func mediaName(_ name: String, _ suffixes: [String]) -> Bool {
        let lower = name.lowercased()
        if name.isEmpty || name.hasPrefix(".") || name.contains("/") || name.count > 160 { return false }
        return suffixes.contains { lower.hasSuffix($0) }
    }

    public static func trackTitle(_ name: String) -> String {
        let cut = (name as NSString).deletingPathExtension
        return cut.isEmpty ? name : cut
    }

    public static func weatherWord(_ code: Int) -> String {
        switch code {
        case 0, 1: return "晴"
        case 2: return "多云"
        case 3: return "阴"
        case 45, 48: return "雾"
        case 51...67, 80...82: return "雨"
        case 71...77, 85, 86: return "雪"
        case 95...99: return "雷"
        default: return "风"
        }
    }

    public static func weatherText(code: Int, temp: Double) -> String {
        guard temp.isFinite else { return "" }
        return "\(weatherWord(code)) \(Int(temp.rounded()))度"
    }

    public static func joinMeta(_ parts: String...) -> String {
        parts.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }.joined(separator: " · ")
    }

    public struct SaverRow: Sendable, Identifiable, Equatable {
        public let id: String
        public let name: String
        public let account: String
        public let window: String
        public let item: SyncItem
        public var title: String { [name, account, window].filter { !$0.isEmpty }.joined(separator: " · ") }
        public init(id: String, name: String, account: String, window: String, item: SyncItem) {
            self.id = id; self.name = name; self.account = account; self.window = window; self.item = item
        }
    }

    public static func windowMinutes(_ item: SyncItem) -> Int {
        item.value.missing("window_minutes") ? -1 : item.value.int("window_minutes", default: -1)
    }

    public static func isSevenDayWindow(_ item: SyncItem) -> Bool {
        if item.value.text("window") == "token:7d" { return true }
        if windowMinutes(item) == 10080 { return true }
        let name = UsageText.windowName(item)
        return name == "7 天" || name.hasSuffix(" · 7 天")
    }

    public static func isShortUsageWindow(_ item: SyncItem) -> Bool {
        let minutes = windowMinutes(item)
        return minutes >= 1 && minutes < 10080
    }

    public static func pickLockUsage(_ card: UsageBoard.Card) -> UsageRow? {
        let weekly = card.rows.filter { isSevenDayWindow($0.item) }
        if let first = weekly.first { return first }
        return card.rows.first { !isShortUsageWindow($0.item) }
    }

    public static func saverRows(_ cards: [UsageBoard.Card], limit: Int = 6) -> [SaverRow] {
        cards.compactMap { card -> SaverRow? in
            guard let row = pickLockUsage(card) else { return nil }
            return SaverRow(id: card.id, name: card.name, account: card.account, window: row.label, item: row.item)
        }.prefix(limit).map { $0 }
    }

    public struct LockTask: Sendable, Identifiable, Equatable {
        public let id: String
        public let source: String
        public let name: String
        public let detail: String
        public let status: String
        public let observedAt: String
        public var statusLabel: String {
            switch status {
            case "completed": return "已完成"
            case "needs_attention": return "待确认"
            default: return "进行中"
            }
        }
    }

    public static func lockTaskTitle(_ raw: String) -> (String, String) {
        let text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let value = text.isEmpty ? "来源任务" : text
        let parts = value.split(separator: "·", maxSplits: 1).map { $0.trimmingCharacters(in: .whitespaces) }
        let name = parts[0].isEmpty ? "来源任务" : parts[0]
        let detail = parts.count > 1 ? parts[1] : ""
        return (name, detail)
    }

    public static func lockTaskRank(_ status: String) -> Int {
        switch status {
        case "needs_attention": return 0
        case "running": return 1
        case "completed": return 2
        default: return 3
        }
    }

    public struct SourceTaskGroup: Sendable, Identifiable, Equatable {
        public let parent: SyncItem
        public let children: [SyncItem]
        public var id: String { parent.id }
        public init(parent: SyncItem, children: [SyncItem]) {
            self.parent = parent
            self.children = children
        }
        public func hasStatus(_ status: String) -> Bool {
            parent.value.text("status") == status || children.contains { $0.value.text("status") == status }
        }
        public var observedAt: String {
            ([parent] + children).map { DisplayAmbient.observedAt(of: $0) }.max() ?? DisplayAmbient.observedAt(of: parent)
        }
        public var familyStatus: String {
            ([parent] + children).min { DisplayAmbient.lockTaskRank($0.value.text("status")) < DisplayAmbient.lockTaskRank($1.value.text("status")) }?.value.text("status")
                ?? parent.value.text("status")
        }
    }

    public static func sourceId(of item: SyncItem) -> String {
        item.value.text("source_id").isEmpty ? item.value.text("source") : item.value.text("source_id")
    }

    public static func sourceNative(of item: SyncItem) -> String { item.value.text("native_id") }

    public static func observedAt(of item: SyncItem) -> String {
        item.value.text("source_observed_at").isEmpty ? item.value.text("received_at") : item.value.text("source_observed_at")
    }

    public static func sourceTaskGroups(_ items: [SyncItem]) -> [SourceTaskGroup] {
        var childIDs = Set<String>()
        var children: [String: [SyncItem]] = [:]
        for item in items {
            let parentNative = item.value.text("parent_native_id")
            if parentNative.isEmpty { continue }
            let source = sourceId(of: item)
            guard let parent = items.first(where: { sourceId(of: $0) == source && sourceNative(of: $0) == parentNative }) else { continue }
            let key = "\(source):\(sourceNative(of: parent))"
            children[key, default: []].append(item)
            childIDs.insert(item.id)
        }
        return items.filter { !childIDs.contains($0.id) }.map { parent in
            let key = "\(sourceId(of: parent)):\(sourceNative(of: parent))"
            return SourceTaskGroup(parent: parent, children: (children[key] ?? []).sorted { observedAt(of: $0) > observedAt(of: $1) })
        }
        .sorted {
            if lockTaskRank($0.familyStatus) != lockTaskRank($1.familyStatus) { return lockTaskRank($0.familyStatus) < lockTaskRank($1.familyStatus) }
            return $0.observedAt > $1.observedAt
        }
    }

    public static func lockTasks(_ items: [SyncItem], limit: Int = 8) -> [LockTask] {
        let wanted: Set<String> = ["running", "needs_attention", "completed"]
        return sourceTaskGroups(items).compactMap { group -> LockTask? in
            let family = [group.parent] + group.children
            guard family.contains(where: { wanted.contains($0.value.text("status")) }) else { return nil }
            let title = lockTaskTitle(group.parent.value.text("title"))
            return LockTask(id: group.parent.id, source: sourceId(of: group.parent), name: title.0, detail: title.1, status: group.familyStatus, observedAt: group.observedAt)
        }
        .sorted {
            if lockTaskRank($0.status) != lockTaskRank($1.status) { return lockTaskRank($0.status) < lockTaskRank($1.status) }
            return $0.observedAt > $1.observedAt
        }
        .prefix(limit)
        .map { $0 }
    }

    public static func sourceLabel(_ status: String?) -> String {
        [
            "running": "运行中",
            "needs_attention": "需要查看",
            "idle": "空闲",
            "completed": "已完成",
            "failed": "来源任务失败",
            "unknown": "未知",
        ][status ?? ""] ?? "未知"
    }
}

public struct LockBattery: Equatable, Sendable {
    public var present: Bool
    public var percent: Int
    public var charging: Bool
    public var known: Bool
    public static let absent = LockBattery(present: false, percent: 0, charging: false, known: false)
    public static let lowThreshold = 20
    public init(present: Bool, percent: Int, charging: Bool, known: Bool? = nil) {
        self.present = present
        self.percent = min(max(percent, 0), 100)
        self.charging = charging
        self.known = known ?? (present && percent >= 0 && percent <= 100)
    }
    public var low: Bool { known && present && !charging && percent <= Self.lowThreshold }
    public var visible: Bool { present && known }
    public var text: String { charging ? "\(percent)% 充电" : "\(percent)%" }
    public var tone: String {
        if charging { return "charging" }
        if low { return "low" }
        return "normal"
    }
}

public func activityClosed(_ item: SyncItem) -> Bool {
    let status = item.value.text("status")
    return status == "read" || status == "dismissed" || !item.value.missing("read_at")
}
