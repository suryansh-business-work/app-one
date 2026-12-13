package cloud.dashapp.sdui.compose

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import cloud.dashapp.sdui.Actions
import cloud.dashapp.sdui.Node
import cloud.dashapp.sdui.Tone
import cloud.dashapp.sdui.asText
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull

internal fun Node.gapDp(default: Int) = (int("gap") ?: default).dp

@Composable
internal fun ColumnNode(
    n: Node,
    s: RenderScope,
) {
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(n.gapDp(16))) { RenderChildren(n, s) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun RowNode(
    n: Node,
    s: RenderScope,
) {
    val gap = Arrangement.spacedBy(n.gapDp(8))
    if (n.bool("wrap") == true) {
        FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = gap, verticalArrangement = gap) {
            n.children.forEach { Box(Modifier.padding(bottom = 0.dp)) { Render(it, s) } }
        }
        return
    }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = gap, verticalAlignment = Alignment.CenterVertically) {
        n.children.forEach { child ->
            val m = if (child.bool("grow") == true) Modifier.weight(1f) else Modifier
            Box(m) { Render(child, s) }
        }
    }
}

/** As many equal columns as fit at `min` dp each. */
@Composable
internal fun GridNode(
    n: Node,
    s: RenderScope,
) {
    val gap = n.gapDp(12)
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val columns = gridColumns(maxWidth.value, (n.int("min") ?: DEFAULT_MIN).toFloat(), gap.value)
        Column(verticalArrangement = Arrangement.spacedBy(gap)) {
            n.children.chunked(columns).forEach { line ->
                Row(horizontalArrangement = Arrangement.spacedBy(gap)) {
                    line.forEach { Box(Modifier.weight(1f)) { Render(it, s) } }
                    repeat(columns - line.size) { Spacer(Modifier.weight(1f)) }
                }
            }
        }
    }
}

private const val DEFAULT_MIN = 200

/** Columns of [min] width (plus [gap] between them) that fit in [width]; at least one. */
fun gridColumns(
    width: Float,
    min: Float,
    gap: Float,
): Int = (((width + gap) / (min + gap)).toInt()).coerceAtLeast(1)

@Composable
internal fun Panel(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    val p = LocalDashPalette.current
    val m = if (onClick != null) modifier.clickable(onClick = onClick) else modifier
    Surface(
        modifier = m.fillMaxWidth(),
        shape = RoundedCornerShape(8.dp),
        color = p.card,
        border = BorderStroke(1.dp, p.border),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) { content() }
    }
}

@Composable
internal fun CardNode(
    n: Node,
    s: RenderScope,
) {
    Panel {
        n.string("title")?.let { Text(it, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold) }
        RenderChildren(n, s)
    }
}

@Composable
internal fun SectionNode(
    n: Node,
    s: RenderScope,
) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                n.string("title").orEmpty(),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f),
            )
            n.nodes("actions").forEach { Render(it, s) }
        }
        RenderChildren(n, s)
    }
}

@Composable
internal fun textStyle(style: String?): TextStyle {
    val t = MaterialTheme.typography
    return when (style) {
        "title" -> t.titleLarge.copy(fontWeight = FontWeight.Bold)
        "heading", "subtitle" -> t.titleMedium.copy(fontWeight = FontWeight.SemiBold)
        "caption" -> t.bodySmall
        "label" -> t.labelMedium
        "mono" -> t.bodySmall.copy(fontFamily = FontFamily.Monospace)
        else -> t.bodyMedium
    }
}

@Composable
internal fun TextNode(n: Node) {
    val p = LocalDashPalette.current
    val style = n.string("style")
    Text(
        n.string("text").orEmpty(),
        style = textStyle(style),
        color = if (style == "caption") p.textMuted else p.text,
    )
}

@Composable
fun ToneBadge(
    text: String,
    tone: String?,
) {
    val c = LocalDashPalette.current.tone(tone)
    Text(
        text,
        style = MaterialTheme.typography.labelSmall,
        fontWeight = FontWeight.SemiBold,
        color = c,
        modifier =
            Modifier
                .background(c.copy(alpha = SOFT), RoundedCornerShape(4.dp))
                .padding(horizontal = 6.dp, vertical = 2.dp),
    )
}

internal const val SOFT = 0.12f

@Composable
internal fun BadgeNode(n: Node) = ToneBadge(n.string("text").orEmpty(), n.string("tone"))

