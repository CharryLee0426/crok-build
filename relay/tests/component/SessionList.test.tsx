import { act, renderHook, screen } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeArchived, fakeGroups, fakeSession } from "@/components/preview/fixtures";
import { useErrorText, useOrderActions, useSessionActions, WorkingDots } from "@/components/SessionList";
import { ToastProvider } from "@/components/Toast";
import type { ProjectGroup, SessionDetail, SessionId, SessionRow } from "@/lib/types";
import { I18n, NOW, renderI18n } from "./helpers";

/**
 * The list's mutations (pin, archive, stop, mark read, reorder) and their optimistic updates: the change shows at once
 * in every loaded copy of the grouped list, the flat lists and the open session, the way Convex applies an update
 * to its local query results; a failure is a toast in the reader's language.
 */

type Entry = { args: Record<string, unknown>; value: unknown };

/** A stand-in for Convex's local query results, which the optimistic updates read and rewrite. */
const convex = vi.hoisted(() => ({
  queries: new Map<string, Entry[]>(),
  calls: [] as [string, Record<string, unknown>][],
  failures: new Map<string, unknown>(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName: nameOf } = await import("convex/server");
  const store = {
    getAllQueries: (query: unknown) => (convex.queries.get(nameOf(query as never)) ?? []).map((entry) => ({ ...entry })),
    getQuery: (query: unknown, args: Record<string, unknown> = {}) =>
      convex.queries.get(nameOf(query as never))?.find((entry) => JSON.stringify(entry.args) === JSON.stringify(args))?.value,
    setQuery: (query: unknown, args: Record<string, unknown>, value: unknown) => {
      const entries = convex.queries.get(nameOf(query as never)) ?? [];
      const entry = entries.find((e) => JSON.stringify(e.args) === JSON.stringify(args));
      if (entry) entry.value = value;
      else entries.push({ args, value });
      convex.queries.set(nameOf(query as never), entries);
    },
  };
  return {
    useMutation: (reference: unknown) => {
      const name = nameOf(reference as never);
      let update: ((localStore: typeof store, args: Record<string, unknown>) => void) | null = null;
      const mutate = (args: Record<string, unknown>) => {
        convex.calls.push([name, args]);
        update?.(store, args);
        return convex.failures.has(name) ? Promise.reject(convex.failures.get(name)) : Promise.resolve(null);
      };
      mutate.withOptimisticUpdate = (fn: typeof update) => {
        update = fn;
        return mutate;
      };
      return mutate;
    },
  };
});

const query = (name: string, args: Record<string, unknown> = {}) =>
  convex.queries.get(name)?.find((entry) => JSON.stringify(entry.args) === JSON.stringify(args))?.value;
const groupsNow = () => query("sessions:groups") as ProjectGroup[];
const listNow = (archived?: boolean) => query("sessions:list", archived === undefined ? {} : { archived }) as SessionRow[];
const detailNow = (id: string) => query("sessions:get", { sessionDocId: id }) as SessionDetail;
const ids = (rows: { _id: string }[]) => rows.map((row) => row._id);
const sid = (id: string) => id as SessionId;

/** The flat list as the relay sorts it: pinned first, then newest. */
const flat = (groups: ProjectGroup[]) =>
  groups
    .flatMap((g) => g.sessions)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.lastActivityAt - a.lastActivityAt);

const wrapper = ({ children }: { children: ReactNode }) => (
  <I18n>
    <ToastProvider>{children}</ToastProvider>
  </I18n>
);

/** Lets a rejected mutation reach its toast. */
const settle = () => act(async () => {});

let groups: ProjectGroup[];
let archived: SessionRow[];

beforeEach(() => {
  groups = fakeGroups(NOW);
  archived = fakeArchived(NOW);
  convex.queries.clear();
  convex.calls.length = 0;
  convex.failures.clear();
  convex.queries.set("sessions:groups", [{ args: {}, value: groups }]);
  convex.queries.set("sessions:list", [
    { args: {}, value: flat(groups) },
    { args: { archived: true }, value: archived },
  ]);
  const first = groups[0].sessions[0];
  convex.queries.set("sessions:get", [
    { args: { sessionDocId: first._id }, value: fakeSession(NOW, { _id: first._id, pinned: first.pinned, unread: 3 }) },
    { args: { sessionDocId: "elsewhere" }, value: fakeSession(NOW, { pinned: false }) },
  ]);
});

