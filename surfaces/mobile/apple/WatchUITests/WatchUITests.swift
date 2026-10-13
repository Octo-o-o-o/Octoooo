import XCTest
final class WatchUITests: XCTestCase {
    @MainActor func testFocusKeepsDraftBeforeReadonlyExpansion() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--mock-gateway", "--endpoint", "http://127.0.0.1:9", "-anyvia.experience.focus", "YES"]
        app.launch()
        XCTAssertTrue(app.staticTexts["ANYVIA / 现在"].waitForExistence(timeout: 30))
        XCTAssertTrue(app.textFields["听写或输入原话"].exists)
        XCTAssertTrue(app.textFields["听写或输入原话"].isHittable)
        XCTAssertFalse(app.buttons["确认发送"].exists)
        XCTAssertFalse(app.buttons["批准"].exists)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.lifetime = .keepAlways
        add(shot)
    }
    @MainActor func testIndependentAvatarToggleWithoutSpeech() throws {
        let app = XCUIApplication()
        app.launchArguments = ["--mock-gateway", "--endpoint", "http://127.0.0.1:9"]
        app.launch()
        let toggle = app.switches["形象"]
        XCTAssertTrue(toggle.waitForExistence(timeout: 30))
        let before = toggle.value as? String
        toggle.tap()
        XCTAssertNotEqual(toggle.value as? String, before)
        XCTAssertFalse(app.buttons["朗读回复（可能计费）"].exists)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.lifetime = .keepAlways
        add(shot)
        toggle.tap()
    }

    @MainActor func testIndependentReadonlyPagingAndRevocation() async throws {
        let app=XCUIApplication();app.launchArguments=["--mock-gateway","--endpoint","http://127.0.0.1:19341"];app.launch()
        XCTAssertTrue(app.staticTexts["watch-usage"].waitForExistence(timeout:30));XCTAssertEqual(app.staticTexts["watch-usage"].label,"已用 42%")
        app.terminate()
        app.launchArguments=["--mock-gateway","--restore-paired"]
        app.launch()
        XCTAssertTrue(app.staticTexts["watch-usage"].waitForExistence(timeout:30))
        XCTAssertEqual(app.staticTexts["watch-usage"].label,"已用 42%")
        XCUIDevice.shared.press(.home)
        app.activate()
        XCTAssertTrue(app.staticTexts["watch-usage"].waitForExistence(timeout:30))
        var shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());shot.lifetime = .keepAlways;add(shot)
        app.swipeLeft();XCTAssertTrue(app.staticTexts["watch-count"].waitForExistence(timeout:10))
        XCTAssertEqual(app.staticTexts["watch-count"].label,"51 项待查看\n请在手机查看")
        XCTAssertFalse(app.buttons["mark-read"].exists);XCTAssertFalse(app.staticTexts["原生合成事项 1"].exists)
        let (data,response)=try await URLSession.shared.data(from:URL(string:"http://127.0.0.1:19342/evidence")!)
        XCTAssertEqual((response as? HTTPURLResponse)?.statusCode,200)
        let evidence=try XCTUnwrap(JSONSerialization.jsonObject(with:data) as? [String:Any]);XCTAssertEqual(evidence["read"] as? Int,0);XCTAssertEqual(evidence["source_status"] as? String,"running")
        shot=XCTAttachment(screenshot:XCUIScreen.main.screenshot());shot.lifetime = .keepAlways;add(shot)
        var request=URLRequest(url:URL(string:"http://127.0.0.1:19342/revoke")!);request.httpMethod="POST";_ = try await URLSession.shared.data(for:request)
        XCTAssertTrue(app.staticTexts["暂无事项"].waitForExistence(timeout:20));XCTAssertFalse(app.staticTexts["watch-count"].exists)
    }
}
