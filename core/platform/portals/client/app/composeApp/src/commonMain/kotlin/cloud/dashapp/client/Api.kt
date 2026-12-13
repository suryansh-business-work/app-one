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

    suspend fun session(): Session = read("/api/session")

    suspend fun nav(org: String): Nav = read("/api/o/$org/client/nav")

    suspend fun signals(
        org: String,
        cursor: String?,
    ): SignalBatch = read(Urls.withQuery("/api/o/$org/client/signals", listOf("after" to cursor.orEmpty(), "wait" to WAIT)))

    fun close() = http.close()

    companion object {
        private const val UNAUTHORIZED = 401
        private const val TIMEOUT_MS = 45_000L
        private const val WAIT = "25"

        fun screensUrl(org: String) = "/api/o/$org/client/screens"
    }
}
