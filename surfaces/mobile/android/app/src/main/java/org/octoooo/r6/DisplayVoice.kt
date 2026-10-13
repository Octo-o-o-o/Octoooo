package org.octoooo.r6

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.DeviceFontFamilyName
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.sin
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.UUID

private val voiceSans = FontFamily(Font(DeviceFontFamilyName("sans-serif")))

private enum class VoicePhase {
    Ready, Recording, Uploading, Recognizing, Processing, Reply, Confirming, Executing, Failed,
}

private fun VoicePhase.label(): String = when (this) {
    VoicePhase.Ready -> "待命"
    VoicePhase.Recording -> "正在聆听"
    VoicePhase.Uploading -> "正在发送"
    VoicePhase.Recognizing -> "正在识别"
    VoicePhase.Processing -> "等待回复"
    VoicePhase.Reply -> "已完成"
    VoicePhase.Confirming -> "需要你确认"
    VoicePhase.Executing -> "正在提交"
    VoicePhase.Failed -> "没有完成"
}

/** 语音面板的统一目标：通用助手 / 已授权项目（新会话）/ 已绑定原会话 / 仅可查看任务。 */
sealed interface VoiceTarget {
    data object Anyvia : VoiceTarget
    data class Project(val value: org.json.JSONObject) : VoiceTarget
    data class Session(val value: org.json.JSONObject) : VoiceTarget
    data object Unavailable : VoiceTarget
}

private fun voiceRows(value: JSONObject, key: String): List<JSONObject> =
    value.optJSONArray(key)?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } } ?: emptyList()

@Composable
fun DisplayVoicePane(client: SurfaceClient, speaker: PresentationSpeaker, skin: DisplaySkin, onRequestMic: (((Boolean) -> Unit) -> Unit),
    onRecordingChange: (Boolean) -> Unit = {}, onClose: () -> Unit = {}, sourceTaskKey: String? = null,
    launchRecording: Boolean = false, onLaunchConsumed: () -> Unit = {}) {
    val theme = LocalDisplayPalette.current
    var target by remember(sourceTaskKey) { mutableStateOf<VoiceTarget>(if (sourceTaskKey == null) VoiceTarget.Anyvia else VoiceTarget.Unavailable) }
    var projects by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var sessions by remember { mutableStateOf<List<JSONObject>>(emptyList()) }
    var catalogReady by remember { mutableStateOf(false) }
    var catalogError by remember { mutableStateOf("") }
    var picker by remember { mutableStateOf(false) }
    var recording by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        try {
            val value = client.agentRequest("catalog")
            projects = voiceRows(value, "projects")
            sessions = voiceRows(value, "sessions")
            catalogReady = true
            if (sourceTaskKey != null) {
                target = sessions.firstOrNull { it.optString("source_key") == sourceTaskKey }
                    ?.let { VoiceTarget.Session(it) } ?: VoiceTarget.Unavailable
            }
        } catch (error: Exception) {
            if (error is kotlinx.coroutines.CancellationException) return@LaunchedEffect
            catalogReady = true
            catalogError = "项目列表不可用，请检查连接与控制授权。"
        }
    }

    fun targetLabel(): String = when (val t = target) {
        VoiceTarget.Anyvia -> "通用助手"
        VoiceTarget.Unavailable -> "所选任务"
        is VoiceTarget.Project -> t.value.optString("name").ifEmpty { "所选项目" }
        is VoiceTarget.Session -> t.value.optString("title").ifEmpty { "所选会话" }
    }

    fun scopeLabel(): String = when (target) {
        VoiceTarget.Anyvia -> "仅查询本设备已授权的信息"
        VoiceTarget.Unavailable -> "任务仅可查看"
        is VoiceTarget.Project -> "项目 · 新会话"
        is VoiceTarget.Session -> "绑定原会话"
    }

    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            androidx.compose.material3.TextButton(
                onClick = { picker = true },
                enabled = !recording && sourceTaskKey == null,
                modifier = Modifier.testTag("voice-target"),
            ) { Text(targetLabel() + " ▾") }
            Text(scopeLabel(), color = theme.meta, fontSize = 14.sp, fontFamily = voiceSans, maxLines = 1)
            Spacer(Modifier.weight(1f))
            androidx.compose.material3.TextButton(onClick = onClose) { Text("关闭") }
        }
        Box(Modifier.weight(1f)) {
            val changed: (Boolean) -> Unit = { recording = it; onRecordingChange(it) }
            when (target) {
                VoiceTarget.Anyvia -> GlobalVoicePane(client, speaker, skin, onRequestMic, changed, onClose, launchRecording, onLaunchConsumed)
                else -> ProjectVoicePane(client, target, projects, sessions, catalogReady, catalogError, onRequestMic, changed)
            }
        }
    }

    if (picker) {
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { picker = false },
            title = { Text("问谁，在哪里继续？") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    androidx.compose.material3.TextButton(onClick = { target = VoiceTarget.Anyvia; picker = false }) { Text("通用助手 · 仅查询本设备已授权的信息") }
                    projects.forEach { p ->
                        androidx.compose.material3.TextButton(onClick = { target = VoiceTarget.Project(p); picker = false }, modifier = Modifier.testTag("project-choice")) {
                            Text("${p.optString("name")} · ${p.optString("provider")} · ${p.optString("host")} · 新会话")
                        }
                    }
                    sessions.take(20).forEach { s ->
                        androidx.compose.material3.TextButton(onClick = { target = VoiceTarget.Session(s); picker = false }) {
                            Text("继续：${s.optString("title")}")
                        }
                    }
                    if (catalogError.isNotEmpty()) Text(catalogError, color = theme.danger, fontSize = 16.sp)
                    else if (catalogReady && projects.isEmpty() && sessions.isEmpty()) {
                        Text("尚无项目提问授权，请在主人端登记项目和控制实例。", color = theme.meta, fontSize = 16.sp)
                    }
                    Text("此处只展示已授权目标，不在此添加项目授权。", color = theme.meta, fontSize = 14.sp)
                }
            },
            confirmButton = { androidx.compose.material3.TextButton(onClick = { picker = false }) { Text("完成") } },
        )
    }
}

