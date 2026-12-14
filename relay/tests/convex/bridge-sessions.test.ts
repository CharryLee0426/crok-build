/**
 * convex/bridge.ts, mirroring sessions: `upsertSession`, `setBranch`, `closeSession`, `setPending` and `pushEvents`
 * (the transcript: streamed items updated in place, replays from disk, unread counts). A crok writes only its own
 * computer's sessions, and only those it runs (or, read from disk, that nobody runs).
 */
import { describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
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
  writesDuring,
} from "./helpers";
import type { TestConvex } from "./helpers";

useRelayEnv();

async function world() {
  const t = newTest();
  const ada = await signIn(t, "ada");
  const bob = await signIn(t, "bob");
  const mac = await linkDevice(t, ada, "computer", "Mac");
  const pc = await linkDevice(t, ada, "computer", "PC");
  const bobMac = await linkDevice(t, bob, "computer", "Bob's Mac");
  const hostId = await connect(mac.as);
  return { t, ada, bob, mac, pc, bobMac, hostId };
}

async function events(t: TestConvex, sessionDocId: Id<"sessions">) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("events")
      .withIndex("by_session_seq", (q) => q.eq("sessionDocId", sessionDocId))
      .collect(),
  );
}

describe("bridge:upsertSession", () => {
  test("creates the mirror with defaults, its project, and clipped text", async () => {
    const { t, ada, mac, hostId } = await world();
    const plan = Array.from({ length: 120 }, (_, i) => ({ content: `step ${i}`, status: "pending" }));
    const result = await mac.as.mutation(api.bridge.upsertSession, {
      hostId,
      sessionId: "0199-a",
      fields: { cwd: "/w/app", title: "t".repeat(300), preview: "p".repeat(400), plan, usage: { costUsd: 0.5 } },
    });
    expect(result).toEqual({ sessionDocId: result.sessionDocId, eventSeq: 0, created: true });
    const row = await getDoc(t, result.sessionDocId);
    expect(row).toMatchObject({
      userId: ada.userId,
      deviceId: mac.deviceId,
      hostId,
      sessionId: "0199-a",
      app: "tui",
      projectPath: "/w/app",
      cwd: "/w/app",
      status: "idle",
      online: true,
      usage: { costUsd: 0.5 },
      eventSeq: 0,
      assistantCount: 0,
      readAssistantCount: 0,
    });
    // Started and last active when the relay first heard of it (the transaction's time, a moment after T0).
    expect(row!.createdAt - T0).toBeLessThan(100);
    expect(row!.lastActivityAt).toBe(row!.createdAt);
    expect(row?.title).toHaveLength(200);
    expect(row?.preview).toHaveLength(280);
    expect(row?.plan).toHaveLength(100);
    const projects = await t.run(async (ctx) => ctx.db.query("projects").collect());
    expect(projects.map((p) => p.path)).toEqual(["/w/app"]);
  });

  test("an untitled session is a 'New session'; its project is the deepest known one holding its folder", async () => {
    const { t, mac, hostId } = await world();
    await mirror(mac.as, hostId, "root", { cwd: "/w/app", projectPath: "/w/app" });
    const { sessionDocId } = await mac.as.mutation(api.bridge.upsertSession, {
      hostId,
      sessionId: "sub",
      fields: { cwd: "/w/app/crates/core", createdAt: T0 - 5000, lastActivityAt: T0 - 1000 },
    });
    expect(pick(await getDoc(t, sessionDocId), ["title", "projectPath", "createdAt", "lastActivityAt"])).toEqual({
      title: "New session",
      projectPath: "/w/app",
      createdAt: T0 - 5000,
      lastActivityAt: T0 - 1000,
    });
  });

  test("updates only what changed", async () => {
    const { t, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s", { title: "First", model: "grok-4" });
    vi.advanceTimersByTime(MINUTE);
    const result = await mac.as.mutation(api.bridge.upsertSession, {
      hostId,
      sessionId: "s",
      fields: { title: "Second", status: "running", plan: [{ content: "a", status: "completed" }] },
    });
    expect(result).toEqual({ sessionDocId, eventSeq: 0, created: false });
    expect(pick(await getDoc(t, sessionDocId), ["title", "status", "model", "plan"])).toEqual({
      title: "Second",
      status: "running",
      model: "grok-4",
      plan: [{ content: "a", status: "completed" }],
    });
  });

  test("another crok on the computer taking the session over moves it there", async () => {
    const { t, mac, hostId } = await world();
    const desktop = await connect(mac.as, { app: "desktop" });
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mirror(mac.as, desktop, "s");
    expect(pick(await getDoc(t, sessionDocId), ["hostId", "app"])).toEqual({ hostId: desktop, app: "desktop" });
  });

  test("a session listed from disk, now running: online, its own mirror from here, unarchived when it runs", async () => {
    const { t, ada, mac, hostId } = await world();
    const begun = await mac.as.mutation(api.bridge.beginCatalog, { hostId });
    await mac.as.mutation(api.bridge.catalogBatch, {
      hostId,
      syncId: begun!.syncId,
      sessions: [
        { sessionId: "disk", title: "On disk", cwd: "/w/x", projectPath: "/w", createdAt: T0, lastActivityAt: T0 },
      ],
    });
    const row = await t.run(async (ctx) => ctx.db.query("sessions").first());
    await ada.as.mutation(api.sessions.setArchived, { sessionDocId: row!._id, archived: true });
    await mac.as.mutation(api.bridge.upsertSession, { hostId, sessionId: "disk", fields: { status: "running" } });
    expect(pick(await getDoc(t, row!._id), ["online", "historyState", "archived", "status", "projectPath"])).toEqual({
      online: true,
      historyState: undefined,
      archived: false,
      status: "running",
      projectPath: "/w",
    });
  });

  test("a row from before projects gets one the first time it is mirrored again", async () => {
    const { t, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s", { cwd: "/w/old" });
    await t.run(async (ctx) => ctx.db.patch(sessionDocId, { projectPath: undefined }));
    await mirror(mac.as, hostId, "s", { cwd: "/w/old" });
    expect((await getDoc(t, sessionDocId))?.projectPath).toBe("/w/old");
    await mirror(mac.as, hostId, "s", { cwd: "/w/old", projectPath: "/w" });
    expect((await getDoc(t, sessionDocId))?.projectPath).toBe("/w");
    const projects = await t.run(async (ctx) => ctx.db.query("projects").collect());
    expect(projects.map((p) => p.path).sort()).toEqual(["/w", "/w/old"]);
  });

  test("sessions are per person: the same crok id of another person is another session", async () => {
    const { t, mac, bobMac, hostId } = await world();
    const bobHost = await connect(bobMac.as);
    const mine = await mirror(mac.as, hostId, "shared-id", { title: "Ada's" });
    const theirs = await mirror(bobMac.as, bobHost, "shared-id", { title: "Bob's" });
    expect(mine).not.toBe(theirs);
    expect((await getDoc(t, mine))?.title).toBe("Ada's");
  });
});

describe("bridge:setBranch", () => {
  test("updates the branch of a session of this computer, whichever crok runs it", async () => {
    const { t, mac, hostId } = await world();
    const other = await connect(mac.as);
    const sessionDocId = await mirror(mac.as, hostId, "s");
    expect(
      await mac.as.mutation(api.bridge.setBranch, { hostId: other, sessionId: "s", branch: "feature/x" }),
    ).toBeNull();
    expect(pick(await getDoc(t, sessionDocId), ["gitBranch", "hostId"])).toEqual({ gitBranch: "feature/x", hostId });
  });

  test("ignores unknown sessions and another computer's", async () => {
    const { t, mac, pc, hostId } = await world();
    const pcHost = await connect(pc.as);
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await pc.as.mutation(api.bridge.setBranch, { hostId: pcHost, sessionId: "s", branch: "x" });
    await pc.as.mutation(api.bridge.setBranch, { hostId: pcHost, sessionId: "nope", branch: "x" });
    expect((await getDoc(t, sessionDocId))?.gitBranch).toBeUndefined();
  });
});

describe("bridge:closeSession", () => {
  test("the session goes offline and idle; its transcript stays", async () => {
    const { t, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s", { status: "running" });
    await mac.as.mutation(api.bridge.pushEvents, { hostId, sessionDocId, events: [event("a", "assistant", "hi")] });
    await mac.as.mutation(api.bridge.setPending, {
      hostId,
      sessionId: "s",
      pending: { id: "p", kind: "permission", title: "x", options: [], at: T0 },
    });
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "s" });
    expect(pick(await getDoc(t, sessionDocId), ["online", "status", "pending", "suspended"])).toEqual({
      online: false,
      status: "idle",
      pending: undefined,
      suspended: undefined,
    });
    expect(await events(t, sessionDocId)).toHaveLength(1);
  });

  test("a suspended session closed is no longer brought back by its host", async () => {
    const { t, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.disconnect, { hostId });
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "s" });
    await mac.as.mutation(api.bridge.heartbeat, { hostId });
    expect(pick(await getDoc(t, sessionDocId), ["online", "suspended"])).toEqual({
      online: false,
      suspended: undefined,
    });
  });

  test("a crok that does not run the session cannot close it", async () => {
    const { t, mac, hostId } = await world();
    const other = await connect(mac.as);
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.closeSession, { hostId: other, sessionId: "s" });
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "unknown" });
    expect((await getDoc(t, sessionDocId))?.online).toBe(true);
  });
});

