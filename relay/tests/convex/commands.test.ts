/**
 * convex/commands.ts: what a phone or the web asks a computer to do. Each command is checked against the session's
 * owner and against whether any crok there can take it (the error says what to do: start crok, or update it); a
 * session nobody runs gets what the relay can answer itself (stored info, a stop that drops queued prompts).
 */
import { describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  MINUTE,
  T0,
  connect,
  failure,
  getDoc,
  linkDevice,
  mirror,
  newTest,
  pick,
  signIn,
  upload,
  useRelayEnv,
} from "./helpers";
import type { Actor, TestConvex } from "./helpers";

useRelayEnv();

async function world() {
  const t = newTest();
  const ada = await signIn(t, "ada");
  const bob = await signIn(t, "bob");
  const mac = await linkDevice(t, ada, "computer", "Mac");
  const phone = await linkDevice(t, ada, "phone", "Ada's Phone");
  const hostId = await connect(mac.as);
  const sessionDocId = await mirror(mac.as, hostId, "s", { model: "grok-4", effort: "high" });
  return { t, ada, bob, mac, phone, hostId, sessionDocId };
}

/** The session is left on the computer's disk only: no crok runs it. */
async function close(mac: { as: Actor }, hostId: Id<"hosts">, sessionId = "s") {
  await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId });
}

async function commandsOf(t: TestConvex, sessionDocId: Id<"sessions">) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("commands")
      .withIndex("by_session", (q) => q.eq("sessionDocId", sessionDocId))
      .collect(),
  );
}

