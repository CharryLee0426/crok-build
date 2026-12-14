/**
 * Backend end to end, after scripts/commands-e2e.mjs: a phone starts sessions on a computer and steers them. The
 * computer publishes its models and slash commands; the phone starts a session with a model and thinking level, only a
 * crok that applies them is offered it, it claims, binds crok's own id and mirrors it like any other; a start that
 * fails stays listed with the reason and the next prompt tries again; Stop drops a start nobody picked up; a model
 * change for a session nobody runs opens it without a turn.
 */
import { describe, expect, test } from "vitest";
import { api } from "../../convex/_generated/api";
import { CURRENT_FEATURES, failure, newTest, signIn, useRelayEnv } from "./helpers";
import type { Actor } from "./helpers";
import { link } from "./e2e-harness";

useRelayEnv();

const PROJECT = "/Users/e2e/webapp";
const MODELS = [
  {
    id: "grok-4",
    name: "Grok 4",
    efforts: [
      { id: "low", name: "Low", value: "low" },
      { id: "high", name: "High", value: "high" },
    ],
    defaultEffort: "low",
  },
  { id: "grok-code-fast", name: "Grok Code Fast", efforts: [] },
];

async function connect(computer: Actor, instanceId: string, features: string[]) {
  const { hostId } = await computer.mutation(api.bridge.connect, {
    instanceId,
    app: "tui",
    appVersion: "crok e2e",
    pid: 1,
    canAdopt: true,
    features,
  });
  return hostId;
}

async function setup() {
  const t = newTest();
  const person = await signIn(t, "e2e-commands", { name: "E2E" });
  const computer = await link(t, person, "computer", "Studio");
  const idle = await link(t, person, "computer", "Idle laptop");
  const phone = await link(t, person, "phone", "Pixel");
  const hostId = await connect(computer.as, "current", CURRENT_FEATURES);
  await computer.as.mutation(api.bridge.setModels, { hostId, models: MODELS });
  return { t, person, computer, idle, phone, hostId };
}

describe("e2e: steering a running session", () => {
  test("model and thinking level from the phone; slash commands from the computer", async () => {
    const { computer, phone, hostId } = await setup();
    const { sessionDocId } = await computer.as.mutation(api.bridge.upsertSession, {
      hostId,
      sessionId: "s-1",
      fields: { title: "Web app", cwd: PROJECT, model: "grok-4", effort: "low", status: "idle" },
    });
    const detail = await phone.as.query(api.sessions.get, { sessionDocId });
    expect([detail.models?.length, detail.models?.[0].efforts.length, detail.starting]).toEqual([2, 2, false]);
    expect(await phone.as.query(api.devices.models, { deviceId: computer.deviceId })).toHaveLength(2);

    const { commandId } = await phone.as.mutation(api.commands.setConfig, {
      sessionDocId,
      configId: "model",
      value: "grok-code-fast",
    });
    const offered = (await computer.as.query(api.bridge.inbox, { hostId })).commands.find((c) => c._id === commandId);
    expect(offered).toMatchObject({ type: "config", configId: "model", text: "grok-code-fast", adopt: false });
    expect(await computer.as.mutation(api.bridge.claimCommand, { hostId, commandId })).toBe(true);
    await computer.as.mutation(api.bridge.completeCommand, {
      hostId,
      commandId,
      status: "done",
      result: { model: "grok-code-fast", effort: null },
    });
    await computer.as.mutation(api.bridge.upsertSession, {
      hostId,
      sessionId: "s-1",
      fields: { model: "grok-code-fast" },
    });
    expect(await phone.as.query(api.commands.get, { commandId })).toMatchObject({
      status: "done",
      result: { model: "grok-code-fast" },
    });
    // The current model has no thinking levels to pick from.
    expect(
      (
        await failure(
          phone.as.mutation(api.commands.setConfig, { sessionDocId, configId: "reasoning_effort", value: "high" }),
        )
      ).code,
    ).toBe("INVALID");
    expect(
      (await failure(phone.as.mutation(api.commands.setConfig, { sessionDocId, configId: "model", value: "gpt-9" })))
        .code,
    ).toBe("INVALID");

    expect(await phone.as.query(api.sessions.commands, { sessionDocId })).toEqual({ commands: [], source: "none" });
    await computer.as.mutation(api.bridge.setCommands, {
      hostId,
      sessionId: "s-1",
      commands: [
        { name: "compact", description: "Compress conversation history" },
        { name: "/review-pr", description: "Review a pull request", hint: "<number>" },
      ],
    });
    const own = await phone.as.query(api.sessions.commands, { sessionDocId });
    expect([own.source, own.commands.map((c) => [c.name, c.hint ?? null])]).toEqual([
      "session",
      [
        ["compact", null],
        ["review-pr", "<number>"],
      ],
    ]);
  });
});

