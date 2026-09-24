package org.octoooo.r6

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.Timer
import java.util.TimerTask
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.TimeUnit

/** 从已配对网关取本轮语音回复。自动意图；录音或取消会使这一代请求失效。 */
class PresentationSpeaker {
    private val playback = ThreadPoolExecutor(1, 1, 5L, TimeUnit.SECONDS, ArrayBlockingQueue<Runnable>(16),
        { task -> Thread(task, "anyvia-speech-playback").apply { isDaemon = true } }).apply { allowCoreThreadTimeOut(true) }
    @Volatile private var queueGeneration = 0
    private fun enqueue(action: (Int) -> Unit) {
        val queued = queueGeneration
        try { playback.execute { if (queued == queueGeneration) action(queued) } }
        catch (_: RejectedExecutionException) { /* Bounded queue: do not start another billable job. */ }
    }
    private var player: MediaPlayer? = null
    val isPlaying: Boolean get() = synchronized(this) { runCatching { player?.isPlaying == true }.getOrDefault(false) }
    private var speechFile: File? = null
    @Volatile private var generation = 0
    @Volatile private var expiresAt = 0L
    private var watchdog: Timer? = null
    private data class Job(val root: String, val credentials: DeviceCredentials, val id: String, var started: Boolean = false)
    private var activeJob: Job? = null
    @Volatile var lastTerminal: String = "unknown"
    @Volatile var avatarDesired: Boolean = false
    @Volatile var avatarConfigurable: Boolean = false
    var onFrame: ((Bitmap?) -> Unit)? = null
    var onAvatarDesired: ((Boolean) -> Unit)? = null
    private val main = Handler(Looper.getMainLooper())
    private var poster: Bitmap? = null
    private val mouths = HashMap<String, Bitmap>()
    private var energies = DoubleArray(0)
    private var hopMs = 20
    @Volatile private var avatarEpoch = 0
    private data class Envelope(val values: DoubleArray, val hop: Int)
    private val hitl = HitlAdmission()
    private val hitlGeneration = HashMap<String, Int>()
    @Volatile private var linkEpoch = 0
    private companion object {
        val reports = ThreadPoolExecutor(1, 1, 0L, TimeUnit.MILLISECONDS, ArrayBlockingQueue<Runnable>(32),
            { task -> Thread(task, "anyvia-speech-report").apply { isDaemon = true } })
    }

    private fun reportJob(job: Job, done: Boolean) {
        val path = if (job.started) "/v2/presentation/speech-jobs/${job.id}/playback" else "/v2/presentation/speech-jobs/${job.id}/cancel"
        val body = if (job.started) """{"state":"${if (done) "done" else "cancelled"}"}""" else "{}"
        // Never hold the playback lock or main thread while waiting for the gateway.
        try {
            reports.execute {
                val status = statusCode(job.root, path, job.credentials, body)
                lastTerminal = TerminalReport.label(true, status)
            }
            lastTerminal = TerminalReport.label(true, null)
        } catch (_: RejectedExecutionException) {
            lastTerminal = TerminalReport.label(false, null)
        }
    }

    @Synchronized private fun closeJob(done: Boolean) {
        val job = activeJob ?: return
        activeJob = null
        reportJob(job.copy(), done)
    }

    @Synchronized fun stop(discardPending: Boolean = true) {
        if (discardPending) { queueGeneration++; playback.queue.clear() }
        watchdog?.cancel()
        watchdog = null
        generation += 1
        runCatching { player?.stop() }
        player?.release()
        player = null
        speechFile?.delete()
        speechFile = null
        AudioCoordinator.release(AudioCoordinator.Occupant.SPEECH)
        showPose(false, 0)
        closeJob(false)
    }

    fun playTurn(credentials: DeviceCredentials, turnId: String, resultKind: String = "reply") {
        enqueue { queued -> playTurnNow(credentials, turnId, resultKind, queued) }
    }
    private fun playTurnNow(credentials: DeviceCredentials, turnId: String, resultKind: String, queued: Int) {
        val epoch = synchronized(this) { if (queued != queueGeneration) return; stop(false); generation }
        try { playCurrent(credentials, turnId, resultKind, epoch) }
        catch (_: Exception) { /* Transport/decoder failure must not leave speech playing. */ }
        finally { stopIfCurrent(epoch) }
    }