describe("commands:sendPrompt", () => {
  test("queues the trimmed prompt for the crok running the session, labelled with its sender", async () => {
    const { t, ada, phone, mac, sessionDocId } = await world();
    const { commandId } = await ada.as.mutation(api.commands.sendPrompt, {
      sessionDocId,
      text: "  Fix it \n",
      clientId: "c1",
    });
    expect(
      pick(await getDoc(t, commandId), [
        "userId",
        "deviceId",
        "sessionDocId",
        "type",
        "text",
        "clientId",
        "status",
        "fromLabel",
        "fromDeviceId",
        "attachments",
      ]),
    ).toEqual({
      userId: ada.userId,
      deviceId: mac.deviceId,
      sessionDocId,
      type: "prompt",
      text: "Fix it",
      clientId: "c1",
      status: "pending",
      fromLabel: "Web",
      fromDeviceId: undefined,
      attachments: undefined,
    });
    const fromPhone = await phone.as.mutation(api.commands.sendPrompt, {
      sessionDocId,
      text: "And this",
      clientId: "c2",
    });
    expect(pick(await getDoc(t, fromPhone.commandId), ["fromLabel", "fromDeviceId"])).toEqual({
      fromLabel: "Ada's Phone",
      fromDeviceId: phone.deviceId,
    });
  });

  test("a resend with the same clientId is the same command", async () => {
    const { t, ada, sessionDocId } = await world();
    const first = await ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "once", clientId: "same" });
    const again = await ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "once more", clientId: "same" });
    expect(again).toEqual(first);
    expect(await commandsOf(t, sessionDocId)).toHaveLength(1);
  });

  test("empty and overlong prompts are refused", async () => {
    const { ada, sessionDocId } = await world();
    expect(
      await failure(ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "  \n ", clientId: "c" })),
    ).toEqual({
      code: "INVALID",
      message: "The prompt is empty.",
    });
    expect(
      await failure(
        ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "x".repeat(32_001), clientId: "c" }),
      ),
    ).toEqual({
      code: "INVALID",
      message: "Prompts are limited to 32000 characters.",
    });
    await ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: ` ${"x".repeat(32_000)} `, clientId: "c" });
  });

  test("only the session's owner, signed in", async () => {
    const { t, bob, phone, sessionDocId } = await world();
    const send = (as: Actor, id: string) =>
      as.mutation(api.commands.sendPrompt, { sessionDocId: id, text: "hi", clientId: `c-${id}` });
    expect(await failure(send(bob.as, sessionDocId))).toEqual({ code: "NOT_FOUND", message: "No such session." });
    expect((await failure(send(phone.as, "not-an-id"))).code).toBe("NOT_FOUND");
    expect((await failure(send(t, sessionDocId))).code).toBe("UNAUTHENTICATED");
    expect(
      (await failure(send(t.withIdentity({ subject: "stranger", issuer: "https://clerk.other.dev" }), sessionDocId)))
        .code,
    ).toBe("UNAUTHENTICATED");
  });

  test("a session nobody runs goes to a crok there that can open it, and says what to do when none can", async () => {
    const { t, ada, mac, hostId, sessionDocId } = await world();
    await close(mac, hostId);
    const { commandId } = await ada.as.mutation(api.commands.sendPrompt, {
      sessionDocId,
      text: "wake up",
      clientId: "c1",
    });
    expect((await getDoc(t, commandId))?.type).toBe("prompt");
    await mac.as.mutation(api.bridge.disconnect, { hostId });
    // A crok from before adoption cannot open it: for a prompt that counts as no crok at all.
    const viewer = await connect(mac.as, { canAdopt: false });
    expect(
      await failure(ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "x", clientId: "c2" })),
    ).toEqual({
      code: "OFFLINE",
      message: "Mac is offline: start crok or Crok Desktop there.",
    });
    // One that opens sessions but predates config is told to update for a config change.
    await connect(mac.as, { features: [] });
    expect(
      await failure(ada.as.mutation(api.commands.setConfig, { sessionDocId, configId: "model", value: "m" })),
    ).toEqual({
      code: "OFFLINE",
      message: "Update crok on Mac to do this from another device.",
    });
    await mac.as.mutation(api.bridge.disconnect, {
      hostId: (await t.run(async (ctx) => ctx.db.query("hosts").order("desc").first()))!._id,
    });
    await mac.as.mutation(api.bridge.disconnect, { hostId: viewer });
    expect(
      await failure(ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "x", clientId: "c3" })),
    ).toEqual({
      code: "OFFLINE",
      message: "Mac is offline: start crok or Crok Desktop there.",
    });
  });

  test("photos and files are claimed for the session and need a crok that passes them on", async () => {
    const { t, ada, mac, hostId, sessionDocId } = await world();
    const photo = await upload(t, "png", "image/png");
    const { commandId } = await ada.as.mutation(api.commands.sendPrompt, {
      sessionDocId,
      text: "",
      clientId: "c1",
      attachments: [{ storageId: photo, name: "p.png", width: 10, height: 20 }],
    });
    expect((await getDoc(t, commandId))?.attachments).toEqual([
      { storageId: photo, name: "p.png", mimeType: "image/png", size: 3, kind: "image", width: 10, height: 20 },
    ]);
    const old = await connect(mac.as, { features: ["create", "config", "git", "setup", "catalog"] });
    await mirror(mac.as, old, "old-session");
    const oldSession = (await t.run(async (ctx) => ctx.db.query("sessions").collect())).find(
      (s) => s.sessionId === "old-session",
    )!;
    const second = await upload(t, "png2", "image/png");
    expect(
      await failure(
        ada.as.mutation(api.commands.sendPrompt, {
          sessionDocId: oldSession._id,
          text: "see",
          clientId: "c2",
          attachments: [{ storageId: second, name: "q.png" }],
        }),
      ),
    ).toEqual({ code: "INVALID", message: "Update crok on Mac to send photos and files there." });
    void hostId;
  });

  test("a new session that never opened is opened by the next prompt, with the model chosen for it", async () => {
    const { t, ada, mac, hostId } = await world();
    await mac.as.mutation(api.bridge.setModels, {
      hostId,
      models: [{ id: "grok-4", name: "Grok 4", efforts: [{ id: "think-hard", name: "Hard", value: "high" }] }],
    });
    const created = await ada.as.mutation(api.sessions.create, {
      deviceId: mac.deviceId,
      path: "/w/new",
      text: "Start",
      model: "grok-4",
      effort: "think-hard",
      clientId: "n1",
    });
    await mac.as.mutation(api.bridge.completeCommand, {
      hostId,
      commandId: created.commandId,
      status: "failed",
      error: "busy",
    });
    const { commandId } = await ada.as.mutation(api.commands.sendPrompt, {
      sessionDocId: created.sessionDocId,
      text: "Try again",
      clientId: "c1",
    });
    expect(pick(await getDoc(t, commandId), ["type", "text", "model", "effort"])).toEqual({
      type: "create",
      text: "Try again",
      model: "grok-4",
      effort: "high",
    });
  });
});

