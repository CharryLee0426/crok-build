import { spawn } from "node:child_process";

import { describe, type Log } from "./log.js";

/** Set by crok on Windows: the bridge must not stay in crok's process tree. */
export const DETACH_VAR = "CROK_AGENTO11Y_DETACH";

/**
 * Starts this program again as a process of its own, on the same stdin and log, and exits.
 *
 * Crok Desktop for Windows ends a conversation with `taskkill /T /F`, which finds children by their
 * parent's process id. Once this process is gone nothing links the new one to crok, so it lives to
 * send what it was given, as `setsid` lets it elsewhere. `detached` also keeps it out of the job
 * object Node would end it with.
 *
 * Nothing has read stdin yet, so no line is lost. Returns only when the new process could not be
 * started: this one then does the work.
 */
export async function handOver(log: Log): Promise<void> {
  const env = { ...process.env };
  delete env[DETACH_VAR];
  const error = await new Promise<unknown>((resolve) => {
    try {
      const child = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
        detached: true,
        env,
        stdio: "inherit",
        windowsHide: true,
      });
      child.once("error", resolve);
      child.once("spawn", () => process.exit(0));
    } catch (failure) {
      resolve(failure);
    }
  });
  log.warn(`could not detach from crok, so closing it may cut a report short: ${describe(error)}`);
}
