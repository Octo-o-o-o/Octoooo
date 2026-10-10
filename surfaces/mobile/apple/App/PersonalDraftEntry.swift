#if os(iOS)
import AppIntents
import SwiftUI

/// App-process route hint only: no text, token, endpoint, grant or background action.
@MainActor final class PersonalDraftEntry: ObservableObject {
 static let shared=PersonalDraftEntry()
 @Published private(set) var pending: UUID?
 private(set) var opensDraft=true
 @Published private(set) var kind="draft"
 func request(opensDraft:Bool=true,kind:String="draft"){self.opensDraft=opensDraft;self.kind=opensDraft ? kind:"pending";pending=UUID()}
 func consume(_ id:UUID){if pending==id{pending=nil}}
}
struct OpenPersonalDraftIntent: AppIntent {
 static var title: LocalizedStringResource { "打开本机草稿" }
 static var description: IntentDescription { IntentDescription("打开 Anyvia 本机加密草稿进行编辑；不会录音、发送、读取远端资料或批准动作。") }
 // App-only source: never compiled into the Intents extension or watchOS.
 static var openAppWhenRun: Bool { true }
 static var authenticationPolicy: IntentAuthenticationPolicy { .requiresAuthentication }
 @MainActor func perform() async throws -> some IntentResult {
  PersonalDraftEntry.shared.request()
  return .result()
 }
}
struct OpenPersonalPendingIntent: AppIntent {
 static var title: LocalizedStringResource { "打开待回应与共享摘要" }
 static var description: IntentDescription { IntentDescription("解锁并打开 Anyvia，重新查询本人授予此设备的摘要；不批准、不发送。") }
 static var openAppWhenRun: Bool { true }
 static var authenticationPolicy: IntentAuthenticationPolicy { .requiresAuthentication }
 @MainActor func perform() async throws -> some IntentResult {
  PersonalDraftEntry.shared.request(opensDraft:false)
  return .result()
 }
}
struct OpenPersonalVoiceDraftIntent:AppIntent {
 static var title:LocalizedStringResource { "打开语音草稿" }
 static var description:IntentDescription {IntentDescription("解锁并打开本机语音草稿；前台明确开始录音，核对最终文字后另行发送。")}
 static var openAppWhenRun:Bool {true}
 static var authenticationPolicy:IntentAuthenticationPolicy {.requiresAuthentication}
 @MainActor func perform()async throws->some IntentResult {PersonalDraftEntry.shared.request(kind:"voice");return .result()}
}
struct OpenPersonalCameraDraftIntent:AppIntent {
 static var title:LocalizedStringResource { "打开相机草稿" }
 static var description:IntentDescription {IntentDescription("解锁并打开图文草稿；前台明确拍摄，核对图片后另行授权上传。")}
 static var openAppWhenRun:Bool {true}
 static var authenticationPolicy:IntentAuthenticationPolicy {.requiresAuthentication}
 @MainActor func perform()async throws->some IntentResult {PersonalDraftEntry.shared.request(kind:"camera");return .result()}
}
#endif
