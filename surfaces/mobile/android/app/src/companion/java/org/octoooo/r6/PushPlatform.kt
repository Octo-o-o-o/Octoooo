package org.octoooo.r6

import android.content.Context
import android.content.Intent
import android.os.Build
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailabilityLight
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import org.octoooo.r6.app.BuildConfig

object PushPlatform {
    val configured
        get() = listOf(
            BuildConfig.FIREBASE_APP_ID,
            BuildConfig.FIREBASE_PROJECT_ID,
            BuildConfig.FIREBASE_API_KEY,
            BuildConfig.FIREBASE_SENDER_ID,
        ).all { it.isNotEmpty() }

    fun enable(context: Context, client: SurfaceClient, fcmAvailableOnGateway: Boolean, current: () -> Boolean) {
        if (!current()) return
        val appCtx = context.applicationContext
        PushNotifier.ensureChannels(appCtx)
        appCtx.getSharedPreferences("octoooo-push", Context.MODE_PRIVATE).edit().putBoolean("enabled", true).apply()
        client.pushStatus("已开启 · 网关直连推送")
        if (!PushNotifier.foregroundActive.get()) {
            startDirectService(appCtx)
        }
        if (!configured || !fcmAvailableOnGateway) return
        if (GoogleApiAvailabilityLight.getInstance().isGooglePlayServicesAvailable(appCtx) != ConnectionResult.SUCCESS) return
        runCatching {
            val options = FirebaseOptions.Builder()
                .setApplicationId(BuildConfig.FIREBASE_APP_ID)
                .setProjectId(BuildConfig.FIREBASE_PROJECT_ID)
                .setApiKey(BuildConfig.FIREBASE_API_KEY)
                .setGcmSenderId(BuildConfig.FIREBASE_SENDER_ID)
                .build()
            if (FirebaseApp.getApps(appCtx).isEmpty()) FirebaseApp.initializeApp(appCtx, options)
            FirebaseMessaging.getInstance().isAutoInitEnabled = true
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                if (current()) client.registerPushToken("fcm", token)
            }
        }
    }

    fun onAppForegrounded(context: Context) {
        val appCtx = context.applicationContext
        PushNotifier.foregroundActive.set(true)
        PushNotifier.clearUpdateNotifications(appCtx)
        DirectPushService.stopIfRunning()
    }

    fun onAppBackgrounded(context: Context, knownUnreadIds: Collection<String>) {
        val appCtx = context.applicationContext
        PushNotifier.seedSeen(
            knownUnreadIds.map { key ->
                if (key.startsWith("activity:")) key else "activity:$key"
            },
        )
        PushNotifier.foregroundActive.set(false)
        val enabled = appCtx.getSharedPreferences("octoooo-push", Context.MODE_PRIVATE).getBoolean("enabled", false)
        if (enabled && CredentialVault(appCtx).load() != null) {
            startDirectService(appCtx)
        }
    }

    private fun startDirectService(appCtx: Context) {
        val intent = Intent(appCtx, DirectPushService::class.java)
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) appCtx.startForegroundService(intent)
            else appCtx.startService(intent)
        }
    }

    fun disable(context: Context) {
        val appCtx = context.applicationContext
        PushNotifier.clearSeen()
        PushNotifier.clearUpdateNotifications(appCtx)
        DirectPushService.stopIfRunning()
        if (FirebaseApp.getApps(appCtx).isNotEmpty()) {
            runCatching {
                FirebaseMessaging.getInstance().isAutoInitEnabled = false
                FirebaseMessaging.getInstance().deleteToken()
            }
        }
    }
}
