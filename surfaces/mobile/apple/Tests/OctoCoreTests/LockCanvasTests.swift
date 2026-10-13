import XCTest
@testable import OctoCore

final class LockCanvasTests: XCTestCase {
    func testIPadPro11LandscapeFillsTaskWithoutVoid() {
        let canvas = LockCanvas(width: 1194, height: 834)
        XCTAssertTrue(canvas.landscape)
        XCTAssertFalse(canvas.wide)
        XCTAssertFalse(canvas.portraitSplit)
        XCTAssertGreaterThan(canvas.taskWidth, 560)
        XCTAssertLessThan(canvas.usageWidth, 360)
        XCTAssertLessThan(canvas.artGap, 1194 * 0.10)
        XCTAssertEqual(canvas.usageLimit, 6)
        XCTAssertEqual(canvas.taskLimit, 8)
        XCTAssertGreaterThan(canvas.clock, 90)
        XCTAssertLessThan(canvas.clock, 110)
    }

    func testIPadPro11PortraitSplitsTimeAndUsage() {
        let canvas = LockCanvas(width: 834, height: 1194)
        XCTAssertTrue(canvas.portraitSplit)
        XCTAssertGreaterThan(canvas.usageWidth(stacked: true), canvas.usageWidth(stacked: false))
        XCTAssertLessThan(canvas.usageWidth(stacked: false), 270)
        XCTAssertLessThan(canvas.timeWidth, 310)
        XCTAssertGreaterThan(canvas.taskWidth, 750)
        XCTAssertEqual(canvas.taskLimit, 7)
        XCTAssertGreaterThan(canvas.clock, 54)
        XCTAssertLessThan(canvas.clock, 72)
        XCTAssertGreaterThanOrEqual(canvas.insetTop, 36)
        XCTAssertEqual(canvas.dockHeight, 52)
        XCTAssertTrue(canvas.stacksPortraitUsage(taskCount: 5, usageCount: 6))
        XCTAssertLessThanOrEqual(canvas.insetX + canvas.timeWidth + canvas.gap + canvas.usageWidth(stacked: false) + canvas.insetEnd, canvas.width + 0.5)
    }

    func testMatePadMiniLandscapeKeepsArtGap() {
        let canvas = LockCanvas(width: 1280, height: 800)
        XCTAssertTrue(canvas.wide)
        XCTAssertGreaterThanOrEqual(canvas.artGap, 1280 * 0.10)
        XCTAssertLessThan(canvas.usageWidth, 360)
        XCTAssertGreaterThan(canvas.taskWidth, 500)
        XCTAssertEqual(canvas.insetEnd, canvas.insetX + 20)
        XCTAssertEqual(canvas.taskLimit, 8)
    }

    func testMatePadMiniPortraitMatchesSplit() {
        let canvas = LockCanvas(width: 800, height: 1280)
        XCTAssertTrue(canvas.portraitSplit)
        XCTAssertLessThan(canvas.usageWidth(stacked: false), 270)
        XCTAssertGreaterThan(canvas.timeWidth, 210)
        XCTAssertLessThan(canvas.timeWidth, 310)
        XCTAssertTrue(canvas.stacksPortraitUsage(taskCount: 5, usageCount: 6))
        XCTAssertTrue(canvas.stacksPortraitUsage(taskCount: 0, usageCount: 6))
        XCTAssertGreaterThan(canvas.taskWidth, 720)
        XCTAssertGreaterThanOrEqual(canvas.insetTop, 36)
        XCTAssertEqual(canvas.dockHeight, 52)
        XCTAssertLessThan(canvas.clock, 72)
        XCTAssertLessThanOrEqual(canvas.insetX + canvas.timeWidth + canvas.gap + canvas.usageWidth(stacked: false) + canvas.insetEnd, canvas.width + 0.5)
    }

    func testShortPortraitParksUsageBesideClock() {
        let short = LockCanvas(width: 680, height: 800)
        XCTAssertTrue(short.portraitSplit)
        XCTAssertFalse(short.stacksPortraitUsage(taskCount: 7, usageCount: 6))
        XCTAssertTrue(short.stacksPortraitUsage(taskCount: 1, usageCount: 3))
    }

    func testIPadPro13AndWidePhoneDoNotBreak() {
        let pro13 = LockCanvas(width: 1366, height: 1024)
        XCTAssertTrue(pro13.landscape)
        XCTAssertFalse(pro13.wide)
        XCTAssertGreaterThan(pro13.taskWidth, 600)
        let phone = LockCanvas(width: 390, height: 844)
        XCTAssertFalse(phone.portraitSplit)
        XCTAssertFalse(phone.landscape)
        let cinema = LockCanvas(width: 1280, height: 720)
        XCTAssertTrue(cinema.wide)
        XCTAssertGreaterThan(cinema.artGap, 120)
    }

    func testCutoutRaisesContentInsets() {
        let plain = LockCanvas(width: 1280, height: 800)
        let cut = LockCanvas(width: 1280, height: 800, cutout: LockInsets(leading: 36, trailing: 0, top: 28, bottom: 18))
        XCTAssertGreaterThanOrEqual(cut.insetX, 46)
        XCTAssertGreaterThan(cut.insetX, plain.insetX)
        XCTAssertGreaterThanOrEqual(cut.insetTop, 36)
        XCTAssertGreaterThanOrEqual(cut.dockBottom, 28)
        XCTAssertGreaterThanOrEqual(cut.dockPadX, cut.insetX)
        XCTAssertGreaterThanOrEqual(cut.dockPadEnd, 48)
        XCTAssertEqual(cut.dockHeight, 64)
    }
}
