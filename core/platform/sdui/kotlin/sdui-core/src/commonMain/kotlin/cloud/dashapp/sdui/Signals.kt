package cloud.dashapp.sdui

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull

/**
 * A value that tells its readers when it changes. State signals hold what the screen shows and what the person
 * typed; components re-render from [flow] and never keep their own copy.
 */
interface Signal<out T> {
    val value: T
    val flow: Flow<T>
}

class MutableSignal<T>(
    initial: T,
) : Signal<T> {
    private val state = MutableStateFlow(initial)

    override var value: T
        get() = state.value
        set(v) {
            state.value = v
        }

    override val flow: StateFlow<T> = state.asStateFlow()

    fun update(transform: (T) -> T) = state.update(transform)
}

fun <T> signal(initial: T): MutableSignal<T> = MutableSignal(initial)

/** A signal computed from others; it recomputes whenever one of [deps] changes. */
fun <T> computed(
    vararg deps: Signal<*>,
    compute: () -> T,
): Signal<T> =
    object : Signal<T> {
        override val value: T get() = compute()
        override val flow: Flow<T> =
            if (deps.isEmpty()) {
                flowOf(compute())
            } else {
                combine(deps.map { it.flow }) { compute() }.distinctUntilChanged()
            }
    }

/**
 * The named state signals of one screen (`tickets.q`, `form.subject`), seeded from the screen's `state`. Reading a
 * name nobody set gives JSON null, so a component can bind before the server declared the signal.
 */
class SignalStore(
    initial: JsonObject = JsonObject(emptyMap()),
) {
    private val signals = mutableMapOf<String, MutableSignal<JsonElement>>()

    init {
        initial.forEach { (k, v) -> signal(k).value = v }
    }

    fun signal(name: String): MutableSignal<JsonElement> = signals.getOrPut(name) { MutableSignal(JsonNull) }

    operator fun get(name: String): JsonElement = signal(name).value

    operator fun set(
        name: String,
        value: JsonElement,
    ) {
        signal(name).value = value
    }

    fun text(name: String): String = get(name).asText()

    fun names(): kotlin.collections.Set<String> = signals.keys.toSet()

    fun snapshot(): JsonObject = JsonObject(signals.mapValues { it.value.value })

    /** Emits the current values of [names] and again whenever one of them changes. */
    fun watch(names: Collection<String>): Flow<Map<String, JsonElement>> {
        if (names.isEmpty()) return flowOf(emptyMap())
        val list = names.distinct()
        return combine(list.map { signal(it).flow }) { values -> list.zip(values.toList()).toMap() }
            .distinctUntilChanged()
    }
}

/** One emitted event signal. */
data class SignalEvent(
    val name: String,
    val payload: JsonElement = JsonNull,
)

/**
 * Event signals: things that happened (`ticket.message`, `invoice.paid`, `org.changed`). Actions emit them, the
 * server pushes them, and screens and lists listen with [on] to refresh. A name ending in `.*` listens to a family.
 */
class SignalBus(
    capacity: Int = 64,
) {
    private val events = MutableSharedFlow<SignalEvent>(extraBufferCapacity = capacity)

    val all: Flow<SignalEvent> = events.asSharedFlow()

    /** False only when the buffer is full and the event was dropped. */
    fun emit(
        name: String,
        payload: JsonElement = JsonNull,
    ): Boolean = events.tryEmit(SignalEvent(name, payload))

    fun on(pattern: String): Flow<SignalEvent> = all.filter { matches(pattern, it.name) }

    fun on(patterns: Collection<String>): Flow<SignalEvent> = all.filter { e -> patterns.any { matches(it, e.name) } }

    companion object {
        fun matches(
            pattern: String,
            name: String,
        ): Boolean =
            when {
                pattern == "*" -> true
                pattern.endsWith(".*") -> name.startsWith(pattern.dropLast(1)) || name == pattern.dropLast(2)
                else -> pattern == name
            }
    }
}

/** A signal's value as text: strings as they are, numbers and booleans printed, null and containers empty. */
fun JsonElement.asText(): String =
    when (this) {
        is JsonPrimitive -> if (this is JsonNull) "" else content
        else -> ""
    }

/** JavaScript-like truthiness, so conditions read naturally: "", 0, false, null, [] and {} are false. */
fun JsonElement.truthy(): Boolean =
    when (this) {
        is JsonNull -> false
        is JsonPrimitive ->
            when {
                isString -> content.isNotEmpty()
                booleanOrNull != null -> booleanOrNull == true
                doubleOrNull != null -> doubleOrNull != 0.0
                else -> true
            }
        is JsonArray -> isNotEmpty()
        is JsonObject -> isNotEmpty()
    }

internal fun JsonElement.isBlankValue(): Boolean =
    when (this) {
        is JsonNull -> true
        is JsonPrimitive -> isString && content.isBlank()
        is JsonArray -> isEmpty()
        is JsonObject -> isEmpty()
    }

/** Re-runs whenever the watched signals change: helper for lists that refetch on filters. */
fun SignalStore.watchText(names: Collection<String>): Flow<Map<String, String>> = watch(names).map { m -> m.mapValues { it.value.asText() } }
