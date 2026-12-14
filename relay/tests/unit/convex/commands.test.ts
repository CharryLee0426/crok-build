/**
 * convex/commands.ts `questionAnswerText`: how a device's answers to the agent's questions are checked against the
 * questions asked and packed into the `answer` command.
 */
import { describe, expect, test } from "vitest";
import { questionAnswerText } from "../../../convex/commands";

const questions = [
  { question: "Which colour?", multiSelect: false, options: [{ label: "Red" }, { label: "Blue" }] },
  {
    question: "Which toppings?",
    multiSelect: true,
    options: [{ label: "Cheese" }, { label: "Ham" }, { label: "Olives" }],
  },
];

function codeOf(work: () => unknown): { code?: string; message?: string } {
  try {
    work();
  } catch (error) {
    return (error as { data?: { code?: string; message?: string } }).data ?? {};
  }
  return {};
}

describe("questionAnswerText", () => {
  test("answers become the command's JSON, in the order given", () => {
    const text = questionAnswerText(questions, [
      { question: "Which toppings?", selected: ["Ham", "Cheese"] },
      { question: "Which colour?", selected: ["Blue"], text: "the darker one" },
    ]);
    expect(JSON.parse(text)).toEqual({
      answers: [
        { question: "Which toppings?", selected: ["Ham", "Cheese"] },
        { question: "Which colour?", selected: ["Blue"], text: "the darker one" },
      ],
    });
  });

  test("a repeated pick counts once", () => {
    const text = questionAnswerText(questions, [{ question: "Which toppings?", selected: ["Ham", "Ham"] }]);
    expect(JSON.parse(text).answers[0].selected).toEqual(["Ham"]);
  });

  test("words alone answer a question; blank words do not", () => {
    expect(
      JSON.parse(questionAnswerText(questions, [{ question: "Which colour?", selected: [], text: "green" }])),
    ).toEqual({
      answers: [{ question: "Which colour?", selected: [], text: "green" }],
    });
    expect(
      JSON.parse(
        questionAnswerText(questions, [
          { question: "Which colour?", selected: ["Red"], text: "   " },
          { question: "Which toppings?", selected: [], text: " " },
        ]),
      ),
    ).toEqual({ answers: [{ question: "Which colour?", selected: ["Red"] }] });
  });

  test.each([
    [
      "a question that was not asked",
      [{ question: "Which size?", selected: ["Large"] }],
      "That question was not asked.",
    ],
    [
      "a question answered twice",
      [
        { question: "Which colour?", selected: ["Red"] },
        { question: "Which colour?", selected: ["Blue"] },
      ],
      "A question is answered twice.",
    ],
    ["a choice that is not offered", [{ question: "Which colour?", selected: ["Green"] }], "No such choice."],
    [
      "two picks for a single choice",
      [{ question: "Which colour?", selected: ["Red", "Blue"] }],
      "That question takes one choice.",
    ],
    [
      "words that are too long",
      [{ question: "Which colour?", selected: [], text: "x".repeat(4_001) }],
      "That answer is too long.",
    ],
    ["no answers", [], "Answer at least one question, or skip."],
    ["only empty answers", [{ question: "Which colour?", selected: [] }], "Answer at least one question, or skip."],
  ])("refuses %s", (_label, answers, message) => {
    expect(codeOf(() => questionAnswerText(questions, answers))).toEqual({ code: "INVALID", message });
  });

  test("4,000 characters of words are fine", () => {
    expect(() =>
      questionAnswerText(questions, [{ question: "Which colour?", selected: [], text: "x".repeat(4_000) }]),
    ).not.toThrow();
  });
});
