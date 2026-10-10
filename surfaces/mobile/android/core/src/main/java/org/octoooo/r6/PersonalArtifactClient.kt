package org.octoooo.r6
import kotlinx.coroutines.suspendCancellableCoroutine
import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.json.JSONObject
import java.io.IOException
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

data class PersonalDeviceArtifact(val snapshot:String){
 fun fields()=JSONObject(snapshot)
 val id:String get()=fields().getString("grantId")
 fun validate(now:Long=System.currentTimeMillis()){
  val v=fields();for(key in listOf("grantId","artifactId","versionId"))PersonalInputPermission.uuid(v.getString(key));if(!v.isNull("caseId"))PersonalInputPermission.uuid(v.getString("caseId"))
  require(v.getInt("grantRevision")>0&&v.getString("spaceId").length in 1..128&&v.getString("sha256").matches(Regex("[a-f0-9]{64}"))&&v.getString("title").toByteArray().size in 1..1024&&v.getString("fileName").toByteArray().size in 1..1024&&v.getString("mimeType").length in 1..128&&v.getInt("byteLength") in 1..16777216&&v.getLong("expiresAt")>now&&v.getString("sourceKind") in setOf("owner_import","agent_output")&&v.getString("sourceControl")==if(v.getString("sourceKind")=="agent_output")"verified" else "unverified")
 }
 fun validateBytes(bytes:ByteArray){validate();require(bytes.size==fields().getInt("byteLength")&&MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it)}==fields().getString("sha256"))}
}
class PersonalArtifactClient:AutoCloseable{
 private val http=OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false).callTimeout(120,TimeUnit.SECONDS).connectTimeout(10,TimeUnit.SECONDS).build()
 suspend fun catalog(credentials:DeviceCredentials):List<PersonalDeviceArtifact>{val result=JSONObject(String(request(credentials,null,262144),Charsets.UTF_8));val rows=result.getJSONArray("artifacts");require(result.getInt("version")==1&&rows.length()<=64);val values=(0 until rows.length()).map{PersonalDeviceArtifact(rows.getJSONObject(it).toString()).also{v->v.validate()}};require(values.map{it.id}.toSet().size==values.size);return values}
 suspend fun download(credentials:DeviceCredentials,artifact:PersonalDeviceArtifact):ByteArray{artifact.validate();val bytes=request(credentials,artifact.id,artifact.fields().getInt("byteLength"));try{artifact.validateBytes(bytes);return bytes}catch(e:Throwable){bytes.fill(0);throw e}}
 private suspend fun request(credentials:DeviceCredentials,grantId:String?,maximum:Int):ByteArray{
  val url=DeviceEndpoint(credentials.endpoint).url("/v3/device/personal/artifacts").toHttpUrl().newBuilder();if(grantId!=null)url.addQueryParameter("grantId",grantId).addQueryParameter("content","1")
  val request=Request.Builder().url(url.build()).header("Authorization","Bearer ${credentials.token}").header("x-octo-device-id",credentials.deviceId).header("Cache-Control","no-store").build()
  return suspendCancellableCoroutine{continuation->val call=http.newCall(request);continuation.invokeOnCancellation{call.cancel()};call.enqueue(object:Callback{
   override fun onFailure(call:Call,e:IOException){if(continuation.isActive)continuation.resumeWithException(e)}
   override fun onResponse(call:Call,response:Response){try{response.use{if(it.code!=200)throw PersonalSummaryFailure(it.code);val body=it.body?:throw IOException("Empty artifact");require(body.contentLength()<=maximum);val out=ByteArrayOutputStream();body.byteStream().use{stream->val block=ByteArray(8192);while(true){if(!continuation.isActive)return;val count=stream.read(block);if(count<0)break;require(out.size()+count<=maximum);out.write(block,0,count)}};if(continuation.isActive)continuation.resume(out.toByteArray())}}catch(e:Exception){if(continuation.isActive)continuation.resumeWithException(e)}}
  })}
 }
 override fun close(){http.dispatcher.cancelAll();http.connectionPool.evictAll();http.dispatcher.executorService.shutdown()}
}