describe("useErrorText", () => {
  it("names offline, gone and unreachable, and a generic text for the rest", () => {
    const { result } = renderHook(() => useErrorText(), { wrapper });
    expect(result.current(new ConvexError({ code: "OFFLINE", message: "offline" }))).toBe(
      "This session isn't running on its computer right now.",
    );
    expect(result.current(new ConvexError({ code: "NOT_FOUND", message: "gone" }))).toBe("It no longer exists.");
    expect(result.current(new Error("Value does not match validator"))).toBe("It no longer exists.");
    expect(result.current(new TypeError("Failed to fetch"))).toBe(
      "Couldn't reach the relay. Check your connection and try again.",
    );
    expect(result.current(new ConvexError({ code: "FORBIDDEN", message: "no" }))).toBe("Something went wrong. Try again.");
  });

  it("speaks the reader's language", () => {
    const { result } = renderHook(() => useErrorText(), {
      wrapper: ({ children }) => (
        <I18n lang="de">
          <ToastProvider>{children}</ToastProvider>
        </I18n>
      ),
    });
    expect(result.current(new ConvexError({ code: "NOT_FOUND", message: "gone" }))).not.toBe("It no longer exists.");
  });
});

describe("WorkingDots", () => {
  it("is three dots hidden from screen readers", () => {
    const { container } = renderI18n(<WorkingDots />);
    const dots = container.querySelector(".typing-dots")!;
    expect(dots).toHaveAttribute("aria-hidden", "true");
    expect(dots.querySelectorAll("i")).toHaveLength(3);
  });
});

describe("useSessionActions", () => {
  it("pins a session everywhere at once: first in the flat list and its project, and in the open session", () => {
    const project = groups.find((g) => g.sessions.filter((s) => !s.pinned).length >= 2)!;
    const target = project.sessions.filter((s) => !s.pinned).at(-1)!;
    convex.queries.get("sessions:get")!.push({ args: { sessionDocId: target._id }, value: fakeSession(NOW, { _id: target._id, pinned: false }) });
    const { result } = renderHook(() => useSessionActions(), { wrapper });

    act(() => result.current.setPinned(target._id, true));
    expect(convex.calls).toEqual([["sessions:setPinned", { sessionDocId: target._id, pinned: true }]]);
    const pinnedRows = listNow().filter((row) => row.pinned);
    expect(ids(pinnedRows)).toContain(target._id);
    expect(listNow().findIndex((row) => !row.pinned)).toBe(pinnedRows.length);
    const after = groupsNow().find((g) => g.key === project.key)!;
    expect(after.sessions.find((s) => s._id === target._id)!.pinned).toBe(true);
    expect(after.sessions.findIndex((s) => !s.pinned)).toBe(after.sessions.filter((s) => s.pinned).length);
    expect(detailNow(target._id).pinned).toBe(true);
    // Other sessions, and the archived list, are untouched.
    expect(detailNow("elsewhere").pinned).toBe(false);
    expect(listNow(true)).toEqual(archived);
  });

  it("archives a session: out of the list and its project (unpinned), into the archived list", () => {
    const pinned = flat(groups).find((row) => row.pinned)!;
    convex.queries.get("sessions:get")!.push({ args: { sessionDocId: pinned._id }, value: fakeSession(NOW, { _id: pinned._id, pinned: true }) });
    const { result } = renderHook(() => useSessionActions(), { wrapper });

    act(() => result.current.setArchived(pinned._id, true));
    expect(ids(listNow())).not.toContain(pinned._id);
    expect(groupsNow().flatMap((g) => ids(g.sessions))).not.toContain(pinned._id);
    const moved = listNow(true).find((row) => row._id === pinned._id)!;
    expect(moved).toMatchObject({ archived: true, pinned: false });
    expect(listNow(true)).toHaveLength(archived.length + 1);
    expect(detailNow(pinned._id)).toMatchObject({ archived: true, pinned: false });
  });

  it("drops a project from the list with its last session", () => {
    const lonely = groups.find((g) => g.sessions.length === 1) ?? groups[0];
    const { result } = renderHook(() => useSessionActions(), { wrapper });
    for (const session of lonely.sessions) act(() => result.current.setArchived(session._id, true));
    expect(groupsNow().map((g) => g.key)).not.toContain(lonely.key);
  });

  it("unarchives a session back into its project and the list", () => {
    const back = archived[0];
    const { result } = renderHook(() => useSessionActions(), { wrapper });

    act(() => result.current.setArchived(back._id, false));
    expect(convex.calls).toEqual([["sessions:setArchived", { sessionDocId: back._id, archived: false }]]);
    expect(ids(listNow(true))).not.toContain(back._id);
    expect(listNow().find((row) => row._id === back._id)).toMatchObject({ archived: false });
    const project = groupsNow().find((g) => g.key === back.projectKey)!;
    expect(ids(project.sessions)).toContain(back._id);
  });

  it("marks sessions read in every copy, and keeps quiet when that fails", async () => {
    const target = groups[0].sessions[0];
    const other = groups.at(-1)!.sessions.at(-1)!;
    convex.failures.set("sessions:markRead", new TypeError("Failed to fetch"));
    const { result } = renderHook(() => useSessionActions(), { wrapper });

    act(() => result.current.markRead([target._id, other._id]));
    expect(convex.calls).toEqual([
      ["sessions:markRead", { sessionDocId: target._id }],
      ["sessions:markRead", { sessionDocId: other._id }],
    ]);
    for (const id of [target._id, other._id]) {
      expect(listNow().find((row) => row._id === id)!.unread).toBe(0);
      expect(groupsNow().flatMap((g) => g.sessions).find((row) => row._id === id)!.unread).toBe(0);
    }
    expect(detailNow(target._id).unread).toBe(0);
    await settle();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("leaves lists that are still loading alone", () => {
    convex.queries.set("sessions:list", [{ args: {}, value: undefined }]);
    convex.queries.set("sessions:groups", [{ args: {}, value: undefined }]);
    const { result } = renderHook(() => useSessionActions(), { wrapper });
    act(() => result.current.setPinned(sid("anything"), true));
    act(() => result.current.setArchived(sid("anything"), true));
    expect(listNow()).toBeUndefined();
    expect(groupsNow()).toBeUndefined();
  });

  it("stops a session, and says why when the relay refuses", async () => {
    const id = groups[0].sessions[0]._id;
    convex.failures.set("commands:stop", new ConvexError({ code: "OFFLINE", message: "offline" }));
    const { result } = renderHook(() => useSessionActions(), { wrapper });
    act(() => result.current.stop(id));
    expect(convex.calls).toEqual([["commands:stop", { sessionDocId: id }]]);
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("This session isn't running on its computer right now.");
  });

  it("toasts a failed pin or archive", async () => {
    convex.failures.set("sessions:setPinned", new ConvexError({ code: "NOT_FOUND", message: "gone" }));
    convex.failures.set("sessions:setArchived", new TypeError("Failed to fetch"));
    const { result } = renderHook(() => useSessionActions(), { wrapper });
    act(() => result.current.setPinned(sid("s_gone"), true));
    act(() => result.current.setArchived(sid("s_gone"), true));
    await settle();
    expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
      "It no longer exists.",
      "Couldn't reach the relay. Check your connection and try again.",
    ]);
  });
});

