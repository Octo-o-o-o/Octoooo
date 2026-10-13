package org.octoooo.r6

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.os.BatteryManager
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Layers
import androidx.compose.material.icons.outlined.LayersClear
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.DeviceFontFamilyName
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.io.File
import kotlinx.coroutines.delay

private val lockSans = FontFamily(Font(DeviceFontFamilyName("sans-serif")))
private val lockLight = FontFamily(Font(DeviceFontFamilyName("sans-serif-light")))
private val lockThin = FontFamily(Font(DeviceFontFamilyName("sans-serif-thin")))
@Composable private fun palette() = LocalDisplayPalette.current

private data class LockChrome(
    val ink: Color,
    val secondary: Color,
    val meta: Color,
    val panel: Color,
    val stroke: Color,
    val track: Color,
    val accent: Color,
    val veilTop: Color,
    val veilBottom: Color,
    val veilSide: Color,
    val radius: Dp,
    val photographic: Boolean,
)

@Composable
private fun lockChrome(skin: DisplaySkin, withPhoto: Boolean): LockChrome {
    val p = palette()
    if (withPhoto) {
        return LockChrome(
            ink = Color.White,
            secondary = Color.White.copy(alpha = 0.84f),
            meta = Color.White.copy(alpha = 0.62f),
            panel = Color.Black.copy(alpha = 0.30f),
            stroke = Color.White.copy(alpha = 0.20f),
            track = Color.White.copy(alpha = 0.22f),
            accent = p.accent,
            veilTop = Color.Black.copy(alpha = 0.32f),
            veilBottom = Color.Black.copy(alpha = 0.70f),
            veilSide = Color.Black.copy(alpha = 0.32f),
            radius = if (skin == DisplaySkin.Matrix) 4.dp else 22.dp,
            photographic = true,
        )
    }
    return LockChrome(
        ink = p.ink,
        secondary = p.secondary,
        meta = p.meta,
        panel = p.card,
        stroke = p.line,
        track = p.line.copy(alpha = 0.7f),
        accent = p.accent,
        veilTop = Color.Transparent,
        veilBottom = Color.Transparent,
        veilSide = Color.Transparent,
        radius = if (skin == DisplaySkin.Matrix) 4.dp else 22.dp,
        photographic = false,
    )
}

private fun airDate(date: String): String {
    val match = Regex("""(\d+)月(\d+)日""").matchEntire(date) ?: return date
    return "${match.groupValues[1]} 月 ${match.groupValues[2]} 日"
}

private fun photoTone(bitmap: Bitmap): Color {
    val small = Bitmap.createScaledBitmap(bitmap, 12, 8, true)
    var r = 0L
    var g = 0L
    var b = 0L
    for (y in 0 until small.height) {
        for (x in 0 until small.width) {
            val pixel = small.getPixel(x, y)
            r += android.graphics.Color.red(pixel)
            g += android.graphics.Color.green(pixel)
            b += android.graphics.Color.blue(pixel)
        }
    }
    val count = (small.width * small.height).toFloat()
    return Color(r / count / 255f, g / count / 255f, b / count / 255f)
}

private fun adaptivePanel(tone: Color): Color {
    val luminance = 0.299f * tone.red + 0.587f * tone.green + 0.114f * tone.blue
    val darken = if (luminance > 0.55f) 0.62f else 0.45f
    return lerp(tone, Color.Black, darken).copy(alpha = 0.46f)
}

object LockModeStore {
    private const val PREFS = "octoooo-display"
    private const val KEY = "ui_lock_minimal"

    fun load(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY, false)

    fun save(context: Context, minimal: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY, minimal).apply()
    }
}

