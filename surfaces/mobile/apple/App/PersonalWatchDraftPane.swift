import SwiftUI
import OctoCore
#if os(watchOS)
struct PersonalWatchDraftPane:View {
 var embedded = false
 @ObservedObject private var relay=PersonalWatchHandoff.shared
 @Environment(\.scenePhase) private var phase
 @State private var text=""
 var body:some View {
  Group {
   if embedded { content } else { ScrollView { content.padding(12) } }
  }.onChange(of:phase){_,value in if value != .active{text=""}}
 }
 private var content:some View {VStack(alignment:.leading,spacing:12){
  Text("说一句，手机接续").font(.headline)
  TextField("听写或输入原话",text:$text)
  Text("使用系统键盘听写；请核对否定词、数字和目标名称。").font(.caption)
  Text(text).font(.body)
  Button("保存为手表加密草稿"){let original=text;Task{@MainActor in if await relay.save(original),text==original{text=""}}}.disabled(relay.busy||text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty||text.utf8.count>12000)
  Text(relay.status).font(.caption)
  ForEach(relay.records){record in VStack(alignment:.leading){
   Text(record.draft.text).lineLimit(10)
   Text(["local":"仅手表保存","queued":"系统接续队列","received":"手机已保存，用户未打开","opened":"手机已另存草稿"][record.phase] ?? "未知").font(.caption2)
   if ["local","queued"].contains(record.phase){Button(record.phase=="queued" ? "重传同一草稿":"明确接续到配对手机"){relay.transfer(record)}.disabled(relay.busy)}
  }}
  Text("接续记录最多保留24小时；不自动派发、不批准事项。手机收到和用户另存分别记录。").font(.caption2)
 }
 }
}
#elseif os(iOS)
struct PersonalWatchInboxPane:View {
 @ObservedObject var store:SurfaceStore
 @ObservedObject private var relay=PersonalWatchHandoff.shared
 @State private var busy=false
 var body:some View {
  let pending = relay.records.filter { $0.phase != "opened" }
  VStack(alignment:.leading,spacing:12){
   HStack {
    Label("手表接续草稿", systemImage: "applewatch")
     .font(.headline)
     .foregroundStyle(AnyviaTheme.ink)
    Spacer(minLength: 8)
    Button("刷新"){relay.reload()}
     .font(.subheadline)
     .buttonStyle(.borderless)
     .disabled(relay.busy||busy)
   }
   if pending.isEmpty {
    Text("配对手表保存并接续的草稿会显示在这里。")
     .font(.subheadline)
     .foregroundStyle(AnyviaTheme.muted)
   } else {
    ForEach(pending){record in
     VStack(alignment:.leading,spacing:8){
      Text(record.draft.text).font(.subheadline).textSelection(.enabled)
      Button("另存为手机草稿"){
       busy=true
       Task{@MainActor in defer{busy=false};if await store.importWatchDraft(record.draft){await relay.markOpened(record);PersonalDraftEntry.shared.request()}}
      }
      .buttonStyle(.bordered)
      .disabled(busy||store.personalInputBusy)
     }
     .padding(12)
     .frame(maxWidth:.infinity,alignment:.leading)
     .background(AnyviaTheme.inset, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
   }
  }
  .padding(20)
  .frame(maxWidth: .infinity, alignment: .leading)
  .background(AnyviaTheme.card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
  .accessibilityIdentifier("personal-watch-handoff")
 }
}
#endif
