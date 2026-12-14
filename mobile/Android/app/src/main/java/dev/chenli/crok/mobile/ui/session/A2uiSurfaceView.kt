package dev.chenli.crok.mobile.ui.session

import android.content.Intent
import android.graphics.BitmapFactory
import androidx.core.net.toUri
import java.util.Locale
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.automirrored.rounded.ArrowForward
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CalendarToday
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Mail
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.OpenInNew
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.VolumeUp
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Slider
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.chenli.crok.mobile.logic.A2uiActionPayload
import dev.chenli.crok.mobile.logic.A2uiComponent
import dev.chenli.crok.mobile.logic.A2uiParser
import dev.chenli.crok.mobile.logic.A2uiPointer
import dev.chenli.crok.mobile.logic.A2uiSurfaceSnapshot
import dev.chenli.crok.mobile.logic.TranscriptItem
import dev.chenli.crok.mobile.ui.theme.CrokTheme
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonPrimitive

private const val MAX_RENDER_DEPTH = 24

@Composable
fun A2uiSurfaceCard(
    item: TranscriptItem.A2ui,
    onAction: (A2uiActionPayload) -> Unit,
) {
    val snapshot = remember(item.payloadJson) { A2uiParser.parseSnapshot(item.payloadJson) }
        ?: return
    val colors = CrokTheme.colors
    if (snapshot.deleted) {
        val label = snapshot.title?.takeIf { it.isNotBlank() } ?: item.title ?: snapshot.surfaceId
        Column(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 10.dp, vertical = 4.dp),
        ) {
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, colors.divider, RoundedCornerShape(12.dp)),
                shape = RoundedCornerShape(12.dp),
                color = colors.card.copy(alpha = 0.7f),
            ) {
                Text(
                    text = "UI closed: $label",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textSecondary,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                )
            }
        }
        return
    }

    var dataModel by remember(snapshot.surfaceId, item.payloadJson) {
        mutableStateOf(snapshot.dataModel)
    }
    var lastAction by remember(snapshot.surfaceId) { mutableStateOf<String?>(null) }
    val context = LocalContext.current

    fun dispatchAction(component: A2uiComponent, scopePrefix: String?) {
        val actionObj = component.prop("action") as? JsonObject ?: return
        val eventObj = actionObj["event"] as? JsonObject
        val funcObj = actionObj["functionCall"] as? JsonObject

        if (funcObj != null) {
            val call = (funcObj["call"] ?: funcObj["@call"])?.jsonPrimitive?.contentOrNull
            if (call == "openUrl") {
                val url = A2uiPointer.resolveString((funcObj["args"] as? JsonObject)?.get("url"), dataModel, scopePrefix)
                if (A2uiPointer.isSafeUrl(url)) {
                    runCatching {
                        context.startActivity(Intent(Intent.ACTION_VIEW, url.toUri()))
                    }
                    lastAction = "openUrl"
                }
            }
            return
        }

        if (eventObj != null) {
            // Validate all surface components with @checks before dispatching action.
            for (comp in snapshot.components.values) {
                val errs = A2uiPointer.evaluateChecks(comp.prop("@checks") ?: comp.prop("checks"), dataModel, scopePrefix)
                if (errs.isNotEmpty()) return
            }
            val name = eventObj["name"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() } ?: return
            val resolvedCtx = A2uiPointer.resolveActionContext(eventObj["context"], dataModel, scopePrefix)
            lastAction = name
            onAction(
                A2uiActionPayload(
                    surfaceId = snapshot.surfaceId,
                    actionName = name,
                    sourceComponentId = component.id,
                    contextJson = resolvedCtx?.toString(),
                    dataModelJson = dataModel.toString(),
                ),
            )
            return
        }
    }

    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 10.dp, vertical = 6.dp),
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth()
                .border(1.dp, colors.divider, RoundedCornerShape(16.dp)),
            shape = RoundedCornerShape(16.dp),
            color = colors.card,
            tonalElevation = 1.dp,
        ) {
            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.AutoAwesome,
                        contentDescription = null,
                        tint = colors.accent,
                        modifier = Modifier.size(16.dp),
                    )
                    Text(
                        text = snapshot.title?.takeIf { it.isNotBlank() } ?: item.title ?: "Interactive UI",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = colors.textPrimary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        text = "A2UI",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = colors.accent,
                        modifier = Modifier
                            .clip(RoundedCornerShape(999.dp))
                            .background(colors.accent.copy(alpha = 0.12f))
                            .padding(horizontal = 7.dp, vertical = 2.dp),
                    )
                }

                val rootId = snapshot.rootId
                if (rootId != null) {
                    A2uiNode(
                        snapshot = snapshot,
                        nodeId = rootId,
                        dataModel = dataModel,
                        onDataChange = { path, value ->
                            dataModel = A2uiPointer.set(dataModel, path, value)
                        },
                        onAction = { comp, scope -> dispatchAction(comp, scope) },
                        scopePrefix = null,
                        depth = 0,
                    )
                }

                lastAction?.let { actionName ->
                    Text(
                        text = "Sent action: $actionName",
                        style = MaterialTheme.typography.labelSmall,
                        color = colors.textSecondary,
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun A2uiNode(
    snapshot: A2uiSurfaceSnapshot,
    nodeId: String,
    dataModel: JsonObject,
    onDataChange: (String, JsonElement) -> Unit,
    onAction: (A2uiComponent, String?) -> Unit,
    scopePrefix: String?,
    depth: Int,
) {
    if (depth > MAX_RENDER_DEPTH) return
    val comp = snapshot.components[nodeId] ?: return
    val colors = CrokTheme.colors

    when (comp.component) {
        "Column" -> {
            val alignment = when (comp.prop("align")?.jsonPrimitive?.contentOrNull) {
                "center" -> Alignment.CenterHorizontally
                "end" -> Alignment.End
                else -> Alignment.Start
            }
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = alignment,
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                A2uiChildren(comp.prop("children"), snapshot, dataModel, onDataChange, onAction, scopePrefix, depth)
            }
        }

        "Row" -> {
            val arrangement = when (comp.prop("justify")?.jsonPrimitive?.contentOrNull) {
                "center" -> Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally)
                "end" -> Arrangement.spacedBy(8.dp, Alignment.End)
                "spaceBetween" -> Arrangement.SpaceBetween
                else -> Arrangement.spacedBy(8.dp)
            }
            val verticalAlign = when (comp.prop("align")?.jsonPrimitive?.contentOrNull) {
                "start" -> Alignment.Top
                "end" -> Alignment.Bottom
                else -> Alignment.CenterVertically
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = arrangement,
                verticalAlignment = verticalAlign,
            ) {
                A2uiChildren(comp.prop("children"), snapshot, dataModel, onDataChange, onAction, scopePrefix, depth)
            }
        }

        "List" -> {
            val horizontal = comp.prop("direction")?.jsonPrimitive?.contentOrNull == "horizontal"
            if (horizontal) {
                FlowRow(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    A2uiChildren(comp.prop("children"), snapshot, dataModel, onDataChange, onAction, scopePrefix, depth)
                }
            } else {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    A2uiChildren(comp.prop("children"), snapshot, dataModel, onDataChange, onAction, scopePrefix, depth)
                }
            }
        }

        "Card" -> {
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .border(1.dp, colors.divider, RoundedCornerShape(12.dp)),
                shape = RoundedCornerShape(12.dp),
                color = colors.card.copy(alpha = 0.7f),
                tonalElevation = 2.dp,
            ) {
                Box(Modifier.padding(12.dp)) {
                    val childId = comp.prop("child")?.jsonPrimitive?.contentOrNull
                    if (childId != null) {
                        A2uiNode(snapshot, childId, dataModel, onDataChange, onAction, scopePrefix, depth + 1)
                    } else {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            A2uiChildren(comp.prop("children"), snapshot, dataModel, onDataChange, onAction, scopePrefix, depth)
                        }
                    }
                }
            }
        }

        "Tabs" -> {
            val tabs = (comp.prop("tabs") as? JsonArray)?.mapNotNull { it as? JsonObject }.orEmpty()
            var selectedIndex by remember(comp.id) { mutableIntStateOf(0) }
            if (tabs.isNotEmpty()) {
                val safeIndex = selectedIndex.coerceIn(0, tabs.lastIndex)
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    ScrollableTabRow(selectedTabIndex = safeIndex, edgePadding = 0.dp) {
                        tabs.forEachIndexed { idx, tab ->
                            val title = A2uiPointer.resolveString(tab["title"], dataModel, scopePrefix)
                            Tab(
                                selected = safeIndex == idx,
                                onClick = { selectedIndex = idx },
                                text = { Text(title.ifBlank { "Tab ${idx + 1}" }, maxLines = 1) },
                            )
                        }
                    }
                    val childId = tabs[safeIndex]["child"]?.jsonPrimitive?.contentOrNull
                    if (childId != null) {
                        A2uiNode(snapshot, childId, dataModel, onDataChange, onAction, scopePrefix, depth + 1)
                    }
                }
            }
        }

        "Divider" -> {
            HorizontalDivider(
                modifier = Modifier.padding(vertical = 4.dp),
                color = colors.divider,
            )
        }

        "Modal" -> {
            var open by remember(comp.id) { mutableStateOf(false) }
            val triggerId = comp.prop("trigger")?.jsonPrimitive?.contentOrNull
            val contentId = comp.prop("content")?.jsonPrimitive?.contentOrNull
            if (triggerId != null) {
                Box(Modifier.clickable { open = true }) {
                    A2uiNode(snapshot, triggerId, dataModel, onDataChange, onAction, scopePrefix, depth + 1)
                }
            }
            if (open && contentId != null) {
                AlertDialog(
                    onDismissRequest = { open = false },
                    confirmButton = {
                        TextButton(onClick = { open = false }) { Text("Close") }
                    },
                    text = {
                        A2uiNode(snapshot, contentId, dataModel, onDataChange, onAction, scopePrefix, depth + 1)
                    },
                )
            }
        }

        "Text" -> {
            val text = A2uiPointer.resolveString(comp.prop("text"), dataModel, scopePrefix)
            val variant = comp.prop("variant")?.jsonPrimitive?.contentOrNull ?: "body"
            val style = when (variant) {
                "h1" -> MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.Bold)
                "h2" -> MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.SemiBold)
                "h3" -> MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.SemiBold)
                "h4" -> MaterialTheme.typography.titleSmall.copy(fontWeight = FontWeight.SemiBold)
                "h5" -> MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.SemiBold)
                "caption" -> MaterialTheme.typography.bodySmall
                else -> MaterialTheme.typography.bodyMedium
            }
            val color = if (variant == "caption") colors.textSecondary else colors.textPrimary
            Text(text = formatInlineMarkdown(text), style = style, color = color)
        }

        "Image" -> {
            val url = A2uiPointer.resolveString(comp.prop("url"), dataModel, scopePrefix)
            if (A2uiPointer.isSafeUrl(url)) {
                val fit = when (comp.prop("fit")?.jsonPrimitive?.contentOrNull) {
                    "contain" -> ContentScale.Fit
                    "fill" -> ContentScale.FillBounds
                    else -> ContentScale.Crop
                }
                A2uiRemoteImage(url = url, contentScale = fit)
            }
        }

        "Icon" -> {
            val name = A2uiPointer.resolveString(comp.prop("name"), dataModel, scopePrefix)
            Icon(
                imageVector = a2uiIconVector(name),
                contentDescription = name.ifBlank { null },
                tint = colors.textPrimary,
                modifier = Modifier.size(20.dp),
            )
        }

        "Video", "AudioPlayer" -> {
            val url = A2uiPointer.resolveString(comp.prop("url"), dataModel, scopePrefix)
            val desc = A2uiPointer.resolveString(comp.prop("description"), dataModel, scopePrefix)
            val context = LocalContext.current
            if (A2uiPointer.isSafeUrl(url)) {
                OutlinedButton(
                    onClick = {
                        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, url.toUri())) }
                    },
                ) {
                    Icon(
                        imageVector = if (comp.component == "Video") Icons.Rounded.PlayArrow else Icons.Rounded.VolumeUp,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(Modifier.width(6.dp))
                    Text(desc.ifBlank { if (comp.component == "Video") "Open video" else "Open audio" })
                }
            }
        }

        "Button" -> {
            val variant = comp.prop("variant")?.jsonPrimitive?.contentOrNull ?: "default"
            val checks = A2uiPointer.evaluateChecks(comp.prop("@checks") ?: comp.prop("checks"), dataModel, scopePrefix)
            val enabled = checks.isEmpty()
            val childId = comp.prop("child")?.jsonPrimitive?.contentOrNull
            val labelFallback = A2uiPointer.resolveString(comp.prop("label"), dataModel, scopePrefix).ifBlank { "Action" }
            val onClick = { onAction(comp, scopePrefix) }
            val content: @Composable () -> Unit = {
                if (childId != null) {
                    val childComp = snapshot.components[childId]
                    if (childComp?.component == "Text") {
                        Text(A2uiPointer.resolveString(childComp.prop("text"), dataModel, scopePrefix))
                    } else {
                        A2uiNode(snapshot, childId, dataModel, onDataChange, onAction, scopePrefix, depth + 1)
                    }
                } else {
                    Text(labelFallback)
                }
            }
            when (variant) {
                "primary" -> Button(
                    onClick = onClick,
                    enabled = enabled,
                    colors = ButtonDefaults.buttonColors(containerColor = colors.accent),
                ) { content() }
                "borderless" -> TextButton(onClick = onClick, enabled = enabled) { content() }
                else -> OutlinedButton(onClick = onClick, enabled = enabled) { content() }
            }
        }

        "TextField" -> {
            val label = A2uiPointer.resolveString(comp.prop("label"), dataModel, scopePrefix)
            val variant = comp.prop("variant")?.jsonPrimitive?.contentOrNull ?: "shortText"
            val bindingPath = A2uiPointer.bindingPath(comp.prop("value"), scopePrefix)
            var localValue by remember(comp.id, scopePrefix) {
                mutableStateOf(A2uiPointer.resolveString(comp.prop("value"), dataModel, scopePrefix))
            }
            val currentValue = if (bindingPath != null) {
                A2uiPointer.resolveString(comp.prop("value"), dataModel, scopePrefix)
            } else {
                localValue
            }
            val errors = A2uiPointer.evaluateChecks(comp.prop("@checks") ?: comp.prop("checks"), dataModel, scopePrefix)
            val keyboardType = when (variant) {
                "number" -> KeyboardType.Decimal
                "obscured" -> KeyboardType.Password
                else -> KeyboardType.Text
            }
            OutlinedTextField(
                value = currentValue,
                onValueChange = { next ->
                    localValue = next
                    if (bindingPath != null) {
                        val parsed = if (variant == "number") next.toDoubleOrNull()?.let(::JsonPrimitive) else null
                        onDataChange(bindingPath, parsed ?: JsonPrimitive(next))
                    }
                },
                label = if (label.isNotBlank()) { { Text(label) } } else null,
                singleLine = variant != "longText",
                minLines = if (variant == "longText") 3 else 1,
                isError = errors.isNotEmpty(),
                supportingText = if (errors.isNotEmpty()) { { Text(errors.first()) } } else null,
                keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
                visualTransformation = if (variant == "obscured") PasswordVisualTransformation() else VisualTransformation.None,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        "CheckBox" -> {
            val label = A2uiPointer.resolveString(comp.prop("label"), dataModel, scopePrefix)
            val bindingPath = A2uiPointer.bindingPath(comp.prop("value"), scopePrefix)
            var localChecked by remember(comp.id, scopePrefix) {
                mutableStateOf(A2uiPointer.resolveBool(comp.prop("value"), dataModel, scopePrefix))
            }
            val checked = if (bindingPath != null) {
                A2uiPointer.resolveBool(comp.prop("value"), dataModel, scopePrefix)
            } else {
                localChecked
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable {
                        val next = !checked
                        localChecked = next
                        if (bindingPath != null) onDataChange(bindingPath, JsonPrimitive(next))
                    },
            ) {
                Checkbox(
                    checked = checked,
                    onCheckedChange = { next ->
                        localChecked = next
                        if (bindingPath != null) onDataChange(bindingPath, JsonPrimitive(next))
                    },
                )
                Spacer(Modifier.width(4.dp))
                Text(label, style = MaterialTheme.typography.bodyMedium, color = colors.textPrimary)
            }
        }

        "ChoicePicker" -> {
            val label = A2uiPointer.resolveString(comp.prop("label"), dataModel, scopePrefix)
            val multiple = comp.prop("variant")?.jsonPrimitive?.contentOrNull == "multipleSelection"
            val options = (comp.prop("options") as? JsonArray)?.mapNotNull { entry ->
                val obj = entry as? JsonObject ?: return@mapNotNull null
                val optValue = obj["value"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                val optLabel = A2uiPointer.resolveString(obj["label"], dataModel, scopePrefix).ifBlank { optValue }
                optValue to optLabel
            }.orEmpty()
            val bindingPath = A2uiPointer.bindingPath(comp.prop("value"), scopePrefix)
            var localSelected by remember(comp.id, scopePrefix) {
                mutableStateOf(A2uiPointer.resolveStringList(comp.prop("value"), dataModel, scopePrefix))
            }
            val selected = if (bindingPath != null) {
                A2uiPointer.resolveStringList(comp.prop("value"), dataModel, scopePrefix)
            } else {
                localSelected
            }
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (label.isNotBlank()) {
                    Text(label, style = MaterialTheme.typography.labelLarge, color = colors.textSecondary)
                }
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    for ((optValue, optLabel) in options) {
                        val isSelected = optValue in selected
                        FilterChip(
                            selected = isSelected,
                            onClick = {
                                val next = if (multiple) {
                                    if (isSelected) selected.filterNot { it == optValue } else selected + optValue
                                } else {
                                    listOf(optValue)
                                }
                                localSelected = next
                                if (bindingPath != null) {
                                    val boundRaw = A2uiPointer.resolveDynamic(comp.prop("value"), dataModel, scopePrefix)
                                    val nextJson = if (!multiple && boundRaw !is JsonArray) {
                                        JsonPrimitive(optValue)
                                    } else {
                                        JsonArray(next.map(::JsonPrimitive))
                                    }
                                    onDataChange(bindingPath, nextJson)
                                }
                            },
                            label = { Text(optLabel) },
                        )
                    }
                }
            }
        }

        "Slider" -> {
            val label = A2uiPointer.resolveString(comp.prop("label"), dataModel, scopePrefix)
            val min = comp.prop("min")?.jsonPrimitive?.doubleOrNull?.toFloat() ?: 0f
            val max = (comp.prop("max")?.jsonPrimitive?.doubleOrNull?.toFloat() ?: 100f).coerceAtLeast(min + 1f)
            val bindingPath = A2uiPointer.bindingPath(comp.prop("value"), scopePrefix)
            var localVal by remember(comp.id, scopePrefix) {
                mutableStateOf(A2uiPointer.resolveNumber(comp.prop("value"), dataModel, scopePrefix)?.toFloat() ?: min)
            }
            val current = if (bindingPath != null) {
                A2uiPointer.resolveNumber(comp.prop("value"), dataModel, scopePrefix)?.toFloat() ?: min
            } else {
                localVal
            }.coerceIn(min, max)
            Column(Modifier.fillMaxWidth()) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(label, style = MaterialTheme.typography.labelLarge, color = colors.textSecondary)
                    Text(String.format(Locale.ROOT, "%.1f", current), style = MaterialTheme.typography.labelLarge, color = colors.textPrimary)
                }
                Slider(
                    value = current,
                    onValueChange = { next ->
                        localVal = next
                        if (bindingPath != null) onDataChange(bindingPath, JsonPrimitive(next.toDouble()))
                    },
                    valueRange = min..max,
                )
            }
        }

        "DateTimeInput" -> {
            val label = A2uiPointer.resolveString(comp.prop("label"), dataModel, scopePrefix)
            val enableDate = comp.prop("enableDate")?.jsonPrimitive?.booleanOrNull ?: true
            val enableTime = comp.prop("enableTime")?.jsonPrimitive?.booleanOrNull ?: false
            val placeholder = when {
                enableDate && enableTime -> "YYYY-MM-DD HH:MM"
                enableTime -> "HH:MM"
                else -> "YYYY-MM-DD"
            }
            val bindingPath = A2uiPointer.bindingPath(comp.prop("value"), scopePrefix)
            var localVal by remember(comp.id, scopePrefix) {
                mutableStateOf(A2uiPointer.resolveString(comp.prop("value"), dataModel, scopePrefix))
            }
            val current = if (bindingPath != null) {
                A2uiPointer.resolveString(comp.prop("value"), dataModel, scopePrefix)
            } else {
                localVal
            }
            OutlinedTextField(
                value = current,
                onValueChange = { next ->
                    localVal = next
                    if (bindingPath != null) onDataChange(bindingPath, JsonPrimitive(next))
                },
                label = if (label.isNotBlank()) { { Text(label) } } else null,
                placeholder = { Text(placeholder) },
                leadingIcon = { Icon(Icons.Rounded.CalendarToday, contentDescription = null) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }

        else -> {
            val childId = comp.prop("child")?.jsonPrimitive?.contentOrNull
            if (childId != null) {
                A2uiNode(snapshot, childId, dataModel, onDataChange, onAction, scopePrefix, depth + 1)
            }
        }
    }
}

