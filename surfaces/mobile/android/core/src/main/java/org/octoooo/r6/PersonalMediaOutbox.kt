package org.octoooo.r6

import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** Crash-safe original operation journal. Recovery only reads status; it never creates a new upload request. */
class PersonalMediaOutbox(private val storage:InputDraftStoragePort){
 data class Item(val permission:PersonalInputPermission,val policy:PersonalMediaPolicy,val original:PersonalMediaOriginal,val state:String,val session:PersonalMediaStatus?){
  fun encode()=JSONObject().put("permission",permission.fields()).put("policy",policy.fields()).put("original",original.fields()).put("state",state).put("session",session?.fields()?:JSONObject.NULL).toString().toByteArray(Charsets.UTF_8)
 }
 private fun scope(credentials:DeviceCredentials):String{DeviceEndpoint(credentials.endpoint);return JSONArray(listOf("device-media-outbox/1",credentials.endpoint,credentials.deviceId)).toString()}
 private fun decode(bytes:ByteArray):Item{val v=JSONObject(String(bytes,Charsets.UTF_8));val state=v.getString("state");require(state in setOf("local","preparing","prepared","uploading","unknown","ready"));return Item(PersonalInputPermission(v.getJSONObject("permission").toString()),PersonalMediaPolicy(v.getJSONObject("policy").toString()),PersonalMediaOriginal(v.getJSONObject("original").toString()),state,if(v.isNull("session"))null else PersonalMediaStatus(v.getJSONObject("session").toString()))}
 fun prepare(id:UUID,credentials:DeviceCredentials,reference:LocalMediaReference,permission:PersonalInputPermission,policy:PersonalMediaPolicy):Item{
  policy.validate(permission,credentials.deviceId);val item=Item(permission,policy,PersonalMediaOriginal.create(reference,policy),"local",null);storage.save(id,scope(credentials),item.encode(),null);return item
 }
 fun load(id:UUID,credentials:DeviceCredentials):Item?{val saved=storage.load(id,scope(credentials))?:return null;val item=decode(saved.payload);return if(item.state in setOf("preparing","uploading"))item.copy(state="unknown") else item}
 suspend fun createSessionOnce(id:UUID,credentials:DeviceCredentials):PersonalMediaStatus{
  val scope=scope(credentials);val saved=storage.load(id,scope)?:throw InputDraftStorageFailure("Original media operation missing");val item=decode(saved.payload);require(item.state=="local");item.policy.validate(item.permission,credentials.deviceId)
  val revision=storage.save(id,scope,item.copy(state="preparing").encode(),saved.revision)
  try{val result=PersonalMediaClient().use{it.prepare(credentials,item.permission,item.policy,item.original)};storage.save(id,scope,item.copy(state="prepared",session=result).encode(),revision);return result}catch(error:Throwable){runCatching{storage.save(id,scope,item.copy(state="unknown").encode(),revision)};throw error}
 }
 suspend fun uploadOnce(id:UUID,credentials:DeviceCredentials,bytes:ByteArray):PersonalMediaStatus{
  val scope=scope(credentials);val saved=storage.load(id,scope)?:throw InputDraftStorageFailure("Original media operation missing");val item=decode(saved.payload);require(item.state=="prepared");val session=item.session?:throw InputDraftStorageFailure("Original session missing");item.policy.validate(item.permission,credentials.deviceId)
  val revision=storage.save(id,scope,item.copy(state="uploading").encode(),saved.revision)
  try{val result=PersonalMediaClient().use{it.upload(credentials,item.permission,item.policy,item.original,session,bytes)};storage.save(id,scope,item.copy(state=if(result.state=="ready")"ready" else "unknown",session=result).encode(),revision);return result}catch(error:Throwable){runCatching{storage.save(id,scope,item.copy(state="unknown").encode(),revision)};throw error}
 }
 suspend fun reconcile(id:UUID,credentials:DeviceCredentials):PersonalMediaStatus{
  val item=load(id,credentials)?:throw InputDraftStorageFailure("Original media operation missing");require(item.state!="local");val expected=item.permission.fields().getJSONObject("expected")
  return PersonalMediaClient().use{client->item.session?.let{client.status(credentials,it.id,expected).also{result->result.assertOriginal(item.original)}}?:client.statusByRequest(credentials,item.original,expected)}
 }
}
