import { describe, expect, it } from "vitest";
import {
  computerList,
  fnv1a,
  forumSummary,
  groupUnread,
  lighten,
  nameInitials,
  resolveComputer,
  sessionInbox,
  sessionMatches,
  TOPIC_COLORS,
  topicColor,
  topicLetter,
  unreadIds,
} from "@/lib/computers";
import type { Computer } from "@/lib/computers";
import type { DeviceRow, ProjectGroup, SessionRow } from "@/lib/types";
import { fakeDevices, fakeGroups } from "@/components/preview/fixtures";

/**
 * Computers as accounts and projects as forums (lib/computers.ts): the rules the web shares with the phones — which
 * computers are listed and which one is shown, what a project's row says, the topic colours (the same FNV-1a hash on
 * every platform), and the Sessions page's search.
 */

const NOW = Date.UTC(2026, 5, 1, 12);

/** A fixture's fields with plain strings where the relay's types have branded ids and string unions. */
type Loose<T> = { [K in keyof T]?: T[K] extends infer V ? (V extends string ? string : V) : never };

function row(partial: Loose<SessionRow> & { _id: string }): SessionRow {
  return {
    sessionId: `sid-${partial._id}`,
    title: "Title",
    cwd: "/Users/me/code/app",
    model: null,
    gitBranch: null,
    usage: null,
    status: "idle",
    online: true,
    app: "tui",
    deviceId: "dev_a",
    deviceName: "A",
    deviceOnline: true,
    preview: null,
    previewKind: null,
    lastActivityAt: NOW,
    pinned: false,
    archived: false,
    unread: 0,
    plan: null,
    projectKey: "dev_a:/Users/me/code/app",
    projectPath: "/Users/me/code/app",
    projectName: "app",
    historyState: null,
    starting: false,
    startedFrom: null,
    ...partial,
  } as SessionRow;
}

function group(partial: Loose<ProjectGroup> & { deviceId: string; sessions: SessionRow[] }): ProjectGroup {
  return {
    key: `${partial.deviceId}:/p`,
    deviceName: partial.deviceId.toUpperCase(),
    deviceOnline: true,
    deviceLastSeenAt: null,
    path: "/p",
    name: "p",
    placed: false,
    lastActivityAt: Math.max(0, ...partial.sessions.map((s) => s.lastActivityAt)),
    ...partial,
  } as ProjectGroup;
}

function device(partial: Loose<DeviceRow> & { _id: string; createdAt: number }): DeviceRow {
  return {
    kind: "computer",
    name: partial._id,
    platform: "macOS",
    client: "crok",
    lastSeenAt: NOW,
    online: true,
    isCurrent: false,
    liveSessionCount: 0,
    ...partial,
  } as DeviceRow;
}

describe("groupUnread", () => {
  it("adds the rows' unread counts, ignoring negatives", () => {
    expect(groupUnread({ sessions: [row({ _id: "a", unread: 2 }), row({ _id: "b", unread: 3 }), row({ _id: "c", unread: -4 })] })).toBe(5);
    expect(groupUnread({ sessions: [] })).toBe(0);
  });
});

describe("computerList", () => {
  it("is empty while nothing has loaded", () => {
    expect(computerList(undefined, undefined)).toEqual([]);
  });

  it("lists linked computers in link order (ties by id), never phones, with their unread and activity", () => {
    const devices = [
      device({ _id: "dev_c", createdAt: 30 }),
      device({ _id: "dev_b", createdAt: 10 }),
      device({ _id: "dev_a", createdAt: 10, online: false, lastSeenAt: 5 }),
      device({ _id: "phone", createdAt: 1, kind: "phone" }),
    ];
    const groups = [
      group({ deviceId: "dev_a", sessions: [row({ _id: "1", unread: 2, lastActivityAt: 100 })] }),
      group({ deviceId: "dev_a", key: "dev_a:/q", sessions: [row({ _id: "2", unread: 1, lastActivityAt: 300 })] }),
    ];
    const list = computerList(devices, groups);
    expect(list.map((c) => c.id)).toEqual(["dev_a", "dev_b", "dev_c"]);
    expect(list[0]).toEqual({
      id: "dev_a",
      name: "dev_a",
      online: false,
      lastSeenAt: 5,
      createdAt: 10,
      unread: 3,
      lastActivityAt: 300,
    });
    expect(list[1]).toMatchObject({ unread: 0, lastActivityAt: 0 });
  });

  it("adds computers only the session list knows, most recently active first", () => {
    const groups = [
      group({ deviceId: "gone_old", deviceName: "Old", deviceOnline: false, sessions: [row({ _id: "1", lastActivityAt: 10 })] }),
      group({ deviceId: "gone_new", deviceName: "New", sessions: [row({ _id: "2", lastActivityAt: 50, unread: 4 })] }),
      group({ deviceId: "linked", sessions: [row({ _id: "3", lastActivityAt: 99 })] }),
    ];
    const list = computerList([device({ _id: "linked", createdAt: 1 })], groups);
    expect(list.map((c) => c.id)).toEqual(["linked", "gone_new", "gone_old"]);
    expect(list[1]).toEqual({
      id: "gone_new",
      name: "New",
      online: true,
      lastSeenAt: null,
      createdAt: null,
      unread: 4,
      lastActivityAt: 50,
    });
    expect(list[2]).toMatchObject({ name: "Old", online: false });
  });

  it("orders unknown computers with equal activity by id, and lists a duplicated device once", () => {
    const groups = [
      group({ deviceId: "z", sessions: [row({ _id: "1", lastActivityAt: 5 })] }),
      group({ deviceId: "y", sessions: [row({ _id: "2", lastActivityAt: 5 })] }),
    ];
    expect(computerList(undefined, groups).map((c) => c.id)).toEqual(["y", "z"]);
    const twice = [device({ _id: "d", createdAt: 1 }), device({ _id: "d", createdAt: 1 })];
    expect(computerList(twice, []).map((c) => c.id)).toEqual(["d"]);
  });

  it("matches the preview fixtures: three linked computers, phones left out", () => {
    const list = computerList(fakeDevices(NOW), fakeGroups(NOW));
    expect(list.map((c) => c.name)).toEqual(["dev-box", "MacBook Pro", "Mac Studio"]);
    expect(list.find((c) => c.name === "MacBook Pro")?.unread).toBe(3);
  });
});

