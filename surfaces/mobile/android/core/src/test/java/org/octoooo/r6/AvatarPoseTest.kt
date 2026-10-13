package org.octoooo.r6

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class AvatarPoseTest {
    @Test fun mouthFollowsPlaybackClockAndStaticPortraitHasNoMouth() {
        val energy = doubleArrayOf(0.01, 0.10, 0.40)
        assertEquals("idle", AvatarPose.frame(40, 20, energy, mouthImages = false, playing = true))
        assertEquals("mouth_half", AvatarPose.frame(20, 20, energy, mouthImages = true, playing = true))
        assertEquals("mouth_open", AvatarPose.frame(40, 20, energy, mouthImages = true, playing = true))
        assertEquals("mouth_closed", AvatarPose.frame(40, 20, energy, mouthImages = true, playing = false))
    }

    @Test fun terminalReportDoesNotCallAFullQueueOrOfflineSuccess() {
        assertEquals("unknown", TerminalReport.label(queued = false, status = null))
        assertEquals("attempted", TerminalReport.label(queued = true, status = null))
        assertEquals("unknown", TerminalReport.label(queued = true, status = 0))
        assertEquals("acknowledged", TerminalReport.label(queued = true, status = 200))
    }

    @Test fun recordingBlocksSpeechAndMusicRestartsOnlyAfterRelease() {
        AudioCoordinator.wantMusic(true)
        assertEquals(true, AudioCoordinator.claim(AudioCoordinator.Occupant.RECORDING))
        assertFalse(AudioCoordinator.claim(AudioCoordinator.Occupant.SPEECH))
        AudioCoordinator.release(AudioCoordinator.Occupant.RECORDING)
        assertEquals(true, AudioCoordinator.claim(AudioCoordinator.Occupant.SPEECH))
        assertFalse(AudioCoordinator.shouldResumeMusic())
        AudioCoordinator.release(AudioCoordinator.Occupant.SPEECH)
        assertEquals(true, AudioCoordinator.shouldResumeMusic())
        AudioCoordinator.wantMusic(false)
    }

    @Test fun hitlBaselineFailureKeepsTheNewEventAndDropsHistory() {
        val queue = HitlAdmission(2)
        assertEquals(false, queue.offer("during"))
        assertEquals(false, queue.ready)
        assertEquals(listOf("during"), queue.pendingIds())
        val playable = queue.baseline(listOf("old", "during"))
        assertEquals(listOf("during"), playable)
        assertEquals(false, queue.offer("old"))
        assertEquals(true, queue.offer("next"))
        queue.reset()
        assertEquals(false, queue.ready)
        assertEquals(false, queue.offer("after-reset"))
    }
}
