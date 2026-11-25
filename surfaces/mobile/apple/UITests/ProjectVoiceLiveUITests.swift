import XCTest

final class ProjectVoiceLiveUITests: XCTestCase {
    @MainActor func testIsolatedProjectQueueSteerAndContext() throws {
        let env = ProcessInfo.processInfo.environment
        guard let endpoint = env["VOICE_TRIAL_URL"], let bundle = env["VOICE_TRIAL_BUNDLE"], bundle.hasSuffix(".voicetrial") else {
            throw XCTSkip("Requires an explicitly configured isolated real gateway and trial app")
        }
        continueAfterFailure = false
        let app = XCUIApplication(bundleIdentifier: bundle)
        app.launchArguments = ["--endpoint", endpoint]
        app.launch()
        if !app.staticTexts["pairing-code"].waitForExistence(timeout: 30) {
            app.buttons["tab-settings"].firstMatch.tap()
            XCTAssertTrue(app.staticTexts["pairing-code"].waitForExistence(timeout: 15))
        }
        FileHandle.standardOutput.write(Data("ANYVIA_PAIR_CODE=\(app.staticTexts["pairing-code"].label)\n".utf8))
        if app.buttons["pairing-done"].waitForExistence(timeout: 120) {
            app.buttons["pairing-done"].tap()
        }
        app.buttons["tab-settings"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["已同步 · 设备授权范围"].waitForExistence(timeout: 120))
        app.buttons["voice-fab"].firstMatch.tap()
        if app.buttons["voice-expand"].waitForExistence(timeout: 2) {
            app.buttons["voice-expand"].tap()
        }
        app.buttons["voice-target"].tap()
        XCTAssertTrue(app.buttons["project-choice"].firstMatch.waitForExistence(timeout: 30))
        app.buttons["project-choice"].firstMatch.tap()
        let field = app.textFields["project-question"]
        func send(_ text: String) {
            field.tap(); field.typeText(text)
            XCTAssertEqual(field.value as? String, text)
            let hide = app.buttons["隐藏键盘"].firstMatch
            if hide.exists { hide.tap() }
            XCTAssertTrue(app.buttons["project-send"].isEnabled)
            XCTAssertTrue(app.buttons["project-send"].isHittable)
            shot("ipad-before-send")
            app.buttons["project-send"].tap()
            if !app.staticTexts[text].waitForExistence(timeout: 15) {
                FileHandle.standardOutput.write(Data(("VOICE_SUBMIT_DIAGNOSTIC\n" + app.debugDescription + "\n").utf8))
                XCTFail("The UI did not confirm that the request was saved")
            }
        }
        func shot(_ name: String) {
            let screen = XCUIScreen.main.screenshot()
            let a = XCTAttachment(screenshot: screen); a.name = name; a.lifetime = .keepAlways; add(a)
            if let directory = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
                try? screen.pngRepresentation.write(to: directory.appendingPathComponent(name + ".png"))
            }
        }
        send("Do not use tools or change files. Remember code IPAD_CONTEXT_7391. Print IPAD_START then write a detailed 2500-word explanation of FIFO queues.")
        XCTAssertTrue(app.staticTexts["原生已接收，等待执行结果"].waitForExistence(timeout: 90))
        send("Add IPAD_STEER_OK at the end of the current response. Keep the remembered code.")
        XCTAssertTrue(app.staticTexts["已排队，等待当前轮结束"].waitForExistence(timeout: 30))
        shot("ipad-real-queued")
        app.buttons["project-promote"].tap()
        XCTAssertTrue(app.staticTexts["已排队，等待当前轮结束"].exists)
        app.buttons["立即补充"].tap(); app.buttons["确认补充"].tap()
        let delivered = app.staticTexts.matching(identifier: "原生已接收，等待执行结果")
        let two = expectation(for: NSPredicate { _, _ in MainActor.assumeIsolated { delivered.count == 2 } }, evaluatedWith: nil)
        wait(for: [two], timeout: 30)
        shot("ipad-real-steered")
        send("Reply only with the remembered code and IPAD_FIFO_OK. Do not use tools.")
        let complete = app.staticTexts.matching(identifier: "原生轮次已结束")
        let three = expectation(for: NSPredicate { _, _ in MainActor.assumeIsolated { complete.count == 3 } }, evaluatedWith: nil)
        wait(for: [three], timeout: 240)
        XCTAssertTrue(app.staticTexts.containing(NSPredicate(format: "label CONTAINS %@ AND label CONTAINS %@", "IPAD_CONTEXT_7391", "IPAD_FIFO_OK")).firstMatch.exists)
        shot("ipad-real-completed")
    }
}
