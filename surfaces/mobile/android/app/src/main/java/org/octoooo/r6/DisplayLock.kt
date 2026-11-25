package org.octoooo.r6

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.BatteryManager
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Bedtime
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.DeviceFontFamilyName
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.io.File
import java.util.Calendar
import kotlinx.coroutines.delay

private val lockSans = FontFamily(Font(DeviceFontFamilyName("sans-serif")))
private val lockLight = FontFamily(Font(DeviceFontFamilyName("sans-serif-light")))

private val WarmObsidianBg = Color(0xFF262321)
private val WarmIvoryInk = Color(0xFFF0EDE8)
private val NightAmberInk = Color(0xFFC8643B)
private val SolidCopperAction = Color(0xFFA65336)
private val BrandCopperDark = Color(0xFFE5AD91)
private val QuotaWarnAmber = Color(0xFFF4B96B)

@Composable private fun palette() = LocalDisplayPalette.current

private data class LockChrome(
    val bg: Color,
    val ink: Color,
    val secondary: Color,
    val meta: Color,
    val panel: Color,
    val track: Color,
    val accent: Color,
    val warnAmber: Color,
    val veilTop: Color,
    val veilMid: Color,
    val veilBottom: Color,
    val veilSide: Color,
    val radius: Dp,
    val photographic: Boolean,
    val nightAmber: Boolean,
)

private fun lockChrome(
    skin: DisplaySkin,
    withPhoto: Boolean,
    nightAmber: Boolean,
    photoTone: Color?,
): LockChrome {
    val radius = if (skin == DisplaySkin.Matrix) 4.dp else 20.dp
    if (nightAmber && !withPhoto) {
        return LockChrome(
            bg = Color.Black,
            ink = NightAmberInk,
            secondary = NightAmberInk.copy(alpha = 0.84f),
            meta = NightAmberInk.copy(alpha = 0.66f),
            panel = NightAmberInk.copy(alpha = 0.12f),
            track = NightAmberInk.copy(alpha = 0.18f),
            accent = NightAmberInk,
            warnAmber = NightAmberInk,
            veilTop = Color.Transparent,
            veilMid = Color.Transparent,
            veilBottom = Color.Transparent,
            veilSide = Color.Transparent,
            radius = radius,
            photographic = false,
            nightAmber = true,
        )
    }
    if (withPhoto) {
        val luminance = photoTone?.let { 0.299f * it.red + 0.587f * it.green + 0.114f * it.blue } ?: 0.35f
        val brightPhoto = luminance > 0.55f
        val panelFill = if (photoTone != null) adaptivePanel(photoTone) else Color.Black.copy(alpha = 0.34f)
        return LockChrome(
            bg = WarmObsidianBg,
            ink = Color.White,
            secondary = Color.White.copy(alpha = 0.86f),
            meta = Color.White.copy(alpha = 0.68f),
            panel = panelFill,
            track = Color.White.copy(alpha = 0.22f),
            accent = BrandCopperDark,
            warnAmber = QuotaWarnAmber,
            veilTop = Color.Black.copy(alpha = if (brightPhoto) 0.50f else 0.32f),
            veilMid = Color.Black.copy(alpha = if (brightPhoto) 0.42f else 0.20f),
            veilBottom = Color.Black.copy(alpha = if (brightPhoto) 0.74f else 0.68f),
            veilSide = Color.Black.copy(alpha = if (brightPhoto) 0.52f else 0.32f),
            radius = radius,
            photographic = true,
            nightAmber = false,
        )
    }
    return LockChrome(
        bg = WarmObsidianBg,
        ink = WarmIvoryInk,
        secondary = WarmIvoryInk.copy(alpha = 0.84f),
        meta = WarmIvoryInk.copy(alpha = 0.60f),
        panel = WarmIvoryInk.copy(alpha = 0.06f),
        track = WarmIvoryInk.copy(alpha = 0.14f),
        accent = BrandCopperDark,
        warnAmber = QuotaWarnAmber,
        veilTop = Color.Transparent,
        veilMid = Color.Transparent,
        veilBottom = Color.Transparent,
        veilSide = Color.Transparent,
        radius = radius,
        photographic = false,
        nightAmber = false,
    )
}