    @Synchronized private fun stopIfCurrent(epoch: Int) {
        if (epoch == generation) stop(false)
    }

    private fun playCurrent(credentials: DeviceCredentials, turnId: String, resultKind: String, epoch: Int) {
        val root = credentials.endpoint.trimEnd('/')
        val status = json(root, "/v2/presentation/bootstrap", credentials) ?: return
        if (status.optJSONObject("tts")?.optBoolean("desired_enabled") != true) return
        val refs = json(root, "/v2/presentation/references", credentials)?.optJSONArray("references") ?: return
        var ref: String? = null
        for (index in 0 until refs.length()) {
            val origin = refs.optJSONObject(index)?.optJSONObject("origin") ?: continue
            if (origin.optString("turn") == turnId && origin.optString("kind") == "assistant_reply" && origin.optString("result_kind") == resultKind) {
                ref = refs.optJSONObject(index)?.optString("opaque_ref")
                break
            }
        }
        val chosen = ref ?: return
        if (epoch != generation) return
        val kindMark = if (resultKind == "action_result") "ax" else "ar"
        val nonce = (kindMark + turnId.replace("-", "")).take(80)
        if (epoch != generation) return
        val created = json(root, "/v2/presentation/speech-jobs", credentials, """{"opaque_ref":"$chosen","nonce":"$nonce","client_generation":1,"intent":"auto"}""") ?: return
        val id = created.optString("id")
        if (id.isEmpty()) return
        val jobHandle = Job(root, credentials, id)
        synchronized(this) {
            if (epoch != generation) { reportJob(jobHandle, false); return }
            activeJob = jobHandle
        }
        var ready = false
        for (attempt in 0 until 48) {
            if (epoch != generation) return
            val job = json(root, "/v2/presentation/speech-jobs/$id", credentials) ?: return
            val state = job.optString("state")
            if (state == "ready") { ready = true; break }
            if (state == "failed" || state == "upstream_unknown" || state == "cancelled" || state == "expired") return
            Thread.sleep(500)
        }
        if (!ready || epoch != generation) return
        val audio = bytes(root, "/v2/presentation/audio/$id", credentials) ?: return
        val envelope = loadEnvelope(root, id, credentials)
        synchronized(this) {
            if (epoch != generation || activeJob !== jobHandle) return
            if (!AudioCoordinator.claim(AudioCoordinator.Occupant.SPEECH)) return
        }
        val started = json(root, "/v2/presentation/speech-jobs/$id/start", credentials, """{"client_generation":1}""") ?: return
        if (started.optBoolean("may_play") != true || epoch != generation) return
        synchronized(this) {
            if (epoch != generation || activeJob !== jobHandle) return
            jobHandle.started = true
        }
        startPlayer(root, credentials, id, epoch, jobHandle, audio, started, envelope)
    }

