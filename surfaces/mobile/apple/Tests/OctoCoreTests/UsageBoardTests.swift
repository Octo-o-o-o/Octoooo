import XCTest
@testable import OctoCore

final class UsageBoardTests: XCTestCase {
    private func usage(_ id: String, _ fields: [String: JSONValue]) -> SyncItem {
        SyncItem(kind: "usage", id: id, value: .object(fields))
    }
    private func source(_ id: String, _ fields: [String: JSONValue]) -> SyncItem {
        SyncItem(kind: "source", id: id, value: .object(fields))
    }

    func testMoneyKeepsCurrencyAndDecimals() {
        let item = usage("balance", ["provider": .string("deepseek"), "metric": .string("token_count"), "window": .string("money:balance:cny"), "value": .number(12.34)])
        XCTAssertEqual(UsageText.label(item), "¥12.34")
        XCTAssertEqual(UsageText.windowName(item), "余额")
        let today = usage("today", ["metric": .string("token_count"), "window": .string("money:today:usd"), "value": .number(0.12)])
        XCTAssertEqual(UsageText.label(today), "$0.12")
        XCTAssertEqual(UsageText.windowName(today), "今日费用")
    }

    func testFeaturedWindowsAndBoardPack() {
        let claude = [
            usage("c1", ["provider": .string("claude"), "window": .string("primary"), "window_minutes": .number(300), "value": .number(0)]),
            usage("c2", ["provider": .string("claude"), "window": .string("secondary"), "window_minutes": .number(10080), "value": .number(99)]),
            usage("c3", ["provider": .string("claude"), "window": .string("extra:claude-weekly-scoped-fable"), "title": .string("Fable only"), "window_minutes": .number(10080), "value": .number(91)]),
        ]
        XCTAssertEqual(UsageText.featured(provider: "claude", windows: claude).map(\.label), ["5 小时", "7 天"])
        let cursor = [
            usage("p", ["provider": .string("cursor"), "window": .string("primary"), "window_minutes": .number(43200), "value": .number(76)]),
            usage("s", ["provider": .string("cursor"), "window": .string("secondary"), "window_minutes": .number(43200), "value": .number(75)]),
            usage("t2", ["provider": .string("cursor"), "window": .string("tertiary"), "window_minutes": .number(43200), "value": .number(100)]),
            usage("g2", ["provider": .string("cursor"), "window": .string("extra:cursor-grok-bot"), "title": .string("Grok Bot"), "window_minutes": .number(10080), "value": .number(0)]),
        ]
        XCTAssertEqual(UsageText.featured(provider: "cursor", windows: cursor).map(\.label), ["自有"])
        XCTAssertEqual(UsageText.featured(provider: "cursor", windows: cursor)[0].item.value.number("value"), 76)
        let kimi = [
            usage("k1", ["provider": .string("kimi"), "window": .string("primary"), "window_minutes": .number(10080), "value": .number(0)]),
            usage("k2", ["provider": .string("kimi"), "window": .string("secondary"), "window_minutes": .number(300), "value": .number(0)]),
        ]
        XCTAssertEqual(UsageText.featured(provider: "kimi", windows: kimi).map(\.label), ["5 小时", "7 天"])
        let dest = [
            usage("d1", ["provider": .string("devin"), "window": .string("primary"), "window_minutes": .number(1440), "value": .number(0)]),
            usage("d2", ["provider": .string("devin"), "window": .string("secondary"), "window_minutes": .number(10080), "value": .number(50)]),
        ]
        XCTAssertEqual(UsageText.featured(provider: "devin", windows: dest).map(\.label), ["今日", "7 天"])
        let grokBuild = [usage("gb1", ["provider": .string("grok"), "window": .string("primary"), "value": .number(37)])]
        XCTAssertEqual(UsageText.featured(provider: "grok", windows: grokBuild).map(\.label), ["额度"])
        let codex = [usage("x1", ["provider": .string("codex"), "window": .string("secondary"), "window_minutes": .number(10080), "value": .number(57)])]
        let glm = [
            usage("z1", ["provider": .string("zai"), "window": .string("primary"), "window_minutes": .number(10080), "value": .number(12)]),
            usage("z2", ["provider": .string("glm"), "window": .string("secondary"), "window_minutes": .number(300), "value": .number(8)]),
        ]
        let withoutGlm = UsageBoard.cards(claude + codex + cursor + kimi + dest + grokBuild)
        XCTAssertEqual(withoutGlm.map(\.name), ["Claude", "Codex", "Cursor", "Grok Build", "Kimi", "Devin", "Grok Bot"])
        XCTAssertEqual(UsageBoard.pack(withoutGlm).map(\.count), [2, 2, 3])
        let board = UsageBoard.cards(claude + codex + cursor + kimi + glm + dest + grokBuild)
        XCTAssertEqual(board.map(\.name), ["Claude", "Codex", "Cursor", "Grok Build", "Kimi", "GLM", "Devin", "Grok Bot"])
        XCTAssertEqual(board.filter { $0.name == "GLM" }.map(\.id), ["zai"])
        XCTAssertEqual(board.first { $0.name == "GLM" }?.rows.map(\.label), ["5 小时", "7 天"])
        XCTAssertEqual(UsageBoard.pack(board).map(\.count), [2, 2, 4])
        XCTAssertEqual(UsageBoard.rowSizes(6), [2, 2, 2])
        XCTAssertEqual(UsageBoard.rowSizes(7), [2, 2, 3])
        XCTAssertEqual(UsageBoard.rowSizes(8), [2, 2, 4])
        XCTAssertEqual(UsageBoard.rowSizes(9), [2, 3, 4])
        XCTAssertEqual(UsageBoard.rowSizes(10), [2, 4, 4])
        XCTAssertEqual(UsageBoard.rowSizes(11), [3, 4, 4])
        XCTAssertEqual(UsageBoard.rowSizes(12), [4, 4, 4])
        XCTAssertEqual(UsageBoard.rowSizes(13), [4, 4, 4, 1])
    }

