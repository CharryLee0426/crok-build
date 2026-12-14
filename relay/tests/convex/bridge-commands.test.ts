/**
 * convex/bridge.ts, the computer's side of commands: what each crok process finds in its `inbox` (by what it runs and
 * what its version can do), `claimCommand` (first claim wins, and adopts a session nobody runs), `completeCommand`,
 * `bindSession` for sessions started from another device, and the model and slash-command lists a crok publishes.
 */
import { describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Doc, Id } from "../../convex/_generated/dataModel";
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
import type { TestConvex } from "./helpers";

useRelayEnv();

async function world() {
  const t = newTest();
  const ada = await signIn(t, "ada");
  const bob = await signIn(t, "bob");
  const mac = await linkDevice(t, ada, "computer", "Mac");
  const phone = await linkDevice(t, ada, "phone", "Ada's Phone");
  const bobMac = await linkDevice(t, bob, "computer", "Bob's Mac");
  const hostId = await connect(mac.as);
  return { t, ada, bob, mac, phone, bobMac, hostId };
}

/** A command as a viewer function would have queued it, without the reachability checks. */
async function queue(
  t: TestConvex,
  sessionDocId: Id<"sessions">,
  type: Doc<"commands">["type"],
  fields: Partial<Doc<"commands">> = {},
): Promise<Id<"commands">> {
  return await t.run(async (ctx) => {
    const session = (await ctx.db.get(sessionDocId))!;
    return await ctx.db.insert("commands", {
      userId: session.userId,
      deviceId: session.deviceId,
      sessionDocId,
      type,
      status: "pending",
      fromLabel: "Web",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      ...fields,
    });
  });
}

