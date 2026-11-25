package org.octoooo.r6

import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.ui.input.pointer.pointerInput
import java.io.File
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material3.Icon
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.DeviceFontFamilyName
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import android.graphics.Bitmap
import androidx.compose.ui.graphics.asImageBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private const val PAGE_LIMIT = 16
private const val TAB_USAGE = 0
private const val TAB_INBOX = 1
private const val TAB_CONSUMPTION = 2
private const val TAB_SETTINGS = 3
private val PageGutter = 56.dp

// 页面注册表：声明顺序即默认滑动顺序；新增页自动进入设置「页面」（默认展示、补尾）。
enum class DisplayPage(val id: String, val title: String, val tabIndex: Int, val canHide: Boolean) {
    Saver("standby", "待机", -1, true),
    Usage("usage", "用量", TAB_USAGE, true),
    Inbox("inbox", "事项", TAB_INBOX, true),
    Consumption("consumption", "消耗", TAB_CONSUMPTION, true),
    Settings("settings", "设置", TAB_SETTINGS, false);

    companion object {
        fun byTab(tab: Int) = values().firstOrNull { it.tabIndex == tab }
    }
}

object DisplayHotkey {
    private val ticks = kotlinx.coroutines.flow.MutableStateFlow(0)
    val events: kotlinx.coroutines.flow.StateFlow<Int> = ticks
    fun tap() { ticks.value += 1 }
}

private val platformSans = FontFamily(Font(DeviceFontFamilyName("sans-serif")))
@Composable private fun palette() = LocalDisplayPalette.current

private fun activityClosed(item: SyncItem): Boolean {
    val status = item.value.optString("status")
    return status == "read" || status == "dismissed" || !item.value.isNull("read_at")
}

private fun usagePercent(item: SyncItem): Double? {
    if (item.value.optString("metric") == "token_count") return null
    if (item.value.isNull("value")) return null
    val value = item.value.optDouble("value", Double.NaN)
    return value.takeIf { it.isFinite() }
}

private fun headerStatus(state: SurfaceState): String = when {
    state.connected && state.lastSync != null -> "已同步"
    state.connected -> "已连接"
    else -> "未连接"
}

private fun formatPairingCode(code: String): String {
    val digits = code.filter { it.isDigit() }
    return if (digits.length == 6) "${digits.take(3)}  ${digits.drop(3)}" else code
}

