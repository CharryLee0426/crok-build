import { describe, expect, it } from "vitest";
import {
  addSession,
  applyProjectOrder,
  applyResetOrder,
  applySessionOrder,
  byActivity,
  moveItem,
  patchSession,
  pinnedFirst,
  removeSession,
  reorderWithin,
} from "@/lib/order";
import type { ProjectGroup, SessionRow } from "@/lib/types";
import { fakeArchived, fakeGroups } from "@/components/preview/fixtures";

/**
 * The main list's order rules (lib/order.ts), which the optimistic updates and the dev preview apply so a move shows at
 * once and matches what the relay sends next: reordering some items among others, pinned sessions first, resets, and
 * sessions leaving and joining their projects.
 */

const NOW = Date.UTC(2026, 5, 1, 12);
const ids = (group: ProjectGroup) => group.sessions.map((s) => s._id as string);

describe("reorderWithin", () => {
  it("puts the wanted items into the slots they hold, leaving the others in place", () => {
    expect(reorderWithin(["a", "X", "b", "Y", "c"], ["c", "a", "b"])).toEqual(["c", "X", "a", "Y", "b"]);
  });

  it("is a full reorder when every item is wanted", () => {
    expect(reorderWithin([1, 2, 3], [3, 1, 2])).toEqual([3, 1, 2]);
  });

  it("ignores wanted items the list does not have, but refuses a partial match", () => {
    const current = ["a", "b", "c"];
    expect(reorderWithin(current, ["b", "zzz", "a"])).toEqual(["b", "a", "c"]);
    expect(reorderWithin(current, ["b", "b"])).toBe(current);
  });

  it("leaves the list alone for nothing wanted", () => {
    expect(reorderWithin(["a", "b"], [])).toEqual(["a", "b"]);
  });
});

describe("moveItem", () => {
  it.each([
    [0, 2, ["b", "c", "a", "d"]],
    [3, 0, ["d", "a", "b", "c"]],
    [1, 1, ["a", "b", "c", "d"]],
    [0, 99, ["b", "c", "d", "a"]],
    [2, -5, ["c", "a", "b", "d"]],
  ])("from %d to %d", (from, to, expected) => {
    expect(moveItem(["a", "b", "c", "d"], from, to)).toEqual(expected);
  });

  it("returns the list unchanged for an index outside it", () => {
    const list = ["a", "b"];
    expect(moveItem(list, -1, 0)).toBe(list);
    expect(moveItem(list, 2, 0)).toBe(list);
  });
});

describe("pinnedFirst and byActivity", () => {
  const rows = [
    { id: "a", pinned: false, lastActivityAt: 5 },
    { id: "b", pinned: true, lastActivityAt: 1 },
    { id: "c", pinned: false, lastActivityAt: 9 },
    { id: "d", pinned: true, lastActivityAt: 3 },
  ];

  it("pinnedFirst keeps the order within pinned and unpinned", () => {
    expect(pinnedFirst(rows).map((r) => r.id)).toEqual(["b", "d", "a", "c"]);
  });

  it("byActivity sorts newest first within pinned and unpinned, without mutating", () => {
    const copy = [...rows];
    expect(byActivity(rows).map((r) => r.id)).toEqual(["d", "b", "c", "a"]);
    expect(rows).toEqual(copy);
  });
});

describe("applyProjectOrder", () => {
  it("moves the named projects and marks every project placed", () => {
    const groups = fakeGroups(NOW).map((g) => ({ ...g, placed: false }));
    const keys = groups.map((g) => g.key);
    const next = applyProjectOrder(groups, [keys[2], keys[0], keys[1]]);
    expect(next.map((g) => g.key)).toEqual([keys[2], keys[0], keys[1], ...keys.slice(3)]);
    expect(next.every((g) => g.placed)).toBe(true);
    expect(groups.every((g) => !g.placed)).toBe(true);
  });
});

describe("applySessionOrder", () => {
  it("reorders one project's sessions, pinned still leading", () => {
    const groups = fakeGroups(NOW);
    const web = groups[0];
    expect(ids(web)).toEqual(["s_web", "s_new_health", "s_web_react"]);
    const next = applySessionOrder(groups, web.key, ["s_web_react", "s_new_health", "s_web"]);
    expect(ids(next[0])).toEqual(["s_web", "s_web_react", "s_new_health"]);
    expect(next[1]).toBe(groups[1]);
  });

  it("leaves other projects untouched and ignores an unknown project", () => {
    const groups = fakeGroups(NOW);
    expect(applySessionOrder(groups, "nope", ["s_web"]).every((g, i) => g === groups[i])).toBe(true);
  });
});

