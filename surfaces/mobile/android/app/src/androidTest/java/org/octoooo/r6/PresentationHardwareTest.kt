package org.octoooo.r6

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assume.assumeTrue
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith

/** Explicit device-test routing only; credentials remain in the encrypted vault. */
@RunWith(AndroidJUnit4::class)
class PresentationHardwareTest {
    @Test fun routePairedDeviceToValidationGateway() {
        val endpoint = InstrumentationRegistry.getArguments().getString("presentationEndpoint")
        assumeTrue(endpoint != null)
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val vault = CredentialVault(context)
        val current = vault.load()
        assertNotNull("Pair this device before the hardware test", current)
        val prefs = context.getSharedPreferences("presentation_hardware_test", 0)
        if (!prefs.contains("original_endpoint")) prefs.edit().putString("original_endpoint", current!!.endpoint).commit()
        val target = if (endpoint == "restore") prefs.getString("original_endpoint", null)!! else endpoint!!
        DeviceEndpoint(target, allowLanHttp = true)
        vault.save(DeviceCredentials(target, current!!.deviceId, current.token))
        if (endpoint == "restore") prefs.edit().clear().commit()
        println("PRESENTATION_DEVICE_ID=" + current.deviceId)
    }
}
