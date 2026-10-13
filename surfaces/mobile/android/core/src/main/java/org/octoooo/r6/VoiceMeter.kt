package org.octoooo.r6

object VoiceMeter {
    fun pcmLevel(pcm: ByteArray, length: Int = pcm.size): Int {
        if (length < 2) return 0
        var sum = 0L
        var peak = 0
        var samples = 0
        var index = 0
        while (index + 1 < length) {
            val sample = (pcm[index].toInt() and 0xff) or (pcm[index + 1].toInt() shl 8)
            val amplitude = kotlin.math.abs(sample.toShort().toInt())
            if (amplitude > peak) peak = amplitude
            sum += amplitude
            samples += 1
            index += 2
        }
        if (samples == 0) return 0
        val mean = (sum / samples).toInt()
        val fromMean = mean * 100 / 350
        val fromPeak = peak * 100 / 8_000
        return maxOf(fromMean, fromPeak).coerceIn(0, 100)
    }

    fun smooth(previous: Int, measured: Int): Int {
        val prev = previous.coerceIn(0, 100)
        val next = measured.coerceIn(0, 100)
        return if (next >= prev) (prev + next * 3) / 4 else (prev * 3 + next) / 4
    }
}
