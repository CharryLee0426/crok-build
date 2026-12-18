// The dashboard of every task (/dashboard), grouped as the terminal's (macOS DashboardSheet;
// SessionFeatureTests.testDashboardGroupsFollowTheTerminalOrder).
import { describe, expect, it } from "vitest";
import { classify, DASHBOARD_GROUPS, groupTitle, previewText, type DashboardRun } from "@shared/dashboard";

const run = (over: Partial<DashboardRun> = {}): DashboardRun => ({ approvals: 0, questions: 0, isRunning: false, isConfiguring: false, phase: "", ...over });

describe("groups", () => {
  it("follow the terminal's order and names", () => {
    expect(DASHBOARD_GROUPS).toEqual(["needsInput", "working", "idle", "inactive", "completed", "failed"]);
    expect(DASHBOARD_GROUPS.map(groupTitle)).toEqual(["Needs input", "Working", "Idle", "Inactive", "Completed", "Failed"]);
  });
});

describe("classify", () => {
  it("sorts tasks the way the Mac does", () => {
    expect(classify(run({ questions: 1 }), true, true, true)).toBe("needsInput");
    expect(classify(run({ isRunning: true }), true, false, false)).toBe("working");
    expect(classify(run(), true, false, true), "live background work keeps a task working").toBe("working");
    expect(classify(run(), false, false, true)).toBe("inactive");
    expect(classify(run({ phase: "Needs attention" }), false, true, false)).toBe("failed");
    expect(classify(null, false, true, false)).toBe("completed");
    expect(classify(run(), true, false, false)).toBe("idle");
  });

  it("lets needing input win over everything", () => {
    expect(classify(run({ approvals: 1, isRunning: true, phase: "Needs attention" }), false, true)).toBe("needsInput");
    expect(classify(run({ isConfiguring: true }), false, true)).toBe("working");
    expect(classify(run({ isRunning: true, phase: "Needs attention" }), true, false)).toBe("working");
  });

  it("puts a failed task ahead of an unread one, and an unread one ahead of idle", () => {
    expect(classify(run({ phase: "Needs attention" }), true, true)).toBe("failed");
    expect(classify(run(), true, true)).toBe("completed");
    expect(classify(null, true, false)).toBe("idle");
    expect(classify(null, false, false)).toBe("inactive");
    expect(classify(null, true, false, true)).toBe("working");
  });
});

describe("previewText", () => {
  it("reads as plain text on one line", () => {
    expect(previewText("**Done.** See `src/app.ts` and [the docs](https://x.ai/docs).\n\n> Note")).toBe("Done. See src/app.ts and the docs. Note");
    expect(previewText("# Heading\n- item one\n- item two")).toBe("Heading - item one - item two");
    expect(previewText("Before\n```swift\nlet secret = 1\n```\nAfter")).toBe("Before After");
    expect(previewText("![screenshot](a.png) shown")).toBe("screenshot shown");
    expect(previewText("   \n  ")).toBe("");
  });

  it("is at most the limit, ending in an ellipsis", () => {
    const long = "word ".repeat(100);
    const preview = previewText(long);
    expect(preview.length).toBe(140);
    expect(preview.endsWith("…")).toBe(true);
    expect(previewText("a".repeat(140))).toBe("a".repeat(140));
    expect(previewText("abcdef", 4)).toBe("abc…");
  });
});
