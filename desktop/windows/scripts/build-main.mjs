// Bundles the main process and the preload script with esbuild. node-pty and electron stay external:
// node-pty is a native module electron-builder unpacks next to the app.
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const watch = process.argv.includes("--watch");
let version = process.env.CROK_DESKTOP_VERSION;
if (!version) {
  try { version = readFileSync(join(root, "..", "..", "VERSION"), "utf8").trim(); } catch { version = "0.0.0-dev"; }
}

const common = {
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  sourcemap: true,
  external: ["electron", "node-pty"],
  logLevel: "info",
  absWorkingDir: root,
};

await Promise.all([
  build({ ...common, entryPoints: ["src/main/main.ts"], outfile: "dist/main/main.js", define: { "process.env.CROK_DESKTOP_BUILD_VERSION": JSON.stringify(version) } }),
  build({ ...common, entryPoints: ["src/preload/preload.ts"], outfile: "dist/preload/preload.js" }),
]);
if (watch) console.log("esbuild: built once; rerun to rebuild");
