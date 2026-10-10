package org.octoooo.r6
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.SurfaceTexture
import android.graphics.ImageFormat
import android.hardware.camera2.*
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.view.Surface
import android.view.TextureView
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner

/** Foreground Camera2 capture. JPEG travels in memory into the encrypted draft pipeline, never a public file. */
@Composable fun PersonalCameraPane(onPhoto:(ByteArray)->Unit,onDismiss:()->Unit){
 val context=LocalContext.current
 val lifecycle=LocalLifecycleOwner.current.lifecycle
 var status by remember{mutableStateOf("正在打开本机相机…")}
 var ready by remember{mutableStateOf(false)}
 val currentPhoto by rememberUpdatedState(onPhoto)
 val currentDismiss by rememberUpdatedState(onDismiss)
 val session=remember(context){PersonalCameraSession(context,{bytes->currentPhoto(bytes)},{message,available->status=message;ready=available})}
 DisposableEffect(session,lifecycle){val observer=LifecycleEventObserver{_,event->if(event==Lifecycle.Event.ON_STOP){session.close();currentDismiss()}};lifecycle.addObserver(observer);onDispose{lifecycle.removeObserver(observer);session.close()}}
 Dialog(onDismissRequest=onDismiss,properties=DialogProperties(usePlatformDefaultWidth=false)){Surface(Modifier.fillMaxSize()){Column(Modifier.fillMaxSize().padding(16.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
  Text(status)
  AndroidView(factory={TextureView(it).also{view->session.bind(view)}},modifier=Modifier.weight(1f).fillMaxWidth())
  Text("相机仅前台运行。拍摄后先在本机核对，不上传、不保存到系统相册。")
  Row{Button(enabled=ready,onClick={ready=false;session.capture()}){Text("拍摄并核对")};TextButton(onClick=onDismiss){Text("取消")}}
 }}}
}
private class PersonalCameraSession(private val context:Context,private val onPhoto:(ByteArray)->Unit,private val status:(String,Boolean)->Unit){
 private val thread=HandlerThread("anyvia-local-camera").apply{start()}
 private val worker=Handler(thread.looper)
 private val main=Handler(context.mainLooper)
 private var device:CameraDevice?=null
 private var captureSession:CameraCaptureSession?=null
 private var reader:ImageReader?=null
 private var preview:Surface?=null
 @Volatile private var closed=false
 private var orientation=0
 private fun report(text:String,ready:Boolean=false){main.post{if(!closed)status(text,ready)}}
 fun bind(view:TextureView){view.surfaceTextureListener=object:TextureView.SurfaceTextureListener{
  override fun onSurfaceTextureAvailable(texture:SurfaceTexture,width:Int,height:Int){open(texture,view.display?.rotation?:Surface.ROTATION_0)}
  override fun onSurfaceTextureSizeChanged(texture:SurfaceTexture,width:Int,height:Int){}
  override fun onSurfaceTextureUpdated(texture:SurfaceTexture){}
  override fun onSurfaceTextureDestroyed(texture:SurfaceTexture):Boolean{close();return true}
 };if(view.isAvailable)view.surfaceTexture?.let{open(it,view.display?.rotation?:Surface.ROTATION_0)}}
 @SuppressLint("MissingPermission")
 private fun open(texture:SurfaceTexture,rotation:Int){
  if(closed)return
  if(context.checkSelfPermission(android.Manifest.permission.CAMERA)!=android.content.pm.PackageManager.PERMISSION_GRANTED){report("相机权限未允许；可取消并选择已有图片");return}
  try{val manager=context.getSystemService(CameraManager::class.java);val cameraId=manager.cameraIdList.firstOrNull{manager.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING)==CameraCharacteristics.LENS_FACING_BACK}?:manager.cameraIdList.firstOrNull()?:error("No camera")
   val properties=manager.getCameraCharacteristics(cameraId);val map=properties.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)?:error("No format")
   val size=map.getOutputSizes(ImageFormat.JPEG).filter{it.width.toLong()*it.height<=12000000L&&maxOf(it.width,it.height)<=4096}.maxByOrNull{it.width.toLong()*it.height}?:error("No bounded JPEG")
   val previewSize=map.getOutputSizes(SurfaceTexture::class.java).filter{maxOf(it.width,it.height)<=1920}.maxByOrNull{it.width.toLong()*it.height}?:error("No preview")
   texture.setDefaultBufferSize(previewSize.width,previewSize.height);preview=Surface(texture)
   val rotationDegrees=when(rotation){Surface.ROTATION_90->90;Surface.ROTATION_180->180;Surface.ROTATION_270->270;else->0}
   val sensor=properties.get(CameraCharacteristics.SENSOR_ORIENTATION)?:0
   orientation=(sensor+(if(properties.get(CameraCharacteristics.LENS_FACING)==CameraCharacteristics.LENS_FACING_FRONT)rotationDegrees else -rotationDegrees)+360)%360
   reader=ImageReader.newInstance(size.width,size.height,ImageFormat.JPEG,1).also{imageReader->imageReader.setOnImageAvailableListener({source->
    val image=runCatching{source.acquireLatestImage()}.getOrNull();if(image!=null)image.use{value->val buffer=value.planes[0].buffer;if(buffer.remaining() !in 1..16777216){report("拍摄文件超过16MiB；请取消并重新拍摄");return@use};val bytes=ByteArray(buffer.remaining());buffer.get(bytes);main.post{if(!closed)onPhoto(bytes) else bytes.fill(0)}}
   },worker)}
   manager.openCamera(cameraId,object:CameraDevice.StateCallback(){
    override fun onOpened(camera:CameraDevice){if(closed){camera.close();return};device=camera;if(closed){camera.close();device=null;return};configure(camera)}
    override fun onDisconnected(camera:CameraDevice){camera.close();device=null;report("相机已被系统断开；未保存、未上传")}
    override fun onError(camera:CameraDevice,error:Int){camera.close();device=null;report("相机当前不可用；请取消并重试")}
   },worker)
  }catch(_:Exception){report("相机无法打开；可取消并选择已有JPEG/PNG图片")}
 }
 @Suppress("DEPRECATION")
 private fun configure(camera:CameraDevice){val surface=preview?:return;val image=reader?:return;try{camera.createCaptureSession(listOf(surface,image.surface),object:CameraCaptureSession.StateCallback(){
  override fun onConfigured(session:CameraCaptureSession){if(closed){session.close();return};captureSession=session;if(closed){session.close();captureSession=null;return};try{val request=camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);request.addTarget(surface);request.set(CaptureRequest.CONTROL_MODE,CameraMetadata.CONTROL_MODE_AUTO);session.setRepeatingRequest(request.build(),null,worker);report("本机相机预览；请明确拍摄",true)}catch(_:Exception){report("相机预览失败；未拍摄")}}
  override fun onConfigureFailed(session:CameraCaptureSession){session.close();report("相机预览不可用；未拍摄")}
 },worker)}catch(_:Exception){report("相机配置失败；未拍摄")}}
 fun capture(){if(closed)return;worker.post{try{val camera=device?:error("No camera");val session=captureSession?:error("No session");val image=reader?:error("No image");val request=camera.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE);request.addTarget(image.surface);request.set(CaptureRequest.JPEG_ORIENTATION,orientation);request.set(CaptureRequest.JPEG_QUALITY,95.toByte());session.capture(request.build(),object:CameraCaptureSession.CaptureCallback(){override fun onCaptureFailed(session:CameraCaptureSession,request:CaptureRequest,failure:CaptureFailure){report("拍摄未完成；请重试",true)}},worker)}catch(_:Exception){report("拍摄被系统中断；请取消重试")}}}
 fun close(){if(closed)return;closed=true;captureSession?.close();captureSession=null;device?.close();device=null;reader?.close();reader=null;preview?.release();preview=null;thread.quitSafely()}
}
