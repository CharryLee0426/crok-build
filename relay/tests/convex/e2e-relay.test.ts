/**
 * Backend end to end, after scripts/e2e.mjs (which runs the same story against a live deployment): a person links a
 * computer and a phone through the device flow; the computer's crok mirrors a session; the phone lists it, reads it
 * and drives it (prompt, stop, info); the computer lists the sessions on its disk, is asked for a transcript, opens a
 * session nobody ran for a phone's prompt, and has its permission request answered from the phone; finally the phone
 * signs the computer out. Every device call goes through `acceptToken`, the gate a deployment applies to device JWTs.
 */
import { describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { DAY, HOUR, failure, newTest, signIn, useRelayEnv } from "./helpers";
import type { TestConvex } from "./helpers";
import { Device, acceptToken, link } from "./e2e-harness";

useRelayEnv();

const PROJECT = "/Users/e2e/project";

async function linked() {
  const t = newTest();
  const person = await signIn(t, "e2e-tester", { name: "E2E Tester", email: "e2e@example.com" });
  const computer = await link(t, person, "computer", "E2E MacBook");
  const phone = await link(t, person, "phone", "E2E iPhone");
  return { t, person, computer, phone };
}

/** A crok on the computer, as scripts/e2e.mjs connects it (no features: the first relay's crok). */
async function crok(computer: Device, instanceId: string, extra: Record<string, unknown> = {}) {
  const { hostId } = await computer.as.mutation(api.bridge.connect, {
    instanceId,
    app: "tui",
    appVersion: "crok e2e",
    pid: 1,
    ...extra,
  });
  return hostId;
}

async function mirrored(t: TestConvex, computer: Device, phone: Device) {
  const hostId = await crok(computer, "e2e-1");
  const sessionId = "0199e2e0-flaky";
  const { sessionDocId } = await computer.as.mutation(api.bridge.upsertSession, {
    hostId,
    sessionId,
    fields: { title: "Fix the flaky test", cwd: PROJECT, model: "grok-code", status: "idle" },
  });
  await computer.as.mutation(api.bridge.pushEvents, {
    hostId,
    sessionDocId,
    events: [
      { key: "u1", kind: "user", text: "Why does the test flake?", origin: "local", at: Date.now() },
      { key: "a1", kind: "assistant", text: "Look", at: Date.now() },
    ],
  });
  await computer.as.mutation(api.bridge.pushEvents, {
    hostId,
    sessionDocId,
    events: [{ key: "a1", kind: "assistant", text: "Looking at the test now.", at: Date.now() }],
  });
  void t;
  void phone;
  return { hostId, sessionId, sessionDocId };
}

describe("e2e: sign-in", () => {
  test("a computer and a phone link through the device flow and act as one account", async () => {
    const { t, person, computer, phone } = await linked();
    const meComputer = await computer.as.query(api.users.me, {});
    expect(meComputer).toMatchObject({
      userId: person.userId,
      name: "E2E Tester",
      device: { kind: "computer", name: "E2E MacBook" },
    });
    expect((await phone.as.query(api.users.me, {}))?.userId).toBe(person.userId);
    // An access token lasts an hour; the apps trade the refresh token for the next one.
    vi.advanceTimersByTime(HOUR);
    await expect(acceptToken(t, phone.accessToken)).rejects.toThrow("token rejected: expired");
    await phone.refresh();
    expect((await phone.as.query(api.users.me, {}))?.device?.name).toBe("E2E iPhone");
    // A token for another deployment, or signed by another key, would not get in.
    const [header, payload, signature] = phone.accessToken.split(".");
    const foreign = btoa(
      JSON.stringify({
        ...JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))),
        iss: "https://other.convex.site",
      }),
    )
      .replace(/=+$/, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
    await expect(acceptToken(t, `${header}.${foreign}.${signature}`)).rejects.toThrow("token rejected: issuer");
    const [, , otherSignature] = computer.accessToken.split(".");
    await expect(acceptToken(t, `${header}.${payload}.${otherSignature}`)).rejects.toThrow(
      "token rejected: bad signature",
    );
  });
});

