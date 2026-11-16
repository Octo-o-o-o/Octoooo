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
import org.octoooo.r6.app.BuildConfig
import java.util.concurrent.atomic.AtomicBoolean

internal object PushNotifier {
    const val UPDATES_CHANNEL = "octoooo_updates"
    const val LINK_CHANNEL = "octoooo_push_link"
    const val LINK_NOTIFICATION_ID = 8701

    val foregroundActive = AtomicBoolean(false)
    private val seenIds = LinkedHashSet<String>()

    @Synchronized
    fun seedSeen(ids: Collection<String>) {
        for (id in ids) {
            if (id.isNotEmpty()) record(id)
        }
    }

    @Synchronized
    private fun markIfNew(id: String): Boolean {
        if (id.isEmpty() || id in seenIds) return false
        record(id)
        return true
    }

    private fun record(id: String) {
        if (seenIds.size >= 256) {
            val first = seenIds.firstOrNull()
            if (first != null) seenIds.remove(first)
        }
        seenIds.add(id)
    }

    fun ensureChannels(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        manager.createNotificationChannel(
            NotificationChannel(UPDATES_CHANNEL, "Anyvia 更新", NotificationManager.IMPORTANCE_DEFAULT),
        )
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

    fun notifyUpdate(context: Context, key: String, openPersonalPending: Boolean = false) {
        if (!context.getSharedPreferences("octoooo-push", Context.MODE_PRIVATE).getBoolean("enabled", false)) return
        if (foregroundActive.get()) return
        if (CredentialVault(context.applicationContext).load() == null) return
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        if (!markIfNew(key)) return
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
        if (openPersonalPending) launch.action = "org.octoooo.r6.OPEN_PERSONAL_PENDING"
        ensureChannels(context)
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val open = PendingIntent.getActivity(
            context,
            0,
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = Notification.Builder(context, UPDATES_CHANNEL)
            .setSmallIcon(context.applicationInfo.icon)
            .setContentTitle("Anyvia")
            .setContentText("有更新，打开应用查看")
            .setContentIntent(open)
            .setAutoCancel(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .build()
        manager.notify(key.take(64), 0, notification)
    }
}

class DirectPushService : Service() {
    private var transport: DirectPushClient? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        PushNotifier.ensureChannels(this)
        transport = DirectPushClient(
            allowEmulator = BuildConfig.DEBUG,
            loadBinding = { CredentialVault(applicationContext).load() },
            isActive = {
                !PushNotifier.foregroundActive.get() &&
                    getSharedPreferences("octoooo-push", Context.MODE_PRIVATE).getBoolean("enabled", false) &&
                    CredentialVault(applicationContext).load() != null
            },
            onUnreadActivity = { id -> PushNotifier.notifyUpdate(applicationContext, "activity:$id") },
            onRevoked = {
                CredentialVault(applicationContext).clear()
                getSharedPreferences("octoooo-push", Context.MODE_PRIVATE).edit().putBoolean("enabled", false).apply()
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
        val enabled = getSharedPreferences("octoooo-push", Context.MODE_PRIVATE).getBoolean("enabled", false)
        val binding = CredentialVault(applicationContext).load()
        if (!enabled || binding == null || PushNotifier.foregroundActive.get()) {
            stopForegroundCompat()
            stopSelf()
            return START_NOT_STICKY
        }
        promoteForeground()
        transport?.connectIfNeeded()
        return START_STICKY
    }

    override fun onDestroy() {
        unregisterNetworkWatch()
        transport?.close()
        transport = null
        super.onDestroy()
    }

    private fun promoteForeground() {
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
        runCatching {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(PushNotifier.LINK_NOTIFICATION_ID, ongoing, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            } else {
                startForeground(PushNotifier.LINK_NOTIFICATION_ID, ongoing)
            }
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
