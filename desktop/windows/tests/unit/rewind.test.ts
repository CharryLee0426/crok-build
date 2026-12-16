// Ports AdvancedCommandTests (rewind) from the macOS app: checkpoints from `_x.ai/rewind/points` and
// the dry-run preview from `_x.ai/rewind/execute` with force:false.
import { afterEach, describe, it, expect } from "vitest";
import { setLanguage } from "@shared/l10n";
import {
  parseRewindPoints, parseRewindPreview, previewSummary, REWIND_MODES, rewindFailure, rewindModeTitle, samePreview,
  type RewindPoint,
} from "@shared/rewind";

const point: RewindPoint = { promptIndex: 3, createdAt: "", snapshotCount: 1, hasFileChanges: true, prompt: "Edit" };
const dryRun = { success: false, target_prompt_index: 3, mode: "all", clean_files: ["source.swift"], conflicts: [] as unknown[] };

describe("rewind checkpoints", () => {
  it("keeps the first of each prompt, drops invalid indices and lists the newest first", () => {
    const points = parseRewindPoints({ rewind_points: [
      { prompt_index: 2, has_file_changes: true, num_file_snapshots: 1, prompt_preview: "Edit", created_at: "2026-01-01T00:00:00Z" },
      { prompt_index: 0, prompt_preview: "Inspect" },
      { prompt_index: 2, prompt_preview: "Duplicate" },
      { prompt_index: -1, prompt_preview: "Invalid" },
      { prompt_index: "4", prompt_preview: "A string index" },
      { prompt_index: 1.5, prompt_preview: "A fractional index" },
      { prompt_preview: "No index" },
    ] });
    expect(points.map((p) => p.promptIndex)).toEqual([2, 0]);
    expect(points[0]).toEqual({ promptIndex: 2, createdAt: "2026-01-01T00:00:00Z", snapshotCount: 1, hasFileChanges: true, prompt: "Edit" });
    expect(points[1]!.hasFileChanges).toBe(false);
    expect(points[1]!.snapshotCount).toBe(0);
  });

  it("names a checkpoint without a preview after its prompt number", () => {
    const [only] = parseRewindPoints({ rewind_points: [{ prompt_index: 4, num_file_snapshots: 2.5, has_file_changes: "yes" }] });
    expect(only).toEqual({ promptIndex: 4, createdAt: "", snapshotCount: 0, hasFileChanges: false, prompt: "Prompt 5" });
  });

  it("rejects a response without checkpoints", () => {
    expect(() => parseRewindPoints({})).toThrow("The harness did not return rewind checkpoints.");
    expect(() => parseRewindPoints({ rewind_points: { prompt_index: 1 } })).toThrow("The harness did not return rewind checkpoints.");
    expect(parseRewindPoints({ rewind_points: [] })).toEqual([]);
  });

  it("offers the three restore modes", () => {
    expect(REWIND_MODES).toEqual(["all", "conversation_only", "files_only"]);
    expect(REWIND_MODES.map(rewindModeTitle)).toEqual(["Conversation and files", "Conversation only", "Files only"]);
  });
});