private fun airDate(date: String): String {
    val match = Regex("""(\d+)月(\d+)日""").matchEntire(date.trim()) ?: return date.trim()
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
    return lerp(tone, Color.Black, darken).copy(alpha = if (luminance > 0.55f) 0.62f else 0.46f)
}

object LockModeStore {
    private const val PREFS = "octoooo-display"
    private const val KEY = "ui_lock_minimal"
    private const val KEY_NIGHT_AMBER = "ui_lock_night_amber"

    fun load(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY, false)

    fun save(context: Context, minimal: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY, minimal).apply()
    }

    fun loadNightAmber(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_NIGHT_AMBER, false)

    fun saveNightAmber(context: Context, enabled: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_NIGHT_AMBER, enabled).apply()
    }
}

@Composable
private fun rememberAmbientLux(): Float? {
    val context = LocalContext.current
    var lux by remember { mutableStateOf<Float?>(null) }
    DisposableEffect(context) {
        val sensorManager = context.getSystemService(SensorManager::class.java)
        val lightSensor = sensorManager?.getDefaultSensor(Sensor.TYPE_LIGHT)
        if (sensorManager == null || lightSensor == null) {
            onDispose { }
        } else {
            val listener = object : SensorEventListener {
                override fun onSensorChanged(event: SensorEvent?) {
                    val value = event?.values?.firstOrNull()
                    if (value != null && value.isFinite() && value >= 0f) {
                        lux = value
                    }
                }

                override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
            }
            runCatching {
                sensorManager.registerListener(listener, lightSensor, SensorManager.SENSOR_DELAY_NORMAL)
            }
            onDispose {
                runCatching { sensorManager.unregisterListener(listener) }
            }
        }
    }
    return lux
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
    waitingCount: Int = 0,
    authorized: Boolean = true,
    offline: Boolean = false,
    music: DisplayMusicStatus = DisplayMusicStatus(),
    onDismiss: () -> Unit,
    onToggleMusic: () -> Unit = {},
    onNextTrack: () -> Unit = {},
    onClock: () -> Unit = onDismiss,
    onOpenUsage: () -> Unit = onDismiss,
    onOpenTasks: () -> Unit = onDismiss,
    minimal: Boolean = false,
    onToggleMinimal: () -> Unit = {},
    nightAmber: Boolean? = null,
    onToggleNightAmber: (() -> Unit)? = null,
    hideBattery: Boolean = false,
    clockYear: Int = Calendar.getInstance().get(Calendar.YEAR),
) {
    val context = LocalContext.current
    val withPhoto = photosOn && photos.isNotEmpty()
    val ambientLux = rememberAmbientLux()
    var storedNightAmber by remember { mutableStateOf(LockModeStore.loadNightAmber(context)) }
    var sessionNightOverride by remember { mutableStateOf<Boolean?>(null) }
    val manualNightPref = nightAmber ?: storedNightAmber
    val nowCal = remember(clock, date) { Calendar.getInstance() }
    val isNightWindow = DisplayAmbient.isNightHours(
        nowCal.get(Calendar.HOUR_OF_DAY),
        nowCal.get(Calendar.MINUTE),
    )
    val autoNightAmber = DisplayAmbient.shouldUseNightAmber(
        withPhoto = withPhoto,
        nightAmberEnabled = manualNightPref,
        ambientLux = ambientLux,
        isNightWindow = isNightWindow,
    )
    val inNightAmber = !withPhoto && (sessionNightOverride ?: autoNightAmber)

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
    val chrome = lockChrome(skin = skin, withPhoto = withPhoto, nightAmber = inNightAmber, photoTone = tone)
    val battery = rememberLockBattery()

    val density = LocalDensity.current
    val fontScale = density.fontScale.coerceAtLeast(0.85f)
    val rowLimit = if (fontScale >= 1.30f) 1 else 2

    // E5 Revocation / Unauthenticated: zero stale residue (0ms clear).
    val effectiveUsage = if (authorized && !inNightAmber) usage.take(rowLimit) else emptyList()
    val effectiveTasks = if (authorized && !inNightAmber) tasks.take(rowLimit) else emptyList()
    val effectiveUnread = if (authorized) unread.coerceAtLeast(0) else 0
    val effectiveWaiting = if (authorized) waitingCount.coerceAtLeast(0) else 0

    // Companion mode gracefully falls back to clean Minimal Gallery when 0 authorized items exist or Nightstand Amber is active.
    val hasCompanionItems = effectiveUsage.isNotEmpty() || effectiveTasks.isNotEmpty()
    val showCompanion = !minimal && !inNightAmber && hasCompanionItems
    val showMusicDock = !inNightAmber && music.available && music.track.isNotEmpty()

    val toggleNightAction: () -> Unit = {
        val next = !inNightAmber
        sessionNightOverride = next
        if (onToggleNightAmber != null) {
            onToggleNightAmber()
        } else {
            storedNightAmber = next
            LockModeStore.saveNightAmber(context, next)
        }
    }

    BoxWithConstraints(
        Modifier
            .fillMaxSize()
            .background(chrome.bg)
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
                    if (!dragged) onDismiss()
                }
            }
            .testTag("lock-screen"),
    ) {
        val wideLayout = maxWidth >= 600.dp
        val galleryFolio = maxWidth >= 740.dp && maxHeight >= 520.dp
        val rawClockSp = when {
            galleryFolio -> 88f
            wideLayout -> 92f
            else -> 74f
        }
        val cappedClockScale = fontScale.coerceAtMost(1.12f)
        val clockSize: TextUnit = (rawClockSp * (cappedClockScale / fontScale)).sp
        val sublineSize: TextUnit = (if (galleryFolio) 17f else 15f).let { base ->
            (base * (fontScale.coerceAtMost(1.20f) / fontScale)).sp
        }
        val cueSize: TextUnit = (13.5f * (fontScale.coerceAtMost(1.20f) / fontScale)).sp

        val hPad = when {
            galleryFolio -> 64.dp
            wideLayout -> 44.dp
            else -> 28.dp
        }
        val vPadTop = if (wideLayout) 44.dp else 64.dp
        val vPadBottom = when {
            showMusicDock -> 108.dp
            wideLayout -> 44.dp
            else -> 48.dp
        }

        if (withPhoto && !inNightAmber) {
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
                        0.40f to chrome.veilMid,
                        0.72f to chrome.veilBottom.copy(alpha = 0.56f),
                        1f to chrome.veilBottom,
                    ),
                ),
            )
            Box(
                Modifier.fillMaxSize().background(
                    Brush.horizontalGradient(
                        0f to chrome.veilSide,
                        0.46f to Color.Transparent,
                        1f to Color.Black.copy(alpha = 0.28f),
                    ),
                ),
            )
        }

        // Corner frameless controls: minimal gallery <-> companion toggle + Nightstand Amber toggle
        Row(
            Modifier
                .align(Alignment.TopEnd)
                .padding(top = if (wideLayout) 28.dp else 36.dp, end = hPad),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (!withPhoto) {
                Row(
                    Modifier
                        .heightIn(min = 40.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .background(if (inNightAmber) NightAmberInk.copy(alpha = 0.16f) else Color.Transparent)
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = toggleNightAction,
                        )
                        .padding(horizontal = 12.dp, vertical = 8.dp)
                        .testTag("lock-night-amber-toggle"),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(
                        imageVector = Icons.Outlined.Bedtime,
                        contentDescription = if (inNightAmber) "退出红珀护眼" else "红珀护眼",
                        tint = chrome.meta,
                        modifier = Modifier.size(16.dp),
                    )
                    Text(
                        if (inNightAmber) "红珀" else "夜灯",
                        color = chrome.meta,
                        fontSize = cueSize,
                        fontWeight = FontWeight.Medium,
                        fontFamily = lockSans,
                        maxLines = 1,
                    )
                }
            }
            Box(
                Modifier
                    .size(44.dp)
                    .clip(CircleShape)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = onToggleMinimal,
                    )
                    .testTag("lock-minimal-toggle"),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = if (minimal) Icons.Outlined.Layers else Icons.Outlined.LayersClear,
                    contentDescription = if (minimal) "切换至桌边伴侣" else "切换至极简画框",
                    tint = chrome.meta,
                    modifier = Modifier.size(20.dp),
                )
            }
        }

        val clockText = DisplayAmbient.standbyClockText(clockYear, clock)
        val sublineText = DisplayAmbient.standbySubline(
            year = clockYear,
            clock = clock,
            date = airDate(date),
            weekday = weekday,
            weather = weather,
            offline = authorized && offline,
        )

        if (!showCompanion) {
            // Minimal Gallery / Nightstand Amber layout (>= 72% negative space)
            Box(
                Modifier
                    .fillMaxSize()
                    .padding(start = hPad, end = hPad, top = vPadTop, bottom = vPadBottom),
                contentAlignment = if (galleryFolio) Alignment.TopStart else Alignment.CenterStart,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(18.dp)) {
                    LockTimepiece(
                        clockText = clockText,
                        sublineText = sublineText,
                        battery = battery,
                        hideBattery = hideBattery || inNightAmber,
                        clockSize = clockSize,
                        sublineSize = sublineSize,
                        chrome = chrome,
                        onClick = onClock,
                    )
                    LockPresenceCue(
                        waitingCount = effectiveWaiting,
                        unreadCount = effectiveUnread,
                        cueSize = cueSize,
                        chrome = chrome,
                        onClick = onOpenTasks,
                    )
                }
            }
        } else if (galleryFolio) {
            // Gallery Folio (vivo X Fold 6 unfolded inner screen / tablet / smart display):
            // Upper-left timepiece, bottom-left <=2 narrow quota bars, >=28% central Art Gap, bottom-right frameless pulse.
            Row(
                Modifier
                    .fillMaxSize()
                    .padding(start = hPad, end = hPad, top = vPadTop, bottom = vPadBottom),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.Top,
            ) {
                Column(
                    Modifier.weight(0.38f).fillMaxHeight(),
                    verticalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        LockTimepiece(
                            clockText = clockText,
                            sublineText = sublineText,
                            battery = battery,
                            hideBattery = hideBattery,
                            clockSize = clockSize,
                            sublineSize = sublineSize,
                            chrome = chrome,
                            onClick = onClock,
                        )
                        LockPresenceCue(
                            waitingCount = effectiveWaiting,
                            unreadCount = effectiveUnread,
                            cueSize = cueSize,
                            chrome = chrome,
                            onClick = onOpenTasks,
                        )
                    }
                    if (effectiveUsage.isNotEmpty()) {
                        LockUsagePanel(
                            usage = effectiveUsage,
                            chrome = chrome,
                            cueSize = cueSize,
                            maxWidth = 280.dp,
                            onClick = onOpenUsage,
                        )
                    }
                }
                Spacer(Modifier.weight(0.28f))
                Column(
                    Modifier.weight(0.34f).fillMaxHeight(),
                    verticalArrangement = Arrangement.Bottom,
                    horizontalAlignment = Alignment.End,
                ) {
                    if (effectiveTasks.isNotEmpty()) {
                        LockTaskPanel(
                            tasks = effectiveTasks,
                            chrome = chrome,
                            cueSize = cueSize,
                            onClick = onOpenTasks,
                        )
                    }
                }
            }
        } else if (wideLayout) {
            // StandBy Dock / Half-Fold Tent Landscape (58% timepiece left, 42% companion right)
            Row(
                Modifier
                    .fillMaxSize()
                    .padding(start = hPad, end = hPad, top = vPadTop, bottom = vPadBottom),
                horizontalArrangement = Arrangement.spacedBy(32.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(
                    Modifier.weight(0.58f),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    LockTimepiece(
                        clockText = clockText,
                        sublineText = sublineText,
                        battery = battery,
                        hideBattery = hideBattery,
                        clockSize = clockSize,
                        sublineSize = sublineSize,
                        chrome = chrome,
                        onClick = onClock,
                    )
                    LockPresenceCue(
                        waitingCount = effectiveWaiting,
                        unreadCount = effectiveUnread,
                        cueSize = cueSize,
                        chrome = chrome,
                        onClick = onOpenTasks,
                    )
                }
                Column(
                    Modifier.weight(0.42f),
                    verticalArrangement = Arrangement.spacedBy(18.dp),
                ) {
                    if (effectiveUsage.isNotEmpty()) {
                        LockUsagePanel(
                            usage = effectiveUsage,
                            chrome = chrome,
                            cueSize = cueSize,
                            maxWidth = 320.dp,
                            onClick = onOpenUsage,
                        )
                    }
                    if (effectiveTasks.isNotEmpty()) {
                        LockTaskPanel(
                            tasks = effectiveTasks,
                            chrome = chrome,
                            cueSize = cueSize,
                            onClick = onOpenTasks,
                        )
                    }
                }
            }
        } else {
            // Narrow Portrait Companion (explicit standby entry on cover/phone screen)
            Column(
                Modifier
                    .fillMaxSize()
                    .padding(start = hPad, end = hPad, top = vPadTop, bottom = vPadBottom),
                verticalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    LockTimepiece(
                        clockText = clockText,
                        sublineText = sublineText,
                        battery = battery,
                        hideBattery = hideBattery,
                        clockSize = clockSize,
                        sublineSize = sublineSize,
                        chrome = chrome,
                        onClick = onClock,
                    )
                    LockPresenceCue(
                        waitingCount = effectiveWaiting,
                        unreadCount = effectiveUnread,
                        cueSize = cueSize,
                        chrome = chrome,
                        onClick = onOpenTasks,
                    )
                }
                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    if (effectiveUsage.isNotEmpty()) {
                        LockUsagePanel(
                            usage = effectiveUsage,
                            chrome = chrome,
                            cueSize = cueSize,
                            maxWidth = 360.dp,
                            onClick = onOpenUsage,
                        )
                    }
                    if (effectiveTasks.isNotEmpty()) {
                        LockTaskPanel(
                            tasks = effectiveTasks,
                            chrome = chrome,
                            cueSize = cueSize,
                            onClick = onOpenTasks,
                        )
                    }
                }
            }
        }

        if (showMusicDock) {
            LockDock(
                music = music,
                frame = frame,
                chrome = chrome,
                onToggleMusic = onToggleMusic,
                onNextTrack = onNextTrack,
                modifier = Modifier.align(Alignment.BottomStart).fillMaxWidth(),
            )
        }
    }
}

