/**
 * convex/bridge.ts, the catalog: every session on a computer's disk, listed by one crok process at a time.
 * `beginCatalog` decides who lists and when (the holder again on its interval, another process when the holder is gone
 * or older, everyone at once after a Refresh), `catalogBatch` and `catalogUpdate` add and update offline copies
 * without touching what a running crok mirrors, and `finishCatalog` drops what the computer no longer has.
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
  useRelayEnv,
} from "./helpers";
import type { Actor, TestConvex } from "./helpers";

useRelayEnv();

async function world() {
  const t = newTest();
  const ada = await signIn(t, "ada");
  const mac = await linkDevice(t, ada, "computer", "Mac");
  const pc = await linkDevice(t, ada, "computer", "PC");
  const hostId = await connect(mac.as);
  return { t, ada, mac, pc, hostId };
}

function entry(
  sessionId: string,
  fields: Partial<{
    title: string;
    cwd: string;
    projectPath: string;
    createdAt: number;
    lastActivityAt: number;
    model: string;
    effort: string;
    gitBranch: string;
    preview: string;
  }> = {},
) {
  return {
    sessionId,
    title: `Session ${sessionId}`,
    cwd: "/w/app",
    projectPath: "/w/app",
    createdAt: T0 - 2 * 60 * MINUTE,
    lastActivityAt: T0 - 60 * MINUTE,
    ...fields,
  };
}

/** A whole upload: begin, one batch, finish. */
async function upload(computer: Actor, hostId: Id<"hosts">, sessions: ReturnType<typeof entry>[]) {
  const begun = await computer.mutation(api.bridge.beginCatalog, { hostId });
  if (!begun) throw new Error("no upload was due");
  await computer.mutation(api.bridge.catalogBatch, { hostId, syncId: begun.syncId, sessions });
  await computer.mutation(api.bridge.finishCatalog, {
    hostId,
    syncId: begun.syncId,
    sessionIds: sessions.map((s) => s.sessionId),
  });
  return begun.syncId;
}

async function sessionsOf(t: TestConvex, deviceId: Id<"devices">) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("sessions")
      .withIndex("by_device", (q) => q.eq("deviceId", deviceId))
      .collect(),
  );
}

async function projectsOf(t: TestConvex, deviceId: Id<"devices">) {
  const rows = await t.run(async (ctx) =>
    ctx.db
      .query("projects")
      .withIndex("by_device_path", (q) => q.eq("deviceId", deviceId))
      .collect(),
  );
  return rows.map((p) => p.path);
}

