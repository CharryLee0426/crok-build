/**
 * Backend end to end, after scripts/questions-e2e.mjs (which drives a real crok): the agent's questions answered from
 * any device. The crok running the session posts a question request; the phone, the web and another computer of the
 * person all see it; the first answer reaches the crok (picks, and words as notes) and every other answer is refused
 * once the crok drops the request; a skip; answers that do not fit the questions are refused before reaching the crok.
 */
import { describe, expect, test } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { CURRENT_FEATURES, failure, newTest, signIn, useRelayEnv } from "./helpers";
import { link } from "./e2e-harness";
import type { Device } from "./e2e-harness";

useRelayEnv();

const QUESTIONS = [
  {
    question: "Which database should the app use?",
    multiSelect: false,
    options: [{ label: "Postgres", description: "Relational, hosted" }, { label: "SQLite" }],
  },
  {
    question: "Which extras?",
    multiSelect: true,
    options: [{ label: "Auth" }, { label: "Caching" }, { label: "Logging" }],
  },
];

async function ask(computer: Device, hostId: Id<"hosts">, sessionId: string, id: string) {
  await computer.as.mutation(api.bridge.setPending, {
    hostId,
    sessionId,
    pending: {
      id,
      kind: "question",
      title: "The agent has questions",
      options: [{ optionId: "skip", name: "Skip", kind: "reject_once" }],
      questions: QUESTIONS,
      at: Date.now(),
    },
  });
}

async function setup() {
  const t = newTest();
  const person = await signIn(t, "e2e-questions");
  const computer = await link(t, person, "computer", "Mac");
  const pc = await link(t, person, "computer", "PC");
  const phone = await link(t, person, "phone", "Phone");
  const { hostId } = await computer.as.mutation(api.bridge.connect, {
    instanceId: "q",
    app: "tui",
    appVersion: "e2e",
    pid: 1,
    canAdopt: true,
    features: CURRENT_FEATURES,
  });
  const sessionId = "0199-questions";
  const { sessionDocId } = await computer.as.mutation(api.bridge.upsertSession, {
    hostId,
    sessionId,
    fields: { title: "Questions", cwd: "/w", status: "running" },
  });
  return { t, person, computer, pc, phone, hostId, sessionId, sessionDocId };
}

