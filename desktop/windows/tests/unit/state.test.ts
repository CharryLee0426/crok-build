// The saved desktop state (macOS Models.swift / AppStore): reading a state file leniently, the sidebar's
// task lists and order (SidebarTests, SidebarReorderTests) and the compact ages (RelativeTime.short).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLanguage } from "@shared/l10n";
import {
  abbreviatePath, compactAge, DEFAULT_TITLE, emptyState, isRemoteSession, normalizeState, pinnedTasks, projectName, projectTasks,
  readDate, REMOTE_PROJECT_ID, reorder, searchTasks, sortByOrder, titleFrom, type Conversation, type DesktopState,
} from "@shared/state";

const DAY = 86_400_000;

function task(id: string, projectID: string, title: string, updatedAt: number, extra: Partial<Conversation> = {}): Conversation {
  return { id, projectID, title, updatedAt, isArchived: false, isPinned: false, ...extra };
}

/** SidebarTests.makeStore: two projects and six tasks. */
function sidebarState(now: number): DesktopState {
  const state = emptyState();
  state.projects = [{ id: "app", path: "/tmp/grok-desktop" }, { id: "api", path: "/tmp/billing-api" }];
  state.selectedProjectID = "app";
  state.conversations = [
    task("t1", "app", "Oldest app task", now - 9 * DAY),
    task("t2", "api", "Fix invoice rounding", now - 3_600_000),
    task("t3", "app", "Render tables and math", now - 120_000),
    task("t4", "app", "Pinned design notes", now - 2 * DAY, { isPinned: true }),
    task("t5", "api", "Archived migration", now, { isArchived: true }),
    task("t6", "api", "Review webhook retries", now - 40 * DAY),
  ];
  return state;
}

describe("readDate", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("keeps milliseconds and converts Swift's seconds since 2001", () => {
    expect(readDate(1_790_000_000_000)).toBe(1_790_000_000_000);
    // JSONEncoder's default date strategy: seconds since 2001-01-01.
    expect(readDate(0)).toBe(978_307_200_000);
    expect(readDate(780_000_000.5)).toBe((780_000_000.5 + 978_307_200) * 1000);
    expect(readDate("2026-09-21T12:00:00Z")).toBe(Date.parse("2026-09-21T12:00:00Z"));
  });

  it("falls back to now for anything unreadable", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
    const now = Date.now();
    for (const value of [undefined, null, "yesterday", Number.NaN, Number.POSITIVE_INFINITY, {}, []]) expect(readDate(value)).toBe(now);
  });
});

describe("projectName and abbreviatePath", () => {
  it("names a project by its folder, with either separator and trailing slashes", () => {
    expect(projectName("/tmp/grok-desktop")).toBe("grok-desktop");
    expect(projectName("/tmp/billing-api/")).toBe("billing-api");
    expect(projectName("C:\\Users\\me\\Projects\\crok\\")).toBe("crok");
    expect(projectName("C:\\")).toBe("C:");
    expect(projectName("/")).toBe("/");
  });

  it("shows the home folder as ~, case-insensitively and with forward slashes", () => {
    expect(abbreviatePath("C:\\Users\\Me\\src\\app", "C:\\Users\\me")).toBe("~/src/app");
    expect(abbreviatePath("/home/me", "/home/me")).toBe("~");
    expect(abbreviatePath("/home/me/work", "/home/me")).toBe("~/work");
    expect(abbreviatePath("/home/meadow/work", "/home/me"), "a sibling that shares a prefix is not home").toBe("/home/meadow/work");
    expect(abbreviatePath("/srv/x", "")).toBe("/srv/x");
  });
});

