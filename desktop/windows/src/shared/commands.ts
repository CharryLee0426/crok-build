/**
 * Slash commands: the harness's catalog as the composer lists it, ranked for a query, and the
 * desktop's own commands. The catalog is the macOS app's (DesktopCommands.swift) command for command
 * (tests/unit/commands.test.ts compares the two from their sources); a description differs only
 * where Windows names a key or a place differently (WINDOWS_WORDING).
 */

export interface SlashCommand {
  name: string;
  description: string;
  argumentHint?: string;
  source: string;
  aliases: string[];
  skillPath?: string;
  /** Hidden commands run when typed but are never listed, as in the terminal. */
  isHidden?: boolean;
}

export const isSkill = (command: SlashCommand): boolean => command.skillPath !== undefined;

/** Commands whose arguments are required are completed in the composer rather than run. */
export const requiresArguments = (command: SlashCommand): boolean => command.argumentHint?.startsWith("<") === true;

const BUILTIN_ALIASES: Record<string, string[]> = {
  "always-approve": ["yolo"],
  memory: ["mem"],
  plugins: ["plugin"],
  "session-info": ["status", "info"],
};

/** The harness's `availableCommands` (or `_x.ai/commands/list`) as commands. */
export function parseCommands(values: unknown): SlashCommand[] {
  if (!Array.isArray(values)) return [];
  const out: SlashCommand[] = [];
  for (const item of values) {
    if (!item || typeof item !== "object") continue;
    const value = item as Record<string, unknown>;
    const name = typeof value.name === "string" ? value.name : "";
    if (!name) continue;
    const meta = (value._meta && typeof value._meta === "object" ? value._meta : {}) as Record<string, unknown>;
    const input = (value.input && typeof value.input === "object" ? value.input : {}) as Record<string, unknown>;
    const path = typeof meta.path === "string" ? meta.path : undefined;
    const aliases = Array.isArray(meta.aliases)
      ? meta.aliases.filter((a): a is string => typeof a === "string")
      : path === undefined
        ? (BUILTIN_ALIASES[name] ?? [])
        : [];
    out.push({
      name,
      description: typeof value.description === "string" ? value.description : "",
      argumentHint: typeof input.hint === "string" ? input.hint : undefined,
      source: typeof meta.pluginName === "string" ? meta.pluginName : typeof meta.scope === "string" ? meta.scope : "Harness",
      aliases,
      skillPath: path,
    });
  }
  return out;
}

/** `/name arguments` as its parts; null for text that is not a command. */
export function splitCommand(text: string): { name: string; arguments: string } | null {
  const input = text.trim();
  if (!input.startsWith("/")) return null;
  const match = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(input);
  if (!match) return null;
  return { name: match[1], arguments: (match[2] ?? "").trim() };
}

/** The query as ranked: trimmed, lowercased, without the leading slash. */
export function normalizeQuery(query: string): string {
  return query.trim().toLowerCase().replace(/^\/+|\/+$/g, "");
}

function isSubsequence(query: string, name: string): boolean {
  let at = 0;
  const q = [...query];
  for (const char of name) if (char === q[at]) at += 1;
  return at >= q.length;
}

/**
 * A command list prepared for ranking. Exact name or alias, then prefix, then substring, then a
 * description mention, then the query's characters in order within a name. Within a tier the
 * catalog's order holds.
 */
export class CommandIndex {
  private readonly entries: { command: SlashCommand; names: string[]; description: string }[];

  constructor(readonly commands: readonly SlashCommand[]) {
    this.entries = commands.map((command) => ({
      command,
      names: [command.name.toLowerCase(), ...command.aliases.map((a) => a.toLowerCase())],
      description: command.description.toLowerCase(),
    }));
  }

  matches(rawQuery: string): SlashCommand[] {
    const query = normalizeQuery(rawQuery);
    if (!query) return [...this.commands];
    const buckets: SlashCommand[][] = [[], [], [], [], []];
    for (const entry of this.entries) {
      const tier = CommandIndex.tier(entry, query);
      if (tier !== null) buckets[tier].push(entry.command);
    }
    return buckets.flat();
  }

  private static tier(entry: { names: string[]; description: string }, query: string): number | null {
    let prefix = false;
    let substring = false;
    for (const name of entry.names) {
      if (name === query) return 0;
      if (!prefix && name.startsWith(query)) prefix = true;
      else if (!prefix && !substring && name.includes(query)) substring = true;
    }
    if (prefix) return 1;
    if (substring) return 2;
    if (entry.description.includes(query)) return 3;
    for (const name of entry.names) if (isSubsequence(query, name)) return 4;
    return null;
  }
}

