import Foundation
import Security

public enum AssistantSettings {
    public static let suiteName = "group.org.octoooo.r6"
    public static let lockScreenKey = "siri.allowLockScreenActions"
    public static let conversationKey = "siri.conversation"
    private static let service = "org.octoooo.r6.assistant-settings"
    private static let account = "state"
    private static var accessGroup: String? {
        Bundle.main.object(forInfoDictionaryKey: "OctoKeychainAccessGroup") as? String
    }

    public static var allowLockScreenActions: Bool { load().allowLockScreenActions }
    public static func setAllowLockScreenActions(_ value: Bool) {
        var state = load()
        state.allowLockScreenActions = value
        save(state)
    }

    public static func conversationID(now: Date = Date()) -> String {
        let state = load()
        if let id = state.conversationID, let expires = state.expires, expires > now.timeIntervalSince1970 {
            return id
        }
        let id = UUID().uuidString.lowercased()
        remember(conversationID: id, titles: [], now: now)
        return id
    }

    public static func remember(conversationID: String, titles: [String], now: Date = Date()) {
        var state = load()
        state.conversationID = conversationID
        state.expires = now.addingTimeInterval(10 * 60).timeIntervalSince1970
        state.items = titles
        save(state)
    }

    private struct State: Codable {
        var allowLockScreenActions = false
        var conversationID: String?
        var expires: TimeInterval?
        var items: [String] = []
    }

    private static func load() -> State {
        var query = baseQuery()
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else {
            return State()
        }
        return (try? JSONDecoder().decode(State.self, from: data)) ?? State()
    }

    private static func save(_ state: State) {
        let data = (try? JSONEncoder().encode(state)) ?? Data()
        SecItemDelete(baseQuery() as CFDictionary)
        var query = baseQuery()
        query[kSecValueData as String] = data
        query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(query as CFDictionary, nil)
    }

    private static func baseQuery() -> [String: Any] {
        var query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
        if let accessGroup, !accessGroup.isEmpty {
            query[kSecAttrAccessGroup as String] = accessGroup
        }
        return query
    }
}
