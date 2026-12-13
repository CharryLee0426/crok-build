/**
 * convex/sessions.ts, the viewer's side of sessions: the lists (flat and grouped by project), one session, starting a
 * session on a computer from afar, the transcript (pages and windows, owner-checked), watching (which also fetches
 * the transcript of a session only on disk), pinning, archiving, ordering, Refresh and removal. Another person's
 * sessions are never listed or changed.
 */
import { describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  HOUR,
  MINUTE,
  T0,
  connect,
  drain,
  event,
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
  const hostId = await connect(mac.as);
  return { t, ada, bob, mac, phone, hostId };
}

async function setField(t: TestConvex, id: Id<"sessions">, fields: Record<string, unknown>) {
  await t.run(async (ctx) => ctx.db.patch(id, fields));
}

describe("sessions:list", () => {
  test("one row per session with its computer, pinned first, then the most recent", async () => {
    const { t, ada, bob, mac, hostId } = await world();
    const old = await mirror(mac.as, hostId, "old", { lastActivityAt: T0 - 2 * HOUR, cwd: "/w/app" });
    const recent = await mirror(mac.as, hostId, "recent", { lastActivityAt: T0 - HOUR, cwd: "/w/app/" });
    const pinned = await mirror(mac.as, hostId, "pinned", { lastActivityAt: T0 - 3 * HOUR });
    await ada.as.mutation(api.sessions.setPinned, { sessionDocId: pinned, pinned: true });
    await mac.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId: recent,
      events: [event("a", "assistant", "1"), event("b", "assistant", "2")],
    });
    await mac.as.mutation(api.bridge.upsertSession, {
      hostId,
      sessionId: "recent",
      fields: {
        plan: [
          { content: "a", status: "completed" },
          { content: "b", status: "pending" },
        ],
        lastActivityAt: T0 - HOUR,
      },
    });
    const rows = await ada.as.query(api.sessions.list, {});
    expect(rows.map((r) => r._id)).toEqual([pinned, recent, old]);
    expect(rows[1]).toMatchObject({
      sessionId: "recent",
      title: "A session",
      cwd: "/w/app/",
      deviceId: mac.deviceId,
      deviceName: "Mac",
      deviceOnline: true,
      online: true,
      app: "tui",
      pinned: false,
      archived: false,
      unread: 2,
      plan: { done: 1, total: 2 },
      // The project of a folder within a known one is that one.
      projectPath: "/w/app",
      projectName: "app",
      projectKey: `${mac.deviceId}:/w/app`,
      historyState: null,
      starting: false,
      startedFrom: null,
    });
    expect(await bob.as.query(api.sessions.list, {})).toEqual([]);
    expect((await failure(t.query(api.sessions.list, {}))).code).toBe("UNAUTHENTICATED");
  });

  test("archived sessions are listed apart; a signed-out computer's not at all", async () => {
    const { ada, mac, hostId } = await world();
    const kept = await mirror(mac.as, hostId, "kept");
    const archived = await mirror(mac.as, hostId, "archived");
    await ada.as.mutation(api.sessions.setArchived, { sessionDocId: archived, archived: true });
    expect((await ada.as.query(api.sessions.list, {})).map((r) => r._id)).toEqual([kept]);
    expect((await ada.as.query(api.sessions.list, { archived: true })).map((r) => r._id)).toEqual([archived]);
    await ada.as.mutation(api.devices.revoke, { deviceId: mac.deviceId });
    expect(await ada.as.query(api.sessions.list, {})).toEqual([]);
    expect(await ada.as.query(api.sessions.groups, {})).toEqual([]);
  });
});

