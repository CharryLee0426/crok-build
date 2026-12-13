/**
 * The convex/lib helpers that read and write the database: projects (ensureProject, inferProjectPath, buildGroups)
 * and starting sessions (modelsFor, appendNotice).
 */
import { describe, expect, test } from "vitest";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import { buildGroups, ensureProject, inferProjectPath } from "../../convex/lib/projects";
import { appendNotice, modelsFor } from "../../convex/lib/starting";
import { T0, newTest, useRelayEnv } from "./helpers";
import type { TestConvex } from "./helpers";

useRelayEnv();

async function seed(t: TestConvex) {
  return await t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { tokenIdentifier: "x|ada", createdAt: T0 });
    const device = (name: string, fields: Partial<Doc<"devices">> = {}) =>
      ctx.db.insert("devices", {
        userId,
        kind: "computer",
        name,
        platform: "p",
        client: "c",
        refreshTokenHash: "",
        createdAt: T0,
        lastSeenAt: T0,
        online: true,
        ...fields,
      });
    const mac = await device("Mac");
    const pc = await device("PC", { online: false });
    const gone = await device("Gone", { revokedAt: T0 });
    for (const deviceId of [mac, pc, gone]) {
      await ctx.db.insert("hosts", {
        userId,
        deviceId,
        instanceId: `i-${deviceId}`,
        app: "tui",
        appVersion: "v",
        startedAt: T0,
        lastSeenAt: T0,
        online: true,
      });
    }
    return { userId, mac, pc, gone };
  });
}

/** A session row on `deviceId` (run by that computer's host). */
async function addSession(
  t: TestConvex,
  deviceId: Id<"devices">,
  sessionId: string,
  fields: Partial<Doc<"sessions">> = {},
) {
  return await t.run(async (ctx) => {
    const device = (await ctx.db.get(deviceId))!;
    const host = (await ctx.db
      .query("hosts")
      .withIndex("by_device", (q) => q.eq("deviceId", deviceId))
      .first())!;
    return await ctx.db.insert("sessions", {
      userId: device.userId,
      deviceId,
      hostId: host._id,
      sessionId,
      app: "tui",
      title: sessionId,
      cwd: "/w",
      status: "idle",
      online: false,
      createdAt: T0,
      lastActivityAt: T0,
      eventSeq: 0,
      assistantCount: 0,
      readAssistantCount: 0,
      ...fields,
    });
  });
}

