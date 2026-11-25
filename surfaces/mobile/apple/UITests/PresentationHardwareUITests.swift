import XCTest

final class PresentationHardwareUITests: XCTestCase {
    @MainActor func testVoiceRedesignNavigationAndLayouts() throws {
        guard ProcessInfo.processInfo.environment["PRESENTATION_UI_HARDWARE"] == "1" else { throw XCTSkip("Physical device required") }
        continueAfterFailure = false
        let app = XCUIApplication(); app.launch(); app.swipeLeft()
        let entry = app.buttons["voice-fab"].firstMatch
        XCTAssertTrue(entry.waitForExistence(timeout: 15)); entry.tap()
        for orientation in [UIDeviceOrientation.portrait, .landscapeLeft] {
            XCUIDevice.shared.orientation = orientation
            XCTAssertTrue(app.buttons["voice-mic"].waitForExistence(timeout: 10))
            let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            shot.name = orientation == .portrait ? "voice-redesign-portrait" : "voice-redesign-landscape"
            shot.lifetime = .keepAlways; add(shot)
        }
        let draft = app.textFields["voice-text"]
        draft.tap(); draft.typeText("暂不发送，验证返回后保留文字")
        XCTAssertTrue(app.buttons["voice-send"].isHittable)
        app.buttons["voice-options"].tap()
        XCTAssertTrue(app.buttons["voice-avatar-toggle"].waitForExistence(timeout: 10))
        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertTrue((draft.value as? String)?.contains("暂不发送") == true)
        app.buttons["voice-cancel"].tap()
        app.buttons["继续编辑"].tap()
        XCTAssertTrue((draft.value as? String)?.contains("暂不发送") == true)
        app.buttons["voice-cancel"].tap()
        app.buttons["离开并丢弃未发送文字"].tap()
        XCTAssertTrue(entry.waitForExistence(timeout: 10))
    }

