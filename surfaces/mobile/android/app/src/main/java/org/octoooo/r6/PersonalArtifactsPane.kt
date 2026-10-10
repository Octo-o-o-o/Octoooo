package org.octoooo.r6
import android.content.Intent
import android.content.ClipData
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import android.os.ProxyFileDescriptorCallback
import android.os.storage.StorageManager
import android.os.Handler
import android.os.HandlerThread
import kotlinx.coroutines.CancellationException

@Composable fun PersonalArtifactsPane(client:SurfaceClient){
 val controller=client.personalArtifacts
 val state by controller.state.collectAsStateWithLifecycle()
 val lifecycle=LocalLifecycleOwner.current.lifecycle
 val context=LocalContext.current
 var expanded by remember{mutableStateOf(false)}
 var feedback by remember{mutableStateOf("")}
 var page by remember{mutableIntStateOf(0)}
 var pageCount by remember{mutableIntStateOf(1)}
 var preview by remember{mutableStateOf<Bitmap?>(null)}
 var previewStatus by remember{mutableStateOf("")}
 DisposableEffect(controller,lifecycle){val observer=LifecycleEventObserver{_,event->if(event==Lifecycle.Event.ON_STOP){controller.clear();feedback=""}};lifecycle.addObserver(observer);onDispose{lifecycle.removeObserver(observer);controller.clear();preview?.recycle()}}
 LaunchedEffect(state.selected){state.selected?.let{delay(maxOf(0,it.fields().getLong("expiresAt")-System.currentTimeMillis()));controller.clear();feedback=""}}
 LaunchedEffect(state.selected,page,state.bytes){
  preview?.recycle();preview=null;previewStatus="";val artifact=state.selected;val bytes=state.bytes
  if(artifact!=null&&bytes!=null){try{val mime=artifact.fields().getString("mimeType");val result=withContext(Dispatchers.Default){
   if(mime.startsWith("image/")){val bounds=BitmapFactory.Options().apply{inJustDecodeBounds=true};BitmapFactory.decodeByteArray(bytes,0,bytes.size,bounds);require(bounds.outWidth>0&&bounds.outHeight>0&&bounds.outWidth.toLong()*bounds.outHeight<=40000000);var sample=1;while(maxOf(bounds.outWidth/sample,bounds.outHeight/sample)>2048)sample*=2;Pair(BitmapFactory.decodeByteArray(bytes,0,bytes.size,BitmapFactory.Options().apply{inSampleSize=sample}),1)}
   else if(mime=="application/pdf"){
    // Seekable, read-only in-memory descriptor: no plaintext temporary file or retained URI.
    val worker=HandlerThread("anyvia-artifact-preview").apply{start()}
    val snapshot=bytes.copyOf()
    try{val descriptor=context.getSystemService(StorageManager::class.java).openProxyFileDescriptor(ParcelFileDescriptor.MODE_READ_ONLY,object:ProxyFileDescriptorCallback(){
      override fun onGetSize()=snapshot.size.toLong()
      override fun onRead(offset:Long,size:Int,data:ByteArray):Int{require(offset>=0&&offset<=snapshot.size);val count=minOf(size,snapshot.size-offset.toInt());snapshot.copyInto(data,0,offset.toInt(),offset.toInt()+count);return count}
      override fun onRelease(){}
     },Handler(worker.looper))
     descriptor.use{fd->PdfRenderer(fd).use{pdf->require(pdf.pageCount>0);pdf.openPage(page.coerceIn(0,pdf.pageCount-1)).use{p->val scale=1200.0/maxOf(p.width,p.height);val bitmap=Bitmap.createBitmap(maxOf(1,(p.width*scale).toInt()),maxOf(1,(p.height*scale).toInt()),Bitmap.Config.ARGB_8888);bitmap.eraseColor(android.graphics.Color.WHITE);p.render(bitmap,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);Pair(bitmap,pdf.pageCount)}}}
    }finally{worker.quitSafely();worker.join();snapshot.fill(0)}
   }else Pair(null,1)
  };preview=result.first;pageCount=result.second}catch(e:CancellationException){throw e}catch(_:Exception){previewStatus="此文件不能安全渲染；原版本未被替换，请在可信电脑查看。"}}
 }
 Card(Modifier.fillMaxWidth()){Column(Modifier.padding(12.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
  TextButton(onClick={expanded=!expanded;if(!expanded){controller.clear();feedback=""}}){Text("本人共享的成果版本")}
  if(expanded){Text(state.status);TextButton(enabled=!state.busy,onClick={controller.refresh();feedback="";page=0}){Text("重新读取精确成果授权")}
   state.artifacts.forEach{artifact->val v=artifact.fields();Text(v.getString("title")+" · "+v.getString("fileName")+" · "+v.getInt("byteLength")+" 字节");TextButton(enabled=!state.busy,onClick={feedback="";page=0;controller.read(artifact)}){Text("读取原版本 "+v.getString("versionId").take(8))}}
   state.selected?.let{artifact->val v=artifact.fields();Text("来源："+v.getString("sourceKind")+" / "+v.getString("sourceControl"));Text("SHA256 "+v.getString("sha256"))
    preview?.let{Image(it.asImageBitmap(),contentDescription="原成果静态预览",modifier=Modifier.fillMaxWidth().heightIn(max=500.dp))}
    if(v.getString("mimeType")=="application/pdf")Row{TextButton(enabled=page>0,onClick={page--}){Text("上一页")};Text("${page+1}/$pageCount");TextButton(enabled=page+1<pageCount,onClick={page++}){Text("下一页")}}
    if(v.getString("mimeType").startsWith("text/"))state.bytes?.let{SelectionContainer{Text(String(it,Charsets.UTF_8).take(200000))}}
    if(previewStatus.isNotEmpty())Text(previewStatus)
    if(!v.getString("mimeType").startsWith("image/")&&!v.getString("mimeType").startsWith("text/")&&v.getString("mimeType")!="application/pdf")Text("文件已核对原版本；此格式请在可信电脑查看，未执行内嵌内容。")
    if(v.getString("mimeType") in PersonalArtifactPreviewProvider.supportedMimeTypes&&state.bytes!=null){
     Text("可明确交给系统查看应用；临时只读入口5分钟内有效，查看应用可能保留副本。")
     TextButton(onClick={var uri:android.net.Uri?=null;try{uri=PersonalArtifactPreviewProvider.publish(context,artifact,state.bytes!!);val view=Intent(Intent.ACTION_VIEW).setDataAndType(uri,v.getString("mimeType")).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);view.clipData=ClipData.newUri(context.contentResolver,v.getString("fileName"),uri);context.startActivity(Intent.createChooser(view,"选择查看原成果的系统应用"))}catch(_:Exception){uri?.let{PersonalArtifactPreviewProvider.revoke(it)};previewStatus="没有可用查看应用或原文件授权已失效；未打开其他版本。"}}){Text("用系统应用查看这个原文件")}
    }
    if(!v.isNull("caseId")){
     OutlinedTextField(value=feedback,onValueChange={if(it.toByteArray().size<=8192)feedback=it},label={Text("对这个原版本的反馈")},modifier=Modifier.fillMaxWidth())
     TextButton(enabled=feedback.isNotBlank(),onClick={client.personalInput.importSharedText("针对成果 ${v.getString("artifactId")} 的原版本 ${v.getString("versionId")}，SHA256 ${v.getString("sha256")}，事项 ${v.getString("caseId")}。反馈：\n$feedback");feedback=""}){Text("保存带原版本标识的本机反馈草稿")}
     Text("只创建本机草稿；请另选原事项和工作方的独立输入授权后发送，成果读取不授予修改或验收。")
    }
   }
  }
 }}
}