    func testAccountSplitAndSubscriptionTokensHidden() {
        let claudeA = [
            usage("ca1", ["provider": .string("claude"), "account": .string("alice@example.com"), "window": .string("primary"), "window_minutes": .number(300), "value": .number(10)]),
            usage("ca2", ["provider": .string("claude"), "account": .string("alice@example.com"), "window": .string("secondary"), "window_minutes": .number(10080), "value": .number(20)]),
        ]
        let claudeB = [
            usage("cb1", ["provider": .string("claude"), "account": .string("bob@example.com"), "window": .string("primary"), "window_minutes": .number(300), "value": .number(30)]),
        ]
        let split = UsageBoard.cards(claudeA + claudeB)
        XCTAssertEqual(split.map(\.name), ["Claude", "Claude"])
        XCTAssertEqual(split.map(\.account), ["alice", "bob"])
        XCTAssertEqual(UsageBoard.accountLabel(claudeA[0]), "alice")
        XCTAssertEqual(UsageBoard.cards(claudeA).map(\.account), ["alice"])
        XCTAssertEqual(
            UsageBoard.accountLabel(usage("l", ["provider": .string("claude"), "account": .string("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"), "account_label": .string("工作")])),
            "工作"
        )
        XCTAssertEqual(UsageBoard.accountLabel(usage("h", ["provider": .string("claude"), "account": .string("claude")])), "")
        XCTAssertEqual(UsageBoard.accountLabel(usage("pr", ["provider": .string("cursor"), "account": .string("9k3m2p@privaterelay.appleid.com")])), "")
        XCTAssertEqual(UsageBoard.accountLabel(usage("pr2", ["provider": .string("cursor"), "account_label": .string("abc@privaterelay.appleid.com"), "account": .string("abc@privaterelay.appleid.com")])), "")
        XCTAssertEqual(UsageBoard.accountLabel(usage("usr", ["provider": .string("codex"), "account": .string("user_2aBcDeFgHiJkLmN")])), "")
        XCTAssertEqual(UsageBoard.accountLabel(usage("hex32", ["provider": .string("claude"), "account": .string("0123456789abcdef0123456789abcdef")])), "")
        XCTAssertEqual(try? PairingQr.endpoint("https://gateway.example.test:8443/"), "https://gateway.example.test:8443/")
        for invalid in ["http://gateway.example.test", "https://localhost:8787", "https://127.0.0.1:8787", "https://user:secret@gateway.example.test", "https://gateway.example.test/path", "https://gateway.example.test/?token=secret", " https://gateway.example.test"] {
            XCTAssertNil(try? PairingQr.endpoint(invalid), invalid)
        }
        let kimiMix = [
            usage("kp", ["provider": .string("kimi"), "account": .string("kimi"), "window": .string("primary"), "window_minutes": .number(300), "value": .number(6), "metric": .string("used_percent")]),
            usage("ks", ["provider": .string("kimi"), "account": .string("kimi"), "window": .string("secondary"), "window_minutes": .number(10080), "value": .number(15), "metric": .string("used_percent")]),
            usage("kt1", ["provider": .string("kimi"), "account": .string("kimi"), "account_label": .string("Kimi"), "window": .string("token:24h"), "window_minutes": .number(1440), "value": .number(2000), "metric": .string("token_count")]),
            usage("kt7", ["provider": .string("kimi"), "account": .string("kimi"), "account_label": .string("Kimi"), "window": .string("token:7d"), "window_minutes": .number(10080), "value": .number(4000), "metric": .string("token_count")]),
        ]
        let mixed = UsageBoard.cards(kimiMix)
        XCTAssertEqual(mixed.map(\.name), ["Kimi"])
        XCTAssertEqual(mixed.map(\.id), ["kimi"])
        XCTAssertEqual(mixed.map(\.account), [""])
        XCTAssertEqual(mixed[0].rows.map(\.label), ["5 小时", "7 天"])
        let open = [
            usage("oa", ["provider": .string("opencode"), "account": .string("anthropic"), "account_label": .string("Anthropic"), "window": .string("token:24h"), "window_minutes": .number(1440), "value": .number(17), "metric": .string("token_count")]),
            usage("od", ["provider": .string("opencode"), "account": .string("deepseek"), "account_label": .string("DeepSeek"), "window": .string("token:24h"), "window_minutes": .number(1440), "value": .number(36), "metric": .string("token_count")]),
        ]
        XCTAssertEqual(UsageBoard.cards(open).map(\.name), ["OpenCode", "OpenCode"])
        XCTAssertEqual(UsageBoard.cards(open).map(\.account), ["Anthropic", "DeepSeek"])
    }