describe("commands:stop", () => {
  test("a running session: a cancel for its crok", async () => {
    const { t, phone, sessionDocId } = await world();
    const { commandId } = await phone.as.mutation(api.commands.stop, { sessionDocId });
    expect(pick(await getDoc(t, commandId), ["type", "status", "fromLabel"])).toEqual({
      type: "cancel",
      status: "pending",
      fromLabel: "Ada's Phone",
    });
  });

  test("a session nobody runs: queued prompts are dropped and the stop is settled at once", async () => {
    const { t, ada, mac, hostId, sessionDocId } = await world();
    await close(mac, hostId);
    const queued = await ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "later", clientId: "c1" });
    const info = await ada.as.mutation(api.commands.requestInfo, { sessionDocId });
    const { commandId } = await ada.as.mutation(api.commands.stop, { sessionDocId });
    expect(pick(await getDoc(t, queued.commandId), ["status", "error"])).toEqual({
      status: "failed",
      error: "Stopped before it ran.",
    });
    expect((await getDoc(t, info.commandId))?.status).toBe("done");
    expect(pick(await getDoc(t, commandId), ["type", "status"])).toEqual({ type: "cancel", status: "done" });
  });

  test("a new session stopped before it opened no longer shows as running", async () => {
    const { t, ada, mac } = await world();
    const created = await ada.as.mutation(api.sessions.create, {
      deviceId: mac.deviceId,
      path: "/w/new",
      text: "Go",
      clientId: "n1",
    });
    expect((await getDoc(t, created.sessionDocId))?.status).toBe("running");
    await ada.as.mutation(api.commands.stop, { sessionDocId: created.sessionDocId });
    expect((await getDoc(t, created.sessionDocId))?.status).toBe("idle");
    expect(pick(await getDoc(t, created.commandId), ["status", "error"])).toEqual({
      status: "failed",
      error: "Stopped before it ran.",
    });
  });
});

describe("commands:requestInfo", () => {
  test("asks the running crok; a session nobody runs answers from what was stored", async () => {
    const { t, ada, mac, hostId, sessionDocId } = await world();
    const live = await ada.as.mutation(api.commands.requestInfo, { sessionDocId });
    expect(pick(await getDoc(t, live.commandId), ["type", "status"])).toEqual({ type: "info", status: "pending" });
    await mac.as.mutation(api.bridge.upsertSession, {
      hostId,
      sessionId: "s",
      fields: {
        gitBranch: "main",
        usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.25, contextTokens: 900, contextWindow: 2000 },
      },
    });
    await close(mac, hostId);
    const stored = await ada.as.mutation(api.commands.requestInfo, { sessionDocId });
    const session = (await getDoc(t, sessionDocId))!;
    expect(await getDoc(t, stored.commandId)).toMatchObject({
      type: "info",
      status: "done",
      result: {
        sessionId: "s",
        title: "A session",
        model: "grok-4",
        modelId: "grok-4",
        effort: "high",
        cwd: "/work/app",
        gitBranch: "main",
        createdAt: session.createdAt,
        usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.25 },
        context: { used: 900, window: 2000 },
        stored: true,
      },
    });
  });
});

describe("commands:git", () => {
  test("any crok of the computer that knows git reads it, even for a session another crok runs", async () => {
    const { t, ada, mac, hostId } = await world();
    const old = await connect(mac.as, { features: [] });
    const sessionDocId = await mirror(mac.as, old, "old-s");
    const { commandId } = await ada.as.mutation(api.commands.git, { sessionDocId, request: '{"op":"log"}' });
    expect(pick(await getDoc(t, commandId), ["type", "text"])).toEqual({ type: "git", text: '{"op":"log"}' });
    expect((await mac.as.query(api.bridge.inbox, { hostId })).commands.map((c) => c._id)).toEqual([commandId]);
    expect((await mac.as.query(api.bridge.inbox, { hostId: old })).commands).toEqual([]);
  });

  test("not without such a crok", async () => {
    const { ada, mac, hostId, sessionDocId } = await world();
    await mac.as.mutation(api.bridge.disconnect, { hostId });
    await connect(mac.as, { features: [] });
    expect(await failure(ada.as.mutation(api.commands.git, { sessionDocId, request: "{}" }))).toEqual({
      code: "OFFLINE",
      message: "Update crok on Mac to do this from another device.",
    });
  });
});

