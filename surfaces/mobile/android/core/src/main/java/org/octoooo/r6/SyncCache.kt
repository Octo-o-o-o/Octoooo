package org.octoooo.r6

import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

data class SyncItem(val kind: String, val id: String, val value: JSONObject) {
    val key: String get() = "$kind:$id"
    fun copyValue() = copy(value = JSONObject(value.toString()))
}
class SyncCache {
    var epoch = 0; private set
    var cursor: String? = null; private set
    var authorization: String? = null; private set
    var sequence = 0L; private set
    private var values = linkedMapOf<String, SyncItem>()
    private var pending: JSONObject? = null
    private val staged = mutableListOf<SyncItem>()
    private val stagedKeys = mutableSetOf<String>()
    fun items() = values.values.map { it.copyValue() }
    fun invalidate(): Int {
        epoch++; cursor = null; authorization = null; sequence = 0
        values.clear(); pending = null; staged.clear(); stagedKeys.clear(); return epoch
    }
    private fun fail(): Boolean { invalidate(); return false }
    fun snapshot(page: JSONObject, expected: Int, now: Instant = Instant.now()): Boolean {
        if (expected != epoch || cursor != null) return false
        return try {
            require(page.getString("schema_version") == "1.2.0")
            val total = page.strictLong("total"); val offset = page.strictLong("offset"); val watermark = page.strictLong("watermark")
            require(total >= 0 && offset >= 0 && watermark >= 0 && Instant.parse(page.getString("expires_at")) > now)
            if (pending == null) { require(offset == 0L); pending = JSONObject(page.toString()) }
            val p = pending!!
            require(p.getString("snapshot_id") == page.getString("snapshot_id") && p.getString("authorization") == page.getString("authorization"))
            require(p.strictLong("total") == total && p.strictLong("watermark") == watermark && offset == staged.size.toLong())
            val input = page.getJSONArray("items"); require(input.length() <= total - offset)
            if (page.getBoolean("complete")) require(page.isNull("next_page") && !page.nullableString("cursor").isNullOrEmpty())
            else require(page.isNull("cursor") && !page.nullableString("next_page").isNullOrEmpty() && input.length() > 0)
            for (i in 0 until input.length()) {
                val item = parseItem(input.getJSONObject(i)); require(stagedKeys.add(item.key)); staged.add(item)
            }
            if (page.getBoolean("complete")) {
                require(staged.size.toLong() == total)
                values = staged.associateByTo(linkedMapOf()) { it.key }
                cursor = page.getString("cursor"); authorization = page.getString("authorization"); sequence = watermark
                staged.clear(); stagedKeys.clear(); pending = null
            }
            true
        } catch (_: Exception) { fail() }
    }
    fun delta(page: JSONObject, expected: Int, requestedCursor: String): Boolean {
        if (expected != epoch || cursor != requestedCursor) return false
        return try {
            require(page.getString("schema_version") == "1.2.0" && page.getString("authorization") == authorization)
            val from = page.strictLong("from"); val through = page.strictLong("through")
            require(from == sequence && through >= from && page.getString("cursor").isNotEmpty())
            val next = LinkedHashMap(values); var previous = from
            val changes = page.getJSONArray("changes")
            for (i in 0 until changes.length()) {
                val change = changes.getJSONObject(i); val seq = change.strictLong("sequence")
                require(seq > previous && seq <= through); previous = seq
                val kind = change.getString("kind"); val id = change.getString("id")
                require(kind in listOf("activity", "source", "usage") && id.isNotEmpty())
                when (change.getString("operation")) {
                    "remove" -> next.remove("$kind:$id")
                    "upsert" -> { val item = parseItem(change); next[item.key] = item }
                    else -> error("invalid operation")
                }
            }
            values = next; sequence = through; cursor = page.getString("cursor"); true
        } catch (_: Exception) { fail() }
    }
    private fun parseItem(objectValue: JSONObject): SyncItem {
        val kind = objectValue.getString("kind"); val id = objectValue.getString("id")
        require(kind in listOf("activity", "source", "usage") && id.isNotEmpty())
        return SyncItem(kind, id, JSONObject(objectValue.getJSONObject("value").toString()))
    }
}
fun JSONObject.nullableString(key: String): String? = if (isNull(key)) null else getString(key)
fun JSONObject.strictLong(key: String): Long {
    val value = get(key); require(value is Number)
    val number = value.toDouble(); require(number.isFinite() && number >= 0 && number <= 9_007_199_254_740_991 && number == value.toLong().toDouble())
    return value.toLong()
}
object DisplayTime {
    val zone: ZoneId = ZoneId.of("Asia/Shanghai")
    private val clock = DateTimeFormatter.ofPattern("HH:mm")
    fun nowClock(now: Instant = Instant.now()): String = now.atZone(zone).toLocalTime().format(clock)
    fun nowDate(now: Instant = Instant.now()): String {
        val local = now.atZone(zone).toLocalDate()
        val weekday = "一二三四五六日"[local.dayOfWeek.value - 1]
        return "%02d-%02d 周$weekday".format(local.monthValue, local.dayOfMonth)
    }
    fun nowLockDate(now: Instant = Instant.now()): String {
        val local = now.atZone(zone).toLocalDate()
        return "%d月%d日".format(local.monthValue, local.dayOfMonth)
    }
    fun nowWeekday(now: Instant = Instant.now()): String {
        val local = now.atZone(zone).toLocalDate()
        return "周" + "一二三四五六日"[local.dayOfWeek.value - 1]
    }
    fun hhmm(iso: String): String = try {
        Instant.parse(iso).atZone(zone).toLocalTime().format(clock)
    } catch (_: Exception) {
        iso.ifBlank { "—" }
    }
    fun relative(iso: String, now: Instant = Instant.now()): String = try {
        val then = Instant.parse(iso)
        val minutes = Duration.between(then, now).toMinutes()
        when {
            minutes < 1 -> "刚刚"
            minutes < 60 -> "${minutes}分钟前"
            minutes < 24 * 60 -> "${minutes / 60}小时前"
            minutes < 7L * 24 * 60 -> "${minutes / (24 * 60)}天前"
            else -> hhmm(iso)
        }
    } catch (_: Exception) {
        iso.ifBlank { "—" }
    }
}
object UsageText {
    enum class CursorLane { Own, ThirdParty }
    private val thirdPartyMarks = listOf(
        "grok", "claude", "gemini", "gpt", "openai", "sonnet", "haiku", "opus",
        "kimi", "qwen", "deepseek", "llama", "mistral", "fable", "devin",
    )
    fun label(item: SyncItem): String {
        val v = item.value
        if (v.isNull("value")) return "未知"
        val n = v.optDouble("value", Double.NaN)
        if (!n.isFinite() || n < 0) return "未知"
        val window = v.optString("window")
        if (window.startsWith("money:")) return (if (window.endsWith(":usd")) "$" else "¥") + String.format(java.util.Locale.ROOT, "%.2f", n)
        if (v.optString("metric") == "token_count") return tokenLabel(n)
        val text = if (n % 1 == 0.0) n.toLong().toString() else String.format(java.util.Locale.ROOT, "%.1f", n)
        return "已用 $text%"
    }
    private fun tokenLabel(value: Double): String {
        val n = Math.round(value)
        if (n >= 10_000) {
            val wan = n / 10_000.0
            val text = if (wan >= 100) Math.round(wan).toString() else String.format(java.util.Locale.ROOT, "%.1f", wan).replace(Regex("\\.0$"), "")
            return "$text 万 token"
        }
        return "$n token"
    }
    fun windowRank(item: SyncItem): Int {
        val window = item.value.optString("window")
        return when {
            window == "token:24h" || window == "primary" -> 0
            window == "token:7d" || window == "secondary" -> 1
            window == "tertiary" -> 2
            window.startsWith("extra:") -> 10
            else -> 5
        }
    }
    fun isScopedExtra(item: SyncItem): Boolean {
        val window = item.value.optString("window")
        if (!window.startsWith("extra:")) return false
        val hay = "$window ${item.value.optString("title")}".lowercase()
        return listOf("fable", "scoped", "spark", "reserve", "bot").any { hay.contains(it) }
    }
    fun featured(provider: String, windows: List<SyncItem>): List<Pair<String, SyncItem>> {
        if (windows.isEmpty()) return emptyList()
        if (provider.equals("cursor", ignoreCase = true)) {
            val own = windows.filter { cursorLane(it) != CursorLane.ThirdParty }
            val ownPick = own.firstOrNull { it.value.optString("window") == "primary" }
                ?: own.maxByOrNull { it.value.optDouble("value", Double.NEGATIVE_INFINITY) }
            return listOfNotNull(ownPick?.let { "自有" to it })
        }
        return windows
            .filter { !isScopedExtra(it) }
            .sortedWith(compareBy<SyncItem> { windowRank(it) }.thenByDescending { it.value.optDouble("value", -1.0) })
            .take(2)
            .sortedBy { if (it.value.isNull("window_minutes")) Int.MAX_VALUE else it.value.optInt("window_minutes") }
            .map { windowName(it) to it }
    }
    fun cursorLane(item: SyncItem): CursorLane? {
        if (!item.value.optString("provider").equals("cursor", ignoreCase = true)) return null
        val window = item.value.optString("window")
        val title = item.value.optString("title")
        val hay = "$window $title".lowercase()
        return if (window.startsWith("extra:") || thirdPartyMarks.any { hay.contains(it) }) {
            CursorLane.ThirdParty
        } else {
            CursorLane.Own
        }
    }
    fun windowName(item: SyncItem): String {
        val window = item.value.optString("window")
        if (window.startsWith("money:balance:")) return "余额"
        if (window.startsWith("money:today:")) return "今日费用"
        if (window == "token:24h") return "24 小时"
        if (window == "token:7d") return "7 天"
        val title = item.value.optString("title").trim()
        if (title.isNotEmpty()) return title
        val duration = minutesLabel(item)
        val provider = item.value.optString("provider")
        if (provider.equals("antigravity", ignoreCase = true)) {
            if (window.startsWith("extra:")) return if (duration == "窗口未知") humanizeExtra(window) else "Claude/GPT · $duration"
            if (window == "primary" || window == "secondary") return if (duration == "窗口未知") "Gemini" else "Gemini · $duration"
        }
        if (provider.equals("cursor", ignoreCase = true)) {
            if (window.startsWith("extra:")) return humanizeExtra(window)
            val slot = when (window) {
                "primary" -> "主要"
                "secondary" -> "第二"
                "tertiary" -> "第三"
                else -> null
            }
            return if (slot != null && duration != "窗口未知") "$slot · $duration" else slot ?: duration
        }
        if (window.startsWith("extra:")) return humanizeExtra(window)
        return if (duration == "窗口未知") "额度" else duration
    }
    fun durationLabel(item: SyncItem): String {
        val duration = minutesLabel(item)
        return if (duration == "窗口未知") "额度" else duration
    }
    private fun minutesLabel(item: SyncItem): String {
        if (item.value.isNull("window_minutes")) return "窗口未知"
        val minutes = item.value.optInt("window_minutes", 0)
        if (minutes <= 0) return "窗口未知"
        return when {
            minutes == 1440 -> "今日"
            minutes % 1440 == 0 -> "${minutes / 1440} 天"
            minutes < 1440 && minutes % 60 == 0 -> "${minutes / 60} 小时"
            else -> "$minutes 分钟"
        }
    }
    private fun humanizeExtra(window: String): String {
        val id = window.removePrefix("extra:")
        if (id.equals("mcp", ignoreCase = true)) return "MCP"
        if (id == "antigravity-3p-5h") return "Claude/GPT · 5 小时"
        if (id == "antigravity-3p-weekly") return "Claude/GPT · 7 天"
        val trimmed = id.replace(Regex("^(antigravity|cursor|codex|claude|kimi|devin|grok)-"), "")
        val words = trimmed.split('-').filter { it.isNotEmpty() }
        if (words.isEmpty()) return id.ifEmpty { "窗口未知" }
        return words.joinToString(" ") { part -> part.replaceFirstChar { if (it.isLowerCase()) it.titlecase() else it.toString() } }
    }
    fun resetCountdown(item: SyncItem, now: Instant = Instant.now()): String {
        if (item.value.isNull("resets_at")) return ""
        return try {
            val reset = Instant.parse(item.value.getString("resets_at"))
            val diff = Duration.between(now, reset)
            val totalHours = diff.toHours()
            when {
                diff.isZero || diff.isNegative -> "已到期，等待重置"
                totalHours >= 24 -> {
                    val days = diff.toDays()
                    val hours = totalHours % 24
                    if (hours > 0) "$days 天 $hours 时后重置" else "$days 天后重置"
                }
                totalHours > 0 -> "$totalHours 时 ${diff.toMinutes() % 60} 分后重置"
                else -> "${diff.toMinutes().coerceAtLeast(1)} 分后重置"
            }
        } catch (_: Exception) {
            ""
        }
    }
    fun stale(item: SyncItem, now: Instant = Instant.now()): Boolean = try {
        val stamp = Instant.parse(item.value.getString("observed_at"))
        item.value.optBoolean("stale", false) || now < stamp || now.epochSecond - stamp.epochSecond > 300
    } catch (_: Exception) { true }
}

