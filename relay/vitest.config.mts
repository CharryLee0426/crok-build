import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/**
 * The relay's offline test suites (`npm test`):
 *
 *   unit       tests/unit/**       pure modules of the web app (lib/) and the Convex functions (convex/lib/), in Node
 *   component  tests/component/**  React components rendered into jsdom with Testing Library
 *   convex     tests/convex/**     the Convex queries, mutations and HTTP actions against convex-test's in-memory backend
 *
 * The browser end-to-end suite is Playwright's (playwright.config.ts, `npm run test:e2e:web`). Tests live outside
 * convex/ so `convex deploy` never bundles them.
 */
const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": root.replace(/\/$/, "") } },
  test: {
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["tests/unit/**/*.test.{ts,tsx}"], environment: "node" },
      },
      {
        extends: true,
        test: {
          name: "component",
          include: ["tests/component/**/*.test.{ts,tsx}"],
          environment: "jsdom",
          setupFiles: ["tests/component/setup.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "convex",
          include: ["tests/convex/**/*.test.ts"],
          environment: "edge-runtime",
          server: { deps: { inline: ["convex-test"] } },
        },
      },
    ],
  },
});
