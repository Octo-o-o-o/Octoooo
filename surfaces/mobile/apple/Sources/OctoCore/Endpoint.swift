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
        guard let value = item.value["value"].number else { return "未知" }
        if item.value["metric"].string == "token_count" {
            let n = value.rounded()
            if n >= 10_000 {
                let wan = n / 10_000
                let text = wan >= 100 ? String(Int(wan.rounded())) : String(format: "%.1f", wan).replacingOccurrences(of: ".0", with: "")
                return "\(text) 万 token"
            }
            return "\(Int(n)) token"
        }
        return "已用 \(value.formatted(.number.precision(.fractionLength(0...1))))%"
    }
    public static func stale(_ item: SyncItem, now: Date = Date()) -> Bool {
        guard let stamp = item.value["observed_at"].string.flatMap(parsedDate) else { return true }
        return item.value["stale"].bool == true || now < stamp || now.timeIntervalSince(stamp) > 300
    }
}
