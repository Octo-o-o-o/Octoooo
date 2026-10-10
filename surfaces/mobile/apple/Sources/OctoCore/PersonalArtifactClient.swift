import Foundation
import CryptoKit

public struct PersonalDeviceArtifact:Decodable,Sendable,Equatable,Identifiable {
 public var id:String {grantId}
 public let grantId:String;public let grantRevision:Int;public let spaceId:String;public let caseId:String?;public let artifactId:String;public let versionId:String;public let sha256:String;public let title:String;public let fileName:String;public let mimeType:String;public let byteLength:Int;public let expiresAt:Double;public let sourceKind:String;public let sourceControl:String
 public func validate(now:Date=Date())throws{
  guard UUID(uuidString:grantId) != nil,grantRevision>0,!spaceId.isEmpty,spaceId.utf8.count<=128,caseId==nil || UUID(uuidString:caseId!) != nil,UUID(uuidString:artifactId) != nil,UUID(uuidString:versionId) != nil,sha256.count==64,sha256.allSatisfy({$0.isHexDigit}),!title.isEmpty,title.utf8.count<=1024,!fileName.isEmpty,fileName.utf8.count<=1024,mimeType.utf8.count<=128,(1...16777216).contains(byteLength),expiresAt.isFinite,expiresAt>now.timeIntervalSince1970*1000,["owner_import","agent_output"].contains(sourceKind),sourceControl == (sourceKind == "agent_output" ? "verified":"unverified") else{throw PersonalSummaryError.invalid}
 }
 public func validateBytes(_ bytes:Data)throws{try validate();guard bytes.count==byteLength,SHA256.hash(data:bytes).map({String(format:"%02x",$0)}).joined()==sha256 else{throw PersonalSummaryError.invalid}}
}
private final class NoArtifactRedirect:NSObject,URLSessionTaskDelegate,Sendable {
 func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,completionHandler:@escaping @Sendable(URLRequest?)->Void){completionHandler(nil)}
}
public struct PersonalArtifactClient:Sendable {
 public init(){}
 public func catalog(credentials:DeviceCredentials)async throws->[PersonalDeviceArtifact]{
  struct Result:Decodable{let version:Int;let artifacts:[PersonalDeviceArtifact]}
  let value=try JSONDecoder().decode(Result.self,from:await request(credentials,query:[],maximum:262144));guard value.version==1,value.artifacts.count<=64,Set(value.artifacts.map(\.grantId)).count==value.artifacts.count else{throw PersonalSummaryError.invalid};for item in value.artifacts{try item.validate()};return value.artifacts
 }
 public func download(credentials:DeviceCredentials,artifact:PersonalDeviceArtifact)async throws->Data{
  try artifact.validate();let bytes=try await request(credentials,query:[URLQueryItem(name:"grantId",value:artifact.grantId),URLQueryItem(name:"content",value:"1")],maximum:artifact.byteLength);try artifact.validateBytes(bytes);return bytes
 }
 private func request(_ credentials:DeviceCredentials,query:[URLQueryItem],maximum:Int)async throws->Data{
  let endpoint=try DeviceEndpoint(credentials.endpoint),configuration=URLSessionConfiguration.ephemeral;configuration.urlCache=nil;configuration.httpCookieStorage=nil;configuration.httpShouldSetCookies=false;configuration.timeoutIntervalForRequest=20;configuration.timeoutIntervalForResource=120
  let session=URLSession(configuration:configuration,delegate:NoArtifactRedirect(),delegateQueue:nil);defer{session.invalidateAndCancel()}
  var request=URLRequest(url:endpoint.url(path:"/v3/device/personal/artifacts",query:query));request.setValue("Bearer \(credentials.token)",forHTTPHeaderField:"Authorization");request.setValue(credentials.deviceID,forHTTPHeaderField:"x-octo-device-id");request.setValue("no-store",forHTTPHeaderField:"Cache-Control")
  let(bytes,response)=try await session.bytes(for:request);guard let http=response as? HTTPURLResponse,http.statusCode==200 else{throw PersonalSummaryError.unavailable((response as? HTTPURLResponse)?.statusCode ?? 0)};guard http.expectedContentLength<=maximum else{throw PersonalSummaryError.oversized};var result=Data();for try await byte in bytes{try Task.checkCancellation();guard result.count<maximum else{throw PersonalSummaryError.oversized};result.append(byte)};return result
 }
}
