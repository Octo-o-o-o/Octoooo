import Foundation

public struct PersonalInputBoundary: Codable, Sendable, Equatable {
    public let nodeId: String
    public let authorityEpoch: Int
    public let vaultGeneration: Int
    public let restrictionSequence: Int
    public func validate() throws {
        guard UUID(uuidString: nodeId) != nil, authorityEpoch >= 0, vaultGeneration >= 0, restrictionSequence >= 0 else { throw PersonalSummaryError.invalid }

    }
}
public struct PersonalInputPermission: Codable, Sendable, Equatable {
    public struct ModelTarget: Codable, Sendable, Equatable {
        public struct Billing: Codable, Sendable, Equatable {public let kind:String; public let priceVersion:String; public let expiresAt:Double; public let maxRequests:Int; public let maxInputTokens:Int; public let maxOutputTokens:Int; public let maxCostMicros:Int}
        public let kind:String; public let providerId:String; public let modelId:String; public let variant:String; public let origin:String; public let path:String; public let recipientId:String; public let credentialReferenceDigest:String; public let accountEvidence:String; public let billing:Billing
    }
    public struct Target: Codable, Sendable, Equatable {
        public let modelTarget:ModelTarget?
        public let hostId: String; public let connectionId: String; public let connectionRevision: Int; public let connectionEpoch: Int; public let provider: String
    }
    public struct CaseScope: Codable, Sendable, Equatable {
        public let caseId: String; public let caseRevision: Int; public let controlGeneration: Int; public let hardConstraintsRevision: Int
    }
    public struct Cost: Codable, Sendable, Equatable {
        public let maxRequests: Int; public let maxCostMicros: Int; public let costUnit: String
    }
    public let id: String; public let revision: Int; public let label: String; public let spaceId: String
    public let expected: PersonalInputBoundary; public let target: Target; public let caseScope: CaseScope
    public let expiresAt: Double; public let maxSubmissions: Int; public let perSubmission: Cost
    public let allowedParts:[String]?
    public func validate(now: Date = Date()) throws {
        try expected.validate()
        if let allowedParts {guard !allowedParts.isEmpty,allowedParts.count<=3,Set(allowedParts).count==allowedParts.count,allowedParts.allSatisfy({["text","transcript","image"].contains($0)}) else{throw PersonalSummaryError.invalid}}
        guard UUID(uuidString:id) != nil, revision > 0, !label.isEmpty, label.utf8.count <= 256,
              !spaceId.isEmpty, spaceId.utf8.count <= 128, UUID(uuidString:target.connectionId) != nil,
              !target.hostId.isEmpty, target.hostId.utf8.count <= 200, target.connectionRevision > 0, target.connectionEpoch >= 0,
              ["claude","opencode"].contains(target.provider), UUID(uuidString:caseScope.caseId) != nil,
              caseScope.caseRevision > 0, caseScope.controlGeneration >= 0, caseScope.hardConstraintsRevision >= 0,
              expiresAt.isFinite, expiresAt > now.timeIntervalSince1970 * 1000, (1...32).contains(maxSubmissions),
              perSubmission.maxRequests == 1, (1...1_000_000).contains(perSubmission.maxCostMicros)
        else { throw PersonalSummaryError.invalid }
        if let model=target.modelTarget {
            guard target.provider == "opencode", model.kind == "anthropic_messages_v1", model.providerId == "anthropic", model.modelId == "claude-haiku-4-5-20251001", model.variant == "default", model.origin == "https://api.anthropic.com", model.path == "/v1/messages", !model.recipientId.isEmpty, model.credentialReferenceDigest.count == 64, model.billing.kind == "api_usd", model.billing.expiresAt > now.timeIntervalSince1970*1000, model.billing.maxRequests == 1, model.billing.maxInputTokens == 200000, (1...64000).contains(model.billing.maxOutputTokens), model.billing.maxCostMicros == 400000+5*model.billing.maxOutputTokens, perSubmission.costUnit == "USD-micro", perSubmission.maxCostMicros == model.billing.maxCostMicros else {throw PersonalSummaryError.invalid}
        } else if perSubmission.costUnit != "prompt-request" || perSubmission.maxCostMicros != 1_000_000 {throw PersonalSummaryError.invalid}
    }
}
/** Persist this exact identity before sending. A lost response permits status only, never a new request ID. */
public struct PersonalInputSubmission: Codable, Sendable, Equatable {
    public struct Route: Codable, Sendable, Equatable { public let hostId: String; public let connectionId: String }
    public let id: String; public let permissionId: String; public let requestId: String; public let draftId: String
    public struct Media:Codable,Sendable,Equatable {public let contextId:String;public let sessionIds:[String];public init(contextId:String,sessionIds:[String])throws{guard UUID(uuidString:contextId) != nil,(1...8).contains(sessionIds.count),Set(sessionIds).count==sessionIds.count,sessionIds.allSatisfy({UUID(uuidString:$0) != nil}) else{throw PersonalSummaryError.invalid};self.contextId=contextId;self.sessionIds=sessionIds}}
    public let draftRevision: Int; public let text: String; public let route: Route; public let media:Media?
    public init(permission: PersonalInputPermission, draftId: UUID, draftRevision: Int, text: String, media:Media? = nil) throws {
        try permission.validate()
        if media != nil && (permission.allowedParts?.contains("image") != true || permission.target.provider != "opencode"){throw PersonalSummaryError.invalid}
        self.media=media
        guard draftRevision > 0, !text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty, text.utf8.count <= 16384 else { throw PersonalSummaryError.invalid }
        id=UUID().uuidString.lowercased(); requestId=UUID().uuidString.lowercased(); permissionId=permission.id
        self.draftId=draftId.uuidString.lowercased(); self.draftRevision=draftRevision; self.text=text
        route=Route(hostId:permission.target.hostId,connectionId:permission.target.connectionId)
    }
}
public struct PersonalMediaContextOption:Codable,Sendable,Equatable {public let id:String;public let digest:String;public let expiresAt:Double;public let recipientId:String;public let instanceEpoch:String;public let processingPurpose:String;public let byteLength:Int}
public struct PersonalMediaContextPage:Decodable,Sendable {public let version:Int;public let permissionId:String;public let draftId:String;public let draftRevision:Int;public let options:[PersonalMediaContextOption];public let nextAfter:String?}
public struct PersonalInputReceipt: Decodable, Sendable, Equatable {
    public let version: Int; public let requestId: String; public let submissionId: String; public let permissionId: String
    public let state: String; public let dispatchId: String?; public let execution: String
    public func validate(original: PersonalInputSubmission) throws {
        guard version == 1, requestId == original.requestId, submissionId == original.id, permissionId == original.permissionId,
              ["prepared","pending","admitted","acknowledged","unknown","cancelled","failed"].contains(state),
              dispatchId == nil || dispatchId == original.id, execution == "not_attested" else { throw PersonalSummaryError.invalid }
    }
}
private final class NoInputRedirect: NSObject, URLSessionTaskDelegate, Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) { completionHandler(nil) }
}
/** Paired TLS endpoint only. The catalog is explicit Owner permission, never a general execution capability. */
public struct PersonalInputClient: Sendable {
    public init() {}
    public func catalog(credentials: DeviceCredentials) async throws -> [PersonalInputPermission] {
        struct Body: Encodable { let action = "catalog" }
        struct Result: Decodable { let version: Int; let permissions: [PersonalInputPermission] }
        let value = try JSONDecoder().decode(Result.self,from:try await request(credentials,JSONEncoder().encode(Body())))
        guard value.version == 1, value.permissions.count <= 32, Set(value.permissions.map(\.id)).count == value.permissions.count else { throw PersonalSummaryError.invalid }
        for permission in value.permissions { try permission.validate() }
        return value.permissions
    }
    public func mediaContexts(credentials:DeviceCredentials,permission:PersonalInputPermission,draftID:UUID,draftRevision:Int,sessionIDs:[String],after:String?=nil)async throws->PersonalMediaContextPage {
        try permission.validate();guard permission.allowedParts?.contains("image")==true,draftRevision>0,(1...8).contains(sessionIDs.count),Set(sessionIDs).count==sessionIDs.count,sessionIDs.allSatisfy({UUID(uuidString:$0) != nil}),(after?.utf8.count ?? 0)<=128 else{throw PersonalSummaryError.invalid}
        struct Input:Encodable{let permissionId:String;let draftId:String;let draftRevision:Int;let sessionIds:[String];let after:String?};struct Body:Encodable{let action="mediaContexts";let input:Input;let expected:PersonalInputBoundary}
        let result=try JSONDecoder().decode(PersonalMediaContextPage.self,from:try await request(credentials,JSONEncoder().encode(Body(input:Input(permissionId:permission.id,draftId:draftID.uuidString.lowercased(),draftRevision:draftRevision,sessionIds:sessionIDs,after:after),expected:permission.expected))))
        guard result.version==1,result.permissionId==permission.id,result.draftId==draftID.uuidString.lowercased(),result.draftRevision==draftRevision,result.options.count<=16,Set(result.options.map(\.id)).count==result.options.count,(result.nextAfter?.utf8.count ?? 0)<=128 else{throw PersonalSummaryError.invalid}
        for option in result.options{guard !option.id.isEmpty,option.id.utf8.count<=128,option.digest.count==64,option.digest.allSatisfy({$0.isHexDigit}),option.expiresAt>Date().timeIntervalSince1970*1000,option.expiresAt<=permission.expiresAt,option.recipientId.hasPrefix("provider-media:"),UUID(uuidString:option.instanceEpoch) != nil,option.byteLength>0,option.byteLength<=16777216 else{throw PersonalSummaryError.invalid}}
        return result
    }
    public func submit(credentials: DeviceCredentials, original: PersonalInputSubmission, permission: PersonalInputPermission) async throws -> PersonalInputReceipt {
        try permission.validate()
        guard original.permissionId == permission.id, original.route.hostId == permission.target.hostId, original.route.connectionId == permission.target.connectionId else { throw PersonalSummaryError.invalid }
        struct Body: Encodable { let action = "submit"; let input: PersonalInputSubmission; let expected: PersonalInputBoundary }
        let result=try JSONDecoder().decode(PersonalInputReceipt.self,from:try await request(credentials,JSONEncoder().encode(Body(input:original,expected:permission.expected))))
        try result.validate(original:original); return result
    }
    public func status(credentials: DeviceCredentials, original: PersonalInputSubmission, originalBoundary: PersonalInputBoundary) async throws -> PersonalInputReceipt {
        try originalBoundary.validate()
        struct Body: Encodable { let action = "status"; let requestId: String; let expected: PersonalInputBoundary }
        let result=try JSONDecoder().decode(PersonalInputReceipt.self,from:try await request(credentials,JSONEncoder().encode(Body(requestId:original.requestId,expected:originalBoundary))))
        try result.validate(original:original); return result
    }
    private func request(_ credentials: DeviceCredentials,_ body: Data) async throws -> Data {
        try Task.checkCancellation()
        guard body.count <= 32768 else { throw PersonalSummaryError.oversized }
        let endpoint=try DeviceEndpoint(credentials.endpoint),configuration=URLSessionConfiguration.ephemeral
        configuration.urlCache=nil; configuration.httpCookieStorage=nil; configuration.httpShouldSetCookies=false
        configuration.timeoutIntervalForRequest=15; configuration.timeoutIntervalForResource=20
        let session=URLSession(configuration:configuration,delegate:NoInputRedirect(),delegateQueue:nil)
        defer { session.invalidateAndCancel() }
        var request=URLRequest(url:endpoint.url(path:"/v3/device/personal/input")); request.httpMethod="POST"; request.httpBody=body
        request.setValue("application/json",forHTTPHeaderField:"Content-Type"); request.setValue("Bearer \(credentials.token)",forHTTPHeaderField:"Authorization")
        request.setValue(credentials.deviceID,forHTTPHeaderField:"x-octo-device-id"); request.setValue("no-store",forHTTPHeaderField:"Cache-Control")
        let (bytes,response)=try await session.bytes(for:request)
        guard let http=response as? HTTPURLResponse,http.statusCode == 200 else { throw PersonalSummaryError.unavailable((response as? HTTPURLResponse)?.statusCode ?? 0) }
        guard http.expectedContentLength <= 65536 else { throw PersonalSummaryError.oversized }
        var data=Data(); for try await byte in bytes { try Task.checkCancellation(); guard data.count<65536 else { throw PersonalSummaryError.oversized }; data.append(byte) }
        return data
    }
}
