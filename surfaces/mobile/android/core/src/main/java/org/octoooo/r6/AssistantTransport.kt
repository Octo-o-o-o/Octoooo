package org.octoooo.r6

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import java.util.Base64
import java.util.UUID

/** Registered before sending: terminal replies survive a later UI await. */
class AssistantTransport(private val send: (JSONObject) -> Boolean) {
    private data class Round(val conversation: String, val audio: String, val accepted: (() -> Unit)?,
        val result: CompletableDeferred<JSONObject> = CompletableDeferred(),
        val reply: CompletableDeferred<JSONObject> = CompletableDeferred())
    private val rounds = mutableMapOf<String, Round>()

    @Synchronized fun offer(message: JSONObject) {
        val type = message.optString("type")
        if (type == "error") {
            reset(AssistantMessages.failureText(message))
            return
        }
        val round = if (type.startsWith("audio.")) rounds.values.firstOrNull { it.audio == message.optString("audio_id") }
            else rounds[message.optString("turn_id")]?.takeIf { it.conversation == message.optString("conversation_id") }
        if (round == null) return
        when (type) {
            "audio.accepted" -> round.accepted?.invoke()
            "audio.result" -> round.result.complete(message)
            "assistant.reply" -> round.reply.complete(message)
        }
    }

    @Synchronized fun reset(reason: String = "连接已中断，本轮等待已结束") {
        rounds.values.forEach { round ->
            round.result.completeExceptionally(IllegalStateException(reason))
            round.reply.completeExceptionally(IllegalStateException(reason))
        }
        rounds.clear()
    }

    suspend fun uploadPcm(pcm: ByteArray, conversationId: String, turnId: String, sampleRate: Int = 16_000, onSent: (() -> Unit)? = null, transcriptionOnly: Boolean = false): JSONObject {
        require(sampleRate == 16_000 && pcm.isNotEmpty() && pcm.size % 2 == 0 && pcm.size <= 960_000) { "录音格式或长度无效" }
        val audioId = UUID.randomUUID().toString()
        val round = Round(conversationId, audioId, onSent)
        synchronized(this) {
            check(rounds.size < 4 && !rounds.containsKey(turnId)) { "请先结束上一轮提问" }
            rounds[turnId] = round
        }
        try {
            check(send(JSONObject().put("type", if (transcriptionOnly) "agent-input.audio.begin" else "audio.begin").put("audio_id", audioId)
                .put("codec", "pcm-s16le").put("sample_rate", sampleRate).put("channels", 1)
                .put("duration_ms", maxOf(1, (pcm.size * 1000L / (sampleRate * 2)).toInt()))
                .put("conversation_id", conversationId).put("turn_id", turnId)))
            var offset = 0
            var seq = 0
            while (offset < pcm.size) {
                val end = minOf(offset + 12_000, pcm.size)
                check(send(JSONObject().put("type", "audio.chunk").put("audio_id", audioId).put("seq", seq++)
                    .put("data", Base64.getEncoder().encodeToString(pcm.copyOfRange(offset, end)))))
                offset = end
            }
            check(send(JSONObject().put("type", "audio.end").put("audio_id", audioId)))
            val result = withTimeout(45_000) { round.result.await() }
            if (transcriptionOnly || result.optString("status") != "recognized") synchronized(this) { rounds.remove(turnId) }
            return result
        } catch (error: Exception) {
            cancelTurn(conversationId, turnId)
            throw error
        }
    }

    suspend fun awaitReply(turnId: String): JSONObject {
        val round = synchronized(this) { rounds[turnId] } ?: error("本轮已失效，请重新提问")
        try { return withTimeout(45_000) { round.reply.await() } }
        finally { synchronized(this) { rounds.remove(turnId) } }
    }

    @Synchronized fun cancelTurn(conversationId: String, turnId: String?) {
        rounds.filter { (id, round) -> round.conversation == conversationId && (turnId == null || id == turnId) }
            .keys.toList().forEach { id -> rounds.remove(id)?.let { it.result.cancel(); it.reply.cancel() } }
        val body = JSONObject().put("type", "assistant.cancel").put("conversation_id", conversationId)
        if (turnId != null) body.put("turn_id", turnId)
        send(body)
    }
}
