import Foundation
public enum EndpointError: Error { case invalid }
public struct DeviceEndpoint: Sendable {
    public let base: URL
    public init(_ text: String, allowLoopback: Bool = false) throws {
        guard let u = URLComponents(string: text), let host = u.host,
              u.user == nil, u.password == nil, u.query == nil, u.fragment == nil,
              u.path.isEmpty || u.path == "/",
              u.scheme == "https" || (allowLoopback && u.scheme == "http" && ["localhost", "127.0.0.1", "::1"].contains(host)),
              let url = u.url else { throw EndpointError.invalid }
        base = url
    }
    public func url(path: String, query: [URLQueryItem] = []) -> URL {
        var c = URLComponents(url: base, resolvingAgainstBaseURL: false)!
        c.path = path; c.queryItems = query.isEmpty ? nil : query
        return c.url!
    }
    public var socket: URL {
        var c = URLComponents(url: base, resolvingAgainstBaseURL: false)!
        c.scheme = c.scheme == "https" ? "wss" : "ws"; c.path = "/ws"
        return c.url!
    }
}
public enum UsageFormatting {
    public static func label(_ item: SyncItem, now: Date = Date()) -> String {
        guard let value = item.value["value"].number, value.isFinite, value >= 0 else { return "未知" }
        let metric = item.value["metric"].string ?? "used_percent"
        let text = String(value).hasSuffix(".0") ? String(value).dropLast(2).description : String(value)
        switch metric {
        case "used_percent": return "已用 \(value.formatted(.number.precision(.fractionLength(0...1))))%"
        case "used_tokens":
            guard value.rounded() == value, value <= 9_007_199_254_740_991 else { return "未知" }
            return "已用 \(text) tokens"
        case "spent_amount", "balance_amount":
            guard let currency = item.value["currency"].string,
                  currency.range(of: "^[A-Z]{3}$", options: .regularExpression) != nil else { return "未知" }
            return "\(metric == "spent_amount" ? "已花费" : "余额") \(currency) \(text)"
        default: return "未知"
        }
    }
    public static func stale(_ item: SyncItem, now: Date = Date()) -> Bool {
        guard let stamp = item.value["observed_at"].string.flatMap(parsedDate) else { return true }
        return item.value["stale"].bool == true || now < stamp || now.timeIntervalSince(stamp) > 300
    }
}
