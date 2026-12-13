package cloud.dashapp.client

import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.MockRequestHandleScope
import io.ktor.client.engine.mock.respond
import io.ktor.client.request.HttpRequestData
import io.ktor.client.request.HttpResponseData
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.content.TextContent
import io.ktor.http.headersOf

/** The portal in memory: answers by "METHOD path?query"; records each request with its auth headers and body. */
class FakePortal {
    val routes = mutableMapOf<String, Pair<Int, String>>()
    val seen = mutableListOf<HttpRequestData>()

    val log: List<String> get() = seen.map { "${it.method.value} ${it.url.encodedPathAndQuery}" }

    fun on(
        key: String,
        body: String,
        status: Int = 200,
    ) {
        routes[key] = status to body
    }

    val engine: HttpClientEngine =
        MockEngine { req -> answer(req) }

    private fun MockRequestHandleScope.answer(req: HttpRequestData): HttpResponseData {
        seen += req
        val key = "${req.method.value} ${req.url.encodedPathAndQuery}"
        val (status, body) = routes[key] ?: (404 to """{"error":"No route $key"}""")
        return respond(body, HttpStatusCode.fromValue(status), headersOf(HttpHeaders.ContentType, "application/json"))
    }

    fun bodyOf(i: Int): String = (seen[i].body as? TextContent)?.text.orEmpty()
}

const val SESSION =
    """{"user":{"email":"asha@acme.com","name":"Asha Rao","admin":false},
        "orgs":[{"slug":"acme","name":"Acme","role":"owner","portals":["client"]},{"slug":"beta","name":"Beta Ltd","role":"member"}],
        "logout":"https://app.dashapp.cloud/signout"}"""

const val NAV =
    """{"items":[{"id":"dashboard","label":"Dashboard","route":"dashboard","icon":"dashboard"},
        {"id":"projects","label":"Projects","route":"projects","icon":"projects"},
        {"id":"payments","label":"Payments","route":"payments","icon":"payments","badge":2},
        {"id":"support","label":"Support","route":"support","icon":"support"},
        {"id":"insights","label":"Sales & marketing","route":"insights","icon":"insights"}],
        "signalsUrl":"/api/o/acme/client/signals"}"""

class FakePlatform(
    override val store: SecureStore,
    override val engine: HttpClientEngine,
    override val reducedMotion: Boolean = true,
) : Platform {
    val opened = mutableListOf<String>()

    override fun openUrl(url: String) {
        opened += url
    }
}
