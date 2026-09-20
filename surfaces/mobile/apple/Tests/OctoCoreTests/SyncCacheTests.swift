import XCTest
@testable import OctoCore
final class SyncCacheTests: XCTestCase {
    let now = Date(timeIntervalSince1970: 1_000)
    func page(offset: Int = 0, total: Int = 1, complete: Bool = true, id: String = "a", auth: String = "grant", watermark: Int = 4) throws -> SnapshotPage {
        let object: [String: Any] = ["schema_version": "1.2.0", "snapshot_id": "snapshot", "authorization": auth, "watermark": watermark, "offset": offset, "total": total, "items": [["kind":"activity", "id": id, "value":["title":"allowed"]]], "complete": complete, "next_page": complete ? NSNull() : "next", "cursor": complete ? "cursor" : NSNull(), "expires_at":"2030-01-01T00:00:00Z"]
        return try JSONDecoder().decode(SnapshotPage.self, from: JSONSerialization.data(withJSONObject: object))
    }
    func testStagingCommitsOnlyAfterAllPages() throws {
        var c = SyncCache(); let epoch = c.invalidate()
        XCTAssertTrue(c.snapshot(try page(total: 2, complete: false), epoch: epoch, now: now))
        XCTAssertNil(c.cursor); XCTAssertTrue(c.items.isEmpty)
        XCTAssertTrue(c.snapshot(try page(offset: 1, total: 2, id: "b"), epoch: epoch, now: now))
        XCTAssertEqual(c.items.count, 2); XCTAssertEqual(c.cursor, "cursor")
    }
    func testDuplicateAndChangedAuthorizationClearStaging() throws {
        for auth in ["grant", "changed"] {
            var c = SyncCache(); let e = c.invalidate()
            XCTAssertTrue(c.snapshot(try page(total: 2, complete: false), epoch: e, now: now))
            XCTAssertFalse(c.snapshot(try page(offset: 1, total: 2, auth: auth), epoch: e, now: now))
            XCTAssertNil(c.cursor); XCTAssertTrue(c.items.isEmpty); XCTAssertNotEqual(c.epoch, e)
        }
    }
    func testLatePageCannotRepopulateRevokedCache() throws {
        var c = SyncCache(); let e = c.invalidate(); c.invalidate()
        XCTAssertFalse(c.snapshot(try page(), epoch: e, now: now)); XCTAssertTrue(c.items.isEmpty)
    }
    func testIncompleteFinalPageAndExpiredReject() throws {
        var c = SyncCache()
        XCTAssertFalse(c.snapshot(try page(total: 2), epoch: c.epoch, now: now))
        XCTAssertFalse(c.snapshot(try page(), epoch: c.epoch, now: Date(timeIntervalSince1970: 2_000_000_000)))
    }
    func testRemovalAndLateDelta() throws {
        var c = SyncCache(); let e = c.invalidate()
        XCTAssertTrue(c.snapshot(try page(), epoch: e, now: now))
        let d = try JSONDecoder().decode(DeltaPage.self, from: Data(#"{"schema_version":"1.2.0","authorization":"grant","from":4,"through":6,"changes":[{"sequence":6,"kind":"activity","id":"a","operation":"remove"}],"cursor":"new","has_more":false}"#.utf8))
        XCTAssertTrue(c.delta(d, epoch: e, requestedCursor: "cursor")); XCTAssertTrue(c.items.isEmpty)
        XCTAssertFalse(c.delta(d, epoch: e, requestedCursor: "cursor")); XCTAssertEqual(c.cursor, "new")
    }
    func testGapAndWrongBindingInvalidate() throws {
        for from in [3, 4] {
            var c = SyncCache(); let e = c.invalidate()
            XCTAssertTrue(c.snapshot(try page(), epoch: e, now: now))
            let json = "{\"schema_version\":\"1.2.0\",\"authorization\":\"wrong\",\"from\":\(from),\"through\":6,\"changes\":[],\"cursor\":\"new\",\"has_more\":false}"
            XCTAssertFalse(c.delta(try JSONDecoder().decode(DeltaPage.self, from: Data(json.utf8)), epoch: e, requestedCursor: "cursor"))
            XCTAssertTrue(c.items.isEmpty); XCTAssertNil(c.cursor)
        }
    }
    func testEndpointRejectsCredentialsRemoteCleartextAndPaths() throws {
        for endpoint in ["http://example.org", "https://user:secret@example.org", "https://example.org/owner", "https://example.org?token=x", "file:///tmp/x"] {
            XCTAssertThrowsError(try DeviceEndpoint(endpoint, allowLoopback: true))
        }
        XCTAssertEqual(try DeviceEndpoint("https://example.org").socket.absoluteString, "wss://example.org/ws")
        XCTAssertThrowsError(try DeviceEndpoint("http://127.0.0.1:19341"))
        XCTAssertNoThrow(try DeviceEndpoint("http://127.0.0.1:19341", allowLoopback: true))
    }
    func testUsageUnknownOverflowStaleAndResetDoesNotZero() {
        let unknown = SyncItem(kind:"usage", id:"u", value:.object(["value": .null]))
        XCTAssertEqual(UsageFormatting.label(unknown), "未知"); XCTAssertTrue(UsageFormatting.stale(unknown))
        let old = SyncItem(kind:"usage", id:"u", value:.object(["value":.number(132), "observed_at":.string("2020-01-01T00:00:00Z"), "resets_at":.string("2020-01-02T00:00:00Z")]))
        XCTAssertEqual(UsageFormatting.label(old), "已用 132%"); XCTAssertTrue(UsageFormatting.stale(old))
    }
    func testUsageUnitsNeverBecomePercent() {
        func label(_ metric: String, _ value: Double, _ currency: String? = nil) -> String {
            var fields: [String: JSONValue] = ["metric": .string(metric), "value": .number(value)]
            if let currency { fields["currency"] = .string(currency) }
            return UsageFormatting.label(SyncItem(kind: "usage", id: "units", value: .object(fields)))
        }
        XCTAssertEqual(label("used_tokens", 15300), "已用 15300 tokens")
        XCTAssertEqual(label("spent_amount", 3.25, "USD"), "已花费 USD 3.25")
        XCTAssertEqual(label("balance_amount", 0, "CNY"), "余额 CNY 0")
        XCTAssertEqual(label("spent_amount", 0.001, "USD"), "已花费 USD 0.001")
        XCTAssertEqual(label("used_tokens", 1.5), "未知")
        XCTAssertEqual(label("spent_amount", 3.25), "未知")
        XCTAssertEqual(label("balance_amount", 3, "usd"), "未知")
        XCTAssertEqual(label("future_metric", 3), "未知")
        XCTAssertEqual(label("used_percent", -.infinity), "未知")
    }
}
