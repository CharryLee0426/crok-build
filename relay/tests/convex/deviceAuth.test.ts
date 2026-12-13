/**
 * convex/deviceAuth.ts: the device sign-in (start → a person approves or denies the code → poll), refresh tokens
 * traded for one-hour device JWTs, sign-out, and what signing a device out does to its hosts, sessions and commands.
 */
import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { sha256Hex } from "../../convex/lib/crypto";
import {
  CLERK_ISSUER,
  MINUTE,
  SITE_URL,
  T0,
  WEB_URL,
  connect,
  decodeJwt,
  deviceActor,
  deviceKeys,
  failure,
  getDoc,
  linkDevice,
  mirror,
  newTest,
  signIn,
  useRelayEnv,
  verifyJwt,
} from "./helpers";
import type { TestConvex } from "./helpers";

useRelayEnv();

afterEach(() => {
  vi.restoreAllMocks();
});

const USER_CODE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}-[BCDFGHJKLMNPQRSTVWXZ]{4}$/;

function start(t: TestConvex, kind: "computer" | "phone" = "computer", name = "Ada's Mac") {
  return t.mutation(api.deviceAuth.start, { kind, name, platform: "macOS 26 arm64", client: "crok 2.1.0" });
}

async function loginRow(t: TestConvex, userCode: string) {
  return await t.run(async (ctx) =>
    ctx.db
      .query("deviceLogins")
      .withIndex("by_user_code", (q) => q.eq("userCode", userCode))
      .unique(),
  );
}

describe("deviceAuth:start", () => {
  test("hands out a secret device code and a short user code with the approval link", async () => {
    const t = newTest();
    const started = await start(t);
    expect(started.deviceCode).toMatch(/^crd_[A-Za-z0-9_-]{43}$/);
    expect(started.userCode).toMatch(USER_CODE);
    expect(started.verificationUrl).toBe(`${WEB_URL}/link`);
    expect(started.verificationUrlComplete).toBe(`${WEB_URL}/link?code=${encodeURIComponent(started.userCode)}`);
    expect(started.interval).toBe(2);
    expect(started.expiresAt - Date.now()).toBeGreaterThanOrEqual(10 * MINUTE - 10);
    const row = await loginRow(t, started.userCode);
    expect(row).toMatchObject({
      kind: "computer",
      name: "Ada's Mac",
      platform: "macOS 26 arm64",
      client: "crok 2.1.0",
      status: "pending",
      deviceCodeHash: await sha256Hex(started.deviceCode),
    });
    // Only the hash is stored.
    expect(JSON.stringify(row)).not.toContain(started.deviceCode);
  });

  test("without a web URL there is no link", async () => {
    vi.stubEnv("CROK_WEB_URL", "");
    const t = newTest();
    const started = await start(t);
    expect(started.verificationUrl).toBeNull();
    expect(started.verificationUrlComplete).toBeNull();
  });

  test("names are cleaned and capped; an empty one is the kind's", async () => {
    const t = newTest();
    const long = await t.mutation(api.deviceAuth.start, {
      kind: "phone",
      name: `  Ada\u0000's\nPhone ${"x".repeat(100)}`,
      platform: "\tiOS\r",
      client: "app",
    });
    const row = await loginRow(t, long.userCode);
    expect(row?.name).toHaveLength(80);
    expect(row?.name.startsWith("Ada 's Phone xx")).toBe(true);
    expect(row?.name.endsWith("…")).toBe(true);
    expect(row?.platform).toBe("iOS");
    const phone = await t.mutation(api.deviceAuth.start, { kind: "phone", name: " \n ", platform: "", client: "" });
    expect((await loginRow(t, phone.userCode))?.name).toBe("Phone");
    const computer = await t.mutation(api.deviceAuth.start, { kind: "computer", name: "", platform: "", client: "" });
    expect((await loginRow(t, computer.userCode))?.name).toBe("Computer");
  });

  test("a user code in use is drawn again", async () => {
    const t = newTest();
    // All-zero random bytes make the code BBBB-BBBB (and a device code of zeros).
    const real = crypto.getRandomValues.bind(crypto);
    let zeros = 2;
    vi.spyOn(crypto, "getRandomValues").mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
      if (zeros > 0 && array) {
        zeros--;
        new Uint8Array(array.buffer).fill(0);
        return array;
      }
      return real(array as never) as T;
    });
    await t.run(async (ctx) =>
      ctx.db.insert("deviceLogins", {
        deviceCodeHash: "x",
        userCode: "BBBB-BBBB",
        kind: "phone",
        name: "Other",
        platform: "",
        client: "",
        status: "pending",
        createdAt: T0,
        expiresAt: T0 + 10 * MINUTE,
      }),
    );
    const started = await start(t);
    expect(zeros).toBe(0);
    expect(started.userCode).not.toBe("BBBB-BBBB");
    expect(started.userCode).toMatch(USER_CODE);
  });
});

