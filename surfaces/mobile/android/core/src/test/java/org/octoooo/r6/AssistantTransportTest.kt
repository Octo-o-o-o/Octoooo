package org.octoooo.r6

import kotlinx.coroutines.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class AssistantTransportTest {
    @Test fun immediateReplySurvivesLaterAwaitAndUnrelatedTraffic() = runBlocking {
        lateinit var transport: AssistantTransport
        var audio = ""
        transport = AssistantTransport { message ->
            when (message.optString("type")) {
                "audio.begin" -> audio = message.getString("audio_id")
                "audio.end" -> {
                    transport.offer(JSONObject().put("type", "audio.result").put("audio_id", audio).put("status", "recognized").put("text", "问题"))
                    transport.offer(JSONObject().put("type", "assistant.reply").put("conversation_id", "c").put("turn_id", "t").put("text", "正确回复"))
                    repeat(100) { transport.offer(JSONObject().put("type", "assistant.status")) }
                }
            }
            true
        }
        assertEquals("recognized", transport.uploadPcm(ByteArray(16000), "c", "t").getString("status"))
        assertEquals("正确回复", transport.awaitReply("t").getString("text"))
    }
    @Test fun resetTerminatesPendingAndLateReplyCannotReachNextRound() = runBlocking {
        val sent = CompletableDeferred<Unit>()
        val transport = AssistantTransport { sent.complete(Unit); true }
        supervisorScope {
            val waiting = async { transport.uploadPcm(ByteArray(16000), "c", "t") }
            sent.await(); transport.reset()
            try { waiting.await(); fail("must end pending") } catch (_: IllegalStateException) {}
            transport.offer(JSONObject().put("type", "assistant.reply").put("conversation_id", "c").put("turn_id", "t"))
            try { transport.awaitReply("t"); fail("old turn must be absent") } catch (_: IllegalStateException) {}
        }
    }
    @Test fun localSendDoesNotCallAcceptedCallback() = runBlocking {
        lateinit var transport: AssistantTransport
        var accepted = 0
        var audio = ""
        transport = AssistantTransport { m ->
            if (m.optString("type").endsWith("audio.begin")) audio = m.getString("audio_id")
            if (m.optString("type") == "audio.end") transport.offer(JSONObject().put("type", "audio.result").put("audio_id", audio).put("status", "recognized"))
            true
        }
        transport.uploadPcm(ByteArray(16000), "c", "t", onSent = { accepted++ }, transcriptionOnly = true)
        assertEquals(0, accepted)
    }
}
