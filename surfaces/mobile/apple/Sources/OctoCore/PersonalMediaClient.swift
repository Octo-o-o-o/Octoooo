import Foundation
import CryptoKit

public struct PersonalMediaPolicy: Codable, Sendable, Equatable {
 public struct Upload: Codable, Sendable, Equatable {public let mimeTypes:[String];public let maxItems:Int;public let maxItemBytes:Int;public let maxTotalBytes:Int}
 public let id:String;public let revision:Int;public let permissionId:String;public let permissionRevision:Int;public let deviceId:String;public let spaceId:String;public let expected:PersonalInputBoundary;public let expiresAt:Double;public let state:String;public let upload:Upload
 public func validate(permission:PersonalInputPermission,deviceId:String) throws {
  try permission.validate();guard UUID(uuidString:id) != nil,revision>0,permissionId==permission.id,permissionRevision==permission.revision,self.deviceId==deviceId,spaceId==permission.spaceId,expected==permission.expected,state=="active",expiresAt>Date().timeIntervalSince1970*1000,expiresAt<=permission.expiresAt,(1...8).contains(upload.maxItems),(1...16777216).contains(upload.maxItemBytes),(1...33554432).contains(upload.maxTotalBytes),!upload.mimeTypes.isEmpty,Set(upload.mimeTypes).count==upload.mimeTypes.count,upload.mimeTypes.allSatisfy({["image/png","image/jpeg","audio/wav"].contains($0)}) else {throw PersonalSummaryError.invalid}
 }
}
/** Persist original request and normalized media reference before any HTTP operation.
 A lost upload response permits status lookup, never a new request identity. */
