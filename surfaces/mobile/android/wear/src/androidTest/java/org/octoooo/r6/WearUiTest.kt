package org.octoooo.r6
import android.content.Intent
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Rule
import org.junit.Test
import org.junit.Assert.*
import org.json.JSONObject
import java.net.URL
import java.net.HttpURLConnection
import java.io.File
class WearUiTest {
    @get:Rule val compose=createEmptyComposeRule()
    @Test fun independentReadOnlyPairingPagingAndRevoke() {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val intent=Intent(context,WearActivity::class.java).putExtra("r6_endpoint","http://10.0.2.2:19341")
        ActivityScenario.launch<WearActivity>(intent).use { scenario ->
            scenario.onActivity { activity ->
                activity.window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                val manager=activity.getSystemService(android.app.ActivityManager::class.java)
                manager.appTasks.firstOrNull { it.taskInfo?.taskId==activity.taskId }?.moveToFront()
            }
            compose.waitUntil(30000){runCatching{compose.onAllNodesWithTag("usage-value").fetchSemanticsNodes().isNotEmpty()}.getOrDefault(false)}
            compose.onNodeWithTag("usage-value").assertTextEquals("已用 42%")
            scenario.moveToState(androidx.lifecycle.Lifecycle.State.CREATED)
            scenario.moveToState(androidx.lifecycle.Lifecycle.State.RESUMED)
            compose.waitUntil(30000){runCatching{compose.onAllNodesWithTag("usage-value").fetchSemanticsNodes().isNotEmpty()}.getOrDefault(false)}
            compose.onNodeWithTag("usage-value").assertTextEquals("已用 42%")
            scenario.onActivity{it.intent.putExtra("r6_restore",true)}
            scenario.recreate()
            compose.waitUntil(30000){runCatching{compose.onAllNodesWithTag("usage-value").fetchSemanticsNodes().isNotEmpty()}.getOrDefault(false)}
            compose.onNodeWithTag("usage-value").assertTextEquals("已用 42%")
            screenshot("watch-usage.png")
            compose.onNodeWithTag("watch-pager").performTouchInput{swipeLeft()}
            compose.onNodeWithTag("watch-readonly").assertExists()
            compose.onNodeWithText("标为已读").assertDoesNotExist()
            compose.onNodeWithText("原生合成事项 1").assertDoesNotExist()
            compose.onNodeWithText("51 项待查看\n请在手机查看").assertExists()
            val evidence=control("evidence");assertEquals(0,evidence.getInt("read"));assertEquals("running",evidence.getString("source_status"))
            screenshot("watch-readonly.png")
            control("revoke","POST")
            compose.waitUntil(20000){compose.onAllNodesWithText("暂无事项").fetchSemanticsNodes().isNotEmpty()}
            screenshot("watch-revoked.png")
        }
    }
    private fun control(path:String,method:String="GET"):JSONObject {
        val c=URL("http://10.0.2.2:19342/$path").openConnection() as HttpURLConnection
        c.requestMethod=method;c.connectTimeout=10000;c.readTimeout=10000
        try{assertEquals(200,c.responseCode);return JSONObject(c.inputStream.bufferedReader().use{it.readText()})}finally{c.disconnect()}
    }
    private fun screenshot(name:String){
        val i=InstrumentationRegistry.getInstrumentation();compose.waitUntil(15000){i.uiAutomation.rootInActiveWindow?.packageName?.toString()=="org.octoooo.r6.wear"};assertEquals("org.octoooo.r6.wear",i.uiAutomation.rootInActiveWindow?.packageName?.toString());val image=i.uiAutomation.takeScreenshot();assertNotNull(image)
        val dir=File(i.targetContext.getExternalFilesDir(null),"r6-screens");dir.mkdirs()
        File(dir,name).outputStream().use{image.compress(android.graphics.Bitmap.CompressFormat.PNG,100,it)};image.recycle()
    }
}