describe("resolveComputer", () => {
  const computer = (id: string, lastActivityAt: number): Computer => ({
    id,
    name: id,
    online: true,
    lastSeenAt: null,
    createdAt: null,
    unread: 0,
    lastActivityAt,
  });

  it("keeps the remembered computer while it is listed", () => {
    expect(resolveComputer("b", [computer("a", 5), computer("b", 1)])).toBe("b");
  });

  it("otherwise picks the one active last", () => {
    expect(resolveComputer("gone", [computer("a", 5), computer("b", 9), computer("c", 0)])).toBe("b");
    expect(resolveComputer(null, [computer("a", 5), computer("b", 5)])).toBe("a");
  });

  it("otherwise the first, or none", () => {
    expect(resolveComputer(null, [computer("a", 0), computer("b", 0)])).toBe("a");
    expect(resolveComputer("x", [])).toBeNull();
  });
});

describe("forumSummary", () => {
  it("shows the three newest topics, the latest preview and the unread total", () => {
    const sessions = [
      row({ _id: "a", lastActivityAt: 1, unread: 1 }),
      row({ _id: "b", lastActivityAt: 4 }),
      row({ _id: "c", lastActivityAt: 3, unread: 2 }),
      row({ _id: "d", lastActivityAt: 2 }),
    ];
    const summary = forumSummary(group({ deviceId: "dev_a", sessions }));
    expect(summary.topics.map((s) => s._id)).toEqual(["b", "c", "d"]);
    expect(summary.latest?._id).toBe("b");
    expect(summary.unread).toBe(3);
    expect(summary.activity).toBe("none");
  });

  it("breaks activity ties by id", () => {
    const sessions = [row({ _id: "b", lastActivityAt: 1 }), row({ _id: "a", lastActivityAt: 1 })];
    expect(forumSummary(group({ deviceId: "d", sessions })).topics.map((s) => s._id)).toEqual(["a", "b"]);
  });

  it("prioritizes waiting over running, ignoring offline ones", () => {
    const running = [row({ _id: "a", status: "waiting" }), row({ _id: "b", status: "running" })];
    expect(forumSummary(group({ deviceId: "d", sessions: running })).activity).toBe("waiting");
    expect(forumSummary(group({ deviceId: "d", sessions: running, deviceOnline: false })).activity).toBe("none");
    const waiting = [row({ _id: "a", status: "waiting" }), row({ _id: "b", status: "running", online: false })];
    expect(forumSummary(group({ deviceId: "d", sessions: waiting })).activity).toBe("waiting");
    const offline = [row({ _id: "a", status: "waiting", online: false })];
    expect(forumSummary(group({ deviceId: "d", sessions: offline })).activity).toBe("none");
  });

  it("has no latest topic for an empty project", () => {
    expect(forumSummary(group({ deviceId: "d", sessions: [] }))).toEqual({ topics: [], latest: null, activity: "none", unread: 0 });
  });
});

