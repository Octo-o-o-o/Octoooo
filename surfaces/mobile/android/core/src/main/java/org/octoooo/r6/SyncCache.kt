package org.octoooo.r6

import org.json.JSONObject
import java.time.Duration
import java.time.Instant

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
    fun items() = values.values.map { it.copyValue() }
    fun invalidate(): Int {
        epoch++; cursor = null; authorization = null; sequence = 0
        values.clear(); pending = null; staged.clear(); return epoch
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
            val keys = staged.map { it.key }.toMutableSet()
            for (i in 0 until input.length()) {
                val item = parseItem(input.getJSONObject(i)); require(keys.add(item.key)); staged.add(item)
            }
            if (page.getBoolean("complete")) {
                require(staged.size.toLong() == total)
                values = staged.associateByTo(linkedMapOf()) { it.key }
                cursor = page.getString("cursor"); authorization = page.getString("authorization"); sequence = watermark
                staged.clear(); pending = null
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
object UsageText {
    fun label(item: SyncItem): String {
        val v = item.value
        if (v.isNull("value")) return "未知"
        val n = v.optDouble("value", Double.NaN)
        if (!n.isFinite() || n < 0) return "未知"
        val text = if (n % 1 == 0.0) n.toLong().toString() else String.format(java.util.Locale.ROOT, "%.1f", n)
        return "已用 $text%"
    }
    fun windowName(item: SyncItem): String {
        val title = item.value.optString("title").trim()
        if (title.isNotEmpty()) return title
        if (item.value.isNull("window_minutes")) return "窗口未知"
        val minutes = item.value.optInt("window_minutes", 0)
        if (minutes <= 0) return "窗口未知"
        return when {
            minutes % 1440 == 0 -> "${minutes / 1440} 天"
            minutes < 1440 && minutes % 60 == 0 -> "${minutes / 60} 小时"
            else -> "$minutes 分钟"
        }
    }
    fun resetCountdown(item: SyncItem, now: Instant = Instant.now()): String {
        if (item.value.isNull("resets_at")) return ""
        return try {
            val reset = Instant.parse(item.value.getString("resets_at"))
            val diff = Duration.between(now, reset)
            when {
                diff.isZero || diff.isNegative -> "已到期，等待重置"
                diff.toHours() > 0 -> "${diff.toHours()} 时 ${diff.toMinutes() % 60} 分后重置"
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
