package dev.chenli.crok.mobile.screenshots

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import com.github.takahirom.roborazzi.captureRoboImage
import dev.chenli.crok.mobile.data.EventKind
import dev.chenli.crok.mobile.data.RelayEvent
import dev.chenli.crok.mobile.demo.DemoData
import dev.chenli.crok.mobile.engine.ConnectionState
import dev.chenli.crok.mobile.engine.TranscriptState
import dev.chenli.crok.mobile.logic.A2uiActionPayload
import dev.chenli.crok.mobile.ui.session.SessionActions
import dev.chenli.crok.mobile.ui.session.SessionContent
import dev.chenli.crok.mobile.ui.session.SessionUiState
import dev.chenli.crok.mobile.ui.session.TranscriptActions
import dev.chenli.crok.mobile.ui.theme.CrokTheme
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * End-to-end Android Jetpack Compose + Roborazzi screenshot verification for zero-config A2UI cards:
 * `./gradlew :app:recordRoborazziDebug --tests '*A2uiScreenshotTest*'`
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = "w411dp-h1180dp-normal-long-notround-any-420dpi-keyshidden-nonav")
class A2uiScreenshotTest {
    @get:Rule
    val compose = createComposeRule()

    private val now = LocalDateTime.of(2026, 12, 11, 22, 41).toInstant(ZoneOffset.UTC).toEpochMilli()

    @Before
    fun fixedZone() {
        TimeZone.setDefault(TimeZone.getTimeZone("UTC"))
    }

    private fun buildState(title: String, eventsAsc: List<RelayEvent>): SessionUiState {
        val base = DemoData.sessions(now).first { it.id == DemoData.SHOWCASE_SESSION }
        val row = base.row().copy(title = title, status = "idle", online = true)
        val detail = base.detail.copy(title = title, status = "idle", online = true, plan = emptyList(), pending = null)
        return SessionUiState.build(
            row = row,
            detail = detail,
            gone = false,
            transcript = TranscriptState(eventsAsc.sortedByDescending { it.seq }, loaded = true, historyComplete = true),
            prompts = emptyList(),
            optimistic = emptyList(),
            connection = ConnectionState.Connected,
            zone = ZoneOffset.UTC,
        )
    }

    private fun ev(
        seq: Long,
        kind: String,
        text: String,
        title: String? = null,
        toolKind: String? = null,
        status: String? = null,
    ): RelayEvent = RelayEvent(
        id = "ev_a2ui_e2e_$seq",
        seq = seq,
        key = "a2ui:$seq",
        kind = kind,
        text = text,
        title = title,
        toolKind = toolKind,
        status = status,
        at = now - (10 - seq) * 5_000L,
    )

    private val initialDeployPayload = """
        {
          "version": "1.0",
          "surfaceId": "fixture_deploy_card",
          "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
          "sendDataModel": true,
          "root": "root",
          "title": "Deploy Release",
          "components": [
            { "id": "root", "component": "Column", "children": ["hdr", "env", "go"] },
            { "id": "hdr", "component": "Text", "text": "Select deployment target", "variant": "h2" },
            {
              "id": "env",
              "component": "ChoicePicker",
              "label": "Environment",
              "variant": "mutuallyExclusive",
              "options": [
                { "label": "Staging", "value": "staging" },
                { "label": "Production", "value": "prod" }
              ],
              "value": { "@path": "/env" }
            },
            {
              "id": "go",
              "component": "Button",
              "label": "Deploy",
              "variant": "primary",
              "action": { "event": { "name": "deploy", "context": { "env": { "@path": "/env" } } } }
            }
          ],
          "dataModel": { "env": "staging" },
          "deleted": false
        }
    """.trimIndent()

    private val updatedDeployPayload = """
        {
          "version": "1.0",
          "surfaceId": "fixture_deploy_card",
          "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
          "sendDataModel": true,
          "root": "root",
          "title": "Deploy Release",
          "components": [
            { "id": "root", "component": "Column", "children": ["hdr", "status"] },
            { "id": "hdr", "component": "Text", "text": "Deployment Submitted", "variant": "h2" },
            { "id": "status", "component": "Text", "text": "Action `deploy` confirmed for **prod**.", "variant": "body" }
          ],
          "dataModel": { "env": "prod", "confirmed": true },
          "deleted": false
        }
    """.trimIndent()

