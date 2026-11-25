package org.octoooo.r6

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.changedToUp
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.UUID

private enum class CompanionPhase { Ready, Recording, Recognizing, Sending, Failed }

private data class VoiceLine(val id: String, val role: String, val text: String, val source: String, val state: String)

@Composable
fun CompanionVoicePane(
    client: SurfaceClient,
    onRequestMic: (((Boolean) -> Unit) -> Unit),
    modifier: Modifier = Modifier,
    onTitleCollapsed: (String?) -> Unit = {},
    onActiveWorkChange: (Boolean) -> Unit = {},
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val prefs = remember { context.getSharedPreferences("anyvia-agent-input", android.content.Context.MODE_PRIVATE) }
    val pendingKey = remember { "pending-${client.agentStorageKey()}-companion" }
    val recorder = remember { RecordingPlatform.create(context) }
    val conversation = remember { UUID.randomUUID().toString() }
    val colors = MaterialTheme.colorScheme

    var target by remember { mutableStateOf<VoiceTarget>(VoiceTarget.Anyvia) }
    var projects by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var sessions by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var catalogNote by remember { mutableStateOf("") }
    var picker by remember { mutableStateOf(false) }
    var phase by remember { mutableStateOf(CompanionPhase.Ready) }
    var status by remember { mutableStateOf("") }
    var lines by remember { mutableStateOf<List<VoiceLine>>(emptyList()) }
    var text by remember { mutableStateOf("") }
    var pending by remember { mutableStateOf<JSONObject?>(null) }
    var queue by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var session by remember { mutableStateOf<String?>(null) }
    var canSteer by remember { mutableStateOf(false) }
    var steerConfirm by remember { mutableStateOf<Pair<JSONObject, String>?>(null) }
    var confirm by remember { mutableStateOf<Pair<String, String>?>(null) }
    var elapsedMs by remember { mutableLongStateOf(0L) }
    var level by remember { mutableIntStateOf(0) }
    var cancelHint by remember { mutableStateOf(false) }
    var attempt by remember { mutableStateOf<String?>(null) }
    var attemptTarget by remember { mutableStateOf<VoiceTarget?>(null) }
    var attemptCancelled by remember { mutableStateOf(false) }
    var turnId by remember { mutableStateOf<String?>(null) }
    var held by remember { mutableStateOf(false) }
    var active by remember { mutableStateOf(true) }
    var permissionGeneration by remember { mutableLongStateOf(0L) }
    var permissionPending by remember { mutableStateOf(false) }

    val recording = phase == CompanionPhase.Recording
    val busy = phase == CompanionPhase.Recognizing || phase == CompanionPhase.Sending
    val unknownDelivery = queue.any { it.optString("state") == "delivery_unknown" }
    val sessionBusy = queue.any { it.optString("state") == "delivered" || it.optString("state") == "dispatching" }
    val targetReady = target !is VoiceTarget.Unavailable
    val surfaceState by client.state.collectAsStateWithLifecycle()
    val live = surfaceState.connected && !surfaceState.mock
    val activeVoiceWork = recording || busy || permissionPending || confirm != null || steerConfirm != null || pending != null || text.isNotBlank()
    LaunchedEffect(activeVoiceWork) { onActiveWorkChange(activeVoiceWork) }

    fun rows(value: JSONObject, key: String): List<JSONObject> =
        value.optJSONArray(key)?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } } ?: emptyList()

    fun pushLine(role: String, text: String, source: String, state: String = "") {
        lines = lines + VoiceLine(UUID.randomUUID().toString(), role, text, source, state)
    }

    LaunchedEffect(Unit) {
        try {
            val value = client.agentRequest("catalog")
            projects = rows(value, "projects"); sessions = rows(value, "sessions")
            catalogNote = if (projects.isEmpty() && sessions.isEmpty()) "尚无项目提问授权，可在主人端登记。" else ""
        } catch (e: Exception) {
            if (e is CancellationException) return@LaunchedEffect
            catalogNote = "项目列表不可用，通用助手仍可使用。"
        }
        try {
            val saved = prefs.getString(pendingKey, null)
            if (saved != null) {
                val body = JSONObject(saved); pending = body; text = body.optString("text")
                session = body.optString("session_id").takeIf { it.isNotEmpty() }
                status = "有一条提交需要核对；重试会复用原目标、正文和请求ID。"
            }
        } catch (_: Exception) {}
    }

    LaunchedEffect(session) {
        val selected = session ?: return@LaunchedEffect
        while (true) {
            try {
                val value = client.agentRequest("queue?session_id=$selected")
                queue = rows(value, "messages"); canSteer = value.optBoolean("steer")
            } catch (e: Exception) {
                if (e is CancellationException) throw e; queue = emptyList()
            }
            delay(2000)
        }
    }

    DisposableEffect(Unit) { onDispose { active = false; held = false; permissionGeneration++; onActiveWorkChange(false); recorder.cancel(); client.cancelAssistant(conversation, turnId) } }

    fun submitProject() {
        if (phase == CompanionPhase.Recognizing || phase == CompanionPhase.Sending || phase == CompanionPhase.Recording) return
        if (pending == null && session == null && target !is VoiceTarget.Project) { status = "暂不可提问，尚无授权目标。"; return }
        if (pending == null && text.isBlank()) return
        val body = pending ?: JSONObject().put("request_id", UUID.randomUUID().toString()).put("text", text.trim()).apply {
            if (session != null) put("session_id", session)
            else (target as? VoiceTarget.Project)?.value?.let {
                put("project_id", it.getString("id")); put("workspace_revision", it.getString("workspace_revision"))
            }
        }
        pending = body
        if (!prefs.edit().putString(pendingKey, body.toString()).commit()) { status = "无法保存请求，请重试"; return }
        pushLine("user", body.optString("text"), "voice", "sending")
        phase = CompanionPhase.Sending; status = "正在发送"
        scope.launch {
            try {
                val response = client.agentRequest("requests", body)
                session = response.getString("session_id"); text = ""; pending = null; prefs.edit().remove(pendingKey).apply()
                phase = CompanionPhase.Ready; status = "问题已保存；排队状态见下方。"
            } catch (e: Exception) {
                if (e is CancellationException) return@launch
                phase = CompanionPhase.Ready; status = "送达待核对。${e.message.orEmpty()}"
            }
        }
    }

    fun submitAssistant(value: String) {
        val turn = UUID.randomUUID().toString(); turnId = turn
        pushLine("user", value, "voice", "sending")
        phase = CompanionPhase.Sending; status = "等待回复"
        scope.launch {
            try {
                val result = AssistantMessages.reply(client.assistantTurn(conversation, turn, value))
                if (turnId != turn) return@launch
                when (result.status) {
                    "needs_confirmation" -> {
                        confirm = (result.confirmation?.id ?: "") to result.text
                        phase = CompanionPhase.Ready; status = "需要你确认"
                        pushLine("assistant", result.text.ifEmpty { "需要你确认" }, "assistant", "confirming")
                    }
                    "failed", "cancelled" -> {
                        phase = CompanionPhase.Failed; status = result.errorMessage ?: result.text.ifEmpty { "没有完成，请重试。" }
                    }
                    else -> {
                        phase = CompanionPhase.Ready; status = ""
                        pushLine("assistant", result.text.ifEmpty { "网关返回了空回复。" }, "assistant")
                    }
                }
            } catch (e: Exception) {
                if (e is CancellationException || turnId != turn) return@launch
                phase = CompanionPhase.Failed; status = e.message?.ifEmpty { null } ?: "没有完成，请重试。"
            }
        }
    }

    fun submitText(value: String) {
        val trimmed = value.trim()
        if (trimmed.isEmpty()) return
        if (pending != null || target is VoiceTarget.Project || target is VoiceTarget.Session || session != null) submitProject()
        else submitAssistant(trimmed)
    }

    fun finishRecording() {
        if (phase != CompanionPhase.Recording) return
        val id = attempt ?: return
        phase = CompanionPhase.Recognizing; status = "正在识别"
        val pcm = recorder.stop()
        val duration = (pcm.size * 1000L) / (DisplayRecorder.SAMPLE_RATE * 2)
        if (duration < DisplayRecorder.MIN_MS) { phase = CompanionPhase.Failed; status = "录音过短，请再说一次"; attempt = null; return }
        val audioTarget = attemptTarget
        val turn = UUID.randomUUID().toString(); turnId = turn
        scope.launch {
            try {
                val result = client.transcribeProject(pcm, conversation, turn)
                if (attempt != id || attemptCancelled) return@launch
                val recognized = result.optString("text").trim()
                when {
                    result.optString("status") != "recognized" -> {
                        phase = CompanionPhase.Failed; status = AssistantMessages.failureText(result)
                    }
                    recognized.isEmpty() -> {
                        phase = CompanionPhase.Failed; status = "没有听到有效内容，请再说一次"
                    }
                    else -> {
                        phase = CompanionPhase.Ready
                        text = ""
                        when (audioTarget) {
                            is VoiceTarget.Project, is VoiceTarget.Session -> { text = recognized; submitProject() }
                            else -> submitAssistant(recognized)
                        }
                    }
                }
            } catch (e: Exception) {
                if (e is CancellationException || attempt != id || attemptCancelled) return@launch
                phase = CompanionPhase.Failed; status = e.message?.ifEmpty { null } ?: "识别失败"
            } finally { if (attempt == id) attempt = null }
        }
    }

    fun cancelRecording() {
        if (phase != CompanionPhase.Recording) return
        attemptCancelled = true; attempt = null
        recorder.cancel(); client.cancelAssistant(conversation, turnId)
        phase = CompanionPhase.Ready; status = "已取消，本轮不会继续处理。"
        cancelHint = false
    }

    fun startRecording() {
        if (phase != CompanionPhase.Ready && phase != CompanionPhase.Failed) return
        if (!live) { status = "尚未连接真实来源，请先在「连接设置」完成配对。"; return }
        if (permissionPending) return
        val generation = ++permissionGeneration
        val selectedTarget = target
        permissionPending = true
        onRequestMic { allowed ->
            permissionPending = false
            if (generation != permissionGeneration || !active) return@onRequestMic
            if (!held || target != selectedTarget || !client.state.value.connected || client.state.value.mock || (phase != CompanionPhase.Ready && phase != CompanionPhase.Failed)) {
                status = "请重新按住按钮说话。"; return@onRequestMic
            }
            if (!allowed) { phase = CompanionPhase.Failed; status = "需要麦克风权限才能说话。"; return@onRequestMic }
            if (!recorder.start()) { phase = CompanionPhase.Failed; status = "麦克风暂时不可用，请稍后重试。"; return@onRequestMic }
            attempt = UUID.randomUUID().toString(); attemptTarget = selectedTarget; attemptCancelled = false
            elapsedMs = 0; level = 0; cancelHint = false
            phase = CompanionPhase.Recording; status = "正在聆听"
        }
    }

    fun confirm(option: String) {
        val (confirmationId, _) = confirm ?: return
        val turn = turnId ?: return
        phase = CompanionPhase.Sending; status = "正在提交"
        scope.launch {
            try {
                val result = AssistantMessages.action(client.assistantConfirm(conversation, turn, confirmationId, option))
                confirm = null; phase = CompanionPhase.Ready; status = ""
                pushLine("assistant", result.text.ifEmpty { "已返回。" }, "assistant")
            } catch (e: Exception) {
                if (e is CancellationException || turnId != turn) return@launch
                phase = CompanionPhase.Failed; status = e.message?.ifEmpty { null } ?: "没有完成，请重试。"
            }
        }
    }

    fun queueAction(message: JSONObject, kind: String, expected: String? = null) {
        scope.launch {
            try {
                val body = JSONObject().put("action_id", UUID.randomUUID().toString()).put("request_id", message.getString("id"))
                    .put("revision", message.getInt("revision")).put("action", kind)
                if (expected != null) body.put("expected_turn_id", expected)
                client.agentRequest("actions", body)
                val value = client.agentRequest("queue?session_id=$session"); queue = rows(value, "messages")
            } catch (e: Exception) {
                if (e !is CancellationException) status = "请刷新核对操作结果：${e.message.orEmpty()}"
            }
        }
    }

    LaunchedEffect(recording) {
        if (!recording) return@LaunchedEffect
        while (phase == CompanionPhase.Recording) {
            elapsedMs = recorder.elapsedMs; level = recorder.level
            if (elapsedMs >= AudioCapture.MAX_MS) { finishRecording(); break }
            delay(80)
        }
    }

    fun targetLabel(): String = when (val t = target) {
        VoiceTarget.Anyvia -> "通用助手"
        VoiceTarget.Unavailable -> "暂不可用"
        is VoiceTarget.Project -> t.value.optString("name").ifEmpty { "所选项目" }
        is VoiceTarget.Session -> t.value.optString("title").ifEmpty { "所选会话" }
    }

    val listState = rememberLazyListState()
    val thresholdPx = with(LocalDensity.current) { 36.dp.roundToPx() }
    val collapsed by remember(listState, thresholdPx) {
        derivedStateOf { listState.firstVisibleItemIndex > 0 || listState.firstVisibleItemScrollOffset > thresholdPx }
    }
    LaunchedEffect(collapsed) { onTitleCollapsed(if (collapsed) "语音" else null) }
    DisposableEffect(Unit) { onDispose { onTitleCollapsed(null) } }
    LaunchedEffect(lines.size) { if (lines.isNotEmpty()) listState.animateScrollToItem(lines.size) }

    val beginVoice by rememberUpdatedState({ startRecording() })
    val finishVoice by rememberUpdatedState({ finishRecording() })
    val cancelVoice by rememberUpdatedState({ cancelRecording() })
    val sendText by rememberUpdatedState({ submitText(text) })
    val canBeginVoice by rememberUpdatedState(live && !unknownDelivery && targetReady)

    Box(modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
    Column(Modifier.widthIn(max = 880.dp).fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = { picker = true }, enabled = !permissionPending && !recording && !busy, modifier = Modifier.testTag("voice-target")) {
                Text("${targetLabel()} ▾")
            }
            if (session != null) {
                Text("继续会话", style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
            }
            Spacer(Modifier.weight(1f))
            if (lines.isNotEmpty() || session != null) {
                TextButton(onClick = { lines = emptyList(); session = null; queue = emptyList(); confirm = null; pending = null; status = "" }, enabled = !permissionPending && !recording && !busy) { Text("新会话") }
            }
        }
        if (status.isNotEmpty()) Text(status, style = MaterialTheme.typography.bodySmall, color = if (phase == CompanionPhase.Failed) colors.error else colors.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp))
        LazyColumn(state = listState, modifier = Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item(key = "voice-heading") {
                Text("语音", style = MaterialTheme.typography.headlineLarge, modifier = Modifier.padding(bottom = 4.dp))
            }
            items(lines, key = { it.id }) { line ->
                Column(Modifier.fillMaxWidth(), horizontalAlignment = if (line.role == "user") Alignment.End else Alignment.Start) {
                    Surface(
                        color = if (line.role == "user") colors.secondaryContainer else colors.surfaceContainerHigh,
                        shape = RoundedCornerShape(14.dp),
                    ) {
                        Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
                            if (line.role == "user" && line.source == "voice") Text("语音", style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
                            Text(line.text)
                            if (line.state.isNotEmpty()) Text(line.state, style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
                        }
                    }
                }
            }
            items(queue, key = { it.optString("id") }) { m ->
                Surface(color = colors.surfaceContainer, shape = RoundedCornerShape(14.dp)) {
                    Column(Modifier.fillMaxWidth().padding(14.dp)) {
                        Text(m.optString("text"))
                        Text(when (m.optString("state")) {
                            "queued" -> "已排队 · ${m.optString("reason")}"
                            "dispatching" -> "正在发送"
                            "delivered" -> "原生已接收，正在等待结果"
                            "completed" -> "原生轮次已结束"
                            "delivery_unknown" -> "送达待核对 · 不会自动重发"
                            "cancelled" -> "已撤回"
                            "expired" -> "已过期，未发送"
                            else -> "未完成 · ${m.optString("reason")}"
                        }, style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
                        if (m.optString("result").isNotEmpty()) Text(m.optString("result"), style = MaterialTheme.typography.bodySmall)
                        if (m.optString("state") == "queued") Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            TextButton(onClick = { queueAction(m, "promote") }) { Text("优先") }
                            TextButton(onClick = { queueAction(m, "cancel") }) { Text("撤回") }
                            if (canSteer && queue.any { it.optString("state") == "delivered" }) TextButton(onClick = {
                                val expected = queue.lastOrNull { it.optString("state") == "delivered" }?.optString("native_turn")
                                if (!expected.isNullOrEmpty()) steerConfirm = m to expected
                            }) { Text("补充当前轮") }
                        }
                    }
                }
            }
            if (lines.isEmpty() && queue.isEmpty()) item {
                Text(
                    if (!live) "请先在设置中连接网关。"
                    else if (catalogNote.isNotEmpty() && target != VoiceTarget.Anyvia) catalogNote else "按住说话，或直接输入问题。",
                    style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant,
                )
            }
        }
        HorizontalDivider()
        if (recording || phase == CompanionPhase.Recognizing) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Box(Modifier.size(10.dp).clip(CircleShape).background(if (recording) colors.error else colors.primary))
                Text(if (recording) "${elapsedMs / 1000}.${(elapsedMs % 1000) / 100} 秒" else "正在识别", style = MaterialTheme.typography.labelLarge)
                Row(Modifier.weight(1f).height(28.dp), horizontalArrangement = Arrangement.spacedBy(3.dp), verticalAlignment = Alignment.CenterVertically) {
                    val bars = 24
                    for (i in 0 until bars) {
                        val drive = if (recording) (level / 100f) * (0.4f + 0.6f * kotlin.math.sin((i * 43).toDouble()).let { kotlin.math.abs(it).toFloat() }) else 0.15f
                        Box(Modifier.width(3.dp).height((4 + 24 * drive).dp).clip(RoundedCornerShape(2.dp)).background(colors.primary))
                    }
                }
                TextButton(onClick = { cancelRecording() }, enabled = recording) { Text(if (cancelHint) "松开取消" else "取消") }
            }
            if (recording) Text(if (cancelHint) "松开手指即取消本轮" else "松开发送 · 上滑取消", style = MaterialTheme.typography.bodySmall, color = if (cancelHint) colors.error else colors.onSurfaceVariant, modifier = Modifier.padding(horizontal = 16.dp))
        }
        run {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = text, onValueChange = { text = it },
                    enabled = !recording && !busy && pending == null && !unknownDelivery && live,
                    placeholder = { Text("输入问题") },
                    modifier = Modifier.weight(1f).testTag("voice-input"),
                )
                if (confirm != null) {
                    Button(onClick = { confirm("confirm") }, modifier = Modifier.testTag("voice-confirm")) { Text("确认") }
                    OutlinedButton(onClick = { confirm("cancel") }) { Text("取消") }
                } else {
                    val primaryLabel = when {
                        phase == CompanionPhase.Sending -> "等待回复"
                        pending != null -> "重试原请求"
                        unknownDelivery -> "送达待核对"
                        text.isNotBlank() -> if (sessionBusy) "发送并排队" else "发送"
                        else -> "按住说话"
                    }
                    val enabled = when {
                        phase == CompanionPhase.Sending -> false
                        pending != null -> live
                        unknownDelivery -> false
                        text.isNotBlank() -> live
                        else -> targetReady && live
                    }
                    Box(
                        Modifier.size(56.dp).clip(CircleShape)
                            .background(if (enabled) colors.primary else colors.surfaceContainerHigh)
                            .pointerInput(Unit) {
                                awaitEachGesture {
                                    awaitFirstDown()
                                    if (phase == CompanionPhase.Recognizing || phase == CompanionPhase.Sending || !canBeginVoice) return@awaitEachGesture
                                    var dragCancel = false
                                    held = true
                                    try {
                                        if (text.isBlank() && pending == null) beginVoice()
                                        while (true) {
                                            val event = awaitPointerEvent()
                                            val change = event.changes.first()
                                            val dy = change.positionChange().y
                                            if (phase == CompanionPhase.Recording) {
                                                if (dy < -8 && change.position.y < -60) { if (!dragCancel) { dragCancel = true; cancelHint = true } }
                                                else if (dragCancel && change.position.y > -30) { dragCancel = false; cancelHint = false }
                                            }
                                            if (change.changedToUp()) break
                                        }
                                        held = false; permissionGeneration++
                                        if (phase == CompanionPhase.Recording) {
                                            if (dragCancel) cancelVoice() else finishVoice()
                                        } else if (pending != null || text.isNotBlank()) sendText()
                                    } finally {
                                        held = false; permissionGeneration++
                                        if (phase == CompanionPhase.Recording) cancelVoice()
                                    }
                                }
                            }
                            .testTag("voice-primary"),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(primaryLabel, color = if (enabled) colors.onPrimary else colors.onSurfaceVariant, fontSize = 11.sp)
                    }
                }
            }
            if (confirm != null) {
                Text(
                    "请先确认上方操作",
                    style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant,
                    modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 8.dp),
                )
            }
        }
    }
    }

    if (picker) {
        AlertDialog(
            onDismissRequest = { picker = false },
            title = { Text("选择对话目标") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    TextButton(onClick = { target = VoiceTarget.Anyvia; session = null; queue = emptyList(); picker = false }, modifier = Modifier.testTag("target-anyvia")) { Text("通用助手") }
                    projects.forEach { p ->
                        TextButton(onClick = { target = VoiceTarget.Project(p); session = null; queue = emptyList(); picker = false }, modifier = Modifier.testTag("target-project")) {
                            Text("${p.optString("name")} · ${p.optString("provider")}")
                        }
                    }
                    sessions.take(20).forEach { s ->
                        TextButton(onClick = { target = VoiceTarget.Session(s); session = s.optString("id"); queue = emptyList(); picker = false }) {
                            Text("继续：${s.optString("title")}")
                        }
                    }
                    if (projects.isEmpty() && sessions.isEmpty()) Text("暂无已授权项目，可在电脑端添加。", style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
                }
            },
            confirmButton = { TextButton(onClick = { picker = false }) { Text("完成") } },
        )
    }
    steerConfirm?.let { (m, expected) ->
        AlertDialog(onDismissRequest = { steerConfirm = null }, title = { Text("补充当前执行轮？") }, text = { Text(m.optString("text")) },
            confirmButton = { TextButton(onClick = { steerConfirm = null; queueAction(m, "steer", expected) }) { Text("确认补充") } },
            dismissButton = { TextButton(onClick = { steerConfirm = null }) { Text("保留排队") } })
    }
}
