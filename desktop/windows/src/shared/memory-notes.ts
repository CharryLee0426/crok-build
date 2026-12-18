// /remember (macOS MemoryNotes): notes are saved the way the terminal saves them. Legacy memory appends
// to `MEMORY.md`; v2 publishes an immutable observation in the global inbox. `memory/rewrite` can
// enhance a note first, given the terminal's context summary.
export type MemoryNoteMode = "legacy" | "v2";
export const MAX_OBSERVATION_BYTES = 64 * 1024;

const utf8 = (text: string) => new TextEncoder().encode(text).length;

/** A leading `#` is kept, a single line becomes the heading, a short first line heads the rest (a long one gets `## Note`). */
export function normalizeNote(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("#")) return trimmed;
  const newline = trimmed.indexOf("\n");
  if (newline < 0) return `## ${trimmed}`;
  const first = trimmed.slice(0, newline).trim();
  const rest = trimmed.slice(newline).trim();
  return utf8(first) <= 80 ? `## ${first}\n\n${rest}` : `## Note\n\n${trimmed}`;
}

/** Prompts over 200 bytes keep their longest prefix within 200 bytes, then "...". */
export function truncatePrompt(text: string): string {
  if (utf8(text) <= 200) return text;
  let out = "";
  for (const ch of text) {
    if (utf8(out + ch) > 200) break;
    out += ch;
  }
  return out + "...";
}

export function rememberContext(cwd: string, branch: string | null, prompts: string[], files: string[]): string {
  const parts = [`CWD: ${cwd}`];
  if (branch) parts.push(`Branch: ${branch}`);
  const recent = prompts.slice(-5).map(truncatePrompt);
  if (recent.length) parts.push("Recent prompts:", ...recent.map((p) => `- ${p}`));
  const seen = new Set<string>();
  const recentFiles = [...files].reverse().slice(0, 20).filter((f) => (seen.has(f) ? false : (seen.add(f), true)));
  if (recentFiles.length) parts.push("Recent files:", ...recentFiles.map((f) => `- ${f}`));
  return parts.join("\n");
}

/** A session's listed memory files live under the root of the store it uses. */
export function modeForListedPaths(paths: string[], home: string): MemoryNoteMode | null {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  const root = norm(home);
  for (const path of paths.map(norm)) {
    if (path.startsWith(root + "/memory-v2/")) return "v2";
    if (path.startsWith(root + "/memory/")) return "legacy";
  }
  return null;
}