describe("bridge:inbox", () => {
  test("the commands for the sessions this crok runs, oldest first, with what it needs to act", async () => {
    const { t, ada, mac, phone, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s", { cwd: "/w/app" });
    const { commandId: fromWeb } = await ada.as.mutation(api.commands.sendPrompt, {
      sessionDocId,
      text: " Hi ",
      clientId: "c1",
    });
    vi.advanceTimersByTime(1000);
    const { commandId: fromPhone } = await phone.as.mutation(api.commands.requestInfo, { sessionDocId });
    const inbox = await mac.as.query(api.bridge.inbox, { hostId });
    expect(inbox.commands).toEqual([
      {
        _id: fromWeb,
        sessionDocId,
        sessionId: "s",
        cwd: "/w/app",
        type: "prompt",
        text: "Hi",
        interactionId: null,
        configId: null,
        model: null,
        effort: null,
        adopt: false,
        fromLabel: "Web",
        fromKind: "web",
        attachments: [],
        createdAt: expect.any(Number),
      },
      expect.objectContaining({
        _id: fromPhone,
        type: "info",
        text: null,
        fromLabel: "Ada's Phone",
        fromKind: "phone",
      }),
    ]);
    expect(inbox.hosted).toEqual(["s"]);
    expect(inbox.serverTime).toBeGreaterThanOrEqual(T0);
  });

  test("another crok's sessions, finished commands and other computers' commands are not in it", async () => {
    const { t, mac, bobMac, hostId } = await world();
    const other = await connect(mac.as);
    const bobHost = await connect(bobMac.as);
    const mine = await mirror(mac.as, hostId, "mine");
    const theirs = await mirror(mac.as, other, "theirs");
    const bobs = await mirror(bobMac.as, bobHost, "bobs");
    await queue(t, theirs, "prompt", { text: "for other" });
    await queue(t, mine, "prompt", { text: "done", status: "done" });
    await queue(t, bobs, "prompt", { text: "bob" });
    expect((await mac.as.query(api.bridge.inbox, { hostId })).commands).toEqual([]);
    expect((await mac.as.query(api.bridge.inbox, { hostId: other })).commands.map((c) => c.text)).toEqual([
      "for other",
    ]);
    expect((await failure(mac.as.query(api.bridge.inbox, { hostId: bobHost }))).code).toBe("NOT_FOUND");
  });

  test("what an older crok cannot do is left for one that can", async () => {
    const { t, mac, hostId } = await world();
    const old = await connect(mac.as, { features: [] });
    const session = await mirror(mac.as, old, "s");
    const stored = await upload(t, "png", "image/png");
    await queue(t, session, "config", { configId: "model", text: "grok-4" });
    await queue(t, session, "git", { text: '{"op":"log"}' });
    await queue(t, session, "prompt", {
      text: "photo",
      attachments: [{ storageId: stored, name: "p.png", mimeType: "image/png", size: 3, kind: "image" }],
    });
    await queue(t, session, "prompt", { text: "plain" });
    expect((await mac.as.query(api.bridge.inbox, { hostId: old })).commands.map((c) => c.text)).toEqual(["plain"]);
    // A git read goes to any crok of the computer that knows git.
    expect((await mac.as.query(api.bridge.inbox, { hostId })).commands.map((c) => c.type)).toEqual(["git"]);
  });

  test("for a session nobody runs: history to any crok there, prompts and config to one that opens sessions", async () => {
    const { t, mac, hostId } = await world();
    const viewerOnly = await connect(mac.as, { canAdopt: false });
    const session = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "s" });
    await queue(t, session, "history");
    await queue(t, session, "prompt", { text: "open it" });
    await queue(t, session, "config", { configId: "reasoning_effort", text: "high" });
    await queue(t, session, "cancel");
    const adopter = await mac.as.query(api.bridge.inbox, { hostId });
    expect(adopter.commands.map((c) => [c.type, c.adopt])).toEqual([
      ["history", false],
      ["prompt", true],
      ["config", true],
    ]);
    expect(adopter.hosted).toEqual([]);
    expect((await mac.as.query(api.bridge.inbox, { hostId: viewerOnly })).commands.map((c) => c.type)).toEqual([
      "history",
    ]);
  });

  test("a create carrying a model goes only to a crok that applies it", async () => {
    const { t, mac, hostId } = await world();
    const older = await connect(mac.as, { features: ["create"] });
    const session = await mirror(mac.as, hostId, "pending:abc");
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "pending:abc" });
    await queue(t, session, "create", { text: "go", model: "grok-4" });
    await queue(t, session, "create", { text: "default model" });
    expect((await mac.as.query(api.bridge.inbox, { hostId: older })).commands.map((c) => c.text)).toEqual([
      "default model",
    ]);
    expect((await mac.as.query(api.bridge.inbox, { hostId })).commands).toHaveLength(2);
  });

  test("views: who is watching the sessions this crok runs, while their watch lasts", async () => {
    const { t, ada, phone, mac, hostId } = await world();
    const other = await connect(mac.as);
    const mine = await mirror(mac.as, hostId, "mine");
    const theirs = await mirror(mac.as, other, "theirs");
    await phone.as.mutation(api.sessions.watch, { sessionDocId: mine });
    await ada.as.mutation(api.sessions.watch, { sessionDocId: theirs });
    const inbox = await mac.as.query(api.bridge.inbox, { hostId });
    expect(inbox.views).toEqual([{ sessionDocId: mine, sessionId: "mine", until: expect.any(Number) }]);
    expect(inbox.views[0].until - Date.now()).toBeGreaterThan(MINUTE);
    vi.advanceTimersByTime(3 * MINUTE);
    expect((await mac.as.query(api.bridge.inbox, { hostId })).views).toEqual([]);
    void t;
  });

  test("catalogWanted: until someone lists the computer, when the holder is gone, and after a Refresh", async () => {
    const { ada, mac, hostId } = await world();
    const wanted = async () => (await mac.as.query(api.bridge.inbox, { hostId })).catalogWanted;
    expect(await wanted()).toBe(true);
    const begun = await mac.as.mutation(api.bridge.beginCatalog, { hostId });
    expect(await wanted()).toBe(false);
    await mac.as.mutation(api.bridge.finishCatalog, { hostId, syncId: begun!.syncId, sessionIds: [] });
    expect(await wanted()).toBe(false);
    vi.advanceTimersByTime(1000);
    await ada.as.mutation(api.sessions.refresh, {});
    expect(await wanted()).toBe(true);
    await mac.as.mutation(api.bridge.beginCatalog, { hostId });
    expect(await wanted()).toBe(false);
    const other = await connect(mac.as);
    await mac.as.mutation(api.bridge.disconnect, { hostId });
    expect((await mac.as.query(api.bridge.inbox, { hostId: other })).catalogWanted).toBe(true);
  });
});

