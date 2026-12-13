/**
 * convex/bridge.ts, the crok processes themselves: `connect`, `heartbeat`, `disconnect` (and markHostOffline, which
 * the cron shares), and what each does to the computer's online state and the sessions a process runs.
 */
import { describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { MINUTE, connect, failure, getDoc, linkDevice, mirror, newTest, pick, signIn, useRelayEnv } from "./helpers";

useRelayEnv();

async function world() {
  const t = newTest();
  const ada = await signIn(t, "ada");
  const bob = await signIn(t, "bob");
  const mac = await linkDevice(t, ada, "computer", "Mac");
  const phone = await linkDevice(t, ada, "phone", "Phone");
  const bobMac = await linkDevice(t, bob, "computer", "Bob's Mac");
  return { t, ada, bob, mac, phone, bobMac };
}

describe("bridge:connect", () => {
  test("registers a crok process and brings its computer online", async () => {
    const { t, mac } = await world();
    const before = Date.now();
    const result = await mac.as.mutation(api.bridge.connect, {
      instanceId: "i-1",
      app: "desktop",
      appVersion: `crok ${"9".repeat(100)}`,
      pid: 123,
      canAdopt: true,
      features: ["create", "catalog"],
    });
    expect(result).toEqual({
      hostId: result.hostId,
      deviceId: mac.deviceId,
      serverTime: expect.any(Number),
      features: ["attachments"],
    });
    expect(result.serverTime).toBeGreaterThanOrEqual(before);
    const host = await getDoc(t, result.hostId);
    expect(host).toMatchObject({
      deviceId: mac.deviceId,
      instanceId: "i-1",
      app: "desktop",
      pid: 123,
      canAdopt: true,
      features: ["create", "catalog"],
      online: true,
    });
    expect(host?.appVersion).toHaveLength(80);
    expect((await getDoc(t, mac.deviceId))?.online).toBe(true);
  });

  test("only a linked computer hosts sessions", async () => {
    const { ada, phone } = await world();
    for (const caller of [ada.as, phone.as]) {
      expect(
        await failure(caller.mutation(api.bridge.connect, { instanceId: "x", app: "tui", appVersion: "v" })),
      ).toEqual({
        code: "FORBIDDEN",
        message: "Only a linked computer can host sessions.",
      });
    }
  });

  test("the same process connecting again is the same host, updated, with its suspended sessions back", async () => {
    const { t, mac } = await world();
    const hostId = await connect(mac.as, { instanceId: "same", canAdopt: false, features: [] });
    const live = await mirror(mac.as, hostId, "live");
    const closed = await mirror(mac.as, hostId, "closed");
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "closed" });
    await mac.as.mutation(api.bridge.disconnect, { hostId });
    expect(await getDoc(t, live)).toMatchObject({ online: false, suspended: true });
    const again = await connect(mac.as, { instanceId: "same", canAdopt: true, features: ["git"] });
    expect(again).toBe(hostId);
    expect(await getDoc(t, hostId)).toMatchObject({ online: true, canAdopt: true, features: ["git"] });
    expect(pick(await getDoc(t, live), ["online", "suspended"])).toEqual({ online: true, suspended: undefined });
    expect((await getDoc(t, closed))?.online).toBe(false);
    expect(await t.run(async (ctx) => (await ctx.db.query("hosts").collect()).length)).toBe(1);
  });

  test("a restarted process (new instance id) is a new host", async () => {
    const { mac } = await world();
    expect(await connect(mac.as, { instanceId: "a" })).not.toBe(await connect(mac.as, { instanceId: "b" }));
  });

  test("the computer's last-seen time moves at most every five minutes", async () => {
    const { t, mac } = await world();
    const linked = (await getDoc(t, mac.deviceId))!.lastSeenAt;
    await connect(mac.as);
    expect((await getDoc(t, mac.deviceId))!.lastSeenAt).toBe(linked);
    vi.advanceTimersByTime(6 * MINUTE);
    await connect(mac.as);
    expect((await getDoc(t, mac.deviceId))!.lastSeenAt).toBeGreaterThan(linked);
  });
});