describe("sessions:groups", () => {
  test("by project, in the person's order, with the computer's state", async () => {
    const { t, ada, mac, hostId } = await world();
    const a1 = await mirror(mac.as, hostId, "a1", { cwd: "/w/a", projectPath: "/w/a", lastActivityAt: T0 - 3 * HOUR });
    const a2 = await mirror(mac.as, hostId, "a2", { cwd: "/w/a/sub", projectPath: "/w/a", lastActivityAt: T0 - HOUR });
    const b1 = await mirror(mac.as, hostId, "b1", { cwd: "/w/b", projectPath: "/w/b", lastActivityAt: T0 - 2 * HOUR });
    const groups = await ada.as.query(api.sessions.groups, {});
    expect(groups.map((g) => [g.path, g.name, g.placed, g.sessions.map((s) => s._id)])).toEqual([
      ["/w/a", "a", false, [a2, a1]],
      ["/w/b", "b", false, [b1]],
    ]);
    expect(
      pick(groups[0], ["key", "deviceId", "deviceName", "deviceOnline", "deviceLastSeenAt", "lastActivityAt"]),
    ).toEqual({
      key: `${mac.deviceId}:/w/a`,
      deviceId: mac.deviceId,
      deviceName: "Mac",
      deviceOnline: true,
      deviceLastSeenAt: null,
      lastActivityAt: T0 - HOUR,
    });
    await ada.as.mutation(api.sessions.reorderProjects, { keys: [`${mac.deviceId}:/w/b`, `${mac.deviceId}:/w/a`] });
    await ada.as.mutation(api.sessions.setPinned, { sessionDocId: a1, pinned: true });
    await t.run(async (ctx) => ctx.db.patch(mac.deviceId, { online: false, lastSeenAt: T0 - MINUTE }));
    const after = await ada.as.query(api.sessions.groups, {});
    expect(after.map((g) => [g.path, g.placed, g.deviceLastSeenAt, g.sessions.map((s) => s._id)])).toEqual([
      ["/w/b", true, T0 - MINUTE, [b1]],
      ["/w/a", true, T0 - MINUTE, [a1, a2]],
    ]);
  });
});