describe("bridge:claimCommand", () => {
  test("the first claim wins", async () => {
    const { t, ada, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    const { commandId } = await ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "go", clientId: "c" });
    expect(await mac.as.mutation(api.bridge.claimCommand, { hostId, commandId })).toBe(true);
    expect((await getDoc(t, commandId))?.status).toBe("delivered");
    expect(await mac.as.mutation(api.bridge.claimCommand, { hostId, commandId })).toBe(false);
    expect((await mac.as.query(api.bridge.inbox, { hostId })).commands).toEqual([]);
  });

  test("not another computer's command, nor one meant for another crok", async () => {
    const { t, ada, mac, bobMac, hostId } = await world();
    const other = await connect(mac.as);
    const bobHost = await connect(bobMac.as);
    const sessionDocId = await mirror(mac.as, hostId, "s");
    const { commandId } = await ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "go", clientId: "c" });
    expect(await bobMac.as.mutation(api.bridge.claimCommand, { hostId: bobHost, commandId })).toBe(false);
    expect(await mac.as.mutation(api.bridge.claimCommand, { hostId: other, commandId })).toBe(false);
    await t.run(async (ctx) => ctx.db.delete(sessionDocId));
    expect(await mac.as.mutation(api.bridge.claimCommand, { hostId, commandId })).toBe(false);
  });

  test("claiming a prompt for a session nobody runs makes this crok its runner at once", async () => {
    const { t, ada, mac, hostId } = await world();
    const desktop = await connect(mac.as, { app: "desktop" });
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "s" });
    await ada.as.mutation(api.sessions.setArchived, { sessionDocId, archived: true });
    const { commandId } = await ada.as.mutation(api.commands.sendPrompt, {
      sessionDocId,
      text: "carry on",
      clientId: "c",
    });
    expect(await mac.as.mutation(api.bridge.claimCommand, { hostId: desktop, commandId })).toBe(true);
    expect(pick(await getDoc(t, sessionDocId), ["hostId", "app", "online", "status", "archived"])).toEqual({
      hostId: desktop,
      app: "desktop",
      online: true,
      status: "running",
      archived: false,
    });
    expect((await mac.as.query(api.bridge.inbox, { hostId: desktop })).hosted).toEqual(["s"]);
  });

  test("a config change for a session nobody runs opens it without a turn", async () => {
    const { t, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "s" });
    const commandId = await queue(t, sessionDocId, "config", { configId: "model", text: "grok-4" });
    expect(await mac.as.mutation(api.bridge.claimCommand, { hostId, commandId })).toBe(true);
    expect(pick(await getDoc(t, sessionDocId), ["online", "status"])).toEqual({ online: true, status: "idle" });
  });
});

