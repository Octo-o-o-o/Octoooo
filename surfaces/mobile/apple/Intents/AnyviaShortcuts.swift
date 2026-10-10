import AppIntents

struct AnyviaShortcuts: AppShortcutsProvider {
    static var shortcutTileColor: ShortcutTileColor { .navy }
    #if os(iOS)
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: OpenPersonalDraftIntent(),
            phrases: ["用 \(.applicationName) 打开本机草稿"],
            shortTitle: "本机草稿",
            systemImageName: "square.and.pencil"
        )
        AppShortcut(
            intent: AskAnyviaIntent(),
            phrases: ["问 \(.applicationName)", "Ask \(.applicationName)"],
            shortTitle: "问 Anyvia",
            systemImageName: "waveform"
        )
        AppShortcut(
            intent: BriefingIntent(),
            phrases: ["\(.applicationName) 播报", "用 \(.applicationName) 查看待处理"],
            shortTitle: "播报",
            systemImageName: "list.bullet"
        )
        AppShortcut(
            intent: BriefingIntent(topic: .usage),
            phrases: ["用 \(.applicationName) 查看用量", "\(.applicationName) 用量"],
            shortTitle: "用量",
            systemImageName: "chart.bar"
        )
        AppShortcut(
            intent: ItemDetailIntent(),
            phrases: ["用 \(.applicationName) 查看详情"],
            shortTitle: "第几条",
            systemImageName: "text.alignleft"
        )
        AppShortcut(
            intent: MarkReadIntent(),
            phrases: ["让 \(.applicationName) 标记已读"],
            shortTitle: "标为已读",
            systemImageName: "checkmark"
        )
    }
    #else
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: AskAnyviaIntent(),
            phrases: ["问 \(.applicationName)", "Ask \(.applicationName)"],
            shortTitle: "问 Anyvia",
            systemImageName: "waveform"
        )
        AppShortcut(
            intent: BriefingIntent(),
            phrases: ["\(.applicationName) 播报", "用 \(.applicationName) 查看待处理"],
            shortTitle: "播报",
            systemImageName: "list.bullet"
        )
        AppShortcut(
            intent: BriefingIntent(topic: .usage),
            phrases: ["用 \(.applicationName) 查看用量", "\(.applicationName) 用量"],
            shortTitle: "用量",
            systemImageName: "chart.bar"
        )
        AppShortcut(
            intent: ItemDetailIntent(),
            phrases: ["用 \(.applicationName) 查看详情"],
            shortTitle: "第几条",
            systemImageName: "text.alignleft"
        )
    }
    #endif
}
