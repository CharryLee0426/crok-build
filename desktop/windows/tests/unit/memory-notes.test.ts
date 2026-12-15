// Ports ExtensionFeatureTests (memory notes and the /remember context) from the macOS app.
import { describe, it, expect } from "vitest";
import { MAX_OBSERVATION_BYTES, modeForListedPaths, normalizeNote, rememberContext, truncatePrompt } from "@shared/memory-notes";

describe("note normalization", () => {
  it("gives a note the heading the memory store expects", () => {
    expect(normalizeNote("   ")).toBe("");
    expect(normalizeNote("")).toBe("");
    expect(normalizeNote("  Use rg, not grep  ")).toBe("## Use rg, not grep");
    expect(normalizeNote("# Mine\nkeep")).toBe("# Mine\nkeep");
    expect(normalizeNote("### Deep")).toBe("### Deep");
    expect(normalizeNote("  #tag first\nbody")).toBe("#tag first\nbody");
    expect(normalizeNote("Deploys\n\n  Use the staging script first.  ")).toBe("## Deploys\n\nUse the staging script first.");
    expect(normalizeNote("Title\r\nBody"), "CRLF splits at the newline like the terminal").toBe("## Title\n\nBody");
    expect(normalizeNote("Title\r\nLine one\r\nLine two")).toBe("## Title\n\nLine one\r\nLine two");
  });

  it("heads a long first line with `## Note`, counting UTF-8 bytes", () => {
    const long = "x".repeat(81);
    expect(normalizeNote(`${long}\nrest`)).toBe(`## Note\n\n${long}\nrest`);
    const exactly = "y".repeat(80);
    expect(normalizeNote(`${exactly}\nrest`)).toBe(`## ${exactly}\n\nrest`);
    // 27 three-byte characters are 81 bytes; 26 are 78.
    const wide = "界".repeat(27);
    expect(normalizeNote(`${wide}\nrest`)).toBe(`## Note\n\n${wide}\nrest`);
    expect(normalizeNote(`${"界".repeat(26)}\nrest`)).toBe(`## ${"界".repeat(26)}\n\nrest`);
    expect(normalizeNote("y".repeat(200)), "a single line is always the heading").toBe(`## ${"y".repeat(200)}`);
  });

  it("caps observations at 64 KiB", () => {
    expect(MAX_OBSERVATION_BYTES).toBe(65_536);
  });
});

describe("/remember context", () => {
  it("matches the terminal's summary", () => {
    const prompts = ["one", "two", "three", "four", "five", "six", "p".repeat(250)];
    const files = ["a.swift", "b.swift", "a.swift", ...Array.from({ length: 25 }, (_, i) => `f${i}.swift`)];
    const lines = rememberContext("/repo", "main", prompts, files).split("\n");
    expect(lines.slice(0, 8)).toEqual(["CWD: /repo", "Branch: main", "Recent prompts:", "- three", "- four", "- five", "- six", `- ${"p".repeat(200)}...`]);
    expect(lines[8]).toBe("Recent files:");
    expect(lines[9]).toBe("- f24.swift");
    expect(lines.at(-1)).toBe("- f5.swift");
    expect(lines).toHaveLength(8 + 1 + 20);
    expect(rememberContext("/repo", null, [], [])).toBe("CWD: /repo");
    expect(rememberContext("/repo", "", [], []), "an empty branch is left out").toBe("CWD: /repo");
    expect(rememberContext("/r", null, [], ["x", "y", "x"])).toBe("CWD: /r\nRecent files:\n- x\n- y");
  });

  it("drops duplicates after taking the twenty newest tool calls", () => {
    const files = [...Array.from({ length: 5 }, (_, i) => `old${i}`), ...Array.from({ length: 20 }, () => "same")];
    expect(rememberContext("/r", null, [], files)).toBe("CWD: /r\nRecent files:\n- same");
  });

  it("truncates prompts on a character boundary", () => {
    expect(truncatePrompt("a".repeat(199) + "界界界")).toBe("a".repeat(199) + "...");
    expect(truncatePrompt("short")).toBe("short");
    expect(truncatePrompt("a".repeat(200)), "200 bytes fit").toBe("a".repeat(200));
    expect(truncatePrompt("a".repeat(201))).toBe("a".repeat(200) + "...");
    expect(truncatePrompt("a".repeat(198) + "é" + "zzz"), "a character ending exactly at byte 200 is kept").toBe("a".repeat(198) + "é...");
    expect(truncatePrompt("😀".repeat(60)), "four-byte characters are never split").toBe("😀".repeat(50) + "...");
  });
});

describe("memory mode from a session's listing", () => {
  const home = "/Users/me/.crok";

  it("reads the store from the listed paths", () => {
    expect(modeForListedPaths([`${home}/memory-v2/global/MEMORY.md`], home)).toBe("v2");
    expect(modeForListedPaths([`${home}/memory/MEMORY.md`], home)).toBe("legacy");
    expect(modeForListedPaths(["/elsewhere/MEMORY.md"], home)).toBeNull();
    expect(modeForListedPaths([], home)).toBeNull();
    expect(modeForListedPaths(["/elsewhere/a.md", `${home}/memory/MEMORY.md`, `${home}/memory-v2/x.md`], home), "the first match wins").toBe("legacy");
  });

  it("does not mistake a sibling folder or the root itself for a store", () => {
    expect(modeForListedPaths([`${home}/memory-v2`], home)).toBeNull();
    expect(modeForListedPaths([`${home}/memoryx/MEMORY.md`], home)).toBeNull();
    expect(modeForListedPaths([`${home}-old/memory/MEMORY.md`], home)).toBeNull();
  });

  it("compares Windows paths without regard to separators, case or a trailing slash", () => {
    const windowsHome = "C:\\Users\\Me\\.crok\\";
    expect(modeForListedPaths(["c:\\users\\me\\.crok\\memory-v2\\global\\MEMORY.md"], windowsHome)).toBe("v2");
    expect(modeForListedPaths(["C:/Users/Me/.crok/memory/MEMORY.md"], windowsHome)).toBe("legacy");
  });
});
