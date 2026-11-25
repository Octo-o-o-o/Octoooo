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
/// A QR code is only an address, never a credential or an approval.
public enum PairingQr {
    public static func endpoint(_ contents: String) throws -> String {
        guard !contents.isEmpty, contents.utf8.count <= 2048,
              contents == contents.trimmingCharacters(in: .whitespacesAndNewlines),
              !contents.contains("@"), !contents.contains("?"), !contents.contains("#"),
              let components = URLComponents(string: contents),
              components.scheme == "https",
              components.user == nil, components.password == nil,
              components.query == nil, components.fragment == nil,
              components.path.isEmpty || components.path == "/",
              let rawHost = components.host else {
            throw EndpointError.invalid
        }
        if let port = components.port, !(1...65535).contains(port) {
            throw EndpointError.invalid
        }
        var host = rawHost.lowercased()
        if host.hasSuffix(".") { host.removeLast() }
        guard !host.isEmpty,
              host != "localhost", host != "::1", host != "[::1]", host != "0.0.0.0",
              !host.hasPrefix("127."),
              let url = components.url else {
            throw EndpointError.invalid
        }
        return url.absoluteString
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
