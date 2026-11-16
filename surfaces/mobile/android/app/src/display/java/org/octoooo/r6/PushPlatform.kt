package org.octoooo.r6
import android.content.Context

/** Display uses its authenticated foreground connection, without GMS or Firebase. */
object PushPlatform {
    val configured = false
    @Suppress("UNUSED_PARAMETER")
    fun enable(context: Context, client: SurfaceClient, fcmAvailableOnGateway: Boolean, current: () -> Boolean) {
        if (current()) client.pushStatus("智慧屏使用前台连接")
    }
    @Suppress("UNUSED_PARAMETER")
    fun onAppForegrounded(context: Context) {}
    @Suppress("UNUSED_PARAMETER")
    fun onAppBackgrounded(context: Context, knownUnreadIds: Collection<String>) {}
    @Suppress("UNUSED_PARAMETER")
    fun disable(context: Context) {}
}