    private val richV08V10Payload = """
        {
          "version": "1.0",
          "surfaceId": "release_readiness_card",
          "root": "root_col",
          "title": "Release Readiness & Rollout",
          "sendDataModel": true,
          "components": [
            {
              "id": "root_col",
              "component": { "Column": { "children": { "explicitList": ["hero", "subtitle", "tabs_panel", "actions_row"] } } }
            },
            {
              "id": "hero",
              "component": { "Text": { "text": { "literalString": "Crok Mobile **v2.2.2** — Zero-Config A2UI" }, "usageHint": "h2" } }
            },
            {
              "id": "subtitle",
              "component": { "Text": { "text": { "literalString": "Native Jetpack Compose card (`v1.0` + `v0.8`/`v0.9` compat)." }, "usageHint": "caption" } }
            },
            {
              "id": "tabs_panel",
              "component": "Tabs",
              "tabs": [
                { "title": "Rollout Settings", "child": "form_card" },
                { "title": "Verification", "child": "summary_card" }
              ]
            },
            { "id": "form_card", "component": "Card", "child": "form_col" },
            { "id": "form_col", "component": "Column", "children": ["channel_picker", "rollout_slider", "email_field", "notify_check"] },
            {
              "id": "channel_picker",
              "component": "ChoicePicker",
              "label": "Release Channel",
              "variant": "mutuallyExclusive",
              "options": [
                { "label": "Canary", "value": "canary" },
                { "label": "Staging", "value": "staging" },
                { "label": "Production", "value": "prod" }
              ],
              "value": { "@path": "/channel" }
            },
            {
              "id": "rollout_slider",
              "component": "Slider",
              "label": "Traffic Percentage (%)",
              "min": 5,
              "max": 100,
              "value": { "@path": "/percent" }
            },
            {
              "id": "email_field",
              "component": "TextField",
              "label": "On-Call Approver Email",
              "value": { "@path": "/approver" },
              "@checks": [
                {
                  "condition": { "@call": "required", "args": { "value": { "@path": "/approver" } } },
                  "message": "Approver email is required."
                },
                {
                  "condition": { "@call": "email", "args": { "value": { "@path": "/approver" } } },
                  "message": "Enter a valid email address before shipping."
                }
              ]
            },
            {
              "id": "notify_check",
              "component": "CheckBox",
              "label": "Post release summary to #releases automatically",
              "value": { "@path": "/announce" }
            },
            { "id": "summary_card", "component": "Card", "child": "summary_text" },
            { "id": "summary_text", "component": "Text", "text": "All Android, Rust, and WebUI A2UI checks passed." },
            { "id": "actions_row", "component": "Row", "justify": "end", "children": ["docs_btn", "ship_btn"] },
            {
              "id": "docs_btn",
              "component": "Button",
              "label": "Changelog",
              "variant": "secondary",
              "action": { "functionCall": { "call": "openUrl", "args": { "url": "https://a2ui.org/specification/v1_0/" } } }
            },
            {
              "id": "ship_btn",
              "component": "Button",
              "label": "Approve & Ship",
              "variant": "primary",
              "action": {
                "event": {
                  "name": "ship_release",
                  "context": { "channel": { "@path": "/channel" }, "approver": { "@path": "/approver" } }
                }
              }
            }
          ],
          "dataModel": { "channel": "prod", "percent": 25, "approver": "not-a-valid-email", "announce": true },
          "deleted": false
        }
    """.trimIndent()

