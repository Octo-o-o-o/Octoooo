import Foundation
import Security

public struct DeviceCredentials: Codable, Sendable {
    public let endpoint: String
    public let deviceID: String
    public let token: String
    public init(endpoint: String, deviceID: String, token: String) {
        self.endpoint = endpoint; self.deviceID = deviceID; self.token = token
    }
}

public enum CredentialVault {
    private static let service = "org.octoooo.r6.device"
    private static let account = "binding"
    private static var accessGroup: String? {
        Bundle.main.object(forInfoDictionaryKey: "OctoKeychainAccessGroup") as? String
    }

    public static func load() -> DeviceCredentials? {
        if let value = copyMatching(includeGroup: true) { return value }
        guard let legacy = copyMatching(includeGroup: false) else { return nil }
        try? save(legacy)
        return legacy
    }

    public static func save(_ value: DeviceCredentials) throws {
        let data = try JSONEncoder().encode(value)
        deleteAll()
        var query = baseQuery(includeGroup: true)
        query[kSecValueData as String] = data
        query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        let status = SecItemAdd(query as CFDictionary, nil)
        guard status == errSecSuccess else { throw NSError(domain: NSOSStatusErrorDomain, code: Int(status)) }
    }

    public static func clear() { deleteAll() }

    private static func copyMatching(includeGroup: Bool) -> DeviceCredentials? {
        var query = baseQuery(includeGroup: includeGroup)
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return try? JSONDecoder().decode(DeviceCredentials.self, from: data)
    }

    private static func deleteAll() {
        SecItemDelete(baseQuery(includeGroup: true) as CFDictionary)
        SecItemDelete(baseQuery(includeGroup: false) as CFDictionary)
    }

    private static func baseQuery(includeGroup: Bool) -> [String: Any] {
        var query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account]
        if includeGroup, let accessGroup, !accessGroup.isEmpty {
            query[kSecAttrAccessGroup as String] = accessGroup
        }
        return query
    }
}
