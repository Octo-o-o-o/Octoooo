package org.octoooo.r6

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import org.octoooo.r6.app.BuildConfig
import java.util.concurrent.atomic.AtomicBoolean

internal object PushNotifier {
    const val UPDATES_CHANNEL = "octoooo_updates"
    const val LINK_CHANNEL = "octoooo_push_link"
    const val LINK_NOTIFICATION_ID = 8701
    const val HUAWEI_HEALTH_PACKAGE = "com.huawei.health"

    val foregroundActive = AtomicBoolean(false)
    private val seenKeys = LinkedHashSet<String>()

    @Synchronized
    fun seedSeen(keys: Collection<String>) {
        for (key in keys) {
            if (key.isNotEmpty()) record(key)
        }
    }

    @Synchronized
    fun clearSeen() {
        seenKeys.clear()
    }

    @Synchronized
    private fun markIfNew(dedupeKey: String, legacyIdKey: String = ""): Boolean {
        if (dedupeKey.isEmpty() || dedupeKey in seenKeys) return false
        if (legacyIdKey.isNotEmpty() && legacyIdKey in seenKeys && dedupeKey.endsWith(":unread:")) {
            record(dedupeKey)
            return false
        }
        record(dedupeKey)
        return true
    }

    private fun record(key: String) {
        if (seenKeys.size >= 256) {
            val first = seenKeys.firstOrNull()
            if (first != null) seenKeys.remove(first)
        }
        seenKeys.add(key)
    }

    fun ensureChannels(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val updates = NotificationChannel(
            UPDATES_CHANNEL,
            "Anyvia 事项提醒",
            NotificationManager.IMPORTANCE_DEFAULT,
        ).apply {
            lockscreenVisibility = Notification.VISIBILITY_PRIVATE
            enableVibration(true)
        }
        manager.createNotificationChannel(updates)
        val link = NotificationChannel(LINK_CHANNEL, "后台提醒连接", NotificationManager.IMPORTANCE_LOW).apply {
            setShowBadge(false)
            enableVibration(false)
            setSound(null, null)
            lockscreenVisibility = Notification.VISIBILITY_SECRET
        }
        manager.createNotificationChannel(link)
    }

    fun clearUpdateNotifications(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        for (active in manager.activeNotifications) {
            if (active.id != LINK_NOTIFICATION_ID) {
                manager.cancel(active.tag, active.id)
            }
        }
    }