describe("normalizeState", () => {
  it("reads anything that is not an object as an empty state", () => {
    for (const raw of [null, undefined, 42, "state", [1, 2]]) expect(normalizeState(raw)).toEqual(emptyState());
  });

  it("drops projects without a path and repeated ids", () => {
    const state = normalizeState({ projects: [{ id: "a", path: "/a" }, { id: "a", path: "/again" }, { id: "b" }, "junk", { path: "/c" }] });
    expect(state.projects.map((p) => p.path)).toEqual(["/a", "/c"]);
    expect(state.projects[1].id).toMatch(/\S/);
  });

  it("keeps tasks of known projects and of other computers, with defaults for missing fields", () => {
    const state = normalizeState({
      projects: [{ id: "p", path: "/p" }],
      conversations: [
        { id: "c1", projectID: "p", title: "Fix it", sessionID: "s1", updatedAt: 1_790_000_000_000, isPinned: true, isArchived: "yes", modelID: "m", reasoningID: 3 },
        { id: "c1", projectID: "p", title: "Duplicate" },
        { id: "c2", projectID: "gone", title: "Of a removed project" },
        { id: "c3", projectID: REMOTE_PROJECT_ID, sessionID: "relay:k1", updatedAt: 0, remote: { deviceID: "d2", deviceName: "Office PC", cwd: "/w/api" } },
        { id: "c4", projectID: "p", remote: { computer: "No device id" }, sideChat: "not a list", tokenUsage: [1] },
        "junk",
      ],
    });
    expect(state.conversations.map((c) => c.id)).toEqual(["c1", "c3", "c4"]);
    const [first, remote, bare] = state.conversations;
    expect(first).toMatchObject({ title: "Fix it", sessionID: "s1", isPinned: true, isArchived: false, modelID: "m", reasoningID: null });
    expect(remote.title).toBe(DEFAULT_TITLE);
    expect(remote.remote, "an older file names the computer deviceName").toEqual({ deviceID: "d2", computer: "Office PC", cwd: "/w/api" });
    expect(remote.updatedAt).toBe(978_307_200_000);
    expect(bare.remote, "a remote record needs its device").toBeNull();
    expect(bare.sideChat).toBeNull();
    expect(bare.tokenUsage).toBeNull();
    expect(bare.sessionID).toBeNull();
  });

  it("keeps selections, orders and folds only for what still exists", () => {
    const state = normalizeState({
      projects: [{ id: "p", path: "/p" }, { id: "q", path: "/q" }],
      conversations: [{ id: "c1", projectID: "p" }, { id: "c2", projectID: "q" }],
      selectedProjectID: "removed", selectedConversationID: "c9",
      selectedModelID: "grok-build", selectedReasoningID: 7,
      collapsedProjectIDs: ["q", "removed", 3],
      taskOrder: { p: ["c1", "c9", 4], removed: ["c2"], q: "not a list" },
      pinnedOrder: ["c2", "gone"],
      deletedSessionIDs: ["s1", 2, "s2"],
      modelCatalog: [{ id: "grok", name: "Grok" }, { name: "no id" }, "junk"],
      remoteModelCatalogs: { d2: [{ id: "other" }], d3: "junk" },
      startedHereSessionIDs: ["s3", null],
    });
    expect(state.selectedProjectID, "the first project when the saved one is gone").toBe("p");
    expect(state.selectedConversationID).toBeNull();
    expect(state.selectedModelID).toBe("grok-build");
    expect(state.selectedReasoningID).toBeNull();
    expect(state.collapsedProjectIDs).toEqual(["q"]);
    expect(state.taskOrder).toEqual({ p: ["c1"], q: [] });
    expect(state.pinnedOrder).toEqual(["c2"]);
    expect(state.deletedSessionIDs).toEqual(["s1", "s2"]);
    expect(state.modelCatalog.map((m) => m.id)).toEqual(["grok"]);
    expect(Object.keys(state.remoteModelCatalogs)).toEqual(["d2"]);
    expect(state.startedHereSessionIDs).toEqual(["s3"]);
  });

  it("selects the remote project and its tasks, which no project list holds", () => {
    const state = normalizeState({ conversations: [{ id: "r", projectID: REMOTE_PROJECT_ID }], selectedProjectID: REMOTE_PROJECT_ID, selectedConversationID: "r" });
    expect(state.selectedProjectID).toBe(REMOTE_PROJECT_ID);
    expect(state.selectedConversationID).toBe("r");
    expect(normalizeState({}).selectedProjectID, "no projects, nothing selected").toBeNull();
  });

  it("a state without orders still loads (SidebarReorderTests.testStateWithoutOrdersStillLoads)", () => {
    const state = normalizeState({ projects: [{ id: "p", path: "/p" }], conversations: [{ id: "c", projectID: "p", title: "T" }] });
    expect(state.taskOrder).toEqual({});
    expect(state.pinnedOrder).toEqual([]);
    expect(projectTasks(state, "p").map((c) => c.id)).toEqual(["c"]);
  });
});

