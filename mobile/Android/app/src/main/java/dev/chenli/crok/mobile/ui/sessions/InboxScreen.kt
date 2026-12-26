package dev.chenli.crok.mobile.ui.sessions

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Inbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.chenli.crok.mobile.R
import dev.chenli.crok.mobile.data.SessionRow
import dev.chenli.crok.mobile.engine.ConnectionState
import dev.chenli.crok.mobile.logic.SessionInbox
import dev.chenli.crok.mobile.logic.SessionList
import dev.chenli.crok.mobile.ui.common.CrokIcons
import dev.chenli.crok.mobile.ui.common.GlassScaffold
import dev.chenli.crok.mobile.ui.common.connectionText
import dev.chenli.crok.mobile.ui.common.glassBarColors
import dev.chenli.crok.mobile.ui.theme.CrokTheme

@Composable
internal fun InboxRow(inbox: SessionInbox, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val colors = CrokTheme.colors
    Column(modifier.fillMaxWidth().background(colors.screen).clickable(onClick = onClick).testTag("inbox-row")) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 76.dp).padding(start = 12.dp, end = 16.dp, top = 10.dp, bottom = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.size(54.dp).background(colors.accent, CircleShape), contentAlignment = Alignment.Center) {
                Icon(Icons.Filled.Inbox, contentDescription = null, tint = colors.onAccent, modifier = Modifier.size(28.dp))
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(stringResource(R.string.inbox_title), fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = colors.textPrimary)
                val scope = stringResource(R.string.inbox_computers)
                val work = if (inbox.working.isEmpty()) "" else " · " + stringResource(R.string.inbox_in_progress, inbox.working.size)
                Text(scope + work, fontSize = 14.sp, color = colors.textSecondary)
            }
            if (inbox.count > 0) {
                Spacer(Modifier.width(8.dp))
                UnreadBadge(inbox.count, muted = false, descriptionRes = R.plurals.sessions_count)
            }
        }
        HorizontalDivider(Modifier.padding(start = 78.dp), color = colors.divider, thickness = 0.5.dp)
    }
}

/** An account-wide route. Opening a session uses its document id and keeps the selected computer unchanged. */
@Composable
internal fun InboxContent(state: SessionsUiState, actions: TopicActions, onBack: () -> Unit, snackbar: SnackbarHostState) {
    val colors = CrokTheme.colors
    val inbox = state.inbox
    GlassScaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            TopAppBar(
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(CrokIcons.Back, contentDescription = stringResource(R.string.action_back)) }
                },
                title = {
                    Column {
                        Text(stringResource(R.string.inbox_title), fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                        val subtitle = if (state.connection == ConnectionState.Connected) {
                            stringResource(R.string.inbox_computers)
                        } else {
                            connectionText(state.connection)
                        }
                        Text(subtitle, fontSize = 13.sp, color = colors.textSecondary)
                    }
                },
                actions = {
                    inbox.next?.let { next ->
                        TextButton(onClick = { actions.onOpen(next) }, modifier = Modifier.testTag("inbox-next")) {
                            Text(stringResource(R.string.inbox_next), color = colors.accent)
                        }
                    }
                },
                colors = glassBarColors(),
            )
        },
    ) { padding ->
        if (inbox.isEmpty) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
                if (state.loading) CircularProgressIndicator(color = colors.accent)
                else Text(stringResource(R.string.inbox_empty), color = colors.textSecondary)
            }
        } else {
            LazyColumn(Modifier.fillMaxSize().testTag("inbox-list"), contentPadding = padding) {
                inboxSection(R.string.inbox_waiting, inbox.waiting, state.now, actions)
                inboxSection(R.string.inbox_errors, inbox.errors, state.now, actions)
                inboxSection(R.string.inbox_replies, inbox.replies, state.now, actions)
                inboxSection(R.string.inbox_working, inbox.working, state.now, actions)
            }
        }
    }
}

private fun LazyListScope.inboxSection(title: Int, rows: List<SessionRow>, now: Long, actions: TopicActions) {
    if (rows.isEmpty()) return
    item(key = title) {
        Text(
            stringResource(title) + " · " + rows.size,
            Modifier.padding(start = 16.dp, top = 16.dp, bottom = 4.dp),
            color = CrokTheme.colors.textSecondary,
            fontWeight = FontWeight.SemiBold,
            fontSize = 14.sp,
        )
    }
    items(rows, key = { it.id }) { row ->
        val location = listOf(row.deviceName, SessionList.projectName(row)).filter { it.isNotBlank() }.joinToString(" · ")
        SwipeableTopicRow(row, now, actions, projectName = location, projectLine = true)
    }
}
