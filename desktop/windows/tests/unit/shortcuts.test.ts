// Keyboard shortcuts: the macOS KeyboardShortcutsSheet with Cmd as Ctrl and Option as Alt, and the
// accelerator matching the window uses for menu actions.
import { describe, expect, it } from "vitest";
import { matchesAccelerator, menuAccelerators, menuActionFor, SHORTCUT_GROUPS, type KeyLike } from "@shared/shortcuts";

const key = (k: string, mods: Partial<Omit<KeyLike, "key">> = {}): KeyLike => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

describe("the shortcut table", () => {
  it("has the Mac sheet's groups and spells keys the Windows way", () => {
    expect(SHORTCUT_GROUPS.map((g) => g.title)).toEqual(["App", "Task", "Prompt", "Palette and lists", "Theme picker"]);
    const keys = SHORTCUT_GROUPS.flatMap((g) => g.entries.flatMap((e) => e.keys));
    expect(keys).not.toContain("Cmd");
    expect(keys).not.toContain("⌘");
    expect(keys).not.toContain("Option");
  });

  it("registers one accelerator per menu action, each unique and shown in the sheet", () => {
    const accelerators = menuAccelerators();
    const values = Object.values(accelerators);
    expect(new Set(values).size).toBe(values.length);
    expect(accelerators["new-task"]).toBe("CmdOrCtrl+N");
    expect(accelerators["command-palette"]).toBe("CmdOrCtrl+Shift+P");
    expect(accelerators.terminal).toBe("Ctrl+`");
    for (const group of SHORTCUT_GROUPS) for (const entry of group.entries) {
      if (!entry.accelerator) continue;
      // The sheet shows what the accelerator is: Ctrl, then Alt or Shift, then the key.
      const parts = entry.accelerator.replace("CmdOrCtrl", "Ctrl").split("+");
      expect(entry.keys.map((k) => k.toUpperCase()), entry.action).toEqual(parts.map((p) => p.toUpperCase()));
    }
  });
});

describe("matchesAccelerator", () => {
  it("takes Ctrl or the Windows key for Cmd", () => {
    expect(matchesAccelerator("CmdOrCtrl+N", key("n", { ctrlKey: true }))).toBe(true);
    expect(matchesAccelerator("CmdOrCtrl+N", key("n", { metaKey: true }))).toBe(true);
    expect(matchesAccelerator("CmdOrCtrl+N", key("n"))).toBe(false);
    expect(matchesAccelerator("Control+N", key("N", { ctrlKey: true }))).toBe(true);
    expect(matchesAccelerator("CommandOrControl+N", key("n", { ctrlKey: true }))).toBe(true);
  });

  it("wants exactly the modifiers it names", () => {
    expect(matchesAccelerator("CmdOrCtrl+N", key("n", { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(matchesAccelerator("CmdOrCtrl+Shift+O", key("O", { ctrlKey: true }))).toBe(false);
    expect(matchesAccelerator("CmdOrCtrl+Alt+P", key("p", { ctrlKey: true, altKey: true }))).toBe(true);
    expect(matchesAccelerator("CmdOrCtrl+Alt+P", key("p", { ctrlKey: true, altKey: true, shiftKey: true }))).toBe(false);
    expect(matchesAccelerator("Option+X", key("x", { altKey: true }))).toBe(true);
  });

  it("knows the physical key when Shift or Alt changes the character", () => {
    expect(matchesAccelerator("CmdOrCtrl+Shift+P", key("P", { ctrlKey: true, shiftKey: true, code: "KeyP" }))).toBe(true);
    expect(matchesAccelerator("CmdOrCtrl+Alt+P", key("π", { ctrlKey: true, altKey: true, code: "KeyP" }))).toBe(true);
    expect(matchesAccelerator("CmdOrCtrl+Alt+P", key("π", { ctrlKey: true, altKey: true, code: "KeyQ" }))).toBe(false);
    expect(matchesAccelerator("CmdOrCtrl+1", key("!", { ctrlKey: true, code: "Digit1" }))).toBe(true);
    // On a German keyboard Ctrl+/ is Ctrl+Shift+7; the Slash key itself still tells.
    expect(matchesAccelerator("CmdOrCtrl+/", key("-", { ctrlKey: true, code: "Slash" }))).toBe(true);
    expect(matchesAccelerator("CmdOrCtrl+,", key("<", { ctrlKey: true, code: "Comma" }))).toBe(true);
    expect(matchesAccelerator("CmdOrCtrl+.", key("ö", { ctrlKey: true, code: "Period" }))).toBe(true);
    expect(matchesAccelerator("Ctrl+`", key("^", { ctrlKey: true, code: "Backquote" }))).toBe(true);
    expect(matchesAccelerator("CmdOrCtrl+.", key(":", { ctrlKey: true, code: "Semicolon" }))).toBe(false);
  });
});

describe("menuActionFor", () => {
  it("finds the menu action a key event triggers", () => {
    expect(menuActionFor(key("n", { ctrlKey: true }))).toBe("new-task");
    expect(menuActionFor(key("O", { ctrlKey: true, shiftKey: true, code: "KeyO" }))).toBe("open-project");
    expect(menuActionFor(key("o", { ctrlKey: true, altKey: true, code: "KeyO" }))).toBe("toggle-overview");
    expect(menuActionFor(key("k", { ctrlKey: true }))).toBe("search-tasks");
    expect(menuActionFor(key("P", { ctrlKey: true, shiftKey: true, code: "KeyP" }))).toBe("command-palette");
    expect(menuActionFor(key("p", { ctrlKey: true, altKey: true, code: "KeyP" }))).toBe("plan-mode");
    expect(menuActionFor(key(".", { ctrlKey: true, code: "Period" }))).toBe("stop-turn");
    expect(menuActionFor(key("`", { ctrlKey: true, code: "Backquote" }))).toBe("terminal");
    expect(menuActionFor(key("j", { ctrlKey: true }))).toBe("toggle-side-panel");
    expect(menuActionFor(key("u", { ctrlKey: true }))).toBe("attach");
  });

  it("leaves keys without a menu entry to the window", () => {
    expect(menuActionFor(key("n"))).toBeNull();
    expect(menuActionFor(key("Enter"))).toBeNull();
    expect(menuActionFor(key("w", { ctrlKey: true })), "Ctrl+W closes a browser tab, not a menu item").toBeNull();
    expect(menuActionFor(key("v", { ctrlKey: true }))).toBeNull();
    expect(menuActionFor(key("Escape"))).toBeNull();
  });
});
