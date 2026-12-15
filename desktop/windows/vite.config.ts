import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";

function repositoryVersion(): string {
  if (process.env.CROK_DESKTOP_VERSION) return process.env.CROK_DESKTOP_VERSION;
  try { return readFileSync(resolve(__dirname, "../../VERSION"), "utf8").trim(); } catch { return "0.0.0-dev"; }
}

export default defineConfig({
  root: resolve(__dirname, "src/renderer"),
  base: "./",
  plugins: [react(), tailwindcss()],
  define: { __CROK_VERSION__: JSON.stringify(repositoryVersion()) },
  resolve: { alias: { "@shared": resolve(__dirname, "src/shared"), "@renderer": resolve(__dirname, "src/renderer") } },
  build: {
    outDir: resolve(__dirname, "dist/renderer"),
    emptyOutDir: true,
    target: "chrome130",
    chunkSizeWarningLimit: 4000,
    sourcemap: true,
  },
});
