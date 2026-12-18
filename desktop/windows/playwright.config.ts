import { defineConfig } from "@playwright/test";

// End-to-end tests start the built app (npm run build) with Electron and the offline ACP fixture
// (desktop/macOS/Tests/Fixtures/mock-grok.py) as its harness.
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["junit", { outputFile: "test-results/e2e-junit.xml" }]] : "list",
  use: { trace: "off", screenshot: "only-on-failure" },
  outputDir: "test-results/e2e",
});
