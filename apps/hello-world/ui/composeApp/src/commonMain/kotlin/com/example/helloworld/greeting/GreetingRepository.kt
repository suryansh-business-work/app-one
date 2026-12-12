package com.example.helloworld.greeting

/** What the server answered. */
sealed interface GreetOutcome {
    /** The greeting to show. */
    data class Greeted(
        val message: String,
    ) : GreetOutcome

    /** The server refused the name; [message] says what to fix. */
    data class Invalid(
        val message: String,
    ) : GreetOutcome
}

/** The server could not be reached or gave no usable answer. */
class GreetingUnavailableException(
    message: String,
    cause: Throwable? = null,
) : Exception(message, cause)

/** Asks the server for a greeting. */
fun interface GreetingRepository {
    /** Greets [name] (already trimmed). Throws [GreetingUnavailableException] when there is no answer. */
    suspend fun greet(name: String): GreetOutcome
}