describe("e2e: mirroring and commands", () => {
  test("the phone lists the mirrored session, reads it and drives it: prompt, stop, info", async () => {
    const { t, computer, phone } = await linked();
    const { hostId, sessionId, sessionDocId } = await mirrored(t, computer, phone);

    const row = (await phone.as.query(api.sessions.list, {})).find((s) => s.sessionId === sessionId);
    expect(row).toMatchObject({ online: true, deviceName: "E2E MacBook", unread: 1 });
    const page = await phone.as.query(api.sessions.events, {
      sessionDocId,
      paginationOpts: { numItems: 20, cursor: null },
    });
    expect(page.page.map((e) => [e.seq, e.text])).toEqual([
      [2, "Looking at the test now."],
      [1, "Why does the test flake?"],
    ]);
    await phone.as.mutation(api.sessions.markRead, { sessionDocId });
    await phone.as.mutation(api.sessions.watch, { sessionDocId });

    const clientId = crypto.randomUUID();
    const { commandId } = await phone.as.mutation(api.commands.sendPrompt, {
      sessionDocId,
      text: "Run it 20 times",
      clientId,
    });
    expect(
      await phone.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "Run it 20 times", clientId }),
    ).toEqual({ commandId });
    const inbox = await computer.as.query(api.bridge.inbox, { hostId });
    expect(inbox.commands.map((c) => [c.text, c.sessionId, c.fromKind])).toEqual([
      ["Run it 20 times", sessionId, "phone"],
    ]);
    expect(inbox.views.some((view) => view.sessionDocId === sessionDocId)).toBe(true);
    expect(await computer.as.mutation(api.bridge.claimCommand, { hostId, commandId })).toBe(true);
    expect(await computer.as.mutation(api.bridge.claimCommand, { hostId, commandId })).toBe(false);
    expect((await phone.as.query(api.commands.forSession, { sessionDocId }))[0]).toMatchObject({
      clientId,
      status: "delivered",
      mine: true,
    });
    await computer.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId,
      events: [{ key: "u2", kind: "user", text: "Run it 20 times", origin: "remote", commandId, at: Date.now() }],
    });
    await computer.as.mutation(api.bridge.upsertSession, { hostId, sessionId, fields: { status: "running" } });
    expect((await phone.as.query(api.sessions.get, { sessionDocId })).status).toBe("running");

    const { commandId: stopId } = await phone.as.mutation(api.commands.stop, { sessionDocId });
    expect((await computer.as.query(api.bridge.inbox, { hostId })).commands.map((c) => [c._id, c.type])).toEqual([
      [stopId, "cancel"],
    ]);
    await computer.as.mutation(api.bridge.claimCommand, { hostId, commandId: stopId });
    await computer.as.mutation(api.bridge.completeCommand, { hostId, commandId: stopId, status: "done" });
    await computer.as.mutation(api.bridge.completeCommand, { hostId, commandId, status: "done" });
    await computer.as.mutation(api.bridge.upsertSession, { hostId, sessionId, fields: { status: "idle" } });
    expect((await phone.as.query(api.commands.forSession, { sessionDocId }))[0]).toMatchObject({
      clientId,
      status: "done",
    });

    const { commandId: infoId } = await phone.as.mutation(api.commands.requestInfo, { sessionDocId });
    await computer.as.mutation(api.bridge.claimCommand, { hostId, commandId: infoId });
    await computer.as.mutation(api.bridge.completeCommand, {
      hostId,
      commandId: infoId,
      status: "done",
      result: {
        model: "grok-code",
        cwd: PROJECT,
        usage: { inputTokens: 1200, outputTokens: 300, costUsd: 0.01 },
        context: { used: 4000, window: 256000 },
      },
    });
    const info = await phone.as.query(api.commands.get, { commandId: infoId });
    expect(info?.result).toMatchObject({ model: "grok-code", usage: { inputTokens: 1200 } });
  });
});