describe("approving and polling", () => {
  test("pending until approved, then the tokens exactly once", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada", { name: "Ada", email: "ada@example.com", pictureUrl: "https://img/ada.png" });
    const started = await start(t);
    expect(await t.mutation(api.deviceAuth.poll, { deviceCode: started.deviceCode })).toEqual({ status: "pending" });
    const approved = await ada.as.mutation(api.deviceAuth.approve, { userCode: started.userCode });
    expect(approved).toEqual({ deviceId: approved.deviceId, kind: "computer", name: "Ada's Mac" });
    const device = await getDoc(t, approved.deviceId);
    expect(device).toMatchObject({ userId: ada.userId, kind: "computer", online: false, refreshTokenHash: "" });

    const tokens = await t.mutation(api.deviceAuth.poll, { deviceCode: started.deviceCode });
    if (tokens.status !== "approved") throw new Error(tokens.status);
    expect(tokens.deviceId).toBe(approved.deviceId);
    expect(tokens.refreshToken).toMatch(/^crr_/);
    expect(tokens.user).toEqual({ name: "Ada", email: "ada@example.com", imageUrl: "https://img/ada.png" });
    expect((await getDoc(t, approved.deviceId))?.refreshTokenHash).toBe(await sha256Hex(tokens.refreshToken));
    expect((await loginRow(t, started.userCode))?.status).toBe("consumed");

    const { header, payload } = decodeJwt(tokens.accessToken);
    expect(header).toEqual({ alg: "RS256", typ: "JWT", kid: "crok-test-key" });
    expect(payload).toMatchObject({ iss: SITE_URL, sub: approved.deviceId, aud: "crok-device" });
    expect(payload.exp - payload.iat).toBe(3600);
    expect(tokens.accessTokenExpiresAt - Date.now()).toBeGreaterThan(59 * MINUTE);
    expect(await verifyJwt(tokens.accessToken)).toBe(true);

    expect(await t.mutation(api.deviceAuth.poll, { deviceCode: started.deviceCode })).toEqual({ status: "expired" });
  });

  test("the JWT's identity is the device", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const linked = await linkDevice(t, ada, "phone", "Ada's iPhone");
    const me = await deviceActor(t, linked.accessToken).query(api.users.me, {});
    expect(me?.userId).toBe(ada.userId);
    expect(me?.device).toMatchObject({ deviceId: linked.deviceId, kind: "phone", name: "Ada's iPhone" });
  });

  test("an unknown device code has expired", async () => {
    const t = newTest();
    expect(await t.mutation(api.deviceAuth.poll, { deviceCode: "crd_nope" })).toEqual({ status: "expired" });
  });

  test("a code not approved within ten minutes expires", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const started = await start(t);
    vi.advanceTimersByTime(10 * MINUTE + 1000);
    expect(await t.mutation(api.deviceAuth.poll, { deviceCode: started.deviceCode })).toEqual({ status: "expired" });
    expect(await ada.as.query(api.deviceAuth.pendingLogin, { userCode: started.userCode })).toMatchObject({
      status: "expired",
    });
    expect(await failure(ada.as.mutation(api.deviceAuth.approve, { userCode: started.userCode }))).toEqual({
      code: "EXPIRED",
      message: "That code has expired. Start the sign-in again on the device.",
    });
  });

  test("a device signed out between approval and poll is denied", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const started = await start(t);
    const { deviceId } = await ada.as.mutation(api.deviceAuth.approve, { userCode: started.userCode });
    await ada.as.mutation(api.devices.revoke, { deviceId });
    expect(await t.mutation(api.deviceAuth.poll, { deviceCode: started.deviceCode })).toEqual({ status: "denied" });
  });

  test("the code may be typed in any case, with a space for the dash", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const started = await start(t);
    const typed = started.userCode.toLowerCase().replace("-", " ");
    expect(await ada.as.query(api.deviceAuth.pendingLogin, { userCode: typed })).toMatchObject({
      userCode: started.userCode,
      name: "Ada's Mac",
      status: "pending",
    });
    await ada.as.mutation(api.deviceAuth.approve, { userCode: typed });
    expect((await t.mutation(api.deviceAuth.poll, { deviceCode: started.deviceCode })).status).toBe("approved");
  });

  test("a person signing in for the first time can approve at once", async () => {
    const t = newTest();
    const started = await start(t);
    const newcomer = t.withIdentity({ issuer: CLERK_ISSUER, subject: "newcomer", name: "New" });
    expect(await newcomer.query(api.deviceAuth.pendingLogin, { userCode: started.userCode })).toMatchObject({
      status: "pending",
    });
    const { deviceId } = await newcomer.mutation(api.deviceAuth.approve, { userCode: started.userCode });
    const me = await newcomer.query(api.users.me, {});
    expect(me?.name).toBe("New");
    expect((await getDoc(t, deviceId))?.userId).toBe(me?.userId);
  });

  test("a phone that scans the computer's code links the computer to its own person", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const phone = await linkDevice(t, ada, "phone", "Ada's iPhone");
    const started = await start(t);
    const { deviceId } = await phone.as.mutation(api.deviceAuth.approve, { userCode: started.userCode });
    expect((await getDoc(t, deviceId))?.userId).toBe(ada.userId);
  });

  test("approve refuses strangers, unknown codes and used ones", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const started = await start(t);
    expect((await failure(t.mutation(api.deviceAuth.approve, { userCode: started.userCode }))).code).toBe(
      "UNAUTHENTICATED",
    );
    expect(await failure(ada.as.mutation(api.deviceAuth.approve, { userCode: "BBBB-BBBB" }))).toEqual({
      code: "NOT_FOUND",
      message: "That code is not valid. Check it and try again.",
    });
    await ada.as.mutation(api.deviceAuth.approve, { userCode: started.userCode });
    expect(await failure(ada.as.mutation(api.deviceAuth.approve, { userCode: started.userCode }))).toEqual({
      code: "INVALID",
      message: "That code was already used.",
    });
  });

  test("pendingLogin needs a signed-in caller and says null for unknown codes", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const started = await start(t);
    expect((await failure(t.query(api.deviceAuth.pendingLogin, { userCode: started.userCode }))).code).toBe(
      "UNAUTHENTICATED",
    );
    expect(await ada.as.query(api.deviceAuth.pendingLogin, { userCode: "nope" })).toBeNull();
    const shown = await ada.as.query(api.deviceAuth.pendingLogin, { userCode: started.userCode });
    expect(shown).toEqual({
      userCode: started.userCode,
      kind: "computer",
      name: "Ada's Mac",
      platform: "macOS 26 arm64",
      client: "crok 2.1.0",
      createdAt: expect.any(Number),
      expiresAt: started.expiresAt,
      status: "pending",
    });
    await ada.as.mutation(api.deviceAuth.approve, { userCode: started.userCode });
    expect((await ada.as.query(api.deviceAuth.pendingLogin, { userCode: started.userCode }))?.status).toBe("approved");
  });

  test("deny: the device is told, and the code cannot be approved after", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const started = await start(t);
    expect((await failure(t.mutation(api.deviceAuth.deny, { userCode: started.userCode }))).code).toBe(
      "UNAUTHENTICATED",
    );
    expect(await ada.as.mutation(api.deviceAuth.deny, { userCode: started.userCode.toLowerCase() })).toBeNull();
    expect(await t.mutation(api.deviceAuth.poll, { deviceCode: started.deviceCode })).toEqual({ status: "denied" });
    expect((await failure(ada.as.mutation(api.deviceAuth.approve, { userCode: started.userCode }))).code).toBe(
      "INVALID",
    );
    // Unknown codes and codes already approved are left alone.
    expect(await ada.as.mutation(api.deviceAuth.deny, { userCode: "BBBB-BBBB" })).toBeNull();
    const other = await start(t);
    await ada.as.mutation(api.deviceAuth.approve, { userCode: other.userCode });
    await ada.as.mutation(api.deviceAuth.deny, { userCode: other.userCode });
    expect((await t.mutation(api.deviceAuth.poll, { deviceCode: other.deviceCode })).status).toBe("approved");
  });

  test("poll fails loudly when the deployment has no signing key", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const started = await start(t);
    await ada.as.mutation(api.deviceAuth.approve, { userCode: started.userCode });
    vi.stubEnv("DEVICE_JWT_PRIVATE_KEY", "");
    await expect(t.mutation(api.deviceAuth.poll, { deviceCode: started.deviceCode })).rejects.toThrow(/npm run keys/);
    // The failed poll changed nothing: it works once the key is back.
    vi.stubEnv("DEVICE_JWT_PRIVATE_KEY", (await deviceKeys()).pem);
    expect((await t.mutation(api.deviceAuth.poll, { deviceCode: started.deviceCode })).status).toBe("approved");
  });
});