@Composable
private fun A2uiChildren(
    childrenProp: JsonElement?,
    snapshot: A2uiSurfaceSnapshot,
    dataModel: JsonObject,
    onDataChange: (String, JsonElement) -> Unit,
    onAction: (A2uiComponent, String?) -> Unit,
    scopePrefix: String?,
    depth: Int,
) {
    when (childrenProp) {
        is JsonArray -> {
            for (entry in childrenProp) {
                val id = entry.jsonPrimitive.contentOrNull ?: continue
                A2uiNode(snapshot, id, dataModel, onDataChange, onAction, scopePrefix, depth + 1)
            }
        }
        is JsonObject -> {
            val componentId = childrenProp["componentId"]?.jsonPrimitive?.contentOrNull ?: return
            val pathRaw = childrenProp["path"]?.jsonPrimitive?.contentOrNull ?: return
            val resolvedPath = A2uiPointer.resolvePath(pathRaw, scopePrefix)
            val collection = A2uiPointer.get(dataModel, resolvedPath)
            when (collection) {
                is JsonArray -> {
                    for (idx in collection.indices) {
                        val itemScope = "${resolvedPath.trimEnd('/')}/$idx"
                        A2uiNode(snapshot, componentId, dataModel, onDataChange, onAction, itemScope, depth + 1)
                    }
                }
                is JsonObject -> {
                    for (key in collection.keys) {
                        val itemScope = "${resolvedPath.trimEnd('/')}/$key"
                        A2uiNode(snapshot, componentId, dataModel, onDataChange, onAction, itemScope, depth + 1)
                    }
                }
                else -> Unit
            }
        }
        else -> Unit
    }
}

