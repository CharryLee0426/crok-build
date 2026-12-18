import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

const alias = { "@shared": resolve(__dirname, "src/shared"), "@renderer": resolve(__dirname, "src/renderer") };

export default defineConfig({
  define: { __CROK_VERSION__: JSON.stringify("0.0.0-test") },
  test: {
    projects: [
      {
        resolve: { alias },
        test: { name: "unit", environment: "node", include: ["tests/unit/**/*.test.ts"] },
      },
      {
        plugins: [react()],
        resolve: { alias },
        define: { __CROK_VERSION__: JSON.stringify("0.0.0-test") },
        test: {
          name: "component", environment: "jsdom", include: ["tests/component/**/*.test.tsx"],
          setupFiles: ["tests/component/setup.ts"], css: false,
        },
      },
    ],
  },
});