@Composable
fun DisplayLockScreen(
    clock: String,
    date: String,
    weekday: String,
    weather: String,
    photos: List<File>,
    photosOn: Boolean,
    skin: DisplaySkin = DisplaySkin.Night,
    usage: List<DisplayAmbient.SaverRow>,
    tasks: List<DisplayAmbient.LockTask> = emptyList(),
    unread: Int,
    music: DisplayMusicStatus,
    onDismiss: () -> Unit,
    onToggleMusic: () -> Unit,
    onNextTrack: () -> Unit,
    onClock: () -> Unit = onDismiss,
    onOpenUsage: () -> Unit = onDismiss,
    onOpenTasks: () -> Unit = onDismiss,
    minimal: Boolean = false,
    onToggleMinimal: () -> Unit = {},
    hideBattery: Boolean = false,
) {
    val withPhoto = photosOn && photos.isNotEmpty()
    val baseChrome = lockChrome(skin, withPhoto)
    var photoIndex by remember { mutableIntStateOf(0) }
    var frame by remember { mutableIntStateOf(0) }
    var cover by remember { mutableStateOf<Bitmap?>(null) }
    LaunchedEffect(withPhoto, photos.size) {
        if (!withPhoto) return@LaunchedEffect
        while (true) {
            delay(DisplayAmbient.photoIntervalMs)
            photoIndex = (photoIndex + 1) % photos.size
        }
    }
    LaunchedEffect(photoIndex, withPhoto, photos) {
        cover = if (withPhoto) photos.getOrNull(photoIndex)?.let { DisplayHub.decodeCover(it, 1280, 800) } else null
    }
    LaunchedEffect(music.playing) {
        while (music.playing) {
            delay(380)
            frame = (frame + 1) and 7
        }
    }
    val tone = cover?.let { remember(it) { photoTone(it) } }
    val chrome = if (tone != null) baseChrome.copy(panel = adaptivePanel(tone)) else baseChrome
    val minimalOn = minimal && withPhoto
    Box(
        Modifier
            .fillMaxSize()
            .background(palette().bg)
            .pointerInput(onDismiss) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = true)
                    val origin = down.position
                    var dragged = false
                    while (true) {
                        val event = awaitPointerEvent()
                        if (event.changes.any { (it.position - origin).getDistance() > 28f }) dragged = true
                        if (event.changes.all { !it.pressed }) break
                    }
                    if (!dragged && origin.y < size.height - 120.dp.toPx()) onDismiss()
                }
            }
            .testTag("lock-screen"),
    ) {
        if (withPhoto) {
            cover?.let {
                Image(
                    bitmap = it.asImageBitmap(),
                    contentDescription = null,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )
            }
            Box(
                Modifier.fillMaxSize().background(
                    Brush.verticalGradient(
                        0f to chrome.veilTop,
                        0.38f to Color.Black.copy(alpha = 0.20f),
                        0.70f to Color.Black.copy(alpha = 0.48f),
                        1f to chrome.veilBottom,
                    ),
                ),
            )
            Box(
                Modifier.fillMaxSize().background(
                    Brush.horizontalGradient(
                        0f to chrome.veilSide,
                        0.42f to Color.Transparent,
                        1f to Color.Black.copy(alpha = 0.26f),
                    ),
                ),
            )
        }
        Row(
            Modifier
                .fillMaxSize()
                .padding(start = 72.dp, end = 72.dp, top = 48.dp, bottom = 120.dp),
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.spacedBy(48.dp),
        ) {
            Column(
                Modifier.weight(1f).fillMaxHeight(),
                verticalArrangement = Arrangement.SpaceBetween,
            ) {
                LockTimepiece(
                    clock = clock,
                    date = date,
                    weekday = weekday,
                    weather = weather,
                    battery = rememberLockBattery(),
                    hideBattery = hideBattery,
                    chrome = chrome,
                    onClick = onClock,
                )
                if (usage.isNotEmpty() && !minimalOn) {
                    LockUsagePanel(usage = usage, chrome = chrome, onDark = chrome.photographic, onClick = onOpenUsage)
                }
            }
            if (tasks.isNotEmpty() && !minimalOn) {
                Column(Modifier.fillMaxHeight(), verticalArrangement = Arrangement.Bottom) {
                    LockTaskPanel(tasks = tasks, chrome = chrome, onDark = chrome.photographic, onClick = onOpenTasks)
                }
            }
        }
        if ((music.available && music.track.isNotEmpty()) || unread > 0 || withPhoto) {
            LockDock(
                music = music,
                unread = unread,
                frame = frame,
                chrome = chrome,
                showMinimal = withPhoto,
                minimalOn = minimalOn,
                onToggleMusic = onToggleMusic,
                onNextTrack = onNextTrack,
                onOpenTasks = onOpenTasks,
                onToggleMinimal = onToggleMinimal,
                modifier = Modifier.align(Alignment.BottomStart).fillMaxWidth(),
            )
        }
    }
}