describe("bridge:beginCatalog", () => {
  test("the first process to ask lists the computer; nobody else while that upload runs, unless it stalls", async () => {
    const { t, mac, hostId } = await world();
    const other = await connect(mac.as);
    const begun = await mac.as.mutation(api.bridge.beginCatalog, { hostId });
    expect(begun?.syncId).toMatch(new RegExp(`^${hostId}-\\d+$`));
    const sync = await t.run(async (ctx) => ctx.db.query("catalogSyncs").unique());
    expect(pick(sync, ["deviceId", "hostId", "syncId", "finishedAt"])).toEqual({
      deviceId: mac.deviceId,
      hostId,
      syncId: begun!.syncId,
      finishedAt: undefined,
    });
    expect(await mac.as.mutation(api.bridge.beginCatalog, { hostId })).toBeNull();
    expect(await mac.as.mutation(api.bridge.beginCatalog, { hostId: other })).toBeNull();
    vi.advanceTimersByTime(2 * MINUTE + 1000);
    const taken = await mac.as.mutation(api.bridge.beginCatalog, { hostId: other });
    expect(taken?.syncId.startsWith(`${other}-`)).toBe(true);
    // The stalled upload is over: its batches are refused.
    expect(
      (await failure(mac.as.mutation(api.bridge.catalogBatch, { hostId, syncId: begun!.syncId, sessions: [] }))).code,
    ).toBe("EXPIRED");
  });

  test("a holder that keeps the catalog current lists again every half hour, and nobody else does meanwhile", async () => {
    const { mac, hostId } = await world();
    const other = await connect(mac.as);
    await upload(mac.as, hostId, []);
    vi.advanceTimersByTime(28 * MINUTE);
    expect(await mac.as.mutation(api.bridge.beginCatalog, { hostId })).toBeNull();
    vi.advanceTimersByTime(60 * MINUTE);
    expect(await mac.as.mutation(api.bridge.beginCatalog, { hostId: other })).toBeNull();
    expect(await mac.as.mutation(api.bridge.beginCatalog, { hostId })).not.toBeNull();
  });

  test("an older holder, which sends nothing between uploads, lists every ten minutes, and so may any other process", async () => {
    const { mac, hostId } = await world();
    const old = await connect(mac.as, { features: ["create", "config"] });
    const current = await connect(mac.as);
    await upload(mac.as, old, []);
    vi.advanceTimersByTime(8 * MINUTE);
    expect(await mac.as.mutation(api.bridge.beginCatalog, { hostId: old })).toBeNull();
    expect(await mac.as.mutation(api.bridge.beginCatalog, { hostId: current })).toBeNull();
    vi.advanceTimersByTime(MINUTE + 1);
    const taken = await mac.as.mutation(api.bridge.beginCatalog, { hostId: current });
    expect(taken?.syncId.startsWith(`${current}-`)).toBe(true);
    void hostId;
  });

  test("when the holder is gone another process lists at once", async () => {
    const { mac, hostId } = await world();
    const other = await connect(mac.as);
    await upload(mac.as, hostId, []);
    expect(await mac.as.mutation(api.bridge.beginCatalog, { hostId: other })).toBeNull();
    await mac.as.mutation(api.bridge.disconnect, { hostId });
    expect(await mac.as.mutation(api.bridge.beginCatalog, { hostId: other })).not.toBeNull();
  });

  test("after a Refresh the next process to ask lists at once, once the upload under way is done", async () => {
    const { ada, mac, hostId } = await world();
    const other = await connect(mac.as);
    const pending = async (since: number) => (await ada.as.query(api.sessions.refreshState, { since })).pending;
    await upload(mac.as, hostId, []);
    vi.advanceTimersByTime(1000);
    const first = await ada.as.mutation(api.sessions.refresh, {});
    expect(first).toEqual({ asked: 1, offline: 1, at: expect.any(Number) });
    expect(await pending(first.at)).toEqual([mac.deviceId]);
    const taken = await mac.as.mutation(api.bridge.beginCatalog, { hostId: other });
    expect(taken?.syncId.startsWith(`${other}-`)).toBe(true);
    await mac.as.mutation(api.bridge.finishCatalog, { hostId: other, syncId: taken!.syncId, sessionIds: [] });
    expect(await pending(first.at)).toEqual([]);
    // The new holder keeps the catalog current: no other process lists it again until the next Refresh.
    expect(await mac.as.mutation(api.bridge.beginCatalog, { hostId })).toBeNull();

    vi.advanceTimersByTime(1000);
    const second = await ada.as.mutation(api.sessions.refresh, {});
    const again = await mac.as.mutation(api.bridge.beginCatalog, { hostId });
    expect(again).not.toBeNull();
    // A Refresh during that upload waits for it, then the next process to ask lists once more.
    vi.advanceTimersByTime(1000);
    const third = await ada.as.mutation(api.sessions.refresh, {});
    expect(await mac.as.mutation(api.bridge.beginCatalog, { hostId: other })).toBeNull();
    await mac.as.mutation(api.bridge.finishCatalog, { hostId, syncId: again!.syncId, sessionIds: [] });
    expect(await pending(third.at)).toEqual([mac.deviceId]);
    const last = await mac.as.mutation(api.bridge.beginCatalog, { hostId: other });
    await mac.as.mutation(api.bridge.finishCatalog, { hostId: other, syncId: last!.syncId, sessionIds: [] });
    expect(await pending(second.at)).toEqual([]);
    expect(await pending(third.at)).toEqual([]);
  });

  test("only for a crok of the caller's own computer", async () => {
    const { t, mac, pc, hostId } = await world();
    expect((await failure(pc.as.mutation(api.bridge.beginCatalog, { hostId }))).code).toBe("NOT_FOUND");
    void t;
    void mac;
  });
});

