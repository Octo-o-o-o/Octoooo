package org.octoooo.r6
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

data class PersonalNativeArtifactState(val artifacts:List<PersonalDeviceArtifact> = emptyList(),val selected:PersonalDeviceArtifact?=null,val bytes:ByteArray?=null,val busy:Boolean=false,val status:String="仅展示本人明确授予此设备的精确成果版本")
class PersonalNativeArtifactController(private val readonly:Boolean,private val credentials:()->DeviceCredentials?,private val epoch:()->Int,private val connected:()->Boolean){
 private val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main.immediate)
 private var operation:Job?=null
 private var serial=0
 private val mutable=MutableStateFlow(PersonalNativeArtifactState())
 val state:StateFlow<PersonalNativeArtifactState> = mutable
 fun clear(){serial++;operation?.cancel();operation=null;mutable.value.bytes?.fill(0);mutable.value=PersonalNativeArtifactState()}
 fun close(){clear();scope.cancel()}
 fun refresh(){clear();val binding=credentials()?:return;if(readonly||!connected())return;val ticket=serial;val originalEpoch=epoch();mutable.value=mutable.value.copy(busy=true)
  operation=scope.launch{try{val values=PersonalArtifactClient().use{it.catalog(binding)};ensureActive();if(ticket==serial&&originalEpoch==epoch()&&credentials()==binding)mutable.value=mutable.value.copy(artifacts=values,status=if(values.isEmpty())"本人尚未授予此设备成果版本读取" else "请选择确切版本；查看不代表验收或修改")}
  catch(e:CancellationException){throw e}catch(_:Exception){if(ticket==serial)mutable.value=mutable.value.copy(status="成果授权不可用；请重新核对授权或节点解锁状态")}
  finally{if(ticket==serial)mutable.value=mutable.value.copy(busy=false)}}
 }
 fun read(artifact:PersonalDeviceArtifact){val binding=credentials()?:return;if(readonly||!connected()||mutable.value.busy||artifact !in mutable.value.artifacts)return;operation?.cancel();mutable.value.bytes?.fill(0);serial++;val ticket=serial;val originalEpoch=epoch();mutable.value=mutable.value.copy(bytes=null,selected=null,busy=true)
  operation=scope.launch{try{val bytes=PersonalArtifactClient().use{it.download(binding,artifact)};if(!isActive||ticket!=serial||originalEpoch!=epoch()||credentials()!=binding){bytes.fill(0);return@launch};mutable.value=mutable.value.copy(selected=artifact,bytes=bytes,status="原版本长度与SHA256已核对；查看不代表本人验收")}
  catch(e:CancellationException){throw e}catch(_:Exception){if(ticket==serial)mutable.value=mutable.value.copy(status="原成果版本无法读取或已撤销；未切换到其他版本")}
  finally{if(ticket==serial)mutable.value=mutable.value.copy(busy=false)}}
 }
}
