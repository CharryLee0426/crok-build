// Comment-preserving edits to config.toml (macOS GrokConfig, GrokConfigTests) and the composer's
// permission mode from `[ui]` (ComposerPermissionMode, ComposerFeatureTests).
import { describe, expect, it } from "vitest";
import {
  configuredPermissionMode, PERMISSION_MODES, permissionNotification, readBool, readString, setBool, setString, unquote,
} from "@shared/config";

describe("setString and setBool", () => {
  it("replace only the value and keep comments and other tables", () => {
    const original = "# Crok settings\n[ui]\ntheme = \"groknight\" # mine\nvim_mode = true\n\n[models]\ndefault = \"grok-4\"\n";
    expect(setString(original, "theme", "grokday", "ui"))
      .toBe("# Crok settings\n[ui]\ntheme = \"grokday\" # mine\nvim_mode = true\n\n[models]\ndefault = \"grok-4\"\n");
  });

  it("add a key after the table's last statement, lined up with it, and not under the next table's comment", () => {
    const original = "[ui]\n  theme = \"auto\"\n\n# models follow\n[models]\ndefault = \"x\"";
    let result = setBool(original, "show_timestamps", false, "ui");
    expect(result).toBe("[ui]\n  theme = \"auto\"\n  show_timestamps = false\n\n# models follow\n[models]\ndefault = \"x\"");
    result = setString(result, "default_reasoning_effort", "high", "models");
    expect(result).toContain("[models]\ndefault = \"x\"\ndefault_reasoning_effort = \"high\"");
    result = setBool(result, "explore", false, "subagents.toggle");
    expect(result.endsWith("\n\n[subagents.toggle]\nexplore = false\n")).toBe(true);
    expect(readBool(result, "explore", "subagents.toggle")).toBe(false);
  });

  it("add the theme to [ui] the way /theme does (ExtrasFeatureTests)", () => {
    const original = "# mine\n[ui]\nshow_timestamps = false\n\n[models]\ndefault = \"grok-4\"\n";
    expect(setString(original, "theme", "groknight", "ui"))
      .toBe("# mine\n[ui]\nshow_timestamps = false\ntheme = \"groknight\"\n\n[models]\ndefault = \"grok-4\"\n");
  });

  it("keep CRLF files CRLF and read them", () => {
    const original = "[ui]\r\ntheme = \"auto\"\r\n";
    expect(readString(original, "theme", "ui")).toBe("auto");
    const result = setBool(setString(original, "theme", "tokyonight", "ui"), "vim_mode", true, "ui");
    expect(result).toBe("[ui]\r\ntheme = \"tokyonight\"\r\nvim_mode = true\r\n");
  });

  it("keep a byte order mark", () => {
    const result = setString("\uFEFF[ui]\ntheme = \"auto\"\n", "theme", "grokday", "ui");
    expect(result).toBe("\uFEFF[ui]\ntheme = \"grokday\"\n");
    expect(readString(result, "theme", "ui")).toBe("grokday");
  });

  it("start a file with the table when there is nothing yet", () => {
    expect(setString("", "theme", "auto", "ui")).toBe("[ui]\ntheme = \"auto\"\n");
    expect(setString("\n\n", "theme", "auto", "ui")).toBe("[ui]\ntheme = \"auto\"\n");
    expect(setString("top = 1\n", "theme", "auto", "ui")).toBe("top = 1\n\n[ui]\ntheme = \"auto\"\n");
  });

  it("escape quotes and backslashes, and read them back", () => {
    const text = setString("", "path", "C:\\Users\\me\\\"q\"", "harness");
    expect(text).toBe("[harness]\npath = \"C:\\\\Users\\\\me\\\\\\\"q\\\"\"\n");
    expect(readString(text, "path", "harness")).toBe("C:\\Users\\me\\\"q\"");
  });

  it("replace a value whose string holds a #, keeping the real comment", () => {
    const original = "[ui]\nnote = \"see #12\" # why\n";
    expect(readString(original, "note", "ui")).toBe("see #12");
    expect(setString(original, "note", "done", "ui")).toBe("[ui]\nnote = \"done\" # why\n");
  });

  it("leave a key of the same name in another table alone", () => {
    const original = "[agent]\nname = \"a\"\n\n[other]\nname = \"b\"\n";
    expect(setString(original, "name", "c", "other")).toBe("[agent]\nname = \"a\"\n\n[other]\nname = \"c\"\n");
    expect(readString(original, "name", "agent")).toBe("a");
  });

  it("does not take an array of tables for the table", () => {
    const original = "[[ui]]\ntheme = \"auto\"\n";
    expect(readString(original, "theme", "ui")).toBeNull();
  });
});

