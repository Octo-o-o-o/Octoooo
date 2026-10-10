package org.octoooo.r6
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.ProxyFileDescriptorCallback
import android.os.storage.StorageManager
import android.provider.OpenableColumns
import android.system.ErrnoException
import android.system.OsConstants
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicBoolean

/** Explicit user-selected system viewing. No plaintext file, exported provider, directory access or network. */
class PersonalArtifactPreviewProvider:ContentProvider(){
 private class Entry(val bytes:ByteArray,val mime:String,val name:String,val expiresAt:Long){@Volatile var revoked=false;fun check(){if(revoked||System.currentTimeMillis()>=expiresAt)throw ErrnoException("expired artifact",OsConstants.EACCES)};@Synchronized fun release(){revoked=true;bytes.fill(0)};@Synchronized fun read(offset:Long,size:Int,output:ByteArray):Int{check();if(offset<0||offset>bytes.size)throw ErrnoException("artifact range",OsConstants.EINVAL);val count=minOf(size,bytes.size-offset.toInt());bytes.copyInto(output,0,offset.toInt(),offset.toInt()+count);return count}}
 companion object {
  private val entries=ConcurrentHashMap<String,Entry>()
  private val descriptors=AtomicInteger(0)
  val supportedMimeTypes=setOf("application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","application/vnd.openxmlformats-officedocument.presentationml.presentation","application/msword","application/vnd.ms-excel","application/vnd.ms-powerpoint","application/pdf","text/plain")
  fun publish(context:Context,artifact:PersonalDeviceArtifact,bytes:ByteArray):Uri {
   artifact.validateBytes(bytes);val value=artifact.fields();require(value.getString("mimeType") in supportedMimeTypes);val now=System.currentTimeMillis();entries.entries.removeIf{if(it.value.expiresAt<=now){it.value.release();true}else false};require(entries.size<2)
   val id=UUID.randomUUID().toString();val entry=Entry(bytes.copyOf(),value.getString("mimeType"),value.getString("fileName").substringAfterLast('/').substringAfterLast('\\').take(255),minOf(now+300000,value.getLong("expiresAt")))
   entries[id]=entry;Handler(Looper.getMainLooper()).postDelayed({entries.remove(id)?.release()},maxOf(0,entry.expiresAt-now))
   return Uri.Builder().scheme("content").authority(context.packageName+".personal-artifacts").appendPath(id).build()
  }
  fun revoke(uri:Uri){uri.lastPathSegment?.let{entries.remove(it)?.release()}}
 }
 override fun onCreate()=true
 private fun entry(uri:Uri):Entry {if(uri.scheme!="content"||uri.authority!=context!!.packageName+".personal-artifacts"||uri.pathSegments.size!=1||uri.query!=null)throw ErrnoException("artifact URI",OsConstants.EACCES);val value=entries[uri.lastPathSegment]?:throw ErrnoException("artifact absent",OsConstants.ENOENT);value.check();return value}
 override fun getType(uri:Uri)=entry(uri).mime
 override fun query(uri:Uri,projection:Array<out String>?,selection:String?,selectionArgs:Array<out String>?,sortOrder:String?):Cursor {require(selection==null&&selectionArgs==null&&sortOrder==null);val item=entry(uri);val columns=projection?:arrayOf(OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE);require(columns.all{it==OpenableColumns.DISPLAY_NAME||it==OpenableColumns.SIZE});return MatrixCursor(columns).apply{addRow(columns.map<String,Any>{if(it==OpenableColumns.DISPLAY_NAME)item.name else item.bytes.size}.toTypedArray())}}
 override fun openFile(uri:Uri,mode:String):ParcelFileDescriptor {
  require(mode=="r");val item=entry(uri);if(descriptors.incrementAndGet()>4){descriptors.decrementAndGet();throw ErrnoException("artifact readers busy",OsConstants.EMFILE)}
  val thread=HandlerThread("anyvia-artifact-system-reader").apply{start()};val released=AtomicBoolean(false)
  fun finish(){if(released.compareAndSet(false,true)){descriptors.decrementAndGet();thread.quitSafely()}}
  try{val descriptor=context!!.getSystemService(StorageManager::class.java).openProxyFileDescriptor(ParcelFileDescriptor.MODE_READ_ONLY,object:ProxyFileDescriptorCallback(){override fun onGetSize():Long{item.check();return item.bytes.size.toLong()};override fun onRead(offset:Long,size:Int,data:ByteArray)=item.read(offset,size,data);override fun onRelease(){finish()}},Handler(thread.looper));Handler(Looper.getMainLooper()).postDelayed({runCatching{descriptor.close()};finish()},maxOf(0,item.expiresAt-System.currentTimeMillis()));return descriptor}catch(e:Exception){finish();throw e}
 }
 override fun insert(uri:Uri,values:ContentValues?):Uri?=throw UnsupportedOperationException("read only")
 override fun update(uri:Uri,values:ContentValues?,selection:String?,selectionArgs:Array<out String>?)=throw UnsupportedOperationException("read only")
 override fun delete(uri:Uri,selection:String?,selectionArgs:Array<out String>?)=throw UnsupportedOperationException("read only")
}