@Composable
internal fun KpiNode(
    n: Node,
    s: RenderScope,
) {
    val p = LocalDashPalette.current
    val tone = n.string("tone")
    Panel(Modifier.testTag("kpi:${n.string("label")}"), onClick = s.onClick(n.actions("onClick"))) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(n.string("label").orEmpty(), style = MaterialTheme.typography.labelMedium, color = p.textMuted)
            Text(
                n.string("value").orEmpty(),
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold,
                color = if (tone == null || tone == Tone.NEUTRAL) p.text else p.tone(tone),
            )
            n.string("hint")?.takeIf { it.isNotEmpty() }?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = p.textMuted)
            }
        }
    }
}

@Composable
internal fun ProgressNode(n: Node) {
    val v = (n.double("value") ?: 0.0).toFloat().coerceIn(0f, 1f)
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        LinearProgressIndicator(progress = { v }, modifier = Modifier.fillMaxWidth())
        n.string("label")?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = LocalDashPalette.current.textMuted) }
    }
}

@Composable
internal fun KeyValueNode(n: Node) {
    val p = LocalDashPalette.current
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        n.array("items")?.forEach { item ->
            val o = item as? JsonObject ?: return@forEach
            Row(Modifier.fillMaxWidth()) {
                Text(o["label"]?.asText().orEmpty(), color = p.textMuted, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(2f))
                Text(o["value"]?.asText().orEmpty(), color = p.text, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(3f))
            }
        }
    }
}

@Composable
internal fun FunnelNode(n: Node) {
    val p = LocalDashPalette.current
    val steps = n.array("steps")?.mapNotNull { it as? JsonObject } ?: emptyList()
    val max = steps.maxOfOrNull { (it["value"] as? JsonPrimitive)?.doubleOrNull ?: 0.0 }?.takeIf { it > 0 } ?: 1.0
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        steps.forEach { step ->
            val v = (step["value"] as? JsonPrimitive)?.doubleOrNull ?: 0.0
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(step["label"]?.asText().orEmpty(), style = MaterialTheme.typography.bodySmall, modifier = Modifier.width(96.dp))
                Box(Modifier.weight(1f)) {
                    Box(
                        Modifier
                            .fillMaxWidth((v / max).toFloat().coerceIn(MIN_BAR, 1f))
                            .height(20.dp)
                            .background(p.accent.copy(alpha = 0.8f), RoundedCornerShape(4.dp)),
                    )
                }
                Text(
                    Formats.grouped(v) + (step["note"]?.asText()?.takeIf { it.isNotEmpty() }?.let { " · $it" } ?: ""),
                    style = MaterialTheme.typography.bodySmall,
                    color = p.textSecondary,
                    modifier = Modifier.padding(start = 8.dp),
                )
            }
        }
    }
}

private const val MIN_BAR = 0.02f

@Composable
internal fun TimelineNode(
    n: Node,
    s: RenderScope,
) {
    val p = LocalDashPalette.current
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        n.array("items")?.forEach { item ->
            val o = item as? JsonObject ?: return@forEach
            val done = (o["done"] as? JsonPrimitive)?.booleanOrNull == true
            val tone = o["tone"]?.asText()
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(12.dp)
                        .background(if (done) p.success else p.tone(tone).copy(alpha = 0.5f), CircleShape),
                )
                Column(Modifier.weight(1f).padding(start = 12.dp)) {
                    Text(o["title"]?.asText().orEmpty(), style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
                    o["subtitle"]?.asText()?.takeIf { it.isNotEmpty() }?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = p.textMuted)
                    }
                }
                o["actionLabel"]?.asText()?.takeIf { it.isNotEmpty() }?.let { label ->
                    val click = s.onClick(o["onClick"]?.let { Actions.parse(it) } ?: emptyList())
                    TextButton(onClick = { click?.invoke() }) { Text(label) }
                }
            }
        }
    }
}

@Composable
internal fun BannerNode(n: Node) {
    val c = LocalDashPalette.current.tone(n.string("tone"))
    Surface(
        color = c.copy(alpha = SOFT),
        shape = RoundedCornerShape(6.dp),
        border = BorderStroke(1.dp, c.copy(alpha = 0.3f)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Text(n.string("text").orEmpty(), color = LocalDashPalette.current.text, modifier = Modifier.padding(12.dp), style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
internal fun EmptyNode(n: Node) {
    val p = LocalDashPalette.current
    Column(Modifier.fillMaxWidth().padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Text(n.string("title").orEmpty(), style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.Center)
        n.string("text")?.let { Text(it, color = p.textMuted, style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center) }
    }
}

@Composable
internal fun DividerNode() = HorizontalDivider(color = LocalDashPalette.current.border)
