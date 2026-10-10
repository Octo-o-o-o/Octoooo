package org.octoooo.r6

import android.content.Context
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.UUID
import org.json.JSONObject
import android.net.Uri

data class PersonalNativeInputState(val id:UUID=UUID.randomUUID(),val text:String="",val permissions:List<PersonalInputPermission> = emptyList(),val hasRequest:Boolean=false,val busy:Boolean=false,val status:String="草稿仅保存在本机；发送须本人另行授权",val history:List<UUID> = emptyList(), val media:LocalMediaReference?=null,val mediaPreview:ByteArray?=null,val mediaPolicies:List<PersonalMediaPolicy> = emptyList(),val mediaSession:PersonalMediaStatus?=null,val mediaContexts:List<String> = emptyList(),val mediaPermissionId:String?=null,val mediaStatus:String="",val mediaHasOperation:Boolean=false)
/** Real OS storage and captured device identity. No timer or reconnect path submits a task. */
class PersonalNativeInputController(context:Context,private val readonly:Boolean,private val credentials:()->DeviceCredentials?,private val epoch:()->Int,private val connected:()->Boolean){
 private val app=context.applicationContext
 private val settings=app.getSharedPreferences("anyvia-native-input-index",Context.MODE_PRIVATE)
 private val jobs=CoroutineScope(SupervisorJob()+Dispatchers.Main.immediate)
 private val mutex=Mutex()
 private val mutable=MutableStateFlow(PersonalNativeInputState())
 val state:StateFlow<PersonalNativeInputState> = mutable
 private val revisions=mutableMapOf<UUID,Int>()
 private var serial=0
 private var operation:Job?=null
 private var writer:Job?=null
 private var storage:EncryptedInputDraftStore?=null
 private var outbox:PersonalInputOutbox?=null
 private fun stores():Pair<EncryptedInputDraftStore,PersonalInputOutbox>{
  if(storage==null){val id=settings.getString("installation",null)?.let(UUID::fromString)?:UUID.randomUUID();check(settings.edit().putString("installation",id.toString()).commit());storage=EncryptedInputDraftStore(app,id);outbox=PersonalInputOutbox(EncryptedInputDraftStore(app,id,"anyvia-input-outbox-v1"))}
  return Pair(storage!!,outbox!!)
 }
 private fun mediaStores():Triple<EncryptedInputMediaStore,EncryptedInputDraftStore,PersonalMediaOutbox>{
  stores();val id=UUID.fromString(settings.getString("installation",null))
  return Triple(EncryptedInputMediaStore(EncryptedInputDraftStore(app,id,"anyvia-input-media-v1")),EncryptedInputDraftStore(app,id,"anyvia-input-media-index-v1"),PersonalMediaOutbox(EncryptedInputDraftStore(app,id,"anyvia-media-outbox-v1")))
 }
 private fun encodeReference(r:LocalMediaReference)=JSONObject().put("id",r.id.toString()).put("draftId",r.draftId.toString()).put("draftRevision",r.draftRevision).put("mimeType",r.mimeType).put("byteLength",r.byteLength).put("sha256",r.sha256).toString().toByteArray(Charsets.UTF_8)
 private fun decodeReference(bytes:ByteArray):LocalMediaReference{val r=JSONObject(String(bytes,Charsets.UTF_8));return LocalMediaReference(UUID.fromString(r.getString("id")),UUID.fromString(r.getString("draftId")),r.getInt("draftRevision"),r.getString("mimeType"),r.getInt("byteLength"),r.getString("sha256"))}
 private fun history():List<UUID> =(settings.getStringSet("history",emptySet())?:emptySet()).mapNotNull{runCatching{UUID.fromString(it)}.getOrNull()}.sortedBy{it.toString()}
 fun clear(){mutable.value.mediaPreview?.fill(0);serial++;operation?.cancel();operation=null;mutable.value=PersonalNativeInputState(id=mutable.value.id,status="请解锁本机并重新核对原草稿；不会自动发送")}
 fun close(){clear();jobs.cancel()}
 fun open(){
  if(readonly)return;clear();val current=serial;val originalEpoch=epoch()
  val id=settings.getString("active",null)?.let(UUID::fromString)?:UUID.randomUUID();val history=history().toMutableSet();history.add(id)
  if(history.size>32){mutable.value=mutable.value.copy(status="本机草稿容量已满；旧稿保留");return}
  check(settings.edit().putString("active",id.toString()).putStringSet("history",history.map{it.toString()}.toSet()).commit())
  mutable.value=PersonalNativeInputState(id=id,busy=true,history=history.toList())
  operation=jobs.launch{try{
   writer?.join();val binding=credentials()
   val result=withContext(Dispatchers.IO){mutex.withLock{val(store,box)=stores();val saved=store.load(id,"unbound-local-text/1");revisions[id]=saved?.revision?:0;Pair(saved,binding?.let{box.load(id,it)})}}
   ensureActive();if(current!=serial||originalEpoch!=epoch())return@launch
   val media=withContext(Dispatchers.IO){mutex.withLock{val(ms,index,box)=mediaStores();val reference=index.load(id,"local-image-reference/1")?.let{decodeReference(it.payload)};Triple(reference,reference?.let{ms.load("unbound-local-image/1",it)},binding?.let{box.load(id,it)})}}
   ensureActive();if(current!=serial||originalEpoch!=epoch()){media.second?.fill(0);return@launch}
   mutable.value=mutable.value.copy(media=media.first,mediaPreview=media.second,mediaHasOperation=media.third!=null,mediaSession=media.third?.session,mediaPermissionId=media.third?.permission?.id,mediaStatus=if(media.third!=null)"已有原上传；仅核对原请求，不自动上传" else if(media.first!=null)"已恢复本机图片；未上传" else "",text=result.first?.payload?.toString(Charsets.UTF_8)?:"",hasRequest=result.second!=null,busy=false,status=if(result.second==null)"本机加密草稿；尚未发送" else "已有原请求，只能核对，不会重发")
  }catch(e:CancellationException){throw e}catch(_:Exception){if(current==serial)mutable.value=mutable.value.copy(busy=false,status="草稿不可读取；请完成本机解锁。原文件保留，未发送")}}
 }
 fun edit(text:String){
  if(readonly||mutable.value.busy||mutable.value.hasRequest||mutable.value.media!=null||text.toByteArray(Charsets.UTF_8).size>16384)return
  mutable.value=mutable.value.copy(text=text,status="正在加密保存…");val id=mutable.value.id;val current=serial;val previous=writer
  writer=jobs.launch{previous?.join();try{
   withContext(Dispatchers.IO){mutex.withLock{val(store,_)=stores();val prior=revisions[id]?.takeIf{it>0};val revision=store.save(id,"unbound-local-text/1",text.toByteArray(Charsets.UTF_8),prior);revisions[id]=revision}}
   if(current==serial)mutable.value=mutable.value.copy(status="已加密保存到本机；尚未发送")
  }catch(e:CancellationException){throw e}catch(_:Exception){if(current==serial)mutable.value=mutable.value.copy(status="本次修改未保存；请解锁本机后重试，不会发送")}}
 }
 fun select(id:UUID){if(!mutable.value.busy&&id in history()){check(settings.edit().putString("active",id.toString()).commit());open()}}
 fun newDraft(){if(mutable.value.busy)return;if(history().size>=32){mutable.value=mutable.value.copy(status="本机草稿容量已满；旧稿保留");return};check(settings.edit().putString("active",UUID.randomUUID().toString()).commit());open()}
 /** Explicit system-share confirmation stores a new local text draft only; no permission fetch or network call. */
 fun importSharedText(text:String){
  if(readonly||mutable.value.busy||text.isBlank()||text.toByteArray(Charsets.UTF_8).size>16384)return
  if(history().size>=32){mutable.value=mutable.value.copy(status="本机草稿容量已满；未接收共享内容");return}
  val id=UUID.randomUUID();clear();val current=serial;mutable.value=mutable.value.copy(id=id,busy=true,status="正在加密保存共享文字；不会发送")
  operation=jobs.launch{try{writer?.join();withContext(Dispatchers.IO){mutex.withLock{
   val ids=history().map{it.toString()}.toMutableSet();check(ids.size<32);ids.add(id.toString());check(settings.edit().putStringSet("history",ids).putString("active",id.toString()).commit())
   val(store,_)=stores();revisions[id]=store.save(id,"unbound-local-text/1",text.toByteArray(Charsets.UTF_8),null)
  }};ensureActive();if(current==serial)mutable.value=mutable.value.copy(text=text,busy=false,history=history(),status="已保存共享文字；请打开共享摘要页核对目标并手动发送")}
  catch(e:CancellationException){throw e}catch(_:Exception){if(current==serial)mutable.value=mutable.value.copy(busy=false,status="共享文字尚未保存；请解锁本机后从原应用重新明确共享，不会发送")}}
 }
 /** Copies selected bytes while the URI grant is valid; never persists or uploads the URI. */
 fun importImage(uri:Uri){importImageContent(uri,null)}
 fun importImageBytes(bytes:ByteArray){importImageContent(null,bytes)}
 private fun importImageContent(uri:Uri?,provided:ByteArray?){
  val value=mutable.value;if(readonly||value.busy||value.hasRequest||value.media!=null||(provided==null&&uri?.scheme!="content")){provided?.fill(0);return}
  val current=serial;mutable.value=value.copy(busy=true,mediaStatus="正在本机净化并加密保存图片…")
  operation=jobs.launch{try{writer?.join();val result=withContext(Dispatchers.IO){
   val bytes=provided?:app.contentResolver.openInputStream(uri!!)?.use{stream->val out=java.io.ByteArrayOutputStream();val block=ByteArray(8192);while(true){val n=stream.read(block);if(n<0)break;require(out.size()+n<=16*1024*1024);out.write(block,0,n)};out.toByteArray()}?:error("Image absent")
   val prepared=try{PersonalImagePreparation.prepare(bytes)}finally{bytes.fill(0)}
   try{mutex.withLock{val(store,_)=stores();var draft=store.load(value.id,"unbound-local-text/1");if(draft==null){store.save(value.id,"unbound-local-text/1",value.text.toByteArray(Charsets.UTF_8),null);draft=store.load(value.id,"unbound-local-text/1")};check(draft!=null&&draft.payload.contentEquals(value.text.toByteArray(Charsets.UTF_8)));val(ms,index,_)=mediaStores();val ref=ms.save("unbound-local-image/1",value.id,draft.revision,prepared.mimeType,prepared.bytes);index.save(value.id,"local-image-reference/1",encodeReference(ref),null);Pair(ref,prepared.bytes.copyOf())}}finally{prepared.bytes.fill(0)}
  };ensureActive();if(current==serial)mutable.value=mutable.value.copy(media=result.first,mediaPreview=result.second,mediaStatus="已移除位置/EXIF并加密保存；请核对转换后的预览。文字已固定；修改请新建草稿。") else result.second.fill(0)}
  catch(e:CancellationException){throw e}catch(_:Exception){if(current==serial)mutable.value=mutable.value.copy(mediaStatus="图片无法保存；仅支持16MiB内的JPEG/PNG，损坏、HEIC或过大图片请重新导出。未上传。")}
  finally{provided?.fill(0);if(current==serial)mutable.value=mutable.value.copy(busy=false)}}
 }
 fun continueImageDraft(text:String){
  val value=mutable.value;val original=value.media?:return;if(readonly||value.busy||value.hasRequest||text.isBlank()||text.toByteArray(Charsets.UTF_8).size>16384||history().size>=32)return
  val current=serial;mutable.value=value.copy(busy=true)
  operation=jobs.launch{try{val id=UUID.randomUUID();withContext(Dispatchers.IO){mutex.withLock{val(ms,index,_)=mediaStores();val bytes=ms.load("unbound-local-image/1",original);try{val(store,_)=stores();val revision=store.save(id,"unbound-local-text/1",text.toByteArray(Charsets.UTF_8),null);val ref=ms.save("unbound-local-image/1",id,revision,original.mimeType,bytes);index.save(id,"local-image-reference/1",encodeReference(ref),null);val history=history().map{it.toString()}.toMutableSet();history.add(id.toString());check(settings.edit().putStringSet("history",history).commit())}finally{bytes.fill(0)}}};ensureActive();if(current==serial){check(settings.edit().putString("active",id.toString()).commit());mutable.value=mutable.value.copy(busy=false);open()}}
  catch(e:CancellationException){throw e}catch(_:Exception){if(current==serial)mutable.value=mutable.value.copy(busy=false,mediaStatus="补充后的图文稿尚未保存；原图文稿保留，未发送")}}
 }
 fun loadMediaPolicies(permissionId:String){
  val value=mutable.value;val binding=credentials()?:return;val permission=value.permissions.firstOrNull{it.id==permissionId}?:return
  if(readonly||!connected()||value.busy||value.hasRequest)return
  val current=serial;val originalEpoch=epoch();mutable.value=value.copy(busy=true,mediaContexts=emptyList(),mediaPolicies=emptyList())
  operation=jobs.launch{try{val policies=PersonalMediaClient().use{it.policies(binding,permission)};ensureActive();if(current==serial&&originalEpoch==epoch()&&credentials()==binding)mutable.value=mutable.value.copy(mediaPolicies=policies,mediaPermissionId=permissionId,mediaStatus="请选择本人明确授予的上传范围；上传不等于授权外部Agent读取")}
  catch(e:CancellationException){throw e}catch(_:Exception){if(current==serial)mutable.value=mutable.value.copy(mediaStatus="图片上传权限不可用；未上传")}
  finally{if(current==serial)mutable.value=mutable.value.copy(busy=false)}}
 }
 fun uploadMedia(permissionId:String,policyId:String){
  val value=mutable.value;val binding=credentials()?:return;val reference=value.media?:return;val permission=value.permissions.firstOrNull{it.id==permissionId}?:return;val policy=value.mediaPolicies.firstOrNull{it.id==policyId}?:return
  if(readonly||!connected()||value.busy||value.hasRequest||value.mediaHasOperation||value.mediaPermissionId!=permissionId)return
  val current=serial;val originalEpoch=epoch();mutable.value=value.copy(busy=true)
  operation=jobs.launch{try{val pair=withContext(Dispatchers.IO){mutex.withLock{val(ms,_,box)=mediaStores();val bytes=ms.load("unbound-local-image/1",reference);try{box.prepare(value.id,binding,reference,permission,policy);Pair(box,bytes)}catch(e:Throwable){bytes.fill(0);throw e}}}
   try{ensureActive();check(current==serial&&originalEpoch==epoch()&&credentials()==binding&&connected());mutable.value=mutable.value.copy(mediaHasOperation=true)
    withContext(Dispatchers.IO){pair.first.createSessionOnce(value.id,binding)};ensureActive();check(current==serial&&originalEpoch==epoch()&&credentials()==binding&&connected())
    val result=withContext(Dispatchers.IO){pair.first.uploadOnce(value.id,binding,pair.second)};ensureActive();if(current==serial)mutable.value=mutable.value.copy(mediaSession=result,mediaStatus="上传状态：${result.state}；尚未授权外部Agent读取")
   }finally{pair.second.fill(0)}
  }catch(e:CancellationException){throw e}catch(_:Exception){if(current==serial)mutable.value=mutable.value.copy(mediaHasOperation=true,mediaStatus="未取得确定上传结果；保留原操作，只读核对，不重复上传")}
  finally{if(current==serial)mutable.value=mutable.value.copy(busy=false)}}
 }
 fun reconcileMedia(){
  val value=mutable.value;val binding=credentials()?:return;if(readonly||!connected()||value.busy||!value.mediaHasOperation)return
  val current=serial;val originalEpoch=epoch();mutable.value=value.copy(busy=true)
  operation=jobs.launch{try{val result=withContext(Dispatchers.IO){mediaStores().third.reconcile(value.id,binding)};ensureActive();if(current==serial&&originalEpoch==epoch()&&credentials()==binding)mutable.value=mutable.value.copy(mediaSession=result,mediaStatus="原上传：${result.state}；没有新建上传请求")}
  catch(e:CancellationException){throw e}catch(_:Exception){if(current==serial)mutable.value=mutable.value.copy(mediaStatus="原上传仍不可核对；没有重发")}
  finally{if(current==serial)mutable.value=mutable.value.copy(busy=false)}}
 }
 fun loadMediaContexts(permissionId:String){
  val value=mutable.value;val binding=credentials()?:return;val permission=value.permissions.firstOrNull{it.id==permissionId}?:return;val ref=value.media?:return;val upload=value.mediaSession?:return
  if(readonly||!connected()||value.busy||value.hasRequest||upload.state!="ready"||value.mediaPermissionId!=permissionId)return
  val current=serial;val originalEpoch=epoch();mutable.value=value.copy(busy=true,mediaContexts=emptyList())
  operation=jobs.launch{try{val values=mutableListOf<String>();val seen=mutableSetOf<String>();var after:String?=null
   PersonalInputClient().use{client->do{ensureActive();val page=client.mediaContexts(binding,permission,ref.draftId,ref.draftRevision,listOf(upload.id),after);val options=page.getJSONArray("options");for(i in 0 until options.length())values.add(options.getJSONObject(i).getString("id"));after=if(page.isNull("nextAfter"))null else page.getString("nextAfter");after?.let{check(seen.add(it)&&seen.size<=64)}}while(after!=null)}
   ensureActive();if(current==serial&&originalEpoch==epoch()&&credentials()==binding)mutable.value=mutable.value.copy(mediaContexts=values.distinct(),mediaStatus="请选择本人已向原接收方授权的精确图片上下文；未自动授权")
  }catch(e:CancellationException){throw e}catch(_:Exception){if(current==serial)mutable.value=mutable.value.copy(mediaStatus="精确图片授权不可用；不能派发图片")}
  finally{if(current==serial)mutable.value=mutable.value.copy(busy=false)}}
 }
 fun refreshPermissions(){
  val binding=credentials()?:return;if(readonly||!connected())return;val current=serial;val originalEpoch=epoch();operation?.cancel()
  operation=jobs.launch{try{val result=PersonalInputClient().use{it.catalog(binding)};ensureActive();if(current==serial&&originalEpoch==epoch()&&credentials()==binding)mutable.value=mutable.value.copy(permissions=result,status=if(result.isEmpty())"本人尚未授予此设备输入范围" else "请选择原授权目标")}
  catch(e:CancellationException){throw e}catch(_:Exception){if(current==serial)mutable.value=mutable.value.copy(permissions=emptyList(),status="授权不可用或节点已锁定；未发送")}}
 }
 fun send(permissionId:String,selectedMediaContext:String?=null){
  val binding=credentials()?:return;val value=mutable.value;val permission=value.permissions.firstOrNull{it.id==permissionId}?:return
  if(readonly||!connected()||value.busy||value.hasRequest)return
  val current=serial;val originalEpoch=epoch();mutable.value=value.copy(busy=true);operation?.cancel()
  operation=jobs.launch{try{
   writer?.join();ensureActive()
   val box=withContext(Dispatchers.IO){mutex.withLock{val(store,out)=stores();val saved=store.load(value.id,"unbound-local-text/1")?:throw InputDraftStorageFailure("Draft absent");check(saved.payload.contentEquals(value.text.toByteArray(Charsets.UTF_8)));val media=value.media?.let{ref->check(value.mediaPermissionId==permissionId&&value.mediaSession?.state=="ready"&&selectedMediaContext!=null&&selectedMediaContext in value.mediaContexts);check(ref.draftRevision==saved.revision);PersonalInputMedia(selectedMediaContext!!,listOf(value.mediaSession!!.id))};out.prepare(value.id,permission,saved.revision,value.text,binding,media);out}}
   ensureActive();check(current==serial&&originalEpoch==epoch()&&credentials()==binding&&connected());mutable.value=mutable.value.copy(hasRequest=true)
   val receipt=withContext(Dispatchers.IO){box.sendOnce(value.id,binding)};ensureActive()
   if(current==serial&&originalEpoch==epoch())mutable.value=mutable.value.copy(status="原请求：${receipt.state}；不代表业务成功或本人验收")
  }catch(e:CancellationException){throw e}catch(_:Exception){if(current==serial)mutable.value=mutable.value.copy(status="未取得确定结果；保留原请求，只读核对，不自动重发")}
  finally{if(current==serial)mutable.value=mutable.value.copy(busy=false)}}
 }
 fun reconcile(){
  val binding=credentials()?:return;val value=mutable.value;if(readonly||!connected()||value.busy)return
  val current=serial;val originalEpoch=epoch();mutable.value=value.copy(busy=true);operation?.cancel()
  operation=jobs.launch{try{val box=withContext(Dispatchers.IO){mutex.withLock{stores().second}};val receipt=withContext(Dispatchers.IO){box.reconcile(value.id,binding)};ensureActive();if(current==serial&&originalEpoch==epoch())mutable.value=mutable.value.copy(status="原请求：${receipt.state}；未证明业务完成")}
  catch(e:CancellationException){throw e}catch(_:Exception){if(current==serial)mutable.value=mutable.value.copy(status="原请求仍不可核对；没有发送新请求")}
  finally{if(current==serial)mutable.value=mutable.value.copy(busy=false)}}
 }
}
