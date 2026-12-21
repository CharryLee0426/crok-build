# Crok Desktop for Windows

The Windows client of the same harness as [Crok Desktop for macOS](../macOS/README.md): an
Electron app that runs `crok agent stdio` per task and talks to it over the Agent Client Protocol,
with the macOS app's conversation, cards, commands, sheets, side panel, settings and strings.

## Install

From version 2.3.0, a [release](https://github.com/CharryLee0426/crok-build/releases) carries two
Windows builds of the app for 64-bit Windows 10 and 11:

- `Crok-Desktop-<version>-x64-Windows-Setup.exe`, the installer. It installs for the current
  user (no administrator rights) under `%LOCALAPPDATA%\Programs`, adds Start menu and
  desktop shortcuts, and opens the app when it finishes.
- `Crok-Desktop-<version>-x64-Windows.zip`, the same app without an installer. Unpack it anywhere
  and run `Crok Desktop.exe`.

The app includes Crok Build (`resources\crok\crok.exe`), the same runtime and TUI as the CLI, so
nothing else needs to be installed. On first launch, connect a model provider in
**Settings › Accounts**, as on macOS.

The app is not signed with a code-signing certificate, so Microsoft Defender SmartScreen may stop
the first launch with **Windows protected your PC**. Click **More info**, then **Run anyway**.

To use Crok Build in a terminal, click **Install** beside **Settings › Crok › Command line tool**.
It adds the folder of the app's `crok.exe` to your user `PATH`, so `crok` works in new PowerShell,
Windows Terminal and Command Prompt windows and updates with the app. The terminal in the side
panel runs PowerShell 7 (`pwsh`) when it is installed, else Windows PowerShell; **Terminal shell**
in the same section, or `CROK_SHELL`, picks another shell.

The TUI also ships on its own: `crok-<version>-x86_64-pc-windows-msvc.zip` holds `crok.exe`, and
`crok-<version>-x86_64-unknown-linux-gnu.tar.gz` and `…-aarch64-unknown-linux-gnu.tar.gz` hold
`crok` for Linux.

## Updates

**Help › Check for Updates…** (also at the bottom of Settings) looks for a newer release. **Install
and Relaunch** runs `crok upgrade` from a copy of the app's `crok.exe` in the temporary folder,
quits the app, waits for it to exit, and runs the new release's installer silently into the same
folder (`Setup.exe /S --updated /D=<folder>`), then opens the app again. As on macOS, the updater
first checks `SHA256SUMS.txt` against the maintainer's signing key compiled into `crok`, and each
download against that signed list. `crok upgrade` in a terminal does the same for the app's
`crok.exe`, and replaces a standalone `crok.exe` (from the release zip) in place.

## Build and test

Node.js 22 and npm, from this folder:

```sh
npm ci
npm run build          # dist/: the main process, preload and renderer
npm start              # run the built app (CROK_DESKTOP_HARNESS=<crok.exe> to choose the harness)
npm run dist           # release/: the installer and the zip (Windows only)
```

`npm run dist` bundles `CROK_RUNTIME`, else `target\x86_64-pc-windows-msvc\release\crok.exe`, else
`target\release\crok.exe` from the repository root (`cargo build -p xai-grok-pager-bin --release`).
The version is `CROK_VERSION`, else the repository's `VERSION`.

The tests run offline. The end-to-end tests run the macOS UI tests' fixture harness
(`../macOS/Tests/Fixtures/mock-grok.py`, through `python3`, or `python` on Windows) in place of
`crok`, so they need no `crok` build and no account:

| Command | What it covers |
| --- | --- |
| `npm run test:unit` | `tests/unit/`: the shared modules (ACP client, session reducer, commands, A2UI, markdown math, tokens, themes, updates…) and the main process (harness host, paths, git, files, terminal, upgrade) |
| `npm run test:component` | `tests/component/`: React components (composer, cards, sidebar, palette, sheets, settings, transcript, subagents' answers, A2UI images) in jsdom with a fake bridge |
| `npm run test:e2e` | `tests/e2e/`: the built app in Electron, driven by Playwright (conversation, permissions and questions, queue, slash commands, sheets, side panel, terminal, shortcuts, restarts, subagents' answers and spend) |
| `npm run typecheck`, `npm run typecheck:tests` | TypeScript, for the app and the tests |

`usage-report.spec.ts` is the one that needs a real crok, and is skipped unless `CROK_E2E_CROK` names it
(`target/debug/xai-grok-pager`, `.exe` on Windows): it checks that model usage reaches Grafana.

Build before `test:e2e`. On Linux the end-to-end tests need a display (`xvfb-run -a npm run test:e2e`)
and node-pty built from source (`npx node-gyp rebuild` in `node_modules/node-pty`); Windows uses its
prebuilt binary. `make test-desktop-windows`, from the repository root, runs all of the above.

The strings come from the macOS app's `Localizable.xcstrings` (`npm run l10n`), and the tutorial from
the TUI's pages (`python3 scripts/gen-tutorial.py`). `make check` fails when either is stale.

## Layout

- `src/shared/`: the protocol and state code with no Electron or DOM dependency, a port of the macOS
  app's Swift models (`acp-client`, `session`, `commands`, `a2ui`, `transcript`, `l10n`…).
- `src/main/`: the Electron main process: the harness host (one `crok agent stdio` per task), Git,
  files, terminals (node-pty), the `crok` command, updates and memory.
- `src/preload/`: the bridge the renderer calls (`window.crok`).
- `src/renderer/`: React 19 and Tailwind 4: the window, its components and the zustand store.
  `assets/fonts/` holds Pinyon Script (SIL Open Font License, `OFL.txt`), the welcome greeting's
  script hand in place of macOS's Snell Roundhand, which only ships with macOS. The installer copies
  the licence to `resources/licenses/`.