public struct PersonalMediaUpload: Codable,Sendable,Equatable {
 public struct Part:Codable,Sendable,Equatable {public let kind:String;public let id:String;public let revision:Int;public let mimeType:String;public let byteLength:Int;public let sha256:String}
 public struct Manifest:Codable,Sendable,Equatable {public let version:Int;public let draftId:String;public let draftRevision:Int;public let parts:[Part]}
 public let requestId:String;public let policyId:String;public let manifest:Manifest
 public init(reference:LocalInputMediaReference,policy:PersonalMediaPolicy) throws {
  guard policy.upload.mimeTypes.contains(reference.mimeType),reference.byteLength>0,reference.byteLength<=policy.upload.maxItemBytes,reference.byteLength<=policy.upload.maxTotalBytes else {throw PersonalSummaryError.invalid}
  requestId=UUID().uuidString.lowercased();policyId=policy.id;manifest=Manifest(version:1,draftId:reference.draftID.uuidString.lowercased(),draftRevision:reference.draftRevision,parts:[Part(kind:reference.mimeType.hasPrefix("image/") ? "image":"audio",id:reference.id.uuidString.lowercased(),revision:1,mimeType:reference.mimeType,byteLength:reference.byteLength,sha256:reference.sha256)])
 }
}
public struct PersonalMediaUploadStatus:Codable,Sendable {public let id:String;public let revision:Int;public let state:String;public let attachmentId:String;public let attachmentRevision:Int;public let disclosure:String;public let draftId:String;public let draftRevision:Int;public let part:PersonalMediaUpload.Part;public let expiresAt:Double
 public func assertOriginal(_ original:PersonalMediaUpload)throws{guard original.manifest.parts.count==1,draftId==original.manifest.draftId,draftRevision==original.manifest.draftRevision,part==original.manifest.parts[0] else{throw PersonalSummaryError.invalid}}
}
private final class NoMediaRedirect:NSObject,URLSessionTaskDelegate,Sendable {
 func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,completionHandler:@escaping @Sendable(URLRequest?)->Void){completionHandler(nil)}
}
public struct PersonalMediaClient:Sendable {
 public init(){}
 public func policies(credentials:DeviceCredentials,permission:PersonalInputPermission)async throws->[PersonalMediaPolicy]{
  try permission.validate();struct Body:Encodable{let action="policies";let permissionId:String;let expected:PersonalInputBoundary};struct Result:Decodable{let version:Int;let permissionId:String;let policies:[PersonalMediaPolicy]}
  let result=try JSONDecoder().decode(Result.self,from:try await request(credentials,body:JSONEncoder().encode(Body(permissionId:permission.id,expected:permission.expected))))
  guard result.version==1,result.permissionId==permission.id,result.policies.count<=32,Set(result.policies.map(\.id)).count==result.policies.count else{throw PersonalSummaryError.invalid}
  for policy in result.policies{try policy.validate(permission:permission,deviceId:credentials.deviceID)};return result.policies
 }
 public func prepare(credentials:DeviceCredentials,original:PersonalMediaUpload,policy:PersonalMediaPolicy,permission:PersonalInputPermission)async throws->PersonalMediaUploadStatus{
  try policy.validate(permission:permission,deviceId:credentials.deviceID);guard original.policyId==policy.id else{throw PersonalSummaryError.invalid}
  struct Body:Encodable{let action="prepare";let input:PersonalMediaUpload;let expected:PersonalInputBoundary}
  let value=try statusValue(await request(credentials,body:JSONEncoder().encode(Body(input:original,expected:permission.expected))));try value.assertOriginal(original);return value
 }
 public func status(credentials:DeviceCredentials,sessionId:String,originalBoundary:PersonalInputBoundary)async throws->PersonalMediaUploadStatus{
  try originalBoundary.validate();guard UUID(uuidString:sessionId) != nil else{throw PersonalSummaryError.invalid};struct Body:Encodable{let action="status";let id:String;let expected:PersonalInputBoundary}
  let result=try statusValue(await request(credentials,body:JSONEncoder().encode(Body(id:sessionId,expected:originalBoundary))));guard result.id==sessionId else{throw PersonalSummaryError.invalid};return result
 }
 public func statusByRequest(credentials:DeviceCredentials,original:PersonalMediaUpload,originalBoundary:PersonalInputBoundary)async throws->PersonalMediaUploadStatus{
  try originalBoundary.validate();guard UUID(uuidString:original.requestId) != nil else{throw PersonalSummaryError.invalid};struct Body:Encodable{let action="status";let requestId:String;let expected:PersonalInputBoundary}
  let value=try statusValue(await request(credentials,body:JSONEncoder().encode(Body(requestId:original.requestId,expected:originalBoundary))));try value.assertOriginal(original);return value
 }
 public func upload(credentials:DeviceCredentials,session:PersonalMediaUploadStatus,original:PersonalMediaUpload,policy:PersonalMediaPolicy,permission:PersonalInputPermission,bytes:Data)async throws->PersonalMediaUploadStatus{
  try policy.validate(permission:permission,deviceId:credentials.deviceID);try session.assertOriginal(original);guard session.state=="pending",original.policyId==policy.id,original.manifest.parts.count==1,let part=original.manifest.parts.first,bytes.count==part.byteLength,bytes.count<=policy.upload.maxItemBytes,SHA256.hash(data:bytes).map({String(format:"%02x",$0)}).joined()==part.sha256 else{throw PersonalSummaryError.invalid}
  let result=try statusValue(await request(credentials,body:bytes,session:session,boundary:permission.expected));try result.assertOriginal(original);guard result.id==session.id,result.attachmentId==session.attachmentId else{throw PersonalSummaryError.invalid};return result
 }
 private func statusValue(_ bytes:Data)throws->PersonalMediaUploadStatus{let result=try JSONDecoder().decode(PersonalMediaUploadStatus.self,from:bytes);guard UUID(uuidString:result.id) != nil,UUID(uuidString:result.attachmentId) != nil,result.revision>0,result.attachmentRevision>0,["pending","ready","unknown","deleted"].contains(result.state),result.disclosure=="not_authorized" else{throw PersonalSummaryError.invalid};return result}
 private func request(_ credentials:DeviceCredentials,body:Data,session original:PersonalMediaUploadStatus?=nil,boundary:PersonalInputBoundary?=nil)async throws->Data {
  try Task.checkCancellation();guard body.count <= (original == nil ? 32768:16777216) else{throw PersonalSummaryError.oversized}
  let endpoint=try DeviceEndpoint(credentials.endpoint);var url=endpoint.url(path:"/v3/device/personal/media")
  if let original{guard UUID(uuidString:original.id) != nil,original.revision>0,boundary != nil else{throw PersonalSummaryError.invalid};var components=URLComponents(url:url,resolvingAgainstBaseURL:false)!;components.queryItems=[URLQueryItem(name:"id",value:original.id),URLQueryItem(name:"revision",value:String(original.revision))];url=components.url!}
  let configuration=URLSessionConfiguration.ephemeral;configuration.urlCache=nil;configuration.httpCookieStorage=nil;configuration.httpShouldSetCookies=false;configuration.timeoutIntervalForRequest=30;configuration.timeoutIntervalForResource=120
  let session=URLSession(configuration:configuration,delegate:NoMediaRedirect(),delegateQueue:nil);defer{session.invalidateAndCancel()}
  var request=URLRequest(url:url);request.httpMethod=original == nil ? "POST":"PUT";request.httpBody=body;request.setValue(original == nil ? "application/json":"application/octet-stream",forHTTPHeaderField:"Content-Type");request.setValue("Bearer \(credentials.token)",forHTTPHeaderField:"Authorization");request.setValue(credentials.deviceID,forHTTPHeaderField:"x-octo-device-id");request.setValue("no-store",forHTTPHeaderField:"Cache-Control")
  if let boundary{request.setValue(String(data:try JSONEncoder().encode(boundary),encoding:.utf8),forHTTPHeaderField:"x-anyvia-personal-boundary")}
  let (stream,response)=try await session.bytes(for:request);guard let http=response as? HTTPURLResponse,http.statusCode==200 else{throw PersonalSummaryError.unavailable((response as? HTTPURLResponse)?.statusCode ?? 0)};guard response.expectedContentLength<=65536 else{throw PersonalSummaryError.oversized}
  var data=Data();for try await byte in stream{try Task.checkCancellation();guard data.count<65536 else{throw PersonalSummaryError.oversized};data.append(byte)};return data
 }
}
