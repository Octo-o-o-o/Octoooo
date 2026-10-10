package org.octoooo.r6
import android.content.Context
import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.pm.PackageManager
import android.os.Build
import com.google.firebase.messaging.RemoteMessage
import com.google.firebase.messaging.FirebaseMessagingService

class FirebasePushService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        if (!getSharedPreferences("octoooo-push", Context.MODE_PRIVATE).getBoolean("enabled", false)) return
        if (CredentialVault(applicationContext).load() == null || message.data["type"] != "octoooo.refresh") return
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val launch = packageManager.getLaunchIntentForPackage(packageName) ?: return
        launch.action = "org.octoooo.r6.OPEN_PERSONAL_PENDING"
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("octoooo_updates", "Anyvia 更新", NotificationManager.IMPORTANCE_DEFAULT))
        val open = PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification = Notification.Builder(this, "octoooo_updates")
            .setSmallIcon(applicationInfo.icon).setContentTitle("Anyvia")
            .setContentText("有更新，打开应用查看").setContentIntent(open).setAutoCancel(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE).build()
        manager.notify(message.data["notification_id"] ?: "octoooo.refresh", 0, notification)
    }
    override fun onNewToken(token: String) {
        if (!getSharedPreferences("octoooo-push", Context.MODE_PRIVATE).getBoolean("enabled", false)) return
        val binding = CredentialVault(applicationContext).load() ?: return
        runCatching { PushRegistration.registerIfEnabled(applicationContext, binding, "fcm", token) }
    }
}
