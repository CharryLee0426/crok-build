import { defineConfig, devices } from "@playwright/test";

/**
 * The web app's browser end-to-end suite (`npm run test:e2e:web`): Chromium against `next dev` on a fixed port, with
 * made-up Clerk and Convex settings so nothing real is reached. The specs (tests/e2e) drive the dev-only `/preview`
 * gallery, which renders the signed-in screens on fixtures, plus the public pages and the security headers.
 *
 * Offline by design: every request that leaves localhost is aborted (tests/e2e/fixtures.ts), and a dev-browser cookie
 * keeps Clerk's development middleware from redirecting page loads to its handshake on the Clerk domain.
 */

const PORT = 3107;
const BASE_URL = `http://localhost:${PORT}`;

/**
 * `next dev` recognises coding agents by these variables and then checks npm for advisories before it starts (a
 * network call that fails offline); they are cleared for the server so a test run behaves the same anywhere.
 */
const AGENT_VARIABLES = [
  "AI_AGENT",
  "CLAUDECODE",
  "CLAUDE_CODE",
  "CLAUDE_CODE_ENTRYPOINT",
  "CURSOR_AGENT",
  "CURSOR_TRACE_ID",
  "GEMINI_CLI",
  "CODEX_SANDBOX",
  "CODEX_THREAD_ID",
  "AUGMENT_AGENT",
  "OPENCODE_CLIENT",
  "REPL_ID",
];

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  // The first visit to each route compiles it.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: BASE_URL,
    trace: "off",
    screenshot: "off",
    video: "off",
    locale: "en-US",
    timezoneId: "UTC",
    storageState: {
      cookies: [
        {
          // Clerk's development instances want a dev-browser token; with one, a signed-out visit just renders.
          name: "__clerk_db_jwt",
          value: "dvb_e2e",
          domain: "localhost",
          path: "/",
          expires: -1,
          httpOnly: false,
          secure: false,
          sameSite: "Lax",
        },
      ],
      origins: [],
    },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next dev --port ${PORT}`,
    url: `${BASE_URL}/icon.svg`,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
    stdout: "ignore",
    stderr: "pipe",
    env: {
      ...Object.fromEntries(AGENT_VARIABLES.map((name) => [name, ""])),
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk",
      CLERK_SECRET_KEY: "sk_test_dummy",
      NEXT_PUBLIC_CONVEX_URL: "https://example.convex.cloud",
      CLERK_TELEMETRY_DISABLED: "1",
      NEXT_PUBLIC_CLERK_TELEMETRY_DISABLED: "1",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
