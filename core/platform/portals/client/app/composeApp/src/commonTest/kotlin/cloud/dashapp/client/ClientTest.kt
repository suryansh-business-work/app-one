package cloud.dashapp.client

import cloud.dashapp.sdui.compose.ThemeMode
import io.ktor.http.HttpHeaders
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SignInTest {
    @Test
    fun statesAreLongRandomLettersAndDigits() {
        val s = SignIn.newState()
        assertEquals(32, s.length)
        assertTrue(s.all { it.isLetterOrDigit() })
        assertTrue(SignIn.newState() != s)
        assertEquals("A".repeat(32), SignIn.newState { ByteArray(it) })
        assertEquals("9".repeat(32), SignIn.newState { n -> ByteArray(n) { 61 } })
        assertEquals(32, secureRandomBytes(32).size)
    }

    @Test
    fun theHandoffUrlCarriesTheState() {
        assertEquals("https://client.dashapp.cloud/api/client/app/handoff?state=abc", SignIn.handoffUrl("abc"))
        assertEquals("http://10.0.2.2:9117/api/client/app/handoff?state=x", SignIn.handoffUrl("x", "http://10.0.2.2:9117"))
    }

    @Test
    fun onlyTheAnswerToThisRequestSignsIn() {
        val ok = "dashappclient://signed-in?token=eyJ.a%2Bb.c&state=S1"
        assertEquals(SignInResult.Token("eyJ.a+b.c"), SignIn.complete(ok, "S1"))
        assertIs<SignInResult.Rejected>(SignIn.complete(ok, "S2"))
        assertIs<SignInResult.Rejected>(SignIn.complete(ok, null))
        assertIs<SignInResult.Rejected>(SignIn.complete("https://evil.example/?token=x&state=S1", "S1"))
        assertIs<SignInResult.Rejected>(SignIn.complete("dashappclient://signed-in?state=S1", "S1"))
        assertIs<SignInResult.Rejected>(SignIn.complete("dashappclient://signed-in", "S1"))
    }

    @Test
    fun queriesDecodePercentPlusAndUtf8() {
        assertEquals(
            mapOf("a" to "1 2", "b" to "₹ ok", "c" to "", "d" to "%zz", "e" to "50%"),
            SignIn.parseQuery("a=1+2&b=%E2%82%B9%20ok&c&d=%zz&&e=50%"),
        )
    }

    @Test
    fun theMemoryStoreSetsAndClears() {
        val m = MemoryStore(mapOf("a" to "1"))
        assertEquals("1", m["a"])
        m["a"] = null
        assertNull(m["a"])
    }
}

class ApiClientTest {
    @Test
    fun requestsCarryTheBearerTokenAndWritesTheGuardHeader() =
        runTest {
            val portal = FakePortal()
            portal.on("GET /api/session", SESSION)
            portal.on("POST /api/o/acme/client/tickets", """{"id":"t1","route":"ticket/t1"}""", 201)
            portal.on("GET /api/empty", "")
            portal.on("GET /api/html", "{broken")
            var unauthorized = 0
            val api = ApiClient(portal.engine, token = { "tok" }, onUnauthorized = { unauthorized++ })
            val session = api.session()
            assertEquals("Asha Rao", session.user.name)
            assertEquals(listOf("acme", "beta"), session.orgs.map { it.slug })
            val reply = api.request("POST", "/api/o/acme/client/tickets", buildJsonObject { put("subject", JsonPrimitive("Hi")) })
            assertEquals(201, reply.status)
            assertEquals("Bearer tok", portal.seen[0].headers[HttpHeaders.Authorization])
            assertNull(portal.seen[0].headers["x-portal-request"])
            assertEquals("1", portal.seen[1].headers["x-portal-request"])
            assertEquals("""{"subject":"Hi"}""", portal.bodyOf(1))
            assertEquals(kotlinx.serialization.json.JsonNull, api.request("GET", "/api/empty", null).body)
            assertEquals(kotlinx.serialization.json.JsonNull, api.request("GET", "https://client.dashapp.cloud/api/html", null).body)
            assertEquals(0, unauthorized)
            api.close()
        }

    @Test
    fun signalsLongPollFromTheCursorAndErrorsSayWhy() =
        runTest {
            val portal = FakePortal()
            portal.on("GET /api/o/acme/client/signals?wait=25", """{"cursor":"4","items":[]}""")
            portal.on(
                "GET /api/o/acme/client/signals?after=4&wait=25",
                """{"cursor":"5","items":[{"name":"ticket.message","data":{"ticketId":"t1"}}]}""",
            )
            portal.on("GET /api/o/acme/client/nav", """{"error":"No access."}""", 403)
            portal.on("GET /api/session", "{}", 401)
            var unauthorized = 0
            val api = ApiClient(portal.engine, token = { null }, onUnauthorized = { unauthorized++ })
            assertEquals("4", api.signals("acme", null).cursor)
            assertEquals("ticket.message", api.signals("acme", "4").items.single().name)
            assertEquals("No access.", assertFailsWith<ApiException> { api.nav("acme") }.message)
            assertEquals(401, assertFailsWith<ApiException> { api.session() }.status)
            assertEquals(1, unauthorized)
            assertNull(portal.seen[0].headers[HttpHeaders.Authorization])
            assertEquals("/api/o/acme/client/screens", ApiClient.screensUrl("acme"))
        }
}

class AppModelTest {
    private fun model(
        portal: FakePortal,
        store: SecureStore = MemoryStore(),
    ) = AppModel(store, portal.engine, newState = { "STATE123" })

