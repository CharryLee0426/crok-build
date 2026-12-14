package dev.chenli.crok.mobile.logic

import java.util.Locale
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonPrimitive
import kotlin.math.roundToLong

private val a2uiJson = Json {
    ignoreUnknownKeys = true
    isLenient = true
}

/**
 * Snapshot of a Google A2UI v1.0 surface delivered inside a relay transcript event (`kind = "a2ui"`).
 */
data class A2uiSurfaceSnapshot(
    val surfaceId: String,
    val catalogId: String,
    val title: String? = null,
    val rootId: String? = null,
    val components: Map<String, A2uiComponent> = emptyMap(),
    val dataModel: JsonObject = JsonObject(emptyMap()),
    val deleted: Boolean = false,
)

data class A2uiComponent(
    val id: String,
    val component: String,
    val props: JsonObject,
) {
    fun prop(key: String): JsonElement? = props[key]
}

data class A2uiActionPayload(
    val surfaceId: String,
    val actionName: String,
    val sourceComponentId: String? = null,
    val contextJson: String? = null,
    val dataModelJson: String? = null,
)

object A2uiParser {
    private fun normalizePropValue(element: JsonElement): JsonElement = when (element) {
        is JsonArray -> JsonArray(element.map(::normalizePropValue))
        is JsonObject -> {
            if (element.size == 1) {
                element["literalString"]?.let { return it }
                element["literalNumber"]?.let { return it }
                element["literalBoolean"]?.let { return it }
                element["literalArray"]?.let { return normalizePropValue(it) }
                (element["explicitList"] as? JsonArray)?.let { return normalizePropValue(it) }
                (element["template"] as? JsonObject)?.let { tpl ->
                    return buildJsonObject {
                        tpl["componentId"]?.let { put("componentId", it) }
                        (tpl["path"] ?: tpl["dataBinding"])?.let { put("path", it) }
                    }
                }
            }
            val boundPath = element["path"]?.jsonPrimitive?.contentOrNull
            if (boundPath != null && (
                    element.containsKey("literalString") ||
                        element.containsKey("literalNumber") ||
                        element.containsKey("literalBoolean") ||
                        element.containsKey("literalArray")
                    )
            ) {
                return buildJsonObject { put("@path", JsonPrimitive(boundPath)) }
            }
            buildJsonObject {
                for ((k, v) in element) put(k, normalizePropValue(v))
            }
        }
        else -> element
    }

    private fun parseComponent(obj: JsonObject, fallbackId: String? = null): A2uiComponent? {
        val id = obj["id"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() } ?: fallbackId ?: return null
        val compElem = obj["component"] ?: return null
        val type: String
        val rawProps: Map<String, JsonElement>
        when (compElem) {
            is JsonPrimitive -> {
                type = compElem.contentOrNull?.takeIf { it.isNotBlank() } ?: return null
                rawProps = obj.filterKeys { it != "id" && it != "component" }
            }
            is JsonObject -> {
                if (compElem.size != 1) return null
                val (wrappedName, inner) = compElem.entries.first()
                type = wrappedName
                val merged = LinkedHashMap<String, JsonElement>()
                if (inner is JsonObject) merged.putAll(inner)
                for ((k, v) in obj) {
                    if (k != "id" && k != "component" && !merged.containsKey(k)) merged[k] = v
                }
                rawProps = merged
            }
            else -> return null
        }
        if (type == "Surface") return null
        val hasVariant = rawProps.containsKey("variant")
        val normalized = buildJsonObject {
            put("id", JsonPrimitive(id))
            put("component", JsonPrimitive(type))
            for ((k, v) in rawProps) {
                val target = if (k == "usageHint" && !hasVariant) "variant" else k
                if (target == "@checks" || target == "@catalogId" || target == "@accessibility" || target == "@metadata") {
                    put(target, v)
                } else {
                    put(target, normalizePropValue(v))
                }
            }
        }
        return A2uiComponent(id = id, component = type, props = normalized)
    }

    fun parseSnapshot(raw: String): A2uiSurfaceSnapshot? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        val root = runCatching { a2uiJson.parseToJsonElement(trimmed) }.getOrNull() as? JsonObject ?: return null

