import Foundation

/** This journal is a local crash boundary, not authority. The Gateway rechecks all original permissions. */
public actor PersonalInputOutbox {
    public struct Item: Codable, Sendable {
        public let permission: PersonalInputPermission
        public let original: PersonalInputSubmission
        public let endpoint: String
        public let deviceID: String
        public var state: String
    }
    private let storage: EncryptedInputDraftStore
    public init(storage: EncryptedInputDraftStore) { self.storage=storage }
    private func scope(_ credentials: DeviceCredentials) throws -> String {
        _ = try DeviceEndpoint(credentials.endpoint)
        return String(decoding:try JSONEncoder().encode(["device-input-outbox/1",credentials.endpoint,credentials.deviceID]),as:UTF8.self)
    }
    public func prepare(id: UUID, permission: PersonalInputPermission, draftRevision: Int, text: String, credentials: DeviceCredentials) async throws -> Item {
        let original=try PersonalInputSubmission(permission:permission,draftId:id,draftRevision:draftRevision,text:text)
        let value=Item(permission:permission,original:original,endpoint:credentials.endpoint,deviceID:credentials.deviceID,state:"ready")
        _ = try await storage.save(id:id,originalScope:scope(credentials),payload:JSONEncoder().encode(value),expectedRevision:nil)
        return value
    }
    public func load(id: UUID, credentials: DeviceCredentials) async throws -> Item? {
        guard let stored=try await storage.load(id:id,originalScope:scope(credentials)) else { return nil }
        var value=try JSONDecoder().decode(Item.self,from:stored.payload)
        guard value.original.draftId == id.uuidString.lowercased(),value.endpoint == credentials.endpoint,value.deviceID == credentials.deviceID,["ready","submitting","unknown","observed"].contains(value.state) else { throw PersonalSummaryError.invalid }
        if value.state == "submitting" { value.state="unknown" }
        return value
    }
    public func sendOnce(id: UUID, credentials: DeviceCredentials) async throws -> PersonalInputReceipt {
        try Task.checkCancellation()
        let originalScope=try scope(credentials)
        guard let stored=try await storage.load(id:id,originalScope:originalScope) else { throw PersonalSummaryError.invalid }
        var value=try JSONDecoder().decode(Item.self,from:stored.payload)
        guard value.state == "ready", value.original.draftId == id.uuidString.lowercased(),value.endpoint == credentials.endpoint,value.deviceID == credentials.deviceID else { throw InputDraftStorageError.stale }
        try value.permission.validate()
        value.state="submitting"
        // CAS commits before any request bytes. Concurrent scenes cannot both claim a ready draft.
        let revision=try await storage.save(id:id,originalScope:originalScope,payload:JSONEncoder().encode(value),expectedRevision:stored.revision)
        do {
            try Task.checkCancellation()
            let receipt=try await PersonalInputClient().submit(credentials:credentials,original:value.original,permission:value.permission)
            value.state="observed"
            _ = try await storage.save(id:id,originalScope:originalScope,payload:JSONEncoder().encode(value),expectedRevision:revision)
            return receipt
        } catch {
            // Even a local timeout cannot prove the remote request did not execute. No resend here.
            value.state="unknown"
            _ = try? await storage.save(id:id,originalScope:originalScope,payload:JSONEncoder().encode(value),expectedRevision:revision)
            throw error
        }
    }
    public func reconcile(id: UUID, credentials: DeviceCredentials) async throws -> PersonalInputReceipt {
        guard let value=try await load(id:id,credentials:credentials),value.state != "ready" else { throw InputDraftStorageError.stale }
        return try await PersonalInputClient().status(credentials:credentials,original:value.original,originalBoundary:value.permission.expected)
    }
}
