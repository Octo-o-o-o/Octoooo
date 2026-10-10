import Foundation
import CryptoKit
import Security
import Darwin

public protocol InputDraftKeyProvider: Sendable { func key(installationID: UUID) throws -> SymmetricKey }
public enum InputDraftStorageError: Error { case lockedOrUnavailable, malformed, stale, oversized, capacity, busy }
/** Separate key from device/Owner bearer. No synchronization or migration to another device. */
public struct AppleInputDraftKeyProvider: InputDraftKeyProvider {
    public init() {}
    public func key(installationID: UUID) throws -> SymmetricKey {
        #if os(iOS) || os(watchOS)
        let query: [String: Any] = [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"org.anyvia.local-input-draft.v1",kSecAttrAccount as String:installationID.uuidString.lowercased(),kSecAttrSynchronizable as String:false]
        var result: CFTypeRef?
        let status = SecItemCopyMatching((query.merging([kSecReturnData as String:true,kSecMatchLimit as String:kSecMatchLimitOne]) { _, b in b }) as CFDictionary, &result)
        if status == errSecSuccess { guard let data=result as? Data, data.count==32 else { throw InputDraftStorageError.malformed }; return SymmetricKey(data:data) }
        guard status == errSecItemNotFound else { throw InputDraftStorageError.lockedOrUnavailable }
        var material=Data(count:32)
        guard material.withUnsafeMutableBytes({ SecRandomCopyBytes(kSecRandomDefault,32,$0.baseAddress!) }) == errSecSuccess else { throw InputDraftStorageError.lockedOrUnavailable }
        let add=query.merging([kSecAttrAccessible as String:kSecAttrAccessibleWhenUnlockedThisDeviceOnly,kSecValueData as String:material]) { _, b in b }
        let added=SecItemAdd(add as CFDictionary,nil)
        if added == errSecDuplicateItem { return try key(installationID:installationID) }
        guard added == errSecSuccess else { throw InputDraftStorageError.lockedOrUnavailable }
        return SymmetricKey(data:material)
        #else
        // Desktop DP keychain needs the signed trusted host; never silently fall back to a login keychain.
        throw InputDraftStorageError.lockedOrUnavailable
        #endif
    }
}
public struct LocalInputDraftSnapshot: Sendable { public let revision:Int; public let payload:Data }
/** Actor plus nonblocking cross-process CAS lock. Original scope never silently advances. */
public actor EncryptedInputDraftStore {
    private struct Envelope: Codable { let version:Int;let revision:Int;let payload:Data }
    private let directory:URL
    private let installationID:UUID
    private let keys:any InputDraftKeyProvider
    private let limit=2*1024*1024
    public init(directory:URL,installationID:UUID,keys:any InputDraftKeyProvider = AppleInputDraftKeyProvider()) throws {
        self.directory=directory;self.installationID=installationID;self.keys=keys
        try FileManager.default.createDirectory(at:directory,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
        guard (try directory.resourceValues(forKeys:[.isSymbolicLinkKey])).isSymbolicLink == false else { throw InputDraftStorageError.malformed }
        var excluded=directory;var values=URLResourceValues();values.isExcludedFromBackup=true;try excluded.setResourceValues(values)
    }
    // App extensions and multiple store instances must share the same app-container directory.
    // Never unlink this stable lock inode: doing so would let concurrent processes hold different locks.
    private func acquireLock() throws -> Int32 {
        let path=directory.appendingPathComponent(".draft-cas.lock").path
        let fd=Darwin.open(path,O_RDWR|O_CREAT|O_NOFOLLOW|O_CLOEXEC,mode_t(0o600))
        guard fd >= 0 else { throw InputDraftStorageError.lockedOrUnavailable }
        var metadata=stat()
        guard fstat(fd,&metadata)==0,(metadata.st_mode & mode_t(S_IFMT))==mode_t(S_IFREG),metadata.st_nlink==1 else {
            Darwin.close(fd);throw InputDraftStorageError.malformed
        }
        guard flock(fd,LOCK_EX|LOCK_NB)==0 else {Darwin.close(fd);throw InputDraftStorageError.busy}
        return fd
    }
    private func releaseLock(_ fd:Int32) { _=flock(fd,LOCK_UN);Darwin.close(fd) }
    private func file(_ id:UUID)->URL { directory.appendingPathComponent(id.uuidString.lowercased()+".aead",isDirectory:false) }
    private func aad(_ id:UUID,_ originalScope:String)throws->Data {
        guard !originalScope.isEmpty,originalScope.utf8.count<=4096 else { throw InputDraftStorageError.malformed }
        return try JSONEncoder().encode(["anyvia-native-input-draft/1",installationID.uuidString.lowercased(),id.uuidString.lowercased(),originalScope])
    }
    private func read(_ id:UUID,_ scope:String)throws->Envelope? {
        let url=file(id);guard FileManager.default.fileExists(atPath:url.path) else{return nil}
        let values=try url.resourceValues(forKeys:[.isSymbolicLinkKey,.isRegularFileKey,.fileSizeKey])
        guard values.isSymbolicLink==false,values.isRegularFile==true,let size=values.fileSize,size<=limit*2 else {throw InputDraftStorageError.oversized}
        guard let stream=InputStream(url:url) else {throw InputDraftStorageError.malformed};stream.open();defer{stream.close()}
        var sealed=Data(),buffer=[UInt8](repeating:0,count:16384)
        while true {let count=stream.read(&buffer,maxLength:buffer.count);if count<0{throw stream.streamError ?? InputDraftStorageError.malformed};if count==0{break};guard sealed.count+count<=limit*2 else{throw InputDraftStorageError.oversized};sealed.append(contentsOf:buffer.prefix(count))}
        let bytes=try AES.GCM.open(AES.GCM.SealedBox(combined:sealed),using:keys.key(installationID:installationID),authenticating:aad(id,scope))
        let value=try JSONDecoder().decode(Envelope.self,from:bytes);guard value.version==1,value.revision>0,value.payload.count<=limit else{throw InputDraftStorageError.malformed};return value
    }
    public func load(id:UUID,originalScope:String)throws->LocalInputDraftSnapshot? {let fd=try acquireLock();defer{releaseLock(fd)};return try read(id,originalScope).map{LocalInputDraftSnapshot(revision:$0.revision,payload:$0.payload)}}
    public func save(id:UUID,originalScope:String,payload:Data,expectedRevision:Int?)throws->Int {
        let fd=try acquireLock();defer{releaseLock(fd)}
        guard payload.count<=limit else{throw InputDraftStorageError.oversized}
        let prior=try read(id,originalScope);guard prior?.revision==expectedRevision else{throw InputDraftStorageError.stale}
        if prior==nil {guard try FileManager.default.contentsOfDirectory(at:directory,includingPropertiesForKeys:nil).filter{$0.pathExtension=="aead"}.count<64 else{throw InputDraftStorageError.capacity}}
        guard (prior?.revision ?? 0)<Int.max else{throw InputDraftStorageError.stale};let revision=(prior?.revision ?? 0)+1
        let bytes=try JSONEncoder().encode(Envelope(version:1,revision:revision,payload:payload))
        guard let encrypted=try AES.GCM.seal(bytes,using:keys.key(installationID:installationID),authenticating:aad(id,originalScope)).combined else{throw InputDraftStorageError.malformed}
        #if os(iOS) || os(watchOS)
        try encrypted.write(to:file(id),options:[.atomic,.completeFileProtection])
        #else
        try encrypted.write(to:file(id),options:.atomic)
        #endif
        try FileManager.default.setAttributes([.posixPermissions:0o600],ofItemAtPath:file(id).path)
        return revision
    }
    public func remove(id:UUID,originalScope:String,expectedRevision:Int)throws {
        let fd=try acquireLock();defer{releaseLock(fd)}
        guard let value=try read(id,originalScope),value.revision==expectedRevision else{throw InputDraftStorageError.stale}
        try FileManager.default.removeItem(at:file(id))
    }
}
