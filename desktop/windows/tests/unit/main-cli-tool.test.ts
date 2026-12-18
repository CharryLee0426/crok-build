// "Install the command line tool": finding the bundled crok and whether its folder is on PATH.
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bundledDirectory, install, pathContains, status } from "../../src/main/cli-tool";

let resources: string;
beforeEach(() => { resources = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "crok-cli-"))); });
afterEach(() => { vi.unstubAllEnvs(); fs.rmSync(resources, { recursive: true, force: true }); });

const binaryName = process.platform === "win32" ? "crok.exe" : "crok";
const bundle = () => {
  fs.mkdirSync(path.join(resources, "crok"));
  fs.writeFileSync(path.join(resources, "crok", binaryName), "");
  return path.join(resources, "crok");
};

describe("PATH entries", () => {
  it("compares Windows folders without regard to case, quotes or a trailing slash", () => {
    const value = "C:\\Windows\\system32;\"C:\\Program Files\\Crok Desktop\\resources\\crok\\\";C:\\Tools";
    expect(pathContains(value, "c:\\program files\\crok desktop\\resources\\crok", "win32")).toBe(true);
    expect(pathContains(value, "C:\\Tools\\", "win32")).toBe(true);
    expect(pathContains(value, "C:\\Tools/", "win32")).toBe(true);
    expect(pathContains(value, "C:\\Tool", "win32"), "a prefix is not the folder").toBe(false);
    expect(pathContains("C:\\a;;C:\\b", "", "win32"), "an empty entry never matches").toBe(false);
    expect(pathContains("", "C:\\a", "win32")).toBe(false);
  });

  it("compares POSIX folders exactly, apart from a trailing slash", () => {
    expect(pathContains("/usr/bin:/opt/Crok/bin/", "/opt/Crok/bin", "linux")).toBe(true);
    expect(pathContains("/usr/bin:/opt/Crok/bin", "/opt/crok/bin", "darwin"), "case matters").toBe(false);
    expect(pathContains("/usr/bin;/opt/crok", "/opt/crok", "linux"), "`;` is not a separator here").toBe(false);
  });
});

describe("the bundled crok", () => {
  it("is found only when the build ships it", () => {
    expect(bundledDirectory(undefined)).toBeNull();
    expect(bundledDirectory(resources)).toBeNull();
    expect(bundledDirectory(bundle())).toBeNull();
    expect(bundledDirectory(resources)).toBe(path.join(resources, "crok"));
  });

  it("reports nothing to install without a bundle", async () => {
    expect(await status(undefined)).toEqual({ installed: false, directory: null, onPath: false });
    expect(await status(resources)).toEqual({ installed: false, directory: null, onPath: false });
    expect(await install(resources)).toEqual({ ok: false, message: "This build has no bundled crok to install." });
  });

  it.skipIf(process.platform === "win32")("reads PATH and asks to add the folder by hand outside Windows", async () => {
    const directory = bundle();
    vi.stubEnv("PATH", `/usr/bin:${directory}/`);
    expect(await status(resources)).toEqual({ installed: true, directory, onPath: true });
    vi.stubEnv("PATH", "/usr/bin");
    expect(await status(resources)).toEqual({ installed: true, directory, onPath: false });
    expect(await install(resources)).toEqual({ ok: false, message: `Add ${directory} to your PATH.` });
  });
});
