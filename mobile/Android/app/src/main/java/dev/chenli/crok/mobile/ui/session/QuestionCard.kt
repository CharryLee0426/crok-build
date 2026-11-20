package dev.chenli.crok.mobile.ui.session

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.chenli.crok.mobile.R
import dev.chenli.crok.mobile.data.PendingInteraction
import dev.chenli.crok.mobile.data.PendingQuestion
import dev.chenli.crok.mobile.logic.QuestionAnswer
import dev.chenli.crok.mobile.logic.QuestionAnswers
import dev.chenli.crok.mobile.logic.QuestionPicks
import dev.chenli.crok.mobile.ui.common.CrokIcons
import dev.chenli.crok.mobile.ui.common.GlassShapes
import dev.chenli.crok.mobile.ui.theme.CrokTheme

/**
 * The agent's questions the session waits on (relay/DESIGN.md §6): each question with its choices (radio rows for one
 * pick, checkbox rows for several, a choice's description under its label) and an "Other answer…" field for the
 * person's own words, then Skip and Send. Any device may answer; the first answer counts. The questions scroll inside
 * the card once they are taller than about half the room left above the keyboard, so the card never pushes the
 * composer or its own buttons out of sight.
 */
@Composable
internal fun QuestionCard(
    pending: PendingInteraction,
    computer: String,
    answering: Boolean,
    onAnswer: (String, List<QuestionAnswer>) -> Unit,
    onSkip: (String) -> Unit,
) {
    val colors = CrokTheme.colors
    val questions = pending.questions.orEmpty()
    // A new request starts empty.
    var picks by remember(pending.id) { mutableStateOf(QuestionPicks()) }
    val scroll = rememberScrollState()
    Column(
        Modifier
            .padding(bottom = 8.dp)
            .fillMaxWidth()
            .clip(GlassShapes.rounded(20.dp))
            .background(colors.warningContainer.copy(alpha = 0.96f))
            .padding(top = 12.dp, start = 12.dp, end = 12.dp, bottom = 10.dp)
            .testTag("question-card"),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(CrokIcons.Warning, contentDescription = null, tint = colors.warning, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(6.dp))
            Text(
                stringResource(R.string.permission_asks, computer),
                color = colors.warning,
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
                modifier = Modifier.semantics { heading() },
            )
        }
        Spacer(Modifier.height(4.dp))
        Column(
            Modifier
                .fillMaxWidth()
                .heightIn(max = questionListMaxHeight())
                .verticalScroll(scroll)
                .testTag("question-list"),
        ) {
            questions.forEachIndexed { index, question ->
                if (index > 0) Spacer(Modifier.height(10.dp))
                QuestionBlock(
                    index = index,
                    question = question,
                    picks = picks,
                    enabled = !answering,
                    onToggle = { label -> picks = picks.toggle(index, question, label) },
                    onText = { text -> picks = picks.withText(index, text) },
                )
            }
        }
        if (scroll.canScrollForward || scroll.canScrollBackward) {
            HorizontalDivider(color = colors.divider, modifier = Modifier.padding(top = 2.dp))
        }
        Spacer(Modifier.height(8.dp))
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (answering) {
                val sending = stringResource(R.string.tick_clock)
                CircularProgressIndicator(
                    Modifier.size(18.dp).semantics { contentDescription = sending },
                    strokeWidth = 2.dp,
                    color = colors.textSecondary,
                )
                Spacer(Modifier.weight(1f))
            }
            val shape = RoundedCornerShape(20.dp)
            val padding = PaddingValues(horizontal = 16.dp, vertical = 8.dp)
            OutlinedButton(
                onClick = { onSkip(pending.id) },
                enabled = !answering,
                shape = shape,
                contentPadding = padding,
                modifier = Modifier.testTag("question-skip"),
            ) {
                Text(
                    stringResource(R.string.question_skip),
                    fontSize = 14.sp,
                    color = if (answering) colors.textTertiary else colors.textPrimary,
                )
            }
            val progress = picks.progress(questions)
            Button(
                onClick = { onAnswer(pending.id, picks.answers(questions)) },
                enabled = !answering && picks.canSend(questions),
                shape = shape,
                contentPadding = padding,
                colors = ButtonDefaults.buttonColors(containerColor = colors.accent, contentColor = colors.onAccent),
                modifier = Modifier.testTag("question-send"),
            ) {
                Text(
                    if (progress == null) {
                        stringResource(R.string.composer_send)
                    } else {
                        stringResource(R.string.question_send_progress, progress.first, progress.second)
                    },
                    fontSize = 14.sp,
                )
            }
        }
    }
}

