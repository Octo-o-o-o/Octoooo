package org.octoooo.r6

import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

data class PersonalMediaPolicy(val snapshot:String){
 fun fields()=JSONObject(snapshot)
 val id:String get()=fields().getString("id")
 fun validate(permission:PersonalInputPermission,deviceId:String){
  permission.validate();val p=fields();val original=permission.fields();PersonalInputPermission.uuid(id)
  require(p.getInt("revision")>0&&p.getString("permissionId")==permission.id&&p.getInt("permissionRevision")==original.getInt("revision")&&p.getString("deviceId")==deviceId&&p.getString("spaceId")==original.getString("spaceId")&&p.getString("state")=="active"&&p.getLong("expiresAt")>System.currentTimeMillis()&&p.getLong("expiresAt")<=original.getLong("expiresAt"))
  val b=p.getJSONObject("expected");val expected=original.getJSONObject("expected");for(k in listOf("nodeId","authorityEpoch","vaultGeneration","restrictionSequence"))require(b.get(k)==expected.get(k))
  val u=p.getJSONObject("upload");require(u.getInt("maxItems") in 1..8&&u.getInt("maxItemBytes") in 1..16777216&&u.getInt("maxTotalBytes") in 1..33554432);val m=u.getJSONArray("mimeTypes");val values=(0 until m.length()).map{m.getString(it)};require(values.isNotEmpty()&&values.toSet().size==values.size&&values.all{it in setOf("image/png","image/jpeg","audio/wav")})
 }
}
data class PersonalMediaOriginal(val snapshot:String){
 fun fields()=JSONObject(snapshot)
 val requestId:String get()=fields().getString("requestId")
 companion object{fun create(reference:LocalMediaReference,policy:PersonalMediaPolicy):PersonalMediaOriginal{
  val u=policy.fields().getJSONObject("upload");val m=u.getJSONArray("mimeTypes");require((0 until m.length()).any{m.getString(it)==reference.mimeType}&&reference.byteLength in 1..u.getInt("maxItemBytes")&&reference.byteLength<=u.getInt("maxTotalBytes"))
  val part=JSONObject().put("kind",if(reference.mimeType.startsWith("image/"))"image" else "audio").put("id",reference.id.toString()).put("revision",1).put("mimeType",reference.mimeType).put("byteLength",reference.byteLength).put("sha256",reference.sha256)
  return PersonalMediaOriginal(JSONObject().put("requestId",UUID.randomUUID().toString()).put("policyId",policy.id).put("manifest",JSONObject().put("version",1).put("draftId",reference.draftId.toString()).put("draftRevision",reference.draftRevision).put("parts",JSONArray().put(part))).toString())
 }}
}
data class PersonalMediaStatus(val snapshot:String){
 fun fields()=JSONObject(snapshot)
 val id:String get()=fields().getString("id")
 val state:String get()=fields().getString("state")
 fun assertOriginal(original:PersonalMediaOriginal){val value=fields();val manifest=original.fields().getJSONObject("manifest");val parts=manifest.getJSONArray("parts");require(parts.length()==1&&value.getString("draftId")==manifest.getString("draftId")&&value.getInt("draftRevision")==manifest.getInt("draftRevision"));val actual=value.getJSONObject("part");val expected=parts.getJSONObject(0);require(actual.length()==expected.length());for(key in expected.keys())require(actual.get(key)==expected.get(key))}
 init{val p=fields();PersonalInputPermission.uuid(id);PersonalInputPermission.uuid(p.getString("attachmentId"));require(p.getInt("revision")>0&&p.getInt("attachmentRevision")>0&&state in setOf("pending","ready","unknown","deleted")&&p.getString("disclosure")=="not_authorized")}
}
/** Only explicit original uploads. Redirects, cookies, cleartext endpoints and automatic retries are disabled. */
class PersonalMediaClient:AutoCloseable{
 private val http=OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).callTimeout(120,TimeUnit.SECONDS).connectTimeout(10,TimeUnit.SECONDS).build()
 suspend fun policies(credentials:DeviceCredentials,permission:PersonalInputPermission):List<PersonalMediaPolicy>{
  permission.validate();val result=post(credentials,JSONObject().put("action","policies").put("permissionId",permission.id).put("expected",permission.fields().getJSONObject("expected")));require(result.getInt("version")==1&&result.getString("permissionId")==permission.id);val rows=result.getJSONArray("policies");require(rows.length()<=32);val values=(0 until rows.length()).map{PersonalMediaPolicy(rows.getJSONObject(it).toString()).also{p->p.validate(permission,credentials.deviceId)}};require(values.map{it.id}.toSet().size==values.size);return values
 }
 suspend fun prepare(credentials:DeviceCredentials,permission:PersonalInputPermission,policy:PersonalMediaPolicy,original:PersonalMediaOriginal):PersonalMediaStatus{
  policy.validate(permission,credentials.deviceId);require(original.fields().getString("policyId")==policy.id);return PersonalMediaStatus(post(credentials,JSONObject().put("action","prepare").put("input",original.fields()).put("expected",permission.fields().getJSONObject("expected"))).toString()).also{it.assertOriginal(original)}
 }
 suspend fun status(credentials:DeviceCredentials,sessionId:String,originalExpected:JSONObject):PersonalMediaStatus{
  PersonalInputPermission.uuid(sessionId);return PersonalMediaStatus(post(credentials,JSONObject().put("action","status").put("id",sessionId).put("expected",originalExpected)).toString()).also{require(it.id==sessionId)}
 }
 suspend fun statusByRequest(credentials:DeviceCredentials,original:PersonalMediaOriginal,originalExpected:JSONObject):PersonalMediaStatus{
  PersonalInputPermission.uuid(original.requestId);return PersonalMediaStatus(post(credentials,JSONObject().put("action","status").put("requestId",original.requestId).put("expected",originalExpected)).toString()).also{it.assertOriginal(original)}
 }
 suspend fun upload(credentials:DeviceCredentials,permission:PersonalInputPermission,policy:PersonalMediaPolicy,original:PersonalMediaOriginal,session:PersonalMediaStatus,bytes:ByteArray):PersonalMediaStatus{
  policy.validate(permission,credentials.deviceId);session.assertOriginal(original);val input=original.fields();val parts=input.getJSONObject("manifest").getJSONArray("parts");require(session.state=="pending"&&input.getString("policyId")==policy.id&&parts.length()==1);val part=parts.getJSONObject(0);require(bytes.size==part.getInt("byteLength")&&bytes.size<=policy.fields().getJSONObject("upload").getInt("maxItemBytes")&&MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it)}==part.getString("sha256"))
  val url=DeviceEndpoint(credentials.endpoint).url("/v3/device/personal/media").toHttpUrl().newBuilder().addQueryParameter("id",session.id).addQueryParameter("revision",session.fields().getInt("revision").toString()).build()
  val request=base(credentials,url).header("x-anyvia-personal-boundary",permission.fields().getJSONObject("expected").toString()).put(bytes.toRequestBody("application/octet-stream".toMediaType())).build()
  return PersonalMediaStatus(execute(request).toString()).also{it.assertOriginal(original);require(it.id==session.id&&it.fields().getString("attachmentId")==session.fields().getString("attachmentId"))}
 }
 private fun base(credentials:DeviceCredentials,url:HttpUrl)=Request.Builder().url(url).header("Authorization","Bearer ${credentials.token}").header("x-octo-device-id",credentials.deviceId).header("Cache-Control","no-store")
 private suspend fun post(credentials:DeviceCredentials,body:JSONObject):JSONObject{val bytes=body.toString().toByteArray(Charsets.UTF_8);require(bytes.size<=32768);return execute(base(credentials,DeviceEndpoint(credentials.endpoint).url("/v3/device/personal/media").toHttpUrl()).post(bytes.toRequestBody("application/json".toMediaType())).build())}
 private suspend fun execute(request:Request):JSONObject{
  currentCoroutineContext().ensureActive();return suspendCancellableCoroutine{continuation->val call=http.newCall(request);continuation.invokeOnCancellation{call.cancel()};call.enqueue(object:Callback{
   override fun onFailure(call:Call,e:IOException){if(continuation.isActive)continuation.resumeWithException(e)}
   override fun onResponse(call:Call,response:Response){try{response.use{if(it.code!=200)throw PersonalSummaryFailure(it.code);val body=it.body?:throw IOException("Empty media response");require(body.contentLength()<=65536);val output=ByteArrayOutputStream();body.byteStream().use{stream->val buffer=ByteArray(4096);while(true){if(!continuation.isActive)return;val n=stream.read(buffer);if(n<0)break;if(output.size()+n>65536)throw IOException("Media response too large");output.write(buffer,0,n)}};val result=JSONObject(output.toString("UTF-8"));if(continuation.isActive)continuation.resume(result)}}catch(e:Exception){if(continuation.isActive)continuation.resumeWithException(e)}}
  })}
 }
 override fun close(){http.dispatcher.cancelAll();http.connectionPool.evictAll();http.dispatcher.executorService.shutdown()}
}
