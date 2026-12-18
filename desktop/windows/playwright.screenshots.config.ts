import { defineConfig } from "@playwright/test";

// Screenshots of Crok Desktop for the online docs (relay/content/docs/screenshots.json), taken from the built app
// (npm run build) with the offline ACP fixture, once per interface language. Not part of the test suites:
//   xvfb-run -a npx playwright test -c playwright.screenshots.config.ts
export default defineConfig({
  testDir: "tests/screenshots",
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: { trace: "off", screenshot: "off" },
  outputDir: "test-results/screenshots",
});
