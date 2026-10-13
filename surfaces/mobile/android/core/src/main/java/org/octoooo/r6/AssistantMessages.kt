package org.octoooo.r6

import org.json.JSONObject

data class AssistantConfirmation(val id: String, val prompt: String)
data class AssistantReply(
    val type: String,
    val conversationId: String,
    val turnId: String,
    val status: String,
    val intent: String?,
    val text: String,
    val speech: String?,
    val confirmation: AssistantConfirmation?,
    val errorCode: String?,
    val errorMessage: String?,
)

data class AssistantActionResult(
    val type: String,
    val conversationId: String,
    val turnId: String,
    val confirmationId: String,
    val status: String,
    val text: String,
    val speech: String?,
    val code: String?,
)

data class AssistantConfirmCopy(val question: String, val target: String, val note: String)

object AssistantMessages {
    fun spoken(speech: String?, text: String): String = utf8Bound(speech?.takeIf { it.isNotEmpty() } ?: text, 300)

    fun utf8Bound(text: String, maxBytes: Int): String {
        if (text.toByteArray(Charsets.UTF_8).size <= maxBytes) return text
        val ellipsis = "…"
        val limit = maxBytes - ellipsis.toByteArray(Charsets.UTF_8).size
        if (limit <= 0) return ""
        val out = StringBuilder()
        var used = 0
        var index = 0
        while (index < text.length) {
            val point = text.codePointAt(index)
            val size = Character.charCount(point)
            val bytes = String(Character.toChars(point)).toByteArray(Charsets.UTF_8).size
            if (used + bytes > limit) break
            out.appendCodePoint(point)
            used += bytes
            index += size
        }
        return out.toString() + ellipsis
    }

    fun reply(value: JSONObject): AssistantReply {
        val confirmation = value.optJSONObject("confirmation")
        val error = value.optJSONObject("error")
        return AssistantReply(
            type = value.optString("type"),
            conversationId = value.optString("conversation_id"),
            turnId = value.optString("turn_id"),
            status = value.optString("status"),
            intent = value.optString("intent").takeIf { it.isNotEmpty() },
            text = value.optString("text"),
            speech = value.optString("speech").takeIf { it.isNotEmpty() },
            confirmation = confirmation?.let {
                AssistantConfirmation(it.optString("id"), it.optString("prompt"))
            },
            errorCode = error?.optString("code")?.takeIf { it.isNotEmpty() },
            errorMessage = error?.optString("message")?.takeIf { it.isNotEmpty() },
        )
    }

    fun action(value: JSONObject): AssistantActionResult = AssistantActionResult(
        type = value.optString("type"),
        conversationId = value.optString("conversation_id"),
        turnId = value.optString("turn_id"),
        confirmationId = value.optString("confirmation_id"),
        status = value.optString("status"),
        text = value.optString("text"),
        speech = value.optString("speech").takeIf { it.isNotEmpty() },
        code = value.optString("code").takeIf { it.isNotEmpty() },
    )

    fun confirmCopy(text: String): AssistantConfirmCopy {
        val lines = text.split('\n')
        if (lines.isEmpty() || lines.all { it.isEmpty() }) {
            return AssistantConfirmCopy("", "", "只有点按确认才会修改事项。")
        }
        if (lines.size == 1) {
            return AssistantConfirmCopy(lines[0], "", "只有点按确认才会修改事项。")
        }
        if (lines.size == 2) {
            return if (lines[1].contains('「') || lines[1].contains('」')) {
                AssistantConfirmCopy(lines[0], lines[1], "只有点按确认才会修改事项。")
            } else {
                AssistantConfirmCopy(lines[0], "", lines[1])
            }
        }
        return AssistantConfirmCopy(lines[0], lines[1], lines.drop(2).joinToString("\n").ifEmpty { "只有点按确认才会修改事项。" })
    }

    fun failureText(value: JSONObject): String {
        val type = value.optString("type")
        if (type == "error") return value.optString("error").ifEmpty { "请求未完成，请重试。" }
        if (type == "audio.result") {
            return when (value.optString("status")) {
                "unconfigured" -> "语音识别服务未配置，请在电脑端设置。"
                "cancelled" -> "已取消，本轮不会继续处理。"
                else -> value.optString("error").ifEmpty { "没有完成，请重试。" }
            }
        }
        return value.optString("error").ifEmpty { "没有完成，请重试。" }
    }
}
