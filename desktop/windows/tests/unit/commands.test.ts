/**
 * Slash commands (commands.ts), held to the macOS app: the catalog command for command against
 * DesktopCommands.swift and commands-parity.json, read from their sources; ranking (CommandIndexTests,
 * CommandIntegrationTests); parsing (CommandModels.swift); what a command does while a turn runs
 * (DesktopCommands.turnPolicy); and the composer's merged menu (AppStore.mergeCommands).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  canonicalCommand,
  CommandIndex,
  commandIcon,
  DESKTOP_COMMANDS,
  isKnownCommand,
  isSkill,
  mergedCatalog,
  normalizeQuery,
  parseCommands,
  requiresArguments,
  splitCommand,
  turnPolicy,
  WINDOWS_WORDING,
  type SlashCommand,
} from "@shared/commands";

const MAC = resolve(__dirname, "../../../macOS");

interface MacCommand { name: string; description: string; hint?: string; aliases: string[]; hidden: boolean }

const strings = (text: string) => [...text.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string);

/** DesktopCommands.catalog as check-commands.py reads it: one `command(...)` per line. */
function macCatalog(): MacCommand[] {
  const source = readFileSync(resolve(MAC, "Sources/GrokDesktop/DesktopCommands.swift"), "utf8");
  const body = /static let catalog: \[SlashCommand\] = \[([\s\S]*?)\n {4}\]/.exec(source);
  if (!body) throw new Error("DesktopCommands.catalog not found");
  const commands: MacCommand[] = [];
  for (const line of body[1].split("\n")) {
    const entry = /^\s*command\("([^"]+)", "((?:[^"\\]|\\.)*)"(.*)\),?\s*$/.exec(line);
    if (!entry) {
      if (line.includes("command(")) throw new Error(`cannot read ${line.trim()}`);
      continue;
    }
    const rest = entry[3];
    const hint = /hint:\s*"((?:[^"\\]|\\.)*)"/.exec(rest);
    const aliases = /aliases:\s*\[(.*?)\]/.exec(rest);
    commands.push({
      name: entry[1],
      description: JSON.parse(`"${entry[2]}"`),
      hint: hint ? JSON.parse(`"${hint[1]}"`) : undefined,
      aliases: aliases ? strings(aliases[1]) : [],
      hidden: /hidden:\s*true/.test(rest),
    });
  }
  return commands;
}

interface Parity {
  renamed: Record<string, { desktop: string; why: string }>;
  terminal_only: Record<string, { why: string; gap?: boolean }>;
  desktop_only: Record<string, { why: string }>;
  aliases_differ: Record<string, { why: string }>;
}
const parity = JSON.parse(readFileSync(resolve(MAC, "commands-parity.json"), "utf8")) as Parity;

const catalogNames = new Set(DESKTOP_COMMANDS.map((c) => c.name));
const everyName = new Set(DESKTOP_COMMANDS.flatMap((c) => [c.name, ...c.aliases]));
const byName = (name: string) => DESKTOP_COMMANDS.find((c) => c.name === name);
const cmd = (name: string, description = "", extra: Partial<SlashCommand> = {}): SlashCommand => ({ name, description, source: "Harness", aliases: [], ...extra });