describe("bridge:catalogBatch", () => {
  test("adds sessions from disk as offline copies whose transcript is not here yet", async () => {
    const { t, mac, hostId } = await world();
    const begun = await mac.as.mutation(api.bridge.beginCatalog, { hostId });
    const result = await mac.as.mutation(api.bridge.catalogBatch, {
      hostId,
      syncId: begun!.syncId,
      sessions: [
        entry("disk-1", {
          title: `  ${"T".repeat(250)}  `,
          preview: " Fixed\n the   bug " + "x".repeat(300),
          model: "grok-4",
          gitBranch: "main",
        }),
        entry("disk-2", { title: "   ", projectPath: "/w/other", cwd: "/w/other/sub" }),
      ],
    });
    expect(result).toEqual({ added: 2 });
    const [one, two] = await sessionsOf(t, mac.deviceId);
    expect(
      pick(one, [
        "sessionId",
        "hostId",
        "online",
        "status",
        "model",
        "gitBranch",
        "historyState",
        "eventSeq",
        "previewKind",
        "createdAt",
        "lastActivityAt",
        "app",
      ]),
    ).toEqual({
      sessionId: "disk-1",
      hostId,
      online: false,
      status: "idle",
      model: "grok-4",
      gitBranch: "main",
      historyState: "none",
      eventSeq: 0,
      previewKind: "assistant",
      createdAt: T0 - 120 * MINUTE,
      lastActivityAt: T0 - 60 * MINUTE,
      app: "tui",
    });
    expect(one.title).toBe("T".repeat(200));
    expect(one.preview).toBe(`Fixed the bug ${"x".repeat(266)}`);
    expect(pick(two, ["title", "projectPath", "cwd", "preview", "previewKind"])).toEqual({
      title: "New session",
      projectPath: "/w/other",
      cwd: "/w/other/sub",
      preview: undefined,
      previewKind: undefined,
    });
    expect((await projectsOf(t, mac.deviceId)).sort()).toEqual(["/w/app", "/w/other"]);
  });

  test("updates an offline copy where the computer knows better", async () => {
    const { t, mac, hostId } = await world();
    await upload(mac.as, hostId, [entry("a"), entry("b"), entry("c")]);
    const [a, b, c] = (await sessionsOf(t, mac.deviceId)).map((s) => s._id);
    await t.run(async (ctx) => {
      // b's transcript was read here; c's was mirrored by a crok before relay history states existed.
      await ctx.db.patch(b, { historyState: "ready", eventSeq: 3, preview: "From the transcript" });
      await ctx.db.patch(c, { historyState: undefined, eventSeq: 2 });
    });
    vi.advanceTimersByTime(60 * MINUTE);
    const later = T0 + 30 * MINUTE;
    await upload(mac.as, hostId, [
      entry("a", {
        title: "Renamed",
        cwd: "/w/app/pkg",
        model: "grok-4",
        gitBranch: "dev",
        projectPath: "/w/app2",
        preview: "New preview",
        lastActivityAt: T0 - 60 * MINUTE + 30_000,
      }),
      entry("b", { lastActivityAt: later, preview: "Disk preview" }),
      entry("c", { lastActivityAt: later }),
    ]);
    expect(
      pick(await getDoc(t, a), [
        "title",
        "cwd",
        "model",
        "gitBranch",
        "projectPath",
        "preview",
        "lastActivityAt",
        "historyState",
      ]),
    ).toEqual({
      title: "Renamed",
      cwd: "/w/app/pkg",
      model: "grok-4",
      gitBranch: "dev",
      projectPath: "/w/app2",
      preview: "New preview",
      // Within the minute of slack between the clocks.
      lastActivityAt: T0 - 60 * MINUTE,
      historyState: "none",
    });
    // It ran somewhere the relay did not see: read its transcript again when opened; its own preview stays.
    expect(pick(await getDoc(t, b), ["lastActivityAt", "historyState", "preview"])).toEqual({
      lastActivityAt: later,
      historyState: "none",
      preview: "From the transcript",
    });
    expect(pick(await getDoc(t, c), ["lastActivityAt", "historyState"])).toEqual({
      lastActivityAt: later,
      historyState: "none",
    });
    expect((await projectsOf(t, mac.deviceId)).sort()).toEqual(["/w/app", "/w/app2"]);
  });

  test("a session a crok runs keeps what the crok says; only its project follows the computer", async () => {
    const { t, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "live", { title: "Live title", cwd: "/w/app" });
    await upload(mac.as, hostId, [
      entry("live", { title: "Disk title", cwd: "/elsewhere", projectPath: "/w", lastActivityAt: T0 + 60 * MINUTE }),
    ]);
    expect(pick(await getDoc(t, sessionDocId), ["title", "cwd", "projectPath", "online", "lastActivityAt"])).toEqual({
      title: "Live title",
      cwd: "/w/app",
      projectPath: "/w",
      online: true,
      lastActivityAt: expect.any(Number),
    });
    expect((await getDoc(t, sessionDocId))!.lastActivityAt).toBeLessThan(T0 + MINUTE);
  });

  test("leaves the person's session of another computer with the same id alone", async () => {
    const { t, mac, pc, hostId } = await world();
    const pcHost = await connect(pc.as);
    const theirs = await mirror(pc.as, pcHost, "same-id", { title: "PC's" });
    await pc.as.mutation(api.bridge.closeSession, { hostId: pcHost, sessionId: "same-id" });
    const begun = await mac.as.mutation(api.bridge.beginCatalog, { hostId });
    expect(
      await mac.as.mutation(api.bridge.catalogBatch, {
        hostId,
        syncId: begun!.syncId,
        sessions: [entry("same-id", { title: "Mac's" })],
      }),
    ).toEqual({
      added: 0,
    });
    expect(pick(await getDoc(t, theirs), ["title", "deviceId"])).toEqual({ title: "PC's", deviceId: pc.deviceId });
  });

  test("only within the current upload, at most 100 at a time", async () => {
    const { mac, hostId } = await world();
    const syncId = await upload(mac.as, hostId, []);
    expect(await failure(mac.as.mutation(api.bridge.catalogBatch, { hostId, syncId, sessions: [] }))).toEqual({
      code: "EXPIRED",
      message: "This catalog upload was replaced by another.",
    });
    expect(
      (await failure(mac.as.mutation(api.bridge.catalogBatch, { hostId, syncId: "made-up", sessions: [] }))).code,
    ).toBe("EXPIRED");
    vi.advanceTimersByTime(60 * MINUTE);
    const begun = await mac.as.mutation(api.bridge.beginCatalog, { hostId });
    const many = Array.from({ length: 101 }, (_, i) => entry(`s${i}`));
    expect(
      (await failure(mac.as.mutation(api.bridge.catalogBatch, { hostId, syncId: begun!.syncId, sessions: many }))).code,
    ).toBe("INVALID");
  });
});

