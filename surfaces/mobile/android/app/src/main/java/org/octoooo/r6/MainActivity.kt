package org.octoooo.r6
import android.content.Intent
import android.graphics.Bitmap
import android.app.KeyguardManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.BackHandler
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.foundation.Image
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.ui.graphics.asImageBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import android.os.Bundle
import android.os.Build
import android.Manifest
import android.content.pm.PackageManager
import android.app.NotificationManager
import android.view.KeyEvent
import android.view.WindowManager
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.staggeredgrid.LazyVerticalStaggeredGrid
import androidx.compose.foundation.lazy.staggeredgrid.StaggeredGridCells
import androidx.compose.foundation.lazy.staggeredgrid.StaggeredGridItemSpan
import androidx.compose.foundation.lazy.staggeredgrid.items
import androidx.compose.foundation.lazy.staggeredgrid.rememberLazyStaggeredGridState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import android.content.res.Configuration
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import java.io.File
import androidx.core.view.WindowCompat
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import org.octoooo.r6.app.BuildConfig
import kotlinx.coroutines.delay
import java.time.LocalTime
import java.time.format.DateTimeFormatter

class SurfaceModel(val client:SurfaceClient):ViewModel(){override fun onCleared(){client.close()}}
// 页面注册表：声明顺序即默认底栏顺序；新增页自动进入设置「页面」（默认展示、补尾）。
enum class SurfacePage(val id:String,val title:String,val glyph:String,val tabIndex:Int,val canHide:Boolean){
    Usage("usage","用量","◴",0,true),
    Inbox("inbox","事项","≡",1,true),
    Personal("personal","我的","▤",6,true),
    Sources("sources","来源","◉",2,true),
    Consumption("consumption","消耗","▥",3,true),
    Voice("voice","语音","◍",5,true),
    Standby("standby","待机","◷",7,true),
    Settings("settings","设置","⚙",4,false);
    companion object{fun byTab(index:Int)=values().firstOrNull{it.tabIndex==index}}
}
class MainActivity:ComponentActivity(){
    private lateinit var client:SurfaceClient
    private var sharedInput by mutableStateOf<String?>(null)
    private var personalEntry by mutableStateOf<String?>(null)
    private fun captureSharedText(source:Intent?){
        if(!BuildConfig.SMART_DISPLAY&&source?.action in setOf("org.octoooo.r6.OPEN_PERSONAL_VOICE","org.octoooo.r6.OPEN_PERSONAL_CAMERA")){personalEntry=(if(source?.action?.endsWith("VOICE")==true)"voice:" else "camera:")+java.util.UUID.randomUUID().toString();source?.action=null;return}
        if(!BuildConfig.SMART_DISPLAY&&source?.action=="org.octoooo.r6.OPEN_PERSONAL_PENDING"){personalEntry="summary:"+java.util.UUID.randomUUID().toString();source.action=null;return}
        if(!BuildConfig.SMART_DISPLAY&&source?.action=="org.octoooo.r6.OPEN_PERSONAL_DRAFT"){personalEntry=java.util.UUID.randomUUID().toString();source.action=null;return}
        if(BuildConfig.SMART_DISPLAY||source?.action!=Intent.ACTION_SEND||source.type!="text/plain")return
        val text=PersonalSharedText.parse(source.action,source.type,runCatching{source.getCharSequenceExtra(Intent.EXTRA_TEXT)}.getOrNull(),BuildConfig.SMART_DISPLAY)
        // Never dereference EXTRA_STREAM, ClipData, URI grants or endpoint/token extras.
        sharedInput=text
        source.removeExtra(Intent.EXTRA_TEXT);source.action=null
    }
    override fun onNewIntent(intent:Intent){super.onNewIntent(intent);captureSharedText(intent)}
    private var pushIntent=0
    private var permissionIntent=-1
    private var pushEnabledState by mutableStateOf(false)
    private var micCallback:((Boolean)->Unit)?=null
    private val notificationPermission=registerForActivityResult(ActivityResultContracts.RequestPermission()){allowed->if(permissionIntent==pushIntent){if(allowed)activatePush(pushIntent)else client.pushStatus("系统通知权限未允许")}}
    private val micPermission=registerForActivityResult(ActivityResultContracts.RequestPermission()){allowed->micCallback?.invoke(allowed);micCallback=null}
    private val storagePermission=registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()){}
    private fun requestDisplayStorage(){
        if(Build.VERSION.SDK_INT>=33)storagePermission.launch(arrayOf(Manifest.permission.READ_MEDIA_IMAGES,Manifest.permission.READ_MEDIA_AUDIO))
        else storagePermission.launch(arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE,Manifest.permission.WRITE_EXTERNAL_STORAGE))
    }
    private fun activatePush(expected:Int=pushIntent){
        if(expected!=pushIntent)return
        pushEnabledState=true
        lifecycleScope.launch{
            val fcmAvailable=PushPlatform.configured && client.pushAvailable("fcm")
            if(expected==pushIntent)PushPlatform.enable(this@MainActivity,client,fcmAvailable){expected==pushIntent}
        }
    }
    private fun enablePush(){
        pushIntent++;val expected=pushIntent
        if(!client.state.value.connected || client.state.value.mock){client.pushStatus("请先连接网关");return}
        if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
            permissionIntent=expected
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }else activatePush(expected)
    }
    private fun disablePush(clearPairing:Boolean=false){
        pushIntent++
        pushEnabledState=false
        getSharedPreferences("octoooo-push",MODE_PRIVATE).edit().putBoolean("enabled",false).apply()
        PushPlatform.disable(this)
        getSystemService(NotificationManager::class.java).cancelAll()
        lifecycleScope.launch{client.disablePush(clearPairing)}
    }
    override fun onKeyDown(keyCode:Int,event:KeyEvent):Boolean{
        if(!BuildConfig.SMART_DISPLAY||event.repeatCount>0)return super.onKeyDown(keyCode,event)
        if(keyCode==KeyEvent.KEYCODE_F11||keyCode==KeyEvent.KEYCODE_CALL||keyCode==KeyEvent.KEYCODE_VOICE_ASSIST||keyCode==KeyEvent.KEYCODE_HEADSETHOOK){
            DisplayHotkey.tap();return true
        }
        return super.onKeyDown(keyCode,event)
    }
    override fun onStart(){
        super.onStart()
        if(!BuildConfig.SMART_DISPLAY){
            pushEnabledState=getSharedPreferences("octoooo-push",MODE_PRIVATE).getBoolean("enabled",false)
            PushPlatform.onAppForegrounded(this)
        }
        if(::client.isInitialized && !client.state.value.mock && !client.state.value.connected)client.restoreIfPaired()
    }
    override fun onStop(){
        sharedInput=null
        if(::client.isInitialized && !isChangingConfigurations && !BuildConfig.SMART_DISPLAY){
            val unreadKeys=client.state.value.items.mapNotNull{item->
                if(item.kind!="activity")null
                else DisplayAmbient.watchMirrorFromActivityJson(item.value,fallbackId=item.id)?.dedupeKey
            }
            client.stop()
            PushPlatform.onAppBackgrounded(this,unreadKeys)
        }
        super.onStop()
    }

    override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState);enableEdgeToEdge()
        val display=BuildConfig.SMART_DISPLAY
        // Restore push only after marking the opening Activity as foreground.
        // Otherwise enable() can queue a foreground service that onStart immediately cancels.
        if(!display)PushPlatform.onAppForegrounded(this)
        if(display)window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val model=ViewModelProvider(this,object:ViewModelProvider.Factory{
            @Suppress("UNCHECKED_CAST") override fun <T:ViewModel> create(modelClass:Class<T>):T=SurfaceModel(
                if(display) SurfaceClient(applicationContext,allowEmulator=BuildConfig.DEBUG,identity=SurfaceIdentity.display())
                else SurfaceClient(applicationContext,formFactor=if(resources.configuration.smallestScreenWidthDp>=600)"tablet"else"mobile",allowEmulator=BuildConfig.DEBUG)
            ) as T
        })[SurfaceModel::class.java]
        client=model.client
        captureSharedText(intent)
        if(savedInstanceState==null)client.restoreIfPaired()
        pushEnabledState=!display && getSharedPreferences("octoooo-push",MODE_PRIVATE).getBoolean("enabled",false)
        if(pushEnabledState)activatePush()
        if(display)requestDisplayStorage()
        setContent{
            sharedInput?.let{text->AlertDialog(onDismissRequest={sharedInput=null},title={Text("保存为本机草稿")},text={Text(text.take(500))},confirmButton={TextButton(onClick={client.personalInput.importSharedText(text);sharedInput=null}){Text("保存草稿")}},dismissButton={TextButton(onClick={sharedInput=null}){Text("取消")}})}
            if(display) DisplayApp(model.client,onClearPairing={disablePush(true)},onRequestMic={callback->
                if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED)callback(true)
                else{micCallback=callback;micPermission.launch(Manifest.permission.RECORD_AUDIO)}
            })
            else SurfaceApp(model.client,draftEntry=personalEntry,pushEnabled=pushEnabledState,onEnablePush={enablePush()},onDisablePush={disablePush()},onClearPairing={disablePush(true)},onRequestMic={callback->
                if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED)callback(true)
                else{micCallback=callback;micPermission.launch(Manifest.permission.RECORD_AUDIO)}
            })
        }
        if(display) WindowInsetsControllerCompat(window,window.decorView).apply{
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior=WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }
}
@OptIn(ExperimentalMaterial3Api::class)
@Composable fun SurfaceApp(client:SurfaceClient,draftEntry:String?=null,pushEnabled:Boolean=false,onEnablePush:()->Unit={},onDisablePush:()->Unit={},onClearPairing:()->Unit={},onRequestMic:(((Boolean)->Unit)->Unit)={}){
    val state by client.state.collectAsStateWithLifecycle()
    var focusExperience by rememberSaveable { mutableStateOf(false) }
    val focusSilent by rememberUpdatedState(focusExperience)
    var focusMenu by remember { mutableStateOf(false) }
    val speaker = remember { PresentationSpeaker() }
    var avatar by remember { mutableStateOf<Bitmap?>(null) }
    var avatarDesired by remember { mutableStateOf(false) }
    var avatarConfigurable by remember { mutableStateOf(false) }
    val speechScope = rememberCoroutineScope()
    DisposableEffect(speaker) {
        speaker.onFrame = { avatar = it }
        speaker.onAvatarDesired = { avatarDesired = it; avatarConfigurable = speaker.avatarConfigurable }
        client.speechHandler = speech@{ message ->
            if (focusSilent) return@speech
            val credentials = client.presentationCredentials() ?: return@speech
            if (message.optString("intent") == "hitl") {
                speechScope.launch(Dispatchers.IO) { speaker.offerHitl(credentials, message.optString("job_id"), message.optInt("client_generation"), message.optInt("generation", -1)) }
            } else if (message.optString("intent") == "auto") {
                val origin = message.optJSONObject("origin") ?: return@speech
                val turn = origin.optString("turn")
                if (turn.isNotBlank()) speaker.playTurn(credentials, turn, origin.optString("result_kind", "reply"))
            }
        }
        onDispose { client.speechHandler = null; speaker.onFrame = null; speaker.onAvatarDesired = null; speaker.stop() }
    }
    LaunchedEffect(state.connected) {
        val credentials = client.presentationCredentials()
        if (!state.connected || credentials == null) speaker.resetLink()
        else withContext(Dispatchers.IO) {
            speaker.armHitl(credentials)
            while (true) { speaker.refreshAvatar(credentials); delay(10_000) }
        }
    }
    var tab by rememberSaveable{mutableIntStateOf(0)}
    var previousTab by rememberSaveable{mutableIntStateOf(0)}
    LaunchedEffect(focusExperience) { speaker.stop() }
    var selected by rememberSaveable{mutableStateOf<String?>(null)}
    var pairing by rememberSaveable{mutableStateOf(false)}
    var pairingFromSettings by rememberSaveable{mutableStateOf(false)}
    var scannedEndpoint by remember { mutableStateOf<String?>(null) }
    var scanError by remember { mutableStateOf<String?>(null) }
    val scanPairing = rememberPairingScanner { result ->
        result?.let { contents ->
            scannedEndpoint = try { PairingQr.endpoint(contents) } catch (_: IllegalArgumentException) {
                scanError = "这不是可用的 HTTPS 网关地址，请扫描网关显示的配对码。"; null
            }
        }
    }
    val view=LocalView.current
    val appContext=remember{view.context.applicationContext}
    var pages by remember{mutableStateOf(loadPageConfig(appContext,SurfacePage.values().toList(),{it.id},{it.canHide}))}
    var standbyActive by rememberSaveable{mutableStateOf(false)}
    var lockMinimal by remember{mutableStateOf(LockModeStore.load(appContext))}
    var lockNightAmber by remember{mutableStateOf(LockModeStore.loadNightAmber(appContext))}
    val ambientPrefs = remember{DisplayAmbientStore.load(appContext)}
    var standbyPhotos by remember{mutableStateOf<List<File>>(emptyList())}
    var standbyClock by remember{mutableStateOf(DisplayTime.nowClock())}
    var standbyDate by remember{mutableStateOf(DisplayTime.nowLockDate())}
    var standbyWeekday by remember{mutableStateOf(DisplayTime.nowWeekday())}
    val standbyWeather by DisplayHub.weather.text.collectAsStateWithLifecycle()
    var idleSeconds by remember{mutableIntStateOf(0)}
    var voiceWorkActive by remember{mutableStateOf(false)}
    var draftWorkActive by remember{mutableStateOf(false)}
    val personalInputState by client.personalInput.state.collectAsStateWithLifecycle()
    val lockBattery = rememberLockBattery()
    val configuration = LocalConfiguration.current
    fun enterStandby() {
        speaker.stop()
        idleSeconds = 0
        standbyActive = true
    }
    fun selectTab(next: Int) {
        if (next == SurfacePage.Standby.tabIndex) {
            enterStandby()
            return
        }
        standbyActive = false
        idleSeconds = 0
        if (next == 4 && tab != 4) previousTab = tab
        else if (next != 4) previousTab = next
        tab = next
        selected = null
    }
    fun exitStandby(targetTab: Int? = null) {
        standbyActive = false
        idleSeconds = 0
        if (targetTab != null) selectTab(targetTab)
    }
    fun exitSettingsToContent() {
        val candidate = SurfacePage.byTab(previousTab)?.takeIf { it != SurfacePage.Settings && it != SurfacePage.Standby && !pages.isHidden(it) }
            ?: pages.visible().firstOrNull { it != SurfacePage.Settings && it != SurfacePage.Standby }
            ?: SurfacePage.Usage
        tab = candidate.tabIndex
        selected = null
    }
    var endpoint by rememberSaveable{mutableStateOf("")}
    fun openPairing(fromSettings: Boolean) {
        standbyActive = false
        if (endpoint.isBlank()) endpoint = client.rememberedEndpoint()
        pairingFromSettings = fromSettings
        pairing = true
    }
    fun closePairing() {
        if(state.pairingInProgress)client.cancelPairing()
        pairing = false
        if (pairingFromSettings) tab = 4
        pairingFromSettings = false
    }
    fun finishPairing() { client.acknowledgePairing();pairing=false;pairingFromSettings=false;tab=0;previousTab=0;selected=null }
    BackHandler(enabled=standbyActive) { exitStandby() }
    BackHandler(enabled=!standbyActive && pairing) { if(state.pairingCompleted)finishPairing() else closePairing() }
    BackHandler(enabled=!standbyActive && !pairing && tab == 4 && previousTab != 4) { exitSettingsToContent() }
    LaunchedEffect(draftEntry){if(draftEntry!=null){standbyActive=false;tab=6;previousTab=6;selected=null}}
    var eink by rememberSaveable{mutableStateOf(false)}
    val isLandscape = configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
    val dockPosture = !eink && lockBattery.charging && (isLandscape || configuration.smallestScreenWidthDp >= 600)
    val activeWorkHold = pairing ||
        state.pairingInProgress ||
        state.pairingCompleted ||
        state.linkPhase == SurfaceLinkPhase.PAIRING ||
        state.linkPhase == SurfaceLinkPhase.VERIFYING ||
        tab == SurfacePage.Voice.tabIndex ||
        voiceWorkActive ||
        draftWorkActive ||
        personalInputState.busy ||
        personalInputState.hasRequest ||
        personalInputState.mediaHasOperation ||
        scannedEndpoint != null ||
        scanError != null ||
        eink
    LaunchedEffect(standbyActive, ambientPrefs.photos) {
        if (!standbyActive) return@LaunchedEffect
        DisplayHub.weather.start()
        if (ambientPrefs.photos) {
            standbyPhotos = withContext(Dispatchers.IO) { runCatching { DisplayHub.scanPhotos(appContext) }.getOrDefault(emptyList()) }
        }
        while (true) {
            standbyClock = DisplayTime.nowClock()
            standbyDate = DisplayTime.nowLockDate()
            standbyWeekday = DisplayTime.nowWeekday()
            val toNextMinute = (60_000L - (System.currentTimeMillis() % 60_000L)).coerceIn(1_000L, 60_000L)
            delay(toNextMinute)
        }
    }
    LaunchedEffect(dockPosture, activeWorkHold, standbyActive, ambientPrefs.idleSec, pages) {
        if (!dockPosture || activeWorkHold || standbyActive || ambientPrefs.idleSec <= 0 || pages.isHidden(SurfacePage.Standby)) {
            idleSeconds = 0
            return@LaunchedEffect
        }
        while (true) {
            delay(1_000)
            idleSeconds += 1
            if (idleSeconds >= ambientPrefs.idleSec) {
                enterStandby()
                break
            }
        }
    }
    DisposableEffect(standbyActive, view) {
        val activity = generateSequence(view.context) { (it as? android.content.ContextWrapper)?.baseContext }
            .filterIsInstance<android.app.Activity>()
            .firstOrNull()
        if (standbyActive) {
            activity?.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
        onDispose {
            if (standbyActive && !BuildConfig.SMART_DISPLAY) {
                activity?.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
    }
    var skin by remember{mutableStateOf(DisplaySkinStore.load(appContext))}
    val p=displayPalette(skin)
    val isLight=skin==DisplaySkin.Light||skin==DisplaySkin.Mist
    val baseColors=if(isLight) lightColorScheme() else darkColorScheme()
    val colors=if(eink)lightColorScheme(primary=Color.Black,background=Color.White,surface=Color.White,onBackground=Color.Black,onSurface=Color.Black,surfaceContainer=Color.White,surfaceContainerHigh=Color(0xFFF0F0F0),surfaceContainerHighest=Color(0xFFF0F0F0),secondaryContainer=Color(0xFFE0E0E0),onSecondaryContainer=Color.Black,onSurfaceVariant=Color.DarkGray,secondary=Color.DarkGray)else baseColors.copy(primary=p.accent,onPrimary=p.onAccent,background=p.bg,onBackground=p.ink,surface=p.card,onSurface=p.ink,surfaceVariant=p.track,onSurfaceVariant=p.meta,surfaceContainer=p.bg,surfaceContainerLow=p.card,surfaceContainerHigh=p.card,surfaceContainerHighest=p.track,secondaryContainer=p.buttonFill,onSecondaryContainer=p.buttonText,secondary=p.accent,outline=p.line,outlineVariant=p.line)
    fun updatePages(mutate:(PageOrderConfig<SurfacePage>)->Unit){
        val next=pages.copy();mutate(next);pages=next;savePageConfig(appContext,next)
        if (next.isHidden(SurfacePage.Standby)) standbyActive = false
        SurfacePage.byTab(tab)?.let{current->
            if(next.isHidden(current))tab=(next.visible().firstOrNull{it!=SurfacePage.Settings && it!=SurfacePage.Standby}?:SurfacePage.Usage).tabIndex
        }
    }
    SideEffect { generateSequence(view.context) { (it as? android.content.ContextWrapper)?.baseContext }.filterIsInstance<android.app.Activity>().firstOrNull()?.window?.let{window->WindowCompat.getInsetsController(window,window.decorView).apply{isAppearanceLightStatusBars=!standbyActive&&(eink||isLight);isAppearanceLightNavigationBars=!standbyActive&&(eink||isLight)}} }
    LaunchedEffect(eink){client.setManualRefresh(eink);if(eink)standbyActive=false}
    CompositionLocalProvider(LocalDisplayPalette provides p) {
    MaterialTheme(colorScheme=colors){
        var collapsedTitle by remember { mutableStateOf<String?>(null) }
        LaunchedEffect(tab, selected, pairing, focusExperience, standbyActive) { collapsedTitle = null }
        val railPages = pages.visible().filter { it != SurfacePage.Voice && it != SurfacePage.Sources }
        val bottomPages = railPages.filter { it != SurfacePage.Standby }
        fun navIcon(page: SurfacePage) = when (page) {
            SurfacePage.Usage -> Icons.Outlined.BarChart
            SurfacePage.Inbox -> Icons.Outlined.Checklist
            SurfacePage.Consumption -> Icons.Outlined.Insights
            SurfacePage.Personal -> Icons.Outlined.Folder
            SurfacePage.Standby -> Icons.Outlined.Schedule
            else -> Icons.Outlined.Settings
        }
        val standbyAuthorized = state.linkPhase != SurfaceLinkPhase.REVOKED &&
            state.linkPhase != SurfaceLinkPhase.UNPAIRED &&
            state.linkPhase != SurfaceLinkPhase.FAILED &&
            (state.connected || state.linkPhase == SurfaceLinkPhase.RECONNECTING)
        val standbyOffline = standbyAuthorized && (!state.connected || state.linkPhase == SurfaceLinkPhase.RECONNECTING)
        val hasActivityScope = standbyAuthorized && "activity:view" in state.scopes
        val hasQuotaScope = standbyAuthorized && "quota:view" in state.scopes
        val standbyUnread = if (hasActivityScope) state.items.count { DisplayAmbient.isActivityUnread(it) } else 0
        val standbyWaiting = if (hasActivityScope) DisplayAmbient.waitingActivityCount(state.items) else 0
        val standbyUsage = if (hasQuotaScope) {
            DisplayAmbient.saverRows(UsageBoard.cards(state.items.filter { it.kind == "usage" }), limit = 2)
        } else {
            emptyList()
        }
        val standbyTasks = if (hasActivityScope) {
            DisplayAmbient.lockTasks(state.items.filter { it.kind == "source" }, limit = 2)
        } else {
            emptyList()
        }
        if (standbyActive && !pairing) {
            DisplayLockScreen(
                clock = standbyClock,
                date = standbyDate,
                weekday = standbyWeekday,
                weather = standbyWeather,
                photos = standbyPhotos,
                photosOn = ambientPrefs.photos,
                skin = skin,
                usage = standbyUsage,
                tasks = standbyTasks,
                unread = standbyUnread,
                waitingCount = standbyWaiting,
                authorized = standbyAuthorized,
                offline = standbyOffline,
                onDismiss = { exitStandby() },
                onClock = { exitStandby() },
                onOpenUsage = { exitStandby(SurfacePage.Usage.tabIndex) },
                onOpenTasks = {
                    val inboxTarget = if (!pages.isHidden(SurfacePage.Inbox)) {
                        SurfacePage.Inbox.tabIndex
                    } else {
                        (pages.visible().firstOrNull { it != SurfacePage.Settings && it != SurfacePage.Standby } ?: SurfacePage.Usage).tabIndex
                    }
                    exitStandby(inboxTarget)
                },
                minimal = lockMinimal,
                onToggleMinimal = {
                    lockMinimal = !lockMinimal
                    LockModeStore.save(appContext, lockMinimal)
                },
                nightAmber = lockNightAmber,
                onToggleNightAmber = {
                    lockNightAmber = !lockNightAmber
                    LockModeStore.saveNightAmber(appContext, lockNightAmber)
                },
                hideBattery = !lockBattery.charging,
            )
        } else BoxWithConstraints(
            Modifier
                .fillMaxSize()
                .background(colors.background)
                .pointerInput(Unit) {
                    awaitPointerEventScope {
                        while (true) {
                            awaitFirstDown(requireUnconsumed = false)
                            idleSeconds = 0
                        }
                    }
                },
        ) {
            val wideShell = maxWidth >= 600.dp
            val darkChrome = !eink && !isLight
            Scaffold(
                containerColor = colors.background,
                floatingActionButton = {
                    if (wideShell && !focusExperience && !pairing && tab != 5) {
                        AnyviaVoiceButton(
                            onClick = { selectTab(5) },
                            floating = true,
                        )
                    }
                },
                bottomBar = {
                    if (!wideShell && !focusExperience && !pairing) Column {
                        if (tab != 5) {
                            AnyviaVoiceButton(
                                onClick = { selectTab(5) },
                                floating = false,
                                modifier = Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp),
                            )
                        }
                        NavigationBar {
                            bottomPages.forEach { page ->
                                NavigationBarItem(
                                    selected = tab == page.tabIndex,
                                    onClick = { selectTab(page.tabIndex) },
                                    icon = { Icon(navIcon(page), null) },
                                    label = { Text(page.title, maxLines = 1) },
                                    modifier = Modifier.testTag(if (page == SurfacePage.Settings) "settings" else "tab-${page.tabIndex}"),
                                )
                            }
                        }
                    }
                },
            ) { padding ->
                if (pairing) when {
                    state.pairingCompleted -> PairingSuccessPage(eink = eink, onDark = darkChrome, onDone = { finishPairing() }, modifier = Modifier.padding(padding))
                    state.pairingInProgress -> PairingWaitingPage(state, eink = eink, onDark = darkChrome, onCancel = { client.cancelPairing() }, onClose = { closePairing() }, modifier = Modifier.padding(padding))
                    else -> PairingPage(state, endpoint, { endpoint = it }, eink = eink, onDark = darkChrome, onBack = { closePairing() }, onConnect = { client.connect(endpoint) },
                        onScan = scanPairing, onRestore = { client.restore() }, onClearPairing = { endpoint = ""; onClearPairing() }, modifier = Modifier.padding(padding))
                }
                else Row(Modifier.padding(padding).fillMaxSize().background(colors.background)) {
                    if (wideShell && !focusExperience) {
                        NavigationRail(
                            containerColor = colors.surface.copy(alpha = 0.55f),
                            header = {
                                Column(
                                    modifier = Modifier.padding(top = 10.dp, bottom = 6.dp).testTag("rail-brand"),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(3.dp),
                                ) {
                                    AnyviaMark(size = 26.dp, onDark = darkChrome)
                                    Text(
                                        "Anyvia",
                                        style = MaterialTheme.typography.labelSmall,
                                        fontWeight = FontWeight.Bold,
                                        color = colors.onSurface,
                                        maxLines = 1,
                                    )
                                }
                            },
                            modifier = Modifier.fillMaxHeight().verticalScroll(rememberScrollState()),
                        ) {
                            Spacer(Modifier.height(6.dp))
                            railPages.forEach { page ->
                                NavigationRailItem(
                                    selected = tab == page.tabIndex,
                                    onClick = { selectTab(page.tabIndex) },
                                    icon = { Icon(navIcon(page), null) },
                                    label = { Text(page.title, maxLines = 1) },
                                    modifier = Modifier.testTag(if (page == SurfacePage.Settings) "settings" else "tab-${page.tabIndex}"),
                                )
                            }
                            Spacer(Modifier.height(12.dp))
                        }
                        VerticalDivider(color = colors.outlineVariant.copy(alpha = 0.55f))
                    }
                    Column(Modifier.weight(1f).fillMaxHeight().background(colors.background)) {
                        SurfaceTopBar(
                            collapsedTitle = collapsedTitle,
                            eink = eink,
                            showBrand = !wideShell || focusExperience,
                            onDark = darkChrome,
                            showStandby = !wideShell && !focusExperience && !eink && !pages.isHidden(SurfacePage.Standby),
                            onStandby = { enterStandby() },
                            showSettings = focusExperience && tab != 4,
                            onSettings = { selectTab(4) },
                        )
                        if (focusExperience) Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                            TextButton(onClick = { selectTab(-1) }) { Text("现在") }
                            Box {
                                TextButton(onClick = { focusMenu = true }) { Text("其他功能") }
                                DropdownMenu(expanded = focusMenu, onDismissRequest = { focusMenu = false }) {
                                    pages.visible().forEach { page -> DropdownMenuItem(text = { Text(page.title) }, onClick = { selectTab(page.tabIndex); focusMenu = false }) }
                                    DropdownMenuItem(text = { Text("返回原首页") }, onClick = { focusExperience = false; selectTab(0); focusMenu = false })
                                }
                            }
                        }
                        avatar?.let { Image(it.asImageBitmap(), "当前形象", Modifier.padding(start = 20.dp).size(64.dp)) }
                        val requiredScope = when (tab) { 0 -> "quota:view"; 1, 2 -> "activity:view"; 3 -> "consumption:view"; else -> null }
                        if (requiredScope != null && (!state.presentationReady || requiredScope !in state.scopes)) {
                            val gateTitle = SurfacePage.byTab(tab)?.title.orEmpty()
                            val gateScroll = rememberScrollState()
                            val thresholdPx = with(LocalDensity.current) { 36.dp.roundToPx() }
                            val gateCollapsed by remember(gateScroll, thresholdPx) { derivedStateOf { gateScroll.value > thresholdPx } }
                            LaunchedEffect(gateCollapsed, gateTitle) { collapsedTitle = if (gateCollapsed && gateTitle.isNotEmpty()) gateTitle else null }
                            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
                                Column(Modifier.widthIn(max = 720.dp).fillMaxSize().verticalScroll(gateScroll).padding(24.dp), verticalArrangement = Arrangement.spacedBy(24.dp)) {
                                    Text(gateTitle, style = MaterialTheme.typography.headlineLarge)
                                    if (!state.presentationReady) SurfaceConnectionCard(state) { openPairing(false) }
                                    else SurfaceStateCard("尚未授权查看$gateTitle", "请在电脑端网关管理页授予相应范围。", Icons.Outlined.Lock, actionTitle = "前往设置", action = { selectTab(4) })
                                }
                            }
                        } else when (tab) {
                            -1 -> PersonalSummaryScreen(client, state, draftEntry, focused = true, onTitleCollapsed = { collapsedTitle = it }, onActiveWorkChange = { draftWorkActive = it }) { openPairing(false) }
                            6 -> PersonalSummaryScreen(client, state, draftEntry, onTitleCollapsed = { collapsedTitle = it }, onActiveWorkChange = { draftWorkActive = it }) { openPairing(false) }
                            3 -> ConsumptionPane(client, state, true, display = false, onTitleCollapsed = { collapsedTitle = it })
                            5 -> CompanionVoicePane(client, onRequestMic, onTitleCollapsed = { collapsedTitle = it }, onActiveWorkChange = { voiceWorkActive = it })
                            4 -> SettingsScreen(
                                state = state,
                                skin = skin,
                                eink = eink,
                                pushEnabled = pushEnabled,
                                pages = pages,
                                avatarConfigurable = avatarConfigurable,
                                avatarDesired = avatarDesired,
                                onSkin = { nextSkin -> skin = nextSkin; DisplaySkinStore.save(appContext, nextSkin) },
                                onEink = { eink = it },
                                onOpenPairing = { openPairing(true) },
                                onDisconnectGateway = { endpoint = ""; onClearPairing() },
                                onEnablePush = onEnablePush,
                                onDisablePush = onDisablePush,
                                onToggleAvatar = {
                                    client.presentationCredentials()?.let { credentials ->
                                        speechScope.launch(Dispatchers.IO) { speaker.toggleAvatar(credentials) }
                                    }
                                },
                                onStopSpeech = { speaker.stop() },
                                onUpdatePages = { updatePages(it) },
                                onRefreshAndReturn = { client.refresh(); exitSettingsToContent() },
                                onEnableFocusHome = { focusExperience = true; tab = -1; previousTab = -1; selected = null },
                                onEnterStandby = { enterStandby() },
                                onSelectMock = { id -> client.mock(id); exitSettingsToContent() },
                                onTitleCollapsed = { collapsedTitle = it },
                            )
                            0 -> UsageScreen(state, eink, onTitleCollapsed = { collapsedTitle = it }) {
                                selectTab(if (!pages.isHidden(SurfacePage.Inbox)) SurfacePage.Inbox.tabIndex else (pages.visible().firstOrNull { it != SurfacePage.Settings && it != SurfacePage.Standby } ?: SurfacePage.Usage).tabIndex)
                            }
                            1 -> {
                                val sourcesAction: (() -> Unit)? = if (!pages.isHidden(SurfacePage.Sources)) ({ selectTab(2) }) else null
                                BoxWithConstraints(Modifier.fillMaxSize()) {
                                    val activities = state.items.filter { it.kind == "activity" }
                                    if (maxWidth >= 600.dp) {
                                        var listCollapsed by remember { mutableStateOf(false) }
                                        var detailCollapsedTitle by remember { mutableStateOf<String?>(null) }
                                        LaunchedEffect(listCollapsed, detailCollapsedTitle) {
                                            collapsedTitle = detailCollapsedTitle ?: if (listCollapsed) "事项" else null
                                        }
                                        Row(Modifier.fillMaxSize()) {
                                            ActivityList(activities, { selected = it }, Modifier.weight(0.42f).fillMaxHeight(), onOpenSources = sourcesAction, onTitleCollapsed = { listCollapsed = it != null })
                                            VerticalDivider(color = colors.outlineVariant.copy(alpha = 0.55f))
                                            DetailScreen(state, selected, client, Modifier.weight(0.58f).fillMaxHeight(), onTitleCollapsed = { detailCollapsedTitle = it })
                                        }
                                    } else if (selected != null) {
                                        Column(Modifier.fillMaxSize()) {
                                            TextButton(onClick = { selected = null }, modifier = Modifier.padding(horizontal = 12.dp)) { Text("返回事项") }
                                            DetailScreen(state, selected, client, Modifier.weight(1f).fillMaxWidth(), onTitleCollapsed = { collapsedTitle = it })
                                        }
                                    } else {
                                        ActivityList(activities, { selected = it }, Modifier.fillMaxSize(), onOpenSources = sourcesAction, onTitleCollapsed = { collapsedTitle = it })
                                    }
                                }
                            }
                            2 -> SourcesScreen(state, colors, onBack = { selectTab(1) }, onTitleCollapsed = { collapsedTitle = it })
                        }
                    }
                }
            }
        }
        scannedEndpoint?.let { address -> AlertDialog(onDismissRequest={scannedEndpoint=null},title={Text("连接此网关？")},
            text={Text("$address\n\n请确认这是你的网关。连接后还需在电脑上核对配对码并同意。")},
            confirmButton={TextButton(onClick={endpoint=address;scannedEndpoint=null;client.connect(address)}){Text("请求配对")}},
            dismissButton={TextButton(onClick={scannedEndpoint=null}){Text("取消")}}) }
        scanError?.let { message -> AlertDialog(onDismissRequest={scanError=null},title={Text("无法识别配对码")},text={Text(message)},confirmButton={TextButton(onClick={scanError=null}){Text("知道了")}}) }
        if (!standbyActive && state.attentionNotice && state.error == null) AlertDialog(onDismissRequest={client.clearAttentionNotice()},
            title={Text("有事项需要查看")}, text={Text("请打开未读事项查看详情。Agent 操作请回到原工具处理，关闭此提醒不会回答或批准。")},
            confirmButton={TextButton(onClick={client.clearAttentionNotice()}){Text("知道了")}})
        if (!standbyActive) state.error?.let{message->AlertDialog(onDismissRequest={client.clearError()},title={Text("请求未完成")},text={Text(message)},confirmButton={TextButton(onClick={client.clearError()}){Text("知道了")}})}
    }
    }
}
@Composable
internal fun AnyviaVoiceButton(
    onClick: () -> Unit,
    floating: Boolean = false,
    modifier: Modifier = Modifier,
) {
    val colors = MaterialTheme.colorScheme
    val fontScale = LocalDensity.current.fontScale
    BoxWithConstraints(modifier = modifier) {
        val iconOnly = maxWidth < (124f * fontScale).dp || (floating && fontScale >= 1.85f)
        if (floating) {
            if (iconOnly) {
                FloatingActionButton(
                    onClick = onClick,
                    containerColor = colors.primary,
                    contentColor = colors.onPrimary,
                    modifier = Modifier.defaultMinSize(minWidth = 52.dp, minHeight = 52.dp).testTag("voice-fab"),
                ) {
                    Icon(Icons.Outlined.Mic, contentDescription = "Anyvia")
                }
            } else {
                ExtendedFloatingActionButton(
                    onClick = onClick,
                    icon = { Icon(Icons.Outlined.Mic, contentDescription = null) },
                    text = {
                        Text(
                            "Anyvia",
                            style = MaterialTheme.typography.titleMedium,
                            maxLines = 1,
                            softWrap = false,
                        )
                    },
                    containerColor = colors.primary,
                    contentColor = colors.onPrimary,
                    modifier = Modifier.heightIn(min = 52.dp).testTag("voice-fab"),
                )
            }
        } else {
            Button(
                onClick = onClick,
                contentPadding = if (iconOnly) PaddingValues(horizontal = 0.dp, vertical = 8.dp) else ButtonDefaults.ContentPadding,
                modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp).testTag("voice-fab"),
            ) {
                Icon(Icons.Outlined.Mic, contentDescription = if (iconOnly) "Anyvia" else null)
                if (!iconOnly) {
                    Spacer(Modifier.width(8.dp))
                    Text(
                        "Anyvia",
                        style = MaterialTheme.typography.titleMedium,
                        maxLines = 1,
                        softWrap = false,
                    )
                }
            }
        }
    }
}