describe("bridge:completeCommand", () => {
  test("records the outcome once", async () => {
    const { t, ada, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    const { commandId } = await ada.as.mutation(api.commands.requestInfo, { sessionDocId });
    await mac.as.mutation(api.bridge.claimCommand, { hostId, commandId });
    await mac.as.mutation(api.bridge.completeCommand, {
      hostId,
      commandId,
      status: "done",
      result: { model: "grok-4" },
    });
    expect(pick(await getDoc(t, commandId), ["status", "result", "error"])).toEqual({
      status: "done",
      result: { model: "grok-4" },
      error: undefined,
    });
    await mac.as.mutation(api.bridge.completeCommand, { hostId, commandId, status: "failed", error: "late" });
    expect((await getDoc(t, commandId))?.status).toBe("done");
  });

  test("a failure's reason is clipped", async () => {
    const { t, ada, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    const { commandId } = await ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "go", clientId: "c" });
    await mac.as.mutation(api.bridge.completeCommand, { hostId, commandId, status: "failed", error: "e".repeat(3000) });
    expect((await getDoc(t, commandId))?.error).toHaveLength(2000);
  });

  test("another computer cannot complete it", async () => {
    const { t, ada, mac, bobMac, hostId } = await world();
    const bobHost = await connect(bobMac.as);
    const sessionDocId = await mirror(mac.as, hostId, "s");
    const { commandId } = await ada.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "go", clientId: "c" });
    expect(
      await bobMac.as.mutation(api.bridge.completeCommand, { hostId: bobHost, commandId, status: "done" }),
    ).toBeNull();
    expect((await getDoc(t, commandId))?.status).toBe("pending");
  });

  test("a history read settles the session's transcript state", async () => {
    const { t, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "s" });
    await t.run(async (ctx) => ctx.db.patch(sessionDocId, { historyState: "requested" }));
    const failed = await queue(t, sessionDocId, "history");
    await mac.as.mutation(api.bridge.completeCommand, { hostId, commandId: failed, status: "failed", error: "gone" });
    expect((await getDoc(t, sessionDocId))?.historyState).toBe("none");
    await t.run(async (ctx) => ctx.db.patch(sessionDocId, { historyState: "requested" }));
    const done = await queue(t, sessionDocId, "history");
    await mac.as.mutation(api.bridge.completeCommand, { hostId, commandId: done, status: "done" });
    expect((await getDoc(t, sessionDocId))?.historyState).toBe("ready");
  });

  test("a create that failed leaves the session listed with the reason", async () => {
    const { t, ada, mac, hostId } = await world();
    const { sessionDocId, commandId } = await ada.as.mutation(api.sessions.create, {
      deviceId: mac.deviceId,
      path: "/w/new",
      text: "Start",
      clientId: "new-1",
    });
    await mac.as.mutation(api.bridge.claimCommand, { hostId, commandId });
    await mac.as.mutation(api.bridge.completeCommand, { hostId, commandId, status: "failed", error: "No such folder" });
    expect(pick(await getDoc(t, sessionDocId), ["online", "status", "preview", "previewKind"])).toEqual({
      online: false,
      status: "error",
      preview: "No such folder",
      previewKind: "error",
    });
    const { events } = await ada.as.query(api.sessions.transcript, { sessionDocId });
    expect(events.map((e) => [e.kind, e.text])).toEqual([["error", "No such folder"]]);
  });

  test("a create that failed without a reason says so", async () => {
    const { t, ada, mac, hostId } = await world();
    const { sessionDocId, commandId } = await ada.as.mutation(api.sessions.create, {
      deviceId: mac.deviceId,
      path: "/w/new",
      clientId: "new-2",
    });
    await mac.as.mutation(api.bridge.completeCommand, { hostId, commandId, status: "failed" });
    expect((await getDoc(t, sessionDocId))?.preview).toBe("The computer could not start this session.");
  });
});