@Composable
fun DisplayApp(
    client: SurfaceClient,
    onClearPairing: () -> Unit = {},
    onRequestMic: (((Boolean) -> Unit) -> Unit) = { it(false) },
) {
    val context = LocalContext.current
    val speaker = remember { PresentationSpeaker() }
    var avatar by remember { mutableStateOf<Bitmap?>(null) }
    var skin by remember { mutableStateOf(DisplaySkinStore.load(context)) }
    var lockMinimal by remember { mutableStateOf(LockModeStore.load(context)) }
    var ambient by remember { mutableStateOf(DisplayAmbientStore.load(context)) }
    val state by client.state.collectAsStateWithLifecycle()
    val music by DisplayHub.music.status.collectAsStateWithLifecycle()
    val weather by DisplayHub.weather.text.collectAsStateWithLifecycle()
    var photos by remember { mutableStateOf<List<File>>(emptyList()) }
    var idleSeconds by remember { mutableIntStateOf(0) }
    var saverShown by remember { mutableStateOf(false) }
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var endpoint by rememberSaveable { mutableStateOf(client.rememberedEndpoint()) }
    var selected by rememberSaveable { mutableStateOf<String?>(null) }
    var history by rememberSaveable { mutableStateOf(false) }
    var showTasks by rememberSaveable { mutableStateOf(true) }
    var taskFilter by rememberSaveable { mutableStateOf("all") }
    var expandedTasks by remember { mutableStateOf(setOf<String>()) }
    var page by rememberSaveable { mutableIntStateOf(0) }
    var pairingToSettings by rememberSaveable { mutableStateOf(false) }
    var voiceTaskKey by rememberSaveable { mutableStateOf<String?>(null) }
    var voiceOpen by rememberSaveable { mutableStateOf(false) }
    var voiceRecording by remember { mutableStateOf(false) }
    var confirmVoiceCancel by remember { mutableStateOf(false) }
    var clearArmed by rememberSaveable { mutableStateOf(false) }
    var clock by remember { mutableStateOf(DisplayTime.nowClock()) }
    var date by remember { mutableStateOf(DisplayTime.nowDate()) }
    var lockDate by remember { mutableStateOf(DisplayTime.nowLockDate()) }
    var weekday by remember { mutableStateOf(DisplayTime.nowWeekday()) }
    val currentTab = tab.coerceIn(TAB_USAGE, TAB_SETTINGS)
    var pageConfig by remember { mutableStateOf(loadPageConfig(context, DisplayPage.values().toList(), { it.id }, { it.canHide })) }
    val visiblePages = pageConfig.visible()
    fun pagerIndexOf(page: DisplayPage) = visiblePages.indexOf(page)
    fun pageAtIndex(index: Int) = visiblePages.getOrElse(index) { DisplayPage.Settings }
    val saverIndex = pagerIndexOf(DisplayPage.Saver)
    val hotkey by DisplayHotkey.events.collectAsStateWithLifecycle()
    var voiceLaunch by remember { mutableStateOf(false) }
    LaunchedEffect(hotkey) {
        if (hotkey == 0 || !state.connected) return@LaunchedEffect
        voiceTaskKey = null
        voiceOpen = true
        voiceLaunch = true
    }
    val scope = rememberCoroutineScope()
    DisposableEffect(speaker) {
        speaker.onFrame = { avatar = it }
        client.speechHandler = speech@{ message ->
            if (message.optString("intent") != "hitl") return@speech
            val credentials = client.presentationCredentials() ?: return@speech
            scope.launch(Dispatchers.IO) { speaker.offerHitl(credentials, message.optString("job_id"), message.optInt("client_generation"), message.optInt("generation", -1)) }
        }
        onDispose {
            client.speechHandler = null
            speaker.onFrame = null
            speaker.stop()
        }
    }
    LaunchedEffect(state.connected) {
        val credentials = client.presentationCredentials()
        if (!state.connected || credentials == null) speaker.resetLink()
        else withContext(Dispatchers.IO) {
            speaker.armHitl(credentials)
            while (true) {
                speaker.refreshAvatar(credentials)
                delay(10_000)
            }
        }
    }
    val pagerState = rememberPagerState(
        initialPage = pagerIndexOf(DisplayPage.byTab(currentTab) ?: DisplayPage.Usage).coerceAtLeast(0),
        pageCount = { visiblePages.size },
    )
    fun updatePages(mutate: (PageOrderConfig<DisplayPage>) -> Unit) {
        val next = pageConfig.copy()
        mutate(next)
        pageConfig = next
        savePageConfig(context, next)
        // 当前页被反选时回落到第一个可见内容页。
        val current = visiblePages.getOrNull(pagerState.currentPage)
        if (current == null || next.isHidden(current)) {
            val target = next.visible().firstOrNull { it != DisplayPage.Saver } ?: DisplayPage.Settings
            val targetIndex = next.visible().indexOf(target)
            tab = target.tabIndex.coerceIn(TAB_USAGE, TAB_SETTINGS)
            selected = null
            if (targetIndex >= 0 && pagerState.currentPage != targetIndex) {
                scope.launch { pagerState.scrollToPage(targetIndex) }
            }
        }
    }
    LaunchedEffect(Unit) {
        DisplayHub.start(context)
        while (true) {
            photos = DisplayHub.scanPhotos(context)
            DisplayHub.music.refresh()
            delay(30_000)
        }
    }
    LaunchedEffect(voiceRecording) { DisplayHub.music.setRecording(voiceRecording) }
    LaunchedEffect(saverShown) {
        while (true) {
            clock = DisplayTime.nowClock()
            date = DisplayTime.nowDate()
            lockDate = DisplayTime.nowLockDate()
            weekday = DisplayTime.nowWeekday()
            val toNextMinute = (60_000L - (System.currentTimeMillis() % 60_000L)).coerceIn(1_000L, 60_000L)
            delay(if (saverShown) toNextMinute else minOf(15_000L, toNextMinute))
        }
    }
    LaunchedEffect(voiceOpen, voiceRecording, confirmVoiceCancel, pairingToSettings, ambient.idleSec, saverShown, state.connected, state.pairingInProgress, state.pairingCompleted) {
        while (true) {
            delay(1_000)
            val firstPair = !state.connected && !client.hasBinding()
            val activeHold = voiceOpen || voiceRecording || confirmVoiceCancel || state.pairingInProgress || firstPair || state.pairingCompleted
            if (activeHold || saverShown || ambient.idleSec <= 0) {
                if (activeHold) idleSeconds = 0
                if (voiceOpen || firstPair || state.pairingInProgress) {
                    if (saverIndex >= 0 && pagerState.currentPage == saverIndex) {
                        val target = if (firstPair || state.pairingInProgress) DisplayPage.Settings
                            else visiblePages.firstOrNull { it != DisplayPage.Saver } ?: DisplayPage.Settings
                        pagerState.scrollToPage(pagerIndexOf(target).coerceAtLeast(0))
                    }
                }
                continue
            }
            idleSeconds += 1
            if (idleSeconds >= ambient.idleSec && saverIndex >= 0) {
                saverShown = true
                pagerState.animateScrollToPage(saverIndex)
            }
        }
    }
    LaunchedEffect(state.connected) {
        if (state.connected) {
            pairingToSettings = false
            if (endpoint.isBlank()) endpoint = client.rememberedEndpoint()
        } else {
            voiceOpen = false
            confirmVoiceCancel = false
            voiceRecording = false
            voiceTaskKey = null
        }
    }
    val activities = state.items.filter { it.kind == "activity" }
    val unread = activities.filter { !activityClosed(it) }
    val usage = state.items.filter { it.kind == "usage" }
    val sources = state.items.filter { it.kind == "source" }.sortedWith(
        compareBy<SyncItem> { sourceRank(it) }.thenByDescending { it.value.optString("source_observed_at") },
    )
    val taskGroups = DisplayAmbient.sourceTaskGroups(sources)
    val visibleGroups = when (taskFilter) {
        "attention" -> taskGroups.filter { it.hasStatus("needs_attention") }
        "running" -> taskGroups.filter { it.hasStatus("running") }
        else -> taskGroups
    }
    val visible = if (showTasks) emptyList() else if (history) activities else unread
    val pages = if (showTasks) {
        if (visibleGroups.isEmpty()) 1 else (visibleGroups.size + PAGE_LIMIT - 1) / PAGE_LIMIT
    } else if (visible.isEmpty()) 1 else (visible.size + PAGE_LIMIT - 1) / PAGE_LIMIT
    val safePage = page.coerceIn(0, pages - 1)
    val slice = visible.drop(safePage * PAGE_LIMIT).take(PAGE_LIMIT)
    val sliceGroups = visibleGroups.drop(safePage * PAGE_LIMIT).take(PAGE_LIMIT)
    val selectedItem = activities.firstOrNull { it.id == selected }
    val pairingScreen = state.pairingCompleted || (!state.connected && !pairingToSettings)
    val detailScreen = state.connected && selectedItem != null
    val onLockPage = saverIndex >= 0 && pagerState.currentPage == saverIndex
    val showNav = !pairingScreen && !detailScreen && !onLockPage && !saverShown
    var collapsedTitle by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(pagerState.currentPage, detailScreen, pairingScreen, voiceOpen) { collapsedTitle = null }
    fun selectTab(index: Int) {
        voiceOpen = false
        confirmVoiceCancel = false
        if (!state.connected && index != TAB_SETTINGS) {
            pairingToSettings = false
        } else {
            var target = pagerIndexOf(DisplayPage.byTab(index) ?: DisplayPage.Usage)
            if (target < 0) target = visiblePages.indexOfFirst { it != DisplayPage.Saver }.coerceAtLeast(0)
            tab = pageAtIndex(target).tabIndex.coerceIn(TAB_USAGE, TAB_SETTINGS)
            if (tab != TAB_INBOX) selected = null
            if (pagerState.currentPage != target) {
                scope.launch { pagerState.animateScrollToPage(target) }
            }
        }
    }
    fun leaveLock(nextTab: Int? = null) {
        saverShown = false
        idleSeconds = 0
        if (ambient.wakeChime) DisplayHub.playChime()
        selectTab(nextTab ?: TAB_USAGE)
    }
    LaunchedEffect(pagerState.settledPage) {
        val locked = saverIndex >= 0 && pagerState.settledPage == saverIndex
        saverShown = locked
        if (locked) idleSeconds = 0
    }
    LaunchedEffect(pagerState.settledPage, state.connected) {
        if (!state.connected) return@LaunchedEffect
        if (saverIndex >= 0 && pagerState.settledPage == saverIndex) return@LaunchedEffect
        val settled = pageAtIndex(pagerState.settledPage).tabIndex.coerceIn(TAB_USAGE, TAB_SETTINGS)
        if (settled != tab) {
            tab = settled
            voiceOpen = false
            confirmVoiceCancel = false
            if (settled != TAB_INBOX) selected = null
        }
    }
    LaunchedEffect(state.connected) {
        if (!state.connected && pagerState.currentPage != pagerIndexOf(DisplayPage.Settings)) {
            pagerState.scrollToPage(pagerIndexOf(DisplayPage.Settings))
        }
    }
    CompositionLocalProvider(LocalDisplayPalette provides displayPalette(skin)) {
    Box(
        Modifier.fillMaxSize().background(palette().bg).pointerInput(Unit) {
            awaitPointerEventScope {
                while (true) {
                    awaitFirstDown(requireUnconsumed = false)
                    idleSeconds = 0
                }
            }
        },
    ) {
        Column(Modifier.fillMaxSize()) {
            if (!onLockPage && !saverShown) {
                DisplayHeader(state = state, clock = clock, date = date, skin = skin, collapsedTitle = collapsedTitle)
                avatar?.let { frame ->
                    Image(
                        frame.asImageBitmap(),
                        contentDescription = "当前形象",
                        modifier = Modifier.padding(start = 20.dp, top = 4.dp).size(64.dp),
                    )
                }
            }
            Box(Modifier.weight(1f).fillMaxWidth()) {
                when {
                    voiceOpen && state.connected -> DisplayVoicePane(
                        client = client,
                        speaker = speaker,
                        skin = skin,
                        launchRecording = voiceLaunch,
                        onLaunchConsumed = { voiceLaunch = false },
                        sourceTaskKey = voiceTaskKey,
                        onRequestMic = onRequestMic,
                        onRecordingChange = { voiceRecording = it },
                        onClose = {
                            if (voiceRecording) confirmVoiceCancel = true else { voiceOpen = false; voiceTaskKey = null }
                        },
                    )
                    state.pairingCompleted -> DisplayPairingSuccess(onDone = {
                        client.acknowledgePairing();pairingToSettings=false;selectTab(TAB_USAGE)
                    })
                    pairingScreen -> PairingPane(
                        state = state,
                        hasBinding = client.hasBinding(),
                        onPair = {
                            if (endpoint.isBlank()) pairingToSettings = true
                            else client.connect(endpoint)
                        },
                        onRestore = { client.restore() },
                        onSettings = { pairingToSettings = true; tab = TAB_SETTINGS },
                        onCancel = { client.cancelPairing() },
                        onClose = { client.cancelPairing(); pairingToSettings = true; tab = TAB_SETTINGS },
                    )
                    detailScreen -> DetailPane(
                        client = client,
                        state = state,
                        item = selectedItem,
                        onClose = { selected = null },
                        onVoice = { voiceTaskKey = null; voiceOpen = true },
                        onTitleCollapsed = { collapsedTitle = it },
                    )
                    else -> Box(Modifier.fillMaxSize()) {
                        HorizontalPager(
                            state = pagerState,
                            userScrollEnabled = state.connected && !voiceOpen,
                            beyondViewportPageCount = 1,
                            modifier = Modifier.fillMaxSize().testTag("display-pager"),
                        ) { pagerIndex ->
                            when (pageAtIndex(pagerIndex)) {
                                DisplayPage.Saver -> {
                                    val lockAuthorized = state.linkPhase != SurfaceLinkPhase.REVOKED &&
                                        state.linkPhase != SurfaceLinkPhase.UNPAIRED &&
                                        state.linkPhase != SurfaceLinkPhase.FAILED &&
                                        (state.connected || (client.hasBinding() && state.linkPhase == SurfaceLinkPhase.RECONNECTING))
                                    DisplayLockScreen(
                                        clock = clock,
                                        date = lockDate,
                                        weekday = weekday,
                                        weather = weather,
                                        photos = photos,
                                        photosOn = ambient.photos,
                                        skin = skin,
                                        usage = DisplayAmbient.saverRows(UsageBoard.cards(usage)),
                                        tasks = DisplayAmbient.lockTasks(sources),
                                        unread = unread.size,
                                        waitingCount = DisplayAmbient.waitingActivityCount(state.items),
                                        authorized = lockAuthorized,
                                        offline = lockAuthorized && !state.connected,
                                        music = music,
                                        onDismiss = { leaveLock() },
                                        onToggleMusic = { DisplayHub.music.toggle() },
                                        onNextTrack = { DisplayHub.music.nextTrack() },
                                        onClock = { leaveLock() },
                                        onOpenUsage = { leaveLock(TAB_USAGE) },
                                        onOpenTasks = {
                                            showTasks = false
                                            history = false
                                            page = 0
                                            leaveLock(TAB_INBOX)
                                        },
                                        minimal = lockMinimal,
                                        onToggleMinimal = {
                                            lockMinimal = !lockMinimal
                                            LockModeStore.save(context, lockMinimal)
                                        },
                                        hideBattery = ambient.hideBattery,
                                    )
                                }
                                DisplayPage.Inbox -> InboxPane(
                                    unread = unread,
                                    slice = slice,
                                    sliceGroups = sliceGroups,
                                    expandedTasks = expandedTasks,
                                    onAskTask = { id -> voiceTaskKey = id; voiceOpen = true },
                                    onToggleTask = { id ->
                                        expandedTasks = if (id in expandedTasks) expandedTasks - id else expandedTasks + id
                                    },
                                    sources = sources,
                                    history = history,
                                    showTasks = showTasks,
                                    taskFilter = taskFilter,
                                    page = safePage,
                                    pages = pages,
                                    onOpen = { selected = it },
                                    onFirst = { page = 0; client.refresh() },
                                    onNext = { if (safePage < pages - 1) page = safePage + 1 },
                                    onHistory = { showTasks = false; history = true; page = 0 },
                                    onUnread = { showTasks = false; history = false; page = 0 },
                                    onAttention = { showTasks = true; taskFilter = "attention"; page = 0 },
                                    onRunning = { showTasks = true; taskFilter = "running"; page = 0 },
                                    onTasks = { showTasks = true; taskFilter = "all"; page = 0 },
                                    onVoice = { voiceTaskKey = null; voiceOpen = true },
                                )
                                DisplayPage.Consumption -> ConsumptionPane(
                                    client,
                                    state,
                                    pageAtIndex(pagerState.settledPage) == DisplayPage.Consumption && !voiceOpen,
                                    onTitleCollapsed = { if (pageAtIndex(pagerState.currentPage) == DisplayPage.Consumption) collapsedTitle = it },
                                )
                                DisplayPage.Settings -> SettingsPane(
                                    state = state,
                                    skin = skin,
                                    onSkin = { skin = it; DisplaySkinStore.save(context, it) },
                                    ambient = ambient,
                                    photosAvailable = photos.isNotEmpty(),
                                    music = music,
                                    onIdle = {
                                        ambient = ambient.copy(idleSec = DisplayAmbient.cycleIdle(ambient.idleSec))
                                        DisplayAmbientStore.save(context, ambient)
                                        idleSeconds = 0
                                    },
                                    onPhotos = {
                                        if (photos.isNotEmpty()) {
                                            ambient = ambient.copy(photos = !ambient.photos)
                                            DisplayAmbientStore.save(context, ambient)
                                        }
                                    },
                                    onWake = {
                                        ambient = ambient.copy(wakeChime = !ambient.wakeChime)
                                        DisplayAmbientStore.save(context, ambient)
                                        if (ambient.wakeChime) DisplayHub.playChime()
                                    },
                                    onHideBattery = {
                                        ambient = ambient.copy(hideBattery = !ambient.hideBattery)
                                        DisplayAmbientStore.save(context, ambient)
                                    },
                                    onMusicPrev = { DisplayHub.music.prevFolder() },
                                    onMusicNext = { DisplayHub.music.nextFolder() },
                                    onMusicShuffle = { DisplayHub.music.toggleShuffle() },
                                    onMusicPlay = { DisplayHub.music.toggle() },
                                    onMusicDown = { DisplayHub.music.volumeDown() },
                                    onMusicUp = { DisplayHub.music.volumeUp() },
                                    endpoint = endpoint,
                                    onEndpoint = { endpoint = it; clearArmed = false },
                                    onPair = { if (endpoint.isNotBlank()) { pairingToSettings = false; client.connect(endpoint) } },
                                    onRestore = { client.restore() },
                                    onClear = {
                                        if (!clearArmed) clearArmed = true
                                        else {
                                            clearArmed = false
                                            pairingToSettings = false
                                            onClearPairing()
                                        }
                                    },
                                    onRefresh = { client.refresh() },
                                    clearArmed = clearArmed,
                                    onVoice = { voiceTaskKey = null; voiceOpen = true },
                                    pages = pageConfig,
                                    onPages = { updatePages(it) },
                                )
                                else -> UsagePane(
                                    usage,
                                    state.scopes,
                                    onVoice = { voiceTaskKey = null; voiceOpen = true },
                                    onTitleCollapsed = { if (pageAtIndex(pagerState.currentPage) == DisplayPage.Usage) collapsedTitle = it },
                                )
                            }
                        }
                    }
                }
            }
            if (showNav) {
                DisplayNav(
                    tab = if (!state.connected) TAB_SETTINGS else currentTab,
                    tabs = visiblePages.filter { it != DisplayPage.Saver },
                    unread = unread.size,
                    connected = state.connected,
                    voiceOpen = voiceOpen,
                    onSelect = ::selectTab,
                )
            }
        }
        if (confirmVoiceCancel) {
            AlertDialog(
                onDismissRequest = { confirmVoiceCancel = false },
                title = { Text("是否取消输入") },
                text = { Text("正在录音，取消后这段话不会发送。") },
                confirmButton = {
                    TextButton(
                        onClick = {
                            confirmVoiceCancel = false
                            voiceOpen = false
                            voiceTaskKey = null
                        },
                        modifier = Modifier.testTag("voice-cancel-confirm"),
                    ) { Text("取消输入") }
                },
                dismissButton = {
                    TextButton(
                        onClick = { confirmVoiceCancel = false },
                        modifier = Modifier.testTag("voice-cancel-keep"),
                    ) { Text("继续说") }
                },
            )
        }
        if (!onLockPage && !saverShown && state.attentionNotice && state.error == null) AlertDialog(onDismissRequest={client.clearAttentionNotice()},
            title={Text("有事项需要查看")}, text={Text("请打开未读事项查看详情。Agent 操作请回到原工具处理，关闭此提醒不会回答或批准。")},
            confirmButton={TextButton(onClick={client.clearAttentionNotice()}){Text("知道了")}})
        if (!onLockPage && !saverShown) state.error?.let { message ->
            AlertDialog(
                onDismissRequest = { client.clearError() },
                title = { Text("请求未完成") },
                text = { Text(message) },
                confirmButton = { TextButton(onClick = { client.clearError() }) { Text("知道了") } },
            )
        }
    }
    }
}

