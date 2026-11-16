package org.octoooo.r6
import org.junit.Assert.*
import org.junit.Test

class DeviceEndpointTest {
    @Test fun httpsAlwaysAllowed() {
        DeviceEndpoint("https://example.invalid")
        DeviceEndpoint("https://192.168.31.132:18787")
    }

    @Test fun companionRejectsLanHttp() {
        assertFails("http://192.168.31.132:18787")
        assertFails("http://10.0.0.5/")
        assertFails("http://example.invalid")
    }

    @Test fun emulatorHttpOnlyWhenFlagged() {
        assertFails("http://10.0.2.2:19341")
        DeviceEndpoint("http://10.0.2.2:19341", allowEmulator = true)
        DeviceEndpoint("http://127.0.0.1:18787", allowEmulator = true)
        assertFails("http://192.168.31.132:18787", allowEmulator = true)
    }

    @Test fun displayAllowsPrivateHttpAndRejectsPublic() {
        DeviceEndpoint("http://192.168.31.132:18787", allowLanHttp = true)
        DeviceEndpoint("http://10.0.0.5:80", allowLanHttp = true)
        DeviceEndpoint("http://172.16.1.2:9", allowLanHttp = true)
        DeviceEndpoint("http://127.0.0.1:18787", allowLanHttp = true)
        assertFails("http://example.invalid", allowLanHttp = true)
        assertFails("http://8.8.8.8", allowLanHttp = true)
        assertFails("http://1.1.1.1:443", allowLanHttp = true)
    }

    @Test fun rejectsUserinfoQueryFragment() {
        assertFails("https://user:pass@192.168.31.132")
        assertFails("https://192.168.31.132/?x=1")
        assertFails("https://192.168.31.132/#desk")
    }

    @Test fun displayIdentityIsNotCompanion() {
        val display = SurfaceIdentity.display()
        val phone = SurfaceIdentity.companion("mobile")
        val tablet = SurfaceIdentity.companion("tablet")
        assertEquals("ambient", display.formFactor)
        assertEquals("fixed", display.mobility)
        assertEquals("weak", display.authClass)
        assertEquals("display", display.devicePrefix)
        assertEquals("Anyvia 智慧屏", display.label)
        assertTrue(display.allowLanHttp)
        assertFalse(display.enablePush)
        assertFalse(display.demoOnStart)
        assertEquals("mobile", phone.formFactor)
        assertEquals("tablet", tablet.formFactor)
        assertEquals("mobile", phone.mobility)
        assertEquals("android", phone.devicePrefix)
        assertFalse(phone.allowLanHttp)
        assertFalse(phone.demoOnStart)
        assertFalse(tablet.demoOnStart)
        assertFalse(SurfaceIdentity.wear().demoOnStart)
        assertNotEquals(display.formFactor, phone.formFactor)
        assertNotEquals(display.formFactor, tablet.formFactor)
        assertNotEquals(display.devicePrefix, phone.devicePrefix)
    }

    @Test fun formatGatewayEndpointDisplaysCompactHostAndNonDefaultPort() {
        assertEquals("127.0.0.1:18788", formatGatewayEndpoint("http://127.0.0.1:18788/"))
        assertEquals("127.0.0.1:18788", formatGatewayEndpoint("http://127.0.0.1:18788"))
        assertEquals("example.invalid", formatGatewayEndpoint("https://example.invalid/"))
        assertEquals("example.invalid", formatGatewayEndpoint("https://example.invalid:443"))
        assertEquals("192.168.31.132:9443", formatGatewayEndpoint("https://192.168.31.132:9443/"))
        assertEquals("", formatGatewayEndpoint(""))
    }

    private fun assertFails(text: String, allowEmulator: Boolean = false, allowLanHttp: Boolean = false) {
        try {
            DeviceEndpoint(text, allowEmulator, allowLanHttp)
            fail("expected reject $text")
        } catch (_: IllegalArgumentException) {
        }
    }
}
