// Node 24's fs.rmSync fails with EPERM on Windows when a folder holds read-only files, as a Git
// repository's object files are. Clear the read-only bit and try again so temp folders can go.
import * as fs from "node:fs";
import * as path from "node:path";

function makeWritable(target: string): void {
  let stat: fs.Stats;
  try { stat = fs.lstatSync(target); } catch { return; }
  if (stat.isDirectory()) {
    let entries: string[] = [];
    try { entries = fs.readdirSync(target); } catch { /* gone */ }
    for (const entry of entries) makeWritable(path.join(target, entry));
  }
  try { fs.chmodSync(target, stat.isDirectory() ? 0o777 : 0o666); } catch { /* gone or not ours */ }
}

export function removeTree(target: string): void {
  if (!fs.existsSync(target)) return;
  try {
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    makeWritable(target);
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