@Composable
private fun rememberLockBattery(): DisplayAmbient.LockBattery {
    val context = LocalContext.current
    var battery by remember { mutableStateOf(readLockBattery(context)) }
    DisposableEffect(context) {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(c: Context?, intent: Intent?) {
                battery = parseLockBattery(intent)
            }
        }
        val sticky = context.registerReceiver(receiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        battery = parseLockBattery(sticky)
        onDispose { context.unregisterReceiver(receiver) }
    }
    return battery
}

private fun readLockBattery(context: Context): DisplayAmbient.LockBattery =
    parseLockBattery(context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)))

private fun parseLockBattery(intent: Intent?): DisplayAmbient.LockBattery {
    if (intent == null) return DisplayAmbient.LockBattery.absent.copy(present = true, known = false)
    val present = intent.getBooleanExtra(BatteryManager.EXTRA_PRESENT, true)
    if (!present) return DisplayAmbient.LockBattery.absent
    val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
    val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100).coerceAtLeast(1)
    if (level < 0) return DisplayAmbient.LockBattery(present = true, percent = 0, charging = false, known = false)
    val status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, BatteryManager.BATTERY_STATUS_UNKNOWN)
    val plugged = intent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0
    val charging = plugged && (
        status == BatteryManager.BATTERY_STATUS_CHARGING ||
            status == BatteryManager.BATTERY_STATUS_FULL
        )
    return DisplayAmbient.LockBattery(present = true, percent = level * 100 / scale, charging = charging)
}

private fun lockBatteryColor(battery: DisplayAmbient.LockBattery, chrome: LockChrome): Color = when (battery.tone) {
    "charging" -> chrome.accent
    "low" -> Color(0xFFE6A45A)
    else -> chrome.meta
}

@Composable
private fun LockTimepiece(
    clock: String,
    date: String,
    weekday: String,
    weather: String,
    battery: DisplayAmbient.LockBattery,
    hideBattery: Boolean,
    chrome: LockChrome,
    onClick: () -> Unit,
) {
    val parts = clock.split(":")
    val hour = parts.getOrElse(0) { "--" }
    val minute = parts.getOrElse(1) { "--" }
    Column(
        Modifier.clickable(
            interactionSource = remember { MutableInteractionSource() },
            indication = null,
            onClick = onClick,
        ),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                DisplayAmbient.joinMeta(airDate(date), weekday),
                color = chrome.meta,
                fontSize = 20.sp,
                letterSpacing = 2.0.sp,
                fontFamily = lockSans,
            )
            if (battery.visible && !hideBattery) {
                Text("  ·  ", color = chrome.meta, fontSize = 20.sp, fontFamily = lockSans)
                Text(
                    battery.text,
                    color = lockBatteryColor(battery, chrome),
                    fontSize = 20.sp,
                    letterSpacing = 1.2.sp,
                    fontFamily = lockSans,
                    modifier = Modifier.testTag("lock-battery"),
                )
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                hour,
                color = chrome.ink,
                fontSize = 136.sp,
                fontWeight = FontWeight.Thin,
                letterSpacing = (-5).sp,
                fontFamily = lockThin,
                modifier = Modifier.testTag("lock-clock"),
            )
            Text(
                ":",
                color = chrome.meta,
                fontSize = 116.sp,
                fontWeight = FontWeight.Thin,
                fontFamily = lockThin,
                modifier = Modifier.padding(horizontal = 2.dp, vertical = 6.dp),
            )
            Text(
                minute,
                color = chrome.ink,
                fontSize = 136.sp,
                fontWeight = FontWeight.Thin,
                letterSpacing = (-5).sp,
                fontFamily = lockThin,
            )
        }
        if (weather.isNotBlank()) {
            Text(
                weather,
                color = chrome.secondary,
                fontSize = 22.sp,
                letterSpacing = 2.2.sp,
                fontFamily = lockLight,
                modifier = Modifier.testTag("lock-meta"),
            )
        }
    }
}

