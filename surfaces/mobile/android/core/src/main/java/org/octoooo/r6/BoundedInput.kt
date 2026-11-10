package org.octoooo.r6

import java.io.ByteArrayOutputStream
import java.io.InputStream

/** Read one byte past the limit so callers can reject oversized unknown-length bodies. */
internal fun readBounded(input: InputStream, maximum: Int): ByteArray {
    require(maximum in 0 until Int.MAX_VALUE)
    val output = ByteArrayOutputStream(minOf(maximum + 1, 8192))
    val buffer = ByteArray(8192)
    var remaining = maximum + 1
    while (remaining > 0) {
        val count = input.read(buffer, 0, minOf(buffer.size, remaining))
        if (count < 0) break
        if (count == 0) {
            val value = input.read()
            if (value < 0) break
            output.write(value); remaining--
        } else {
            output.write(buffer, 0, count); remaining -= count
        }
    }
    return output.toByteArray()
}
