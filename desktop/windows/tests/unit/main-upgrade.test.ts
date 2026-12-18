import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isInstallRun, removeStaleCopies, upgradeLaunch } from "../../src/main/upgrade";
import { installArguments } from "@shared/update";

const temps: string[] = [];
const temp = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crok-upgrade-test-")); temps.push(dir); return dir; };
afterEach(() => { for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

function installFolder() {
  const dir = temp();
  fs.mkdirSync(path.join(dir, "resources", "crok"), { recursive: true });
  const harness = path.join(dir, "resources", "crok", "crok.exe");
  fs.writeFileSync(harness, "MZ fake crok");
  fs.writeFileSync(path.join(dir, "Crok Desktop.exe"), "MZ fake app");
  return { dir, harness, execPath: path.join(dir, "Crok Desktop.exe") };
}

describe("isInstallRun", () => {
  it("is the app's install run and nothing else", () => {
    expect(isInstallRun(installArguments(4242))).toBe(true);
    expect(isInstallRun(["upgrade", "--check", "--json"])).toBe(false);
    expect(isInstallRun(["upgrade", "--json"])).toBe(false);
    expect(isInstallRun(["version", "--json"])).toBe(false);
  });
});

describe("upgradeLaunch", () => {
  it("runs a copy of the bundled crok, detached, told the install folder", () => {
    const { dir, harness, execPath } = installFolder();
    const tmpdir = temp();
    const launch = upgradeLaunch(installArguments(1), harness, { platform: "win32", packaged: true, execPath, tmpdir });
    expect(launch).not.toBeNull();
    expect(launch!.detached).toBe(true);
    expect(launch!.env).toEqual({ CROK_UPGRADE_TARGET: dir });
    expect(path.dirname(path.dirname(launch!.command))).toBe(tmpdir);
    expect(path.basename(launch!.command)).toBe("crok.exe");
    expect(fs.readFileSync(launch!.command, "utf8")).toBe("MZ fake crok");
    // The copy is outside the folder the installer replaces.
    expect(launch!.command.startsWith(dir)).toBe(false);
  });

  it("leaves other platforms, unpackaged runs, checks and scripts alone", () => {
    const { harness, execPath } = installFolder();
    const tmpdir = temp();
    const context = { platform: "win32" as const, packaged: true, execPath, tmpdir };
    expect(upgradeLaunch(installArguments(1), harness, { ...context, platform: "linux" })).toBeNull();
    expect(upgradeLaunch(installArguments(1), harness, { ...context, packaged: false })).toBeNull();
    expect(upgradeLaunch(["upgrade", "--check", "--json"], harness, context)).toBeNull();
    expect(upgradeLaunch(installArguments(1), "C:\\fixtures\\mock-grok.py", context)).toBeNull();
    expect(fs.readdirSync(tmpdir)).toEqual([]);
  });
});

describe("removeStaleCopies", () => {
  it("removes day-old copies and keeps recent ones and others' folders", () => {
    const tmpdir = temp();
    const old = path.join(tmpdir, "crok-upgrade-old");
    const recent = path.join(tmpdir, "crok-upgrade-recent");
    const other = path.join(tmpdir, "someone-else");
    for (const dir of [old, recent, other]) fs.mkdirSync(dir);
    const dayAgo = (Date.now() - 2 * 24 * 60 * 60 * 1000) / 1000;
    fs.utimesSync(old, dayAgo, dayAgo);
    fs.utimesSync(other, dayAgo, dayAgo);
    removeStaleCopies(tmpdir);
    expect(fs.existsSync(old)).toBe(false);
    expect(fs.existsSync(recent)).toBe(true);
    expect(fs.existsSync(other)).toBe(true);
  });

  it("ignores a temp folder it cannot read", () => {
    expect(() => removeStaleCopies(path.join(os.tmpdir(), "missing-" + Date.now()))).not.toThrow();
  });
});
