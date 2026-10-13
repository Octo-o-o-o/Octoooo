package org.octoooo.r6

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.math.BigDecimal
import java.text.NumberFormat

private fun tokenText(value: JSONObject?, key: String): String =
    if(value==null || value.isNull(key)) "未知" else NumberFormat.getIntegerInstance().format(value.getLong(key))
private fun costText(value: JSONObject?, key: String): String {
    if(value==null || value.isNull(key)) return "未知"
    val raw=value.opt(key) as? String ?: return "未知"
    if(!raw.matches(Regex("[0-9]+"))) return "未知"
    val amount=BigDecimal(raw).movePointLeft(6).stripTrailingZeros()
    return "$" + amount.setScale(maxOf(2,amount.scale())).toPlainString()
}

private fun timestamp(value: JSONObject, key: String): String {
    if(value.isNull(key))return "未知"
    return runCatching { java.time.format.DateTimeFormatter.ofLocalizedDateTime(java.time.format.FormatStyle.MEDIUM).withZone(java.time.ZoneId.systemDefault()).format(java.time.Instant.parse(value.getString(key))) }.getOrDefault("未知")
}

@Composable
internal fun ConsumptionPane(client: SurfaceClient, state: SurfaceState, active: Boolean, display: Boolean = true) {
    var days by remember { mutableIntStateOf(30) }
    val lifecycle=LocalLifecycleOwner.current.lifecycle
    var foreground by remember { mutableStateOf(lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) }
    val scope=rememberCoroutineScope()
    DisposableEffect(lifecycle, client) {
        val observer=LifecycleEventObserver { _, _ ->
            foreground=lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
            if(!foreground)client.clearConsumption()
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer);client.clearConsumption() }
    }
    LaunchedEffect(active, foreground, state.connected, days) {
        if(!active || !foreground){client.clearConsumption();return@LaunchedEffect}
        while(true){client.refreshConsumption(days);delay(60_000)}
    }
    Column(Modifier.fillMaxSize().testTag("consumption-page")) {
        if(display)PageHeading("AI 消耗")
        Column(Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()).padding(if(display)56.dp else 24.dp),verticalArrangement=Arrangement.spacedBy(16.dp)) {
            if(!display)Text("AI 消耗",style=MaterialTheme.typography.headlineLarge)
            if(client.consumptionEligible)Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                listOf(7,30,90).forEach { number->FilterChip(selected=days==number,onClick={days=number},label={Text("$number 日")},modifier=Modifier.testTag("consumption-$number")) }
            }
            Text(state.consumptionStatus,style=MaterialTheme.typography.bodyMedium)
            state.consumption.forEach { fact->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(20.dp),verticalArrangement=Arrangement.spacedBy(12.dp)) {
                        Text(if(fact.optString("tool")=="codex")"Codex" else "Claude Code",style=MaterialTheme.typography.titleLarge)
                        Text("${fact.optString("from")} 至 ${fact.optString("to")}（结束日不含） · ${fact.optString("time_zone")}",style=MaterialTheme.typography.bodySmall)
                        val totals=fact.optJSONObject("summary")
                        Text("已观测 token   ${tokenText(totals,"total_tokens")}",style=MaterialTheme.typography.titleMedium)
                        Text("输入（含缓存） ${tokenText(totals,"input_tokens")}    输出 ${tokenText(totals,"output_tokens")}")
                        Text("USD 参考小计   ${costText(totals,"reference_cost_microusd")}",style=MaterialTheme.typography.titleMedium)
                        if(fact.optBoolean("stale"))Text("采样已过期，请勿作为当前消耗",color=MaterialTheme.colorScheme.error)
                        if(!fact.isNull("failure"))Text("来源读取失败，保留上次数据",color=MaterialTheme.colorScheme.error)
                        Text("本机原生日志；历史完整性未知",style=MaterialTheme.typography.bodySmall)
                        Text(if(fact.optJSONObject("requested_range_coverage")?.optString("cost")=="complete")"所选日期计价覆盖完整" else "所选日期计价覆盖未完整确认",style=MaterialTheme.typography.bodySmall)
                        if(fact.optJSONObject("source_coverage")?.optString("cost")=="partial")Text("来源中存在未计价或估算记录",style=MaterialTheme.typography.bodySmall)
                        Text("来源采样：${timestamp(fact,"observed_at")}\n最近成功读取：${timestamp(fact,"last_success_at")}",style=MaterialTheme.typography.bodySmall)
                        Text("仅汇总已观测与已计价记录；缺失日不代表零，金额不代表实际账单。",style=MaterialTheme.typography.bodySmall)
                        var expanded by remember(fact.optString("key")) { mutableStateOf(false) }
                        TextButton(onClick={expanded=!expanded}){Text(if(expanded)"收起日记录"else"按日记录")}
                        if(expanded){val rows=fact.optJSONArray("days");if(rows!=null)for(i in rows.length()-1 downTo 0){val row=rows.getJSONObject(i);Text("${row.optString("day")}   ${tokenText(row,"total_tokens")} token\n${costText(row,"reference_cost_microusd")}",style=MaterialTheme.typography.bodySmall)}}
                    }
                }
            }
            if(client.consumptionEligible)TextButton(onClick={scope.launch{client.refreshConsumption(days)}},enabled=active&&foreground&&state.connected){Text("刷新消耗")}
        }
    }
}
