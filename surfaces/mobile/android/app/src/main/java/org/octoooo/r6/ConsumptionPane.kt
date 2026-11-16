package org.octoooo.r6

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.delay
import org.json.JSONObject
import java.math.BigDecimal
import java.text.NumberFormat
import java.time.LocalDate

private fun tokenText(value: Long?): String =
    if (value == null) "—" else NumberFormat.getIntegerInstance().format(value)
private fun costText(micro: Long?): String {
    if (micro == null) return "—"
    val amount = BigDecimal(micro).movePointLeft(6).stripTrailingZeros()
    return "$" + amount.setScale(maxOf(2, amount.scale())).toPlainString()
}
private fun toolName(tool: String) = when (tool) {
    "codex" -> "Codex"; "claude" -> "Claude"; "cursor" -> "Cursor"; "antigravity" -> "Antigravity"
    "grok" -> "Grok"; "zcode" -> "Zcode"; "kimi" -> "Kimi"; "devin" -> "Devin"; "opencode" -> "OpenCode"
    else -> tool.replaceFirstChar { it.uppercase() }
}

private data class DaySlot(val day: String, val tokens: Long?, val micro: Long?)

private fun monthDay(day: String): String {
    if (day.length < 10) return ""
    return "${day.substring(5, 7).toInt()}/${day.substring(8, 10).toInt()}"
}

private fun consumptionWindow(facts: List<JSONObject>): List<DaySlot> {
    val end = facts.map { it.optString("to") }.filter { it.length == 10 }.maxOrNull()
        ?: return List(30) { DaySlot("", null, null) }
    val start = LocalDate.parse(end)
    return (30 downTo 1).map { offset ->
        val day = start.minusDays(offset.toLong()).toString()
        var tokens: Long? = null
        var micro: Long? = null
        for (fact in facts) {
            val rows = fact.optJSONArray("days") ?: continue
            for (index in 0 until rows.length()) {
                val row = rows.getJSONObject(index)
                if (row.optString("day") != day) continue
                if (!row.isNull("total_tokens")) tokens = (tokens ?: 0L) + row.getLong("total_tokens")
                val raw = if (row.isNull("reference_cost_microusd")) null else row.optString("reference_cost_microusd")
                if (raw != null && raw.matches(Regex("[0-9]+"))) micro = (micro ?: 0L) + raw.toLong()
            }
        }
        DaySlot(day, tokens, micro)
    }
}

