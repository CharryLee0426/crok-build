/**
 * convex/lib/auth.ts against the backend: who a caller is (a person on the web, a linked device, a revoked device,
 * nobody), and the ownership checks every function relies on, so another person's hosts, sessions and commands are
 * never reachable.
 */
import { describe, expect, test, vi } from "vitest";
import type { Id } from "../../convex/_generated/dataModel";
import { getViewer, ownCommand, requireHost, requireSession, requireViewer } from "../../convex/lib/auth";
import { CLERK_ISSUER, SITE_URL, connect, failure, linkDevice, mirror, newTest, signIn, useRelayEnv } from "./helpers";

useRelayEnv();

async function world() {
  const t = newTest();
  const ada = await signIn(t, "ada");
  const bob = await signIn(t, "bob");
  const adaMac = await linkDevice(t, ada, "computer", "Ada's Mac");
  const adaPhone = await linkDevice(t, ada, "phone", "Ada's Phone");
  const bobMac = await linkDevice(t, bob, "computer", "Bob's Mac");
  const adaHost = await connect(adaMac.as);
  const bobHost = await connect(bobMac.as);
  const adaSession = await mirror(adaMac.as, adaHost, "ada-1");
  const bobSession = await mirror(bobMac.as, bobHost, "bob-1");
  return { t, ada, bob, adaMac, adaPhone, bobMac, adaHost, bobHost, adaSession, bobSession };
}

describe("getViewer and requireViewer", () => {
  test("nobody signed in", async () => {
    const t = newTest();
    expect(await t.run(async (ctx) => getViewer(ctx))).toBeNull();
    expect(await failure(t.run(async (ctx) => requireViewer(ctx)))).toEqual({
      code: "UNAUTHENTICATED",
      message: "Sign in first.",
    });
  });

  test("a person on the web, once stored", async () => {
    const t = newTest();
    const newcomer = t.withIdentity({ issuer: CLERK_ISSUER, subject: "newcomer" });
    expect(await newcomer.run(async (ctx) => getViewer(ctx))).toBeNull();
    const ada = await signIn(t, "ada");
    const viewer = await ada.as.run(async (ctx) => getViewer(ctx));
    expect(viewer?.user._id).toBe(ada.userId);
    expect(viewer?.device).toBeUndefined();
  });

  test("a device, by the issuer of its JWT (with or without a trailing slash)", async () => {
    const { t, ada, adaPhone } = await world();
    for (const issuer of [SITE_URL, `${SITE_URL}/`]) {
      const viewer = await t.withIdentity({ issuer, subject: adaPhone.deviceId }).run(async (ctx) => getViewer(ctx));
      expect(viewer?.user._id).toBe(ada.userId);
      expect(viewer?.device?._id).toBe(adaPhone.deviceId);
    }
  });

  test("a device identity naming another table's id is nobody", async () => {
    const { t, ada } = await world();
    expect(
      await t.withIdentity({ issuer: SITE_URL, subject: ada.userId }).run(async (ctx) => getViewer(ctx)),
    ).toBeNull();
  });

  test("a device JWT is not trusted while the deployment has no site URL", async () => {
    const { t, adaPhone } = await world();
    vi.stubEnv("CONVEX_SITE_URL", "");
    expect(await adaPhone.as.run(async (ctx) => getViewer(ctx))).toBeNull();
  });

  test("a device signed out is refused", async () => {
    const { t, adaPhone } = await world();
    await t.run(async (ctx) => ctx.db.patch(adaPhone.deviceId, { revokedAt: Date.now() }));
    expect((await failure(adaPhone.as.run(async (ctx) => requireViewer(ctx)))).code).toBe("REVOKED");
  });
});

describe("requireHost", () => {
  test("a computer acting for one of its own hosts", async () => {
    const { adaMac, adaHost } = await world();
    const { viewer, host } = await adaMac.as.run(async (ctx) => requireHost(ctx, adaHost));
    expect(host._id).toBe(adaHost);
    expect(viewer.device._id).toBe(adaMac.deviceId);
  });

  test("phones and people on the web are not computers", async () => {
    const { ada, adaPhone, adaHost } = await world();
    for (const caller of [ada.as, adaPhone.as]) {
      expect(await failure(caller.run(async (ctx) => requireHost(ctx, adaHost)))).toEqual({
        code: "FORBIDDEN",
        message: "Only a linked computer can do this.",
      });
    }
  });

  test("another computer's host, or none, is unknown", async () => {
    const { t, adaMac, bobHost, adaHost } = await world();
    expect((await failure(adaMac.as.run(async (ctx) => requireHost(ctx, bobHost)))).code).toBe("NOT_FOUND");
    await t.run(async (ctx) => ctx.db.delete(adaHost));
    expect((await failure(adaMac.as.run(async (ctx) => requireHost(ctx, adaHost)))).code).toBe("NOT_FOUND");
  });

  test("a second computer of the same person cannot act for the first one's host", async () => {
    const { t, ada, adaHost } = await world();
    const other = await linkDevice(t, ada, "computer", "Ada's PC");
    expect((await failure(other.as.run(async (ctx) => requireHost(ctx, adaHost)))).code).toBe("NOT_FOUND");
  });
});

describe("requireSession and ownCommand", () => {
  test("one's own session, by its id as a string", async () => {
    const { ada, adaPhone, adaSession } = await world();
    for (const caller of [ada.as, adaPhone.as]) {
      const session = await caller.run(async (ctx) => requireSession(ctx, (await requireViewer(ctx))!, adaSession));
      expect(session.sessionId).toBe("ada-1");
    }
  });

  test("another person's session, a malformed id or another table's id is NOT_FOUND", async () => {
    const { ada, bobSession, adaHost } = await world();
    for (const id of [bobSession, "garbage", adaHost as string, ""]) {
      expect(await failure(ada.as.run(async (ctx) => requireSession(ctx, await requireViewer(ctx), id)))).toEqual({
        code: "NOT_FOUND",
        message: "No such session.",
      });
    }
  });

  test("ownCommand finds only the caller's commands", async () => {
    const { t, ada, bob, adaSession, adaMac } = await world();
    const commandId = await t.run(async (ctx) =>
      ctx.db.insert("commands", {
        userId: ada.userId,
        deviceId: adaMac.deviceId,
        sessionDocId: adaSession as Id<"sessions">,
        type: "info",
        status: "pending",
        fromLabel: "Web",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }),
    );
    const mine = await ada.as.run(async (ctx) => ownCommand(ctx, await requireViewer(ctx), commandId));
    expect(mine?._id).toBe(commandId);
    expect(await bob.as.run(async (ctx) => ownCommand(ctx, await requireViewer(ctx), commandId))).toBeNull();
    expect(await ada.as.run(async (ctx) => ownCommand(ctx, await requireViewer(ctx), "nope"))).toBeNull();
  });
});
