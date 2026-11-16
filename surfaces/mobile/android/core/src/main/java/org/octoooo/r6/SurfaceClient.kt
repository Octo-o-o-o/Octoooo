package org.octoooo.r6
import android.content.Context
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.util.UUID
import java.util.concurrent.TimeUnit

enum class SurfaceLinkPhase { UNPAIRED, VERIFYING, PAIRING, RECONNECTING, READY, FAILED, REVOKED }

data class SurfaceState(val linkPhase: SurfaceLinkPhase = SurfaceLinkPhase.UNPAIRED, val gatewayEndpoint: String = "", val personalSummaries:List<PersonalDeviceSummary> = emptyList(), val personalSummaryStatus:String = "仅显示本人明确共享的摘要",val attentionNotice: Boolean = false, val consumption: List<JSONObject> = emptyList(), val consumptionStatus: String = "连接后可查看 AI 消耗", val items: List<SyncItem> = emptyList(), val status: String = "尚未配对", val pairingCode: String? = null, val pairingInProgress: Boolean = false, val pairingCompleted: Boolean = false, val scopes: Set<String> = emptySet(), val connected: Boolean = false, val mock: Boolean = true, val lastSync: Instant? = null, val error: String? = null, val pushStatus: String = "未开启")

fun formatGatewayEndpoint(raw: String): String {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) return ""
    return runCatching {
        val uri = java.net.URI(trimmed)
        val host = uri.host ?: return@runCatching trimmed.removePrefix("https://").removePrefix("http://").trimEnd('/')
        val defaultPort = (uri.scheme == "https" && uri.port == 443) || (uri.scheme == "http" && uri.port == 80) || uri.port == -1
        if (defaultPort) host else "$host:${uri.port}"
    }.getOrElse { trimmed.removePrefix("https://").removePrefix("http://").trimEnd('/') }
}
class SurfaceClient(context: Context, val readonly: Boolean = false, private val formFactor: String = "mobile", private val allowEmulator: Boolean = false, identity: SurfaceIdentity? = null) {
    private val identity = identity ?: if (readonly) SurfaceIdentity.wear() else SurfaceIdentity.companion(formFactor)
    private val appContext = context.applicationContext
    private val vault = CredentialVault(context.applicationContext)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val http = OkHttpClient.Builder().callTimeout(15,TimeUnit.SECONDS).connectTimeout(10,TimeUnit.SECONDS).followRedirects(false).followSslRedirects(false).build()
    private val mutable = MutableStateFlow(SurfaceState())
    val state: StateFlow<SurfaceState> = mutable
    private val attentionSeen = mutableSetOf<String>()
    fun clearAttentionNotice() { mutable.value = mutable.value.copy(attentionNotice=false) }
    private val cache = SyncCache()
    val consumptionEligible: Boolean get() = !readonly && identity.formFactor !in listOf("ambient", "wearable", "iot")
    private var consumptionSupported = false
    private var helloReceived = false
    private val legacySocketEndpoints = mutableSetOf<String>()
    private var consumptionSerial = 0
    private var negotiatedCapabilities = listOf("device_profile", "presentation_tiers")
    fun clearConsumption() { consumptionSerial++; mutable.value = mutable.value.copy(consumption=emptyList(),consumptionStatus="连接后可查看 AI 消耗") }
    suspend fun refreshConsumption(days: Int) {
        clearConsumption()
        if (mutable.value.mock) { mutable.value=mutable.value.copy(consumptionStatus="演示中没有消耗记录"); return }
        val unavailable = when {
            !consumptionEligible -> "请在受信任的手机或电脑查看 AI 消耗"
            !mutable.value.connected -> "连接后可查看 AI 消耗"
            !consumptionSupported -> "当前网关尚不支持 AI 消耗，请更新网关"
            "consumption:view" !in mutable.value.scopes -> "尚未授权消耗，请由主人配置工作场景权限与来源"
            else -> null
        }
        if (unavailable != null) { mutable.value=mutable.value.copy(consumptionStatus=unavailable); return }
        val g=generation;val serial=consumptionSerial
        mutable.value=mutable.value.copy(consumptionStatus="正在读取最近采样…")
        try {
            val value=JSONObject(request("/v2/consumption?days=${if(days in listOf(7,30,90)) days else 30}"))
            if(g!=generation || serial!=consumptionSerial || !mutable.value.connected || "consumption:view" !in mutable.value.scopes)return
            val rows=value.getJSONArray("facts")
            val facts=(0 until rows.length()).map { rows.getJSONObject(it) }
            mutable.value=mutable.value.copy(consumption=facts,consumptionStatus=if(!value.getBoolean("configured"))"尚未连接消耗来源" else if(facts.isEmpty())"尚未授权消耗来源" else "")
        } catch (e: CancellationException) { throw e }
        catch (_: Exception) { if(g==generation && serial==consumptionSerial && mutable.value.connected)mutable.value=mutable.value.copy(consumption=emptyList(),consumptionStatus="消耗暂不可用，请检查连接与来源授权") }
    }
    private var personalSerial=0
    private var personalRequest:Job?=null
    fun clearPersonalSummaries(){personalSerial++;personalRequest?.cancel();personalRequest=null;mutable.value=mutable.value.copy(personalSummaries=emptyList(),personalSummaryStatus="仅显示本人明确共享的摘要")}
    suspend fun refreshPersonalSummaries(){
        clearPersonalSummaries()
        val binding=credentials
        if(binding==null||mutable.value.mock||!mutable.value.connected)return
        val serial=personalSerial;val g=generation
        val task=currentCoroutineContext()[Job];personalRequest=task
        val reader=PersonalSummaryClient()
        try {
            val grants=reader.catalog(binding);val summaries=grants.map{reader.fetch(binding,it.grantId)}
            currentCoroutineContext().ensureActive()
            if(serial==personalSerial&&g==generation&&credentials==binding&&mutable.value.connected){
                mutable.value=mutable.value.copy(personalSummaries=summaries.filter{it.expiresAt>System.currentTimeMillis()},personalSummaryStatus=if(summaries.isEmpty())"尚未授予本设备资料摘要权限" else "只读共享摘要；请在可信设备处理")
            }
        }catch(e:CancellationException){throw e}catch(_:Exception){if(serial==personalSerial&&g==generation)mutable.value=mutable.value.copy(personalSummaries=emptyList(),personalSummaryStatus="摘要不可用：请检查解锁、期限及本设备授权")}
        finally{reader.close();if(personalRequest===task)personalRequest=null}
    }
    private var generation = 0
    private var websocket: WebSocket? = null
    private var poller: Job? = null
    private var refreshing = false
    private var manualRefresh = false
    fun setManualRefresh(value: Boolean) { manualRefresh = value }
    private var endpoint: DeviceEndpoint? = null
    private var credentials: DeviceCredentials? = null
    val personalArtifacts=PersonalNativeArtifactController(readonly,{credentials.takeUnless{mutable.value.mock}},{generation},{mutable.value.connected&&!mutable.value.mock})
    val personalInput=PersonalNativeInputController(appContext,readonly,{credentials.takeUnless{mutable.value.mock}},{generation},{mutable.value.connected&&!mutable.value.mock})
    private var pendingId = ""
    private var pairingReceiptAwaitingAuth = false
    private var pushToken: String? = null
    private var reconnectJob: Job? = null
    private var reconnectAttempt = 0
    private val assistant = AssistantTransport { websocket?.send(it.toString()) == true }
    init {
        if (this.identity.demoOnStart) mock()
        else mutable.value = SurfaceState(status="尚未配对", mock=false)
    }
    fun close() { stop(); personalInput.close(); personalArtifacts.close(); scope.cancel(); http.dispatcher.executorService.shutdown(); http.connectionPool.evictAll() }
    fun stop() {
        personalInput.clear();personalArtifacts.clear()
        attentionSeen.clear()
        clearPersonalSummaries();clearConsumption(); consumptionSupported=false
        assistant.reset()
        generation++; poller?.cancel(); poller=null; websocket?.cancel(); websocket=null
        http.dispatcher.cancelAll(); cache.invalidate(); refreshing=false
        pairingReceiptAwaitingAuth=false
        mutable.value=SurfaceState(status="连接已停止",mock=mutable.value.mock,gatewayEndpoint=if(mutable.value.mock)""else mutable.value.gatewayEndpoint,pushStatus=mutable.value.pushStatus)
    }
    fun cancelPairing() {
        if (!mutable.value.pairingInProgress) return
        val savedApproval=pairingReceiptAwaitingAuth
        reconnectJob?.cancel();reconnectAttempt=0;stop();credentials=null;endpoint=null
        mutable.value=SurfaceState(status=if(savedApproval) "配对已保存，可稍后恢复连接" else "已取消配对",mock=false,gatewayEndpoint=formatGatewayEndpoint(vault.load()?.endpoint.orEmpty()))
    }
    fun acknowledgePairing() { mutable.value=mutable.value.copy(pairingCompleted=false) }
    fun disconnect() {
        reconnectJob?.cancel(); reconnectAttempt = 0; pushToken=null; stop(); credentials=null; endpoint=null;vault.clear()
        mutable.value=SurfaceState(status="已清除本机配对",mock=false,gatewayEndpoint="")
    }
    fun restoreIfPaired() { if(vault.load()!=null)restore() }
    fun restore() { val saved=vault.load();if(saved==null){mutable.value=SurfaceState(status="尚未配对",mock=false)}else connect(saved.endpoint,saved) }
    fun rememberedEndpoint(): String = vault.load()?.endpoint.orEmpty()
    fun presentationCredentials(): DeviceCredentials? = if (mutable.value.mock) null else credentials
    var speechHandler: ((org.json.JSONObject) -> Unit)? = null
    fun hasBinding(): Boolean = vault.load() != null
    fun clearError() { mutable.value=mutable.value.copy(error=null) }
    fun mock(scenario: String = "calm") {
        stop();val now=Instant.now();val stamp=if(scenario=="stale")now.minusSeconds(600)else now
        val items=mutableListOf(SyncItem("usage","fixture-usage",JSONObject().put("provider","Codex").put("account","演示账号").put("window","5 小时").put("value",if(scenario=="unknown")JSONObject.NULL else 42).put("observed_at",stamp.toString()).put("stale",scenario=="stale")))
        if(scenario in listOf("running","attention"))items.add(SyncItem("source","fixture-source",JSONObject().put("title","合成任务").put("status",if(scenario=="attention")"needs_attention" else "running")))
        if(scenario=="attention")items.add(SyncItem("activity","00000000-0000-4000-8000-000000000001",JSONObject().put("title",if(readonly)"有事项待查看"else "设计方案等待查看").put("body",if(readonly)"请在手机查看"else "合成来源已完成整理，查看后可显式标为已读。").put("read_at",JSONObject.NULL).put("status","unread")))
        mutable.value=SurfaceState(items=items,status="合成演示 · 未连接真实来源",scopes=if(readonly)setOf("activity:view","quota:view")else setOf("activity:view","activity:read","quota:view","consumption:view"),connected=true,mock=true,lastSync=now,linkPhase=SurfaceLinkPhase.READY)
        val phase = mapOf("unpaired" to SurfaceLinkPhase.UNPAIRED, "verifying" to SurfaceLinkPhase.VERIFYING, "pairing" to SurfaceLinkPhase.PAIRING, "offline" to SurfaceLinkPhase.RECONNECTING, "revoked" to SurfaceLinkPhase.REVOKED)[scenario]
        if (phase != null) mutable.value = mutable.value.copy(items=emptyList(),scopes=emptySet(),connected=false,linkPhase=phase,pairingCode=if(scenario=="pairing") "482 719" else null,lastSync=null)
        else if (scenario == "empty") mutable.value=mutable.value.copy(items=emptyList())
        else if (scenario == "no-permission") mutable.value=mutable.value.copy(items=emptyList(),scopes=emptySet())
        else if (scenario == "long-content") mutable.value=mutable.value.copy(items=items + (1..8).map { SyncItem("activity","visual-$it",JSONObject().put("title","跨设备界面适配与一段很长的项目任务标题，检查窄屏换行和状态完整展示 $it").put("body","这是一段合成详情，用于检查阅读与操作布局。").put("status","unread").put("read_at",JSONObject.NULL)) })
    }
    fun connect(text: String, existing: DeviceCredentials? = null) {
        val resumingApprovedPairing=existing!=null && pairingReceiptAwaitingAuth && credentials?.deviceId==existing.deviceId
        val pushEnabled=appContext.getSharedPreferences("octoooo-push",Context.MODE_PRIVATE).getBoolean("enabled",false)
        val retainedPush=if(pushEnabled && mutable.value.pushStatus != "未开启") mutable.value.pushStatus else if(pushEnabled) "已开启 · 网关直连推送" else "未开启"
        reconnectJob?.cancel()
        stop();credentials=null;pairingReceiptAwaitingAuth=resumingApprovedPairing
        mutable.value=SurfaceState(status=if(existing==null) "正在连接" else "正在验证设备授权",mock=false,gatewayEndpoint=if(existing!=null)formatGatewayEndpoint(existing.endpoint) else "",linkPhase=SurfaceLinkPhase.VERIFYING,pairingInProgress=existing==null||resumingApprovedPairing,pushStatus=retainedPush)
        val remote=try{DeviceEndpoint(text,allowEmulator,identity.allowLanHttp)}catch(_:Exception){mutable.value=SurfaceState(status=if(identity.allowLanHttp)"地址无效，请输入网关根地址"else"地址无效，请输入 HTTPS 根地址",mock=false);return}
        endpoint=remote;credentials=existing;pendingId=existing?.deviceId?:"${identity.devicePrefix}-${UUID.randomUUID()}"
        val g=generation
        helloReceived=false
        websocket=http.newWebSocket(Request.Builder().url(remote.socket + if(consumptionEligible && text !in legacySocketEndpoints)"?consumption=1" else "").build(),object: WebSocketListener(){
            override fun onMessage(ws:WebSocket,text:String){scope.launch{if(g!=generation)return@launch
                try{handle(JSONObject(text),g,ws,remote.base.toString())}catch(_:Exception){cache.invalidate();mutable.value=mutable.value.copy(items=emptyList(),status="消息无效 · 内容已清除")}
            }}
            override fun onFailure(ws:WebSocket,t:Throwable,response:Response?){scope.launch{
                if(g!=generation)return@launch
                if(!helloReceived && consumptionEligible && legacySocketEndpoints.add(text)){connect(text,existing);return@launch}
                lost(g)
            }}
            override fun onClosed(ws:WebSocket,code:Int,reason:String){scope.launch{lost(g)}}
        })
    }
    private fun lost(g:Int){
        if(g!=generation)return
        personalInput.clear();personalArtifacts.clear()
        clearConsumption()
        assistant.reset()
        cache.invalidate();poller?.cancel()
        // A previous saved binding must not silently replace a new pairing attempt.
        val bound = credentials != null && vault.load() != null
        mutable.value=mutable.value.copy(items=emptyList(),scopes=emptySet(),connected=false,gatewayEndpoint=if(bound)formatGatewayEndpoint(credentials?.endpoint.orEmpty())else "",linkPhase=if(bound)SurfaceLinkPhase.RECONNECTING else SurfaceLinkPhase.FAILED,pairingCode=null,pairingInProgress=bound&&pairingReceiptAwaitingAuth,status=if(bound&&pairingReceiptAwaitingAuth)"配对已保存，正在重新验证连接" else if(bound)"连接中断 · 正在重连" else "连接中断 · 请重新配对",lastSync=null)
        if(bound) scheduleRestore()
    }
    private fun scheduleRestore() {
        reconnectJob?.cancel()
        val wait = minOf(800L * (1 shl reconnectAttempt.coerceAtMost(4)), 12_000L)
        reconnectAttempt += 1
        val g = generation
        reconnectJob = scope.launch {
            delay(wait)
            if (g != generation || mutable.value.connected || vault.load() == null) return@launch
            restore()
        }
    }
    private fun auth(ws:WebSocket,value:DeviceCredentials){ws.send(JSONObject().put("type","auth").put("device_id",value.deviceId).put("token",value.token).put("protocol_version","1.1.0").put("capabilities",JSONArray(negotiatedCapabilities)).toString())}
    private fun handle(v:JSONObject,g:Int,ws:WebSocket,endpointText:String){
        when(v.optString("type")){
            "hello"->{
                helloReceived=true
                val advertised=v.optJSONArray("capabilities")?:JSONArray()
                val supported=(0 until advertised.length()).map { advertised.optString(it) }
                consumptionSupported=consumptionEligible && "consumption_v1" in supported
                negotiatedCapabilities=listOf("device_profile","presentation_tiers").filter { it in supported } + if(consumptionSupported)listOf("consumption_v1")else emptyList()
                val binding=credentials
                if(binding!=null)auth(ws,binding)else ws.send(JSONObject().put("type","pair.request").put("device_id",pendingId).put("label",identity.label).put("protocol_version","1.1.0").put("capabilities",JSONArray(negotiatedCapabilities)).put("profile",JSONObject().put("form_factor",identity.formFactor).put("occasion",identity.occasion).put("mobility",identity.mobility).put("presentation_cap",identity.presentationCap).put("auth_class",identity.authClass)).toString())
            }
            "pairing.required"->mutable.value=mutable.value.copy(linkPhase=SurfaceLinkPhase.PAIRING,pairingCode=v.getString("code"),status="请在主人端核对配对码")
            "pairing.approved"->{
                if(v.getString("device_id")!=pendingId)return
                val binding=DeviceCredentials(endpointText,pendingId,v.getString("token"))
                try{vault.save(binding)}catch(_:Exception){stop();mutable.value=SurfaceState(status="无法安全保存设备凭据",mock=false);return}
                credentials=binding;pairingReceiptAwaitingAuth=true
                mutable.value=mutable.value.copy(pairingCode=null,gatewayEndpoint=formatGatewayEndpoint(endpointText),linkPhase=SurfaceLinkPhase.VERIFYING,status="网关已同意，正在验证授权");auth(ws,binding)
            }
            "auth.ok"->{
                reconnectAttempt=0;reconnectJob?.cancel()
                val values=v.getJSONObject("device").getJSONArray("scopes");val scopes=(0 until values.length()).map{values.getString(it)}.toSet()
                val completedPairing=pairingReceiptAwaitingAuth
                pairingReceiptAwaitingAuth=false
                mutable.value=mutable.value.copy(scopes=scopes,connected=true,gatewayEndpoint=formatGatewayEndpoint(endpointText),linkPhase=SurfaceLinkPhase.READY,pairingInProgress=false,pairingCompleted=completedPairing,status="已连接 · 设备授权范围")
                if(identity.enablePush){
                    if(!readonly && !appContext.getSharedPreferences("octoooo-push",Context.MODE_PRIVATE).getBoolean("enabled",false))scope.launch{disablePush()}
                    else pushToken?.let { registerPushToken("fcm",it) }
                }
                poller?.cancel();poller=scope.launch{refreshNow();while(isActive && g==generation){delay(15000);if(!manualRefresh)refreshNow()}}
            }
            "error"->{
                assistant.offer(v)
                when(v.optString("code")){
                    "authorization_changed"->{val saved=credentials;stop();if(saved!=null)connect(saved.endpoint,saved)}
                    "auth_failed","device_revoked"->{stop();credentials=null;vault.clear();mutable.value=SurfaceState(status="授权失效，请重新配对",mock=false,gatewayEndpoint="",linkPhase=SurfaceLinkPhase.REVOKED)}
                    else->mutable.value=mutable.value.copy(error="请求未完成，请检查设备授权")
                }
            }
            "audio.accepted","audio.result","assistant.reply","assistant.action_result","assistant.status"->assistant.offer(v)
            "presentation.speech"->speechHandler?.invoke(v)
            "activity.created"->{
                val activity=v.optJSONObject("activity")
                if(mutable.value.connected && activity?.optString("urgency")=="high" && activity.optString("status")=="unread") {
                    val id=activity.optString("id")
                    if(id.isNotEmpty() && id !in attentionSeen) {
                        if(attentionSeen.size>=256)attentionSeen.clear()
                        attentionSeen.add(id);mutable.value=mutable.value.copy(attentionNotice=true)
                    }
                }
                if(!manualRefresh)refresh()
            }
            "sync","activity.updated","quota.updated"->if(!manualRefresh)refresh()
        }
    }
    fun pushStatus(text:String) { mutable.value=mutable.value.copy(pushStatus=text) }
    suspend fun pushAvailable(provider:String):Boolean {
        if(!identity.enablePush){pushStatus("智慧屏不使用系统推送");return false}
        if(readonly || mutable.value.mock || !mutable.value.connected){pushStatus("请先连接网关");return false}
        val binding=credentials?:return false;val g=generation
        return try {
            val result=withContext(Dispatchers.IO){PushRegistration.update(binding,"GET",allowEmulator=allowEmulator)}
            if(g!=generation)false else {
                val values=result.optJSONArray("configured")?:JSONArray()
                (0 until values.length()).any{values.optString(it)==provider}
            }
        }catch(_:Exception){false}
    }
    fun registerPushToken(provider:String,token:String) {
        if(!identity.enablePush)return
        if(!appContext.getSharedPreferences("octoooo-push",Context.MODE_PRIVATE).getBoolean("enabled",false))return
        pushToken=token
        if(readonly || mutable.value.mock || !mutable.value.connected)return
        val binding=credentials?:return;val g=generation
        scope.launch {
            try { withContext(Dispatchers.IO){PushRegistration.registerIfEnabled(appContext,binding,provider,token,allowEmulator=allowEmulator)};if(g==generation)pushStatus("已开启 · 直连与 FCM 双通道") }
            catch(_:Exception){if(g==generation)pushStatus("已开启 · 网关直连推送")}
        }
    }
    suspend fun disablePush(clearPairing:Boolean=false) {
        appContext.getSharedPreferences("octoooo-push",Context.MODE_PRIVATE).edit().putBoolean("enabled",false).apply()
        pushToken=null
        val binding=credentials;val g=generation
        if(clearPairing)disconnect()
        if(binding==null){if(g==generation)pushStatus("未开启");return}
        try { withContext(Dispatchers.IO){PushRegistration.update(binding,"DELETE",allowEmulator=allowEmulator)};if(g==generation)pushStatus("未开启") }
        catch(_:Exception){if(g==generation)pushStatus("未开启")}
    }
    fun refresh(){scope.launch{refreshNow()}}
    private suspend fun request(path:String,method:String="GET",body:JSONObject?=null):String {
        val remote=endpoint?:throw IllegalStateException();val binding=credentials?:throw IllegalStateException()
        val builder=Request.Builder().url(remote.url(path)).header("Authorization","Bearer ${binding.token}").header("x-octo-device-id",binding.deviceId).header("Octoooo-Protocol-Version","1.1.0")
        if(path.startsWith("/v2/consumption?"))builder.header("Octoooo-Consumption-Version","1").header("Cache-Control","no-store")
        if(method=="POST"){
            if(body==null)builder.post(RequestBody.create(null,ByteArray(0)))
            else builder.post(RequestBody.create("application/json; charset=utf-8".toMediaType(),body.toString()))
        }
        return withContext(Dispatchers.IO){http.newCall(builder.build()).execute().use{response->
            if(response.code in listOf(401,403,409))throw HttpFailure(response.code)
            if(response.code==429)throw HttpFailure(429)
            check(response.code==200);response.body?.string()?:error("empty response")
        }}
    }
    suspend fun presentationPoster(): ByteArray? {
        val binding = credentials ?: return null
        val remote = endpoint ?: return null
        val link = generation
        suspend fun get(path: String): ByteArray = withContext(Dispatchers.IO) {
            val request = Request.Builder().url(remote.url(path)).header("Authorization", "Bearer ${binding.token}")
                .header("x-octo-device-id", binding.deviceId).build()
            http.newCall(request).execute().use { response ->
                check(response.isSuccessful)
                val body = response.body ?: error("Missing poster")
                check(body.contentLength() <= 512 * 1024)
                val data = readBounded(body.byteStream(), 512 * 1024)
                check(data.size <= 512 * 1024)
                data
            }
        }
        return runCatching {
            val avatar = JSONObject(String(get("/v2/presentation/bootstrap"), Charsets.UTF_8)).optJSONObject("avatar") ?: return null
            if (!avatar.optBoolean("effective_enabled")) return null
            val id = avatar.optString("id"); check(id.matches(Regex("[0-9a-f]{32}")))
            val manifest = JSONObject(String(get("/v2/presentation/avatars/$id/manifest"), Charsets.UTF_8))
            check(manifest.optInt("version") == avatar.optInt("version"))
            val poster = manifest.optString("poster"); check(poster.matches(Regex("[A-Za-z0-9._-]{1,64}")))
            val bytes = get("/v2/presentation/avatars/$id/assets/$poster")
            if (generation == link && mutable.value.connected) bytes else null
        }.getOrNull()
    }
    fun agentStorageKey(): String = credentials?.let { binding ->
        java.security.MessageDigest.getInstance("SHA-256").digest("${binding.endpoint}:${binding.deviceId}:${binding.token}".toByteArray()).joinToString("") { "%02x".format(it) }
    } ?: "unpaired"
    suspend fun agentRequest(path: String, body: JSONObject? = null): JSONObject {
        val remote = endpoint ?: error("尚未连接")
        val binding = credentials ?: error("尚未配对")
        check(remote.base.scheme == "https" || remote.base.host in listOf("127.0.0.1", "localhost", "10.0.2.2")) { "项目提问需要 HTTPS 设备入口" }
        val g = generation
        val builder = Request.Builder().url(remote.url("/v2/agent-input/$path"))
            .header("Authorization", "Bearer ${binding.token}").header("x-octo-device-id", binding.deviceId)
            .header("Octoooo-Protocol-Version", "1.1.0")
        if (body != null) builder.post(RequestBody.create("application/json; charset=utf-8".toMediaType(), body.toString()))
        val result = withContext(Dispatchers.IO) { http.newCall(builder.build()).execute().use { response ->
            val raw = JSONObject(response.body?.string() ?: "{}")
            check(response.code in 200..299) {
                val detail = raw.optString("error").ifEmpty { raw.optString("message") }
                val kind = when (response.code) { 403 -> "无项目控制授权"; 409 -> "目标或轮次冲突"; 429 -> "队列已满"; 503 -> "控制实例离线或超时"; else -> "请求未完成（${response.code}）" }
                "$kind。${detail.ifEmpty { "请刷新核对" }}"
            }
            raw
        } }
        check(g == generation) { "设备绑定已变化" }
        return result
    }
    suspend fun transcribeProject(pcm: ByteArray, conversation: String, turn: String): JSONObject =
        assistant.uploadPcm(pcm, conversation, turn, transcriptionOnly = true)

