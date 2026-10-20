package org.octoooo.r6

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.ToneGenerator
import android.os.Environment
import android.os.Handler
import android.os.Looper
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject

data class DisplayMusicStatus(
    val available: Boolean = false,
    val playing: Boolean = false,
    val paused: Boolean = false,
    val filterAll: Boolean = true,
    val shuffle: Boolean = false,
    val volume: Int = DisplayAmbient.volumeDefault,
    val folder: String = "",
    val track: String = "",
    val status: String = "正在查找音乐",
)

object DisplayHub {
    val music = DisplayMusicController()
    val weather = DisplayWeatherController()

    fun start(context: Context) {
        music.attach(context.applicationContext)
        weather.start()
    }

    fun playChime() {
        try {
            val tone = ToneGenerator(AudioManager.STREAM_MUSIC, 70)
            tone.startTone(ToneGenerator.TONE_PROP_ACK, 180)
            Handler(Looper.getMainLooper()).postDelayed({ tone.release() }, 300)
        } catch (_: Exception) {
        }
    }

    fun scanPhotos(context: Context): List<File> {
        val roots = photoRoots(context)
        for (root in roots) {
            val files = root.listFiles()?.filter { file ->
                file.isFile && file.length() > 0 && DisplayAmbient.isPhotoName(file.name)
            }?.sortedBy { it.name.lowercase() }.orEmpty()
            if (files.isNotEmpty()) return files.take(DisplayAmbient.photoMax)
        }
        return emptyList()
    }

    fun decodeCover(file: File, width: Int, height: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        val sample = maxOf(1, minOf(bounds.outWidth / width.coerceAtLeast(1), bounds.outHeight / height.coerceAtLeast(1)))
        val opts = BitmapFactory.Options().apply {
            inSampleSize = sample
            inPreferredConfig = Bitmap.Config.RGB_565
        }
        return BitmapFactory.decodeFile(file.absolutePath, opts)
    }

    internal fun photoRoots(context: Context): List<File> = listOf(
        File(Environment.getExternalStorageDirectory(), DisplayAmbient.photoDir),
        File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "octoooo"),
        File(context.getExternalFilesDir(null), "photos"),
    )

    internal fun musicRoots(context: Context): List<File> = listOf(
        File(Environment.getExternalStorageDirectory(), DisplayAmbient.musicDir),
        File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC), "octoooo"),
        File(context.getExternalFilesDir(null), "music"),
    )

    internal fun ensureLibraryDirs(context: Context) {
        photoRoots(context).firstOrNull()?.mkdirs()
        musicRoots(context).firstOrNull()?.mkdirs()
    }
}

class DisplayWeatherController {
    private val mutable = MutableStateFlow("")
    val text: StateFlow<String> = mutable
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var job: Job? = null

    fun start() {
        if (job != null) return
        job = scope.launch {
            while (isActive) {
                val ok = fetch()
                delay(if (ok) 15 * 60_000L else 2 * 60_000L)
            }
        }
    }

    private fun fetch(): Boolean {
        return try {
            val url = URL(
                "https://api.open-meteo.com/v1/forecast?latitude=${DisplayAmbient.weatherLat}" +
                    "&longitude=${DisplayAmbient.weatherLon}&current=temperature_2m,weather_code&forecast_days=1",
            )
            val conn = (url.openConnection() as HttpURLConnection).apply {
                connectTimeout = 8000
                readTimeout = 8000
                instanceFollowRedirects = false
            }
            try {
                if (conn.responseCode != 200) return false
                val body = conn.inputStream.bufferedReader().use { it.readText() }
                val current = JSONObject(body).optJSONObject("current") ?: return false
                val temp = current.optDouble("temperature_2m", Double.NaN)
                val code = current.optInt("weather_code", Int.MIN_VALUE)
                val line = DisplayAmbient.weatherText(code, temp)
                if (line.isEmpty()) return false
                mutable.value = line
                true
            } finally {
                conn.disconnect()
            }
        } catch (_: Exception) {
            false
        }
    }
}

