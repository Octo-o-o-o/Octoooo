import XCTest
@testable import OctoCore
final class GoldenTests: XCTestCase {
    private func data(_ name: String) throws -> Data {
        var folder = URL(fileURLWithPath: #filePath)
        for _ in 0..<4 { folder.deleteLastPathComponent() }
        return try Data(contentsOf: folder.appendingPathComponent("shared/fixtures/" + name + ".json"))
    }
    func testSharedWirePagesReadDeltaAndRevocation() throws {
        let pages = try JSONDecoder().decode([SnapshotPage].self, from: data("snapshot-pages"))
        let delta = try JSONDecoder().decode(DeltaPage.self, from: data("delta-read"))
        let now = try XCTUnwrap(parsedDate(pages[0].expires_at)).addingTimeInterval(-1)
        var c = SyncCache(); let e = c.invalidate()
        XCTAssertEqual(pages.count, 2)
        XCTAssertTrue(c.snapshot(pages[0], epoch:e, now:now)); XCTAssertTrue(c.items.isEmpty)
        XCTAssertTrue(c.snapshot(pages[1], epoch:e, now:now)); XCTAssertEqual(c.items.count,53)
        let source = c.items.first { $0.kind == "source" }
        XCTAssertTrue(c.delta(delta, epoch:e, requestedCursor:try XCTUnwrap(c.cursor)))
        XCTAssertEqual(c.items.first { $0.id == "00000000-0000-4000-8000-000000000001" }?.value["status"].string,"read")
        XCTAssertEqual(c.items.first { $0.kind == "source" },source)
        c.invalidate(); XCTAssertFalse(c.snapshot(pages[0],epoch:e,now:now)); XCTAssertTrue(c.items.isEmpty)
    }
    func testSharedWireRejectsOutOfOrderPageAndDeltaGap() throws {
        let pages = try JSONDecoder().decode([SnapshotPage].self, from:data("snapshot-pages"))
        let now = try XCTUnwrap(parsedDate(pages[0].expires_at)).addingTimeInterval(-1)
        var c = SyncCache(); XCTAssertFalse(c.snapshot(pages[1],epoch:c.epoch,now:now))
        for page in pages { XCTAssertTrue(c.snapshot(page,epoch:c.epoch,now:now)) }
        var object = try XCTUnwrap(JSONSerialization.jsonObject(with:data("delta-read")) as? [String:Any])
        object["from"] = -1
        let bad = try JSONDecoder().decode(DeltaPage.self,from:JSONSerialization.data(withJSONObject:object))
        XCTAssertFalse(c.delta(bad,epoch:c.epoch,requestedCursor:try XCTUnwrap(c.cursor)));XCTAssertTrue(c.items.isEmpty)
    }
}
