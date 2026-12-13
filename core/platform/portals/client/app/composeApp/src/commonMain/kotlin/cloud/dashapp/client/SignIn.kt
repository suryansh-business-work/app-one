package cloud.dashapp.client

import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow

/** Where the app talks to: the client portal, which serves the API and the sign-in handoff. */
object Config {
    const val BASE_URL = "https://client.dashapp.cloud"

    /** The super-admin, which owns accounts and passwords: email and password sign-in trades them for a token here. */
    const val AUTH_URL = "https://app.dashapp.cloud"

    /** The URL scheme the app registers (AndroidManifest.xml, Info.plist) for the sign-in callback. */
    const val SCHEME = "dashappclient"
}

/** Small values kept by the platform: Android Keystore-encrypted preferences, the iOS Keychain. */
interface SecureStore {
    operator fun get(key: String): String?

    operator fun set(
        key: String,
        value: String?,
    )

    companion object {
        const val TOKEN = "token"
        const val PENDING_STATE = "signin.state"
        const val THEME = "theme"
        const val ORG = "org"
    }
}

/** A store in memory, for tests and previews. */
class MemoryStore(
    initial: Map<String, String> = emptyMap(),
) : SecureStore {
    private val values = initial.toMutableMap()

    override fun get(key: String): String? = values[key]

    override fun set(
        key: String,
        value: String?,
    ) {
        if (value == null) values.remove(key) else values[key] = value
    }
}

/** What a sign-in callback carried. */
sealed interface SignInResult {
    data class Token(
        val token: String,
    ) : SignInResult

    /** Not a sign-in link, or not the answer to this app's request (a stale or forged state). */
    data class Rejected(
        val reason: String,
    ) : SignInResult
}

/**
 * Sign-in through the browser: the app opens the portal's handoff page with a one-time [state]; DashApp sign-in
 * runs there, and the portal sends the session back to `dashappclient://signed-in?token=…&state=…`.
 */
object SignIn {
    private const val STATE_LENGTH = 32
    private const val BYTE_MASK = 0xFF
    private const val ESCAPE = 3 // "%" and two hex digits
    private const val ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"

    /** A random state of 32 letters and digits from the platform's secure random source. */
    fun newState(random: (Int) -> ByteArray = ::secureRandomBytes): String =
        random(STATE_LENGTH).joinToString("") { ALPHABET[(it.toInt() and BYTE_MASK) % ALPHABET.length].toString() }

    fun handoffUrl(
        state: String,
        base: String = Config.BASE_URL,
    ): String = "$base/api/client/app/handoff?state=$state"

    /** Checks a callback against the [expected] state; the token is accepted only for the app's own request. */
    fun complete(
        uri: String,
        expected: String?,
    ): SignInResult {
        val prefix = "${Config.SCHEME}://signed-in"
        if (!uri.startsWith(prefix)) return SignInResult.Rejected("Not a sign-in link.")
        val query = parseQuery(uri.substringAfter('?', ""))
        val token = query["token"].orEmpty()
        return when {
            expected.isNullOrEmpty() -> SignInResult.Rejected("No sign-in was started on this device.")
            query["state"] != expected -> SignInResult.Rejected("This sign-in link is not for this request.")
            token.isEmpty() -> SignInResult.Rejected("The sign-in link carried no session.")
            else -> SignInResult.Token(token)
        }
    }

    /** `a=1&b=x%20y` → map, percent- and plus-decoded (UTF-8). */
    fun parseQuery(query: String): Map<String, String> =
        query
            .split('&')
            .filter { it.isNotEmpty() }
            .associate { pair ->
                val k = pair.substringBefore('=')
                val v = if ('=' in pair) pair.substringAfter('=') else ""
                decode(k) to decode(v)
            }

    fun decode(s: String): String {
        val out = ArrayList<Byte>(s.length)
        var i = 0
        while (i < s.length) {
            val c = s[i]
            when {
                c == '+' -> out += ' '.code.toByte()
                c == '%' && i + ESCAPE <= s.length -> {
                    val hex = s.substring(i + 1, i + ESCAPE).toIntOrNull(HEX)
                    if (hex == null) {
                        out += c.code.toByte()
                    } else {
                        out += hex.toByte()
                        i += ESCAPE - 1
                    }
                }
                else -> c.toString().encodeToByteArray().forEach { out += it }
            }
            i++
        }
        return out.toByteArray().decodeToString()
    }

    private const val HEX = 16
}

/** Links the platform hands to the app (Android intents, iOS `onOpenURL`). */
object DeepLinks {
    private val links = MutableSharedFlow<String>(replay = 1, extraBufferCapacity = 4)
    val incoming: SharedFlow<String> = links.asSharedFlow()

    fun deliver(uri: String) {
        links.tryEmit(uri)
    }
}