describe("applyResetOrder", () => {
  it("re-sorts one project's sessions by activity, pinned first", () => {
    const groups = fakeGroups(NOW);
    const crok = groups[1];
    const shuffled = applySessionOrder(groups, crok.key, [...ids(crok)].reverse());
    const reset = applyResetOrder(shuffled, crok.key);
    expect(ids(reset[1])).toEqual(ids(crok));
    expect(reset[0]).toBe(shuffled[0]);
  });

  it("without a key, sorts the projects by activity and marks them unplaced", () => {
    const groups = fakeGroups(NOW);
    const reversed = [...groups].reverse();
    const reset = applyResetOrder(reversed);
    const activity = reset.map((g) => g.lastActivityAt);
    expect(activity).toEqual([...activity].sort((a, b) => b - a));
    expect(reset.every((g) => g.placed === false)).toBe(true);
  });
});

describe("patchSession", () => {
  it("pins a session and moves it ahead of the unpinned ones", () => {
    const groups = fakeGroups(NOW);
    const crok = groups[1];
    const last = ids(crok)[ids(crok).length - 1];
    const next = patchSession(groups, last, { pinned: true });
    expect(ids(next[1])[0]).toBe(last);
    expect(next[1].sessions[0].pinned).toBe(true);
    expect(next[0]).toBe(groups[0]);
  });

  it("changes unread or archived in place without reordering", () => {
    const groups = fakeGroups(NOW);
    const next = patchSession(groups, "s_docs", { unread: 0 });
    expect(ids(next[1])).toEqual(ids(groups[1]));
    expect(next[1].sessions.find((s) => s._id === "s_docs")?.unread).toBe(0);
    expect(groups[1].sessions.find((s) => s._id === "s_docs")?.unread).toBe(1);
  });

  it("returns the same groups for an unknown session", () => {
    const groups = fakeGroups(NOW);
    expect(patchSession(groups, "nope", { pinned: true }).every((g, i) => g === groups[i])).toBe(true);
  });
});

describe("removeSession", () => {
  it("takes the session out of its project", () => {
    const groups = fakeGroups(NOW);
    const next = removeSession(groups, "s_docs");
    expect(ids(next[1])).not.toContain("s_docs");
    expect(next).toHaveLength(groups.length);
  });

  it("drops a project with no sessions left", () => {
    const groups = fakeGroups(NOW);
    const settings = groups.find((g) => g.name === "settings-ui")!;
    expect(settings.sessions).toHaveLength(1);
    const next = removeSession(groups, settings.sessions[0]._id);
    expect(next.map((g) => g.key)).not.toContain(settings.key);
  });

  it("returns the same array for an unknown session", () => {
    const groups = fakeGroups(NOW);
    expect(removeSession(groups, "nope")).toBe(groups);
  });
});

describe("addSession", () => {
  it("puts an unarchived session at the top of its project's unpinned sessions", () => {
    const groups = fakeGroups(NOW);
    const [tokenizer] = fakeArchived(NOW);
    const next = addSession(groups, tokenizer);
    const crok = next.find((g) => g.key === tokenizer.projectKey)!;
    const pinned = crok.sessions.filter((s) => s.pinned).length;
    expect(crok.sessions[pinned]._id).toBe(tokenizer._id);
    expect(crok.sessions[pinned].archived).toBe(false);
  });

  it("raises the project's activity when the session is newer", () => {
    const groups = fakeGroups(NOW);
    const row: SessionRow = { ...fakeArchived(NOW)[0], lastActivityAt: NOW + 1000 };
    const crok = addSession(groups, row).find((g) => g.key === row.projectKey)!;
    expect(crok.lastActivityAt).toBe(NOW + 1000);
  });

  it("opens a project the list does not show yet, first", () => {
    const groups = fakeGroups(NOW);
    const deploy = fakeArchived(NOW)[1];
    const fresh = { ...deploy, projectKey: "dev_box:/home/me/new", projectPath: "/home/me/new", projectName: "new" };
    const next = addSession(groups, fresh);
    expect(next).toHaveLength(groups.length + 1);
    expect(next[0]).toMatchObject({
      key: "dev_box:/home/me/new",
      deviceId: fresh.deviceId,
      deviceName: fresh.deviceName,
      path: "/home/me/new",
      name: "new",
      placed: false,
      lastActivityAt: fresh.lastActivityAt,
    });
    expect(next[0].sessions.map((s) => s._id)).toEqual([fresh._id]);
  });

  it("ignores a session the list already has", () => {
    const groups = fakeGroups(NOW);
    expect(addSession(groups, groups[0].sessions[0])).toBe(groups);
  });
});
