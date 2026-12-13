package cloud.dashapp.client

import cloud.dashapp.sdui.Nav
import cloud.dashapp.sdui.Reply
import cloud.dashapp.sdui.SduiJson
import cloud.dashapp.sdui.SignalBatch
import cloud.dashapp.sdui.compose.SduiClient
import cloud.dashapp.sdui.compose.Urls
import io.ktor.client.HttpClient
import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.request.header
import io.ktor.client.request.request
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod
import io.ktor.http.content.TextContent
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.decodeFromJsonElement

/** The signed-in person and the organizations they may open the client portal in (`GET /api/session`). */
@Serializable
data class Session(
    val user: SessionUser,
    val orgs: List<SessionOrg> = emptyList(),
)

@Serializable
data class SessionUser(
    val email: String,
    val name: String = "",
    val admin: Boolean = false,
)

@Serializable
data class SessionOrg(
    val slug: String,
    val name: String,
    val role: String = "member",
)


/** The super-admin's answer to an email and password: a session token for the portals (`POST /api/auth/token`). */
@Serializable
data class TokenGrant(
    val token: String = "",
    val expiresAt: Long = 0,
)

/** What a password sign-in gave: a token, or the problem to show. */
sealed interface PasswordResult {
    data class Granted(
        val token: String,
    ) : PasswordResult

    data class Refused(
        val message: String,
    ) : PasswordResult
}
/** A failed call the app shows as it is. */
class ApiException(
    val status: Int,
    message: String,
) : Exception(message)

/** Every request carries the session as a Bearer token; writes add `x-portal-request: 1` (the portal's write guard). */
class ApiClient(
    engine: HttpClientEngine,
    private val token: () -> String?,
    private val onUnauthorized: () -> Unit,
    private val base: String = Config.BASE_URL,
    private val authBase: String = Config.AUTH_URL,
) : SduiClient {
    private val http =
        HttpClient(engine) {
            expectSuccess = false
            install(HttpTimeout) {
                // The signals long poll answers within 25 s.
                requestTimeoutMillis = TIMEOUT_MS
                socketTimeoutMillis = TIMEOUT_MS
            }
        }

    override suspend fun request(
        method: String,
        url: String,
        body: JsonElement?,
    ): Reply {
        val res =
            http.request(if (url.startsWith("http")) url else base + url) {
                this.method = HttpMethod.parse(method.uppercase())
                header(HttpHeaders.Accept, "application/json")
                token()?.let { header(HttpHeaders.Authorization, "Bearer $it") }
                if (this.method != HttpMethod.Get) {
                    header("x-portal-request", "1")
                    setBody(TextContent(body?.toString() ?: "{}", ContentType.Application.Json))
                }
            }
        val status = res.status.value
        if (status == UNAUTHORIZED) onUnauthorized()
        val text = res.bodyAsText()
        val json =
            try {
                if (text.isBlank()) JsonNull else SduiJson.parseToJsonElement(text)
            } catch (_: SerializationException) {
                JsonNull
            }
        return Reply(status, json)
    }

    private suspend inline fun <reified T> read(url: String): T {
        val reply = request("GET", url, null)
        if (!reply.ok) throw ApiException(reply.status, reply.problem.error.ifEmpty { "The server answered ${reply.status}." })
        return SduiJson.decodeFromJsonElement(reply.body)
    }

    /**
     * Trades an email and password for a session token at the super-admin ([authBase]), which owns accounts. No
     * Bearer header and no 401 sign-out: this is the sign-in itself.
     */
    suspend fun passwordToken(
        email: String,
        password: String,
    ): PasswordResult {
        val body = buildJsonObject {
            put("email", email)
            put("password", password)
        }
        val res =
            http.request("$authBase/api/auth/token") {
                method = HttpMethod.Post
                header(HttpHeaders.Accept, "application/json")
                // The super-admin refuses any write without it (its cross-site guard), the sign-in included.
                header("x-portal-request", "1")
                setBody(TextContent(body.toString(), ContentType.Application.Json))
            }
        val status = res.status.value
        val json =
            try {
                SduiJson.parseToJsonElement(res.bodyAsText())
            } catch (_: SerializationException) {
                JsonNull
            }
        val grant = if (status == OK) runCatching { SduiJson.decodeFromJsonElement<TokenGrant>(json) }.getOrNull() else null
        if (grant != null && grant.token.isNotEmpty()) return PasswordResult.Granted(grant.token)
        val obj = json as? JsonObject
        val fields = (obj?.get("fields") as? JsonObject)?.values?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty()
        val error = (obj?.get("error") as? JsonPrimitive)?.contentOrNull.orEmpty()
        val message =
            fields.firstOrNull()
                ?: error.ifEmpty { if (status == OK) "Sign-in failed. Try again." else "The server answered $status." }
        return PasswordResult.Refused(message)
    }

    suspend fun session(): Session = read("/api/session")

    suspend fun nav(org: String): Nav = read("/api/o/$org/client/nav")

    suspend fun signals(
        org: String,
        cursor: String?,
    ): SignalBatch = read(Urls.withQuery("/api/o/$org/client/signals", listOf("after" to cursor.orEmpty(), "wait" to WAIT)))

    fun close() = http.close()

    companion object {
        private const val UNAUTHORIZED = 401
        private const val OK = 200
        private const val TIMEOUT_MS = 45_000L
        private const val WAIT = "25"

        fun screensUrl(org: String) = "/api/o/$org/client/screens"
    }
}
