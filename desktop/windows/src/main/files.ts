// Files the renderer reads through the main process: folder listings, text, images prepared for a
// prompt, a session's usage record and crok's config.toml.
import * as fs from "node:fs";
import * as path from "node:path";
import type { DirectoryEntry, FileStat } from "../shared/ipc";

export async function stat(paths: string[]): Promise<FileStat[]> {
  const out: FileStat[] = [];
  for (const file of paths) {
    try {
      const info = await fs.promises.stat(file);
      out.push({ path: file, name: path.basename(file) || file, isDirectory: info.isDirectory(), size: info.size, modified: info.mtimeMs });
    } catch { /* gone */ }
  }
  return out;
}

const HIDDEN = new Set([".git", "node_modules", "target", ".DS_Store", "Thumbs.db"]);

export async function list(directory: string): Promise<DirectoryEntry[]> {
  let names: fs.Dirent[];
  try { names = await fs.promises.readdir(directory, { withFileTypes: true }); } catch { return []; }
  const entries: DirectoryEntry[] = [];
  for (const entry of names) {
    if (HIDDEN.has(entry.name)) continue;
    const full = path.join(directory, entry.name);
    let size = 0;
    let isDirectory = entry.isDirectory();
    if (entry.isSymbolicLink()) { try { isDirectory = (await fs.promises.stat(full)).isDirectory(); } catch { continue; } }
    if (!isDirectory) { try { size = (await fs.promises.stat(full)).size; } catch { /* unreadable */ } }
    entries.push({ name: entry.name, path: full, isDirectory, size });
  }
  return entries.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

export async function readText(file: string, maxBytes = 2 * 1024 * 1024): Promise<string | null> {
  try {
    const handle = await fs.promises.open(file, "r");
    try {
      const stat = await handle.stat();
      // Windows opens a folder for reading as it does a file, and reads nothing from it.
      if (!stat.isFile()) return null;
      const length = Math.min(stat.size, maxBytes);
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, 0);
      if (buffer.subarray(0, Math.min(length, 8000)).includes(0)) return null; // binary
      return buffer.toString("utf8");
    } finally { await handle.close(); }
  } catch { return null; }
}

/** Finds files under a project whose path contains the query, for the composer's `@` mentions. */
export async function searchFiles(root: string, query: string, limit = 50): Promise<string[]> {
  const q = query.toLowerCase().replace(/\\/g, "/");
  const out: string[] = [];
  const queue = [root];
  let visited = 0;
  while (queue.length && out.length < limit && visited < 20_000) {
    const dir = queue.shift()!;
    let entries: fs.Dirent[];
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      visited += 1;
      if (HIDDEN.has(entry.name) || entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      const relative = path.relative(root, full).replace(/\\/g, "/");
      if (entry.isDirectory()) queue.push(full);
      if (relative.toLowerCase().includes(q)) { out.push(relative); if (out.length >= limit) break; }
    }
  }
  return out;
}