    func testSaverRowsPreferWeeklyAndLockTasks() {
        let claude = UsageBoard.cards([
            usage("c1", ["provider": .string("claude"), "account": .string("alice@example.com"), "window": .string("primary"), "window_minutes": .number(300), "value": .number(42)]),
            usage("c2", ["provider": .string("claude"), "account": .string("alice@example.com"), "window": .string("secondary"), "window_minutes": .number(10080), "value": .number(10)]),
        ])
        let rows = DisplayAmbient.saverRows(claude)
        XCTAssertEqual(rows.count, 1)
        XCTAssertEqual(rows[0].name, "Claude")
        XCTAssertEqual(rows[0].account, "alice")
        XCTAssertEqual(rows[0].window, "7 天")
        XCTAssertEqual(rows[0].title, "Claude · alice · 7 天")
        XCTAssertEqual(rows[0].item.value.number("value"), 10)
        let onlyHour = UsageBoard.cards([
            usage("h1", ["provider": .string("kimi"), "window": .string("primary"), "window_minutes": .number(300), "value": .number(8)]),
        ])
        XCTAssertTrue(DisplayAmbient.saverRows(onlyHour).isEmpty)
        XCTAssertTrue(DisplayAmbient.isSevenDayWindow(usage("w", ["window": .string("token:7d")])))
        XCTAssertTrue(DisplayAmbient.isShortUsageWindow(usage("s", ["window_minutes": .number(1440)])))
        let done = source("t1", ["source_id": .string("claude"), "title": .string("写方案 · Octoooo"), "status": .string("completed"), "source_observed_at": .string("2026-09-21T06:00:00Z")])
        let run = source("t2", ["source_id": .string("codex"), "title": .string("修锁屏"), "status": .string("running"), "source_observed_at": .string("2026-09-21T05:00:00Z")])
        let idle = source("t3", ["source_id": .string("kimi"), "title": .string("闲置"), "status": .string("idle"), "source_observed_at": .string("2026-09-21T07:00:00Z")])
        let tasks = DisplayAmbient.lockTasks([done, run, idle])
        XCTAssertEqual(tasks.count, 2)
        XCTAssertEqual(tasks[0].name, "修锁屏")
        XCTAssertEqual(tasks[0].statusLabel, "进行中")
        XCTAssertEqual(tasks[1].name, "写方案")
        XCTAssertEqual(tasks[1].detail, "Octoooo")
        XCTAssertEqual(tasks[1].statusLabel, "已完成")
        XCTAssertEqual(DisplayAmbient.lockTaskTitle("  ").0, "来源任务")
        XCTAssertEqual(DisplayAmbient.lockTaskTitle("任务名 · 仓库").0, "任务名")
        XCTAssertEqual(DisplayAmbient.lockTaskTitle("任务名 · 仓库").1, "仓库")
        let parent = source("p1", [
            "source_id": .string("cursor"),
            "native_id": .string("cursor-parent"),
            "title": .string("父任务 · Octoooo"),
            "status": .string("completed"),
            "source_observed_at": .string("2026-09-21T01:00:00Z"),
        ])
        let child = source("c1", [
            "source_id": .string("cursor"),
            "native_id": .string("cursor-child"),
            "parent_native_id": .string("cursor-parent"),
            "title": .string("子任务 · Octoooo"),
            "status": .string("running"),
            "source_observed_at": .string("2026-09-21T03:10:00Z"),
        ])
        let nested = DisplayAmbient.lockTasks([parent, child])
        XCTAssertEqual(nested.count, 1)
        XCTAssertEqual(nested[0].id, "p1")
        XCTAssertEqual(nested[0].name, "父任务")
        XCTAssertEqual(nested[0].statusLabel, "进行中")
        XCTAssertEqual(nested[0].observedAt, "2026-09-21T03:10:00Z")
    }

