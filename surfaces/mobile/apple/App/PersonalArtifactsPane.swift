#if os(iOS)
import SwiftUI
import PDFKit
import UniformTypeIdentifiers
import OctoCore
struct PersonalArtifactsPane:View {
 @ObservedObject var store:SurfaceStore
 @Environment(\.scenePhase) private var phase
 @State private var expanded=true
 @State private var feedback=""
 @State private var page=0
 @State private var systemPreview=false
 var body:some View {
  DisclosureGroup("本人共享的成果版本",isExpanded:$expanded){
   VStack(alignment:.leading,spacing:12){
    if store.personalArtifacts.isEmpty {
     SurfaceStateCard(symbol: "doc.richtext", title: "还没有共享的成果", detail: "你明确共享给此设备的成果版本会显示在这里。")
    }
    Text(store.personalArtifactStatus).font(.caption)
    Button("重新读取精确成果授权"){feedback="";page=0;store.refreshPersonalArtifacts()}.disabled(!store.connected)
    ForEach(store.personalArtifacts){artifact in
     VStack(alignment:.leading){Text(artifact.title);Text("\(artifact.fileName) · \(artifact.byteLength) 字节 · 版本 \(artifact.versionId.prefix(8))").font(.caption);Button("读取这个版本"){feedback="";page=0;store.readPersonalArtifact(artifact)}}
    }
    if let artifact=store.personalArtifactSelected,let bytes=store.personalArtifactBytes {
     Text("来源：\(artifact.sourceKind) / \(artifact.sourceControl)").font(.caption)
     if artifact.mimeType.hasPrefix("image/"),let image=UIImage(data:bytes){Image(uiImage:image).resizable().scaledToFit().frame(maxHeight:480)}
     else if artifact.mimeType=="application/pdf",let document=PDFDocument(data:bytes),document.pageCount>0 {
      Stepper("第 \(page+1) / \(document.pageCount) 页",value:$page,in:0...max(0,document.pageCount-1))
      if let image=document.page(at:min(page,document.pageCount-1))?.thumbnail(of:CGSize(width:900,height:1200),for:.mediaBox){Image(uiImage:image).resizable().scaledToFit().accessibilityLabel("PDF第\(page+1)页静态预览")}
      Text("PDF按页面静态显示；链接、表单和脚本不执行").font(.caption)
     }
     else if artifact.mimeType.hasPrefix("text/"),let text=String(data:bytes,encoding:.utf8){ScrollView{Text(String(text.prefix(200000))).textSelection(.enabled).frame(maxWidth:.infinity,alignment:.leading)}.frame(maxHeight:420);if text.count>200000{Text("仅显示前200000字符；完整内容请在可信电脑查看").font(.caption)}}
     else {Text("这个文件已核对原版本；此格式请在可信电脑查看，未执行文件或内嵌内容。")}
     if ["application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/vnd.openxmlformats-officedocument.presentationml.presentation","application/msword","application/vnd.ms-excel","application/vnd.ms-powerpoint","application/pdf","text/plain"].contains(artifact.mimeType){
      Button("用系统应用查看或保存这个原文件"){systemPreview=true}
      Text("将原文件内容交给您选择的系统应用；该应用可能保留副本。").font(.caption)
     }
     if artifact.caseId != nil {
      TextField("对这个原版本的反馈",text:$feedback,axis:.vertical)
      Button("保存带原版本标识的反馈草稿"){store.draftPersonalArtifactFeedback(artifact,instruction:feedback);feedback=""}
       .disabled(feedback.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || store.personalInputBusy)
      Text("只创建本机草稿。请在下方明确选择原事项和工作方的独立输入授权后发送；成果读取授权不包含修改或验收。").font(.caption)
     }
    }
   }.padding(.vertical,8)
  }.sheet(isPresented:$systemPreview){if let artifact=store.personalArtifactSelected,let bytes=store.personalArtifactBytes{PersonalArtifactSystemView(artifact:artifact,bytes:bytes)}}
  .onChange(of:phase){_,value in if value != .active {store.clearPersonalArtifacts();feedback=""}}
   .onChange(of:expanded){_,value in if !value {store.clearPersonalArtifacts();feedback=""}}
   .onChange(of:store.connected){_,value in if !value{store.clearPersonalArtifacts();feedback=""}}
   .task(id:store.personalArtifactSelected?.grantId){
    guard let original=store.personalArtifactSelected else{return}
    let remaining=max(0,original.expiresAt/1000-Date().timeIntervalSince1970)
    do{try await Task.sleep(for:.seconds(remaining));guard store.personalArtifactSelected==original else{return};store.clearPersonalArtifacts();feedback=""}catch{}
   }
   .onDisappear{store.clearPersonalArtifacts()}
 }
}
private struct PersonalArtifactSystemView:UIViewControllerRepresentable {
 let artifact:PersonalDeviceArtifact
 let bytes:Data
 func makeUIViewController(context:Context)->UIActivityViewController {UIActivityViewController(activityItems:[Item(artifact:artifact,bytes:bytes)],applicationActivities:nil)}
 func updateUIViewController(_ view:UIActivityViewController,context:Context){}
 @MainActor private final class Item:NSObject,UIActivityItemSource {
  let artifact:PersonalDeviceArtifact;let bytes:Data
  init(artifact:PersonalDeviceArtifact,bytes:Data){self.artifact=artifact;self.bytes=bytes}
  nonisolated func activityViewControllerPlaceholderItem(_ controller:UIActivityViewController)->Any {Data() as NSData}
  nonisolated func activityViewController(_ controller:UIActivityViewController,itemForActivityType type:UIActivity.ActivityType?)->Any? {guard (try? artifact.validateBytes(bytes)) != nil else{return nil};return bytes as NSData}
  nonisolated func activityViewController(_ controller:UIActivityViewController,dataTypeIdentifierForActivityType type:UIActivity.ActivityType?)->String {UTType(mimeType:artifact.mimeType)?.identifier ?? UTType.data.identifier}
  nonisolated func activityViewController(_ controller:UIActivityViewController,subjectForActivityType type:UIActivity.ActivityType?)->String {artifact.fileName}
 }
}
#endif
