package dev.chenli.crok.mobile.logic

import dev.chenli.crok.mobile.data.PendingQuestion

/**
 * One answer to one of the agent's questions, as `commands:answer` takes it (relay/DESIGN.md §2, "Questions from any
 * device"): the labels of the picked choices, in the question's order, and the person's own words.
 */
data class QuestionAnswer(
    val question: String,
    val selected: List<String>,
    val text: String? = null,
) {
    /** The `answers` entry (`text` left out when there are no words). */
    fun args(): Map<String, Any?> = buildMap {
        put("question", question)
        put("selected", selected)
        text?.let { put("text", it) }
    }
}

/**
 * What the question card holds while the person answers: per question (by index), the picked choices' labels and the
 * words typed into its "Other answer…" field. Picks and words may coexist; both are sent.
 */
data class QuestionPicks(
    val selected: Map<Int, List<String>> = emptyMap(),
    val texts: Map<Int, String> = emptyMap(),
) {
    fun isPicked(index: Int, label: String): Boolean = selected[index].orEmpty().contains(label)

    fun text(index: Int): String = texts[index].orEmpty()

    /**
     * Taps [label] of question [index]: for one pick it replaces the pick (tapping the picked choice again clears it, so
     * the person can answer in words only); for [PendingQuestion.multiSelect] it toggles that choice. Picks keep the
     * question's own order.
     */
    fun toggle(index: Int, question: PendingQuestion, label: String): QuestionPicks {
        val current = selected[index].orEmpty()
        val next = when {
            label in current -> current - label
            question.multiSelect -> question.options.map { it.label }.filter { it in current || it == label }
            else -> listOf(label)
        }
        return copy(selected = if (next.isEmpty()) selected - index else selected + (index to next))
    }

    fun withText(index: Int, text: String): QuestionPicks =
        copy(texts = if (text.isEmpty()) texts - index else texts + (index to text.take(QuestionAnswers.MAX_TEXT)))

    /** Whether question [index] has a pick or words. */
    fun isAnswered(index: Int): Boolean = selected[index].orEmpty().isNotEmpty() || text(index).isNotBlank()

    /** The answers to send: one per question with a pick or words, in the questions' order. */
    fun answers(questions: List<PendingQuestion>): List<QuestionAnswer> = questions.mapIndexedNotNull { index, question ->
        val labels = question.options.map { it.label }
        val picks = selected[index].orEmpty().filter { it in labels }
        val words = text(index).trim().takeIf { it.isNotEmpty() }
        if (picks.isEmpty() && words == null) null else QuestionAnswer(question.question, picks, words)
    }

    fun answeredCount(questions: List<PendingQuestion>): Int = questions.indices.count(::isAnswered)

    /** Send is enabled once at least one question has a pick or words. */
    fun canSend(questions: List<PendingQuestion>): Boolean = answeredCount(questions) > 0

    /**
     * The "(1 of 2)" part of the Send button: answered and total while some of several questions are still unanswered
     * (and at least one is answered); null otherwise, when the button reads just "Send".
     */
    fun progress(questions: List<PendingQuestion>): Pair<Int, Int>? {
        val answered = answeredCount(questions)
        return if (questions.size > 1 && answered in 1 until questions.size) answered to questions.size else null
    }
}

object QuestionAnswers {
    /** `commands:answer`'s `optionId` for answering the questions (with `answers`). */
    const val ANSWER = "answer"

    /** `commands:answer`'s `optionId` for skipping them (the agent hears the person declined). */
    const val SKIP = "skip"

    /** The longest answer in the person's own words the relay takes. */
    const val MAX_TEXT = 4_000
}