describe("readString and readBool", () => {
  const text = "top = \"level\"\n[ui]\ntheme = 'grokday'   # single quotes\nyolo = true\n\"quoted\" = \"k\"\n[memory_v2]\nenabled = false\n";

  it("read a key in a table or at the top level", () => {
    expect(readString(text, "top")).toBe("level");
    expect(readString(text, "theme", "ui")).toBe("grokday");
    expect(readString(text, "quoted", "ui")).toBe("k");
    expect(readString(text, "theme")).toBeNull();
    expect(readString(text, "missing", "ui")).toBeNull();
    expect(readString(text, "theme", "nope")).toBeNull();
  });

  it("read booleans and nothing else as booleans", () => {
    expect(readBool(text, "yolo", "ui")).toBe(true);
    expect(readBool(text, "enabled", "memory_v2")).toBe(false);
    expect(readBool(text, "theme", "ui")).toBeNull();
    expect(readBool("", "enabled", "memory_v2")).toBeNull();
  });

  it("unquote strips one pair of quotes and a trailing comment", () => {
    expect(unquote("\"a\" # c")).toBe("a");
    expect(unquote("'raw'")).toBe("raw");
    expect(unquote("42")).toBe("42");
    expect(unquote("\"he said \\\"hi\\\"\"")).toBe("he said \"hi\"");
  });
});

describe("configuredPermissionMode", () => {
  it("reads [ui] keys in the harness's precedence", () => {
    expect(configuredPermissionMode("[ui]\npermission_mode = \"auto\"\n")).toBe("auto");
    expect(configuredPermissionMode("[ui]\npermission_mode = \"default\"\n")).toBe("default");
    expect(configuredPermissionMode("[ui]\npermission_mode = \"bogus\"\n"), "an unknown mode is the safe one").toBe("ask");
    expect(configuredPermissionMode("[ui]\napproval_mode = \"always-approve\"\nyolo = false\n")).toBe("always-approve");
    expect(configuredPermissionMode("[ui]\napproval_mode = \"on-request\"\nyolo = true\n")).toBe("ask");
    expect(configuredPermissionMode("[ui]\nyolo = true\n")).toBe("always-approve");
    expect(configuredPermissionMode("[ui]\nyolo = false\n")).toBe("ask");
    expect(configuredPermissionMode("[ui]\ntheme = \"grokday\"\n")).toBeNull();
    expect(configuredPermissionMode("permission_mode = \"auto\"\n"), "only [ui] counts").toBeNull();
  });

  it("tells running harnesses with _x.ai/yolo_mode_changed's parameters", () => {
    expect(PERMISSION_MODES).toEqual(["default", "ask", "auto", "always-approve"]);
    expect(permissionNotification("always-approve")).toEqual({ yolo_mode: true, auto_mode: false, permission_mode: "always-approve" });
    expect(permissionNotification("auto")).toEqual({ yolo_mode: false, auto_mode: true, permission_mode: "auto" });
    expect(permissionNotification("ask")).toEqual({ yolo_mode: false, auto_mode: false, permission_mode: "ask" });
  });
});