object UsageBoard {
    data class Card(val id: String, val name: String, val rows: List<Pair<String, SyncItem>>, val account: String = "")

    private val priority = listOf("claude", "codex", "antigravity", "cursor", "grok", "kimi", "glm", "zai", "devin", "grok-bot", "dsh", "opencode", "codebuddy", "qwen", "qoder", "workbuddy")
    private val subscriptionProviders = setOf("antigravity", "kimi", "glm", "zai", "claude", "codex", "cursor", "grok", "devin")

    fun displayName(provider: String): String = when (provider.lowercase()) {
        "antigravity" -> "Antigravity"
        "grok" -> "Grok Build"
        "glm", "zai" -> "GLM"
        "dsh" -> "DeepSeek Harness"
        "codebuddy" -> "CodeBuddy"
        "workbuddy" -> "WorkBuddy"
        "opencode" -> "OpenCode"
        "qwen" -> "Qwen"
        "qoder" -> "Qoder"
        else -> provider.replaceFirstChar { if (it.isLowerCase()) it.titlecase() else it.toString() }
    }

    private fun opaqueAccount(value: String): Boolean {
        val local = value.substringBefore("@")
        val domain = value.substringAfter("@", "")
        if (domain.equals("privaterelay.appleid.com", ignoreCase = true) || domain.startsWith("privaterelay.appleid.com", ignoreCase = true)) return true
        if (local.matches(Regex("[0-9a-fA-F]{64}"))) return true
        if (local.matches(Regex("user_[0-9A-Za-z]{8,}"))) return true
        return local.matches(Regex("[0-9][a-zA-Z0-9]{7,}"))
    }