@Composable private fun SurfaceTopBar(
    collapsedTitle: String?,
    eink: Boolean,
    showBrand: Boolean = true,
    onDark: Boolean = false,
    showStandby: Boolean = false,
    onStandby: () -> Unit = {},
    showSettings: Boolean,
    onSettings: () -> Unit = {},
) {
    val colors = MaterialTheme.colorScheme
    Column(Modifier.fillMaxWidth().background(colors.background)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(horizontal = if (showBrand) 20.dp else 24.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                Modifier.weight(1f).padding(end = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (showBrand) {
                    AnyviaMark(size = 22.dp, onDark = onDark)
                    Spacer(Modifier.width(8.dp))
                    Text("Anyvia", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, color = colors.onSurface)
                }
                if (eink) {
                    if (!collapsedTitle.isNullOrBlank()) {
                        Text(
                            if (showBrand) " · $collapsedTitle" else collapsedTitle,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = if (showBrand) FontWeight.Medium else FontWeight.SemiBold,
                            color = colors.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.testTag("header-page-title"),
                        )
                    }
                } else {
                    AnimatedVisibility(
                        visible = !collapsedTitle.isNullOrBlank(),
                        enter = fadeIn() + slideInVertically { it / 3 },
                        exit = fadeOut() + slideOutVertically { it / 3 },
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (showBrand) {
                                Text(" · ", style = MaterialTheme.typography.titleMedium, color = colors.onSurfaceVariant)
                            }
                            Text(
                                collapsedTitle.orEmpty(),
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = if (showBrand) FontWeight.Medium else FontWeight.SemiBold,
                                color = colors.onSurface,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.testTag("header-page-title"),
                            )
                        }
                    }
                }
            }
            if (showStandby) {
                IconButton(onClick = onStandby, modifier = Modifier.testTag("tab-7")) {
                    Icon(Icons.Outlined.Schedule, contentDescription = "待机", tint = colors.onSurfaceVariant)
                }
            }
            if (showSettings) {
                IconButton(onClick = onSettings, modifier = Modifier.testTag("settings")) {
                    Icon(Icons.Outlined.Settings, contentDescription = "设置", tint = colors.onSurfaceVariant)
                }
            }
        }
        if (!collapsedTitle.isNullOrBlank()) {
            HorizontalDivider(color = colors.outlineVariant.copy(alpha = 0.6f))
        }
    }
}