describe("projects", () => {
  test("ensureProject makes a project once", async () => {
    const t = newTest();
    const { userId, mac } = await seed(t);
    const first = await t.run(async (ctx) => ensureProject(ctx, userId, mac, "/w/app"));
    const again = await t.run(async (ctx) => ensureProject(ctx, userId, mac, "/w/app"));
    expect(again._id).toBe(first._id);
    expect(first).toMatchObject({ userId, deviceId: mac, path: "/w/app" });
  });

  test("inferProjectPath: the deepest known project holding the folder, else the folder", async () => {
    const t = newTest();
    const { userId, mac, pc } = await seed(t);
    await t.run(async (ctx) => {
      await ensureProject(ctx, userId, mac, "/w");
      await ensureProject(ctx, userId, mac, "/w/app");
      await ensureProject(ctx, userId, mac, "/root/");
      await ensureProject(ctx, userId, pc, "/w/app/crates");
    });
    const infer = (cwd: string, deviceId = mac) => t.run(async (ctx) => inferProjectPath(ctx, deviceId, cwd));
    expect(await infer("/w/app/crates/core")).toBe("/w/app");
    expect(await infer("/w/app")).toBe("/w/app");
    expect(await infer("/w/app2")).toBe("/w");
    expect(await infer("/root/x")).toBe("/root/");
    expect(await infer("/elsewhere")).toBe("/elsewhere");
    expect(await infer("")).toBe("/");
    expect(await infer("/w/app/crates/core", pc)).toBe("/w/app/crates");
  });

  test("buildGroups: per computer and project, placed ones after unplaced, revoked computers and archived sessions left out", async () => {
    const t = newTest();
    const { userId, mac, pc, gone } = await seed(t);
    await addSession(t, mac, "a-old", { projectPath: "/w/a", lastActivityAt: T0 - 5000 });
    await addSession(t, mac, "a-new", { projectPath: "/w/a", lastActivityAt: T0 - 1000 });
    await addSession(t, mac, "a-pinned", { projectPath: "/w/a", lastActivityAt: T0 - 9000, pinned: true });
    await addSession(t, mac, "b", { projectPath: "/w/b", lastActivityAt: T0 - 2000 });
    await addSession(t, mac, "legacy", { cwd: "/w/legacy", lastActivityAt: T0 - 3000 });
    await addSession(t, mac, "archived", { projectPath: "/w/archived", archived: true });
    await addSession(t, pc, "pc", { projectPath: "/w/a", lastActivityAt: T0 - 100 });
    await addSession(t, gone, "revoked", { projectPath: "/w/a" });
    await t.run(async (ctx) => {
      const placed = await ensureProject(ctx, userId, mac, "/w/b");
      await ctx.db.patch(placed._id, { position: 0 });
    });
    const groups = await t.run(async (ctx) => {
      const user = (await ctx.db.get(userId))!;
      return buildGroups(ctx, { user });
    });
    expect(
      groups.map((g) => [
        g.deviceId === mac ? "mac" : "pc",
        g.path,
        g.sessions.map((s) => s.sessionId),
        g.lastActivityAt,
      ]),
    ).toEqual([
      ["pc", "/w/a", ["pc"], T0 - 100],
      ["mac", "/w/a", ["a-pinned", "a-new", "a-old"], T0 - 1000],
      ["mac", "/w/legacy", ["legacy"], T0 - 3000],
      ["mac", "/w/b", ["b"], T0 - 2000],
    ]);
    expect(groups[3].project?.position).toBe(0);
    expect(groups[0].project).toBeNull();
    expect(groups.map((g) => g.key)).toContain(`${mac}:/w/a`);
  });
});

describe("starting helpers", () => {
  test("modelsFor: the computer's list while it is online", async () => {
    const t = newTest();
    const { userId, mac, pc } = await seed(t);
    const models = [{ id: "grok-4", name: "Grok 4", efforts: [] }];
    await t.run(async (ctx) => {
      await ctx.db.insert("modelLists", { userId, deviceId: mac, models, updatedAt: T0 });
      await ctx.db.insert("modelLists", { userId, deviceId: pc, models, updatedAt: T0 });
    });
    const read = (deviceId: Id<"devices"> | null) =>
      t.run(async (ctx) => modelsFor(ctx, deviceId ? await ctx.db.get(deviceId) : null));
    expect(await read(mac)).toEqual(models);
    expect(await read(pc)).toBeNull();
    expect(await read(null)).toBeNull();
  });

  test("appendNotice adds an item after the last one and makes it the preview", async () => {
    const t = newTest();
    const { mac } = await seed(t);
    const sessionDocId = await addSession(t, mac, "s", { eventSeq: 4 });
    await t.run(async (ctx) => appendNotice(ctx, sessionDocId, "error", "The computer could not start this session."));
    const [events, row] = await t.run(
      async (ctx) => [await ctx.db.query("events").collect(), await ctx.db.get(sessionDocId)] as const,
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      seq: 5,
      kind: "error",
      text: "The computer could not start this session.",
      sessionDocId,
    });
    expect(events[0].key).toMatch(/^relay-\d+-5$/);
    expect(row).toMatchObject({
      eventSeq: 5,
      preview: "The computer could not start this session.",
      previewKind: "error",
    });
    // A session that is gone gets nothing.
    await t.run(async (ctx) => {
      await ctx.db.delete(sessionDocId);
      await appendNotice(ctx, sessionDocId, "system", "x");
    });
    expect(await t.run(async (ctx) => (await ctx.db.query("events").collect()).length)).toBe(1);
  });
});
