package org.octoooo.r6

import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import java.io.ByteArrayOutputStream
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class DisplayRecorder(private val context: android.content.Context) : AudioCapture {
    companion object {
        const val SAMPLE_RATE = 16_000
        const val MAX_MS = 15_000
        const val MIN_MS = 300
        private const val SETTLE_MS = 180
        private val sources = intArrayOf(
            MediaRecorder.AudioSource.VOICE_RECOGNITION,
            MediaRecorder.AudioSource.MIC,
            MediaRecorder.AudioSource.CAMCORDER,
        )
    }

    private val running = AtomicBoolean(false)
    private val levelAtomic = AtomicInteger(0)
    private var thread: Thread? = null
    private var startedAt = 0L
    private val buffer = ByteArrayOutputStream()
    private val lock = Any()

    override val recording: Boolean get() = running.get()
    override val level: Int get() = levelAtomic.get()
    override val elapsedMs: Long get() = if (startedAt == 0L) 0L else (System.currentTimeMillis() - startedAt).coerceAtMost(MAX_MS.toLong())

    override fun start(): Boolean {
        if (!running.compareAndSet(false, true)) return false
        synchronized(lock) { buffer.reset() }
        levelAtomic.set(0)
        startedAt = System.currentTimeMillis()
        val min = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (min <= 0) {
            running.set(false)
            return false
        }
        val recorder = openRecorder(min) ?: run {
            running.set(false)
            return false
        }
        thread = Thread {
            try {
                recorder.startRecording()
                val chunk = ByteArray(1_024.coerceAtLeast(min.coerceAtMost(2_048)))
                val limit = SAMPLE_RATE * 2 * MAX_MS / 1000
                while (running.get()) {
                    val read = recorder.read(chunk, 0, chunk.size)
                    if (read > 0) {
                        if (elapsedMs >= SETTLE_MS) {
                            levelAtomic.set(VoiceMeter.smooth(levelAtomic.get(), VoiceMeter.pcmLevel(chunk, read)))
                        }
                        synchronized(lock) {
                            if (buffer.size() < limit) buffer.write(chunk, 0, minOf(read, limit - buffer.size()))
                        }
                    }
                    if (elapsedMs >= MAX_MS) break
                }
            } catch (_: Exception) {
            } finally {
                running.set(false)
                try { recorder.stop() } catch (_: Exception) {}
                recorder.release()
            }
        }.also { it.start() }
        return true
    }

    override fun stop(): ByteArray {
        running.set(false)
        thread?.join(800)
        thread = null
        startedAt = 0L
        levelAtomic.set(0)
        synchronized(lock) { return buffer.toByteArray() }
    }

    override fun cancel() {
        stop()
        synchronized(lock) { buffer.reset() }
    }

    private fun openRecorder(minBuffer: Int): AudioRecord? {
        if (context.checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != android.content.pm.PackageManager.PERMISSION_GRANTED) return null
        for (source in sources) {
            val recorder = try {
                AudioRecord.Builder()
                    .setAudioSource(source)
                    .setAudioFormat(
                        AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(SAMPLE_RATE)
                            .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
                            .build(),
                    )
                    .setBufferSizeInBytes(minBuffer * 2)
                    .build()
            } catch (_: SecurityException) {
                return null
            } catch (_: Exception) {
                null
            }
            if (recorder == null) continue
            if (recorder.state == AudioRecord.STATE_INITIALIZED) return recorder
            recorder.release()
        }
        return null
    }
}
