package org.octoooo.r6

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class PairingQrTest {
    @Test fun acceptsOnlyAReachableHttpsRoot() {
        assertEquals("https://gateway.example.test:8443/", PairingQr.endpoint("https://gateway.example.test:8443/"))
        for (text in listOf("http://gateway.example.test", "https://localhost:8787", "https://localhost.:8787", "https://127.0.0.1:8787",
            "https://user:secret@gateway.example.test", "https://gateway.example.test/path",
            "https://gateway.example.test/?token=secret", "https://gateway.example.test/#fragment",
            " https://gateway.example.test", "https://gateway.example.test:99999", "not a URL")) {
            assertThrows(text, IllegalArgumentException::class.java) { PairingQr.endpoint(text) }
        }
    }
}
