package org.octoooo.r6

import android.Manifest
import android.content.pm.PackageManager
import android.os.SystemClock
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** The driver selects each method with the stated runtime permission. Audio stays in memory. */
@RunWith(AndroidJUnit4::class)
class MicrophoneHardwareTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()

    @Test fun deniedMicrophoneFailsClosed() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        assertEquals(PackageManager.PERMISSION_DENIED, context.checkSelfPermission(Manifest.permission.RECORD_AUDIO))
        val recorder = RecordingPlatform.create(context)
        try {
            assertFalse(recorder.start())
            assertFalse(recorder.recording)
            assertTrue(recorder.stop().isEmpty())
        } finally { recorder.cancel() }
    }

    @Test fun grantedMicrophoneCapturesPcmAndCancelDiscardsIt() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        assertEquals(PackageManager.PERMISSION_GRANTED, context.checkSelfPermission(Manifest.permission.RECORD_AUDIO))
        val recorder = RecordingPlatform.create(context)
        try {
            assertTrue("Real AudioRecord could not start", recorder.start())
            assertFalse("A second start must not create another recorder", recorder.start())
            SystemClock.sleep(1200)
            val elapsed = recorder.elapsedMs
            val level = recorder.level
            val pcm = recorder.stop()
            assertTrue("AudioRecord produced no PCM samples", pcm.size >= 3200)
            assertEquals(0, pcm.size % 2)
            assertTrue(elapsed >= 1000)
            assertFalse(recorder.recording)
            android.util.Log.i("AnyviaHardwareTest", "Local microphone bytes=${pcm.size}, elapsed_ms=$elapsed, level=$level; audio not saved or uploaded")
            pcm.fill(0)
            assertTrue(recorder.start())
            SystemClock.sleep(400)
            recorder.cancel()
            assertFalse(recorder.recording)
            assertTrue("Cancellation must discard captured PCM", recorder.stop().isEmpty())
        } finally { recorder.cancel() }
    }
}
