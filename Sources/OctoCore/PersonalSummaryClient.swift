import Foundation

public struct PersonalDeviceSummary: Decodable, Sendable, Equatable {
    public struct Entry: Decodable, Sendable, Equatable { public let caseId: String; public let label: String; public let state: String; public let revision: Int }
    public struct Handoff: Decodable, Sendable, Equatable { public let kind: String; public let credentialsIncluded: Bool }
    public let version: Int
    public let nodeId: String
    public let grantId: String
    public let grantRevision: Int
    public let expiresAt: Double
    public let cases: [Entry]
    public let actions: [String]
    public let disclosure: String
    public let handoff: Handoff
    public func validate(grant: String, now: Date = Date()) throws {
        guard version == 1, !nodeId.isEmpty, nodeId.utf8.count <= 200, grantId == grant, grantRevision > 0,
              expiresAt.isFinite, expiresAt > now.timeIntervalSince1970 * 1000,
              cases.count <= 32, Set(cases.map(\.caseId)).count == cases.count, actions.isEmpty,
              disclosure == "owner_shared_summary", handoff.kind == "trusted_device_required", !handoff.credentialsIncluded,
              cases.allSatisfy({ UUID(uuidString: $0.caseId) != nil && !$0.label.isEmpty && $0.label.utf8.count <= 256 && $0.revision > 0 && ["open","active","waiting","paused","closed","abandoned"].contains($0.state) })
        else { throw PersonalSummaryError.invalid }
    }
}
public enum PersonalSummaryError: Error, Sendable { case unavailable(Int), invalid, oversized }
private final class NoSummaryRedirect: NSObject, URLSessionTaskDelegate, Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) { completionHandler(nil) }
}
/** Paired-device credential only. No persistent response cache, cookies, or redirect. */
public struct PersonalSummaryClient: Sendable {
    public init() {}
    public func fetch(credentials: DeviceCredentials, grantId: String) async throws -> PersonalDeviceSummary {
        guard UUID(uuidString: grantId) != nil else { throw PersonalSummaryError.invalid }
        let data = try await request(credentials: credentials, path: "/v3/device/personal/summary", query: [URLQueryItem(name: "grantId", value: grantId)])
        let value = try JSONDecoder().decode(PersonalDeviceSummary.self, from: data)
        try value.validate(grant: grantId); try Task.checkCancellation(); return value
    }
    public func catalog(credentials: DeviceCredentials) async throws -> [String] {
        let data = try await request(credentials: credentials, path: "/v3/device/personal/catalog", query: [])
        struct Catalog: Decodable { struct Grant: Decodable { let grantId: String; let expiresAt: Double }; let version: Int; let grants: [Grant] }
        let result = try JSONDecoder().decode(Catalog.self, from: data)
        guard result.version == 1, result.grants.count <= 32, Set(result.grants.map(\.grantId)).count == result.grants.count,
              result.grants.allSatisfy({ UUID(uuidString: $0.grantId) != nil && $0.expiresAt > Date().timeIntervalSince1970 * 1000 }) else { throw PersonalSummaryError.invalid }
        return result.grants.map(\.grantId)
    }
    private func request(credentials: DeviceCredentials, path: String, query: [URLQueryItem]) async throws -> Data {
        let endpoint = try DeviceEndpoint(credentials.endpoint)
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil; configuration.httpCookieStorage = nil; configuration.httpShouldSetCookies = false
        configuration.timeoutIntervalForRequest = 15; configuration.timeoutIntervalForResource = 20
        let session = URLSession(configuration: configuration, delegate: NoSummaryRedirect(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        var request = URLRequest(url: endpoint.url(path: path, query: query))
        request.setValue("Bearer \(credentials.token)", forHTTPHeaderField: "Authorization")
        request.setValue(credentials.deviceID, forHTTPHeaderField: "x-octo-device-id")
        request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
        let (bytes, response) = try await session.bytes(for: request)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else { throw PersonalSummaryError.unavailable((response as? HTTPURLResponse)?.statusCode ?? 0) }
        guard http.expectedContentLength <= 65536 else { throw PersonalSummaryError.oversized }
        var data = Data()
        for try await byte in bytes { try Task.checkCancellation(); guard data.count < 65536 else { throw PersonalSummaryError.oversized }; data.append(byte) }
        return data
    }

}
