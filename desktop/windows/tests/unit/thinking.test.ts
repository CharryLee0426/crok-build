import { describe, expect, it } from "vitest";
import { EXECUTING_COLORS, THINKING_COLORS, toolTitleSegments, toolTone } from "@shared/thinking";

describe("thinking palettes", () => {
  it("match the macOS app's ThinkingPalette and ExecutingPalette", () => {
    expect(THINKING_COLORS).toEqual(["#598cff", "#9e6bff", "#fa66b8", "#ff9e52", "#fa66b8", "#9e6bff", "#598cff"]);
    expect(EXECUTING_COLORS).toEqual(["#3366ff", "#1a9eff", "#47dbfa", "#1a9eff", "#3366ff"]);
    // Both sweeps end where they start, so the band loops without a seam.
    expect(THINKING_COLORS[0]).toBe(THINKING_COLORS[THINKING_COLORS.length - 1]);
    expect(EXECUTING_COLORS[0]).toBe(EXECUTING_COLORS[EXECUTING_COLORS.length - 1]);
  });
});

describe("toolTone", () => {
  it("is green or red once a call has finished, whatever the turn is doing", () => {
    expect(toolTone("completed", true)).toBe("completed");
    expect(toolTone("completed", false)).toBe("completed");
    expect(toolTone("failed", true)).toBe("failed");
    expect(toolTone("failed", false)).toBe("failed");
  });

  it("runs while the turn does and is idle once it stops", () => {
    expect(toolTone("in_progress", true)).toBe("running");
    expect(toolTone("pending", true)).toBe("running");
    expect(toolTone(undefined, true)).toBe("running");
    expect(toolTone("in_progress", false)).toBe("idle");
    expect(toolTone("pending", false)).toBe("idle");
    expect(toolTone(undefined, false)).toBe("idle");
  });
});

describe("toolTitleSegments", () => {
  it("leaves plain titles alone", () => {
    expect(toolTitleSegments("Preview desktop fixture")).toEqual([{ kind: "text", text: "Preview desktop fixture" }]);
    expect(toolTitleSegments("")).toEqual([]);
  });

  it("finds code spans, bold and italics", () => {
    expect(toolTitleSegments("Read `screenshot.png`")).toEqual([
      { kind: "text", text: "Read " },
      { kind: "code", text: "screenshot.png" },
    ]);
    expect(toolTitleSegments("Run **now** with `npm test` and *care*")).toEqual([
      { kind: "text", text: "Run " },
      { kind: "strong", text: "now" },
      { kind: "text", text: " with " },
      { kind: "code", text: "npm test" },
      { kind: "text", text: " and " },
      { kind: "em", text: "care" },
    ]);
  });

  it("handles longer backtick fences and leaves unclosed markers as text", () => {
    expect(toolTitleSegments("``a ` b``")).toEqual([{ kind: "code", text: "a ` b" }]);
    expect(toolTitleSegments("Odd `title")).toEqual([{ kind: "text", text: "Odd `title" }]);
    expect(toolTitleSegments("Odd **title")).toEqual([{ kind: "text", text: "Odd **title" }]);
  });

  it("keeps identifiers with underscores as plain text", () => {
    expect(toolTitleSegments("Edit my_file_name.ts")).toEqual([{ kind: "text", text: "Edit my_file_name.ts" }]);
  });
});