describe("commands:setConfig", () => {
  async function withModels() {
    const w = await world();
    await w.mac.as.mutation(api.bridge.setModels, {
      hostId: w.hostId,
      models: [
        {
          id: "grok-4",
          name: "Grok 4",
          efforts: [
            { id: "hi", name: "High", value: "high" },
            { id: "lo", name: "Low", value: "low" },
          ],
        },
        { id: "grok-mini", name: "Mini", efforts: [] },
      ],
    });
    return w;
  }

  test("a model or thinking level the computer offers", async () => {
    const { t, ada, sessionDocId } = await withModels();
    const model = await ada.as.mutation(api.commands.setConfig, {
      sessionDocId,
      configId: "model",
      value: " grok-mini ",
    });
    expect(pick(await getDoc(t, model.commandId), ["type", "configId", "text", "status"])).toEqual({
      type: "config",
      configId: "model",
      text: "grok-mini",
      status: "pending",
    });
    await ada.as.mutation(api.commands.setConfig, { sessionDocId, configId: "reasoning_effort", value: "lo" });
    await ada.as.mutation(api.commands.setConfig, { sessionDocId, configId: "reasoning_effort", value: "low" });
    expect(
      await failure(ada.as.mutation(api.commands.setConfig, { sessionDocId, configId: "model", value: "gpt" })),
    ).toEqual({
      code: "INVALID",
      message: "That model is not available on this computer.",
    });
    expect(
      await failure(
        ada.as.mutation(api.commands.setConfig, { sessionDocId, configId: "reasoning_effort", value: "max" }),
      ),
    ).toEqual({
      code: "INVALID",
      message: "That thinking level is not available for this model.",
    });
    expect(
      await failure(ada.as.mutation(api.commands.setConfig, { sessionDocId, configId: "model", value: "  " })),
    ).toEqual({
      code: "INVALID",
      message: "Choose a value.",
    });
  });

  test("without a model list (computer offline, or none sent) any value goes, if a crok can take it", async () => {
    const { ada, mac, hostId, sessionDocId } = await world();
    await ada.as.mutation(api.commands.setConfig, { sessionDocId, configId: "model", value: "anything" });
    await mac.as.mutation(api.bridge.disconnect, { hostId });
    expect(
      (await failure(ada.as.mutation(api.commands.setConfig, { sessionDocId, configId: "model", value: "anything" })))
        .code,
    ).toBe("OFFLINE");
  });

  test("not for a crok that predates config, nor a session that has not opened yet", async () => {
    const { t, ada, mac } = await world();
    const old = await connect(mac.as, { features: [] });
    const sessionDocId = await mirror(mac.as, old, "old-s");
    expect(
      await failure(ada.as.mutation(api.commands.setConfig, { sessionDocId, configId: "model", value: "m" })),
    ).toEqual({
      code: "INVALID",
      message: "Update crok on that computer to do this from another device.",
    });
    const created = await ada.as.mutation(api.sessions.create, {
      deviceId: mac.deviceId,
      path: "/w/new",
      clientId: "n1",
    });
    expect(
      await failure(
        ada.as.mutation(api.commands.setConfig, { sessionDocId: created.sessionDocId, configId: "model", value: "m" }),
      ),
    ).toEqual({
      code: "INVALID",
      message: "This session has not started on its computer yet.",
    });
    void t;
  });
});

