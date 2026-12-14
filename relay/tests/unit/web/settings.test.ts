import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { COLOR_MODE_SCRIPT, isColorMode, STORAGE } from "@/lib/settings";

/**
 * What the web remembers in this browser (lib/settings.ts): the storage keys, the color-mode guard, and the inline
 * <head> script that applies a stored Light or Dark before the first paint, run here in a bare VM context the way a
 * browser runs it before any app code.
 */

function runScript(stored: string | null | (() => never)) {
  const dataset: Record<string, string> = {};
  const localStorage = {
    getItem: (key: string) => {
      if (typeof stored === "function") return stored();
      return key === STORAGE.colorMode ? stored : null;
    },
  };
  runInNewContext(COLOR_MODE_SCRIPT, { localStorage, document: { documentElement: { dataset } } });
  return dataset;
}

describe("STORAGE", () => {
  it("keeps every key under the crok. prefix, each distinct", () => {
    const keys = Object.values(STORAGE);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of keys) expect(key).toMatch(/^crok\.[a-zA-Z]+$/);
  });
});

describe("isColorMode", () => {
  it.each(["system", "light", "dark"])("accepts %j", (mode) => {
    expect(isColorMode(mode)).toBe(true);
  });

  it.each([null, undefined, "", "Dark", "auto", 1, {}])("rejects %j", (value) => {
    expect(isColorMode(value)).toBe(false);
  });
});

describe("COLOR_MODE_SCRIPT", () => {
  it("applies a stored light or dark", () => {
    expect(runScript("dark")).toEqual({ theme: "dark" });
    expect(runScript("light")).toEqual({ theme: "light" });
  });

  it("leaves the system scheme alone for nothing, system, or junk", () => {
    expect(runScript(null)).toEqual({});
    expect(runScript("system")).toEqual({});
    expect(runScript("<script>")).toEqual({});
  });

  it("never throws when storage is blocked", () => {
    expect(
      runScript(() => {
        throw new Error("SecurityError");
      }),
    ).toEqual({});
  });

  it("reads the same key the settings provider writes", () => {
    expect(COLOR_MODE_SCRIPT).toContain(JSON.stringify(STORAGE.colorMode));
  });
});
