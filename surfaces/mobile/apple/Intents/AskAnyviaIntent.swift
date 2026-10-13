import AppIntents
import OctoCore

struct AskAnyviaIntent: AppIntent {
    static var title: LocalizedStringResource { "问 Anyvia" }
    static var description: IntentDescription { IntentDescription("向 Anyvia 提出一个问题") }
    static var openAppWhenRun: Bool { false }
    static var authenticationPolicy: IntentAuthenticationPolicy { .alwaysAllowed }

    @Parameter(title: "问题", requestValueDialog: IntentDialog("你想问 Anyvia 什么？"))
    var query: String

    static var parameterSummary: some ParameterSummary { Summary("问 Anyvia \(\.$query)") }

    @MainActor
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog & ShowsSnippetView {
        do {
            #if os(iOS)
            _ = AssistantSideEffectAuth.bootstrap
            #endif
            let reply = try await AssistantIntentRunner.ask(text: query)
            if reply.status == "needs_confirmation" {
                do {
                    try await requestConfirmation(result: .result(dialog: AssistantIntentRunner.dialog(for: reply)))
                    let result = try await AssistantIntentRunner.confirm(reply: reply, option: "confirm")
                    return .result(value: result.text, dialog: AssistantIntentRunner.dialog(full: result.spoken, supporting: result.text), view: AssistantSnippetView(items: []))
                } catch {
                    _ = try? await AssistantIntentRunner.confirm(reply: reply, option: "cancel")
                    return .result(value: "已取消", dialog: AssistantIntentRunner.dialog("已取消"), view: AssistantSnippetView(items: []))
                }
            }
            return .result(value: reply.text, dialog: AssistantIntentRunner.dialog(for: reply), view: AssistantSnippetView(items: reply.items ?? []))
        } catch let error as AssistantClientError {
            return .result(value: assistantErrorText(error), dialog: AssistantIntentRunner.dialog(assistantErrorText(error)), view: AssistantSnippetView(items: []))
        }
    }
}
