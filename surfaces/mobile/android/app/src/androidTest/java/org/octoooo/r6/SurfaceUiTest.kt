package org.octoooo.r6
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.io.File
import kotlinx.coroutines.*
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
@RunWith(AndroidJUnit4::class)
class SurfaceUiTest {
    private val gatewayUrl: String
        get() = InstrumentationRegistry.getArguments().getString("nativeGatewayUrl") ?: "http://10.0.2.2:19341"
    private val controlUrl: String
        get() = InstrumentationRegistry.getArguments().getString("nativeControlUrl") ?: "http://10.0.2.2:19342"
    val compose=createAndroidComposeRule<MainActivity>()
    @get:Rule val isolatedActivity: org.junit.rules.TestRule = org.junit.rules.RuleChain.outerRule(object : org.junit.rules.ExternalResource() {
        override fun before() { CredentialVault(InstrumentationRegistry.getInstrumentation().targetContext).clear() }
    }).around(compose)
    @Before fun stableOwnedDisplay(){
        val automation=InstrumentationRegistry.getInstrumentation().uiAutomation
        automation.setRotation(android.app.UiAutomation.ROTATION_FREEZE_0)
        compose.activityRule.scenario.onActivity{it.window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)}
        compose.waitUntil(10000){runCatching{compose.onAllNodesWithTag("settings").fetchSemanticsNodes().isNotEmpty()}.getOrDefault(false)}
    }
    private fun hideKeyboard() {
        // Complete editing through the field's public IME action. Its focus
        // manager belongs to the sheet window, unlike the Activity decor view.
        compose.onNodeWithTag("endpoint").performImeAction()
        compose.onNodeWithTag("endpoint").assertIsNotFocused()
    }
    private fun tapPairAfterLayoutSettles() {
        // IME/inset changes can clip the button after scrolling. Wait for a
        // nonempty stable target, then send real touchscreen events to the
        // pairing page. Keep screenshots and server assertions.
        val pair = compose.onNodeWithTag("pair")
        pair.performScrollTo().assertIsEnabled()
        val automation = InstrumentationRegistry.getInstrumentation().uiAutomation
        var previous: androidx.compose.ui.geometry.Rect? = null
        var stableSince = android.os.SystemClock.uptimeMillis()
        compose.waitUntil(10000) {
            val bounds = pair.fetchSemanticsNode().boundsInWindow
            val now = android.os.SystemClock.uptimeMillis()
            if (bounds.width <= 0f || bounds.height <= 0f) {
                pair.performScrollTo()
                previous = null
                stableSince = now
                return@waitUntil false
            }
            if (bounds != previous) {
                previous = bounds
                stableSince = now
            }
            now - stableSince >= 300
        }
        pair.assertIsDisplayed().assertIsEnabled()
        val bounds = pair.fetchSemanticsNode().boundsInWindow
        android.util.Log.i("AnyviaUiTest", "Pair system tap bounds=$bounds")
        screenshot("pair-target-${android.os.SystemClock.uptimeMillis()}.png")
        val now = android.os.SystemClock.uptimeMillis()
        for (action in listOf(android.view.MotionEvent.ACTION_DOWN, android.view.MotionEvent.ACTION_UP)) {
            val event = android.view.MotionEvent.obtain(now, android.os.SystemClock.uptimeMillis(), action,
                bounds.center.x, bounds.center.y, 0)
            event.source = android.view.InputDevice.SOURCE_TOUCHSCREEN
            try { assertTrue(automation.injectInputEvent(event, true)) } finally { event.recycle() }
        }
    }
    private fun returnFromSettings() {
        try {
            compose.waitUntil(10000) { runCatching { compose.onAllNodesWithText("刷新并返回").fetchSemanticsNodes().isNotEmpty() }.getOrDefault(false) }
        } catch (failure: Throwable) {
            screenshot("settings-failure.png")
            throw AssertionError(runCatching { compose.onRoot(useUnmergedTree = true).printToString() }.getOrDefault("No compose root"), failure)
        }
        compose.onNodeWithText("刷新并返回").performScrollTo().performClick()
    }
    private fun waitForPairing(approvalsBefore: Int) {
        try {
            compose.waitUntil(30000) { control("evidence").getInt("pairing_approvals") > approvalsBefore }
        } catch (failure: Throwable) {
            screenshot("pairing-failure.png")
            throw AssertionError(runCatching { compose.onRoot(useUnmergedTree = true).printToString() }.getOrDefault("No compose root"), failure)
        }
    }
    private fun scenario(name:String){compose.onNodeWithTag("settings").performClick();compose.onNodeWithTag("mock-$name").performScrollTo().performClick()}
    @Test fun firstConnectionAndSettingsOpenTheSamePairingPage(){
        compose.onNodeWithTag("state-primary-action").performClick()
        compose.onNodeWithTag("pairing-page").assertIsDisplayed()
        compose.onNodeWithTag("scan-pairing").assertIsDisplayed()
        compose.onNodeWithTag("settings-pairing").assertDoesNotExist()
        compose.onNodeWithTag("pairing-back").performClick()
        compose.onNodeWithTag("settings").performClick()
        compose.onNodeWithTag("settings-pairing").performScrollTo().performClick()
        compose.onNodeWithTag("pairing-page").assertIsDisplayed()
        compose.onNodeWithTag("pairing-back").performClick()
        compose.onNodeWithTag("settings-pairing").assertExists()
    }
    @Test fun pendingPairingCanBeCancelledAndClosedWithoutAuthorizing() {
        control("pairing-pause", "POST")
        try {
            val approvalsBefore=control("evidence").getInt("pairing_approvals")
            compose.onNodeWithTag("state-primary-action").performClick()
            compose.onNodeWithTag("endpoint").performTextInput(gatewayUrl)
            hideKeyboard();tapPairAfterLayoutSettles()
            compose.waitUntil(15000){compose.onAllNodesWithTag("pairing-code").fetchSemanticsNodes().isNotEmpty()}
            compose.onNodeWithTag("pairing-waiting").assertIsDisplayed()
            compose.onNodeWithTag("pairing-cancel").performClick()
            compose.onNodeWithTag("pairing-page").assertIsDisplayed()
            assertNull(CredentialVault(InstrumentationRegistry.getInstrumentation().targetContext).load())
            tapPairAfterLayoutSettles()
            compose.waitUntil(15000){compose.onAllNodesWithTag("pairing-code").fetchSemanticsNodes().isNotEmpty()}
            compose.onNodeWithTag("pairing-close").performClick()
            compose.onNodeWithTag("pairing-waiting").assertDoesNotExist()
            assertNull(CredentialVault(InstrumentationRegistry.getInstrumentation().targetContext).load())
            compose.waitUntil(10000){control("evidence").getInt("pending_pairings")==0}
            assertEquals(approvalsBefore,control("evidence").getInt("pairing_approvals"))
        } finally { control("pairing-resume", "POST") }
    }
    @Test fun mockAttentionExplicitReadAndReturn(){
        scenario("attention")
        compose.onNodeWithTag("usage-value").assertTextEquals("已用 42%")
        compose.onNodeWithTag("attention-banner").performClick()
        compose.onNodeWithTag("activity-00000000-0000-4000-8000-000000000001").performClick()
        compose.waitUntil(10000){runCatching{compose.onAllNodesWithTag("mark-read").fetchSemanticsNodes().isNotEmpty()}.getOrDefault(false)}
        compose.onNodeWithTag("mark-read").assertIsEnabled().performClick()
        compose.onNodeWithTag("mark-read").assertIsNotEnabled()
        compose.onNodeWithTag("tab-0").performClick();compose.onNodeWithTag("usage-value").assertTextEquals("已用 42%")
        screenshot("usage-after-read.png")
    }
    @Test fun rotationPreservesSelectedItemWithoutRead(){
        scenario("attention");compose.onNodeWithTag("attention-banner").performClick()
        compose.onNodeWithTag("activity-00000000-0000-4000-8000-000000000001").performClick()
        compose.waitUntil(10000){runCatching{compose.onAllNodesWithTag("mark-read").fetchSemanticsNodes().isNotEmpty()}.getOrDefault(false)}
        compose.onNodeWithTag("mark-read").assertIsEnabled()
        val automation=InstrumentationRegistry.getInstrumentation().uiAutomation
        val initial=compose.activity.resources.configuration.orientation
        try {
            automation.setRotation(android.app.UiAutomation.ROTATION_FREEZE_90)
            compose.waitUntil(10000){compose.activity.resources.configuration.orientation!=initial}
            compose.waitUntil(10000){runCatching{compose.onAllNodesWithTag("mark-read").fetchSemanticsNodes().isNotEmpty()}.getOrDefault(false)}
        compose.onNodeWithTag("mark-read").assertIsEnabled()
            automation.setRotation(android.app.UiAutomation.ROTATION_FREEZE_0)
            compose.waitUntil(10000){compose.activity.resources.configuration.orientation==initial}
            compose.waitUntil(10000){runCatching{compose.onAllNodesWithTag("mark-read").fetchSemanticsNodes().isNotEmpty()}.getOrDefault(false)}
        compose.onNodeWithTag("mark-read").assertIsEnabled();screenshot("rotation-selected.png")
        } finally {
            automation.setRotation(android.app.UiAutomation.ROTATION_FREEZE_0)
            compose.waitUntil(10000){compose.activity.resources.configuration.orientation==initial}
            compose.waitUntil(10000){runCatching{compose.onAllNodesWithTag("mark-read").fetchSemanticsNodes().isNotEmpty()}.getOrDefault(false)}
        }

    }
    @Test fun unknownStaleAndBoox(){
        scenario("unknown");compose.onNodeWithTag("usage-value").assertTextEquals("未知")
        scenario("stale");compose.onNodeWithText("旧采样 · 非实时").assertExists()
        screenshot("stale.png")
        compose.onNodeWithTag("settings").performClick();compose.onNodeWithTag("eink").performScrollTo().performClick()
        returnFromSettings()
        compose.onNodeWithText("页面时间 · 手动刷新").assertExists();screenshot("boox.png")
    }
    @Test fun consumptionNavigationAndRevocation(){
        compose.onNodeWithTag("settings").performClick()
        compose.onNodeWithTag("settings-pairing").performScrollTo().performClick()
        compose.onNodeWithTag("endpoint").performTextInput(gatewayUrl)
        hideKeyboard()
        compose.onNodeWithTag("pair").performScrollTo().assertIsDisplayed()
        val approvalsBefore = control("evidence").getInt("pairing_approvals")
        assertNull(CredentialVault(InstrumentationRegistry.getInstrumentation().targetContext).load())
        tapPairAfterLayoutSettles()
        waitForPairing(approvalsBefore)
        compose.waitUntil(10000) { CredentialVault(InstrumentationRegistry.getInstrumentation().targetContext).load() != null }
        compose.waitUntil(30000){compose.onAllNodesWithTag("pairing-success").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithText("配对成功").assertIsDisplayed()
        compose.onNodeWithTag("pairing-done").performClick()
        compose.onNodeWithTag("tab-3").performClick()
        compose.waitUntil(15000){compose.onAllNodesWithText("$0.24").fetchSemanticsNodes().isNotEmpty()}
        screenshot("consumption-native.png")
        compose.onNodeWithTag("consumption-source-codex").performClick()
        compose.onNodeWithTag("consumption-today-money").assertTextEquals("$0.12")
        compose.onNodeWithTag("consumption-source-all").performClick()
        compose.onNodeWithTag("consumption-today-money").assertTextEquals("$0.24")
        compose.onNodeWithTag("tab-0").performClick()
        compose.onAllNodesWithText("$0.24").assertCountEquals(0)
        compose.onNodeWithTag("tab-3").performClick()
        compose.waitUntil(15000){compose.onAllNodesWithText("$0.24").fetchSemanticsNodes().isNotEmpty()}
        control("revoke","POST")
        compose.waitUntil(20000){compose.onAllNodesWithText("$0.24").fetchSemanticsNodes().isEmpty()}
    }
    @Test fun syntheticCorePairingPaginationReadAndGrantRemoval(){
        compose.onNodeWithTag("settings").performClick()
        compose.onNodeWithTag("settings-pairing").performScrollTo().performClick()
        compose.onNodeWithTag("endpoint").performTextInput(gatewayUrl)
        hideKeyboard()
        compose.onNodeWithTag("pair").performScrollTo().assertIsDisplayed()
        val approvalsBefore = control("evidence").getInt("pairing_approvals")
        assertNull(CredentialVault(InstrumentationRegistry.getInstrumentation().targetContext).load())
        tapPairAfterLayoutSettles()
        waitForPairing(approvalsBefore)
        compose.waitUntil(10000) { CredentialVault(InstrumentationRegistry.getInstrumentation().targetContext).load() != null }
        compose.waitUntil(30000){compose.onAllNodesWithTag("pairing-success").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("pairing-done").performClick()
        compose.waitUntil(15000){compose.onAllNodesWithTag("usage-value").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("usage-value").assertTextEquals("已用 42%")
        compose.onNodeWithTag("attention-banner").performClick()
        compose.onNodeWithText("51 项授权事项").assertExists()
        compose.onNodeWithTag("activity-00000000-0000-4000-8000-000000000001").performClick()
        compose.waitUntil(10000){runCatching{compose.onAllNodesWithTag("mark-read").fetchSemanticsNodes().isNotEmpty()}.getOrDefault(false)}
        compose.onNodeWithTag("mark-read").assertIsEnabled().performClick()
        compose.waitUntil(15000){compose.onAllNodesWithText("已读").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithTag("dismiss").performScrollTo().assertIsEnabled().performClick()
        compose.waitUntil(15000){compose.onAllNodesWithText("已忽略").fetchSemanticsNodes().isNotEmpty()}
        val evidence=control("evidence")
        assertEquals(1,evidence.getInt("dismissed"))
        assertEquals(1,evidence.getInt("read"));assertEquals("running",evidence.getString("source_status"))
        control("revoke","POST")
        compose.waitUntil(20000){compose.onAllNodesWithTag("mark-read").fetchSemanticsNodes().isEmpty()}
        compose.onNodeWithText("原生合成事项 1").assertDoesNotExist()
        compose.onNodeWithTag("tab-0").performClick()
        // Query-grant removal preserves the device pairing; wait for re-verification,
        // then require an empty authorized snapshot rather than a revoked-device UI.
        compose.waitUntil(15000){compose.onAllNodesWithText("还没有用量采样").fetchSemanticsNodes().isNotEmpty()}
        compose.onNodeWithText("还没有用量采样").assertExists()
        compose.onNodeWithTag("usage-value").assertDoesNotExist()
        screenshot("revoked.png")
    }
    @Test fun clearPairingDoesNotWaitForPendingPushWork() = runBlocking {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val client=withContext(Dispatchers.Main){SurfaceClient(context).also{it.mock("attention")}}
        val field=SurfaceClient::class.java.getDeclaredField("credentials").apply{isAccessible=true}
        val old=DeviceCredentials("invalid-local-fixture", "old-device", "SYNTHETIC")
        val newer=DeviceCredentials("invalid-local-fixture", "new-device", "SYNTHETIC_NEW")
        field.set(client,old);CredentialVault(context).save(old)
        val locked=CountDownLatch(1);val release=CountDownLatch(1)
        val blocker=Thread{synchronized(PushRegistration){locked.countDown();release.await(10,TimeUnit.SECONDS)}}
        blocker.start();assertTrue(locked.await(5,TimeUnit.SECONDS))
        val clearing=CoroutineScope(Dispatchers.Main).async{client.disablePush(clearPairing=true)}
        try {
            withContext(Dispatchers.Main){yield();delay(100)
                assertTrue(client.state.value.items.isEmpty());assertNull(field.get(client));assertNull(CredentialVault(context).load())
                assertFalse(clearing.isCompleted)
                field.set(client,newer);client.mock("attention")
            }
            release.countDown();clearing.await()
            withContext(Dispatchers.Main){assertEquals(newer,field.get(client));assertFalse(client.state.value.items.isEmpty())}
        } finally {release.countDown();blocker.join(5000);clearing.await();withContext(Dispatchers.Main){client.close()}}
    }
    private fun control(path:String,method:String="GET"):JSONObject{
        val connection=URL("${controlUrl.trimEnd('/')}/$path").openConnection() as HttpURLConnection
        connection.requestMethod=method;connection.connectTimeout=10000;connection.readTimeout=10000
        try{assertEquals(200,connection.responseCode);return JSONObject(connection.inputStream.bufferedReader().use{it.readText()})}finally{connection.disconnect()}
    }
    private fun screenshot(name:String){
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        val image=instrumentation.uiAutomation.takeScreenshot();assertNotNull(image)
        val directory=File(instrumentation.targetContext.getExternalFilesDir(null),"r6-screens");directory.mkdirs()
        File(directory,name).outputStream().use{image.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)};image.recycle()
    }
}
