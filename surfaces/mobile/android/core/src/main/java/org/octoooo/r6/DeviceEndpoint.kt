package org.octoooo.r6
import java.net.URI

class DeviceEndpoint(text: String, allowEmulator: Boolean = false, allowLanHttp: Boolean = false) {
    val base: URI = URI(text)
    init {
        require(base.host != null && base.userInfo == null && base.query == null && base.fragment == null)
        require(base.path.isNullOrEmpty() || base.path == "/")
        require(base.scheme == "https" || allowedHttp(base.host, allowEmulator, allowLanHttp))
    }
    fun url(path: String): String = base.resolve(path).toString()
    val socket: String get() = URI(if (base.scheme == "https") "wss" else "ws", null, base.host, base.port, "/ws", null, null).toString()

    companion object {
        private val emulatorHosts = setOf("127.0.0.1", "localhost", "10.0.2.2")

        fun allowedHttp(host: String?, allowEmulator: Boolean, allowLanHttp: Boolean): Boolean {
            if (host.isNullOrEmpty()) return false
            if (allowEmulator && host in emulatorHosts) return true
            return allowLanHttp && isLanHttpHost(host)
        }

        fun isLanHttpHost(host: String): Boolean {
            if (host == "localhost") return true
            val parts = host.split('.')
            if (parts.size != 4) return false
            val oct = parts.map { it.toIntOrNull() ?: return false }
            if (oct.any { it !in 0..255 }) return false
            val a = oct[0]
            val b = oct[1]
            return a == 10 || a == 127 || (a == 172 && b in 16..31) || (a == 192 && b == 168) || (a == 169 && b == 254)
        }
    }
}