describe("commands:answer", () => {
  async function pending(kind: "permission" | "question") {
    const w = await world();
    await w.mac.as.mutation(api.bridge.setPending, {
      hostId: w.hostId,
      sessionId: "s",
      pending:
        kind === "permission"
          ? {
              id: "perm-1",
              kind,
              title: "Run npm test?",
              options: [
                { optionId: "allow", name: "Allow", kind: "allow_once" },
                { optionId: "deny", name: "Deny", kind: "reject_once" },
              ],
              at: T0,
            }
          : {
              id: "q-1",
              kind,
              title: "Questions",
              options: [{ optionId: "skip", name: "Skip", kind: "reject_once" }],
              questions: [
                { question: "Which DB?", multiSelect: false, options: [{ label: "Postgres" }, { label: "SQLite" }] },
                { question: "Extras?", multiSelect: true, options: [{ label: "Auth" }, { label: "Cache" }] },
              ],
              at: T0,
            },
    });
    return w;
  }

  test("a permission request with one of its choices", async () => {
    const { t, phone, sessionDocId } = await pending("permission");
    const { commandId } = await phone.as.mutation(api.commands.answer, {
      sessionDocId,
      interactionId: "perm-1",
      optionId: "allow",
    });
    expect(pick(await getDoc(t, commandId), ["type", "text", "interactionId"])).toEqual({
      type: "answer",
      text: "allow",
      interactionId: "perm-1",
    });
    expect(
      await failure(
        phone.as.mutation(api.commands.answer, { sessionDocId, interactionId: "perm-1", optionId: "maybe" }),
      ),
    ).toEqual({
      code: "INVALID",
      message: "No such choice.",
    });
    expect(
      await failure(
        phone.as.mutation(api.commands.answer, {
          sessionDocId,
          interactionId: "perm-1",
          optionId: "allow",
          answers: [],
        }),
      ),
    ).toEqual({ code: "INVALID", message: "A permission request takes one of its choices." });
  });

  test("a question request with answers, or skipped", async () => {
    const { t, ada, sessionDocId } = await pending("question");
    const answered = await ada.as.mutation(api.commands.answer, {
      sessionDocId,
      interactionId: "q-1",
      optionId: "answer",
      answers: [
        { question: "Which DB?", selected: ["SQLite"] },
        { question: "Extras?", selected: ["Auth", "Cache", "Auth"], text: "and logs" },
      ],
    });
    expect(JSON.parse((await getDoc(t, answered.commandId))!.text!)).toEqual({
      answers: [
        { question: "Which DB?", selected: ["SQLite"] },
        { question: "Extras?", selected: ["Auth", "Cache"], text: "and logs" },
      ],
    });
    const skipped = await ada.as.mutation(api.commands.answer, {
      sessionDocId,
      interactionId: "q-1",
      optionId: "skip",
    });
    expect((await getDoc(t, skipped.commandId))?.text).toBe("skip");
    expect(
      await failure(ada.as.mutation(api.commands.answer, { sessionDocId, interactionId: "q-1", optionId: "answer" })),
    ).toEqual({
      code: "INVALID",
      message: "Answer the questions, or skip.",
    });
    expect(
      await failure(
        ada.as.mutation(api.commands.answer, {
          sessionDocId,
          interactionId: "q-1",
          optionId: "answer",
          answers: [{ question: "Which DB?", selected: ["Mongo"] }],
        }),
      ),
    ).toEqual({ code: "INVALID", message: "No such choice." });
  });

  test("a request that is no longer pending has expired", async () => {
    const { ada, mac, hostId, sessionDocId } = await pending("permission");
    const answer = () =>
      ada.as.mutation(api.commands.answer, { sessionDocId, interactionId: "perm-1", optionId: "allow" });
    expect(
      (
        await failure(
          ada.as.mutation(api.commands.answer, { sessionDocId, interactionId: "perm-0", optionId: "allow" }),
        )
      ).code,
    ).toBe("EXPIRED");
    await mac.as.mutation(api.bridge.setPending, { hostId, sessionId: "s" });
    expect(await failure(answer())).toEqual({ code: "EXPIRED", message: "That request was already answered." });
  });

  test("not once the session's crok is gone", async () => {
    const { ada, mac, hostId, sessionDocId } = await pending("permission");
    await close(mac, hostId);
    expect(
      (
        await failure(
          ada.as.mutation(api.commands.answer, { sessionDocId, interactionId: "perm-1", optionId: "allow" }),
        )
      ).code,
    ).toBe("EXPIRED");
  });
});

