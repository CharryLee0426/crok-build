/**
 * convex/maintenance.ts, the relay's housekeeping: the minute sweep (crok processes that stopped heartbeating go
 * offline, commands nobody picked up fail with a reason, old sign-in attempts and finished views go), the daily prune
 * of transcripts idle for 30 days (per person, a bounded number a day, never a pinned or running session's), and
 * the batched deletion of a transcript and what hangs off a deleted session.
 */
import { describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  DAY,
  MINUTE,
  T0,
  connect,
  drain,
  event,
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
  const mac = await linkDevice(t, ada, "computer", "Mac");
  const hostId = await connect(mac.as);
  return { t, ada, mac, hostId };
}

const sweep = (t: TestConvex) => t.mutation(internal.maintenance.sweep, {});

describe("maintenance:sweep", () => {
  test("a crok that stopped heartbeating for 90 s goes offline, with its sessions", async () => {
    const { t, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    const lively = await connect(mac.as);
    vi.advanceTimersByTime(60_000);
    await mac.as.mutation(api.bridge.heartbeat, { hostId: lively });
    vi.advanceTimersByTime(31_000);
    expect(await sweep(t)).toEqual({ offline: 1, failed: 0 });
    expect((await getDoc(t, hostId))?.online).toBe(false);
    expect((await getDoc(t, lively))?.online).toBe(true);
    expect((await getDoc(t, sessionDocId))?.online).toBe(false);
    expect((await getDoc(t, mac.deviceId))?.online).toBe(true);
    vi.advanceTimersByTime(90_000);
    expect(await sweep(t)).toEqual({ offline: 1, failed: 0 });
    expect((await getDoc(t, mac.deviceId))?.online).toBe(false);
    // Heartbeating again brings it and its sessions back.
    await mac.as.mutation(api.bridge.heartbeat, { hostId });
    expect(pick(await getDoc(t, sessionDocId), ["online"])).toEqual({ online: true });
    expect((await getDoc(t, mac.deviceId))?.online).toBe(true);
  });

  test("commands nobody picked up in 5 minutes fail; history and create requests settle with them", async () => {
    const { t, ada, mac, hostId } = await world();
    const running = await mirror(mac.as, hostId, "running");
    const prompt = await ada.as.mutation(api.commands.sendPrompt, { sessionDocId: running, text: "go", clientId: "p" });
    const picked = await ada.as.mutation(api.commands.sendPrompt, {
      sessionDocId: running,
      text: "picked",
      clientId: "q",
    });
    await mac.as.mutation(api.bridge.claimCommand, { hostId, commandId: picked.commandId });
    const disk = await mirror(mac.as, hostId, "disk");
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "disk" });
    await t.run(async (ctx) => ctx.db.patch(disk, { historyState: "none" }));
    await ada.as.mutation(api.sessions.watch, { sessionDocId: disk });
    const created = await ada.as.mutation(api.sessions.create, {
      deviceId: mac.deviceId,
      path: "/w/new",
      text: "Start",
      clientId: "n",
    });
    vi.advanceTimersByTime(4 * MINUTE);
    await mac.as.mutation(api.bridge.heartbeat, { hostId });
    expect(await sweep(t)).toEqual({ offline: 0, failed: 0 });
    vi.advanceTimersByTime(MINUTE + 1000);
    await mac.as.mutation(api.bridge.heartbeat, { hostId });
    expect(await sweep(t)).toEqual({ offline: 0, failed: 3 });
    const reason = "The computer did not pick this up. Is crok still running there?";
    expect(pick(await getDoc(t, prompt.commandId), ["status", "error"])).toEqual({ status: "failed", error: reason });
    expect((await getDoc(t, picked.commandId))?.status).toBe("delivered");
    expect((await getDoc(t, disk))?.historyState).toBe("none");
    expect(pick(await getDoc(t, created.sessionDocId), ["status", "preview", "previewKind"])).toEqual({
      status: "error",
      preview: reason,
      previewKind: "error",
    });
  });

  test("sign-in attempts an hour past their expiry, and finished views, are deleted", async () => {
    const { t, ada, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    await t.mutation(api.deviceAuth.start, { kind: "phone", name: "Old phone", platform: "iOS", client: "app" });
    await ada.as.mutation(api.sessions.watch, { sessionDocId });
    vi.advanceTimersByTime(60 * MINUTE);
    await t.mutation(api.deviceAuth.start, { kind: "phone", name: "New phone", platform: "iOS", client: "app" });
    await mac.as.mutation(api.bridge.heartbeat, { hostId });
    vi.advanceTimersByTime(11 * MINUTE);
    await mac.as.mutation(api.bridge.heartbeat, { hostId });
    await sweep(t);
    // Approved or not: the Mac's own attempt expired with the old phone's.
    const logins = await t.run(async (ctx) => ctx.db.query("deviceLogins").collect());
    expect(logins.map((l) => l.name)).toEqual(["New phone"]);
    expect(await t.run(async (ctx) => ctx.db.query("sessionViews").collect())).toEqual([]);
  });
});

