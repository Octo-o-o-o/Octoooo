package org.octoooo.r6

import org.json.JSONObject
import kotlin.math.roundToInt

object DisplayAmbient {
    val idleOptions = intArrayOf(30, 60, 90, 0)
    const val idleDefault = 60
    const val minSyncedYear = 2025
    const val darkRoomLuxThreshold = 3.0f
    const val quotaWarnPercent = 90.0
    const val photoIntervalMs = 20_000L
    const val photoMax = 50
    const val volumeDefault = 36
    const val volumeStep = 5
    const val volumeMax = 100
    const val filterAll = "*"
    const val photoDir = "octoooo/photos"
    const val musicDir = "octoooo/music"
    const val weatherLat = "31.23"
    const val weatherLon = "121.47"

    private val rawUuidRegex = Regex("""\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b""")
    private val rawHexIdRegex = Regex("""\b[0-9a-fA-F]{24,64}\b""")
    private val multiSpaceRegex = Regex("""\s+""")
    private val strayDotRegex = Regex("""(?:\s*·\s*){2,}""")

    fun idleLabel(sec: Int): String = when (sec) {
        30 -> "30秒"
        90 -> "90秒"
        0 -> "常亮"
        else -> "60秒"
    }

    fun cycleIdle(sec: Int): Int {
        val index = idleOptions.indexOfFirst { it == sec }.takeIf { it >= 0 } ?: 1
        return idleOptions[(index + 1) % idleOptions.size]
    }

    fun isClockSynced(year: Int, clock: String): Boolean {
        val trimmed = clock.trim()
        return year >= minSyncedYear && trimmed.isNotEmpty() && trimmed.contains(":")
    }

    fun standbyClockText(year: Int, clock: String): String =
        if (isClockSynced(year, clock)) clock.trim() else "--:--"

    fun standbySubline(
        year: Int,
        clock: String,
        date: String,
        weekday: String,
        weather: String,
        offline: Boolean = false,
    ): String {
        val linkNote = if (offline) "等待重连" else ""
        return if (!isClockSynced(year, clock)) {
            joinMeta("等待校时", linkNote)
        } else {
            joinMeta(date, weekday, weather, linkNote)
        }
    }

    fun isNightHours(hour: Int, minute: Int): Boolean {
        val total = hour.coerceIn(0, 23) * 60 + minute.coerceIn(0, 59)
        return total >= 22 * 60 + 30 || total < 6 * 60 + 30
    }

    fun shouldUseNightAmber(
        withPhoto: Boolean,
        nightAmberEnabled: Boolean,
        ambientLux: Float?,
        isNightWindow: Boolean,
    ): Boolean {
        if (withPhoto) return false
        if (nightAmberEnabled) return true
        return if (ambientLux != null && ambientLux.isFinite() && ambientLux >= 0f) {
            ambientLux < darkRoomLuxThreshold
        } else {
            isNightWindow
        }
    }

    fun isWaitingStatus(status: String, intent: String = "", requiresAction: Boolean = false): Boolean {
        val s = status.trim().lowercase()
        val i = intent.trim().lowercase()
        return s in setOf("waiting", "waiting_user", "needs_confirmation", "needs_attention", "pending_confirmation", "hitl") ||
            i in setOf("hitl", "needs_confirmation", "confirmation") ||
            requiresAction
    }

    fun isActivityUnread(item: SyncItem): Boolean {
        if (item.kind != "activity") return false
        val status = item.value.optString("status").trim().lowercase()
        if (status in setOf("read", "dismissed", "completed", "done", "cancelled")) return false
        return item.value.isNull("read_at") || item.value.optString("read_at").isBlank()
    }

    fun isWaitingActivity(item: SyncItem): Boolean {
        if (!isActivityUnread(item)) return false
        val v = item.value
        return isWaitingStatus(
            status = v.optString("status"),
            intent = v.optString("intent").ifEmpty { v.optString("category") },
            requiresAction = v.optBoolean("requires_confirmation", false) || v.optBoolean("action_required", false),
        )
    }

