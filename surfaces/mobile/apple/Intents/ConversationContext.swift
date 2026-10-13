import OctoCore

enum ConversationContext {
    static func conversationID() -> String { AssistantSettings.conversationID() }
    static func remember(conversationID: String, items: [AssistantItem]) {
        AssistantSettings.remember(conversationID: conversationID, titles: items.map(\.title))
    }
}
