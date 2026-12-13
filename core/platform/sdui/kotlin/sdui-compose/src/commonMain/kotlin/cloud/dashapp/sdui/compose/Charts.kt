package cloud.dashapp.sdui.compose

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import cloud.dashapp.sdui.Node
import cloud.dashapp.sdui.asText
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull

/** One named line or bar group of a chart. */
data class Series(
    val label: String,
    val data: List<Double>,
)

fun chartSeries(n: Node): List<Series> =
    n.array("series")?.mapNotNull { s ->
        (s as? JsonObject)?.let { o ->
            Series(
                o["label"]?.asText().orEmpty(),
                (o["data"] as? JsonArray)?.map { (it as? JsonPrimitive)?.doubleOrNull ?: 0.0 } ?: emptyList(),
            )
        }
    } ?: emptyList()

/** A spoken summary of the chart for screen readers: "Won: Jan ₹1,000, Feb ₹2,000". */
fun chartSummary(
    labels: List<String>,
    series: List<Series>,
    format: String?,
    currency: String?,
): String =
    series.joinToString("; ") { s ->
        s.label + ": " + labels.indices.joinToString(", ") { i -> "${labels[i]} ${Formats.value(s.data.getOrElse(i) { 0.0 }, format, currency)}" }
    }

@Composable
internal fun ChartNode(n: Node) {
    val p = LocalDashPalette.current
    val labels = n.strings("labels")
    val series = chartSeries(n)
    val format = n.string("format")
    val currency = n.string("currency")
    val line = n.string("kind") == "line"
    val max = series.flatMap { it.data }.maxOrNull()?.takeIf { it > 0 } ?: 1.0
    val colors = p.series
    Column(
        Modifier.fillMaxWidth().testTag("chart").semantics { contentDescription = chartSummary(labels, series, format, currency) },
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(Formats.short(max, currency.takeIf { format == "currency" }), style = MaterialTheme.typography.labelSmall, color = p.textMuted)
        Canvas(Modifier.fillMaxWidth().height(CHART_HEIGHT.dp)) {
            val slots = labels.size.coerceAtLeast(1)
            val slot = size.width / slots
            drawLine(p.border, Offset(0f, size.height), Offset(size.width, size.height), strokeWidth = 1f)
            if (line) {
                series.forEachIndexed { si, s ->
                    val path = Path()
                    s.data.take(slots).forEachIndexed { i, v ->
                        val x = slot * i + slot / 2
                        val y = size.height - (v / max).toFloat() * size.height
                        if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
                        drawCircle(colors[si % colors.size], radius = 3.dp.toPx(), center = Offset(x, y))
                    }
                    drawPath(path, colors[si % colors.size], style = Stroke(width = 2.dp.toPx()))
                }
            } else {
                val groups = series.size.coerceAtLeast(1)
                val bar = slot * BAR_SHARE / groups
                series.forEachIndexed { si, s ->
                    s.data.take(slots).forEachIndexed { i, v ->
                        val h = (v / max).toFloat() * size.height
                        val x = slot * i + slot * (1 - BAR_SHARE) / 2 + bar * si
                        drawRect(colors[si % colors.size], topLeft = Offset(x, size.height - h), size = Size(bar, h))
                    }
                }
            }
        }
        Row(Modifier.fillMaxWidth()) {
            labels.forEach {
                Text(it, style = MaterialTheme.typography.labelSmall, color = p.textMuted, textAlign = TextAlign.Center, modifier = Modifier.weight(1f))
            }
        }
        if (series.size > 1) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                series.forEachIndexed { i, s ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Box(Modifier.size(10.dp).background(colors[i % colors.size], RoundedCornerShape(2.dp)))
                        Text(s.label, style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }
    }
}

private const val CHART_HEIGHT = 160
private const val BAR_SHARE = 0.7f
