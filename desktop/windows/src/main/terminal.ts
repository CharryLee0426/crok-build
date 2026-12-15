// The side panel's terminal: a pseudo-console (ConPTY on Windows) running PowerShell, or the
// person's shell elsewhere. node-pty is loaded lazily so the rest of the app works without it.
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

type Pty = { onData(cb: (d: string) => void): void; onExit(cb: (e: { exitCode: number }) => void): void; write(d: string): void; resize(c: number, r: number): void; kill(): void };

export interface TerminalEvents { data(id: string, data: string): void; exit(id: string, code: number): void }

function onPath(name: string, env: NodeJS.ProcessEnv): string | null {
  const separator = process.platform === "win32" ? ";" : ":";
  for (const dir of (env.PATH ?? env.Path ?? "").split(separator)) {
    if (!dir) continue;
    const candidate = path.join(dir, name);
    try { if (fs.statSync(candidate).isFile()) return candidate; } catch { /* next */ }
  }
  return null;
}

/** The shell the terminal starts: the setting, CROK_SHELL, then PowerShell 7, Windows PowerShell, $SHELL. */
export function terminalShell(preferred: string | undefined, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): { file: string; args: string[] } {
  const chosen = preferred?.trim() || env.CROK_SHELL || env.GROK_SHELL || "";
  if (chosen) return { file: chosen, args: /pwsh|powershell/i.test(chosen) ? ["-NoLogo"] : [] };
  if (platform === "win32") {
    const pwsh = onPath("pwsh.exe", env);
    if (pwsh) return { file: pwsh, args: ["-NoLogo"] };
    const root = env.SystemRoot ?? "C:\\Windows";
    return { file: path.win32.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), args: ["-NoLogo"] };
  }
  return { file: env.SHELL || (onPath("bash", env) ?? "/bin/sh"), args: ["-l"] };
}

export class TerminalHost {
  private terminals = new Map<string, Pty>();
  constructor(private readonly events: TerminalEvents) {}

  async create(options: { cwd: string; cols: number; rows: number; shell?: string }): Promise<{ id: string; shell: string }> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pty = require("node-pty") as typeof import("node-pty");
    const shell = terminalShell(options.shell);
    const id = randomUUID();
    const cwd = options.cwd && fs.existsSync(options.cwd) ? options.cwd : process.env.USERPROFILE || process.env.HOME || process.cwd();
    const env = { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "CrokDesktop" } as Record<string, string>;
    delete env.ELECTRON_RUN_AS_NODE;
    const term = pty.spawn(shell.file, shell.args, {
      name: "xterm-256color", cols: Math.max(2, options.cols | 0), rows: Math.max(1, options.rows | 0), cwd, env,
      useConpty: process.platform === "win32" ? true : undefined,
    }) as unknown as Pty;
    this.terminals.set(id, term);
    term.onData((data) => this.events.data(id, data));
    term.onExit(({ exitCode }) => { this.terminals.delete(id); this.events.exit(id, exitCode); });
    return { id, shell: path.basename(shell.file) };
  }

  write(id: string, data: string): void { this.terminals.get(id)?.write(data); }
  resize(id: string, cols: number, rows: number): void {
    try { this.terminals.get(id)?.resize(Math.max(2, cols | 0), Math.max(1, rows | 0)); } catch { /* exited */ }
  }
  kill(id: string): void {
    const term = this.terminals.get(id);
    this.terminals.delete(id);
    try { term?.kill(); } catch { /* exited */ }
  }
  killAll(): void { for (const id of [...this.terminals.keys()]) this.kill(id); }
}
