import AppIntents
import OctoCore

struct DismissIntent: AppIntent {
    static var title: LocalizedStringResource { "忽略事项" }
    static var description: IntentDescription { IntentDescription("忽略 Anyvia 最近列表中的一条") }
    static var openAppWhenRun: Bool { false }
    nonisolated(unsafe) static var authenticationPolicy = IntentAuthenticationPolicy.requiresAuthentication

    @Parameter(title: "第几条", requestValueDialog: IntentDialog("第几条？"))
    var ordinal: Int

    static var parameterSummary: some ParameterSummary { Summary("忽略第 \(\.$ordinal) 条") }

    @MainActor
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        do {
            AssistantSideEffectAuth.apply(AssistantSettings.allowLockScreenActions)
            let reply = try await AssistantIntentRunner.ask(text: "关闭第\(ordinal)条事项")
            if reply.status == "needs_confirmation" {
                do {
                    try await requestConfirmation(result: .result(dialog: AssistantIntentRunner.dialog(for: reply)))
                    let result = try await AssistantIntentRunner.confirm(reply: reply, option: "confirm")
                    return .result(value: result.text, dialog: AssistantIntentRunner.dialog(full: result.spoken, supporting: result.text))
                } catch {
                    _ = try? await AssistantIntentRunner.confirm(reply: reply, option: "cancel")
                    return .result(value: "已取消", dialog: AssistantIntentRunner.dialog("已取消"))
                }
            }
            return .result(value: reply.text, dialog: AssistantIntentRunner.dialog(for: reply))
        } catch let error as AssistantClientError {
            return .result(value: assistantErrorText(error), dialog: AssistantIntentRunner.dialog(assistantErrorText(error)))
        }
    }
}