class DisplayMusicController {
    private val mutable = MutableStateFlow(DisplayMusicStatus())
    val status: StateFlow<DisplayMusicStatus> = mutable
    private val lock = Any()
    private var app: Context? = null
    private var player: MediaPlayer? = null
    private var folders = listOf<String>()
    private var tracks = listOf<Pair<String, File>>()
    private var folder = DisplayAmbient.filterAll
    private var volume = DisplayAmbient.volumeDefault
    private var shuffle = false
    private var wantPlay = true
    private var recording = false
    private var index = 0
    private val failedTracks = mutableSetOf<String>()
    private var retryGeneration = 0
    private val retries = Handler(Looper.getMainLooper())

    fun attach(context: Context) {
        synchronized(lock) {
            if (app != null) return
            app = context.applicationContext
            val prefs = DisplayAmbientStore.load(context)
            folder = prefs.folder
            volume = prefs.volume
            shuffle = prefs.shuffle
            wantPlay = prefs.wantPlay
            DisplayHub.ensureLibraryDirs(context)
        }
        refresh()
    }

    fun refresh() {
        val context = app ?: return
        val library = scanLibrary(context)
        synchronized(lock) {
            failedTracks.clear(); retryGeneration++
            folders = library.first
            tracks = library.second
            if (folder != DisplayAmbient.filterAll && folder !in folders) folder = DisplayAmbient.filterAll
            if (index !in tracks.indices) index = 0
            publishLocked()
        }
        if (wantPlay) ensurePlaying()
    }

    fun toggle() {
        wantPlay = !wantPlay
        retryGeneration++
        if (wantPlay) failedTracks.clear()
        persist()
        if (wantPlay) ensurePlaying() else pause()
        synchronized(lock) { publishLocked() }
    }

    fun nextFolder() = cycleFolder(1)
    fun prevFolder() = cycleFolder(-1)

    fun nextTrack() {
        if (visibleTracks().isEmpty()) return
        wantPlay = true
        failedTracks.clear(); retryGeneration++
        persist()
        advance()
    }

    fun volumeUp() = setVolume(volume + DisplayAmbient.volumeStep)
    fun volumeDown() = setVolume(volume - DisplayAmbient.volumeStep)

    fun toggleShuffle() {
        shuffle = !shuffle
        persist()
        synchronized(lock) { publishLocked() }
    }

    fun setRecording(active: Boolean) {
        recording = active
        if (active) {
            AudioCoordinator.claim(AudioCoordinator.Occupant.RECORDING)
            pause()
        } else {
            AudioCoordinator.release(AudioCoordinator.Occupant.RECORDING)
            if (wantPlay && AudioCoordinator.shouldResumeMusic()) ensurePlaying()
        }
        synchronized(lock) { publishLocked() }
    }

    private fun cycleFolder(delta: Int) {
        if (folders.isEmpty()) return
        val options = listOf(DisplayAmbient.filterAll) + folders
        val current = options.indexOf(folder).takeIf { it >= 0 } ?: 0
        folder = options[(current + delta + options.size) % options.size]
        failedTracks.clear(); retryGeneration++
        index = 0
        persist()
        if (wantPlay) {
            stopPlayer()
            ensurePlaying()
        }
        synchronized(lock) { publishLocked() }
    }

    private fun setVolume(value: Int) {
        volume = DisplayAmbient.clampVolume(value)
        persist()
        applyVolume()
        synchronized(lock) { publishLocked() }
    }

    private fun persist() {
        val context = app ?: return
        val current = DisplayAmbientStore.load(context)
        DisplayAmbientStore.save(
            context,
            current.copy(folder = folder, volume = volume, shuffle = shuffle, wantPlay = wantPlay),
        )
    }

    private fun visibleTracks(): List<Pair<String, File>> {
        return if (folder == DisplayAmbient.filterAll) tracks else tracks.filter { it.first == folder }
    }

    private fun ensurePlaying() {
        if (recording || !wantPlay) return
        val queue = visibleTracks()
        if (queue.isEmpty()) {
            synchronized(lock) { publishLocked() }
            return
        }
        if (index !in queue.indices) index = 0
        if (queue[index].second.absolutePath in failedTracks) { advance(); return }
        val current = player
        if (current != null) {
            try {
                applyVolume()
                if (!current.isPlaying) current.start()
                synchronized(lock) { publishLocked() }
                return
            } catch (_: Exception) {
                stopPlayer()
            }
        }
        startTrack(queue[index])
    }