describe("refresh and logout", () => {
  test("refresh trades the refresh token for a new JWT", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const phone = await linkDevice(t, ada, "phone", "Phone");
    vi.advanceTimersByTime(50 * MINUTE);
    const fresh = await t.mutation(api.deviceAuth.refresh, { refreshToken: phone.refreshToken });
    expect(fresh.deviceId).toBe(phone.deviceId);
    expect(await verifyJwt(fresh.accessToken)).toBe(true);
    expect(decodeJwt(fresh.accessToken).payload.sub).toBe(phone.deviceId);
    expect(fresh.accessTokenExpiresAt).toBeGreaterThan(Date.now() + 59 * MINUTE);
    expect(fresh.accessToken).not.toBe(phone.accessToken);
  });

  test("refresh notes when the device was last seen, at most every five minutes", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const phone = await linkDevice(t, ada, "phone", "Phone");
    const linkedAt = (await getDoc(t, phone.deviceId))!.lastSeenAt;
    vi.advanceTimersByTime(4 * MINUTE);
    await t.mutation(api.deviceAuth.refresh, { refreshToken: phone.refreshToken });
    expect((await getDoc(t, phone.deviceId))!.lastSeenAt).toBe(linkedAt);
    vi.advanceTimersByTime(2 * MINUTE);
    await t.mutation(api.deviceAuth.refresh, { refreshToken: phone.refreshToken });
    expect((await getDoc(t, phone.deviceId))!.lastSeenAt).toBeGreaterThan(linkedAt + 5 * MINUTE);
  });

  test("an unknown refresh token is refused", async () => {
    const t = newTest();
    expect(await failure(t.mutation(api.deviceAuth.refresh, { refreshToken: "crr_nope" }))).toEqual({
      code: "REVOKED",
      message: "This device was signed out.",
    });
  });

  test("logout signs the device out: its refresh token and its JWT stop working", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const phone = await linkDevice(t, ada, "phone", "Phone");
    expect(await t.mutation(api.deviceAuth.logout, { refreshToken: phone.refreshToken })).toBeNull();
    expect((await getDoc(t, phone.deviceId))?.revokedAt).toBeDefined();
    expect((await failure(t.mutation(api.deviceAuth.refresh, { refreshToken: phone.refreshToken }))).code).toBe(
      "REVOKED",
    );
    expect((await failure(phone.as.query(api.users.me, {}))).code).toBe("REVOKED");
    // Again, or with a token nobody has: nothing to do.
    expect(await t.mutation(api.deviceAuth.logout, { refreshToken: phone.refreshToken })).toBeNull();
    expect(await t.mutation(api.deviceAuth.logout, { refreshToken: "crr_nope" })).toBeNull();
  });

  test("signing a computer out takes its crok processes and sessions offline and fails its open commands", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const mac = await linkDevice(t, ada, "computer", "Mac");
    const hostId = await connect(mac.as);
    const idleHost = await connect(mac.as);
    await mac.as.mutation(api.bridge.disconnect, { hostId: idleHost });
    const running = await mirror(mac.as, hostId, "s-running", { status: "running" });
    const closed = await mirror(mac.as, hostId, "s-closed");
    await mac.as.mutation(api.bridge.closeSession, { hostId, sessionId: "s-closed" });
    const { commandId: pending } = await ada.as.mutation(api.commands.sendPrompt, {
      sessionDocId: running,
      text: "go",
      clientId: "c1",
    });
    const { commandId: delivered } = await ada.as.mutation(api.commands.requestInfo, { sessionDocId: running });
    await mac.as.mutation(api.bridge.claimCommand, { hostId, commandId: delivered });
    const { commandId: done } = await ada.as.mutation(api.commands.sendPrompt, {
      sessionDocId: running,
      text: "x",
      clientId: "c2",
    });
    await mac.as.mutation(api.bridge.completeCommand, { hostId, commandId: done, status: "done" });

    await t.mutation(api.deviceAuth.logout, { refreshToken: mac.refreshToken });

    expect(await getDoc(t, mac.deviceId)).toMatchObject({
      online: false,
      refreshTokenHash: "",
      revokedAt: expect.any(Number),
    });
    expect((await getDoc(t, hostId))?.online).toBe(false);
    expect(await getDoc(t, running)).toMatchObject({ online: false, status: "idle" });
    expect((await getDoc(t, closed))?.online).toBe(false);
    for (const id of [pending, delivered]) {
      expect(await getDoc(t, id)).toMatchObject({ status: "failed", error: "The computer was signed out." });
    }
    expect((await getDoc(t, done))?.status).toBe("done");
  });
});
