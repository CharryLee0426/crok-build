// Ports ExtensionFeatureTests (saving /remember notes and choosing the memory store) from the macOS app.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { destination, inferMode, legacyFile, saveNote, v2Inbox } from "../../src/main/memory";

let home: string;
beforeEach(() => { home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "crok-memory-"))); });
afterEach(() => { fs.rmSync(home, { recursive: true, force: true }); });

const posix = process.platform !== "win32";

describe("legacy memory", () => {
  it("appends notes to the global MEMORY.md", () => {
    const file = saveNote("First note", "legacy", home);
    expect(file).toBe(path.join(home, "memory", "MEMORY.md"));
    expect(file).toBe(legacyFile(home));
    saveNote("Second\nwith body", "legacy", home);
    expect(fs.readFileSync(file, "utf8")).toBe("## First note\n\n## Second\n\nwith body");
  });

  it("starts an existing empty file without a blank line", () => {
    fs.mkdirSync(path.join(home, "memory"));
    fs.writeFileSync(legacyFile(home), "");
    saveNote("# Mine", "legacy", home);
    expect(fs.readFileSync(legacyFile(home), "utf8")).toBe("# Mine");
  });

  it("refuses an empty note", () => {
    expect(() => saveNote(" \n ", "legacy", home)).toThrow("Please provide a memory note.");
    expect(() => saveNote("", "v2", home)).toThrow("Please provide a memory note.");
    expect(fs.existsSync(legacyFile(home))).toBe(false);
  });

  it("has no size limit of its own", () => {
    saveNote("a".repeat(70_000), "legacy", home);
    expect(fs.statSync(legacyFile(home)).size).toBe(70_003);
  });
});

describe("memory v2", () => {
  it("publishes an immutable observation in the global inbox", () => {
    const file = saveNote("Prefer small PRs", "v2", home);
    const inbox = path.join(home, "memory-v2", "global", "observations", "_inbox");
    expect(path.dirname(file)).toBe(inbox);
    expect(v2Inbox(home)).toBe(inbox);
    expect(path.basename(file)).toMatch(/^remember-[A-Za-z0-9]{6}\.md$/);
    expect(fs.readFileSync(file, "utf8")).toBe("## Prefer small PRs");
    if (posix) expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(inbox), "the temporary file is removed after publishing").toEqual([path.basename(file)]);
    for (const scope of ["topics", "archive"]) expect(fs.existsSync(path.join(home, "memory-v2", "global", scope)), scope).toBe(true);
  });

  it("never overwrites an earlier note", () => {
    const files = new Set(Array.from({ length: 5 }, (_, i) => saveNote(`Note ${i}`, "v2", home)));
    expect(files.size).toBe(5);
    expect(fs.readdirSync(v2Inbox(home)).sort()).toEqual([...files].map((f) => path.basename(f)).sort());
  });

  it("refuses an observation over 64 KiB", () => {
    expect(() => saveNote("a".repeat(70_000), "v2", home)).toThrow("memory observation is 70003 bytes, exceeding the 65536-byte limit");
    expect(fs.existsSync(path.join(home, "memory-v2")), "nothing is created for a refused note").toBe(false);
    expect(saveNote("a".repeat(65_533), "v2", home), "exactly 64 KiB with the heading is accepted").toMatch(/remember-/);
  });

  it.skipIf(!posix)("refuses a symlinked scope and writes nothing through it", () => {
    const elsewhere = path.join(home, "elsewhere");
    fs.mkdirSync(elsewhere);
    fs.mkdirSync(path.join(home, "memory-v2"));
    fs.symlinkSync(elsewhere, path.join(home, "memory-v2", "global"));
    expect(() => saveNote("note", "v2", home)).toThrow(`symbolic links are not allowed: ${path.join(home, "memory-v2", "global")}`);
    expect(fs.readdirSync(elsewhere)).toEqual([]);
  });

  it.skipIf(!posix)("refuses a symlinked memory-v2 folder or inbox", () => {
    const elsewhere = path.join(home, "elsewhere");
    fs.mkdirSync(elsewhere);
    fs.symlinkSync(elsewhere, path.join(home, "memory-v2"));
    expect(() => saveNote("note", "v2", home)).toThrow("symbolic links are not allowed");
    expect(fs.readdirSync(elsewhere)).toEqual([]);
    fs.unlinkSync(path.join(home, "memory-v2"));

    fs.mkdirSync(path.join(home, "memory-v2", "global", "observations"), { recursive: true });
    fs.symlinkSync(elsewhere, path.join(home, "memory-v2", "global", "observations", "_inbox"));
    expect(() => saveNote("note", "v2", home)).toThrow("symbolic links are not allowed");
    expect(fs.readdirSync(elsewhere)).toEqual([]);
  });

  it("names where a note goes", () => {
    expect(destination("legacy", home)).toBe(legacyFile(home));
    expect(destination("v2", home)).toBe(v2Inbox(home) + path.sep);
  });
});

describe("choosing the store without a session listing", () => {
  it("follows `[memory_v2] enabled`, then the disk", () => {
    expect(inferMode(home, "")).toBe("legacy");
    expect(inferMode(home, "[memory_v2]\nenabled = true\n")).toBe("v2");
    expect(inferMode(home, "[memory_v2]\nenabled = false\n")).toBe("legacy");
    expect(inferMode(home, "enabled = true\n"), "a top-level key is not the table's").toBe("legacy");

    const state = path.join(home, "memory-v2", "global", "memory_state.sqlite");
    fs.mkdirSync(path.dirname(state), { recursive: true });
    fs.writeFileSync(state, "");
    expect(inferMode(home, ""), "a v2 database and no legacy notes").toBe("v2");
    expect(inferMode(home, "[memory_v2]\nenabled = false\n"), "the config wins over the disk").toBe("legacy");

    fs.mkdirSync(path.join(home, "memory"));
    fs.writeFileSync(legacyFile(home), "## Note");
    const now = Date.now() / 1000;
    fs.utimesSync(state, now - 100, now - 100);
    fs.utimesSync(legacyFile(home), now, now);
    expect(inferMode(home, ""), "legacy notes newer than the v2 database").toBe("legacy");
    fs.utimesSync(state, now + 100, now + 100);
    expect(inferMode(home, ""), "a v2 database newer than the legacy notes").toBe("v2");
  });
});
