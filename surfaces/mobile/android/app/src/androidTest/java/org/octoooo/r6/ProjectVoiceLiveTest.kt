package org.octoooo.r6

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** Opt-in real gateway test. The owner approves pairing and grants the trial project separately. */
@RunWith(AndroidJUnit4::class)
class ProjectVoiceLiveTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()
    private fun waitText(text: String, timeout: Long = 30000) {
        compose.waitUntil(timeout) { compose.onAllNodesWithText(text, substring = true).fetchSemanticsNodes().isNotEmpty() }
    }
    private fun shot(name: String) {
        val i = InstrumentationRegistry.getInstrumentation()
        val bitmap = i.uiAutomation.takeScreenshot()
        val directory = File(i.targetContext.getExternalFilesDir(null), "voice-live").apply { mkdirs() }
        File(directory, "$name.png").outputStream().use { bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
        bitmap.recycle()
    }
    private fun send(text: String) {
        compose.onNodeWithTag("project-question").performScrollTo().performTextReplacement(text)
        compose.onNodeWithTag("project-send").performScrollTo().assertIsEnabled().performClick()
    }
    @Test fun projectQueueSteerAndContinue() {
        val args = InstrumentationRegistry.getArguments()
        val endpoint = args.getString("voiceTrialUrl").orEmpty()
        val project = args.getString("voiceTrialProject").orEmpty()
        assumeTrue("Requires explicit isolated trial URL and project", endpoint.isNotBlank() && project.isNotBlank())
        check(InstrumentationRegistry.getInstrumentation().targetContext.packageName.endsWith(".voicetrial"))
        compose.activityRule.scenario.onActivity { it.window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
        compose.onNodeWithTag("endpoint").performClick()
        compose.onNodeWithTag("endpoint-sheet").performTextReplacement(endpoint)
        compose.onNodeWithTag("pair-sheet").performClick()
        waitText("到电脑核对", 15000)
        shot("pairing")
        compose.waitUntil(120000) { compose.onAllNodesWithContentDescription("语音").fetchSemanticsNodes().isNotEmpty() }
        compose.onAllNodesWithContentDescription("语音")[0].performClick()
        compose.onNodeWithTag("voice-target").performClick()
        waitText(project, 30000)
        compose.onNodeWithText(project).performClick()
        send("Do not use tools or change files. Remember code TABLET_CONTEXT_7391. First print TABLET_START, then write a detailed 2500-word explanation of FIFO queues. Wait for follow-up instructions while composing.")
        waitText("原生已接收", 90000)
        send("Add TABLET_STEER_OK at the end of the current response. Keep the remembered code.")
        waitText("已排队", 30000)
        shot("queued")
        compose.onNodeWithText("立即补充当前轮").performScrollTo().performClick()
        compose.onNodeWithText("确认补充").performClick()
        compose.waitUntil(30000) { compose.onAllNodesWithText("原生已接收", substring = true).fetchSemanticsNodes().size == 2 }
        shot("steered")
        send("Reply with only the remembered code and TABLET_FIFO_OK. Do not use tools.")
        waitText("已排队", 30000)
        compose.waitUntil(240000) { compose.onAllNodesWithText("原生轮次已结束").fetchSemanticsNodes().size == 3 }
        compose.onAllNodesWithText("TABLET_FIFO_OK", substring = true).fetchSemanticsNodes().let { check(it.size >= 2) }
        shot("completed")
    }
}