    @MainActor func testMicrophoneStopsOnBackgroundAndCanRestart() throws {
        guard ProcessInfo.processInfo.environment["PRESENTATION_UI_HARDWARE"] == "1" else { throw XCTSkip("Physical device required") }
        continueAfterFailure = false
        let app = XCUIApplication(); app.launch(); app.swipeLeft()
        let entry = app.buttons["voice-fab"].firstMatch
        XCTAssertTrue(entry.waitForExistence(timeout: 15)); entry.tap()
        app.buttons["voice-mic"].tap()
        XCTAssertTrue(app.staticTexts["正在听写"].waitForExistence(timeout: 10))
        XCUIDevice.shared.press(.home); app.activate()
        XCTAssertTrue(app.staticTexts["录音已暂停，请确认文字"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.staticTexts["正在听写"].exists)
        app.buttons["voice-mic"].tap()
        XCTAssertTrue(app.staticTexts["正在听写"].waitForExistence(timeout: 10))
        app.buttons["voice-mic"].tap()
        XCTAssertTrue(app.staticTexts["听写已结束，请确认文字"].waitForExistence(timeout: 8))
        app.buttons["voice-cancel"].tap()
        if app.buttons["离开并丢弃未发送文字"].exists { app.buttons["离开并丢弃未发送文字"].tap() }
        XCTAssertTrue(entry.waitForExistence(timeout: 10))
    }

    @MainActor func testPhysicalMicrophoneStartsAndStopsTwice() throws {
        guard ProcessInfo.processInfo.environment["PRESENTATION_UI_HARDWARE"] == "1" else {
            throw XCTSkip("Requires an explicitly selected physical device")
        }
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()
        app.swipeLeft()
        let voice = app.buttons["voice-fab"].firstMatch
        XCTAssertTrue(voice.waitForExistence(timeout: 15))
        voice.tap()
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for _ in 0..<2 {
            app.buttons["voice-mic"].tap()
            if springboard.alerts.firstMatch.waitForExistence(timeout: 2) {
                let microphone = springboard.alerts.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "麦克风")).firstMatch
                let allow = springboard.alerts.buttons["允许"]
                if microphone.exists && allow.exists { allow.tap() }
            }
            XCTAssertTrue(app.staticTexts["正在听写"].waitForExistence(timeout: 10))
            app.buttons["voice-mic"].tap()
            XCTAssertTrue(app.staticTexts["听写已结束，请确认文字"].waitForExistence(timeout: 8))
            let mic = app.buttons["voice-mic"]
            let idle = XCTNSPredicateExpectation(predicate: NSPredicate(format: "enabled == true"), object: mic)
            XCTAssertEqual(XCTWaiter.wait(for: [idle], timeout: 8), .completed)
        }
        app.buttons["voice-cancel"].tap()
        if app.buttons["离开并丢弃未发送文字"].exists { app.buttons["离开并丢弃未发送文字"].tap() }
        XCTAssertTrue(voice.waitForExistence(timeout: 10))
    }

    @MainActor func testNormalPairedAppVoicePage() throws {
        guard ProcessInfo.processInfo.environment["PRESENTATION_UI_HARDWARE"] == "1" else {
            throw XCTSkip("Requires an explicitly selected paired physical device")
        }
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launch()
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        if springboard.alerts.firstMatch.waitForExistence(timeout: 3) {
            let allow = springboard.alerts.buttons["允许"]
            let localNetwork = springboard.alerts.staticTexts.containing(NSPredicate(format: "label CONTAINS %@", "本地网络")).firstMatch
            if localNetwork.exists && allow.exists { allow.tap() }
        }
        app.swipeLeft()
        let voice = app.buttons["voice-fab"].firstMatch
        let visible = voice.waitForExistence(timeout: 20)
        let first = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        first.name = "paired-normal-app"; first.lifetime = .keepAlways; add(first)
        FileHandle.standardOutput.write(Data(("PRESENTATION_NORMAL_UI\n" + app.debugDescription + "\n").utf8))
        XCTAssertTrue(visible, "Normal paired app exposes voice entry")
        app.buttons["tab-settings"].firstMatch.tap()
        let status = app.staticTexts["gateway-connected-label"].firstMatch
        let connected = NSPredicate(format: "label BEGINSWITH %@", "已连接")
        let connection = XCTNSPredicateExpectation(predicate: connected, object: status)
        XCTAssertEqual(XCTWaiter.wait(for: [connection], timeout: 45), .completed,
                       "Normal paired HTTPS connection must authenticate before presentation acceptance")
        voice.tap()
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = "paired-voice-page"; shot.lifetime = .keepAlways; add(shot)
        FileHandle.standardOutput.write(Data(("PRESENTATION_VOICE_UI\n" + app.debugDescription + "\n").utf8))
        app.buttons["voice-options"].tap()
        XCTAssertTrue(app.buttons["voice-avatar-toggle"].waitForExistence(timeout: 10))
        app.navigationBars.buttons.element(boundBy: 0).tap()
        XCTAssertFalse(app.staticTexts["读不到形象"].exists, "Presentation routes must reach the authenticated gateway")
        let draft = app.textFields["voice-text"]
        draft.tap()
        draft.typeText("查看未读事项")
        app.buttons["voice-send"].tap()
        XCTAssertTrue(app.staticTexts["已完成"].waitForExistence(timeout: 30),
                      "Read-only question must complete through the normal HTTPS entry")
        XCTAssertTrue(app.buttons["朗读回复（可能计费）"].exists)
        app.buttons["voice-cancel"].tap()
        for orientation in [UIDeviceOrientation.portrait, .landscapeLeft, .landscapeRight] {
            XCUIDevice.shared.orientation = orientation
            XCUIDevice.shared.press(.home)
            app.activate()
            let resumed = XCTNSPredicateExpectation(predicate: connected, object: status)
            XCTAssertEqual(XCTWaiter.wait(for: [resumed], timeout: 30), .completed)
        }
    }
}
