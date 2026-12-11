package com.example.helloworld

import com.example.helloworld.greeting.GreetOutcome
import com.example.helloworld.greeting.GreetingRepository
import com.example.helloworld.greeting.GreetingUnavailableException
import kotlinx.coroutines.CompletableDeferred

/** Answers like the server: "Hello, <name>!" or the world, or fails while [unavailable] is set. */
class FakeGreetingRepository : GreetingRepository {
    val calls = mutableListOf<String>()
    var unavailable = false
    var refusal: String? = null

    /** When set, calls wait for it to complete before answering. */
    var gate: CompletableDeferred<Unit>? = null

    override suspend fun greet(name: String): GreetOutcome {
        calls += name
        gate?.await()
        if (unavailable) throw GreetingUnavailableException("offline")
        refusal?.let { return GreetOutcome.Invalid(it) }
        return GreetOutcome.Greeted("Hello, ${name.ifEmpty { "World" }}!")
    }
}
