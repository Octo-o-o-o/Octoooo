import XCTest
final class SurfaceUITests: XCTestCase {
    override func setUp() { continueAfterFailure = false }
    @MainActor private func navigate(_ title: String, in app: XCUIApplication) {
        let tabID: String = switch title {
        case "用量": "tab-usage"
        case "事项": "tab-inbox"
        case "我的": "tab-personal"
        case "消耗": "tab-consumption"
        case "设置": "tab-settings"
        case "待机", "首页": "tab-standby"
        default: "tab-usage"
        }
        if app.buttons["standby-exit"].exists && tabID != "tab-standby" {
            app.buttons["standby-exit"].tap()
        }
        if tabID == "tab-standby" {
            if app.otherElements["lock-screen"].exists { return }
            let railStandby = app.buttons["tab-standby"]
            if railStandby.waitForExistence(timeout: 2), railStandby.isHittable {
                railStandby.tap()
            } else {
                let settings = app.buttons["tab-settings"].firstMatch
                XCTAssertTrue(settings.waitForExistence(timeout: 10))
                settings.tap()
                let enterStandby = app.buttons["settings-enter-standby"]
                for _ in 0..<6 where !enterStandby.isHittable { app.swipeUp() }
                XCTAssertTrue(enterStandby.waitForExistence(timeout: 5))
                enterStandby.tap()
            }
            XCTAssertTrue(app.otherElements["lock-screen"].waitForExistence(timeout: 5))
            return
        }
        let target = app.buttons[tabID].firstMatch
        XCTAssertTrue(target.waitForExistence(timeout: 10), "Missing navigation tab \(tabID) for \(title)")
        target.tap()
        let selected = expectation(for: NSPredicate(format: "selected == true"), evaluatedWith: target)
        wait(for: [selected], timeout: 5)
    }
    @MainActor private func finishPairing(in app: XCUIApplication) {
        let done = app.buttons["pairing-done"]
        XCTAssertTrue(done.waitForExistence(timeout: 30), "The approved device should show a success confirmation: " + app.debugDescription)
        done.tap()
        XCTAssertFalse(done.exists)
    }
    @MainActor private func expandVoice(in app: XCUIApplication) {
        let expand = app.buttons["voice-expand"]
        if expand.waitForExistence(timeout: 2) { expand.tap() }
    }
    @MainActor private func assertProjectMessageStateLabels(in app: XCUIApplication) {
        let labels = [
            "已排队，等待当前轮结束",
            "原生已接收，等待执行结果",
            "原生轮次已结束",
            "正在发送",
            "送达结果未知，不会自动重发。请求 55555555-5555-4555-8555-555555555554 · synthetic_state_coverage",
            "已撤回",
            "已过期，未发送",
            "未完成，请核对来源状态",
        ]
        for label in labels {
            XCTAssertTrue(app.staticTexts[label].waitForExistence(timeout: 10), "Missing exact state label: " + label)
        }
        XCTAssertFalse(app.buttons["结束录音"].exists)
    }

    @MainActor func testProjectVoiceAllStateLabels() {
        let app = XCUIApplication()
        app.launchArguments = ["--scenario", "project-voice-bound-states"]
        app.launch()
        navigate("事项", in: app)
        app.buttons["inbox-任务"].tap()
        let continueTask = app.buttons["task-continue"]
        XCTAssertTrue(continueTask.waitForExistence(timeout: 10))
        continueTask.tap()
        XCTAssertTrue(app.buttons["voice-cancel"].waitForExistence(timeout: 10))
        expandVoice(in: app)
        assertProjectMessageStateLabels(in: app)
    }

    @MainActor func testProjectHistoryAllStateLabels() {
        let app = XCUIApplication()
        app.launchArguments = ["--scenario", "project-voice-bound-states"]
        app.launch()
        navigate("事项", in: app)
        let conversation = app.buttons["conversation-open"].firstMatch
        XCTAssertTrue(conversation.waitForExistence(timeout: 10))
        conversation.tap()
        XCTAssertTrue(app.buttons["conversation-back"].waitForExistence(timeout: 10))
        assertProjectMessageStateLabels(in: app)
    }

