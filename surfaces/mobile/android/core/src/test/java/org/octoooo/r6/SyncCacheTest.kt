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
    @Test fun moneyKeepsCurrencyAndDecimals() {
        val balance = SyncItem("usage", "balance", JSONObject().put("metric", "token_count").put("window", "money:balance:cny").put("value", 12.34))
        assertEquals("¥12.34", UsageText.label(balance)); assertEquals("余额", UsageText.windowName(balance))
        val today = SyncItem("usage", "today", JSONObject().put("metric", "token_count").put("window", "money:today:usd").put("value", 0.12))
        assertEquals("$0.12", UsageText.label(today)); assertEquals("今日费用", UsageText.windowName(today))
    }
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
    @Test fun relativeTimeUsesMinutesHoursDays() {
        val now=Instant.parse("2026-09-21T03:10:00Z")
        assertEquals("刚刚", DisplayTime.relative("2026-09-21T03:10:00Z", now))
        assertEquals("3分钟前", DisplayTime.relative("2026-09-21T03:07:00Z", now))
        assertEquals("2小时前", DisplayTime.relative("2026-09-21T01:10:00Z", now))
        assertEquals("2天前", DisplayTime.relative("2026-09-19T03:10:00Z", now))
    }
    @Test fun unknownOverflowResetAndFreshness() {
        val unknown=SyncItem("usage","u",JSONObject().put("value",JSONObject.NULL));assertEquals("未知",UsageText.label(unknown));assertTrue(UsageText.stale(unknown))
        val over=SyncItem("usage","u",JSONObject().put("value",132).put("observed_at","2020-01-01T00:00:00Z").put("resets_at","2020-01-02T00:00:00Z"));assertEquals("已用 132%",UsageText.label(over));assertTrue(UsageText.stale(over))
        val tokens=SyncItem("usage","t",JSONObject().put("metric","token_count").put("value",15000).put("window","token:24h"))
        assertEquals("1.5 万 token",UsageText.label(tokens))
        assertEquals("24 小时",UsageText.windowName(tokens))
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
        assertEquals("额度",UsageText.windowName(missing))
        val grok=SyncItem("usage","g",JSONObject().put("provider","cursor").put("window","extra:cursor-grok-bot").put("window_minutes",10080))
        val own=SyncItem("usage","o2",JSONObject().put("provider","cursor").put("window","primary").put("window_minutes",43200))
        val titled=SyncItem("usage","t",JSONObject().put("provider","cursor").put("window","extra:cursor-grok-bot").put("title","Grok Bot").put("window_minutes",10080))
        assertEquals("Grok Bot",UsageText.windowName(grok))
        assertEquals("主要 · 30 天",UsageText.windowName(own))
        assertEquals("Grok Bot",UsageText.windowName(titled))
        assertEquals(UsageText.CursorLane.ThirdParty,UsageText.cursorLane(grok))
        assertEquals(UsageText.CursorLane.Own,UsageText.cursorLane(own))
        assertEquals("02:04",DisplayTime.hhmm("2026-09-19T18:04:00Z"))
        assertEquals("18:00",DisplayTime.hhmm("2026-09-19T10:00:00Z"))
        assertEquals("09-21 周一",DisplayTime.nowDate(Instant.parse("2026-09-20T16:10:00Z")))
        assertEquals("09-20 周日",DisplayTime.nowDate(Instant.parse("2026-09-20T00:00:00Z")))
        val now=Instant.parse("2026-09-20T00:00:00Z")
        assertEquals("2 时 15 分后重置",UsageText.resetCountdown(JSONObject().put("resets_at","2026-09-20T02:15:00Z").let{SyncItem("usage","r",it)},now))
        assertEquals("5 天 7 时后重置",UsageText.resetCountdown(JSONObject().put("resets_at","2026-09-25T07:00:00Z").let{SyncItem("usage","r",it)},now))
        assertEquals("已到期，等待重置",UsageText.resetCountdown(JSONObject().put("resets_at","2026-09-19T23:00:00Z").let{SyncItem("usage","r",it)},now))
        assertEquals("",UsageText.resetCountdown(SyncItem("usage","r",JSONObject()),now))
        val claude=listOf(
            SyncItem("usage","c1",JSONObject().put("provider","claude").put("window","primary").put("window_minutes",300).put("value",0)),
            SyncItem("usage","c2",JSONObject().put("provider","claude").put("window","secondary").put("window_minutes",10080).put("value",99)),
            SyncItem("usage","c3",JSONObject().put("provider","claude").put("window","extra:claude-weekly-scoped-fable").put("title","Fable only").put("window_minutes",10080).put("value",91)),
        )
        assertEquals(listOf("5 小时","7 天"),UsageText.featured("claude",claude).map{it.first})
        val cursor=listOf(
            SyncItem("usage","p",JSONObject().put("provider","cursor").put("window","primary").put("window_minutes",43200).put("value",76)),
            SyncItem("usage","s",JSONObject().put("provider","cursor").put("window","secondary").put("window_minutes",43200).put("value",75)),
            SyncItem("usage","t2",JSONObject().put("provider","cursor").put("window","tertiary").put("window_minutes",43200).put("value",100)),
            SyncItem("usage","g2",JSONObject().put("provider","cursor").put("window","extra:cursor-grok-bot").put("title","Grok Bot").put("window_minutes",10080).put("value",0)),
        )
        assertEquals(listOf("自有"),UsageText.featured("cursor",cursor).map{it.first})
        assertEquals(76.0,UsageText.featured("cursor",cursor)[0].second.value.optDouble("value"),0.01)
        val kimi=listOf(
            SyncItem("usage","k1",JSONObject().put("provider","kimi").put("window","primary").put("window_minutes",10080).put("value",0)),
            SyncItem("usage","k2",JSONObject().put("provider","kimi").put("window","secondary").put("window_minutes",300).put("value",0)),
        )
        assertEquals(listOf("5 小时","7 天"),UsageText.featured("kimi",kimi).map{it.first})
        val dest=listOf(
            SyncItem("usage","d1",JSONObject().put("provider","devin").put("window","primary").put("window_minutes",1440).put("value",0)),
            SyncItem("usage","d2",JSONObject().put("provider","devin").put("window","secondary").put("window_minutes",10080).put("value",50)),
        )
        assertEquals(listOf("今日","7 天"),UsageText.featured("devin",dest).map{it.first})
        val grokBuild=listOf(
            SyncItem("usage","gb1",JSONObject().put("provider","grok").put("window","primary").put("value",37)),
        )
        assertEquals(listOf("额度"),UsageText.featured("grok",grokBuild).map{it.first})
        val codex=listOf(SyncItem("usage","x1",JSONObject().put("provider","codex").put("window","secondary").put("window_minutes",10080).put("value",57)))
        val glm=listOf(
            SyncItem("usage","z1",JSONObject().put("provider","zai").put("window","primary").put("window_minutes",10080).put("value",12)),
            SyncItem("usage","z2",JSONObject().put("provider","glm").put("window","secondary").put("window_minutes",300).put("value",8)),
        )
        val withoutGlm=UsageBoard.cards(claude+codex+cursor+kimi+dest+grokBuild)
        assertEquals(listOf("Claude","Codex","Cursor","Grok Build","Kimi","Devin","Grok Bot"), withoutGlm.map{it.name})
        assertEquals(listOf(2,2,3), UsageBoard.pack(withoutGlm).map{it.size})
        val board=UsageBoard.cards(claude+codex+cursor+kimi+glm+dest+grokBuild)
        assertEquals(listOf("Claude","Codex","Cursor","Grok Build","Kimi","GLM","Devin","Grok Bot"), board.map{it.name})
        assertEquals(listOf("zai"), board.filter{it.name=="GLM"}.map{it.id})
        assertEquals(listOf("5 小时","7 天"), board.first{it.name=="GLM"}.rows.map{it.first})
        assertEquals(listOf(2,2,4), UsageBoard.pack(board).map{it.size})
        assertEquals(listOf(2,2,2), UsageBoard.rowSizes(6))
        assertEquals(listOf(2,2,3), UsageBoard.rowSizes(7))
        assertEquals(listOf(2,2,4), UsageBoard.rowSizes(8))
        assertEquals(listOf(2,3,4), UsageBoard.rowSizes(9))
        assertEquals(listOf(2,4,4), UsageBoard.rowSizes(10))
        assertEquals(listOf(3,4,4), UsageBoard.rowSizes(11))
        assertEquals(listOf(4,4,4), UsageBoard.rowSizes(12))
        assertEquals(listOf(4,4,4,1), UsageBoard.rowSizes(13))
        val claudeA=listOf(
            SyncItem("usage","ca1",JSONObject().put("provider","claude").put("account","alice@example.com").put("window","primary").put("window_minutes",300).put("value",10)),
            SyncItem("usage","ca2",JSONObject().put("provider","claude").put("account","alice@example.com").put("window","secondary").put("window_minutes",10080).put("value",20)),
        )
        val claudeB=listOf(
            SyncItem("usage","cb1",JSONObject().put("provider","claude").put("account","bob@example.com").put("window","primary").put("window_minutes",300).put("value",30)),
        )
        val split=UsageBoard.cards(claudeA+claudeB)
        assertEquals(listOf("Claude","Claude"), split.map{it.name})
        assertEquals(listOf("alice","bob"), split.map{it.account})
        assertEquals("alice",UsageBoard.accountLabel(claudeA[0]))
        assertEquals(listOf("alice"), UsageBoard.cards(claudeA).map{it.account})
        assertEquals("工作",UsageBoard.accountLabel(SyncItem("usage","l",JSONObject().put("provider","claude").put("account","aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa").put("account_label","工作"))))
        assertEquals("",UsageBoard.accountLabel(SyncItem("usage","h",JSONObject().put("provider","claude").put("account","claude"))))
        val kimiMix=listOf(
            SyncItem("usage","kp",JSONObject().put("provider","kimi").put("account","kimi").put("window","primary").put("window_minutes",300).put("value",6).put("metric","used_percent")),
            SyncItem("usage","ks",JSONObject().put("provider","kimi").put("account","kimi").put("window","secondary").put("window_minutes",10080).put("value",15).put("metric","used_percent")),
            SyncItem("usage","kt1",JSONObject().put("provider","kimi").put("account","kimi").put("account_label","Kimi").put("window","token:24h").put("window_minutes",1440).put("value",2000).put("metric","token_count")),
            SyncItem("usage","kt7",JSONObject().put("provider","kimi").put("account","kimi").put("account_label","Kimi").put("window","token:7d").put("window_minutes",10080).put("value",4000).put("metric","token_count")),
        )
        val mixed=UsageBoard.cards(kimiMix)
        assertEquals(listOf("Kimi"), mixed.map{it.name})
        assertEquals(listOf("kimi"), mixed.map{it.id})
        assertEquals(listOf(""), mixed.map{it.account})
        assertEquals(listOf("5 小时","7 天"), mixed[0].rows.map{it.first})
        val open=listOf(
            SyncItem("usage","oa",JSONObject().put("provider","opencode").put("account","anthropic").put("account_label","Anthropic").put("window","token:24h").put("window_minutes",1440).put("value",17).put("metric","token_count")),
            SyncItem("usage","od",JSONObject().put("provider","opencode").put("account","deepseek").put("account_label","DeepSeek").put("window","token:24h").put("window_minutes",1440).put("value",36).put("metric","token_count")),
        )
        assertEquals(listOf("OpenCode","OpenCode"), UsageBoard.cards(open).map{it.name})
        assertEquals(listOf("Anthropic","DeepSeek"), UsageBoard.cards(open).map{it.account})
        val agyHash="a".repeat(64)
        val agy=listOf(
            SyncItem("usage","ag1",JSONObject().put("provider","antigravity").put("account",agyHash).put("window","primary").put("window_minutes",300).put("value",12)),
            SyncItem("usage","ag2",JSONObject().put("provider","antigravity").put("account",agyHash).put("window","secondary").put("window_minutes",10080).put("value",24)),
            SyncItem("usage","ag3",JSONObject().put("provider","antigravity").put("account",agyHash).put("window","extra:antigravity-3p-5h").put("window_minutes",300).put("value",0)),
            SyncItem("usage","ag4",JSONObject().put("provider","antigravity").put("account",agyHash).put("window","extra:antigravity-3p-weekly").put("window_minutes",10080).put("value",28.9)),
        )
        assertEquals("Antigravity", UsageBoard.displayName("antigravity"))
        assertEquals("", UsageBoard.accountLabel(agy[0]))
        assertEquals(listOf("Gemini · 5 小时","Gemini · 7 天","Claude/GPT · 5 小时","Claude/GPT · 7 天"), agy.map{UsageText.windowName(it)})
        val agyCards=UsageBoard.cards(agy)
        assertEquals(listOf("Antigravity · Gemini","Antigravity · Claude/GPT"), agyCards.map{it.name})
        assertEquals(listOf("antigravity","antigravity:3p"), agyCards.map{it.id})
        assertEquals(listOf("",""), agyCards.map{it.account})
        assertEquals(listOf("5 小时","7 天"), agyCards[0].rows.map{it.first})
        assertEquals(listOf("5 小时","7 天"), agyCards[1].rows.map{it.first})
        val zaiMcp=listOf(
            SyncItem("usage","zm1",JSONObject().put("provider","zai").put("window","primary").put("window_minutes",300).put("value",1)),
            SyncItem("usage","zm2",JSONObject().put("provider","zai").put("window","extra:mcp").put("value",100)),
        )
        assertEquals(listOf("5 小时","MCP"), UsageBoard.cards(zaiMcp).single().rows.map{it.first})
    }
    @Test fun endpointsRequireTlsWithoutCredentials() {
        for (url in listOf("http://example.org","https://user:secret@example.org","https://example.org/owner","https://example.org?token=x")) {
            try { DeviceEndpoint(url,true);fail(url) } catch (_: IllegalArgumentException) { }
        }
        assertEquals("wss://example.org/ws",DeviceEndpoint("https://example.org").socket)
        assertEquals("ws://10.0.2.2:19341/ws",DeviceEndpoint("http://10.0.2.2:19341",true).socket)
    }
}
