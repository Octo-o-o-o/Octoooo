package org.octoooo.r6

import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

/** Immutable raw snapshot preserves the original server boundary; callers never replace it with a new catalog. */
data class PersonalInputPermission(val snapshot:String){
 fun fields():JSONObject=JSONObject(snapshot)
 val id:String get()=fields().getString("id")
 val label:String get()=fields().getString("label")
 fun validate(now:Long=System.currentTimeMillis()){
  val p=fields();uuid(p.getString("id"));require(p.getInt("revision")>0&&p.getString("label").toByteArray(Charsets.UTF_8).size in 1..256)
  require(p.getString("spaceId").length in 1..128&&p.getLong("expiresAt")>now&&p.getInt("maxSubmissions") in 1..32)
  val b=p.getJSONObject("expected");uuid(b.getString("nodeId"));for(k in listOf("authorityEpoch","vaultGeneration","restrictionSequence"))require(b.getLong(k)>=0)
  val t=p.getJSONObject("target");uuid(t.getString("connectionId"));require(t.getString("hostId").length in 1..200&&t.getString("provider") in setOf("claude","opencode")&&t.getLong("connectionRevision")>0&&t.getLong("connectionEpoch")>=0)
  p.optJSONArray("allowedParts")?.let { parts -> val values=(0 until parts.length()).map{parts.getString(it)};require(values==listOf("text")||values==listOf("text","image"));if("image" in values)require(t.getString("provider")=="opencode"&&t.has("modelTarget")) }
  val c=p.getJSONObject("caseScope");uuid(c.getString("caseId"));require(c.getLong("caseRevision")>0&&c.getLong("controlGeneration")>=0&&c.getLong("hardConstraintsRevision")>=0)
  val cost=p.getJSONObject("perSubmission");require(cost.getInt("maxRequests")==1&&cost.getLong("maxCostMicros") in 1L..1000000L)
  val model=t.optJSONObject("modelTarget")
  if(model!=null){val billing=model.getJSONObject("billing");require(t.getString("provider")=="opencode"&&model.getString("kind")=="anthropic_messages_v1"&&model.getString("providerId")=="anthropic"&&model.getString("modelId")=="claude-haiku-4-5-20251001"&&model.getString("variant")=="default"&&model.getString("origin")=="https://api.anthropic.com"&&model.getString("path")=="/v1/messages"&&model.getString("recipientId").isNotEmpty()&&model.getString("credentialReferenceDigest").matches(Regex("[a-f0-9]{64}"))&&billing.getString("kind")=="api_usd"&&billing.getLong("expiresAt")>now&&billing.getInt("maxRequests")==1&&billing.getInt("maxInputTokens")==200000&&billing.getInt("maxOutputTokens") in 1..64000&&billing.getLong("maxCostMicros")==400000L+5*billing.getInt("maxOutputTokens")&&cost.getString("costUnit")=="USD-micro"&&cost.getLong("maxCostMicros")==billing.getLong("maxCostMicros"))}
  else require(cost.getLong("maxCostMicros")==1000000L&&cost.getString("costUnit")=="prompt-request")
 }
 companion object{fun uuid(value:String){require(UUID.fromString(value).toString()==value)}}
}
data class PersonalInputOriginal(val snapshot:String){
 fun fields()=JSONObject(snapshot)
 val requestId:String get()=fields().getString("requestId")
 companion object{
  fun create(permission:PersonalInputPermission,draftId:UUID,revision:Int,text:String,media:PersonalInputMedia?=null):PersonalInputOriginal{
   permission.validate();require(revision>0&&text.isNotBlank()&&text.toByteArray(Charsets.UTF_8).size<=16384)
   val target=permission.fields().getJSONObject("target")
   val value=JSONObject().put("id",UUID.randomUUID().toString()).put("permissionId",permission.id).put("requestId",UUID.randomUUID().toString()).put("draftId",draftId.toString()).put("draftRevision",revision).put("text",text).put("route",JSONObject().put("hostId",target.getString("hostId")).put("connectionId",target.getString("connectionId")))
   if(media!=null){val parts=permission.fields().optJSONArray("allowedParts");require(parts!=null&&(0 until parts.length()).any{parts.getString(it)=="image"}&&target.getString("provider")=="opencode");value.put("media",media.fields())};return PersonalInputOriginal(value.toString())
  }
 }
}
data class PersonalInputReceipt(val requestId:String,val submissionId:String,val state:String,val dispatchId:String?)
data class PersonalInputMedia(val contextId:String,val sessionIds:List<String>){
 fun fields():JSONObject{require(contextId.length in 1..128&&sessionIds.size in 1..8&&sessionIds.toSet().size==sessionIds.size);sessionIds.forEach{PersonalInputPermission.uuid(it)};return JSONObject().put("contextId",contextId).put("sessionIds",org.json.JSONArray(sessionIds))}
}
/** A paired credential supplies transport identity only; each tool still needs the precise Owner-created allowance. */
class PersonalInputClient:AutoCloseable {
 private val http=OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).callTimeout(20,TimeUnit.SECONDS).connectTimeout(10,TimeUnit.SECONDS).build()
 suspend fun catalog(credentials:DeviceCredentials):List<PersonalInputPermission>{
  val data=request(credentials,JSONObject().put("action","catalog"));require(data.getInt("version")==1);val rows=data.getJSONArray("permissions");require(rows.length()<=32)
  val permissions=(0 until rows.length()).map{PersonalInputPermission(rows.getJSONObject(it).toString()).also{p->p.validate()}}
  require(permissions.map{it.id}.toSet().size==permissions.size);return permissions
 }
 suspend fun submit(credentials:DeviceCredentials,original:PersonalInputOriginal,permission:PersonalInputPermission):PersonalInputReceipt{
  permission.validate();val input=original.fields();require(input.getString("permissionId")==permission.id)
  val t=permission.fields().getJSONObject("target");val r=input.getJSONObject("route");require(t.getString("hostId")==r.getString("hostId")&&t.getString("connectionId")==r.getString("connectionId"))
  return decode(request(credentials,JSONObject().put("action","submit").put("input",input).put("expected",permission.fields().getJSONObject("expected"))),original)
 }
 suspend fun status(credentials:DeviceCredentials,original:PersonalInputOriginal,originalPermission:PersonalInputPermission):PersonalInputReceipt=decode(request(credentials,JSONObject().put("action","status").put("requestId",original.requestId).put("expected",originalPermission.fields().getJSONObject("expected"))),original)
 /** Read-only discovery of already explicitly granted exact media; no context compilation or authority is created. */
 suspend fun mediaContexts(credentials:DeviceCredentials,permission:PersonalInputPermission,draftId:UUID,draftRevision:Int,sessionIds:List<String>,after:String?=null):JSONObject{
  permission.validate();require(draftRevision>0&&sessionIds.size in 1..8&&sessionIds.toSet().size==sessionIds.size);sessionIds.forEach{PersonalInputPermission.uuid(it)};require(after==null||after.length in 1..128)
  val input=JSONObject().put("permissionId",permission.id).put("draftId",draftId.toString()).put("draftRevision",draftRevision).put("sessionIds",org.json.JSONArray(sessionIds));if(after!=null)input.put("after",after)
  val result=request(credentials,JSONObject().put("action","mediaContexts").put("input",input).put("expected",permission.fields().getJSONObject("expected")))
  validatePersonalMediaContextPage(result,permission.id,draftId,draftRevision,permission.fields().getLong("expiresAt"));return result
 }
 private suspend fun request(credentials:DeviceCredentials,body:JSONObject):JSONObject{
  currentCoroutineContext().ensureActive()
  val bytes=body.toString().toByteArray(Charsets.UTF_8);require(bytes.size<=32768)
  val request=Request.Builder().url(DeviceEndpoint(credentials.endpoint).url("/v3/device/personal/input")).header("Authorization","Bearer ${credentials.token}").header("x-octo-device-id",credentials.deviceId).header("Cache-Control","no-store").post(bytes.toRequestBody("application/json".toMediaType())).build()
  return suspendCancellableCoroutine{continuation->val call=http.newCall(request);continuation.invokeOnCancellation{call.cancel()};call.enqueue(object:Callback{
   override fun onFailure(call:Call,e:IOException){if(continuation.isActive)continuation.resumeWithException(e)}
   override fun onResponse(call:Call,response:Response){try{response.use{
    if(it.code!=200)throw PersonalSummaryFailure(it.code)
    val body=it.body?:throw IOException("Empty input receipt");if(body.contentLength()>65536)throw IOException("Input receipt too large")
    val output=ByteArrayOutputStream();body.byteStream().use{stream->val buffer=ByteArray(4096);while(true){if(!continuation.isActive)return;val n=stream.read(buffer);if(n<0)break;if(output.size()+n>65536)throw IOException("Input receipt too large");output.write(buffer,0,n)}}
    val result=JSONObject(output.toString("UTF-8"));if(continuation.isActive)continuation.resume(result)
   }}catch(e:Exception){if(continuation.isActive)continuation.resumeWithException(e)}}
  })}
 }
 override fun close(){http.dispatcher.cancelAll();http.connectionPool.evictAll();http.dispatcher.executorService.shutdown()}
 companion object{
  fun decode(data:JSONObject,original:PersonalInputOriginal):PersonalInputReceipt{
   val input=original.fields();require(data.getInt("version")==1&&data.getString("requestId")==original.requestId&&data.getString("submissionId")==input.getString("id")&&data.getString("permissionId")==input.getString("permissionId")&&data.getString("execution")=="not_attested")
   val state=data.getString("state");require(state in setOf("prepared","pending","admitted","acknowledged","unknown","cancelled","failed"));val dispatch=if(data.isNull("dispatchId"))null else data.getString("dispatchId");require(dispatch==null||dispatch==input.getString("id"))
   return PersonalInputReceipt(original.requestId,input.getString("id"),state,dispatch)
  }
 }
}

/** Validate the response identity before exposing any context as selectable authority. */
fun validatePersonalMediaContextPage(result:JSONObject,permissionId:String,draftId:UUID,draftRevision:Int,permissionExpiry:Long,now:Long=System.currentTimeMillis()){
 require(result.getInt("version")==1&&result.getString("permissionId")==permissionId&&result.getString("draftId")==draftId.toString()&&result.getInt("draftRevision")==draftRevision)
 val options=result.getJSONArray("options");require(options.length()<=16);val ids=mutableSetOf<String>()
 for(i in 0 until options.length()){val v=options.getJSONObject(i);require(v.getString("id").length in 1..128&&ids.add(v.getString("id"))&&v.getString("digest").matches(Regex("[a-f0-9]{64}"))&&v.getLong("expiresAt")>now&&v.getLong("expiresAt")<=permissionExpiry&&v.getString("recipientId").startsWith("provider-media:")&&v.getLong("byteLength") in 1..16777216);PersonalInputPermission.uuid(v.getString("instanceEpoch"))}
 require(result.isNull("nextAfter")||result.getString("nextAfter").length in 1..128)
}