    fun waitingActivityCount(items: List<SyncItem>): Int = items.count { isWaitingActivity(it) }

    private fun isEmojiCodePoint(cp: Int): Boolean =
        cp in 0x1F000..0x1FAFF ||
            cp in 0x2600..0x27BF ||
            cp in 0xFE00..0xFE0F ||
            cp == 0x200D ||
            cp == 0x20E3

    fun cleanWatchText(raw: String, fallback: String = ""): String {
        if (raw.isBlank()) return fallback
        val sb = StringBuilder(raw.length)
        var offset = 0
        while (offset < raw.length) {
            val cp = raw.codePointAt(offset)
            offset += Character.charCount(cp)
            if (!isEmojiCodePoint(cp) && Character.getType(cp) != Character.SURROGATE.toInt()) {
                sb.appendCodePoint(cp)
            }
        }
        val stripped = sb.toString()
            .replace(rawUuidRegex, "")
            .replace(rawHexIdRegex, "")
            .replace(multiSpaceRegex, " ")
            .replace(strayDotRegex, " · ")
            .trim()
            .trim('·', '-', ':', '—', ' ')
            .trim()
        return stripped.ifEmpty { fallback }
    }

    fun watchSourceLabel(rawSource: String, fallback: String = "网关"): String {
        val cleaned = cleanWatchText(rawSource)
        if (cleaned.isEmpty()) return fallback
        return if (cleaned.all { it.isLetterOrDigit() || it == '-' || it == '_' }) {
            UsageBoard.displayName(cleaned)
        } else {
            cleaned
        }
    }

    data class WatchMirrorNotification(
        val activityId: String,
        val status: String,
        val revision: String,
        val waiting: Boolean,
        val sourceLabel: String,
        val itemTitle: String,
        val notificationTitle: String,
        val notificationBody: String,
        val publicTitle: String = "Anyvia",
        val publicBody: String = "有新的待查看事项",
    ) {
        val dedupeKey: String
            get() = "activity:${activityId.trim()}:${status.trim().lowercase().ifEmpty { "unread" }}:${revision.trim()}"

        val notificationTag: String
            get() = "activity:${activityId.trim()}".take(64)
    }

    fun formatWatchNotification(
        activityId: String,
        status: String = "unread",
        revision: String = "",
        sourceLabel: String = "",
        title: String = "",
        intent: String = "",
        requiresAction: Boolean = false,
    ): WatchMirrorNotification {
        val waiting = isWaitingStatus(status, intent, requiresAction)
        val cleanSource = watchSourceLabel(sourceLabel, fallback = "网关")
        val defaultTitle = if (waiting) "有一项操作等待你确认" else "有新的待查看事项"
        val cleanTitle = cleanWatchText(title, fallback = defaultTitle)
        return WatchMirrorNotification(
            activityId = activityId.trim(),
            status = status.trim().ifEmpty { "unread" },
            revision = revision.trim(),
            waiting = waiting,
            sourceLabel = cleanSource,
            itemTitle = cleanTitle,
            notificationTitle = if (waiting) "Anyvia · 等待你确认" else "Anyvia",
            notificationBody = "来自 $cleanSource · $cleanTitle",
        )
    }

    fun watchMirrorFromActivityJson(activity: JSONObject, fallbackId: String = ""): WatchMirrorNotification? {
        val id = activity.optString("id").trim().ifEmpty { fallbackId.trim() }
        if (id.isEmpty()) return null
        if (!activity.isNull("read_at") && activity.optString("read_at").isNotBlank()) return null
        val status = activity.optString("status").trim().ifEmpty { "unread" }
        if (status.lowercase() in setOf("read", "dismissed", "completed", "done", "cancelled")) return null
        val revision = activity.opt("revision")
            ?.takeIf { it != JSONObject.NULL }
            ?.toString()
            ?.trim()
            .orEmpty()
            .ifEmpty { activity.optString("updated_at").trim() }
        val sourceObj = activity.optJSONObject("source")
        val rawSource = listOf(
            activity.optString("source_label"),
            sourceObj?.optString("label").orEmpty(),
            sourceObj?.optString("title").orEmpty(),
            sourceObj?.optString("name").orEmpty(),
            sourceObj?.optString("provider").orEmpty(),
            sourceObj?.optString("id").orEmpty(),
            activity.optString("provider"),
            activity.optString("source_id"),
            if (sourceObj == null) activity.optString("source") else "",
        ).firstOrNull { it.isNotBlank() }.orEmpty()
        val rawTitle = activity.optString("title").ifEmpty { activity.optString("summary") }
        val intent = activity.optString("intent").ifEmpty { activity.optString("category") }
        val requiresAction = activity.optBoolean("requires_confirmation", false) ||
            activity.optBoolean("action_required", false)
        return formatWatchNotification(
            activityId = id,
            status = status,
            revision = revision,
            sourceLabel = rawSource,
            title = rawTitle,
            intent = intent,
            requiresAction = requiresAction,
        )
    }

