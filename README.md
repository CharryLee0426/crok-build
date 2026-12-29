<div align="center">

<h1>Crok (<code>crok</code>)</h1>

**Crok** is a terminal-based AI coding agent and agentic harness. It runs as a
full-screen TUI that understands your codebase, edits files, executes shell
commands, searches the web, and manages long-running tasks — interactively,
headlessly for scripting/CI, or embedded in editors via the Agent Client
Protocol (ACP). It also ships **Crok Desktop**, a native macOS client for the
same harness, and Crok Desktop for Windows. The TUI runs on macOS, Linux and
Windows (PowerShell).

Crok is an independent open-source project. It is not an official product of
any company. Install a [release](https://github.com/CharryLee0426/crok-build/releases),
or build it from this checkout.

[What Crok includes](#what-crok-includes) ·
[Managing several sessions](#managing-several-sessions) ·
[Building from source](#building-from-source) ·
[macOS desktop app](#macos-desktop-app) ·
[Windows desktop app](#windows-desktop-app) ·
[Development](#development) ·
[License](#license)

</div>

## What Crok includes

- **Name and home.** The command is `crok`, the desktop app is **Crok Desktop**,
  and state lives in `~/.crok` (override with `CROK_HOME`). Every `CROK_X`
  environment variable overrides the matching `GROK_X` variable. Project `.grok/`
  folders and `AGENTS.md` files keep their existing names and format.
- **Model providers.** Sign in with `crok login openrouter` or
  `crok login openai-codex`, add a key with `crok login anthropic` (the Claude
  API), `crok login deepseek`, `crok login meta` (the Meta Model API) or
  `crok login glm` (a GLM Coding Plan), or set `OPENROUTER_API_KEY`,
  `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `META_API_KEY` or `ZAI_API_KEY`.
  The first interactive
  launch asks which provider to use. Vendor account sign-in is removed; use any
  model through OpenRouter or an OpenAI-compatible endpoint. See the
  [authentication guide](crates/codegen/xai-grok-pager/docs/user-guide/02-authentication.md).
- **Updates from Crok's releases.** `crok upgrade` installs the latest
  [GitHub release](https://github.com/CharryLee0426/crok-build/releases) over
  itself, or into Crok Desktop's own bundle when it is the app's bundled copy;
  **Crok Desktop › Check for Updates…** does the same from the app. Releases are
  signed, and the public key is built in (see [`release/README.md`](release/README.md)).
  An update must meet the installed copy's code signature requirement, so the
  permissions macOS gave it (Accessibility, Screen Recording…) carry over.
  The old `crok update` command is off; updates come from `crok upgrade`.
- **Trace viewers.** `crok trace` and the in-TUI `/trace` show an agent's turns,
  tool calls, and reasoning in the terminal or as a self-contained HTML page.
- **Voice dictation** transcribes with OpenRouter models.
- **Browser and computer use** with any provider: the `browser` tool works in a
  window of its own in the Chrome you already use (or another Chromium-based
  browser), signed in as you, or in a profile of its own when you set
  `[toolset.browser] profile = "crok"`; the `computer` tool sees the screen and
  uses the mouse and keyboard (macOS). Both follow Anthropic's
  browser and computer toolsets and are off until turned on with `/browser-use`
  and `/computer-use`, in Settings, or under `[features]`. See the
  [browser and computer use guide](crates/codegen/xai-grok-pager/docs/user-guide/28-browser-and-computer-use.md).
- **Phone use** with any provider, on by default: the `phone` tool sees and uses
  an iPhone through the Mac's iPhone Mirroring, or an Android phone over USB or
  Wi‑Fi debugging (Crok downloads Google's adb itself when it is missing), after
  [phone-harness](https://github.com/ShawnPana/phone-harness). `/phone-use`, Settings,
  or `[features] phone_use` turns it off. See the
  [phone use guide](crates/codegen/xai-grok-pager/docs/user-guide/29-phone-use.md).
- **Crok Desktop**, a SwiftUI app for macOS 14+, and **Crok Desktop for Windows**, an
  Electron app for 64-bit Windows 10 and 11 with the same features (see below).
- **Linux and PowerShell.** Releases carry the TUI for Linux (x86_64 and aarch64) and
  Windows, and `crok upgrade` updates either. On Windows the shell tool and the
  terminal run PowerShell 7 (`pwsh`) when it is installed, else Windows PowerShell;
  `CROK_SHELL` chooses another shell on any platform.

Model ids, theme ids, the Rust crate names (`xai-grok-*`), and config file names
keep their existing names for compatibility with existing configs and sessions.

## Managing several sessions

Use one conversation to coordinate a goal, then check the **Inbox** to see
which sessions need you. In a conversation with subagents enabled, try

```text
/coordinate Investigate the failing build and review the release notes in parallel. Verify both and report blockers together.
/coordinate status
```

The first command asks the agent to delegate independent work and verify the
results. The second reads this conversation’s saved child-session records
without a model request. Each child can use tokens and tools.

| Client | Find the next decision |
| --- | --- |
| Full-screen terminal | Type `/inbox`, then press Enter on a session. Use `Ctrl+\` to return. |
| macOS desktop | Choose **Inbox** in the sidebar or press **⌥⌘I**. |
| Windows desktop | Choose **Inbox** in the sidebar or press **Ctrl+Alt+I**. |
| Web, iOS and Android | Open **Inbox** from Sessions and choose **Review next**. |

Requests come first, then failures and unread results. Running sessions
stay out of the badge. Open the session to answer or approve. For work on
another computer, set up [remote control](#remote-control) on that computer.
Switching conversations leaves Live screen sharing active. Stop it with
`/computer-use stop` before switching operators.

See the [session coordination design and review](SESSION_COORDINATION.md)
for scope, safety limits and a walkthrough.

## Building from source

macOS, Linux and Windows are supported build hosts; CI builds and tests the TUI on
Linux (x86_64, aarch64) and Windows. `make help` lists the build, test and install
targets.

### Workspace test builds

Test builds (`crok-test`, Crok Desktop Test) sign in to the **dev** remote
control relay; every other build (`make build`, `make deploy`, the desktop app,
releases) uses the **prod** relay.

### Build cache and disk space

Prefer a seeded worktree (`make cache-hooks`) to
`CARGO_TARGET_DIR=<main>/target`. A shared target directory makes builds wait
for each other's lock, and builds in different checkouts overwrite each other's
binaries.

## macOS desktop app

See the [desktop guide](desktop/macOS/README.md) for installing, updating and
using the app. Every build, test builds included, is signed with the same
self-signed certificate (`release/codesign.sh`), so macOS keeps the Screen
Recording, Accessibility and microphone permissions it gave the previous build.
The app and disk image are not notarized. Updates are installed when you ask for
them (**Check for Updates…** or `crok upgrade`), never by themselves.

The test app (`make build-test-desktop`) uses the `dev.chenli.crok.desktop.test`
bundle identifier, a workspace-local state file, an icon with an orange
**TESTING** pill, and a build script guard that keeps it from changing the
global `/usr/local/bin/crok` link.

## Windows desktop app

See the [Windows desktop guide](desktop/windows/README.md) for installing, updating,
building and testing it. A release carries an installer
(`Crok-Desktop-<version>-x64-Windows-Setup.exe`, per user, no administrator rights)
and a portable zip; both bundle the release's `crok.exe`. The app is not
code-signed, so SmartScreen asks before its first launch. Like the macOS app, it
installs updates only when you ask (**Check for Updates…** or `crok upgrade`).

## Remote control

Follow and steer the sessions on your computers from a phone or a browser: read
the transcript as it streams, send a prompt, stop the running turn, and see the
session's model, tokens, cost and plan.

```sh
crok remote login --server https://<deployment>.convex.cloud   # optional on a computer
crok remote status
crok remote logout
```

In the TUI use `/remote` (`login`, `logout`, `on`, `off`); in Crok Desktop,
**Settings › Remote control**. This sign-in is separate from model-provider
sign-in. Phones sign in with GitHub or Google through the web app, which is also
where computers are approved.

- [`relay/`](relay/) — the relay (Convex) and the web app (Next.js on Vercel,
  Clerk sign-in).
- [`mobile/iOS`](mobile/iOS/README.md) and [`mobile/Android`](mobile/Android/README.md)
  — the phone apps.
- `crates/codegen/crok-remote` and `xai-grok-shell/src/remote_control` — the
  computer side, which mirrors each running crok process's sessions.

## Development

`make check` runs the checks that need no build, and `make test-shell` runs the whole `xai-grok-shell`
suite with the larger stack and the home of its own that it needs.

### Testing

Crok's capabilities are covered at three layers, all offline (no model, no network, no signed-in
`~/.crok`): **unit** tests of single functions, **component** tests of one crate or module wired to its real
collaborators with fake HTTP servers and temp homes, and **end-to-end** tests across process and network
boundaries (the real `crok` binary against a mock model, a real A2A client and server, the relay's flows across
computers and phones, the web app in Chromium).

- `make test` runs the quick suites: Crok's crates (`crok-remote`, `crok-upgrade`, `xai-grok-a2a`,
  `xai-grok-models`, `xai-grok-i18n`, `xai-grok-agento11y`), the relay's vitest projects (`unit`, `component`,
  `convex`, under `relay/tests/`), the telemetry bridge's tests, and `make check`, which runs the scripts' Python
  suites (`evals/`, `observability/`, `release/`, `bin/`, `.github/scripts/`, `desktop/macOS/scripts/`).
- `make test-e2e` builds the whole binary and runs `crates/codegen/xai-grok-pager-bin/tests/` (CLI, headless and
  ACP over stdio), the TUI in a pseudo-terminal, Crok's modules inside the larger crates, and the
  relay's Playwright suite (`relay/tests/e2e/`, against `next dev`).

- `make test-tui-pc` runs the TUI's Linux and PowerShell suites: the upgrader's Linux and Windows assets and
  installer flow, shell selection, and the binary and its TUI driven through PowerShell (skipped without `pwsh`).
- `make test-desktop-windows` runs Crok Desktop for Windows' unit (`tests/unit/`), component (`tests/component/`,
  React in jsdom) and end-to-end (`tests/e2e/`, Playwright driving the built Electron app) suites, against the
  macOS UI tests' fixture harness.

Run `npm ci` in `relay/`, in `crates/codegen/xai-grok-agento11y/bridge/` and in `desktop/windows/` first. The Swift
(Crok Desktop, iOS) and Kotlin (Android) suites run on their own toolchains, as before.

## Continuous integration

The last job of [`.github/workflows/ci.yml`](.github/workflows/ci.yml),
**All builds**, passes only when every other job succeeded. The
"Protect main" ruleset requires it with no bypass, so a pull request cannot merge
while any client fails to compile. A new job only needs adding to that job's
`needs` list; the ruleset stays as it is. Beyond **Checks**, CI mostly compiles:
the Swift and Kotlin test suites, most Rust suites and `cargo clippy` stay local.
The exceptions are **TUI (Linux x86_64 and aarch64)** and **TUI (Windows,
PowerShell)**, which build `crok` and run the
`make test-tui-pc` suites, and **Desktop (Windows)**, which runs the Windows app's
typecheck, unit, component and end-to-end tests and packages it.

[Retry unassigned macOS jobs](.github/workflows/retry-macos.yml) watches **CI** and
**Release** once the workflow is on the default branch. When GitHub explicitly reports
that it could not assign a hosted Mac, a Linux job requests **Re-run failed jobs**.
This preserves successful builds and reruns their failed peers and downstream checks.
The wait is one, two and four minutes for attempts 1, 2 and 3. Manual reruns count
towards the four-attempt limit. The original run shows the new attempt.

The retry requires a current branch or open pull request in this repository. A queue
warning alone, a manual cancellation or another build or test failure prevents a
retry. **All builds** still has to pass. See [the release guide](release/README.md)
for how this affects publication.

The ruleset is kept in
[`.github/rulesets/protect-main.json`](.github/rulesets/protect-main.json).
Apply it as a repository admin, to a new repository or after changing the file
(name the repository: `{owner}/{repo}` is `CharryLee0426/crok-build`):

```sh
gh api repos/CharryLee0426/crok-build/rulesets      # the ruleset's <id>
gh api -X PUT repos/CharryLee0426/crok-build/rulesets/<id> --input .github/rulesets/protect-main.json
gh api -X POST repos/<owner>/<repo>/rulesets --input .github/rulesets/protect-main.json   # a new repository
```

To repeat a job locally, run its command from the workflow. The macOS 15 SDK build
is the one that needs more than that:

```sh
SDKROOT=/Library/Developer/CommandLineTools/SDKs/MacOSX15.4.sdk \
  swift build --package-path desktop/macOS --configuration release --build-system native
```

## License

First-party code in this repository is licensed under the **Apache License,
Version 2.0** — see [`LICENSE`](LICENSE). The Grok and Grok Build names belong
to their owner.

Third-party and vendored code remains under its original licenses. See:

- [`THIRD-PARTY-NOTICES`](THIRD-PARTY-NOTICES) — crates.io / git dependencies,
  bundled UI themes, and **in-tree source ports** (including openai/codex and
  sst/opencode tool implementations)
- [`crates/codegen/xai-grok-tools/THIRD_PARTY_NOTICES.md`](crates/codegen/xai-grok-tools/THIRD_PARTY_NOTICES.md)
  — crate-local notice for the codex and opencode ports (license texts +
  Apache §4(b) change notice)
- [`third_party/NOTICE`](third_party/NOTICE) — vendored Mermaid-stack index
