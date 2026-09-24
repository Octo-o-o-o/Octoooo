package org.octoooo.r6

import kotlin.math.roundToInt

object DisplayAmbient {
    val idleOptions = intArrayOf(30, 60, 90, 0)
    const val idleDefault = 60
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
                "needs_attention" -> "待确认"
                else -> "进行中"
            }
    }

    fun lockTaskTitle(raw: String): Pair<String, String> {
        val text = raw.trim().ifBlank { "来源任务" }
        val parts = text.split(" · ", limit = 2)
        return parts[0].ifBlank { "来源任务" } to parts.getOrNull(1)?.trim().orEmpty()
    }

    fun lockTaskRank(status: String): Int = when (status) {
        "needs_attention" -> 0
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
        val wanted = setOf("running", "needs_attention", "completed")
        return sourceTaskGroups(items).mapNotNull { group ->
            val family = listOf(group.parent) + group.children
            if (family.none { it.value.optString("status") in wanted }) return@mapNotNull null
            val (name, detail) = lockTaskTitle(group.parent.value.optString("title"))
            LockTask(group.parent.id, sourceIdOf(group.parent), name, detail, group.familyStatus, group.observedAt)
        }.sortedWith(compareBy<LockTask> { lockTaskRank(it.status) }.thenByDescending { it.observedAt }).take(limit)
    }
}
