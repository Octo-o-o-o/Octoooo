import XCTest
import CryptoKit
@testable import OctoCore
private struct SyntheticDraftKey: InputDraftKeyProvider {
    let material:Data
    func key(installationID:UUID)throws->SymmetricKey {SymmetricKey(data:material)}
}
/** Software AEAD/CAS tests only; they do not access Keychain or prove physical-device lock protection. */
final class EncryptedInputDraftTests:XCTestCase {
    func directory()throws->URL {
        let url=FileManager.default.temporaryDirectory.appendingPathComponent("anyvia-draft-test-"+UUID().uuidString)
        try FileManager.default.createDirectory(at:url,withIntermediateDirectories:false)
        return url
    }
    func testT10330EncryptedRoundtripAndOriginalScope()async throws {
        let dir=try directory();defer{try? FileManager.default.removeItem(at:dir)}
        let install=UUID(),id=UUID(),key=SyntheticDraftKey(material:Data(repeating:7,count:32))
        let store=try EncryptedInputDraftStore(directory:dir,installationID:install,keys:key)
        let text=Data("public synthetic unique draft payload".utf8)
        let revision=try await store.save(id:id,originalScope:"node-A/generation-1",payload:text,expectedRevision:nil)
        XCTAssertEqual(revision,1)
        let raw=try Data(contentsOf:dir.appendingPathComponent(id.uuidString.lowercased()+".aead"))
        XCTAssertNil(raw.range(of:text))
        let restored=try await store.load(id:id,originalScope:"node-A/generation-1")
        XCTAssertEqual(restored?.payload,text)
        do {_ = try await store.load(id:id,originalScope:"node-A/generation-2");XCTFail("new generation must not open original scope")}catch{}
        let wrong=try EncryptedInputDraftStore(directory:dir,installationID:UUID(),keys:key)
        do {_ = try await wrong.load(id:id,originalScope:"node-A/generation-1");XCTFail("wrong installation")}catch{}
    }
    func testT10331IndependentInstancesRejectStaleCASAndCorruption()async throws {
        let dir=try directory();defer{try? FileManager.default.removeItem(at:dir)}
        let install=UUID(),id=UUID(),key=SyntheticDraftKey(material:Data(repeating:3,count:32))
        let first=try EncryptedInputDraftStore(directory:dir,installationID:install,keys:key)
        let second=try EncryptedInputDraftStore(directory:dir,installationID:install,keys:key)
        _ = try await first.save(id:id,originalScope:"original",payload:Data("one".utf8),expectedRevision:nil)
        _ = try await second.save(id:id,originalScope:"original",payload:Data("two".utf8),expectedRevision:1)
        do {_ = try await first.save(id:id,originalScope:"original",payload:Data("stale".utf8),expectedRevision:1);XCTFail("stale CAS")}catch{}
        let file=dir.appendingPathComponent(id.uuidString.lowercased()+".aead")
        var sealed=try Data(contentsOf:file);sealed[sealed.count-1] ^= 1;try sealed.write(to:file)
        do {try await second.remove(id:id,originalScope:"original",expectedRevision:2);XCTFail("unauthenticated deletion")}catch{}
        XCTAssertEqual(try Data(contentsOf:file),sealed)
    }
    func testT10336ConcurrentStoreInstancesCannotBothWinCAS()async throws {
        let dir=try directory();defer{try? FileManager.default.removeItem(at:dir)}
        let install=UUID(),id=UUID(),key=SyntheticDraftKey(material:Data(repeating:11,count:32))
        let first=try EncryptedInputDraftStore(directory:dir,installationID:install,keys:key)
        let second=try EncryptedInputDraftStore(directory:dir,installationID:install,keys:key)
        _ = try await first.save(id:id,originalScope:"fixed",payload:Data("original".utf8),expectedRevision:nil)
        let wins=await withTaskGroup(of:Bool.self,returning:Int.self) { group in
            for store in [first,second] {group.addTask {do {_ = try await store.save(id:id,originalScope:"fixed",payload:Data("candidate".utf8),expectedRevision:1);return true}catch{return false}}}
            var count=0;for await won in group {if won{count+=1}};return count
        }
        XCTAssertEqual(wins,1)
        let current=try await first.load(id:id,originalScope:"fixed")
        XCTAssertEqual(current?.revision,2)
    }

}
