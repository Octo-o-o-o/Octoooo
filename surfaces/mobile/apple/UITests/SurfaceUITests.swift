import XCTest
final class SurfaceUITests: XCTestCase {
    @MainActor func testUsageAttentionExplicitReadAndReturn() {
        let app = XCUIApplication(); app.launchArguments = ["--scenario", "attention"]; app.launch()
        XCTAssertTrue(app.staticTexts["已用 42%"].waitForExistence(timeout:10))
        app.buttons["attention-banner"].tap()
        app.buttons["activity-00000000-0000-4000-8000-000000000001"].tap()
        XCTAssertTrue(app.buttons["mark-read"].exists); XCTAssertTrue(app.buttons["mark-read"].isEnabled)
        app.buttons["mark-read"].tap(); XCTAssertFalse(app.buttons["mark-read"].isEnabled)
        app.buttons["用量"].firstMatch.tap(); XCTAssertTrue(app.staticTexts["已用 42%"].exists)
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
    @MainActor func testUnknownAndStale() {
        let app = XCUIApplication(); app.launchArguments = ["--scenario", "unknown"]; app.launch()
        XCTAssertTrue(app.staticTexts["未知"].waitForExistence(timeout:10))
        app.terminate(); app.launchArguments = ["--scenario", "stale"]; app.launch()
        XCTAssertTrue(app.staticTexts["旧采样 · 非实时"].waitForExistence(timeout:10))
        let attachment = XCTAttachment(screenshot:XCUIScreen.main.screenshot()); attachment.lifetime = .keepAlways; add(attachment)
    }
    @MainActor func testRealSyntheticGatewayPairingPaginationReadAndGrantRemoval() async throws {
        let app = XCUIApplication(); app.launchArguments = ["--mock-gateway", "--endpoint", "http://127.0.0.1:19341"]; app.launch()
        XCTAssertTrue(app.staticTexts["已用 42%"].waitForExistence(timeout:30))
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
        app.buttons["用量"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["暂无已授权用量"].waitForExistence(timeout:15))
        XCTAssertFalse(app.staticTexts["已用 42%"].exists)
    }

}