    suspend fun assistantStatus(): JSONObject {
        if (mutable.value.mock) return JSONObject()
            .put("permissions", JSONObject().put("assistant_query", true).put("activity_actions", true).put("voice_input", false))
            .put("service", JSONObject().put("stt", JSONObject().put("state", "unconfigured")))
        return JSONObject(request("/v1/assistant/status"))
    }
    suspend fun assistantConfirm(conversationId: String, turnId: String, confirmationId: String, option: String): JSONObject {
        return JSONObject(request("/v1/assistant/confirmations", "POST", JSONObject()
            .put("conversation_id", conversationId)
            .put("turn_id", turnId)
            .put("confirmation_id", confirmationId)
            .put("option", option)
            .put("channel", "device")))
    }
    suspend fun assistantTurn(conversationId: String, turnId: String, text: String): JSONObject {
        return JSONObject(request("/v1/assistant/turns", "POST", JSONObject()
            .put("conversation_id", conversationId)
            .put("turn_id", turnId)
            .put("text", text)
            .put("channel", "device")))
    }
    suspend fun uploadAssistantAudio(pcm: ByteArray, conversationId: String, turnId: String, onSent: (() -> Unit)? = null): JSONObject =
        assistant.uploadPcm(pcm, conversationId, turnId, onSent = onSent)
    suspend fun awaitAssistantReply(turnId: String): JSONObject = assistant.awaitReply(turnId)
    fun cancelAssistant(conversationId: String, turnId: String?) = assistant.cancelTurn(conversationId, turnId)
    private suspend fun refreshNow(){
        if(mutable.value.mock || !mutable.value.connected || refreshing)return
        refreshing=true;val g=generation;val epoch=cache.epoch
        try{
            if(cache.cursor==null){
                var next:String?=null
                do{
                    val path=if(next==null)"/v2/sync/snapshot?limit=50"else "/v2/sync/snapshot?page=${java.net.URLEncoder.encode(next,"UTF-8")}&limit=50"
                    val page=JSONObject(request(path));if(g!=generation)return
                    check(cache.snapshot(page,epoch));next=page.nullableString("next_page")
                }while(next!=null)
            }else{
                var more:Boolean
                do{
                    val cursor=cache.cursor?:break
                    val page=JSONObject(request("/v2/sync/delta?cursor=${java.net.URLEncoder.encode(cursor,"UTF-8")}"));if(g!=generation)return
                    check(cache.delta(page,epoch,cursor));more=page.getBoolean("has_more")
                }while(more)
            }
            if(g==generation)mutable.value=mutable.value.copy(items=cache.items(),linkPhase=SurfaceLinkPhase.READY,status="已同步 · 设备授权范围",lastSync=Instant.now())
        }catch(e:Exception){
            if(g!=generation || e is CancellationException)return
            cache.invalidate();mutable.value=mutable.value.copy(items=emptyList(),lastSync=null,linkPhase=SurfaceLinkPhase.RECONNECTING,status="同步未完成 · 内容已清除")
            if(e is HttpFailure && e.status in listOf(401,403)){stop();credentials=null;vault.clear();mutable.value=SurfaceState(status="授权失效，请重新配对",mock=false,linkPhase=SurfaceLinkPhase.REVOKED)}
        }finally{if(g==generation)refreshing=false}
    }
    fun markRead(id:String)=updateReadState(id,false)
    fun dismiss(id:String)=updateReadState(id,true)
    private fun updateReadState(id:String,dismiss:Boolean){
        val state=mutable.value
        if(readonly || "activity:read" !in state.scopes)return
        val item=state.items.firstOrNull{it.kind=="activity" && it.id==id}?:return
        if(state.mock){mutable.value=state.copy(items=state.items.map{if(it.key==item.key)it.copy(value=JSONObject(it.value.toString()).apply{if(!dismiss)put("read_at",Instant.now().toString())}.put("status",if(dismiss)"dismissed"else"read"))else it});return}
        if(runCatching{UUID.fromString(id)}.isFailure)return
        val g=generation
        scope.launch{try{request("/v1/activities/$id/${if(dismiss)"dismiss"else"read"}","POST");if(g==generation)refreshNow()}catch(e:Exception){
            if(g!=generation || e is CancellationException)return@launch
            cache.invalidate();mutable.value=mutable.value.copy(items=emptyList(),error="未确认读态更新，请重新同步")
        }}
    }
}
private class HttpFailure(val status:Int):Exception()
