import AppIntents
import OctoCore

enum BriefingTopic: String, AppEnum {
    case inProgress
    case needsAttention
    case unread
    case overview
    case history
    case usage
    static var typeDisplayRepresentation: TypeDisplayRepresentation { TypeDisplayRepresentation(name: "播报内容") }
    static var caseDisplayRepresentations: [BriefingTopic: DisplayRepresentation] {
        [
            .inProgress: "进行中",
            .needsAttention: "待处理",
            .unread: "未读",
            .overview: "概览",
            .history: "历史",
            .usage: "用量",
        ]
    }
    var utterance: String {
        switch self {
        case .inProgress: return "查看进行中的任务"
        case .needsAttention: return "查看需要我处理的任务"
        case .unread: return "查看未读事项"
        case .overview: return "任务情况怎么样"
        case .history: return "最近完成的任务"
        case .usage: return "查看用量"
        }
    }
}

struct BriefingIntent: AppIntent {
    static var title: LocalizedStringResource { "Anyvia 播报" }
    static var description: IntentDescription { IntentDescription("用 Anyvia 播报任务、事项或用量") }
    static var openAppWhenRun: Bool { false }
    static var authenticationPolicy: IntentAuthenticationPolicy { .alwaysAllowed }

    @Parameter(title: "内容")
    var topic: BriefingTopic

    init() { topic = .inProgress }
    init(topic: BriefingTopic) { self.topic = topic }

    static var parameterSummary: some ParameterSummary { Summary("播报 \(\.$topic)") }

    @MainActor
    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog & ShowsSnippetView {
        do {
            let reply = try await AssistantIntentRunner.ask(text: topic.utterance)
            return .result(value: reply.text, dialog: AssistantIntentRunner.dialog(for: reply), view: AssistantSnippetView(items: reply.items ?? []))
        } catch let error as AssistantClientError {
            return .result(value: assistantErrorText(error), dialog: AssistantIntentRunner.dialog(assistantErrorText(error)), view: AssistantSnippetView(items: []))
        }
    }
}
