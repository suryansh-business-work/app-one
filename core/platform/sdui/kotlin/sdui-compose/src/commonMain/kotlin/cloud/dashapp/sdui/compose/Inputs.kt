package cloud.dashapp.sdui.compose

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import cloud.dashapp.sdui.Node
import cloud.dashapp.sdui.asText
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** (value, label) pairs of an `options` array. */
fun options(n: Node): List<Pair<String, String>> =
    n.array("options")?.mapNotNull { o ->
        (o as? JsonObject)?.let { (it["value"]?.asText() ?: "") to (it["label"]?.asText() ?: "") }
    } ?: emptyList()

/** The field error at `field` of the `errors` signal, if any. */
@Composable
internal fun RenderScope.fieldError(n: Node): String? {
    val errors = value(n.string("errors")) as? JsonObject ?: return null
    return n.string("field")?.let { errors[it]?.asText() }?.takeIf { it.isNotEmpty() }
}

@Composable
internal fun TextFieldNode(
    n: Node,
    s: RenderScope,
) {
    val bind = n.string("bind") ?: return
    val text = s.value(bind).asText()
    val error = s.fieldError(n)
    val type = n.string("inputType")
    val multiline = n.bool("multiline") == true
    OutlinedTextField(
        value = text,
        onValueChange = { s.store[bind] = JsonPrimitive(it) },
        label = { Text(n.string("label").orEmpty()) },
        placeholder = if (type == "date") ({ Text("YYYY-MM-DD") }) else n.string("placeholder")?.let { p -> { Text(p) } },
        isError = error != null,
        supportingText = error?.let { e -> { Text(e) } },
        singleLine = !multiline,
        minLines = if (multiline) MULTILINE_ROWS else 1,
        keyboardOptions =
            KeyboardOptions(
                keyboardType =
                    when (type) {
                        "number" -> KeyboardType.Decimal
                        "email" -> KeyboardType.Email
                        else -> KeyboardType.Text
                    },
            ),
        modifier = Modifier.fillMaxWidth().testTag("field:$bind"),
    )
}

private const val MULTILINE_ROWS = 3

/** A labelled drop-down; [selected] is the value, [onPick] receives the chosen value. */
@Composable
fun Picker(
    label: String,
    choices: List<Pair<String, String>>,
    selected: String,
    tag: String,
    error: String? = null,
    onPick: (String) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    val p = LocalDashPalette.current
    Box {
        OutlinedButton(onClick = { open = true }, modifier = Modifier.testTag(tag)) {
            val shown = choices.firstOrNull { it.first == selected }?.second ?: selected
            Text("$label: $shown", color = if (error != null) p.error else p.text)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            choices.forEach { (v, l) ->
                DropdownMenuItem(text = { Text(l) }, onClick = {
                    open = false
                    onPick(v)
                })
            }
        }
    }
    error?.let { Text(it, color = p.error, style = MaterialTheme.typography.bodySmall) }
}

@Composable
internal fun SelectNode(
    n: Node,
    s: RenderScope,
) {
    val bind = n.string("bind") ?: return
    Column {
        Picker(n.string("label").orEmpty(), options(n), s.value(bind).asText(), "select:$bind", s.fieldError(n)) {
            s.store[bind] = JsonPrimitive(it)
        }
    }
}

@Composable
internal fun ButtonNode(
    n: Node,
    s: RenderScope,
) {
    val p = LocalDashPalette.current
    val busy = s.value(n.string("busy")).let { it is JsonPrimitive && it.content == "true" }
    val enabled = s.holds(n.condition("enabledWhen")) && !busy
    val click = s.onClick(n.actions("onClick")) ?: {}
    val label = n.string("label").orEmpty()
    val content: @Composable () -> Unit = {
        if (busy) CircularProgressIndicator(Modifier.size(16.dp).padding(end = 4.dp), strokeWidth = 2.dp)
        Text(label)
    }
    val m = Modifier.testTag("button:$label")
    when (n.string("variant")) {
        "secondary" -> OutlinedButton(onClick = click, enabled = enabled, modifier = m) { content() }
        "text" -> TextButton(onClick = click, enabled = enabled, modifier = m) { content() }
        "danger" ->
            Button(
                onClick = click,
                enabled = enabled,
                modifier = m,
                colors = ButtonDefaults.buttonColors(containerColor = p.error, contentColor = Color.White),
            ) { content() }
        else ->
            Button(
                onClick = click,
                enabled = enabled,
                modifier = m,
                colors = ButtonDefaults.buttonColors(containerColor = p.button, contentColor = p.onButton),
            ) { content() }
    }
}

@Composable
internal fun TabsNode(
    n: Node,
    s: RenderScope,
) {
    val bind = n.string("bind") ?: return
    val p = LocalDashPalette.current
    val current = s.value(bind).asText()
    Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        n.array("tabs")?.forEach { t ->
            val o = t as? JsonObject ?: return@forEach
            val id = o["id"]?.asText().orEmpty()
            val on = id == current
            Column(
                Modifier
                    .testTag("tab:$id")
                    .clickable { s.store[bind] = JsonPrimitive(id) }
                    .padding(horizontal = 12.dp, vertical = 8.dp),
            ) {
                Text(
                    o["label"]?.asText().orEmpty(),
                    color = if (on) p.text else p.textMuted,
                    fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal,
                )
                Box(
                    Modifier
                        .padding(top = 6.dp)
                        .height(2.dp)
                        .fillMaxWidth()
                        .then(if (on) Modifier.background(p.accent) else Modifier),
                )
            }
        }
    }
}


@Composable
internal fun LinkNode(
    n: Node,
    s: RenderScope,
) {
    val click = s.onClick(n.actions("onClick"))
    Text(
        n.string("text").orEmpty(),
        color = LocalDashPalette.current.accentText,
        fontWeight = FontWeight.Medium,
        modifier = Modifier.clickable(enabled = click != null) { click?.invoke() }.padding(vertical = 4.dp),
    )
}
