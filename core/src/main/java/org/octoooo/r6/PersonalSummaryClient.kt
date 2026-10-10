package org.octoooo.r6

import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Call
import okhttp3.Callback
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

data class PersonalSummaryGrant(val grantId:String,val expiresAt:Long)
data class PersonalSummaryEntry(val caseId:String,val label:String,val state:String,val revision:Long)
data class PersonalDeviceSummary(val nodeId:String,val grantId:String,val revision:Long,val expiresAt:Long,val cases:List<PersonalSummaryEntry>)
class PersonalSummaryFailure(val status:Int):IOException("设备资料权限或连接不可用 ($status)")
/** No Owner credential, redirect, cookie jar, or persistent response cache. */
class PersonalSummaryClient:AutoCloseable {
 private val http=OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).callTimeout(20,TimeUnit.SECONDS).connectTimeout(10,TimeUnit.SECONDS).build()
 suspend fun fetch(credentials:DeviceCredentials,grantId:String):PersonalDeviceSummary {
  require(UUID.fromString(grantId).toString()==grantId)
  val endpoint=DeviceEndpoint(credentials.endpoint)
  val url=endpoint.url("/v3/device/personal/summary").toHttpUrl().newBuilder().addQueryParameter("grantId",grantId).build()
  return decode(request(credentials,url),grantId,System.currentTimeMillis())
 }
 suspend fun catalog(credentials:DeviceCredentials):List<PersonalSummaryGrant> {
  val value=request(credentials,DeviceEndpoint(credentials.endpoint).url("/v3/device/personal/catalog").toHttpUrl())
  require(value.getInt("version")==1);val rows=value.getJSONArray("grants");require(rows.length()<=32)
  val now=System.currentTimeMillis()
  val grants=(0 until rows.length()).map { i -> val row=rows.getJSONObject(i);val id=row.getString("grantId");require(UUID.fromString(id).toString()==id);val expiry=row.getLong("expiresAt");require(expiry>now);PersonalSummaryGrant(id,expiry) }
  require(grants.map{it.grantId}.toSet().size==grants.size);return grants
 }
 private suspend fun request(credentials:DeviceCredentials,url:okhttp3.HttpUrl):JSONObject {
  val request=Request.Builder().url(url).header("Authorization","Bearer ${credentials.token}").header("x-octo-device-id",credentials.deviceId).header("Cache-Control","no-store").build()
  return suspendCancellableCoroutine { continuation ->
   val call=http.newCall(request);continuation.invokeOnCancellation { call.cancel() }
   call.enqueue(object:Callback {
    override fun onFailure(call:Call,e:IOException){if(continuation.isActive)continuation.resumeWithException(e)}
    override fun onResponse(call:Call,response:Response){try { response.use {
     if(it.code!=200)throw PersonalSummaryFailure(it.code)
     val body=it.body?:throw IOException("Empty response");if(body.contentLength()>65536)throw IOException("Summary too large")
     val output=ByteArrayOutputStream();body.byteStream().use { stream -> val buffer=ByteArray(4096);while(true){if(!continuation.isActive) return;val n=stream.read(buffer);if(n<0)break;if(output.size()+n>65536)throw IOException("Summary too large");output.write(buffer,0,n)} }
     val result=JSONObject(output.toString("UTF-8"));if(continuation.isActive)continuation.resume(result)
    }}catch(e:Exception){if(continuation.isActive)continuation.resumeWithException(e)}}
   })
  }
 }
 override fun close(){http.dispatcher.cancelAll();http.connectionPool.evictAll();http.dispatcher.executorService.shutdown()}
 companion object {
  fun decode(value:JSONObject,grantId:String,now:Long):PersonalDeviceSummary {
   require(value.getInt("version")==1&&value.getString("grantId")==grantId&&value.getLong("grantRevision")>0)
   val node=value.getString("nodeId");require(node.isNotEmpty()&&node.length<=200)
   val expiry=value.getLong("expiresAt");require(expiry>now)
   require(value.getJSONArray("actions").length()==0&&value.getString("disclosure")=="owner_shared_summary")
   val handoff=value.getJSONObject("handoff");require(handoff.getString("kind")=="trusted_device_required"&&!handoff.getBoolean("credentialsIncluded"))
   val rows=value.getJSONArray("cases");require(rows.length()<=32)
   val entries=(0 until rows.length()).map { i -> val row=rows.getJSONObject(i);val id=row.getString("caseId");require(UUID.fromString(id).toString()==id);val label=row.getString("label");require(label.isNotEmpty()&&label.toByteArray(Charsets.UTF_8).size<=256);val state=row.getString("state");require(state in setOf("open","active","waiting","paused","closed","abandoned"));val revision=row.getLong("revision");require(revision>0);PersonalSummaryEntry(id,label,state,revision) }
   require(entries.map{it.caseId}.toSet().size==entries.size)
   return PersonalDeviceSummary(node,grantId,value.getLong("grantRevision"),expiry,entries)
  }
 }
}