describe("rewind preview", () => {
  it("accepts a dry run and rejects committed or mismatched responses", () => {
    const preview = parseRewindPreview(dryRun, point, "all");
    expect(preview).toEqual({ pointIndex: 3, mode: "all", cleanFiles: ["source.swift"], conflicts: [] });
    const changes: Record<string, unknown>[] = [
      { success: true }, { success: undefined }, { target_prompt_index: 2 }, { mode: "files_only" }, { error: "Session is busy" },
      { clean_files: "source.swift" }, { clean_files: undefined }, { conflicts: undefined }, { conflicts: {} },
    ];
    for (const change of changes) {
      expect(() => parseRewindPreview({ ...dryRun, ...change }, point, "all"), JSON.stringify(change)).toThrow();
    }
    expect(() => parseRewindPreview({ ...dryRun, success: true }, point, "all")).toThrow("The harness did not return a valid rewind preview.");
    expect(() => parseRewindPreview({ ...dryRun, error: "Session is busy" }, point, "all")).toThrow("Session is busy");
    expect(parseRewindPreview({ ...dryRun, error: "" }, point, "all").conflicts, "an empty error is no error").toEqual([]);
  });

  it("keeps external conflicts and blocks the restore", () => {
    const [first] = parseRewindPoints({ rewind_points: [{ prompt_index: 2, prompt_preview: "Edit" }] });
    const preview = parseRewindPreview({
      success: false, target_prompt_index: 2, mode: "all", clean_files: [],
      conflicts: [{ path: "source.swift", conflict_type: "modified_externally" }, {}],
      error: "External modifications detected. Confirm to revert anyway.",
    }, first!, "all");
    expect(preview.conflicts).toEqual(["source.swift · modified externally", "Unknown file · conflict"]);
    expect(previewSummary(preview)).toContain("restore is unavailable");
    expect(previewSummary(preview)).not.toContain("preview is ready");
  });

  it("summarises what each mode restores", () => {
    const all = parseRewindPreview({ ...dryRun, clean_files: ["a.ts", "b.ts"] }, point, "all");
    expect(previewSummary(all)).toBe([
      "Restore conversation and files to before prompt 4.",
      "Prompts from this point onward will be removed from the conversation.",
      "Files to restore:\na.ts\nb.ts",
      "The preview is ready. Confirm Restore to apply it.",
    ].join("\n\n"));
    const conversation = parseRewindPreview({ ...dryRun, mode: "conversation_only" }, point, "conversation_only");
    expect(previewSummary(conversation)).toBe([
      "Restore conversation only to before prompt 4.",
      "Prompts from this point onward will be removed from the conversation.",
      "The preview is ready. Confirm Restore to apply it.",
    ].join("\n\n"));
    const files = parseRewindPreview({ ...dryRun, mode: "files_only", clean_files: [] }, point, "files_only");
    expect(previewSummary(files)).toBe([
      "Restore files only to before prompt 4.",
      "No unchanged tracked files would be restored.",
      "The preview is ready. Confirm Restore to apply it.",
    ].join("\n\n"));
  });

  it("treats a reordered file list as the same preview, but not another checkpoint or mode", () => {
    const a = parseRewindPreview({ ...dryRun, clean_files: ["a", "b"] }, point, "all");
    const b = parseRewindPreview({ ...dryRun, clean_files: ["b", "a"] }, point, "all");
    expect(samePreview(a, b)).toBe(true);
    expect(samePreview(a, { ...b, cleanFiles: ["a"] })).toBe(false);
    expect(samePreview(a, { ...b, mode: "files_only" })).toBe(false);
    expect(samePreview(a, { ...b, pointIndex: 2 })).toBe(false);
  });
});

describe("rewind failure", () => {
  it("lists the conflicting files after the harness's message", () => {
    expect(rewindFailure({})).toBe("The harness could not restore this checkpoint.");
    expect(rewindFailure({ error: "Session is busy" })).toBe("Session is busy");
    expect(rewindFailure({
      error: "Conflicts", conflicts: [{ path: "a.swift", conflict_type: "modified_externally" }, { path: "b.swift" }, { conflict_type: "deleted" }],
    })).toBe("Conflicts\n\nConflicting files:\na.swift (modified externally)\nb.swift");
    expect(rewindFailure({ conflicts: "nope" })).toBe("The harness could not restore this checkpoint.");
  });
});

describe("rewind in the interface language", () => {
  afterEach(() => setLanguage("auto"));

  it("names the modes and summarises the preview in Japanese", () => {
    setLanguage("ja");
    expect(REWIND_MODES.map(rewindModeTitle)).toEqual(["会話とファイル", "会話のみ", "ファイルのみ"]);
    const conversation = parseRewindPreview({ ...dryRun, mode: "conversation_only" }, point, "conversation_only");
    expect(previewSummary(conversation)).toBe([
      "会話のみをプロンプト 4 の前の状態に戻します。",
      "この時点以降のプロンプトは会話から削除されます。",
      "プレビューの準備ができました。「復元」で適用します。",
    ].join("\n\n"));
  });

  it("keeps the files and the harness's own error as they are", () => {
    setLanguage("fr");
    const files = parseRewindPreview({ ...dryRun, mode: "files_only", clean_files: ["a.ts"] }, point, "files_only");
    expect(previewSummary(files)).toContain("Fichiers à restaurer :\na.ts");
    expect(rewindFailure({ error: "disk full", conflicts: [{ path: "b.ts" }] })).toBe("disk full\n\nFichiers en conflit :\nb.ts");
    expect(rewindFailure({})).toBe("Le harnais n'a pas pu restaurer ce point de contrôle.");
  });
});
