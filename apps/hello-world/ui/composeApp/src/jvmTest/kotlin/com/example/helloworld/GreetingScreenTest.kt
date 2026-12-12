package com.example.helloworld

import androidx.compose.ui.test.ComposeUiTest
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.v2.runComposeUiTest
import com.example.helloworld.greeting.GreetingRepository
import com.example.helloworld.greeting.GreetingScreen
import com.example.helloworld.greeting.GreetingTags
import com.example.helloworld.greeting.GreetingUiState
import com.example.helloworld.greeting.GreetingViewModel
import com.example.helloworld.greeting.NameProblem
import com.example.helloworld.theme.HelloTheme
import kotlinx.coroutines.CompletableDeferred
import org.koin.core.context.stopKoin
import org.koin.core.module.dsl.viewModelOf
import org.koin.dsl.module
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals

/** The ViewModel updates state on the main dispatcher, so async results are awaited rather than asserted at once. */
@OptIn(ExperimentalTestApi::class)
private fun ComposeUiTest.waitForText(text: String) =
    waitUntil(timeoutMillis = 5_000) { onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }

@OptIn(ExperimentalTestApi::class)
private fun ComposeUiTest.waitForTag(tag: String) =
    waitUntil(timeoutMillis = 5_000) { onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }

@OptIn(ExperimentalTestApi::class)
class GreetingScreenTest {
    private val repository = FakeGreetingRepository()
    private val testModule =
        module {
            single<GreetingRepository> { repository }
            viewModelOf(::GreetingViewModel)
        }

    // App() starts Koin in the global context; each test needs its own instance with its own fake repository.
    @BeforeTest
    fun freshKoin() = stopKoin()

    @AfterTest
    fun stopTestKoin() = stopKoin()

    @Test
    fun greetsTheTypedName() =
        runComposeUiTest {
            setContent { App(listOf(testModule)) }
            onNodeWithTag(GreetingTags.NAME).performTextInput("Asha")
            onNodeWithTag(GreetingTags.GREET).performClick()
            waitForTag(GreetingTags.GREETING)
            onNodeWithText("Hello, Asha!").assertIsDisplayed()
        }

    @Test
    fun greetsTheWorldFromTheKeyboard() =
        runComposeUiTest {
            setContent { App(listOf(testModule)) }
            onNodeWithTag(GreetingTags.NAME).performImeAction()
            waitForText("Hello, World!")
        }

    @Test
    fun showsDeviceAndServerProblemsUnderTheField() =
        runComposeUiTest {
            setContent { App(listOf(testModule)) }
            onNodeWithTag(GreetingTags.NAME).performTextInput("x".repeat(51))
            onNodeWithTag(GreetingTags.GREET).performClick()
            waitForText("Use 50 characters or fewer")
            assertEquals(emptyList(), repository.calls)
        }

    @Test
    fun showsServerRefusal() =
        runComposeUiTest {
            repository.refusal = "Name refused by the server"
            setContent { App(listOf(testModule)) }
            onNodeWithTag(GreetingTags.GREET).performClick()
            waitForText("Name refused by the server")
        }

    @Test
    fun offersRetryWhenUnavailable() =
        runComposeUiTest {
            repository.unavailable = true
            setContent { App(listOf(testModule)) }
            onNodeWithTag(GreetingTags.GREET).performClick()
            waitForTag(GreetingTags.UNAVAILABLE)
            repository.unavailable = false
            onNodeWithTag(GreetingTags.RETRY).performClick()
            waitForText("Hello, World!")
        }

    @Test
    fun showsLoadingAndDisablesGreet() =
        runComposeUiTest {
            repository.gate = CompletableDeferred()
            setContent { App(listOf(testModule)) }
            onNodeWithTag(GreetingTags.GREET).performClick()
            waitForTag(GreetingTags.LOADING)
            onNodeWithTag(GreetingTags.GREET).assertIsNotEnabled()
            repository.gate?.complete(Unit)
            waitForText("Hello, World!")
        }

    @Test
    fun rendersEveryStateInTheDarkTheme() =
        runComposeUiTest {
            setContent {
                HelloTheme(darkTheme = true) {
                    GreetingScreen(
                        state = GreetingUiState(name = "A\tB", nameProblem = NameProblem.ControlCharacters, greeting = "Hello, A!"),
                        onNameChange = {},
                        onGreet = {},
                        onRetry = {},
                    )
                }
            }
            onNodeWithText("Remove special characters such as tabs or line breaks").assertIsDisplayed()
            onNodeWithText("Hello, A!").assertIsDisplayed()
        }
}