describe("the catalog follows the Mac's (DesktopCommands.swift)", () => {
  const mac = macCatalog();

  it("reads the Mac's catalog", () => {
    expect(mac.length).toBeGreaterThan(80);
    expect(mac[0]).toEqual({ name: "help", description: "Browse commands and keyboard shortcuts", hint: undefined, aliases: ["commands", "?"], hidden: false });
  });

  it("has every macOS command name and alias", () => {
    const missing = mac.flatMap((c) => [c.name, ...c.aliases]).filter((name) => !everyName.has(name));
    expect(missing).toEqual([]);
  });

  it("lists the same commands in the same order, with the same aliases, hints and visibility", () => {
    expect(DESKTOP_COMMANDS.map((c) => c.name)).toEqual(mac.map((c) => c.name));
    for (const entry of mac) {
      const mine = byName(entry.name)!;
      expect([mine.aliases, mine.argumentHint, mine.isHidden === true], entry.name).toEqual([entry.aliases, entry.hint, entry.hidden]);
      expect(mine.source).toBe("Desktop");
    }
  });

  it("words each description as the Mac does, except where Windows names a key or place differently", () => {
    for (const entry of mac) {
      const wording = WINDOWS_WORDING[entry.name];
      if (wording) {
        expect(wording[0], `${entry.name}: the Mac's wording changed`).toBe(entry.description);
        expect(byName(entry.name)!.description).toBe(wording[1]);
      } else {
        expect(byName(entry.name)!.description, entry.name).toBe(entry.description);
      }
    }
    for (const name of Object.keys(WINDOWS_WORDING)) expect(mac.some((c) => c.name === name), name).toBe(true);
  });

  it("names no Mac key or place on Windows", () => {
    for (const command of DESKTOP_COMMANDS) {
      expect(command.description, command.name).not.toMatch(/⌘|\bMac\b|iPhone/);
    }
  });

  it("gives each name and alias to one command", () => {
    const names = DESKTOP_COMMANDS.flatMap((c) => [c.name, ...c.aliases]);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("the catalog keeps commands-parity.json's differences from the terminal", () => {
  it("has each desktop-only command and each renamed command under its desktop name", () => {
    for (const name of Object.keys(parity.desktop_only)) expect(catalogNames.has(name), name).toBe(true);
    for (const [terminal, entry] of Object.entries(parity.renamed)) {
      expect(catalogNames.has(entry.desktop), entry.desktop).toBe(true);
      // The terminal's name still runs it, as an alias.
      expect(canonicalCommand(terminal)).toBe(entry.desktop);
    }
  });

  it("lacks what is listed as terminal-only", () => {
    for (const name of Object.keys(parity.terminal_only)) expect(catalogNames.has(name), name).toBe(false);
  });

  it("has a command for each one whose aliases differ", () => {
    for (const name of Object.keys(parity.aliases_differ)) {
      expect(catalogNames.has(parity.renamed[name]?.desktop ?? name), name).toBe(true);
    }
  });

  it("dropped the xAI account commands (AccountFeatureTests.testXAIAccountCommandsAreGone)", () => {
    expect(everyName.has("logout")).toBe(false);
    expect(everyName.has("privacy")).toBe(false);
    expect(byName("usage")?.argumentHint).toBeUndefined();
    expect(byName("login")?.description).toBe("Sign in to a model provider");
  });

  it("lists the host's computer controls and the other device toggles", () => {
    for (const name of ["browser-use", "phone-use", "remote"]) expect(byName(name)?.argumentHint, name).toBe("[on|off]");
    expect(byName("computer-use")?.argumentHint).toBe("[on|off|mode|capture|do|companion|stop]");
    expect(byName("computer-use")?.description).toContain("macOS host");
  });

  it("keeps Inbox available during a turn and takes /coordinate from the connected runtime", () => {
    expect(turnPolicy("inbox", "")).toBe("runNow");
    expect(byName("coordinate")).toBeUndefined();
    expect(mergedCatalog([cmd("coordinate")]).find((c) => c.name === "coordinate")?.source).toBe("Harness");
  });
});

describe("ranking (CommandIndexTests)", () => {
  it("orders exact, prefix, substring, description, then subsequence matches", () => {
    const commands = [
      cmd("subsequence", "s then k then i", { aliases: ["z-s-k-i"] }),
      cmd("described", "about skills"),
      cmd("my-ski-tool", "substring"),
      cmd("skills", "prefix, listed after the alias hit"),
      cmd("exact", "alias is the query", { aliases: ["ski"] }),
      cmd("skip", "prefix"),
      cmd("unrelated", "nothing"),
    ];
    const index = new CommandIndex(commands);
    expect(index.matches(" /SKI ").map((c) => c.name)).toEqual(["exact", "skills", "skip", "my-ski-tool", "described", "subsequence"]);
    expect(index.matches("").map((c) => c.name)).toEqual(commands.map((c) => c.name));
    expect(index.matches("/").map((c) => c.name)).toEqual(commands.map((c) => c.name));
    expect(index.matches("zzz")).toEqual([]);
  });

  it("an empty query gives a copy of the list", () => {
    const commands = [cmd("a")];
    const index = new CommandIndex(commands);
    const listed = index.matches("");
    listed.push(cmd("b"));
    expect(index.matches("")).toHaveLength(1);
  });

  it("ranks aliases and keeps a plugin skill's qualified name (testCommandSearchRanksAliasesAndRetainsQualifiedSkillIdentity)", () => {
    const skills = parseCommands([
      { name: "review", description: "Review with a workspace skill", _meta: { path: "/project/review/SKILL.md", scope: "local" } },
      { name: "acme:review", description: "Review from a plugin", input: { hint: "pull request" }, _meta: { path: "/plugins/acme/review/SKILL.md", scope: "plugin", pluginName: "acme" } },
    ]);
    const index = new CommandIndex([...DESKTOP_COMMANDS, ...skills]);
    expect(index.matches("m")[0].name).toBe("model");
    expect(index.matches("mcp")[0].name).toBe("mcps");
    expect(index.matches("acme:review")[0].name).toBe("acme:review");
    expect(index.matches("skls").some((c) => c.name === "skills")).toBe(true);
    expect(skills[1].argumentHint).toBe("pull request");
    expect(skills[1].source).toBe("acme");
    expect(skills.every(isSkill)).toBe(true);
  });

  it("stays quick with thousands of skills", () => {
    const skills = Array.from({ length: 3000 }, (_, i) =>
      cmd(`plugin${i % 40}:skill-${String(i).padStart(4, "0")}`, `Skill number ${i} does a thing`, { source: `plugin${i % 40}`, skillPath: `/plugins/${i % 40}/skill-${i}/SKILL.md` }));
    const index = new CommandIndex([...DESKTOP_COMMANDS, ...skills]);
    const started = performance.now();
    for (const query of ["s", "sk", "skill-1", "plugin7:skill-07", "thing"]) expect(index.matches(query).length).toBeGreaterThan(0);
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it("normalizes a query: trimmed, lowercased, without slashes at either end", () => {
    expect(normalizeQuery("  /Model/ ")).toBe("model");
    expect(normalizeQuery("//")).toBe("");
  });
});

describe("parsing the harness's commands (SlashCommand.parse)", () => {
  it("reads names, descriptions, hints, sources and skill paths", () => {
    const parsed = parseCommands([
      { name: "context", description: "Inspect context", input: { hint: "[detail]" } },
      { name: "local-skill", _meta: { path: "C:\\p\\SKILL.md", scope: "local" } },
      { name: "loop", _meta: { aliases: ["repeat", 3] } },
    ]);
    expect(parsed).toEqual([
      { name: "context", description: "Inspect context", argumentHint: "[detail]", source: "Harness", aliases: [], skillPath: undefined },
      { name: "local-skill", description: "", argumentHint: undefined, source: "local", aliases: [], skillPath: "C:\\p\\SKILL.md" },
      { name: "loop", description: "", argumentHint: undefined, source: "Harness", aliases: ["repeat"], skillPath: undefined },
    ]);
  });

  it("gives the harness's own commands their terminal aliases, but never a skill of the same name", () => {
    const parsed = parseCommands([
      { name: "always-approve" }, { name: "memory" }, { name: "plugins" }, { name: "session-info" },
      { name: "memory", _meta: { path: "/skills/memory/SKILL.md" } },
    ]);
    expect(parsed.map((c) => c.aliases)).toEqual([["yolo"], ["mem"], ["plugin"], ["status", "info"], []]);
  });

  it("skips entries without a name, and anything that is not a list", () => {
    expect(parseCommands([null, 3, "help", { description: "no name" }, { name: "" }, { name: 5 }, { name: "ok" }]).map((c) => c.name)).toEqual(["ok"]);
    expect(parseCommands({ name: "help" })).toEqual([]);
    expect(parseCommands(undefined)).toEqual([]);
  });

  it("a hint that starts with < asks for arguments", () => {
    expect(requiresArguments(byName("btw")!)).toBe(true);
    expect(requiresArguments(byName("rename")!)).toBe(true);
    expect(requiresArguments(byName("effort")!)).toBe(false);
    expect(requiresArguments(byName("help")!)).toBe(false);
  });
});

describe("splitting a typed command (SlashCommand.split)", () => {
  it("splits the name from its arguments, trimmed", () => {
    expect(splitCommand(" /acme:review  PR #42 ")).toEqual({ name: "acme:review", arguments: "PR #42" });
    expect(splitCommand("/model")).toEqual({ name: "model", arguments: "" });
    expect(splitCommand("/btw why is\nthis slow?\n")).toEqual({ name: "btw", arguments: "why is\nthis slow?" });
    expect(splitCommand("/rename\tNew title")).toEqual({ name: "rename", arguments: "New title" });
  });

  it("text that does not start with a slash, or a bare slash, is not a command", () => {
    expect(splitCommand("hello /model")).toBeNull();
    expect(splitCommand("/")).toBeNull();
    expect(splitCommand("   ")).toBeNull();
  });
});

describe("names and aliases", () => {
  it("resolves an alias to its command and leaves other names alone", () => {
    expect(canonicalCommand("web")).toBe("browser");
    expect(canonicalCommand("yolo")).toBe("always-approve");
    expect(canonicalCommand("q")).toBe("exit");
    expect(canonicalCommand("?")).toBe("help");
    expect(canonicalCommand("model")).toBe("model");
    expect(canonicalCommand("acme:review")).toBe("acme:review");
  });

  it("knows a typed command by the desktop's names or the harness's", () => {
    const harness = [cmd("loop", "", { aliases: ["repeat"] })];
    expect(isKnownCommand("prefs", harness)).toBe(true);
    expect(isKnownCommand("gboom", harness)).toBe(true);
    expect(isKnownCommand("loop", harness)).toBe(true);
    expect(isKnownCommand("repeat", harness)).toBe(true);
    expect(isKnownCommand("nope", harness)).toBe(false);
  });
});

describe("while a turn runs (DesktopCommands.turnPolicy)", () => {
  it.each([
    ["browser", "example.com", "runNow"],
    ["web", "example.com", "runNow"],
    ["phone-use", "off", "runNow"],
    ["browser-use", "on", "runNow"],
    ["remote", "", "runNow"],
    ["help", "", "runNow"],
    ["model", "", "runNow"],
    ["model", "grok-4", "waitForIdle"],
    ["m", "grok-4", "waitForIdle"],
    ["effort", "high", "waitForIdle"],
    ["gboom", "", "runNow"],
    ["gboom", "e1m1", "waitForIdle"],
    ["scroll-debug", "on", "waitForIdle"],
    ["plan", "", "waitForIdle"],
    ["imagine", "a fox", "waitForIdle"],
    ["imagine-video", "a fox", "waitForIdle"],
    ["flush", "", "waitForIdle"],
    ["dream", "", "waitForIdle"],
    ["rewind", "", "waitForIdle"],
    ["undo", "", "waitForIdle"],
    ["fork", "", "waitForIdle"],
    ["delete", "", "waitForIdle"],
    ["goal", "", "runNow"],
    ["goal", "status", "runNow"],
    ["goal", "pause", "runNow"],
    ["goal", "clear", "runNow"],
    ["goal", "ship the release", "queue"],
    ["memory", "", "runNow"],
    ["mem", "forget x", "queue"],
    ["workflow", "runs", "runNow"],
    ["workflow", "deploy", "queue"],
    ["loop", "5m check", "queue"],
    ["acme:review", "", "queue"],
  ])("/%s %s → %s", (name, args, policy) => {
    expect(turnPolicy(name, args)).toBe(policy);
  });
});

describe("the composer's menu (AppStore.mergeCommands)", () => {
  it("lists the desktop's visible commands first, without hidden ones", () => {
    const merged = mergedCatalog([]);
    expect(merged.map((c) => c.name)).toEqual(
      DESKTOP_COMMANDS.filter((c) => !c.isHidden && !["announcements", "imagine", "imagine-video"].includes(c.name)).map((c) => c.name),
    );
    for (const hidden of ["gboom", "scroll-debug", "debug"]) expect(merged.some((c) => c.name === hidden)).toBe(false);
  });

  it("offers /announcements only while there are some, and media commands only with their tools", () => {
    expect(mergedCatalog([], null, true).some((c) => c.name === "announcements")).toBe(true);
    const names = (tools: string[] | null) => mergedCatalog([], tools).map((c) => c.name).filter((n) => n.startsWith("imagine"));
    expect(names(null)).toEqual([]);
    expect(names(["image_gen"])).toEqual(["imagine"]);
    expect(names(["image_gen", "image_to_video"])).toEqual(["imagine", "imagine-video"]);
  });

  it("a harness command with a desktop name only lends its hint, and only to a command without one (testTheStoreReusesTheIndexUntilTheCatalogChanges)", () => {
    const merged = mergedCatalog([
      cmd("usage", "harness", { argumentHint: "<period>" }),
      cmd("model", "harness", { argumentHint: "<id>" }),
      cmd("plugins", "harness", { argumentHint: "<name>" }),
    ]);
    expect(merged.filter((c) => c.name === "usage")).toHaveLength(1);
    expect(merged.find((c) => c.name === "usage")).toMatchObject({ argumentHint: "<period>", source: "Desktop", description: "Show token and cost usage for this session" });
    expect(merged.find((c) => c.name === "model")?.argumentHint).toBe(byName("model")?.argumentHint);
    expect(merged.find((c) => c.name === "plugins")?.argumentHint).toBeUndefined();
    // The catalog itself is not changed by a merge.
    expect(byName("usage")?.argumentHint).toBeUndefined();
  });

  it("lists a harness command once, taking a later duplicate's hint, without changing the harness's list", () => {
    const harness = [cmd("fresh", "new"), cmd("fresh", "again", { argumentHint: "[x]" })];
    const merged = mergedCatalog(harness);
    expect(merged.filter((c) => c.name === "fresh")).toEqual([{ ...harness[0], argumentHint: "[x]" }]);
    expect(merged[merged.length - 1].name).toBe("fresh");
    // Swift merges copies (SlashCommand is a value type): the harness's own list keeps its entries as they were.
    expect(harness[0].argumentHint).toBeUndefined();
  });

  it("adds harness commands and skills after the desktop's, in their order", () => {
    const merged = mergedCatalog([cmd("loop"), cmd("acme:review", "", { skillPath: "/s" })]);
    expect(merged.slice(-2).map((c) => c.name)).toEqual(["loop", "acme:review"]);
  });
});

describe("menu icons (SlashCommand.symbol)", () => {
  it("gives each kind of command its icon, an alias the command's", () => {
    expect(commandIcon(byName("phone-use")!)).toBe("phone");
    expect(commandIcon(byName("computer-use")!)).toBe("pointer");
    expect(commandIcon(byName("browser-use")!)).toBe("globe");
    expect(commandIcon(byName("fork")!)).toBe("branch");
    expect(commandIcon(cmd("yolo"))).toBe("shield");
    expect(commandIcon(cmd("goal"))).toBe("target");
    expect(commandIcon(cmd("acme:review", "", { skillPath: "/s" }))).toBe("sparkles");
    expect(commandIcon(cmd("loop"))).toBe("command");
  });
});