@Composable
internal fun rememberLockBattery(): DisplayAmbient.LockBattery {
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

internal fun parseLockBattery(intent: Intent?): DisplayAmbient.LockBattery {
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
    "charging" -> chrome.meta
    "low" -> chrome.warnAmber
    else -> chrome.meta
}

@Composable
private fun LockTimepiece(
    clockText: String,
    sublineText: String,
    battery: DisplayAmbient.LockBattery,
    hideBattery: Boolean,
    clockSize: TextUnit,
    sublineSize: TextUnit,
    chrome: LockChrome,
    onClick: () -> Unit,
) {
    Column(
        Modifier.clickable(
            interactionSource = remember { MutableInteractionSource() },
            indication = null,
            onClick = onClick,
        ),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            text = clockText,
            color = chrome.ink,
            fontSize = clockSize,
            fontWeight = FontWeight.Light,
            letterSpacing = (-1.8).sp,
            fontFamily = lockLight,
            maxLines = 1,
            softWrap = false,
            style = TextStyle(fontFeatureSettings = "tnum"),
            modifier = Modifier.testTag("lock-clock"),
        )
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (sublineText.isNotEmpty()) {
                Text(
                    text = sublineText,
                    color = chrome.meta,
                    fontSize = sublineSize,
                    fontWeight = FontWeight.Normal,
                    letterSpacing = 0.6.sp,
                    fontFamily = lockSans,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false).testTag("lock-meta"),
                )
            }
            if (battery.visible && !hideBattery) {
                if (sublineText.isNotEmpty()) {
                    Text(
                        text = " · ",
                        color = chrome.meta,
                        fontSize = sublineSize,
                        fontFamily = lockSans,
                    )
                }
                Text(
                    text = battery.text,
                    color = lockBatteryColor(battery, chrome),
                    fontSize = sublineSize,
                    fontFamily = lockSans,
                    maxLines = 1,
                    style = TextStyle(fontFeatureSettings = "tnum"),
                    modifier = Modifier.testTag("lock-battery"),
                )
            }
        }
    }
}

