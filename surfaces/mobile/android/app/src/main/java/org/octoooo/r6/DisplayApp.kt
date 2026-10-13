package org.octoooo.r6

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.DeviceFontFamilyName
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private const val PAGE_LIMIT = 16
private val platformSans = FontFamily(Font(DeviceFontFamilyName("sans-serif")))
private val bg = Color(0xFF0B0C0E)
private val card = Color(0xFF121418)
private val ink = Color(0xFFE8EAED)
private val secondary = Color(0xFFA7B0BB)
private val meta = Color(0xFF909BA7)
private val quiet = Color(0xFF626E7B)
private val line = Color(0xFF272D34)
private val track = Color(0xFF282F39)
private val blue = Color(0xFF6EA8FE)
private val amber = Color(0xFFD4A017)
private val danger = Color(0xFFD46565)
private val staleBar = Color(0xFF657185)
private val staleText = Color(0xFF939EAB)
private val buttonFill = Color(0xFF1B2C40)
private val buttonText = Color(0xFFC4D9F3)

private fun hhmm(iso: String): String = try {
    Instant.parse(iso).atZone(ZoneId.systemDefault()).toLocalTime().format(DateTimeFormatter.ofPattern("HH:mm"))
} catch (_: Exception) {
    iso.ifBlank { "—" }
}

private fun activityClosed(item: SyncItem): Boolean {
    val status = item.value.optString("status")
    return status == "read" || status == "dismissed" || !item.value.isNull("read_at")
}

private fun usagePercent(item: SyncItem): Double? {
    if (item.value.isNull("value")) return null
    val value = item.value.optDouble("value", Double.NaN)
    return value.takeIf { it.isFinite() }
}

private fun windowRank(item: SyncItem): Int {
    val window = item.value.optString("window")
    return when {
        window == "primary" -> 0
        window == "secondary" -> 1
        window == "tertiary" -> 2
        window.startsWith("extra:") -> 10
        else -> 5
    }
}

private fun isExtraWindow(item: SyncItem) = item.value.optString("window").startsWith("extra:")

private fun usageGroups(items: List<SyncItem>): List<Pair<String, List<SyncItem>>> {
    return items.groupBy { it.value.optString("provider", "订阅") }
        .map { (name, windows) ->
            name to windows.sortedWith(compareBy<SyncItem> { windowRank(it) }.thenBy { UsageText.windowName(it) })
        }
}

