package org.octoooo.r6

import android.app.KeyguardManager
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.channels.FileChannel
import java.nio.file.StandardOpenOption
import java.nio.file.LinkOption
import java.nio.file.Files
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class InputDraftStorageFailure(message:String):Exception(message)
data class LocalInputDraftSnapshot(val revision:Int,val payload:ByteArray)
/** Separate authenticated OS key. No token-derived key and no plaintext fallback. */
class EncryptedInputDraftStore(context:Context,private val installationId:UUID,subdirectory:String="anyvia-input-drafts-v1"):InputDraftStoragePort{
 private val app=context.applicationContext
 private val directory=File(app.noBackupFilesDir,subdirectory)
 private val maximum=2*1024*1024
 private val alias="anyvia-input-draft-v1-$installationId"
 init{require(subdirectory in setOf("anyvia-input-drafts-v1","anyvia-input-outbox-v1","anyvia-input-media-v1"));check(directory.mkdirs()||directory.isDirectory);check(!Files.isSymbolicLink(directory.toPath()))}
 private fun key():SecretKey{
  val guard=app.getSystemService(KeyguardManager::class.java)
  if(!guard.isDeviceSecure||guard.isDeviceLocked)throw InputDraftStorageFailure("Unlock the device before accessing a draft")
  val store=KeyStore.getInstance("AndroidKeyStore").apply{load(null)}
  (store.getKey(alias,null) as? SecretKey)?.let{return it}
  return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore").apply{
   init(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setUserAuthenticationRequired(true).setUserAuthenticationValidityDurationSeconds(300).build())
  }.generateKey()
 }
 private fun aad(id:UUID,scope:String):ByteArray{require(scope.isNotEmpty()&&scope.toByteArray(Charsets.UTF_8).size<=4096);return JSONArray(listOf("anyvia-native-input-draft/1",installationId.toString(),id.toString(),scope)).toString().toByteArray(Charsets.UTF_8)}
 private fun file(id:UUID)=File(directory,"$id.aead")
 private fun <T> locked(body:()->T):T{
  val lock=File(directory,".lock");check(!Files.isSymbolicLink(lock.toPath()))
  FileChannel.open(lock.toPath(),StandardOpenOption.CREATE,StandardOpenOption.WRITE,LinkOption.NOFOLLOW_LINKS).use{channel->val owned=channel.tryLock()?:throw InputDraftStorageFailure("Draft is being changed in another window");owned.use{return body()}}
 }
 private fun read(id:UUID,scope:String):LocalInputDraftSnapshot?{
  val f=file(id);val backup=File(directory,"${id}.aead.bak");val pending=File(directory,"${id}.aead.new");for(path in listOf(f,backup,pending)){check(!Files.isSymbolicLink(path.toPath()))};if(!f.exists()&&!backup.exists())return null;
  val data=AtomicFile(f).openRead().use{input->val result=java.io.ByteArrayOutputStream();val buffer=ByteArray(16384);while(true){val n=input.read(buffer);if(n<0)break;if(result.size()+n>maximum*2)throw InputDraftStorageFailure("Encrypted draft too large");result.write(buffer,0,n)};result.toByteArray()}
  if(data.size<29||data[0].toInt()!=1)throw InputDraftStorageFailure("Invalid encrypted draft")
  val cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,data.copyOfRange(1,13)));cipher.updateAAD(aad(id,scope));val decoded=JSONObject(String(cipher.doFinal(data.copyOfRange(13,data.size)),Charsets.UTF_8))
  val revision=decoded.getInt("revision");val payload=Base64.decode(decoded.getString("payload"),Base64.NO_WRAP)
  require(decoded.getInt("version")==1&&revision>0&&payload.size<=maximum);return LocalInputDraftSnapshot(revision,payload)
 }
 override fun load(id:UUID,originalScope:String):LocalInputDraftSnapshot?=locked{read(id,originalScope)}
 override fun save(id:UUID,originalScope:String,payload:ByteArray,expectedRevision:Int?):Int=locked{
  require(payload.size<=maximum);val prior=read(id,originalScope);if(prior?.revision!=expectedRevision)throw InputDraftStorageFailure("Draft revision changed")
  if(prior==null&&(directory.listFiles()?.count{it.extension=="aead"}?:0)>=64)throw InputDraftStorageFailure("Draft storage is full")
  val revision=prior?.revision?:0;if(revision==Int.MAX_VALUE)throw InputDraftStorageFailure("Draft revision exhausted")
  val plain=JSONObject().put("version",1).put("revision",revision+1).put("payload",Base64.encodeToString(payload,Base64.NO_WRAP)).toString().toByteArray(Charsets.UTF_8)
  val cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key());cipher.updateAAD(aad(id,originalScope));require(cipher.iv.size==12)
  val encrypted=byteArrayOf(1)+cipher.iv+cipher.doFinal(plain);for(path in listOf(file(id),File(directory,"${id}.aead.bak"),File(directory,"${id}.aead.new"))){check(!Files.isSymbolicLink(path.toPath()))};val atomic=AtomicFile(file(id));val output=atomic.startWrite()
  try{output.write(encrypted);atomic.finishWrite(output)}catch(error:Throwable){atomic.failWrite(output);throw error}
  revision+1
 }
 override fun remove(id:UUID,originalScope:String,expectedRevision:Int)=locked{
  val prior=read(id,originalScope)?:throw InputDraftStorageFailure("Draft missing");if(prior.revision!=expectedRevision)throw InputDraftStorageFailure("Draft revision changed");AtomicFile(file(id)).delete()
 }
}
