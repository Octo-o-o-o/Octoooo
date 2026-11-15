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
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.draw.clip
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
    private var micCallback:((Boolean)->Unit)?=null
    private val notificationPermission=registerForActivityResult(ActivityResultContracts.RequestPermission()){allowed->if(permissionIntent==pushIntent){if(allowed)enableFirebase(pushIntent)else client.pushStatus("系统通知权限未允许")}}
    private val micPermission=registerForActivityResult(ActivityResultContracts.RequestPermission()){allowed->micCallback?.invoke(allowed);micCallback=null}
    private val storagePermission=registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()){}
    private fun requestDisplayStorage(){
        if(Build.VERSION.SDK_INT>=33)storagePermission.launch(arrayOf(Manifest.permission.READ_MEDIA_IMAGES,Manifest.permission.READ_MEDIA_AUDIO))
        else storagePermission.launch(arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE,Manifest.permission.WRITE_EXTERNAL_STORAGE))
    }
    private fun enableFirebase(expected:Int=pushIntent){
        if(expected!=pushIntent)return
        PushPlatform.enable(this,client){expected==pushIntent}
    }
    private fun enablePush(){
        pushIntent++;val expected=pushIntent
        if(!PushPlatform.configured){client.pushStatus("此制品尚未配置 FCM 项目");return}
        lifecycleScope.launch{if(client.pushAvailable("fcm") && expected==pushIntent){
            if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){permissionIntent=expected;notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)}else enableFirebase(expected)
        }}
    }
    private fun disablePush(clearPairing:Boolean=false){
        pushIntent++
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
    override fun onStart(){super.onStart();if(::client.isInitialized && !client.state.value.mock && !client.state.value.connected)client.restoreIfPaired()}
    override fun onStop(){sharedInput=null;if(::client.isInitialized && !isChangingConfigurations && !BuildConfig.SMART_DISPLAY)client.stop();super.onStop()}

    override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState);enableEdgeToEdge()
        val display=BuildConfig.SMART_DISPLAY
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
        if(!display && getSharedPreferences("octoooo-push",MODE_PRIVATE).getBoolean("enabled",false) && PushPlatform.configured)enableFirebase()
        if(display)requestDisplayStorage()
        setContent{
            sharedInput?.let{text->AlertDialog(onDismissRequest={sharedInput=null},title={Text("保存外部共享文字为本机草稿")},text={Text("仅保存到本机加密草稿，不会发送、创建事项或授予资料权限。解锁本机后可在共享摘要页核对。\n"+text.take(500))},confirmButton={TextButton(onClick={client.personalInput.importSharedText(text);sharedInput=null}){Text("仅保存草稿")}},dismissButton={TextButton(onClick={sharedInput=null}){Text("取消")}})}
            if(display) DisplayApp(model.client,onClearPairing={disablePush(true)},onRequestMic={callback->
                if(checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED)callback(true)
                else{micCallback=callback;micPermission.launch(Manifest.permission.RECORD_AUDIO)}
            })
            else SurfaceApp(model.client,draftEntry=personalEntry,onEnablePush={enablePush()},onDisablePush={disablePush()},onClearPairing={disablePush(true)},onRequestMic={callback->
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
@Composable fun SurfaceApp(client:SurfaceClient,draftEntry:String?=null,onEnablePush:()->Unit={},onDisablePush:()->Unit={},onClearPairing:()->Unit={},onRequestMic:(((Boolean)->Unit)->Unit)={}){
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
    LaunchedEffect(focusExperience) { speaker.stop() }
    var selected by rememberSaveable{mutableStateOf<String?>(null)}
    var settings by rememberSaveable{mutableStateOf(false)}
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
    fun openPairing(fromSettings: Boolean) { pairingFromSettings=fromSettings; settings=false; pairing=true }
    fun closePairing() {
        if(state.pairingInProgress)client.cancelPairing()
        pairing=false; settings=pairingFromSettings; pairingFromSettings=false
    }
    fun finishPairing() { client.acknowledgePairing();pairing=false;settings=false;pairingFromSettings=false;tab=0;selected=null }
    BackHandler(enabled=pairing) { if(state.pairingCompleted)finishPairing() else closePairing() }
    LaunchedEffect(draftEntry){if(draftEntry!=null){tab=6;settings=false;selected=null}}
    var endpoint by rememberSaveable{mutableStateOf("")}
    var eink by rememberSaveable{mutableStateOf(false)}
    val view=LocalView.current
    val appContext=remember{view.context.applicationContext}
    var skin by remember{mutableStateOf(DisplaySkinStore.load(appContext))}
    val p=displayPalette(skin)
    val isLight=skin==DisplaySkin.Light||skin==DisplaySkin.Mist
    val baseColors=if(isLight) lightColorScheme() else darkColorScheme()
    val colors=if(eink)lightColorScheme(primary=Color.Black,background=Color.White,surface=Color.White,onBackground=Color.Black,onSurface=Color.Black,surfaceContainer=Color.White,surfaceContainerHigh=Color(0xFFF0F0F0),surfaceContainerHighest=Color(0xFFF0F0F0),secondaryContainer=Color(0xFFE0E0E0),onSecondaryContainer=Color.Black,onSurfaceVariant=Color.DarkGray,secondary=Color.DarkGray)else baseColors.copy(primary=p.accent,onPrimary=p.onAccent,background=p.bg,onBackground=p.ink,surface=p.card,onSurface=p.ink,surfaceVariant=p.track,onSurfaceVariant=p.meta,surfaceContainer=p.bg,surfaceContainerLow=p.card,surfaceContainerHigh=p.card,surfaceContainerHighest=p.track,secondaryContainer=p.buttonFill,onSecondaryContainer=p.buttonText,secondary=p.accent,outline=p.line,outlineVariant=p.line)
    var pages by remember{mutableStateOf(loadPageConfig(appContext,SurfacePage.values().toList(),{it.id},{it.canHide}))}
    fun updatePages(mutate:(PageOrderConfig<SurfacePage>)->Unit){
        val next=pages.copy();mutate(next);pages=next;savePageConfig(appContext,next)
        SurfacePage.byTab(tab)?.let{current->
            if(next.isHidden(current))tab=(next.visible().firstOrNull{it!=SurfacePage.Settings}?:SurfacePage.Usage).tabIndex
        }
    }
    SideEffect { generateSequence(view.context) { (it as? android.content.ContextWrapper)?.baseContext }.filterIsInstance<android.app.Activity>().firstOrNull()?.window?.let{window->WindowCompat.getInsetsController(window,window.decorView).apply{isAppearanceLightStatusBars=eink||isLight;isAppearanceLightNavigationBars=eink||isLight}} }
    LaunchedEffect(eink){client.setManualRefresh(eink)}
    MaterialTheme(colorScheme=colors){
        Scaffold(bottomBar={if(!focusExperience && !pairing)Column {
            if(tab != 5) Button(onClick={tab=5;settings=false;selected=null}, modifier=Modifier.fillMaxWidth().padding(horizontal=20.dp,vertical=8.dp).heightIn(min=52.dp).testTag("voice-fab")) {
                Icon(Icons.Outlined.Mic, null);Spacer(Modifier.width(8.dp));Text("问 Anyvia",style=MaterialTheme.typography.titleMedium)
            }
            NavigationBar { pages.visible().filter { it != SurfacePage.Voice && it != SurfacePage.Sources }.forEach { page ->
                NavigationBarItem(selected=if(page==SurfacePage.Settings)settings else tab==page.tabIndex&&!settings,
                    onClick={if(page==SurfacePage.Settings)settings=true else{tab=page.tabIndex;settings=false};selected=null},
                    icon={Icon(when(page){SurfacePage.Usage->Icons.Outlined.BarChart;SurfacePage.Inbox->Icons.Outlined.Checklist;SurfacePage.Consumption->Icons.Outlined.Insights;SurfacePage.Personal->Icons.Outlined.Folder;else->Icons.Outlined.Settings},null)},
                    label={Text(page.title,maxLines=1)},modifier=Modifier.testTag("tab-${page.tabIndex}"))
            }}
        }}){padding->
            if (pairing) when {
                state.pairingCompleted -> PairingSuccessPage(onDone={finishPairing()},modifier=Modifier.padding(padding))
                state.pairingInProgress -> PairingWaitingPage(state,onCancel={client.cancelPairing()},onClose={closePairing()},modifier=Modifier.padding(padding))
                else -> PairingPage(state, endpoint, { endpoint=it }, onBack={closePairing()}, onConnect={client.connect(endpoint)},
                    onScan=scanPairing, onRestore={client.restore()}, onClearPairing=onClearPairing, modifier=Modifier.padding(padding))
            }
            else Column(Modifier.padding(padding).fillMaxSize().background(colors.background)){
                Row(Modifier.fillMaxWidth().padding(horizontal=20.dp),horizontalArrangement=Arrangement.SpaceBetween,verticalAlignment=Alignment.CenterVertically){Text("Anyvia",style=MaterialTheme.typography.titleMedium,color=colors.onSurface);TextButton(onClick={settings=true},modifier=Modifier.testTag("settings")){Text("连接设置")}}
                if(focusExperience) Row(Modifier.fillMaxWidth().padding(horizontal=20.dp),horizontalArrangement=Arrangement.SpaceBetween){
                    TextButton(onClick={tab=-1;selected=null}){Text("现在")}
                    Box {
                        TextButton(onClick={focusMenu=true}){Text("其他功能")}
                        DropdownMenu(expanded=focusMenu,onDismissRequest={focusMenu=false}){
                            pages.visible().filter{it!=SurfacePage.Settings}.forEach{page->DropdownMenuItem(text={Text(page.title)},onClick={tab=page.tabIndex;selected=null;focusMenu=false})}
                            DropdownMenuItem(text={Text("返回原首页")},onClick={focusExperience=false;tab=0;focusMenu=false})
                        }
                    }
                }
                avatar?.let { Image(it.asImageBitmap(), "当前形象", Modifier.padding(start=20.dp).size(64.dp)) }
                val requiredScope=when(tab){0->"quota:view";1,2->"activity:view";3->"consumption:view";else->null}
                if(requiredScope != null && (!state.presentationReady || requiredScope !in state.scopes)) {
                    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),verticalArrangement=Arrangement.spacedBy(24.dp)) {
                        Text(SurfacePage.byTab(tab)?.title.orEmpty(),style=MaterialTheme.typography.headlineLarge)
                        if(!state.presentationReady) SurfaceConnectionCard(state){openPairing(false)}
                        else SurfaceStateCard("尚未授权查看${SurfacePage.byTab(tab)?.title.orEmpty()}","设备已连接。请在网关管理页授予相应范围，授权后再刷新。",Icons.Outlined.Lock,actionTitle="查看连接设置",action={settings=true})
                    }
                } else when(tab){
                    -1->PersonalSummaryScreen(client,state,draftEntry,focused=true){openPairing(false)}
                    6->PersonalSummaryScreen(client,state,draftEntry){openPairing(false)}
                    3->ConsumptionPane(client,state,!settings,display=false)
                    5->CompanionVoicePane(client,onRequestMic)
                    0->UsageScreen(state,eink){tab=if(!pages.isHidden(SurfacePage.Inbox))SurfacePage.Inbox.tabIndex else (pages.visible().firstOrNull{it!=SurfacePage.Settings}?:SurfacePage.Usage).tabIndex}
                    1->Column {
                      if(!pages.isHidden(SurfacePage.Sources)) TextButton(onClick={tab=2},modifier=Modifier.padding(horizontal=16.dp).testTag("tab-2")){Icon(Icons.Outlined.AccountTree,null);Spacer(Modifier.width(8.dp));Text("查看来源任务")}
                      BoxWithConstraints(Modifier.fillMaxSize()){
                        val activities=state.items.filter{it.kind=="activity"}
                        if(maxWidth>=700.dp){Row{
                            ActivityList(activities,{selected=it},Modifier.weight(0.45f))
                            DetailScreen(state,selected,client,Modifier.weight(0.55f))
                        }}else if(selected!=null){Column{TextButton(onClick={selected=null}){Text("返回事项")};DetailScreen(state,selected,client,Modifier.weight(1f))}}
                        else ActivityList(activities,{selected=it},Modifier.fillMaxSize())
                      }
                    }
                    2->LazyColumn(contentPadding=PaddingValues(24.dp),verticalArrangement=Arrangement.spacedBy(18.dp)){
                        item{TextButton(onClick={tab=1}){Text("返回事项")};Text("来源",style=MaterialTheme.typography.headlineLarge);Text("读态不改变来源任务状态",color=colors.onSurfaceVariant)}
                        val sources=state.items.filter{it.kind=="source"}.sortedWith(compareBy<SyncItem>{sourceOrder(it)}.thenByDescending{it.value.optString("source_observed_at")})
                        if(sources.isEmpty())item{SurfaceStateCard("暂无已授权来源","已连接的来源任务会显示在这里。",Icons.Outlined.AccountTree)}
                        items(sources,key={it.key}){item->Card{Column(Modifier.padding(20.dp)){Text(item.value.optString("title","受限来源"));Text(sourceLabel(item.value.optString("status")));Text(availabilityLabel(item.value.optString("availability","合成观测")),style=MaterialTheme.typography.labelSmall)}}}
                    }
                }
            }
        }
        if(settings){ModalBottomSheet(sheetState=rememberModalBottomSheetState(skipPartiallyExpanded=true),onDismissRequest={settings=false}){Column(Modifier.fillMaxWidth().padding(24.dp).verticalScroll(rememberScrollState()),verticalArrangement=Arrangement.spacedBy(12.dp)){
            Button(onClick={focusExperience=true;tab=-1;settings=false;selected=null},modifier=Modifier.testTag("enable-focus-home")){Text("体验当前意图首页")}
            Text("外观",style=MaterialTheme.typography.headlineSmall)
            Row(horizontalArrangement=Arrangement.spacedBy(12.dp)) {
                listOf(DisplaySkin.Light,DisplaySkin.Dark).forEach { option ->
                    FilterChip(selected=skin==option,onClick={skin=option;DisplaySkinStore.save(appContext,option)},label={Text(option.title)},modifier=Modifier.testTag("skin-${option.id}"))
                }
            }
            Text("设备配对",style=MaterialTheme.typography.headlineSmall)
            TextButton(onClick={openPairing(true)},modifier=Modifier.testTag("settings-pairing")){Text("连接或管理网关配对")}
            Text(state.pushStatus,style=MaterialTheme.typography.bodySmall,modifier=Modifier.testTag("push-status"))
            Row{TextButton(onClick=onEnablePush,enabled=!state.mock && state.connected){Text("启用系统提醒")};TextButton(onClick=onDisablePush){Text("停用系统提醒")}}
            Text("提醒仅显示有更新；打开后重新取数，不自动已读。手表使用手机通知镜像。",style=MaterialTheme.typography.bodySmall)
            Text("语音与形象",style=MaterialTheme.typography.headlineSmall)
            Text("两项独立、默认关闭。朗读服务与外发预算请在主人端配置。")
            TextButton(onClick={client.presentationCredentials()?.let { credentials -> speechScope.launch(Dispatchers.IO) { speaker.toggleAvatar(credentials) } }},enabled=state.connected&&!state.mock&&avatarConfigurable){Text(if(!avatarConfigurable) "形象由主人端设置" else if(avatarDesired) "形象开" else "形象关")}
            TextButton(onClick={speaker.stop()}){Text("停止朗读")}
            Text("页面",style=MaterialTheme.typography.headlineSmall)
            Text("调整页面顺序与展示。来源任务从事项进入，语音固定在底部。",style=MaterialTheme.typography.bodySmall)
            pages.effectiveOrder().forEachIndexed{index,page->
                Row(verticalAlignment=Alignment.CenterVertically){
                    Text("${index+1}",modifier=Modifier.width(28.dp),color=colors.onSurfaceVariant)
                    Text(page.title,modifier=Modifier.weight(1f))
                    TextButton(onClick={updatePages{it.move(page,-1)}},enabled=index>0,modifier=Modifier.testTag("page-up-${page.id}")){Text("上移")}
                    TextButton(onClick={updatePages{it.move(page,1)}},enabled=index<pages.effectiveOrder().size-1,modifier=Modifier.testTag("page-down-${page.id}")){Text("下移")}
                    if(page.canHide)Switch(checked=!pages.isHidden(page),onCheckedChange={show->updatePages{it.setHidden(page,!show)}},modifier=Modifier.testTag("page-toggle-${page.id}"))
                    else Text("常驻",style=MaterialTheme.typography.bodySmall)
                }
            }
            Row{Switch(checked=eink,onCheckedChange={eink=it},modifier=Modifier.testTag("eink"));Text("BOOX 黑白 / 手动刷新")}
            TextButton(onClick={client.refresh();settings=false}){Text("刷新并返回")}
            Text("合成演示 · 无真实来源",style=MaterialTheme.typography.titleMedium)
            listOf("calm" to "平静用量","running" to "任务运行","attention" to "需要查看","stale" to "过期采样","unknown" to "未知用量","unpaired" to "尚未配对","verifying" to "验证授权","pairing" to "等待配对","offline" to "离线重连","revoked" to "授权失效","empty" to "空白数据","no-permission" to "缺少权限","long-content" to "长内容").forEach{(id,label)->TextButton(onClick={client.mock(id);settings=false},modifier=Modifier.testTag("mock-$id")){Text(label)}}
            Spacer(Modifier.height(24.dp))
        }}}
        scannedEndpoint?.let { address -> AlertDialog(onDismissRequest={scannedEndpoint=null},title={Text("连接此网关？")},
            text={Text("$address\n\n请确认这是你的网关。连接后还需在电脑上核对配对码并同意。")},
            confirmButton={TextButton(onClick={endpoint=address;scannedEndpoint=null;client.connect(address)}){Text("请求配对")}},
            dismissButton={TextButton(onClick={scannedEndpoint=null}){Text("取消")}}) }
        scanError?.let { message -> AlertDialog(onDismissRequest={scanError=null},title={Text("无法识别配对码")},text={Text(message)},confirmButton={TextButton(onClick={scanError=null}){Text("知道了")}}) }
        if (state.attentionNotice && state.error == null) AlertDialog(onDismissRequest={client.clearAttentionNotice()},
            title={Text("有事项需要查看")}, text={Text("请打开未读事项查看详情。Agent 操作请回到原工具处理，关闭此提醒不会回答或批准。")},
            confirmButton={TextButton(onClick={client.clearAttentionNotice()}){Text("知道了")}})
        state.error?.let{message->AlertDialog(onDismissRequest={client.clearError()},title={Text("请求未完成")},text={Text(message)},confirmButton={TextButton(onClick={client.clearError()}){Text("知道了")}})}
    }
}
@Composable private fun PairingPage(state:SurfaceState,endpoint:String,onEndpoint:(String)->Unit,onBack:()->Unit,onConnect:()->Unit,onScan:()->Unit,onRestore:()->Unit,onClearPairing:()->Unit,modifier:Modifier=Modifier){
    val focus=LocalFocusManager.current
    val keyboard=LocalSoftwareKeyboardController.current
    var confirmClear by remember { mutableStateOf(false) }
    Column(modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).verticalScroll(rememberScrollState()).padding(24.dp).testTag("pairing-page"),verticalArrangement=Arrangement.spacedBy(18.dp)) {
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
    if(confirmClear)AlertDialog(onDismissRequest={confirmClear=false},title={Text("清除这台设备的配对？")},text={Text("本机保存的网关凭据将被清除；再次连接需要重新获得网关批准。")},confirmButton={TextButton(onClick={confirmClear=false;onClearPairing()}){Text("清除配对")}},dismissButton={TextButton(onClick={confirmClear=false}){Text("取消")}})
}
@Composable private fun PairingWaitingPage(state:SurfaceState,onCancel:()->Unit,onClose:()->Unit,modifier:Modifier=Modifier){
    val code=state.pairingCode
    Column(modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).verticalScroll(rememberScrollState()).padding(24.dp).testTag("pairing-waiting"),verticalArrangement=Arrangement.spacedBy(18.dp)) {
        TextButton(onClick=onClose,modifier=Modifier.testTag("pairing-close")){Text("关闭")}
        Text(if(code==null) "正在连接网关" else "等待网关同意",style=MaterialTheme.typography.headlineLarge)
        if(code==null) CircularProgressIndicator(modifier=Modifier.size(32.dp))
        else {
            Text("请在电脑上核对相同的配对码，然后同意这台设备。",color=MaterialTheme.colorScheme.onSurfaceVariant)
            Text(code,fontSize=36.sp,modifier=Modifier.testTag("pairing-code"))
        }
        Text(state.status,modifier=Modifier.testTag("connection-status"),color=MaterialTheme.colorScheme.onSurfaceVariant)
        OutlinedButton(onClick=onCancel,modifier=Modifier.fillMaxWidth().heightIn(min=48.dp).testTag("pairing-cancel")){Text("取消配对")}
    }
}
@Composable private fun PairingSuccessPage(onDone:()->Unit,modifier:Modifier=Modifier){
    Column(modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).verticalScroll(rememberScrollState()).padding(24.dp).testTag("pairing-success"),verticalArrangement=Arrangement.spacedBy(18.dp)) {
        Icon(Icons.Outlined.CheckCircle,null,modifier=Modifier.size(48.dp),tint=MaterialTheme.colorScheme.primary)
        Text("配对成功",style=MaterialTheme.typography.headlineLarge)
        Text("这台设备已连接到你的网关。你可以在网关中管理设备的访问范围。",color=MaterialTheme.colorScheme.onSurfaceVariant)
        Button(onClick=onDone,modifier=Modifier.fillMaxWidth().heightIn(min=52.dp).testTag("pairing-done")){Text("完成")}
    }
}
@Composable private fun UsageScreen(state:SurfaceState,eink:Boolean,attention:()->Unit){
    var clock by remember{mutableStateOf(LocalTime.now())}
    LaunchedEffect(eink){while(!eink){clock=LocalTime.now();delay(60000)}}
    val tickNow=remember(clock){java.time.Instant.now()}
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),verticalArrangement=Arrangement.spacedBy(18.dp)){
        Text("用量",style=MaterialTheme.typography.headlineLarge)
        Text(if(eink)"页面时间 · 手动刷新"else state.status,style=MaterialTheme.typography.bodySmall)
        if(state.items.any{it.kind=="activity" && it.value.isNull("read_at")})OutlinedButton(onClick=attention,modifier=Modifier.fillMaxWidth().testTag("attention-banner")){Text("有事项待查看")}
        val running=state.items.count{it.kind=="source" && it.value.optString("status")=="running"}
        if(running>0)Text("$running 个来源任务运行中")
        Text("订阅窗口",style=MaterialTheme.typography.titleLarge)
        val usage=state.items.filter{it.kind=="usage"}
        val cards=UsageBoard.cards(usage)
        if(cards.isEmpty())SurfaceStateCard("还没有用量采样","当前查看权限已就绪。来源产生有效采样后会显示在这里。",Icons.Outlined.BarChart,modifier=Modifier.testTag("empty-usage"))
        cards.forEach{card->Card(Modifier.fillMaxWidth(),shape=RoundedCornerShape(20.dp)){
            Column(Modifier.padding(horizontal=20.dp,vertical=18.dp),verticalArrangement=Arrangement.spacedBy(14.dp)){
                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(10.dp)){
                    AgentMark(card.id,card.name,24.dp)
                    Text(card.name,style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold,maxLines=1,overflow=TextOverflow.Ellipsis,modifier=Modifier.weight(1f))
                    if(card.account.isNotEmpty())Text(card.account,style=MaterialTheme.typography.labelMedium,color=MaterialTheme.colorScheme.onSurfaceVariant,maxLines=1,overflow=TextOverflow.Ellipsis)
                }
                card.rows.forEachIndexed{index,(rowLabel,item)->
                    if(index>0)HorizontalDivider(color=MaterialTheme.colorScheme.outlineVariant.copy(alpha=0.45f))
                    val stale=UsageText.stale(item,tickNow)
                    val countdown=if(eink)"" else UsageText.resetCountdown(item,tickNow)
                    Column(verticalArrangement=Arrangement.spacedBy(8.dp)){
                        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.SpaceBetween){
                            Column(Modifier.weight(1f).padding(end=12.dp),verticalArrangement=Arrangement.spacedBy(2.dp)){
                                Text(rowLabel,style=MaterialTheme.typography.bodyLarge,fontWeight=FontWeight.Medium)
                                if(countdown.isNotEmpty())Text(countdown,style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Text(UsageText.label(item),style=MaterialTheme.typography.titleMedium,fontWeight=FontWeight.SemiBold,modifier=Modifier.testTag("usage-value"))
                        }
                        val value=item.value.optDouble("value",Double.NaN)
                        if(item.value.optString("metric","used_percent")=="used_percent" && value.isFinite() && value>=0){
                            LinearProgressIndicator(progress={value.coerceIn(0.0,100.0).toFloat()/100f},modifier=Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(999.dp)))
                        }
                        if(stale)Text("旧采样 · 非实时",style=MaterialTheme.typography.labelSmall,color=MaterialTheme.colorScheme.error)
                    }
                }
            }
        }}
        Text("账号与窗口分别显示。重置后等待新采样，不自动归零。",style=MaterialTheme.typography.bodySmall,color=MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
@Composable private fun ActivityList(items:List<SyncItem>,select:(String)->Unit,modifier:Modifier){
    LazyColumn(modifier,contentPadding=PaddingValues(24.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
        item{Text("事项",style=MaterialTheme.typography.headlineLarge);Text("${items.size} 项授权事项")}
        if(items.isEmpty())item{SurfaceStateCard("暂时没有待查看事项","有新事项时会显示在这里。查看与标记已读不会执行来源任务。",Icons.Outlined.Inbox)}
        items(items,key={it.key}){item->OutlinedCard(onClick={select(item.id)},modifier=Modifier.fillMaxWidth().testTag("activity-${item.id}")){
            Column(Modifier.padding(20.dp)){Text(item.value.optString("title","有事项待查看"));Text(if(item.value.isNull("read_at"))"待查看"else "已读",style=MaterialTheme.typography.labelSmall)}
        }}
    }
}
@Composable private fun DetailScreen(state:SurfaceState,id:String?,client:SurfaceClient,modifier:Modifier){
    val item=state.items.firstOrNull{it.kind=="activity" && it.id==id}
    Column(modifier.verticalScroll(rememberScrollState()).padding(24.dp),verticalArrangement=Arrangement.spacedBy(24.dp)){
        if(item==null){Text(if(id==null)"选择一个事项"else "内容已移除",style=MaterialTheme.typography.headlineSmall)}else{
            Text(item.value.optString("title","有事项待查看"),style=MaterialTheme.typography.headlineLarge)
            Text(item.value.optString("body","请在受信设备查看"))
            Text("打开页面不会自动已读，也不会执行来源任务。",style=MaterialTheme.typography.bodySmall)
            if(!client.readonly && "activity:read" in state.scopes)Button(onClick={client.markRead(item.id)},enabled=item.value.isNull("read_at"),modifier=Modifier.testTag("mark-read")){Text(if(item.value.isNull("read_at"))"标为已读"else "已读")}
            if(!client.readonly && "activity:read" in state.scopes)TextButton(onClick={client.dismiss(item.id)},enabled=item.value.optString("status")!="dismissed",modifier=Modifier.testTag("dismiss")){Text(if(item.value.optString("status")=="dismissed")"已忽略"else "忽略此提醒")}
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

@Composable private fun PersonalSummaryScreen(client:SurfaceClient,state:SurfaceState,draftEntry:String?=null,focused:Boolean=false,settings:()->Unit){
    var now by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(client,state.connected,state.mock,draftEntry){
        if(state.connected&&!state.mock)while(true){client.refreshPersonalSummaries();delay(8000)}
    }
    LaunchedEffect(Unit){while(true){now=System.currentTimeMillis();delay(500)}}
    DisposableEffect(client){onDispose{client.clearPersonalSummaries()}}
    LazyColumn(Modifier.fillMaxSize(),contentPadding=PaddingValues(20.dp),verticalArrangement=Arrangement.spacedBy(20.dp)){
        item { Text(if(focused)"接着，说。" else "我的空间",style=MaterialTheme.typography.headlineLarge) }
        if(focused)item{Text("先留下原话，再核对原目标与费用。这一页不会自动朗读或派发。",style=MaterialTheme.typography.bodyLarge)}
        if(!state.presentationReady) item { SurfaceConnectionCard(state,settings) }
        if(!client.readonly&&!state.mock)item{Card(Modifier.fillMaxWidth()){Column(Modifier.padding(20.dp)){PersonalInputPane(client,draftEntry,initiallyExpanded=focused)}}}
        if(!client.readonly&&!state.mock)item{Card(Modifier.fillMaxWidth()){Column(Modifier.padding(20.dp)){PersonalArtifactsPane(client)}}}
        if(state.presentationReady && state.personalSummaries.isEmpty()) item { SurfaceStateCard("还没有共享事项","你明确共享给此设备的事项摘要会显示在这里。",Icons.Outlined.FolderShared) }
        else if(state.presentationReady) item{Text("本人共享给此设备的摘要",style=MaterialTheme.typography.titleLarge);Text(state.personalSummaryStatus)}
        state.personalSummaries.filter{it.expiresAt>now}.forEach{summary->
            items(summary.cases,key={summary.grantId+it.caseId}){entry->Card(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp)){Text(entry.label,style=MaterialTheme.typography.titleMedium);Text("${entry.state} · 版本 ${entry.revision}");Text("只读；请在可信手机或电脑中打开 Anyvia 处理")}}}
        }
        item{Text("配对不代表资料授权。此页面不包含原始正文、规则或批准按钮。")}
    }
}

@Composable private fun PersonalInputPane(client:SurfaceClient,draftEntry:String?=null,initiallyExpanded:Boolean=false){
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
    Card(Modifier.fillMaxWidth().testTag("personal-device-input")){
        Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            TextButton(onClick={expanded=!expanded;if(expanded)controller.open() else {speech.cancel();controller.clear()};consent=false;selected=""}){Text("本机草稿与明确授权的任务输入")}
            if(expanded){
                if(draftEntry?.startsWith("voice:")==true)Text("语音入口：在前台点击开始录音，最终文字先核对。")
                if(draftEntry?.startsWith("camera:")==true)Text("相机入口：拍摄并核对图片，再补充文字或语音意图。")
                Text(input.status,style=MaterialTheme.typography.bodySmall)
                Button(onClick={val guard=context.getSystemService(KeyguardManager::class.java);guard.createConfirmDeviceCredentialIntent("解锁本机草稿","只解锁本机加密材料，不授权发送任务")?.let{unlock.launch(it)}}){Text("验证本机解锁以访问草稿")}
                OutlinedTextField(value=input.text,onValueChange={controller.edit(it);consent=false},label={Text("本机加密文字草稿")},enabled=!input.busy&&!input.hasRequest&&input.media==null&&!speechRunning,modifier=Modifier.fillMaxWidth(),minLines=3,maxLines=6)
                Text("语音只用系统本机识别，最终文字先留在这里核对；不上传录音、不自动发送。",style=MaterialTheme.typography.bodySmall)
                Button(modifier=Modifier.fillMaxWidth().heightIn(min=if(initiallyExpanded)64.dp else 48.dp).testTag("personal-voice-start"),enabled=!input.busy&&!input.hasRequest&&!speechRunning,onClick={
                    speechDraft=input.id;speechOriginal=input.text;consent=false;speechText=""
                    if(!speech.available())speechStatus="此系统没有本机识别能力，未切换到远端"
                    else if(context.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)==android.content.pm.PackageManager.PERMISSION_GRANTED)speech.start()
                    else microphone.launch(android.Manifest.permission.RECORD_AUDIO)
                }){Text("开始本机语音草稿")}
                if(speechRunning)Row{TextButton(onClick={speech.finish()}){Text("结束并等待最终转写")};TextButton(onClick={speech.cancel()}){Text("取消本次语音")}}
                if(speechStatus.isNotEmpty())Text(speechStatus,style=MaterialTheme.typography.bodySmall)
                if(speechText.isNotEmpty()){
                    Text(speechText)
                    TextButton(enabled=!speechRunning&&!input.busy&&!input.hasRequest,onClick={
                        val merged=if(speechOriginal.isBlank())speechText else speechOriginal+"\n"+speechText
                        if(input.id!=speechDraft||input.text!=speechOriginal)speechStatus="原草稿已变化；保留转写供核对，不覆盖"
                        else if(merged.toByteArray(Charsets.UTF_8).size>16384)speechStatus="合并文字超过16KiB；未覆盖草稿"
                        else {if(input.media!=null)controller.continueImageDraft(merged) else controller.edit(merged);consent=false;speechText="";speechStatus="已交给本机加密保存；请检查保存状态，再另行选择目标发送"}
                    }){Text(if(input.media==null)"将最终转写插入原草稿" else "用本图与转写另存新草稿")}
                    TextButton(onClick={speech.cancel()}){Text("丢弃本次转写")}
                }
                TextButton(enabled=!input.busy&&!input.hasRequest&&input.media==null,onClick={cameraDraft=input.id;consent=false;if(context.checkSelfPermission(android.Manifest.permission.CAMERA)==android.content.pm.PackageManager.PERMISSION_GRANTED)cameraOpen=true else cameraPermission.launch(android.Manifest.permission.CAMERA)}){Text("拍一张并在本机核对")}
                if(cameraStatus.isNotEmpty())Text(cameraStatus)
                TextButton(enabled=!input.busy&&!input.hasRequest&&input.media==null,onClick={imagePicker.launch(androidx.activity.result.PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))}){Text("选择一张图片并在本机准备")}
                if(input.mediaStatus.isNotEmpty())Text(input.mediaStatus,style=MaterialTheme.typography.bodySmall)
                input.mediaPreview?.let{bytes->
                    var preview by remember(bytes){mutableStateOf<Bitmap?>(null)}
                    LaunchedEffect(bytes){preview=withContext(Dispatchers.Default){android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.size,android.graphics.BitmapFactory.Options().apply{inSampleSize=4})}}
                    DisposableEffect(bytes){onDispose{preview?.recycle();preview=null}}
                    preview?.let{Image(it.asImageBitmap(),contentDescription="去除原EXIF后的实际上传图片预览",modifier=Modifier.fillMaxWidth().heightIn(max=240.dp))}
                }
                input.media?.let{media->
                    OutlinedTextField(value=revisedImageText,onValueChange={if(it.toByteArray().size<=16384)revisedImageText=it},label={Text("补充或修改这张图的意图")},modifier=Modifier.fillMaxWidth())
                    TextButton(enabled=!input.busy&&!input.hasRequest&&revisedImageText.isNotBlank(),onClick={controller.continueImageDraft(revisedImageText);revisedImageText="";consent=false;selected=""}){Text("用本图与补充文字另存新草稿")}
                    Text("原稿保留；新图文稿重新核对目标与授权，不继承原上传或外发许可。")

                    Text("${media.mimeType} · ${media.byteLength} 字节 · SHA256 ${media.sha256.take(12)}；图片与原文字版本绑定。")
                    TextButton(enabled=!input.busy&&selected.isNotEmpty()&&!input.mediaHasOperation,onClick={controller.loadMediaPolicies(selected);consent=false;mediaPolicy=""}){Text("读取本人授予的图片上传范围")}
                    input.mediaPolicies.forEach{policy->Row(verticalAlignment=Alignment.CenterVertically){RadioButton(selected=mediaPolicy==policy.id,onClick={mediaPolicy=policy.id;consent=false});Text("上传范围 ${policy.id.take(8)}；仅上传节点，不授予Agent读取")}}
                    Button(enabled=!input.busy&&!input.mediaHasOperation&&mediaPolicy.isNotEmpty(),onClick={controller.uploadMedia(selected,mediaPolicy);consent=false}){Text("明确上传本图一次")}
                    if(input.mediaHasOperation)TextButton(enabled=!input.busy,onClick={controller.reconcileMedia();consent=false;mediaContext=""}){Text("只读核对原图片上传")}
                    if(input.mediaSession?.state=="ready"){
                        TextButton(enabled=!input.busy&&selected.isNotEmpty(),onClick={controller.loadMediaContexts(selected);consent=false;mediaContext=""}){Text("读取已授权给原目标的精确图片上下文")}
                        input.mediaContexts.forEach{id->Row(verticalAlignment=Alignment.CenterVertically){RadioButton(selected=mediaContext==id,onClick={mediaContext=id;consent=false});Text("精确图片上下文 ${id.take(12)}")}}
                    }
                }
                TextButton(onClick={controller.newDraft();consent=false;selected=""},enabled=!input.busy){Text("新建本机草稿")}
                var historyOpen by remember{mutableStateOf(false)}
                Box{TextButton(onClick={historyOpen=true},enabled=!input.busy){Text("恢复旧稿")};DropdownMenu(expanded=historyOpen,onDismissRequest={historyOpen=false}){input.history.forEach{id->DropdownMenuItem(text={Text(id.toString().take(8))},onClick={controller.select(id);historyOpen=false;consent=false;selected=""})}}}
                TextButton(onClick={controller.refreshPermissions();consent=false;selected=""},enabled=!input.busy){Text("读取本人授予此设备的输入范围")}
                input.permissions.forEach{permission->Row(verticalAlignment=Alignment.CenterVertically){RadioButton(selected=selected==permission.id,onClick={selected=permission.id;consent=false});Text(permission.label)}}
                input.permissions.firstOrNull{it.id==selected}?.let{permission->
                    val body=permission.fields();val target=body.getJSONObject("target")
                    Text("${target.getString("provider")} · 事项 ${body.getJSONObject("caseScope").getString("caseId")} · 连接 ${target.getString("connectionId")}",style=MaterialTheme.typography.bodySmall)
                    val model=body.getJSONObject("target").optJSONObject("modelTarget")
                    if(model!=null)Text("模型${model.getString("modelId")}；接收方${model.getString("recipientId")}；每次税前USD ${body.getJSONObject("perSubmission").getLong("maxCostMicros")/1000000.0}上限，最多${body.getInt("maxSubmissions")}次；不保证整个账户账单。",style=MaterialTheme.typography.bodySmall)
                    else {
                        Text("每次1个请求，最多${body.getInt("maxSubmissions")}次。金额未知；次数不是货币上限。仅文字，不含资料读取、批准或媒体权限。",style=MaterialTheme.typography.bodySmall)
                    }
                    Row(verticalAlignment=Alignment.CenterVertically){Checkbox(checked=consent,onCheckedChange={consent=it});Text("已核对本次原目标与费用范围")}
                }
                Button(onClick={controller.send(selected,mediaContext.takeIf{it.isNotEmpty()});consent=false},enabled=consent&&selected.isNotEmpty()&&input.text.isNotBlank()&&!input.busy&&!input.hasRequest&&(input.media==null||(mediaContext in input.mediaContexts&&input.mediaPermissionId==selected&&input.mediaSession?.state=="ready"))){Text("保存并发送一次原请求")}
                if(input.hasRequest)TextButton(onClick={controller.reconcile()},enabled=!input.busy){Text("只读核对原请求")}
                Text("离线只保留草稿，不会自动发送。图片须独立上传与精确外发授权；远端转写与新建事项不在此入口，手表不提供任务派发。",style=MaterialTheme.typography.bodySmall)
            }
        }
    }
}
