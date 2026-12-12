package com.example.helloworld

import com.example.helloworld.greeting.MAX_NAME_LENGTH
import com.example.helloworld.greeting.NameProblem
import com.example.helloworld.greeting.checkName
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class NameRulesTest {
    @Test
    fun acceptsEmptyAndOrdinaryNames() {
        assertNull(checkName(""))
        assertNull(checkName("   "))
        assertNull(checkName("Asha"))
        assertNull(checkName("  " + "a".repeat(MAX_NAME_LENGTH) + "  "))
    }

    @Test
    fun rejectsLongNames() {
        assertEquals(NameProblem.TooLong, checkName("a".repeat(MAX_NAME_LENGTH + 1)))
    }

    @Test
    fun rejectsControlCharacters() {
        assertEquals(NameProblem.ControlCharacters, checkName("A\tB"))
        assertEquals(NameProblem.ControlCharacters, checkName("A\u0000"))
    }
}
