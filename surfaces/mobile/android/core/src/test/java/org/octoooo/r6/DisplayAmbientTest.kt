package org.octoooo.r6

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class DisplayAmbientTest {
    @Test
    fun idleCyclesAndLabels() {
        assertEquals("60秒", DisplayAmbient.idleLabel(DisplayAmbient.idleDefault))
        assertEquals("常亮", DisplayAmbient.idleLabel(0))
        assertEquals(90, DisplayAmbient.cycleIdle(60))
        assertEquals(0, DisplayAmbient.cycleIdle(90))
        assertEquals(30, DisplayAmbient.cycleIdle(0))
        assertEquals(60, DisplayAmbient.cycleIdle(30))
        assertEquals(90, DisplayAmbient.cycleIdle(17))
        assertEquals(0, DisplayAmbient.clampVolume(-4))
        assertEquals(100, DisplayAmbient.clampVolume(140))
        assertEquals(36, DisplayAmbient.clampVolume(36))
    }

    @Test
    fun libraryNamesAndTitles() {
        assertTrue(DisplayAmbient.isPhotoName("desk.jpg"))
        assertTrue(DisplayAmbient.isPhotoName("Wall_01.JPEG"))
        assertTrue(DisplayAmbient.isTrackName("blue-hour.wav"))
        assertTrue(DisplayAmbient.isTrackName("track 2.mp3"))
        assertTrue(DisplayAmbient.isTrackName("moonlight.mp3"))
        assertFalse(DisplayAmbient.isPhotoName(".hidden.jpg"))
        assertFalse(DisplayAmbient.isPhotoName("nested/path.jpg"))
        assertFalse(DisplayAmbient.isTrackName("readme.txt"))
        assertEquals("blue-hour", DisplayAmbient.trackTitle("blue-hour.wav"))
        assertEquals("moonlight", DisplayAmbient.trackTitle("moonlight.mp3"))
        assertEquals("track", DisplayAmbient.trackTitle("track"))
    }

    @Test
    fun weatherAndMeta() {
        assertEquals("晴 22度", DisplayAmbient.weatherText(0, 21.6))
        assertEquals("雨 8度", DisplayAmbient.weatherText(61, 7.6))
        assertEquals("雪 0度", DisplayAmbient.weatherText(71, -0.4))
        assertEquals("", DisplayAmbient.weatherText(1, Double.NaN))
        assertEquals("周一 · 晴 22度", DisplayAmbient.joinMeta("周一", "晴 22度", ""))
        assertEquals("", DisplayAmbient.joinMeta("", "  "))
    }

    @Test
    fun saverRowsPreferWeeklyWindow() {
        val claude = UsageBoard.cards(listOf(
            SyncItem("usage", "c1", JSONObject().put("provider", "claude").put("account", "alice@example.com").put("window", "primary").put("window_minutes", 300).put("value", 42)),
            SyncItem("usage", "c2", JSONObject().put("provider", "claude").put("account", "alice@example.com").put("window", "secondary").put("window_minutes", 10080).put("value", 10)),
        ))
        val rows = DisplayAmbient.saverRows(claude)
        assertEquals(1, rows.size)
        assertEquals("Claude", rows[0].name)
        assertEquals("alice", rows[0].account)
        assertEquals("7 天", rows[0].window)
        assertEquals("Claude · alice · 7 天", rows[0].title)
        assertEquals(10.0, rows[0].item.value.optDouble("value"), 0.01)
        val onlyHour = UsageBoard.cards(listOf(
            SyncItem("usage", "h1", JSONObject().put("provider", "kimi").put("window", "primary").put("window_minutes", 300).put("value", 8)),
        ))
        assertTrue(DisplayAmbient.saverRows(onlyHour).isEmpty())
        assertTrue(DisplayAmbient.isSevenDayWindow(SyncItem("usage", "w", JSONObject().put("window", "token:7d"))))
        assertTrue(DisplayAmbient.isShortUsageWindow(SyncItem("usage", "s", JSONObject().put("window_minutes", 1440))))
    }

    @Test
    fun lockTasksPreferActiveThenRecent() {
        val done = SyncItem("source", "t1", JSONObject().put("source_id", "claude").put("title", "写方案 · Octoooo").put("status", "completed").put("source_observed_at", "2026-09-21T06:00:00Z"))
        val run = SyncItem("source", "t2", JSONObject().put("source_id", "codex").put("title", "修锁屏").put("status", "running").put("source_observed_at", "2026-09-21T05:00:00Z"))
        val idle = SyncItem("source", "t3", JSONObject().put("source_id", "kimi").put("title", "闲置").put("status", "idle").put("source_observed_at", "2026-09-21T07:00:00Z"))
        val rows = DisplayAmbient.lockTasks(listOf(done, run, idle))
        assertEquals(2, rows.size)
        assertEquals("修锁屏", rows[0].name)
        assertEquals("进行中", rows[0].statusLabel)
        assertEquals("写方案", rows[1].name)
        assertEquals("Octoooo", rows[1].detail)
        assertEquals("已完成", rows[1].statusLabel)
        assertEquals("来源任务" to "", DisplayAmbient.lockTaskTitle("  "))
        assertEquals("任务名" to "仓库", DisplayAmbient.lockTaskTitle("任务名 · 仓库"))
    }

    @Test
    fun lockTasksKeepChildrenUnderParentAndUseLatestFamilyTime() {
        val parent = SyncItem("source", "p1", JSONObject()
            .put("source_id", "cursor")
            .put("native_id", "cursor-parent")
            .put("title", "父任务 · Octoooo")
            .put("status", "completed")
            .put("source_observed_at", "2026-09-21T01:00:00Z"))
        val child = SyncItem("source", "c1", JSONObject()
            .put("source_id", "cursor")
            .put("native_id", "cursor-child")
            .put("parent_native_id", "cursor-parent")
            .put("title", "子任务 · Octoooo")
            .put("status", "running")
            .put("source_observed_at", "2026-09-21T03:10:00Z"))
        val rows = DisplayAmbient.lockTasks(listOf(parent, child))
        assertEquals(1, rows.size)
        assertEquals("p1", rows[0].id)
        assertEquals("父任务", rows[0].name)
        assertEquals("进行中", rows[0].statusLabel)
        assertEquals("2026-09-21T03:10:00Z", rows[0].observedAt)
    }

    @Test
    fun lockClockUsesShanghai() {
        val noon = Instant.parse("2026-09-20T16:10:00Z")
        assertEquals("09-21 周一", DisplayTime.nowDate(noon))
        assertEquals("9月21日", DisplayTime.nowLockDate(noon))
        assertEquals("周一", DisplayTime.nowWeekday(noon))
        assertEquals("00:10", DisplayTime.nowClock(noon))
    }

    @Test
    fun lockBatteryTones() {
        val charging = DisplayAmbient.LockBattery(present = true, percent = 83, charging = true)
        assertEquals("83% 充电", charging.text)
        assertEquals("charging", charging.tone)
        assertTrue(charging.visible)
        val low = DisplayAmbient.LockBattery(present = true, percent = 12, charging = false)
        assertEquals("12%", low.text)
        assertEquals("low", low.tone)
        assertTrue(low.low)
        assertFalse(DisplayAmbient.LockBattery.absent.visible)
        assertEquals("normal", DisplayAmbient.LockBattery(present = true, percent = 64, charging = false).tone)
    }

    @Test
    fun standbyClockGuardAndNightAmber() {
        assertEquals("--:--", DisplayAmbient.standbyClockText(1970, "08:00"))
        assertEquals("--:--", DisplayAmbient.standbyClockText(2026, "   "))
        assertEquals("21:45", DisplayAmbient.standbyClockText(2026, "21:45"))
        assertEquals("等待校时", DisplayAmbient.standbySubline(1970, "00:00", "1月1日", "周四", "晴 19度", offline = false))
        assertEquals("等待校时 · 等待重连", DisplayAmbient.standbySubline(1970, "", "1月1日", "周四", "", offline = true))
        assertEquals("11 月 16 日 · 周一", DisplayAmbient.standbySubline(2026, "21:45", "11 月 16 日", "周一", "", offline = false))
        assertEquals("11 月 16 日 · 周一 · 等待重连", DisplayAmbient.standbySubline(2026, "21:45", "11 月 16 日", "周一", "", offline = true))

        assertTrue(DisplayAmbient.isNightHours(22, 30))
        assertTrue(DisplayAmbient.isNightHours(2, 15))
        assertFalse(DisplayAmbient.isNightHours(6, 30))
        assertFalse(DisplayAmbient.isNightHours(14, 0))
        assertTrue(DisplayAmbient.shouldUseNightAmber(withPhoto = false, nightAmberEnabled = false, ambientLux = 1.8f, isNightWindow = false))
        assertFalse(DisplayAmbient.shouldUseNightAmber(withPhoto = false, nightAmberEnabled = false, ambientLux = 12f, isNightWindow = true))
        assertTrue(DisplayAmbient.shouldUseNightAmber(withPhoto = false, nightAmberEnabled = true, ambientLux = 80f, isNightWindow = false))
        assertFalse(DisplayAmbient.shouldUseNightAmber(withPhoto = true, nightAmberEnabled = true, ambientLux = 0.5f, isNightWindow = true))
    }

    @Test
    fun waitingCountAndWatchMirrorFormatting() {
        val waitingItem = SyncItem("activity", "a1", JSONObject()
            .put("status", "waiting")
            .put("revision", 2)
            .put("source_label", "codex")
            .put("title", "🔥 部署确认 00000000-0000-4000-8000-000000000001"))
        val unreadItem = SyncItem("activity", "a2", JSONObject()
            .put("status", "unread")
            .put("title", "代码审阅已完成"))
        val readItem = SyncItem("activity", "a3", JSONObject()
            .put("status", "waiting")
            .put("read_at", "2026-11-16T12:00:00Z"))
        assertEquals(1, DisplayAmbient.waitingActivityCount(listOf(waitingItem, unreadItem, readItem)))

        val mirrorWaiting = DisplayAmbient.watchMirrorFromActivityJson(waitingItem.value, fallbackId = "a1")!!
        assertTrue(mirrorWaiting.waiting)
        assertEquals("Anyvia · 等待你确认", mirrorWaiting.notificationTitle)
        assertEquals("来自 Codex · 部署确认", mirrorWaiting.notificationBody)
        assertEquals("activity:a1:waiting:2", mirrorWaiting.dedupeKey)
        assertEquals("Anyvia", mirrorWaiting.publicTitle)
        assertEquals("有新的待查看事项", mirrorWaiting.publicBody)

        val mirrorNormal = DisplayAmbient.watchMirrorFromActivityJson(unreadItem.value, fallbackId = "a2")!!
        assertFalse(mirrorNormal.waiting)
        assertEquals("Anyvia", mirrorNormal.notificationTitle)
        assertEquals("来自 网关 · 代码审阅已完成", mirrorNormal.notificationBody)
        assertEquals("activity:a2:unread:", mirrorNormal.dedupeKey)

        assertEquals(null, DisplayAmbient.watchMirrorFromActivityJson(readItem.value, fallbackId = "a3"))
    }
}
