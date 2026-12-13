package cloud.dashapp.sdui

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class SignalsTest {
    @Test
    fun mutableSignalsNotifyTheirReaders() =
        runTest(UnconfinedTestDispatcher()) {
            val count = signal(1)
            val seen = mutableListOf<Int>()
            val job = launch { count.flow.collect { seen += it } }
            count.value = 2
            count.update { it + 10 }
            assertEquals(12, count.value)
            assertEquals(listOf(1, 2, 12), seen)
            job.cancel()
        }

    @Test
    fun computedSignalsFollowTheirDependencies() =
        runTest(UnconfinedTestDispatcher()) {
            val a = signal(2)
            val b = signal(3)
            val sum = computed(a, b) { a.value + b.value }
            assertEquals(5, sum.value)
            val seen = mutableListOf<Int>()
            val job = launch { sum.flow.collect { seen += it } }
            a.value = 4
            b.value = 3 // unchanged: no new value
            b.value = 1
            assertEquals(listOf(5, 7, 5), seen)
            job.cancel()
            val constant = computed { 42 }
            assertEquals(42, constant.value)
            assertEquals(42, constant.flow.first())
        }

    @Test
    fun theStoreSeedsReadsAndWatchesNamedSignals() =
        runTest(UnconfinedTestDispatcher()) {
            val store = SignalStore(buildJsonObject { put("q", "web") })
            assertEquals("web", store.text("q"))
            assertEquals(JsonNull, store["never.set"])
            assertEquals(setOf("q", "never.set"), store.names())
            val seen = mutableListOf<Map<String, String>>()
            val job = launch { store.watchText(listOf("q", "status", "q")).collect { seen += it } }
            store["status"] = JsonPrimitive("open")
            store["q"] = JsonPrimitive("app")
            assertEquals(
                listOf(
                    mapOf("q" to "web", "status" to ""),
                    mapOf("q" to "web", "status" to "open"),
                    mapOf("q" to "app", "status" to "open"),
                ),
                seen,
            )
            job.cancel()
            assertEquals(emptyMap(), store.watch(emptyList()).first())
            assertEquals(JsonPrimitive("app"), store.snapshot()["q"])
        }

    @Test
    fun theBusDeliversEventsByNameAndFamily() =
        runTest(UnconfinedTestDispatcher()) {
            val bus = SignalBus()
            val exact = mutableListOf<String>()
            val family = mutableListOf<String>()
            val many = mutableListOf<String>()
            val all = mutableListOf<String>()
            val jobs =
                listOf(
                    launch { bus.on("ticket.message").collect { exact += it.name } },
                    launch { bus.on("ticket.*").collect { family += it.name } },
                    launch { bus.on(listOf("invoice.paid", "org.changed")).collect { many += it.name } },
                    launch { bus.on("*").collect { all += it.name } },
                )
            assertTrue(bus.emit("ticket.message", JsonPrimitive("t1")))
            bus.emit("ticket")
            bus.emit("tickets.created")
            bus.emit("invoice.paid")
            assertEquals(listOf("ticket.message"), exact)
            assertEquals(listOf("ticket.message", "ticket"), family)
            assertEquals(listOf("invoice.paid"), many)
            assertEquals(4, all.size)
            jobs.forEach { it.cancel() }
        }

    @Test
    fun aFullBusDropsInsteadOfBlocking() =
        runTest {
            val bus = SignalBus(capacity = 1)
            val got = mutableListOf<SignalEvent>()
            val job = launch { bus.all.take(1).toList(got) }
            testScheduler.runCurrent()
            assertTrue(bus.emit("a"))
            assertFalse(bus.emit("b"))
            job.join()
            assertEquals("a", got.single().name)
        }

    @Test
    fun textAndTruthiness() {
        assertEquals("", JsonNull.asText())
        assertEquals("3", JsonPrimitive(3).asText())
        assertEquals("", JsonArray(emptyList()).asText())
        val truthy = listOf(JsonPrimitive("a"), JsonPrimitive(true), JsonPrimitive(2), JsonArray(listOf(JsonNull)), buildJsonObject { put("a", 1) })
        val falsy = listOf(JsonNull, JsonPrimitive(""), JsonPrimitive(false), JsonPrimitive(0), JsonArray(emptyList()), JsonObject(emptyMap()))
        truthy.forEach { assertTrue(it.truthy(), "$it") }
        falsy.forEach { assertFalse(it.truthy(), "$it") }
        assertTrue(SduiJson.parseToJsonElement("1e400").truthy()) // a number Kotlin reads as infinity
    }
}
