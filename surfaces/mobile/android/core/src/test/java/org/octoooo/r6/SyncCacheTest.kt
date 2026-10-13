package org.octoooo.r6
import org.json.JSONObject
import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Test
import java.time.Instant
class SyncCacheTest {
    private fun page(offset: Int = 0, total: Int = 1, complete: Boolean = true, id: String = "a", auth: String = "grant") = JSONObject()
        .put("schema_version","1.2.0").put("snapshot_id","s").put("authorization",auth).put("watermark",4).put("offset",offset).put("total",total)
        .put("items",JSONArray().put(JSONObject().put("kind","activity").put("id",id).put("value",JSONObject().put("title","allowed"))))
        .put("complete",complete).put("next_page",if(complete) JSONObject.NULL else "next").put("cursor",if(complete) "cursor" else JSONObject.NULL).put("expires_at","2030-01-01T00:00:00Z")
    @Test fun commitsOnlyCompleteAndRejectsDuplicates() {
        val c = SyncCache(); val e = c.invalidate()
        assertTrue(c.snapshot(page(total=2,complete=false),e)); assertNull(c.cursor); assertTrue(c.items().isEmpty())
        assertTrue(c.snapshot(page(offset=1,total=2,id="b"),e)); assertEquals(2,c.items().size)
        c.invalidate(); val epoch = c.epoch
        assertTrue(c.snapshot(page(total=2,complete=false),epoch)); assertFalse(c.snapshot(page(offset=1,total=2),epoch));assertTrue(c.items().isEmpty())
    }
    @Test fun noLateResponseAfterRevokeOrWrongGrant() {
        val c=SyncCache(); val e=c.invalidate(); c.invalidate();assertFalse(c.snapshot(page(),e))
        assertTrue(c.snapshot(page(total=2,complete=false),c.epoch));assertFalse(c.snapshot(page(offset=1,total=2,id="b",auth="wrong"),c.epoch)); assertNull(c.cursor)
    }
    @Test fun rejectsMissingPagesAndExpired() {
        val c=SyncCache();assertFalse(c.snapshot(page(offset=1),c.epoch));assertFalse(c.snapshot(page(total=2),c.epoch))
        assertFalse(c.snapshot(page(),c.epoch,Instant.parse("2031-01-01T00:00:00Z")))
    }
    @Test fun removesAtomicallyAndRejectsWrongCursor() {
        val c=SyncCache();assertTrue(c.snapshot(page(),c.epoch))
        val delta=JSONObject("""{"schema_version":"1.2.0","authorization":"grant","from":4,"through":6,"changes":[{"sequence":6,"kind":"activity","id":"a","operation":"remove"}],"cursor":"new","has_more":false}""")
        assertTrue(c.delta(delta,c.epoch,"cursor"));assertTrue(c.items().isEmpty());assertFalse(c.delta(delta,c.epoch,"cursor"));assertEquals("new",c.cursor)
    }
    @Test fun callerMutationDoesNotChangeCache() {
        val c=SyncCache();assertTrue(c.snapshot(page(),c.epoch));c.items().first().value.put("title","injected")
        assertEquals("allowed",c.items().first().value.getString("title"))
    }
    @Test fun unknownOverflowResetAndFreshness() {
        val unknown=SyncItem("usage","u",JSONObject().put("value",JSONObject.NULL));assertEquals("未知",UsageText.label(unknown));assertTrue(UsageText.stale(unknown))
        val over=SyncItem("usage","u",JSONObject().put("value",132).put("observed_at","2020-01-01T00:00:00Z").put("resets_at","2020-01-02T00:00:00Z"));assertEquals("已用 132%",UsageText.label(over));assertTrue(UsageText.stale(over))
    }
    @Test fun windowNameUsesTitleOrMinutesNotSlotKey() {
        val primary=SyncItem("usage","p",JSONObject().put("window","primary").put("window_minutes",300))
        val weekly=SyncItem("usage","w",JSONObject().put("window","secondary").put("window_minutes",10080))
        val extra=SyncItem("usage","e",JSONObject().put("window","extra:codex-spark").put("title","gpt-reserve").put("window_minutes",10080))
        val odd=SyncItem("usage","o",JSONObject().put("window","primary").put("window_minutes",90))
        val missing=SyncItem("usage","m",JSONObject().put("window","secondary"))
        assertEquals("5 小时",UsageText.windowName(primary))
        assertEquals("7 天",UsageText.windowName(weekly))
        assertEquals("gpt-reserve",UsageText.windowName(extra))
        assertEquals("90 分钟",UsageText.windowName(odd))
        assertEquals("窗口未知",UsageText.windowName(missing))
        val now=Instant.parse("2026-09-20T00:00:00Z")
        assertEquals("2 时 15 分后重置",UsageText.resetCountdown(JSONObject().put("resets_at","2026-09-20T02:15:00Z").let{SyncItem("usage","r",it)},now))
        assertEquals("已到期，等待重置",UsageText.resetCountdown(JSONObject().put("resets_at","2026-09-19T23:00:00Z").let{SyncItem("usage","r",it)},now))
        assertEquals("",UsageText.resetCountdown(SyncItem("usage","r",JSONObject()),now))
    }
    @Test fun endpointsRequireTlsWithoutCredentials() {
        for (url in listOf("http://example.org","https://user:secret@example.org","https://example.org/owner","https://example.org?token=x")) {
            try { DeviceEndpoint(url,true);fail(url) } catch (_: IllegalArgumentException) { }
        }
        assertEquals("wss://example.org/ws",DeviceEndpoint("https://example.org").socket)
        assertEquals("ws://10.0.2.2:19341/ws",DeviceEndpoint("http://10.0.2.2:19341",true).socket)
    }
}