@Composable
private fun LockPresenceCue(
    waitingCount: Int,
    unreadCount: Int,
    cueSize: TextUnit,
    chrome: LockChrome,
    onClick: () -> Unit,
) {
    if (waitingCount <= 0 && unreadCount <= 0) return
    val isActionRequired = waitingCount > 0
    val pillFill = when {
        chrome.nightAmber && isActionRequired -> NightAmberInk.copy(alpha = 0.20f)
        chrome.nightAmber -> NightAmberInk.copy(alpha = 0.12f)
        isActionRequired -> SolidCopperAction
        else -> chrome.panel
    }
    val pillText = when {
        chrome.nightAmber -> NightAmberInk
        isActionRequired -> Color.White
        else -> chrome.ink
    }
    Row(
        Modifier
            .heightIn(min = 44.dp)
            .clip(RoundedCornerShape(999.dp))
            .background(pillFill)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            )
            .padding(horizontal = 18.dp, vertical = 10.dp)
            .testTag("lock-unread"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        if (isActionRequired) {
            Text(
                text = "● 等待你确认 · $waitingCount",
                color = pillText,
                fontSize = cueSize,
                fontWeight = FontWeight.Medium,
                fontFamily = lockSans,
                maxLines = 1,
                style = TextStyle(fontFeatureSettings = "tnum"),
            )
        } else {
            Text(
                text = "⟋",
                color = if (chrome.nightAmber) NightAmberInk else BrandCopperDark,
                fontSize = cueSize,
                fontWeight = FontWeight.SemiBold,
                fontFamily = lockSans,
                maxLines = 1,
            )
            Text(
                text = "$unreadCount 项待查看",
                color = pillText,
                fontSize = cueSize,
                fontWeight = FontWeight.Medium,
                fontFamily = lockSans,
                maxLines = 1,
                style = TextStyle(fontFeatureSettings = "tnum"),
            )
        }
    }
}