    private fun startPlayer(root: String, credentials: DeviceCredentials, id: String, epoch: Int, jobHandle: Job, audio: ByteArray, started: JSONObject, envelope: Envelope) {
        val next = MediaPlayer()
        val file = File.createTempFile("anyvia-speech", ".wav")
        var transferred = false
        try {
            file.writeBytes(audio)
            next.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            next.setDataSource(file.absolutePath)
            next.prepare()
            synchronized(this) {
                if (epoch != generation || activeJob !== jobHandle) return
                if (started.optLong("expires_at") <= System.currentTimeMillis()) return
                expiresAt = minOf(started.optLong("expires_at"), System.currentTimeMillis() + 5000)
                speechFile = file
                player = next
                transferred = true
                next.setOnCompletionListener {
                    synchronized(this) {
                        if (epoch == generation) { closeJob(true); stop(false) }
                    }
                }
                energies = envelope.values
                hopMs = envelope.hop
                watchdog = Timer("anyvia-speech-lease", true).apply {
                    scheduleAtFixedRate(object : TimerTask() {
                        override fun run() {
                            synchronized(this@PresentationSpeaker) {
                                if (epoch != generation) return
                                if (System.currentTimeMillis() >= expiresAt) { stop(false); return }
                                val current = player ?: return
                                try { showPose(current.isPlaying, current.currentPosition.toLong()) }
                                catch (_: IllegalStateException) { stop(false) }
                            }
                        }
                    }, 0, 100)
                }
                next.start()
            }
        } finally {
            if (!transferred) { next.release(); file.delete() }
        }
        var expires = started.optLong("expires_at")
        val fence = started.optString("fence_id")
        while (epoch == generation && player === next) {
            val now = System.currentTimeMillis()
            if (fence.isEmpty() || now >= expires) {
                stopIfCurrent(epoch)
                return
            }
            Thread.sleep(minOf(1000L, expires - now))
            if (epoch != generation || System.currentTimeMillis() >= expires) {
                stopIfCurrent(epoch)
                return
            }
            val renewed = json(root, "/v2/presentation/speech-jobs/$id/renew", credentials, """{"fence_id":"$fence"}""")
            val nextExpires = renewed?.optLong("expires_at") ?: 0L
            if (renewed == null || nextExpires <= System.currentTimeMillis()) {
                stopIfCurrent(epoch)
                return
            }
            expires = minOf(nextExpires, System.currentTimeMillis() + 5000)
            synchronized(this) { if (epoch == generation) expiresAt = expires }
        }
    }

    private fun json(root: String, path: String, credentials: DeviceCredentials, body: String? = null): JSONObject? {
        val data = bytes(root, path, credentials, body) ?: return null
        return JSONObject(String(data, Charsets.UTF_8))
    }

