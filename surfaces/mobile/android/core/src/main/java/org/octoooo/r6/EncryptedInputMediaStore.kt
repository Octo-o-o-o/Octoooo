package org.octoooo.r6

import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.util.UUID

interface InputDraftStoragePort {
 fun load(id:UUID,originalScope:String):LocalInputDraftSnapshot?
 fun save(id:UUID,originalScope:String,payload:ByteArray,expectedRevision:Int?):Int
 fun remove(id:UUID,originalScope:String,expectedRevision:Int)
}
data class LocalMediaReference(val id:UUID,val draftId:UUID,val draftRevision:Int,val mimeType:String,val byteLength:Int,val sha256:String)
/** Dedicated encrypted draft-store directory, immutable 1MiB chunks, manifest written last.
 * No HTTP, path import, implicit disclosure or plaintext file is used. */
class EncryptedInputMediaStore(private val storage:InputDraftStoragePort){
 private val chunkSize=1024*1024
 private fun hash(bytes:ByteArray)=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it)}
 private fun scope(original:String,id:UUID,role:String):String {require(original.isNotBlank()&&original.toByteArray().size<=2048);return JSONArray(listOf("anyvia-native-media/1",original,id.toString(),role)).toString()}
 fun save(originalScope:String,draftId:UUID,draftRevision:Int,mimeType:String,bytes:ByteArray):LocalMediaReference {
  require(draftRevision>0&&mimeType in setOf("image/jpeg","image/png","audio/wav")&&bytes.isNotEmpty()&&bytes.size<=16*1024*1024)
  val id=UUID.randomUUID();val entries=JSONArray();val stored=mutableListOf<UUID>()
  try {
   for(offset in bytes.indices step chunkSize){val chunk=bytes.copyOfRange(offset,minOf(bytes.size,offset+chunkSize));val chunkId=UUID.randomUUID()
    try{val revision=storage.save(chunkId,scope(originalScope,id,"chunk:${entries.length()}"),chunk,null);check(revision==1);stored.add(chunkId);entries.put(JSONObject().put("id",chunkId.toString()).put("size",chunk.size).put("sha256",hash(chunk)))}finally{chunk.fill(0)}
   }
   val ref=LocalMediaReference(id,draftId,draftRevision,mimeType,bytes.size,hash(bytes))
   val manifest=JSONObject().put("version",1).put("id",id.toString()).put("draftId",draftId.toString()).put("draftRevision",draftRevision).put("mimeType",mimeType).put("byteLength",bytes.size).put("sha256",ref.sha256).put("chunks",entries).toString().toByteArray()
   check(storage.save(id,scope(originalScope,id,"manifest"),manifest,null)==1);return ref
  }catch(error:Throwable){for((index,chunkId) in stored.withIndex()){try{storage.remove(chunkId,scope(originalScope,id,"chunk:$index"),1)}catch(_:Exception){/* Encrypted orphan retained if locked; capacity remains bounded. */}};throw error}
 }
 fun load(originalScope:String,reference:LocalMediaReference):ByteArray {
  val saved=storage.load(reference.id,scope(originalScope,reference.id,"manifest"))?:throw InputDraftStorageFailure("Media missing")
  val value=JSONObject(String(saved.payload,Charsets.UTF_8));require(saved.revision==1&&value.getInt("version")==1&&value.getString("id")==reference.id.toString()&&value.getString("draftId")==reference.draftId.toString()&&value.getInt("draftRevision")==reference.draftRevision&&value.getString("mimeType")==reference.mimeType&&value.getInt("byteLength")==reference.byteLength&&value.getString("sha256")==reference.sha256)
  require(reference.byteLength in 1..16*1024*1024);val chunks=value.getJSONArray("chunks");require(chunks.length()==(reference.byteLength+chunkSize-1)/chunkSize)
  val result=ByteArray(reference.byteLength);var offset=0;val seen=mutableSetOf<UUID>()
  try{for(index in 0 until chunks.length()){val entry=chunks.getJSONObject(index);val id=UUID.fromString(entry.getString("id"));require(seen.add(id));val block=storage.load(id,scope(originalScope,reference.id,"chunk:$index"))?:throw InputDraftStorageFailure("Media chunk missing")
   try{require(block.revision==1&&block.payload.size==minOf(chunkSize,reference.byteLength-offset)&&block.payload.size==entry.getInt("size")&&hash(block.payload)==entry.getString("sha256"));block.payload.copyInto(result,offset);offset+=block.payload.size}finally{block.payload.fill(0)}
  };require(offset==result.size&&hash(result)==reference.sha256);return result}catch(error:Throwable){result.fill(0);throw error}
 }
}
