package dev.chenli.crok.mobile.ui.session

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import dev.chenli.crok.mobile.data.PendingQuestionOption
import dev.chenli.crok.mobile.demo.DemoData
import dev.chenli.crok.mobile.engine.ConnectionState
import dev.chenli.crok.mobile.engine.TranscriptState
import dev.chenli.crok.mobile.logic.QuestionAnswer
import dev.chenli.crok.mobile.ui.theme.CrokTheme
import java.time.LocalDateTime
import java.time.ZoneOffset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** The question card above the composer: picks, words, Skip and Send, and a card that never crowds out the composer. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], qualifiers = "w411dp-h891dp-normal-long-notround-any-420dpi-keyshidden-nonav")
class QuestionCardTest {
    @get:Rule
    val compose = createComposeRule()

    private val now = LocalDateTime.of(2026, 10, 15, 15, 42).toInstant(ZoneOffset.UTC).toEpochMilli()
    private val answered = mutableListOf<Pair<String, List<QuestionAnswer>>>()
    private val skipped = mutableListOf<Pair<String, String>>()
    private var pending by mutableStateOf(DemoData.questionRequest(now))

    private fun state(): SessionUiState {
        val session = DemoData.sessions(now).first { it.id == DemoData.WAITING_SESSION }
        return SessionUiState.build(
            row = session.row(),
            detail = session.detail.copy(pending = pending),
            gone = false,
            transcript = TranscriptState(DemoData.waitingEvents(now).sortedByDescending { it.seq }, loaded = true, historyComplete = true),
            prompts = emptyList(),
            optimistic = emptyList(),
            connection = ConnectionState.Connected,
            zone = ZoneOffset.UTC,
        )
    }

    private fun open() {
        compose.setContent {
            CrokTheme(dark = false) {
                SessionContent(
                    state(),
                    draft = "",
                    now = now,
                    actions = SessionActions(
                        onAnswer = { id, option -> skipped += id to option },
                        onAnswerQuestions = { id, answers -> answered += id to answers },
                    ),
                )
            }
        }
    }

    @Test
    fun sendsPicksAndWords() {
        open()
        val send = compose.onNodeWithTag("question-send")
        send.assertIsNotEnabled().assertTextEquals("Send")

        compose.onNodeWithText("Docs").performClick()
        send.assertIsEnabled().assertTextEquals("Send (1 of 2)")
        compose.onNodeWithText("Home").performClick()
        compose.onNodeWithTag("question-other-0").performTextInput("Match the docs site")
        send.assertTextEquals("Send")
        send.performClick()

        val question = pending.questions!!
        assertEquals(
            listOf(
                DemoData.QUESTION_REQUEST to listOf(
                    QuestionAnswer(question[0].question, emptyList(), "Match the docs site"),
                    QuestionAnswer(question[1].question, listOf("Home", "Docs"), null),
                ),
            ),
            answered,
        )
        assertTrue(skipped.isEmpty())
    }

    @Test
    fun skips() {
        open()
        compose.onNodeWithTag("question-skip").performClick()
        assertEquals(listOf(DemoData.QUESTION_REQUEST to "skip"), skipped)
        assertTrue(answered.isEmpty())
    }

    @Test
    fun aNewRequestStartsEmpty() {
        open()
        compose.onNodeWithText("Dark").performClick()
        compose.onNodeWithTag("question-send").assertTextEquals("Send (1 of 2)")
        pending = pending.copy(id = "demo-question-2")
        compose.waitForIdle()
        compose.onNodeWithTag("question-send").assertIsNotEnabled().assertTextEquals("Send")
    }

    @Test
    fun manyQuestionsScrollInsideTheCard() {
        val base = DemoData.questionRequest(now)
        pending = base.copy(
            questions = (1..8).map { n ->
                val q = base.questions!![(n - 1) % 2]
                q.copy(question = "$n. ${q.question}", options = q.options + PendingQuestionOption("Something else", "Ask me again later"))
            },
        )
        open()
        val screen = compose.onRoot().getBoundsInRoot()
        val list = compose.onNodeWithTag("question-list").getBoundsInRoot()
        // About half the screen at most; the card's buttons and the composer stay in sight.
        assertTrue("list ${list.height} of ${screen.height}", list.height <= screen.height * 0.5f)
        assertTrue(list.height >= 200.dp)
        compose.onNodeWithTag("question-send").assertIsDisplayed()
        compose.onNodeWithTag("question-skip").assertIsDisplayed()
        compose.onNodeWithTag("composer-field").assertIsDisplayed()
        val field = compose.onNodeWithTag("composer-field").getBoundsInRoot()
        assertTrue(field.bottom <= screen.bottom)
        assertTrue(field.height >= 20.dp)
    }
}
