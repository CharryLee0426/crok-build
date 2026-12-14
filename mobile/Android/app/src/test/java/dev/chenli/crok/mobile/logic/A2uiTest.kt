package dev.chenli.crok.mobile.logic

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class A2uiTest {
    @Test
    fun parsesSnapshotAndEvaluatesBindingsAndPointers() {
        val raw = """
            {
              "surfaceId": "deploy-card",
              "catalogId": "https://a2ui.org/specification/v1_0/basic_catalog.json",
              "title": "Deploy Review",
              "rootId": "root",
              "components": {
                "root": { "id": "root", "component": "Column", "children": ["heading", "submit"] },
                "heading": { "id": "heading", "component": "Text", "text": { "path": "/env" }, "variant": "h2" },
                "submit": { "id": "submit", "component": "Button", "label": "Deploy" }
              },
              "dataModel": { "env": "staging", "replicas": 3 }
            }
        """.trimIndent()

        val snap = A2uiParser.parseSnapshot(raw)
        assertNotNull(snap)
        snap!!
        assertEquals("deploy-card", snap.surfaceId)
        assertEquals("Deploy Review", snap.title)
        assertEquals("root", snap.rootId)
        assertEquals(3, snap.components.size)

        val headingText = A2uiPointer.resolveString(snap.components["heading"]?.prop("text"), snap.dataModel)
        assertEquals("staging", headingText)

        val updated = A2uiPointer.set(snap.dataModel, "/env", JsonPrimitive("production"))
        assertEquals("production", A2uiPointer.resolveString(snap.components["heading"]?.prop("text"), updated))

        val checks = JsonArray(
            listOf(
                buildJsonObject {
                    put(
                        "condition",
                        buildJsonObject {
                            put("call", JsonPrimitive("required"))
                            put(
                                "args",
                                buildJsonObject {
                                    put("value", buildJsonObject { put("path", JsonPrimitive("/missing")) })
                                },
                            )
                        },
                    )
                    put("message", JsonPrimitive("Required field"))
                },
            ),
        )
        assertEquals(listOf("Required field"), A2uiPointer.evaluateChecks(checks, updated))
    }

    @Test
    fun blocksUnsafeUrls() {
        assertTrue(A2uiPointer.isSafeUrl("https://example.com/docs"))
        assertFalse(A2uiPointer.isSafeUrl("javascript:alert(1)"))
        assertFalse(A2uiPointer.isSafeUrl("data:text/html,<script>alert(1)</script>"))
    }

    @Test
    fun normalizesV08WrappedComponentsAndFunctions() {
        val raw = """
            {
              "surfaceId": "v08-card",
              "root": "main_col",
              "title": "Release Status",
              "components": [
                {
                  "id": "main_col",
                  "component": { "Column": { "children": { "explicitList": ["hdr", "list"] } } }
                },
                {
                  "id": "hdr",
                  "component": { "Text": { "text": { "literalString": "v0.8 Ready" }, "usageHint": "h2" } }
                },
                {
                  "id": "list",
                  "component": { "List": { "children": { "template": { "componentId": "row", "dataBinding": "/items" } } } }
                },
                {
                  "id": "bad",
                  "component": "Surface"
                }
              ],
              "dataModel": { "count": 25 }
            }
        """.trimIndent()
        val snap = A2uiParser.parseSnapshot(raw)!!
        assertEquals("main_col", snap.rootId)
        assertEquals(3, snap.components.size)
        assertFalse(snap.components.containsKey("bad"))
        assertEquals("v0.8 Ready", A2uiPointer.resolveString(snap.components["hdr"]?.prop("text"), snap.dataModel))
        assertEquals("h2", snap.components["hdr"]?.prop("variant")?.toString()?.trim('"'))
        val tpl = snap.components["list"]?.prop("children") as? kotlinx.serialization.json.JsonObject
        assertEquals("/items", tpl?.get("path")?.toString()?.trim('"'))

        val equalExpr = buildJsonObject {
            put("@call", JsonPrimitive("equal"))
            put(
                "args",
                buildJsonObject {
                    put("a", buildJsonObject { put("@path", JsonPrimitive("/count")) })
                    put("b", JsonPrimitive(25))
                },
            )
        }
        assertTrue(A2uiPointer.resolveBool(equalExpr, snap.dataModel))
    }
}