    @MainActor func testProjectVoiceUnavailableDoesNotOfferSending() {
        let app = XCUIApplication(); app.launchArguments = ["--scenario", "attention"]; app.launch()
        let voice = app.buttons["voice-fab"].firstMatch
        XCTAssertTrue(voice.waitForExistence(timeout: 10)); voice.tap()
        expandVoice(in: app)
        app.buttons["voice-target"].tap()
        XCTAssertTrue(app.staticTexts["项目列表不可用，请检查连接与控制授权。"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["project-choice"].exists)
        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.name = "project-input-without-grant"; screenshot.lifetime = .keepAlways; add(screenshot)
        app.buttons["完成"].tap()
        XCTAssertFalse(app.buttons["project-send"].exists)
        app.buttons["voice-cancel"].tap()
    }

    @MainActor func testProjectVoiceAuthorizedCreateQueueAndPromote() {
        let app = XCUIApplication(); app.launchArguments = ["--scenario", "project-voice"]; app.launch()
        XCTAssertTrue(app.buttons["voice-fab"].waitForExistence(timeout: 10)); app.buttons["voice-fab"].tap()
        expandVoice(in: app)
        app.buttons["voice-target"].tap()
        XCTAssertTrue(app.buttons["project-choice"].waitForExistence(timeout: 10))
        app.buttons["project-choice"].tap()
        let field = app.textFields["project-question"]
        XCTAssertTrue(field.waitForExistence(timeout: 5)); field.tap(); field.typeText("不要提交也不要删除文件")
        XCTAssertTrue(app.buttons["project-send"].isEnabled); app.buttons["project-send"].tap()
        XCTAssertTrue(app.staticTexts["不要提交也不要删除文件"].waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.staticTexts["原生已接收，等待执行结果"].waitForExistence(timeout: 10))
        field.tap(); field.typeText("优先后续不要改文件")
        app.buttons["project-send"].tap()
        XCTAssertTrue(app.staticTexts["已排队，等待当前轮结束"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["project-promote"].waitForExistence(timeout: 5)); app.buttons["project-promote"].tap()
        XCTAssertTrue(app.buttons["project-promote"].exists)
        app.buttons["撤回"].tap()
        XCTAssertTrue(app.staticTexts["已撤回"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["结束录音"].exists, "Queue controls must not activate the microphone")
        let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "enabled == true"), object: field)
        XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 10), .completed)
        field.tap(); field.typeText("补充当前轮不要修改文件")
        app.buttons["project-send"].tap()
        XCTAssertTrue(app.buttons["立即补充"].waitForExistence(timeout: 10)); app.buttons["立即补充"].tap()
        XCTAssertTrue(app.buttons["确认补充"].waitForExistence(timeout: 5)); app.buttons["确认补充"].tap()
        let consumed = expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: app.buttons["立即补充"])
        wait(for: [consumed], timeout: 10)
        XCTAssertEqual(app.staticTexts.matching(identifier: "原生已接收，等待执行结果").count, 2)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); shot.name = "project-input-authorized-queue"; shot.lifetime = .keepAlways; add(shot)
        app.buttons["voice-cancel"].tap()
        navigate("事项", in: app)
        XCTAssertTrue(app.buttons["conversation-open"].firstMatch.waitForExistence(timeout: 10))
        app.buttons["conversation-open"].firstMatch.tap()
        XCTAssertTrue(app.buttons["conversation-back"].waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.staticTexts["不要提交也不要删除文件"].waitForExistence(timeout: 10))
    }

    @MainActor func testProjectVoicePendingRetryKeepsOriginalRequest() {
        let app = XCUIApplication(); app.launchArguments = ["--scenario", "project-voice-pending"]; app.launch()
        XCTAssertTrue(app.buttons["voice-fab"].waitForExistence(timeout: 10)); app.buttons["voice-fab"].tap()
        XCTAssertTrue(app.staticTexts["有一条提交结果需要核对；重试会复用原请求ID。"].waitForExistence(timeout: 10))
        XCTAssertEqual(app.buttons["project-send"].label, "核对并重试原请求")
        XCTAssertFalse(app.buttons["project-discard"].exists)
        XCTAssertTrue(app.staticTexts["project-pending-retained"].exists)
        app.buttons["voice-cancel"].tap()
        XCTAssertTrue(app.buttons["离开并丢弃未发送文字"].waitForExistence(timeout: 5)); app.buttons["离开并丢弃未发送文字"].tap()
        wait(for: [expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: app.buttons["voice-cancel"])], timeout: 10)
        let fab = app.buttons.matching(identifier: "voice-fab").allElementsBoundByIndex.first { $0.isHittable }
        XCTAssertNotNil(fab); fab?.tap()
        XCTAssertTrue(app.staticTexts["project-pending-retained"].waitForExistence(timeout: 10))
        XCTAssertTrue((app.textFields["project-question"].value as? String)?.contains("恢复草稿不要提交") == true)
        app.buttons["project-send"].tap()
        XCTAssertTrue(app.staticTexts["恢复草稿不要提交"].waitForExistence(timeout: 10), app.debugDescription)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); shot.name = "project-input-pending-retry"; shot.lifetime = .keepAlways; add(shot)
    }

    @MainActor func testProjectVoiceBoundTaskContinuesExactSession() {
        let app = XCUIApplication(); app.launchArguments = ["--scenario", "project-voice-bound"]; app.launch()
        navigate("事项", in: app)
        app.buttons["inbox-任务"].tap()
        XCTAssertTrue(app.buttons["task-continue"].waitForExistence(timeout: 10) || app.buttons["继续提问"].waitForExistence(timeout: 10))
        if app.buttons["task-continue"].exists { app.buttons["task-continue"].tap() } else { app.buttons["继续提问"].tap() }
        XCTAssertTrue(app.buttons["voice-cancel"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["继续所选任务的原会话"].waitForExistence(timeout: 10))
        let field = app.textFields["project-question"]
        XCTAssertTrue(field.waitForExistence(timeout: 5)); field.tap(); field.typeText("续问不要改目标")
        XCTAssertTrue(app.buttons["project-send"].isEnabled); app.buttons["project-send"].tap()
        XCTAssertTrue(app.staticTexts["续问不要改目标"].waitForExistence(timeout: 10), app.debugDescription)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); shot.name = "project-input-bound-task"; shot.lifetime = .keepAlways; add(shot)
    }

    @MainActor func testProjectVoiceUnboundTaskDoesNotOfferSending() {
        let app = XCUIApplication(); app.launchArguments = ["--scenario", "project-voice-unbound"]; app.launch()
        navigate("事项", in: app)
        app.buttons["inbox-任务"].tap()
        XCTAssertTrue(app.buttons["task-continue"].waitForExistence(timeout: 10) || app.buttons["继续提问"].waitForExistence(timeout: 10))
        if app.buttons["task-continue"].exists { app.buttons["task-continue"].tap() } else { app.buttons["继续提问"].tap() }
        XCTAssertTrue(app.buttons["voice-cancel"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts["此任务目前仅能查看，尚未连接原会话控制通道。"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["project-send"].isEnabled)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); shot.name = "project-input-unbound-task"; shot.lifetime = .keepAlways; add(shot)
        app.buttons["voice-cancel"].tap()
    }

    @MainActor func testUsageAttentionExplicitReadAndReturn() {
        let app = XCUIApplication(); app.launchArguments = ["--scenario", "attention"]; app.launch()
        XCTAssertTrue(app.staticTexts["已用 42%"].waitForExistence(timeout:10))
        app.buttons["attention-banner"].tap()
        app.buttons["activity-00000000-0000-4000-8000-000000000001"].tap()
        XCTAssertTrue(app.buttons["mark-read"].exists); XCTAssertTrue(app.buttons["mark-read"].isEnabled)
        app.buttons["mark-read"].tap(); XCTAssertFalse(app.buttons["mark-read"].isEnabled)
        navigate("用量", in: app); XCTAssertTrue(app.staticTexts["已用 42%"].exists)
        let attachment = XCTAttachment(screenshot:XCUIScreen.main.screenshot()); attachment.lifetime = .keepAlways; add(attachment)
    }
    @MainActor func testRotationAndLargeTextPreserveSelectionWithoutRead() {
        let app=XCUIApplication();app.launchArguments=["--scenario","attention","-UIPreferredContentSizeCategoryName","UICTContentSizeCategoryAccessibilityXXXL"];app.launch()
        app.buttons["attention-banner"].tap();app.buttons["activity-00000000-0000-4000-8000-000000000001"].tap()
        XCTAssertTrue(app.buttons["mark-read"].waitForExistence(timeout:10));XCTAssertTrue(app.buttons["mark-read"].isEnabled)
        XCUIDevice.shared.orientation = .landscapeLeft
        XCTAssertTrue(app.buttons["mark-read"].waitForExistence(timeout:10));XCTAssertTrue(app.buttons["mark-read"].isEnabled)
        XCUIDevice.shared.orientation = .portrait
        XCTAssertTrue(app.buttons["mark-read"].waitForExistence(timeout:10));XCTAssertTrue(app.buttons["mark-read"].isEnabled)
        let attachment=XCTAttachment(screenshot:XCUIScreen.main.screenshot());attachment.lifetime = .keepAlways;add(attachment)
    }

    @MainActor func testVoiceSheetShowsIndependentAvatarSwitch() {
        let app = XCUIApplication()
        app.launchArguments = ["--scenario", "attention"]
        app.launch()
        let voice = app.buttons["voice-fab"].firstMatch
        XCTAssertTrue(voice.waitForExistence(timeout: 15))
        voice.tap()
        app.buttons["voice-options"].tap()
        let toggle = app.buttons["voice-avatar-toggle"]
        XCTAssertTrue(toggle.waitForExistence(timeout: 10))
        XCTAssertEqual(toggle.label, "形象由主人端设置")
        XCTAssertFalse(toggle.isEnabled, "An unconfigured fixture cannot gain owner settings authority")
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = "voice-avatar-switch"
        shot.lifetime = .keepAlways
        add(shot)
    }

    @MainActor func testUnknownAndStale() {
        let app = XCUIApplication(); app.launchArguments = ["--scenario", "unknown"]; app.launch()
        XCTAssertTrue(app.staticTexts["未知"].waitForExistence(timeout:10))
        app.terminate(); app.launchArguments = ["--scenario", "stale"]; app.launch()
        XCTAssertTrue(app.staticTexts["旧采样 · 非实时"].waitForExistence(timeout:10))
        let attachment = XCTAttachment(screenshot:XCUIScreen.main.screenshot()); attachment.lifetime = .keepAlways; add(attachment)
    }
    @MainActor func testConsumptionNavigationAndRevocation() async throws {
        let app = XCUIApplication(); app.launchArguments = ["--mock-gateway", "--endpoint", "http://127.0.0.1:19341"]; app.launch()
        finishPairing(in: app)
        navigate("消耗", in: app)
        XCTAssertTrue(app.staticTexts["$0.12"].firstMatch.waitForExistence(timeout:20), app.debugDescription)
        let shot = XCTAttachment(screenshot:XCUIScreen.main.screenshot()); shot.name = "consumption-native"; shot.lifetime = .keepAlways; add(shot)
        app.buttons["consumption-source-codex"].tap()
        XCTAssertEqual(app.staticTexts["consumption-today-money"].label, "$0.12")
        app.buttons["consumption-source-all"].tap()
        XCTAssertEqual(app.staticTexts["consumption-today-money"].label, "$0.24")
        navigate("用量", in: app)
        XCTAssertFalse(app.staticTexts["$0.12"].firstMatch.exists)
        navigate("消耗", in: app)
        XCTAssertTrue(app.staticTexts["$0.12"].firstMatch.waitForExistence(timeout:10))
        var request = URLRequest(url:URL(string:"http://127.0.0.1:19342/revoke")!);request.httpMethod = "POST"
        _ = try await URLSession.shared.data(for:request)
        await fulfillment(of:[expectation(for:NSPredicate(format:"exists == false"),evaluatedWith:app.staticTexts["$0.12"].firstMatch)], timeout:20)
    }
    @MainActor func testPairingCanBeCancelledOrClosedWithoutApproval() async throws {
        func post(_ path: String) async throws {
            var request = URLRequest(url: URL(string: "http://127.0.0.1:19342/" + path)!)
            request.httpMethod = "POST"
            let (_, response) = try await URLSession.shared.data(for: request)
            XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
        }
        func evidence() async throws -> [String: Any] {
            let (data, _) = try await URLSession.shared.data(from: URL(string: "http://127.0.0.1:19342/evidence")!)
            return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        }
        try await post("pairing-pause")
        do {
            let before = try await evidence()
            let approvals = try XCTUnwrap(before["pairing_approvals"] as? Int)
            for action in ["pairing-cancel", "pairing-close"] {
                let app = XCUIApplication(); app.launchArguments = ["--mock-gateway", "--endpoint", "http://127.0.0.1:19341"]; app.launch()
                XCTAssertTrue(app.staticTexts["pairing-code"].waitForExistence(timeout: 30))
                XCTAssertTrue(app.buttons["pairing-cancel"].exists)
                XCTAssertTrue(app.buttons["pairing-close"].exists)
                app.buttons[action].tap()
                await fulfillment(of: [expectation(for: NSPredicate(format: "exists == false"), evaluatedWith: app.staticTexts["pairing-code"])], timeout: 10)
                let deadline = Date().addingTimeInterval(10)
                while Date() < deadline {
                    let current = try await evidence()
                    if current["pending_pairings"] as? Int == 0 { break }
                    try await Task.sleep(for: .milliseconds(100))
                }
                let after = try await evidence()
                XCTAssertEqual(after["pending_pairings"] as? Int, 0)
                XCTAssertEqual(after["pairing_approvals"] as? Int, approvals)
                app.terminate()
            }
        } catch {
            try? await post("pairing-resume")
            throw error
        }
        try await post("pairing-resume")
    }
    @MainActor func testPairingSuccessReturnsToHomeAfterConfirmation() {
        let app = XCUIApplication(); app.launchArguments = ["--mock-gateway", "--endpoint", "http://127.0.0.1:19341"]; app.launch()
        finishPairing(in: app)
        let usageTab = app.buttons["tab-usage"].firstMatch
        XCTAssertTrue(usageTab.waitForExistence(timeout: 10))
        XCTAssertTrue(usageTab.isSelected)
    }
    @MainActor func testSyntheticGatewayDisconnectReconnectKeepsBinding() async throws {
        let app = XCUIApplication(); app.launchArguments = ["--mock-gateway", "--endpoint", "http://127.0.0.1:19341"]; app.launch()
        finishPairing(in: app)
        navigate("用量", in: app)
        XCTAssertTrue(app.staticTexts["已用 42%"].waitForExistence(timeout:30))
        let (beforeData, _) = try await URLSession.shared.data(from:URL(string:"http://127.0.0.1:19342/evidence")!)
        let before = try XCTUnwrap(JSONSerialization.jsonObject(with:beforeData) as? [String:Any])
        let approvals = try XCTUnwrap(before["pairing_approvals"] as? Int)
        XCTAssertGreaterThan(approvals, 0)
        var offline = URLRequest(url:URL(string:"http://127.0.0.1:19342/offline")!); offline.httpMethod = "POST"
        let (_, response) = try await URLSession.shared.data(for:offline)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode, 200)
        await fulfillment(of:[expectation(for:NSPredicate(format:"exists == false"),evaluatedWith:app.staticTexts["已用 42%"])], timeout:15)
        var online = URLRequest(url:URL(string:"http://127.0.0.1:19342/online")!); online.httpMethod = "POST"
        _ = try await URLSession.shared.data(for:online)
        XCTAssertTrue(app.staticTexts["已用 42%"].waitForExistence(timeout:30))
        let (data, _) = try await URLSession.shared.data(from:URL(string:"http://127.0.0.1:19342/evidence")!)
        let evidence = try XCTUnwrap(JSONSerialization.jsonObject(with:data) as? [String:Any])
        XCTAssertEqual(evidence["paired"] as? Int, before["paired"] as? Int)
        XCTAssertEqual(evidence["pairing_approvals"] as? Int, approvals)
        let shot = XCTAttachment(screenshot:XCUIScreen.main.screenshot()); shot.name = "iphone-reconnected"; shot.lifetime = .keepAlways; add(shot)
    }

    @MainActor func testRealSyntheticGatewayPairingPaginationReadAndGrantRemoval() async throws {
        let app = XCUIApplication(); app.launchArguments = ["--mock-gateway", "--endpoint", "http://127.0.0.1:19341"]; app.launch()
        finishPairing(in: app)
        let usage = app.staticTexts["已用 42%"]; let deadline = Date().addingTimeInterval(30)
        while !usage.exists && Date() < deadline { navigate("用量", in: app); _ = usage.waitForExistence(timeout:3) }
        XCTAssertTrue(usage.exists)
        app.buttons["attention-banner"].tap()
        let item = app.buttons["activity-00000000-0000-4000-8000-000000000001"]
        XCTAssertTrue(item.waitForExistence(timeout:10)); item.tap()
        XCTAssertTrue(app.buttons["mark-read"].waitForExistence(timeout:10))
        app.buttons["mark-read"].tap()
        let disabled = NSPredicate(format:"enabled == false")
        await fulfillment(of:[expectation(for:disabled,evaluatedWith:app.buttons["mark-read"])], timeout:15)
        app.buttons["dismiss"].tap()
        await fulfillment(of:[expectation(for:disabled,evaluatedWith:app.buttons["dismiss"])], timeout:15)
        let (evidence, response) = try await URLSession.shared.data(from:URL(string:"http://127.0.0.1:19342/evidence")!)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode,200)
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with:evidence) as? [String:Any])
        XCTAssertEqual(object["dismissed"] as? Int,1)
        XCTAssertEqual(object["read"] as? Int,1); XCTAssertEqual(object["source_status"] as? String,"running")
        var request = URLRequest(url:URL(string:"http://127.0.0.1:19342/revoke")!);request.httpMethod = "POST"
        _ = try await URLSession.shared.data(for:request)
        await fulfillment(of:[expectation(for:NSPredicate(format:"exists == false"),evaluatedWith:app.buttons["mark-read"])], timeout:20)
        XCTAssertFalse(app.staticTexts["原生合成事项 1"].exists)
        navigate("用量", in: app)
        XCTAssertTrue(app.staticTexts["还没有用量采样"].waitForExistence(timeout:15))
        XCTAssertFalse(app.staticTexts["已用 42%"].exists)
    }

}
