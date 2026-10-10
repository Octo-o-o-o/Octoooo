package org.octoooo.r6
import org.junit.Assert.*
import org.junit.Test
import org.json.JSONObject
import org.json.JSONArray
import java.util.UUID
import java.security.MessageDigest
class PersonalArtifactClientTest {
 private val bytes="Original bytes".toByteArray()
 private fun artifact():JSONObject=JSONObject().put("grantId",UUID.randomUUID().toString()).put("grantRevision",1).put("spaceId","public-test").put("caseId",JSONObject.NULL).put("artifactId",UUID.randomUUID().toString()).put("versionId",UUID.randomUUID().toString()).put("sha256",MessageDigest.getInstance("SHA-256").digest(bytes).joinToString(""){"%02x".format(it)}).put("title","Public fixture").put("fileName","result.txt").put("mimeType","text/plain").put("byteLength",bytes.size).put("expiresAt",System.currentTimeMillis()+60000).put("sourceKind","owner_import").put("sourceControl","unverified")
 @Test fun exactArtifactBytesRejectChangedLengthOrHash(){val value=PersonalDeviceArtifact(artifact().toString());value.validateBytes(bytes);assertThrows(Exception::class.java){value.validateBytes("changed bytes!".toByteArray())};assertThrows(Exception::class.java){value.validateBytes(byteArrayOf())}}
 @Test fun expiredAndForgedArtifactAuthorityRejects(){for((key,value) in listOf("expiresAt" to 1,"byteLength" to 16777217,"sourceControl" to "verified","grantRevision" to 0))assertThrows(Exception::class.java){PersonalDeviceArtifact(artifact().put(key,value).toString()).validate()}}
 @Test fun exactMediaContextsBindOriginalDraftPermissionInstanceAndExpiry(){val permission=UUID.randomUUID().toString();val draft=UUID.randomUUID();val now=System.currentTimeMillis();val option=JSONObject().put("id",UUID.randomUUID().toString()).put("digest","a".repeat(64)).put("expiresAt",now+30000).put("recipientId","provider-media:public-test").put("instanceEpoch",UUID.randomUUID().toString()).put("byteLength",123);val page=JSONObject().put("version",1).put("permissionId",permission).put("draftId",draft.toString()).put("draftRevision",2).put("options",JSONArray().put(option)).put("nextAfter",JSONObject.NULL)
 validatePersonalMediaContextPage(page,permission,draft,2,now+60000,now)
 assertThrows(Exception::class.java){validatePersonalMediaContextPage(page,permission,UUID.randomUUID(),2,now+60000,now)}
 assertThrows(Exception::class.java){validatePersonalMediaContextPage(page,permission,draft,3,now+60000,now)}
 assertThrows(Exception::class.java){validatePersonalMediaContextPage(page,permission,draft,2,now+10000,now)}
 option.put("recipientId","untrusted:other");assertThrows(Exception::class.java){validatePersonalMediaContextPage(page,permission,draft,2,now+60000,now)}
 }
}