@Composable
private fun SourceChip(label: String, selected: Boolean, tag: String, onClick: () -> Unit) {
    Text(
        label,
        color = if (selected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurfaceVariant,
        style = MaterialTheme.typography.labelLarge,
        modifier = Modifier
            .clip(RoundedCornerShape(999.dp))
            .background(if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceVariant)
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .testTag(tag),
    )
}

@Composable
private fun ConsumptionPlot(series: List<DaySlot>, focus: Int, onPick: (Int) -> Unit, token: Color, money: Color, grid: Color) {
    val tokenMax = series.maxOf { it.tokens ?: 0L }.coerceAtLeast(1L)
    val moneyMax = series.maxOf { it.micro ?: 0L }.coerceAtLeast(1L)
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(width = 14.dp, height = 10.dp).clip(RoundedCornerShape(2.dp)).background(token))
            Text("Token", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Box(Modifier.size(width = 18.dp, height = 2.dp).background(money))
            Text("金额", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        BoxWithConstraints(Modifier.fillMaxWidth().height(210.dp).pointerInput(series, focus) {
            val left = 64.dp.toPx()
            val plotWidth = size.width - left - 76.dp.toPx()
            detectTapGestures { offset ->
                if (offset.x < left || offset.x > left + plotWidth || series.isEmpty()) return@detectTapGestures
                onPick(((offset.x - left) / plotWidth * series.size).toInt().coerceIn(0, series.lastIndex))
            }
        }) {
            val gutter = 64.dp
            val right = 76.dp
            Canvas(Modifier.fillMaxSize()) {
                val leftPx = gutter.toPx()
                val rightPx = right.toPx()
                val plotLeft = leftPx
                val plotWidth = size.width - leftPx - rightPx
                val inner = size.height
                val count = series.size.coerceAtLeast(1)
                val step = plotWidth / count
                listOf(0f, 0.5f, 1f).forEach { mark ->
                    val y = inner * mark
                    drawLine(grid, Offset(plotLeft, y), Offset(plotLeft + plotWidth, y), strokeWidth = 1f)
                }
                series.forEachIndexed { index, slot ->
                    val value = slot.tokens ?: return@forEachIndexed
                    val bar = (value.toDouble() / tokenMax * inner).toFloat().coerceAtLeast(3f)
                    val bw = (step * 0.46f).coerceAtLeast(2f)
                    drawRoundRect(
                        if (focus >= 0 && index != focus) token.copy(alpha = 0.35f) else token,
                        Offset(plotLeft + index * step + (step - bw) / 2f, inner - bar),
                        Size(bw, bar),
                        CornerRadius(2f, 2f),
                    )
                }
                val path = Path()
                var drawing = false
                series.forEachIndexed { index, slot ->
                    val value = slot.micro?.toDouble()
                    if (value == null) { drawing = false; return@forEachIndexed }
                    val x = plotLeft + index * step + step / 2f
                    val y = inner - (value / moneyMax * inner).toFloat()
                    if (!drawing) path.moveTo(x, y) else path.lineTo(x, y)
                    drawing = true
                }
                drawPath(path, money, style = Stroke(width = 2.6f, cap = StrokeCap.Round, join = StrokeJoin.Round))
                series.forEachIndexed { index, slot ->
                    val value = slot.micro?.toDouble() ?: return@forEachIndexed
                    drawCircle(money, radius = if (index == focus) 5f else 3.2f, center = Offset(plotLeft + index * step + step / 2f, inner - (value / moneyMax * inner).toFloat()))
                }
                if (focus in series.indices) {
                    val x = plotLeft + (focus + 0.5f) * step
                    drawLine(money.copy(alpha = 0.45f), Offset(x, 0f), Offset(x, inner), strokeWidth = 1.5f)
                }
            }
            Column(Modifier.width(gutter).fillMaxHeight(), verticalArrangement = Arrangement.SpaceBetween, horizontalAlignment = Alignment.End) {
                listOf(tokenText(tokenMax), tokenText(tokenMax / 2), "0").forEach {
                    Text(it, style = MaterialTheme.typography.labelSmall, color = token, modifier = Modifier.padding(end = 6.dp))
                }
            }
            Column(Modifier.align(Alignment.TopEnd).width(right).fillMaxHeight(), verticalArrangement = Arrangement.SpaceBetween) {
                listOf(costText(moneyMax), costText(moneyMax / 2), "$0").forEach {
                    Text(it, style = MaterialTheme.typography.labelSmall, color = money, modifier = Modifier.padding(start = 6.dp))
                }
            }
            if (focus in series.indices) {
                val slot = series[focus]
                val caption = monthDay(slot.day).ifEmpty { if (focus == series.lastIndex) "今天" else "当天" }
                val fraction = (focus + 0.5f) / series.size
                val shift = (gutter + (maxWidth - gutter - right) * fraction - 84.dp).coerceIn(gutter, (maxWidth - right - 168.dp).coerceAtLeast(gutter))
                Column(
                    Modifier.offset(x = shift, y = 8.dp).width(168.dp).clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.surface.copy(alpha = 0.94f)).padding(horizontal = 12.dp, vertical = 6.dp),
                ) {
                    Text(caption, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(tokenText(slot.tokens), color = token, style = MaterialTheme.typography.titleSmall)
                        Text(costText(slot.micro), color = money, style = MaterialTheme.typography.titleSmall)
                    }
                }
            }
        }
        val last = series.lastIndex.coerceAtLeast(0)
        val marks = listOf(0, last / 2, last).distinct()
        Row(Modifier.fillMaxWidth().padding(start = 64.dp, end = 76.dp), horizontalArrangement = Arrangement.SpaceBetween) {
            marks.forEach { index ->
                val label = monthDay(series.getOrNull(index)?.day ?: "").ifEmpty {
                    when (index) { 0 -> "30日前"; last -> "今天"; else -> "15日前" }
                }
                Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
internal fun ConsumptionPane(
    client: SurfaceClient,
    state: SurfaceState,
    active: Boolean,
    display: Boolean = true,
    onTitleCollapsed: (String?) -> Unit = {},
) {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var foreground by remember { mutableStateOf(lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) }
    DisposableEffect(lifecycle, client) {
        val observer = LifecycleEventObserver { _, _ ->
            foreground = lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
            if (!foreground) client.clearConsumption()
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer); client.clearConsumption() }
    }
    LaunchedEffect(active, foreground, state.connected) {
        if (!active || !foreground) { client.clearConsumption(); return@LaunchedEffect }
        while (true) { client.refreshConsumption(30); delay(60_000) }
    }
    var source by remember { mutableStateOf("all") }
    var focus by remember { mutableIntStateOf(-1) }
    val tools = state.consumption.map { it.optString("tool") }.distinct()
    val selected = if (source == "all" || source in tools) source else "all"
    LaunchedEffect(selected) { focus = -1 }
    val chosen = if (selected == "all") state.consumption else state.consumption.filter { it.optString("tool") == selected }
    val series = consumptionWindow(chosen)
    val today = series.last()
    val scrollState = rememberScrollState()
    val thresholdPx = with(LocalDensity.current) { (if (display) 56.dp else 36.dp).roundToPx() }
    val collapsed by remember(scrollState, thresholdPx) { derivedStateOf { scrollState.value > thresholdPx } }
    LaunchedEffect(collapsed) { onTitleCollapsed(if (collapsed) "消耗" else null) }
    DisposableEffect(Unit) { onDispose { onTitleCollapsed(null) } }
    Column(Modifier.fillMaxSize().testTag("consumption-page"), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(
            Modifier.fillMaxWidth().weight(1f).verticalScroll(scrollState),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            if (display) PageHeading("消耗")
            Column(
                Modifier
                    .then(if (display) Modifier.fillMaxWidth().padding(horizontal = 56.dp, vertical = 20.dp) else Modifier.widthIn(max = 1120.dp).fillMaxWidth().padding(start = 24.dp, top = 16.dp, end = 24.dp, bottom = 88.dp)),
                verticalArrangement = Arrangement.spacedBy(20.dp),
            ) {
                if (!display) Text("消耗", style = MaterialTheme.typography.headlineLarge)
                if (state.consumption.isEmpty()) {
                    SurfaceStateCard(if(state.consumptionStatus.contains("读取")) "正在读取消耗" else if(state.consumptionStatus.contains("不可用")) "暂时无法读取消耗" else "还没有消耗记录",state.consumptionStatus,busy=state.consumptionStatus.contains("读取"))
                } else {
                    Row(Modifier.horizontalScroll(rememberScrollState()),horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        SourceChip("全部", selected == "all", "consumption-source-all") { source = "all" }
                        tools.forEach { tool -> SourceChip(toolName(tool), selected == tool, "consumption-source-$tool") { source = tool } }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(if (display) 28.dp else 16.dp)) {
                        val cardModifier = if (display) Modifier.weight(1f) else Modifier.weight(1f).clip(RoundedCornerShape(18.dp)).background(MaterialTheme.colorScheme.surface).padding(horizontal = 20.dp, vertical = 16.dp)
                        Column(cardModifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("今日 Token", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(tokenText(today.tokens), style = MaterialTheme.typography.displaySmall, color = MaterialTheme.colorScheme.primary, modifier = Modifier.testTag("consumption-today-token"))
                        }
                        Column(cardModifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("今日参考金额", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(costText(today.micro), style = MaterialTheme.typography.displaySmall, modifier = Modifier.testTag("consumption-today-money"))
                        }
                    }
                    ConsumptionPlot(series, focus, { index -> focus = if (focus == index) -1 else index }, MaterialTheme.colorScheme.primary, MaterialTheme.colorScheme.onSurface, MaterialTheme.colorScheme.outlineVariant)
                }
            }
        }
    }
}