describe("sessions:get", () => {
  test("the session with its computer, its pending request and the computer's models", async () => {
    const { t, ada, bob, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s", { model: "grok-4", effort: "high" });
    await mac.as.mutation(api.bridge.setModels, { hostId, models: [{ id: "grok-4", name: "Grok 4", efforts: [] }] });
    await mac.as.mutation(api.bridge.setPending, {
      hostId,
      sessionId: "s",
      pending: {
        id: "p",
        kind: "permission",
        title: "Allow?",
        options: [{ optionId: "y", name: "Yes", kind: "allow_once" }],
        at: T0,
      },
    });
    const session = await ada.as.query(api.sessions.get, { sessionDocId });
    expect(session).toMatchObject({
      _id: sessionDocId,
      sessionId: "s",
      model: "grok-4",
      effort: "high",
      deviceName: "Mac",
      devicePlatform: expect.any(String),
      deviceOnline: true,
      plan: [],
      usage: null,
      eventSeq: 0,
      pending: { id: "p", kind: "permission", title: "Allow?" },
      models: [{ id: "grok-4", name: "Grok 4", efforts: [] }],
      starting: false,
    });
    expect((await failure(bob.as.query(api.sessions.get, { sessionDocId }))).code).toBe("NOT_FOUND");
    expect((await failure(ada.as.query(api.sessions.get, { sessionDocId: "junk" }))).code).toBe("NOT_FOUND");
    // A list too long to embed, or a computer offline: none (current clients read devices:models).
    await mac.as.mutation(api.bridge.setModels, {
      hostId,
      models: Array.from({ length: 201 }, (_, i) => ({ id: `m${i}`, name: "m", efforts: [] })),
    });
    expect((await ada.as.query(api.sessions.get, { sessionDocId })).models).toBeNull();
    await mac.as.mutation(api.bridge.setModels, { hostId, models: [] });
    await t.run(async (ctx) => ctx.db.patch(mac.deviceId, { online: false }));
    expect((await ada.as.query(api.sessions.get, { sessionDocId })).models).toBeNull();
  });
});

describe("sessions:create", () => {
  test("lists the new session at once and queues its create for a crok that can open it", async () => {
    const { t, ada, phone, mac, hostId } = await world();
    await mac.as.mutation(api.bridge.setModels, {
      hostId,
      models: [{ id: "grok-4", name: "Grok 4", efforts: [{ id: "deep", name: "Deep", value: "high" }] }],
    });
    const result = await phone.as.mutation(api.sessions.create, {
      deviceId: mac.deviceId,
      path: " /w/new ",
      text: "\n  Add a login page\nwith tests",
      model: "grok-4",
      effort: "high",
      clientId: "client-1",
    });
    const session = (await getDoc(t, result.sessionDocId))!;
    expect(
      pick(session, [
        "userId",
        "deviceId",
        "hostId",
        "sessionId",
        "app",
        "title",
        "cwd",
        "projectPath",
        "model",
        "effort",
        "status",
        "online",
        "startedFrom",
      ]),
    ).toEqual({
      userId: ada.userId,
      deviceId: mac.deviceId,
      hostId,
      sessionId: "pending:client-1",
      app: "tui",
      title: "Add a login page",
      cwd: "/w/new",
      projectPath: "/w/new",
      model: "grok-4",
      effort: "high",
      status: "running",
      online: false,
      startedFrom: { kind: "phone", name: "Ada's Phone", at: session.createdAt },
    });
    expect(
      pick(await getDoc(t, result.commandId), ["type", "text", "model", "effort", "clientId", "status", "fromLabel"]),
    ).toEqual({
      type: "create",
      text: "Add a login page\nwith tests",
      model: "grok-4",
      effort: "deep",
      clientId: "client-1",
      status: "pending",
      fromLabel: "Ada's Phone",
    });
    const row = (await ada.as.query(api.sessions.list, {}))[0];
    expect(pick(row, ["starting", "startedFrom"])).toEqual({
      starting: true,
      startedFrom: { kind: "phone", name: "Ada's Phone", at: session.createdAt },
    });
    expect(
      await phone.as.mutation(api.sessions.create, { deviceId: mac.deviceId, path: "/w/new", clientId: "client-1" }),
    ).toEqual(result);
  });

  test("without a prompt it waits idle; photos alone make a prompt", async () => {
    const { t, ada, mac } = await world();
    const idle = await ada.as.mutation(api.sessions.create, {
      deviceId: mac.deviceId,
      path: "C:\\work\\app",
      clientId: "a",
    });
    expect(pick(await getDoc(t, idle.sessionDocId), ["status", "title", "startedFrom"])).toEqual({
      status: "idle",
      title: "New session",
      startedFrom: { kind: "web", name: "Web", at: expect.any(Number) },
    });
    expect((await getDoc(t, idle.commandId))?.text).toBeUndefined();
    const photo = await upload(t, "png", "image/png");
    const withPhoto = await ada.as.mutation(api.sessions.create, {
      deviceId: mac.deviceId,
      path: "/w/x",
      clientId: "b",
      attachments: [{ storageId: photo, name: "p.png" }],
    });
    expect(pick(await getDoc(t, withPhoto.commandId), ["text", "attachments"])).toEqual({
      text: "",
      attachments: [{ storageId: photo, name: "p.png", mimeType: "image/png", size: 3, kind: "image" }],
    });
    expect((await getDoc(t, withPhoto.sessionDocId))?.status).toBe("running");
  });

  test("checks the computer, the folder, the prompt and the model", async () => {
    const { t, ada, bob, phone, mac, hostId } = await world();
    await mac.as.mutation(api.bridge.setModels, {
      hostId,
      models: [{ id: "grok-4", name: "Grok 4", efforts: [{ id: "deep", name: "Deep", value: "high" }] }],
    });
    const create = (fields: Record<string, unknown>, as = ada.as) =>
      failure(
        as.mutation(api.sessions.create, {
          deviceId: mac.deviceId,
          path: "/w/x",
          clientId: `c${Math.random()}`,
          ...fields,
        }),
      );
    expect(await create({}, bob.as)).toEqual({ code: "NOT_FOUND", message: "No such computer." });
    expect(await create({ deviceId: "junk" })).toEqual({ code: "NOT_FOUND", message: "No such computer." });
    expect(await create({ deviceId: phone.deviceId })).toEqual({
      code: "FORBIDDEN",
      message: "Sessions run on computers, not phones.",
    });
    expect(await create({ path: "relative/dir" })).toEqual({
      code: "INVALID",
      message: "Choose a folder on the computer (a full path).",
    });
    expect(await create({ text: "x".repeat(32_001) })).toEqual({
      code: "INVALID",
      message: "Prompts are limited to 32000 characters.",
    });
    expect(await create({ effort: "deep" })).toEqual({
      code: "INVALID",
      message: "Choose a model with the thinking level.",
    });
    expect(await create({ model: "gpt" })).toEqual({
      code: "INVALID",
      message: "That model is not available on this computer.",
    });
    expect(await create({ model: "grok-4", effort: "max" })).toEqual({
      code: "INVALID",
      message: "That thinking level is not available for this model.",
    });
    expect(await t.run(async (ctx) => ctx.db.query("sessions").collect())).toEqual([]);
    await ada.as.mutation(api.devices.revoke, { deviceId: mac.deviceId });
    expect((await create({})).code).toBe("NOT_FOUND");
  });

  test("says what to update, or to start crok, when no crok there can open it", async () => {
    const { t, ada, mac, hostId } = await world();
    await mac.as.mutation(api.bridge.disconnect, { hostId });
    const create = (fields: Record<string, unknown> = {}) =>
      failure(
        ada.as.mutation(api.sessions.create, {
          deviceId: mac.deviceId,
          path: "/w/x",
          clientId: `c${Math.random()}`,
          ...fields,
        }),
      );
    expect(await create()).toEqual({ code: "OFFLINE", message: "Mac is offline: start crok or Crok Desktop there." });
    const first = await connect(mac.as, { features: [] });
    expect(await create()).toEqual({
      code: "OFFLINE",
      message: "Update crok on Mac to start sessions there from another device.",
    });
    await mac.as.mutation(api.bridge.disconnect, { hostId: first });
    const second = await connect(mac.as, { features: ["create"] });
    expect(await create({ model: "grok-4" })).toEqual({
      code: "OFFLINE",
      message: "Update crok on Mac to start a session there with a chosen model or thinking level, or keep Default.",
    });
    const photo = await upload(t, "png", "image/png");
    expect(await create({ attachments: [{ storageId: photo, name: "p.png" }] })).toEqual({
      code: "OFFLINE",
      message: "Update crok on Mac to send photos and files there.",
    });
    // The upload stays unclaimed for the next try.
    expect(await t.run(async (ctx) => ctx.db.query("files").collect())).toEqual([]);
    void second;
  });
});

describe("sessions:commands", () => {
  test("the session's own list, else its computer's, else none", async () => {
    const { ada, bob, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    const other = await mirror(mac.as, hostId, "other");
    expect(await ada.as.query(api.sessions.commands, { sessionDocId })).toEqual({ commands: [], source: "none" });
    await mac.as.mutation(api.bridge.setCommands, {
      hostId,
      sessionId: "s",
      commands: [{ name: "review", description: "Review" }],
    });
    expect(await ada.as.query(api.sessions.commands, { sessionDocId })).toEqual({
      commands: [{ name: "review", description: "Review" }],
      source: "session",
    });
    expect(await ada.as.query(api.sessions.commands, { sessionDocId: other })).toEqual({
      commands: [{ name: "review", description: "Review" }],
      source: "computer",
    });
    expect((await failure(bob.as.query(api.sessions.commands, { sessionDocId }))).code).toBe("NOT_FOUND");
  });
});

describe("sessions:events and sessions:transcript", () => {
  async function withTranscript(count: number) {
    const w = await world();
    const sessionDocId = await mirror(w.mac.as, w.hostId, "s");
    const all = Array.from({ length: count }, (_, i) =>
      event(`k${i + 1}`, i % 2 ? "assistant" : "user", `item ${i + 1}`),
    );
    for (let i = 0; i < all.length; i += 100) {
      await w.mac.as.mutation(api.bridge.pushEvents, { hostId: w.hostId, sessionDocId, events: all.slice(i, i + 100) });
    }
    return { ...w, sessionDocId };
  }

  test("events: pages, newest first, with attachment URLs", async () => {
    const { t, ada, bob, mac, hostId, sessionDocId } = await withTranscript(5);
    const photo = await upload(t, "png", "image/png");
    await mac.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      events: [
        event("pic", "user", "see", {
          attachments: [{ storageId: photo, name: "p.png", mimeType: "image/png", size: 3, kind: "image" }],
        }),
      ],
    });
    const first = await ada.as.query(api.sessions.events, {
      sessionDocId,
      paginationOpts: { numItems: 4, cursor: null },
    });
    expect(first.page.map((e) => e.seq)).toEqual([6, 5, 4, 3]);
    expect(first.page[0].attachments).toEqual([
      expect.objectContaining({ storageId: photo, url: expect.stringContaining("/api/storage/"), thumbUrl: null }),
    ]);
    const second = await ada.as.query(api.sessions.events, {
      sessionDocId,
      paginationOpts: { numItems: 4, cursor: first.continueCursor },
    });
    expect(second.page.map((e) => e.seq)).toEqual([2, 1]);
    expect(second.isDone).toBe(true);
    expect(
      (
        await failure(
          bob.as.query(api.sessions.events, { sessionDocId, paginationOpts: { numItems: 4, cursor: null } }),
        )
      ).code,
    ).toBe("NOT_FOUND");
  });

  test("transcript: windows by seq, newest first, with `more` when older items are left", async () => {
    const { ada, sessionDocId } = await withTranscript(50);
    const latest = await ada.as.query(api.sessions.transcript, { sessionDocId });
    expect(latest.events.map((e) => e.seq)).toEqual(Array.from({ length: 40 }, (_, i) => 50 - i));
    expect(latest.more).toBe(true);
    const older = await ada.as.query(api.sessions.transcript, { sessionDocId, throughSeq: 10, limit: 5 });
    expect([older.events.map((e) => e.seq), older.more]).toEqual([[10, 9, 8, 7, 6], true]);
    const between = await ada.as.query(api.sessions.transcript, { sessionDocId, afterSeq: 45, throughSeq: 48 });
    expect([between.events.map((e) => e.seq), between.more]).toEqual([[48, 47, 46], false]);
    const after = await ada.as.query(api.sessions.transcript, { sessionDocId, afterSeq: 48 });
    expect(after.events.map((e) => e.seq)).toEqual([50, 49]);
    expect((await ada.as.query(api.sessions.transcript, { sessionDocId, limit: 0 })).events).toHaveLength(1);
    expect((await ada.as.query(api.sessions.transcript, { sessionDocId, limit: 1000 })).events).toHaveLength(50);
  });

  test("transcript: thoughts and tool calls by status only; a long transcript in parts of about 400,000 characters", async () => {
    const { ada, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      events: [
        event("t", "thought", "pondering", { status: "done" }),
        event("tool1", "tool", "\n  npm test --watch\nmore", { status: "running", toolKind: "execute" }),
        event("tool2", "tool", "ignored", { title: "Read file", status: "done" }),
        ...Array.from({ length: 15 }, (_, i) => event(`big${i}`, "assistant", "x".repeat(30_000))),
      ],
    });
    const window = await ada.as.query(api.sessions.transcript, { sessionDocId, limit: 200 });
    expect(window.events).toHaveLength(13);
    expect(window.more).toBe(true);
    const rest = await ada.as.query(api.sessions.transcript, {
      sessionDocId,
      throughSeq: window.events.at(-1)!.seq - 1,
      limit: 200,
    });
    expect(rest.events.map((e) => [e.kind, e.text, e.title ?? null])).toEqual([
      ["assistant", "x".repeat(30_000), null],
      ["assistant", "x".repeat(30_000), null],
      ["tool", "", "Read file"],
      ["tool", "", "npm test --watch"],
      ["thought", "", null],
    ]);
    // One item over the budget still comes alone.
    await mac.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      events: [event("huge", "assistant", "y".repeat(32_000))],
    });
    expect((await ada.as.query(api.sessions.transcript, { sessionDocId, limit: 1 })).events).toHaveLength(1);
  });

  test("transcript: only the owner, whether the window holds items or not", async () => {
    const { t, bob, ada, sessionDocId } = await withTranscript(3);
    expect(await failure(bob.as.query(api.sessions.transcript, { sessionDocId }))).toEqual({
      code: "NOT_FOUND",
      message: "No such session.",
    });
    expect((await failure(bob.as.query(api.sessions.transcript, { sessionDocId, afterSeq: 99 }))).code).toBe(
      "NOT_FOUND",
    );
    expect((await failure(ada.as.query(api.sessions.transcript, { sessionDocId: "junk" }))).code).toBe("NOT_FOUND");
    expect(await ada.as.query(api.sessions.transcript, { sessionDocId, afterSeq: 99 })).toEqual({
      events: [],
      more: false,
    });
    // Items from before events carried their owner are checked on the session.
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query("events").collect()) await ctx.db.patch(row._id, { userId: undefined });
    });
    expect((await ada.as.query(api.sessions.transcript, { sessionDocId })).events).toHaveLength(3);
    expect((await failure(bob.as.query(api.sessions.transcript, { sessionDocId }))).code).toBe("NOT_FOUND");
  });
});