describe("commands:get and commands:forSession", () => {
  test("a command is visible to its sender's account only", async () => {
    const { ada, bob, phone, sessionDocId } = await world();
    const { commandId } = await ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "hi", clientId: "c" });
    expect((await phone.as.query(api.commands.get, { commandId }))?._id).toBe(commandId);
    expect(await bob.as.query(api.commands.get, { commandId })).toBeNull();
    expect(await ada.as.query(api.commands.get, { commandId: "nonsense" })).toBeNull();
  });

  test("forSession: recent prompts, newest first, marked as the caller's own", async () => {
    const { t, ada, bob, phone, mac, sessionDocId } = await world();
    const photo = await upload(t, "jpg", "image/jpeg");
    await ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "from web", clientId: "w1" });
    vi.advanceTimersByTime(1000);
    await phone.as.mutation(api.commands.sendPrompt, {
      sessionDocId,
      text: "from phone",
      clientId: "p1",
      attachments: [{ storageId: photo, name: "a.jpg" }],
    });
    await phone.as.mutation(api.commands.requestInfo, { sessionDocId });
    const asPhone = await phone.as.query(api.commands.forSession, { sessionDocId });
    expect(asPhone.map((c) => [c.text, c.mine, c.fromLabel])).toEqual([
      ["from phone", true, "Ada's Phone"],
      ["from web", false, "Web"],
    ]);
    expect(asPhone[0].attachments).toEqual([
      expect.objectContaining({
        storageId: photo,
        kind: "image",
        url: expect.stringContaining("/api/storage/"),
        thumbUrl: null,
      }),
    ]);
    expect((await ada.as.query(api.commands.forSession, { sessionDocId })).map((c) => c.mine)).toEqual([false, true]);
    expect((await failure(bob.as.query(api.commands.forSession, { sessionDocId }))).code).toBe("NOT_FOUND");
    void mac;
  });
});

