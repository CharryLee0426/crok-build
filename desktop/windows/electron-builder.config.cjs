// Packages Crok Desktop for Windows: an NSIS installer (per-user, no admin prompt) and a portable zip.
//
//   CROK_VERSION     the release version (defaults to the repository's VERSION file)
//   CROK_RUNTIME     the crok.exe to bundle as resources/crok/crok.exe (defaults to
//                    ../../target/x86_64-pc-windows-msvc/release/crok.exe, then ../../target/release/crok.exe)
//
// The installer's name is the one `crok upgrade` downloads: Crok-Desktop-<version>-x64-Windows-Setup.exe,
// installed silently with `/S --updated /D=<dir>`.
const fs = require("node:fs");
const path = require("node:path");

const repository = path.resolve(__dirname, "..", "..");
const version = (process.env.CROK_VERSION || fs.readFileSync(path.join(repository, "VERSION"), "utf8")).trim().replace(/^v/, "");
if (!/^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`Not a release version: ${version}`);

function runtime() {
  const candidates = [
    process.env.CROK_RUNTIME,
    path.join(repository, "target", "x86_64-pc-windows-msvc", "release", "crok.exe"),
    path.join(repository, "target", "release", "crok.exe"),
  ].filter(Boolean);
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found && process.env.CROK_REQUIRE_RUNTIME === "1") throw new Error(`crok.exe not found; looked in:\n  ${candidates.join("\n  ")}`);
  if (!found) console.warn("electron-builder: no crok.exe to bundle; the app will look for crok on PATH.");
  return found;
}

const crok = runtime();

/** @type {import("electron-builder").Configuration} */
module.exports = {
  appId: "dev.chenli.crok.desktop", // the macOS bundle identifier; main.ts sets the same AppUserModelID
  productName: "Crok Desktop",
  // `crok upgrade` finds the install folder by this name (WINDOWS_APP_EXECUTABLE in crok-upgrade).
  executableName: "Crok Desktop",
  copyright: "Copyright © Crok contributors",
  extraMetadata: { version, main: "dist/main/main.js" },
  directories: { output: "release", buildResources: "build" },
  files: ["dist/**/*", "package.json", "!**/*.map"],
  asar: true,
  asarUnpack: ["**/node_modules/node-pty/**"],
  // node-pty is an N-API module with a win32-x64 prebuild, so it needs no rebuild against Electron.
  npmRebuild: false,
  extraResources: [
    { from: "build/icon.png", to: "icon.png" },
    // The welcome greeting's script face is bundled in the renderer; its licence travels with the app.
    { from: "src/renderer/assets/fonts/OFL.txt", to: "licenses/PinyonScript-OFL.txt" },
    ...(crok ? [{ from: crok, to: "crok/crok.exe" }] : []),
  ],
  win: {
    icon: "build/icon.ico",
    target: [{ target: "nsis", arch: ["x64"] }, { target: "zip", arch: ["x64"] }],
    artifactName: "Crok-Desktop-${version}-x64-Windows.${ext}",
    // Signed in CI when WIN_CSC_LINK / WIN_CSC_KEY_PASSWORD are set; electron-builder skips signing otherwise.
    signtoolOptions: { publisherName: "Crok" },
  },
  nsis: {
    artifactName: "Crok-Desktop-${version}-x64-Windows-Setup.${ext}",
    oneClick: true,
    perMachine: false,
    allowElevation: false,
    deleteAppDataOnUninstall: false,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: "Crok Desktop",
    runAfterFinish: true,
    installerIcon: "build/icon.ico",
    uninstallerIcon: "build/icon.ico",
  },
  publish: null,
};
