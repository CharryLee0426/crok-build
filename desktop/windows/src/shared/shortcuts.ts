// Keyboard shortcuts: the macOS app's KeyboardShortcutsSheet with ⌘ as Ctrl and ⌥ as Alt, which is
// how Windows apps spell them. The menu (main process) and the sheet (renderer) both read this table.

export type MenuAction =
  | "new-task" | "open-project" | "search-tasks" | "next-inbox" | "command-palette" | "toggle-sidebar" | "settings"
  | "keyboard-shortcuts" | "quit" | "plan-mode" | "stop-turn" | "toggle-overview" | "toggle-side-panel"
  | "terminal" | "browser" | "git-graph" | "attach" | "release-notes" | "docs" | "check-updates" | "about"
  | "zoom-in" | "zoom-out" | "zoom-reset" | "find" | "doctor" | "feedback" | "usage" | "resume" | "tutorial";

export interface ShortcutEntry { action: string; keys: string[]; menu?: MenuAction; accelerator?: string }
export interface ShortcutGroup { title: string; entries: ShortcutEntry[] }

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: "App",
    entries: [
      { action: "New task", keys: ["Ctrl", "N"], menu: "new-task", accelerator: "CmdOrCtrl+N" },
      { action: "Open project…", keys: ["Ctrl", "Shift", "O"], menu: "open-project", accelerator: "CmdOrCtrl+Shift+O" },
      { action: "Search tasks", keys: ["Ctrl", "K"], menu: "search-tasks", accelerator: "CmdOrCtrl+K" },
      { action: "Command palette", keys: ["Ctrl", "Shift", "P"], menu: "command-palette", accelerator: "CmdOrCtrl+Shift+P" },
      { action: "Show or hide the sidebar", keys: ["Ctrl", "B"], menu: "toggle-sidebar", accelerator: "CmdOrCtrl+B" },
      { action: "Settings", keys: ["Ctrl", ","], menu: "settings", accelerator: "CmdOrCtrl+," },
      { action: "Keyboard shortcuts", keys: ["Ctrl", "/"], menu: "keyboard-shortcuts", accelerator: "CmdOrCtrl+/" },
      { action: "Quit", keys: ["Ctrl", "Q"], menu: "quit", accelerator: "CmdOrCtrl+Q" },
    ],
  },
  {
    title: "Task",
    entries: [
      { action: "Next in Inbox", keys: ["Ctrl", "Alt", "I"], menu: "next-inbox", accelerator: "CmdOrCtrl+Alt+I" },
      { action: "Plan mode", keys: ["Ctrl", "Alt", "P"], menu: "plan-mode", accelerator: "CmdOrCtrl+Alt+P" },
      { action: "Stop the running turn", keys: ["Ctrl", "."], menu: "stop-turn", accelerator: "CmdOrCtrl+." },
      { action: "Show or hide the overview", keys: ["Ctrl", "Alt", "O"], menu: "toggle-overview", accelerator: "CmdOrCtrl+Alt+O" },
      { action: "Files, side chat, terminal, and browser", keys: ["Ctrl", "J"], menu: "toggle-side-panel", accelerator: "CmdOrCtrl+J" },
      { action: "Terminal", keys: ["Ctrl", "`"], menu: "terminal", accelerator: "Ctrl+`" },
      { action: "Browser", keys: ["Ctrl", "Alt", "B"], menu: "browser", accelerator: "CmdOrCtrl+Alt+B" },
      { action: "Close the browser's tab", keys: ["Ctrl", "W"] },
      { action: "Git Graph", keys: ["Ctrl", "Alt", "G"], menu: "git-graph", accelerator: "CmdOrCtrl+Alt+G" },
      { action: "Ask a side question", keys: ["/btw"] },
      { action: "Find in the conversation", keys: ["/find"] },
      { action: "Jump to a turn", keys: ["/jump"] },
    ],
  },
  {
    title: "Prompt",
    entries: [
      { action: "Send", keys: ["Enter"] },
      { action: "New line", keys: ["Shift", "Enter"] },
      { action: "New line, as in the terminal", keys: ["Ctrl", "J"] },
      { action: "Attach photos and files", keys: ["Ctrl", "U"], menu: "attach", accelerator: "CmdOrCtrl+U" },
      { action: "Paste a copied image or file", keys: ["Ctrl", "V"] },
      { action: "Send, with /multiline on", keys: ["Ctrl", "Enter"] },
      { action: "New line, with /multiline on", keys: ["Enter"] },
      { action: "Commands and skills", keys: ["/"] },
      { action: "Choose a command", keys: ["↑", "↓"] },
      { action: "Complete a command", keys: ["Tab"] },
      { action: "Close the command menu", keys: ["Esc"] },
    ],
  },
  {
    title: "Palette and lists",
    entries: [
      { action: "Move the selection", keys: ["↑", "↓"] },
      { action: "Run or open the selection", keys: ["Enter"] },
      { action: "Close", keys: ["Esc"] },
    ],
  },
  {
    title: "Theme picker",
    entries: [
      { action: "Preview the next theme", keys: ["↑", "↓"] },
      { action: "Apply", keys: ["Enter"] },
      { action: "Cancel and revert", keys: ["Esc"] },
    ],
  },
];

/** Every shortcut the menu registers, by action. */
export function menuAccelerators(): Partial<Record<MenuAction, string>> {
  const out: Partial<Record<MenuAction, string>> = {};
  for (const group of SHORTCUT_GROUPS) for (const entry of group.entries) if (entry.menu && entry.accelerator) out[entry.menu] = entry.accelerator;
  return out;
}

export interface KeyLike { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }

/** Whether a key event is an Electron accelerator such as `CmdOrCtrl+Shift+P` (Cmd is Ctrl here). */
export function matchesAccelerator(accelerator: string, event: KeyLike): boolean {
  const parts = accelerator.split("+");
  const key = parts.pop()!.toLowerCase();
  const wants = { ctrl: false, alt: false, shift: false };
  for (const part of parts.map((p) => p.toLowerCase())) {
    if (part === "cmdorctrl" || part === "commandorcontrol" || part === "ctrl" || part === "control" || part === "cmd" || part === "command") wants.ctrl = true;
    else if (part === "alt" || part === "option") wants.alt = true;
    else if (part === "shift") wants.shift = true;
  }
  if ((event.ctrlKey || event.metaKey) !== wants.ctrl || event.altKey !== wants.alt || event.shiftKey !== wants.shift) return false;
  const pressed = event.key.toLowerCase();
  if (pressed === key) return true;
  // Shift and Alt change `key` (Shift+P is "P", Alt+P can be "π"); the physical key still tells.
  const code = event.code ?? "";
  if (/^[a-z0-9]$/.test(key)) return code === `Key${key.toUpperCase()}` || code === `Digit${key}`;
  const named: Record<string, string> = { ",": "Comma", ".": "Period", "/": "Slash", "`": "Backquote", "=": "Equal", "-": "Minus" };
  return named[key] !== undefined && code === named[key];
}

/** The menu action a key event triggers, if any. */
export function menuActionFor(event: KeyLike): MenuAction | null {
  for (const [action, accelerator] of Object.entries(menuAccelerators()) as [MenuAction, string][]) {
    if (matchesAccelerator(accelerator, event)) return action;
  }
  return null;
}
