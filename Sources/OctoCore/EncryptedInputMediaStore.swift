import Foundation
import CryptoKit

public struct LocalInputMediaReference: Codable, Sendable, Equatable {
 public let id:UUID; public let draftID:UUID; public let draftRevision:Int
 public let mimeType:String; public let byteLength:Int; public let sha256:String
}
/** Uses the real device-local draft key provider through a dedicated encrypted store.
 Manifest is published last. No network/upload or implicit recipient permission. */
public actor EncryptedInputMediaStore {
 private struct Chunk:Codable {let id:UUID;let size:Int;let sha256:String}
 private struct Manifest:Codable {let version:Int;let reference:LocalInputMediaReference;let chunks:[Chunk]}
 private let storage:EncryptedInputDraftStore
 private let chunkSize=1024*1024
 public init(storage:EncryptedInputDraftStore){self.storage=storage}
 private func hash(_ data:Data)->String {SHA256.hash(data:data).map{String(format:"%02x",$0)}.joined()}
 private func scope(_ original:String,_ id:UUID,_ role:String)throws->String {
  guard !original.isEmpty,original.utf8.count<=2048 else{throw InputDraftStorageError.malformed}
  return String(data:try JSONEncoder().encode(["anyvia-native-media/1",original,id.uuidString.lowercased(),role]),encoding:.utf8)!
 }
 public func save(originalScope:String,draftID:UUID,draftRevision:Int,mimeType:String,bytes:Data)async throws->LocalInputMediaReference {
  guard draftRevision>0,["image/jpeg","image/png","audio/wav"].contains(mimeType),!bytes.isEmpty,bytes.count<=16*1024*1024 else{throw InputDraftStorageError.oversized}
  let id=UUID();var chunks:[Chunk]=[]
  do {
   for offset in stride(from:0,to:bytes.count,by:chunkSize){try Task.checkCancellation();let chunkID=UUID();var block=bytes.subdata(in:offset..<min(bytes.count,offset+chunkSize));defer{block.resetBytes(in:0..<block.count)}
    let revision=try await storage.save(id:chunkID,originalScope:scope(originalScope,id,"chunk:\(chunks.count)"),payload:block,expectedRevision:nil)
    guard revision==1 else{throw InputDraftStorageError.stale};chunks.append(Chunk(id:chunkID,size:block.count,sha256:hash(block)))
   }
   try Task.checkCancellation()
   let ref=LocalInputMediaReference(id:id,draftID:draftID,draftRevision:draftRevision,mimeType:mimeType,byteLength:bytes.count,sha256:hash(bytes))
   let encoded=try JSONEncoder().encode(Manifest(version:1,reference:ref,chunks:chunks))
   guard try await storage.save(id:id,originalScope:scope(originalScope,id,"manifest"),payload:encoded,expectedRevision:nil)==1 else{throw InputDraftStorageError.stale}
   return ref
  }catch {for (index,chunk) in chunks.enumerated(){try? await storage.remove(id:chunk.id,originalScope:scope(originalScope,id,"chunk:\(index)"),expectedRevision:1)};throw error}
 }
 public func load(originalScope:String,reference:LocalInputMediaReference)async throws->Data {
  guard reference.byteLength>0,reference.byteLength<=16*1024*1024,let saved=try await storage.load(id:reference.id,originalScope:scope(originalScope,reference.id,"manifest")),saved.revision==1 else{throw InputDraftStorageError.malformed}
  let manifest=try JSONDecoder().decode(Manifest.self,from:saved.payload)
  guard manifest.version==1,manifest.reference==reference,manifest.chunks.count==(reference.byteLength+chunkSize-1)/chunkSize else{throw InputDraftStorageError.malformed}
  var result=Data();var seen=Set<UUID>()
  do{for (index,entry) in manifest.chunks.enumerated(){try Task.checkCancellation();guard seen.insert(entry.id).inserted,let snapshot=try await storage.load(id:entry.id,originalScope:scope(originalScope,reference.id,"chunk:\(index)")),snapshot.revision==1 else{throw InputDraftStorageError.malformed}
    var block=snapshot.payload;defer{block.resetBytes(in:0..<block.count)}
    guard block.count==min(chunkSize,reference.byteLength-result.count),block.count==entry.size,hash(block)==entry.sha256 else{throw InputDraftStorageError.malformed};result.append(block)
   };guard result.count==reference.byteLength,hash(result)==reference.sha256 else{throw InputDraftStorageError.malformed};return result
  }catch{result.resetBytes(in:0..<result.count);throw error}
 }
}