@Composable
private fun LockUsagePanel(usage: List<DisplayAmbient.SaverRow>, chrome: LockChrome, onDark: Boolean, onClick: () -> Unit) {
    Column(
        Modifier
            .widthIn(max = 480.dp)
            .fillMaxWidth()
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            )
            .testTag("lock-usage"),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            "用量 · 7 天",
            color = chrome.meta,
            fontSize = 15.sp,
            letterSpacing = 2.0.sp,
            fontFamily = lockSans,
        )
        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            usage.forEach { row ->
                LockUsageRow(row, chrome, onDark)
            }
        }
    }
}

@Composable
private fun LockUsageRow(row: DisplayAmbient.SaverRow, chrome: LockChrome, onDark: Boolean) {
    val token = row.item.value.optString("metric") == "token_count"
    val percent = row.item.value.optDouble("value", Double.NaN).takeIf { !token && it.isFinite() }
    val stale = UsageText.stale(row.item)
    val tone = when {
        stale -> chrome.meta
        percent != null && percent >= 100 -> palette().danger
        percent != null && percent > 90 -> palette().amber
        else -> chrome.accent
    }
    val title = listOf(row.name, row.account).filter { it.isNotEmpty() }.joinToString(" · ")
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            AgentMark(row.id, row.name, 20.dp, onDark = onDark)
            Text(
                title,
                color = if (stale) chrome.meta else chrome.ink,
                fontSize = 17.sp,
                fontFamily = lockSans,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Row(verticalAlignment = Alignment.Bottom) {
                Text(
                    if (token) UsageText.label(row.item) else if (percent == null) "—" else "${percent.toInt()}",
                    color = if (stale) chrome.meta else chrome.ink,
                    fontSize = if (token) 16.sp else 22.sp,
                    fontWeight = FontWeight.Light,
                    fontFamily = lockLight,
                    maxLines = 1,
                )
                if (percent != null) {
                    Text(
                        "%",
                        color = chrome.meta,
                        fontSize = 12.sp,
                        fontFamily = lockSans,
                        modifier = Modifier.padding(start = 2.dp, bottom = 3.dp),
                    )
                }
            }
        }
        if (!token) {
            Box(Modifier.fillMaxWidth().height(3.dp).clip(RoundedCornerShape(999.dp)).background(chrome.track)) {
                if (percent != null && percent > 0) {
                    Box(
                        Modifier
                            .fillMaxHeight()
                            .fillMaxWidth((percent.toFloat() / 100f).coerceIn(0.02f, 1f))
                            .background(tone),
                    )
                }
            }
        }
    }
}

@Composable
private fun LockTaskPanel(tasks: List<DisplayAmbient.LockTask>, chrome: LockChrome, onDark: Boolean, onClick: () -> Unit) {
    Column(
        Modifier
            .width(500.dp)
            .clip(RoundedCornerShape(chrome.radius))
            .background(chrome.panel)
            .border(1.dp, chrome.stroke, RoundedCornerShape(chrome.radius))
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            )
            .padding(horizontal = 28.dp, vertical = 24.dp)
            .testTag("lock-tasks"),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(
            "任务",
            color = chrome.meta,
            fontSize = 15.sp,
            letterSpacing = 2.2.sp,
            fontFamily = lockSans,
            modifier = Modifier.padding(bottom = 12.dp),
        )
        tasks.forEachIndexed { index, task ->
            if (index > 0) {
                Box(
                    Modifier
                        .padding(vertical = 8.dp)
                        .fillMaxWidth()
                        .height(1.dp)
                        .background(chrome.stroke.copy(alpha = 0.65f)),
                )
            }
            LockTaskRow(task, chrome, onDark)
        }
    }
}

