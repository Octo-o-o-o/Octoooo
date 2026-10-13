package org.octoooo.r6

interface AudioCapture {
    val recording: Boolean
    val level: Int
    val elapsedMs: Long
    fun start(): Boolean
    fun stop(): ByteArray
    fun cancel()

    companion object {
        const val SAMPLE_RATE = 16_000
        const val MAX_MS = 15_000
        const val MIN_MS = 300
    }
}