describe("sessions:markRead", () => {
  test("everything the assistant said so far is read", async () => {
    const { t, ada, bob, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      events: [event("a", "assistant", "hi"), event("b", "assistant", "there")],
    });
    expect((await ada.as.query(api.sessions.get, { sessionDocId })).unread).toBe(2);
    await ada.as.mutation(api.sessions.markRead, { sessionDocId });
    expect((await ada.as.query(api.sessions.get, { sessionDocId })).unread).toBe(0);
    expect((await failure(bob.as.mutation(api.sessions.markRead, { sessionDocId }))).code).toBe("NOT_FOUND");
    void t;
  });
});

describe("sessions:watch", () => {
  test("one view per watcher, extended by each call", async () => {
    const { t, ada, phone, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await ada.as.mutation(api.sessions.watch, { sessionDocId });
    await phone.as.mutation(api.sessions.watch, { sessionDocId });
    vi.advanceTimersByTime(MINUTE);
    await phone.as.mutation(api.sessions.watch, { sessionDocId });
    const views = await t.run(async (ctx) => ctx.db.query("sessionViews").collect());
    expect(views.map((v) => v.viewer).sort()).toEqual([`device:${phone.deviceId}`, `web:${ada.userId}`].sort());
    const phoneView = views.find((v) => v.viewer.startsWith("device:"))!;
    expect(phoneView.until - Date.now()).toBeGreaterThan(MINUTE);
    // A running session needs no transcript fetched.
    expect(await t.run(async (ctx) => ctx.db.query("commands").collect())).toEqual([]);
  });

  test("a session only on disk: asks a crok there to read its transcript, once, and again if that crok quit", async () => {
    const { t, ada, mac, hostId } = await world();
    const begun = await mac.as.mutation(api.bridge.beginCatalog, { hostId });
    await mac.as.mutation(api.bridge.catalogBatch, {
      hostId,
      syncId: begun!.syncId,
      sessions: [
        {
          sessionId: "disk",
          title: "On disk",
          cwd: "/w",
          projectPath: "/w",
          createdAt: T0 - HOUR,
          lastActivityAt: T0 - HOUR,
        },
      ],
    });
    const sessionDocId = (await t.run(async (ctx) => ctx.db.query("sessions").unique()))!._id;
    await ada.as.mutation(api.sessions.watch, { sessionDocId });
    await ada.as.mutation(api.sessions.watch, { sessionDocId });
    const history = await t.run(async (ctx) => ctx.db.query("commands").collect());
    expect(history.map((c) => [c.type, c.status])).toEqual([["history", "pending"]]);
    expect((await getDoc(t, sessionDocId))?.historyState).toBe("requested");
    await mac.as.mutation(api.bridge.claimCommand, { hostId, commandId: history[0]._id });
    vi.advanceTimersByTime(MINUTE);
    await ada.as.mutation(api.sessions.watch, { sessionDocId });
    expect(await t.run(async (ctx) => ctx.db.query("commands").collect())).toHaveLength(1);
    vi.advanceTimersByTime(2 * MINUTE);
    await ada.as.mutation(api.sessions.watch, { sessionDocId });
    const after = await t.run(async (ctx) => ctx.db.query("commands").collect());
    expect(after.map((c) => [c.type, c.status, c.error ?? null])).toEqual([
      ["history", "failed", "The computer did not finish reading this. Is crok still running there?"],
      ["history", "pending", null],
    ]);
  });

  test("nothing is asked while the computer is offline, or once the transcript is here", async () => {
    const { t, ada, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "s" });
    await setField(t, sessionDocId, { historyState: "ready" });
    await ada.as.mutation(api.sessions.watch, { sessionDocId });
    await setField(t, sessionDocId, { historyState: "none" });
    await t.run(async (ctx) => ctx.db.patch(mac.deviceId, { online: false }));
    await ada.as.mutation(api.sessions.watch, { sessionDocId });
    expect(await t.run(async (ctx) => ctx.db.query("commands").collect())).toEqual([]);
  });
});