private fun providerLabel(raw: String) = raw.replaceFirstChar { if (it.isLowerCase()) it.titlecase() else it.toString() }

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
) {
    val state by client.state.collectAsStateWithLifecycle()
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var endpoint by rememberSaveable { mutableStateOf(client.rememberedEndpoint()) }
    var selected by rememberSaveable { mutableStateOf<String?>(null) }
    var history by rememberSaveable { mutableStateOf(false) }
    var page by rememberSaveable { mutableIntStateOf(0) }
    var pairingToSettings by rememberSaveable { mutableStateOf(false) }
    var clearArmed by rememberSaveable { mutableStateOf(false) }
    var clock by remember { mutableStateOf(LocalTime.now()) }
    LaunchedEffect(Unit) {
        while (true) {
            clock = LocalTime.now()
            delay(15_000)
        }
    }
    LaunchedEffect(state.connected) {
        if (state.connected) {
            pairingToSettings = false
            if (endpoint.isBlank()) endpoint = client.rememberedEndpoint()
        }
    }
    val activities = state.items.filter { it.kind == "activity" }
    val visible = if (history) activities else activities.filter { !activityClosed(it) }
    val pages = if (visible.isEmpty()) 1 else (visible.size + PAGE_LIMIT - 1) / PAGE_LIMIT
    val safePage = page.coerceIn(0, pages - 1)
    val slice = visible.drop(safePage * PAGE_LIMIT).take(PAGE_LIMIT)
    val unread = activities.filter { !activityClosed(it) }
    val usage = state.items.filter { it.kind == "usage" }
    val sources = state.items.filter { it.kind == "source" }
    val selectedItem = activities.firstOrNull { it.id == selected }
    val pairingScreen = !state.connected && !pairingToSettings
    val detailScreen = state.connected && selectedItem != null
    val showNav = !pairingScreen && !detailScreen
    Box(Modifier.fillMaxSize().background(bg)) {
        Column(Modifier.fillMaxSize()) {
            DisplayHeader(state, clock)
            Box(Modifier.weight(1f).fillMaxWidth()) {
                when {
                    pairingScreen -> PairingPane(
                        state = state,
                        onPair = {
                            if (endpoint.isBlank()) pairingToSettings = true
                            else client.connect(endpoint)
                        },
                        onSettings = { pairingToSettings = true; tab = 2 },
                    )
                    detailScreen -> DetailPane(
                        client = client,
                        state = state,
                        item = selectedItem,
                        onClose = { selected = null },
                    )
                    !state.connected || tab == 2 -> SettingsPane(
                        state = state,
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
                    )
                    tab == 1 -> InboxPane(
                        unread = unread,
                        slice = slice,
                        sources = sources,
                        history = history,
                        page = safePage,
                        pages = pages,
                        onOpen = { selected = it },
                        onFirst = { page = 0; client.refresh() },
                        onNext = { if (safePage < pages - 1) page = safePage + 1 },
                        onHistory = { history = true; page = 0 },
                        onUnread = { history = false; page = 0 },
                    )
                    else -> UsagePane(usage, state.scopes)
                }
            }
            if (showNav) {
                DisplayNav(
                    tab = if (!state.connected) 2 else tab,
                    unread = unread.size,
                    connected = state.connected,
                    onSelect = { index ->
                        if (!state.connected && index != 2) {
                            pairingToSettings = false
                        } else {
                            tab = index
                            if (index != 1) selected = null
                        }
                    },
                )
            }
        }
        state.error?.let { message ->
            AlertDialog(
                onDismissRequest = { client.clearError() },
                title = { Text("请求未完成") },
                text = { Text(message) },
                confirmButton = { TextButton(onClick = { client.clearError() }) { Text("知道了") } },
            )
        }
    }
}

@Composable
private fun DisplayHeader(state: SurfaceState, clock: LocalTime) {
    Row(
        Modifier.fillMaxWidth().height(76.dp).padding(horizontal = 43.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("ANYVIA", color = secondary, fontSize = 20.sp, letterSpacing = 3.1.sp, fontFamily = platformSans)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(23.dp)) {
            Text(headerStatus(state), color = meta, fontSize = 15.sp, fontFamily = platformSans, modifier = Modifier.testTag("connection-status"))
            Box(Modifier.width(1.dp).height(20.dp).background(line))
            Text(
                clock.format(DateTimeFormatter.ofPattern("HH:mm")),
                color = ink,
                fontSize = 25.sp,
                letterSpacing = (-0.8).sp,
                fontFamily = platformSans,
                modifier = Modifier.testTag("display-clock"),
            )
        }
    }
    Box(Modifier.fillMaxWidth().padding(horizontal = 43.dp).height(1.dp).background(line))
}

@Composable
private fun DisplayNav(tab: Int, unread: Int, connected: Boolean, onSelect: (Int) -> Unit) {
    Box(Modifier.fillMaxWidth().height(88.dp).padding(horizontal = 43.dp)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(line))
        Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
            listOf("用量", "事项", "设置").forEachIndexed { index, label ->
                val selected = tab == index
                Box(
                    Modifier.width(144.dp).height(76.dp).testTag("tab-$index").clickable { onSelect(index) },
                    contentAlignment = Alignment.Center,
                ) {
                    Text(label, color = if (selected) ink else quiet, fontSize = 21.sp, fontFamily = platformSans)
                    if (index == 1 && unread > 0 && connected) {
                        Text(
                            unread.toString(),
                            color = secondary,
                            fontSize = 11.sp,
                            fontFamily = platformSans,
                            modifier = Modifier.align(Alignment.TopCenter).padding(start = 52.dp, top = 16.dp),
                        )
                    }
                    if (selected) {
                        Box(Modifier.align(Alignment.BottomCenter).padding(bottom = 11.dp).width(28.dp).height(2.dp).background(blue))
                    }
                }
            }
        }
    }
}

