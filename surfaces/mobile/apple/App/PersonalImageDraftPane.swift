#if os(iOS)
import SwiftUI
import UniformTypeIdentifiers

struct PersonalImageDraftPane:View {
 @ObservedObject var store:SurfaceStore
 let permissionID:String
 let onEdit:()->Void
 @State private var importing=false
 @State private var uploadConsent=false
 @State private var policyID=""
 var body:some View {
  VStack(alignment:.leading,spacing:8){
   Text("图片先保存在本机。导入时转为最长边 1024 像素、去除原元数据的 JPEG；后续核对和授权均对应转换后的图片。不会自动识别、上传或发送。").font(.caption)
   Text(store.personalMediaStatus).font(.caption)
   if let ref=store.personalMediaReference {Text("原图片 \(ref.byteLength) 字节 · \(ref.sha256.prefix(12)) · 草稿版本 \(ref.draftRevision)").font(.caption2)}
   Button("选择一张本机图片"){importing=true;onEdit()}.disabled(store.personalInputBusy || store.personalInputHasRequest || store.personalMediaBusy || store.personalMediaReference != nil)
   Button("恢复本稿原图片"){store.restorePersonalMedia()}.disabled(store.personalMediaBusy || store.personalInputBusy)
   if store.personalMediaReference != nil {
    Button("读取此输入范围的上传许可"){store.refreshPersonalMediaPolicies(permissionID:permissionID);policyID="";uploadConsent=false}.disabled(permissionID.isEmpty || store.personalMediaBusy || !store.connected)
    Picker("原上传许可",selection:$policyID){Text("请选择").tag("");ForEach(store.personalMediaPolicies,id:\.id){policy in Text("图片上限 \(policy.upload.maxItemBytes) 字节，截止 \(Date(timeIntervalSince1970:policy.expiresAt/1000).formatted())").tag(policy.id)}}
    Toggle("我明确允许将这张转换后的图片上传到本节点；不代表允许交给 Agent",isOn:$uploadConsent)
    Button("按原许可上传一次"){store.uploadPersonalMedia(permissionID:permissionID,policyID:policyID);uploadConsent=false}.disabled(!uploadConsent || policyID.isEmpty || store.personalMediaBusy || store.personalMediaUpload != nil || !store.connected)
    Button("只读核对原上传"){store.reconcilePersonalMedia()}.disabled(store.personalMediaBusy || !store.connected)
    Text("上传后，请在可信 Owner 页面分别批准本机处理读取和精确接收实例披露，再回到这里核对原范围。此页面不会代替本人授予这两项权限。").font(.caption)
    Button("读取这张图片的已批准接收范围"){store.refreshPersonalMediaContexts(permissionID:permissionID)}.disabled(store.personalMediaBusy || store.personalMediaUpload?.state != "ready" || !store.connected)
    Picker("已批准的图片接收范围",selection:$store.personalMediaContextID){Text("尚未选择").tag("");ForEach(store.personalMediaContexts,id:\.id){context in Text("\(context.recipientId) · \(context.processingPurpose)").tag(context.id)}}
    Text("选择范围后，使用下方发送按钮提交文字和原图片。授权失效时整体拒绝，不会悄悄去掉图片只发文字。").font(.caption)
   }
  }.fileImporter(isPresented:$importing,allowedContentTypes:[.png,.jpeg]){result in
   switch result{case .success(let url):store.importPersonalImage(url);case .failure:break}
  }.onChange(of:permissionID){_,_ in policyID="";uploadConsent=false;store.clearPersonalMediaAuthority()}.onDisappear{uploadConsent=false}
 }
}
#endif