@Composable
private fun A2uiRemoteImage(url: String, contentScale: ContentScale) {
    var bitmap by remember(url) { mutableStateOf<ImageBitmap?>(null) }
    LaunchedEffect(url) {
        bitmap = withContext(Dispatchers.IO) {
            runCatching {
                URL(url).openStream().use { stream ->
                    BitmapFactory.decodeStream(stream)?.asImageBitmap()
                }
            }.getOrNull()
        }
    }
    bitmap?.let { img ->
        Image(
            bitmap = img,
            contentDescription = null,
            contentScale = contentScale,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 220.dp)
                .clip(RoundedCornerShape(10.dp)),
        )
    }
}

private fun a2uiIconVector(name: String): ImageVector = when (name.lowercase()) {
    "add" -> Icons.Rounded.Add
    "arrowback" -> Icons.AutoMirrored.Rounded.ArrowBack
    "arrowforward" -> Icons.AutoMirrored.Rounded.ArrowForward
    "calendar", "calendartoday", "event" -> Icons.Rounded.CalendarToday
    "check" -> Icons.Rounded.Check
    "checkcircle" -> Icons.Rounded.CheckCircle
    "close" -> Icons.Rounded.Close
    "delete" -> Icons.Rounded.Delete
    "download" -> Icons.Rounded.Download
    "edit" -> Icons.Rounded.Edit
    "error" -> Icons.Rounded.ErrorOutline
    "favorite" -> Icons.Rounded.Favorite
    "home" -> Icons.Rounded.Home
    "info" -> Icons.Rounded.Info
    "lock" -> Icons.Rounded.Lock
    "mail" -> Icons.Rounded.Mail
    "notifications" -> Icons.Rounded.Notifications
    "openinnew" -> Icons.Rounded.OpenInNew
    "person", "accountcircle" -> Icons.Rounded.Person
    "play", "playarrow" -> Icons.Rounded.PlayArrow
    "refresh" -> Icons.Rounded.Refresh
    "search" -> Icons.Rounded.Search
    "send" -> Icons.AutoMirrored.Rounded.Send
    "settings" -> Icons.Rounded.Settings
    "share" -> Icons.Rounded.Share
    "star" -> Icons.Rounded.Star
    "warning" -> Icons.Rounded.Warning
    else -> Icons.Rounded.AutoAwesome
}

private val INLINE_MD_RE = Regex("""(\*\*([^*]+)\*\*|`([^`]+)`|\*([^*]+)\*)""")

private fun formatInlineMarkdown(text: String): AnnotatedString = buildAnnotatedString {
    var last = 0
    for (m in INLINE_MD_RE.findAll(text)) {
        if (m.range.first > last) append(text.substring(last, m.range.first))
        when {
            m.groups[2] != null -> withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(m.groups[2]!!.value) }
            m.groups[3] != null -> withStyle(SpanStyle(fontFamily = FontFamily.Monospace)) { append(m.groups[3]!!.value) }
            m.groups[4] != null -> withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { append(m.groups[4]!!.value) }
        }
        last = m.range.last + 1
    }
    if (last < text.length) append(text.substring(last))
}