    private fun bytes(root: String, path: String, credentials: DeviceCredentials, body: String? = null): ByteArray? {
        val connection = URL(root + path).openConnection() as HttpURLConnection
        return try {
            connection.connectTimeout = 2000
            connection.readTimeout = 2000
            connection.requestMethod = if (body == null) "GET" else "POST"
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("Authorization", "Bearer ${credentials.token}")
            connection.setRequestProperty("x-octo-device-id", credentials.deviceId)
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toByteArray()) }
            }
            if (connection.responseCode !in 200..299) return null
            connection.inputStream.use { stream ->
                val out = java.io.ByteArrayOutputStream()
                val chunk = ByteArray(8192)
                while (true) {
                    val count = stream.read(chunk)
                    if (count < 0) break
                    if (out.size() + count > 4 * 1024 * 1024 + 44) return null
                    out.write(chunk, 0, count)
                }
                out.toByteArray()
            }
        } finally { connection.disconnect() }
    }

    private fun statusCode(root: String, path: String, credentials: DeviceCredentials, body: String, method: String = "POST"): Int? {
        val connection = URL(root + path).openConnection() as HttpURLConnection
        return try {
            connection.connectTimeout = 2000
            connection.readTimeout = 2000
            connection.instanceFollowRedirects = false
            connection.requestMethod = method
            connection.setRequestProperty("Authorization", "Bearer ${credentials.token}")
            connection.setRequestProperty("x-octo-device-id", credentials.deviceId)
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
            connection.outputStream.use { it.write(body.toByteArray()) }
            connection.responseCode
        } catch (_: Exception) {
            null
        } finally { connection.disconnect() }
    }

    @Synchronized fun resetLink() {
        linkEpoch += 1
        stop()
        clearAvatar()
        hitl.reset()
        hitlGeneration.clear()
    }

    fun currentLink(): Int = linkEpoch

    @Synchronized fun clearAvatar() {
        avatarEpoch += 1
        poster = null
        mouths.clear()
        energies = DoubleArray(0)
        avatarDesired = false
        avatarConfigurable = false
        postAvatarState(avatarEpoch)
    }

    @Synchronized private fun postAvatarState(epoch: Int) {
        main.post {
            synchronized(this) {
                if (epoch != avatarEpoch) return@post
                onAvatarDesired?.invoke(avatarDesired)
                onFrame?.invoke(poster)
            }
        }
    }

    private fun clearAvatarIfCurrent(epoch: Int, desired: Boolean = false, configurable: Boolean = false) {
        synchronized(this) {
            if (epoch != avatarEpoch) return
            clearAvatar()
            avatarDesired = desired
            avatarConfigurable = configurable
        }
    }

    fun refreshAvatar(credentials: DeviceCredentials) {
        val epoch = synchronized(this) { ++avatarEpoch }
        try {
            val root = credentials.endpoint.trimEnd('/')
            val status = json(root, "/v2/presentation/bootstrap", credentials) ?: run { clearAvatarIfCurrent(epoch); return }
            if (epoch != avatarEpoch) return
            val avatar = status.optJSONObject("avatar")
            val desired = avatar?.optBoolean("desired_enabled") == true
            val configurable = status.optBoolean("preferences_writable", false)
            if (avatar?.optBoolean("effective_enabled") != true) { clearAvatarIfCurrent(epoch, desired, configurable); return }
            val id = avatar.optString("id")
            val version = avatar.optInt("version")
            val manifest = json(root, "/v2/presentation/avatars/$id/manifest", credentials) ?: run { clearAvatarIfCurrent(epoch); return }
            if (epoch != avatarEpoch) return
            if (manifest.optInt("version") != version) { clearAvatarIfCurrent(epoch); return }
            val loaded = HashMap<String, Bitmap>()
            val assets = manifest.optJSONArray("assets")
            if (assets != null) {
                for (index in 0 until assets.length()) {
                    if (epoch != avatarEpoch) return
                    val path = assets.optJSONObject(index)?.optString("path") ?: continue
                    if (path.endsWith(".rgb565")) continue
                    val bytes = bytes(root, "/v2/presentation/avatars/$id/assets/$path", credentials) ?: run { clearAvatarIfCurrent(epoch); return }
                    loaded[path] = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: run { clearAvatarIfCurrent(epoch); return }
                }
            }
            synchronized(this) {
                if (epoch != avatarEpoch) return
                avatarDesired = desired
                avatarConfigurable = configurable
                poster = loaded[manifest.optString("poster")]
                mouths.clear()
                val states = manifest.optJSONObject("states")
                states?.keys()?.forEach { key ->
                    val asset = states.optJSONObject(key)?.optString("asset") ?: return@forEach
                    if (key.startsWith("mouth_") && states.optJSONObject(key)?.optString("fallback") != "static" && loaded[asset] != null) mouths[key] = loaded.getValue(asset)
                }
                postAvatarState(epoch)
                showPose(false, 0)
            }
        } catch (_: Exception) { clearAvatarIfCurrent(epoch) }
    }

    fun toggleAvatar(credentials: DeviceCredentials) {
        val root = credentials.endpoint.trimEnd('/')
        val prefs = json(root, "/v2/presentation/preferences", credentials) ?: return
        if (!prefs.optBoolean("preferences_writable", false)) return
        val revision = prefs.optInt("revision")
        val next = prefs.optJSONObject("avatar")?.optBoolean("desired_enabled") != true
        statusCode(root, "/v2/presentation/preferences", credentials, """{"expected_revision":$revision,"desired_avatar":$next}""", "PATCH")
        refreshAvatar(credentials)
    }

    fun armHitl(credentials: DeviceCredentials) {
        val link = linkEpoch
        val root = credentials.endpoint.trimEnd('/')
        for (attempt in 0 until 4) {
            if (link != linkEpoch) return
            val listed = runCatching { json(root, "/v2/presentation/speech-jobs", credentials) }.getOrNull()
            val jobs = listed?.optJSONArray("jobs")
            if (listed == null || jobs == null) {
                try { Thread.sleep(800) } catch (_: InterruptedException) { return }
                continue
            }
            val ids = ArrayList<String>()
            for (index in 0 until jobs.length()) ids.add(jobs.optJSONObject(index)?.optString("id") ?: "")
            val queued = synchronized(this) {
                if (link != linkEpoch) return
                val pending = hitl.baseline(ids).map { it to (hitlGeneration[it] ?: 0) }
                hitlGeneration.clear()
                pending
            }
            for ((id, clientGeneration) in queued) {
                if (link != linkEpoch) return
                playExisting(credentials, id, clientGeneration, link)
            }
            return
        }
    }

    fun offerHitl(credentials: DeviceCredentials, jobId: String, clientGeneration: Int, eventGeneration: Int) {
        if (jobId.isEmpty()) return
        val link = linkEpoch
        val root = credentials.endpoint.trimEnd('/')
        val boot = json(root, "/v2/presentation/bootstrap", credentials) ?: return
        if (link != linkEpoch || eventGeneration < 0 || boot.optInt("generation", -1) != eventGeneration) return
        val play = synchronized(this) {
            if (link != linkEpoch) return
            val admitted = hitl.offer(jobId)
            if (!hitl.ready) {
                hitlGeneration[jobId] = clientGeneration
                hitlGeneration.keys.retainAll(hitl.pendingIds().toSet())
            }
            admitted
        }
        if (play && link == linkEpoch) playExisting(credentials, jobId, clientGeneration, link)
    }

    private fun playExisting(credentials: DeviceCredentials, jobId: String, clientGeneration: Int, link: Int) {
        enqueue { queued -> playExistingNow(credentials, jobId, clientGeneration, link, queued) }
    }
    private fun playExistingNow(credentials: DeviceCredentials, jobId: String, clientGeneration: Int, link: Int, queued: Int) {
        val epoch = synchronized(this) { if (link != linkEpoch || queued != queueGeneration) return; stop(false); generation }
        try { playCurrentJob(credentials, jobId, clientGeneration, epoch) }
        catch (_: Exception) { }
        finally { stopIfCurrent(epoch) }
    }

    private fun playCurrentJob(credentials: DeviceCredentials, id: String, clientGeneration: Int, epoch: Int) {
        val root = credentials.endpoint.trimEnd('/')
        val status = json(root, "/v2/presentation/bootstrap", credentials) ?: return
        if (status.optJSONObject("tts")?.optBoolean("desired_enabled") != true) return
        val jobHandle = Job(root, credentials, id)
        synchronized(this) {
            if (epoch != generation) { reportJob(jobHandle, false); return }
            activeJob = jobHandle
        }
        var ready = false
        for (attempt in 0 until 48) {
            if (epoch != generation) return
            val job = json(root, "/v2/presentation/speech-jobs/$id", credentials) ?: return
            if (job.optString("state") == "ready") { ready = true; break }
            val state = job.optString("state")
            if (state == "failed" || state == "upstream_unknown" || state == "cancelled" || state == "expired") return
            Thread.sleep(500)
        }
        if (!ready || epoch != generation) return
        val audio = bytes(root, "/v2/presentation/audio/$id", credentials) ?: return
        val envelope = loadEnvelope(root, id, credentials)
        synchronized(this) {
            if (epoch != generation || activeJob !== jobHandle) return
            if (!AudioCoordinator.claim(AudioCoordinator.Occupant.SPEECH)) return
        }
        val started = json(root, "/v2/presentation/speech-jobs/$id/start", credentials, """{"client_generation":$clientGeneration}""") ?: return
        if (started.optBoolean("may_play") != true || epoch != generation) return
        synchronized(this) {
            if (epoch != generation || activeJob !== jobHandle) return
            jobHandle.started = true
        }
        startPlayer(root, credentials, id, epoch, jobHandle, audio, started, envelope)
    }

    @Synchronized private fun showPose(playing: Boolean, positionMs: Long) {
        val name = AvatarPose.frame(positionMs, hopMs, energies, mouths.isNotEmpty(), playing)
        val frame = mouths[name] ?: poster
        val epoch = avatarEpoch
        val playback = generation
        main.post { synchronized(this) { if (epoch == avatarEpoch && playback == generation) onFrame?.invoke(frame) } }
    }

    private fun loadEnvelope(root: String, id: String, credentials: DeviceCredentials): Envelope {
        val envelope = runCatching { json(root, "/v2/presentation/envelopes/$id", credentials) }.getOrNull()
        val values = envelope?.optJSONArray("values")
        val hop = envelope?.optInt("hop_ms")?.takeIf { it > 0 } ?: 20
        val energies = if (values == null) DoubleArray(0) else DoubleArray(values.length()) { values.optDouble(it) }
        return Envelope(energies, hop)
    }
}
