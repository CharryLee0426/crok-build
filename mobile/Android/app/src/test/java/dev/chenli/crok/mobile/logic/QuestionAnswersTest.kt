package dev.chenli.crok.mobile.logic

import dev.chenli.crok.mobile.data.PendingKind
import dev.chenli.crok.mobile.data.RelayJson
import dev.chenli.crok.mobile.data.SessionDetail
import dev.chenli.crok.mobile.demo.DemoData
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The agent's questions on the phone (relay/DESIGN.md §2 "Questions from any device", §6 the question card). */
class QuestionAnswersTest {
    private val request = DemoData.questionRequest(0)
    private val questions = request.questions!!
    private val theme = questions[0]
    private val pages = questions[1]

    @Test
    fun parsesAQuestionPending() {
        val detail = RelayJson.decodeFromString(
            SessionDetail.serializer(),
            """
            {"_id":"s1","status":"waiting","online":true,
             "pending":{"id":"tc-7","kind":"question","title":"2 questions from Crok","detail":"…",
               "options":[{"optionId":"skip","name":"Skip","kind":"reject_once"}],
               "questions":[
                 {"question":"Which theme?","multiSelect":false,
                  "options":[{"label":"Light","description":"Bright"},{"label":"Dark"}]},
                 {"question":"Which pages?","multiSelect":true,"options":[{"label":"Home"},{"label":"Docs"}]}
               ],
               "at":1760500000000.0}}
            """.trimIndent(),
        )
        val pending = detail.pending!!
        assertEquals(PendingKind.QUESTION, pending.kind)
        assertTrue(pending.isQuestion)
        assertEquals(listOf("skip"), pending.options.map { it.optionId })
        val parsed = pending.questions!!
        assertEquals(listOf("Which theme?", "Which pages?"), parsed.map { it.question })
        assertEquals(listOf(false, true), parsed.map { it.multiSelect })
        assertEquals(listOf("Light", "Dark"), parsed[0].options.map { it.label })
        assertEquals("Bright", parsed[0].options[0].description)
        // A description is optional.
        assertNull(parsed[0].options[1].description)
    }

    @Test
    fun aPermissionPendingStillParses() {
        val detail = RelayJson.decodeFromString(
            SessionDetail.serializer(),
            """
            {"_id":"s1","pending":{"id":"tc-42","kind":"permission","title":"Run npm run build",
              "options":[{"optionId":"o1","name":"Allow","kind":"allow_once"}],"at":1}}
            """.trimIndent(),
        )
        val pending = detail.pending!!
        assertEquals(PendingKind.PERMISSION, pending.kind)
        assertNull(pending.questions)
        assertFalse(pending.isQuestion)
        // An older relay leaves `kind` out: a permission request.
        val older = RelayJson.decodeFromString(
            SessionDetail.serializer(),
            """{"_id":"s1","pending":{"id":"tc-1","title":"Edit a file","options":[]}}""",
        ).pending!!
        assertEquals(PendingKind.PERMISSION, older.kind)
        assertFalse(older.isQuestion)
    }

    @Test
    fun aQuestionWithoutQuestionsFallsBackToItsOptions() {
        // Shown like a permission request (its title and the Skip option) rather than as an empty question card.
        assertFalse(request.copy(questions = null).isQuestion)
        assertFalse(request.copy(questions = emptyList()).isQuestion)
        assertTrue(request.isQuestion)
    }

    @Test
    fun onePickReplacesAndClears() {
        var picks = QuestionPicks().toggle(0, theme, "Light")
        assertEquals(listOf("Light"), picks.selected[0])
        picks = picks.toggle(0, theme, "Dark")
        assertEquals(listOf("Dark"), picks.selected[0])
        assertTrue(picks.isPicked(0, "Dark"))
        assertFalse(picks.isPicked(0, "Light"))
        // Tapping the pick again clears it, so the question can be answered in words only.
        picks = picks.toggle(0, theme, "Dark")
        assertNull(picks.selected[0])
    }

    @Test
    fun severalPicksToggleInTheQuestionsOrder() {
        var picks = QuestionPicks().toggle(1, pages, "Blog").toggle(1, pages, "Home")
        assertEquals(listOf("Home", "Blog"), picks.selected[1])
        picks = picks.toggle(1, pages, "Docs").toggle(1, pages, "Blog")
        assertEquals(listOf("Home", "Docs"), picks.selected[1])
    }

    @Test
    fun buildsTheAnswersPayload() {
        val picks = QuestionPicks()
            .toggle(0, theme, "Dark")
            .withText(0, "  but keep the accent blue ")
            .toggle(1, pages, "Docs")
            .toggle(1, pages, "Home")
        val answers = picks.answers(questions)
        assertEquals(
            listOf(
                QuestionAnswer(theme.question, listOf("Dark"), "but keep the accent blue"),
                QuestionAnswer(pages.question, listOf("Home", "Docs"), null),
            ),
            answers,
        )
        assertEquals(
            listOf(
                mapOf("question" to theme.question, "selected" to listOf("Dark"), "text" to "but keep the accent blue"),
                // No words: `text` is left out.
                mapOf("question" to pages.question, "selected" to listOf("Home", "Docs")),
            ),
            answers.map { it.args() },
        )
    }

    @Test
    fun wordsOnlyAndUnansweredQuestions() {
        // Words only: no picks, the text. A question with neither (or only blanks) is left out.
        val picks = QuestionPicks().withText(0, "Solarized").withText(1, "   ")
        assertEquals(listOf(QuestionAnswer(theme.question, emptyList(), "Solarized")), picks.answers(questions))
        assertEquals(mapOf("question" to theme.question, "selected" to emptyList<String>(), "text" to "Solarized"), picks.answers(questions)[0].args())
        assertTrue(QuestionPicks().answers(questions).isEmpty())
        // Clearing the field forgets the words.
        assertEquals("", picks.withText(0, "").text(0))
    }

    @Test
    fun wordsAreCappedAtTheRelaysLimit() {
        val picks = QuestionPicks().withText(0, "x".repeat(QuestionAnswers.MAX_TEXT + 50))
        assertEquals(QuestionAnswers.MAX_TEXT, picks.text(0).length)
    }

    @Test
    fun sendIsEnabledOnceAnyQuestionIsAnswered() {
        val none = QuestionPicks()
        assertFalse(none.canSend(questions))
        assertNull(none.progress(questions))

        val one = none.toggle(1, pages, "Docs")
        assertTrue(one.canSend(questions))
        assertEquals(1 to 2, one.progress(questions))

        val words = none.withText(0, "Dark, please")
        assertTrue(words.canSend(questions))
        assertEquals(1 to 2, words.progress(questions))

        // Blank words do not count.
        assertFalse(none.withText(0, "  ").canSend(questions))

        val both = one.toggle(0, theme, "Light")
        assertTrue(both.canSend(questions))
        // All answered: just "Send".
        assertNull(both.progress(questions))
        assertEquals(2, both.answeredCount(questions))
    }

    @Test
    fun aSingleQuestionNeverShowsProgress() {
        val single = listOf(theme)
        val picks = QuestionPicks()
        assertFalse(picks.canSend(single))
        assertNull(picks.progress(single))
        assertNull(picks.toggle(0, theme, "Light").progress(single))
    }

    @Test
    fun skipAndAnswerOptionIds() {
        assertEquals("skip", QuestionAnswers.SKIP)
        assertEquals("answer", QuestionAnswers.ANSWER)
        assertEquals(listOf(QuestionAnswers.SKIP), request.options.map { it.optionId })
    }
}
