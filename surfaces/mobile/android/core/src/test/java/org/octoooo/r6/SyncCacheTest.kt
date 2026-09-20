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
    @Test fun endpointsRequireTlsWithoutCredentials() {
        for (url in listOf("http://example.org","https://user:secret@example.org","https://example.org/owner","https://example.org?token=x")) {
            try { DeviceEndpoint(url,true);fail(url) } catch (_: IllegalArgumentException) { }
        }
        assertEquals("wss://example.org/ws",DeviceEndpoint("https://example.org").socket)
        assertEquals("ws://10.0.2.2:19341/ws",DeviceEndpoint("http://10.0.2.2:19341",true).socket)
    }
    @Test fun unitsNeverBecomePercent() {
        fun label(metric: String, value: Double, currency: String? = null): String = UsageText.label(
            SyncItem("usage", "units", JSONObject().put("metric", metric).put("value", value).put("currency", currency)))
        assertEquals("已用 15300 tokens", label("used_tokens", 15300.0))
        assertEquals("已花费 USD 3.25", label("spent_amount", 3.25, "USD"))
        assertEquals("余额 CNY 0", label("balance_amount", 0.0, "CNY"))
        assertEquals("已花费 USD 0.001", label("spent_amount", 0.001, "USD"))
        assertEquals("未知", label("used_tokens", 1.5))
        assertEquals("未知", label("spent_amount", 3.25))
        assertEquals("未知", label("balance_amount", 3.0, "usd"))
        assertEquals("未知", label("future_metric", 3.0))
    }
}