describe("bridge:finishCatalog", () => {
  test("drops offline copies the computer no longer lists, with their transcripts and emptied projects", async () => {
    const { t, ada, mac, hostId } = await world();
    await upload(mac.as, hostId, [entry("keep"), entry("gone", { projectPath: "/w/old", cwd: "/w/old" })]);
    const gone = (await sessionsOf(t, mac.deviceId)).find((s) => s.sessionId === "gone")!;
    await mac.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId: gone._id,
      events: [event("e1", "assistant", "old")],
    });
    const live = await mirror(mac.as, hostId, "live");
    const { sessionDocId: starting } = await ada.as.mutation(api.sessions.create, {
      deviceId: mac.deviceId,
      path: "/w/new",
      clientId: "n1",
    });
    await t.run(async (ctx) => ctx.db.patch(starting, { online: false }));
    vi.advanceTimersByTime(60 * MINUTE);
    const begun = await mac.as.mutation(api.bridge.beginCatalog, { hostId });
    expect(
      await mac.as.mutation(api.bridge.finishCatalog, { hostId, syncId: begun!.syncId, sessionIds: ["keep"] }),
    ).toEqual({ removed: 1 });
    await drain(t);
    const left = await sessionsOf(t, mac.deviceId);
    expect(left.map((s) => s.sessionId).sort()).toEqual(["keep", "live", "pending:n1"]);
    expect(await getDoc(t, live)).not.toBeNull();
    expect(await t.run(async (ctx) => ctx.db.query("events").collect())).toEqual([]);
    expect((await projectsOf(t, mac.deviceId)).sort()).toEqual(["/w/app", "/w/new", "/work/app"]);
    const sync = await t.run(async (ctx) => ctx.db.query("catalogSyncs").unique());
    expect(sync?.finishedAt).toBeGreaterThanOrEqual(sync!.startedAt);
    expect(
      (await failure(mac.as.mutation(api.bridge.finishCatalog, { hostId, syncId: begun!.syncId, sessionIds: [] })))
        .code,
    ).toBe("EXPIRED");
  });

  test("another computer's sessions are not this computer's to drop", async () => {
    const { t, mac, pc, hostId } = await world();
    const pcHost = await connect(pc.as);
    const theirs = await mirror(pc.as, pcHost, "pc-session");
    await pc.as.mutation(api.bridge.closeSession, { hostId: pcHost, sessionId: "pc-session" });
    await upload(mac.as, hostId, []);
    expect(await getDoc(t, theirs)).not.toBeNull();
  });
});

