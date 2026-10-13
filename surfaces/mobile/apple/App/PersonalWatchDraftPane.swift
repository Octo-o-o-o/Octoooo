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
 var body:some View {VStack(alignment:.leading,spacing:16){
  if relay.records.filter({$0.phase != "opened"}).isEmpty { SurfaceStateCard(symbol:"applewatch",title:"还没有手表草稿",detail:"在配对手表上保存并接续的草稿会来到这里。你核对后，可以另存为手机草稿。") }
  VStack(alignment:.leading,spacing:12){
   Text(relay.status).font(.caption)
   Button("读取本机接续记录"){relay.reload()}.disabled(relay.busy||busy)
   ForEach(relay.records.filter{$0.phase != "opened"}){record in VStack(alignment:.leading){
    Text(record.draft.text).textSelection(.enabled)
    Text("来自配对手表；未绑定空间、事项或工作方。不会合并现有草稿。").font(.caption)
    Button("本人核对并另存为新草稿"){
     busy=true
     Task{@MainActor in defer{busy=false};if await store.importWatchDraft(record.draft){await relay.markOpened(record);PersonalDraftEntry.shared.request()}}
    }.disabled(busy||store.personalInputBusy)
   }}
  }
 }}
}
#endif