    fun clampVolume(value: Int): Int = value.coerceIn(0, volumeMax)

    fun isLibraryName(name: String): Boolean {
        if (name.isEmpty() || name.startsWith(".") || name.contains('/') || name.length > 80) return false
        return name.all { it.isLetterOrDigit() || it == '.' || it == '_' || it == '-' || it == ' ' }
    }

    fun isPhotoName(name: String): Boolean {
        val lower = name.lowercase()
        return isLibraryName(name) && (
            lower.endsWith(".jpg") || lower.endsWith(".jpeg") ||
                lower.endsWith(".png") || lower.endsWith(".webp")
            )
    }

    fun isTrackName(name: String): Boolean {
        val lower = name.lowercase()
        return isLibraryName(name) && listOf(".wav", ".mp3", ".m4a", ".aac", ".ogg", ".flac").any { lower.endsWith(it) }
    }

    fun trackTitle(name: String): String {
        val cut = name.substringBeforeLast('.', "")
        return cut.ifBlank { name }
    }

    fun weatherWord(code: Int): String = when (code) {
        0, 1 -> "晴"
        2 -> "多云"
        3 -> "阴"
        45, 48 -> "雾"
        in 51..67, in 80..82 -> "雨"
        in 71..77, 85, 86 -> "雪"
        in 95..99 -> "雷"
        else -> "风"
    }

    fun weatherText(code: Int, temp: Double): String {
        if (!temp.isFinite()) return ""
        return "${weatherWord(code)} ${temp.roundToInt()}度"
    }

    fun joinMeta(vararg parts: String): String =
        parts.map { it.trim() }.filter { it.isNotEmpty() }.joinToString(" · ")

    data class LockBattery(
        val present: Boolean,
        val percent: Int,
        val charging: Boolean,
        val known: Boolean = present && percent in 0..100,
    ) {
        val low: Boolean get() = known && present && !charging && percent <= LOW
        val visible: Boolean get() = present && known
        val text: String get() = if (charging) "$percent% 充电" else "$percent%"
        val tone: String get() = when {
            charging -> "charging"
            low -> "low"
            else -> "normal"
        }

        companion object {
            const val LOW = 20
            val absent = LockBattery(present = false, percent = 0, charging = false, known = false)
        }
    }

    data class SaverRow(
        val id: String,
        val name: String,
        val account: String,
        val window: String,
        val item: SyncItem,
    ) {
        val title: String
            get() = listOf(name, account, window).filter { it.isNotEmpty() }.joinToString(" · ")
    }

    fun windowMinutes(item: SyncItem): Int =
        if (item.value.isNull("window_minutes")) -1 else item.value.optInt("window_minutes", -1)

    fun isSevenDayWindow(item: SyncItem): Boolean {
        val window = item.value.optString("window")
        if (window == "token:7d") return true
        if (windowMinutes(item) == 10080) return true
        val name = UsageText.windowName(item)
        return name == "7 天" || name.endsWith(" · 7 天")
    }

    fun isShortUsageWindow(item: SyncItem): Boolean {
        val minutes = windowMinutes(item)
        return minutes in 1 until 10080
    }

