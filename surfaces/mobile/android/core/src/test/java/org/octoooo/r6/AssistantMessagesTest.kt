package org.octoooo.r6
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class AssistantMessagesTest {
    @Test fun spokenPrefersSpeechThenText() {
        assertEquals("口语", AssistantMessages.spoken("口语", "屏幕长文"))
        assertEquals("屏幕长文", AssistantMessages.spoken(null, "屏幕长文"))
        assertEquals("屏幕长文", AssistantMessages.spoken("", "屏幕长文"))
        val longSpeech = "项".repeat(200)
        val spoken = AssistantMessages.spoken(longSpeech, "unused")
        assertTrue(spoken.toByteArray(Charsets.UTF_8).size <= 300)
        assertTrue(spoken.endsWith("…"))
    }

    @Test fun parsesReplyAndConfirmation() {
        val raw = JSONObject("""{"type":"assistant.reply","conversation_id":"c","turn_id":"t","status":"needs_confirmation","intent":"activities.read","text":"要标为已读吗？\n「事项」\n只有点按确认才会修改事项。","confirmation":{"id":"x","prompt":"确认"},"speech":"要标为已读吗"}""")
        val reply = AssistantMessages.reply(raw)
        assertEquals("needs_confirmation", reply.status)
        assertEquals("c", reply.conversationId)
        assertEquals("x", reply.confirmation?.id)
        assertEquals("要标为已读吗", reply.speech)
        val copy = AssistantMessages.confirmCopy(reply.text)
        assertEquals("要标为已读吗？", copy.question)
        assertEquals("「事项」", copy.target)
        assertEquals("只有点按确认才会修改事项。", copy.note)
    }

    @Test fun confirmCopyHandlesSingleLine() {
        val copy = AssistantMessages.confirmCopy("确认忽略这条？")
        assertEquals("确认忽略这条？", copy.question)
        assertEquals("", copy.target)
        assertEquals("只有点按确认才会修改事项。", copy.note)
    }

    @Test fun displaySkinPreservesLegacyAndDefaultsToWebsiteLight() {
        assertEquals(DisplaySkin.Light, DisplaySkin.fromId(null))
        assertEquals(DisplaySkin.Mist, DisplaySkin.fromId("mist"))
        assertEquals(DisplaySkin.Matrix, DisplaySkin.fromId("matrix"))
        assertEquals(DisplaySkin.Light, DisplaySkin.fromId("unknown"))
        assertEquals(DisplaySkin.Light, DisplaySkin.fromId("light"))
        assertEquals(DisplaySkin.Dark, DisplaySkin.fromId("dark"))
        assertEquals(DisplaySkin.Night, DisplaySkin.fromId("night"))
    }

    @Test fun recordingBlocksSpeechAndMusicResumesOnlyWhenWanted() {
        AudioCoordinator.wantMusic(true)
        assertTrue(AudioCoordinator.claim(AudioCoordinator.Occupant.RECORDING))
        assertFalse(AudioCoordinator.claim(AudioCoordinator.Occupant.SPEECH))
        AudioCoordinator.release(AudioCoordinator.Occupant.RECORDING)
        assertTrue(AudioCoordinator.shouldResumeMusic())
    }

    @Test fun voiceMeterMapsPcmEnergy() {
        assertEquals(0, VoiceMeter.pcmLevel(ByteArray(0)))
        assertEquals(0, VoiceMeter.pcmLevel(ByteArray(64)))
        val loud = ByteArray(64)
        for (index in 0 until loud.size step 2) {
            loud[index] = 0
            loud[index + 1] = 0x40
        }
        assertTrue(VoiceMeter.pcmLevel(loud) > 40)
        assertEquals(65, VoiceMeter.smooth(20, 80))
    }

    @Test fun audioFailureText() {
        assertEquals("语音识别服务未配置，请在电脑端设置。", AssistantMessages.failureText(JSONObject().put("type","audio.result").put("status","unconfigured")))
        assertEquals("没有听到声音", AssistantMessages.failureText(JSONObject().put("type","audio.result").put("status","failed").put("error","没有听到声音")))
        assertEquals("设备缺少 scope: reply:create", AssistantMessages.failureText(JSONObject().put("type","error").put("error","设备缺少 scope: reply:create")))
    }
}
