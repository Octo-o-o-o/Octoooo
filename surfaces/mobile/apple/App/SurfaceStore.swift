import Foundation
import CryptoKit
import Combine
import OctoCore

private final class NoRedirectDelegate: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

enum SurfaceLinkPhase: String { case unpaired, connecting, verifying, pairing, reconnecting, ready, failed, revoked }

@MainActor final class SurfaceStore: ObservableObject {
    @Published var personalArtifacts:[PersonalDeviceArtifact]=[]
    @Published var personalArtifactStatus="仅展示本人明确授予此设备的精确成果版本"
    @Published var personalArtifactBytes:Data?
    @Published var personalArtifactSelected:PersonalDeviceArtifact?
    private var personalArtifactTask:Task<Void,Never>?
    private var personalArtifactSerial=0
    func clearPersonalArtifacts(){personalArtifactSerial+=1;personalArtifactTask?.cancel();personalArtifactTask=nil;personalArtifacts=[];personalArtifactBytes=nil;personalArtifactSelected=nil}
    func refreshPersonalArtifacts(){
     clearPersonalArtifacts();guard connected,!isMock,!readonly,let binding=credentials else{return};let ticket=personalArtifactSerial,epoch=session
     personalArtifactTask=Task{[weak self] in guard let self else{return};do{let values=try await PersonalArtifactClient().catalog(credentials:binding);guard !Task.isCancelled,ticket==self.personalArtifactSerial,epoch==self.session else{return};self.personalArtifacts=values;self.personalArtifactStatus=values.isEmpty ? "本人尚未明确授予此设备成果版本读取":"请选择本人共享的确切版本；不代表已验收或允许修改"}catch{if ticket==self.personalArtifactSerial{self.personalArtifactStatus="成果授权不可用；请重新核对本人授权或节点解锁状态"}}}
    }
    func readPersonalArtifact(_ artifact:PersonalDeviceArtifact){
     guard connected,!isMock,!readonly,let binding=credentials,personalArtifacts.contains(artifact) else{return};personalArtifactTask?.cancel();personalArtifactSerial+=1;let ticket=personalArtifactSerial,epoch=session;personalArtifactBytes=nil;personalArtifactSelected=nil
     personalArtifactTask=Task{[weak self] in guard let self else{return};do{let bytes=try await PersonalArtifactClient().download(credentials:binding,artifact:artifact);guard !Task.isCancelled,ticket==self.personalArtifactSerial,epoch==self.session else{return};self.personalArtifactSelected=artifact;self.personalArtifactBytes=bytes;self.personalArtifactStatus="已核对精确版本的文件长度和SHA256；查看不等于验收"}catch{if ticket==self.personalArtifactSerial{self.personalArtifactStatus="原成果版本无法读取或已撤销；没有切换到其他版本"}}}
    }
    func draftPersonalArtifactFeedback(_ artifact:PersonalDeviceArtifact,instruction:String){
     guard !readonly,!isMock,!personalInputBusy,artifact.caseId != nil,personalArtifactSelected==artifact,!instruction.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,instruction.utf8.count<=8192 else{return}
     // New draft only. The user must separately select a precise case/target input permission.
     newPersonalInputDraft()
     let id=personalInputDraftID
     Task{@MainActor in
      await personalInputTask?.value
      guard personalInputDraftID==id,!personalInputHasRequest else{return}
      editPersonalInput("针对成果 \(artifact.artifactId) 的原版本 \(artifact.versionId)，SHA256 \(artifact.sha256)，事项 \(artifact.caseId!)。反馈：\n"+instruction)
     }
    }
    func importWatchDraft(_ packet:PersonalWatchDraft)async->Bool {
     guard !readonly,!isMock,!personalInputBusy else{return false}
     do {try packet.validate();guard personalInputDraftIDs.contains(packet.id)||personalInputDraftIDs.count<64 else{throw InputDraftStorageError.capacity}
      clearPersonalInput();personalInputBusy=true;let ticket=personalInputSerial
      await personalDraftWrite?.value
      let (storage,_)=try inputStorage(),bytes=Data(packet.text.utf8)
      if let existing=try await storage.load(id:packet.id,originalScope:"unbound-local-text/1"){guard existing.payload==bytes else{throw InputDraftStorageError.stale}}
      else{_ = try await storage.save(id:packet.id,originalScope:"unbound-local-text/1",payload:bytes,expectedRevision:nil)}
      var history=personalInputDraftIDs;if !history.contains(packet.id){history.append(packet.id)};UserDefaults.standard.set(history.map(\.uuidString),forKey:"anyvia.native.input.history")
      guard ticket==personalInputSerial else{return false}
      UserDefaults.standard.set(packet.id.uuidString,forKey:"anyvia.native.input.active");personalInputBusy=false;openPersonalInput();return true
     }catch{personalInputBusy=false;personalInputStatus="手表原稿未能另存；现有草稿未覆盖。请解锁或检查原稿标识。";return false}
    }
    private func mediaStorage() throws -> (EncryptedInputMediaStore,EncryptedInputDraftStore,PersonalMediaOutbox) {
        _ = try inputStorage()
        guard let value=UserDefaults.standard.string(forKey:"anyvia.native.input.installation"),let installation=UUID(uuidString:value) else{throw InputDraftStorageError.malformed}
        let root=try FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true).appendingPathComponent("AnyviaInput",isDirectory:true)
        return (EncryptedInputMediaStore(storage:try EncryptedInputDraftStore(directory:root.appendingPathComponent("media"),installationID:installation)),try EncryptedInputDraftStore(directory:root.appendingPathComponent("media-index"),installationID:installation),PersonalMediaOutbox(storage:try EncryptedInputDraftStore(directory:root.appendingPathComponent("media-upload"),installationID:installation)))
    }
    func clearPersonalMediaAuthority(){personalMediaSerial+=1;personalMediaTask?.cancel();personalMediaTask=nil;personalMediaBusy=false;personalMediaPolicies=[];personalMediaContexts=[];personalMediaContextID="";personalMediaUpload=nil}
    private func clearPersonalMedia(){clearPersonalMediaAuthority();personalMediaReference=nil;personalMediaPreview=nil;personalMediaStatus="原图片仍保留在本机；不会自动上传或发送"}
    func restorePersonalMedia(){guard !personalMediaBusy,!personalInputBusy else{return};openPersonalInput()}
    #if os(iOS)
    func importPersonalImage(_ url:URL){
        do {
            let access=url.startAccessingSecurityScopedResource();defer{if access{url.stopAccessingSecurityScopedResource()}}
            let values=try url.resourceValues(forKeys:[.isRegularFileKey,.fileSizeKey]);guard values.isRegularFile==true,let size=values.fileSize,size>0,size<=16*1024*1024 else{throw InputDraftStorageError.oversized}
            importPersonalImageData(try Data(contentsOf:url))
        } catch { personalMediaStatus="图片无法读取；请重新选取不超过16MiB的JPEG/PNG。未上传。" }
    }
    func importPersonalImageData(_ input:Data){
        guard !readonly,!isMock,!personalInputHasRequest,!personalMediaBusy,personalMediaReference==nil else{return}
        let id=personalInputDraftID,ticket=personalMediaSerial;personalMediaBusy=true;personalMediaStatus="正在本机转换并加密保存…"
        personalMediaTask=Task{[weak self] in guard let self else{return};do{
            await self.personalDraftWrite?.value;try Task.checkCancellation()
            let (draft,_)=try self.inputStorage();let draftRevision:Int
            if let saved=try await draft.load(id:id,originalScope:"unbound-local-text/1"){draftRevision=saved.revision}else{draftRevision=try await draft.save(id:id,originalScope:"unbound-local-text/1",payload:Data(),expectedRevision:nil)}
            guard !input.isEmpty,input.count<=16*1024*1024 else{throw InputDraftStorageError.oversized}
            var bytes=try PersonalImagePreparation.normalize(input);defer{bytes.resetBytes(in:0..<bytes.count)}
            try Task.checkCancellation();guard self.personalMediaSerial==ticket,self.personalInputDraftID==id else{throw InputDraftStorageError.stale}
            let (media,index,_)=try self.mediaStorage();let reference=try await media.save(originalScope:"unbound-local-image/1",draftID:id,draftRevision:draftRevision,mimeType:"image/jpeg",bytes:bytes)
            _ = try await index.save(id:id,originalScope:"unbound-local-image/1",payload:JSONEncoder().encode(reference),expectedRevision:nil)
            guard !Task.isCancelled,self.personalMediaSerial==ticket,self.personalInputDraftID==id else{return};self.personalMediaReference=reference;self.personalMediaPreview=bytes;self.personalMediaStatus="已保存转换后图片；未上传。原文字版本已固定，修改内容请新建草稿。"
        }catch{if self.personalMediaSerial==ticket{self.personalMediaStatus="图片未完成导入；未上传，原稿保留"}};if self.personalMediaSerial==ticket{self.personalMediaBusy=false}}
    }
    #endif
    func continuePersonalImageDraft(_ text:String){
     guard !readonly,!isMock,!personalInputBusy,!personalInputHasRequest,!personalMediaBusy,let original=personalMediaReference,!text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,text.utf8.count<=16384,personalInputDraftIDs.count<64 else{return}
     let ticket=personalMediaSerial;personalMediaBusy=true
     personalMediaTask=Task{[weak self] in guard let self else{return};do{
      let (media,index,_)=try self.mediaStorage(),(draft,_)=try self.inputStorage();var bytes=try await media.load(originalScope:"unbound-local-image/1",reference:original);defer{bytes.resetBytes(in:0..<bytes.count)}
      let id=UUID();let revision=try await draft.save(id:id,originalScope:"unbound-local-text/1",payload:Data(text.utf8),expectedRevision:nil)
      let ref=try await media.save(originalScope:"unbound-local-image/1",draftID:id,draftRevision:revision,mimeType:original.mimeType,bytes:bytes)
      _ = try await index.save(id:id,originalScope:"unbound-local-image/1",payload:JSONEncoder().encode(ref),expectedRevision:nil)
      var history=self.personalInputDraftIDs;history.append(id);UserDefaults.standard.set(history.map(\.uuidString),forKey:"anyvia.native.input.history")
      guard !Task.isCancelled,self.personalMediaSerial==ticket else{return}
      UserDefaults.standard.set(id.uuidString,forKey:"anyvia.native.input.active");self.personalMediaBusy=false;self.openPersonalInput()
     }catch{if self.personalMediaSerial==ticket{self.personalMediaBusy=false;self.personalMediaStatus="补充后的图文稿尚未保存；原图文稿保留，未发送"}}}
    }
    func refreshPersonalMediaPolicies(permissionID:String){
        guard connected,!isMock,!personalMediaBusy,let binding=credentials,let permission=personalInputPermissions.first(where:{$0.id==permissionID}) else{return}
        let ticket=personalMediaSerial,epoch=session;personalMediaBusy=true;personalMediaTask=Task{[weak self] in guard let self else{return};do{let values=try await PersonalMediaClient().policies(credentials:binding,permission:permission);guard !Task.isCancelled,self.personalMediaSerial==ticket,self.session==epoch else{return};self.personalMediaPolicies=values;self.personalMediaStatus=values.isEmpty ? "本人尚未批准此设备上传图片":"请选择原上传许可；这不授权 Agent 读取"}catch{if self.personalMediaSerial==ticket{self.personalMediaPolicies=[];self.personalMediaStatus="上传许可不可用；未上传"}};if self.personalMediaSerial==ticket{self.personalMediaBusy=false}}
    }
    func uploadPersonalMedia(permissionID:String,policyID:String){
        guard connected,!isMock,!personalInputHasRequest,!personalMediaBusy,let binding=credentials,let ref=personalMediaReference,let permission=personalInputPermissions.first(where:{$0.id==permissionID}),let policy=personalMediaPolicies.first(where:{$0.id==policyID}) else{return}
        let ticket=personalMediaSerial,epoch=session;personalMediaBusy=true;personalMediaTask=Task{[weak self] in guard let self else{return};do{
            let (media,_,outbox)=try self.mediaStorage();guard try await outbox.load(id:ref.id,credentials:binding)==nil else{throw InputDraftStorageError.stale}
            _ = try await outbox.prepareLocal(reference:ref,policy:policy,permission:permission,credentials:binding);try Task.checkCancellation()
            guard self.personalMediaSerial==ticket,self.session==epoch,self.connected else{throw InputDraftStorageError.stale}
            _ = try await outbox.prepareRemoteOnce(id:ref.id,credentials:binding);try Task.checkCancellation()
            guard self.personalMediaSerial==ticket,self.session==epoch,self.connected else{throw InputDraftStorageError.stale}
            var bytes=try await media.load(originalScope:"unbound-local-image/1",reference:ref);defer{bytes.resetBytes(in:0..<bytes.count)}
            let result=try await outbox.uploadOnce(id:ref.id,credentials:binding,bytes:bytes)
            guard !Task.isCancelled,self.personalMediaSerial==ticket,self.session==epoch else{return};self.personalMediaUpload=result.session;self.personalMediaStatus="原图片上传状态：\(result.state)。尚未向 Agent 披露。"
        }catch{if self.personalMediaSerial==ticket{self.personalMediaStatus="本次上传未取得确定结果；保留原请求，只能核对，不生成新身份重试"}};if self.personalMediaSerial==ticket{self.personalMediaBusy=false}}
    }
    func reconcilePersonalMedia(){
        guard connected,!isMock,!personalMediaBusy,let binding=credentials,let ref=personalMediaReference else{return};let ticket=personalMediaSerial,epoch=session;personalMediaBusy=true
        personalMediaTask=Task{[weak self] in guard let self else{return};do{let outbox=try self.mediaStorage().2;let value=try await outbox.reconcile(id:ref.id,credentials:binding);guard !Task.isCancelled,self.personalMediaSerial==ticket,self.session==epoch else{return};self.personalMediaUpload=value;self.personalMediaStatus="原上传状态：\(value.state)。未自动续传。"}catch{if self.personalMediaSerial==ticket{self.personalMediaStatus="原上传仍不可确认；未创建新请求"}};if self.personalMediaSerial==ticket{self.personalMediaBusy=false}}
    }
    func refreshPersonalMediaContexts(permissionID:String){
        guard connected,!isMock,!personalMediaBusy,let binding=credentials,let ref=personalMediaReference,let upload=personalMediaUpload,upload.state=="ready",let permission=personalInputPermissions.first(where:{$0.id==permissionID}) else{return}
        let ticket=personalMediaSerial,epoch=session;personalMediaBusy=true;personalMediaContextID="";personalMediaContexts=[]
        personalMediaTask=Task{[weak self] in guard let self else{return};do{
            var values:[PersonalMediaContextOption]=[],after:String?;var seen=Set<String>()
            repeat{try Task.checkCancellation();let page=try await PersonalInputClient().mediaContexts(credentials:binding,permission:permission,draftID:ref.draftID,draftRevision:ref.draftRevision,sessionIDs:[upload.id],after:after);values+=page.options;after=page.nextAfter;if let cursor=after{guard seen.insert(cursor).inserted,seen.count<=64 else{throw PersonalSummaryError.invalid}}}while after != nil
            guard !Task.isCancelled,self.personalMediaSerial==ticket,self.session==epoch else{return};self.personalMediaContexts=values;self.personalMediaStatus=values.isEmpty ? "没有与原图片、事项、实例完全一致的有效双授权":"请明确选择原接收范围；仍未派发"
        }catch{if self.personalMediaSerial==ticket{self.personalMediaContexts=[];self.personalMediaStatus="原接收范围不可用；不会去掉图片只发文字"}};if self.personalMediaSerial==ticket{self.personalMediaBusy=false}}
    }
    @Published var personalMediaPreview:Data?
    @Published var personalSummaries: [PersonalDeviceSummary] = []
    @Published var personalSummaryStatus = "尚未读取本人明确共享的事项"
    private var personalSummaryTask: Task<Void, Never>?
    private var personalSummarySerial = 0
    func clearPersonalSummaries() { personalSummarySerial += 1; personalSummaryTask?.cancel(); personalSummaryTask = nil; personalSummaries = []; personalSummaryStatus = "连接后读取本人明确共享的事项" }
    func refreshPersonalSummaries() {
        clearPersonalSummaries()
        guard connected, !isMock, let binding = credentials else { return }
        let epoch = session, serial = personalSummarySerial
        personalSummaryStatus = "正在读取共享范围…"
        personalSummaryTask = Task { [weak self] in
            do {
                let client = PersonalSummaryClient()
                let grants = try await client.catalog(credentials: binding)
                var summaries: [PersonalDeviceSummary] = []
                for grant in grants { try Task.checkCancellation(); summaries.append(try await client.fetch(credentials: binding, grantId: grant)) }
                guard let self, !Task.isCancelled, self.session == epoch, self.personalSummarySerial == serial, self.connected else { return }
                self.personalSummaries = summaries
                self.personalSummaryStatus = summaries.isEmpty ? "本人尚未向此设备共享有效事项" : "只读共享摘要；批准和完整资料请在可信设备继续"
            } catch {
                guard let self, !Task.isCancelled, self.session == epoch, self.personalSummarySerial == serial else { return }
                self.personalSummaries = []; self.personalSummaryStatus = "共享已失效、节点已锁定或连接不可用；请在可信设备核对"
            }
        }
    }
    @Published var personalInputPermissions: [PersonalInputPermission] = []
    @Published var personalMediaReference: LocalInputMediaReference?
    @Published var personalMediaPolicies: [PersonalMediaPolicy] = []
    @Published var personalMediaContexts: [PersonalMediaContextOption] = []
    @Published var personalMediaContextID = ""
    @Published var personalMediaUpload: PersonalMediaUploadStatus?
    @Published var personalMediaBusy = false
    @Published var personalMediaStatus = "图片未选择；不会自动上传"
    private var personalMediaTask: Task<Void,Never>?
    private var personalMediaSerial = 0
    @Published var personalInputText = ""
    @Published var personalInputStatus = "草稿仅保存在本机；发送须另有本人授权"
    @Published var personalInputBusy = false
    @Published var personalInputHasRequest = false
    @Published var personalInputDraftID = UUID()
    private var personalInputRevision: Int?
    private var personalDraftRevisions: [UUID:Int] = [:]
    private var personalInputSerial = 0
    private var personalInputTask: Task<Void,Never>?
    private var personalDraftWrite: Task<Void,Never>?
    private var personalDraftStore: EncryptedInputDraftStore?
    private var personalOutbox: PersonalInputOutbox?
    private func inputStorage() throws -> (EncryptedInputDraftStore,PersonalInputOutbox) {
        if let draft=personalDraftStore,let outbox=personalOutbox { return (draft,outbox) }
        let key="anyvia.native.input.installation"
        let install=UserDefaults.standard.string(forKey:key).flatMap(UUID.init(uuidString:)) ?? UUID()
        UserDefaults.standard.set(install.uuidString,forKey:key)
        let base=try FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true).appendingPathComponent("AnyviaInput",isDirectory:true)
        let draft=try EncryptedInputDraftStore(directory:base.appendingPathComponent("drafts"),installationID:install)
        let outbox=PersonalInputOutbox(storage:try EncryptedInputDraftStore(directory:base.appendingPathComponent("outbox"),installationID:install))
        personalDraftStore=draft;personalOutbox=outbox;return(draft,outbox)
    }
    func clearPersonalInput() {
        clearPersonalMedia()
        personalInputSerial += 1;personalInputTask?.cancel();personalInputTask=nil;personalInputBusy=false
        personalInputText="";personalInputPermissions=[];personalInputHasRequest=false;personalInputRevision=nil
        personalInputStatus="请解锁本机并重新核对原草稿；不会自动发送"
    }
    func openPersonalInput() {
        guard !readonly,!isMock else{return};clearPersonalInput()
        let serial=personalInputSerial,epoch=session
        let id=UserDefaults.standard.string(forKey:"anyvia.native.input.active").flatMap(UUID.init(uuidString:)) ?? UUID()
        UserDefaults.standard.set(id.uuidString,forKey:"anyvia.native.input.active");personalInputDraftID=id
        var history=UserDefaults.standard.stringArray(forKey:"anyvia.native.input.history") ?? [];if !history.contains(id.uuidString){history.append(id.uuidString);UserDefaults.standard.set(history,forKey:"anyvia.native.input.history")}
        personalInputTask=Task { [weak self] in
            guard let self else{return}
            do {
                let (storage,outbox)=try self.inputStorage()
                await self.personalDraftWrite?.value
                let saved=try await storage.load(id:id,originalScope:"unbound-local-text/1")
                let mediaIndex=try self.mediaStorage().1
                let mediaSaved=try await mediaIndex.load(id:id,originalScope:"unbound-local-image/1")
                let mediaRef=try mediaSaved.map{try JSONDecoder().decode(LocalInputMediaReference.self,from:$0.payload)}
                var request:PersonalInputOutbox.Item?
                if let credential=self.credentials { request=try await outbox.load(id:id,credentials:credential) }
                guard !Task.isCancelled,self.personalInputSerial==serial,self.session==epoch else{return}
                var restoredPreview:Data?
                if let mediaRef {restoredPreview=try await self.mediaStorage().0.load(originalScope:"unbound-local-image/1",reference:mediaRef)}
                guard !Task.isCancelled,self.personalInputSerial==serial,self.session==epoch else{return}
                self.personalMediaReference=mediaRef;self.personalMediaPreview=restoredPreview
                self.personalDraftRevisions[id]=saved?.revision;self.personalInputRevision=saved?.revision;self.personalInputText=saved.map{String(decoding:$0.payload,as:UTF8.self)} ?? ""
                self.personalInputHasRequest=request != nil
                self.personalInputStatus=request == nil ? "本机加密草稿；尚未发送" : "已有原请求记录；只能核对原请求，不会自动重发"
            } catch {
                guard self.personalInputSerial==serial else{return};self.personalInputStatus="草稿不可读取（本机锁定或记录异常）；原文件保留，未发送"
            }
        }
    }
    func editPersonalInput(_ text:String) {
        guard !readonly,!personalInputHasRequest,!personalInputBusy,personalMediaReference==nil,text.utf8.count<=16384 else{return}
        personalInputText=text;personalInputStatus="正在加密保存本机草稿…"
        let previous=personalDraftWrite,id=personalInputDraftID,serial=personalInputSerial
        personalDraftWrite=Task { [weak self] in
            await previous?.value;guard let self else{return}
            do {
                let (storage,_)=try self.inputStorage()
                let revision=try await storage.save(id:id,originalScope:"unbound-local-text/1",payload:Data(text.utf8),expectedRevision:self.personalDraftRevisions[id])
                self.personalDraftRevisions[id]=revision
                guard self.personalInputSerial==serial,self.personalInputDraftID==id else{return}
                self.personalInputRevision=revision;self.personalInputStatus="已加密保存到本机；尚未发送"
            } catch { if self.personalInputSerial==serial { self.personalInputStatus="本次修改未能保存；请保持页面并解锁本机后重试，不会发送" } }
        }
    }
    var personalInputDraftIDs: [UUID] { (UserDefaults.standard.stringArray(forKey:"anyvia.native.input.history") ?? []).compactMap(UUID.init(uuidString:)) }
    func selectPersonalInputDraft(_ id:UUID) { guard !personalInputBusy,personalInputDraftIDs.contains(id) else{return};UserDefaults.standard.set(id.uuidString,forKey:"anyvia.native.input.active");openPersonalInput() }
    func newPersonalInputDraft() { guard !personalInputBusy else{return};guard personalInputDraftIDs.count<64 else{personalInputStatus="本机草稿容量已满；原稿保留，不能静默覆盖";return};UserDefaults.standard.set(UUID().uuidString,forKey:"anyvia.native.input.active");openPersonalInput() }
    func refreshPersonalInputPermissions() {
        guard !readonly,!isMock,connected,let binding=credentials else{return}
        let serial=personalInputSerial,epoch=session
        personalInputTask?.cancel();personalInputTask=Task { [weak self] in
            do { let permissions=try await PersonalInputClient().catalog(credentials:binding)
                guard let self,!Task.isCancelled,self.personalInputSerial==serial,self.session==epoch,self.connected else{return}
                self.personalInputPermissions=permissions;self.personalInputStatus=permissions.isEmpty ? "本人尚未向此设备授予任务输入；请在 Owner 页面设置精确范围" : "请选择原授权目标并核对一次请求的费用范围"
            } catch { guard let self,self.personalInputSerial==serial else{return};self.personalInputPermissions=[];self.personalInputStatus="授权不可用或节点已锁定；未发送" }
        }
    }
    func submitPersonalInput(permissionID:String) {
        guard !readonly,!isMock,connected,!personalInputBusy,!personalInputHasRequest,let binding=credentials,
              let permission=personalInputPermissions.first(where:{$0.id==permissionID}) else{return}
        let serial=personalInputSerial,epoch=session,id=personalInputDraftID,text=personalInputText
        personalInputBusy=true;personalInputTask?.cancel()
        personalInputTask=Task { [weak self] in
            guard let self else{return}
            do {
                await self.personalDraftWrite?.value;try Task.checkCancellation()
                let (storage,outbox)=try self.inputStorage()
                guard let saved=try await storage.load(id:id,originalScope:"unbound-local-text/1"),saved.payload==Data(text.utf8) else{throw InputDraftStorageError.stale}
                guard self.personalInputSerial==serial,self.session==epoch,self.connected else{throw InputDraftStorageError.stale}
                var media:PersonalInputSubmission.Media?
                if let ref=self.personalMediaReference {
                    guard ref.draftID==id,ref.draftRevision==saved.revision,let uploaded=self.personalMediaUpload,uploaded.state=="ready",let selected=self.personalMediaContexts.first(where:{$0.id==self.personalMediaContextID}),selected.expiresAt>Date().timeIntervalSince1970*1000 else{throw InputDraftStorageError.stale}
                    media=try PersonalInputSubmission.Media(contextId:selected.id,sessionIds:[uploaded.id])
                }
                _ = try await outbox.prepare(id:id,permission:permission,draftRevision:saved.revision,text:text,credentials:binding,media:media)
                try Task.checkCancellation()
                guard self.personalInputSerial==serial,self.session==epoch,self.connected else{throw InputDraftStorageError.stale}
                self.personalInputHasRequest=true
                let receipt=try await outbox.sendOnce(id:id,credentials:binding)
                guard !Task.isCancelled,self.personalInputSerial==serial,self.session==epoch else{return}
                self.personalInputStatus="原请求：\(receipt.state)。不代表原生任务成功或本人验收。"
            } catch { if self.personalInputSerial==serial { self.personalInputStatus="未取得可确认结果；保留原请求并只读核对，不能自动重发" } }
            if self.personalInputSerial==serial {self.personalInputBusy=false}
        }
    }
    func reconcilePersonalInput() {
        guard !readonly,!isMock,connected,!personalInputBusy,let binding=credentials else{return}
        let serial=personalInputSerial,epoch=session,id=personalInputDraftID;personalInputBusy=true
        personalInputTask?.cancel();personalInputTask=Task { [weak self] in
            guard let self else{return}
            do {let (_,outbox)=try self.inputStorage();let receipt=try await outbox.reconcile(id:id,credentials:binding)
                guard !Task.isCancelled,self.personalInputSerial==serial,self.session==epoch else{return};self.personalInputStatus="原请求：\(receipt.state)。未证明业务完成。"
            }catch{if self.personalInputSerial==serial{self.personalInputStatus="原请求仍不可核对；未创建新请求或重新发送"}}
            if self.personalInputSerial==serial{self.personalInputBusy=false}
        }
    }
    @Published var voiceTaskKey: String?
    @Published var agentConversationID: String?
    @Published var items: [SyncItem] = []
    @Published var consumption: [JSONValue] = []
    @Published var consumptionStatus = "连接后可查看 AI 消耗"
    private var consumptionRequest = 0
    private var consumptionSupported = false
    private var mockConsumptionAvailable = false
    private var helloReceived = false
    private var legacySocketEndpoints: Set<String> = []
    private var negotiatedCapabilities = ["device_profile", "presentation_tiers"]
    func clearConsumption() { consumptionRequest += 1; consumption = []; consumptionStatus = "连接后可查看 AI 消耗" }
    func refreshConsumption(days: Int) async {
        clearConsumption()
        guard !readonly else { consumptionStatus = "请在受信任的手机或电脑查看 AI 消耗"; return }
        guard connected else { return }
        if isMock {
            consumptionStatus = mockConsumptionAvailable ? "合成演示数据" : "演示中没有消耗记录"
            if mockConsumptionAvailable {
                let formatter = ISO8601DateFormatter()
                func day(_ offset: Int) -> String { String(formatter.string(from: Date().addingTimeInterval(Double(offset) * 86400)).prefix(10)) }
                consumption = ["codex", "claude", "cursor"].enumerated().map { index, tool in
                    .object(["tool": .string(tool), "to": .string(day(1)), "days": .array((-29...0).map { offset in
                        .object(["day": .string(day(offset)), "total_tokens": .number(Double((offset + 30) * (index + 1) * 1234)), "reference_cost_microusd": .string(String((offset + 30) * 32000))])
                    })])
                }
            }
            return
        }
        guard consumptionSupported else { consumptionStatus = "当前网关尚不支持 AI 消耗，请更新网关"; return }
        guard scopes.contains("consumption:view") else { consumptionStatus = "尚未授权消耗，请由主人配置工作场景权限与来源"; return }
        let epoch = session, serial = consumptionRequest
        consumptionStatus = "正在读取最近采样…"
        do {
            let value = try JSONDecoder().decode(JSONValue.self, from: await request("/v2/consumption", query: [URLQueryItem(name: "days", value: String([7,30,90].contains(days) ? days : 30))]))
            guard epoch == session, serial == consumptionRequest, connected, scopes.contains("consumption:view"), !Task.isCancelled else { return }
            guard case .array(let facts) = value["facts"] else { throw URLError(.cannotParseResponse) }
            consumption = facts
            consumptionStatus = value["configured"] == .bool(false) ? "尚未连接消耗来源" : facts.isEmpty ? "尚未授权消耗来源" : ""
        } catch {
            guard epoch == session, serial == consumptionRequest, connected, !Task.isCancelled else { return }
            consumption = []; consumptionStatus = "消耗暂不可用，请检查连接与来源授权"
        }
    }
    var presentationReady: Bool { connected && linkPhase == .ready }
    @Published var linkPhase: SurfaceLinkPhase = .unpaired
    @Published var status = "尚未配对"
    @Published var pairingCode: String?
    @Published var pairingInProgress = false
    @Published var pairingCompleted = false
    @Published var scopes: Set<String> = []
    @Published var connected = false { didSet { if !connected { clearPersonalSummaries(); clearPersonalInput() } } }
    @Published var isMock = true
    @Published var attentionNotice = false
    private var attentionSeen: Set<String> = []
    @Published var error: String?
    @Published var lastSync: Date?
    @Published private(set) var lastVerifiedAt: Date?
    @Published var pushStatus = "后台提醒尚未启用"
    @Published var lastEndpoint = UserDefaults.standard.string(forKey: "octoooo.endpoint") ?? ""
    var lastAssistantTurn = ""
    var lastSpeechKind = "reply"
    @Published var speechSerial = 0
    var speechCue: SpeechCue?
    private var speechInbox = SpeechInbox()
    func drainSpeech() -> [SpeechCue] {
        let batch = speechInbox.drain()
        speechCue = batch.last
        return batch
    }
    var connectionEpoch: Int { session }
    private let presentationTransport: URLSession
    var requestNotifications: (() -> Void)?
    var stopNotifications: (() -> Void)?
    var binding: DeviceCredentials? { credentials }
    private var pushOperation: Task<Void, Never>?
    private var pushToken: String?
    private var transport = URLSession(configuration: .ephemeral, delegate: NoRedirectDelegate(), delegateQueue: nil)
    private var cache = SyncCache()
    private var socket: URLSessionWebSocketTask?
    private var receiver: Task<Void, Never>?
    private var poller: Task<Void, Never>?
    private var reconnect: Task<Void, Never>?
    private var reconnectAttempt = 0
    private var connectionDeadline: Task<Void, Never>?
    private var syncing = false
    private var session = 0
    private var credentials: DeviceCredentials?
    private var endpoint: DeviceEndpoint?
    private var pendingID = ""
    private var pairingReceiptAwaitingAuth = false
    #if os(iOS)
    var agentFixture: AgentVoiceFixture?
    #endif
    let readonly: Bool
    let formFactor: String
    init(readonly: Bool = false, formFactor: String = "mobile", presentationSession: URLSession? = nil) {
        self.presentationTransport = presentationSession ?? URLSession(configuration: .ephemeral, delegate: NoRedirectDelegate(), delegateQueue: nil)
        self.readonly = readonly; self.formFactor = formFactor
        isMock = false
        connected = false
        status = "尚未配对"
    }
    var activities: [SyncItem] { items.filter { $0.kind == "activity" } }
    var sources: [SyncItem] { items.filter { $0.kind == "source" } }
    var usage: [SyncItem] { items.filter { $0.kind == "usage" } }
    func mock(state: String = "calm") {
        stop(); isMock = true; status = "合成演示 · 未连接真实来源"; connected = true; linkPhase = .ready
        scopes = readonly ? ["activity:view", "quota:view"] : ["activity:view", "activity:read", "quota:view", "consumption:view"]
        mockConsumptionAvailable = state == "long-content" || state == "attention"
        let stamp = ISO8601DateFormatter().string(from: state == "stale" ? Date().addingTimeInterval(-600) : Date())
        items = [SyncItem(kind:"usage", id:"fixture-usage", value:.object(["provider":.string("Codex"), "account":.string("演示账号"), "window":.string("5 小时"), "value":state == "unknown" ? .null : .number(42), "observed_at":.string(stamp), "stale":.bool(state == "stale")]))]
        if state == "running" || state == "attention" {
            items.append(SyncItem(kind:"source", id:"fixture-source", value:.object(["status":.string(state == "attention" ? "needs_attention" : "running"), "title":.string("合成任务"), "source_observed_at":.string(stamp)])))
        }
        if state == "attention" {
            items.append(SyncItem(kind:"activity", id:"00000000-0000-4000-8000-000000000001", value:.object(["title":.string(readonly ? "有事项待查看" : "设计方案等待查看"), "body":.string(readonly ? "请在手机查看" : "合成来源已完成整理。查看内容后可显式标为已读。"), "status":.string("unread"), "read_at":.null])))
        }
        if state.hasPrefix("project-voice") {
            if state.contains("unbound") {
                items.append(SyncItem(kind:"source", id:"unbound-source-key", value:.object(["status":.string("running"), "title":.string("只读观察任务"), "source_observed_at":.string(stamp)])))
            } else if state.contains("bound") {
                items.append(SyncItem(kind:"source", id:"bound-source-key", value:.object(["status":.string("running"), "title":.string("已绑定任务"), "source_observed_at":.string(stamp)])))
            }
        }
        if ["unpaired", "verifying", "pairing", "offline", "revoked"].contains(state) {
            items = []; scopes = []; connected = false
            linkPhase = ["unpaired":.unpaired, "verifying":.verifying, "pairing":.pairing, "offline":.reconnecting, "revoked":.revoked][state] ?? .unpaired
            status = ["unpaired":"尚未配对", "verifying":"正在验证设备授权", "pairing":"等待主人批准配对", "offline":"连接中断 · 正在重连", "revoked":"授权已失效，请重新配对"][state] ?? "尚未配对"
            if state == "pairing" { pairingCode = "482 719" }
        } else if state == "empty" { items = [] }
        else if state == "no-permission" { items = []; scopes = [] }
        else if state == "long-content" {
            for index in 0..<8 {
                items.append(SyncItem(kind:"source", id:"visual-task-\(index)", value:.object(["status":.string(index % 2 == 0 ? "running" : "needs_attention"), "title":.string("跨设备界面适配与一段很长的项目任务标题，检查窄屏换行和状态完整展示 \(index + 1)"), "source_observed_at":.string(stamp)])))
            }
        }
        lastSync = connected ? Date() : nil
        #if os(iOS)
        agentFixture = AgentVoiceFixture.make(state)
        if let key = agentPendingKey(scope: "global") {
            if state == "project-voice-pending" {
                saveAgentRequest([
                    "request_id": .string("33333333-3333-4333-8333-333333333333"),
                    "project_id": .string("11111111-1111-4111-8111-111111111111"),
                    "workspace_revision": .string("rev-demo"),
                    "text": .string("恢复草稿不要提交"),
                ], key: key)
            } else {
                saveAgentRequest(nil, key: key)
            }
        }
        #endif
    }
    func stop() {
        lastVerifiedAt = nil
        clearPersonalSummaries();
        attentionNotice = false; attentionSeen.removeAll()
        clearConsumption(); consumptionSupported = false; mockConsumptionAvailable = false
        _ = speechInbox.drain()
        speechCue = nil
        connectionDeadline?.cancel(); connectionDeadline = nil
        reconnect?.cancel(); reconnect = nil
        session += 1; transport.invalidateAndCancel(); transport = URLSession(configuration: .ephemeral, delegate: NoRedirectDelegate(), delegateQueue: nil); receiver?.cancel(); poller?.cancel(); socket?.cancel(with:.goingAway, reason:nil)
        receiver = nil; poller = nil; socket = nil; syncing = false; connected = false; linkPhase = .unpaired
        cache.invalidate(); items = []; scopes = []; pairingCode = nil; lastSync = nil
        pairingInProgress = false; pairingCompleted = false; pairingReceiptAwaitingAuth = false
        #if os(iOS)
        agentFixture = nil
        #endif
    }
    func clearPairing() async { await disablePush(clearPairing: true) }
    func cancelPairing() {
        guard pairingInProgress else { return }
        let savedApproval = pairingReceiptAwaitingAuth
        stop(); credentials = nil; endpoint = nil; isMock = false
        status = savedApproval ? "配对已保存，可稍后恢复连接" : "已取消配对"
    }
    func acknowledgePairing() { pairingCompleted = false }
    func disconnect() { agentConversationID = nil; pushToken = nil; stop(); credentials = nil; endpoint = nil; CredentialVault.clear(); status = "已清除本机配对" }
    func restoreIfPaired() {
        guard socket == nil, reconnect == nil else { return }
        if CredentialVault.load() != nil { restore() }
        else { stop(); isMock = false; status = "尚未配对" }
    }
    func rememberEndpoint(_ text: String) {
        lastEndpoint = text
        UserDefaults.standard.set(text, forKey: "octoooo.endpoint")
    }
    func agentPendingKey(scope: String) -> String? {
        if isMock { return "anyvia-agent-pending-mock-\(scope)" }
        guard let credentials else { return nil }
        let source = "\(credentials.endpoint):\(credentials.deviceID):\(credentials.token):\(scope)"
        return "anyvia-agent-pending-" + SHA256.hash(data: Data(source.utf8)).map { String(format: "%02x", $0) }.joined()
    }
    func savedAgentRequest(key: String?) -> [String: JSONValue]? {
        guard let key, let data = UserDefaults.standard.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode([String: JSONValue].self, from: data)
    }
    func saveAgentRequest(_ body: [String: JSONValue]?, key: String?) {
        guard let key else { return }
        if let body, let data = try? JSONEncoder().encode(body) { UserDefaults.standard.set(data, forKey: key) }
        else { UserDefaults.standard.removeObject(forKey: key) }
    }
    func agentRequest(_ path: String, body: [String: JSONValue]? = nil) async throws -> JSONValue {
        #if os(iOS)
        if isMock, let fixture = agentFixture { return try fixture.handle(path, body: body) }
        #endif
        guard let credentials, let endpoint else { throw AssistantClientError.unpaired }
        let host = endpoint.base.host ?? ""
        guard endpoint.base.scheme == "https" || ["127.0.0.1", "localhost"].contains(host) else { throw AssistantClientError.forbidden }
        let generation = session
        var request = URLRequest(url: endpoint.url(path: "/v2/agent-input/" + path))
        request.timeoutInterval = 20
        request.setValue("Bearer \(credentials.token)", forHTTPHeaderField: "Authorization")
        request.setValue(credentials.deviceID, forHTTPHeaderField: "x-octo-device-id")
        request.setValue("1.1.0", forHTTPHeaderField: "Octoooo-Protocol-Version")
        if let body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(JSONValue.object(body))
        }
        let (data, response) = try await transport.data(for: request)
        guard generation == session else { throw AssistantClientError.unauthorized }
        guard let http = response as? HTTPURLResponse else { throw AssistantClientError.forbidden }
        if !(200...299).contains(http.statusCode) {
            let payload = (try? JSONDecoder().decode(JSONValue.self, from: data))?.text("error") ?? ""
            let kind = http.statusCode == 403 ? "无项目控制授权" : http.statusCode == 409 ? "目标或轮次冲突" : http.statusCode == 503 ? "控制实例离线或超时" : "请求未完成（\(http.statusCode)）"
            throw NSError(domain: "anyvia.agent-input", code: http.statusCode, userInfo: [NSLocalizedDescriptionKey: "\(kind)。\(payload)"])
        }
        return try JSONDecoder().decode(JSONValue.self, from: data)
    }
    enum VoiceOutcome { case text(String), confirm(AssistantReply), failed(String) }
    enum VoiceAskResult { case reply(AssistantReply), failed(String) }
    /// 返回完整 `AssistantReply`（含 items/speech/confirmation），由调用方按状态渲染。
    func askReply(_ text: String) async -> VoiceAskResult {
        guard let credentials else { return .failed("尚未配对") }
        do {
            let reply = try await AssistantClient(timeout: 20).turn(
                credentials: credentials,
                conversationID: AssistantSettings.conversationID(),
                turnID: UUID().uuidString.lowercased(),
                text: text,
                channel: "device"
            )
            AssistantSettings.remember(conversationID: reply.conversation_id, titles: reply.items?.map(\.title) ?? [])
            lastAssistantTurn = reply.turn_id
            lastSpeechKind = "reply"
            return .reply(reply)
        } catch let error as AssistantClientError {
            return .failed(assistantErrorText(error))
        } catch {
            return .failed("网关没有及时响应，请稍后再试")
        }
    }
    func ask(_ text: String) async -> VoiceOutcome {
        switch await askReply(text) {
        case .reply(let reply):
            if reply.status == "needs_confirmation" { return .confirm(reply) }
            if reply.status == "failed" || reply.status == "cancelled" { return .failed(reply.text) }
            return .text(reply.text)
        case .failed(let message):
            return .failed(message)
        }
    }
    struct PresentationBinding {
        var endpoint: DeviceEndpoint
        var token: String
        var deviceID: String
    }
    struct PresentationClip {
        var wav: Data
        var jobID: String
        var fenceID: String
        var expiresAt: Double
        var binding: PresentationBinding
        var started: Bool
    }
    func presentationBinding() -> PresentationBinding? {
        guard let credentials, let endpoint else { return nil }
        guard endpoint.base.scheme == "https" || ["127.0.0.1", "localhost"].contains(endpoint.base.host ?? "") else { return nil }
        return PresentationBinding(endpoint: endpoint, token: credentials.token, deviceID: credentials.deviceID)
    }

    func authorizedWatchPoster() async -> Data? {
        let link = connectionEpoch
        guard connected, !isMock, let binding = presentationBinding(),
              let bootstrap = await presentationExchange(binding, path: "/v2/presentation/bootstrap"),
              let root = try? JSONSerialization.jsonObject(with: bootstrap) as? [String: Any],
              let avatar = root["avatar"] as? [String: Any], avatar["effective_enabled"] as? Bool == true,
              let id = avatar["id"] as? String, id.range(of: "^[0-9a-f]{32}$", options: .regularExpression) != nil,
              let manifestData = await presentationExchange(binding, path: "/v2/presentation/avatars/\(id)/manifest"),
              let manifest = try? JSONSerialization.jsonObject(with: manifestData) as? [String: Any],
              let version = avatar["version"] as? Int, manifest["version"] as? Int == version,
              let poster = manifest["poster"] as? String, poster.range(of: "^[A-Za-z0-9._-]{1,64}$", options: .regularExpression) != nil,
              let data = await presentationExchange(binding, path: "/v2/presentation/avatars/\(id)/assets/\(poster)"),
              data.count <= 512 * 1024, connectionEpoch == link, connected else { return nil }
        return data
    }

    private struct SpeechFlag: Decodable { var desired_enabled: Bool? }
    private struct SpeechBootstrap: Decodable { var tts: SpeechFlag? }
    private struct SpeechOriginBody: Decodable { var kind: String?; var turn: String?; var result_kind: String? }
    private struct SpeechReference: Decodable { var opaque_ref: String; var origin: SpeechOriginBody? }
    private struct SpeechReferenceList: Decodable { var references: [SpeechReference] }
    private struct SpeechJobBody: Decodable { var id: String?; var state: String? }
    private struct SpeechPermitBody: Decodable { var may_play: Bool?; var fence_id: String?; var expires_at: Double? }

    func presentationExchange(_ binding: PresentationBinding, path: String, method: String = "GET", body: Data? = nil) async -> Data? {
        var request = URLRequest(url: binding.endpoint.url(path: path))
        request.httpMethod = method
        request.timeoutInterval = 8
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.setValue("Bearer \(binding.token)", forHTTPHeaderField: "Authorization")
        request.setValue(binding.deviceID, forHTTPHeaderField: "x-octo-device-id")
        request.httpBody = body
        if body != nil { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        guard let (data, response) = try? await presentationTransport.data(for: request),
              let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
              data.count <= 4 * 1024 * 1024 + 44 else { return nil }
        return data
    }

    func presentationAudio(turnID: String, resultKind: String = "reply", intent: String = "manual", stillCurrent: @escaping @Sendable () -> Bool = { true }) async -> PresentationClip? {
        guard let binding = presentationBinding(), !turnID.isEmpty, intent == "manual" || intent == "auto" else { return nil }
        guard let status = await presentationExchange(binding, path: "/v2/presentation/bootstrap"),
              let bootstrap = try? JSONDecoder().decode(SpeechBootstrap.self, from: status),
              bootstrap.tts?.desired_enabled == true,
              let refs = await presentationExchange(binding, path: "/v2/presentation/references"),
              let listed = try? JSONDecoder().decode(SpeechReferenceList.self, from: refs),
              let ref = listed.references.first(where: { $0.origin?.kind == "assistant_reply" && $0.origin?.turn == turnID && $0.origin?.result_kind == resultKind })?.opaque_ref else { return nil }
        guard stillCurrent() else { return nil }
        let nonce = intent == "auto" ? SpeechCue.autoNonce(turn: turnID, resultKind: resultKind) : UUID().uuidString.replacingOccurrences(of: "-", with: "")
        let payload = #"{"opaque_ref":"\#(ref)","nonce":"\#(nonce)","client_generation":1,"intent":"\#(intent)"}"#
        guard let created = await presentationExchange(binding, path: "/v2/presentation/speech-jobs", method: "POST", body: Data(payload.utf8)),
              let job = try? JSONDecoder().decode(SpeechJobBody.self, from: created),
              let id = job.id else { return nil }
        return await prepareClip(binding: binding, id: id, clientGeneration: 1, stillCurrent: stillCurrent)
    }

    func presentationHitl(jobID: String, clientGeneration: Int, stillCurrent: @escaping @Sendable () -> Bool = { true }) async -> PresentationClip? {
        guard let binding = presentationBinding(), !jobID.isEmpty else { return nil }
        guard let status = await presentationExchange(binding, path: "/v2/presentation/bootstrap"),
              let bootstrap = try? JSONDecoder().decode(SpeechBootstrap.self, from: status),
              bootstrap.tts?.desired_enabled == true else { return nil }
        return await prepareClip(binding: binding, id: jobID, clientGeneration: clientGeneration, stillCurrent: stillCurrent)
    }

    private func prepareClip(binding: PresentationBinding, id: String, clientGeneration: Int, stillCurrent: @escaping @Sendable () -> Bool) async -> PresentationClip? {
        func abandon() async {
            _ = await presentationExchange(binding, path: "/v2/presentation/speech-jobs/\(id)/cancel", method: "POST", body: Data("{}".utf8))
        }
        guard stillCurrent() else { await abandon(); return nil }
        var ready = false
        for _ in 0..<48 {
            guard stillCurrent() else { await abandon(); return nil }
            guard let body = await presentationExchange(binding, path: "/v2/presentation/speech-jobs/\(id)"),
                  let state = try? JSONDecoder().decode(SpeechJobBody.self, from: body) else { await abandon(); return nil }
            if state.state == "ready" { ready = true; break }
            if state.state == "failed" || state.state == "upstream_unknown" || state.state == "cancelled" || state.state == "expired" { await abandon(); return nil }
            try? await Task.sleep(for: .milliseconds(500))
        }
        guard ready, stillCurrent(), let audio = await presentationExchange(binding, path: "/v2/presentation/audio/\(id)") else { await abandon(); return nil }
        guard stillCurrent() else { await abandon(); return nil }
        #if os(iOS)
        let claimed = AudioCoordinator.shared.claim(.speech)
        #else
        let claimed = false
        #endif
        let handoff = SpeechHandoff.terminal(claimed: claimed, started: false)
        guard handoff == "play" else { await abandon(); return nil }
        guard let started = await presentationExchange(binding, path: "/v2/presentation/speech-jobs/\(id)/start", method: "POST", body: Data("{\"client_generation\":\(clientGeneration)}".utf8)),
              let permit = try? JSONDecoder().decode(SpeechPermitBody.self, from: started),
              permit.may_play == true, let fence = permit.fence_id, let expires = permit.expires_at, stillCurrent() else {
            #if os(iOS)
            if stillCurrent() { AudioCoordinator.shared.release(.speech) }
            #endif
            await reportPresentation(binding: binding, jobID: id, state: "cancelled", started: true)
            return nil
        }
        return PresentationClip(wav: audio, jobID: id, fenceID: fence, expiresAt: expires, binding: binding, started: true)
    }

    func reportPresentation(binding: PresentationBinding, jobID: String, state: String, started: Bool) async {
        guard ["done", "cancelled", "playback_unknown"].contains(state) else { return }
        if started {
            _ = await presentationExchange(binding, path: "/v2/presentation/speech-jobs/\(jobID)/playback", method: "POST", body: Data("{\"state\":\"\(state)\"}".utf8))
        } else {
            _ = await presentationExchange(binding, path: "/v2/presentation/speech-jobs/\(jobID)/cancel", method: "POST", body: Data("{}".utf8))
        }
    }

    func renewPresentation(binding: PresentationBinding, jobID: String, fenceID: String) async -> Double? {
        guard let data = await presentationExchange(binding, path: "/v2/presentation/speech-jobs/\(jobID)/renew", method: "POST", body: Data("{\"fence_id\":\"\(fenceID)\"}".utf8)),
              let text = String(data: data, encoding: .utf8) else { return nil }
        return Self.millis(after: "expires_at", in: text)
    }

    private static func millis(after key: String, in text: String) -> Double? {
        guard let range = text.range(of: "\"\(key)\":") else { return nil }
        let digits = text[range.upperBound...].prefix { $0.isNumber }
        return Double(digits)
    }

    func confirmAssistant(_ reply: AssistantReply, option: String) async -> String {
        guard let credentials else { return "尚未配对" }
        do {
            let result = try await AssistantClient(timeout: 20).confirm(
                credentials: credentials,
                conversationID: reply.conversation_id,
                turnID: reply.turn_id,
                confirmationID: reply.confirmation?.id ?? "",
                option: option,
                channel: "device"
            )
            lastAssistantTurn = reply.turn_id
            lastSpeechKind = "action_result"
            return result.text
        } catch let error as AssistantClientError {
            return assistantErrorText(error)
        } catch {
            return "网关没有及时响应，请稍后再试"
        }
    }
    func retryConnection() {
        if let saved = credentials ?? CredentialVault.load() { connect(saved.endpoint, existing: saved) }
        else if !lastEndpoint.isEmpty { connect(lastEndpoint) }
    }
    func restore() {
        guard let saved = CredentialVault.load() else { stop(); isMock = false; status = "尚未配对"; return }
        connect(saved.endpoint, existing: saved)
    }
    func connect(_ text: String, existing: DeviceCredentials? = nil) {
        let resumingApprovedPairing = existing != nil && pairingReceiptAwaitingAuth && credentials?.deviceID == existing?.deviceID
        stop(); isMock = false; error = nil; credentials = nil
        pairingReceiptAwaitingAuth = resumingApprovedPairing
        #if DEBUG
        let allowLoopback = ProcessInfo.processInfo.arguments.contains("--mock-gateway")
        #else
        let allowLoopback = false
        #endif
        do { endpoint = try DeviceEndpoint(text, allowLoopback: allowLoopback) }
        catch { linkPhase = .failed; status = "地址无效"; self.error = "请输入 HTTPS 网关根地址"; return }
        rememberEndpoint(text)
        credentials = existing
        pairingInProgress = existing == nil || resumingApprovedPairing
        lastVerifiedAt = existing.flatMap { UserDefaults.standard.object(forKey: connectionHistoryKey($0)) as? Date }
        pendingID = existing?.deviceID ?? "apple-\(UUID().uuidString.lowercased())"
        let generation = session
        var socketURL = URLComponents(url: endpoint!.socket, resolvingAgainstBaseURL: false)!
        helloReceived = false
        if !readonly && !legacySocketEndpoints.contains(text) { socketURL.queryItems = [URLQueryItem(name: "consumption", value: "1")] }
        let task = transport.webSocketTask(with: socketURL.url!); socket = task; task.resume()
        linkPhase = .connecting
        status = "正在连接网关"
        armConnectionDeadline(generation: generation, task: task)
        receiver = Task { [weak self] in
            guard let self else { return }
            do {
                while !Task.isCancelled {
                    let message = try await task.receive()
                    guard generation == self.session else { return }
                    let data: Data
                    switch message { case .data(let d): data = d; case .string(let s): data = Data(s.utf8); @unknown default: continue }
                    let value = try JSONDecoder().decode(JSONValue.self, from:data)
                    await self.handle(value, generation:generation, task:task, endpointText:text)
                }
            } catch {
                guard generation == self.session, !Task.isCancelled else { return }
                if !self.helloReceived, !self.readonly, !self.legacySocketEndpoints.contains(text) {
                    self.legacySocketEndpoints.insert(text)
                    self.connect(text, existing: self.credentials)
                    return
                }
                self.connectionDeadline?.cancel(); self.connectionDeadline = nil
                self.clearConsumption()
                self.cache.invalidate(); self.items = []; self.scopes = []; self.connected = false
                self.linkPhase = self.credentials == nil ? .failed : .reconnecting
                self.pairingInProgress = self.credentials != nil && self.pairingReceiptAwaitingAuth
                self.status = self.credentials == nil ? "连接中断 · 请重新配对" : "连接中断 · 正在重连"; self.poller?.cancel()
                if self.credentials != nil {
                    let wait = min(1 << min(self.reconnectAttempt, 4), 15)
                    self.reconnectAttempt += 1
                    self.reconnect = Task { [weak self] in
                        do { try await Task.sleep(for: .seconds(wait)) } catch { return }
                        guard let self, generation == self.session, let saved = self.credentials else { return }
                        self.connect(saved.endpoint, existing: saved)
                    }
                }
            }
        }
    }
    private func connectionHistoryKey(_ binding: DeviceCredentials) -> String {
        "anyvia.connection.lastVerified." + binding.endpoint + "." + binding.deviceID
    }

    private func armConnectionDeadline(generation: Int, task: URLSessionWebSocketTask) {
        connectionDeadline?.cancel()
        connectionDeadline = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(10)) } catch { return }
            guard let self, generation == self.session, !self.connected else { return }
            self.receiver?.cancel(); self.receiver = nil
            task.cancel(with: .goingAway, reason: nil); self.socket = nil
            self.connectionDeadline = nil
            self.linkPhase = self.credentials == nil ? .failed : .reconnecting
            self.pairingInProgress = self.credentials != nil && self.pairingReceiptAwaitingAuth
            self.status = "网关暂未响应，请检查网络后重试"
            if let saved = self.credentials {
                self.reconnect = Task { [weak self] in
                    do { try await Task.sleep(for: .seconds(5)) } catch { return }
                    guard let self, generation == self.session else { return }
                    self.connect(saved.endpoint, existing: saved)
                }
            }
        }
    }

    private func send(_ object: [String:Any], task: URLSessionWebSocketTask) async throws {
        let data = try JSONSerialization.data(withJSONObject:object)
        try await task.send(.data(data))
    }
    private func handle(_ value: JSONValue, generation: Int, task: URLSessionWebSocketTask, endpointText: String) async {
        switch value["type"].string {
        case "hello":
            helloReceived = true
            linkPhase = credentials == nil ? .pairing : .verifying
            status = credentials == nil ? "等待主人批准配对" : "正在验证设备授权"
            if credentials == nil { connectionDeadline?.cancel(); connectionDeadline = nil }
            let advertised: [String]
            if case .array(let values) = value["capabilities"] { advertised = values.compactMap(\.string) } else { advertised = [] }
            consumptionSupported = !readonly && advertised.contains("consumption_v1")
            negotiatedCapabilities = ["device_profile", "presentation_tiers"].filter { advertised.contains($0) }
            if consumptionSupported { negotiatedCapabilities.append("consumption_v1") }
            do {
                if let credentials { try await send(["type":"auth", "device_id":credentials.deviceID, "token":credentials.token, "protocol_version":"1.1.0", "capabilities":negotiatedCapabilities], task:task) }
                else { try await send(["type":"pair.request", "device_id":pendingID, "label":readonly ? "Anyvia Apple Watch" : "Anyvia Apple", "protocol_version":"1.1.0", "capabilities":negotiatedCapabilities, "profile":["form_factor":formFactor, "occasion":"mixed", "mobility":"mobile", "presentation_cap":readonly ? "summary" : "full", "auth_class":readonly ? "weak" : "strong"]], task:task) }
            } catch { stop(); linkPhase = .failed; status = "连接失败，请重试" }
        case "pairing.required": pairingCode = value["code"].string
        case "pairing.approved":
            guard let token = value["token"].string, let id = value["device_id"].string, id == pendingID else { return }
            let saved = DeviceCredentials(endpoint:endpointText, deviceID:id, token:token)
            do { try CredentialVault.save(saved) }
            catch { stop(); linkPhase = .failed; status = "设备凭据存储不可用（\((error as NSError).code)）"; return }
            credentials = saved; pairingReceiptAwaitingAuth = true; pairingCode = nil; linkPhase = .verifying
            status = "网关已同意，正在验证授权"
            armConnectionDeadline(generation: generation, task: task)
            do { try await send(["type":"auth", "device_id":id, "token":token, "protocol_version":"1.1.0", "capabilities":negotiatedCapabilities], task:task) }
            catch { stop(); linkPhase = .failed; status = "配对已保存，请恢复本机连接" }
        case "auth.ok":
            connectionDeadline?.cancel(); connectionDeadline = nil
            if let credentials {
                lastVerifiedAt = Date()
                UserDefaults.standard.set(lastVerifiedAt, forKey: connectionHistoryKey(credentials))
            }
            reconnectAttempt = 0
            if case .array(let values) = value["device"]["scopes"] { scopes = Set(values.compactMap(\.string)) }
            let completedPairing = pairingReceiptAwaitingAuth
            pairingReceiptAwaitingAuth = false; pairingInProgress = false; pairingCompleted = completedPairing
            connected = true; linkPhase = .ready; status = "已连接 · 仅设备授权范围"
            if !readonly, !UserDefaults.standard.bool(forKey:"octoooo.push.enabled") { Task { await disablePush() } }
            else if let pushToken { Task { await registerPush(pushToken) } }
            poller?.cancel()
            poller = Task { [weak self] in
                while !Task.isCancelled {
                    guard let self, generation == self.session else { return }
                    await self.refresh()
                    try? await Task.sleep(for:.seconds(15))
                }
            }
        case "error":
            let code = value["code"].string
            if ["authorization_changed", "auth_failed", "device_revoked", "scope_denied"].contains(code ?? "") {
                let saved = credentials; stop()
                if code == "authorization_changed", let saved { connect(saved.endpoint, existing:saved) }
                else { agentConversationID = nil; credentials = nil; CredentialVault.clear(); linkPhase = .revoked; status = "授权已失效，请重新配对" }
            } else { error = "请求未完成，请检查授权或重试" }
        case "activity.created":
            let activity = value["activity"]
            if connected, activity["urgency"].string == "high", activity["status"].string == "unread", let id = activity["id"].string, !attentionSeen.contains(id) {
                if attentionSeen.count >= 256 { attentionSeen.removeAll() }
                attentionSeen.insert(id); attentionNotice = true
            }
            await refresh()
        case "activity.updated", "quota.updated", "sync": await refresh()
        case "presentation.speech":
            if let cue = SpeechCue.decode(value) {
                speechInbox.push(cue)
                speechCue = cue
                speechSerial += 1
            }
        default: break
        }
    }
    private func request(_ path: String, query: [URLQueryItem] = [], method: String = "GET", body: Data? = nil) async throws -> Data {
        guard let endpoint, let credentials else { throw URLError(.userAuthenticationRequired) }
        var r = URLRequest(url:endpoint.url(path:path, query:query)); r.httpMethod = method; r.timeoutInterval = 15
        r.httpBody = body
        if body != nil { r.setValue("application/json", forHTTPHeaderField:"Content-Type") }
        r.setValue("Bearer \(credentials.token)", forHTTPHeaderField:"Authorization")
        r.setValue(credentials.deviceID, forHTTPHeaderField:"x-octo-device-id")
        r.setValue("1.1.0", forHTTPHeaderField:"Octoooo-Protocol-Version")
        if path == "/v2/consumption" { r.setValue("1", forHTTPHeaderField:"Octoooo-Consumption-Version"); r.cachePolicy = .reloadIgnoringLocalCacheData }
        let (data, response) = try await transport.data(for:r)
        guard let response = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        if [401,403,409].contains(response.statusCode) { throw HTTPFailure(status:response.statusCode) }
        guard response.statusCode == 200 else { throw URLError(.badServerResponse) }
        return data
    }
    func pushAvailable() async -> Bool {
        guard !readonly, !isMock, connected else { pushStatus = "请先连接已配对的手机或平板"; return false }
        let generation = session
        do {
            let value = try JSONDecoder().decode(JSONValue.self, from: await request("/v2/device/push"))
            guard generation == session else { return false }
            if case .array(let providers) = value["configured"], providers.contains(.string("apns")) { return true }
            pushStatus = "核心尚未配置 APNs"; return false
        } catch { if generation == session { pushStatus = "无法核对后台提醒配置" }; return false }
    }
    private func pushRequest(_ binding: DeviceCredentials, method: String, body: Data? = nil) async throws -> Data {
        let remote = try DeviceEndpoint(binding.endpoint)
        var request = URLRequest(url:remote.url(path:"/v2/device/push")); request.httpMethod = method; request.httpBody = body; request.timeoutInterval = 15
        request.setValue("Bearer \(binding.token)", forHTTPHeaderField:"Authorization")
        request.setValue(binding.deviceID, forHTTPHeaderField:"x-octo-device-id")
        if body != nil { request.setValue("application/json", forHTTPHeaderField:"Content-Type") }
        let client = URLSession(configuration:.ephemeral, delegate:NoRedirectDelegate(), delegateQueue:nil)
        defer { client.finishTasksAndInvalidate() }
        let (data, response) = try await client.data(for:request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
        return data
    }
    func registerPush(_ token: String) async {
        guard UserDefaults.standard.bool(forKey:"octoooo.push.enabled") else { return }
        pushToken = token
        guard !readonly, !isMock, connected else { return }
        let generation = session
        let binding = credentials
        let previous = pushOperation
        let operation = Task { [weak self] in
            await previous?.value
            guard let self, let binding, generation == self.session, UserDefaults.standard.bool(forKey:"octoooo.push.enabled") else { return }
            do {
                let body = try JSONSerialization.data(withJSONObject:["provider":"apns", "token":token])
                _ = try await self.pushRequest(binding, method:"POST", body:body)
                if generation == self.session, UserDefaults.standard.bool(forKey:"octoooo.push.enabled") { self.pushStatus = "已注册 APNs · 实际到达待验证" }
            } catch { if generation == self.session, UserDefaults.standard.bool(forKey:"octoooo.push.enabled") { self.pushStatus = "APNs 注册未完成，请重试" } }
        }
        pushOperation = operation
        await operation.value
    }
    func disablePush(clearPairing: Bool = false) async {
        UserDefaults.standard.set(false, forKey:"octoooo.push.enabled")
        pushToken = nil
        stopNotifications?()
        let generation = session
        let binding = credentials
        if clearPairing { disconnect() }
        let previous = pushOperation
        let operation = Task { [weak self] in
            await previous?.value
            guard let self else { return }
            guard let binding else { self.pushStatus = "本机提醒已关闭"; return }
            do { _ = try await self.pushRequest(binding, method:"DELETE"); if generation == self.session { self.pushStatus = "后台提醒已取消注册" } }
            catch { if generation == self.session { self.pushStatus = "本机提醒已关闭；核心取消注册未完成" } }
        }
        pushOperation = operation
        await operation.value
    }
    func refresh() async {
        guard !isMock, connected, !syncing else { return }
        syncing = true; let generation = session; let epoch = cache.epoch
        defer { if generation == session { syncing = false } }
        do {
            if cache.cursor == nil {
                var next: String?
                repeat {
                    var query = [URLQueryItem(name:"limit", value:"50")]
                    if let next { query.append(URLQueryItem(name:"page", value:next)) }
                    let page = try JSONDecoder().decode(SnapshotPage.self, from:await request("/v2/sync/snapshot", query:query))
                    guard generation == session else { return }
                    guard cache.snapshot(page, epoch:epoch) else { items = []; throw URLError(.cannotParseResponse) }
                    next = page.next_page
                } while next != nil
            } else {
                var more = false
                repeat {
                    guard let cursor = cache.cursor else { break }
                    let page = try JSONDecoder().decode(DeltaPage.self, from:await request("/v2/sync/delta", query:[URLQueryItem(name:"cursor", value:cursor)]))
                    guard generation == session else { return }
                    guard cache.delta(page, epoch:epoch, requestedCursor:cursor) else { items = []; throw URLError(.cannotParseResponse) }
                    more = page.has_more
                } while more
            }
            guard generation == session else { return }
            items = cache.items; lastSync = Date(); linkPhase = .ready; status = "已同步 · 设备授权范围"
        } catch {
            guard generation == session else { return }
            cache.invalidate(); items = []; lastSync = nil
            if let failure = error as? HTTPFailure, failure.status != 409 {
                stop(); credentials = nil; CredentialVault.clear(); linkPhase = .revoked; status = "授权失效，请重新配对"
            } else { linkPhase = .reconnecting; status = "同步未完成 · 内容已清除，请重试" }
        }
    }
    func markRead(_ item: SyncItem) async { await updateReadState(item, dismiss:false) }
    func dismiss(_ item: SyncItem) async { await updateReadState(item, dismiss:true) }
    private func updateReadState(_ item: SyncItem, dismiss:Bool) async {
        guard !readonly, scopes.contains("activity:read"), item.kind == "activity" else { return }
        if isMock {
            items = items.map { current in
                guard current.key == item.key, case .object(var v) = current.value else { return current }
                if !dismiss { v["read_at"] = .string(ISO8601DateFormatter().string(from:Date())) }; v["status"] = .string(dismiss ? "dismissed" : "read")
                return SyncItem(kind:current.kind, id:current.id, value:.object(v))
            }; return
        }
        guard UUID(uuidString:item.id) != nil else { return }
        let generation = session
        let action = dismiss ? "dismiss" : "read"
        do { _ = try await request("/v1/activities/\(item.id)/\(action)", method:"POST"); guard generation == session else { return }; await refresh() }
        catch { guard generation == session else { return }; cache.invalidate(); items = []; self.error = "未确认读态更新，请重新同步" }
    }
}
private struct HTTPFailure: Error { let status: Int }

