import Foundation
import Security
struct DeviceCredentials: Codable {
    let endpoint: String
    let deviceID: String
    let token: String
}
enum CredentialVault {
    private static var query: [String: Any] { [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "org.octoooo.r6.device", kSecAttrAccount as String: "binding"] }
    static func load() -> DeviceCredentials? {
        var q = query; q[kSecReturnData as String] = true; q[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return nil }
        return try? JSONDecoder().decode(DeviceCredentials.self, from: data)
    }
    static func save(_ value: DeviceCredentials) throws {
        let data = try JSONEncoder().encode(value)
        clear(); var q = query
        q[kSecValueData as String] = data; q[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        let status = SecItemAdd(q as CFDictionary, nil)
        guard status == errSecSuccess else { throw NSError(domain:NSOSStatusErrorDomain, code:Int(status)) }
    }
    static func clear() { SecItemDelete(query as CFDictionary) }
}
