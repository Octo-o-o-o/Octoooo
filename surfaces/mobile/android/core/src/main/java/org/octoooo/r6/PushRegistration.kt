package org.octoooo.r6
import android.content.Context
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.MediaType.Companion.toMediaType
import org.json.JSONObject
import java.util.concurrent.TimeUnit

object PushRegistration {
    @Synchronized fun registerIfEnabled(context:Context,binding:DeviceCredentials,provider:String,token:String,allowEmulator:Boolean=false):JSONObject {
        if(!context.getSharedPreferences("octoooo-push",Context.MODE_PRIVATE).getBoolean("enabled",false))return JSONObject()
        if(CredentialVault(context).load()!=binding)return JSONObject()
        return update(binding,"POST",provider,token,allowEmulator)
    }
    @Synchronized fun update(binding: DeviceCredentials, method: String, provider: String? = null, token: String? = null, allowEmulator: Boolean = false): JSONObject {
        val endpoint = DeviceEndpoint(binding.endpoint, allowEmulator = allowEmulator)
        val http = OkHttpClient.Builder().callTimeout(10, TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false).build()
        try {
            val builder = Request.Builder().url(endpoint.url("/v2/device/push")).header("Authorization", "Bearer ${binding.token}").header("x-octo-device-id", binding.deviceId)
            if (method == "POST") builder.post(JSONObject().put("provider", provider).put("token", token).toString().toRequestBody("application/json".toMediaType()))
            if (method == "DELETE") builder.delete()
            return http.newCall(builder.build()).execute().use { response ->
                check(response.code == 200) { "Notification registration unavailable" }
                JSONObject(response.body?.string() ?: "{}")
            }
        } finally { http.connectionPool.evictAll(); http.dispatcher.executorService.shutdown() }
    }
}
