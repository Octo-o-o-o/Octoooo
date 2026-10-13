import AppIntents
import OctoCore
import SwiftUI

#if os(iOS)
enum AssistantSideEffectAuth {
    static let bootstrap: Void = apply(AssistantSettings.allowLockScreenActions)
    static func apply(_ allowed: Bool) {
        MarkReadIntent.authenticationPolicy = allowed ? .alwaysAllowed : .requiresAuthentication
        DismissIntent.authenticationPolicy = allowed ? .alwaysAllowed : .requiresAuthentication
    }
}
#endif

enum AssistantChannel {
    static var current: String {
        #if os(watchOS)
        "watch-siri"
        #else
        "siri"
        #endif
    }
}

struct AssistantSnippetView: View {
    let items: [AssistantItem]
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(items.prefix(5), id: \.ref) { item in
                Text("\(item.ref). \(item.title)").font(.footnote)
            }
        }
    }
}

enum AssistantIntentRunner {
    static func ask(text: String, channel: String = AssistantChannel.current) async throws -> AssistantReply {
        guard let credentials = CredentialVault.load() else { throw AssistantClientError.unpaired }
        let conversationID = ConversationContext.conversationID()
        let reply = try await AssistantClient().turn(
            credentials: credentials, conversationID: conversationID, turnID: UUID().uuidString.lowercased(), text: text, channel: channel
        )
        ConversationContext.remember(conversationID: reply.conversation_id, items: reply.items ?? [])
        if reply.status == "failed" {
            throw AssistantClientError.failed(code: reply.error?.code ?? "failed", message: reply.error?.message ?? reply.text)
        }
        return reply
    }

    static func confirm(reply: AssistantReply, option: String, channel: String = AssistantChannel.current) async throws -> AssistantActionResult {
        guard let credentials = CredentialVault.load() else { throw AssistantClientError.unpaired }
        guard let confirmation = reply.confirmation else {
            throw AssistantClientError.failed(code: "confirmation_missing", message: "这个确认已失效")
        }
        return try await AssistantClient().confirm(
            credentials: credentials, conversationID: reply.conversation_id, turnID: reply.turn_id,
            confirmationID: confirmation.id, option: option, channel: channel
        )
    }

    static func dialog(_ text: String) -> IntentDialog {
        IntentDialog(LocalizedStringResource(stringLiteral: text))
    }

    static func dialog(full: String, supporting: String) -> IntentDialog {
        IntentDialog(
            full: LocalizedStringResource(stringLiteral: full),
            supporting: LocalizedStringResource(stringLiteral: supporting)
        )
    }

    static func dialog(for reply: AssistantReply) -> IntentDialog {
        dialog(full: reply.spoken, supporting: reply.text)
    }
}

struct OpenAnyviaIntent: AppIntent {
    static var title: LocalizedStringResource { "打开 Anyvia" }
    static var openAppWhenRun: Bool { false }
    static var authenticationPolicy: IntentAuthenticationPolicy { .alwaysAllowed }
    func perform() async throws -> some IntentResult & ProvidesDialog {
        .result(dialog: AssistantIntentRunner.dialog("请打开 Anyvia App 完成配对或查看详情"))
    }
}
