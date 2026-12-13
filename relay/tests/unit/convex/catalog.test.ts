/**
 * convex/lib/catalog.ts: when a Refresh still waits for a computer, and which sessions the end of a catalog upload
 * drops (the rules scripts/functions-check.mjs checks too).
 */
import { describe, expect, test } from "vitest";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import { droppable, refreshPending, refreshWanted, unlisted } from "../../../convex/lib/catalog";

function sync(fields: Partial<Doc<"catalogSyncs">>): Doc<"catalogSyncs"> {
  return {
    _id: "sync" as Id<"catalogSyncs">,
    _creationTime: 0,
    deviceId: "device" as Id<"devices">,
    hostId: "host" as Id<"hosts">,
    syncId: "s",
    startedAt: 1_000,
    ...fields,
  };
}

describe("refreshWanted", () => {
  test("only a refresh asked after the last upload began", () => {
    expect(refreshWanted(sync({}))).toBe(false);
    expect(refreshWanted(sync({ refreshAt: 999 }))).toBe(false);
    expect(refreshWanted(sync({ refreshAt: 1_000 }))).toBe(false);
    expect(refreshWanted(sync({ refreshAt: 1_001 }))).toBe(true);
  });
});

describe("refreshPending", () => {
  test("nothing pending without a refresh, or for one asked before `since`", () => {
    expect(refreshPending(sync({ finishedAt: 2_000 }), 500)).toBe(false);
    expect(refreshPending(sync({ refreshAt: 1_500, finishedAt: 2_000 }), 1_600)).toBe(false);
  });

  test("pending while no upload began after it", () => {
    expect(refreshPending(sync({ refreshAt: 1_500, finishedAt: 1_200 }), 1_500)).toBe(true);
  });

  test("pending while the upload that began after it runs, done once it finished", () => {
    expect(refreshPending(sync({ refreshAt: 1_500, startedAt: 1_600 }), 1_500)).toBe(true);
    expect(refreshPending(sync({ refreshAt: 1_500, startedAt: 1_600, finishedAt: 1_700 }), 1_500)).toBe(false);
  });
});

describe("droppable", () => {
  test("only offline sessions that are on the computer's disk", () => {
    expect(droppable({ online: false, sessionId: "0199" })).toBe(true);
    expect(droppable({ online: true, sessionId: "0199" })).toBe(false);
    expect(droppable({ online: false, sessionId: "pending:abc" })).toBe(false);
  });
});

describe("unlisted", () => {
  const row = (sessionId: string, extra: Partial<{ online: boolean; projectPath: string; cwd: string }> = {}) => ({
    sessionId,
    online: false,
    projectPath: "/p/a" as string | undefined,
    cwd: "/p/a",
    ...extra,
  });
  const sessions = [
    row("kept"),
    row("deleted-1"),
    row("running", { online: true, projectPath: "/p/run" }),
    row("pending:new", { projectPath: "/p/new" }),
    row("deleted-2", { projectPath: "/p/b" }),
    row("deleted-3", { projectPath: "", cwd: "/p/c" }),
  ];

  test("offline sessions the computer no longer lists go; running and starting ones stay with their projects", () => {
    const { gone, used } = unlisted(sessions, new Set(["kept"]), 500);
    expect(gone.map((s) => s.sessionId)).toEqual(["deleted-1", "deleted-2", "deleted-3"]);
    expect([...used].sort()).toEqual(["/p/a", "/p/new", "/p/run"]);
  });

  test("no more than the limit at once; what is left keeps its project (by cwd without one)", () => {
    const { gone, used } = unlisted(sessions, new Set(["kept"]), 2);
    expect(gone.map((s) => s.sessionId)).toEqual(["deleted-1", "deleted-2"]);
    expect(used.has("/p/c")).toBe(true);
    expect(used.has("/p/b")).toBe(false);
  });

  test("1,200 deleted sessions go 500 at a time", () => {
    const many = Array.from({ length: 1200 }, (_, i) => row(`gone-${i}`));
    expect(unlisted(many, new Set(), 500).gone).toHaveLength(500);
    const rest = many.slice(500);
    expect(unlisted(rest, new Set(), 500).gone).toHaveLength(500);
    expect(unlisted(rest.slice(500), new Set(), 500).gone).toHaveLength(200);
  });

  test("an empty listing with a limit of 0 drops nothing", () => {
    expect(unlisted(sessions, new Set(), 0).gone).toEqual([]);
  });
});