describe("bridge:setPending", () => {
  test("stores the request, clipped, and clears it", async () => {
    const { t, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    const questions = Array.from({ length: 10 }, (_, i) => ({
      question: `${i}?${"q".repeat(1100)}`,
      multiSelect: i % 2 === 0,
      options: Array.from({ length: 15 }, (_, j) => ({
        label: `${j}${"l".repeat(250)}`,
        description: "d".repeat(1100),
      })),
    }));
    await mac.as.mutation(api.bridge.setPending, {
      hostId,
      sessionId: "s",
      pending: {
        id: "call_1#1",
        kind: "question",
        title: "T".repeat(600),
        detail: "D".repeat(5000),
        options: Array.from({ length: 10 }, (_, i) => ({ optionId: `o${i}`, name: `O${i}`, kind: "allow_once" })),
        questions,
        at: T0,
      },
    });
    const pending = (await getDoc(t, sessionDocId))?.pending;
    expect(pending?.id).toBe("call_1#1");
    expect(pending?.title).toHaveLength(500);
    expect(pending?.detail).toHaveLength(4000);
    expect(pending?.options).toHaveLength(8);
    expect(pending?.questions).toHaveLength(8);
    expect(pending?.questions?.[0].question).toHaveLength(1000);
    expect(pending?.questions?.[0].options).toHaveLength(12);
    expect(pending?.questions?.[0].options[0].label).toHaveLength(200);
    expect(pending?.questions?.[0].options[0].description).toHaveLength(1000);
    expect(pending?.questions?.[1].multiSelect).toBe(false);
    await mac.as.mutation(api.bridge.setPending, { hostId, sessionId: "s" });
    expect((await getDoc(t, sessionDocId))?.pending).toBeUndefined();
  });

  test("the same request again writes nothing", async () => {
    const { mac, hostId } = await world();
    await mirror(mac.as, hostId, "s");
    const set = () =>
      mac.as.mutation(api.bridge.setPending, {
        hostId,
        sessionId: "s",
        pending: {
          id: "call_2#1",
          kind: "question",
          title: "Which database?",
          options: [{ optionId: "skip", name: "Skip", kind: "reject_once" }],
          questions: [
            {
              question: "Which database?",
              multiSelect: false,
              options: [{ label: "Postgres", description: "Relational" }, { label: "SQLite" }],
            },
          ],
          at: T0,
        },
      });
    expect(await writesDuring(set)).toHaveLength(1);
    expect(await writesDuring(set)).toEqual([]);
  });

  test("only the crok running the session sets its request", async () => {
    const { t, mac, hostId } = await world();
    const other = await connect(mac.as);
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.setPending, {
      hostId: other,
      sessionId: "s",
      pending: { id: "x", kind: "permission", title: "x", options: [], at: T0 },
    });
    await mac.as.mutation(api.bridge.setPending, {
      hostId,
      sessionId: "unknown",
      pending: { id: "x", kind: "permission", title: "x", options: [], at: T0 },
    });
    expect((await getDoc(t, sessionDocId))?.pending).toBeUndefined();
  });
});

