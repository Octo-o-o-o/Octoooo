package org.octoooo.r6

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.OutputStream

data class PreparedLocalImage(val bytes:ByteArray,val mimeType:String,val width:Int,val height:Int,val transformed:Boolean)
/** Explicit local preparation only; caller must show the actual resulting preview before upload. */
object PersonalImagePreparation {
 fun prepare(original:ByteArray):PreparedLocalImage {
  check(android.os.Looper.myLooper()!=android.os.Looper.getMainLooper()){ "Image preparation must run on a worker thread" }
  require(original.isNotEmpty()&&original.size<=16*1024*1024)
  val bounds=BitmapFactory.Options().apply{inJustDecodeBounds=true};BitmapFactory.decodeByteArray(original,0,original.size,bounds)
  require(bounds.outWidth>0&&bounds.outHeight>0&&bounds.outWidth.toLong()*bounds.outHeight.toLong()<=40_000_000L)
  // Reject animated/active formats. HEIC requires a separate reviewed decoder contract.
  require(bounds.outMimeType in setOf("image/jpeg","image/png"))
  var sample=1;while(maxOf(bounds.outWidth/sample,bounds.outHeight/sample)>4096)sample*=2
  val decoded=BitmapFactory.decodeByteArray(original,0,original.size,BitmapFactory.Options().apply{inSampleSize=sample;inPreferredConfig=Bitmap.Config.ARGB_8888})?:throw IllegalArgumentException("Image cannot be decoded")
  var rotated:Bitmap?=null
  try {
   val orientation=ByteArrayInputStream(original).use{ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION,ExifInterface.ORIENTATION_NORMAL)}
   val matrix=Matrix();when(orientation){ExifInterface.ORIENTATION_FLIP_HORIZONTAL->matrix.setScale(-1f,1f);ExifInterface.ORIENTATION_ROTATE_180->matrix.setRotate(180f);ExifInterface.ORIENTATION_FLIP_VERTICAL->matrix.setScale(1f,-1f);ExifInterface.ORIENTATION_TRANSPOSE->{matrix.setRotate(90f);matrix.postScale(-1f,1f)};ExifInterface.ORIENTATION_ROTATE_90->matrix.setRotate(90f);ExifInterface.ORIENTATION_TRANSVERSE->{matrix.setRotate(270f);matrix.postScale(-1f,1f)};ExifInterface.ORIENTATION_ROTATE_270->matrix.setRotate(270f)}
   val output=if(matrix.isIdentity)decoded else Bitmap.createBitmap(decoded,0,0,decoded.width,decoded.height,matrix,true).also{rotated=it}
   val bytes=ByteArrayOutputStream();val bounded=object:OutputStream(){override fun write(value:Int){require(bytes.size()<16*1024*1024);bytes.write(value)};override fun write(value:ByteArray,offset:Int,length:Int){require(length>=0&&bytes.size().toLong()+length<=16*1024*1024);bytes.write(value,offset,length)}}
   val mime=if(output.hasAlpha())"image/png" else "image/jpeg";check(output.compress(if(mime=="image/png")Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG,92,bounded))
   // Re-encoding bitmap pixels emits no original EXIF/location/container metadata.
   return PreparedLocalImage(bytes.toByteArray(),mime,output.width,output.height,true)
  }finally{if(rotated!==decoded)rotated?.recycle();decoded.recycle()}
 }
}