function command(name: string, description: string, options: { hint?: string; aliases?: string[]; hidden?: boolean } = {}): SlashCommand {
  return {
    name,
    description,
    argumentHint: options.hint,
    source: "Desktop",
    aliases: options.aliases ?? [],
    ...(options.hidden ? { isHidden: true } : {}),
  };
}

/** Descriptions worded for Windows where the Mac's name a Mac key or place: name -> [Mac wording, Windows wording]. */
export const WINDOWS_WORDING: Record<string, [string, string]> = {
  multiline: ["Toggle Return for new lines and ⌘Return to send", "Toggle Enter for new lines and Ctrl+Enter to send"],
  remote: ["Remote control: follow and steer this Mac's tasks from your phone or the web", "Remote control: follow and steer this PC's tasks from your phone or the web"],
  "computer-use": [
    "Control computer use: toggle on/off, set Skydive/Freefall mode, capture scope, instant actions, or companion",
    "Review computer use requests in Inbox. Run these controls on the macOS host.",
  ],
  "phone-use": [
    "Turn phone use on or off: Crok uses your iPhone (through iPhone Mirroring) or Android phone (over adb)",
    "Turn phone use on or off: Crok uses your Android phone (over adb)",
  ],
};

/** Desktop equivalents of every terminal command, with the terminal's names, aliases, hints and descriptions. */
export const DESKTOP_COMMANDS: readonly SlashCommand[] = [
  // Getting around.
  command("help", "Browse commands and keyboard shortcuts", { aliases: ["commands", "?"] }),
  command("tutorial", "Quick tips to get the most out of Crok Build", { aliases: ["tour", "onboarding"] }),
  command("settings", "Open settings", { aliases: ["config", "preferences", "prefs"] }),
  command("dashboard", "Switch between your tasks and see which need you", { aliases: ["agents-dashboard", "sessions"] }),
  command("inbox", "Review waiting sessions, errors and unread results"),
  command("workflows", "Browse and launch saved workflows"),
  command("plugins", "Manage installed plugins", { aliases: ["plugin"] }),
  command("btw", "Ask a side question without interrupting your task", { hint: "<question>" }),
  command("voice", "Dictate your prompt"),
  command("new", "Start a new task", { aliases: ["clear"] }),
  // Per turn.
  command("effort", "Set reasoning effort for the current model", { hint: "[level]" }),
  command("model", "Switch the active model", { hint: "[model] [effort]", aliases: ["m"] }),
  command("context", "Show context window usage"),
  command("compact", "Compact the conversation history", { hint: "[instructions]" }),
  command("fork", "Branch this conversation into a new task", { hint: "[--worktree|--no-worktree] [directive]" }),
  command("resume", "Find and resume a saved session"),
  // Steering the work in front of you.
  command("plan", "Plan before making changes", { hint: "[description]" }),
  command("view-plan", "Read the current plan", { aliases: ["show-plan", "plan-view"] }),
  command("remember", "Save a memory note", { hint: "[note]" }),
  command("memory", "Browse and manage memory", { aliases: ["mem"] }),
  command("flush", "Save conversation memory now"),
  command("dream", "Consolidate stored memory"),
  command("recap", "Summarize recent work in this task", { aliases: ["summarize"] }),
  command("rewind", "Restore a previous conversation checkpoint", { aliases: ["undo"] }),
  command("jump", "Jump to a turn in the conversation"),
  command("expand", "Expand the most recent folded block"),
  command("edit-prompt", "Write the prompt in a larger editor"),
  command("queue", "Show and edit queued prompts"),
  // This session and what came out of it.
  command("session-info", "Show details about this session", { aliases: ["status", "info"] }),
  command("share", "Share this session via URL"),
  command("rename", "Rename this task", { hint: "<title> | --auto", aliases: ["title"] }),
  command("history", "Search prompt history"),
  command("transcript", "View the conversation transcript", { aliases: ["log"] }),
  command("trace", "Explore this session's trace: timeline, transcript, and tool I/O"),
  command("export", "Export the conversation to a file or the clipboard", { hint: "[filename]" }),
  command("copy", "Copy the last response to the clipboard or a file", { hint: "[N] [file]" }),
  command("find", "Search the conversation", { hint: "[text]" }),
  command("usage", "Show token and cost usage for this session", { aliases: ["cost"] }),
  command("tasks", "Show background tasks, workflows, and subagents"),
  // Extending the agent.
  command("skills", "Browse, enable, and run skills"),
  command("mcps", "Manage MCP servers and their tools", { aliases: ["mcp"] }),
  command("hooks", "Manage hooks"),
  command("marketplace", "Browse and install plugins from marketplaces"),
  command("workflow", "Launch or manage a workflow", { hint: "<name> [input] | runs | pause|resume|stop|save <run>" }),
  command("personas", "Browse and edit subagent personas"),
  command("config-agents", "Manage agent definitions", { aliases: ["agents"] }),
  command("subagents", "Inspect and stop running subagents"),
  // Settings and display.
  command("theme", "Switch the color theme", { hint: "[name]", aliases: ["t"] }),
  command("auto", "Toggle auto mode (a classifier approves safe tools)"),
  command("always-approve", "Toggle approving every tool action", { hint: "[on|off]", aliases: ["yolo"] }),
  command("vim-mode", "Toggle vim-style transcript keys (j/k, g/G, y)"),
  command("multiline", WINDOWS_WORDING.multiline[1], { aliases: ["ml"] }),
  command("compact-mode", "Toggle a denser conversation layout"),
  command("timestamps", "Toggle message timestamps"),
  command("toggle-mouse-reporting", "Toggle terminal mouse reporting"),
  command("minimal", "Show only the conversation"),
  command("fullscreen", "Leave minimal mode, or toggle full screen", { aliases: ["full"] }),
  command("timeline", "Toggle the turn timeline beside the conversation"),
  // Reached for occasionally.
  command("cd", "Switch the project folder for new tasks", { hint: "[path]" }),
  command("imagine", "Generate an image", { hint: "<description>" }),
  command("imagine-video", "Generate a video", { hint: "<description>" }),
  command("changes", "Inspect changes in this project", { aliases: ["diff"] }),
  command("git-graph", "Browse the commit graph: branches, merges, and history", { aliases: ["graph", "gitgraph"] }),
  command("terminal", "Open a terminal in this project"),
  command("browser", "Open the side panel's browser", { hint: "[address or search]", aliases: ["web", "browse"] }),
  command("browser-use", "Turn browser use on or off: Crok works in web pages in your own browser", { hint: "[on|off]" }),
  command("computer-use", WINDOWS_WORDING["computer-use"][1], { hint: "[on|off|mode|capture|do|companion|stop]" }),
  command("phone-use", WINDOWS_WORDING["phone-use"][1], { hint: "[on|off]" }),
  command("remote", WINDOWS_WORDING.remote[1], { hint: "[on|off]" }),
  // Docs, account, and one-off maintenance.
  command("docs", "Read the Crok Build guides", { hint: "[web|title]", aliases: ["howto", "guides"] }),
  command("release-notes", "Show what's new in this version", { aliases: ["changelog"] }),
  command("announcements", "Hide or show the announcement banner", { hint: "<hide|show>" }),
  command("feedback", "Send feedback to the Crok Build team", { hint: "[text]" }),
  command("doctor", "Check your environment and suggest fixes", { hint: "[fix [name]]", aliases: ["terminal-setup", "terminal-check", "terminal-info"] }),
  command("import-claude", "Import Claude settings into Crok"),
  command("login", "Sign in to a model provider"),
  command("home", "Return to a new task without stopping this one", { aliases: ["welcome"] }),
  command("delete", "Delete this task"),
  command("exit", "Quit Crok Desktop", { aliases: ["quit", "q"] }),
  // Hidden, as in the terminal: they run when typed but are never listed.
  command("gboom", "Knee-deep in the tokens", { hidden: true }),
  command("scroll-debug", "Toggle the scroll HUD", { hidden: true }),
  command("debug", "Toggle debug overlays", { hint: "[scroll|fps|log]", hidden: true }),
];

