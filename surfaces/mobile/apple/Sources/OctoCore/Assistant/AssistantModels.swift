import Foundation

public struct AssistantItem: Decodable, Sendable {
    public let ref: Int
    public let kind: String
    public let title: String
    public let status: String
}

public struct AssistantConfirmation: Decodable, Sendable {
    public let id: String
    public let prompt: String
}

public struct AssistantReply: Decodable, Sendable {
    public let type: String
    public let conversation_id: String
    public let turn_id: String
    public let status: String
    public let intent: String?
    public let text: String
    public let speech: String?
    public let items: [AssistantItem]?
    public let confirmation: AssistantConfirmation?
    public let error: AssistantErrorBody?
    public let replayed: Bool?

    public var spoken: String { Self.spoken(speech: speech, text: text) }

    public static func spoken(speech: String?, text: String) -> String {
        if let speech, !speech.isEmpty { return truncateUtf8(speech, 300) }
        return truncateUtf8(text, 300)
    }
}

public struct AssistantActionResult: Decodable, Sendable {
    public let type: String
    public let conversation_id: String
    public let turn_id: String
    public let confirmation_id: String
    public let status: String
    public let text: String
    public let speech: String?
    public let code: String?
    public var spoken: String { AssistantReply.spoken(speech: speech, text: text) }
}

public struct AssistantErrorBody: Decodable, Sendable {
    public let code: String
    public let message: String?
}

public enum AssistantClientError: Error, Sendable, Equatable {
    case unpaired
    case timeout
    case unauthorized
    case forbidden
    case rateLimited
    case failed(code: String, message: String)
    case transport
}

public func truncateUtf8(_ text: String, _ maxBytes: Int) -> String {
    if text.lengthOfBytes(using: .utf8) <= maxBytes { return text }
    var out = ""
    var bytes = 0
    let ellipsis = "…".lengthOfBytes(using: .utf8)
    for character in text {
        let size = String(character).lengthOfBytes(using: .utf8)
        if bytes + size + ellipsis > maxBytes { break }
        out.append(character)
        bytes += size
    }
    return out + "…"
}