describe("bridge:bindSession", () => {
  async function started() {
    const w = await world();
    const { sessionDocId, commandId } = await w.ada.as.mutation(api.sessions.create, {
      deviceId: w.mac.deviceId,
      path: "/w/new",
      text: "Start",
      clientId: "client-1",
    });
    return { ...w, sessionDocId, commandId };
  }

  test("the crok that claimed the create gives the session crok's own id", async () => {
    const { t, mac, hostId, sessionDocId, commandId } = await started();
    expect((await getDoc(t, sessionDocId))?.sessionId).toBe("pending:client-1");
    await mac.as.mutation(api.bridge.claimCommand, { hostId, commandId });
    expect(await mac.as.mutation(api.bridge.bindSession, { hostId, sessionDocId, sessionId: "0199-new" })).toEqual({
      sessionDocId,
      eventSeq: 0,
    });
    expect((await getDoc(t, sessionDocId))?.sessionId).toBe("0199-new");
    // Binding again with the same id is fine; the mirror finds the row by it.
    expect(await mac.as.mutation(api.bridge.bindSession, { hostId, sessionDocId, sessionId: "0199-new" })).toEqual({
      sessionDocId,
      eventSeq: 0,
    });
    expect(await mirror(mac.as, hostId, "0199-new", { title: "Named" })).toBe(sessionDocId);
    expect(
      await failure(mac.as.mutation(api.bridge.bindSession, { hostId, sessionDocId, sessionId: "0199-other" })),
    ).toEqual({
      code: "INVALID",
      message: "This session is already open on its computer.",
    });
  });

  test("only the crok running it, before anybody else took it", async () => {
    const { mac, hostId, sessionDocId, commandId } = await started();
    const other = await connect(mac.as);
    expect(
      (await failure(mac.as.mutation(api.bridge.bindSession, { hostId, sessionDocId, sessionId: "x" }))).code,
    ).toBe("EXPIRED");
    await mac.as.mutation(api.bridge.claimCommand, { hostId, commandId });
    expect(
      await failure(mac.as.mutation(api.bridge.bindSession, { hostId: other, sessionDocId, sessionId: "x" })),
    ).toEqual({
      code: "EXPIRED",
      message: "Another crok took this session over.",
    });
  });

  test("not with an id another session has, nor for another computer", async () => {
    const { mac, bobMac, hostId, sessionDocId, commandId } = await started();
    await mac.as.mutation(api.bridge.claimCommand, { hostId, commandId });
    await mirror(mac.as, hostId, "taken");
    expect(
      await failure(mac.as.mutation(api.bridge.bindSession, { hostId, sessionDocId, sessionId: "taken" })),
    ).toEqual({
      code: "INVALID",
      message: "That session id is in use.",
    });
    const bobHost = await connect(bobMac.as);
    expect(
      (await failure(bobMac.as.mutation(api.bridge.bindSession, { hostId: bobHost, sessionDocId, sessionId: "x" })))
        .code,
    ).toBe("NOT_FOUND");
  });
});

describe("bridge:setModels", () => {
  const efforts = [{ id: "low", name: "Low", value: "low", description: "d" }];

  test("stores the computer's list, rewriting it only when it changed", async () => {
    const { t, mac, hostId } = await world();
    const models = [{ id: "grok-4", name: "Grok 4", description: "big", efforts, defaultEffort: "low" }];
    await mac.as.mutation(api.bridge.setModels, { hostId, models });
    const first = await t.run(async (ctx) => ctx.db.query("modelLists").unique());
    expect(first?.models).toEqual(models);
    vi.advanceTimersByTime(MINUTE);
    await mac.as.mutation(api.bridge.setModels, { hostId: await connect(mac.as), models });
    expect((await t.run(async (ctx) => ctx.db.query("modelLists").unique()))?.updatedAt).toBe(first?.updatedAt);
    await mac.as.mutation(api.bridge.setModels, { hostId, models: [] });
    const changed = await t.run(async (ctx) => ctx.db.query("modelLists").unique());
    expect(changed?.models).toEqual([]);
    expect(changed!.updatedAt).toBeGreaterThan(first!.updatedAt);
  });

  test("names, descriptions and thinking levels are clipped", async () => {
    const { t, mac, hostId } = await world();
    const many = Array.from({ length: 25 }, (_, i) => ({
      id: `e${i}`,
      name: "E".repeat(100),
      description: "D".repeat(300),
    }));
    await mac.as.mutation(api.bridge.setModels, {
      hostId,
      models: [{ id: "m", name: "N".repeat(200), description: "X".repeat(500), efforts: many }],
    });
    const [model] = (await t.run(async (ctx) => ctx.db.query("modelLists").unique()))!.models;
    expect(model.name).toHaveLength(120);
    expect(model.description).toHaveLength(300);
    expect(model.efforts).toHaveLength(20);
    expect(model.efforts[0].name).toHaveLength(60);
    expect(model.efforts[0].description).toHaveLength(200);
  });

  test("a list too big for one document loses descriptions first, then the models at its end", async () => {
    const { t, mac, hostId } = await world();
    const efforts5 = Array.from({ length: 5 }, (_, i) => ({
      id: `e${i}`,
      name: `Effort ${i}`,
      description: "d".repeat(200),
    }));
    const models = Array.from({ length: 1000 }, (_, i) => ({
      id: `model-${i}`,
      name: `Model ${i}`,
      description: "x".repeat(300),
      efforts: efforts5,
    }));
    await mac.as.mutation(api.bridge.setModels, { hostId, models });
    const stored = (await t.run(async (ctx) => ctx.db.query("modelLists").unique()))!.models;
    expect(JSON.stringify(stored).length).toBeLessThanOrEqual(600_000);
    expect(stored.every((m) => m.efforts.every((e) => e.description === undefined))).toBe(true);
    expect(stored).toHaveLength(1000);
    expect(stored[0].description).toBe("x".repeat(300));

    const huge = Array.from({ length: 1000 }, (_, i) => ({
      id: `model-${i}-${"i".repeat(500)}`,
      name: "N".repeat(120),
      description: "x".repeat(300),
      efforts: efforts5,
    }));
    await mac.as.mutation(api.bridge.setModels, { hostId, models: huge });
    const fitted = (await t.run(async (ctx) => ctx.db.query("modelLists").unique()))!.models;
    expect(JSON.stringify(fitted).length).toBeLessThanOrEqual(600_000);
    expect(fitted.length).toBeLessThan(1000);
    expect(fitted[0].id).toBe(huge[0].id);
    expect(fitted.every((m) => m.description === undefined)).toBe(true);
  });

  test("at most 1,000 models", async () => {
    const { mac, hostId } = await world();
    const models = Array.from({ length: 1001 }, (_, i) => ({ id: `m${i}`, name: "m", efforts: [] }));
    expect(await failure(mac.as.mutation(api.bridge.setModels, { hostId, models }))).toEqual({
      code: "INVALID",
      message: "At most 1000 models.",
    });
  });
});

