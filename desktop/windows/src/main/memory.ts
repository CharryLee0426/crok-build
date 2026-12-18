// Saves /remember notes into the Crok folder like the terminal: legacy appends to memory/MEMORY.md, v2
// publishes memory-v2/global/observations/_inbox/remember-<token>.md without overwriting.
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { readBool } from "../shared/config";
import { MAX_OBSERVATION_BYTES, normalizeNote, type MemoryNoteMode } from "../shared/memory-notes";

export const legacyFile = (home: string) => path.join(home, "memory", "MEMORY.md");
export const v2Inbox = (home: string) => path.join(home, "memory-v2", "global", "observations", "_inbox");
export const destination = (mode: MemoryNoteMode, home: string) => (mode === "legacy" ? legacyFile(home) : v2Inbox(home) + path.sep);

/** `[memory_v2] enabled` decides; else a v2 state database newer than the legacy notes means v2. */
export function inferMode(home: string, configText: string): MemoryNoteMode {
  const enabled = readBool(configText, "enabled", "memory_v2");
  if (enabled !== null && enabled !== undefined) return enabled ? "v2" : "legacy";
  let state: number;
  try { state = fs.statSync(path.join(home, "memory-v2", "global", "memory_state.sqlite")).mtimeMs; } catch { return "legacy"; }
  let legacy: number;
  try { legacy = fs.statSync(legacyFile(home)).mtimeMs; } catch { return "v2"; }
  return state >= legacy ? "v2" : "legacy";
}

function rejectSymlink(target: string): void {
  try { if (fs.lstatSync(target).isSymbolicLink()) throw new Error(`symbolic links are not allowed: ${target}`); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const token = () => Array.from(crypto.randomBytes(6), (b) => ALPHABET[b % ALPHABET.length]).join("");

export function saveNote(text: string, mode: MemoryNoteMode, home: string): string {
  const note = normalizeNote(text);
  const bytes = Buffer.byteLength(note);
  if (mode === "v2" && bytes > MAX_OBSERVATION_BYTES) throw new Error(`memory observation is ${bytes} bytes, exceeding the ${MAX_OBSERVATION_BYTES}-byte limit`);
  if (!note) throw new Error("Please provide a memory note.");
  if (mode === "legacy") {
    const file = legacyFile(home);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let size = 0;
    try { size = fs.statSync(file).size; } catch { /* new file */ }
    fs.appendFileSync(file, (size > 0 ? "\n\n" : "") + note);
    return file;
  }
  const root = path.join(home, "memory-v2");
  const scope = path.join(root, "global");
  for (const p of [root, scope]) rejectSymlink(p);
  for (const relative of ["topics", "observations", path.join("observations", "_inbox"), "archive"]) {
    const directory = path.join(scope, relative);
    rejectSymlink(directory);
    fs.mkdirSync(directory, { recursive: true });
  }
  const inbox = v2Inbox(home);
  for (let attempt = 0; attempt < 16; attempt++) {
    const name = token();
    const temporary = path.join(inbox, `.remember-${name}.tmp`);
    let descriptor: number;
    try { descriptor = fs.openSync(temporary, "wx", 0o600); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === "EEXIST") continue; throw error; }
    try {
      fs.writeSync(descriptor, note);
      fs.fsyncSync(descriptor);
      fs.closeSync(descriptor);
      const final = path.join(inbox, `remember-${name}.md`);
      // A hard link publishes atomically and fails instead of replacing an existing note.
      fs.linkSync(temporary, final);
      return final;
    } finally {
      try { fs.unlinkSync(temporary); } catch { /* already gone */ }
    }
  }
  throw new Error("failed to create temporary v2 observation");
}
