package org.octoooo.r6
import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.runtime.saveable.rememberSaveable
import android.app.AlertDialog
import android.os.Bundle
import android.widget.EditText
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.wear.compose.material3.*
import org.octoooo.r6.wear.BuildConfig
import kotlinx.coroutines.delay
import java.time.LocalTime
import java.time.format.DateTimeFormatter
class WearActivity:ComponentActivity(){
    private lateinit var client:SurfaceClient
    private var hasStarted=false
    override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState);client=SurfaceClient(applicationContext,true,"wearable",BuildConfig.DEBUG)
        val fixture=if(BuildConfig.DEBUG)intent.getStringExtra("r6_endpoint")else null
        if(fixture!=null && !intent.getBooleanExtra("r6_restore",false))client.connect(fixture)else client.restore()
        setContent{val state by client.state.collectAsStateWithLifecycle();MaterialTheme(colorScheme=MaterialTheme.colorScheme.copy(primary=Color(0xFF779FFF),onPrimary=Color(0xFF101828))){
            var avatarOn by rememberSaveable { mutableStateOf(false) }
            var poster by remember { mutableStateOf<android.graphics.Bitmap?>(null) }
            LaunchedEffect(avatarOn, state.connected, state.mock) {
                poster = null
                if (avatarOn && state.connected && !state.mock) while (true) {
                    val bytes = client.presentationPoster()
                    poster = bytes?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
                    delay(10000)
                }
            }
            val pager=rememberPagerState(pageCount={3})
            var clock by remember{mutableStateOf(LocalTime.now())}
            LaunchedEffect(Unit){while(true){clock=LocalTime.now();delay(60000)}}
            HorizontalPager(state=pager,modifier=Modifier.testTag("watch-pager")){page->Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal=28.dp,vertical=24.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(8.dp)){
                if(page==0){
                    Text("OCTOOOO",fontSize=12.sp)
                    if (avatarOn) poster?.let { Image(it.asImageBitmap(), "已授权形象", Modifier.size(64.dp)) }
                    Button(onClick={avatarOn = !avatarOn}) { Text(if(avatarOn) "形象开" else "形象关") }
                    Text("语音未验证，只显示状态",fontSize=11.sp)
                    Text(clock.format(DateTimeFormatter.ofPattern("HH:mm")),fontSize=32.sp)
                    state.items.filter{it.kind=="usage"}.take(2).forEach{item->Text(item.value.optString("provider","订阅"),fontSize=14.sp);Text(UsageText.label(item),fontSize=20.sp,modifier=Modifier.testTag("usage-value"));if(UsageText.stale(item))Text("旧采样",fontSize=12.sp)}
                    if(state.items.none{it.kind=="usage"})Text("暂无授权用量",fontSize=14.sp)
                    Button(onClick={pairDialog()}){Text("连接设置")}
                    state.pairingCode?.let{Text(it,fontSize=24.sp)}
                }else if(page==1){
                    Text("事项 · 只读",fontSize=18.sp,modifier=Modifier.testTag("watch-readonly"))
                    val count=state.items.count{it.kind=="activity"}
                    Text(if(count==0)"暂无事项"else "$count 项待查看\n请在手机查看",textAlign=TextAlign.Center,fontSize=16.sp)
                    Text("翻页不会标为已读",fontSize=12.sp)
                    Text(state.status,fontSize=11.sp,textAlign=TextAlign.Center)
                }else{
                    Text("AI 消耗",fontSize=18.sp)
                    Text("请在受信任的手机或电脑查看 token 与参考成本",textAlign=TextAlign.Center,fontSize=14.sp)
                    Button(onClick={pairDialog()}){Text("连接设置")}
                }
            }}
        }}
    }
    private fun pairDialog(){
        val input=EditText(this);input.hint="HTTPS 网关地址"
        AlertDialog.Builder(this).setTitle("独立只读身份").setMessage("主人端须批准并绑定父设备").setView(input).setPositiveButton("配对"){_,_->client.connect(input.text.toString())}.setNeutralButton("恢复"){_,_->client.restore()}.setNegativeButton("清除"){_,_->client.disconnect()}.show()
    }
    override fun onStart(){super.onStart();if(hasStarted && !client.state.value.connected)client.restore();hasStarted=true}
    override fun onStop(){if(::client.isInitialized)client.stop();super.onStop()}
    override fun onDestroy(){client.close();super.onDestroy()}
}
