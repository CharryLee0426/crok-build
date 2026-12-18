// "Install the command line tool": the macOS app links `crok` into /usr/local/bin; on Windows the
// bundled crok.exe's folder is added to the user's PATH (HKCU\Environment), which new terminals pick up.
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

function powershell(script: string): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true, timeout: 20_000 },
      (error, stdout, stderr) => resolve({ ok: !error, out: (stdout || stderr || error?.message || "").toString().trim() }));
  });
}

export function bundledDirectory(resourcesPath: string | undefined): string | null {
  if (!resourcesPath) return null;
  const dir = path.join(resourcesPath, "crok");
  return fs.existsSync(path.join(dir, process.platform === "win32" ? "crok.exe" : "crok")) ? dir : null;
}

/** Whether a folder is on a PATH value, compared the way Windows does: case-insensitive, trailing slash ignored. */
export function pathContains(value: string, directory: string, platform: NodeJS.Platform = process.platform): boolean {
  const separator = platform === "win32" ? ";" : ":";
  const norm = (p: string) => {
    const trimmed = p.trim().replace(/^"|"$/g, "").replace(/[\\/]+$/, "");
    return platform === "win32" ? trimmed.toLowerCase() : trimmed;
  };
  const wanted = norm(directory);
  return value.split(separator).some((entry) => entry && norm(entry) === wanted);
}

export async function status(resourcesPath: string | undefined): Promise<{ installed: boolean; directory: string | null; onPath: boolean }> {
  const directory = bundledDirectory(resourcesPath);
  if (!directory) return { installed: false, directory: null, onPath: false };
  if (process.platform !== "win32") return { installed: true, directory, onPath: pathContains(process.env.PATH ?? "", directory) };
  const user = await powershell("[Environment]::GetEnvironmentVariable('Path','User')");
  return { installed: true, directory, onPath: pathContains(user.out, directory) || pathContains(process.env.PATH ?? "", directory) };
}

export async function install(resourcesPath: string | undefined): Promise<{ ok: boolean; message: string }> {
  const directory = bundledDirectory(resourcesPath);
  if (!directory) return { ok: false, message: "This build has no bundled crok to install." };
  if (process.platform !== "win32") return { ok: false, message: `Add ${directory} to your PATH.` };
  const escaped = directory.replace(/'/g, "''");
  const script = `$d='${escaped}'; $p=[Environment]::GetEnvironmentVariable('Path','User'); if (-not $p) { $p='' };` +
    `$parts=$p.Split(';') | Where-Object { $_ -and ($_.TrimEnd('\\') -ne $d.TrimEnd('\\')) };` +
    `$new=(@($d) + $parts) -join ';'; [Environment]::SetEnvironmentVariable('Path',$new,'User'); 'ok'`;
  const result = await powershell(script);
  return result.ok
    ? { ok: true, message: "crok is on your PATH. Open a new PowerShell or Windows Terminal window to use it." }
    : { ok: false, message: `Could not update PATH: ${result.out}` };
}
