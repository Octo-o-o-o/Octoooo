package org.octoooo.r6
import org.junit.Assert.*
import org.junit.Test
import java.util.UUID

/** Pure storage-contract tests. Memory port is not AndroidKeyStore/encryption evidence. */
class EncryptedInputMediaStoreTest {
 private class MemoryPort:InputDraftStoragePort {
  val rows=mutableMapOf<String,LocalInputDraftSnapshot>();var maximum=64;var locked=false
  override fun load(id:UUID,originalScope:String):LocalInputDraftSnapshot? {if(locked)throw InputDraftStorageFailure("locked");return rows["$id|$originalScope"]?.let{it.copy(payload=it.payload.copyOf())}}
  override fun save(id:UUID,originalScope:String,payload:ByteArray,expectedRevision:Int?):Int {check(!locked);val key="$id|$originalScope";check(rows[key]?.revision==expectedRevision);check(rows.size<maximum);val revision=(expectedRevision?:0)+1;rows[key]=LocalInputDraftSnapshot(revision,payload.copyOf());return revision}
  override fun remove(id:UUID,originalScope:String,expectedRevision:Int){check(!locked);val key="$id|$originalScope";check(rows[key]?.revision==expectedRevision);rows.remove(key)}
 }
 @Test fun T10380ChunkRoundtripRetainsExactDraftIdentity(){val port=MemoryPort();val store=EncryptedInputMediaStore(port);val bytes=ByteArray(1024*1024+3){(it%251).toByte()};val draft=UUID.randomUUID();val ref=store.save("space:public",draft,7,"image/jpeg",bytes);assertEquals(3,port.rows.size);assertArrayEquals(bytes,store.load("space:public",ref));assertThrows(Exception::class.java){store.load("space:public",ref.copy(draftRevision=8))};assertThrows(Exception::class.java){store.load("space:other",ref)}}
 @Test fun T10381CorruptChunkRejectsWholeRead(){val port=MemoryPort();val store=EncryptedInputMediaStore(port);val ref=store.save("space:public",UUID.randomUUID(),1,"image/png",ByteArray(9){1});val key=port.rows.keys.first{it.contains("chunk:0")};port.rows[key]!!.payload[0]=2;assertThrows(Exception::class.java){store.load("space:public",ref)}}
 @Test fun T10382CapacityFailureDoesNotPublishManifest(){val port=MemoryPort();port.maximum=1;val store=EncryptedInputMediaStore(port);assertThrows(Exception::class.java){store.save("space:public",UUID.randomUUID(),1,"image/jpeg",ByteArray(1024*1024+1))};assertTrue(port.rows.isEmpty())}
 @Test fun T10383LockedAndUnsupportedMediaRemainRejected(){val port=MemoryPort();val store=EncryptedInputMediaStore(port);assertThrows(Exception::class.java){store.save("space:public",UUID.randomUUID(),1,"text/html",byteArrayOf(1))};val ref=store.save("space:public",UUID.randomUUID(),1,"image/png",byteArrayOf(1));port.locked=true;assertThrows(Exception::class.java){store.load("space:public",ref)}}
}