describe("bridge:pushEvents", () => {
  test("new items get the next seq; a known key is updated in place; assistant messages count as unread", async () => {
    const { t, ada, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    vi.advanceTimersByTime(MINUTE);
    const first = await mac.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      events: [event("u1", "user", "Why?", { origin: "local" }), event("a1", "assistant", "Look")],
      preview: "Look",
      previewKind: "assistant",
    });
    expect(first).toEqual({ eventSeq: 2 });
    const second = await mac.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      events: [event("a1", "assistant", "Looking at it now.", { status: "done" })],
    });
    expect(second).toEqual({ eventSeq: 2 });
    const rows = await events(t, sessionDocId);
    expect(rows.map((e) => [e.seq, e.key, e.kind, e.text, e.status])).toEqual([
      [1, "u1", "user", "Why?", undefined],
      [2, "a1", "assistant", "Looking at it now.", "done"],
    ]);
    expect(rows.every((e) => e.userId === ada.userId)).toBe(true);
    const session = await getDoc(t, sessionDocId);
    expect(
      pick(session, ["eventSeq", "assistantCount", "readAssistantCount", "preview", "previewKind", "lastActivityAt"]),
    ).toEqual({
      eventSeq: 2,
      assistantCount: 1,
      readAssistantCount: 0,
      preview: "Look",
      previewKind: "assistant",
      lastActivityAt: expect.any(Number),
    });
    expect(session!.lastActivityAt).toBeGreaterThanOrEqual(T0 + MINUTE);
  });

  test("long text is capped with a note; titles and sender labels are clipped", async () => {
    const { t, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      events: [event("tool", "tool", "x".repeat(40_000), { title: "T".repeat(600), fromLabel: "L".repeat(100) })],
    });
    const [row] = await events(t, sessionDocId);
    expect(row.text).toHaveLength(32_000 - 40 + "\n\n… [8040 more characters on the computer]".length);
    expect(row.text.endsWith("… [8040 more characters on the computer]")).toBe(true);
    expect(row.title).toHaveLength(500);
    expect(row.fromLabel).toHaveLength(80);
  });

  test("at most 100 items per call", async () => {
    const { mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    const many = Array.from({ length: 101 }, (_, i) => event(`k${i}`, "user", "x"));
    expect(await failure(mac.as.mutation(api.bridge.pushEvents, { hostId, sessionDocId, events: many }))).toEqual({
      code: "INVALID",
      message: "At most 100 events per call.",
    });
  });

  test("replace: a transcript read from disk takes the old one's place without looking new", async () => {
    const { t, ada, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      events: [event("a1", "assistant", "old 1"), event("a2", "assistant", "old 2")],
    });
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "s" });
    await t.run(async (ctx) => ctx.db.patch(sessionDocId, { historyState: "requested" }));
    const before = (await getDoc(t, sessionDocId))!;
    vi.advanceTimersByTime(MINUTE);
    const result = await mac.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      replace: true,
      events: [event("h-u", "user", "q", { at: T0 - 9000 }), event("h-a", "assistant", "a", { at: T0 - 8000 })],
      preview: "a",
      previewKind: "assistant",
    });
    expect(result).toEqual({ eventSeq: 4 });
    expect((await events(t, sessionDocId)).map((e) => [e.seq, e.key])).toEqual([
      [3, "h-u"],
      [4, "h-a"],
    ]);
    expect(
      pick(await getDoc(t, sessionDocId), [
        "assistantCount",
        "readAssistantCount",
        "historyState",
        "lastActivityAt",
        "preview",
      ]),
    ).toEqual({
      assistantCount: 1,
      readAssistantCount: 1,
      historyState: "ready",
      lastActivityAt: before.lastActivityAt,
      preview: "a",
    });
    expect((await ada.as.query(api.sessions.get, { sessionDocId })).unread).toBe(0);
  });

  test("replace drops a long transcript in the background", async () => {
    const { t, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await t.run(async (ctx) => {
      for (let seq = 1; seq <= 2_005; seq++) {
        await ctx.db.insert("events", { sessionDocId, seq, key: `k${seq}`, kind: "user", text: "x", at: T0 });
      }
      await ctx.db.patch(sessionDocId, { eventSeq: 2_005 });
    });
    await mac.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      replace: true,
      events: [event("new", "user", "fresh")],
    });
    expect(await events(t, sessionDocId)).toHaveLength(6);
    await drain(t);
    expect((await events(t, sessionDocId)).map((e) => [e.seq, e.key])).toEqual([[2_006, "new"]]);
  });

  test("onlyExisting updates items already there and adds none", async () => {
    const { t, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await mac.as.mutation(api.bridge.pushEvents, { hostId, sessionDocId, events: [event("u1", "user", "photo")] });
    await mac.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      onlyExisting: true,
      events: [event("u1", "user", "photo, updated"), event("u2", "user", "not here")],
    });
    expect((await events(t, sessionDocId)).map((e) => e.text)).toEqual(["photo, updated"]);
  });

  test("who may write: the crok running it, or any crok of its computer once nobody runs it", async () => {
    const { t, mac, pc, hostId } = await world();
    const other = await connect(mac.as);
    const pcHost = await connect(pc.as);
    const sessionDocId = await mirror(mac.as, hostId, "s");
    const write = (as: typeof mac.as, host: Id<"hosts">) =>
      as.mutation(api.bridge.pushEvents, { hostId: host, sessionDocId, events: [event(`k-${host}`, "user", "x")] });
    expect(await failure(write(mac.as, other))).toEqual({
      code: "NOT_FOUND",
      message: "This host does not run that session.",
    });
    expect((await failure(write(pc.as, pcHost))).code).toBe("NOT_FOUND");
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "s" });
    await write(mac.as, other);
    expect((await failure(write(pc.as, pcHost))).code).toBe("NOT_FOUND");
    expect(await events(t, sessionDocId)).toHaveLength(1);
  });

  test("attachments: uploads are claimed for the session, files only on the computer are kept by name", async () => {
    const { t, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    const shot = await upload(t, "png bytes", "image/png");
    const push = () =>
      mac.as.mutation(api.bridge.pushEvents, {
        hostId,
        sessionDocId,
        events: [
          event("u1", "user", "Look at these", {
            attachments: [
              {
                storageId: shot,
                name: "/Users/ada/Desktop/shot.png",
                mimeType: "image/png",
                size: 9,
                kind: "image",
                width: 640.4,
              },
              { name: "C:\\notes\\todo.txt", mimeType: "TEXT/PLAIN; charset=utf-8", size: -1, kind: "file" },
            ],
          }),
        ],
      });
    await push();
    const [row] = await events(t, sessionDocId);
    expect(row.attachments).toEqual([
      { storageId: shot, name: "shot.png", mimeType: "image/png", size: 9, kind: "image", width: 640 },
      { name: "todo.txt", mimeType: "text/plain", size: 0, kind: "file" },
    ]);
    const files = await t.run(async (ctx) => ctx.db.query("files").collect());
    expect(files.map((f) => [f.storageId, f.sessionDocId])).toEqual([[shot, sessionDocId]]);
    // The computer sends the item again as it has it: nothing changed, nothing is written.
    expect(await writesDuring(push)).toEqual([]);
  });

  test("a session that is gone", async () => {
    const { t, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await t.run(async (ctx) => ctx.db.delete(sessionDocId));
    expect((await failure(mac.as.mutation(api.bridge.pushEvents, { hostId, sessionDocId, events: [] }))).code).toBe(
      "NOT_FOUND",
    );
  });
});