    @Test
    fun signsInThroughTheHandoffAndOpensTheFirstOrganization() =
        runTest {
            val portal = FakePortal()
            portal.on("GET /api/session", SESSION)
            portal.on("GET /api/o/acme/client/nav", NAV)
            val store = MemoryStore()
            val m = model(portal, store)
            m.start()
            assertEquals(Phase.SignedOut(), m.phase.value)
            assertEquals("https://client.dashapp.cloud/api/client/app/handoff?state=STATE123", m.beginSignIn())
            assertEquals("STATE123", store[SecureStore.PENDING_STATE])

            assertIs<SignInResult.Rejected>(m.onDeepLink("dashappclient://signed-in?token=t&state=OTHER"))
            assertEquals(Phase.SignedOut(), m.phase.value)
            assertNull(store[SecureStore.TOKEN])

            assertIs<SignInResult.Token>(m.onDeepLink("dashappclient://signed-in?token=tok&state=STATE123"))
            val ready = assertIs<Phase.Ready>(m.phase.value)
            assertEquals("acme", ready.org.slug)
            assertEquals("tok", store[SecureStore.TOKEN])
            assertNull(store[SecureStore.PENDING_STATE], "a state is used once")
            assertEquals(2, m.nav.value.items.first { it.id == "payments" }.badge)
            assertIs<SignInResult.Rejected>(m.onDeepLink("dashappclient://signed-in?token=tok&state=STATE123"))
        }

    @Test
    fun remembersTheOrganizationAndSwitches() =
        runTest {
            val portal = FakePortal()
            portal.on("GET /api/session", SESSION)
            portal.on("GET /api/o/acme/client/nav", NAV)
            portal.on("GET /api/o/beta/client/nav", NAV.replace("acme", "beta"))
            val store = MemoryStore(mapOf(SecureStore.TOKEN to "tok", SecureStore.ORG to "beta"))
            val m = model(portal, store)
            m.start()
            assertEquals("beta", assertIs<Phase.Ready>(m.phase.value).org.slug)
            m.navigate("project/1")
            m.selectOrg("acme")
            assertEquals("acme", assertIs<Phase.Ready>(m.phase.value).org.slug)
            assertEquals(listOf("dashboard"), m.routes.value, "a new organization starts on its dashboard")
            assertEquals("acme", store[SecureStore.ORG])
            m.selectOrg("acme")
            m.selectOrg("nowhere")
            assertEquals("acme", assertIs<Phase.Ready>(m.phase.value).org.slug)
        }

    @Test
    fun routesStackAndTopLevelDestinationsReset() =
        runTest {
            val portal = FakePortal()
            portal.on("GET /api/session", SESSION)
            portal.on("GET /api/o/acme/client/nav", NAV)
            val m = model(portal, MemoryStore(mapOf(SecureStore.TOKEN to "tok")))
            m.start()
            assertFalse(m.back())
            m.navigate("projects")
            m.navigate("project/1")
            m.navigate("/project/1/")
            m.navigate("ticket/new/1")
            assertEquals(listOf("projects", "project/1", "ticket/new/1"), m.routes.value)
            assertEquals("ticket/new/1", m.route)
            assertTrue(m.back())
            assertEquals("project/1", m.route)
            m.navigate("support")
            assertEquals(listOf("support"), m.routes.value)
            m.navigate("")
            assertEquals(listOf("dashboard"), m.routes.value)
        }

    @Test
    fun anEndedSessionSignsOutWithAReason() =
        runTest {
            val portal = FakePortal()
            portal.on("GET /api/session", "{}", 401)
            val store = MemoryStore(mapOf(SecureStore.TOKEN to "old"))
            val m = model(portal, store)
            m.start()
            assertEquals(Phase.SignedOut("Your sign-in has ended. Sign in again."), m.phase.value)
            assertNull(store[SecureStore.TOKEN])
        }

    @Test
    fun failuresAndEmptyAccountsAreShown() =
        runTest {
            val portal = FakePortal()
            portal.on("GET /api/session", """{"error":"Down for maintenance."}""", 503)
            val store = MemoryStore(mapOf(SecureStore.TOKEN to "tok"))
            val m = model(portal, store)
            m.start()
            assertEquals(Phase.Failed("Down for maintenance."), m.phase.value)
            portal.on("GET /api/session", """{"user":{"email":"x@y.z"},"orgs":[]}""")
            m.loadSession()
            assertIs<Phase.NoOrganization>(m.phase.value)
            portal.on("GET /api/session", "not json")
            m.loadSession()
            assertIs<Phase.Failed>(m.phase.value)
            m.refreshNav()
            m.signOut()
            assertEquals(Phase.SignedOut(), m.phase.value)
        }

    @Test
    fun aMissingNavKeepsTheLastOneAndTheThemeIsRemembered() =
        runTest {
            val portal = FakePortal()
            portal.on("GET /api/session", SESSION)
            portal.on("GET /api/o/acme/client/nav", NAV)
            val store = MemoryStore(mapOf(SecureStore.TOKEN to "tok", SecureStore.THEME to "Dark"))
            val m = model(portal, store)
            assertEquals(ThemeMode.Dark, m.theme.value)
            m.start()
            portal.on("GET /api/o/acme/client/nav", "{}", 500)
            m.refreshNav()
            assertEquals(5, m.nav.value.items.size)
            m.setTheme(ThemeMode.Light)
            assertEquals("Light", store[SecureStore.THEME])
            assertEquals(ThemeMode.System, model(portal, MemoryStore(mapOf(SecureStore.THEME to "Purple"))).theme.value)
        }
}