@Composable
private fun LockTaskRow(task: DisplayAmbient.LockTask, chrome: LockChrome, onDark: Boolean) {
    val tone = when (task.status) {
        "needs_attention" -> palette().amber
        "completed" -> chrome.meta
        else -> chrome.accent
    }
    Row(
        Modifier.fillMaxWidth().padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        AgentMark(task.source, task.source, 20.dp, onDark = onDark)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                task.name,
                color = chrome.ink,
                fontSize = 17.sp,
                fontFamily = lockSans,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            val sub = DisplayAmbient.joinMeta(task.detail, DisplayTime.relative(task.observedAt))
            if (sub.isNotEmpty()) {
                Text(
                    sub,
                    color = chrome.meta,
                    fontSize = 14.sp,
                    fontFamily = lockSans,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Text(task.statusLabel, color = tone, fontSize = 14.sp, fontFamily = lockSans)
    }
}

@Composable
private fun LockDock(
    music: DisplayMusicStatus,
    unread: Int,
    frame: Int,
    chrome: LockChrome,
    showMinimal: Boolean,
    minimalOn: Boolean,
    onToggleMusic: () -> Unit,
    onNextTrack: () -> Unit,
    onOpenTasks: () -> Unit,
    onToggleMinimal: () -> Unit,
    modifier: Modifier,
) {
    Column(
        modifier.clickable(
            interactionSource = remember { MutableInteractionSource() },
            indication = null,
            onClick = {},
        ),
    ) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(chrome.stroke.copy(alpha = 0.45f)))
        Row(
            Modifier
                .fillMaxWidth()
                .height(88.dp)
                .padding(start = 56.dp, end = 40.dp)
                .testTag("lock-nowplaying"),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
        if (music.available && music.track.isNotEmpty()) {
            Row(
                Modifier
                    .weight(1f)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = onToggleMusic,
                    ),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                LockEq(playing = music.playing, frame = frame, color = chrome.accent)
                Column(Modifier.weight(1f).padding(end = 16.dp)) {
                    Text(
                        DisplayAmbient.trackTitle(music.track).ifEmpty { music.status },
                        color = chrome.ink,
                        fontSize = 20.sp,
                        fontFamily = lockSans,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        DisplayAmbient.joinMeta(
                            if (music.filterAll) "全部" else music.folder,
                            if (music.playing) "正在播放" else "已暂停",
                        ),
                        color = chrome.meta,
                        fontSize = 14.sp,
                        letterSpacing = 1.2.sp,
                        fontFamily = lockSans,
                    )
                }
            }
        } else {
            Spacer(Modifier.weight(1f))
        }
        if (unread > 0) {
            Row(
                Modifier
                    .clip(RoundedCornerShape(999.dp))
                    .background(chrome.panel)
                    .border(1.dp, chrome.stroke, RoundedCornerShape(999.dp))
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = onOpenTasks,
                    )
                    .padding(horizontal = 16.dp, vertical = 8.dp)
                    .testTag("lock-unread"),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Box(Modifier.size(6.dp).clip(CircleShape).background(chrome.accent))
                Text("未读 $unread", color = chrome.secondary, fontSize = 15.sp, fontFamily = lockSans)
            }
        }
        if (music.available && music.track.isNotEmpty()) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                LockIconButton(
                    kind = if (music.playing) LockTransport.Pause else LockTransport.Play,
                    color = chrome.ink,
                    onClick = onToggleMusic,
                    tag = "lock-play",
                )
                LockIconButton(
                    kind = LockTransport.Next,
                    color = chrome.secondary,
                    onClick = onNextTrack,
                    tag = "lock-next",
                )
            }
        }
        if (showMinimal) {
            Box(
                Modifier
                    .size(56.dp)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = onToggleMinimal,
                    )
                    .testTag("lock-minimal"),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = if (minimalOn) Icons.Outlined.Layers else Icons.Outlined.LayersClear,
                    contentDescription = if (minimalOn) "显示详情" else "精简待机",
                    tint = chrome.ink.copy(alpha = 0.78f),
                    modifier = Modifier.size(22.dp),
                )
            }
        }
        }
    }
}

