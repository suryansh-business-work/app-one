package cloud.dashapp.client

import io.ktor.client.engine.mock.MockEngine
import io.ktor.http.HttpHeaders
import kotlinx.coroutines.test.runTest
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PixelCloudTest {
    private fun near(
        expected: Float,
        actual: Float,
    ) = assertTrue(abs(expected - actual) < 0.001f, "expected $expected, got $actual")

    @Test
    fun theCloudHasTheWebsitesPixelsAndTrails() {
        val c = PixelCloud
        assertEquals(61, c.pixels.size)
        assertEquals(listOf(27, 30, 33), c.pixels.filter { it.y == 0 }.map { it.x })
        assertEquals(12, c.pixels.filter { it.y == 12 }.size)
        assertTrue(c.pixels.all { it.x + c.PIXEL <= c.WIDTH && it.y + c.PIXEL <= c.HEIGHT })
        assertEquals(0L, PixelCloud.Pixel(12, 12).delayMs)
        assertEquals(715L, PixelCloud.Pixel(45, 12).delayMs)
        assertEquals(listOf(6, 12, 18), c.trails.map { it.y })
        assertEquals(listOf(5, 8, 5), c.trails.map { it.length })
        assertEquals(listOf(0L, 130L, 260L), c.trails.map { it.delayMs })
    }

    @Test
    fun theWaveDipsEarlyAndRestsUntilTheEnd() {
        near(1f, PixelCloud.waveOpacity(0f))
        near(0.32f, PixelCloud.waveOpacity(0.15f))
        near(1f, PixelCloud.waveOpacity(0.32f))
        near(1f, PixelCloud.waveOpacity(0.9f))
        assertTrue(PixelCloud.waveOpacity(0.075f) in 0.32f..1f)
        assertTrue(PixelCloud.waveOpacity(0.25f) in 0.32f..1f)
        near(0f, PixelCloud.ease(-1f))
        near(1f, PixelCloud.ease(2f))
        near(0.5f, PixelCloud.ease(0.5f))
    }

    @Test
    fun trailsSlideAndBrightenThenReturn() {
        val (s0, a0) = PixelCloud.trailAt(0f)
        near(0f, s0)
        near(0.45f, a0)
        val (s1, a1) = PixelCloud.trailAt(0.45f)
        near(3f, s1)
        near(1f, a1)
        val (s2, a2) = PixelCloud.trailAt(0.9999f)
        assertTrue(s2 < 0.01f && a2 < 0.46f)
    }

    @Test
    fun delaysHoldTheBaseStyleThenLoop() {
        assertNull(PixelCloud.progress(100, 200, 1000))
        near(0.5f, PixelCloud.progress(700, 200, 1000)!!)
        near(0.5f, PixelCloud.progress(1700, 200, 1000)!!)
        val late = PixelCloud.Pixel(45, 12)
        near(1f, PixelCloud.pixelOpacity(late, 100))
        near(0.32f, PixelCloud.pixelOpacity(late, 715 + 360))
        val second = PixelCloud.trails[1]
        assertEquals(0f to 1f, PixelCloud.trail(second, 50))
        near(3f, PixelCloud.trail(second, 130 + 540).first)
    }
}

class PasswordSignInTest {
    private fun portal() =
        FakePortal().apply {
            on("GET /api/session", SESSION)
            on("GET /api/o/acme/client/nav", NAV)
        }

    @Test
    fun formProblemsAreCaughtBeforeAnyRequest() =
        runTest {
            val portal = portal()
            val model = AppModel(MemoryStore(), portal.engine)
            assertEquals("Enter your email address.", model.signInWithPassword("  ", "x"))
            assertEquals("Enter a valid email address, like name@company.com.", model.signInWithPassword("asha@acme", "x"))
            assertEquals("Enter your password.", model.signInWithPassword("asha@acme.com", ""))
            assertTrue(portal.seen.isEmpty())
        }

    @Test
    fun theRightPasswordSignsInAndOpensTheOrganization() =
        runTest {
            val portal = portal()
            portal.on("POST /api/auth/token", """{"token":"jwt.ok","expiresAt":1900000000,"user":{"email":"asha@acme.com"}}""")
            val store = MemoryStore(mapOf(SecureStore.PENDING_STATE to "old"))
            val model = AppModel(store, portal.engine)
            assertNull(model.signInWithPassword(" asha@acme.com ", "s3cret pass"))
            assertEquals("jwt.ok", store[SecureStore.TOKEN])
            assertNull(store[SecureStore.PENDING_STATE])
            assertIs<Phase.Ready>(model.phase.value)
            val sent = portal.seen.first()
            assertEquals("https://app.dashapp.cloud/api/auth/token", sent.url.toString())
            assertNull(sent.headers[HttpHeaders.Authorization])
            assertEquals("1", sent.headers["x-portal-request"])
            assertEquals("""{"email":"asha@acme.com","password":"s3cret pass"}""", portal.bodyOf(0))
            assertEquals("Bearer jwt.ok", portal.seen[1].headers[HttpHeaders.Authorization])
        }

    @Test
    fun theServersAnswersAreShownAsTheyAre() =
        runTest {
            val portal = portal()
            val store = MemoryStore()
            val model = AppModel(store, portal.engine, authBase = "http://10.0.2.2:4800")
            portal.on("POST /api/auth/token", """{"error":"Email or password is incorrect"}""", 401)
            assertEquals("Email or password is incorrect", model.signInWithPassword("a@b.co", "wrong"))
            assertIs<Phase.Starting>(model.phase.value) // a refused password does not sign anyone out or in
            portal.on("POST /api/auth/token", """{"error":"Check the form","fields":{"password":"Use at least 8 characters"}}""", 400)
            assertEquals("Use at least 8 characters", model.signInWithPassword("a@b.co", "short"))
            portal.on("POST /api/auth/token", """{"error":"Too many attempts. Try again in 15 minutes."}""", 429)
            assertEquals("Too many attempts. Try again in 15 minutes.", model.signInWithPassword("a@b.co", "again"))
            portal.on("POST /api/auth/token", "<html>bad gateway</html>", 502)
            assertEquals("The server answered 502.", model.signInWithPassword("a@b.co", "again"))
            portal.on("POST /api/auth/token", """{"token":""}""")
            assertEquals("Sign-in failed. Try again.", model.signInWithPassword("a@b.co", "again"))
            assertNull(store[SecureStore.TOKEN])
            assertEquals("http://10.0.2.2:4800/api/auth/token", portal.seen.last().url.toString())
        }

    @Test
    fun anUnreachableServerSaysSo() =
        runTest {
            val model = AppModel(MemoryStore(), MockEngine { error("offline") })
            assertEquals("DashApp could not be reached. Check your connection and try again.", model.signInWithPassword("a@b.co", "pw"))
        }

    @Test
    fun theFirstRestoreIsMarkedFinished() =
        runTest {
            val model = AppModel(MemoryStore(), portal().engine)
            assertEquals(false, model.started)
            model.start()
            assertEquals(true, model.started)
        }
}
