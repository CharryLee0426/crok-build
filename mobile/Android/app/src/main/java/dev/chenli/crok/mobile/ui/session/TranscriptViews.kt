package dev.chenli.crok.mobile.ui.session

import android.os.SystemClock
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.chenli.crok.mobile.R
import dev.chenli.crok.mobile.logic.Grouping
import dev.chenli.crok.mobile.logic.NoticeKind
import dev.chenli.crok.mobile.logic.RelativeTime
import dev.chenli.crok.mobile.logic.RevealPacer
import dev.chenli.crok.mobile.logic.Tick
import dev.chenli.crok.mobile.logic.TranscriptItem
import dev.chenli.crok.mobile.ui.common.CrokIcons
import dev.chenli.crok.mobile.ui.common.Pill
import dev.chenli.crok.mobile.ui.common.ServicePill
import dev.chenli.crok.mobile.ui.common.errorWords
import dev.chenli.crok.mobile.ui.common.rememberFormatter
import dev.chenli.crok.mobile.ui.theme.CrokTheme
import dev.chenli.crok.mobile.ui.theme.SessionTheme

/** What transcript rows can ask for. */
data class TranscriptActions(
    val onCopy: (String) -> Unit = {},
    val onRetry: (TranscriptItem.User) -> Unit = {},
    val onDelete: (TranscriptItem.User) -> Unit = {},
    /** A bot card's button (`cardId`, the choice's id). */
    val onApplyConfig: (String, String) -> Unit = { _, _ -> },
    /** A prompt's image: the full-screen viewer on that one, with the prompt's other images beside it. */
    val onOpenImages: (ViewerRequest) -> Unit = {},
    /** An A2UI surface action triggered by the user. */
    val onA2uiAction: (dev.chenli.crok.mobile.logic.A2uiActionPayload) -> Unit = {},
)

/** What a bot card shows its choices from: the session's models and its computer. */
data class BotContext(
    val models: ModelState = ModelState(),
    val deviceName: String = "",
    val deviceOnline: Boolean = false,
)

private fun outShape(grouping: Grouping) = RoundedCornerShape(
    topStart = 18.dp,
    topEnd = if (grouping.withOlder) 6.dp else 18.dp,
    bottomEnd = if (grouping.withNewer) 6.dp else 18.dp,
    bottomStart = 18.dp,
)

private fun inShape(grouping: Grouping) = RoundedCornerShape(
    topStart = if (grouping.withOlder) 6.dp else 18.dp,
    topEnd = 18.dp,
    bottomEnd = 18.dp,
    bottomStart = if (grouping.withNewer) 6.dp else 18.dp,
)

private fun Modifier.groupSpacing(grouping: Grouping) = padding(top = if (grouping.withOlder) 2.dp else 10.dp)

@Composable
fun TranscriptRow(item: TranscriptItem, now: Long, actions: TranscriptActions, bot: BotContext = BotContext()) {
    when (item) {
        is TranscriptItem.Bot -> BotCardRow(item.card, bot, actions.onApplyConfig)
        is TranscriptItem.Day -> DayHeader(item, now)
        is TranscriptItem.User -> UserBubble(item, actions, bot.deviceName)
        is TranscriptItem.Assistant -> AssistantBubble(item, actions)
        is TranscriptItem.Thought -> ThoughtRow(item)
        is TranscriptItem.Tool -> ToolCard(item, actions)
        is TranscriptItem.Notice -> NoticeRow(item)
        is TranscriptItem.A2ui -> A2uiSurfaceCard(item, actions.onA2uiAction)
    }
}

