// The nine /tutorial topics (macOS GrokTutorial; ExtrasFeatureTests.testTutorialHasTheNineTopics and
// testTutorialTextMatchesTheTerminalPages).
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import { TUTORIAL_TOPICS, windowsKeys } from "@shared/tutorial";

const repository = process.env.CROK_BUILD_REPOSITORY ?? path.resolve(__dirname, "../../../..");
const pager = path.join(repository, "crates/codegen/xai-grok-pager/docs");

describe("TUTORIAL_TOPICS", () => {
  it("has the nine topics in the terminal's order", () => {
    expect(TUTORIAL_TOPICS.map((t) => t.title)).toEqual([
      "Coming from Claude, Cursor, or Codex?", "Your First Prompt", "Attach Files, Images & Paste", "Finding Your Way Around",
      "Slash Commands", "Parallel Work: Worktrees", "Plan Mode & Permissions", "Make It Yours", "Where to Go Next",
    ]);
    expect(new Set(TUTORIAL_TOPICS.map((t) => t.id)).size).toBe(9);
    for (const topic of TUTORIAL_TOPICS) {
      expect(topic.blurb, topic.title).not.toBe("");
      expect(topic.content.startsWith(`# ${topic.title}\n`), topic.title).toBe(true);
      expect(topic.content.length, topic.title).toBeGreaterThan(200);
    }
    expect(TUTORIAL_TOPICS.at(-1)?.goDeeper).toBeNull();
  });

  it("matches the terminal's pages", () => {
    for (const topic of TUTORIAL_TOPICS) {
      // A Windows checkout may turn the page's line endings into CRLF; the generated copy keeps LF.
      const source = fs.readFileSync(path.join(pager, "tutorial", `${topic.id}.md`), "utf8").replace(/\r\n/g, "\n");
      // scripts/gen-tutorial.py keeps the page as it is, ending in exactly one newline.
      expect(topic.content, `regenerate with scripts/gen-tutorial.py: ${topic.id}`).toBe(source.replace(/\n+$/, "") + "\n");
    }
  });

  it("points Go deeper at real guides", () => {
    const titles = fs.readdirSync(path.join(pager, "user-guide")).filter((f) => f.endsWith(".md"))
      .map((f) => fs.readFileSync(path.join(pager, "user-guide", f), "utf8").split("\n")[0].replace(/^#\s+/, "").trim());
    for (const topic of TUTORIAL_TOPICS) if (topic.goDeeper) expect(titles, topic.title).toContain(topic.goDeeper);
  });
});

describe("windowsKeys", () => {
  it("spells the terminal's Mac keys as a Windows user presses them", () => {
    expect(windowsKeys("Press `Cmd+K`, then `Option+Enter`.")).toBe("Press `Ctrl+K`, then `Alt+Enter`.");
    expect(windowsKeys("`Ctrl+C` stays; Cmd in prose stays")).toBe("`Ctrl+C` stays; Cmd in prose stays");
    expect(windowsKeys("`Cmd+A` and `Cmd+B`")).toBe("`Ctrl+A` and `Ctrl+B`");
  });
});
