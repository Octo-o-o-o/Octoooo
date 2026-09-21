package org.octoooo.r6

import android.util.Base64
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import java.util.UUID

class AssistantTransport(private val send: (JSONObject) -> Boolean) {
    private val events = MutableSharedFlow<JSONObject>(extraBufferCapacity = 64)

    fun offer(message: JSONObject) {
        events.tryEmit(message)
    }

    suspend fun uploadPcm(pcm: ByteArray, conversationId: String, turnId: String, sampleRate: Int = 16_000, onSent: (() -> Unit)? = null): JSONObject {
        val audioId = UUID.randomUUID().toString()
        val durationMs = ((pcm.size * 1000L) / (sampleRate * 2)).toInt().coerceIn(1, 15_000)
        return coroutineScope {
            val done = CompletableDeferred<JSONObject>()
            val watcher = launch {
                events.collect { message ->
                    val type = message.optString("type")
                    val id = message.optString("audio_id")
                    when {
                        type == "error" -> done.completeExceptionally(IllegalStateException(AssistantMessages.failureText(message)))
                        type == "audio.result" && id == audioId -> done.complete(message)
                    }
                }
            }
            try {
                check(send(JSONObject()
                    .put("type", "audio.begin")
                    .put("audio_id", audioId)
                    .put("codec", "pcm-s16le")
                    .put("sample_rate", sampleRate)
                    .put("channels", 1)
                    .put("duration_ms", durationMs)
                    .put("conversation_id", conversationId)
                    .put("turn_id", turnId)
                ))
                val chunk = 12_000
                var seq = 0
                var offset = 0
                while (offset < pcm.size) {
                    val end = minOf(offset + chunk, pcm.size)
                    check(send(JSONObject()
                        .put("type", "audio.chunk")
                        .put("audio_id", audioId)
                        .put("seq", seq)
                        .put("data", Base64.encodeToString(pcm.copyOfRange(offset, end), Base64.NO_WRAP))
                    ))
                    seq += 1
                    offset = end
                }
                check(send(JSONObject().put("type", "audio.end").put("audio_id", audioId)))
                onSent?.invoke()
                withTimeout(45_000) { done.await() }
            } finally {
                watcher.cancel()
            }
        }
    }

    suspend fun awaitReply(turnId: String): JSONObject = withTimeout(45_000) {
        events.first { message ->
            message.optString("type") == "assistant.reply" && message.optString("turn_id") == turnId
        }
    }

    fun cancelTurn(conversationId: String, turnId: String?) {
        val body = JSONObject().put("type", "assistant.cancel").put("conversation_id", conversationId)
        if (turnId != null) body.put("turn_id", turnId)
        send(body)
    }
}