        val surfaceId = root["surfaceId"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() } ?: return null
        val catalogId = root["catalogId"]?.jsonPrimitive?.contentOrNull
            ?: "https://a2ui.org/specification/v1_0/basic_catalog.json"
        val title = root["title"]?.jsonPrimitive?.contentOrNull
        val deleted = root["deleted"]?.jsonPrimitive?.booleanOrNull ?: false
        val dataModel = (root["dataModel"] as? JsonObject) ?: JsonObject(emptyMap())

        val components = LinkedHashMap<String, A2uiComponent>()
        val rawComponents = root["components"]
        when (rawComponents) {
            is JsonObject -> {
                for ((key, value) in rawComponents) {
                    val obj = value as? JsonObject ?: continue
                    val parsed = parseComponent(obj, fallbackId = key) ?: continue
                    components[parsed.id] = parsed
                }
            }
            is JsonArray -> {
                for (entry in rawComponents) {
                    val obj = entry as? JsonObject ?: continue
                    val parsed = parseComponent(obj) ?: continue
                    components[parsed.id] = parsed
                }
            }
            else -> Unit
        }

        val rootId = root["root"]?.jsonPrimitive?.contentOrNull
            ?: root["rootId"]?.jsonPrimitive?.contentOrNull
            ?: if (components.containsKey("root")) "root" else components.keys.firstOrNull()

        return A2uiSurfaceSnapshot(
            surfaceId = surfaceId,
            catalogId = catalogId,
            title = title,
            rootId = rootId,
            components = components,
            dataModel = dataModel,
            deleted = deleted,
        )
    }
}

/** RFC 6901 JSON Pointer helpers and A2UI dynamic binding/expression evaluator. */
object A2uiPointer {
    private fun decodeToken(token: String): String = token.replace("~1", "/").replace("~0", "~")

    fun resolvePath(path: String, scopePrefix: String? = null): String {
        if (path.isEmpty() || path == "/") return scopePrefix ?: ""
        if (path.startsWith("/")) return path
        val base = scopePrefix?.trimEnd('/') ?: ""
        return if (base.isEmpty()) "/$path" else "$base/$path"
    }

    fun get(root: JsonElement, pointer: String): JsonElement? {
        if (pointer.isEmpty() || pointer == "/") return root
        val normalized = if (pointer.startsWith("/")) pointer.substring(1) else pointer
        val tokens = normalized.split('/').map(::decodeToken)
        var current: JsonElement = root
        for (token in tokens) {
            current = when (current) {
                is JsonObject -> current[token] ?: return null
                is JsonArray -> {
                    val idx = token.toIntOrNull() ?: return null
                    current.getOrNull(idx) ?: return null
                }
                else -> return null
            }
        }
        return current
    }

    fun set(root: JsonObject, pointer: String, value: JsonElement): JsonObject {
        if (pointer.isEmpty() || pointer == "/") {
            return value as? JsonObject ?: root
        }
        val normalized = if (pointer.startsWith("/")) pointer.substring(1) else pointer
        val tokens = normalized.split('/').map(::decodeToken)
        return setAtTokens(root, tokens, 0, value) as? JsonObject ?: root
    }

    private fun setAtTokens(
        current: JsonElement?,
        tokens: List<String>,
        index: Int,
        value: JsonElement,
    ): JsonElement {
        if (index >= tokens.size) return value
        val token = tokens[index]
        val isLast = index == tokens.lastIndex
        val nextIndex = tokens.getOrNull(index + 1)?.toIntOrNull()
        val arrayIdx = token.toIntOrNull()

        if (current is JsonArray && arrayIdx != null) {
            val mutable = current.toMutableList()
            while (mutable.size <= arrayIdx) mutable.add(JsonNull)
            mutable[arrayIdx] = if (isLast) value else setAtTokens(mutable[arrayIdx], tokens, index + 1, value)
            return JsonArray(mutable)
        }

        val obj = (current as? JsonObject)?.toMutableMap() ?: LinkedHashMap()
        if (isLast) {
            obj[token] = value
        } else {
            val child = obj[token] ?: if (nextIndex != null) JsonArray(emptyList()) else JsonObject(emptyMap())
            obj[token] = setAtTokens(child, tokens, index + 1, value)
        }
        return JsonObject(obj)
    }

