package org.octoooo.r6

import kotlinx.coroutines.*
import okhttp3.*
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class DirectPushClient(
    private val allowEmulator: Boolean,
    private val loadBinding: () -> DeviceCredentials?,
    private val isActive: () -> Boolean,
    private val onUnreadActivity: (String) -> Unit,
    private val onRevoked: () -> Unit,
    private val onStopRequested: () -> Unit,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val http = OkHttpClient.Builder()
        .callTimeout(15, TimeUnit.SECONDS)
        .connectTimeout(10, TimeUnit.SECONDS)
        .pingInterval(25, TimeUnit.SECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()

    private var websocket: WebSocket? = null
    private var reconnectJob: Job? = null
    private var reconnectAttempt = 0
    private var generation = 0

    fun connectIfNeeded() {
        scope.launch {
            if (!isActive()) {
                onStopRequested()
                return@launch
            }
            if (websocket != null) return@launch
            val binding = loadBinding() ?: run {
                onStopRequested()
                return@launch
            }
            openSocket(binding)
        }
    }

    fun onNetworkAvailable() {
        scope.launch {
            if (websocket == null && isActive()) {
                reconnectAttempt = 0
                reconnectJob?.cancel()
                val binding = loadBinding() ?: run {
                    onStopRequested()
                    return@launch
                }
                openSocket(binding)
            }
        }
    }

    fun close() {
        generation++
        reconnectJob?.cancel()
        websocket?.cancel()
        websocket = null
        scope.cancel()
        http.dispatcher.executorService.shutdown()
        http.connectionPool.evictAll()
    }

    private fun openSocket(binding: DeviceCredentials) {
        val endpoint = try {
            DeviceEndpoint(binding.endpoint, allowEmulator = allowEmulator, allowLanHttp = false)
        } catch (_: Exception) {
            onStopRequested()
            return
        }
        val g = ++generation
        websocket = http.newWebSocket(
            Request.Builder().url(endpoint.socket).build(),
            object : WebSocketListener() {
                override fun onMessage(webSocket: WebSocket, text: String) {
                    scope.launch {
                        if (g != generation) return@launch
                        runCatching { handleMessage(webSocket, binding, endpoint, JSONObject(text), g) }
                    }
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    scope.launch { if (g == generation) scheduleReconnect() }
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    scope.launch { if (g == generation) scheduleReconnect() }
                }
            },
        )
    }

    private fun handleMessage(ws: WebSocket, binding: DeviceCredentials, endpoint: DeviceEndpoint, message: JSONObject, g: Int) {
        when (message.optString("type")) {
            "hello" -> {
                ws.send(
                    JSONObject()
                        .put("type", "auth")
                        .put("device_id", binding.deviceId)
                        .put("token", binding.token)
                        .put("protocol_version", "1.1.0")
                        .put("capabilities", JSONArray(listOf("device_profile", "presentation_tiers")))
                        .toString(),
                )
            }
            "auth.ok" -> {
                reconnectAttempt = 0
                reconnectJob?.cancel()
                val rawScopes = message.optJSONObject("device")?.optJSONArray("scopes")
                val scopes = if (rawScopes == null) emptySet() else (0 until rawScopes.length()).map { rawScopes.optString(it) }.toSet()
                if ("activity:view" in scopes) {
                    scope.launch { checkSnapshotUnread(binding, endpoint, g) }
                }
            }
            "activity.created" -> {
                val activity = message.optJSONObject("activity") ?: return
                if (activity.optString("status") == "unread") {
                    val id = activity.optString("id")
                    if (id.isNotEmpty()) onUnreadActivity(id)
                }
            }
            "error" -> {
                when (message.optString("code")) {
                    "auth_failed", "device_revoked" -> onRevoked()
                    "authorization_changed" -> scheduleReconnect()
                }
            }
        }
    }

    private suspend fun checkSnapshotUnread(binding: DeviceCredentials, endpoint: DeviceEndpoint, g: Int) {
        val body: String = withContext(Dispatchers.IO) {
            runCatching {
                val req = Request.Builder()
                    .url(endpoint.url("/v2/sync/snapshot?limit=20"))
                    .header("Authorization", "Bearer ${binding.token}")
                    .header("x-octo-device-id", binding.deviceId)
                    .header("Octoooo-Protocol-Version", "1.1.0")
                    .build()
                http.newCall(req).execute().use { resp ->
                    if (resp.code in listOf(401, 403)) "REVOKED"
                    else if (resp.code == 200) resp.body?.string()
                    else null
                }
            }.getOrNull()
        } ?: return
        if (g != generation) return
        if (body == "REVOKED") {
            onRevoked()
            return
        }
        runCatching {
            val items = JSONObject(body).optJSONArray("items") ?: return
            for (i in 0 until items.length()) {
                val row = items.optJSONObject(i) ?: continue
                if (row.optString("kind") != "activity") continue
                val id = row.optString("id")
                val value = row.optJSONObject("value") ?: continue
                if (id.isNotEmpty() && value.optString("status") == "unread" && value.isNull("read_at")) {
                    onUnreadActivity(id)
                }
            }
        }
    }

    private fun scheduleReconnect() {
        websocket?.cancel()
        websocket = null
        reconnectJob?.cancel()
        if (!isActive()) {
            onStopRequested()
            return
        }
        val waitMs = minOf(1_500L * (1 shl reconnectAttempt.coerceAtMost(5)), 30_000L)
        reconnectAttempt += 1
        val g = generation
        reconnectJob = scope.launch {
            delay(waitMs)
            if (g != generation || !isActive()) {
                if (!isActive()) onStopRequested()
                return@launch
            }
            val latest = loadBinding() ?: run {
                onStopRequested()
                return@launch
            }
            openSocket(latest)
        }
    }
}
