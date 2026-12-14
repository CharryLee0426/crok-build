import { describe, expect, it } from "vitest";
import {
  fakeArchived,
  fakeCards,
  fakeCommands,
  fakeComputers,
  fakeDevices,
  fakeEvents,
  fakeGroups,
  fakePending,
  fakeQuestionRequest,
  fakeSession,
  fakeStartingSession,
  FAKE_MODELS,
  FAKE_SLASH_COMMANDS,
} from "@/components/preview/fixtures";

/**
 * The dev preview's fixtures (components/preview/fixtures.ts) feed both the /preview gallery and the component tests,
 * so they must look like what the relay returns: unique ids, groups built the way `sessions:groups` builds them,
 * transcripts newest first. These checks keep the fixtures honest as the relay's shapes change.
 */

const NOW = Date.UTC(2026, 9, 27, 10, 0, 0);

describe("fakeGroups", () => {
  const groups = fakeGroups(NOW);

  it("groups every session under its computer and project", () => {
    expect(groups.length).toBeGreaterThanOrEqual(5);
    for (const group of groups) {
      expect(group.sessions.length).toBeGreaterThan(0);
      for (const row of group.sessions) {
        expect(row.projectKey).toBe(group.key);
        expect(row.deviceId).toBe(group.deviceId);
      }
    }
  });

  it("keeps project keys and session ids unique", () => {
    const keys = groups.map((g) => g.key);
    expect(new Set(keys).size).toBe(keys.length);
    const ids = groups.flatMap((g) => g.sessions.map((s) => s._id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("dates each group by its latest session", () => {
    for (const group of groups) {
      expect(group.lastActivityAt).toBe(Math.max(...group.sessions.map((s) => s.lastActivityAt)));
    }
  });

  it("includes an offline computer, a pinned session, and catalog sessions", () => {
    const rows = groups.flatMap((g) => g.sessions);
    expect(groups.some((g) => !g.deviceOnline)).toBe(true);
    expect(rows.some((r) => r.pinned)).toBe(true);
    expect(rows.some((r) => r.historyState === "none")).toBe(true);
  });

  it("is relative to the time it is given", () => {
    const later = fakeGroups(NOW + 1000);
    expect(later[0].lastActivityAt - groups[0].lastActivityAt).toBe(1000);
  });
});

describe("the other fixtures", () => {
  it("lists archived sessions as archived", () => {
    expect(fakeArchived(NOW).every((s) => s.archived)).toBe(true);
  });

  it("names every computer the groups use", () => {
    const computers = new Set(fakeComputers().map((c) => c._id));
    for (const group of fakeGroups(NOW)) expect(computers.has(group.deviceId)).toBe(true);
  });

  it("orders transcripts newest first with unique sequence numbers", () => {
    const events = fakeEvents(NOW);
    const seqs = events.map((e) => e.seq);
    expect(new Set(seqs).size).toBe(seqs.length);
    expect([...seqs].sort((a, b) => b - a)).toEqual(seqs);
  });

  it("applies session overrides", () => {
    const session = fakeSession(NOW, { title: "Other", status: "idle" });
    expect(session.title).toBe("Other");
    expect(session.status).toBe("idle");
    expect(session.models).toBe(FAKE_MODELS);
    expect(fakeStartingSession(NOW)).toMatchObject({ starting: true, online: false });
  });

  it("gives every model a unique id and each default level among its levels", () => {
    const ids = FAKE_MODELS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const model of FAKE_MODELS) {
      if (model.defaultEffort) expect(model.efforts.map((e) => e.id)).toContain(model.defaultEffort);
    }
  });

  it("keeps slash commands without their slash", () => {
    for (const command of FAKE_SLASH_COMMANDS) expect(command.name).not.toMatch(/^\//);
  });

  it("links pending prompts to their commands", () => {
    const commands = new Map(fakeCommands(NOW).map((c) => [c._id, c]));
    for (const pending of fakePending(NOW)) {
      if (pending.commandId) expect(commands.get(pending.commandId)?.clientId).toBe(pending.clientId);
    }
  });

  it("shows bot cards in every state", () => {
    expect(new Set(fakeCards(NOW).map((c) => c.state))).toEqual(new Set(["choosing", "applying", "done", "failed"]));
  });

  it("asks questions with options", () => {
    const request = fakeQuestionRequest(NOW);
    expect(request.questions?.length).toBe(2);
    expect(request.questions?.some((q) => q.multiSelect)).toBe(true);
  });

  it("marks only computers as computers and has one device of each kind at least", () => {
    const devices = fakeDevices(NOW);
    expect(devices.some((d) => d.kind === "computer")).toBe(true);
    expect(devices.some((d) => d.kind === "phone")).toBe(true);
    expect(devices.filter((d) => d.kind === "phone").every((d) => d.liveSessionCount === 0)).toBe(true);
  });
});