describe("e2e: the catalog, projects and transcripts read from disk", () => {
  test("sessions on disk are listed by project, ordered by hand, and fetched when opened", async () => {
    const { t, computer, phone } = await linked();
    const { hostId, sessionId, sessionDocId } = await mirrored(t, computer, phone);
    const goneId = "0199e2e1-gone";
    await computer.as.mutation(api.bridge.upsertSession, {
      hostId,
      sessionId: goneId,
      fields: { title: "Deleted on the computer", cwd: PROJECT, status: "idle" },
    });
    await computer.as.mutation(api.bridge.closeSession, { hostId, sessionId: goneId });

    const begun = await computer.as.mutation(api.bridge.beginCatalog, { hostId });
    expect(begun?.syncId).toEqual(expect.any(String));
    expect(await computer.as.mutation(api.bridge.beginCatalog, { hostId })).toBeNull();
    const oldTime = Date.now() - 3 * DAY;
    const catOne = "0199e2e2-refactor";
    const catTwo = "0199e2e3-notes";
    await computer.as.mutation(api.bridge.catalogBatch, {
      hostId,
      syncId: begun!.syncId,
      sessions: [
        {
          sessionId,
          title: "Fix the flaky test",
          cwd: PROJECT,
          projectPath: PROJECT,
          createdAt: oldTime,
          lastActivityAt: oldTime,
        },
        {
          sessionId: catOne,
          title: "Old refactor",
          cwd: `${PROJECT}/crates/core`,
          projectPath: PROJECT,
          createdAt: oldTime,
          lastActivityAt: oldTime + 1000,
          model: "grok-code",
          preview: "Split the parser into two modules",
        },
        {
          sessionId: catTwo,
          title: "Notes",
          cwd: "/Users/e2e/other",
          projectPath: "/Users/e2e/other",
          createdAt: oldTime,
          lastActivityAt: oldTime,
        },
      ],
    });
    expect(
      await computer.as.mutation(api.bridge.finishCatalog, {
        hostId,
        syncId: begun!.syncId,
        sessionIds: [sessionId, catOne, catTwo],
      }),
    ).toEqual({ removed: 1 });
    expect(await computer.as.mutation(api.bridge.beginCatalog, { hostId })).toBeNull();

    let groups = await phone.as.query(api.sessions.groups, {});
    expect(groups.map((g) => [g.name, g.sessions.map((s) => s.sessionId)])).toEqual([
      ["project", [sessionId, catOne]],
      ["other", [catTwo]],
    ]);
    const [projectGroup, otherGroup] = groups;
    const catRow = projectGroup.sessions[1];
    expect(catRow).toMatchObject({ online: false, historyState: "none", preview: "Split the parser into two modules" });
    expect(projectGroup.sessions[0]).toMatchObject({ online: true, title: "Fix the flaky test" });

    await phone.as.mutation(api.sessions.reorderProjects, { keys: [otherGroup.key, projectGroup.key] });
    groups = await phone.as.query(api.sessions.groups, {});
    expect([groups.map((g) => g.key), groups.every((g) => g.placed)]).toEqual([
      [otherGroup.key, projectGroup.key],
      true,
    ]);
    await phone.as.mutation(api.sessions.reorderSessions, {
      projectKey: projectGroup.key,
      sessionDocIds: [catRow._id, sessionDocId],
    });
    groups = await phone.as.query(api.sessions.groups, {});
    expect(groups.find((g) => g.key === projectGroup.key)?.sessions[0]._id).toBe(catRow._id);
    await phone.as.mutation(api.sessions.resetOrder, { projectKey: projectGroup.key });
    expect(
      (await phone.as.query(api.sessions.groups, {})).find((g) => g.key === projectGroup.key)?.sessions[0]._id,
    ).toBe(sessionDocId);
    await phone.as.mutation(api.sessions.resetOrder, {});

    // Opening a session only on disk asks the computer for its transcript, once while a crok reads it.
    await phone.as.mutation(api.sessions.watch, { sessionDocId: catRow._id });
    const history = (await computer.as.query(api.bridge.inbox, { hostId })).commands.find((c) => c.type === "history");
    expect(history).toMatchObject({ sessionId: catOne, cwd: `${PROJECT}/crates/core` });
    expect((await phone.as.query(api.sessions.get, { sessionDocId: catRow._id })).historyState).toBe("requested");
    expect(await computer.as.mutation(api.bridge.claimCommand, { hostId, commandId: history!._id })).toBe(true);
    await phone.as.mutation(api.sessions.watch, { sessionDocId: catRow._id });
    expect((await computer.as.query(api.bridge.inbox, { hostId })).commands.some((c) => c.type === "history")).toBe(
      false,
    );
    await computer.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId: catRow._id,
      replace: true,
      events: [
        { key: "h-u1", kind: "user", text: "Split the parser", origin: "local", at: oldTime },
        { key: "h-a1", kind: "assistant", text: "Done: two modules.", at: oldTime + 500 },
      ],
      preview: "Done: two modules.",
      previewKind: "assistant",
    });
    await computer.as.mutation(api.bridge.completeCommand, { hostId, commandId: history!._id, status: "done" });
    const loaded = await phone.as.query(api.sessions.get, { sessionDocId: catRow._id });
    expect([loaded.historyState, loaded.lastActivityAt, loaded.unread]).toEqual(["ready", catRow.lastActivityAt, 0]);
    expect(
      (await phone.as.query(api.sessions.transcript, { sessionDocId: catRow._id })).events.map((e) => e.text),
    ).toEqual(["Done: two modules.", "Split the parser"]);
    await phone.as.mutation(api.sessions.watch, { sessionDocId: catRow._id });
    expect(await phone.as.query(api.commands.forSession, { sessionDocId: catRow._id })).toEqual([]);
  });
});

