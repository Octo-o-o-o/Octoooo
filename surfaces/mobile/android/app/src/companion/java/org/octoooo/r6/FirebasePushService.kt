package org.octoooo.r6

import android.content.Context
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.octoooo.r6.app.BuildConfig

class FirebasePushService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        if (message.data["type"] != "octoooo.refresh") return
        val key = message.data["notification_id"]?.takeIf { it.isNotEmpty() } ?: "octoooo.refresh"
        PushNotifier.notifyUpdate(applicationContext, key, openPersonalPending = true)
    }

    override fun onNewToken(token: String) {
        if (!getSharedPreferences("octoooo-push", Context.MODE_PRIVATE).getBoolean("enabled", false)) return
        val binding = CredentialVault(applicationContext).load() ?: return
        runCatching { PushRegistration.registerIfEnabled(applicationContext, binding, "fcm", token, allowEmulator = BuildConfig.DEBUG) }
    }
}