describe("commands:retry and commands:discard", () => {
  test("a failed prompt goes again; anything else is left alone", async () => {
    const { t, ada, mac, hostId, sessionDocId } = await world();
    const { commandId } = await ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "go", clientId: "c" });
    expect(await ada.as.mutation(api.commands.retry, { commandId })).toBeNull();
    expect((await getDoc(t, commandId))?.status).toBe("pending");
    await mac.as.mutation(api.bridge.completeCommand, { hostId, commandId, status: "failed", error: "crashed" });
    vi.advanceTimersByTime(MINUTE);
    await ada.as.mutation(api.commands.retry, { commandId });
    const retried = (await getDoc(t, commandId))!;
    expect(pick(retried, ["status", "error", "type"])).toEqual({ status: "pending", error: undefined, type: "prompt" });
    expect(retried.updatedAt).toBeGreaterThan(retried.createdAt);
  });

  test("not when nothing could take it; not someone else's", async () => {
    const { t, ada, bob, mac, hostId, sessionDocId } = await world();
    const { commandId } = await ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "go", clientId: "c" });
    await mac.as.mutation(api.bridge.completeCommand, { hostId, commandId, status: "failed" });
    expect(await failure(bob.as.mutation(api.commands.retry, { commandId }))).toEqual({
      code: "NOT_FOUND",
      message: "No such prompt.",
    });
    await mac.as.mutation(api.bridge.disconnect, { hostId });
    expect((await failure(ada.as.mutation(api.commands.retry, { commandId }))).code).toBe("OFFLINE");
    expect((await getDoc(t, commandId))?.status).toBe("failed");
  });

  test("a prompt to a new session that never opened becomes its create, and a create for one that opened a prompt", async () => {
    const { t, ada, mac, hostId } = await world();
    const created = await ada.as.mutation(api.sessions.create, {
      deviceId: mac.deviceId,
      path: "/w/new",
      clientId: "n1",
    });
    await t.run(async (ctx) => ctx.db.patch(created.sessionDocId, { model: "grok-4", effort: "high" }));
    const prompt = await ada.as.mutation(api.commands.sendPrompt, {
      sessionDocId: created.sessionDocId,
      text: "go",
      clientId: "p",
    });
    await t.run(async (ctx) =>
      ctx.db.patch(prompt.commandId, { type: "prompt", status: "failed", model: undefined, effort: undefined }),
    );
    await ada.as.mutation(api.commands.retry, { commandId: prompt.commandId });
    expect(pick(await getDoc(t, prompt.commandId), ["type", "model", "effort", "status"])).toEqual({
      type: "create",
      model: "grok-4",
      effort: "high",
      status: "pending",
    });

    await mac.as.mutation(api.bridge.claimCommand, { hostId, commandId: created.commandId });
    await mac.as.mutation(api.bridge.bindSession, { hostId, sessionDocId: created.sessionDocId, sessionId: "real-id" });
    await mac.as.mutation(api.bridge.completeCommand, { hostId, commandId: prompt.commandId, status: "failed" });
    await ada.as.mutation(api.commands.retry, { commandId: prompt.commandId });
    expect((await getDoc(t, prompt.commandId))?.type).toBe("prompt");
  });

  test("discard deletes a failed prompt of the caller's only", async () => {
    const { t, ada, bob, mac, hostId, sessionDocId } = await world();
    const pendingOne = await ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "a", clientId: "a" });
    const failedOne = await ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "b", clientId: "b" });
    await mac.as.mutation(api.bridge.completeCommand, { hostId, commandId: failedOne.commandId, status: "failed" });
    await bob.as.mutation(api.commands.discard, { commandId: failedOne.commandId });
    expect(await getDoc(t, failedOne.commandId)).not.toBeNull();
    await ada.as.mutation(api.commands.discard, { commandId: pendingOne.commandId });
    await ada.as.mutation(api.commands.discard, { commandId: failedOne.commandId });
    expect(await getDoc(t, pendingOne.commandId)).not.toBeNull();
    expect(await getDoc(t, failedOne.commandId)).toBeNull();
    await ada.as.mutation(api.commands.discard, { commandId: "nonsense" });
  });
});

describe("commands:sendA2uiAction", () => {
  test("sends the action to the session's crok as JSON, once per clientId", async () => {
    const { t, ada, sessionDocId } = await world();
    const send = (extra: Record<string, string> = {}) =>
      ada.as.mutation(api.commands.sendA2uiAction, {
        sessionDocId,
        surfaceId: "surf",
        name: "submit",
        sourceComponentId: "btn",
        ...extra,
      });
    const { commandId } = await send({ contextJson: '{"field":"value"}', dataModelJson: '{"n":1}', clientId: "a1" });
    const command = (await getDoc(t, commandId))!;
    expect(command.type).toBe("a2ui_action");
    expect(JSON.parse(command.text!)).toEqual({
      sessionId: "s",
      surfaceId: "surf",
      name: "submit",
      sourceComponentId: "btn",
      context: { field: "value" },
      dataModel: { n: 1 },
    });
    expect(await send({ clientId: "a1" })).toEqual({ commandId });
    const loose = await send({ contextJson: "[1,2]", dataModelJson: "{not json" });
    expect(JSON.parse((await getDoc(t, loose.commandId))!.text!)).toEqual({
      sessionId: "s",
      surfaceId: "surf",
      name: "submit",
      sourceComponentId: "btn",
      context: {},
    });
    const broken = await send({ contextJson: "{oops" });
    expect(JSON.parse((await getDoc(t, broken.commandId))!.text!).context).toEqual({});
    expect(await failure(send({ contextJson: JSON.stringify({ big: "x".repeat(32_000) }) }))).toEqual({
      code: "INVALID",
      message: "A2UI action payload exceeds 32000 characters.",
    });
  });

  test("only for the owner's session", async () => {
    const { bob, sessionDocId } = await world();
    expect(
      (
        await failure(
          bob.as.mutation(api.commands.sendA2uiAction, {
            sessionDocId,
            surfaceId: "s",
            name: "n",
            sourceComponentId: "c",
          }),
        )
      ).code,
    ).toBe("NOT_FOUND");
  });
});
