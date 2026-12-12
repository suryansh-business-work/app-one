package com.example.helloworld.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

/** dashapp.cloud brand colours as Material 3 roles. */
private val LightColors =
    lightColorScheme(
        primary = Color(0xFF4A1FB8),
        onPrimary = Color(0xFFFFFFFF),
        primaryContainer = Color(0xFFE9E1FF),
        onPrimaryContainer = Color(0xFF2A0A6B),
        secondary = Color(0xFFC8124A),
        onSecondary = Color(0xFFFFFFFF),
    )

private val DarkColors =
    darkColorScheme(
        primary = Color(0xFFB49CFF),
        onPrimary = Color(0xFF14052F),
        primaryContainer = Color(0xFF2A0A6B),
        onPrimaryContainer = Color(0xFFD6C9FF),
        secondary = Color(0xFFFF6B93),
        onSecondary = Color(0xFF14052F),
    )

/** Spacing on the 8 dp grid, and the widest the content column gets. */
object Spacing {
    val small = 8.dp
    val medium = 16.dp
    val large = 24.dp
    val contentMaxWidth = 480.dp
    val minTouchTarget = 48.dp
}

/** Light or dark theme, following the system unless [darkTheme] says otherwise. */
@Composable
fun HelloTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    MaterialTheme(colorScheme = if (darkTheme) DarkColors else LightColors, content = content)
}
