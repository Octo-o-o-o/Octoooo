#if os(iOS)
import AppIntents
import SwiftUI

/// App-process route hint only: no text, token, endpoint, grant or background action.
@MainActor final class PersonalDraftEntry: ObservableObject {
 static let shared=PersonalDraftEntry()
 @Published private(set) var pending: UUID?
 func request(){pending=UUID()}
 func consume(_ id:UUID){if pending==id{pending=nil}}
}
struct OpenPersonalDraftIntent: AppIntent {
 static var title: LocalizedStringResource { "打开本机草稿" }
 static var description: IntentDescription { IntentDescription("打开 Anyvia 本机加密草稿进行编辑；不会录音、发送、读取远端资料或批准动作。") }
 // App-only source: never compiled into the Intents extension or watchOS.
 static var openAppWhenRun: Bool { true }
 @MainActor func perform() async throws -> some IntentResult {
  PersonalDraftEntry.shared.request()
  return .result()
 }
}
#endif
