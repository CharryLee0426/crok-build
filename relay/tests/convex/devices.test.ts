/**
 * convex/devices.ts: the "Devices" screen (list, rename, sign out one or all others) and a computer's model list.
 * Another person's devices are never listed, renamed or signed out.
 */
import { describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { MINUTE, connect, failure, getDoc, linkDevice, mirror, newTest, signIn, useRelayEnv } from "./helpers";

useRelayEnv();

async function world() {
  const t = newTest();
  const ada = await signIn(t, "ada");
  const bob = await signIn(t, "bob");
  const mac = await linkDevice(t, ada, "computer", "Mac");
  vi.advanceTimersByTime(MINUTE);
  const pc = await linkDevice(t, ada, "computer", "PC");
  vi.advanceTimersByTime(MINUTE);
  const phone = await linkDevice(t, ada, "phone", "Phone");
  const bobMac = await linkDevice(t, bob, "computer", "Bob's Mac");
  return { t, ada, bob, mac, pc, phone, bobMac };
}

describe("devices:list", () => {
  test("this device first, then online computers, then the rest by last activity", async () => {
    const { ada, mac, pc, phone } = await world();
    const hostId = await connect(pc.as);
    await mirror(pc.as, hostId, "live");
    const archived = await mirror(pc.as, hostId, "archived");
    await ada.as.mutation(api.sessions.setArchived, { sessionDocId: archived, archived: true });
    const fromPhone = await phone.as.query(api.devices.list, {});
    expect(fromPhone.map((d) => [d.name, d.isCurrent, d.online, d.liveSessionCount])).toEqual([
      ["Phone", true, false, 0],
      ["PC", false, true, 1],
      ["Mac", false, false, 0],
    ]);
    expect(fromPhone[2]).toEqual({
      _id: mac.deviceId,
      kind: "computer",
      name: "Mac",
      platform: "test OS",
      client: "crok test",
      createdAt: expect.any(Number),
      lastSeenAt: expect.any(Number),
      online: false,
      isCurrent: false,
      liveSessionCount: 0,
    });
    // On the web no device is this one.
    const fromWeb = await ada.as.query(api.devices.list, {});
    expect(fromWeb.map((d) => d.name)).toEqual(["PC", "Phone", "Mac"]);
    expect(fromWeb.every((d) => !d.isCurrent)).toBe(true);
  });

  test("signed-out devices and other people's devices are not listed", async () => {
    const { ada, bob, pc } = await world();
    await ada.as.mutation(api.devices.revoke, { deviceId: pc.deviceId });
    expect((await ada.as.query(api.devices.list, {})).map((d) => d.name).sort()).toEqual(["Mac", "Phone"]);
    expect((await bob.as.query(api.devices.list, {})).map((d) => d.name)).toEqual(["Bob's Mac"]);
  });

  test("needs a signed-in caller", async () => {
    const { t } = await world();
    expect((await failure(t.query(api.devices.list, {}))).code).toBe("UNAUTHENTICATED");
  });
});

describe("devices:models", () => {
  const models = [
    { id: "grok-4", name: "Grok 4", efforts: [{ id: "high", name: "High", value: "high" }], defaultEffort: "high" },
  ];

  test("an online computer's list; null while offline or before it published one", async () => {
    const { ada, mac } = await world();
    const hostId = await connect(mac.as);
    expect(await ada.as.query(api.devices.models, { deviceId: mac.deviceId })).toBeNull();
    await mac.as.mutation(api.bridge.setModels, { hostId, models });
    expect(await ada.as.query(api.devices.models, { deviceId: mac.deviceId })).toEqual(models);
    await mac.as.mutation(api.bridge.disconnect, { hostId });
    expect(await ada.as.query(api.devices.models, { deviceId: mac.deviceId })).toBeNull();
  });

  test("phones, other people's computers, signed-out ones and malformed ids are not computers of the caller", async () => {
    const { ada, phone, bobMac, pc } = await world();
    await ada.as.mutation(api.devices.revoke, { deviceId: pc.deviceId });
    for (const deviceId of [phone.deviceId, bobMac.deviceId, pc.deviceId, "garbage"]) {
      expect(await failure(ada.as.query(api.devices.models, { deviceId }))).toEqual({
        code: "NOT_FOUND",
        message: "No such computer.",
      });
    }
  });
});

describe("devices:rename", () => {
  test("trims and caps the name", async () => {
    const { t, ada, phone } = await world();
    await ada.as.mutation(api.devices.rename, { deviceId: phone.deviceId, name: `  ${"n".repeat(100)}  ` });
    expect((await getDoc(t, phone.deviceId))?.name).toBe("n".repeat(80));
    await phone.as.mutation(api.devices.rename, { deviceId: phone.deviceId, name: "Ada's iPhone" });
    expect((await getDoc(t, phone.deviceId))?.name).toBe("Ada's iPhone");
  });

  test("a name is required", async () => {
    const { ada, phone } = await world();
    expect(await failure(ada.as.mutation(api.devices.rename, { deviceId: phone.deviceId, name: "   " }))).toEqual({
      code: "INVALID",
      message: "A name is required.",
    });
  });

  test("not another person's device, nor a signed-out one", async () => {
    const { t, ada, bob, phone } = await world();
    expect(
      (await failure(bob.as.mutation(api.devices.rename, { deviceId: phone.deviceId, name: "Mine now" }))).code,
    ).toBe("NOT_FOUND");
    expect((await getDoc(t, phone.deviceId))?.name).toBe("Phone");
    await ada.as.mutation(api.devices.revoke, { deviceId: phone.deviceId });
    expect((await failure(ada.as.mutation(api.devices.rename, { deviceId: phone.deviceId, name: "X" }))).code).toBe(
      "NOT_FOUND",
    );
  });
});

describe("devices:revoke and revokeOthers", () => {
  test("signs one device out; again is a no-op; another person's is NOT_FOUND", async () => {
    const { t, ada, bob, phone, bobMac } = await world();
    expect((await failure(ada.as.mutation(api.devices.revoke, { deviceId: bobMac.deviceId }))).code).toBe("NOT_FOUND");
    expect((await getDoc(t, bobMac.deviceId))?.revokedAt).toBeUndefined();
    await ada.as.mutation(api.devices.revoke, { deviceId: phone.deviceId });
    const revokedAt = (await getDoc(t, phone.deviceId))?.revokedAt;
    expect(revokedAt).toBeDefined();
    vi.advanceTimersByTime(MINUTE);
    await ada.as.mutation(api.devices.revoke, { deviceId: phone.deviceId });
    expect((await getDoc(t, phone.deviceId))?.revokedAt).toBe(revokedAt);
    expect(await bob.as.query(api.devices.list, {})).toHaveLength(1);
  });

  test("a device may sign itself out", async () => {
    const { phone } = await world();
    await phone.as.mutation(api.devices.revoke, { deviceId: phone.deviceId });
    expect((await failure(phone.as.query(api.devices.list, {}))).code).toBe("REVOKED");
  });

  test("sign out all other devices keeps the caller's", async () => {
    const { t, ada, phone, bobMac } = await world();
    expect(await phone.as.mutation(api.devices.revokeOthers, {})).toEqual({ count: 2 });
    expect((await phone.as.query(api.devices.list, {})).map((d) => d.name)).toEqual(["Phone"]);
    expect((await getDoc(t, bobMac.deviceId))?.revokedAt).toBeUndefined();
    // On the web every device is another one.
    expect(await ada.as.mutation(api.devices.revokeOthers, {})).toEqual({ count: 1 });
    expect(await ada.as.query(api.devices.list, {})).toEqual([]);
  });
});
