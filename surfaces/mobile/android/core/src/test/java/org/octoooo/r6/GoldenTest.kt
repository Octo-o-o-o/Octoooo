package org.octoooo.r6
import org.json.JSONObject
import org.json.JSONArray
import org.junit.Test
import org.junit.Assert.*
import java.time.Instant
class GoldenTest {
    private fun fixture(name:String)=java.io.File(System.getProperty("r6.fixtures"),"$name.json").readText()
    @Test fun sharedWirePagesReadAndRevoke() {
        val pages=JSONArray(fixture("snapshot-pages"));val d=JSONObject(fixture("delta-read"))
        val now=Instant.parse(pages.getJSONObject(0).getString("expires_at")).minusSeconds(1)
        val c=SyncCache();val e=c.invalidate();assertEquals(2,pages.length())
        assertTrue(c.snapshot(pages.getJSONObject(0),e,now));assertTrue(c.items().isEmpty())
        assertTrue(c.snapshot(pages.getJSONObject(1),e,now));assertEquals(53,c.items().size)
        val source=c.items().first{it.kind=="source"}.value.toString()
        assertTrue(c.delta(d,e,c.cursor!!));assertEquals("read",c.items().first{it.id=="00000000-0000-4000-8000-000000000001"}.value.getString("status"))
        assertEquals(source,c.items().first{it.kind=="source"}.value.toString())
        c.invalidate();assertFalse(c.snapshot(pages.getJSONObject(0),e,now));assertTrue(c.items().isEmpty())
    }
    @Test fun sharedWireRejectsMissingPageAndGap() {
        val pages=JSONArray(fixture("snapshot-pages"));val now=Instant.parse(pages.getJSONObject(0).getString("expires_at")).minusSeconds(1)
        val c=SyncCache();assertFalse(c.snapshot(pages.getJSONObject(1),c.epoch,now))
        for(i in 0 until pages.length()) assertTrue(c.snapshot(pages.getJSONObject(i),c.epoch,now))
        val bad=JSONObject(fixture("delta-read")).put("from",-1)
        assertFalse(c.delta(bad,c.epoch,c.cursor!!));assertTrue(c.items().isEmpty())
    }
}