    fun pickLockUsage(card: UsageBoard.Card): Pair<String, SyncItem>? {
        val weekly = card.rows.filter { isSevenDayWindow(it.second) }
        if (weekly.isNotEmpty()) return weekly.first()
        return card.rows.firstOrNull { !isShortUsageWindow(it.second) }
    }

    fun saverRows(cards: List<UsageBoard.Card>, limit: Int = 6): List<SaverRow> =
        cards.mapNotNull { card ->
            val row = pickLockUsage(card) ?: return@mapNotNull null
            SaverRow(card.id, card.name, card.account, row.first, row.second)
        }.take(limit)

    data class LockTask(
        val id: String,
        val source: String,
        val name: String,
        val detail: String,
        val status: String,
        val observedAt: String,
    ) {
        val statusLabel: String
            get() = when (status) {
                "completed" -> "已完成"
                "needs_attention", "waiting", "waiting_user", "needs_confirmation" -> "待确认"
                else -> "进行中"
            }
    }

    fun lockTaskTitle(raw: String): Pair<String, String> {
        val text = raw.trim().ifBlank { "来源任务" }
        val parts = text.split(" · ", limit = 2)
        return parts[0].ifBlank { "来源任务" } to parts.getOrNull(1)?.trim().orEmpty()
    }

    fun lockTaskRank(status: String): Int = when (status) {
        "needs_attention", "waiting", "waiting_user", "needs_confirmation" -> 0
        "running" -> 1
        "completed" -> 2
        else -> 3
    }

    fun sourceIdOf(item: SyncItem): String =
        item.value.optString("source_id").ifEmpty { item.value.optString("source") }

    fun sourceNative(item: SyncItem): String = item.value.optString("native_id")

    fun observedAtOf(item: SyncItem): String =
        item.value.optString("source_observed_at").ifEmpty { item.value.optString("received_at") }

    data class SourceTaskGroup(val parent: SyncItem, val children: List<SyncItem>) {
        fun hasStatus(status: String): Boolean =
            parent.value.optString("status") == status || children.any { it.value.optString("status") == status }

        val observedAt: String
            get() = (listOf(parent) + children).maxOf { observedAtOf(it) }

        val familyStatus: String
            get() = (listOf(parent) + children).minBy { lockTaskRank(it.value.optString("status")) }.value.optString("status")
    }

    fun sourceTaskGroups(items: List<SyncItem>): List<SourceTaskGroup> {
        val childIds = mutableSetOf<String>()
        val children = linkedMapOf<String, MutableList<SyncItem>>()
        for (item in items) {
            val parentNative = item.value.optString("parent_native_id")
            if (parentNative.isBlank()) continue
            val parent = items.firstOrNull { sourceIdOf(it) == sourceIdOf(item) && sourceNative(it) == parentNative } ?: continue
            children.getOrPut("${sourceIdOf(parent)}:${sourceNative(parent)}") { mutableListOf() }.add(item)
            childIds.add(item.id)
        }
        return items.filter { it.id !in childIds }.map { parent ->
            SourceTaskGroup(
                parent,
                children["${sourceIdOf(parent)}:${sourceNative(parent)}"].orEmpty()
                    .sortedByDescending { observedAtOf(it) },
            )
        }.sortedWith(compareBy<SourceTaskGroup> { lockTaskRank(it.familyStatus) }.thenByDescending { it.observedAt })
    }

    fun lockTasks(items: List<SyncItem>, limit: Int = 8): List<LockTask> {
        val wanted = setOf("running", "needs_attention", "waiting", "waiting_user", "needs_confirmation", "completed")
        return sourceTaskGroups(items).mapNotNull { group ->
            val family = listOf(group.parent) + group.children
            if (family.none { it.value.optString("status") in wanted }) return@mapNotNull null
            val (name, detail) = lockTaskTitle(group.parent.value.optString("title"))
            LockTask(group.parent.id, sourceIdOf(group.parent), name, detail, group.familyStatus, group.observedAt)
        }.sortedWith(compareBy<LockTask> { lockTaskRank(it.status) }.thenByDescending { it.observedAt }).take(limit)
    }
}
