package org.octoooo.r6

import java.io.ByteArrayInputStream
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class BoundedInputTest {
    @Test fun detectsOversizeWithoutReadingTheWholeStream() {
        val bytes = ByteArray(100) { it.toByte() }
        val input = ByteArrayInputStream(bytes)
        assertArrayEquals(bytes.copyOf(11), readBounded(input, 10))
        assertEquals(89, input.available())
        assertArrayEquals(bytes.copyOf(10), readBounded(ByteArrayInputStream(bytes.copyOf(10)), 10))
        assertEquals(0, readBounded(ByteArrayInputStream(byteArrayOf()), 10).size)
    }
}