@Composable
private fun DayHeader(item: TranscriptItem.Day, now: Long) {
    val formatter = rememberFormatter()
    val session = SessionTheme.current
    Box(Modifier.fillMaxWidth().padding(top = 16.dp, bottom = 6.dp), contentAlignment = Alignment.Center) {
        val label = formatter.dayLabel(RelativeTime.dayLabel(item.date, now, formatter.zone))
        if (session.serviceBackground != null && session.serviceText != null) {
            ServicePill(label, session.serviceText, session.serviceBackground)
        } else {
            Pill(label)
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun UserBubble(item: TranscriptItem.User, actions: TranscriptActions, computer: String) {
    val colors = CrokTheme.colors
    val session = SessionTheme.current
    val formatter = rememberFormatter()
    var menu by remember { mutableStateOf(false) }
    val failed = item.tick == Tick.Failed
    Column(
        Modifier.fillMaxWidth().groupSpacing(item.grouping).padding(end = 10.dp),
        horizontalAlignment = Alignment.End,
    ) {
        Row(Modifier.fillMaxWidth(0.86f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.End) {
            if (failed) {
                Box {
                    IconButton(onClick = { menu = true }, modifier = Modifier.size(36.dp)) {
                        Icon(CrokIcons.Error, contentDescription = stringResource(R.string.tick_failed), tint = colors.danger)
                    }
                    DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.action_retry)) },
                            onClick = {
                                menu = false
                                actions.onRetry(item)
                            },
                        )
                        DropdownMenuItem(
                            text = { Text(stringResource(R.string.action_delete), color = colors.danger) },
                            onClick = {
                                menu = false
                                actions.onDelete(item)
                            },
                        )
                    }
                }
            }
            // Photos show inside the bubble above the text (Telegram's media with a caption); files and pictures that
            // cannot be shown as rows under them.
            val images = item.attachments.filter { it.isImage && it.preview != null }
            val rows = item.attachments.filter { !(it.isImage && it.preview != null) }
            val hasText = item.text.isNotBlank()
            val shape = outShape(item.grouping)
            val meta = session.outMeta
            // Time and label on the bubble: muted ordinary text on light blue, translucent white on dark blue, or the
            // session theme's own colour; on a dark pill over the picture when the bubble is pictures alone.
            val metaRow: @Composable (Color, Boolean) -> Unit = { color, onPicture ->
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    if (item.remote && item.fromLabel != null) {
                        Icon(CrokIcons.Phone, contentDescription = null, tint = color, modifier = Modifier.size(12.dp))
                        Text(stringResource(R.string.message_from, item.fromLabel), fontSize = 12.sp, color = color, maxLines = 1)
                        Spacer(Modifier.width(2.dp))
                    }
                    Text(formatter.time(item.at), fontSize = 12.sp, color = color)
                    item.tick?.let { TickIcon(it, onPicture) }
                }
            }
            Column(
                Modifier
                    .weight(1f, fill = false)
                    .clip(shape)
                    .background(session.bubbleOut)
                    .combinedClickable(onClick = { if (failed) menu = true }, onLongClick = { if (hasText) actions.onCopy(item.text) })
                    .then(if (images.isNotEmpty()) Modifier.width(IntrinsicSize.Min) else Modifier),
                horizontalAlignment = Alignment.End,
            ) {
                if (images.isNotEmpty()) {
                    val picturesOnly = !hasText && rows.isEmpty()
                    Box(Modifier.padding(2.dp)) {
                        BubbleImages(
                            images = images,
                            shape = RoundedCornerShape(16.dp),
                            minWidth = if (hasText) 200.dp else 0.dp,
                            onOpen = { index -> actions.onOpenImages(ViewerRequest(images, index)) },
                            overlay = if (picturesOnly) {
                                {
                                    Box(Modifier.clip(RoundedCornerShape(10.dp)).background(Color.Black.copy(alpha = 0.45f)).padding(horizontal = 6.dp, vertical = 2.dp)) {
                                        metaRow(Color.White, true)
                                    }
                                }
                            } else {
                                null
                            },
                        )
                    }
                    if (picturesOnly) return@Column
                }
                if (rows.isNotEmpty()) {
                    Column(Modifier.align(Alignment.Start).padding(start = 8.dp, end = 10.dp, top = if (images.isEmpty()) 6.dp else 2.dp)) {
                        rows.forEach { FileRow(it, computer, session.onBubbleOut, meta) }
                    }
                }
                Column(
                    Modifier.padding(start = 12.dp, end = 10.dp, top = if (item.attachments.isEmpty()) 8.dp else 2.dp, bottom = 6.dp),
                    horizontalAlignment = Alignment.End,
                ) {
                    if (hasText || item.attachments.isEmpty()) {
                        Text(item.text, style = MaterialTheme.typography.bodyLarge, color = session.onBubbleOut, modifier = Modifier.align(Alignment.Start))
                    }
                    metaRow(meta, false)
                }
            }
        }
        if (failed && item.error != null) {
            Text(
                stringResource(R.string.prompt_not_sent, errorWords(item.error)),
                color = colors.danger,
                fontSize = 12.sp,
                modifier = Modifier.padding(top = 2.dp, end = 4.dp),
            )
        }
    }
}

