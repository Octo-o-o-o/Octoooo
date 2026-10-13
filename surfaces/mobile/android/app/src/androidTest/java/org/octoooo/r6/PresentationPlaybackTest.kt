package org.octoooo.r6

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.net.ServerSocket
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

@RunWith(AndroidJUnit4::class)
class PresentationPlaybackTest {
    private class Fixture(private val held: String) : AutoCloseable {
        val socket = ServerSocket(0, 8, java.net.InetAddress.getByName("127.0.0.1"))
        val entered = CountDownLatch(1)
        val starts = AtomicInteger()
        val jobs = AtomicInteger()
        val permitAt = java.util.concurrent.atomic.AtomicLong()
        private val release = CountDownLatch(1)
        private val requests = java.util.concurrent.CopyOnWriteArrayList<java.net.Socket>()
        val credentials = DeviceCredentials("http://127.0.0.1:${socket.localPort}", "synthetic", "synthetic-only")
        init {
            thread(isDaemon = true) {
                while (!socket.isClosed) {
                    val client = runCatching { socket.accept() }.getOrNull() ?: break
                    requests.add(client)
                    thread(isDaemon = true) {
                        client.use {
                            runCatching {
                                val reader = client.getInputStream().bufferedReader()
                                val path = reader.readLine().split(" ")[1]
                                var length = 0
                                while (true) {
                                    val line = reader.readLine() ?: return@runCatching
                                    if (line.isEmpty()) break
                                    if (line.startsWith("Content-Length:", true)) length = line.substringAfter(':').trim().toInt()
                                }
                                repeat(length) { reader.read() }
                                if (path.contains(held)) { entered.countDown(); release.await(5, TimeUnit.SECONDS) }
                                if (path == "/v2/presentation/speech-jobs") jobs.incrementAndGet()
                                val json = when {
                                    path.endsWith("/bootstrap") -> """{"tts":{"desired_enabled":true}}"""
                                    path.endsWith("/references") -> """{"references":[{"opaque_ref":"fixture-ref","origin":{"turn":"fixture-turn","kind":"assistant_reply","result_kind":"reply"}}]}"""
                                    path.endsWith("/speech-jobs") -> """{"id":"fixture-job"}"""
                                    path.endsWith("/start") -> {
                                        starts.incrementAndGet(); permitAt.set(System.currentTimeMillis())
                                        """{"may_play":true,"fence_id":"fence","expires_at":${System.currentTimeMillis()+1500}}"""
                                    }
                                    path.endsWith("/renew") -> """{"expires_at":${System.currentTimeMillis()+1500}}"""
                                    path.contains("/envelopes/") -> """{"hop_ms":20,"values":[0.5]}"""
                                    else -> """{"state":"ready"}"""
                                }
                                val body = if (path.contains("/audio/")) wav() else json.toByteArray()
                                client.getOutputStream().write("HTTP/1.1 200 OK\r\nContent-Length: ${body.size}\r\nConnection: close\r\nContent-Type: application/octet-stream\r\n\r\n".toByteArray())
                                client.getOutputStream().write(body)
                            }
                        }
                        requests.remove(client)
                    }
                }
            }
        }
        override fun close() { release.countDown(); socket.close(); requests.forEach { runCatching { it.close() } } }
        private fun wav(): ByteArray {
            val size = 24000 * 2 * 4
            return ByteBuffer.allocate(44 + size).order(ByteOrder.LITTLE_ENDIAN).apply {
                put("RIFF".toByteArray()); putInt(36+size); put("WAVEfmt ".toByteArray()); putInt(16)
                putShort(1); putShort(1); putInt(24000); putInt(48000); putShort(2); putShort(16)
                put("data".toByteArray()); putInt(size); put(ByteArray(size))
            }.array()
        }
    }
    @Test fun cancelWhileEnvelopeIsHeldDoesNotWaitOrCommitStart() {
        Fixture("/envelopes/").use { fixture ->
            val speaker = PresentationSpeaker()
            val worker = thread { speaker.playTurn(fixture.credentials, "fixture-turn") }
            try {
                assertTrue(fixture.entered.await(5, TimeUnit.SECONDS))
                val before = System.nanoTime()
                speaker.stop()
                assertTrue(TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-before) < 250)
                assertFalse(speaker.isPlaying)
                worker.join(3000)
                assertEquals(0, fixture.starts.get())
            } finally { speaker.stop() }
        }
    }
    @Test fun queuedReplyDoesNotPreemptAndCancellationDropsPending() {
        Fixture("/envelopes/").use { fixture ->
            val speaker = PresentationSpeaker()
            try {
                speaker.playTurn(fixture.credentials, "fixture-turn")
                assertTrue(fixture.entered.await(5, TimeUnit.SECONDS))
                speaker.playTurn(fixture.credentials, "fixture-turn")
                Thread.sleep(150)
                assertEquals(1, fixture.jobs.get())
                speaker.stop()
                Thread.sleep(2300)
                assertEquals(1, fixture.jobs.get())
                assertEquals(0, fixture.starts.get())
            } finally { speaker.stop() }
        }
    }
    @Test fun hangingRenewStopsNativeMediaPlayerAtDeadline() {
        Fixture("/renew").use { fixture ->
            val speaker = PresentationSpeaker()
            val worker = thread { speaker.playTurn(fixture.credentials, "fixture-turn") }
            try {
                val waitUntil = System.currentTimeMillis()+5000
                while (!speaker.isPlaying && System.currentTimeMillis()<waitUntil) Thread.sleep(20)
                assertTrue("Native MediaPlayer never started", speaker.isPlaying)
                assertTrue(fixture.entered.await(3, TimeUnit.SECONDS))
                while (System.currentTimeMillis()<fixture.permitAt.get()+1800) Thread.sleep(20)
                assertFalse("Lease watchdog must stop while renew is blocked", speaker.isPlaying)
            } finally { speaker.stop(); worker.join(3000) }
        }
    }
}