describe("e2e: questions", () => {
  test("every device sees the request; the first answer reaches the crok; later ones are refused", async () => {
    const { person, computer, pc, phone, hostId, sessionId, sessionDocId } = await setup();
    await ask(computer, hostId, sessionId, "ask_1#1");
    await computer.as.mutation(api.bridge.upsertSession, { hostId, sessionId, fields: { status: "waiting" } });
    for (const viewer of [phone.as, person.as, pc.as]) {
      const [group] = await viewer.query(api.sessions.groups, {});
      expect(group.sessions[0]).toMatchObject({ _id: sessionDocId, pendingKind: "question" });
      expect(group.sessions[0]).not.toHaveProperty("pending");
      const seen = await viewer.query(api.sessions.get, { sessionDocId });
      expect(seen.status).toBe("waiting");
      expect(seen.pending).toMatchObject({
        id: "ask_1#1",
        kind: "question",
        options: [{ optionId: "skip" }],
        questions: QUESTIONS,
      });
    }
    const { commandId } = await phone.as.mutation(api.commands.answer, {
      sessionDocId,
      interactionId: "ask_1#1",
      optionId: "answer",
      answers: [
        { question: "Which database should the app use?", selected: ["Postgres"] },
        { question: "Which extras?", selected: ["Auth", "Logging"], text: "Use structured logs" },
      ],
    });
    const delivered = (await computer.as.query(api.bridge.inbox, { hostId })).commands.find(
      (c) => c._id === commandId,
    )!;
    expect(delivered).toMatchObject({
      type: "answer",
      interactionId: "ask_1#1",
      fromKind: "phone",
      fromLabel: "Phone",
    });
    expect(JSON.parse(delivered.text!)).toEqual({
      answers: [
        { question: "Which database should the app use?", selected: ["Postgres"] },
        { question: "Which extras?", selected: ["Auth", "Logging"], text: "Use structured logs" },
      ],
    });
    await computer.as.mutation(api.bridge.claimCommand, { hostId, commandId });
    await computer.as.mutation(api.bridge.setPending, { hostId, sessionId });
    await computer.as.mutation(api.bridge.completeCommand, { hostId, commandId, status: "done" });
    expect((await phone.as.query(api.sessions.get, { sessionDocId })).pending).toBeNull();
    expect((await phone.as.query(api.sessions.list, {}))[0]).not.toHaveProperty("pendingKind");
    expect(
      await failure(
        person.as.mutation(api.commands.answer, { sessionDocId, interactionId: "ask_1#1", optionId: "skip" }),
      ),
    ).toEqual({
      code: "EXPIRED",
      message: "That request was already answered.",
    });
  });

  test("answered on the computer itself, the request is gone for everyone; another computer may answer the next", async () => {
    const { computer, pc, phone, hostId, sessionId, sessionDocId } = await setup();
    await ask(computer, hostId, sessionId, "ask_2#1");
    await computer.as.mutation(api.bridge.setPending, { hostId, sessionId });
    expect(
      (
        await failure(
          phone.as.mutation(api.commands.answer, { sessionDocId, interactionId: "ask_2#1", optionId: "skip" }),
        )
      ).code,
    ).toBe("EXPIRED");

    await ask(computer, hostId, sessionId, "ask_2#2");
    const { commandId } = await pc.as.mutation(api.commands.answer, {
      sessionDocId,
      interactionId: "ask_2#2",
      optionId: "skip",
    });
    expect(
      (await computer.as.query(api.bridge.inbox, { hostId })).commands.find((c) => c._id === commandId),
    ).toMatchObject({
      text: "skip",
      fromKind: "computer",
      fromLabel: "PC",
    });
  });

  test("answers that do not fit the questions never reach the crok", async () => {
    const { computer, phone, hostId, sessionId, sessionDocId } = await setup();
    await ask(computer, hostId, sessionId, "ask_3#1");
    const answer = (answers: { question: string; selected: string[]; text?: string }[], optionId = "answer") =>
      failure(phone.as.mutation(api.commands.answer, { sessionDocId, interactionId: "ask_3#1", optionId, answers }));
    const db = "Which database should the app use?";
    expect((await answer([{ question: "Why?", selected: [] }])).message).toBe("That question was not asked.");
    expect(
      (
        await answer([
          { question: db, selected: ["Postgres"] },
          { question: db, selected: ["SQLite"] },
        ])
      ).message,
    ).toBe("A question is answered twice.");
    expect((await answer([{ question: db, selected: ["Postgres", "SQLite"] }])).message).toBe(
      "That question takes one choice.",
    );
    expect((await answer([{ question: db, selected: ["MySQL"] }])).message).toBe("No such choice.");
    expect((await answer([{ question: db, selected: [], text: "x".repeat(4001) }])).message).toBe(
      "That answer is too long.",
    );
    expect((await answer([{ question: db, selected: [], text: "   " }])).message).toBe(
      "Answer at least one question, or skip.",
    );
    expect((await answer([], "allow")).message).toBe("Answer the questions, or skip.");
    expect((await computer.as.query(api.bridge.inbox, { hostId })).commands).toEqual([]);
    // Words alone answer a question.
    const { commandId } = await phone.as.mutation(api.commands.answer, {
      sessionDocId,
      interactionId: "ask_3#1",
      optionId: "answer",
      answers: [{ question: db, selected: [], text: "Whatever is cheapest" }],
    });
    const text = (await computer.as.query(api.bridge.inbox, { hostId })).commands.find(
      (c) => c._id === commandId,
    )!.text!;
    expect(JSON.parse(text)).toEqual({ answers: [{ question: db, selected: [], text: "Whatever is cheapest" }] });
  });
});