describe("sessionInbox", () => {
  it("pulls decisions from every project and computer without modifying project order or counting work twice", () => {
    const groups = [
      group({ deviceId: "a", sessions: [
        row({ _id: "new", status: "waiting", lastActivityAt: 8, pinned: true, unread: 3 }),
        row({ _id: "streaming", status: "running", unread: 8 }),
        row({ _id: "failed", status: "error", online: false, starting: true }),
        row({ _id: "archived", status: "waiting", archived: true }),
        row({ _id: "read" }),
      ] }),
      group({ deviceId: "b", sessions: [
        row({ _id: "old", status: "waiting", lastActivityAt: 1 }),
        row({ _id: "stale", status: "waiting", online: false }),
        row({ _id: "starting", status: "running", online: false, starting: true, lastActivityAt: 3 }),
        row({ _id: "cancelled", status: "idle", online: false, starting: true }),
      ] }),
      group({ deviceId: "c", deviceOnline: false, sessions: [
        row({ _id: "offline", status: "waiting" }),
        row({ _id: "offline-run", status: "running" }),
        row({ _id: "delivered", unread: 5, lastActivityAt: 7 }),
        row({ _id: "later", unread: 2, lastActivityAt: 9 }),
      ] }),
    ];
    const original = structuredClone(groups);
    const inbox = sessionInbox(groups);
    expect(inbox.waiting.map((s) => s._id)).toEqual(["old", "new"]);
    expect(inbox.failed.map((s) => s._id)).toEqual(["failed"]);
    expect(inbox.results.map((s) => s._id)).toEqual(["later", "delivered"]);
    expect(inbox.running.map((s) => s._id)).toEqual(["streaming", "starting"]);
    expect(inbox.count).toBe(5);
    expect(groups).toEqual(original);
  });
});

describe("fnv1a and topic colours", () => {
  it("is the 32-bit FNV-1a of the UTF-8 bytes", () => {
    expect(fnv1a("")).toBe(0x811c9dc5);
    expect(fnv1a("a")).toBe(0xe40c292c);
    expect(fnv1a("foobar")).toBe(0xbf9cf968);
    expect(fnv1a("é")).not.toBe(fnv1a("e"));
  });

  it("gives every session one of the six colours, stably", () => {
    const ids = Array.from({ length: 60 }, (_, i) => `session_${i}`);
    const colors = new Set(ids.map(topicColor));
    for (const color of colors) expect(TOPIC_COLORS).toContain(color);
    expect(colors.size).toBe(6);
    expect(topicColor("s_web")).toBe(topicColor("s_web"));
    expect(topicColor("a")).toBe(TOPIC_COLORS[0xe40c292c % 6]);
  });
});

describe("topicLetter", () => {
  it.each([
    ["fix the build", "F"],
    ["  /health endpoint", "H"],
    ["42 things", "4"],
    ["émoji ✨", "É"],
    ["日本語", "日"],
    ["!!!", "·"],
    ["", "·"],
  ])("%j → %j", (title, letter) => {
    expect(topicLetter(title)).toBe(letter);
  });
});

describe("lighten", () => {
  it("mixes with white", () => {
    expect(lighten("#000000", 0)).toBe("#000000");
    expect(lighten("#000000", 1)).toBe("#ffffff");
    expect(lighten("#000000", 0.5)).toBe("#808080");
    expect(lighten("#6FB9F0", 0)).toBe("#6fb9f0");
    expect(lighten("#ff0000", 0.5)).toBe("#ff8080");
  });
});

describe("nameInitials", () => {
  it.each([
    ["crok-build", "CB"],
    ["MacBook Pro", "MP"],
    ["relay", "R"],
    ["dev box two", "DB"],
    ["élan vital", "ÉV"],
    ["--", "·"],
    ["", "·"],
  ])("%j → %j", (name, initials) => {
    expect(nameInitials(name)).toBe(initials);
  });
});

describe("sessionMatches", () => {
  const r = row({
    _id: "x",
    title: "Fix the Login",
    cwd: "/Users/me/code/web-app/packages/auth",
    projectName: "web-app",
    preview: "Running tests",
    model: "grok-4",
  });

  it("matches everything without a needle", () => {
    expect(sessionMatches(r, "")).toBe(true);
  });

  it.each(["login", "auth", "packages", "web-app", "running", "grok"])("finds %j (needles arrive lower-cased)", (needle) => {
    expect(sessionMatches(r, needle)).toBe(true);
  });

  it("does not match what is not there, and tolerates a missing preview and model", () => {
    expect(sessionMatches(r, "billing")).toBe(false);
    expect(sessionMatches(row({ _id: "y", preview: null, model: null }), "title")).toBe(true);
  });
});

describe("unreadIds", () => {
  it("lists the unread sessions of every project", () => {
    const groups = [
      { sessions: [row({ _id: "a", unread: 1 }), row({ _id: "b" })] },
      { sessions: [row({ _id: "c", unread: 5 })] },
    ];
    expect(unreadIds(groups)).toEqual(["a", "c"]);
    expect(unreadIds([])).toEqual([]);
  });
});
