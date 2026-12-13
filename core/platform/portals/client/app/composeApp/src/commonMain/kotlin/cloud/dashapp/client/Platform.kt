package cloud.dashapp.client

import io.ktor.client.engine.HttpClientEngine

/** What the app needs from the device. */
interface Platform {
    val store: SecureStore
    val engine: HttpClientEngine

    /** Opens [url] in the system browser (sign-in, payment links). */
    fun openUrl(url: String)

    /** The device asks for less motion (animations off): the logo stands still. */
    val reducedMotion: Boolean get() = false
}

/** Cryptographically secure random bytes (SecureRandom on Android and the JVM, SecRandomCopyBytes on iOS). */
expect fun secureRandomBytes(size: Int): ByteArray
