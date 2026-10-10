import Foundation

/** Local encrypted crash journal, not an authorization grant. Never changes a request ID to hide unknown state. */
public actor PersonalMediaOutbox {
 public struct Item:Codable,Sendable {public let original:PersonalMediaUpload;public let reference:LocalInputMediaReference;public let policy:PersonalMediaPolicy;public let permission:PersonalInputPermission;public let endpoint:String;public let deviceID:String;public var state:String;public var session:PersonalMediaUploadStatus?}
 private let storage:EncryptedInputDraftStore
 public init(storage:EncryptedInputDraftStore){self.storage=storage}
 private func scope(_ c:DeviceCredentials)throws->String{_ = try DeviceEndpoint(c.endpoint);return String(decoding:try JSONEncoder().encode(["device-media-outbox/1",c.endpoint,c.deviceID]),as:UTF8.self)}
 public func prepareLocal(reference:LocalInputMediaReference,policy:PersonalMediaPolicy,permission:PersonalInputPermission,credentials:DeviceCredentials)async throws->Item{
  try policy.validate(permission:permission,deviceId:credentials.deviceID);let item=Item(original:try PersonalMediaUpload(reference:reference,policy:policy),reference:reference,policy:policy,permission:permission,endpoint:credentials.endpoint,deviceID:credentials.deviceID,state:"local",session:nil)
  _ = try await storage.save(id:reference.id,originalScope:scope(credentials),payload:JSONEncoder().encode(item),expectedRevision:nil);return item
 }
 public func load(id:UUID,credentials:DeviceCredentials)async throws->Item?{guard let row=try await storage.load(id:id,originalScope:scope(credentials)) else{return nil};let item=try JSONDecoder().decode(Item.self,from:row.payload);guard item.reference.id==id,item.endpoint==credentials.endpoint,item.deviceID==credentials.deviceID,["local","preparing","prepared","uploading","unknown","ready"].contains(item.state) else{throw PersonalSummaryError.invalid};return item}
 public func prepareRemoteOnce(id:UUID,credentials:DeviceCredentials)async throws->Item{
  let originalScope=try scope(credentials);guard let row=try await storage.load(id:id,originalScope:originalScope),var value=try await load(id:id,credentials:credentials),value.state=="local" else{throw InputDraftStorageError.stale}
  value.state="preparing";let revision=try await storage.save(id:id,originalScope:originalScope,payload:JSONEncoder().encode(value),expectedRevision:row.revision)
  do{let session=try await PersonalMediaClient().prepare(credentials:credentials,original:value.original,policy:value.policy,permission:value.permission);value.session=session;value.state="prepared";_ = try await storage.save(id:id,originalScope:originalScope,payload:JSONEncoder().encode(value),expectedRevision:revision);return value}catch{value.state="unknown";_ = try? await storage.save(id:id,originalScope:originalScope,payload:JSONEncoder().encode(value),expectedRevision:revision);throw error}
 }
 public func uploadOnce(id:UUID,credentials:DeviceCredentials,bytes:Data)async throws->Item{
  let originalScope=try scope(credentials);guard let row=try await storage.load(id:id,originalScope:originalScope),var value=try await load(id:id,credentials:credentials),value.state=="prepared",let original=value.session else{throw InputDraftStorageError.stale}
  value.state="uploading";let revision=try await storage.save(id:id,originalScope:originalScope,payload:JSONEncoder().encode(value),expectedRevision:row.revision)
  do{let session=try await PersonalMediaClient().upload(credentials:credentials,session:original,original:value.original,policy:value.policy,permission:value.permission,bytes:bytes);value.session=session;value.state=session.state=="ready" ? "ready":"unknown";_ = try await storage.save(id:id,originalScope:originalScope,payload:JSONEncoder().encode(value),expectedRevision:revision);return value}catch{value.state="unknown";_ = try? await storage.save(id:id,originalScope:originalScope,payload:JSONEncoder().encode(value),expectedRevision:revision);throw error}
 }
 public func reconcile(id:UUID,credentials:DeviceCredentials)async throws->PersonalMediaUploadStatus{guard let value=try await load(id:id,credentials:credentials),value.state != "local" else{throw InputDraftStorageError.stale};if let session=value.session{let observed=try await PersonalMediaClient().status(credentials:credentials,sessionId:session.id,originalBoundary:value.permission.expected);try observed.assertOriginal(value.original);return observed};return try await PersonalMediaClient().statusByRequest(credentials:credentials,original:value.original,originalBoundary:value.permission.expected)}
}