describe("bridge:setCommands", () => {
  test("a session's slash commands, and the computer's latest list", async () => {
    const { t, ada, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.setCommands, {
      hostId,
      sessionId: "s",
      commands: [
        { name: "//compact", description: "Compress" },
        { name: "review-pr", description: "R".repeat(400), hint: "<number>" },
        { name: "n".repeat(150), description: "", hint: "" },
      ],
    });
    const lists = await t.run(async (ctx) => ctx.db.query("commandLists").collect());
    expect(lists.map((l) => l.sessionDocId ?? null)).toEqual([sessionDocId, null]);
    expect(lists[0].commands).toEqual([
      { name: "compact", description: "Compress" },
      { name: "review-pr", description: "R".repeat(300), hint: "<number>" },
      { name: "n".repeat(100), description: "" },
    ]);
    expect((await ada.as.query(api.sessions.commands, { sessionDocId })).source).toBe("session");
  });

  test("written only when changed; a session another crok runs only updates the computer's list", async () => {
    const { t, mac, hostId } = await world();
    const other = await connect(mac.as);
    await mirror(mac.as, hostId, "s");
    const commands = [{ name: "compact", description: "c" }];
    await mac.as.mutation(api.bridge.setCommands, { hostId, sessionId: "s", commands });
    const before = await t.run(async (ctx) => ctx.db.query("commandLists").collect());
    vi.advanceTimersByTime(MINUTE);
    await mac.as.mutation(api.bridge.setCommands, { hostId, sessionId: "s", commands });
    expect(await t.run(async (ctx) => ctx.db.query("commandLists").collect())).toEqual(before);
    await mac.as.mutation(api.bridge.setCommands, {
      hostId: other,
      sessionId: "s",
      commands: [{ name: "new", description: "n" }],
    });
    const after = await t.run(async (ctx) => ctx.db.query("commandLists").collect());
    expect(after.map((l) => [l.sessionDocId ? "session" : "computer", l.commands[0].name])).toEqual([
      ["session", "compact"],
      ["computer", "new"],
    ]);
  });

  test("at most 500", async () => {
    const { mac, hostId } = await world();
    const commands = Array.from({ length: 501 }, (_, i) => ({ name: `c${i}`, description: "" }));
    expect((await failure(mac.as.mutation(api.bridge.setCommands, { hostId, sessionId: "s", commands }))).code).toBe(
      "INVALID",
    );
  });
});
