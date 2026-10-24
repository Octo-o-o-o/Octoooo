#if os(iOS)
import SwiftUI
import AVFoundation
import OctoCore

/// On-device transcript stays in review memory until explicit insertion into the original encrypted draft.
struct PersonalVoiceDraftPane: View {
 @ObservedObject var store: SurfaceStore
 let onEdit: () -> Void
 var prominent = false
 @Environment(\.scenePhase) private var scenePhase
 @StateObject private var speech=SpeechCapture()
 @State private var capture: Task<Void,Never>?
 @State private var generation=0
 @State private var recording=false
 @State private var finishing=false
 @State private var originalID=UUID()
 @State private var originalText=""
 @State private var reviewed=""
 @State private var status="仅系统本机语音识别；转写先核对，不上传录音或自动发送"
 private func cancel(){generation+=1;capture?.cancel();capture=nil;_ = speech.stop();recording=false;finishing=false;reviewed="";status="本次语音已取消；未修改草稿"}
 private func start(){
  cancel();let ticket=generation;originalID=store.personalInputDraftID;originalText=store.personalInputText;onEdit();recording=true;status="正在申请本机语音与麦克风许可…"
  capture=Task{@MainActor in
   do{try await speech.start(onDeviceOnly:true);guard !Task.isCancelled,generation==ticket,scenePhase == .active else{_ = speech.stop();return};status="正在本机识别；结束后先核对文字";try await Task.sleep(for:.seconds(45));guard generation==ticket else{return};cancel();status="已达到45秒上限；未修改草稿"}
   catch{guard !Task.isCancelled,generation==ticket else{return};_ = speech.stop();recording=false;status="本机识别不可用或许可未授予；未切换远端识别，可继续打字"}
  }
 }
 private func finish(){
  guard recording && !finishing else{return};finishing=true;let ticket=generation
  Task{@MainActor in
   let result=await speech.finish();guard generation==ticket,scenePhase == .active else{return}
   capture?.cancel();capture=nil;recording=false;finishing=false
   guard speech.recognitionFinal && !speech.recognitionFailed && !result.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty && result.utf8.count<=16384 else {status="未获得完整最终转写；未修改草稿";return}
   reviewed=result;status="请核对最终转写，再明确插入原草稿"
  }
 }
 var body: some View {
  VStack(alignment:.leading,spacing:6){
   Text(status).font(.caption)
   Button(action:start){
    Label("开始本机语音草稿",systemImage:"mic.fill")
     .font(prominent ? .title3 : .body)
     .frame(maxWidth:prominent ? .infinity : nil,minHeight:prominent ? 64 : 44)
   }.buttonStyle(.borderedProminent).foregroundStyle(AnyviaTheme.onAccent)
    .accessibilityIdentifier("personal-voice-start")
    .disabled(recording || store.personalInputBusy || store.personalInputHasRequest)
   if recording {Text(speech.liveTranscript).lineLimit(8);HStack{Button("结束并核对最终转写",action:finish).disabled(finishing);Button("取消本次语音",action:cancel)}}
   if !reviewed.isEmpty {
    Text(reviewed)
    Button(store.personalMediaReference == nil ? "将最终转写插入原草稿":"用本图与最终转写另存新草稿"){
     let merged=originalText.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty ? reviewed : originalText+"\n"+reviewed
     guard store.personalInputDraftID==originalID,store.personalInputText==originalText,!store.personalInputHasRequest else{status="原草稿已变化；未覆盖，请重新核对";return}
     guard merged.utf8.count<=16384 else{status="合并内容超过16KiB；未修改原稿";return}
     if store.personalMediaReference != nil{store.continuePersonalImageDraft(merged)}else{store.editPersonalInput(merged)};onEdit();reviewed="";status="已交给本机加密保存；请检查保存状态，再另行选择目标发送"
    }.disabled(store.personalInputBusy)
    Button("丢弃本次转写",action:cancel)
   }
  }.onReceive(NotificationCenter.default.publisher(for:AVAudioSession.interruptionNotification)){_ in cancel();status="音频被系统中断；未修改草稿，不自动继续"}.onReceive(NotificationCenter.default.publisher(for:AVAudioSession.routeChangeNotification)){notification in
    if let raw=notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,AVAudioSession.RouteChangeReason(rawValue:raw) == .oldDeviceUnavailable{cancel();status="原音频设备已断开；请重新开始"}
   }.onChange(of:speech.recognitionFinal){_,final in if final && recording{finish()}}.onChange(of:speech.recognitionFailed){_,failed in if failed && recording{cancel();status="本机识别失败；未修改草稿"}}.onChange(of:scenePhase){_,phase in if phase != .active{cancel()}}.onChange(of:store.personalInputDraftID){_,_ in cancel()}.onDisappear{cancel()}
 }
}
#endif
