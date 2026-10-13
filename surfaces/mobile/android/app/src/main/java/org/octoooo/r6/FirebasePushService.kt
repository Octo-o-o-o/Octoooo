package org.octoooo.r6
import android.content.Context
import com.google.firebase.messaging.FirebaseMessagingService

class FirebasePushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        if (!getSharedPreferences("octoooo-push", Context.MODE_PRIVATE).getBoolean("enabled", false)) return
        val binding = CredentialVault(applicationContext).load() ?: return
        runCatching { PushRegistration.registerIfEnabled(applicationContext, binding, "fcm", token) }
    }
}
