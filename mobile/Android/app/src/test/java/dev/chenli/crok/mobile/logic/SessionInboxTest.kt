package dev.chenli.crok.mobile.logic

import dev.chenli.crok.mobile.data.PendingKind
import dev.chenli.crok.mobile.data.RelayJson
import dev.chenli.crok.mobile.data.SessionGroup
import dev.chenli.crok.mobile.data.SessionRow
import dev.chenli.crok.mobile.data.SessionStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SessionInboxTest {
    private fun row(id: String, status: String, at: Long = 0, unread: Int = 0) =
        SessionRow(id, status = status, deviceOnline = true, online = true, lastActivityAt = at, unread = unread)

    private fun group(device: String, vararg rows: SessionRow) =
        SessionGroup("$device:/code", deviceId = device, deviceOnline = true, sessions = rows.map { it.copy(deviceId = device) })

    @Test
    fun countsSessionsAcrossComputersWithOldestRequestsFirst() {
        val first = group(
            "mac",
            row("z", SessionStatus.WAITING, 10),
            row("new", SessionStatus.WAITING, 30),
            row("start", SessionStatus.RUNNING, 40, unread = 2).copy(online = false, starting = true),
            row("failed", SessionStatus.ERROR, 20).copy(online = false, starting = true),
            row("running", SessionStatus.RUNNING, unread = 4),
            row("read", SessionStatus.IDLE),
        )
        val second = group(
            "studio",
            row("a", SessionStatus.WAITING, 10, unread = 3).copy(pendingKind = PendingKind.QUESTION),
            row("offline", SessionStatus.IDLE, 50, unread = 5).copy(deviceOnline = false, online = false),
            row("reply", SessionStatus.IDLE, unread = 1),
            row("error", SessionStatus.ERROR, 30),
        )
        val inbox = SessionInbox.from(listOf(first, second))
        assertEquals(listOf("a", "z", "new"), inbox.waiting.map { it.id })
        assertEquals(PendingKind.QUESTION, inbox.waiting.first().pendingKind)
        assertEquals(listOf("error", "failed"), inbox.errors.map { it.id })
        assertEquals(listOf("offline", "reply"), inbox.replies.map { it.id })
        assertEquals(listOf("start", "running"), inbox.working.map { it.id })
        assertEquals(7, inbox.count)
        assertEquals("a", inbox.next?.id)
        assertEquals(Forum.Activity.Waiting, Forum.activity(first))
        val read = second.copy(sessions = second.sessions.map { it.copy(unread = 0) })
        assertEquals(5, SessionInbox.from(listOf(first, read)).count)
    }

    @Test
    fun ignoresArchivedAndStaleSessionsAndKeepsWorkOutOfBadge() {
        val quiet = group(
            "mac",
            row("archived", SessionStatus.WAITING).copy(archived = true),
            row("offline", SessionStatus.WAITING, unread = 2).copy(deviceOnline = false),
            row("closed", SessionStatus.WAITING).copy(online = false),
            row("old", SessionStatus.RUNNING, unread = 2).copy(online = false),
        )
        assertTrue(SessionInbox.from(listOf(quiet)).isEmpty)
        val working = SessionInbox.from(listOf(quiet, group("studio", row("busy", SessionStatus.RUNNING))))
        assertFalse(working.isEmpty)
        assertEquals(0, working.count)
        assertNull(working.next)
    }

    @Test
    fun decodesBothOldAndNewRelayRows() {
        assertNull(RelayJson.decodeFromString<SessionRow>("""{"_id":"old"}""").pendingKind)
        assertEquals(
            PendingKind.PERMISSION,
            RelayJson.decodeFromString<SessionRow>("""{"_id":"new","pendingKind":"permission"}""").pendingKind,
        )
    }
}
