package org.octoooo.r6
import android.content.Context
import android.app.NotificationChannel
import android.app.NotificationManager
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.google.android.gms.common.GoogleApiAvailabilityLight
import com.google.android.gms.common.ConnectionResult
import org.octoooo.r6.app.BuildConfig

object PushPlatform {
    val configured get() = listOf(BuildConfig.FIREBASE_APP_ID,BuildConfig.FIREBASE_PROJECT_ID,BuildConfig.FIREBASE_API_KEY,BuildConfig.FIREBASE_SENDER_ID).all{it.isNotEmpty()}
    fun enable(context:Context,client:SurfaceClient,current:()->Boolean){
        if(!current())return
        if(GoogleApiAvailabilityLight.getInstance().isGooglePlayServicesAvailable(context)!=ConnectionResult.SUCCESS){client.pushStatus("没有可用 Google Play 服务 · 后台提醒未支持");return}
        try{
            val options=FirebaseOptions.Builder().setApplicationId(BuildConfig.FIREBASE_APP_ID).setProjectId(BuildConfig.FIREBASE_PROJECT_ID).setApiKey(BuildConfig.FIREBASE_API_KEY).setGcmSenderId(BuildConfig.FIREBASE_SENDER_ID).build()
            if(FirebaseApp.getApps(context).isEmpty())FirebaseApp.initializeApp(context,options)
            context.getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("octoooo_updates","Anyvia 更新",NotificationManager.IMPORTANCE_DEFAULT))
            context.getSharedPreferences("octoooo-push",Context.MODE_PRIVATE).edit().putBoolean("enabled",true).apply()
            FirebaseMessaging.getInstance().isAutoInitEnabled=true
            FirebaseMessaging.getInstance().token.addOnSuccessListener{token->if(current())client.registerPushToken("fcm",token)}.addOnFailureListener{if(current())client.pushStatus("FCM 不可用，请核对应用配置和网络")}
        }catch(_:Exception){client.pushStatus("FCM 应用配置不可用")}
    }
    fun disable(context:Context){
        if(FirebaseApp.getApps(context).isNotEmpty()){FirebaseMessaging.getInstance().isAutoInitEnabled=false;FirebaseMessaging.getInstance().deleteToken()}
    }
}
