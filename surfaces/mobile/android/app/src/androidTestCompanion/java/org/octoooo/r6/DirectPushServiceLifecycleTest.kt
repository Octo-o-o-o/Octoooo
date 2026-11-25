package org.octoooo.r6

import android.app.ActivityManager
import android.app.NotificationManager
import android.content.Intent
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DirectPushServiceLifecycleTest {
    @Test
    fun queuedStartCanBeCancelledByReturningToTheApp() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val wasForeground = PushNotifier.foregroundActive.get()
        try {
            instrumentation.runOnMainSync {
                PushNotifier.foregroundActive.set(true)
                context.startForegroundService(Intent(context, DirectPushService::class.java))
                // Both calls run before the service's main-thread creation callback.
                // Cancelling the queued start used to crash the process after the FGS deadline.
                PushPlatform.onAppForegrounded(context)
            }
            SystemClock.sleep(12_000)
            @Suppress("DEPRECATION")
            val services = context.getSystemService(ActivityManager::class.java).getRunningServices(100)
            assertFalse(services.any { it.service.className == DirectPushService::class.java.name })
            val notifications = context.getSystemService(NotificationManager::class.java).activeNotifications
            assertFalse(notifications.any { it.id == PushNotifier.LINK_NOTIFICATION_ID })
        } finally {
            instrumentation.runOnMainSync {
                PushPlatform.onAppForegrounded(context)
                PushNotifier.foregroundActive.set(wasForeground)
            }
        }
    }
}
