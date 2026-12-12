package com.example.helloworld.greeting

/** Longest name the server accepts, after trimming. */
const val MAX_NAME_LENGTH = 50

/** Why a name cannot be sent. */
enum class NameProblem { TooLong, ControlCharacters }

/**
 * Mirrors the server's rules so the user sees mistakes before a round trip: the name is trimmed, may be empty,
 * has at most [MAX_NAME_LENGTH] characters and no control characters. Returns `null` when the name is fine.
 */
fun checkName(raw: String): NameProblem? {
    val name = raw.trim()
    return when {
        name.length > MAX_NAME_LENGTH -> NameProblem.TooLong
        name.any(Char::isISOControl) -> NameProblem.ControlCharacters
        else -> null
    }
}
