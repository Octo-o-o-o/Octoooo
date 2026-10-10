#if os(iOS) || os(watchOS)
import Foundation
import Combine
import WatchConnectivity
import OctoCore

/// OS-paired relay only. No endpoint, account, permission, case context, or execution credential crosses it.
@MainActor final class PersonalWatchHandoff:NSObject,ObservableObject,WCSessionDelegate {
 static let shared=PersonalWatchHandoff()
 struct Record:Codable,Identifiable,Equatable {var id:UUID{draft.id};let draft:PersonalWatchDraft;var phase:String}
 @Published private(set) var records:[Record]=[]
 @Published private(set) var status="接续只传给已配对手机；手机另行核对目标与授权，不自动发送任务"
 @Published private(set) var busy=false
 private var generation=0
 private var disk:EncryptedInputDraftStore?
 private var foreground=false
 private let namespace="watch-phone-relay/1"
 private func storage()throws->EncryptedInputDraftStore {
  if let disk{return disk}
  let key="anyvia.watch.relay.installation",installation=UserDefaults.standard.string(forKey:key).flatMap(UUID.init(uuidString:)) ?? UUID();UserDefaults.standard.set(installation.uuidString,forKey:key)
  let root=try FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true).appendingPathComponent("AnyviaWatchRelay",isDirectory:true)
  let value=try EncryptedInputDraftStore(directory:root,installationID:installation);disk=value;return value
 }
 private var ids:[UUID] {(UserDefaults.standard.stringArray(forKey:"anyvia.watch.relay.ids") ?? []).compactMap(UUID.init(uuidString:))}
 private func index(_ id:UUID)throws {var values=ids;if !values.contains(id){guard values.count<16 else{throw InputDraftStorageError.capacity};values.append(id)};UserDefaults.standard.set(values.map(\.uuidString),forKey:"anyvia.watch.relay.ids")}
 func activate(){foreground=true;guard WCSession.isSupported() else{status="此设备不支持配对手表接续";return};WCSession.default.delegate=self;WCSession.default.activate();reload()}
 func suspend(){foreground=false;generation+=1;records=[];busy=false}
 func reload(){guard foreground,!busy else{return};generation+=1;let ticket=generation;busy=true
  Task{@MainActor in defer{if ticket==generation{busy=false}};do{let store=try storage();var values:[Record]=[];var retained:[UUID]=[];for id in ids{if let saved=try await store.load(id:id,originalScope:namespace){let record=try JSONDecoder().decode(Record.self,from:saved.payload);guard record.id==id,["local","queued","received","opened"].contains(record.phase) else{throw InputDraftStorageError.malformed};if (try? record.draft.validate()) != nil{values.append(record);retained.append(id)}else{try await store.remove(id:id,originalScope:namespace,expectedRevision:saved.revision)}}};UserDefaults.standard.set(retained.map(\.uuidString),forKey:"anyvia.watch.relay.ids");guard foreground,ticket==generation else{return};records=values}catch{if ticket==generation{status="本机接续记录不可读取；请解锁设备。原加密记录保留。"}}}
 }
 #if os(watchOS)
 func save(_ text:String)async->Bool {guard foreground,!busy else{return false};busy=true;let ticket=generation
  defer{if ticket==generation{busy=false}}
  do{let draft=try PersonalWatchDraft(text:text),record=Record(draft:draft,phase:"local");try index(draft.id);_ = try await storage().save(id:draft.id,originalScope:namespace,payload:JSONEncoder().encode(record),expectedRevision:nil);guard foreground,ticket==generation else{return false};records.append(record);status="已在手表加密保存；请核对后明确接续手机。";return true}catch{if ticket==generation{status="尚未保存；请解锁设备或检查草稿容量（最多16条）。未发送。"};return false}
 }
 func transfer(_ record:Record){guard foreground,!busy,records.contains(record),["local","queued"].contains(record.phase) else{return};busy=true;let ticket=generation
  Task{@MainActor in defer{if ticket==generation{busy=false}};do{
   try record.draft.validate();let session=WCSession.default;guard session.activationState == .activated,session.isCompanionAppInstalled else{status="配对手机端未安装或接续尚未激活；本稿保留。";return}
   let store=try storage();guard let saved=try await store.load(id:record.id,originalScope:namespace),try JSONDecoder().decode(Record.self,from:saved.payload)==record else{throw InputDraftStorageError.stale}
   var queued=record;queued.phase="queued";_ = try await store.save(id:record.id,originalScope:namespace,payload:JSONEncoder().encode(queued),expectedRevision:saved.revision)
   guard foreground,ticket==generation else{return};session.transferUserInfo(["type":"anyvia.watch.draft.v1","packet":try JSONEncoder().encode(record.draft)])
   records=records.map{$0.id==record.id ? queued:$0};status="已交给系统接续队列；尚未证明手机收到或打开。离线可稍后到达。"
  }catch{if ticket==generation{status="接续状态未确定；本稿保留，可明确重传同一草稿标识，不会创建任务。"}}}
 }
 #endif
 #if os(iOS)
 func markOpened(_ record:Record)async{do{let store=try storage();guard let saved=try await store.load(id:record.id,originalScope:namespace) else{return};var current=try JSONDecoder().decode(Record.self,from:saved.payload);guard current.draft==record.draft else{return};current.phase="opened";_ = try await store.save(id:record.id,originalScope:namespace,payload:JSONEncoder().encode(current),expectedRevision:saved.revision);records=records.map{$0.id==record.id ? current:$0};ack(record.id,phase:"opened");status="已另存手机本机草稿；尚未向Agent发送。"}catch{status="手机草稿已保留，接续回执尚未记录；没有自动发送任务。"}}
 private func ack(_ id:UUID,phase:String){guard WCSession.default.activationState == .activated else{return};WCSession.default.transferUserInfo(["type":"anyvia.watch.receipt.v1","id":id.uuidString,"phase":phase])}
 private func receive(_ data:Data)async{do{let draft=try PersonalWatchDraft.decode(data),store=try storage();try index(draft.id);if let old=try await store.load(id:draft.id,originalScope:namespace){let record=try JSONDecoder().decode(Record.self,from:old.payload);guard record.draft==draft else{throw InputDraftStorageError.stale};ack(draft.id,phase:record.phase=="opened" ? "opened":"received");return};let record=Record(draft:draft,phase:"received");_ = try await store.save(id:draft.id,originalScope:namespace,payload:JSONEncoder().encode(record),expectedRevision:nil);ack(draft.id,phase:"received");if foreground{records.append(record);status="收到手表接续；请本人查看原话并明确另存为新草稿，不覆盖现有草稿。"}}catch{if foreground{status="接续未保存：本机锁定、容量不足、过期或原标识不一致。请保留手表原稿。"}}}
 nonisolated func sessionDidBecomeInactive(_ session:WCSession){}
 nonisolated func sessionDidDeactivate(_ session:WCSession){Task{@MainActor in self.suspend();WCSession.default.activate()}}
 #endif
 nonisolated func session(_ session:WCSession,activationDidCompleteWith activationState:WCSessionActivationState,error:Error?){let ready=activationState == .activated;Task{@MainActor in if !ready{self.status="配对接续尚未激活；本机草稿保留。"}}}
 nonisolated func session(_ session:WCSession,didReceiveUserInfo userInfo:[String:Any]){
  #if os(iOS)
  guard userInfo["type"] as? String=="anyvia.watch.draft.v1",let data=userInfo["packet"] as? Data,data.count<=20000 else{return};Task{@MainActor in await self.receive(data)}
  #else
  guard userInfo["type"] as? String=="anyvia.watch.receipt.v1",let raw=userInfo["id"] as? String,let id=UUID(uuidString:raw),let phase=userInfo["phase"] as? String,["received","opened"].contains(phase) else{return}
  Task{@MainActor in do{let store=try self.storage();guard let saved=try await store.load(id:id,originalScope:self.namespace) else{return};var record=try JSONDecoder().decode(Record.self,from:saved.payload);guard record.id==id else{return};if record.phase=="opened"{return};record.phase=phase;_ = try await store.save(id:id,originalScope:self.namespace,payload:JSONEncoder().encode(record),expectedRevision:saved.revision);if self.foreground{self.records=self.records.map{$0.id==id ? record:$0};self.status=phase=="opened" ? "手机已另存本机草稿；未证明任务已发送。":"手机已收到并加密保存；尚未由用户打开。"}}catch{}}
  #endif
 }
}
#endif