describe("bridge:heartbeat", () => {
  test("touches the host and answers the server time", async () => {
    const { t, mac } = await world();
    const hostId = await connect(mac.as);
    vi.advanceTimersByTime(30_000);
    const { serverTime } = await mac.as.mutation(api.bridge.heartbeat, { hostId });
    expect((await getDoc(t, hostId))?.lastSeenAt).toBe(serverTime);
  });

  test("a host marked offline comes back with its sessions", async () => {
    const { t, mac } = await world();
    const hostId = await connect(mac.as);
    const session = await mirror(mac.as, hostId, "s", { status: "running" });
    await mac.as.mutation(api.bridge.disconnect, { hostId });
    expect(await getDoc(t, session)).toMatchObject({ online: false, status: "idle", suspended: true });
    expect((await getDoc(t, mac.deviceId))?.online).toBe(false);
    await mac.as.mutation(api.bridge.heartbeat, { hostId });
    expect((await getDoc(t, hostId))?.online).toBe(true);
    expect(pick(await getDoc(t, session), ["online", "suspended"])).toEqual({ online: true, suspended: undefined });
    expect((await getDoc(t, mac.deviceId))?.online).toBe(true);
  });

  test("only for the computer's own hosts", async () => {
    const { mac, bobMac, phone } = await world();
    const bobHost = await connect(bobMac.as);
    expect((await failure(mac.as.mutation(api.bridge.heartbeat, { hostId: bobHost }))).code).toBe("NOT_FOUND");
    expect((await failure(phone.as.mutation(api.bridge.heartbeat, { hostId: bobHost }))).code).toBe("FORBIDDEN");
  });
});

describe("bridge:disconnect", () => {
  test("sessions go offline (suspended, without their pending request); the computer stays online while another crok runs", async () => {
    const { t, mac } = await world();
    const first = await connect(mac.as);
    const second = await connect(mac.as);
    const session = await mirror(mac.as, first, "s", { status: "waiting" });
    await mac.as.mutation(api.bridge.setPending, {
      hostId: first,
      sessionId: "s",
      pending: { id: "p1", kind: "permission", title: "Run ls", options: [], at: Date.now() },
    });
    const other = await mirror(mac.as, second, "other");
    expect(await mac.as.mutation(api.bridge.disconnect, { hostId: first })).toBeNull();
    expect(await getDoc(t, first)).toMatchObject({ online: false });
    expect(pick(await getDoc(t, session), ["online", "status", "suspended", "pending"])).toEqual({
      online: false,
      status: "idle",
      suspended: true,
      pending: undefined,
    });
    expect((await getDoc(t, other))?.online).toBe(true);
    expect((await getDoc(t, mac.deviceId))?.online).toBe(true);
    await mac.as.mutation(api.bridge.disconnect, { hostId: second });
    expect((await getDoc(t, mac.deviceId))?.online).toBe(false);
  });

  test("a session another host took over stays with that host", async () => {
    const { t, mac } = await world();
    const first = await connect(mac.as);
    const second = await connect(mac.as);
    const session = await mirror(mac.as, first, "s");
    await mirror(mac.as, second, "s");
    await mac.as.mutation(api.bridge.disconnect, { hostId: first });
    expect(await getDoc(t, session)).toMatchObject({ hostId: second, online: true });
  });

  test("releases the computer's catalog when its holder goes", async () => {
    const { t, mac } = await world();
    const hostId = await connect(mac.as);
    const begun = await mac.as.mutation(api.bridge.beginCatalog, { hostId });
    await mac.as.mutation(api.bridge.finishCatalog, { hostId, syncId: begun!.syncId, sessionIds: [] });
    await mac.as.mutation(api.bridge.disconnect, { hostId });
    const sync = await t.run(async (ctx) => ctx.db.query("catalogSyncs").unique());
    expect(sync?.released).toBe(true);
    await mac.as.mutation(api.bridge.heartbeat, { hostId });
    expect((await t.run(async (ctx) => ctx.db.query("catalogSyncs").unique()))?.released).toBeUndefined();
  });

  test("another person's host is NOT_FOUND", async () => {
    const { mac, bobMac } = await world();
    const bobHost = await connect(bobMac.as);
    expect((await failure(mac.as.mutation(api.bridge.disconnect, { hostId: bobHost }))).code).toBe("NOT_FOUND");
  });
});
