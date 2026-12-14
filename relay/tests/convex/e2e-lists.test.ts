/**
 * Backend end to end for keeping every device current, after scripts/refresh-e2e.mjs, sessions-live-e2e.mjs,
 * transcript-e2e.mjs and status-e2e.mjs (which drive real crok processes): Refresh across two computers, the catalog
 * handed over when its holder quits, a long transcript walked back in parts while its live end streams, and a crok
 * that stops heartbeating (its sessions go offline, prompts nobody picks up fail, and it all comes back with it).
 */
import { describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { CURRENT_FEATURES, DAY, MINUTE, failure, newTest, signIn, useRelayEnv } from "./helpers";
import { link } from "./e2e-harness";
import type { Device } from "./e2e-harness";

useRelayEnv();

async function crok(computer: Device, instanceId: string) {
  const { hostId } = await computer.as.mutation(api.bridge.connect, {
    instanceId,
    app: "tui",
    appVersion: "e2e",
    pid: 1,
    canAdopt: true,
    features: CURRENT_FEATURES,
  });
  return hostId;
}

function entry(sessionId: string, title: string, projectPath: string) {
  const at = Date.now() - DAY;
  return { sessionId, title, cwd: projectPath, projectPath, createdAt: at, lastActivityAt: at };
}

/** A whole catalog upload by `hostId`; null when none was due. */
async function list(computer: Device, hostId: Id<"hosts">, sessions: ReturnType<typeof entry>[]) {
  const begun = await computer.as.mutation(api.bridge.beginCatalog, { hostId });
  if (!begun) return null;
  await computer.as.mutation(api.bridge.catalogBatch, { hostId, syncId: begun.syncId, sessions });
  await computer.as.mutation(api.bridge.finishCatalog, {
    hostId,
    syncId: begun.syncId,
    sessionIds: sessions.map((s) => s.sessionId),
  });
  return begun.syncId;
}

describe("e2e: Refresh", () => {
  test("every online computer lists again at once; the phone follows until both are done", async () => {
    const t = newTest();
    const person = await signIn(t, "e2e-refresh");
    const a = await link(t, person, "computer", "A");
    const b = await link(t, person, "computer", "B");
    const phone = await link(t, person, "phone", "Phone");
    const hostA = await crok(a, "a-1");
    const hostB = await crok(b, "b-1");
    await list(a, hostA, [entry("a-1", "On A", "/a")]);
    await list(b, hostB, [entry("b-1", "Before", "/b")]);
    const titleOf = async (sessionId: string) =>
      (await phone.as.query(api.sessions.list, {})).find((s) => s.sessionId === sessionId)?.title;

    // Renamed on B's disk: not shown until B lists again, which it would do only in half an hour.
    vi.advanceTimersByTime(MINUTE);
    expect(await list(b, hostB, [entry("b-1", "Renamed", "/b")])).toBeNull();
    expect(await titleOf("b-1")).toBe("Before");
    const { asked, offline, at } = await phone.as.mutation(api.sessions.refresh, {});
    expect([asked, offline]).toEqual([2, 0]);
    expect((await phone.as.query(api.sessions.refreshState, { since: at })).pending.sort()).toEqual(
      [a.deviceId, b.deviceId].sort(),
    );
    expect((await a.as.query(api.bridge.inbox, { hostId: hostA })).catalogWanted).toBe(true);
    expect(await list(b, hostB, [entry("b-1", "Renamed", "/b")])).not.toBeNull();
    expect(await titleOf("b-1")).toBe("Renamed");
    expect((await phone.as.query(api.sessions.refreshState, { since: at })).pending).toEqual([a.deviceId]);
    await list(a, hostA, [entry("a-1", "On A", "/a")]);
    expect((await phone.as.query(api.sessions.refreshState, { since: at })).pending).toEqual([]);

    // Deleted on B's disk: gone after the next Refresh; B's crok still sends what changes afterwards.
    vi.advanceTimersByTime(MINUTE);
    await phone.as.mutation(api.sessions.refresh, {});
    const syncB = await list(b, hostB, []);
    expect(await titleOf("b-1")).toBeUndefined();
    await b.as.mutation(api.bridge.catalogUpdate, {
      hostId: hostB,
      syncId: syncB!,
      sessions: [entry("b-2", "New on B", "/b")],
      removed: [],
    });
    expect(await titleOf("b-2")).toBe("New on B");

    // With B's crok gone, Refresh says B cannot list.
    await b.as.mutation(api.bridge.disconnect, { hostId: hostB });
    expect(await phone.as.mutation(api.sessions.refresh, {})).toMatchObject({ asked: 1, offline: 1 });
  });
});

describe("e2e: the catalog changes hands", () => {
  test("when its holder quits, the computer's other crok lists at once and keeps the list current", async () => {
    const t = newTest();
    const person = await signIn(t, "e2e-live");
    const b = await link(t, person, "computer", "B");
    const phone = await link(t, person, "phone", "Phone");
    const holder = await crok(b, "holder");
    const other = await crok(b, "other");
    const syncId = await list(b, holder, [entry("s-1", "One", "/p")]);
    expect((await b.as.query(api.bridge.inbox, { hostId: other })).catalogWanted).toBe(false);
    expect(await b.as.mutation(api.bridge.beginCatalog, { hostId: other })).toBeNull();

    await b.as.mutation(api.bridge.disconnect, { hostId: holder });
    expect((await b.as.query(api.bridge.inbox, { hostId: other })).catalogWanted).toBe(true);
    const taken = await list(b, other, [entry("s-1", "One", "/p"), entry("s-2", "Two", "/p")]);
    expect(taken).not.toBeNull();
    expect((await b.as.query(api.bridge.inbox, { hostId: other })).catalogWanted).toBe(false);
    expect((await phone.as.query(api.sessions.groups, {}))[0].sessions.map((s) => s.title).sort()).toEqual([
      "One",
      "Two",
    ]);
    // The old holder's updates are refused; the new one's go through.
    expect(
      (
        await failure(
          b.as.mutation(api.bridge.catalogUpdate, { hostId: holder, syncId: syncId!, sessions: [], removed: ["s-1"] }),
        )
      ).code,
    ).toBe("EXPIRED");
    expect(
      await b.as.mutation(api.bridge.catalogUpdate, { hostId: other, syncId: taken!, sessions: [], removed: ["s-1"] }),
    ).toEqual({ added: 0, removed: 1 });
    expect((await phone.as.query(api.sessions.groups, {}))[0].sessions.map((s) => s.title)).toEqual(["Two"]);
    // Coming back, the old holder does not take it again.
    await b.as.mutation(api.bridge.heartbeat, { hostId: holder });
    expect(await b.as.mutation(api.bridge.beginCatalog, { hostId: holder })).toBeNull();
  });
});

describe("e2e: a long transcript", () => {
  test("the phone walks it back in parts and follows the live end while a reply streams", async () => {
    const t = newTest();
    const person = await signIn(t, "e2e-transcript");
    const computer = await link(t, person, "computer", "Mac");
    const phone = await link(t, person, "phone", "Phone");
    const hostId = await crok(computer, "t-1");
    const { sessionDocId } = await computer.as.mutation(api.bridge.upsertSession, {
      hostId,
      sessionId: "long",
      fields: { cwd: "/w", status: "idle" },
    });
    const rounds = 60;
    const items = Array.from({ length: rounds }, (_, r) => [
      { key: `u${r}`, kind: "user" as const, text: `Prompt ${r}`, at: Date.now() },
      { key: `t${r}`, kind: "thought" as const, text: "thinking ".repeat(500), at: Date.now() },
      {
        key: `c${r}`,
        kind: "tool" as const,
        text: `cargo test --round ${r}\n${"output ".repeat(1000)}`,
        status: "completed",
        at: Date.now(),
      },
      { key: `a${r}`, kind: "assistant" as const, text: `Reply ${r}`, at: Date.now() },
    ]).flat();
    for (let i = 0; i < items.length; i += 100) {
      await computer.as.mutation(api.bridge.pushEvents, { hostId, sessionDocId, events: items.slice(i, i + 100) });
    }

    const seen: number[] = [];
    let window = await phone.as.query(api.sessions.transcript, { sessionDocId, limit: 50 });
    const newest = window.events[0].seq;
    seen.push(...window.events.map((e) => e.seq));
    while (window.more) {
      window = await phone.as.query(api.sessions.transcript, {
        sessionDocId,
        throughSeq: seen[seen.length - 1] - 1,
        limit: 50,
      });
      seen.push(...window.events.map((e) => e.seq));
    }
    expect(seen).toEqual(Array.from({ length: items.length }, (_, i) => items.length - i));
    const tool = (await phone.as.query(api.sessions.transcript, { sessionDocId, throughSeq: 3, afterSeq: 2 }))
      .events[0];
    expect([tool.kind, tool.text, tool.title]).toEqual(["tool", "", "cargo test --round 0"]);

    // The live end: a reply streams into one item, and the next turn adds more.
    await computer.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      events: [{ key: "live", kind: "assistant", text: "Wor", at: Date.now() }],
    });
    await computer.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      events: [{ key: "live", kind: "assistant", text: "Working on it", at: Date.now() }],
    });
    const live = await phone.as.query(api.sessions.transcript, { sessionDocId, afterSeq: newest });
    expect(live.events.map((e) => [e.seq, e.text])).toEqual([[newest + 1, "Working on it"]]);
    expect((await phone.as.query(api.sessions.get, { sessionDocId })).unread).toBe(rounds + 1);
    await phone.as.mutation(api.sessions.markRead, { sessionDocId });
    expect((await phone.as.query(api.sessions.list, {}))[0].unread).toBe(0);
  });
});