/**
 * About half the window's height above the keyboard: the questions scroll beyond it. With the keyboard open there is
 * less room, so the cap shrinks with it and the composer stays in sight.
 */
@Composable
private fun questionListMaxHeight(): Dp {
    val density = LocalDensity.current
    val window = LocalWindowInfo.current.containerSize.height
    val keyboard = WindowInsets.ime.getBottom(density)
    val room = with(density) { (window - keyboard).coerceAtLeast(0).toDp() }
    return (room * 0.45f).coerceAtLeast(MinQuestionList)
}

private val MinQuestionList = 96.dp

@Composable
private fun QuestionBlock(
    index: Int,
    question: PendingQuestion,
    picks: QuestionPicks,
    enabled: Boolean,
    onToggle: (String) -> Unit,
    onText: (String) -> Unit,
) {
    val colors = CrokTheme.colors
    Text(
        question.question,
        color = colors.textPrimary,
        fontSize = 15.sp,
        fontWeight = FontWeight.SemiBold,
        modifier = Modifier
            .padding(top = 4.dp, bottom = 2.dp)
            // A new request's first question is read out when it arrives.
            .then(if (index == 0) Modifier.semantics { liveRegion = LiveRegionMode.Polite } else Modifier),
    )
    Column(if (question.multiSelect) Modifier else Modifier.selectableGroup()) {
        question.options.forEach { option ->
            val picked = picks.isPicked(index, option.label)
            val rowModifier = if (question.multiSelect) {
                Modifier.toggleable(value = picked, enabled = enabled, role = Role.Checkbox, onValueChange = { onToggle(option.label) })
            } else {
                Modifier.selectable(selected = picked, enabled = enabled, role = Role.RadioButton, onClick = { onToggle(option.label) })
            }
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .then(rowModifier)
                    .heightIn(min = 40.dp)
                    .padding(vertical = 2.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (question.multiSelect) {
                    Checkbox(
                        checked = picked,
                        onCheckedChange = null,
                        enabled = enabled,
                        colors = CheckboxDefaults.colors(checkedColor = colors.accent, uncheckedColor = colors.textSecondary),
                        modifier = Modifier.padding(horizontal = 8.dp),
                    )
                } else {
                    RadioButton(
                        selected = picked,
                        onClick = null,
                        enabled = enabled,
                        colors = RadioButtonDefaults.colors(selectedColor = colors.accent, unselectedColor = colors.textSecondary),
                        modifier = Modifier.padding(horizontal = 8.dp),
                    )
                }
                Column(Modifier.weight(1f).padding(vertical = 4.dp, horizontal = 4.dp)) {
                    Text(option.label, color = colors.textPrimary, fontSize = 14.sp)
                    option.description?.takeIf { it.isNotBlank() }?.let {
                        Text(it, color = colors.textSecondary, fontSize = 12.sp, lineHeight = 16.sp)
                    }
                }
            }
        }
    }
    OtherAnswerField(index, picks.text(index), enabled, onText)
}

/** The question's "Other answer…" field: the person's own words, sent with (or instead of) the picks. */
@Composable
private fun OtherAnswerField(index: Int, text: String, enabled: Boolean, onText: (String) -> Unit) {
    val colors = CrokTheme.colors
    val hint = stringResource(R.string.question_other_hint)
    BasicTextField(
        value = text,
        onValueChange = { onText(it.take(QuestionAnswers.MAX_TEXT)) },
        enabled = enabled,
        textStyle = MaterialTheme.typography.bodyMedium.copy(color = colors.textPrimary),
        cursorBrush = SolidColor(colors.accent),
        maxLines = 4,
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        modifier = Modifier
            .padding(top = 4.dp)
            .fillMaxWidth()
            .semantics { contentDescription = hint }
            .testTag("question-other-$index"),
        decorationBox = { field ->
            Box(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(colors.card)
                    .padding(horizontal = 12.dp, vertical = 9.dp),
                contentAlignment = Alignment.CenterStart,
            ) {
                if (text.isEmpty()) {
                    Text(hint, style = MaterialTheme.typography.bodyMedium, color = colors.textTertiary, maxLines = 1)
                }
                field()
            }
        },
    )
}