@Composable
private fun GlobalVoicePane(
    client: SurfaceClient,
    speaker: PresentationSpeaker,
    skin: DisplaySkin,
    onRequestMic: (((Boolean) -> Unit) -> Unit),
    onRecordingChange: (Boolean) -> Unit = {},
    onClose: () -> Unit = {},
    launchRecording: Boolean = false,
    onLaunchConsumed: () -> Unit = {},
) {
    val theme = LocalDisplayPalette.current
    val scope = rememberCoroutineScope()
    val context = androidx.compose.ui.platform.LocalContext.current
    val recorder = remember { RecordingPlatform.create(context) }
    var avatarOn by remember { mutableStateOf(speaker.avatarDesired) }
    var avatarConfigurable by remember { mutableStateOf(speaker.avatarConfigurable) }
    DisposableEffect(speaker) {
        val previous = speaker.onAvatarDesired
        speaker.onAvatarDesired = { avatarOn = it; avatarConfigurable = speaker.avatarConfigurable }
        onDispose { speaker.onAvatarDesired = previous }
    }
    var phase by remember { mutableStateOf(VoicePhase.Ready) }
    var headline by remember { mutableStateOf("想了解哪项任务？") }
    var support by remember { mutableStateOf("查看任务进展、未读事项和用量。") }
    var note by remember { mutableStateOf("") }
    var transcript by remember { mutableStateOf("") }
    var reply by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf(AssistantConfirmCopy("", "", "")) }
    var confirmationId by remember { mutableStateOf<String?>(null) }
    var conversationId by remember { mutableStateOf(UUID.randomUUID().toString()) }
    var turnId by remember { mutableStateOf<String?>(null) }
    var blocked by remember { mutableStateOf<String?>(null) }
    var elapsedMs by remember { mutableLongStateOf(0L) }
    var level by remember { mutableIntStateOf(0) }
    var cancelled by remember { mutableStateOf(false) }

    fun applyReady(block: String?) {
        phase = VoicePhase.Ready
        blocked = block
        if (block != null) {
            headline = "暂时无法使用语音"
            support = block
            note = ""
        } else {
            headline = "想了解哪项任务？"
            support = "查看任务进展、未读事项和用量。"
            note = if (cancelled) "已取消，本轮不会继续处理。" else ""
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            onRecordingChange(false)
            recorder.cancel()
            client.cancelAssistant(conversationId, turnId)
        }
    }

    LaunchedEffect(phase) {
        onRecordingChange(phase == VoicePhase.Recording)
    }

    LaunchedEffect(Unit) {
        var statusNote = ""
        try {
            val status = client.assistantStatus()
            val permissions = status.optJSONObject("permissions")
            val stt = status.optJSONObject("service")?.optJSONObject("stt")
            blocked = when {
                !client.state.value.connected -> "请先完成本机配对。"
                permissions?.optBoolean("assistant_query") != true && "quota:view" !in client.state.value.scopes ->
                    "此设备没有助手查询权限。"
                stt?.optString("state") == "unconfigured" -> "语音识别服务未配置，请在电脑端设置。"
                else -> null
            }
        } catch (_: Exception) {
            blocked = null
            statusNote = "正在确认语音服务状态，也可以直接尝试。"
        }
        applyReady(blocked)
        if (statusNote.isNotEmpty()) note = statusNote
    }

    fun fail(message: String) {
        phase = VoicePhase.Failed
        headline = "这次没有完成"
        support = message
        note = ""
    }

    fun applyReply(value: JSONObject) {
        val parsed = AssistantMessages.reply(value)
        when (parsed.status) {
            "needs_confirmation" -> {
                confirm = AssistantMessages.confirmCopy(parsed.text)
                confirmationId = parsed.confirmation?.id
                turnId = parsed.turnId
                phase = VoicePhase.Confirming
            }
            "failed", "cancelled" -> fail(parsed.errorMessage ?: parsed.text.ifEmpty { "没有完成，请重试。" })
            else -> {
                reply = parsed.text.ifEmpty { "网关返回了空回复。" }
                phase = VoicePhase.Reply
                client.presentationCredentials()?.let { credentials ->
                    val kind = if (value.optString("type") == "assistant.action_result") "action_result" else "reply"
                    scope.launch(Dispatchers.IO) { speaker.playTurn(credentials, parsed.turnId, kind) }
                }
            }
        }
    }

    fun stopAndSend() {
        if (phase != VoicePhase.Recording) return
        val pcm = recorder.stop() ?: return
        val duration = (pcm.size * 1000L) / (AudioCapture.SAMPLE_RATE * 2)
        if (duration < AudioCapture.MIN_MS) {
            fail("录音过短，请按住说完整一句话")
            return
        }
        val nextTurn = UUID.randomUUID().toString()
        turnId = nextTurn
        phase = VoicePhase.Uploading
        headline = "正在上传录音"
        support = "请稍候，可以取消本轮。"
        reply = ""
        transcript = ""
        scope.launch {
            try {
                val result = client.uploadAssistantAudio(pcm, conversationId, nextTurn) {
                    phase = VoicePhase.Recognizing
                    headline = "正在识别"
                    support = "网关已接受本轮录音，正在上传和识别。"
                }
                if (turnId != nextTurn) return@launch
                when (result.optString("status")) {
                    "recognized" -> {
                        transcript = result.optString("text")
                        phase = VoicePhase.Processing
                        applyReply(client.awaitAssistantReply(nextTurn))
                    }
                    "unconfigured" -> applyReady("语音识别服务未配置，请在电脑端设置。")
                    "cancelled" -> {
                        cancelled = true
                        applyReady(blocked)
                    }
                    else -> fail(AssistantMessages.failureText(result))
                }
            } catch (error: Exception) {
                if (error is kotlinx.coroutines.CancellationException || turnId != nextTurn) return@launch
                fail(error.message?.ifEmpty { null } ?: "没有完成，请重试。")
            }
        }
    }

    LaunchedEffect(phase) {
        if (phase != VoicePhase.Recording) {
            if (phase == VoicePhase.Ready || phase == VoicePhase.Failed || phase == VoicePhase.Reply) level = 0
            return@LaunchedEffect
        }
        while (phase == VoicePhase.Recording) {
            elapsedMs = recorder.elapsedMs ?: 0L
            level = recorder.level ?: 0
            if (elapsedMs >= AudioCapture.MAX_MS) {
                stopAndSend()
                break
            }
            delay(80)
        }
    }

    fun startTalking() {
        if (recorder == null) {
            applyReady("此产品不提供麦克风录音，可切换到项目输入文字。")
            return
        }
        if (blocked != null && phase == VoicePhase.Ready) {
            applyReady(blocked)
            return
        }
        onRequestMic { allowed ->
            if (!allowed) {
                fail("需要麦克风权限才能说话。")
                return@onRequestMic
            }
            cancelled = false
            transcript = ""
            reply = ""
            confirmationId = null
            if (recorder.start() != true) {
                fail("麦克风暂时不可用，请稍后重试。")
                return@onRequestMic
            }
            elapsedMs = 0
            level = 0
            speaker.stop()
            phase = VoicePhase.Recording
            headline = "正在聆听"
            support = "说完后点「结束说话」，识别后自动处理。"
            note = ""
        }
    }

    LaunchedEffect(launchRecording) {
        if (!launchRecording) return@LaunchedEffect
        onLaunchConsumed()
        when (phase) {
            VoicePhase.Recording -> stopAndSend()
            VoicePhase.Uploading, VoicePhase.Recognizing, VoicePhase.Processing, VoicePhase.Executing, VoicePhase.Confirming -> Unit
            else -> startTalking()
        }
    }

    fun cancelRound() {
        if (phase == VoicePhase.Recording) recorder.cancel()
        else client.cancelAssistant(conversationId, turnId)
        turnId = null
        cancelled = true
        applyReady(blocked)
    }

    fun confirm(option: String) {
        val currentTurn = turnId ?: return
        val id = confirmationId ?: return
        phase = VoicePhase.Executing
        headline = "正在提交修改。"
        support = confirm.target
        note = "切换页面不会撤销已提交的操作。"
        scope.launch {
            try {
                val result = AssistantMessages.action(client.assistantConfirm(conversationId, currentTurn, id, option))
                reply = result.text.ifEmpty { "网关返回了空回复。" }
                phase = VoicePhase.Reply
            } catch (error: Exception) {
                if (error is kotlinx.coroutines.CancellationException || turnId != currentTurn) return@launch
                fail(error.message?.ifEmpty { null } ?: "没有完成，请重试。")
            }
        }
    }

    val micLabel = when (phase) {
        VoicePhase.Recording -> "结束说话"
        VoicePhase.Failed -> "再说一次"
        VoicePhase.Reply -> "继续提问"
        else -> "开始说话"
    }
    val showMic = (phase == VoicePhase.Ready && blocked == null) || phase == VoicePhase.Recording || phase == VoicePhase.Reply || phase == VoicePhase.Failed
    val showCancel = phase == VoicePhase.Recording || phase == VoicePhase.Uploading || phase == VoicePhase.Recognizing || phase == VoicePhase.Processing
    val recording = phase == VoicePhase.Recording
    val waiting = phase == VoicePhase.Uploading || phase == VoicePhase.Recognizing || phase == VoicePhase.Processing || phase == VoicePhase.Executing
    val showWave = recording || waiting
    val showFocus = phase == VoicePhase.Ready || phase == VoicePhase.Recording || phase == VoicePhase.Uploading ||
        phase == VoicePhase.Recognizing || phase == VoicePhase.Failed || phase == VoicePhase.Executing

    Box(Modifier.fillMaxSize().testTag("voice-overlay")) {
        Column(Modifier.fillMaxSize()) {
            androidx.compose.material3.TextButton(onClick = {
                client.presentationCredentials()?.let { credentials ->
                    scope.launch(Dispatchers.IO) { speaker.toggleAvatar(credentials) }
                }
            }, enabled = avatarConfigurable) { Text(if (!avatarConfigurable) "形象由主人端设置" else if (avatarOn) "形象开" else "形象关") }
            PageHeading(
                "语音",
                note = phase.label(),
                noteColor = if (phase == VoicePhase.Failed) theme.danger else theme.accent,
                noteTag = "voice-phase",
                trailing = { VoiceButton(cancel = true, onClick = onClose) },
            )
            if (phase == VoicePhase.Processing || phase == VoicePhase.Reply || phase == VoicePhase.Confirming) {
                Column(Modifier.padding(top = 12.dp, start = 136.dp, end = 136.dp)) {
                    Text("你说", color = theme.meta, fontSize = 16.sp, fontFamily = voiceSans)
                    Text(transcript.ifEmpty { "—" }, color = theme.secondary, fontSize = 20.sp, fontFamily = voiceSans, modifier = Modifier.padding(top = 10.dp).testTag("voice-transcript"))
                    Box(Modifier.padding(top = 16.dp).fillMaxWidth().height(1.dp).background(theme.line))
                }
            }
            Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                when {
                    phase == VoicePhase.Processing -> Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        VoiceWave(skin = skin, listening = false, level = 0, modifier = Modifier.width(420.dp).height(88.dp).testTag("voice-wave"))
                        Text("正在等待网关回复。", color = theme.meta, fontSize = 22.sp, fontFamily = voiceSans, modifier = Modifier.padding(top = 18.dp))
                    }
                    phase == VoicePhase.Reply -> Column(Modifier.fillMaxWidth().padding(horizontal = 136.dp).verticalScroll(rememberScrollState())) {
                        Text(reply, color = theme.ink, fontSize = 28.sp, lineHeight = 42.sp, fontFamily = voiceSans, modifier = Modifier.testTag("voice-reply"))
                    }
                    phase == VoicePhase.Confirming -> Column(Modifier.fillMaxWidth().padding(horizontal = 160.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(confirm.question, color = theme.ink, fontSize = 28.sp, textAlign = TextAlign.Center, fontFamily = voiceSans)
                        if (confirm.target.isNotEmpty()) {
                            Text(
                                confirm.target,
                                color = theme.secondary,
                                fontSize = 22.sp,
                                textAlign = TextAlign.Center,
                                fontFamily = voiceSans,
                                modifier = Modifier.padding(top = 18.dp).clip(RoundedCornerShape(theme.radius.dp)).background(theme.card).padding(horizontal = 24.dp, vertical = 18.dp),
                            )
                        }
                        Text(confirm.note, color = theme.meta, fontSize = 16.sp, textAlign = TextAlign.Center, fontFamily = voiceSans, modifier = Modifier.padding(top = 18.dp))
                    }
                    showFocus -> Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(horizontal = 80.dp)) {
                        Text(headline, color = theme.ink, fontSize = 36.sp, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center, fontFamily = voiceSans, modifier = Modifier.testTag("voice-headline"))
                        Text(support, color = if (phase == VoicePhase.Failed) theme.danger else theme.meta, fontSize = 20.sp, textAlign = TextAlign.Center, fontFamily = voiceSans, modifier = Modifier.padding(top = 16.dp))
                        if (note.isNotEmpty()) Text(note, color = theme.meta, fontSize = 16.sp, textAlign = TextAlign.Center, fontFamily = voiceSans, modifier = Modifier.padding(top = 12.dp))
                        if (showWave) {
                            VoiceWave(
                                skin = skin,
                                listening = recording,
                                level = if (recording) level else 0,
                                modifier = Modifier.padding(top = 28.dp).width(420.dp).height(88.dp).testTag("voice-wave"),
                            )
                        }
                        if (recording) {
                            val progress = (elapsedMs.toFloat() / AudioCapture.MAX_MS).coerceIn(0f, 1f)
                            Box(Modifier.padding(top = 28.dp).width(352.dp).height(3.dp).clip(RoundedCornerShape(2.dp)).background(theme.line)) {
                                Box(Modifier.fillMaxWidth(progress).height(3.dp).background(theme.danger))
                            }
                            Row(Modifier.padding(top = 10.dp).width(352.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("${elapsedMs / 1000}.${(elapsedMs % 1000) / 100} 秒", color = theme.secondary, fontSize = 16.sp, fontFamily = voiceSans)
                                Text("最长 15 秒", color = theme.meta, fontSize = 16.sp, fontFamily = voiceSans)
                            }
                        }
                    }
                }
            }
            Row(
                Modifier.fillMaxWidth().height(88.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (phase == VoicePhase.Confirming) {
                    VoicePill("确认", primary = false, accent = true, tag = "voice-confirm") { confirm("confirm") }
                    Spacer(Modifier.width(24.dp))
                    VoicePill("取消", primary = true, tag = "voice-cancel-confirm") { confirm("cancel") }
                } else {
                    if (showMic) {
                        VoicePill(micLabel, primary = true, recording = recording, tag = "voice-mic") {
                            if (phase == VoicePhase.Recording) stopAndSend() else startTalking()
                        }
                    }
                    if (showCancel) {
                        if (showMic) Spacer(Modifier.width(24.dp))
                        VoicePill("取消", primary = false, tag = "voice-cancel", onClick = ::cancelRound)
                    }
                }
            }
        }
    }
}

