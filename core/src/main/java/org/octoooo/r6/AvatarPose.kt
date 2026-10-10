package org.octoooo.r6

/** 嘴型跟播放位置。没有嘴图时返回 idle，调用方继续画 poster。 */
object AvatarPose {
    fun frame(positionMs: Long, hopMs: Int, energies: DoubleArray, mouthImages: Boolean, playing: Boolean): String {
        if (!mouthImages) return "idle"
        if (!playing || hopMs <= 0 || energies.isEmpty() || positionMs < 0) return "mouth_closed"
        val index = (positionMs / hopMs).toInt().coerceIn(0, energies.lastIndex)
        val energy = energies[index]
        return when {
            energy > 0.18 -> "mouth_open"
            energy > 0.06 -> "mouth_half"
            else -> "mouth_closed"
        }
    }
}

/** 终态上报：没进队列或网络没成功都不能写成服务端已确认。 */
object TerminalReport {
    fun label(queued: Boolean, status: Int?): String = when {
        !queued -> "unknown"
        status == null -> "attempted"
        status in 200..299 -> "acknowledged"
        else -> "unknown"
    }
}
