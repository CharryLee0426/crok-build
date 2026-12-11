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
}