private enum class LockTransport { Play, Pause, Next }

@Composable
private fun LockIconButton(kind: LockTransport, color: Color, onClick: () -> Unit, tag: String) {
    Box(
        Modifier
            .size(48.dp)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            )
            .testTag(tag),
        contentAlignment = Alignment.Center,
    ) {
        LockTransportIcon(kind = kind, color = color)
    }
}

@Composable
private fun LockTransportIcon(kind: LockTransport, color: Color, modifier: Modifier = Modifier) {
    Canvas(modifier.size(22.dp)) {
        val w = size.width
        val h = size.height
        when (kind) {
            LockTransport.Play -> {
                val path = Path().apply {
                    moveTo(w * 0.30f, h * 0.16f)
                    lineTo(w * 0.86f, h * 0.50f)
                    lineTo(w * 0.30f, h * 0.84f)
                    close()
                }
                drawPath(path, color = color)
            }
            LockTransport.Pause -> {
                val barW = w * 0.18f
                val gap = w * 0.16f
                val top = h * 0.16f
                val barH = h * 0.68f
                val left = (w - barW * 2 - gap) / 2f
                val radius = CornerRadius(barW * 0.38f, barW * 0.38f)
                drawRoundRect(color, Offset(left, top), Size(barW, barH), radius)
                drawRoundRect(color, Offset(left + barW + gap, top), Size(barW, barH), radius)
            }
            LockTransport.Next -> {
                val path = Path().apply {
                    moveTo(w * 0.10f, h * 0.18f)
                    lineTo(w * 0.62f, h * 0.50f)
                    lineTo(w * 0.10f, h * 0.82f)
                    close()
                }
                drawPath(path, color = color)
                val barW = w * 0.12f
                val barH = h * 0.64f
                drawRoundRect(
                    color,
                    Offset(w * 0.74f, (h - barH) / 2f),
                    Size(barW, barH),
                    CornerRadius(barW * 0.38f, barW * 0.38f),
                )
            }
        }
    }
}

@Composable
private fun LockEq(playing: Boolean, frame: Int, color: Color) {
    val phase = if (playing) frame else 0
    val pattern = arrayOf(
        intArrayOf(8, 16, 11, 20, 9),
        intArrayOf(14, 8, 18, 10, 16),
        intArrayOf(10, 20, 7, 15, 12),
        intArrayOf(18, 11, 16, 8, 20),
        intArrayOf(9, 15, 20, 12, 8),
        intArrayOf(16, 9, 12, 18, 11),
        intArrayOf(11, 18, 9, 14, 20),
        intArrayOf(20, 12, 16, 9, 14),
    )[phase and 7]
    Row(
        Modifier.width(22.dp).height(22.dp),
        horizontalArrangement = Arrangement.spacedBy(2.dp),
        verticalAlignment = Alignment.Bottom,
    ) {
        pattern.forEach { height ->
            Box(
                Modifier
                    .width(2.dp)
                    .height(if (playing) height.dp else 4.dp)
                    .clip(RoundedCornerShape(1.dp))
                    .background(color),
            )
        }
    }
}

