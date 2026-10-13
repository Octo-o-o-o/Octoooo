import XCTest

final class HomePhotoPickerUITests: XCTestCase {
    @MainActor func testPhotoPickerCanBeClosedAndReopened() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["--scenario", "attention", "--tab", "settings"]
        app.launch()
        let button = app.buttons["settings-import-photos"]
        for _ in 0..<8 {
            if button.isHittable { break }
            app.swipeUp()
        }
        XCTAssertTrue(button.isHittable)
        for _ in 0..<2 {
            button.tap()
            let cancel = app.buttons["home-photo-picker-cancel"]
            XCTAssertTrue(cancel.waitForExistence(timeout: 10))
            let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "hittable == true"), object: cancel)
            let readyResult = XCTWaiter.wait(for: [ready], timeout: 5)
            let attachment = XCTAttachment(screenshot: app.screenshot())
            attachment.lifetime = .keepAlways
            add(attachment)
            XCTAssertEqual(readyResult, .completed)
            cancel.tap()
            let dismissed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: cancel)
            XCTAssertEqual(XCTWaiter.wait(for: [dismissed], timeout: 5), .completed)
            XCTAssertTrue(button.isHittable)
        }
    }
}
