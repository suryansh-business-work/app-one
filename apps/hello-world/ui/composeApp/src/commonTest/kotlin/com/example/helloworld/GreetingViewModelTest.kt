package com.example.helloworld

import com.example.helloworld.greeting.GreetingViewModel
import com.example.helloworld.greeting.NameProblem
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class GreetingViewModelTest {
    private val dispatcher = StandardTestDispatcher()
    private val repository = FakeGreetingRepository()

    @BeforeTest
    fun setUp() = Dispatchers.setMain(dispatcher)

    @AfterTest
    fun tearDown() = Dispatchers.resetMain()

    private fun test(block: suspend TestScope.(GreetingViewModel) -> Unit) = runTest(dispatcher) { block(GreetingViewModel(repository)) }

    @Test
    fun greetsTheTrimmedName() =
        test { vm ->
            vm.onNameChange("  Asha ")
            vm.greet()
            assertTrue(vm.state.value.loading)
            advanceUntilIdle()
            assertEquals(listOf("Asha"), repository.calls)
            assertEquals("Hello, Asha!", vm.state.value.greeting)
            assertFalse(vm.state.value.loading)
        }

    @Test
    fun greetsTheWorldWithoutAName() =
        test { vm ->
            vm.greet()
            advanceUntilIdle()
            assertEquals("Hello, World!", vm.state.value.greeting)
        }

    @Test
    fun stopsBadNamesOnTheDeviceAndClearsTheProblemOnEdit() =
        test { vm ->
            vm.onNameChange("x".repeat(51))
            vm.greet()
            assertEquals(NameProblem.TooLong, vm.state.value.nameProblem)
            assertTrue(repository.calls.isEmpty())
            vm.onNameChange("x")
            assertNull(vm.state.value.nameProblem)
        }

    @Test
    fun showsTheServerRefusal() =
        test { vm ->
            repository.refusal = "Use 50 characters or fewer"
            vm.greet()
            advanceUntilIdle()
            assertEquals("Use 50 characters or fewer", vm.state.value.serverProblem)
            assertNull(vm.state.value.greeting)
        }

    @Test
    fun offersRetryWhenTheServerIsUnavailable() =
        test { vm ->
            repository.unavailable = true
            vm.greet()
            advanceUntilIdle()
            assertTrue(vm.state.value.unavailable)
            repository.unavailable = false
            vm.retry()
            assertFalse(vm.state.value.unavailable)
            advanceUntilIdle()
            assertEquals("Hello, World!", vm.state.value.greeting)
        }

    @Test
    fun ignoresGreetWhileLoading() =
        test { vm ->
            repository.gate = CompletableDeferred()
            vm.greet()
            advanceUntilIdle()
            vm.greet()
            repository.gate?.complete(Unit)
            advanceUntilIdle()
            assertEquals(1, repository.calls.size)
        }
}