@Composable
private fun PageHeading(title: String, note: String = "") {
    Row(
        Modifier.fillMaxWidth().height(93.dp).padding(horizontal = 43.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, color = ink, fontSize = 28.sp, fontWeight = FontWeight.Medium, letterSpacing = (-0.5).sp, fontFamily = platformSans)
        if (note.isNotEmpty()) Text(note, color = quiet, fontSize = 15.sp, fontFamily = platformSans)
    }
}

@Composable
private fun QuietAction(label: String, enabled: Boolean = true, tag: String? = null, onClick: () -> Unit) {
    val modifier = Modifier.heightIn(min = 48.dp).then(if (tag != null) Modifier.testTag(tag) else Modifier)
    Text(
        label,
        color = if (enabled) secondary else quiet.copy(alpha = 0.65f),
        fontSize = 18.sp,
        fontFamily = platformSans,
        modifier = modifier.clickable(enabled = enabled, onClick = onClick),
    )
}

@Composable
private fun PairingPane(state: SurfaceState, onPair: () -> Unit, onSettings: () -> Unit) {
    val code = state.pairingCode
    Column(Modifier.fillMaxSize().padding(horizontal = 43.dp)) {
        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(if (code != null) "配对码" else "未连接", color = secondary, fontSize = 19.sp, fontFamily = platformSans)
                Spacer(Modifier.height(36.dp))
                Text(
                    if (code != null) formatPairingCode(code) else "— — —",
                    color = ink,
                    fontSize = 116.sp,
                    fontWeight = FontWeight.Light,
                    letterSpacing = (-4).sp,
                    fontFamily = platformSans,
                    modifier = Modifier.testTag("pairing-code"),
                )
                Box(Modifier.padding(top = 46.dp, bottom = 29.dp).width(64.dp).height(2.dp).background(staleBar.copy(alpha = 0.65f)))
                Text("到电脑核对，只批查看", color = secondary, fontSize = 24.sp, fontFamily = platformSans)
                Spacer(Modifier.height(38.dp))
                if (code != null) {
                    Text("等待电脑确认", color = quiet, fontSize = 16.sp, fontFamily = platformSans)
                } else {
                    Text("本机未配对", color = quiet, fontSize = 16.sp, fontFamily = platformSans)
                    Box(
                        Modifier.padding(top = 21.dp).clip(RoundedCornerShape(7.dp)).background(buttonFill).heightIn(min = 48.dp).clickable(onClick = onPair).testTag("pair").padding(horizontal = 24.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text("请求配对", color = buttonText, fontSize = 17.sp, fontFamily = platformSans)
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth().height(56.dp), verticalAlignment = Alignment.CenterVertically) {
            QuietAction("连接设置", tag = "endpoint") { onSettings() }
            Spacer(Modifier.weight(1f))
            Text("智慧屏", color = quiet, fontSize = 17.sp, fontFamily = platformSans)
            Spacer(Modifier.weight(1f))
            Box(Modifier.width(72.dp))
        }
    }
}

@Composable
private fun UsagePane(usage: List<SyncItem>, scopes: Set<String>) {
    val groups = usageGroups(usage)
    val stale = usage.any { UsageText.stale(it) }
    Column(Modifier.fillMaxSize()) {
        PageHeading("用量", if (usage.isEmpty()) "" else if (stale) "已用 · 已过期" else "已用")
        if (usage.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(horizontal = 73.dp), contentAlignment = Alignment.Center) {
                Text(
                    if ("quota:view" in scopes) "暂无已授权用量" else "未授予用量查看权限",
                    color = ink,
                    fontSize = 34.sp,
                    fontWeight = FontWeight.Light,
                    fontFamily = platformSans,
                    modifier = Modifier.testTag("empty-usage"),
                )
            }
            return
        }
        val total = groups.sumOf { it.second.size }
        val dense = groups.size >= 3 && total >= 8
        Box(Modifier.weight(1f).fillMaxWidth().padding(horizontal = 43.dp, vertical = 0.dp)) {
            when {
                dense -> Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    groups.take(3).forEach { (name, windows) ->
                        ProviderCard(name, windows, dense = true, modifier = Modifier.weight(1f).fillMaxHeight())
                    }
                }
                groups.size >= 2 -> Row(Modifier.fillMaxSize(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    ProviderCard(groups[0].first, groups[0].second, modifier = Modifier.weight(1.72f).fillMaxHeight())
                    Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        groups.drop(1).forEach { (name, windows) ->
                            ProviderCard(name, windows, modifier = Modifier.weight(1f).fillMaxWidth())
                        }
                    }
                }
                else -> ProviderCard(groups[0].first, groups[0].second, modifier = Modifier.fillMaxSize())
            }
        }
    }
}