    /** Extract the JSON pointer string from a dynamic binding (`{ "@path": "/..." }` or `{ "path": "/..." }`). */
    fun bindingPath(raw: JsonElement?, scopePrefix: String? = null): String? {
        val obj = raw as? JsonObject ?: return null
        val path = (obj["@path"] ?: obj["path"])?.jsonPrimitive?.contentOrNull ?: return null
        return resolvePath(path, scopePrefix)
    }

    /** Resolve literals, `{ "@path": ... }`, and `{ "@call": ..., "args": ... }` dynamic values. */
    fun resolveDynamic(raw: JsonElement?, dataModel: JsonObject, scopePrefix: String? = null): JsonElement? {
        if (raw == null) return null
        if (raw !is JsonObject) return raw

        val path = (raw["@path"] ?: raw["path"])?.jsonPrimitive?.contentOrNull
        if (path != null && raw.size <= 2) {
            return get(dataModel, resolvePath(path, scopePrefix))
        }

        val call = (raw["@call"] ?: raw["call"])?.jsonPrimitive?.contentOrNull
        if (call != null) {
            val argsObj = raw["args"] as? JsonObject ?: JsonObject(emptyMap())
            val resolvedArgs = LinkedHashMap<String, JsonElement?>()
            for ((k, v) in argsObj) {
                resolvedArgs[k] = resolveDynamic(v, dataModel, scopePrefix)
            }
            return evalFunction(call, resolvedArgs, dataModel, scopePrefix)
        }

        val literal = raw["literalString"] ?: raw["literalNumber"] ?: raw["literalBoolean"] ?: raw["literal"]
        if (literal != null) return literal

        return raw
    }

    fun resolveString(raw: JsonElement?, dataModel: JsonObject, scopePrefix: String? = null): String {
        val value = resolveDynamic(raw, dataModel, scopePrefix) ?: return ""
        return when (value) {
            is JsonPrimitive -> {
                if (value.isString) {
                    value.content
                } else {
                    value.booleanOrNull?.toString()
                        ?: value.doubleOrNull?.let { formatNumber(it) }
                        ?: value.content
                }
            }
            is JsonNull -> ""
            else -> value.toString()
        }
    }

    fun resolveNumber(raw: JsonElement?, dataModel: JsonObject, scopePrefix: String? = null): Double? {
        val value = resolveDynamic(raw, dataModel, scopePrefix) as? JsonPrimitive ?: return null
        return value.doubleOrNull ?: value.contentOrNull?.toDoubleOrNull()
    }

    fun resolveBool(raw: JsonElement?, dataModel: JsonObject, scopePrefix: String? = null): Boolean {
        val value = resolveDynamic(raw, dataModel, scopePrefix) ?: return false
        return when (value) {
            is JsonPrimitive -> value.booleanOrNull
                ?: value.doubleOrNull?.let { it != 0.0 }
                ?: (value.content.isNotEmpty() && value.content != "false" && value.content != "0")
            is JsonArray -> value.isNotEmpty()
            is JsonObject -> value.isNotEmpty()
        }
    }