/** A session idle since `lastActivityAt` with a transcript of `events` items and an upload. */
async function idleSession(
  t: TestConvex,
  userId: Id<"users">,
  deviceId: Id<"devices">,
  hostId: Id<"hosts">,
  sessionId: string,
  fields: Record<string, unknown> = {},
  events = 2,
) {
  return await t.run(async (ctx) => {
    const sessionDocId = await ctx.db.insert("sessions", {
      userId,
      deviceId,
      hostId,
      sessionId,
      app: "tui",
      title: sessionId,
      cwd: "/w",
      projectPath: "/w",
      status: "idle",
      online: false,
      createdAt: T0 - 60 * DAY,
      lastActivityAt: T0 - 40 * DAY,
      eventSeq: events,
      assistantCount: events,
      readAssistantCount: 0,
      ...fields,
    });
    for (let seq = 1; seq <= events; seq++) {
      await ctx.db.insert("events", {
        sessionDocId,
        userId,
        seq,
        key: `k${seq}`,
        kind: "assistant",
        text: "old",
        at: T0 - 40 * DAY,
      });
    }
    return sessionDocId;
  });
}

describe("maintenance:pruneOldSessions", () => {
  test("drops the transcripts and uploads of sessions idle for 30 days; the sessions stay listed", async () => {
    const { t, ada, mac, hostId } = await world();
    const old = await idleSession(t, ada.userId, mac.deviceId, hostId, "old");
    const pinned = await idleSession(t, ada.userId, mac.deviceId, hostId, "pinned", { pinned: true });
    const online = await idleSession(t, ada.userId, mac.deviceId, hostId, "online", { online: true });
    const fresh = await idleSession(t, ada.userId, mac.deviceId, hostId, "fresh", { lastActivityAt: T0 - 29 * DAY });
    const listedOnly = await idleSession(t, ada.userId, mac.deviceId, hostId, "listed", { historyState: "none" });
    const photo = await upload(t, "png", "image/png");
    await t.run(async (ctx) =>
      ctx.db.insert("files", {
        userId: ada.userId,
        storageId: photo,
        sessionDocId: old,
        sha256: "x",
        size: 3,
        createdAt: T0 - 40 * DAY,
      }),
    );
    await t.mutation(internal.maintenance.pruneOldSessions, {});
    await drain(t);
    expect(pick(await getDoc(t, old), ["historyState", "assistantCount", "readAssistantCount", "eventSeq"])).toEqual({
      historyState: "none",
      assistantCount: 0,
      readAssistantCount: 0,
      eventSeq: 2,
    });
    const left = await t.run(async (ctx) => ctx.db.query("events").collect());
    const bySession = (id: Id<"sessions">) => left.filter((e) => e.sessionDocId === id).length;
    expect([old, pinned, online, fresh, listedOnly].map(bySession)).toEqual([0, 2, 2, 2, 2]);
    expect(await t.run(async (ctx) => ctx.db.query("files").collect())).toEqual([]);
    expect(await t.run(async (ctx) => ctx.db.system.query("_storage").collect())).toEqual([]);
    // Opening it again reads the transcript from the computer.
    await ada.as.mutation(api.sessions.watch, { sessionDocId: old });
    expect((await getDoc(t, old))?.historyState).toBe("requested");
  });

  test("at most 50 transcripts per person a day; every person gets their own run", async () => {
    const { t, ada, mac, hostId } = await world();
    const bob = await signIn(t, "bob");
    const bobMac = await linkDevice(t, bob, "computer", "Bob's Mac");
    const bobHost = await connect(bobMac.as);
    for (let i = 0; i < 52; i++)
      await idleSession(t, ada.userId, mac.deviceId, hostId, `ada-${i}`, { lastActivityAt: T0 - 40 * DAY - i }, 1);
    const bobs = await idleSession(t, bob.userId, bobMac.deviceId, bobHost, "bob-1", {}, 1);
    await t.mutation(internal.maintenance.pruneOldSessions, {});
    await drain(t);
    const remaining = async () => (await t.run(async (ctx) => ctx.db.query("events").collect())).length;
    expect(await remaining()).toBe(2);
    expect((await getDoc(t, bobs))?.historyState).toBe("none");
    await t.mutation(internal.maintenance.pruneOldSessions, {});
    await drain(t);
    expect(await remaining()).toBe(0);
  });

  test("pages through idle sessions that keep nothing to drop", async () => {
    const { t, ada, mac, hostId } = await world();
    await t.run(async (ctx) => {
      for (let i = 0; i < 501; i++) {
        await ctx.db.insert("sessions", {
          userId: ada.userId,
          deviceId: mac.deviceId,
          hostId,
          sessionId: `listed-${i}`,
          app: "tui",
          title: "listed",
          cwd: "/w",
          status: "idle",
          online: false,
          createdAt: T0 - 60 * DAY,
          lastActivityAt: T0 - 50 * DAY + i,
          eventSeq: 0,
          assistantCount: 0,
          readAssistantCount: 0,
        });
      }
    });
    const last = await idleSession(
      t,
      ada.userId,
      mac.deviceId,
      hostId,
      "with-transcript",
      { lastActivityAt: T0 - 31 * DAY },
      1,
    );
    await t.mutation(internal.maintenance.pruneOldSessions, {});
    await drain(t);
    expect((await getDoc(t, last))?.historyState).toBe("none");
  });
});

