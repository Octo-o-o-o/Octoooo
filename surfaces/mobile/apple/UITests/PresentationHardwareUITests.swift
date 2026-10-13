import XCTest

final class PresentationHardwareUITests: XCTestCase {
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
            if allow.exists { allow.tap() }
        }
        app.swipeLeft()
        let voice = app.buttons["voice-fab"].firstMatch
        let visible = voice.waitForExistence(timeout: 20)
        let first = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        first.name = "paired-normal-app"; first.lifetime = .keepAlways; add(first)
        FileHandle.standardOutput.write(Data(("PRESENTATION_NORMAL_UI\n" + app.debugDescription + "\n").utf8))
        XCTAssertTrue(visible, "Normal paired app exposes voice entry")
        voice.tap()
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = "paired-voice-page"; shot.lifetime = .keepAlways; add(shot)
        FileHandle.standardOutput.write(Data(("PRESENTATION_VOICE_UI\n" + app.debugDescription + "\n").utf8))
        XCTAssertTrue(app.buttons["voice-avatar-toggle"].waitForExistence(timeout: 10))
    }
}