const CATALOG_NAMES = new Set(DESKTOP_COMMANDS.map((c) => c.name));

const CANONICAL: Map<string, string> = (() => {
  const names = new Map<string, string>();
  for (const entry of DESKTOP_COMMANDS) {
    if (!names.has(entry.name)) names.set(entry.name, entry.name);
    for (const alias of entry.aliases) if (!names.has(alias)) names.set(alias, entry.name);
  }
  return names;
})();

export function canonicalCommand(name: string): string {
  return CANONICAL.get(name) ?? name;
}

/** What a command typed while a turn streams does: run at once, wait in the queue, or ask for an idle task. */
export type TurnPolicy = "runNow" | "queue" | "waitForIdle";

export function turnPolicy(rawName: string, args: string): TurnPolicy {
  const name = canonicalCommand(rawName);
  switch (name) {
    case "goal":
      return !args || ["status", "pause", "resume", "clear"].includes(args) ? "runNow" : "queue";
    case "plan":
    case "imagine":
    case "imagine-video":
    case "flush":
    case "dream":
    case "rewind":
    case "fork":
    case "delete":
      return "waitForIdle";
    case "model":
    case "effort":
    case "gboom":
    case "scroll-debug":
      return args ? "waitForIdle" : "runNow";
    case "memory":
      return args ? "queue" : "runNow";
    case "workflow":
      return args === "runs" ? "runNow" : "queue";
    default:
      return CATALOG_NAMES.has(name) ? "runNow" : "queue";
  }
}

