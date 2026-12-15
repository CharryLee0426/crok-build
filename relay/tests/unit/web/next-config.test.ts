import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Profile › Version as next.config.ts fixes it at build time (`CROK_WEB_VERSION`): the release, from deploy.sh,
 * ../VERSION or package.json, then the commit. Every way the web app is built names the release that crok, Crok
 * Desktop and the phone apps carry, a Vercel build from a push included, which has neither deploy.sh's variables nor,
 * when Vercel builds relay/ alone, ../VERSION.
 */

const fs = vi.hoisted(() => ({ hideRepository: false, refused: 0 }));
vi.mock("node:fs", async (original) => {
  const real = await original<typeof import("node:fs")>();
  const readFileSync = ((path: Parameters<typeof real.readFileSync>[0], ...rest: unknown[]) => {
    if (fs.hideRepository && String(path).endsWith("VERSION")) {
      fs.refused += 1;
      throw Object.assign(new Error(`ENOENT: no such file or directory, open '${String(path)}'`), { code: "ENOENT" });
    }
    return (real.readFileSync as (...args: unknown[]) => unknown)(path, ...rest);
  }) as typeof real.readFileSync;
  return { ...real, default: { ...real, readFileSync }, readFileSync };
});

const config = (await import("@/next.config")).default;
const pkg = (await import("@/package.json")).default;
const repositoryVersion = readFileSync(new URL("../../../../VERSION", import.meta.url), "utf8").trim();

function builtVersion(): string | undefined {
  return config("phase-production-build").env?.CROK_WEB_VERSION;
}

afterEach(() => {
  fs.hideRepository = false;
  fs.refused = 0;
  vi.unstubAllEnvs();
});

describe("CROK_WEB_VERSION", () => {
  it("is the release and commit deploy.sh passes", () => {
    vi.stubEnv("CROK_WEB_RELEASE", "9.8.7");
    vi.stubEnv("CROK_WEB_COMMIT", "abcdef0123");
    expect(builtVersion()).toBe("9.8.7 (abcdef0)");
  });

  it("reads ../VERSION in a local build, with Vercel's commit when there is one", () => {
    vi.stubEnv("CROK_WEB_RELEASE", "");
    vi.stubEnv("CROK_WEB_COMMIT", "");
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "");
    expect(builtVersion()).toBe(repositoryVersion);
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "1234567890abcdef");
    expect(builtVersion()).toBe(`${repositoryVersion} (1234567)`);
  });

  it("is package.json's release, never a bare commit, when the build has relay/ alone", () => {
    fs.hideRepository = true;
    vi.stubEnv("CROK_WEB_RELEASE", "");
    vi.stubEnv("CROK_WEB_COMMIT", "");
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "1234567890abcdef");
    expect(builtVersion()).toBe(`${pkg.version} (1234567)`);
    vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "");
    expect(builtVersion()).toBe(pkg.version);
    expect(fs.refused).toBe(2);
  });

  it("package.json carries the same release as VERSION", () => {
    // .github/scripts/check-parity.py checks this too; release/set-version.sh writes both.
    expect(pkg.version).toBe(repositoryVersion);
  });
});
