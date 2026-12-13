package cloud.dashapp.client

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.width
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import cloud.dashapp.sdui.compose.LocalDashPalette

/** The red of the logo's speed lines (the website's logo, not the theme accent). */
val TrailRed = Color(0xFFF82C2E)

/** The light-mode ink of the logo's pixels. */
val LogoInk = Color(0xFF171717)

/** True when the device asks for less motion: the logo then stands still. */
val LocalReducedMotion = compositionLocalOf { false }

/** Milliseconds since the composable appeared, ticking every frame; 0 while [running] is false. */
@Composable
private fun frameTime(running: Boolean): Long {
    val time by produceState(0L, running) {
        if (!running) return@produceState
        val start = withFrameMillis { it }
        while (true) {
            withFrameMillis { value = it - start }
        }
    }
    return time
}

/**
 * The DashApp pixel cloud, drawn from [PixelCloud]. [ink] defaults to the theme's text colour in dark mode (the
 * website's #171717 would vanish on the dark page).
 */
@Composable
fun DashAppLogo(
    modifier: Modifier = Modifier,
    animated: Boolean = true,
    ink: Color = if (LocalDashPalette.current.dark) LocalDashPalette.current.text else LogoInk,
    trail: Color = TrailRed,
) {
    val time = frameTime(animated && !LocalReducedMotion.current)
    Canvas(modifier.aspectRatio(PixelCloud.WIDTH / PixelCloud.HEIGHT).semantics { contentDescription = "DashApp" }.testTag("logo")) {
        val unit = size.width / PixelCloud.WIDTH
        val square = Size(PixelCloud.PIXEL * unit, PixelCloud.PIXEL * unit)
        PixelCloud.pixels.forEach { p ->
            drawRect(ink, Offset(p.x * unit, p.y * unit), square, alpha = PixelCloud.pixelOpacity(p, time))
        }
        PixelCloud.trails.forEach { t ->
            val (shift, alpha) = PixelCloud.trail(t, time)
            drawRect(trail, Offset(shift * unit, t.y * unit), Size(t.length * unit, PixelCloud.PIXEL * unit), alpha = alpha)
        }
    }
}

/** "dashapp.cloud" as on the website: the dot in the accent, "cloud" quieter. */
@Composable
fun Wordmark(modifier: Modifier = Modifier) {
    val p = LocalDashPalette.current
    Text(
        buildAnnotatedString {
            withStyle(SpanStyle(color = p.text, fontWeight = FontWeight.Bold)) { append("dashapp") }
            withStyle(SpanStyle(color = p.accent, fontWeight = FontWeight.Bold)) { append(".") }
            withStyle(SpanStyle(color = p.textSecondary, fontWeight = FontWeight.Medium)) { append("cloud") }
        },
        style = MaterialTheme.typography.headlineSmall,
        modifier = modifier,
    )
}

/** The launch screen: the animated cloud and the wordmark, while the saved session is restored. */
@Composable
fun SplashScreen(logoWidth: Dp = 168.dp) {
    Column(
        Modifier.fillMaxSize().testTag("splash"),
        verticalArrangement = Arrangement.spacedBy(20.dp, Alignment.CenterVertically),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        DashAppLogo(Modifier.width(logoWidth))
        Wordmark()
    }
}