describe("sessions:setPinned and sessions:setArchived", () => {
  test("archiving unpins; only the owner", async () => {
    const { t, ada, bob, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await ada.as.mutation(api.sessions.setPinned, { sessionDocId, pinned: true });
    await ada.as.mutation(api.sessions.setArchived, { sessionDocId, archived: true });
    expect(pick(await getDoc(t, sessionDocId), ["pinned", "archived"])).toEqual({ pinned: false, archived: true });
    await ada.as.mutation(api.sessions.setPinned, { sessionDocId, pinned: true });
    await ada.as.mutation(api.sessions.setArchived, { sessionDocId, archived: false });
    expect(pick(await getDoc(t, sessionDocId), ["pinned", "archived"])).toEqual({ pinned: true, archived: false });
    expect((await failure(bob.as.mutation(api.sessions.setPinned, { sessionDocId, pinned: false }))).code).toBe(
      "NOT_FOUND",
    );
    expect((await failure(bob.as.mutation(api.sessions.setArchived, { sessionDocId, archived: true }))).code).toBe(
      "NOT_FOUND",
    );
  });
});

describe("sessions ordering", () => {
  async function three() {
    const w = await world();
    const pc = await linkDevice(w.t, w.ada, "computer", "PC");
    const pcHost = await connect(pc.as);
    const a = await mirror(w.mac.as, w.hostId, "a", { projectPath: "/a", cwd: "/a", lastActivityAt: T0 - HOUR });
    const b = await mirror(w.mac.as, w.hostId, "b", { projectPath: "/b", cwd: "/b", lastActivityAt: T0 - 2 * HOUR });
    const c = await mirror(pc.as, pcHost, "c", { projectPath: "/c", cwd: "/c", lastActivityAt: T0 - 3 * HOUR });
    const key = (deviceId: Id<"devices">, path: string) => `${deviceId}:${path}`;
    return {
      ...w,
      pc,
      a,
      b,
      c,
      keys: { a: key(w.mac.deviceId, "/a"), b: key(w.mac.deviceId, "/b"), c: key(pc.deviceId, "/c") },
    };
  }
  test("reorderProjects: the given projects take the places they held; the rest stay put", async () => {
    const { ada, keys } = await three();
    const order = async () => (await ada.as.query(api.sessions.groups, {})).map((g) => g.path);
    expect(await order()).toEqual(["/a", "/b", "/c"]);
    await ada.as.mutation(api.sessions.reorderProjects, { keys: [keys.b, keys.a] });
    expect(await order()).toEqual(["/b", "/a", "/c"]);
    await ada.as.mutation(api.sessions.reorderProjects, { keys: [keys.c, keys.b] });
    expect(await order()).toEqual(["/c", "/a", "/b"]);
    // Unknown keys leave everything as it is.
    await ada.as.mutation(api.sessions.reorderProjects, { keys: [keys.a, "nope:/x"] });
    expect(await order()).toEqual(["/c", "/a", "/b"]);
    expect(
      (
        await failure(
          ada.as.mutation(api.sessions.reorderProjects, { keys: Array.from({ length: 501 }, (_, i) => `k${i}`) }),
        )
      ).code,
    ).toBe("INVALID");
    await ada.as.mutation(api.sessions.resetOrder, {});
    expect(await order()).toEqual(["/a", "/b", "/c"]);
  });

  test("reorderSessions within a project; pinned still lead; resetOrder for one project", async () => {
    const { t, ada, bob, mac, hostId, keys } = await three();
    const a2 = await mirror(mac.as, hostId, "a2", { projectPath: "/a", cwd: "/a", lastActivityAt: T0 - 5 * HOUR });
    const a3 = await mirror(mac.as, hostId, "a3", { projectPath: "/a", cwd: "/a", lastActivityAt: T0 - 6 * HOUR });
    const a = (await t.run(async (ctx) => ctx.db.query("sessions").collect())).find((s) => s.sessionId === "a")!._id;
    const order = async () =>
      (await ada.as.query(api.sessions.groups, {})).find((g) => g.key === keys.a)!.sessions.map((s) => s._id);
    expect(await order()).toEqual([a, a2, a3]);
    await ada.as.mutation(api.sessions.reorderSessions, { projectKey: keys.a, sessionDocIds: [a3, a2, a] });
    expect(await order()).toEqual([a3, a2, a]);
    await ada.as.mutation(api.sessions.setPinned, { sessionDocId: a, pinned: true });
    expect(await order()).toEqual([a, a3, a2]);
    await ada.as.mutation(api.sessions.resetOrder, { projectKey: keys.a });
    expect(await order()).toEqual([a, a2, a3]);
    expect(
      await failure(ada.as.mutation(api.sessions.reorderSessions, { projectKey: "nokey", sessionDocIds: [] })),
    ).toEqual({ code: "INVALID", message: "No such project." });
    expect(
      await failure(
        ada.as.mutation(api.sessions.reorderSessions, { projectKey: `${mac.deviceId}:/zzz`, sessionDocIds: [] }),
      ),
    ).toEqual({
      code: "NOT_FOUND",
      message: "No such project.",
    });
    expect(
      (await failure(bob.as.mutation(api.sessions.reorderSessions, { projectKey: keys.a, sessionDocIds: [a] }))).code,
    ).toBe("NOT_FOUND");
    expect(
      (
        await failure(
          ada.as.mutation(api.sessions.reorderSessions, {
            projectKey: keys.a,
            sessionDocIds: Array.from({ length: 501 }, (_, i) => `s${i}`),
          }),
        )
      ).code,
    ).toBe("INVALID");
    expect((await failure(ada.as.mutation(api.sessions.resetOrder, { projectKey: `${mac.deviceId}:/zzz` }))).code).toBe(
      "NOT_FOUND",
    );
  });
});

describe("sessions:refresh and sessions:refreshState", () => {
  test("asks each online computer to list again; offline and signed-out ones are counted apart", async () => {
    const { t, ada, bob, mac, hostId } = await world();
    const pc = await linkDevice(t, ada, "computer", "PC");
    const old = await linkDevice(t, ada, "computer", "Old");
    await connect(old.as);
    await ada.as.mutation(api.devices.revoke, { deviceId: old.deviceId });
    const begun = await mac.as.mutation(api.bridge.beginCatalog, { hostId });
    await mac.as.mutation(api.bridge.finishCatalog, { hostId, syncId: begun!.syncId, sessionIds: [] });
    vi.advanceTimersByTime(1000);
    const result = await ada.as.mutation(api.sessions.refresh, {});
    expect(result).toEqual({ asked: 1, offline: 1, at: expect.any(Number) });
    expect((await t.run(async (ctx) => ctx.db.query("catalogSyncs").unique()))?.refreshAt).toBe(result.at);
    expect((await ada.as.query(api.sessions.refreshState, { since: result.at })).pending).toEqual([mac.deviceId]);
    expect((await ada.as.query(api.sessions.refreshState, { since: result.at + 1 })).pending).toEqual([]);
    expect(await bob.as.mutation(api.sessions.refresh, {})).toEqual({ asked: 0, offline: 0, at: expect.any(Number) });
    expect((await bob.as.query(api.sessions.refreshState, { since: 0 })).pending).toEqual([]);
    void pc;
  });
});

describe("sessions:remove", () => {
  test("deletes the relay's copy of a session no crok runs, with its transcript and lists", async () => {
    const { t, ada, bob, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.pushEvents, { hostId, sessionDocId, events: [event("a", "assistant", "hi")] });
    await mac.as.mutation(api.bridge.setCommands, {
      hostId,
      sessionId: "s",
      commands: [{ name: "x", description: "" }],
    });
    expect(await failure(ada.as.mutation(api.sessions.remove, { sessionDocId }))).toEqual({
      code: "INVALID",
      message: "Close the session on the computer first, or archive it.",
    });
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "s" });
    expect((await failure(bob.as.mutation(api.sessions.remove, { sessionDocId }))).code).toBe("NOT_FOUND");
    await ada.as.mutation(api.sessions.remove, { sessionDocId });
    await drain(t);
    expect(await getDoc(t, sessionDocId)).toBeNull();
    expect(await t.run(async (ctx) => ctx.db.query("events").collect())).toEqual([]);
    const lists = await t.run(async (ctx) => ctx.db.query("commandLists").collect());
    expect(lists.map((l) => l.sessionDocId ?? null)).toEqual([null]);
  });
});