describe("maintenance:deleteSessionEvents", () => {
  test("deletes up to a seq, a thousand at a time", async () => {
    const { t, ada, mac, hostId } = await world();
    const sessionDocId = await idleSession(t, ada.userId, mac.deviceId, hostId, "long", {}, 1100);
    await t.mutation(internal.maintenance.deleteSessionEvents, { sessionDocId, throughSeq: 1050 });
    expect((await t.run(async (ctx) => ctx.db.query("events").collect())).length).toBe(100);
    await drain(t);
    const left = await t.run(async (ctx) => ctx.db.query("events").collect());
    expect([left.length, left[0].seq]).toEqual([50, 1051]);
  });

  test("for a deleted session, its commands, command lists and uploads go too", async () => {
    const { t, ada, mac, hostId } = await world();
    const sessionDocId = await mirror(mac.as, hostId, "s");
    const keep = await mirror(mac.as, hostId, "keep");
    const photo = await upload(t, "png", "image/png");
    await ada.as.mutation(api.commands.sendPrompt, {
      sessionDocId,
      text: "x",
      clientId: "c",
      attachments: [{ storageId: photo, name: "p.png" }],
    });
    await ada.as.mutation(api.commands.sendPrompt, { sessionDocId: keep, text: "y", clientId: "d" });
    await mac.as.mutation(api.bridge.pushEvents, { hostId, sessionDocId, events: [event("a", "assistant", "hi")] });
    await mac.as.mutation(api.bridge.setCommands, {
      hostId,
      sessionId: "s",
      commands: [{ name: "c", description: "" }],
    });
    await t.run(async (ctx) => ctx.db.delete(sessionDocId));
    await t.mutation(internal.maintenance.deleteSessionEvents, { sessionDocId, throughSeq: Number.MAX_SAFE_INTEGER });
    await drain(t);
    const commands = await t.run(async (ctx) => ctx.db.query("commands").collect());
    expect(commands.map((c) => c.sessionDocId)).toEqual([keep]);
    const lists = await t.run(async (ctx) => ctx.db.query("commandLists").collect());
    expect(lists.map((l) => l.sessionDocId ?? null)).toEqual([null]);
    expect(await t.run(async (ctx) => ctx.db.query("files").collect())).toEqual([]);
    expect(await t.run(async (ctx) => ctx.db.system.query("_storage").collect())).toEqual([]);
  });
});
