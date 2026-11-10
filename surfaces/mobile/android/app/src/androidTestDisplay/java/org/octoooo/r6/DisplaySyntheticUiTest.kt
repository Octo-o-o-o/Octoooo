package org.octoooo.r6

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.io.File

/** Run only on a task-owned emulator with native-mock-gateway.ts. */
@RunWith(AndroidJUnit4::class)
class DisplaySyntheticUiTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()

    private fun visible(tag: String) = runCatching { compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }.getOrDefault(false)
    private fun control(path: String, method: String = "GET"): JSONObject {
        val connection = URL("http://10.0.2.2:19342/$path").openConnection() as HttpURLConnection
        connection.requestMethod = method
        connection.connectTimeout = 10000; connection.readTimeout = 10000
        try {
            assertEquals(200, connection.responseCode)
            return JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
        } finally { connection.disconnect() }
    }

    @Test fun pairingPagingReadCloseReconnectAndRevocation() {
        compose.activityRule.scenario.onActivity { it.window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
        compose.waitUntil(15000) { visible("endpoint") }
        compose.onNodeWithTag("endpoint").performClick()
        compose.onNodeWithTag("endpoint-sheet").performTextReplacement("http://10.0.2.2:19341")
        compose.onNodeWithTag("pair-sheet").performClick()
        compose.waitUntil(30000) { visible("pairing-success") }
        compose.onNodeWithTag("pairing-done").performClick()
        compose.waitUntil(30000) { visible("tab-0") }
        compose.onNodeWithTag("tab-0").performClick()
        compose.waitUntil(15000) { visible("usage-value") }
        compose.onNodeWithTag("usage-value").assertTextEquals("42%")
        compose.onNodeWithTag("tab-1").performClick()
        compose.onNodeWithTag("attention-banner").performClick()
        val first = "activity-00000000-0000-4000-8000-000000000001"
        compose.waitUntil(10000) { visible(first) }
        compose.onNodeWithText("下一页").performClick()
        compose.onNodeWithTag(first).assertDoesNotExist()
        compose.onNodeWithTag("activity-00000000-0000-4000-8000-000000000017").assertExists()
        compose.onAllNodesWithText("刷新", useUnmergedTree = true).onFirst().assertIsDisplayed().performClick()
        compose.waitUntil(10000) { visible(first) }
        compose.onNodeWithTag(first).performClick()
        compose.onNodeWithTag("mark-read").assertHasClickAction().performScrollTo().performClick()
        compose.waitUntil(15000) { compose.onAllNodesWithText("已标为已读").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithTag("dismiss").performScrollTo().performClick()
        compose.waitUntil(10000) { !visible("mark-read") }
        val evidence = control("evidence")
        assertEquals(1, evidence.getInt("read"))
        // Display's “关闭” closes the detail; it does not dismiss the server activity.
        assertEquals(0, evidence.getInt("dismissed"))
        assertEquals("running", evidence.getString("source_status"))

        val automation = InstrumentationRegistry.getInstrumentation().uiAutomation
        try {
            automation.executeShellCommand("svc wifi disable").close()
            compose.waitUntil(20000) { !visible("tab-0") }
            compose.onNodeWithText("原生合成事项 1").assertDoesNotExist()
        } finally { automation.executeShellCommand("svc wifi enable").close() }
        compose.waitUntil(30000) { visible("tab-0") }
        compose.onNodeWithTag("tab-0").performClick()
        compose.waitUntil(15000) { visible("usage-value") }
        val reconnected = control("evidence")
        assertEquals(evidence.getInt("paired"), reconnected.getInt("paired"))
        assertTrue(evidence.getInt("pairing_approvals") > 0)
        assertEquals(evidence.getInt("pairing_approvals"), reconnected.getInt("pairing_approvals"))
        control("revoke", "POST")
        compose.waitUntil(20000) { !visible("usage-value") }
        compose.waitUntil(20000) { visible("tab-0") }
        compose.onNodeWithTag("tab-0").performClick()
        compose.waitUntil(20000) { visible("empty-usage") }
        compose.onNodeWithTag("usage-value").assertDoesNotExist()
        compose.onNodeWithTag("tab-1").performClick()
        compose.onNodeWithText("原生合成事项 1").assertDoesNotExist()
        val image = automation.takeScreenshot()
        assertNotNull(image)
        val directory = File(InstrumentationRegistry.getInstrumentation().targetContext.getExternalFilesDir(null), "r6-screens")
        directory.mkdirs()
        File(directory, "display-revoked.png").outputStream().use { image.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
        image.recycle()
    }
}
