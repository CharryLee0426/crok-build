// The sidebar's folds and "Show N more" limits (macOS SidebarView.folderLimit and remoteFolderLimit).
import { describe, expect, it } from "vitest";
import {
  FOLDER_LIMIT, limitList, REMOTE_FOLDER_LIMIT, remoteComputerKey, remoteProjectKey, remoteSessionListKey, toggleFold,
} from "@shared/sidebar";

describe("sidebar limits", () => {
  it("matches the macOS folder limits", () => {
    expect(FOLDER_LIMIT).toBe(5);
    expect(REMOTE_FOLDER_LIMIT).toBe(3);
  });

  it("shows the first rows and counts the hidden ones until expanded", () => {
    const items = ["a", "b", "c", "d", "e"];
    expect(limitList(items, 3, false)).toEqual({ shown: ["a", "b", "c"], hidden: 2 });
    expect(limitList(items, 5, false)).toEqual({ shown: items, hidden: 0 });
    expect(limitList(items.slice(0, 2), 3, false)).toEqual({ shown: ["a", "b"], hidden: 0 });
    expect(limitList([], 3, false)).toEqual({ shown: [], hidden: 0 });
    expect(limitList(items, 3, true)).toEqual({ shown: items, hidden: 0 });
  });

  it("never reports a negative hidden count or slices past a negative limit", () => {
    expect(limitList(["a", "b"], 4, false)).toEqual({ shown: ["a", "b"], hidden: 0 });
    expect(limitList(["a", "b"], -1, false)).toEqual({ shown: [], hidden: 2 });
    expect(limitList(["a", "b"], 0, false)).toEqual({ shown: [], hidden: 2 });
  });
});

describe("sidebar folds", () => {
  it("toggles a key without changing the old set", () => {
    const empty: ReadonlySet<string> = new Set();
    const opened = toggleFold(empty, "a");
    expect([...empty]).toEqual([]);
    expect([...opened]).toEqual(["a"]);
    const closed = toggleFold(opened, "a");
    expect([...opened]).toEqual(["a"]);
    expect([...closed]).toEqual([]);
    expect([...toggleFold(opened, "b")].sort()).toEqual(["a", "b"]);
  });

  it("keeps computer, project and session-list keys apart", () => {
    const keys = [
      remoteComputerKey("d2"),
      remoteProjectKey("d2", "d2:/w/api"),
      remoteSessionListKey("d2", "d2:/w/api"),
      remoteProjectKey("d3", "d2:/w/api"),
      remoteProjectKey("d2", "d2:/w/web"),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("does not let colons in ids make two project folds collide", () => {
    expect(remoteProjectKey("a:b", "c")).not.toBe(remoteProjectKey("a", "b:c"));
    expect(remoteComputerKey("a:b")).not.toBe(remoteComputerKey("a"));
  });
});