@Composable
private fun LockUsagePanel(
    usage: List<DisplayAmbient.SaverRow>,
    chrome: LockChrome,
    cueSize: TextUnit,
    maxWidth: Dp,
    onClick: () -> Unit,
) {
    Column(
        Modifier
            .widthIn(max = maxWidth)
            .fillMaxWidth()
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            )
            .padding(vertical = 4.dp)
            .testTag("lock-usage"),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        usage.forEach { row ->
            LockUsageRow(row = row, chrome = chrome, cueSize = cueSize)
        }
    }
}

@Composable
private fun LockUsageRow(row: DisplayAmbient.SaverRow, chrome: LockChrome, cueSize: TextUnit) {
    val token = row.item.value.optString("metric") == "token_count"
    val rawPercent = if (token || row.item.value.isNull("value")) Double.NaN else row.item.value.optDouble("value", Double.NaN)
    val percent = rawPercent.takeIf { it.isFinite() && it >= 0.0 }
    val stale = UsageText.stale(row.item)
    val isWarning = percent != null && percent >= DisplayAmbient.quotaWarnPercent
    val barTone = when {
        stale -> chrome.meta.copy(alpha = 0.55f)
        isWarning -> QuotaWarnAmber
        else -> chrome.secondary.copy(alpha = 0.68f)
    }
    val baseTitle = DisplayAmbient.joinMeta(row.name, row.account, if (stale) "旧" else "")
    val valueText = when {
        token -> UsageText.label(row.item).takeIf { it != "未知" } ?: "—"
        percent == null -> "—"
        else -> "${percent.toInt()}%"
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            AgentMark(row.id, row.name, 18.dp, onDark = true)
            Text(
                text = baseTitle,
                color = if (stale) chrome.meta else chrome.secondary,
                fontSize = cueSize,
                fontFamily = lockSans,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Text(
                text = valueText,
                color = when {
                    stale -> chrome.meta
                    isWarning -> QuotaWarnAmber
                    else -> chrome.ink
                },
                fontSize = cueSize,
                fontWeight = FontWeight.Medium,
                fontFamily = lockSans,
                maxLines = 1,
                style = TextStyle(fontFeatureSettings = "tnum"),
            )
        }
        if (!token) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .height(3.dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(chrome.track),
            ) {
                if (percent != null && percent > 0.0) {
                    Box(
                        Modifier
                            .fillMaxHeight()
                            .fillMaxWidth((percent.toFloat() / 100f).coerceIn(0.02f, 1f))
                            .background(barTone),
                    )
                }
            }
        }
    }
}