@Composable
private fun ProviderCard(name: String, windows: List<SyncItem>, dense: Boolean = false, modifier: Modifier = Modifier) {
    Column(
        modifier.clip(RoundedCornerShape(14.dp)).background(card).padding(horizontal = if (dense) 24.dp else 30.dp, vertical = 22.dp).verticalScroll(rememberScrollState()),
    ) {
        Text(providerLabel(name), color = secondary, fontSize = if (dense) 26.sp else 28.sp, fontWeight = FontWeight.Light, fontFamily = platformSans)
        windows.forEachIndexed { index, item ->
            QuotaRow(item, primary = index == 0, extra = isExtraWindow(item), dense = dense)
        }
    }
}

@Composable
private fun QuotaRow(item: SyncItem, primary: Boolean, extra: Boolean, dense: Boolean) {
    val percent = usagePercent(item)
    val stale = UsageText.stale(item)
    val tone = when {
        stale -> staleBar
        percent != null && percent >= 100 -> danger
        percent != null && percent > 90 -> amber
        else -> blue
    }
    val titleColor = if (stale) staleText else if (extra) secondary else ink
    val valueColor = when {
        stale -> staleText
        percent == null -> secondary
        percent > 90 -> tone
        else -> ink
    }
    val titleSize = when {
        extra && dense -> 19.sp
        extra -> 20.sp
        dense -> 22.sp
        primary -> 24.sp
        else -> 22.sp
    }
    val valueSize = when {
        extra && dense -> 25.sp
        extra -> 29.sp
        dense && !primary -> 27.sp
        dense -> 32.sp
        primary -> 42.sp
        else -> 34.sp
    }
    val unitSize = when {
        extra -> 16.sp
        primary && !dense -> 21.sp
        else -> 18.sp
    }
    Column(
        Modifier.fillMaxWidth().padding(top = if (primary) 18.dp else if (dense) 10.dp else 18.dp, start = if (extra && dense) 12.dp else 0.dp),
    ) {
        if (!primary) Box(Modifier.fillMaxWidth().height(1.dp).background(line))
        if (!primary) Spacer(Modifier.height(if (dense) 10.dp else 18.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(UsageText.windowName(item), color = titleColor, fontSize = titleSize, fontFamily = platformSans, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.testTag("usage-window"))
                if (stale) Text("已过期", color = quiet, fontSize = if (dense) 12.sp else 13.sp, fontFamily = platformSans)
            }
            if (percent == null) {
                Text("—", color = valueColor, fontSize = 40.sp, fontWeight = FontWeight.Light, fontFamily = platformSans, modifier = Modifier.testTag("usage-value"))
            } else {
                Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.testTag("usage-value")) {
                    Text("${percent.toInt()}", color = valueColor, fontSize = valueSize, fontWeight = FontWeight.Light, letterSpacing = (-1.5).sp, fontFamily = platformSans)
                    Text("%", color = valueColor, fontSize = unitSize, fontFamily = platformSans, modifier = Modifier.padding(bottom = 2.dp, start = 4.dp))
                }
            }
        }
        if (percent != null) {
            QuotaBar(percent.toFloat() / 100f, tone, height = if (extra) 3.dp else if (primary && !dense) 6.dp else 4.dp)
        }
        Row(Modifier.fillMaxWidth().padding(top = if (dense) 8.dp else 15.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(UsageText.resetCountdown(item).ifEmpty { "重置 —" }, color = meta, fontSize = if (dense) 14.sp else 16.sp, fontFamily = platformSans, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("采样 ${hhmm(item.value.optString("observed_at"))}", color = meta, fontSize = if (dense) 14.sp else 16.sp, fontFamily = platformSans)
        }
    }
}

@Composable
private fun QuotaBar(fill: Float, color: Color, height: Dp) {
    Box(Modifier.fillMaxWidth().padding(top = 12.dp).height(height).clip(RoundedCornerShape(50)).background(track)) {
        Box(Modifier.fillMaxHeight().fillMaxWidth(fill.coerceIn(0f, 1f)).background(color))
    }
}

@Composable
private fun InboxPane(
    unread: List<SyncItem>,
    slice: List<SyncItem>,
    sources: List<SyncItem>,
    history: Boolean,
    page: Int,
    pages: Int,
    onOpen: (String) -> Unit,
    onFirst: () -> Unit,
    onNext: () -> Unit,
    onHistory: () -> Unit,
    onUnread: () -> Unit,
) {
    Column(Modifier.fillMaxSize()) {
        PageHeading("事项")
        Column(Modifier.weight(1f).fillMaxWidth().padding(horizontal = 43.dp)) {
            if (unread.isNotEmpty()) {
                Row(
                    Modifier.fillMaxWidth().height(126.dp).clip(RoundedCornerShape(16.dp)).background(card).padding(horizontal = 30.dp).testTag("attention-banner"),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(unread.size.toString(), color = ink, fontSize = 91.sp, fontWeight = FontWeight.Light, letterSpacing = (-5).sp, fontFamily = platformSans)
                    Text("未读事项", color = secondary, fontSize = 23.sp, fontFamily = platformSans, modifier = Modifier.padding(start = 24.dp))
                    Spacer(Modifier.weight(1f))
                    Text("最近一条 ${hhmm(unread.first().value.optString("created_at"))}", color = meta, fontSize = 18.sp, fontFamily = platformSans)
                }
            }
            Column(Modifier.weight(1f).padding(horizontal = 30.dp)) {
                if (slice.isEmpty()) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Box(Modifier.width(40.dp).height(2.dp).background(line))
                            Text(
                                if (history) "当前没有历史事项" else "当前没有未读事项",
                                color = ink,
                                fontSize = 34.sp,
                                fontWeight = FontWeight.Light,
                                fontFamily = platformSans,
                                modifier = Modifier.padding(top = 31.dp),
                            )
                        }
                    }
                } else {
                    Column(Modifier.verticalScroll(rememberScrollState())) {
                        slice.forEach { item ->
                            val closed = activityClosed(item)
                            Box(Modifier.fillMaxWidth().height(1.dp).background(line))
                            Row(
                                Modifier.fillMaxWidth().heightIn(min = 63.dp).clickable { onOpen(item.id) }.testTag("activity-${item.id}"),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                if (!closed) {
                                    Box(Modifier.width(2.dp).height(12.dp).background(secondary))
                                    Spacer(Modifier.width(18.dp))
                                }
                                Text(
                                    item.value.optString("title", "有事项待查看"),
                                    color = if (closed) meta else ink,
                                    fontSize = 23.sp,
                                    fontFamily = platformSans,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f),
                                )
                                Text(hhmm(item.value.optString("created_at")), color = meta, fontSize = 20.sp, fontFamily = platformSans)
                            }
                        }
                    }
                }
            }
            if (sources.isNotEmpty()) {
                sources.forEach { item ->
                    Row(
                        Modifier.fillMaxWidth().height(61.dp).clip(RoundedCornerShape(15.dp)).background(card).padding(horizontal = 30.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        Text("来源观察", color = secondary, fontSize = 18.sp, fontFamily = platformSans)
                        Text("·", color = quiet, fontSize = 15.sp)
                        Text(sourceLabel(item.value.optString("status")), color = secondary, fontSize = 18.sp, fontFamily = platformSans)
                        Text("·", color = quiet, fontSize = 15.sp)
                        Text("只读", color = meta, fontSize = 18.sp, fontFamily = platformSans)
                    }
                }
            }
            Row(Modifier.fillMaxWidth().height(65.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                QuietAction("刷新第一页", onClick = onFirst)
                Spacer(Modifier.width(54.dp))
                QuietAction("下一页", enabled = page + 1 < pages, onClick = onNext)
                Spacer(Modifier.weight(1f))
                QuietAction("历史", enabled = true, onClick = onHistory)
                Text(" · ", color = quiet, fontSize = 17.sp, fontFamily = platformSans)
                QuietAction("未读", onClick = onUnread)
            }
        }
    }
}

