package org.octoooo.r6

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer

/** Explicit, bounded OS on-device recognition only. No network-backed recognizer fallback. */
class PersonalOnDeviceSpeech(private val context:Context,private val publish:(String,String,Boolean)->Unit) {
 private val fence=PersonalSpeechFence()
 private val handler=Handler(Looper.getMainLooper())
 private var recognizer:SpeechRecognizer?=null
 private var deadline:Runnable?=null
 fun available()=Build.VERSION.SDK_INT>=31&&SpeechRecognizer.isOnDeviceRecognitionAvailable(context)
 private fun main(){check(Looper.myLooper()==Looper.getMainLooper())}
 private fun release(){deadline?.let{handler.removeCallbacks(it)};deadline=null;val old=recognizer;recognizer=null;runCatching{old?.cancel()};runCatching{old?.destroy()}}
 fun cancel(){main();fence.cancel();release();publish("","本次语音已取消，未修改草稿",false)}
 fun start(){
  main();fence.cancel();release()
  if(Build.VERSION.SDK_INT<31 || !available()){publish("","此系统没有可用的本机识别；未切换到远端转写",false);return}
  if(context.checkSelfPermission(Manifest.permission.RECORD_AUDIO)!=PackageManager.PERMISSION_GRANTED){publish("","麦克风权限未授予；未录音",false);return}
  val ticket=fence.begin()
  try{
   val current=SpeechRecognizer.createOnDeviceSpeechRecognizer(context);recognizer=current
   current.setRecognitionListener(object:RecognitionListener{
    override fun onReadyForSpeech(params:Bundle?){if(fence.accepts(ticket))publish("","正在本机识别；结束后先核对文字",true)}
    override fun onBeginningOfSpeech(){}
    override fun onRmsChanged(rmsdB:Float){}
    override fun onBufferReceived(buffer:ByteArray?){}
    override fun onEndOfSpeech(){if(fence.accepts(ticket))publish("","等待本机最终转写…",true)}
    override fun onError(error:Int){if(fence.accepts(ticket)){fence.cancel();release();publish("","本机识别失败（$error）；未修改草稿或改用远端",false)}}
    override fun onPartialResults(partialResults:Bundle?){val text=fence.text(ticket,partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull(),false);if(text!=null)publish(text,"临时转写，尚未写入草稿",true)}
    override fun onResults(results:Bundle?){if(!fence.accepts(ticket))return;val text=fence.text(ticket,results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull(),true);release();publish(text?:"",if(text==null)"本机转写为空或超出16KiB；未修改草稿" else "请核对最终转写，再明确插入本机草稿",false)}
    override fun onEvent(eventType:Int,params:Bundle?){}
   })
   deadline=Runnable{if(fence.accepts(ticket)){fence.cancel();release();publish("","本次语音已达到45秒上限；未修改草稿",false)}}.also{handler.postDelayed(it,45000)}
   publish("","正在启动本机识别…",true)
   current.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS,true).putExtra(RecognizerIntent.EXTRA_MAX_RESULTS,1))
  }catch(_:Exception){fence.cancel();release();publish("","本机识别不可用；没有上传或发送任务",false)}
 }
 fun finish(){main();if(recognizer!=null)runCatching{recognizer?.stopListening()}.onFailure{cancel()}}
}