@Composable
fun DisplayMusicCard(music: DisplayMusicStatus, onPrev: () -> Unit, onNext: () -> Unit, onShuffle: () -> Unit, onPlay: () -> Unit, onDown: () -> Unit, onUp: () -> Unit) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(palette().radius.dp)).background(palette().card).padding(horizontal = 24.dp, vertical = 18.dp)) {
        Text("背景音乐", color = palette().ink, fontSize = 22.sp, fontWeight = FontWeight.Medium, fontFamily = lockSans)
        if (!music.available) {
            Text("把专辑文件夹放到 /sdcard/octoooo/music/", color = palette().meta, fontSize = 16.sp, fontFamily = lockSans, modifier = Modifier.padding(top = 10.dp).testTag("music-empty"))
            return
        }
        Row(
            Modifier.fillMaxWidth().padding(top = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            MusicChip("<", onPrev, "music-prev")
            Text(
                if (music.filterAll) "全部" else music.folder.ifEmpty { "—" },
                color = palette().ink,
                fontSize = 17.sp,
                fontFamily = lockSans,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.width(88.dp).testTag("music-folder"),
            )
            MusicChip(">", onNext, "music-next")
            Text(
                DisplayAmbient.trackTitle(music.track).ifEmpty { music.status },
                color = palette().secondary,
                fontSize = 16.sp,
                fontFamily = lockSans,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).testTag("music-track"),
            )
        }
        Row(
            Modifier.fillMaxWidth().padding(top = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            MusicChip(if (music.shuffle) "随机" else "顺序", onShuffle, "music-order")
            MusicChip(if (music.playing) "暂停" else "播放", onPlay, "music-play", accent = true)
            Spacer(Modifier.weight(1f))
            MusicChip("-", onDown, "music-down")
            Text("${music.volume}", color = palette().ink, fontSize = 17.sp, fontFamily = lockSans, modifier = Modifier.width(28.dp).testTag("music-volume"))
            MusicChip("+", onUp, "music-up")
        }
    }
}

@Composable
fun DisplayAmbientCard(
    idleSec: Int,
    photosOn: Boolean,
    photosAvailable: Boolean,
    wakeChime: Boolean,
    hideBattery: Boolean,
    onIdle: () -> Unit,
    onPhotos: () -> Unit,
    onWake: () -> Unit,
    onHideBattery: () -> Unit,
) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(palette().radius.dp)).background(palette().card).padding(horizontal = 24.dp, vertical = 18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("锁屏", color = palette().ink, fontSize = 22.sp, fontWeight = FontWeight.Medium, fontFamily = lockSans)
        SettingValueRow("休眠时间", DisplayAmbient.idleLabel(idleSec), tag = "settings-idle", onClick = onIdle)
        SettingValueRow(
            "锁屏照片",
            if (!photosAvailable) "无照片" else if (photosOn) "开" else "关",
            enabled = photosAvailable,
            tag = "settings-photos",
            onClick = onPhotos,
        )
        SettingValueRow("唤醒提示", if (wakeChime) "开" else "关", tag = "settings-wake", onClick = onWake)
        SettingValueRow("隐藏电量显示", if (hideBattery) "开" else "关", tag = "settings-battery", onClick = onHideBattery)
    }
}

@Composable
private fun SettingValueRow(label: String, value: String, enabled: Boolean = true, tag: String, onClick: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().height(48.dp).clip(RoundedCornerShape(999.dp)).background(palette().bg)
            .clickable(enabled = enabled, onClick = onClick).padding(horizontal = 18.dp).testTag(tag),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(label, color = if (enabled) palette().secondary else palette().quiet, fontSize = 17.sp, fontFamily = lockSans)
        Text(value, color = if (enabled) palette().accent else palette().quiet, fontSize = 16.sp, fontFamily = lockSans)
    }
}

@Composable
private fun MusicChip(label: String, onClick: () -> Unit, tag: String, accent: Boolean = false) {
    Text(
        label,
        color = if (accent) palette().buttonText else palette().secondary,
        fontSize = 16.sp,
        fontFamily = lockSans,
        modifier = Modifier.height(40.dp).clickable(onClick = onClick).testTag(tag),
    )
}
