// Folder listings, text previews and `@` mention search the renderer asks the main process for.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { list, readText, searchFiles, stat } from "../../src/main/files";

let root: string;
const write = (relative: string, content: string | Buffer = "") => {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
};
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "crok-files-"))); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const posix = process.platform !== "win32";

describe("stat", () => {
  it("describes the files that exist and skips the rest", async () => {
    const file = write("a.txt", "hello");
    const stats = await stat([file, path.join(root, "missing.txt"), root]);
    expect(stats).toHaveLength(2);
    expect(stats[0]).toMatchObject({ path: file, name: "a.txt", isDirectory: false, size: 5 });
    expect(stats[0]!.modified).toBeGreaterThan(0);
    expect(stats[1]).toMatchObject({ path: root, name: path.basename(root), isDirectory: true });
    expect(await stat([])).toEqual([]);
    expect((await stat(["/"]))[0]?.name, "the root keeps its path as its name").toBe("/");
  });
});

describe("folder listings", () => {
  it("lists folders first, then files, by name regardless of case, hiding build and VCS folders", async () => {
    write("b.txt", "12");
    write("A.md", "1");
    write("c/inner.txt");
    write("Zed/inner.txt");
    write(".env", "SECRET=1");
    for (const hidden of [".git/HEAD", "node_modules/x/index.js", "target/debug/app", ".DS_Store", "Thumbs.db"]) write(hidden);
    const entries = await list(root);
    expect(entries.map((e) => e.name)).toEqual(["c", "Zed", ".env", "A.md", "b.txt"]);
    expect(entries.find((e) => e.name === "b.txt")).toEqual({ name: "b.txt", path: path.join(root, "b.txt"), isDirectory: false, size: 2 });
    expect(entries.find((e) => e.name === "c")).toMatchObject({ isDirectory: true, size: 0 });
  });

  it.skipIf(!posix)("follows symlinks and leaves out broken ones", async () => {
    write("real/file.txt", "abc");
    fs.symlinkSync(path.join(root, "real"), path.join(root, "linked-dir"));
    fs.symlinkSync(path.join(root, "real", "file.txt"), path.join(root, "linked-file"));
    fs.symlinkSync(path.join(root, "nowhere"), path.join(root, "broken"));
    const entries = await list(root);
    expect(entries.map((e) => [e.name, e.isDirectory, e.size])).toEqual([["linked-dir", true, 0], ["real", true, 0], ["linked-file", false, 3]]);
  });

  it("lists nothing for a missing folder or a file", async () => {
    expect(await list(path.join(root, "missing"))).toEqual([]);
    expect(await list(write("file.txt"))).toEqual([]);
  });
});

describe("text previews", () => {
  it("reads text and refuses binary files", async () => {
    expect(await readText(write("a.txt", "héllo\nworld"))).toBe("héllo\nworld");
    expect(await readText(write("empty.txt", ""))).toBe("");
    expect(await readText(write("bin.dat", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01])))).toBeNull();
    expect(await readText(path.join(root, "missing.txt"))).toBeNull();
    expect(await readText(root), "a folder is not text").toBeNull();
  });

  it("reads at most maxBytes, and looks for NUL only near the start", async () => {
    expect(await readText(write("long.txt", "abcdefghij"), 4)).toBe("abcd");
    const late = Buffer.concat([Buffer.alloc(9000, 0x61), Buffer.from([0])]);
    expect((await readText(write("late-nul.txt", late)))?.length, "a NUL past the first 8000 bytes is kept").toBe(9001);
  });
});

describe("@ mention search", () => {
  beforeEach(() => {
    write("src/App.tsx");
    write("src/components/Button.tsx");
    write("docs/app-guide.md");
    write("README.md");
    write(".hidden/app.ts");
    write("node_modules/app/index.js");
    write("target/app.o");
  });

  it("finds paths containing the query, ignoring case, hidden and build folders", async () => {
    const found = await searchFiles(root, "APP");
    expect(found.sort()).toEqual(["docs/app-guide.md", "src/App.tsx"]);
    expect(await searchFiles(root, "src\\components"), "Windows separators in the query").toEqual(["src/components", "src/components/Button.tsx"]);
    expect(await searchFiles(root, "nothing-matches")).toEqual([]);
  });

  it("searches breadth first and stops at the limit", async () => {
    expect(await searchFiles(root, "", 3)).toHaveLength(3);
    const shallowFirst = await searchFiles(root, ".md");
    expect(shallowFirst[0]).toBe("README.md");
    expect(await searchFiles(path.join(root, "missing"), "a")).toEqual([]);
  });
});
