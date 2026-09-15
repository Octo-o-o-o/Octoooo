package org.octoooo.r6
import java.net.URI
class DeviceEndpoint(text: String, allowEmulator: Boolean = false) {
    val base: URI = URI(text)
    init {
        require(base.host != null && base.userInfo == null && base.query == null && base.fragment == null)
        require(base.path.isNullOrEmpty() || base.path == "/")
        require(base.scheme == "https" || (allowEmulator && base.scheme == "http" && base.host in listOf("127.0.0.1", "localhost", "10.0.2.2")))
    }
    fun url(path: String): String = base.resolve(path).toString()
    val socket: String get() = URI(if (base.scheme == "https") "wss" else "ws", null, base.host, base.port, "/ws", null, null).toString()
}
