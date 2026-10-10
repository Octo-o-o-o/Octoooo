package org.octoooo.r6

import android.content.Context
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.UUID

data class PersonalNativeInputState(val id:UUID=UUID.randomUUID(),val text:String="",val permissions:List<PersonalInputPermission> = emptyList(),val hasRequest:Boolean=false,val busy:Boolean=false,val status:String="草稿仅保存在本机；发送须本人另行授权",val history:List<UUID> = emptyList())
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
 private fun history():List<UUID> =(settings.getStringSet("history",emptySet())?:emptySet()).mapNotNull{runCatching{UUID.fromString(it)}.getOrNull()}.sortedBy{it.toString()}
 fun clear(){serial++;operation?.cancel();operation=null;mutable.value=PersonalNativeInputState(id=mutable.value.id,status="请解锁本机并重新核对原草稿；不会自动发送")}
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
   mutable.value=mutable.value.copy(text=result.first?.payload?.toString(Charsets.UTF_8)?:"",hasRequest=result.second!=null,busy=false,status=if(result.second==null)"本机加密草稿；尚未发送" else "已有原请求，只能核对，不会重发")
  }catch(e:CancellationException){throw e}catch(_:Exception){if(current==serial)mutable.value=mutable.value.copy(busy=false,status="草稿不可读取；请完成本机解锁。原文件保留，未发送")}}
 }
 fun edit(text:String){
  if(readonly||mutable.value.busy||mutable.value.hasRequest||text.toByteArray(Charsets.UTF_8).size>16384)return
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
 fun refreshPermissions(){
  val binding=credentials()?:return;if(readonly||!connected())return;val current=serial;val originalEpoch=epoch();operation?.cancel()
  operation=jobs.launch{try{val result=PersonalInputClient().use{it.catalog(binding)};ensureActive();if(current==serial&&originalEpoch==epoch()&&credentials()==binding)mutable.value=mutable.value.copy(permissions=result,status=if(result.isEmpty())"本人尚未授予此设备输入范围" else "请选择原授权目标")}
  catch(e:CancellationException){throw e}catch(_:Exception){if(current==serial)mutable.value=mutable.value.copy(permissions=emptyList(),status="授权不可用或节点已锁定；未发送")}}
 }
 fun send(permissionId:String){
  val binding=credentials()?:return;val value=mutable.value;val permission=value.permissions.firstOrNull{it.id==permissionId}?:return
  if(readonly||!connected()||value.busy||value.hasRequest)return
  val current=serial;val originalEpoch=epoch();mutable.value=value.copy(busy=true);operation?.cancel()
  operation=jobs.launch{try{
   writer?.join();ensureActive()
   val box=withContext(Dispatchers.IO){mutex.withLock{val(store,out)=stores();val saved=store.load(value.id,"unbound-local-text/1")?:throw InputDraftStorageFailure("Draft absent");check(saved.payload.contentEquals(value.text.toByteArray(Charsets.UTF_8)));out.prepare(value.id,permission,saved.revision,value.text,binding);out}}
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
