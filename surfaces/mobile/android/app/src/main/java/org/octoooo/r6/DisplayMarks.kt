package org.octoooo.r6

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.octoooo.r6.app.R

private fun brandKey(id: String, name: String = ""): String {
    val hay = "$id $name".lowercase()
    return when {
        "antigravity" in hay || "agy" in hay -> "antigravity"
        "claude" in hay || "anthropic" in hay -> "claude"
        "chatgpt" in hay || "openai" in hay || "codex" in hay -> "codex"
        "kimi" in hay || "moonshot" in hay -> "kimi"
        "grok-bot" in hay || ("grok" in hay && "bot" in hay) -> "grok-bot"
        "grok" in hay || "xai" in hay -> "grok"
        "glm" in hay || "zai" in hay || "zhipu" in hay -> "glm"
        "devin" in hay || "cognition" in hay -> "devin"
        "gemini" in hay -> "gemini"
        "perplexity" in hay -> "perplexity"
        "qwen" in hay || "tongyi" in hay -> "qwen"
        "dsh" in hay || "harness" in hay || "deepseek" in hay -> "deepseek"
        "opencode" in hay -> "opencode"
        "windsurf" in hay || "codeium" in hay -> "windsurf"
        "codebuddy" in hay || "workbuddy" in hay -> "codebuddy"
        "qoder" in hay -> "qoder"
        "zcode" in hay -> "glm"
        "cursor" in hay -> "cursor"
        else -> id.lowercase()
    }
}

private fun brandColor(id: String, name: String, bg: Color): Color {
    val light = bg.luminance() > 0.5f
    return when (brandKey(id, name)) {
        "claude" -> Color(0xFFD97757)
        "codex" -> Color(0xFF10A37F)
        "cursor" -> if (light) Color(0xFF171717) else Color(0xFFF2F2F2)
        "kimi" -> Color(0xFF1783FF)
        "grok" -> if (light) Color(0xFF111111) else Color(0xFFF4F4F4)
        "grok-bot" -> if (light) Color(0xFF111111) else Color(0xFFF4F4F4)
        "glm" -> if (light) Color(0xFF171717) else Color(0xFFF4F4F4)
        "devin" -> if (light) Color(0xFF111111) else Color(0xFFF4F4F4)
        "opencode" -> if (light) Color(0xFF171717) else Color(0xFFF4F4F4)
        "windsurf" -> Color(0xFF00A88F)
        "antigravity" -> Color(0xFF3186FF)
        "gemini" -> Color(0xFF3186FF)
        "perplexity" -> Color(0xFF20808D)
        "qwen" -> Color(0xFF615CED)
        "deepseek" -> Color(0xFF4D6BFE)
        else -> if (light) Color(0xFF1B1E24) else Color(0xFFEAF7FF)
    }
}

@Composable
fun AnyviaMark(size: Dp = 24.dp, onDark: Boolean? = null, modifier: Modifier = Modifier) {
    val bg = LocalDisplayPalette.current.bg
    val light = if (onDark != null) !onDark else bg.luminance() > 0.5f
    Image(
        painter = painterResource(if (light) R.drawable.ic_anyvia else R.drawable.ic_anyvia_dark),
        contentDescription = null,
        modifier = modifier.size(size),
    )
}

@Composable
fun AgentMark(id: String, name: String, size: Dp = 28.dp, onDark: Boolean? = null) {
    val bg = LocalDisplayPalette.current.bg
    val surface = if (onDark == true) Color(0xFF111111) else bg
    val light = if (onDark != null) !onDark else bg.luminance() > 0.5f
    val key = brandKey(id, name)
    val color = brandColor(id, name, surface)
    val officialColor = key == "kimi" || key == "antigravity" || key == "gemini"
    val res = when (key) {
        "antigravity" -> R.drawable.ic_agent_antigravity
        "claude" -> R.drawable.ic_agent_claude
        "codex" -> R.drawable.ic_agent_codex
        "cursor" -> R.drawable.ic_agent_cursor
        "kimi" -> if (light) R.drawable.ic_agent_kimi else R.drawable.ic_agent_kimi_on_dark
        "grok" -> R.drawable.ic_agent_grok
        "grok-bot" -> R.drawable.ic_agent_grok_bot
        "glm" -> R.drawable.ic_agent_glm
        "devin" -> R.drawable.ic_agent_devin
        "gemini" -> R.drawable.ic_agent_gemini
        "perplexity" -> R.drawable.ic_agent_perplexity
        "qwen" -> R.drawable.ic_agent_qwen
        "deepseek" -> R.drawable.ic_agent_deepseek
        "opencode" -> R.drawable.ic_agent_opencode
        "windsurf" -> R.drawable.ic_agent_windsurf
        else -> null
    }
    if (res != null) {
        Image(
            painter = painterResource(res),
            contentDescription = name,
            colorFilter = if (officialColor) null else ColorFilter.tint(color),
            modifier = Modifier.size(size),
        )
        return
    }
    val letter = name.firstOrNull()?.uppercaseChar()?.toString() ?: "?"
    Box(
        Modifier.size(size).clip(RoundedCornerShape(7.dp)).background(color),
        contentAlignment = Alignment.Center,
    ) {
        Text(letter, color = Color.White, fontSize = (size.value * 0.42f).sp, fontWeight = FontWeight.Bold)
    }
}