describe("useOrderActions", () => {
  it("reorders projects, and marks them as placed by hand", () => {
    const keys = groups.map((g) => g.key);
    const wanted = [...keys].reverse();
    const { result } = renderHook(() => useOrderActions(), { wrapper });
    act(() => result.current.reorderProjects(wanted));
    expect(convex.calls).toEqual([["sessions:reorderProjects", { keys: wanted }]]);
    expect(groupsNow().map((g) => g.key)).toEqual(wanted);
    expect(groupsNow().every((g) => g.placed)).toBe(true);
  });

  it("reorders a project's sessions", () => {
    const project = groups.find((g) => g.sessions.filter((s) => !s.pinned).length >= 2)!;
    const unpinned = ids(project.sessions.filter((s) => !s.pinned));
    const wanted = [...unpinned].reverse();
    const { result } = renderHook(() => useOrderActions(), { wrapper });
    act(() => result.current.reorderSessions(project.key, wanted));
    expect(convex.calls).toEqual([["sessions:reorderSessions", { projectKey: project.key, sessionDocIds: wanted }]]);
    const after = groupsNow().find((g) => g.key === project.key)!;
    expect(ids(after.sessions.filter((s) => !s.pinned))).toEqual(wanted);
    // The other projects keep their order.
    expect(groupsNow().filter((g) => g.key !== project.key)).toEqual(groups.filter((g) => g.key !== project.key));
  });

  it("resets the projects, or one project's sessions, to newest first", () => {
    const { result } = renderHook(() => useOrderActions(), { wrapper });
    act(() => result.current.resetOrder());
    expect(convex.calls.at(-1)).toEqual(["sessions:resetOrder", {}]);
    const activity = groupsNow().map((g) => g.lastActivityAt);
    expect(activity).toEqual([...activity].sort((a, b) => b - a));
    expect(groupsNow().some((g) => g.placed)).toBe(false);

    const project = groups.find((g) => g.sessions.length >= 2)!;
    act(() => result.current.resetOrder(project.key));
    expect(convex.calls.at(-1)).toEqual(["sessions:resetOrder", { projectKey: project.key }]);
    const sessions = groupsNow().find((g) => g.key === project.key)!.sessions;
    const unpinned = sessions.filter((s) => !s.pinned).map((s) => s.lastActivityAt);
    expect(unpinned).toEqual([...unpinned].sort((a, b) => b - a));
  });

  it("toasts a refused reorder", async () => {
    convex.failures.set("sessions:reorderProjects", new ConvexError({ code: "FORBIDDEN", message: "no" }));
    const { result } = renderHook(() => useOrderActions(), { wrapper });
    act(() => result.current.reorderProjects(["x"]));
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong. Try again.");
  });
});

// Keeps the mock honest: the names it keys on are the relay's own.
it("keys the stand-in store on the relay's function names", async () => {
  const { api } = await import("@/convex/_generated/api");
  expect([getFunctionName(api.sessions.groups), getFunctionName(api.sessions.list), getFunctionName(api.sessions.get)]).toEqual([
    "sessions:groups",
    "sessions:list",
    "sessions:get",
  ]);
});