    @Test
    fun deployCardDarkAndActionRoundTrip() {
        var events by mutableStateOf(
            listOf(
                ev(1, EventKind.USER, "Show me an interactive deployment card to choose the release environment."),
                ev(2, EventKind.TOOL, "Rendered A2UI surface(s): fixture_deploy_card.", title = "Render UI · Deploy Release", toolKind = "other", status = "completed"),
                ev(3, EventKind.A2UI, initialDeployPayload, title = "Deploy Release"),
                ev(4, EventKind.ASSISTANT, "Rendered interactive Deploy Release card."),
            ),
        )
        val dispatched = mutableListOf<A2uiActionPayload>()

        compose.setContent {
            CrokTheme(dark = true) {
                Box(Modifier.fillMaxSize().background(CrokTheme.colors.screen)) {
                    SessionContent(
                        state = buildState("Zero-Config A2UI Card", events),
                        draft = "",
                        now = now,
                        actions = SessionActions(
                            transcript = TranscriptActions(
                                onA2uiAction = { payload ->
                                    dispatched.add(payload)
                                    events = listOf(
                                        ev(1, EventKind.USER, "Show me an interactive deployment card to choose the release environment."),
                                        ev(2, EventKind.TOOL, "Rendered A2UI surface(s): fixture_deploy_card.", title = "Render UI · Deploy Release", toolKind = "other", status = "completed"),
                                        ev(3, EventKind.A2UI, updatedDeployPayload, title = "Deploy Release"),
                                        ev(4, EventKind.ASSISTANT, "Rendered interactive Deploy Release card."),
                                        ev(5, EventKind.ASSISTANT, "Confirmed `deploy` for prod."),
                                    )
                                },
                            ),
                        ),
                    )
                }
            }
        }
        compose.waitForIdle()
        compose.onNodeWithText("Select deployment target").assertIsDisplayed()
        compose.onNodeWithText("Staging").assertIsDisplayed()
        compose.onNodeWithText("Production").assertIsDisplayed()
        compose.onRoot().captureRoboImage("build/outputs/roborazzi/android-a2ui-1-initial-dark.png")

        // Real interactive Jetpack Compose clicks: pick Production -> click Deploy!
        compose.onNodeWithText("Production").performClick()
        compose.onNodeWithText("Deploy").performClick()
        compose.waitForIdle()

        assertEquals(1, dispatched.size)
        assertEquals("fixture_deploy_card", dispatched[0].surfaceId)
        assertEquals("deploy", dispatched[0].actionName)
        assertTrue("Expected prod in contextJson, got ${dispatched[0].contextJson}", dispatched[0].contextJson?.contains("\"prod\"") == true)
        compose.onNodeWithText("Deployment Submitted").assertIsDisplayed()
        compose.onRoot().captureRoboImage("build/outputs/roborazzi/android-a2ui-2-action-updated-dark.png")
    }

    @Test
    fun richMultiWidgetLightAndValidation() {
        val dispatched = mutableListOf<A2uiActionPayload>()
        val events = listOf(
            ev(1, EventKind.USER, "Build an interactive release readiness card with rollout controls and validation."),
            ev(2, EventKind.TOOL, "Rendered A2UI surface(s): release_readiness_card.", title = "Render UI · Release Readiness", toolKind = "other", status = "completed"),
            ev(3, EventKind.A2UI, richV08V10Payload, title = "Release Readiness & Rollout"),
        )
        compose.setContent {
            CrokTheme(dark = false) {
                Box(Modifier.fillMaxSize().background(CrokTheme.colors.screen)) {
                    SessionContent(
                        state = buildState("Release Readiness (v0.8/v1.0)", events),
                        draft = "",
                        now = now,
                        actions = SessionActions(
                            transcript = TranscriptActions(onA2uiAction = { dispatched.add(it) }),
                        ),
                    )
                }
            }
        }
        compose.waitForIdle()
        compose.onNodeWithText("Enter a valid email address before shipping.").assertIsDisplayed()
        // Clicking Approve & Ship with invalid email must be blocked by @checks!
        compose.onNodeWithText("Approve & Ship").performClick()
        compose.waitForIdle()
        assertTrue("Invalid email @checks must block action dispatch", dispatched.isEmpty())
        compose.onRoot().captureRoboImage("build/outputs/roborazzi/android-a2ui-3-rich-validation-light.png")
    }

    @Test
    fun richCardAndDeletedBannerDark() {
        val closedPayload = """{"version":"1.0","surfaceId":"old_wizard","title":"Setup Wizard","components":[],"dataModel":{},"deleted":true}"""
        val events = listOf(
            ev(1, EventKind.A2UI, closedPayload, title = "Setup Wizard"),
            ev(2, EventKind.A2UI, richV08V10Payload, title = "Release Readiness & Rollout"),
        )
        compose.setContent {
            CrokTheme(dark = true) {
                Box(Modifier.fillMaxSize().background(CrokTheme.colors.screen)) {
                    SessionContent(
                        state = buildState("Release Readiness (Dark)", events),
                        draft = "",
                        now = now,
                        actions = SessionActions(),
                    )
                }
            }
        }
        compose.waitForIdle()
        compose.onNodeWithText("UI closed: Setup Wizard").assertIsDisplayed()
        compose.onRoot().captureRoboImage("build/outputs/roborazzi/android-a2ui-4-rich-dark.png")
    }
}
