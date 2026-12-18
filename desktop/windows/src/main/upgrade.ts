// Installing an update on Windows. `crok upgrade --wait-for-pid <app> --relaunch` outlives Crok Desktop:
// it waits for the app to quit, runs the installer over the install folder and starts the app again.
// So it must not run from the install folder (the installer replaces resources\crok\crok.exe and may
// stop what runs from there) nor be a plain child (libuv puts children in a job object that ends
// them when the app exits). It runs detached, from a copy in the temp folder, told the install
// folder through CROK_UPGRADE_TARGET.
import * as fs from "node:fs";
import * as path from "node:path";

export interface UpgradeLaunch {
  /** The crok to run: a copy of the bundled one. */
  command: string;
  /** Added to the environment. */
  env: Record<string, string>;
  detached: true;
}

export interface UpgradeContext {
  platform: NodeJS.Platform;
  packaged: boolean;
  /** The app's executable (`<install folder>\Crok Desktop.exe`). */
  execPath: string;
  tmpdir: string;
}

/** Whether these crok arguments install an update that waits for the app to quit. */
export function isInstallRun(args: readonly string[]): boolean {
  return args[0] === "upgrade" && args.includes("--wait-for-pid") && !args.includes("--check");
}

/** How to start an install run of `harness`, or null to run it as any other crok command. */
export function upgradeLaunch(args: readonly string[], harness: string, context: UpgradeContext): UpgradeLaunch | null {
  if (context.platform !== "win32" || !context.packaged || !isInstallRun(args)) return null;
  if (!/\.exe$/i.test(harness)) return null;
  const folder = fs.mkdtempSync(path.join(context.tmpdir, "crok-upgrade-"));
  const command = path.join(folder, "crok.exe");
  fs.copyFileSync(harness, command);
  return { command, env: { CROK_UPGRADE_TARGET: path.dirname(context.execPath) }, detached: true };
}

/** Removes the copies earlier install runs left behind (each run's copy is in use until it ends). */
export function removeStaleCopies(tmpdir: string, olderThanMs = 24 * 60 * 60 * 1000, now = Date.now()): void {
  let entries: string[];
  try { entries = fs.readdirSync(tmpdir); } catch { return; }
  for (const name of entries) {
    if (!name.startsWith("crok-upgrade-")) continue;
    const folder = path.join(tmpdir, name);
    try {
      if (now - fs.statSync(folder).mtimeMs < olderThanMs) continue;
      fs.rmSync(folder, { recursive: true, force: true });
    } catch { /* still running, or not ours to remove */ }
  }
}
