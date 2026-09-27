package org.octoooo.r6

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.UUID

@Composable
fun ProjectVoicePane(
    client: SurfaceClient,
    target: VoiceTarget,
    projects: List<JSONObject>,
    sessions: List<JSONObject>,
    catalogReady: Boolean,
    catalogError: String,
    onRequestMic: (((Boolean) -> Unit) -> Unit),
    onRecordingChange: (Boolean) -> Unit,
) {
    key(client.agentStorageKey(), target, catalogReady) { ProjectVoiceContent(client, target, projects, sessions, catalogReady, catalogError, onRequestMic, onRecordingChange) }
}

@Composable
private fun ProjectVoiceContent(
    client: SurfaceClient,
    target: VoiceTarget,
    projects: List<JSONObject>,
    sessions: List<JSONObject>,
    catalogReady: Boolean,
    catalogError: String,
    onRequestMic: (((Boolean) -> Unit) -> Unit),
    onRecordingChange: (Boolean) -> Unit,
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("anyvia-agent-input", android.content.Context.MODE_PRIVATE) }
    val pendingKey = remember { "pending-${client.agentStorageKey()}-${(target as? VoiceTarget.Session)?.value?.optString("source_key") ?: "voice"}" }
    val recorder = remember { RecordingPlatform.create(context) }
    val conversation = remember { UUID.randomUUID().toString() }
    var turn by remember { mutableStateOf<String?>(null) }
    var session by remember { mutableStateOf<String?>((target as? VoiceTarget.Session)?.value?.optString("id")) }
    var project by remember { mutableStateOf<JSONObject?>(when (target) {
        is VoiceTarget.Project -> target.value
        is VoiceTarget.Session -> projects.firstOrNull { it.optString("id") == target.value.optString("project_id") }
        else -> null
    }) }
    var text by remember { mutableStateOf("") }
    var status by remember { mutableStateOf(if (catalogReady) "" else "正在加载已授权项目") }
    var pending by remember { mutableStateOf<JSONObject?>(null) }
    var messages by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var recording by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var recognizing by remember { mutableStateOf(false) }
    var canSteer by remember { mutableStateOf(false) }
    var paused by remember { mutableStateOf(false) }
    var steerConfirm by remember { mutableStateOf<Pair<JSONObject, String>?>(null) }
    fun rows(value: JSONObject, key: String): List<JSONObject> = value.optJSONArray(key)?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } } ?: emptyList()
    val unknownDelivery = messages.any { it.optString("state") == "delivery_unknown" }
    val sessionBusy = messages.any { it.optString("state") == "delivered" || it.optString("state") == "dispatching" }
    val targetReady = target is VoiceTarget.Project || target is VoiceTarget.Session

    LaunchedEffect(client.agentStorageKey(), target) {
        if (!catalogReady) return@LaunchedEffect
        status = when {
            catalogError.isNotEmpty() -> catalogError
            target is VoiceTarget.Unavailable -> "这个任务目前仅能查看，尚未连接原会话控制通道。"
            target is VoiceTarget.Session -> "继续原会话：${target.value.optString("title")}"
            target is VoiceTarget.Project -> "所选项目；首次发送才创建会话。"
            else -> "尚无项目提问授权，请在主人端登记项目和控制实例。"
        }
        try {
            val saved = prefs.getString(pendingKey, null)
            if (saved != null) {
                val body = JSONObject(saved); pending = body; text = body.optString("text")
                session = body.optString("session_id").takeIf { it.isNotEmpty() }
                val targetProject = body.optString("project_id").ifEmpty { sessions.firstOrNull { it.optString("id") == session }?.optString("project_id").orEmpty() }
                project = projects.firstOrNull { it.optString("id") == targetProject }
                status = "有一条提交需要核对；重试会复用原目标、正文和请求ID。"
            }
        } catch (e: Exception) { if (e !is CancellationException) status = e.message ?: "无法读取项目" }
    }
    LaunchedEffect(session) {
        val selected = session ?: return@LaunchedEffect
        while (true) {
            try { val value = client.agentRequest("queue?session_id=$selected"); messages = rows(value, "messages"); canSteer = value.optBoolean("steer"); paused = value.optJSONObject("session")?.optInt("paused") == 1 }
            catch (e: Exception) { if (e is CancellationException) throw e; messages = emptyList(); status = e.message ?: "队列暂不可用" }
            delay(2000)
        }
    }
    DisposableEffect(Unit) { onDispose { recorder.cancel(); onRecordingChange(false); client.cancelAssistant(conversation, turn) } }
    fun submit() {
        if (busy || recording || !targetReady) return
        if (pending == null && session == null && project == null) { status = "暂不可提问，尚无授权目标。"; return }
        val body = pending ?: JSONObject().put("request_id", UUID.randomUUID().toString()).put("text", text).apply {
            if (session != null) put("session_id", session)
            else { put("project_id", project!!.getString("id")); put("workspace_revision", project!!.getString("workspace_revision")) }
        }
        pending = body
        if (!prefs.edit().putString(pendingKey, body.toString()).commit()) { status = "无法保存请求，请重试"; return }
        busy = true
        scope.launch {
            try {
                val response = client.agentRequest("requests", body)
                session = response.getString("session_id"); text = ""; pending = null; prefs.edit().remove(pendingKey).apply()
                status = "问题已保存；排队、原生接收和完成状态见下方。"
            } catch (e: Exception) { if (e !is CancellationException) status = "送达待核对。${e.message.orEmpty()}" }
            finally { busy = false }
        }
    }
    fun stopRecording() {
        if (!recording) return
        recording = false; onRecordingChange(false)
        val pcm = recorder.stop()
        val duration = (pcm.size * 1000L) / (DisplayRecorder.SAMPLE_RATE * 2)
        if (duration < DisplayRecorder.MIN_MS) { status = "录音过短，请再说一次"; return }
        val id = UUID.randomUUID().toString(); turn = id
        recognizing = true; status = "正在识别"
        scope.launch {
            try {
                val result = client.transcribeProject(pcm, conversation, id)
                if (result.optString("status") == "recognized") {
                    text = result.optString("text")
                    status = "已识别，正在发送"
                    submit()
                }
                else status = AssistantMessages.failureText(result)
            } catch (e: Exception) { if (e !is CancellationException) status = e.message ?: "识别失败" }
            finally { recognizing = false }
        }
    }
    LaunchedEffect(recording) { if (recording) { delay(AudioCapture.MAX_MS.toLong()); stopRecording() } }
    fun action(message: JSONObject, kind: String, expected: String? = null) {
        busy = true
        scope.launch {
            try {
                val body = JSONObject().put("action_id", UUID.randomUUID().toString()).put("request_id", message.getString("id"))
                    .put("revision", message.getInt("revision")).put("action", kind)
                if (expected != null) body.put("expected_turn_id", expected)
                client.agentRequest("actions", body)
                val value = client.agentRequest("queue?session_id=$session"); messages = rows(value, "messages")
                status = "操作已返回，请查看当前回执。"
            } catch (e: Exception) { if (e !is CancellationException) status = "请刷新核对操作结果：${e.message.orEmpty()}" }
            finally { busy = false }
        }
    }
    val primaryLabel = when {
        recording -> "结束说话"
        recognizing -> "正在识别"
        busy -> "正在发送"
        pending != null -> "核对并重试原请求"
        unknownDelivery -> "送达待核对"
        !targetReady -> "暂不可提问"
        text.isNotBlank() -> if (sessionBusy) "发送并排队" else "发送"
        else -> "开始说话"
    }
    Column(Modifier.fillMaxSize()) {
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(status)
            project?.let { Text("${it.getString("name")} · Codex · 网关主机 · ${if (session == null) "新会话" else "继续原会话"}") }
            pending?.let { Text("提交结果尚未确认，请重试原请求或稍后回来核对。关闭页面会保留请求，不代表撤回。请求 ${it.optString("request_id")}") }
            Text("新会话使用只读文件沙箱；已有会话沿用原生权限。关闭页面不会停止已提交的任务。")
            if (session != null) TextButton(onClick = { session = null; messages = emptyList(); text = "" }, enabled = !busy && !recording && pending == null) { Text("另开新会话") }
            messages.forEach { m ->
                HorizontalDivider()
                Text(m.optString("text"))
                val state = m.optString("state")
                Text(when (state) { "queued" -> "已排队 · ${m.optString("reason")}"; "dispatching" -> "正在发送"; "delivered" -> "原生已接收，正在等待结果"; "completed" -> "原生轮次已结束"; "delivery_unknown" -> "送达结果未知，不会自动重发。请求 ${m.optString("id")} · ${m.optString("reason")}"; "cancelled" -> "已撤回"; "expired" -> "已过期，未发送"; else -> "未完成 · ${m.optString("reason")}" })
                if (m.optString("result").isNotEmpty()) Text(m.optString("result"))
                if (state == "queued") Row {
                    if (paused) TextButton(onClick = { action(m, "resume") }, enabled = !busy) { Text("恢复队列") }
                    TextButton(onClick = { action(m, "promote") }, enabled = !busy) { Text("优先下一条") }
                    TextButton(onClick = { action(m, "cancel") }, enabled = !busy) { Text("撤回") }
                    if (canSteer && messages.any { it.optString("state") == "delivered" }) TextButton(onClick = {
                        val expected = messages.lastOrNull { it.optString("state") == "delivered" }?.optString("native_turn")
                        if (!expected.isNullOrEmpty()) steerConfirm = m to expected
                    }, enabled = !busy) { Text("立即补充当前轮") }
                }
            }
        }
        HorizontalDivider()
        Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            OutlinedTextField(
                value = text,
                onValueChange = { text = it },
                enabled = !busy && !recording && !recognizing && pending == null && targetReady,
                label = { Text("输入问题") },
                modifier = Modifier.weight(1f).testTag("project-question"),
            )
            if (recording) TextButton(onClick = { recorder.cancel(); recording = false; onRecordingChange(false); status = "已取消，本轮不会继续处理。" }) { Text("取消") }
            Button(
                onClick = {
                    if (recording) stopRecording()
                    else if (pending != null || text.isNotBlank()) submit()
                    else onRequestMic { allowed ->
                        if (allowed && recorder.start()) { recording = true; onRecordingChange(true); status = "正在聆听" }
                        else status = "无法开始录音，请检查麦克风权限"
                    }
                },
                enabled = when {
                    recording -> true
                    recognizing || busy || unknownDelivery || !targetReady -> false
                    pending != null -> true
                    else -> text.isNotBlank() || project != null
                },
                modifier = Modifier.testTag("project-send"),
            ) { Text(primaryLabel) }
        }
    }
    steerConfirm?.let { (m, expected) ->
        AlertDialog(onDismissRequest = { steerConfirm = null }, title = { Text("补充当前执行轮？") }, text = { Text(m.optString("text")) },
            confirmButton = { TextButton(onClick = { steerConfirm = null; action(m, "steer", expected) }) { Text("确认补充") } },
            dismissButton = { TextButton(onClick = { steerConfirm = null }) { Text("保留排队") } })
    }
}
