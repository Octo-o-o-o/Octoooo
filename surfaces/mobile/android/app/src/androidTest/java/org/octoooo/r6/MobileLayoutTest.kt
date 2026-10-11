package org.octoooo.r6

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Rule
import org.junit.Test
import org.junit.Assert.*
import org.junit.runner.RunWith
import java.io.File

@RunWith(AndroidJUnit4::class)
class MobileLayoutTest {
    @get:Rule val compose = createAndroidComposeRule<MainActivity>()
    private fun fixture(name: String) {
        compose.activityRule.scenario.onActivity { activity ->
            val field = MainActivity::class.java.getDeclaredField("client").apply { isAccessible = true }
            (field.get(activity) as SurfaceClient).mock(name)
        }
        compose.waitForIdle()
    }
    private fun shot(name: String) {
        compose.waitForIdle()
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        instrumentation.waitForIdleSync()
        android.os.SystemClock.sleep(350)
        val image=instrumentation.uiAutomation.takeScreenshot();assertNotNull(image)
        val directory=File(instrumentation.targetContext.getExternalFilesDir(null),"r6-screens");directory.mkdirs()
        File(directory,"layout-$name.png").outputStream().use { image.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it) };image.recycle()
    }
    @Test fun pagesAndConnectionStates() {
        for(state in listOf("unpaired","verifying","pairing","offline","revoked","empty","no-permission","attention","long-content")) {
            fixture(state)
            for(tab in listOf(0,1,3,6)) {
                compose.onNodeWithTag("tab-$tab").performClick()
                compose.onNodeWithTag("voice-fab").assertIsDisplayed().assertHeightIsAtLeast(androidx.compose.ui.unit.Dp(48f))
                if(tab==0 && state=="verifying") {
                    compose.onNodeWithText("正在验证设备授权").assertExists()
                    compose.onAllNodesWithText("还没有用量采样").assertCountEquals(0)
                }
                shot("$state-$tab")
            }
        }
        compose.onNodeWithTag("voice-fab").performClick()
        shot("voice")
    }
    @Test fun landscapeAndSettings() {
        fixture("long-content")
        val automation=InstrumentationRegistry.getInstrumentation().uiAutomation
        try {
            automation.setRotation(android.app.UiAutomation.ROTATION_FREEZE_90)
            compose.waitUntil(10000) { compose.activity.resources.configuration.orientation == android.content.res.Configuration.ORIENTATION_LANDSCAPE }
            for(tab in listOf(0,1,3,6)) { compose.onNodeWithTag("tab-$tab").performClick();shot("landscape-$tab") }
            compose.onNodeWithTag("settings").performClick();shot("settings")
        } finally { automation.setRotation(android.app.UiAutomation.ROTATION_FREEZE_0) }
    }
    @Test fun websiteThemesPersist() {
        fixture("attention")
        for (skin in listOf(DisplaySkin.Dark, DisplaySkin.Light)) {
            compose.onNodeWithTag("settings").performClick()
            compose.onNodeWithTag("skin-${skin.id}").performScrollTo().performClick()
            compose.waitForIdle()
            assertEquals(skin, DisplaySkinStore.load(compose.activity))
            shot("theme-${skin.id}-settings")
            compose.onNodeWithText("刷新并返回").performScrollTo().performClick()
            for (tab in listOf(0,1,3,6)) {
                compose.onNodeWithTag("tab-$tab").performClick();shot("theme-${skin.id}-$tab")
            }
            compose.activityRule.scenario.recreate()
            compose.waitForIdle()
            assertEquals(skin, DisplaySkinStore.load(compose.activity))
        }
    }

}
