import AppIntents
import OctoCore

struct ItemDetailIntent: AppIntent {
    static var title: LocalizedStringResource { "查看第几条" }
    static var description: IntentDescription { IntentDescription("查看 Anyvia 最近列表中的一条") }
    static var openAppWhenRun: Bool { false }
    static var authenticationPolicy: IntentAuthenticationPolicy { .alwaysAllowed }

    @Parameter(title: "第几条", requestValueDialog: IntentDialog("第几条？"))
    var ordinal: Int

    static var parameterSummary: some ParameterSummary { Summary("查看第 \(\.$ordinal) 条") }

    @MainActor
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog & ShowsSnippetView {
        do {
            let reply = try await AssistantIntentRunner.ask(text: "第\(ordinal)条详细说说")
            return .result(value: reply.text, dialog: AssistantIntentRunner.dialog(for: reply), view: AssistantSnippetView(items: reply.items ?? []))
        } catch let error as AssistantClientError {
            return .result(value: assistantErrorText(error), dialog: AssistantIntentRunner.dialog(assistantErrorText(error)), view: AssistantSnippetView(items: []))
        }
    }
}
