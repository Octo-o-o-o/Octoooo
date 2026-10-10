package org.octoooo.r6

import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** Encrypted crash journal. State is persisted before network; an uncertain request is never automatically resent. */
class PersonalInputOutbox(private val storage:EncryptedInputDraftStore){
 data class Item(val permission:PersonalInputPermission,val original:PersonalInputOriginal,val endpoint:String,val deviceId:String,val state:String){
  fun encode():ByteArray=JSONObject().put("permission",permission.fields()).put("original",original.fields()).put("endpoint",endpoint).put("deviceId",deviceId).put("state",state).toString().toByteArray(Charsets.UTF_8)
 }
 private fun scope(credentials:DeviceCredentials):String {DeviceEndpoint(credentials.endpoint);return JSONArray(listOf("device-input-outbox/1",credentials.endpoint,credentials.deviceId)).toString()}
 private fun decode(bytes:ByteArray,id:UUID,credentials:DeviceCredentials):Item{
  val data=JSONObject(String(bytes,Charsets.UTF_8));val original=PersonalInputOriginal(data.getJSONObject("original").toString());val state=data.getString("state")
  require(original.fields().getString("draftId")==id.toString()&&data.getString("endpoint")==credentials.endpoint&&data.getString("deviceId")==credentials.deviceId&&state in setOf("ready","submitting","unknown","observed"))
  return Item(PersonalInputPermission(data.getJSONObject("permission").toString()),original,credentials.endpoint,credentials.deviceId,state)
 }
 fun prepare(id:UUID,permission:PersonalInputPermission,revision:Int,text:String,credentials:DeviceCredentials,media:PersonalInputMedia?=null):Item{
  val item=Item(permission,PersonalInputOriginal.create(permission,id,revision,text,media),credentials.endpoint,credentials.deviceId,"ready")
  storage.save(id,scope(credentials),item.encode(),null);return item
 }
 fun load(id:UUID,credentials:DeviceCredentials):Item?{
  val stored=storage.load(id,scope(credentials))?:return null;val item=decode(stored.payload,id,credentials);return if(item.state=="submitting")item.copy(state="unknown") else item
 }
 suspend fun sendOnce(id:UUID,credentials:DeviceCredentials):PersonalInputReceipt{
  currentCoroutineContext().ensureActive()
  val originalScope=scope(credentials);val stored=storage.load(id,originalScope)?:throw InputDraftStorageFailure("Original draft is absent")
  val item=decode(stored.payload,id,credentials);if(item.state!="ready")throw InputDraftStorageFailure("Original request can only be reconciled")
  item.permission.validate()
  val revision=storage.save(id,originalScope,item.copy(state="submitting").encode(),stored.revision)
  try{
   currentCoroutineContext().ensureActive()
   val receipt=PersonalInputClient().use{it.submit(credentials,item.original,item.permission)}
   storage.save(id,originalScope,item.copy(state="observed").encode(),revision);return receipt
  }catch(error:Throwable){
   // If this write cannot complete, the previous submitting record still recovers as unknown.
   runCatching{storage.save(id,originalScope,item.copy(state="unknown").encode(),revision)}
   throw error
  }
 }
 suspend fun reconcile(id:UUID,credentials:DeviceCredentials):PersonalInputReceipt{
  val item=load(id,credentials)?:throw InputDraftStorageFailure("Original draft is absent")
  if(item.state=="ready")throw InputDraftStorageFailure("Original request has not been submitted")
  return PersonalInputClient().use{it.status(credentials,item.original,item.permission)}
 }
}