describe("task lists", () => {
  const now = Date.parse("2026-12-15T10:00:00Z");

  it("lists a folder's unarchived tasks newest first; pins have their own list", () => {
    const state = sidebarState(now);
    // On Windows a pinned task leaves its folder for the Pinned list.
    expect(projectTasks(state, "app").map((c) => c.title)).toEqual(["Render tables and math", "Oldest app task"]);
    expect(projectTasks(state, "api").map((c) => c.title)).toEqual(["Fix invoice rounding", "Review webhook retries"]);
    expect(pinnedTasks(state).map((c) => c.title)).toEqual(["Pinned design notes"]);
    expect(projectTasks(state, "api", true).map((c) => c.title)).toEqual(["Archived migration"]);
  });

  it("puts tasks the user has not placed first, newest first, then the dragged order", () => {
    const tasks = [task("a", "p", "A", 1), task("b", "p", "B", 2), task("c", "p", "C", 3), task("d", "p", "D", 4)];
    expect(sortByOrder(tasks).map((t) => t.id)).toEqual(["d", "c", "b", "a"]);
    expect(sortByOrder(tasks, []).map((t) => t.id)).toEqual(["d", "c", "b", "a"]);
    expect(sortByOrder(tasks, ["a", "c", "gone"]).map((t) => t.id)).toEqual(["d", "b", "a", "c"]);
  });

  it("follows the dragged order in folders and in Pinned, not in the archive", () => {
    const state = sidebarState(now);
    state.taskOrder.app = ["t1", "t3"];
    state.pinnedOrder = ["t4"];
    expect(projectTasks(state, "app").map((c) => c.id)).toEqual(["t1", "t3"]);
    state.taskOrder.api = ["t5", "t2"];
    expect(projectTasks(state, "api", true).map((c) => c.id), "the archive is newest first").toEqual(["t5"]);
    expect(pinnedTasks(state).map((c) => c.id)).toEqual(["t4"]);
  });

  it("moves a task to a slot, clamped to the list", () => {
    expect(reorder(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
    expect(reorder(["a", "b", "c"], "a", 2)).toEqual(["b", "c", "a"]);
    expect(reorder(["a", "b", "c"], "b", 99)).toEqual(["a", "c", "b"]);
    expect(reorder(["a", "b", "c"], "b", -3)).toEqual(["b", "a", "c"]);
    expect(reorder(["a", "b"], "new", 1), "a task not yet in the order is placed").toEqual(["a", "new", "b"]);
    expect(reorder(["a", "b", "c"], "b", 1), "the same slot keeps the order").toEqual(["a", "b", "c"]);
  });

  it("searches titles and project folders across projects, newest first", () => {
    const state = sidebarState(now);
    expect(searchTasks(state, "  ")).toEqual([]);
    expect(searchTasks(state, "INVOICE").map((c) => c.title)).toEqual(["Fix invoice rounding"]);
    expect(searchTasks(state, "billing").map((c) => c.title)).toEqual(["Archived migration", "Fix invoice rounding", "Review webhook retries"]);
    expect(searchTasks(state, "zzz")).toEqual([]);
  });
});

describe("titleFrom", () => {
  it("takes the first line, at most 64 characters", () => {
    expect(titleFrom("  Fix the login redirect  \nwith details")).toBe("Fix the login redirect");
    expect(titleFrom("first\r\nsecond")).toBe("first");
    expect(titleFrom("   \n  ")).toBe(DEFAULT_TITLE);
    const exactly = "x".repeat(64);
    expect(titleFrom(exactly)).toBe(exactly);
    const title = titleFrom("word ".repeat(20));
    expect(title).toBe("word ".repeat(12) + "wor…");
    expect(title.length).toBe(64);
    // A cut that lands after a space does not leave it before the ellipsis.
    expect(titleFrom("abcd ".repeat(12) + "ab " + "x".repeat(20))).toBe("abcd ".repeat(12) + "ab…");
  });
});

describe("compactAge (RelativeTime.short)", () => {
  beforeEach(() => { setLanguage("en"); });
  afterEach(() => { setLanguage("auto"); });
  const now = Date.parse("2026-12-15T10:00:00Z");
  const ago = (ms: number) => now - ms;

  it("is compact, like the macOS sidebar", () => {
    expect(compactAge(ago(20_000), now)).toBe("now");
    expect(compactAge(ago(5 * 60_000), now)).toBe("5m");
    expect(compactAge(ago(3 * 3_600_000), now)).toBe("3h");
    expect(compactAge(ago(2 * DAY), now)).toBe("2d");
    expect(compactAge(ago(15 * DAY), now)).toBe("2w");
    expect(compactAge(ago(70 * DAY), now)).toBe("2mo");
    expect(compactAge(ago(800 * DAY), now)).toBe("2y");
  });

  it("switches units at the macOS boundaries", () => {
    expect(compactAge(ago(59_999), now)).toBe("now");
    expect(compactAge(ago(60_000), now)).toBe("1m");
    expect(compactAge(ago(7 * DAY - 1), now)).toBe("6d");
    expect(compactAge(ago(7 * DAY), now)).toBe("1w");
    expect(compactAge(ago(30 * DAY - 1), now)).toBe("4w");
    expect(compactAge(ago(30 * DAY), now)).toBe("1mo");
    expect(compactAge(ago(365 * DAY - 1), now)).toBe("12mo");
    expect(compactAge(ago(365 * DAY), now)).toBe("1y");
    expect(compactAge(now + 60_000, now), "a date in the future is now").toBe("now");
  });

  it("follows the interface language", () => {
    setLanguage("zh-Hans");
    expect(compactAge(ago(20_000), now)).toBe("刚刚");
    expect(compactAge(ago(3_600_000), now)).toBe("1小时");
    expect(compactAge(ago(9 * 3_600_000), now)).toBe("9小时");
    expect(compactAge(ago(6 * DAY), now)).toBe("6天");
    expect(compactAge(ago(8 * DAY), now)).toBe("1周");
    setLanguage("ja");
    expect(compactAge(ago(6 * DAY), now)).toBe("6日");
    setLanguage("de");
    expect(compactAge(ago(3 * 3_600_000), now)).toBe("3 Std");
  });
});

describe("isRemoteSession", () => {
  it("recognises relay ids only", () => {
    expect(isRemoteSession("relay:k1")).toBe(true);
    expect(isRemoteSession("k1")).toBe(false);
    expect(isRemoteSession(null)).toBe(false);
    expect(isRemoteSession(undefined)).toBe(false);
  });
});