    private fun startTrack(item: Pair<String, File>) {
        AudioCoordinator.wantMusic(wantPlay)
        if (!AudioCoordinator.claim(AudioCoordinator.Occupant.MUSIC)) return
        stopPlayer()
        val next = MediaPlayer()
        try {
            next.apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build(),
                )
                setDataSource(item.second.absolutePath)
                setOnCompletionListener { if (player === next) advance() }
                setOnErrorListener { _, _, _ ->
                    if (player === next) trackFailed(item, next)
                    true
                }
                prepare()
                start()
            }
            player = next
            applyVolume()
        } catch (_: Exception) {
            trackFailed(item, next)
            return
        }
        synchronized(lock) { publishLocked() }
    }

    private fun trackFailed(item: Pair<String, File>, failed: MediaPlayer) {
        failedTracks.add(item.second.absolutePath)
        if (player === failed) player = null
        try { failed.reset() } catch (_: Exception) { }
        try { failed.release() } catch (_: Exception) { }
        val generation = ++retryGeneration
        retries.postDelayed({ if (generation == retryGeneration && wantPlay && !recording) advance() }, 250)
        synchronized(lock) { publishLocked() }
    }

    private fun advance() {
        val queue = visibleTracks()
        val candidates = queue.indices.filter { queue[it].second.absolutePath !in failedTracks }
        if (candidates.isEmpty()) {
            stopPlayer()
            AudioCoordinator.release(AudioCoordinator.Occupant.MUSIC)
            synchronized(lock) { publishLocked() }
            return
        }
        index = if (shuffle && candidates.size > 1) {
            candidates.filter { it != index }.random()
        } else {
            candidates.firstOrNull { it > index } ?: candidates.first()
        }
        if (wantPlay && !recording) startTrack(queue[index]) else synchronized(lock) { publishLocked() }
    }

    private fun pause() {
        retryGeneration++
        try {
            player?.takeIf { it.isPlaying }?.pause()
        } catch (_: Exception) {
        }
    }

    private fun stopPlayer() {
        val previous = player
        player = null
        try { previous?.reset() } catch (_: Exception) { }
        try { previous?.release() } catch (_: Exception) { }
    }

    private fun applyVolume() {
        val gain = (volume / 100f).coerceIn(0f, 1f)
        try {
            player?.setVolume(gain, gain)
        } catch (_: Exception) {
        }
    }

    private fun publishLocked() {
        val queue = visibleTracks()
        val current = queue.getOrNull(index.coerceIn(0, (queue.size - 1).coerceAtLeast(0)))
        val playing = try { player?.isPlaying == true } catch (_: Exception) { false }
        mutable.value = DisplayMusicStatus(
            available = tracks.isNotEmpty(),
            playing = playing && !recording,
            paused = !wantPlay,
            filterAll = folder == DisplayAmbient.filterAll,
            shuffle = shuffle,
            volume = volume,
            folder = if (folder == DisplayAmbient.filterAll) "" else folder,
            track = current?.second?.name.orEmpty(),
            status = when {
                tracks.isEmpty() -> if (folders.isEmpty()) "没有音乐文件夹" else "文件夹为空"
                recording -> "语音占用"
                !wantPlay -> "已暂停"
                queue.isNotEmpty() && queue.all { it.second.absolutePath in failedTracks } -> "音乐文件均不可播放；请更换文件或手动重试"
                playing -> if (folder == DisplayAmbient.filterAll) "全部循环" else "循环播放"
                else -> "准备播放"
            },
        )
    }

    private fun scanLibrary(context: Context): Pair<List<String>, List<Pair<String, File>>> {
        for (root in DisplayHub.musicRoots(context)) {
            val dirs = root.listFiles()?.filter { it.isDirectory && DisplayAmbient.isLibraryName(it.name) }
                ?.sortedBy { it.name.lowercase() }.orEmpty()
            val found = mutableListOf<Pair<String, File>>()
            val names = mutableListOf<String>()
            for (dir in dirs) {
                val files = dir.listFiles()?.filter { it.isFile && it.length() > 0 && DisplayAmbient.isTrackName(it.name) }
                    ?.sortedBy { it.name.lowercase() }.orEmpty()
                if (files.isEmpty()) continue
                names += dir.name
                files.take(32).forEach { found += dir.name to it }
            }
            if (found.isNotEmpty()) return names to found
        }
        return emptyList<String>() to emptyList()
    }
}