@Composable
private fun TickIcon(tick: Tick, onPicture: Boolean = false) {
    val colors = CrokTheme.colors
    val session = SessionTheme.current
    val check = if (onPicture) Color.White else session.outTick
    val clock = if (onPicture) Color.White else session.outMeta
    val (icon, tint, label) = when (tick) {
        Tick.Clock -> Triple(CrokIcons.Clock, clock, R.string.tick_clock)
        Tick.Sent -> Triple(CrokIcons.Check, check, R.string.tick_sent)
        Tick.Done -> Triple(CrokIcons.DoneAll, check, R.string.tick_done)
        Tick.Failed -> Triple(CrokIcons.Error, colors.danger, R.string.tick_failed)
    }
    Icon(icon, contentDescription = stringResource(label), tint = tint, modifier = Modifier.size(15.dp))
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun AssistantBubble(item: TranscriptItem.Assistant, actions: TranscriptActions) {
    val colors = CrokTheme.colors
    val formatter = rememberFormatter()
    val shown = rememberRevealedLength(item.key, item.text.length, item.streaming)
    val text = if (shown >= item.text.length) item.text else item.text.take(shown)
    Box(Modifier.fillMaxWidth(0.92f).groupSpacing(item.grouping).padding(start = 10.dp)) {
        Column(
            Modifier
                .clip(inShape(item.grouping))
                .background(colors.bubbleIn)
                .border(0.5.dp, colors.divider, inShape(item.grouping))
                .combinedClickable(onClick = {}, onLongClick = { actions.onCopy(item.text) })
                .padding(start = 12.dp, end = 12.dp, top = 9.dp, bottom = 6.dp),
        ) {
            MarkdownText(text, onCopyCode = actions.onCopy)
            Row(Modifier.align(Alignment.End).padding(top = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                if (item.streaming) {
                    CircularProgressIndicator(Modifier.size(10.dp), strokeWidth = 1.5.dp, color = colors.accent)
                    Spacer(Modifier.width(6.dp))
                }
                Text(formatter.time(item.at), fontSize = 12.sp, color = colors.textTertiary)
            }
        }
    }
}

/**
 * How many characters of a streaming reply to show now (see [RevealPacer]). Text that was already there when the row
 * appeared shows at once; growth is revealed at the observed chunk pace and finishes within 0.3 s at turn end.
 */
@Composable
fun rememberRevealedLength(key: String, length: Int, streaming: Boolean): Int {
    val pacer = remember(key) { RevealPacer(length, SystemClock.uptimeMillis()) }
    var shown by remember(key) { mutableIntStateOf(length) }
    val streamingNow by rememberUpdatedState(streaming)
    LaunchedEffect(key, length) {
        pacer.onText(length, SystemClock.uptimeMillis())
        shown = pacer.revealed
        while (!pacer.caughtUp) {
            withFrameMillis { }
            shown = pacer.advance(SystemClock.uptimeMillis(), streamingNow)
        }
        shown = length
    }
    return shown
}

fun toolIcon(kind: String?): ImageVector = when (kind) {
    "read" -> CrokIcons.Document
    "edit" -> CrokIcons.Edit
    "delete" -> CrokIcons.Delete
    "move" -> CrokIcons.Move
    "search" -> CrokIcons.Search
    "execute" -> CrokIcons.Terminal
    "think" -> CrokIcons.Bulb
    "fetch" -> CrokIcons.Globe
    else -> CrokIcons.Build
}

@Composable
private fun NoticeRow(item: TranscriptItem.Notice) {
    val colors = CrokTheme.colors
    val session = SessionTheme.current
    val (text, fg, bg) = when (item.kind) {
        NoticeKind.Stopped -> Triple(stringResource(R.string.notice_stopped), colors.textSecondary, colors.card)
        NoticeKind.MaxTokens -> Triple(stringResource(R.string.notice_max_tokens), colors.warning, colors.warningContainer)
        NoticeKind.Refusal -> Triple(stringResource(R.string.notice_refusal), colors.warning, colors.warningContainer)
        NoticeKind.Error -> Triple(item.text.ifBlank { stringResource(R.string.tool_failed) }, colors.danger, colors.dangerContainer)
        NoticeKind.Info -> Triple(item.text, colors.textSecondary, colors.card)
    }
    // On a themed background the neutral notices are service capsules (Telegram's); warnings and errors keep their colour.
    val service = item.kind == NoticeKind.Stopped || item.kind == NoticeKind.Info
    Box(Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 8.dp), contentAlignment = Alignment.Center) {
        if (service && session.serviceBackground != null && session.serviceText != null) {
            ServicePill(text, session.serviceText, session.serviceBackground)
        } else {
            Pill(text, color = fg, background = bg)
        }
    }
}
