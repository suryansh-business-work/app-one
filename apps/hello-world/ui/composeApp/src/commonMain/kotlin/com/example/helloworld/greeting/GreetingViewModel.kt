package com.example.helloworld.greeting

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Everything the greeting screen shows. */
data class GreetingUiState(
    val name: String = "",
    /** A problem found on the device, before asking the server. */
    val nameProblem: NameProblem? = null,
    /** The server's message when it refused the name. */
    val serverProblem: String? = null,
    val loading: Boolean = false,
    val greeting: String? = null,
    /** The last request got no answer; the screen offers Retry. */
    val unavailable: Boolean = false,
)

/** Holds the name the user types and asks the server for the greeting. */
class GreetingViewModel(
    private val repository: GreetingRepository,
) : ViewModel() {
    private val mutableState = MutableStateFlow(GreetingUiState())
    val state: StateFlow<GreetingUiState> = mutableState.asStateFlow()

    fun onNameChange(name: String) {
        mutableState.update { it.copy(name = name, nameProblem = null, serverProblem = null) }
    }

    /** Checks the name, then asks the server. Ignored while a request is running. */
    fun greet() {
        val current = mutableState.value
        if (current.loading) return
        val problem = checkName(current.name)
        if (problem != null) {
            mutableState.update { it.copy(nameProblem = problem) }
            return
        }
        mutableState.update { it.copy(loading = true, unavailable = false, serverProblem = null) }
        viewModelScope.launch {
            val outcome =
                try {
                    repository.greet(current.name.trim())
                } catch (_: GreetingUnavailableException) {
                    null
                }
            mutableState.update { it.after(outcome) }
        }
    }

    /** Sends the same name again after a failure. */
    fun retry() = greet()

    private fun GreetingUiState.after(outcome: GreetOutcome?): GreetingUiState =
        when (outcome) {
            is GreetOutcome.Greeted -> copy(loading = false, greeting = outcome.message)
            is GreetOutcome.Invalid -> copy(loading = false, greeting = null, serverProblem = outcome.message)
            // No answer (null): offer Retry.
            else -> copy(loading = false, greeting = null, unavailable = true)
        }
}