@Composable
private fun VoiceWave(skin: DisplaySkin, listening: Boolean, level: Int, modifier: Modifier) {
    val theme = LocalDisplayPalette.current
    val transition = rememberInfiniteTransition(label = "voice-wave")
    val phase by transition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(2400, easing = LinearEasing)),
        label = "voice-phase",
    )
    Canvas(modifier) {
        val loud = level.coerceIn(0, 100)
        val color = theme.wave
        if (!listening && skin != DisplaySkin.Night) {
            val midY = size.height / 2f
            val start = size.width / 2f - 36.dp.toPx()
            for (index in 0 until 3) {
                val on = ((phase / 360f * 3f).toInt() % 3) == index
                drawCircle(
                    color = if (on) theme.accent else theme.line,
                    radius = if (skin == DisplaySkin.Mist) 8.dp.toPx() else 6.dp.toPx(),
                    center = Offset(start + index * 36.dp.toPx(), midY),
                )
            }
            return@Canvas
        }
        if (skin == DisplaySkin.Night) {
            val cx = size.width / 2f
            val cy = size.height / 2f
            val drive = if (listening) loud / 100f else 0.18f
            for (index in 0 until 3) {
                val radius = (18 + index * 12).dp.toPx() + drive * 42.dp.toPx()
                drawArc(
                    color = color.copy(alpha = (220 - index * 55) / 255f),
                    startAngle = if (listening) -90f else phase,
                    sweepAngle = if (listening) 360f else 95f,
                    useCenter = false,
                    topLeft = Offset(cx - radius, cy - radius),
                    size = Size(radius * 2, radius * 2),
                    style = Stroke(width = (2.2f + drive * 2f).dp.toPx()),
                )
            }
            return@Canvas
        }
        val mist = skin == DisplaySkin.Mist
        val count = if (mist) 9 else 31
        val spacing = if (mist) 18.dp.toPx() else 7.dp.toPx()
        val barWidth = if (mist) 10.dp.toPx() else 2.5.dp.toPx()
        val left = (size.width - (count - 1) * spacing - barWidth) / 2f
        val midY = size.height / 2f
        val drive = (loud / 100f).coerceIn(0f, 1f)
        val span = ((count - 1) / 2f).coerceAtLeast(1f)
        for (index in 0 until count) {
            val offset = (index - (count - 1) / 2f) / span
            val envelope = 0.35f + 0.65f * (1f - offset * offset)
            val flutter = if (drive < 0.08f) 1f else 0.88f + 0.12f * sin(Math.toRadians((index * 43 - phase).toDouble())).toFloat()
            var height = 8.dp.toPx() + envelope * drive * flutter * 68.dp.toPx()
            if (!mist) height = (height / 4f).toInt() * 4f
            val tall = height.coerceIn(8.dp.toPx(), 78.dp.toPx())
            val fill = if (!mist && tall > 40.dp.toPx()) theme.accent else color
            drawRoundRect(
                color = fill,
                topLeft = Offset(left + index * spacing, midY - tall / 2f),
                size = Size(barWidth, tall),
                cornerRadius = CornerRadius(if (mist) 4.dp.toPx() else 0f),
            )
        }
    }
}

@Composable
private fun VoicePill(label: String, primary: Boolean, recording: Boolean = false, accent: Boolean = false, tag: String, onClick: () -> Unit) {
    val theme = LocalDisplayPalette.current
    val fill = when {
        recording -> theme.danger
        primary -> theme.accent
        accent -> theme.card
        else -> theme.card
    }
    val text = when {
        recording || primary -> theme.onAccent
        accent -> theme.accent
        else -> theme.secondary
    }
    Box(
        Modifier.width(if (primary) 328.dp else 176.dp).height(72.dp).clip(RoundedCornerShape(36.dp)).background(fill).clickable(onClick = onClick).testTag(tag),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = text, fontSize = 22.sp, fontFamily = voiceSans)
    }
}
