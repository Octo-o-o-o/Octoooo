import XCTest
import CryptoKit
@testable import OctoCore
/// Pure value validation only. No production preferences, credentials or Keychain are touched.
final class PersonalArtifactAndWatchTests:XCTestCase {
 func artifact(_ changes:[String:Any]=[:])throws->PersonalDeviceArtifact{
  let bytes=Data("Original bytes".utf8)
  var value:[String:Any]=["grantId":UUID().uuidString,"grantRevision":1,"spaceId":"public-test","caseId":NSNull(),"artifactId":UUID().uuidString,"versionId":UUID().uuidString,"sha256":SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined(),"title":"Public fixture","fileName":"result.txt","mimeType":"text/plain","byteLength":bytes.count,"expiresAt":Date().timeIntervalSince1970*1000+60000,"sourceKind":"owner_import","sourceControl":"unverified"]
  value.merge(changes){_,new in new};return try JSONDecoder().decode(PersonalDeviceArtifact.self,from:JSONSerialization.data(withJSONObject:value))
 }
 func testExactArtifactBytesRejectMutationAndWrongLength()throws{let v=try artifact();try v.validateBytes(Data("Original bytes".utf8));XCTAssertThrowsError(try v.validateBytes(Data("changed bytes!".utf8)));XCTAssertThrowsError(try v.validateBytes(Data()))}
 func testExpiredOversizedAndForgedSourceArtifactRejected()throws{for change in [["expiresAt":1],["byteLength":16777217],["sourceControl":"verified"],["sourceKind":"unknown"],["grantRevision":0]] as [[String:Any]]{XCTAssertThrowsError(try artifact(change).validate())}}
 func testWatchDraftPreservesNegationAndNumbersWithoutAnyTarget()throws{let original=try PersonalWatchDraft(text:"不要发送 123 元给目标甲");let bytes=try JSONEncoder().encode(original),copy=try PersonalWatchDraft.decode(bytes);XCTAssertEqual(copy,original);XCTAssertEqual(copy.purpose,"unbound_local_draft_only");let json=try XCTUnwrap(JSONSerialization.jsonObject(with:bytes) as? [String:Any]);for key in ["spaceId","caseId","endpoint","token","permissionId","action"]{XCTAssertNil(json[key])}}
 func testWatchExpiredFutureAndOversizedPacketsRejected()throws{let now=Date(timeIntervalSince1970:1900000000),draft=try PersonalWatchDraft(text:"original",now:now),bytes=try JSONEncoder().encode(draft);XCTAssertThrowsError(try PersonalWatchDraft.decode(bytes,now:now.addingTimeInterval(86401)));XCTAssertThrowsError(try PersonalWatchDraft.decode(bytes,now:now.addingTimeInterval(-120)));XCTAssertThrowsError(try PersonalWatchDraft(text:String(repeating:"汉",count:4001),now:now));XCTAssertThrowsError(try PersonalWatchDraft.decode(Data(repeating:0,count:20001),now:now))}
}