    fun resolveStringList(raw: JsonElement?, dataModel: JsonObject, scopePrefix: String? = null): List<String> {
        val value = resolveDynamic(raw, dataModel, scopePrefix) ?: return emptyList()
        return when (value) {
            is JsonArray -> value.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }
            is JsonPrimitive -> value.contentOrNull?.takeIf { it.isNotEmpty() }?.let(::listOf) ?: emptyList()
            else -> emptyList()
        }
    }

    fun evaluateChecks(checks: JsonElement?, dataModel: JsonObject, scopePrefix: String? = null): List<String> {
        val arr = checks as? JsonArray ?: return emptyList()
        val errors = ArrayList<String>()
        for (entry in arr) {
            val obj = entry as? JsonObject ?: continue
            val cond = obj["condition"]
            val passed = resolveBool(cond, dataModel, scopePrefix)
            if (!passed) {
                val msg = obj["message"]?.jsonPrimitive?.contentOrNull ?: "Invalid value"
                errors.add(msg)
            }
        }
        return errors
    }

    fun resolveActionContext(
        context: JsonElement?,
        dataModel: JsonObject,
        scopePrefix: String? = null,
    ): JsonObject? {
        val obj = context as? JsonObject ?: return null
        return buildJsonObject {
            for ((k, v) in obj) {
                put(k, resolveDynamic(v, dataModel, scopePrefix) ?: JsonNull)
            }
        }
    }

    fun isSafeUrl(url: String): Boolean {
        val trimmed = url.trim().lowercase()
        if (trimmed.isEmpty()) return false
        if (trimmed.startsWith("javascript:") || trimmed.startsWith("vbscript:") || trimmed.startsWith("data:text/html")) {
            return false
        }
        return trimmed.startsWith("https://") || trimmed.startsWith("http://") || trimmed.startsWith("mailto:")
    }

    private fun formatNumber(d: Double): String {
        val asLong = d.roundToLong()
        return if (d == asLong.toDouble()) asLong.toString() else d.toString()
    }

    private fun evalFunction(
        call: String,
        args: Map<String, JsonElement?>,
        dataModel: JsonObject,
        scopePrefix: String?,
    ): JsonElement {
        fun str(key: String): String = (args[key] as? JsonPrimitive)?.contentOrNull ?: ""
        fun num(key: String): Double? = (args[key] as? JsonPrimitive)?.let { it.doubleOrNull ?: it.contentOrNull?.toDoubleOrNull() }
        fun bool(key: String): Boolean {
            val v = args[key] ?: return false
            return resolveBool(v, dataModel, scopePrefix)
        }
        return when (call) {
            "required" -> {
                val v = args["value"]
                val ok = when (v) {
                    null, is JsonNull -> false
                    is JsonPrimitive -> v.content.trim().isNotEmpty()
                    is JsonArray -> v.isNotEmpty()
                    is JsonObject -> v.isNotEmpty()
                }
                JsonPrimitive(ok)
            }
            "email" -> {
                val s = str("value").trim()
                JsonPrimitive(s.isEmpty() || Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$").matches(s))
            }
            "regex" -> {
                val s = str("value")
                val pattern = str("pattern")
                JsonPrimitive(runCatching { Regex(pattern).containsMatchIn(s) }.getOrDefault(false))
            }
            "length" -> {
                val s = str("value")
                val min = num("min")?.toInt()
                val max = num("max")?.toInt()
                val ok = (min == null || s.length >= min) && (max == null || s.length <= max)
                JsonPrimitive(ok)
            }
            "numeric" -> {
                val v = num("value")
                val min = num("min")
                val max = num("max")
                val ok = v != null && (min == null || v >= min) && (max == null || v <= max)
                JsonPrimitive(ok)
            }
            "not" -> JsonPrimitive(!bool("value"))
            "and" -> {
                val items = (args["values"] as? JsonArray) ?: JsonArray(emptyList())
                JsonPrimitive(items.all { resolveBool(it, dataModel, scopePrefix) })
            }
            "or" -> {
                val items = (args["values"] as? JsonArray) ?: JsonArray(emptyList())
                JsonPrimitive(items.any { resolveBool(it, dataModel, scopePrefix) })
            }
            "equal" -> JsonPrimitive(args["a"] == args["b"])
            "formatString" -> {
                val template = str("value")
                val regex = Regex("\\$\\{([^}]+)}")
                val out = regex.replace(template) { m ->
                    val expr = m.groupValues[1].trim()
                    resolveString(buildJsonObject { put("path", JsonPrimitive(expr)) }, dataModel, scopePrefix)
                }
                JsonPrimitive(out)
            }
            "formatNumber" -> {
                val v = num("value") ?: 0.0
                val decimals = num("decimals")?.toInt()
                val formatted = if (decimals != null && decimals in 0..8) {
                    String.format(Locale.ROOT, "%.${decimals}f", v)
                } else {
                    formatNumber(v)
                }
                JsonPrimitive(formatted)
            }
            "formatCurrency" -> {
                val v = num("value") ?: 0.0
                val currency = str("currency").ifEmpty { "USD" }
                val symbol = when (currency.uppercase(Locale.ROOT)) {
                    "USD" -> "$"
                    "EUR" -> "€"
                    "GBP" -> "£"
                    "JPY", "CNY" -> "¥"
                    else -> "$currency "
                }
                JsonPrimitive("$symbol${String.format(Locale.ROOT, "%.2f", v)}")
            }
            else -> JsonNull
        }
    }
}
