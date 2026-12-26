package dev.chenli.crok.mobile.ui.sessions

import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.github.takahirom.roborazzi.RobolectricDeviceQualifiers
import dev.chenli.crok.mobile.demo.DemoData
import dev.chenli.crok.mobile.engine.ConnectionState
import dev.chenli.crok.mobile.ui.ComputerState
import dev.chenli.crok.mobile.ui.SessionsPage
import dev.chenli.crok.mobile.ui.theme.CrokTheme
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36], qualifiers = RobolectricDeviceQualifiers.Pixel7)
class InboxScreenTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun reviewNextOpensARequestOnAnotherComputer() {
        val now = System.currentTimeMillis()
        val demo = DemoData.state(now)
        val groups = DemoData.groups(demo)
        val cached = ComputerState.build(groups, true, demo.devices, DemoData.STUDIO_ID, live = false)
        assertTrue(cached.inbox.isEmpty)
        val computers = ComputerState.build(groups, true, demo.devices, DemoData.STUDIO_ID)
        val state = SessionsUiState.build(computers, emptyList(), "", ConnectionState.Connected, now)
        val inbox = mutableStateOf(false)
        val snackbar = SnackbarHostState()
        var opened: String? = null
        compose.setContent {
            CrokTheme(dark = false) {
                if (inbox.value) {
                    InboxContent(state, TopicActions(onOpen = { opened = it.id }), { inbox.value = false }, snackbar)
                } else {
                    SessionsContent(state, SessionsActions(onOpenInbox = { inbox.value = true }))
                }
            }
        }
        compose.onNodeWithTag("inbox-row").performClick()
        compose.onNodeWithTag("inbox-next").performClick()
        assertEquals(DemoData.WAITING_SESSION, opened)
        assertEquals(DemoData.STUDIO_ID, state.computer?.deviceId)
        val stack = listOf(SessionsPage.Inbox)
        assertEquals(stack, SessionsPage.restore(SessionsPage.save(stack)))
    }
}
