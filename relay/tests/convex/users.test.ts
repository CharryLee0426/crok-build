/**
 * convex/users.ts: storing the signed-in web user (Clerk) and `users:me` for people and linked devices.
 */
import { describe, expect, test } from "vitest";
import { api } from "../../convex/_generated/api";
import { CLERK_ISSUER, SITE_URL, failure, getDoc, linkDevice, newTest, signIn, useRelayEnv } from "./helpers";

useRelayEnv();

describe("users:ensure", () => {
  test("stores a person the first time, with their profile", async () => {
    const t = newTest();
    const as = t.withIdentity({
      issuer: CLERK_ISSUER,
      subject: "user_ada",
      name: "Ada Lovelace",
      email: "ada@example.com",
      pictureUrl: "https://img.example/ada.png",
    });
    const first = await as.mutation(api.users.ensure, {});
    expect(first).toEqual({
      userId: first.userId,
      name: "Ada Lovelace",
      email: "ada@example.com",
      imageUrl: "https://img.example/ada.png",
    });
    const user = await getDoc(t, first.userId);
    expect(user).toMatchObject({ tokenIdentifier: `${CLERK_ISSUER}|user_ada`, createdAt: expect.any(Number) });
    expect((await as.mutation(api.users.ensure, {})).userId).toBe(first.userId);
    const count = await t.run(async (ctx) => (await ctx.db.query("users").collect()).length);
    expect(count).toBe(1);
  });

  test("refreshes the profile when it changed", async () => {
    const t = newTest();
    const before = await t
      .withIdentity({ issuer: CLERK_ISSUER, subject: "u", name: "Old" })
      .mutation(api.users.ensure, {});
    const after = await t
      .withIdentity({ issuer: CLERK_ISSUER, subject: "u", nickname: "nick", email: "new@example.com" })
      .mutation(api.users.ensure, {});
    expect(after).toEqual({ userId: before.userId, name: "nick", email: "new@example.com", imageUrl: null });
    expect(await getDoc(t, before.userId)).toMatchObject({ name: "nick", email: "new@example.com" });
  });

  test("falls back to the preferred username for the name", async () => {
    const t = newTest();
    const me = await t
      .withIdentity({ issuer: CLERK_ISSUER, subject: "u", preferredUsername: "ada99" })
      .mutation(api.users.ensure, {});
    expect(me.name).toBe("ada99");
  });

  test("a device caller is its person, unchanged", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada", { name: "Ada" });
    const phone = await linkDevice(t, ada, "phone", "Ada's iPhone");
    expect(await phone.as.mutation(api.users.ensure, {})).toEqual({
      userId: ada.userId,
      name: "Ada",
      email: "ada@example.com",
      imageUrl: null,
    });
  });

  test("refuses a caller without an identity", async () => {
    const t = newTest();
    expect(await failure(t.mutation(api.users.ensure, {}))).toEqual({
      code: "UNAUTHENTICATED",
      message: "Sign in first.",
    });
  });

  test("two people with the same subject at different issuers are different people", async () => {
    const t = newTest();
    const a = await t.withIdentity({ issuer: CLERK_ISSUER, subject: "same" }).mutation(api.users.ensure, {});
    const b = await t
      .withIdentity({ issuer: "https://other-clerk.dev", subject: "same" })
      .mutation(api.users.ensure, {});
    expect(a.userId).not.toBe(b.userId);
  });
});

describe("users:me", () => {
  test("null when signed out, or signed in on the web but not stored yet", async () => {
    const t = newTest();
    expect(await t.query(api.users.me, {})).toBeNull();
    expect(await t.withIdentity({ issuer: CLERK_ISSUER, subject: "new" }).query(api.users.me, {})).toBeNull();
  });

  test("a person on the web", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada", { name: "Ada" });
    expect(await ada.as.query(api.users.me, {})).toEqual({
      userId: ada.userId,
      name: "Ada",
      email: "ada@example.com",
      imageUrl: null,
      device: null,
    });
  });

  test("a linked device, with the device itself", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const mac = await linkDevice(t, ada, "computer", "Ada's Mac");
    expect(await mac.as.query(api.users.me, {})).toMatchObject({
      userId: ada.userId,
      device: { deviceId: mac.deviceId, kind: "computer", name: "Ada's Mac", platform: "test OS", client: "crok test" },
    });
  });

  test("a device identity naming no device is nobody", async () => {
    const t = newTest();
    expect(await t.withIdentity({ issuer: SITE_URL, subject: "not-an-id" }).query(api.users.me, {})).toBeNull();
  });

  test("a revoked device is told it was signed out", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const phone = await linkDevice(t, ada, "phone", "Phone");
    await ada.as.mutation(api.devices.revoke, { deviceId: phone.deviceId });
    expect(await failure(phone.as.query(api.users.me, {}))).toEqual({
      code: "REVOKED",
      message: "This device was signed out.",
    });
  });

  test("a device whose account is gone is signed out", async () => {
    const t = newTest();
    const ada = await signIn(t, "ada");
    const phone = await linkDevice(t, ada, "phone", "Phone");
    await t.run(async (ctx) => ctx.db.delete(ada.userId));
    expect(await failure(phone.as.query(api.users.me, {}))).toEqual({
      code: "REVOKED",
      message: "This account no longer exists.",
    });
  });
});