@Composable
private fun LockTaskPanel(
    tasks: List<DisplayAmbient.LockTask>,
    chrome: LockChrome,
    cueSize: TextUnit,
    onClick: () -> Unit,
) {
    Column(
        Modifier
            .widthIn(max = 360.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(chrome.radius))
            .background(chrome.panel)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            )
            .padding(horizontal = 20.dp, vertical = 16.dp)
            .testTag("lock-tasks"),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        tasks.forEach { task ->
            LockTaskRow(task = task, chrome = chrome, cueSize = cueSize)
        }
    }
}

@Composable
private fun LockTaskRow(task: DisplayAmbient.LockTask, chrome: LockChrome, cueSize: TextUnit) {
    val requiresAttention = task.status in setOf("needs_attention", "waiting", "waiting_user", "needs_confirmation")
    val tone = when {
        requiresAttention -> BrandCopperDark
        task.status == "completed" -> chrome.meta
        else -> chrome.secondary
    }
    Row(
        Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        AgentMark(task.source, task.source, 18.dp, onDark = true)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                text = if (requiresAttention) "来自 ${UsageBoard.displayName(task.source)} · 等待你确认" else task.name,
                color = chrome.ink,
                fontSize = cueSize,
                fontWeight = FontWeight.Medium,
                fontFamily = lockSans,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            val sub = DisplayAmbient.joinMeta(
                if (requiresAttention) task.name else task.detail,
                DisplayTime.relative(task.observedAt),
            )
            if (sub.isNotEmpty()) {
                Text(
                    text = sub,
                    color = chrome.meta,
                    fontSize = cueSize,
                    fontFamily = lockSans,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Text(
            text = task.statusLabel,
            color = tone,
            fontSize = cueSize,
            fontWeight = FontWeight.Medium,
            fontFamily = lockSans,
            maxLines = 1,
        )
    }
}

@Composable
private fun LockDock(
    music: DisplayMusicStatus,
    frame: Int,
    chrome: LockChrome,
    onToggleMusic: () -> Unit,
    onNextTrack: () -> Unit,
    modifier: Modifier,
) {
    Row(
        modifier
            .height(76.dp)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = {},
            )
            .padding(horizontal = 44.dp)
            .testTag("lock-nowplaying"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Row(
            Modifier
                .weight(1f)
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = onToggleMusic,
                ),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            LockEq(playing = music.playing, frame = frame, color = chrome.meta)
            Column(Modifier.weight(1f).padding(end = 12.dp)) {
                Text(
                    DisplayAmbient.trackTitle(music.track).ifEmpty { music.status },
                    color = chrome.secondary,
                    fontSize = 15.sp,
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
                    fontSize = 13.sp,
                    fontFamily = lockSans,
                    maxLines = 1,
                )
            }
        }
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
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