#if os(iOS)
final class AgentVoiceFixture {
    let projectId = "11111111-1111-4111-8111-111111111111"
    private(set) var sessions: [[String: JSONValue]] = []
    private var messages: [String: [[String: JSONValue]]] = [:]
    private var requiredRequestId: String?
    private var requiredSessionId: String?
    static func make(_ state: String) -> AgentVoiceFixture? {
        guard state.hasPrefix("project-voice") else { return nil }
        let fixture = AgentVoiceFixture()
        if state == "project-voice-pending" { fixture.requiredRequestId = "33333333-3333-4333-8333-333333333333" }
        if state == "project-voice-bound" || state == "project-voice-bound-states" {
            let id = "22222222-2222-4222-8222-222222222222"
            fixture.sessions = [["id": .string(id), "project_id": .string(fixture.projectId), "source_key": .string("bound-source-key"), "title": .string("精确任务会话"), "paused": .number(0), "steer": .bool(true)]]
            fixture.messages[id] = []
            fixture.requiredSessionId = id
            if state == "project-voice-bound-states" {
                let states = ["queued", "delivered", "completed", "dispatching", "delivery_unknown", "cancelled", "expired", "synthetic_future_state"]
                fixture.messages[id] = states.enumerated().map { index, state in
                    [
                        "id": .string("55555555-5555-4555-8555-55555555555\(index)"),
                        "session_id": .string(id),
                        "text": .string("合成状态 \(state)"),
                        "state": .string(state),
                        "reason": .string("synthetic_state_coverage"),
                        "revision": .number(1),
                        "native_turn": .string(""),
                        "result": .string(""),
                    ]
                }
            }
        }
        return fixture
    }
    func handle(_ path: String, body: [String: JSONValue]?) throws -> JSONValue {
        if path == "catalog" {
            return .object([
                "protocol": .string("anyvia-agent-input/1"),
                "projects": .array([.object(["id": .string(projectId), "name": .string("演示项目"), "provider": .string("Codex"), "host": .string("网关主机"), "workspace_revision": .string("rev-demo")])]),
                "sessions": .array(sessions.map { .object($0) }),
            ])
        }
        if path.hasPrefix("queue?session_id=") {
            let id = String(path.dropFirst("queue?session_id=".count))
            return .object(["session": .object(sessions.first { $0["id"]?.string == id } ?? ["id": .string(id), "paused": .number(0)]), "messages": .array((messages[id] ?? []).map { .object($0) }), "steer": .bool(true)])
        }
        if path == "requests" {
            guard let body, let text = body["text"]?.string, let requestId = body["request_id"]?.string else { throw AssistantClientError.forbidden }
            if let requiredRequestId, requestId != requiredRequestId { throw AssistantClientError.forbidden }
            if let requiredSessionId, body["session_id"]?.string != requiredSessionId { throw AssistantClientError.forbidden }
            if let existing = messages.values.flatMap({ $0 }).first(where: { $0["id"]?.string == requestId }) { return .object(existing) }
            var sessionId = body["session_id"]?.string ?? ""
            if sessionId.isEmpty {
                sessionId = "44444444-4444-4444-8444-444444444444"
                sessions.append(["id": .string(sessionId), "project_id": .string(projectId), "title": .string(String(text.prefix(40))), "paused": .number(0), "steer": .bool(true)])
            }
            let existing = messages[sessionId] ?? []
            let busy = existing.contains { $0["state"]?.string == "delivered" }
            let row: [String: JSONValue] = ["id": .string(requestId), "session_id": .string(sessionId), "text": .string(text), "state": .string(busy ? "queued" : "delivered"), "reason": .string(busy ? "waiting_current_turn" : "native_accepted"), "revision": .number(1), "native_turn": .string(busy ? "" : "turn-active"), "result": .string("")]
            messages[sessionId] = existing + [row]
            return .object(row)
        }
        if path == "actions", let requestId = body?["request_id"]?.string, let action = body?["action"]?.string {
            for (sessionId, rows) in messages {
                guard let index = rows.firstIndex(where: { $0["id"]?.string == requestId }) else { continue }
                var row = rows[index]
                guard row["state"]?.string == "queued", body?["revision"]?.number == row["revision"]?.number else { throw AssistantClientError.forbidden }
                if action == "steer" {
                    guard let expected = body?["expected_turn_id"]?.string,
                          rows.contains(where: { $0["state"]?.string == "delivered" && $0["native_turn"]?.string == expected }) else { throw AssistantClientError.forbidden }
                    row["state"] = .string("delivered"); row["native_turn"] = .string(expected); row["reason"] = .string("steered")
                }
                if action == "promote" { row["reason"] = .string("promoted"); row["revision"] = .number((row["revision"]?.number ?? 1) + 1) }
                if action == "cancel" { row["state"] = .string("cancelled") }
                var next = rows; next[index] = row; messages[sessionId] = next
                return .object(row)
            }
        }
        throw AssistantClientError.forbidden
    }
}
#endif