    func testIdleWeatherLibraryAndShanghaiClock() {
        XCTAssertEqual(DisplayAmbient.idleLabel(DisplayAmbient.idleDefault), "60秒")
        XCTAssertEqual(DisplayAmbient.idleLabel(0), "常亮")
        XCTAssertEqual(DisplayAmbient.cycleIdle(60), 90)
        XCTAssertEqual(DisplayAmbient.cycleIdle(90), 0)
        XCTAssertEqual(DisplayAmbient.cycleIdle(0), 30)
        XCTAssertEqual(DisplayAmbient.cycleIdle(30), 60)
        XCTAssertEqual(DisplayAmbient.cycleIdle(17), 90)
        XCTAssertEqual(DisplayAmbient.clampVolume(-4), 0)
        XCTAssertEqual(DisplayAmbient.clampVolume(140), 100)
        XCTAssertTrue(DisplayAmbient.isPhotoName("desk.jpg"))
        XCTAssertTrue(DisplayAmbient.isTrackName("moonlight.mp3"))
        XCTAssertFalse(DisplayAmbient.isPhotoName(".hidden.jpg"))
        XCTAssertFalse(DisplayAmbient.isTrackName("readme.txt"))
        XCTAssertEqual(DisplayAmbient.trackTitle("blue-hour.wav"), "blue-hour")
        XCTAssertEqual(DisplayAmbient.weatherText(code: 0, temp: 21.6), "晴 22度")
        XCTAssertEqual(DisplayAmbient.weatherText(code: 61, temp: 7.6), "雨 8度")
        XCTAssertEqual(DisplayAmbient.weatherText(code: 71, temp: -0.4), "雪 0度")
        XCTAssertEqual(DisplayAmbient.weatherText(code: 1, temp: .nan), "")
        XCTAssertEqual(DisplayAmbient.joinMeta("周一", "晴 22度", ""), "周一 · 晴 22度")
        let charging = LockBattery(present: true, percent: 83, charging: true)
        XCTAssertEqual(charging.text, "83% 充电")
        XCTAssertEqual(charging.tone, "charging")
        XCTAssertTrue(charging.visible)
        let low = LockBattery(present: true, percent: 12, charging: false)
        XCTAssertEqual(low.text, "12%")
        XCTAssertEqual(low.tone, "low")
        XCTAssertTrue(low.low)
        let hidden = LockBattery.absent
        XCTAssertFalse(hidden.visible)
        XCTAssertEqual(LockBattery(present: true, percent: 64, charging: false).tone, "normal")
        let noon = parsedDate("2026-09-20T16:10:00Z")!
        XCTAssertEqual(DisplayTime.nowDate(noon), "09-21 周一")
        XCTAssertEqual(DisplayTime.nowLockDate(noon), "9月21日")
        XCTAssertEqual(DisplayTime.nowWeekday(noon), "周一")
        XCTAssertEqual(DisplayTime.nowClock(noon), "00:10")
        let sunday = parsedDate("2026-09-20T00:00:00Z")!
        XCTAssertEqual(DisplayTime.nowDate(sunday), "09-20 周日")
        let resetNow = parsedDate("2026-09-20T00:00:00Z")!
        XCTAssertEqual(UsageText.resetCountdown(usage("r", ["resets_at": .string("2026-09-20T02:15:00Z")]), now: resetNow), "2 时 15 分后重置")
        XCTAssertEqual(UsageText.resetCountdown(usage("r", ["resets_at": .string("2026-09-25T07:00:00Z")]), now: resetNow), "5 天 7 时后重置")
        XCTAssertEqual(UsageText.resetCountdown(usage("r", ["resets_at": .string("2026-09-19T23:00:00Z")]), now: resetNow), "已到期，等待重置")
        let agyHash = String(repeating: "a", count: 64)
        let agyCards = UsageBoard.cards([
            usage("ag1", ["provider": .string("antigravity"), "account": .string(agyHash), "window": .string("primary"), "window_minutes": .number(300), "value": .number(12)]),
            usage("ag2", ["provider": .string("antigravity"), "account": .string(agyHash), "window": .string("secondary"), "window_minutes": .number(10080), "value": .number(24)]),
            usage("ag3", ["provider": .string("antigravity"), "account": .string(agyHash), "window": .string("extra:antigravity-3p-5h"), "window_minutes": .number(300), "value": .number(0)]),
            usage("ag4", ["provider": .string("antigravity"), "account": .string(agyHash), "window": .string("extra:antigravity-3p-weekly"), "window_minutes": .number(10080), "value": .number(28.9)]),
        ])
        XCTAssertEqual(agyCards.map(\.name), ["Antigravity · Gemini", "Antigravity · Claude/GPT"])
        XCTAssertEqual(agyCards.map(\.account), ["", ""])
        XCTAssertEqual(agyCards[0].rows.map(\.label), ["5 小时", "7 天"])
        XCTAssertEqual(agyCards[1].rows.map(\.label), ["5 小时", "7 天"])
        let zaiCards = UsageBoard.cards([
            usage("zm1", ["provider": .string("zai"), "window": .string("primary"), "window_minutes": .number(300), "value": .number(1)]),
            usage("zm2", ["provider": .string("zai"), "window": .string("extra:mcp"), "value": .number(100)]),
        ])
        XCTAssertEqual(zaiCards.first?.rows.map(\.label), ["5 小时", "MCP"])
    }
}
