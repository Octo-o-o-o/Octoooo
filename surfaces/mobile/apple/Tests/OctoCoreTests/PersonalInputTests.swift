import XCTest
import CryptoKit
@testable import OctoCore

private struct PublicInputTestKey: InputDraftKeyProvider {
    func key(installationID: UUID) throws -> SymmetricKey { SymmetricKey(data:Data(repeating:13,count:32)) }
}
final class PersonalInputTests: XCTestCase {
    func permission() throws -> PersonalInputPermission {
        let fields:[String:Any] = ["id":UUID().uuidString.lowercased(),"revision":1,"label":"Explicit public task","spaceId":"unified","expected":["nodeId":UUID().uuidString.lowercased(),"authorityEpoch":1,"vaultGeneration":1,"restrictionSequence":0],"target":["hostId":"public-host","connectionId":UUID().uuidString.lowercased(),"connectionRevision":1,"connectionEpoch":1,"provider":"opencode"],"caseScope":["caseId":UUID().uuidString.lowercased(),"caseRevision":1,"controlGeneration":1,"hardConstraintsRevision":0],"expiresAt":Date().timeIntervalSince1970*1000+60000,"maxSubmissions":1,"perSubmission":["maxRequests":1,"maxCostMicros":1000000,"costUnit":"prompt-request"]]
        return try JSONDecoder().decode(PersonalInputPermission.self,from:JSONSerialization.data(withJSONObject:fields))
    }
    func testT10361ReceiptCannotChangeOriginalRequestOrClaimExecution() throws {
        let p=try permission(),original=try PersonalInputSubmission(permission:p,draftId:UUID(),draftRevision:1,text:"Public task")
        var fields:[String:Any] = ["version":1,"requestId":original.requestId,"submissionId":original.id,"permissionId":original.permissionId,"state":"unknown","dispatchId":original.id,"execution":"not_attested"]
        let decode={try JSONDecoder().decode(PersonalInputReceipt.self,from:JSONSerialization.data(withJSONObject:fields))}
        try decode().validate(original:original)
        fields["execution"]="completed";XCTAssertThrowsError(try decode().validate(original:original))
        fields["execution"]="not_attested";fields["requestId"]=UUID().uuidString;XCTAssertThrowsError(try decode().validate(original:original))
    }
    func testT10362CrashAfterDurableClaimCannotResendOrRebind() async throws {
        let directory=FileManager.default.temporaryDirectory.appendingPathComponent("anyvia-input-"+UUID().uuidString)
        defer { try? FileManager.default.removeItem(at:directory) }
        let storage=try EncryptedInputDraftStore(directory:directory,installationID:UUID(),keys:PublicInputTestKey()),outbox=PersonalInputOutbox(storage:storage)
        let credentials=DeviceCredentials(endpoint:"https://public.invalid",deviceID:"public-phone",token:"public-synthetic-not-used"),id=UUID()
        let prepared=try await outbox.prepare(id:id,permission:permission(),draftRevision:1,text:"Public draft preserved",credentials:credentials)
        let scope=String(decoding:try JSONEncoder().encode(["device-input-outbox/1",credentials.endpoint,credentials.deviceID]),as:UTF8.self)
        var claimed=prepared;claimed.state="submitting"
        _ = try await storage.save(id:id,originalScope:scope,payload:JSONEncoder().encode(claimed),expectedRevision:1)
        let recovered=try await outbox.load(id:id,credentials:credentials)
        XCTAssertEqual(recovered?.state,"unknown");XCTAssertEqual(recovered?.original.requestId,prepared.original.requestId)
        do { _ = try await outbox.sendOnce(id:id,credentials:credentials);XCTFail("must reject before network") } catch InputDraftStorageError.stale {} catch { XCTFail("wrong failure \(error)") }
        do { _ = try await outbox.load(id:id,credentials:DeviceCredentials(endpoint:"https://another.invalid",deviceID:credentials.deviceID,token:credentials.token));XCTFail("cannot rebind saved original") } catch {}
    }
    func testT10365MonetaryPermissionRequiresMatchingModelBudget() throws {
        var fields=try JSONSerialization.jsonObject(with:JSONEncoder().encode(permission())) as! [String:Any]
        var target=fields["target"] as! [String:Any]
        target["modelTarget"]=["kind":"anthropic_messages_v1","providerId":"anthropic","modelId":"claude-haiku-4-5-20251001","variant":"default","origin":"https://api.anthropic.com","path":"/v1/messages","recipientId":"public-recipient","credentialReferenceDigest":String(repeating:"a",count:64),"accountEvidence":"not_verified","billing":["kind":"api_usd","priceVersion":"public-test","expiresAt":Date().timeIntervalSince1970*1000+60000,"maxRequests":1,"maxInputTokens":200000,"maxOutputTokens":100,"maxCostMicros":400500]]
        fields["target"]=target
        let decode={try JSONDecoder().decode(PersonalInputPermission.self,from:JSONSerialization.data(withJSONObject:fields))}
        XCTAssertThrowsError(try decode().validate())
        fields["perSubmission"]=["maxRequests":1,"maxCostMicros":400500,"costUnit":"USD-micro"]
        try decode().validate()
        fields["perSubmission"]=["maxRequests":1,"maxCostMicros":1,"costUnit":"USD-micro"]
        XCTAssertThrowsError(try decode().validate())
    }

}
