import { afterEach, describe, expect, it, vi } from "vitest";
import { describeBrowser, newClientId, normalizeUserCode, readStorage, writeStorage } from "@/lib/browser";

/**
 * The small browser helpers (lib/browser.ts): storage that never throws (private windows, blocked storage, and the
 * server, which has no window at all), client ids where `crypto.randomUUID` is missing, the Devices page's browser
 * label, and the device code a person types on /link.
 */

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: vi.fn((key: string) => map.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => void map.set(key, value)),
    removeItem: vi.fn((key: string) => void map.delete(key)),
  };
}

describe("readStorage / writeStorage", () => {
  it("is null and silent without a window (server rendering)", () => {
    expect(typeof window).toBe("undefined");
    expect(readStorage("k")).toBeNull();
    expect(() => writeStorage("k", "v")).not.toThrow();
  });

  it("reads, writes and removes through localStorage", () => {
    const storage = fakeStorage();
    vi.stubGlobal("window", { localStorage: storage });
    writeStorage("crok.colorMode", "dark");
    expect(storage.map.get("crok.colorMode")).toBe("dark");
    expect(readStorage("crok.colorMode")).toBe("dark");
    expect(readStorage("missing")).toBeNull();
    writeStorage("crok.colorMode", null);
    expect(storage.removeItem).toHaveBeenCalledWith("crok.colorMode");
    expect(readStorage("crok.colorMode")).toBeNull();
  });

  it("swallows storage that throws (blocked storage, quota)", () => {
    const blocked = () => {
      throw new DOMException("denied", "SecurityError");
    };
    vi.stubGlobal("window", { localStorage: { getItem: blocked, setItem: blocked, removeItem: blocked } });
    expect(readStorage("k")).toBeNull();
    expect(() => writeStorage("k", "v")).not.toThrow();
    expect(() => writeStorage("k", null)).not.toThrow();
  });
});

describe("newClientId", () => {
  it("uses crypto.randomUUID when there is one", () => {
    const spy = vi.spyOn(crypto, "randomUUID").mockReturnValue("11111111-2222-4333-8444-555555555555");
    expect(newClientId()).toBe("11111111-2222-4333-8444-555555555555");
    expect(spy).toHaveBeenCalledOnce();
  });

  it("builds a v4 UUID from random bytes where randomUUID is missing (plain-http LAN)", () => {
    vi.stubGlobal("crypto", {
      getRandomValues: (bytes: Uint8Array) => {
        bytes.fill(0xff);
        return bytes;
      },
    });
    const id = newClientId();
    expect(id).toMatch(UUID_V4);
    expect(id).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
  });

  it("falls back when randomUUID throws", () => {
    vi.stubGlobal("crypto", {
      randomUUID: () => {
        throw new Error("insecure context");
      },
      getRandomValues: (bytes: Uint8Array) => {
        bytes.fill(0);
        return bytes;
      },
    });
    expect(newClientId()).toBe("00000000-0000-4000-8000-000000000000");
  });

  it("gives different ids each time", () => {
    const ids = new Set(Array.from({ length: 50 }, () => newClientId()));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(UUID_V4);
  });
});

describe("describeBrowser", () => {
  const UA = {
    chromeMac:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    safariIphone:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    safariMac:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    edgeWindows:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
    operaWindows:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/115.0.0.0",
    firefoxLinux: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
    chromeAndroid:
      "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
    chromeOS:
      "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    firefoxIpad: "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15",
  };

  it.each([
    [UA.chromeMac, "Chrome · macOS"],
    [UA.safariIphone, "Safari · iOS"],
    [UA.safariMac, "Safari · macOS"],
    [UA.edgeWindows, "Edge · Windows"],
    [UA.operaWindows, "Opera · Windows"],
    [UA.firefoxLinux, "Firefox · Linux"],
    [UA.chromeAndroid, "Chrome · Android"],
    [UA.chromeOS, "Chrome · ChromeOS"],
    [UA.firefoxIpad, "Safari · iOS"],
  ])("%s → %s", (ua, label) => {
    expect(describeBrowser(ua)).toBe(label);
  });

  it("says just Browser for an unknown agent", () => {
    expect(describeBrowser("")).toBe("Browser");
    expect(describeBrowser("curl/8.5.0")).toBe("Browser");
    expect(describeBrowser("SomeBot/1.0 (Windows)")).toBe("Browser · Windows");
  });
});

describe("normalizeUserCode", () => {
  it.each([
    ["bcdf-ghjk", "BCDF-GHJK"],
    ["BCDFGHJK", "BCDF-GHJK"],
    [" bc df gh jk ", "BCDF-GHJK"],
    ["bcd", "BCD"],
    ["bcdf", "BCDF"],
    ["bcdfg", "BCDF-G"],
    ["bcdf-ghjk-extra", "BCDF-GHJK"],
    ["12-34", ""],
    ["", ""],
    ["ab1cd2ef3gh", "ABCD-EFGH"],
  ])("%j → %j", (input, code) => {
    expect(normalizeUserCode(input)).toBe(code);
  });
});