@Composable
private fun DetailPane(client: SurfaceClient, state: SurfaceState, item: SyncItem, onClose: () -> Unit) {
    val unread = item.value.isNull("read_at") && item.value.optString("status") != "read"
    Column(Modifier.fillMaxSize().padding(horizontal = 73.dp).verticalScroll(rememberScrollState())) {
        Spacer(Modifier.height(40.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("事项详情", color = meta, fontSize = 18.sp, fontFamily = platformSans)
            Text(hhmm(item.value.optString("created_at")), color = meta, fontSize = 18.sp, fontFamily = platformSans)
        }
        Text(
            item.value.optString("title", "有事项待查看"),
            color = ink,
            fontSize = 38.sp,
            fontWeight = FontWeight.Medium,
            lineHeight = 52.sp,
            fontFamily = platformSans,
            modifier = Modifier.padding(top = 48.dp),
        )
        Text(
            item.value.optString("body", "请在受信设备查看"),
            color = secondary,
            fontSize = 24.sp,
            lineHeight = 48.sp,
            fontFamily = platformSans,
            modifier = Modifier.padding(top = 42.dp),
        )
        Spacer(Modifier.height(48.dp))
        Box(Modifier.fillMaxWidth().height(1.dp).background(line))
        Text("打开不会自动已读", color = meta, fontSize = 18.sp, fontFamily = platformSans, modifier = Modifier.padding(top = 19.dp))
        Row(Modifier.padding(top = 36.dp), horizontalArrangement = Arrangement.spacedBy(26.dp), verticalAlignment = Alignment.CenterVertically) {
            val canRead = !client.readonly && "activity:read" in state.scopes
            Box(
                Modifier.width(204.dp).height(58.dp).clip(RoundedCornerShape(9.dp)).background(if (unread && canRead) buttonFill else card).then(
                    if (unread && canRead) Modifier.clickable { client.markRead(item.id) } else Modifier
                ).testTag("mark-read"),
                contentAlignment = Alignment.Center,
            ) {
                Text(if (unread) "标为已读" else "已标为已读", color = if (unread && canRead) buttonText else quiet, fontSize = 23.sp, fontFamily = platformSans)
            }
            Text("关闭", color = secondary, fontSize = 23.sp, fontFamily = platformSans, modifier = Modifier.heightIn(min = 58.dp).clickable(onClick = onClose).testTag("dismiss"))
        }
        Spacer(Modifier.height(32.dp))
    }
}

@Composable
private fun SettingsPane(
    state: SurfaceState,
    endpoint: String,
    onEndpoint: (String) -> Unit,
    onPair: () -> Unit,
    onRestore: () -> Unit,
    onClear: () -> Unit,
    onRefresh: () -> Unit,
    clearArmed: Boolean,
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
        PageHeading("设置")
        Row(Modifier.weight(1f).fillMaxWidth().padding(horizontal = 43.dp)) {
            Column(Modifier.weight(1.72f).fillMaxHeight().padding(start = 30.dp, end = 49.dp)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("连接", color = secondary, fontSize = 21.sp, fontFamily = platformSans)
                    Text(connection, color = meta, fontSize = 15.sp, fontFamily = platformSans)
                }
                Spacer(Modifier.height(39.dp))
                Text("局域网网关地址", color = secondary, fontSize = 18.sp, fontFamily = platformSans)
                BasicTextField(
                    value = endpoint,
                    onValueChange = onEndpoint,
                    singleLine = true,
                    cursorBrush = SolidColor(blue),
                    textStyle = TextStyle(color = ink, fontSize = 30.sp, fontWeight = FontWeight.Light, letterSpacing = (-1).sp, fontFamily = platformSans),
                    modifier = Modifier.fillMaxWidth().padding(top = 10.dp).testTag("endpoint-sheet"),
                    decorationBox = { inner ->
                        Column {
                            Box(Modifier.height(50.dp), contentAlignment = Alignment.BottomStart) { inner() }
                            Box(Modifier.fillMaxWidth().height(1.dp).background(if (state.status.contains("无效")) danger else staleBar))
                        }
                    },
                )
                Row(Modifier.padding(top = 28.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                    Text("请求配对", color = buttonText, fontSize = 21.sp, fontFamily = platformSans, modifier = Modifier.heightIn(min = 52.dp).clickable(onClick = onPair).testTag("pair-sheet"))
                    Box(Modifier.width(1.dp).height(20.dp).background(line))
                    QuietAction("恢复配对", onClick = onRestore)
                    Box(Modifier.width(1.dp).height(20.dp).background(line))
                    Text(
                        if (clearArmed) "确认清除" else "清除配对",
                        color = if (clearArmed) danger else secondary,
                        fontSize = 21.sp,
                        fontFamily = platformSans,
                        modifier = Modifier.heightIn(min = 52.dp).clickable(onClick = onClear),
                    )
                    Box(Modifier.width(1.dp).height(20.dp).background(line))
                    QuietAction("刷新", onClick = onRefresh)
                }
                Spacer(Modifier.weight(1f))
                Text(footnote, color = meta, fontSize = 16.sp, fontFamily = platformSans, modifier = Modifier.padding(bottom = 22.dp))
            }
            Box(Modifier.width(1.dp).fillMaxHeight().background(line))
            Column(Modifier.weight(1f).fillMaxHeight().padding(start = 45.dp, end = 30.dp)) {
                Text("关于", color = secondary, fontSize = 21.sp, fontFamily = platformSans)
                Text("Anyvia 智慧屏", color = ink, fontSize = 29.sp, fontFamily = platformSans, modifier = Modifier.padding(top = 39.dp))
                Text("1280×800", color = secondary, fontSize = 36.sp, fontWeight = FontWeight.Light, letterSpacing = (-1.4).sp, fontFamily = platformSans, modifier = Modifier.padding(top = 14.dp, bottom = 29.dp))
                Text("ambient / fixed / weak", color = meta, fontSize = 19.sp, fontFamily = platformSans)
                Box(Modifier.padding(top = 41.dp).fillMaxWidth().height(1.dp).background(line))
                Text("无回发、无批准", color = secondary, fontSize = 24.sp, fontFamily = platformSans, modifier = Modifier.padding(top = 28.dp))
            }
        }
    }
}
