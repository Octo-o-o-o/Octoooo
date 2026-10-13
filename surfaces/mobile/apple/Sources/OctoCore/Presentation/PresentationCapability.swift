import Foundation

public enum PresentationCapability {
    public static let contract = "anyvia.presentation/1"
    public static func cloudSpeechAllowed(channel: String) -> Bool { channel == "device" }
    public static let watchAudio = "unsupported"
    public static let watchAvatar = "static"
}
