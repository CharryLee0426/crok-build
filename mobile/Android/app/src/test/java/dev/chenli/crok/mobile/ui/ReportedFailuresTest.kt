package dev.chenli.crok.mobile.ui

import dev.chenli.crok.mobile.data.ComputerSelectionStore
import dev.chenli.crok.mobile.data.MemoryKeyValueStore
import dev.chenli.crok.mobile.data.RelayErrorCode
import dev.chenli.crok.mobile.data.RelayException
import dev.chenli.crok.mobile.demo.DemoData
import dev.chenli.crok.mobile.demo.DemoTransport
import dev.chenli.crok.mobile.engine.CrokEngine
import dev.chenli.crok.mobile.engine.RelayTransport
import dev.chenli.crok.mobile.ui.session.SessionInfoViewModel
import dev.chenli.crok.mobile.ui.settings.LinkComputerViewModel
import dev.chenli.crok.mobile.ui.settings.LinkProblem
import dev.chenli.crok.mobile.ui.settings.LinkStep
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonElement
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Test

/**
 * What the relay refuses reaches the person: the info sheet's Pin, Archive and Delete, Mark All as Read, and Deny on
 * the link screen, against the demo relay with some mutations refused. An error without words of its own is passed on
 * blank (the screen then says "unknown error" in its language), never as a class name.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class ReportedFailuresTest {
    private val main = Executors.newSingleThreadExecutor().asCoroutineDispatcher()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val demo = DemoTransport(scope, animate = false)

    /** The mutations the relay refuses, with what it answers. */
    private val refused = ConcurrentHashMap<String, Exception>()

    private val transport = object : RelayTransport by demo {
        override suspend fun mutation(name: String, args: Map<String, Any?>): JsonElement {
            refused[name]?.let { throw it }
            return demo.mutation(name, args)
        }
    }
    private val engine = CrokEngine(DemoData.credentials, true, transport, MutableStateFlow(true), null, Dispatchers.Default)

    @Before
    fun setUp() {
        Dispatchers.setMain(main)
        engine.start()
    }

    @After
    fun tearDown() {
        engine.close()
        scope.cancel()
        Dispatchers.resetMain()
        main.close()
    }

    /** Runs [block] on the view models' main thread, waiting at most 10 s. */
    private fun <T> onMain(block: suspend CoroutineScope.() -> T): T = runBlocking { withTimeout(10_000) { withContext(main, block) } }

    @Test
    fun theInfoSheetSaysWhenPinArchiveOrDeleteDidNotHappen() = onMain {
        val info = SessionInfoViewModel(engine, DemoData.RUNNING_SESSION)
        refused["sessions:setPinned"] = RelayException(RelayErrorCode.INVALID, "Too many pinned sessions")
        info.setPinned(true)
        assertEquals("Too many pinned sessions", info.failures.first())

        refused["sessions:setArchived"] = IllegalStateException()
        info.setArchived(true)
        assertEquals("an error without words", "", info.failures.first())

        // The relay does not delete a session a crok still runs.
        var removed = false
        info.remove { removed = true }
        assertEquals("Close the session on the computer first, or archive it.", info.failures.first())
        assertFalse("the sheet stays: nothing was deleted", removed)

        // One it does delete still closes the sheet.
        SessionInfoViewModel(engine, DemoData.OFFLINE_SESSION).remove { removed = true }
        while (!removed) delay(10)
    }

    @Test
    fun markAllAsReadSaysWhenItDidNotHappen() = onMain {
        val home = HomeViewModel(engine, ComputerSelectionStore(MemoryKeyValueStore()))
        home.computers.first { it.unreadHere > 0 }
        refused["sessions:markRead"] = IllegalStateException()
        home.markAllRead()
        assertEquals(HomeEvent.Failed(""), home.events.first { it is HomeEvent.Failed })

        // The sessions show unread again; the relay's own words go with the next failure.
        home.computers.first { it.unreadHere > 0 }
        refused["sessions:markRead"] = RelayException(RelayErrorCode.UNKNOWN, "The relay is busy")
        home.markAllRead()
        assertEquals(HomeEvent.Failed("The relay is busy"), home.events.first { it is HomeEvent.Failed })
    }

    @Test
    fun denyingASignInSaysDeniedOnlyOnceTheRelayTookIt() = onMain {
        refused["deviceAuth:deny"] = RelayException(RelayErrorCode.EXPIRED, "That code has expired")
        val link = LinkComputerViewModel(engine, "BCDF-GHJK")
        link.step.first { it is LinkStep.Confirm }
        link.deny()
        assertEquals(LinkStep.Enter(LinkProblem.Expired), link.step.first { it !is LinkStep.Confirm })

        refused["deviceAuth:deny"] = IllegalStateException("socket closed")
        link.lookup()
        link.step.first { it is LinkStep.Confirm }
        link.deny()
        assertEquals(LinkStep.Enter(LinkProblem.Other, "socket closed"), link.step.first { it !is LinkStep.Confirm })

        refused.clear()
        link.lookup()
        link.step.first { it is LinkStep.Confirm }
        link.deny()
        assertEquals(LinkStep.Denied, link.step.first { it !is LinkStep.Confirm })
    }
}
