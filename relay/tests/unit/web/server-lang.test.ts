import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The first render's language on the server (lib/server-lang.ts) and the web version string (lib/version.ts). Both
 * are server-only modules; `server-only` and Next's request headers are stood in for, so each case sets the cookie
 * and Accept-Language a request would carry.
 */

const request = vi.hoisted(() => ({ cookie: undefined as string | undefined, accept: null as string | null, docs: null as string | null }));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "crok-lang" && request.cookie !== undefined ? { name, value: request.cookie } : undefined),
  }),
  headers: async () => ({
    get: (name: string) => {
      const lower = name.toLowerCase();
      if (lower === "accept-language") return request.accept;
      if (lower === "x-crok-docs-lang") return request.docs;
      return null;
    },
  }),
}));

const { pageTitle, serverLang } = await import("@/lib/server-lang");
const { webVersion } = await import("@/lib/version");
const pkg = (await import("@/package.json")).default;

beforeEach(() => {
  request.cookie = undefined;
  request.accept = null;
  request.docs = null;
});

describe("serverLang", () => {
  it("follows the footer choice in the cookie", async () => {
    request.cookie = "ja";
    request.accept = "de";
    await expect(serverLang()).resolves.toEqual({ lang: "ja", choice: "ja", fixed: false });
  });

  it("falls back to Accept-Language on auto", async () => {
    request.accept = "fr-CA,fr;q=0.9,en;q=0.8";
    await expect(serverLang()).resolves.toEqual({ lang: "fr", choice: "auto", fixed: false });
  });

  it("ignores a cookie that is not a language", async () => {
    request.cookie = "klingon";
    request.accept = "zh-TW";
    await expect(serverLang()).resolves.toEqual({ lang: "zh-Hans", choice: "auto", fixed: false });
  });

  it("is English when the request says nothing", async () => {
    await expect(serverLang()).resolves.toEqual({ lang: "en", choice: "auto", fixed: false });
  });
});

describe("serverLang on a docs page", () => {
  it("renders in the language the address names, over the cookie and Accept-Language", async () => {
    request.docs = "de";
    request.cookie = "ja";
    request.accept = "fr";
    await expect(serverLang()).resolves.toEqual({ lang: "de", choice: "ja", fixed: true });
  });

  it("keeps the visitor's own choice for the footer", async () => {
    request.docs = "zh-Hans";
    await expect(serverLang()).resolves.toEqual({ lang: "zh-Hans", choice: "auto", fixed: true });
  });

  it("ignores a header that is not a language", async () => {
    request.docs = "xx";
    request.accept = "es";
    await expect(serverLang()).resolves.toEqual({ lang: "es", choice: "auto", fixed: false });
  });
});

describe("pageTitle", () => {
  it("translates into the visitor's language", async () => {
    await expect(pageTitle("nav_sessions")).resolves.toBe("Sessions");
    request.cookie = "de";
    const german = await pageTitle("nav_sessions");
    expect(german).not.toBe("Sessions");
    expect(german.length).toBeGreaterThan(0);
  });
});

describe("webVersion", () => {
  it("is the build's version when set, else package.json's", () => {
    vi.stubEnv("CROK_WEB_VERSION", "1.2.3 (abc1234)");
    expect(webVersion()).toBe("1.2.3 (abc1234)");
    vi.stubEnv("CROK_WEB_VERSION", "");
    expect(webVersion()).toBe(pkg.version);
    vi.unstubAllEnvs();
  });
});
