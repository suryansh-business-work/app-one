package com.example.helloworld.greeting

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.helloworld.resources.Res
import com.example.helloworld.resources.error_control
import com.example.helloworld.resources.error_too_long
import com.example.helloworld.resources.error_unavailable
import com.example.helloworld.resources.greet
import com.example.helloworld.resources.greeting_loading
import com.example.helloworld.resources.name_hint
import com.example.helloworld.resources.name_label
import com.example.helloworld.resources.retry
import com.example.helloworld.resources.title
import com.example.helloworld.theme.Spacing
import org.jetbrains.compose.resources.stringResource
import org.koin.compose.viewmodel.koinViewModel

/** The greeting screen with its ViewModel from Koin. */
@Composable
fun GreetingRoute(viewModel: GreetingViewModel = koinViewModel()) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    GreetingScreen(
        state = state,
        onNameChange = viewModel::onNameChange,
        onGreet = viewModel::greet,
        onRetry = viewModel::retry,
    )
}

/** Stateless greeting screen: a name field, the Greet button and the answer. */
@Composable
fun GreetingScreen(
    state: GreetingUiState,
    onNameChange: (String) -> Unit,
    onGreet: () -> Unit,
    onRetry: () -> Unit,
) {
    Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Box(modifier = Modifier.fillMaxSize().safeDrawingPadding(), contentAlignment = Alignment.Center) {
            Column(
                modifier = Modifier.widthIn(max = Spacing.contentMaxWidth).fillMaxWidth().padding(Spacing.large),
                verticalArrangement = Arrangement.spacedBy(Spacing.medium),
            ) {
                Text(
                    text = stringResource(Res.string.title),
                    style = MaterialTheme.typography.headlineMedium,
                    modifier = Modifier.semantics { heading() },
                )
                NameField(state = state, onNameChange = onNameChange, onGreet = onGreet)
                Button(
                    onClick = onGreet,
                    enabled = !state.loading,
                    modifier = Modifier.fillMaxWidth().heightIn(min = Spacing.minTouchTarget).testTag(GreetingTags.GREET),
                ) {
                    Text(stringResource(Res.string.greet))
                }
                Answer(state = state, onRetry = onRetry)
            }
        }
    }
}

@Composable
private fun NameField(
    state: GreetingUiState,
    onNameChange: (String) -> Unit,
    onGreet: () -> Unit,
) {
    val error = state.serverProblem ?: state.nameProblem?.let { stringResource(it.messageRes()) }
    OutlinedTextField(
        value = state.name,
        onValueChange = onNameChange,
        label = { Text(stringResource(Res.string.name_label)) },
        supportingText = { Text(error ?: stringResource(Res.string.name_hint)) },
        isError = error != null,
        singleLine = true,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
        keyboardActions = KeyboardActions(onDone = { onGreet() }),
        modifier = Modifier.fillMaxWidth().testTag(GreetingTags.NAME),
    )
}

@Composable
private fun Answer(
    state: GreetingUiState,
    onRetry: () -> Unit,
) {
    when {
        state.loading -> {
            Text(
                text = stringResource(Res.string.greeting_loading),
                modifier = Modifier.testTag(GreetingTags.LOADING).semantics { liveRegion = LiveRegionMode.Polite },
            )
        }

        state.unavailable -> {
            Text(
                text = stringResource(Res.string.error_unavailable),
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.testTag(GreetingTags.UNAVAILABLE).semantics { liveRegion = LiveRegionMode.Polite },
            )
            TextButton(
                onClick = onRetry,
                modifier = Modifier.heightIn(min = Spacing.minTouchTarget).testTag(GreetingTags.RETRY),
            ) {
                Text(stringResource(Res.string.retry))
            }
        }

        state.greeting != null -> {
            Text(
                text = state.greeting,
                style = MaterialTheme.typography.displaySmall,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.testTag(GreetingTags.GREETING).semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
    }
}

private fun NameProblem.messageRes() = if (this == NameProblem.TooLong) Res.string.error_too_long else Res.string.error_control