describe("e2e: sessions nobody runs", () => {
  async function onDisk() {
    const w = await linked();
    const { hostId, sessionDocId } = await mirrored(w.t, w.computer, w.phone);
    const begun = await w.computer.as.mutation(api.bridge.beginCatalog, { hostId });
    const catOne = "0199e2e2-refactor";
    await w.computer.as.mutation(api.bridge.catalogBatch, {
      hostId,
      syncId: begun!.syncId,
      sessions: [
        {
          sessionId: catOne,
          title: "Old refactor",
          cwd: `${PROJECT}/crates/core`,
          projectPath: PROJECT,
          createdAt: Date.now() - DAY,
          lastActivityAt: Date.now() - DAY,
        },
      ],
    });
    await w.computer.as.mutation(api.bridge.finishCatalog, {
      hostId,
      syncId: begun!.syncId,
      sessionIds: ["0199e2e0-flaky", catOne],
    });
    const catDoc = (await w.phone.as.query(api.sessions.list, {})).find((s) => s.sessionId === catOne)!._id;
    return { ...w, hostId, sessionDocId, catOne, catDoc };
  }

  test("a phone's prompt opens it on a crok that can; any device answers its permission request, once", async () => {
    const { computer, phone, hostId, catOne, catDoc } = await onDisk();
    expect(
      (
        await failure(
          phone.as.mutation(api.commands.sendPrompt, {
            sessionDocId: catDoc,
            text: "x",
            clientId: crypto.randomUUID(),
          }),
        )
      ).code,
    ).toBe("OFFLINE");
    const adoptHost = await crok(computer, "e2e-adopt", { canAdopt: true });
    const { commandId: adoptId } = await phone.as.mutation(api.commands.sendPrompt, {
      sessionDocId: catDoc,
      text: "Carry on with the parser",
      clientId: crypto.randomUUID(),
    });
    const offered = (await computer.as.query(api.bridge.inbox, { hostId: adoptHost })).commands.find(
      (c) => c._id === adoptId,
    );
    expect(offered).toMatchObject({ adopt: true, cwd: `${PROJECT}/crates/core` });
    expect((await computer.as.query(api.bridge.inbox, { hostId })).commands.some((c) => c._id === adoptId)).toBe(false);
    expect(await computer.as.mutation(api.bridge.claimCommand, { hostId: adoptHost, commandId: adoptId })).toBe(true);
    expect(await phone.as.query(api.sessions.get, { sessionDocId: catDoc })).toMatchObject({
      online: true,
      status: "running",
    });
    expect((await computer.as.query(api.bridge.inbox, { hostId: adoptHost })).hosted).toContain(catOne);

    await computer.as.mutation(api.bridge.setPending, {
      hostId: adoptHost,
      sessionId: catOne,
      pending: {
        id: "call_1#1",
        kind: "permission",
        title: "Run cargo test",
        detail: "cargo test",
        toolKind: "execute",
        options: [
          { optionId: "allow", name: "Allow", kind: "allow_once" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
        at: Date.now(),
      },
    });
    expect((await phone.as.query(api.sessions.get, { sessionDocId: catDoc })).pending).toMatchObject({
      title: "Run cargo test",
      options: [{}, {}],
    });
    expect(
      (
        await failure(
          phone.as.mutation(api.commands.answer, {
            sessionDocId: catDoc,
            interactionId: "call_0#9",
            optionId: "allow",
          }),
        )
      ).code,
    ).toBe("EXPIRED");
    const { commandId: answerId } = await phone.as.mutation(api.commands.answer, {
      sessionDocId: catDoc,
      interactionId: "call_1#1",
      optionId: "allow",
    });
    const answer = (await computer.as.query(api.bridge.inbox, { hostId: adoptHost })).commands.find(
      (c) => c._id === answerId,
    );
    expect(answer).toMatchObject({ type: "answer", interactionId: "call_1#1", text: "allow" });
    await computer.as.mutation(api.bridge.setPending, { hostId: adoptHost, sessionId: catOne });
    expect((await phone.as.query(api.sessions.get, { sessionDocId: catDoc })).pending).toBeNull();
    await computer.as.mutation(api.bridge.completeCommand, { hostId: adoptHost, commandId: adoptId, status: "done" });
    await computer.as.mutation(api.bridge.closeSession, { hostId: adoptHost, sessionId: catOne });

    // Info and Stop for a session nobody runs are settled by the relay.
    const { commandId: storedInfoId } = await phone.as.mutation(api.commands.requestInfo, { sessionDocId: catDoc });
    expect(await phone.as.query(api.commands.get, { commandId: storedInfoId })).toMatchObject({
      status: "done",
      result: { stored: true, cwd: `${PROJECT}/crates/core` },
    });
    const { commandId: waitingId } = await phone.as.mutation(api.commands.sendPrompt, {
      sessionDocId: catDoc,
      text: "later",
      clientId: crypto.randomUUID(),
    });
    await phone.as.mutation(api.commands.stop, { sessionDocId: catDoc });
    expect((await phone.as.query(api.commands.get, { commandId: waitingId }))?.status).toBe("failed");
  });

  test("a crok that drops off and comes back revives what it had open, not what it only listed", async () => {
    const { computer, phone, hostId, sessionDocId, catDoc } = await onDisk();
    const otherHost = await crok(computer, "e2e-b", { app: "desktop" });
    await computer.as.mutation(api.bridge.disconnect, { hostId });
    expect((await phone.as.query(api.sessions.get, { sessionDocId })).online).toBe(false);
    await computer.as.mutation(api.bridge.heartbeat, { hostId });
    expect((await phone.as.query(api.sessions.get, { sessionDocId })).online).toBe(true);
    expect((await phone.as.query(api.sessions.get, { sessionDocId: catDoc })).online).toBe(false);
    await computer.as.mutation(api.bridge.disconnect, { hostId: otherHost });
    const listed = async () => (await phone.as.query(api.devices.list, {})).find((d) => d._id === computer.deviceId);
    expect(await listed()).toMatchObject({ online: true, liveSessionCount: 1 });
    await computer.as.mutation(api.bridge.disconnect, { hostId });
    expect(await listed()).toMatchObject({ online: false, liveSessionCount: 0 });
  });
});

describe("e2e: a long catalog", () => {
  test("a crok that listed 600 sessions keeps the ones it runs; a listing drops at most 500 deleted ones", async () => {
    const { t, computer, phone } = await linked();
    const { hostId, sessionId } = await mirrored(t, computer, phone);
    const begun = await computer.as.mutation(api.bridge.beginCatalog, { hostId });
    await computer.as.mutation(api.bridge.finishCatalog, { hostId, syncId: begun!.syncId, sessionIds: [sessionId] });
    const fillerPath = "/Users/e2e/filler";
    const oldTime = Date.now() - 3 * DAY;
    const fillerIds = Array.from({ length: 600 }, (_, i) => `0199e2f0-${i}`);
    for (let i = 0; i < fillerIds.length; i += 100) {
      await computer.as.mutation(api.bridge.catalogUpdate, {
        hostId,
        syncId: begun!.syncId,
        sessions: fillerIds
          .slice(i, i + 100)
          .map((id) => ({
            sessionId: id,
            title: "Filler",
            cwd: fillerPath,
            projectPath: fillerPath,
            createdAt: oldTime,
            lastActivityAt: oldTime,
          })),
        removed: [],
      });
    }
    const lateId = "0199e2e4-late";
    await computer.as.mutation(api.bridge.upsertSession, {
      hostId,
      sessionId: lateId,
      fields: { title: "Opened after the listing", cwd: PROJECT, status: "idle" },
    });
    const hosted = (await computer.as.query(api.bridge.inbox, { hostId })).hosted;
    expect(hosted).toEqual(expect.arrayContaining([lateId, sessionId]));
    await computer.as.mutation(api.bridge.closeSession, { hostId, sessionId: lateId });

    vi.advanceTimersByTime(1000);
    expect(await phone.as.mutation(api.sessions.refresh, {})).toMatchObject({ asked: 1, offline: 0 });
    const relist = await computer.as.mutation(api.bridge.beginCatalog, { hostId });
    expect(
      await computer.as.mutation(api.bridge.finishCatalog, { hostId, syncId: relist!.syncId, sessionIds: [sessionId] }),
    ).toEqual({ removed: 500 });
    expect((await phone.as.query(api.sessions.groups, {})).some((g) => g.path === fillerPath)).toBe(true);
    vi.advanceTimersByTime(1000);
    await phone.as.mutation(api.sessions.refresh, {});
    const again = await computer.as.mutation(api.bridge.beginCatalog, { hostId });
    expect(
      await computer.as.mutation(api.bridge.finishCatalog, { hostId, syncId: again!.syncId, sessionIds: [sessionId] }),
    ).toEqual({ removed: 101 });
    expect((await phone.as.query(api.sessions.groups, {})).some((g) => g.path === fillerPath)).toBe(false);
  });
});

describe("e2e: offline and sign-out", () => {
  test("a computer signed out from the phone stops working at once", async () => {
    const { t, computer, phone } = await linked();
    const { hostId, sessionDocId } = await mirrored(t, computer, phone);
    await computer.as.mutation(api.bridge.disconnect, { hostId });
    expect((await phone.as.query(api.sessions.get, { sessionDocId })).online).toBe(false);
    expect(
      (
        await failure(
          phone.as.mutation(api.commands.sendPrompt, { sessionDocId, text: "hello?", clientId: crypto.randomUUID() }),
        )
      ).code,
    ).toBe("OFFLINE");
    const devices = await phone.as.query(api.devices.list, {});
    expect(devices.map((d) => [d.name, d.isCurrent])).toEqual([
      ["E2E iPhone", true],
      ["E2E MacBook", false],
    ]);
    await phone.as.mutation(api.devices.revoke, { deviceId: computer.deviceId });
    expect(await failure(t.mutation(api.deviceAuth.refresh, { refreshToken: computer.refreshToken }))).toMatchObject({
      code: "REVOKED",
    });
    // Its access token still verifies for the rest of its hour, but the relay refuses the device behind it.
    expect((await failure(computer.as.query(api.users.me, {}))).code).toBe("REVOKED");
    expect((await failure(computer.as.mutation(api.bridge.heartbeat, { hostId }))).code).toBe("REVOKED");
    // Its sessions leave the lists; the phone signs itself out.
    expect(await phone.as.query(api.sessions.list, {})).toEqual([]);
    await phone.as.mutation(api.sessions.remove, { sessionDocId });
    await t.mutation(api.deviceAuth.logout, { refreshToken: phone.refreshToken });
    expect((await failure(phone.as.query(api.users.me, {}))).code).toBe("REVOKED");
  });
});
