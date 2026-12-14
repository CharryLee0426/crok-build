/**
 * convex/lib/projects.ts, the pure parts: project keys and names, and the ordering rules of the session list. The
 * parts that read the database (ensureProject, inferProjectPath, buildGroups) are covered in tests/convex/lib.test.ts.
 */
import { describe, expect, test } from "vitest";
import type { Doc, Id } from "../../../convex/_generated/dataModel";
import {
  MAX_LIST,
  parseProjectKey,
  projectKey,
  projectName,
  reorderWithin,
  sessionProjectPath,
  sortSessions,
} from "../../../convex/lib/projects";

describe("project keys", () => {
  test("a key is the device id and the path, and parses back", () => {
    const key = projectKey("device1" as Id<"devices">, "/Users/ada/src/app");
    expect(key).toBe("device1:/Users/ada/src/app");
    expect(parseProjectKey(key)).toEqual({ deviceId: "device1", path: "/Users/ada/src/app" });
  });

  test("a Windows path keeps its colon (device ids hold none)", () => {
    expect(parseProjectKey(projectKey("dev", "C:\\src\\app"))).toEqual({ deviceId: "dev", path: "C:\\src\\app" });
  });

  test("malformed keys", () => {
    expect(parseProjectKey("no-colon")).toBeNull();
    expect(parseProjectKey(":/path")).toBeNull();
    expect(parseProjectKey("device:")).toBeNull();
    expect(parseProjectKey("")).toBeNull();
  });
});

describe("projectName", () => {
  test.each([
    ["/Users/ada/src/app", "app"],
    ["/Users/ada/src/app/", "app"],
    ["/Users/ada/src/app///", "app"],
    ["C:\\src\\crok", "crok"],
    ["C:\\src\\crok\\", "crok"],
    ["/", "/"],
    ["", "/"],
    ["relative", "relative"],
  ])("%s is %s", (path, name) => {
    expect(projectName(path)).toBe(name);
  });
});

describe("sessionProjectPath", () => {
  test("the computer's project, else the folder, else the root", () => {
    expect(sessionProjectPath({ projectPath: "/p", cwd: "/p/sub" })).toBe("/p");
    expect(sessionProjectPath({ projectPath: undefined, cwd: "/p/sub" })).toBe("/p/sub");
    expect(sessionProjectPath({ projectPath: "", cwd: "" })).toBe("/");
  });
});

function session(id: string, fields: Partial<Doc<"sessions">> = {}): Doc<"sessions"> {
  return { _id: id, lastActivityAt: 0, ...fields } as Doc<"sessions">;
}

describe("sortSessions", () => {
  test("pinned first, then unplaced newest first, then placed by position", () => {
    const sorted = sortSessions([
      session("placed-2", { position: 2, lastActivityAt: 900 }),
      session("old", { lastActivityAt: 100 }),
      session("placed-0", { position: 0, lastActivityAt: 50 }),
      session("pinned-old", { pinned: true, lastActivityAt: 1 }),
      session("new", { lastActivityAt: 500 }),
      session("pinned-placed", { pinned: true, position: 0, lastActivityAt: 2 }),
    ]);
    expect(sorted.map((s) => s._id)).toEqual(["pinned-old", "pinned-placed", "new", "old", "placed-0", "placed-2"]);
  });

  test("equal positions fall back to activity; the input is left as it was", () => {
    const input = [session("a", { position: 1, lastActivityAt: 1 }), session("b", { position: 1, lastActivityAt: 2 })];
    expect(sortSessions(input).map((s) => s._id)).toEqual(["b", "a"]);
    expect(input.map((s) => s._id)).toEqual(["a", "b"]);
  });
});

describe("reorderWithin", () => {
  test("the wanted items take the places they held, the others stay", () => {
    expect(reorderWithin(["a1", "b1", "a2", "b2", "a3"], ["a3", "a1", "a2"])).toEqual(["a3", "b1", "a1", "b2", "a2"]);
  });

  test("a full new order is that order", () => {
    expect(reorderWithin([1, 2, 3], [3, 2, 1])).toEqual([3, 2, 1]);
  });

  test("unknown items are ignored when the known ones fill their places", () => {
    expect(reorderWithin(["a", "b", "c"], ["c", "zzz", "a"])).toEqual(["c", "b", "a"]);
  });

  test("a duplicate in the wanted list leaves the order unchanged", () => {
    expect(reorderWithin(["a", "b", "c"], ["b", "b", "a"])).toEqual(["a", "b", "c"]);
  });

  test("an empty request changes nothing", () => {
    expect(reorderWithin(["a", "b"], [])).toEqual(["a", "b"]);
  });
});

test("the list reads at most 2,000 sessions", () => {
  expect(MAX_LIST).toBe(2000);
});