@Composable
private fun DisplayHeader(state: SurfaceState, clock: String, date: String, skin: DisplaySkin, collapsedTitle: String? = null) {
    val stampStyle = TextStyle(
        color = palette().ink,
        fontSize = 24.sp,
        letterSpacing = (-0.4).sp,
        fontFamily = platformSans,
    )
    Row(
        Modifier.fillMaxWidth().height(80.dp).padding(horizontal = PageGutter),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Row(
            Modifier.weight(1f).padding(end = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Image(
                painter = painterResource(if ((skin == DisplaySkin.Mist || skin == DisplaySkin.Light)) org.octoooo.r6.app.R.drawable.ic_anyvia else org.octoooo.r6.app.R.drawable.ic_anyvia_dark),
                contentDescription = "Anyvia",
                modifier = Modifier.height(30.dp).width(42.dp).testTag("anyvia-mark"),
            )
            Text("ANYVIA", color = palette().secondary, fontSize = 21.sp, letterSpacing = 3.6.sp, fontFamily = platformSans)
            if (!collapsedTitle.isNullOrBlank()) {
                Text("·", color = palette().meta, fontSize = 20.sp, fontFamily = platformSans)
                Text(
                    collapsedTitle,
                    color = palette().ink,
                    fontSize = 20.sp,
                    fontWeight = FontWeight.Medium,
                    fontFamily = platformSans,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Icon(Icons.Outlined.Sync, contentDescription = null, tint = palette().meta, modifier = Modifier.size(18.dp))
            Text(headerStatus(state), color = palette().meta, fontSize = 17.sp, fontFamily = platformSans, modifier = Modifier.testTag("connection-status"))
            Box(Modifier.width(1.dp).height(18.dp).background(palette().line))
            Text(date, style = stampStyle, modifier = Modifier.testTag("display-date"))
            Text(clock, style = stampStyle, modifier = Modifier.testTag("display-clock"))
        }
    }
    Box(Modifier.fillMaxWidth().padding(horizontal = PageGutter).height(1.dp).background(palette().line))
}

@Composable
private fun DisplayNav(
    tab: Int,
    tabs: List<DisplayPage>,
    unread: Int,
    connected: Boolean,
    voiceOpen: Boolean,
    onSelect: (Int) -> Unit,
) {
    Box(Modifier.fillMaxWidth().height(64.dp)) {
        Box(Modifier.fillMaxWidth().padding(horizontal = PageGutter).height(1.dp).background(palette().line.copy(alpha = 0.7f)))
        Row(
            Modifier.fillMaxSize(),
            horizontalArrangement = Arrangement.spacedBy(26.dp, Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            tabs.forEach { page ->
                val index = page.tabIndex
                val selected = tab == index && !voiceOpen
                Box(
                    Modifier.size(44.dp).semantics { contentDescription = page.title }.testTag("tab-$index").clickable { onSelect(index) },
                    contentAlignment = Alignment.Center,
                ) {
                    Box(
                        (if (selected) Modifier.width(22.dp).height(8.dp).clip(RoundedCornerShape(999.dp)) else Modifier.size(7.dp).clip(CircleShape))
                            .background(if (selected) palette().ink else palette().quiet.copy(alpha = 0.42f)),
                    )
                    if (page == DisplayPage.Inbox && unread > 0 && connected) {
                        Box(
                            Modifier.align(Alignment.TopEnd).padding(top = 8.dp, end = 8.dp).size(6.dp)
                                .clip(CircleShape).background(palette().accent),
                        )
                    }
                }
            }
        }
    }
}

@Composable
internal fun VoiceButton(cancel: Boolean, onClick: () -> Unit) {
    Box(
        Modifier
            .height(56.dp)
            .then(if (cancel) Modifier.widthIn(min = 72.dp) else Modifier.width(56.dp))
            .clickable(onClick = onClick)
            .testTag(if (cancel) "voice-cancel" else "voice-fab"),
        contentAlignment = Alignment.Center,
    ) {
        if (cancel) {
            Text("取消", color = palette().ink, fontSize = 20.sp, fontFamily = platformSans)
        } else {
            Icon(
                imageVector = Icons.Outlined.Mic,
                contentDescription = "语音",
                tint = palette().ink,
                modifier = Modifier.size(36.dp),
            )
        }
    }
}

@Composable
internal fun PageHeading(
    title: String,
    note: String = "",
    noteColor: Color? = null,
    noteTag: String? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(start = PageGutter, end = PageGutter, top = 28.dp, bottom = 28.dp)
            .height(60.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            title,
            color = palette().ink,
            fontSize = 38.sp,
            fontWeight = FontWeight.SemiBold,
            letterSpacing = (-0.8).sp,
            fontFamily = platformSans,
        )
        Spacer(Modifier.weight(1f))
        if (note.isNotEmpty()) {
            Text(
                note,
                color = noteColor ?: palette().quiet,
                fontSize = 17.sp,
                fontFamily = platformSans,
                modifier = if (noteTag != null) Modifier.testTag(noteTag) else Modifier,
            )
        }
        trailing?.invoke()
    }
}

@Composable
private fun QuietAction(label: String, enabled: Boolean = true, tag: String? = null, onClick: () -> Unit) {
    val modifier = Modifier.heightIn(min = 52.dp).then(if (tag != null) Modifier.testTag(tag) else Modifier)
    Text(
        label,
        color = if (enabled) palette().secondary else palette().quiet.copy(alpha = 0.65f),
        fontSize = 19.sp,
        fontFamily = platformSans,
        modifier = modifier.clickable(enabled = enabled, onClick = onClick),
    )
}

@Composable
private fun PairingPane(state: SurfaceState, hasBinding: Boolean, onPair: () -> Unit, onRestore: () -> Unit, onSettings: () -> Unit, onCancel: () -> Unit, onClose: () -> Unit) {
    val code = state.pairingCode
    val reconnecting = !state.pairingInProgress && code == null && hasBinding
    Column(Modifier.fillMaxSize().padding(horizontal = PageGutter)) {
        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    when {
                        code != null -> "配对码"
                        state.pairingInProgress -> "正在连接网关"
                        reconnecting -> "连接中断"
                        else -> "未连接"
                    },
                    color = palette().secondary,
                    fontSize = 20.sp,
                    fontFamily = platformSans,
                )
                Spacer(Modifier.height(36.dp))
                Text(
                    if (code != null) formatPairingCode(code) else "— — —",
                    color = palette().ink,
                    fontSize = 116.sp,
                    fontWeight = FontWeight.Light,
                    letterSpacing = (-4).sp,
                    fontFamily = platformSans,
                    modifier = Modifier.testTag("pairing-code"),
                )
                Box(Modifier.padding(top = 46.dp, bottom = 29.dp).width(64.dp).height(2.dp).background(palette().staleBar.copy(alpha = 0.65f)))
                Text(
                    if (reconnecting) "已保存配对，正在重新连接" else if(state.pairingInProgress && code==null) state.status else "到电脑核对，只批查看",
                    color = palette().secondary,
                    fontSize = 26.sp,
                    fontFamily = platformSans,
                )
                Spacer(Modifier.height(38.dp))
                if (state.pairingInProgress) {
                    Text("等待电脑确认", color = palette().quiet, fontSize = 17.sp, fontFamily = platformSans)
                    QuietAction("取消配对", tag = "pairing-cancel", onClick = onCancel)
                } else if (reconnecting) {
                    Text(if (state.status.contains("重连")) "正在重连网关" else "可恢复已保存的配对", color = palette().quiet, fontSize = 17.sp, fontFamily = platformSans)
                    Box(
                        Modifier.padding(top = 21.dp).clip(RoundedCornerShape(12.dp)).background(palette().buttonFill).heightIn(min = 56.dp).clickable(onClick = onRestore).testTag("restore-pair").padding(horizontal = 28.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text("恢复配对", color = palette().buttonText, fontSize = 19.sp, fontFamily = platformSans)
                    }
                } else {
                    Text("本机未配对", color = palette().quiet, fontSize = 17.sp, fontFamily = platformSans)
                    Box(
                        Modifier.padding(top = 21.dp).clip(RoundedCornerShape(12.dp)).background(palette().buttonFill).heightIn(min = 56.dp).clickable(onClick = onPair).testTag("pair").padding(horizontal = 28.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text("请求配对", color = palette().buttonText, fontSize = 19.sp, fontFamily = platformSans)
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().height(60.dp), verticalAlignment = Alignment.CenterVertically) {
            if(state.pairingInProgress) QuietAction("关闭", tag = "pairing-close", onClick = onClose)
            else QuietAction("连接设置", tag = "endpoint") { onSettings() }
            Spacer(Modifier.weight(1f))
            Text("智慧屏", color = palette().quiet, fontSize = 18.sp, fontFamily = platformSans)
            Spacer(Modifier.weight(1f))
            Box(Modifier.width(72.dp))
        }
    }
}

@Composable
private fun DisplayPairingSuccess(onDone: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(horizontal = PageGutter).testTag("pairing-success"),
        verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Text("配对成功", color = palette().ink, fontSize = 42.sp, fontFamily = platformSans)
        Spacer(Modifier.height(20.dp))
        Text("这台智慧屏已连接到网关。", color = palette().secondary, fontSize = 24.sp, fontFamily = platformSans)
        Box(Modifier.padding(top = 32.dp).clip(RoundedCornerShape(12.dp)).background(palette().buttonFill)
            .heightIn(min = 56.dp).clickable(onClick = onDone).testTag("pairing-done").padding(horizontal = 32.dp),
            contentAlignment = Alignment.Center) {
            Text("完成", color = palette().buttonText, fontSize = 20.sp, fontFamily = platformSans)
        }
    }
}

@Composable
private fun UsagePane(usage: List<SyncItem>, scopes: Set<String>, onVoice: () -> Unit, onTitleCollapsed: (String?) -> Unit = {}) {
    val cards = UsageBoard.cards(usage)
    val rows = UsageBoard.pack(cards)
    val scrolling = cards.size > 8
    val scrollState = rememberScrollState()
    val thresholdPx = with(LocalDensity.current) { 56.dp.roundToPx() }
    val collapsed by remember(scrolling, scrollState, thresholdPx) {
        derivedStateOf { scrolling && scrollState.value > thresholdPx }
    }
    LaunchedEffect(collapsed) { onTitleCollapsed(if (collapsed) "用量总览" else null) }
    DisposableEffect(Unit) { onDispose { onTitleCollapsed(null) } }
    Column(
        Modifier.fillMaxSize().then(if (scrolling) Modifier.verticalScroll(scrollState) else Modifier),
    ) {
        PageHeading("用量总览", trailing = { VoiceButton(false, onVoice) })
        if (usage.isEmpty()) {
            Box(Modifier.weight(1f).fillMaxWidth().padding(horizontal = PageGutter), contentAlignment = Alignment.Center) {
                Text(
                    if ("quota:view" in scopes) "暂无已授权用量" else "未授予用量查看权限",
                    color = palette().ink,
                    fontSize = 30.sp,
                    fontWeight = FontWeight.Light,
                    fontFamily = platformSans,
                    modifier = Modifier.testTag("empty-usage"),
                )
            }
            return
        }
        Column(
            (if (scrolling) Modifier.fillMaxWidth() else Modifier.weight(1f).fillMaxWidth())
                .padding(horizontal = PageGutter).padding(bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(18.dp),
        ) {
            rows.forEach { row ->
                Row(
                    if (scrolling) {
                        Modifier.fillMaxWidth().height(if (row.size <= 2) 196.dp else 136.dp)
                    } else {
                        Modifier.weight(1f).fillMaxWidth()
                    },
                    horizontalArrangement = Arrangement.spacedBy(18.dp),
                    verticalAlignment = Alignment.Top,
                ) {
                    row.forEach { item ->
                        ProviderCard(item, Modifier.weight(1f).fillMaxHeight(), columns = row.size)
                    }
                    if (row.size == 1) Spacer(Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
private fun ProviderCard(card: UsageBoard.Card, modifier: Modifier = Modifier, columns: Int = 2) {
    val featured = columns <= 2
    Column(
        modifier.clip(RoundedCornerShape(palette().radius.dp))
            .background(palette().card)
            .padding(horizontal = if (featured) 28.dp else 22.dp, vertical = if (featured) 24.dp else 18.dp),
        verticalArrangement = Arrangement.spacedBy(if (featured) 14.dp else 10.dp),
    ) {
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            AgentMark(card.id, card.name, if (featured) 34.dp else 22.dp)
            Text(
                card.name,
                color = palette().ink,
                fontSize = if (featured) 25.sp else if (columns >= 4) 18.sp else 19.sp,
                fontWeight = FontWeight.Medium,
                fontFamily = platformSans,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (card.account.isNotEmpty()) {
                Text(
                    card.account,
                    color = palette().meta,
                    fontSize = if (featured) 18.sp else 14.sp,
                    fontFamily = platformSans,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
            }
        }
        card.rows.forEach { row ->
            QuotaRow(row.second, label = row.first, compact = !featured)
        }
        Spacer(Modifier.weight(1f, fill = true))
    }
}

@Composable
private fun QuotaRow(item: SyncItem, label: String, compact: Boolean = false) {
    val percent = usagePercent(item)
    val stale = UsageText.stale(item)
    val tone = when {
        stale -> palette().staleBar
        percent != null && percent >= 100 -> palette().danger
        percent != null && percent > 90 -> palette().amber
        else -> palette().accent
    }
    val titleColor = if (stale) palette().staleText else palette().secondary
    val valueColor = when {
        stale -> palette().staleText
        percent == null -> palette().secondary
        percent > 90 -> tone
        else -> palette().ink
    }
    Row(
        Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            label,
            color = titleColor,
            fontSize = if (compact) 16.sp else 17.sp,
            fontFamily = platformSans,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.width(if (compact) 62.dp else 70.dp).testTag("usage-window"),
        )
        if (item.value.optString("metric") == "token_count") {
            Spacer(Modifier.weight(1f))
        } else {
            QuotaBar(
                if (percent == null) 0f else percent.toFloat() / 100f,
                if (percent == null) palette().line else tone,
                Modifier.weight(1f),
            )
        }
        Text(
            if (item.value.optString("metric") == "token_count") UsageText.label(item)
            else if (percent == null) "—" else "${percent.toInt()}%",
            color = valueColor,
            fontSize = if (compact) 17.sp else 20.sp,
            fontWeight = FontWeight.Medium,
            fontFamily = platformSans,
            modifier = Modifier.width(if (compact) 88.dp else 96.dp).testTag("usage-value"),
            textAlign = TextAlign.End,
        )
    }
}

@Composable
private fun QuotaBar(fill: Float, color: Color, modifier: Modifier = Modifier) {
    Box(modifier.height(10.dp).clip(RoundedCornerShape(999.dp)).background(palette().line.copy(alpha = 0.55f))) {
        if (fill > 0f) {
            Box(Modifier.fillMaxHeight().fillMaxWidth(fill.coerceIn(0.02f, 1f)).background(color))
        }
    }
}

private fun sourceRank(item: SyncItem): Int {
    if (item.value.optString("availability") != "healthy") return 3
    return DisplayAmbient.lockTaskRank(item.value.optString("status"))
}

@Composable
private fun InboxPane(
    unread: List<SyncItem>,
    slice: List<SyncItem>,
    sliceGroups: List<DisplayAmbient.SourceTaskGroup>,
    expandedTasks: Set<String>,
    onToggleTask: (String) -> Unit,
    onAskTask: (String) -> Unit,
    sources: List<SyncItem>,
    history: Boolean,
    showTasks: Boolean,
    taskFilter: String,
    page: Int,
    pages: Int,
    onOpen: (String) -> Unit,
    onFirst: () -> Unit,
    onNext: () -> Unit,
    onHistory: () -> Unit,
    onUnread: () -> Unit,
    onAttention: () -> Unit,
    onRunning: () -> Unit,
    onTasks: () -> Unit,
    onVoice: () -> Unit,
) {
    val attention = sources.count { it.value.optString("status") == "needs_attention" }
    val running = sources.count { it.value.optString("status") == "running" }
    val emptyCopy = when {
        showTasks && taskFilter == "attention" -> "当前没有待确认任务"
        showTasks && taskFilter == "running" -> "当前没有运行中的任务"
        showTasks -> "近三天没有来源任务"
        history -> "当前没有历史事项"
        else -> "当前没有未读事项"
    }
    Column(Modifier.fillMaxSize()) {
        PageHeading("事项", trailing = { VoiceButton(false, onVoice) })
        Column(Modifier.weight(1f).fillMaxWidth().padding(horizontal = PageGutter)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                InboxTab("未读", unread.size, selected = !showTasks && !history, tone = palette().danger, modifier = Modifier.testTag("attention-banner"), onClick = onUnread)
                InboxTab("待确认", attention, selected = showTasks && taskFilter == "attention", tone = palette().amber, onClick = onAttention)
                InboxTab("运行中", running, selected = showTasks && taskFilter == "running", tone = palette().accent, onClick = onRunning)
            }
            Column(Modifier.weight(1f).padding(top = 16.dp)) {
                if ((if (showTasks) sliceGroups else slice).isEmpty()) {
                    Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
                        Spacer(Modifier.weight(2f))
                        Text(
                            emptyCopy,
                            color = palette().secondary,
                            fontSize = 26.sp,
                            fontWeight = FontWeight.Light,
                            fontFamily = platformSans,
                        )
                        Spacer(Modifier.weight(3f))
                    }
                } else {
                    Column(Modifier.verticalScroll(rememberScrollState())) {
                        if (showTasks) {
                            sliceGroups.forEach { group ->
                                val expanded = group.parent.id in expandedTasks
                                TaskRow(
                                    item = group.parent,
                                    childCount = group.children.size,
                                    expanded = expanded,
                                    observedAt = group.observedAt,
                                    onToggle = if (group.children.isEmpty()) null else ({ onToggleTask(group.parent.id) }),
                                )
                                QuietAction("继续提问", onClick = { onAskTask(group.parent.id) })
                                if (expanded) {
                                    group.children.forEach { child ->
                                        TaskRow(item = child, indent = 28.dp)
                                        QuietAction("继续此子任务", onClick = { onAskTask(child.id) })
                                    }
                                }
                            }
                        } else {
                            slice.forEach { item -> InboxRow(item, onOpen) }
                        }
                    }
                }
            }
            Row(Modifier.fillMaxWidth().height(60.dp), verticalAlignment = Alignment.CenterVertically) {
                if (sources.isNotEmpty()) {
                    val counts = sources.groupingBy { sourceLabel(it.value.optString("status")) }.eachCount()
                        .entries.joinToString(" · ") { "${it.key} ${it.value}" }
                    Text(if (showTasks) "来源任务" else "来源观察", color = palette().meta, fontSize = 16.sp, fontFamily = platformSans)
                    Text(
                        "${sources.size} 路 · $counts",
                        color = palette().secondary,
                        fontSize = 16.sp,
                        fontFamily = platformSans,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f).padding(start = 8.dp),
                    )
                } else {
                    Spacer(Modifier.weight(1f))
                }
                QuietAction("刷新", onClick = onFirst)
                Spacer(Modifier.width(20.dp))
                QuietAction("下一页", enabled = page + 1 < pages, onClick = onNext)
                Spacer(Modifier.width(20.dp))
                QuietAction("任务", onClick = onTasks)
                Text(" · ", color = palette().quiet, fontSize = 16.sp, fontFamily = platformSans)
                QuietAction("历史", onClick = onHistory)
                Text(" · ", color = palette().quiet, fontSize = 16.sp, fontFamily = platformSans)
                QuietAction("未读", onClick = onUnread)
            }
        }
    }
}

@Composable
private fun TaskRow(
    item: SyncItem,
    childCount: Int = 0,
    expanded: Boolean = false,
    observedAt: String? = null,
    onToggle: (() -> Unit)? = null,
    indent: Dp = 0.dp,
) {
    val source = item.value.optString("source_id").ifEmpty { item.value.optString("source") }
    val rawTitle = item.value.optString("title", "来源任务").trim()
    val parts = rawTitle.split(" · ", limit = 2)
    val taskName = parts[0].ifBlank { "来源任务" }
    val project = parts.getOrNull(1)?.trim().orEmpty()
    val observed = observedAt ?: DisplayAmbient.observedAtOf(item)
    val row = Modifier.fillMaxWidth().height(if (indent > 0.dp) 64.dp else 72.dp).padding(start = indent).testTag("source-${item.id}")
    Row(
        if (onToggle != null) row.clickable(onClick = onToggle) else row,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        AgentMark(source, source, if (indent > 0.dp) 22.dp else 28.dp)
        if (childCount > 0) {
            Text(
                if (expanded) "▾" else "▸ $childCount",
                color = palette().meta,
                fontSize = 18.sp,
                fontFamily = platformSans,
            )
        }
        Text(
            taskName,
            color = palette().ink,
            fontSize = if (indent > 0.dp) 20.sp else 22.sp,
            fontFamily = platformSans,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Column(horizontalAlignment = Alignment.End) {
            Text(DisplayTime.relative(observed), color = palette().secondary, fontSize = 16.sp, fontFamily = platformSans)
            if (project.isNotBlank()) {
                Text(
                    project,
                    color = palette().meta,
                    fontSize = 14.sp,
                    fontFamily = platformSans,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
private fun InboxTab(label: String, value: Int, selected: Boolean, tone: Color, modifier: Modifier = Modifier, onClick: () -> Unit) {
    val wash = if (selected) tone.copy(alpha = 0.16f) else palette().card
    val labelColor = if (selected) tone else palette().meta
    val valueColor = if (selected) tone else palette().ink
    Row(
        modifier.height(36.dp).clip(RoundedCornerShape(18.dp)).background(wash).clickable(onClick = onClick).padding(horizontal = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(label, color = labelColor, fontSize = 15.sp, fontFamily = platformSans)
        Text(value.toString(), color = valueColor, fontSize = 16.sp, fontWeight = FontWeight.Medium, fontFamily = platformSans)
    }
}

@Composable
private fun InboxRow(item: SyncItem, onOpen: (String) -> Unit) {
    val closed = activityClosed(item)
    val raw = item.value.optString("status")
    val source = item.value.optJSONObject("source")?.optString("id").orEmpty().ifEmpty { item.value.optString("source") }
    val status = when {
        raw == "dismissed" -> "已忽略"
        raw == "failed" -> "失败"
        raw == "completed" || raw == "done" -> "完成"
        raw == "needs_confirmation" -> "确认"
        raw == "needs_attention" -> "关注"
        closed -> "已读"
        else -> "未读"
    }
    val chipTone = when (status) {
        "未读", "失败" -> palette().danger
        "关注" -> palette().amber
        "确认" -> palette().buttonText
        "已忽略" -> palette().meta
        else -> palette().accent
    }
    Column(Modifier.fillMaxWidth()) {
    Row(
        Modifier.fillMaxWidth().height(78.dp).clickable { onOpen(item.id) }.testTag("activity-${item.id}"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Box(Modifier.size(10.dp).clip(CircleShape).background(chipTone))
        if (source.isNotEmpty()) {
            Text("来源 $source", color = palette().meta, fontSize = 16.sp, fontFamily = platformSans, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 148.dp))
        }
        Text(
            item.value.optString("title", "有事项待查看"),
            color = if (closed) palette().meta else palette().ink,
            fontSize = 22.sp,
            fontFamily = platformSans,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Text(DisplayTime.hhmm(item.value.optString("created_at")), color = palette().meta, fontSize = 17.sp, fontFamily = platformSans)
        Text(
            status,
            color = chipTone,
            fontSize = 15.sp,
            fontFamily = platformSans,
            modifier = Modifier.clip(RoundedCornerShape(999.dp)).background(chipTone.copy(alpha = 0.12f)).padding(horizontal = 12.dp, vertical = 5.dp),
        )
    }
    Box(Modifier.fillMaxWidth().height(1.dp).background(palette().line.copy(alpha = 0.5f)))
    }
}

@Composable
private fun DetailPane(
    client: SurfaceClient,
    state: SurfaceState,
    item: SyncItem,
    onClose: () -> Unit,
    onVoice: () -> Unit,
    onTitleCollapsed: (String?) -> Unit = {},
) {
    val unread = item.value.isNull("read_at") && item.value.optString("status") != "read"
    val scrollState = rememberScrollState()
    val thresholdPx = with(LocalDensity.current) { 56.dp.roundToPx() }
    val collapsed by remember(scrollState, thresholdPx) { derivedStateOf { scrollState.value > thresholdPx } }
    LaunchedEffect(collapsed) { onTitleCollapsed(if (collapsed) "事项详情" else null) }
    DisposableEffect(Unit) { onDispose { onTitleCollapsed(null) } }
    Column(Modifier.fillMaxSize().verticalScroll(scrollState)) {
        PageHeading("事项详情", trailing = { VoiceButton(false, onVoice) })
        Column(Modifier.fillMaxWidth().padding(horizontal = PageGutter)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("打开不会自动已读", color = palette().meta, fontSize = 17.sp, fontFamily = platformSans)
            Text(DisplayTime.hhmm(item.value.optString("created_at")), color = palette().meta, fontSize = 17.sp, fontFamily = platformSans)
        }
        Text(
            item.value.optString("title", "有事项待查看"),
            color = palette().ink,
            fontSize = 38.sp,
            fontWeight = FontWeight.Medium,
            lineHeight = 50.sp,
            fontFamily = platformSans,
            modifier = Modifier.padding(top = 28.dp),
        )
        Text(
            item.value.optString("body", "请在受信设备查看"),
            color = palette().secondary,
            fontSize = 24.sp,
            lineHeight = 40.sp,
            fontFamily = platformSans,
            modifier = Modifier.padding(top = 20.dp),
        )
        Spacer(Modifier.height(36.dp))
        Box(Modifier.fillMaxWidth().height(1.dp).background(palette().line))
        Row(Modifier.padding(top = 24.dp), horizontalArrangement = Arrangement.spacedBy(26.dp), verticalAlignment = Alignment.CenterVertically) {
            val canRead = !client.readonly && "activity:read" in state.scopes
            Box(
                Modifier.width(220.dp).height(64.dp).clip(RoundedCornerShape(12.dp)).background(if (unread && canRead) palette().buttonFill else palette().card).then(
                    if (unread && canRead) Modifier.clickable { client.markRead(item.id) } else Modifier
                ).testTag("mark-read"),
                contentAlignment = Alignment.Center,
            ) {
                Text(if (unread) "标为已读" else "已标为已读", color = if (unread && canRead) palette().buttonText else palette().quiet, fontSize = 24.sp, fontFamily = platformSans)
            }
            Text("关闭", color = palette().secondary, fontSize = 24.sp, fontFamily = platformSans, modifier = Modifier.heightIn(min = 64.dp).clickable(onClick = onClose).testTag("dismiss"))
        }
        Spacer(Modifier.height(32.dp))
        }
    }
}

@Composable
private fun SettingsPane(
    state: SurfaceState,
    skin: DisplaySkin,
    onSkin: (DisplaySkin) -> Unit,
    ambient: DisplayAmbientPrefs,
    photosAvailable: Boolean,
    music: DisplayMusicStatus,
    onIdle: () -> Unit,
    onPhotos: () -> Unit,
    onWake: () -> Unit,
    onHideBattery: () -> Unit,
    onMusicPrev: () -> Unit,
    onMusicNext: () -> Unit,
    onMusicShuffle: () -> Unit,
    onMusicPlay: () -> Unit,
    onMusicDown: () -> Unit,
    onMusicUp: () -> Unit,
    endpoint: String,
    onEndpoint: (String) -> Unit,
    onPair: () -> Unit,
    onRestore: () -> Unit,
    onClear: () -> Unit,
    onRefresh: () -> Unit,
    clearArmed: Boolean,
    onVoice: () -> Unit,
    pages: PageOrderConfig<DisplayPage>,
    onPages: ((PageOrderConfig<DisplayPage>) -> Unit) -> Unit,
) {
    val connection = when {
        state.connected -> "已连接"
        state.pairingCode != null -> "等待配对"
        else -> "未连接"
    }
    val footnote = when {
        clearArmed -> "再次点按将清除本机配对"
        state.pairingCode != null -> "等待电脑核对配对码"
        state.connected -> "配对需在电脑确认"
        state.status.contains("中断") -> "连接已中断，可恢复配对"
        else -> "配对需在电脑确认"
    }
    Column(Modifier.fillMaxSize()) {
        PageHeading("设置", trailing = { VoiceButton(false, onVoice) })
        Row(Modifier.weight(1f).fillMaxWidth().padding(horizontal = PageGutter).padding(bottom = 8.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Column(Modifier.weight(1.55f).fillMaxHeight()) {
                Column(Modifier.clip(RoundedCornerShape(palette().radius.dp)).background(palette().card).padding(horizontal = 28.dp, vertical = 26.dp)) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("连接", color = palette().ink, fontSize = 22.sp, fontWeight = FontWeight.Medium, fontFamily = platformSans)
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Box(Modifier.size(10.dp).clip(CircleShape).background(if (state.connected) palette().accent else palette().quiet))
                            Text(connection, color = palette().secondary, fontSize = 17.sp, fontFamily = platformSans)
                        }
                    }
                    Text("局域网网关地址", color = palette().meta, fontSize = 16.sp, fontFamily = platformSans, modifier = Modifier.padding(top = 22.dp))
                    BasicTextField(
                        value = endpoint,
                        onValueChange = onEndpoint,
                        singleLine = true,
                        cursorBrush = SolidColor(palette().accent),
                        textStyle = TextStyle(color = palette().ink, fontSize = 28.sp, fontWeight = FontWeight.Medium, letterSpacing = (-0.4).sp, fontFamily = platformSans),
                        modifier = Modifier.fillMaxWidth().padding(top = 6.dp).testTag("endpoint-sheet"),
                        decorationBox = { inner ->
                            Column {
                                Box(Modifier.height(48.dp), contentAlignment = Alignment.BottomStart) { inner() }
                                Box(Modifier.fillMaxWidth().height(1.dp).background(if (state.status.contains("无效")) palette().danger else palette().line))
                            }
                        },
                    )
                    Row(Modifier.padding(top = 20.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(22.dp)) {
                        Text("请求配对", color = palette().buttonText, fontSize = 18.sp, fontFamily = platformSans, modifier = Modifier.heightIn(min = 48.dp).clickable(onClick = onPair).testTag("pair-sheet"))
                        Text("恢复配对", color = palette().secondary, fontSize = 18.sp, fontFamily = platformSans, modifier = Modifier.heightIn(min = 48.dp).clickable(onClick = onRestore))
                        Text(
                            if (clearArmed) "确认清除" else "清除配对",
                            color = if (clearArmed) palette().danger else palette().secondary,
                            fontSize = 18.sp,
                            fontFamily = platformSans,
                            modifier = Modifier.heightIn(min = 48.dp).clickable(onClick = onClear),
                        )
                        Text("刷新", color = palette().secondary, fontSize = 18.sp, fontFamily = platformSans, modifier = Modifier.heightIn(min = 48.dp).clickable(onClick = onRefresh))
                    }
                }
                Spacer(Modifier.height(14.dp))
                DisplayMusicCard(
                    music = music,
                    onPrev = onMusicPrev,
                    onNext = onMusicNext,
                    onShuffle = onMusicShuffle,
                    onPlay = onMusicPlay,
                    onDown = onMusicDown,
                    onUp = onMusicUp,
                )
                Spacer(Modifier.height(14.dp))
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(palette().radius.dp)).background(palette().card).padding(horizontal = 24.dp, vertical = 16.dp)) {
                    Text("关于", color = palette().ink, fontSize = 22.sp, fontWeight = FontWeight.Medium, fontFamily = platformSans)
                    Text("Anyvia 智慧屏 · 1280×800 · ambient / weak", color = palette().meta, fontSize = 16.sp, fontFamily = platformSans, modifier = Modifier.padding(top = 8.dp))
                    Text("无回发、无批准", color = palette().secondary, fontSize = 16.sp, fontFamily = platformSans, modifier = Modifier.padding(top = 4.dp))
                }
                Spacer(Modifier.weight(1f))
                Text(footnote, color = palette().meta, fontSize = 16.sp, fontFamily = platformSans, modifier = Modifier.padding(bottom = 12.dp))
            }
            Column(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Column(Modifier.clip(RoundedCornerShape(palette().radius.dp)).background(palette().card).padding(horizontal = 24.dp, vertical = 16.dp)) {
                    Text("皮肤", color = palette().ink, fontSize = 22.sp, fontWeight = FontWeight.Medium, fontFamily = platformSans)
                    Column(Modifier.padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        DisplaySkin.entries.forEach { option ->
                            val selected = option == skin
                            Row(
                                Modifier.fillMaxWidth().height(46.dp).clip(RoundedCornerShape(999.dp))
                                    .background(if (selected) palette().buttonFill else palette().bg)
                                    .clickable { onSkin(option) }.padding(horizontal = 18.dp).testTag("skin-${option.id}"),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(option.title, color = if (selected) palette().ink else palette().secondary, fontSize = 18.sp, fontFamily = platformSans)
                                if (selected) Text("当前", color = palette().accent, fontSize = 15.sp, fontFamily = platformSans)
                            }
                        }
                    }
                }
                DisplayAmbientCard(
                    idleSec = ambient.idleSec,
                    photosOn = ambient.photos,
                    photosAvailable = photosAvailable,
                    wakeChime = ambient.wakeChime,
                    hideBattery = ambient.hideBattery,
                    onIdle = onIdle,
                    onPhotos = onPhotos,
                    onWake = onWake,
                    onHideBattery = onHideBattery,
                )
                Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(palette().radius.dp)).background(palette().card).padding(horizontal = 24.dp, vertical = 16.dp)) {
                    Text("页面", color = palette().ink, fontSize = 22.sp, fontWeight = FontWeight.Medium, fontFamily = platformSans)
                    Text(
                        "勾选展示；上移/下移调整顺序，滑动与页码按此顺序切换。",
                        color = palette().meta,
                        fontSize = 14.sp,
                        fontFamily = platformSans,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                    Column(Modifier.padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        val ordered = pages.effectiveOrder()
                        ordered.forEachIndexed { index, page ->
                            val hidden = pages.isHidden(page)
                            Row(Modifier.fillMaxWidth().heightIn(min = 44.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    "${index + 1}",
                                    color = if (hidden) palette().quiet else palette().accent,
                                    fontSize = 15.sp,
                                    fontFamily = platformSans,
                                    modifier = Modifier.width(30.dp),
                                )
                                Text(
                                    page.title,
                                    color = if (hidden) palette().meta else palette().ink,
                                    fontSize = 18.sp,
                                    fontFamily = platformSans,
                                    modifier = Modifier.weight(1f),
                                )
                                Text(
                                    "上移",
                                    color = if (index > 0) palette().secondary else palette().quiet,
                                    fontSize = 16.sp,
                                    fontFamily = platformSans,
                                    modifier = Modifier.heightIn(min = 40.dp).padding(horizontal = 8.dp)
                                        .let { if (index > 0) it.clickable { onPages { cfg -> cfg.move(page, -1) } } else it }
                                        .testTag("page-up-${page.id}"),
                                )
                                Text(
                                    "下移",
                                    color = if (index < ordered.size - 1) palette().secondary else palette().quiet,
                                    fontSize = 16.sp,
                                    fontFamily = platformSans,
                                    modifier = Modifier.heightIn(min = 40.dp).padding(horizontal = 8.dp)
                                        .let { if (index < ordered.size - 1) it.clickable { onPages { cfg -> cfg.move(page, 1) } } else it }
                                        .testTag("page-down-${page.id}"),
                                )
                                if (page.canHide) {
                                    Text(
                                        if (hidden) "隐藏" else "显示",
                                        color = if (hidden) palette().meta else palette().accent,
                                        fontSize = 16.sp,
                                        fontFamily = platformSans,
                                        modifier = Modifier.heightIn(min = 40.dp).padding(horizontal = 8.dp)
                                            .clickable { onPages { cfg -> cfg.setHidden(page, !hidden) } }
                                            .testTag("page-toggle-${page.id}"),
                                    )
                                } else {
                                    Text(
                                        "常驻",
                                        color = palette().quiet,
                                        fontSize = 16.sp,
                                        fontFamily = platformSans,
                                        modifier = Modifier.heightIn(min = 40.dp).padding(horizontal = 8.dp),
                                    )
                                }
                            }
                        }
                    }
                }
                Spacer(Modifier.height(8.dp))
            }
        }
    }
}