    fun accountLabel(item: SyncItem): String {
        val labeled = item.value.optString("account_label").trim()
        if (labeled.isNotEmpty() && !opaqueAccount(labeled)) return labeled
        val raw = item.value.optString("account").trim()
        if (raw.isEmpty() || raw.equals("default", ignoreCase = true) || opaqueAccount(raw)) return ""
        val cut = raw.substringBefore("@")
        val provider = item.value.optString("provider")
        return if (opaqueAccount(cut) || cut.equals(provider, ignoreCase = true) || cut.equals(displayName(provider), ignoreCase = true)) "" else cut
    }

    fun rowSizes(count: Int): List<Int> {
        if (count <= 0) return emptyList()
        val sizes = intArrayOf(0, 0, 0)
        var left = count
        for (index in 0..2) {
            val take = minOf(2, left)
            sizes[index] = take
            left -= take
        }
        for (row in intArrayOf(2, 1, 0)) {
            while (left > 0 && sizes[row] in 1..3) {
                sizes[row] += 1
                left -= 1
            }
        }
        val packed = sizes.filter { it > 0 }.toMutableList()
        while (left > 0) {
            val take = minOf(4, left)
            packed.add(take)
            left -= take
        }
        return packed
    }

    fun cards(items: List<SyncItem>): List<Card> {
        val out = mutableListOf<Card>()
        items.groupBy { boardId(it.value.optString("provider", "订阅")) }.forEach { (provider, windows) ->
            windows.groupBy { it.value.optString("account") }.forEach { (_, accountWindows) ->
                val account = accountLabel(accountWindows.first())
                val percents = accountWindows.filter { it.value.optString("metric") != "token_count" }
                val money = accountWindows.filter { it.value.optString("window").startsWith("money:") }
                if (money.isNotEmpty()) out.add(Card("$provider:money", displayName(provider), money.sortedBy { it.value.optString("window") }.map { UsageText.windowName(it) to it }, account))
                val tokens = accountWindows.filter {
                    it.value.optString("metric") == "token_count" && !it.value.optString("window").startsWith("money:") && provider !in subscriptionProviders
                }
                val percentAccount = percents.firstOrNull()?.let { accountLabel(it) } ?: account
                if (provider == "antigravity") {
                    val gemini = percents.filter { !it.value.optString("window").startsWith("extra:") }
                        .sortedBy { if (it.value.isNull("window_minutes")) Int.MAX_VALUE else it.value.optInt("window_minutes") }
                    val thirdParty = percents.filter { it.value.optString("window").startsWith("extra:") }
                        .sortedBy { if (it.value.isNull("window_minutes")) Int.MAX_VALUE else it.value.optInt("window_minutes") }
                    if (gemini.isNotEmpty()) {
                        val title = if (thirdParty.isNotEmpty()) "Antigravity · Gemini" else displayName("antigravity")
                        out.add(Card("antigravity", title, gemini.map { UsageText.durationLabel(it) to it }, percentAccount))
                    }
                    if (thirdParty.isNotEmpty()) {
                        out.add(Card("antigravity:3p", "Antigravity · Claude/GPT", thirdParty.map { UsageText.durationLabel(it) to it }, percentAccount))
                    }
                } else if (provider == "cursor") {
                    val featured = UsageText.featured(provider, percents)
                    if (featured.isNotEmpty()) out.add(Card("cursor", displayName("cursor"), featured, percentAccount))
                    percents.filter { UsageText.cursorLane(it) == UsageText.CursorLane.ThirdParty }
                        .groupBy { it.value.optString("window") }
                        .forEach { (window, extras) ->
                            val name = UsageText.windowName(extras.first())
                            val id = if (name.equals("Grok Bot", ignoreCase = true)) "grok-bot" else "cursor:$window"
                            out.add(Card(id, name, extras.take(2).map { UsageText.durationLabel(it) to it }, percentAccount))
                        }
                } else {
                    val featured = UsageText.featured(provider, percents)
                    if (featured.isNotEmpty()) out.add(Card(provider, displayName(provider), featured, percentAccount))
                }
                if (tokens.isNotEmpty()) {
                    val rows = tokens
                        .sortedWith(compareBy<SyncItem> { UsageText.windowRank(it) }.thenBy { it.value.optInt("window_minutes", Int.MAX_VALUE) })
                        .map { UsageText.windowName(it) to it }
                    val inner = accountLabel(tokens.first())
                    val tokenAccount = when {
                        percents.isNotEmpty() && inner.isNotEmpty() && inner != "本机 token" -> "本机 token · $inner"
                        percents.isNotEmpty() -> "本机 token"
                        else -> inner
                    }
                    out.add(Card("$provider:tokens", displayName(provider), rows, tokenAccount))
                }
            }
        }
        return out.sortedWith(compareBy<Card> { rank(it.id) }.thenBy { it.account.lowercase() }.thenBy { subRank(it.id) }.thenBy { it.name.lowercase() })
    }

    private fun boardId(provider: String): String = when (provider.lowercase()) {
        "glm", "zai" -> "zai"
        else -> provider.lowercase()
    }

    fun pack(cards: List<Card>): List<List<Card>> {
        val sizes = rowSizes(cards.size)
        var offset = 0
        return sizes.map { size ->
            val row = cards.subList(offset, offset + size)
            offset += size
            row
        }
    }

    private fun rank(id: String): Int {
        val index = priority.indexOf(id.lowercase().substringBefore(":"))
        return if (index >= 0) index else 100
    }

    private fun subRank(id: String): Int = when {
        ":" !in id -> 0
        id.endsWith(":3p") -> 1
        id.endsWith(":money") -> 2
        id.endsWith(":tokens") -> 3
        else -> 1
    }
}
