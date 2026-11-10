package org.octoooo.r6

import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.lifecycle.Lifecycle
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Real device lifecycle and transport failures, against an owned synthetic Gateway. */
@RunWith(AndroidJUnit4::class)
class SurfaceLifecycleTest {
    private val compose = createAndroidComposeRule<MainActivity>()
    @get:Rule val isolatedActivity: org.junit.rules.TestRule = org.junit.rules.RuleChain.outerRule(
        object : org.junit.rules.ExternalResource() {
            override fun before() {
                CredentialVault(InstrumentationRegistry.getInstrumentation().targetContext).clear()
            }
        },
    ).around(compose)

    private val gatewayUrl: String
        get() = InstrumentationRegistry.getArguments().getString("nativeGatewayUrl") ?: "http://10.0.2.2:19341"
    private val controlUrl: String
        get() = InstrumentationRegistry.getArguments().getString("nativeControlUrl") ?: "http://10.0.2.2:19342"
    private lateinit var client: SurfaceClient

    private fun pair() {
        compose.activityRule.scenario.onActivity { activity ->
            val field = MainActivity::class.java.getDeclaredField("client").apply { isAccessible = true }
            client = field.get(activity) as SurfaceClient
            client.connect(gatewayUrl)
        }
        ready()
    }

    private fun ready() {
        compose.waitUntil(30000) {
            client.state.value.connected && client.state.value.linkPhase == SurfaceLinkPhase.READY &&
                client.state.value.items.any { it.kind == "usage" }
        }
    }

    private fun control(path: String, method: String = "GET"): JSONObject {
        val request = URL("${controlUrl.trimEnd('/')}/$path").openConnection() as HttpURLConnection
        request.requestMethod = method
        request.connectTimeout = 10000
        request.readTimeout = 10000
        return try {
            assertEquals(200, request.responseCode)
            JSONObject(request.inputStream.bufferedReader().use { it.readText() })
        } finally { request.disconnect() }
    }

    @Test fun backgroundAndRecreationRestoreExistingPairing() {
        pair()
        val vault = CredentialVault(InstrumentationRegistry.getInstrumentation().targetContext)
        val binding = vault.load()
        assertNotNull(binding)
        val approvals = control("evidence").getInt("pairing_approvals")
        compose.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
        assertFalse(client.state.value.connected)
        assertTrue("Backgrounding must retain the existing encrypted binding", binding == vault.load())
        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        ready()
        compose.activityRule.scenario.recreate()
        ready()
        assertTrue("Activity recreation must retain the existing binding", binding == vault.load())
        assertEquals(approvals, control("evidence").getInt("pairing_approvals"))
    }

    @Test fun networkLossClearsContentAndReconnectsWithoutNewPairing() {
        pair()
        val vault = CredentialVault(InstrumentationRegistry.getInstrumentation().targetContext)
        val binding = vault.load()
        val approvals = control("evidence").getInt("pairing_approvals")
        try {
            control("offline", "POST")
            compose.waitUntil(15000) { !client.state.value.connected }
            assertTrue("Disconnected content must be cleared", client.state.value.items.isEmpty())
            assertTrue(client.state.value.scopes.isEmpty())
            assertEquals(SurfaceLinkPhase.RECONNECTING, client.state.value.linkPhase)
            assertTrue("Transient transport loss must retain the binding", binding == vault.load())
        } finally { control("online", "POST") }
        ready()
        assertTrue("Reconnect must use the original binding", binding == vault.load())
        assertEquals(approvals, control("evidence").getInt("pairing_approvals"))
    }
}