describe("e2e: a session started from the phone", () => {
  test("only a crok that applies the chosen model opens it; it binds crok's id and is mirrored like any other", async () => {
    const { t, computer, idle, phone, hostId } = await setup();
    const noSetup = await connect(computer.as, "no-setup", ["create", "config", "catalog"]);
    const gitOnly = await connect(computer.as, "crok-2.0.1", ["create", "config", "git"]);
    expect(
      (
        await failure(
          phone.as.mutation(api.sessions.create, { deviceId: idle.deviceId, path: PROJECT, clientId: "x1" }),
        )
      ).code,
    ).toBe("OFFLINE");
    expect(
      (
        await failure(
          phone.as.mutation(api.sessions.create, { deviceId: computer.deviceId, path: "webapp", clientId: "x2" }),
        )
      ).code,
    ).toBe("INVALID");
    expect(
      (
        await failure(
          phone.as.mutation(api.sessions.create, { deviceId: phone.deviceId, path: PROJECT, clientId: "x3" }),
        )
      ).code,
    ).toBe("FORBIDDEN");
    expect(
      (
        await failure(
          phone.as.mutation(api.sessions.create, {
            deviceId: computer.deviceId,
            path: PROJECT,
            model: "grok-code-fast",
            effort: "high",
            clientId: "x4",
          }),
        )
      ).code,
    ).toBe("INVALID");

    const clientId = crypto.randomUUID();
    const created = await phone.as.mutation(api.sessions.create, {
      deviceId: computer.deviceId,
      path: PROJECT,
      text: "Add a login page",
      model: "grok-4",
      effort: "high",
      clientId,
    });
    expect(
      await phone.as.mutation(api.sessions.create, { deviceId: computer.deviceId, path: PROJECT, clientId }),
    ).toEqual(created);
    const row = (await phone.as.query(api.sessions.list, {})).find((s) => s._id === created.sessionDocId);
    expect(row).toMatchObject({
      starting: true,
      title: "Add a login page",
      status: "running",
      startedFrom: { kind: "phone", name: "Pixel" },
    });
    const ticks = await phone.as.query(api.commands.forSession, { sessionDocId: created.sessionDocId });
    expect(ticks[0]).toMatchObject({ type: "create", clientId, mine: true, status: "pending" });

    const offeredTo = async (host: typeof hostId) =>
      (await computer.as.query(api.bridge.inbox, { hostId: host })).commands.find((c) => c._id === created.commandId);
    expect(await offeredTo(hostId)).toMatchObject({
      type: "create",
      model: "grok-4",
      effort: "high",
      text: "Add a login page",
      cwd: PROJECT,
      adopt: false,
    });
    expect(await offeredTo(noSetup)).toBeUndefined();
    expect(await computer.as.mutation(api.bridge.claimCommand, { hostId: noSetup, commandId: created.commandId })).toBe(
      false,
    );
    expect(await offeredTo(gitOnly)).toBeDefined();
    // A catalog upload keeps a session that is not on the disk yet.
    const begun = await computer.as.mutation(api.bridge.beginCatalog, { hostId });
    await computer.as.mutation(api.bridge.finishCatalog, { hostId, syncId: begun!.syncId, sessionIds: [] });
    expect((await phone.as.query(api.sessions.get, { sessionDocId: created.sessionDocId })).starting).toBe(true);

    expect(await computer.as.mutation(api.bridge.claimCommand, { hostId, commandId: created.commandId })).toBe(true);
    expect(await phone.as.query(api.sessions.get, { sessionDocId: created.sessionDocId })).toMatchObject({
      online: true,
      starting: true,
    });
    const realId = "0199-real-crok-id";
    expect(
      await computer.as.mutation(api.bridge.bindSession, {
        hostId,
        sessionDocId: created.sessionDocId,
        sessionId: realId,
      }),
    ).toEqual({
      sessionDocId: created.sessionDocId,
      eventSeq: 0,
    });
    const upserted = await computer.as.mutation(api.bridge.upsertSession, {
      hostId,
      sessionId: realId,
      fields: { title: "Login page", status: "running" },
    });
    expect(upserted).toMatchObject({ sessionDocId: created.sessionDocId, created: false });
    await computer.as.mutation(api.bridge.pushEvents, {
      hostId,
      sessionDocId: created.sessionDocId,
      events: [
        {
          key: "u1",
          kind: "user",
          text: "Add a login page",
          origin: "remote",
          commandId: created.commandId,
          at: Date.now(),
        },
        { key: "a1", kind: "assistant", text: "On it.", at: Date.now() },
      ],
    });
    await computer.as.mutation(api.bridge.completeCommand, { hostId, commandId: created.commandId, status: "done" });
    const opened = await phone.as.query(api.sessions.get, { sessionDocId: created.sessionDocId });
    expect(opened).toMatchObject({
      starting: false,
      sessionId: realId,
      title: "Login page",
      model: "grok-4",
      effort: "high",
      online: true,
    });
    expect((await phone.as.query(api.commands.forSession, { sessionDocId: created.sessionDocId }))[0]).toMatchObject({
      status: "done",
    });
    void t;
  });

  test("a start that fails stays listed with the reason; the next prompt tries again; Stop drops it", async () => {
    const { computer, phone, hostId } = await setup();
    const created = await phone.as.mutation(api.sessions.create, {
      deviceId: computer.deviceId,
      path: "/nowhere",
      text: "Hi",
      clientId: "c-1",
    });
    await computer.as.mutation(api.bridge.claimCommand, { hostId, commandId: created.commandId });
    await computer.as.mutation(api.bridge.completeCommand, {
      hostId,
      commandId: created.commandId,
      status: "failed",
      error: "No such folder: /nowhere",
    });
    expect(await phone.as.query(api.sessions.get, { sessionDocId: created.sessionDocId })).toMatchObject({
      status: "error",
      online: false,
      starting: true,
    });
    const events = await phone.as.query(api.sessions.events, {
      sessionDocId: created.sessionDocId,
      paginationOpts: { numItems: 5, cursor: null },
    });
    expect(events.page.map((e) => [e.kind, e.text])).toEqual([["error", "No such folder: /nowhere"]]);

    const { commandId: retryId } = await phone.as.mutation(api.commands.sendPrompt, {
      sessionDocId: created.sessionDocId,
      text: "Try again",
      clientId: "c-2",
    });
    expect(
      (await computer.as.query(api.bridge.inbox, { hostId })).commands.find((c) => c._id === retryId),
    ).toMatchObject({ type: "create", cwd: "/nowhere" });
    const { commandId: stopId } = await phone.as.mutation(api.commands.stop, { sessionDocId: created.sessionDocId });
    expect((await phone.as.query(api.commands.get, { commandId: retryId }))?.status).toBe("failed");
    expect((await phone.as.query(api.commands.get, { commandId: stopId }))?.status).toBe("done");
    // The failed prompt goes again with Resend, as a start once more.
    await phone.as.mutation(api.commands.retry, { commandId: retryId });
    expect(
      (await computer.as.query(api.bridge.inbox, { hostId })).commands.find((c) => c._id === retryId),
    ).toMatchObject({ type: "create" });
  });

  test("a model change for a session nobody runs opens it there without a turn", async () => {
    const { computer, phone, hostId } = await setup();
    const { sessionDocId } = await computer.as.mutation(api.bridge.upsertSession, {
      hostId,
      sessionId: "closed",
      fields: { cwd: PROJECT, model: "grok-4" },
    });
    await computer.as.mutation(api.bridge.setCommands, {
      hostId,
      sessionId: "other",
      commands: [
        { name: "a", description: "" },
        { name: "b", description: "" },
      ],
    });
    await computer.as.mutation(api.bridge.closeSession, { hostId, sessionId: "closed" });
    const { commandId } = await phone.as.mutation(api.commands.setConfig, {
      sessionDocId,
      configId: "model",
      value: "grok-code-fast",
    });
    expect(
      (await computer.as.query(api.bridge.inbox, { hostId })).commands.find((c) => c._id === commandId),
    ).toMatchObject({ type: "config", adopt: true });
    await computer.as.mutation(api.bridge.claimCommand, { hostId, commandId });
    expect(await phone.as.query(api.sessions.get, { sessionDocId })).toMatchObject({ online: true, status: "idle" });
    const fallback = await phone.as.query(api.sessions.commands, { sessionDocId });
    expect([fallback.source, fallback.commands.length]).toEqual(["computer", 2]);
    await computer.as.mutation(api.bridge.disconnect, { hostId });
    expect(await phone.as.query(api.devices.models, { deviceId: computer.deviceId })).toBeNull();
    expect((await phone.as.query(api.sessions.get, { sessionDocId })).models).toBeNull();
  });
});
