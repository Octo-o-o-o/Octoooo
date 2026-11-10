package org.octoooo.r6

import java.net.URI

/** A QR code is only an address, never a credential or an approval. */
object PairingQr {
    fun endpoint(contents: String): String {
        require(contents.length in 1..2048 && contents == contents.trim())
        val uri = try { URI(contents) } catch (_: Exception) { throw IllegalArgumentException("Invalid endpoint") }
        val host = uri.host?.lowercase()?.removeSuffix(".") ?: throw IllegalArgumentException("Missing host")
        require(uri.scheme == "https" && uri.userInfo == null && uri.query == null && uri.fragment == null)
        require(uri.path.isNullOrEmpty() || uri.path == "/")
        require(uri.port == -1 || uri.port in 1..65535)
        require(host != "localhost" && host != "::1" && host != "[::1]" && host != "0.0.0.0" && !host.startsWith("127."))
        return uri.toString()
    }
}
