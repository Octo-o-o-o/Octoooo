package org.octoooo.r6
import android.content.Context

/** Display uses its authenticated foreground connection, without GMS or Firebase. */
object PushPlatform {
    val configured = false
    @Suppress("UNUSED_PARAMETER")
    fun enable(context:Context,client:SurfaceClient,current:()->Boolean){
        if(current())client.pushStatus("智慧屏使用前台连接，不支持 FCM")
    }
    @Suppress("UNUSED_PARAMETER")
    fun disable(context:Context){}
}