describe("e2e: a crok that stops answering", () => {
  test("its sessions go offline, a prompt nobody picks up fails, and a crok coming back brings them back", async () => {
    const t = newTest();
    const person = await signIn(t, "e2e-status");
    const computer = await link(t, person, "computer", "Mac");
    const phone = await link(t, person, "phone", "Phone");
    const hostId = await crok(computer, "s-1");
    const { sessionDocId } = await computer.as.mutation(api.bridge.upsertSession, {
      hostId,
      sessionId: "busy",
      fields: { cwd: "/w", status: "running" },
    });
    await computer.as.mutation(api.bridge.setPending, {
      hostId,
      sessionId: "busy",
      pending: {
        id: "p",
        kind: "permission",
        title: "Allow?",
        options: [{ optionId: "y", name: "Yes", kind: "allow_once" }],
        at: Date.now(),
      },
    });
    const { commandId } = await phone.as.mutation(api.commands.sendPrompt, {
      sessionDocId,
      text: "Are you there?",
      clientId: "c-1",
    });

    // The crok froze: no heartbeat for 90 s.
    vi.advanceTimersByTime(91_000);
    expect(await t.mutation(internal.maintenance.sweep, {})).toEqual({ offline: 1, failed: 0 });
    expect(await phone.as.query(api.sessions.get, { sessionDocId })).toMatchObject({
      online: false,
      status: "idle",
      pending: null,
      deviceOnline: false,
    });
    expect(
      (await failure(phone.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "Hello?", clientId: "c-2" })))
        .code,
    ).toBe("OFFLINE");
    vi.advanceTimersByTime(4 * MINUTE);
    expect(await t.mutation(internal.maintenance.sweep, {})).toEqual({ offline: 0, failed: 1 });
    expect((await phone.as.query(api.commands.forSession, { sessionDocId }))[0]).toMatchObject({
      status: "failed",
      error: "The computer did not pick this up. Is crok still running there?",
    });

    // It wakes up: its session is back, as it was running, and Resend reaches it.
    await computer.as.mutation(api.bridge.heartbeat, { hostId });
    expect(await phone.as.query(api.sessions.get, { sessionDocId })).toMatchObject({
      online: true,
      deviceOnline: true,
    });
    await phone.as.mutation(api.commands.retry, { commandId });
    expect((await computer.as.query(api.bridge.inbox, { hostId })).commands.map((c) => c._id)).toEqual([commandId]);
    // An access token is refreshed along the way, as the bridge does every hour.
    vi.advanceTimersByTime(60 * MINUTE);
    await computer.refresh();
    expect(await computer.as.mutation(api.bridge.claimCommand, { hostId, commandId })).toBe(true);
  });
});