    fun notifyActivity(
        context: Context,
        mirror: DisplayAmbient.WatchMirrorNotification,
        openPersonalPending: Boolean = false,
    ) {
        // Mirroring or posting a notification strictly preserves authoritative unread state (never calls /read).
        if (!context.getSharedPreferences("octoooo-push", Context.MODE_PRIVATE).getBoolean("enabled", false)) return
        if (foregroundActive.get()) return
        if (CredentialVault(context.applicationContext).load() == null) return
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val legacyKey = if (mirror.activityId.isNotEmpty()) "activity:${mirror.activityId}" else ""
        if (!markIfNew(mirror.dedupeKey, legacyKey)) return
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
        if (openPersonalPending) launch.action = "org.octoooo.r6.OPEN_PERSONAL_PENDING"
        ensureChannels(context)
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val open = PendingIntent.getActivity(
            context,
            mirror.notificationTag.hashCode() and 0x7FFFFFFF,
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val publicRedacted = NotificationCompat.Builder(context, UPDATES_CHANNEL)
            .setSmallIcon(context.applicationInfo.icon)
            .setContentTitle(mirror.publicTitle)
            .setContentText(mirror.publicBody)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build()
        val notification = NotificationCompat.Builder(context, UPDATES_CHANNEL)
            .setSmallIcon(context.applicationInfo.icon)
            .setContentTitle(mirror.notificationTitle)
            .setContentText(mirror.notificationBody)
            .setStyle(
                NotificationCompat.BigTextStyle()
                    .setBigContentTitle(mirror.notificationTitle)
                    .bigText(mirror.notificationBody),
            )
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(if (mirror.waiting) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(open)
            .setAutoCancel(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publicRedacted)
            .extend(NotificationCompat.WearableExtender())
            .build()
        manager.notify(mirror.notificationTag, 0, notification)
    }

    fun notifyUpdate(context: Context, key: String, openPersonalPending: Boolean = false) {
        val cleanId = key.removePrefix("activity:").ifEmpty { "refresh" }
        val mirror = DisplayAmbient.formatWatchNotification(
            activityId = cleanId,
            status = "unread",
            sourceLabel = "网关",
            title = "有新的待查看事项",
        )
        notifyActivity(context, mirror, openPersonalPending = openPersonalPending)
    }
}

class DirectPushService : Service() {
    companion object {
        private var activeService: DirectPushService? = null

        // Called on the main thread. A queued start must reach startForeground()
        // before it can be cancelled; onStartCommand checks the latest app state.
        fun stopIfRunning() {
            activeService?.stopSelf()
        }
    }

    private var foregroundStarted = false
    private var transport: DirectPushClient? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        PushNotifier.ensureChannels(this)
        foregroundStarted = promoteForeground()
        if (!foregroundStarted) {
            stopSelf()
            return
        }
        activeService = this
        transport = DirectPushClient(
            allowEmulator = BuildConfig.DEBUG,
            loadBinding = { CredentialVault(applicationContext).load() },
            isActive = {
                !PushNotifier.foregroundActive.get() &&
                    getSharedPreferences("octoooo-push", Context.MODE_PRIVATE).getBoolean("enabled", false) &&
                    CredentialVault(applicationContext).load() != null
            },
            onUnreadActivity = { mirror -> PushNotifier.notifyActivity(applicationContext, mirror) },
            onRevoked = {
                CredentialVault(applicationContext).clear()
                getSharedPreferences("octoooo-push", Context.MODE_PRIVATE).edit().putBoolean("enabled", false).apply()
                PushNotifier.clearSeen()
                PushNotifier.clearUpdateNotifications(applicationContext)
                stopForegroundCompat()
                stopSelf()
            },
            onStopRequested = {
                stopForegroundCompat()
                stopSelf()
            },
        )
        registerNetworkWatch()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!foregroundStarted) {
            stopSelf(startId)
            return START_NOT_STICKY
        }
        val enabled = getSharedPreferences("octoooo-push", Context.MODE_PRIVATE).getBoolean("enabled", false)
        val binding = CredentialVault(applicationContext).load()
        if (!enabled || binding == null || PushNotifier.foregroundActive.get()) {
            stopForegroundCompat()
            stopSelf(startId)
            return START_NOT_STICKY
        }
        transport?.connectIfNeeded()
        return START_STICKY
    }

    override fun onDestroy() {
        if (activeService === this) activeService = null
        stopForegroundCompat()
        unregisterNetworkWatch()
        transport?.close()
        transport = null
        super.onDestroy()
    }

    private fun promoteForeground(): Boolean {
        val launch = packageManager.getLaunchIntentForPackage(packageName)
        val open = launch?.let {
            PendingIntent.getActivity(this, 1, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        }
        val ongoing = Notification.Builder(this, PushNotifier.LINK_CHANNEL)
            .setSmallIcon(applicationInfo.icon)
            .setContentTitle("Anyvia")
            .setContentText("网关直连提醒已就绪")
            .setOngoing(true)
            .setVisibility(Notification.VISIBILITY_SECRET)
            .apply { if (open != null) setContentIntent(open) }
            .build()
        return runCatching {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(PushNotifier.LINK_NOTIFICATION_ID, ongoing, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            } else {
                startForeground(PushNotifier.LINK_NOTIFICATION_ID, ongoing)
            }
            true
        }.getOrElse { error ->
            Log.w("AnyviaPush", "Foreground promotion rejected: ${error.javaClass.simpleName}")
            false
        }
    }

    private fun stopForegroundCompat() {
        runCatching { stopForeground(STOP_FOREGROUND_REMOVE) }
    }

    private fun registerNetworkWatch() {
        val cm = getSystemService(ConnectivityManager::class.java) ?: return
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                transport?.onNetworkAvailable()
            }
        }
        runCatching {
            cm.registerDefaultNetworkCallback(callback)
            networkCallback = callback
        }
    }

    private fun unregisterNetworkWatch() {
        val callback = networkCallback ?: return
        networkCallback = null
        runCatching { getSystemService(ConnectivityManager::class.java)?.unregisterNetworkCallback(callback) }
    }
}
