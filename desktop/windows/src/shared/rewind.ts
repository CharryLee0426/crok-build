// /rewind (macOS AdvancedCommands): `_x.ai/rewind/points` lists checkpoints; `_x.ai/rewind/execute` with
// force:false is a dry run that previews the files and conflicts, and force:true commits. Known
// conflicts are never committed.
type Obj = Record<string, unknown>;

export type RewindMode = "conversation_only" | "files_only" | "all";
export const REWIND_MODES: RewindMode[] = ["all", "conversation_only", "files_only"];

export function rewindModeTitle(mode: RewindMode): string {
  switch (mode) {
    case "conversation_only": return "Conversation only";
    case "files_only": return "Files only";
    case "all": return "Conversation and files";
  }
}

export interface RewindPoint { promptIndex: number; createdAt: string; snapshotCount: number; hasFileChanges: boolean; prompt: string }

export function parseRewindPoints(response: Obj): RewindPoint[] {
  const entries = response.rewind_points;
  if (!Array.isArray(entries)) throw new Error("The harness did not return rewind checkpoints.");
  const seen = new Set<number>();
  const points: RewindPoint[] = [];
  for (const entry of entries as Obj[]) {
    const index = entry.prompt_index;
    if (typeof index !== "number" || !Number.isInteger(index) || index < 0 || seen.has(index)) continue;
    seen.add(index);
    points.push({
      promptIndex: index, createdAt: typeof entry.created_at === "string" ? entry.created_at : "",
      snapshotCount: Number.isInteger(entry.num_file_snapshots) ? (entry.num_file_snapshots as number) : 0,
      hasFileChanges: entry.has_file_changes === true,
      prompt: typeof entry.prompt_preview === "string" ? entry.prompt_preview : `Prompt ${index + 1}`,
    });
  }
  return points.sort((a, b) => b.promptIndex - a.promptIndex);
}

export interface RewindPreview { pointIndex: number; mode: RewindMode; cleanFiles: string[]; conflicts: string[] }

export function parseRewindPreview(value: Obj, point: RewindPoint, mode: RewindMode): RewindPreview {
  const clean = value.clean_files;
  const conflicts = value.conflicts;
  if (value.success !== false || value.target_prompt_index !== point.promptIndex || value.mode !== mode || !Array.isArray(clean) || !Array.isArray(conflicts)) {
    throw new Error("The harness did not return a valid rewind preview.");
  }
  const messages = (conflicts as Obj[]).map((c) => `${typeof c.path === "string" ? c.path : "Unknown file"} · ${(typeof c.conflict_type === "string" ? c.conflict_type : "conflict").replace(/_/g, " ")}`);
  if (!messages.length && typeof value.error === "string" && value.error) throw new Error(value.error);
  return { pointIndex: point.promptIndex, mode, cleanFiles: clean.filter((f): f is string => typeof f === "string"), conflicts: messages };
}

export function previewSummary(preview: RewindPreview): string {
  const sections = [`Restore ${rewindModeTitle(preview.mode).toLowerCase()} to before prompt ${preview.pointIndex + 1}.`];
  if (preview.mode !== "files_only") sections.push("Prompts from this point onward will be removed from the conversation.");
  if (preview.mode !== "conversation_only") sections.push(preview.cleanFiles.length ? "Files to restore:\n" + preview.cleanFiles.join("\n") : "No unchanged tracked files would be restored.");
  if (preview.conflicts.length) sections.push("Conflicts — restore is unavailable:\n" + preview.conflicts.join("\n"));
  else sections.push("The preview is ready. Confirm Restore to apply it.");
  return sections.join("\n\n");
}

export function rewindFailure(result: Obj): string {
  const message = typeof result.error === "string" ? result.error : "The harness could not restore this checkpoint.";
  const conflicts = (Array.isArray(result.conflicts) ? (result.conflicts as Obj[]) : [])
    .filter((c) => typeof c.path === "string")
    .map((c) => `${c.path}${typeof c.conflict_type === "string" ? ` (${c.conflict_type.replace(/_/g, " ")})` : ""}`);
  return message + (conflicts.length ? "\n\nConflicting files:\n" + conflicts.join("\n") : "");
}

export const samePreview = (a: RewindPreview, b: RewindPreview) =>
  a.pointIndex === b.pointIndex && a.mode === b.mode && [...a.cleanFiles].sort().join("\n") === [...b.cleanFiles].sort().join("\n");