@Composable private fun SettingsScreen(
    state: SurfaceState,
    skin: DisplaySkin,
    eink: Boolean,
    pushEnabled: Boolean,
    pages: PageOrderConfig<SurfacePage>,
    avatarConfigurable: Boolean,
    avatarDesired: Boolean,
    onSkin: (DisplaySkin) -> Unit,
    onEink: (Boolean) -> Unit,
    onOpenPairing: () -> Unit,
    onDisconnectGateway: () -> Unit,
    onEnablePush: () -> Unit,
    onDisablePush: () -> Unit,
    onToggleAvatar: () -> Unit,
    onStopSpeech: () -> Unit,
    onUpdatePages: ((PageOrderConfig<SurfacePage>) -> Unit) -> Unit,
    onRefreshAndReturn: () -> Unit,
    onEnableFocusHome: () -> Unit,
    onEnterStandby: () -> Unit = {},
    onSelectMock: (String) -> Unit,
    onTitleCollapsed: (String?) -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val scroll = rememberScrollState()
    var confirmDisconnect by remember { mutableStateOf(false) }
    val thresholdPx = with(LocalDensity.current) { 36.dp.roundToPx() }
    val collapsed by remember(scroll, thresholdPx) { derivedStateOf { scroll.value > thresholdPx } }
    LaunchedEffect(collapsed) { onTitleCollapsed(if (collapsed) "设置" else null) }
    DisposableEffect(Unit) { onDispose { onTitleCollapsed(null) } }
    val cardShape = RoundedCornerShape(20.dp)
    val dividerColor = colors.outlineVariant.copy(alpha = 0.45f)
    val hasBoundGateway = !state.mock && (state.connected || state.gatewayEndpoint.isNotEmpty())
    val mockItems = remember {
        listOf(
            "calm" to "平静用量",
            "running" to "任务运行",
            "attention" to "需要查看",
            "stale" to "过期采样",
            "unknown" to "未知用量",
            "unpaired" to "尚未配对",
            "verifying" to "验证授权",
            "pairing" to "等待配对",
            "offline" to "离线重连",
            "revoked" to "授权失效",
            "empty" to "空白数据",
            "no-permission" to "缺少权限",
            "long-content" to "长内容",
        )
    }

    @Composable
    fun PairingAndPushCard(modifier: Modifier = Modifier) {
        Card(modifier.fillMaxWidth(), shape = cardShape) {
            Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (hasBoundGateway) {
                        val endpointLabel = state.gatewayEndpoint.ifEmpty { "当前网关" }
                        val gatewayText = when {
                            state.connected -> "已连接至 $endpointLabel"
                            state.linkPhase == SurfaceLinkPhase.RECONNECTING -> "正在重连 $endpointLabel"
                            state.linkPhase == SurfaceLinkPhase.VERIFYING -> "正在核对 $endpointLabel"
                            else -> "已保存 $endpointLabel"
                        }
                        Row(
                            Modifier.weight(1f).padding(end = 8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Box(
                                Modifier
                                    .size(8.dp)
                                    .clip(CircleShape)
                                    .background(if (state.connected) Color(0xFF2E9B68) else colors.primary),
                            )
                            Text(
                                gatewayText,
                                style = MaterialTheme.typography.bodyLarge,
                                fontWeight = FontWeight.Medium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.testTag("gateway-connected-label"),
                            )
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                            TextButton(
                                onClick = onOpenPairing,
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                modifier = Modifier.testTag("settings-pairing"),
                            ) {
                                Text("切换", maxLines = 1)
                            }
                            TextButton(
                                onClick = { confirmDisconnect = true },
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                modifier = Modifier.testTag("settings-disconnect"),
                            ) {
                                Text("断开", color = colors.error, maxLines = 1)
                            }
                        }
                    } else {
                        Text(
                            if (state.mock) "演示模式" else "未连接网关",
                            style = MaterialTheme.typography.bodyLarge,
                            color = colors.onSurfaceVariant,
                            maxLines = 1,
                            modifier = Modifier.weight(1f).padding(end = 12.dp),
                        )
                        FilledTonalButton(
                            onClick = onOpenPairing,
                            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 6.dp),
                            modifier = Modifier.heightIn(min = 40.dp).testTag("settings-pairing"),
                        ) {
                            Text("连接网关", maxLines = 1)
                        }
                    }
                }
                HorizontalDivider(color = dividerColor)
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f).padding(end = 12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("系统提醒", style = MaterialTheme.typography.bodyLarge)
                        Text(
                            state.pushStatus,
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.testTag("push-status"),
                        )
                    }
                    Switch(
                        checked = pushEnabled,
                        onCheckedChange = { wantEnable -> if (wantEnable) onEnablePush() else onDisablePush() },
                        enabled = !state.mock && (state.connected || pushEnabled),
                        modifier = Modifier.testTag("push-switch"),
                    )
                }
            }
        }
    }

    @Composable
    fun AppearanceCard(modifier: Modifier = Modifier) {
        Card(modifier.fillMaxWidth(), shape = cardShape) {
            Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("外观", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(DisplaySkin.Light to "浅色", DisplaySkin.Dark to "深色").forEach { (option, shortTitle) ->
                            FilterChip(
                                selected = skin == option,
                                onClick = { onSkin(option) },
                                label = { Text(shortTitle, maxLines = 1) },
                                border = FilterChipDefaults.filterChipBorder(
                                    enabled = true,
                                    selected = skin == option,
                                    borderColor = colors.outlineVariant.copy(alpha = 0.5f),
                                ),
                                modifier = Modifier.testTag("skin-${option.id}"),
                            )
                        }
                    }
                }
                HorizontalDivider(color = dividerColor)
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("墨水屏手动刷新", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f).padding(end = 12.dp))
                    Switch(checked = eink, onCheckedChange = onEink, modifier = Modifier.testTag("eink"))
                }
                if (avatarConfigurable && state.connected && !state.mock) {
                    HorizontalDivider(color = dividerColor)
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("播报形象", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                        TextButton(onClick = onStopSpeech, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp)) { Text("停止朗读", maxLines = 1) }
                        Switch(checked = avatarDesired, onCheckedChange = { onToggleAvatar() })
                    }
                }
                HorizontalDivider(color = dividerColor)
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("专注首页", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                    TextButton(
                        onClick = onEnableFocusHome,
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                        modifier = Modifier.testTag("enable-focus-home"),
                    ) {
                        Text("打开", maxLines = 1)
                    }
                }
                if (!eink) {
                    HorizontalDivider(color = dividerColor)
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("待机画幅", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                        TextButton(
                            onClick = onEnterStandby,
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                            modifier = Modifier.testTag("enter-standby"),
                        ) {
                            Text("进入", maxLines = 1)
                        }
                    }
                }
            }
        }
    }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val twoColumns = maxWidth >= 680.dp
        val wideShell = maxWidth >= 600.dp
        val orderedPages = pages.effectiveOrder()
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
            Column(
                Modifier
                    .widthIn(max = 1080.dp)
                    .fillMaxSize()
                    .verticalScroll(scroll)
                    .padding(start = 24.dp, top = 16.dp, end = 24.dp, bottom = if (wideShell) 96.dp else 24.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("设置", style = MaterialTheme.typography.headlineLarge)
                    TextButton(onClick = onRefreshAndReturn, contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp)) {
                        Text("刷新并返回", maxLines = 1)
                    }
                }
                if (twoColumns) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.Top) {
                        PairingAndPushCard(Modifier.weight(1f))
                        AppearanceCard(Modifier.weight(1f))
                    }
                } else {
                    PairingAndPushCard(Modifier.fillMaxWidth())
                    AppearanceCard(Modifier.fillMaxWidth())
                }
                Card(Modifier.fillMaxWidth(), shape = cardShape) {
                    Column(Modifier.padding(horizontal = 20.dp, vertical = 14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("导航栏", style = MaterialTheme.typography.labelLarge, color = colors.onSurfaceVariant, modifier = Modifier.padding(bottom = 4.dp))
                        orderedPages.forEachIndexed { index, page ->
                            if (index > 0) {
                                HorizontalDivider(color = dividerColor)
                            }
                            Row(
                                Modifier.fillMaxWidth().padding(vertical = 2.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(page.title, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, maxLines = 1)
                                IconButton(
                                    onClick = { onUpdatePages { it.move(page, -1) } },
                                    enabled = index > 0,
                                    modifier = Modifier.size(36.dp).testTag("page-up-${page.id}"),
                                ) {
                                    Icon(Icons.Outlined.KeyboardArrowUp, contentDescription = "上移")
                                }
                                IconButton(
                                    onClick = { onUpdatePages { it.move(page, 1) } },
                                    enabled = index < orderedPages.size - 1,
                                    modifier = Modifier.size(36.dp).testTag("page-down-${page.id}"),
                                ) {
                                    Icon(Icons.Outlined.KeyboardArrowDown, contentDescription = "下移")
                                }
                                Spacer(Modifier.width(4.dp))
                                if (page.canHide) {
                                    Switch(checked = !pages.isHidden(page), onCheckedChange = { show -> onUpdatePages { it.setHidden(page, !show) } }, modifier = Modifier.testTag("page-toggle-${page.id}"))
                                } else {
                                    Text("常驻", style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant, modifier = Modifier.padding(horizontal = 8.dp))
                                }
                            }
                        }
                    }
                }
                if (BuildConfig.DEBUG || state.mock) {
                    Card(Modifier.fillMaxWidth(), shape = cardShape) {
                        Column(Modifier.padding(horizontal = 16.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text("调试场景", style = MaterialTheme.typography.labelLarge, color = colors.onSurfaceVariant, modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp))
                            val mockCols = if (twoColumns) 5 else 3
                            mockItems.chunked(mockCols).forEach { rowItems ->
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                    rowItems.forEach { (id, label) ->
                                        TextButton(
                                            onClick = { onSelectMock(id) },
                                            contentPadding = PaddingValues(horizontal = 6.dp, vertical = 4.dp),
                                            modifier = Modifier.weight(1f).testTag("mock-$id"),
                                        ) {
                                            Text(label, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                        }
                                    }
                                    repeat(mockCols - rowItems.size) {
                                        Spacer(Modifier.weight(1f))
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    if (confirmDisconnect) {
        AlertDialog(
            onDismissRequest = { confirmDisconnect = false },
            title = { Text("断开当前网关？") },
            text = { Text("断开后将清除本机配对凭据，再次连接需在网关重新批准。") },
            confirmButton = {
                TextButton(onClick = { confirmDisconnect = false; onDisconnectGateway() }) {
                    Text("断开", color = colors.error)
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmDisconnect = false }) { Text("取消") }
            },
        )
    }
}

@Composable private fun SourcesScreen(state: SurfaceState, colors: ColorScheme, onBack: () -> Unit, onTitleCollapsed: (String?) -> Unit) {
    val gridState = rememberLazyStaggeredGridState()
    val thresholdPx = with(LocalDensity.current) { 36.dp.roundToPx() }
    val collapsed by remember(gridState, thresholdPx) {
        derivedStateOf { gridState.firstVisibleItemIndex > 0 || gridState.firstVisibleItemScrollOffset > thresholdPx }
    }
    LaunchedEffect(collapsed) { onTitleCollapsed(if (collapsed) "来源" else null) }
    DisposableEffect(Unit) { onDispose { onTitleCollapsed(null) } }
    val sources = state.items.filter { it.kind == "source" }.sortedWith(compareBy<SyncItem> { sourceOrder(it) }.thenByDescending { it.value.optString("source_observed_at") })
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val columns = when {
            maxWidth >= 960.dp -> 3
            maxWidth >= 560.dp -> 2
            else -> 1
        }
        LazyVerticalStaggeredGrid(
            columns = StaggeredGridCells.Fixed(columns),
            state = gridState,
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 24.dp, top = 12.dp, end = 24.dp, bottom = if (columns >= 2) 88.dp else 24.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalItemSpacing = 16.dp,
        ) {
            item(key = "header", span = StaggeredGridItemSpan.FullLine) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("来源", style = MaterialTheme.typography.headlineLarge)
                    TextButton(onClick = onBack) { Text("返回事项") }
                }
            }
            if (sources.isEmpty()) {
                item(key = "empty", span = StaggeredGridItemSpan.FullLine) {
                    SurfaceStateCard("暂无已授权来源", "已连接的来源任务会显示在这里。", Icons.Outlined.AccountTree)
                }
            }
            items(sources, key = { it.key }) { item ->
                Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp)) {
                    Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(item.value.optString("title", "受限来源"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Medium)
                        Text(sourceLabel(item.value.optString("status")), color = colors.onSurfaceVariant)
                        Text(availabilityLabel(item.value.optString("availability", "合成观测")), style = MaterialTheme.typography.labelSmall, color = colors.onSurfaceVariant)
                    }
                }
            }
        }
    }
}

@Composable private fun PairingPage(state:SurfaceState,endpoint:String,onEndpoint:(String)->Unit,eink:Boolean=false,onDark:Boolean=false,onBack:()->Unit,onConnect:()->Unit,onScan:()->Unit,onRestore:()->Unit,onClearPairing:()->Unit,modifier:Modifier=Modifier){
    val focus=LocalFocusManager.current
    val keyboard=LocalSoftwareKeyboardController.current
    var confirmClear by remember { mutableStateOf(false) }
    val scroll = rememberScrollState()
    val thresholdPx = with(LocalDensity.current) { 52.dp.roundToPx() }
    val collapsed by remember(scroll, thresholdPx) { derivedStateOf { scroll.value > thresholdPx } }
    Column(modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).testTag("pairing-page")) {
        SurfaceTopBar(collapsedTitle = if (collapsed) "连接我的网关" else null, eink = eink, onDark = onDark, showSettings = false)
        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
            Column(Modifier.widthIn(max = 560.dp).fillMaxWidth().verticalScroll(scroll).padding(horizontal = 24.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
                TextButton(onClick=onBack,modifier=Modifier.testTag("pairing-back")){Text("返回")}
                Text("连接我的网关",style=MaterialTheme.typography.headlineLarge)
                Text("扫描电脑上显示的二维码，或输入网关地址。然后在电脑上核对配对码并同意。",color=MaterialTheme.colorScheme.onSurfaceVariant)
                Button(onClick=onScan,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp).testTag("scan-pairing")){Icon(Icons.Outlined.QrCodeScanner,null);Spacer(Modifier.width(8.dp));Text("扫描二维码")}
                OutlinedTextField(value=endpoint,onValueChange=onEndpoint,label={Text("HTTPS 网关地址")},singleLine=true,
                    keyboardOptions=KeyboardOptions(imeAction=ImeAction.Done),keyboardActions=KeyboardActions(onDone={focus.clearFocus();keyboard?.hide()}),
                    modifier=Modifier.fillMaxWidth().testTag("endpoint"))
                OutlinedButton(onClick=onConnect,enabled=endpoint.isNotBlank(),modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("pair")){Text("请求配对")}
                state.pairingCode?.let { Text(it,fontSize=32.sp,modifier=Modifier.testTag("pairing-code"));Text("请在电脑上核对相同的配对码并同意。") }
                Text(state.status,modifier=Modifier.testTag("connection-status"),color=MaterialTheme.colorScheme.onSurfaceVariant)
                Row(horizontalArrangement=Arrangement.spacedBy(8.dp)){TextButton(onClick=onRestore){Text("恢复配对")};TextButton(onClick={confirmClear=true}){Text("清除配对")}}
            }
        }
    }
    if(confirmClear)AlertDialog(onDismissRequest={confirmClear=false},title={Text("清除这台设备的配对？")},text={Text("本机保存的网关凭据将被清除；再次连接需要重新获得网关批准。")},confirmButton={TextButton(onClick={confirmClear=false;onClearPairing()}){Text("清除配对")}},dismissButton={TextButton(onClick={confirmClear=false}){Text("取消")}})
}
@Composable private fun PairingWaitingPage(state:SurfaceState,eink:Boolean=false,onDark:Boolean=false,onCancel:()->Unit,onClose:()->Unit,modifier:Modifier=Modifier){
    val code=state.pairingCode
    val heading = if(code==null) "正在连接网关" else "等待网关同意"
    val scroll = rememberScrollState()
    val thresholdPx = with(LocalDensity.current) { 52.dp.roundToPx() }
    val collapsed by remember(scroll, thresholdPx) { derivedStateOf { scroll.value > thresholdPx } }
    Column(modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).testTag("pairing-waiting")) {
        SurfaceTopBar(collapsedTitle = if (collapsed) heading else null, eink = eink, onDark = onDark, showSettings = false)
        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
            Column(Modifier.widthIn(max = 560.dp).fillMaxWidth().verticalScroll(scroll).padding(horizontal = 24.dp, vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
                TextButton(onClick=onClose,modifier=Modifier.testTag("pairing-close")){Text("关闭")}
                Text(heading,style=MaterialTheme.typography.headlineLarge)
                if(code==null) CircularProgressIndicator(modifier=Modifier.size(32.dp))
                else {
                    Text("请在电脑上核对相同的配对码，然后同意这台设备。",color=MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(code,fontSize=36.sp,modifier=Modifier.testTag("pairing-code"))
                }
                Text(state.status,modifier=Modifier.testTag("connection-status"),color=MaterialTheme.colorScheme.onSurfaceVariant)
                OutlinedButton(onClick=onCancel,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("pairing-cancel")){Text("取消配对")}
            }
        }
    }
}
@Composable private fun PairingSuccessPage(eink:Boolean=false,onDark:Boolean=false,onDone:()->Unit,modifier:Modifier=Modifier){
    val scroll = rememberScrollState()
    val thresholdPx = with(LocalDensity.current) { 52.dp.roundToPx() }
    val collapsed by remember(scroll, thresholdPx) { derivedStateOf { scroll.value > thresholdPx } }
    Column(modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).testTag("pairing-success")) {
        SurfaceTopBar(collapsedTitle = if (collapsed) "配对成功" else null, eink = eink, onDark = onDark, showSettings = false)
        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
            Column(Modifier.widthIn(max = 560.dp).fillMaxWidth().verticalScroll(scroll).padding(24.dp), verticalArrangement = Arrangement.spacedBy(18.dp)) {
                Icon(Icons.Outlined.CheckCircle,null,modifier=Modifier.size(48.dp),tint=MaterialTheme.colorScheme.primary)
                Text("配对成功",style=MaterialTheme.typography.headlineLarge)
                Text("这台设备已连接到你的网关。你可以在网关中管理设备的访问范围。",color=MaterialTheme.colorScheme.onSurfaceVariant)
                Button(onClick=onDone,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp).testTag("pairing-done")){Text("完成")}
            }
        }
    }
}
@Composable private fun UsageScreen(state:SurfaceState,eink:Boolean,onTitleCollapsed:(String?)->Unit={},attention:()->Unit){
    var clock by remember{mutableStateOf(LocalTime.now())}
    LaunchedEffect(eink){while(!eink){clock=LocalTime.now();delay(60000)}}
    val tickNow=remember(clock){java.time.Instant.now()}
    val gridState = rememberLazyGridState()
    val density = LocalDensity.current
    val thresholdPx = with(density) { 36.dp.roundToPx() }
    val fontScale = density.fontScale.coerceIn(0.9f, 1.45f)
    val cardHeight = (212f * fontScale).dp
    val collapsed by remember(gridState, thresholdPx) {
        derivedStateOf { gridState.firstVisibleItemIndex > 0 || gridState.firstVisibleItemScrollOffset > thresholdPx }
    }
    LaunchedEffect(collapsed) { onTitleCollapsed(if (collapsed) "用量" else null) }
    DisposableEffect(Unit) { onDispose { onTitleCollapsed(null) } }
    val usage=state.items.filter{it.kind=="usage"}
    val cards=UsageBoard.cards(usage)
    val running=state.items.count{it.kind=="source" && it.value.optString("status")=="running"}
    val hasUnread=state.items.any{it.kind=="activity" && it.value.isNull("read_at")}
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val columns = when {
            maxWidth >= 960.dp -> 3
            maxWidth >= 560.dp -> 2
            else -> 1
        }
        val fullLine: androidx.compose.foundation.lazy.grid.LazyGridItemSpanScope.() -> GridItemSpan = { GridItemSpan(maxLineSpan) }
        LazyVerticalGrid(
            columns = GridCells.Fixed(columns),
            state = gridState,
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 24.dp, top = 16.dp, end = 24.dp, bottom = if (columns >= 2) 88.dp else 24.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            item(key = "usage-heading", span = fullLine) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("用量", style = MaterialTheme.typography.headlineLarge)
                        if (running > 0) {
                            Text(
                                "$running 个任务运行中",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                    if (eink) {
                        Text("页面时间 · 手动刷新", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (hasUnread) {
                        OutlinedButton(onClick = attention, modifier = Modifier.fillMaxWidth().testTag("attention-banner")) { Text("有事项待查看") }
                    }
                }
            }
            if (cards.isEmpty()) {
                item(key = "usage-empty", span = fullLine) {
                    SurfaceStateCard("还没有用量采样", "产生有效采样后会自动显示在这里。", Icons.Outlined.BarChart, modifier = Modifier.testTag("empty-usage"))
                }
            } else {
                items(cards, key = { "${it.id}:${it.account}:${it.name}" }) { card ->
                    Card(Modifier.fillMaxWidth().height(cardHeight), shape = RoundedCornerShape(20.dp)) {
                        Column(Modifier.fillMaxSize().padding(horizontal = 20.dp, vertical = 18.dp)) {
                            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                AgentMark(card.id, card.name, 24.dp)
                                Text(card.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                if (card.account.isNotEmpty()) Text(card.account, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            Spacer(Modifier.height(14.dp))
                            Column(
                                Modifier.weight(1f).fillMaxWidth(),
                                verticalArrangement = if (card.rows.size >= 2) Arrangement.SpaceBetween else Arrangement.Top,
                            ) {
                                card.rows.forEachIndexed { index, (rowLabel, item) ->
                                    if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.45f))
                                    UsageWindowSlot(rowLabel = rowLabel, item = item, eink = eink, tickNow = tickNow)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
@Composable private fun UsageWindowSlot(rowLabel: String, item: SyncItem, eink: Boolean, tickNow: java.time.Instant) {
    val stale = UsageText.stale(item, tickNow)
    val countdown = if (eink) "" else UsageText.resetCountdown(item, tickNow)
    val value = item.value.optDouble("value", Double.NaN)
    val hasPercent = item.value.optString("metric", "used_percent") == "used_percent" && value.isFinite() && value >= 0
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            Text(
                rowLabel,
                style = MaterialTheme.typography.bodyLarge,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(end = 12.dp),
            )
            Text(
                UsageText.label(item),
                style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum"),
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                modifier = Modifier.testTag("usage-value"),
            )
        }
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                countdown.ifEmpty { " " },
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(end = 8.dp),
            )
            if (stale) {
                Text(
                    "旧采样 · 非实时",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.error,
                    maxLines = 1,
                )
            }
        }
        if (hasPercent) {
            LinearProgressIndicator(
                progress = { value.coerceIn(0.0, 100.0).toFloat() / 100f },
                modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(999.dp)),
            )
        } else {
            Box(
                Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(999.dp))
                    .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f)),
            )
        }
    }
}
@Composable private fun ActivityList(items:List<SyncItem>,select:(String)->Unit,modifier:Modifier,onOpenSources:(()->Unit)?=null,onTitleCollapsed:(String?)->Unit={}){
    val listState = rememberLazyListState()
    val thresholdPx = with(LocalDensity.current) { 36.dp.roundToPx() }
    val collapsed by remember(listState, thresholdPx) {
        derivedStateOf { listState.firstVisibleItemIndex > 0 || listState.firstVisibleItemScrollOffset > thresholdPx }
    }
    LaunchedEffect(collapsed) { onTitleCollapsed(if (collapsed) "事项" else null) }
    DisposableEffect(Unit) { onDispose { onTitleCollapsed(null) } }
    LazyColumn(modifier = modifier, state = listState, contentPadding = PaddingValues(start = 24.dp, top = 16.dp, end = 24.dp, bottom = 88.dp), verticalArrangement = Arrangement.spacedBy(12.dp)){
        item(key = "inbox-heading"){
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("事项",style=MaterialTheme.typography.headlineLarge)
                    if (onOpenSources != null) {
                        TextButton(onClick = onOpenSources, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp), modifier = Modifier.testTag("tab-2")) {
                            Icon(Icons.Outlined.AccountTree, null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("来源任务", maxLines = 1)
                        }
                    }
                }
                if (items.isNotEmpty()) {
                    Text("${items.size} 项授权事项", style = MaterialTheme.typography.bodySmall, color=MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        if(items.isEmpty())item(key = "inbox-empty"){SurfaceStateCard("暂时没有待查看事项","有新事项时会同步到这里。",Icons.Outlined.Inbox)}
        items(items,key={it.key}){item->
            Card(onClick={select(item.id)},shape = RoundedCornerShape(18.dp),modifier=Modifier.fillMaxWidth().testTag("activity-${item.id}")){
                Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 16.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically){
                    Text(item.value.optString("title","有事项待查看"), style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f).padding(end = 12.dp))
                    Text(if(item.value.isNull("read_at"))"待查看"else "已读",style=MaterialTheme.typography.labelSmall, color = if(item.value.isNull("read_at")) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
    }
}
@Composable private fun DetailScreen(state:SurfaceState,id:String?,client:SurfaceClient,modifier:Modifier,onTitleCollapsed:(String?)->Unit={}){
    val item=state.items.firstOrNull{it.kind=="activity" && it.id==id}
    val scroll = rememberScrollState()
    val thresholdPx = with(LocalDensity.current) { 36.dp.roundToPx() }
    val heading = item?.value?.optString("title", "有事项待查看")
    val collapsed by remember(scroll, thresholdPx) { derivedStateOf { scroll.value > thresholdPx } }
    LaunchedEffect(collapsed, heading) { onTitleCollapsed(if (collapsed && !heading.isNullOrBlank()) heading else null) }
    DisposableEffect(Unit) { onDispose { onTitleCollapsed(null) } }
    Column(modifier.verticalScroll(scroll).padding(start = 24.dp, top = 16.dp, end = 24.dp, bottom = 88.dp),verticalArrangement=Arrangement.spacedBy(20.dp)){
        if(item==null){Text(if(id==null)"选择一个事项"else "内容已移除",style=MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)}else{
            Text(item.value.optString("title","有事项待查看"),style=MaterialTheme.typography.headlineLarge)
            Text(item.value.optString("body","请在受信设备查看"), style = MaterialTheme.typography.bodyLarge)
            if(!client.readonly && "activity:read" in state.scopes) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Button(onClick={client.markRead(item.id)},enabled=item.value.isNull("read_at"),modifier=Modifier.testTag("mark-read")){Text(if(item.value.isNull("read_at"))"标为已读"else "已读")}
                    TextButton(onClick={client.dismiss(item.id)},enabled=item.value.optString("status")!="dismissed",modifier=Modifier.testTag("dismiss")){Text(if(item.value.optString("status")=="dismissed")"已忽略"else "忽略")}
                }
            }
        }
    }
}
internal fun usageWindowTitle(item:SyncItem):String{
    val raw=item.value.optString("window","窗口未知")
    return if(item.value.optString("title").isNotBlank()||raw in setOf("primary","secondary","tertiary")||raw.startsWith("extra:")||raw.startsWith("token:")||raw.startsWith("money:")) UsageText.windowName(item) else raw
}
internal fun sourceOrder(item:SyncItem)=when{
    item.value.optString("status")=="needs_attention"->0
    item.value.optString("status")=="running"->1
    item.value.optString("status")=="failed"->2
    item.value.optString("availability","healthy")!="healthy"->3
    item.value.optString("status")=="idle"->4
    else->5
}
internal fun sourceLabel(s:String)=mapOf("running" to "运行中","needs_attention" to "需要查看","idle" to "空闲","completed" to "已完成","failed" to "来源任务失败")[s]?:"未知"
internal fun availabilityLabel(s:String)=mapOf("healthy" to "连接正常","stale" to "观测已过期","unreachable" to "来源不可达","authentication_failed" to "认证失败","unconfigured" to "尚未配置","partial_failure" to "部分异常")[s]?:s

@Composable private fun PersonalSummaryScreen(client:SurfaceClient,state:SurfaceState,draftEntry:String?=null,focused:Boolean=false,onTitleCollapsed:(String?)->Unit={},onActiveWorkChange:(Boolean)->Unit={},settings:()->Unit){
    var now by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(client,state.connected,state.mock,draftEntry){
        if(state.connected&&!state.mock)while(true){client.refreshPersonalSummaries();delay(8000)}
    }
    LaunchedEffect(Unit){while(true){now=System.currentTimeMillis();delay(500)}}
    DisposableEffect(client){onDispose{onActiveWorkChange(false);client.clearPersonalSummaries()}}
    val heading = if (focused) "接着，说。" else "我的"
    val listState = rememberLazyListState()
    val thresholdPx = with(LocalDensity.current) { 36.dp.roundToPx() }
    val collapsed by remember(listState, thresholdPx) {
        derivedStateOf { listState.firstVisibleItemIndex > 0 || listState.firstVisibleItemScrollOffset > thresholdPx }
    }
    LaunchedEffect(collapsed, heading) { onTitleCollapsed(if (collapsed) heading else null) }
    DisposableEffect(Unit) { onDispose { onTitleCollapsed(null) } }
    val activeSummaries = state.personalSummaries.filter { it.expiresAt > now }
    val casePairs = activeSummaries.flatMap { summary -> summary.cases.map { summary.grantId to it } }
    BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        val wide = maxWidth >= 680.dp
        LazyColumn(
            Modifier.widthIn(max = 1160.dp).fillMaxSize(),
            state = listState,
            contentPadding = PaddingValues(start = 24.dp, top = 16.dp, end = 24.dp, bottom = if (wide) 88.dp else 24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            item(key = "personal-heading") { Text(heading, style = MaterialTheme.typography.headlineLarge) }
            if (!state.presentationReady) item(key = "personal-conn") { SurfaceConnectionCard(state, settings) }
            if (!client.readonly && !state.mock) {
                if (wide && !focused) {
                    item(key = "personal-panes-row") {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.Top) {
                            Box(Modifier.weight(1f)) { PersonalInputPane(client, draftEntry, initiallyExpanded = false, onActiveWorkChange = onActiveWorkChange) }
                            Box(Modifier.weight(1f)) { PersonalArtifactsPane(client) }
                        }
                    }
                } else {
                    item(key = "personal-input") { PersonalInputPane(client, draftEntry, initiallyExpanded = focused, onActiveWorkChange = onActiveWorkChange) }
                    item(key = "personal-artifacts") { PersonalArtifactsPane(client) }
                }
            }
            if (state.presentationReady && casePairs.isEmpty()) item(key = "personal-empty") { SurfaceStateCard("还没有共享事项", "共享给此设备的事项会显示在这里。", Icons.Outlined.FolderShared) }
            else if (state.presentationReady) item(key = "personal-summary-head") { Text("共享事项", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold) }
            if (wide && casePairs.size >= 2) {
                items(casePairs.chunked(2), key = { chunk -> chunk.joinToString("|") { it.first + it.second.caseId } }) { row ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        row.forEach { (_, entry) ->
                            Card(Modifier.weight(1f), shape = RoundedCornerShape(18.dp)) { Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { Text(entry.label, style = MaterialTheme.typography.titleMedium); Text("${entry.state} · 版本 ${entry.revision}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) } }
                        }
                        if (row.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            } else {
                items(casePairs, key = { it.first + it.second.caseId }) { (_, entry) ->
                    Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp)) { Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) { Text(entry.label, style = MaterialTheme.typography.titleMedium); Text("${entry.state} · 版本 ${entry.revision}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) } }
                }
            }
        }
    }
}

@Composable private fun PersonalInputPane(client:SurfaceClient,draftEntry:String?=null,initiallyExpanded:Boolean=false,onActiveWorkChange:(Boolean)->Unit={}){
    val controller=client.personalInput
    val input by controller.state.collectAsStateWithLifecycle()
    val context=LocalContext.current
    val lifecycle=LocalLifecycleOwner.current.lifecycle
    var selected by remember {mutableStateOf("")}
    var consent by remember {mutableStateOf(false)}
    var expanded by remember {mutableStateOf(initiallyExpanded)}
    LaunchedEffect(initiallyExpanded){if(initiallyExpanded)controller.open()}
    LaunchedEffect(draftEntry){if(draftEntry!=null&&!draftEntry.startsWith("summary:")){expanded=true;controller.open();consent=false;selected=""}}
    val unlock=rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()){controller.open();consent=false;selected=""}
    var speechText by remember{mutableStateOf("")}
    var speechStatus by remember{mutableStateOf("")}
    var speechRunning by remember{mutableStateOf(false)}
    var speechDraft by remember{mutableStateOf(input.id)}
    var speechOriginal by remember{mutableStateOf("")}
    val speech=remember(context){PersonalOnDeviceSpeech(context){text,status,running->speechText=text;speechStatus=status;speechRunning=running}}
    var cameraOpen by remember{mutableStateOf(false)}
    var cameraDraft by remember{mutableStateOf(input.id)}
    var cameraStatus by remember{mutableStateOf("")}
    val cameraPermission=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){granted->if(granted&&expanded&&lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)&&input.id==cameraDraft&&!input.busy&&!input.hasRequest&&input.media==null){cameraOpen=true}else cameraStatus="相机权限未允许或原草稿已变化；未拍摄，可选择已有图片"}
    if(cameraOpen)PersonalCameraPane(onPhoto={bytes->cameraOpen=false;if(input.id==cameraDraft&&lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)){controller.importImageBytes(bytes);consent=false}else bytes.fill(0)},onDismiss={cameraOpen=false})
    var mediaContext by remember {mutableStateOf("")}
    var mediaPolicy by remember {mutableStateOf("")}
    var revisedImageText by remember {mutableStateOf("")}
    val draftBusy = expanded && (speechRunning || speechText.isNotEmpty() || cameraOpen || input.busy || input.hasRequest || input.mediaHasOperation || input.text.isNotBlank() || revisedImageText.isNotBlank() || selected.isNotEmpty())
    LaunchedEffect(draftBusy) { onActiveWorkChange(draftBusy) }
    DisposableEffect(Unit) { onDispose { onActiveWorkChange(false) } }
    val imagePicker=rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()){uri->if(uri!=null){controller.importImage(uri);consent=false;mediaContext="";mediaPolicy=""}}
    LaunchedEffect(input.id,selected){mediaContext="";mediaPolicy="";consent=false}
    val microphone=rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()){granted->
        if(granted&&expanded&&lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)&&input.id==speechDraft&&input.text==speechOriginal&&!input.busy&&!input.hasRequest)speech.start()
        else {speech.cancel();speechStatus=if(granted)"原草稿或前台状态已变化，请重新点击" else "麦克风权限被拒绝；可以继续打字，未上传语音"}
    }
    DisposableEffect(speech){onDispose{speech.cancel()}}
    LaunchedEffect(input.id){speech.cancel();speechText=""}

    DisposableEffect(controller,lifecycle){
        val observer=LifecycleEventObserver{_,event->
            if(event==Lifecycle.Event.ON_STOP){speech.cancel();controller.clear();consent=false;selected=""}
            if(event==Lifecycle.Event.ON_RESUME&&expanded)controller.open()
        }
        lifecycle.addObserver(observer)
        onDispose{lifecycle.removeObserver(observer);controller.clear()}
    }
    Card(Modifier.fillMaxWidth().testTag("personal-device-input"), shape = RoundedCornerShape(20.dp)){
        Column(Modifier.padding(horizontal = 20.dp, vertical = 16.dp),verticalArrangement=Arrangement.spacedBy(10.dp)){
            Row(
                Modifier.fillMaxWidth().clickable {
                    expanded=!expanded
                    if(expanded)controller.open() else {speech.cancel();controller.clear()}
                    consent=false;selected=""
                },
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("本机草稿", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Icon(if(expanded) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if(expanded){
                if(input.status.isNotEmpty()) Text(input.status,style=MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                OutlinedButton(onClick={val guard=context.getSystemService(KeyguardManager::class.java);guard.createConfirmDeviceCredentialIntent("解锁本机草稿","解锁以读取本机加密草稿")?.let{unlock.launch(it)}}){Text("解锁草稿")}
                OutlinedTextField(value=input.text,onValueChange={controller.edit(it);consent=false},label={Text("草稿内容")},enabled=!input.busy&&!input.hasRequest&&input.media==null&&!speechRunning,modifier=Modifier.fillMaxWidth(),minLines=3,maxLines=6)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    FilledTonalButton(modifier=Modifier.heightIn(min=if(initiallyExpanded)52.dp else 40.dp).testTag("personal-voice-start"),enabled=!input.busy&&!input.hasRequest&&!speechRunning,onClick={
                        speechDraft=input.id;speechOriginal=input.text;consent=false;speechText=""
                        if(!speech.available())speechStatus="此系统没有本机识别能力"
                        else if(context.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)==android.content.pm.PackageManager.PERMISSION_GRANTED)speech.start()
                        else microphone.launch(android.Manifest.permission.RECORD_AUDIO)
                    }){Text("语音输入")}
                    TextButton(enabled=!input.busy&&!input.hasRequest&&input.media==null,onClick={cameraDraft=input.id;consent=false;if(context.checkSelfPermission(android.Manifest.permission.CAMERA)==android.content.pm.PackageManager.PERMISSION_GRANTED)cameraOpen=true else cameraPermission.launch(android.Manifest.permission.CAMERA)}){Text("拍照")}
                    TextButton(enabled=!input.busy&&!input.hasRequest&&input.media==null,onClick={imagePicker.launch(androidx.activity.result.PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))}){Text("选图")}
                }
                if(speechRunning)Row{TextButton(onClick={speech.finish()}){Text("完成录音")};TextButton(onClick={speech.cancel()}){Text("取消")}}
                if(speechStatus.isNotEmpty())Text(speechStatus,style=MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if(speechText.isNotEmpty()){
                    Text(speechText)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        TextButton(enabled=!speechRunning&&!input.busy&&!input.hasRequest,onClick={
                            val merged=if(speechOriginal.isBlank())speechText else speechOriginal+"\n"+speechText
                            if(input.id!=speechDraft||input.text!=speechOriginal)speechStatus="原草稿已变化；保留转写供核对，不覆盖"
                            else if(merged.toByteArray(Charsets.UTF_8).size>16384)speechStatus="合并文字超过16KiB；未覆盖草稿"
                            else {if(input.media!=null)controller.continueImageDraft(merged) else controller.edit(merged);consent=false;speechText="";speechStatus="已保存到本机草稿"}
                        }){Text(if(input.media==null)"插入草稿" else "另存新草稿")}
                        TextButton(onClick={speech.cancel()}){Text("丢弃")}
                    }
                }
                if(cameraStatus.isNotEmpty())Text(cameraStatus, style=MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if(input.mediaStatus.isNotEmpty())Text(input.mediaStatus,style=MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                input.mediaPreview?.let{bytes->
                    var preview by remember(bytes){mutableStateOf<Bitmap?>(null)}
                    LaunchedEffect(bytes){preview=withContext(Dispatchers.Default){android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.size,android.graphics.BitmapFactory.Options().apply{inSampleSize=4})}}
                    DisposableEffect(bytes){onDispose{preview?.recycle();preview=null}}
                    preview?.let{Image(it.asImageBitmap(),contentDescription="去除原EXIF后的实际上传图片预览",modifier=Modifier.fillMaxWidth().heightIn(max=240.dp))}
                }
                input.media?.let{media->
                    OutlinedTextField(value=revisedImageText,onValueChange={if(it.toByteArray().size<=16384)revisedImageText=it},label={Text("图片补充说明")},modifier=Modifier.fillMaxWidth())
                    TextButton(enabled=!input.busy&&!input.hasRequest&&revisedImageText.isNotBlank(),onClick={controller.continueImageDraft(revisedImageText);revisedImageText="";consent=false;selected=""}){Text("另存新图文稿")}
                    Text("${media.mimeType} · ${media.byteLength} 字节 · SHA256 ${media.sha256.take(12)}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    TextButton(enabled=!input.busy&&selected.isNotEmpty()&&!input.mediaHasOperation,onClick={controller.loadMediaPolicies(selected);consent=false;mediaPolicy=""}){Text("读取图片上传范围")}
                    input.mediaPolicies.forEach{policy->Row(verticalAlignment=Alignment.CenterVertically){RadioButton(selected=mediaPolicy==policy.id,onClick={mediaPolicy=policy.id;consent=false});Text("上传范围 ${policy.id.take(8)}")}}
                    Button(enabled=!input.busy&&!input.mediaHasOperation&&mediaPolicy.isNotEmpty(),onClick={controller.uploadMedia(selected,mediaPolicy);consent=false}){Text("上传本图")}
                    if(input.mediaHasOperation)TextButton(enabled=!input.busy,onClick={controller.reconcileMedia();consent=false;mediaContext=""}){Text("核对图片上传")}
                    if(input.mediaSession?.state=="ready"){
                        TextButton(enabled=!input.busy&&selected.isNotEmpty(),onClick={controller.loadMediaContexts(selected);consent=false;mediaContext=""}){Text("读取图片上下文")}
                        input.mediaContexts.forEach{id->Row(verticalAlignment=Alignment.CenterVertically){RadioButton(selected=mediaContext==id,onClick={mediaContext=id;consent=false});Text("图片上下文 ${id.take(12)}")}}
                    }
                }
                var historyOpen by remember{mutableStateOf(false)}
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick={controller.newDraft();consent=false;selected=""},enabled=!input.busy){Text("新建草稿")}
                    Box{TextButton(onClick={historyOpen=true},enabled=!input.busy){Text("恢复旧稿")};DropdownMenu(expanded=historyOpen,onDismissRequest={historyOpen=false}){input.history.forEach{id->DropdownMenuItem(text={Text(id.toString().take(8))},onClick={controller.select(id);historyOpen=false;consent=false;selected=""})}}}
                    TextButton(onClick={controller.refreshPermissions();consent=false;selected=""},enabled=!input.busy){Text("选择发送目标")}
                }
                input.permissions.forEach{permission->Row(verticalAlignment=Alignment.CenterVertically){RadioButton(selected=selected==permission.id,onClick={selected=permission.id;consent=false});Text(permission.label)}}
                input.permissions.firstOrNull{it.id==selected}?.let{permission->
                    val body=permission.fields();val target=body.getJSONObject("target")
                    Text("${target.getString("provider")} · 事项 ${body.getJSONObject("caseScope").getString("caseId")}",style=MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    val model=body.getJSONObject("target").optJSONObject("modelTarget")
                    if(model!=null)Text("${model.getString("modelId")} · 单次上限 $${body.getJSONObject("perSubmission").getLong("maxCostMicros")/1000000.0} · 最多 ${body.getInt("maxSubmissions")} 次",style=MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    else Text("最多 ${body.getInt("maxSubmissions")} 次请求",style=MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Row(verticalAlignment=Alignment.CenterVertically){Checkbox(checked=consent,onCheckedChange={consent=it});Text("确认目标与费用范围")}
                }
                if (selected.isNotEmpty() || input.hasRequest) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Button(onClick={controller.send(selected,mediaContext.takeIf{it.isNotEmpty()});consent=false},enabled=consent&&selected.isNotEmpty()&&input.text.isNotBlank()&&!input.busy&&!input.hasRequest&&(input.media==null||(mediaContext in input.mediaContexts&&input.mediaPermissionId==selected&&input.mediaSession?.state=="ready"))){Text("发送请求")}
                        if(input.hasRequest)TextButton(onClick={controller.reconcile()},enabled=!input.busy){Text("核对请求状态")}
                    }
                }
            }
        }
    }
}