/**
 * The composer's menu (AppStore.mergeCommands): the desktop's commands first, then the harness's that
 * the desktop does not cover, without hidden ones. Image and video commands show only when the harness
 * advertises their tools; a desktop command without an argument hint takes the harness's.
 */
export function mergedCatalog(harness: readonly SlashCommand[], tools?: readonly string[] | null, hasAnnouncements = false): SlashCommand[] {
  const out: SlashCommand[] = [];
  const indices = new Map<string, number>();
  for (const entry of DESKTOP_COMMANDS) {
    if (entry.isHidden) continue;
    // As in the terminal: /announcements only while there are some.
    if (entry.name === "announcements" && !hasAnnouncements) continue;
    const tool = entry.name === "imagine" ? "image_gen" : entry.name === "imagine-video" ? "image_to_video" : null;
    if (tool && !tools?.includes(tool)) continue;
    if (!indices.has(entry.name)) indices.set(entry.name, out.length);
    out.push({ ...entry });
  }
  for (const entry of harness) {
    const index = indices.get(entry.name);
    if (index !== undefined) {
      // Keep native panels, but show the runtime's argument contract.
      if (out[index].argumentHint === undefined && entry.name !== "plugins" && entry.argumentHint !== undefined) out[index].argumentHint = entry.argumentHint;
      continue;
    }
    indices.set(entry.name, out.length);
    out.push({ ...entry });
  }
  return out;
}

/** Whether a typed command is one the session can run (desktop's or harness's, by name or alias). */
export function isKnownCommand(name: string, harness: readonly SlashCommand[]): boolean {
  if (CANONICAL.has(name)) return true;
  return harness.some((c) => c.name === name || c.aliases.includes(name));
}

/** The icon a command shows in the menu (a name from the app's icon set). */
export function commandIcon(entry: SlashCommand): string {
  switch (canonicalCommand(entry.name)) {
    case "plan":
    case "view-plan":
      return "clipboard";
    case "goal":
      return "target";
    case "mcps":
      return "plug";
    case "skills":
    case "model":
      return "sparkles";
    case "subagents":
    case "config-agents":
    case "personas":
    case "dashboard":
      return "people";
    case "workflows":
    case "workflow":
    case "fork":
      return "branch";
    case "plugins":
    case "marketplace":
      return "puzzle";
    case "effort":
    case "settings":
    case "hooks":
      return "sliders";
    case "new":
    case "home":
      return "compose";
    case "resume":
    case "history":
    case "transcript":
    case "jump":
      return "history";
    case "find":
      return "search";
    case "copy":
    case "export":
      return "copy";
    case "voice":
      return "mic";
    case "theme":
      return "palette";
    case "docs":
    case "tutorial":
    case "release-notes":
      return "book";
    case "feedback":
      return "feedback";
    case "usage":
    case "context":
    case "session-info":
      return "gauge";
    case "trace":
      return "pulse";
    case "git-graph":
      return "merge";
    case "browser":
    case "browser-use":
      return "globe";
    case "computer-use":
      return "pointer";
    case "phone-use":
      return "phone";
    case "remote":
      return "remote";
    case "doctor":
      return "stethoscope";
    case "memory":
    case "remember":
    case "flush":
    case "dream":
      return "brain";
    case "queue":
      return "queue";
    case "tasks":
      return "checklist";
    case "auto":
    case "always-approve":
      return "shield";
    default:
      return isSkill(entry) ? "sparkles" : "command";
  }
}