describe("bridge:catalogUpdate", () => {
  test("the holder sends what changed: new and changed sessions, and those deleted there", async () => {
    const { t, mac, hostId } = await world();
    const syncId = await upload(mac.as, hostId, [
      entry("a"),
      entry("b", { projectPath: "/w/b", cwd: "/w/b" }),
      entry("c"),
    ]);
    const live = await mirror(mac.as, hostId, "live", { cwd: "/w/app" });
    const result = await mac.as.mutation(api.bridge.catalogUpdate, {
      hostId,
      syncId,
      sessions: [entry("a", { title: "Renamed" }), entry("d")],
      removed: ["b", "live", "unknown"],
    });
    expect(result).toEqual({ added: 1, removed: 1 });
    await drain(t);
    const rows = await sessionsOf(t, mac.deviceId);
    expect(rows.map((s) => s.sessionId).sort()).toEqual(["a", "c", "d", "live"]);
    expect(rows.find((s) => s.sessionId === "a")?.title).toBe("Renamed");
    expect(await getDoc(t, live)).not.toBeNull();
    expect((await projectsOf(t, mac.deviceId)).sort()).toEqual(["/w/app"]);
  });

  test("a project keeps a session listed elsewhere in it", async () => {
    const { t, mac, hostId } = await world();
    const syncId = await upload(mac.as, hostId, [entry("a"), entry("b")]);
    await mac.as.mutation(api.bridge.catalogUpdate, { hostId, syncId, sessions: [], removed: ["a"] });
    expect(await projectsOf(t, mac.deviceId)).toEqual(["/w/app"]);
  });

  test("only from the holder, after its upload finished, within limits", async () => {
    const { mac, hostId } = await world();
    const other = await connect(mac.as);
    const begun = await mac.as.mutation(api.bridge.beginCatalog, { hostId });
    const update = (
      host: Id<"hosts">,
      syncId: string,
      extra: Partial<{ sessions: ReturnType<typeof entry>[]; removed: string[] }> = {},
    ) => mac.as.mutation(api.bridge.catalogUpdate, { hostId: host, syncId, sessions: [], removed: [], ...extra });
    expect(await failure(update(hostId, begun!.syncId))).toEqual({
      code: "EXPIRED",
      message: "Another crok on this computer lists its sessions now.",
    });
    await mac.as.mutation(api.bridge.finishCatalog, { hostId, syncId: begun!.syncId, sessionIds: [] });
    expect(await update(hostId, begun!.syncId)).toEqual({ added: 0, removed: 0 });
    expect((await failure(update(other, begun!.syncId))).code).toBe("EXPIRED");
    expect(
      (
        await failure(
          update(hostId, begun!.syncId, { sessions: Array.from({ length: 101 }, (_, i) => entry(`s${i}`)) }),
        )
      ).code,
    ).toBe("INVALID");
    expect(
      (await failure(update(hostId, begun!.syncId, { removed: Array.from({ length: 501 }, (_, i) => `s${i}`) }))).code,
    ).toBe("INVALID");
  });
});
