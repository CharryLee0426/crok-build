<div align="center">

<h1>Crok (<code>crok</code>)</h1>

**Crok** is a terminal-based AI coding agent and agentic harness. It runs as a
full-screen TUI that understands your codebase, edits files, executes shell
commands, searches the web, and manages long-running tasks — interactively,
headlessly for scripting/CI, or embedded in editors via the Agent Client
Protocol (ACP). It also ships **Crok Desktop**, a native macOS client for the
same harness.

Crok is a personal fork. It is not an official product of any company. Install
one of the fork's own [releases](https://github.com/CharryLee0426/crok-build/releases),
or build it from this checkout.

[What this fork changes](#what-this-fork-changes) ·
[Building from source](#building-from-source) ·
[macOS desktop app](#macos-desktop-app) ·
[Syncing with upstream](#syncing-with-upstream) ·
[Documentation](#documentation) ·
[Repository layout](#repository-layout) ·
[Development](#development) ·
[License](#license)

</div>

## What this fork changes

- **Name and home.** The command is `crok`, the desktop app is **Crok Desktop**,
  and state lives in `~/.crok` (override with `CROK_HOME`). Every `CROK_X`
  environment variable overrides the matching upstream `GROK_X`. Project `.grok/`
  folders and `AGENTS.md` files are read exactly as upstream reads them.
- **Model providers.** Sign in with `crok login openrouter` or
  `crok login openai-codex`, add a key with `crok login anthropic` (the Claude
  API), `crok login deepseek`, `crok login meta` (the Meta Model API) or
  `crok login glm` (a GLM Coding Plan), or set `OPENROUTER_API_KEY`,
  `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `META_API_KEY` or `ZAI_API_KEY`.
  The first interactive
  launch asks which provider to use. Vendor account sign-in is removed; use any
  model through OpenRouter or an OpenAI-compatible endpoint. See the
  [authentication guide](crates/codegen/xai-grok-pager/docs/user-guide/02-authentication.md).
- **Updates from this fork's releases.** `crok upgrade` installs the latest
  [GitHub release](https://github.com/CharryLee0426/crok-build/releases) over
  itself, or into Crok Desktop's own bundle when it is the app's bundled copy;
  **Crok Desktop › Check for Updates…** does the same from the app. Releases are
  signed, and the public key is built in (see [`release/README.md`](release/README.md)).
  An update must meet the installed copy's code signature requirement, so the
  permissions macOS gave it (Accessibility, Screen Recording…) carry over.
  grok's own `crok update` is off: it would install the official grok.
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
- **Crok Desktop**, a SwiftUI app for macOS 14+ (see below).

Model ids, theme ids, the Rust crate names (`xai-grok-*`), and config file names
are unchanged, so upstream merges stay small.

### Importing settings from an existing install

```sh
make import-grok-config
```

This copies settings, sessions, and desktop app state from a previous
`~/.grok` and its desktop support folder into their crok locations. It never
overwrites a file crok already has, so it is safe to run again.

## Building from source

Requirements:

- **Rust** — the toolchain is pinned by [`rust-toolchain.toml`](rust-toolchain.toml).
  Use rustup's `cargo`; the Makefile picks it automatically even when another
  `cargo` (for example Homebrew's) comes first on `PATH`.
- **[DotSlash](https://dotslash-cli.com)** — required so hermetic tools under
  [`bin/`](bin/) (notably [`bin/protoc`](bin/protoc)) can download and run.
  Install it and ensure `dotslash` is on your `PATH` **before** building:

  ```sh
  cargo install dotslash
  # or: prebuilt packages — https://dotslash-cli.com/docs/installation/
  /usr/bin/env dotslash --help   # sanity check
  ```

- **protoc** — proto codegen resolves [`bin/protoc`](bin/protoc) via DotSlash,
  or falls back to a `protoc` on `PATH` / `$PROTOC`.
- macOS and Linux are supported build hosts; Windows builds are best-effort
  and not currently tested from this tree.

```sh
make                                       # release TUI: target/release/xai-grok-pager
make deploy                                # build + install TUI to ~/.local/bin/crok
cargo run -p xai-grok-pager-bin            # build + launch the TUI
cargo check -p xai-grok-pager-bin          # fast validation
```

The binary artifact is named `xai-grok-pager`; `make deploy` installs it as
`crok`. Put `~/.local/bin` on your `PATH`, or choose another destination with
`make deploy BINDIR=/path/to/bin`. `CARGO_TARGET_DIR` overrides the build output
directory. `make`, `make build`, and `make deploy` build only the CLI/TUI;
the desktop app has its own commands below. Run `make help` for the full list.

### Workspace test builds

Build a test TUI and launch it with a workspace-only command:

```sh
make build-test-tui
PATH="$PWD/bin:$PATH" crok-test
```

Add `export PATH="$PWD/bin:$PATH"` to the current shell once if you want to type
`crok-test` directly. The launcher runs this checkout's build and refuses to
run when the current directory is outside the workspace. The compiled test TUI
stays under `target/test-builds/`; the small `bin/crok-test` file is the only
repository file added to the command path.

Test builds (`crok-test`, Crok Desktop Test) sign in to the **dev** remote
control relay; every other build (`make build`, `make deploy`, the desktop app,
releases) uses the **prod** relay. `CROK_RELAY_ENV=dev|prod` overrides it, and
`relay/README.md` ("Two environments") has the whole picture, including the
web app and the phone apps (`make clients-prod`, `make clients-test`).

### Build cache and disk space

Cargo never deletes anything from `target/`. Each Cargo.lock bump, feature
change or toolchain update leaves a whole old generation of artifacts and
incremental sessions behind, and every git worktree compiles all dependencies
into its own `target/` again. [`bin/crok-build-cache`](bin/crok-build-cache)
keeps that in check:

```sh
make cache-hooks    # once per clone: seed new worktrees, prune in the background
make cache-status   # size and stale part of every target dir of this repository
make cache-prune    # delete superseded and unused build products now
```

- **Seeding.** A new worktree gets a copy-on-write clone (APFS `clonefile`, or
  reflinks on Btrfs/XFS) of the main checkout's `target/`. It costs no disk
  until files change, so the worktree pays only for what it rebuilds, and it
  starts warm instead of cold. The clone's units for this repository's own
  crates are marked dirty, so they are rebuilt from the worktree's sources;
  only the ~900 registry crates are reused. `make build` seeds too, and
  `bin/crok-build-cache seed` does it by hand. Under `~/Documents`, macOS
  may refuse to clone files that another app created (`Operation not
  permitted`); seeding is then skipped and the first build starts cold, as
  before.
- **Pruning.** Cargo's fingerprints record each unit's dependencies. The tool
  keeps everything reachable from the newest build of each top-level target
  (binaries, test binaries) built in the last 14 days, plus anything built in
  the last 6 hours, and deletes the rest. It takes cargo's own lock first and
  skips a directory cargo is building in. Hand-made folders such as
  `target/test-builds` are never touched. Tune it with
  `CROK_BUILD_CACHE_KEEP_DAYS` and `CROK_BUILD_CACHE_GRACE_HOURS`, or turn the
  hooks off with `CROK_BUILD_CACHE_AUTO=0`.

Prefer a seeded worktree to `CARGO_TARGET_DIR=<main>/target`. A shared target
directory makes builds wait for each other's lock, and builds in different
checkouts overwrite each other's binaries.

## macOS desktop app

[Crok Desktop](desktop/macOS/README.md) is a native SwiftUI client for macOS 14+
with project and task navigation, streaming conversations, tool approvals,
saved harness sessions, a side panel with files, changes, side chat, and a
terminal, and native equivalents of every TUI command. It drives this
repository's harness through ACP and shares the CLI's provider credentials and
configuration.

```sh
make build-desktop
open "desktop/macOS/dist/Crok Desktop.app"

# Build the separate TESTING-badged test app inside this workspace:
make build-test-desktop
open "target/test-builds/desktop/Crok Desktop Test.app"

# Or build and install it to ~/Applications:
make deploy-desktop

# Or build the drag-to-Applications installer:
make dmg-desktop    # desktop/macOS/dist/Crok-Desktop-<version>-<arch>.dmg
```

The desktop build first builds the release Rust harness and embeds it in the
app, so the app and its disk image need no separate crok install. Its
**Settings › Command line** switch links `/usr/local/bin/crok` to the bundled
TUI for use in any terminal. Set `CROK_BINARY=/path/to/crok` to reuse an
existing harness and compile only the desktop app. `DESKTOP_INSTALL_DIR`
overrides the desktop install directory. It requires Swift 5.9+ and a macOS 14+
SDK; build with Xcode 26+ for Liquid Glass on macOS 26.

The test app uses the `dev.chenli.crok.desktop.test` bundle identifier, a
workspace-local state file, an icon with an orange **TESTING** pill, and a
build script guard that keeps it from changing the global `/usr/local/bin/crok`
link. Every build, test builds included, is signed with the same self-signed
certificate (`release/codesign.sh`), so macOS keeps the Screen Recording,
Accessibility and microphone permissions it gave the previous build. The app and
disk image are not notarized. Updates are installed when you ask for them
(**Check for Updates…** or `crok upgrade`), never by themselves. See the
[desktop guide](desktop/macOS/README.md) for
installing, development builds, shortcuts, and local data storage.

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

- [`relay/`](relay/README.md) — the relay (Convex), the web app (Next.js on
  Vercel, Clerk sign-in), setup steps, and the [design](relay/DESIGN.md).
- [`mobile/iOS`](mobile/iOS/README.md) and [`mobile/Android`](mobile/Android/README.md)
  — the phone apps.
- `crates/codegen/crok-remote` and `xai-grok-shell/src/remote_control` — the
  computer side, which mirrors each running crok process's sessions.

## Syncing with upstream

An `upstream` remote tracks the original source this fork is derived from.
Merge `upstream/main` into `charlie/dev`, then:

- Keep removed vendor-account features out: `/login`, `/logout`, `/privacy`, the
  vendor entries in the first-run chooser and welcome screen, vendor voice, and
  the desktop's account, billing, and subscription screens.
- Rebrand new user-visible strings from `grok` to `crok`. Only string
  literals, help text, and docs change; identifiers and crate names stay.
  Code that upstream moves to another file loses its crok wording, so check
  moved text too.
- Keep the SpaceXAI name out of the text. Name xAI where a reader needs to
  know who receives data, and leave the vendor unnamed elsewhere. `LICENSE`
  keeps its copyright line.
- Rebuild with `make build-test-tui` and `make build-test-desktop`.

## Documentation

The user guide ships with the pager crate:
[`crates/codegen/xai-grok-pager/docs/user-guide/`](crates/codegen/xai-grok-pager/docs/user-guide/)
— getting started, keyboard shortcuts, slash commands, configuration, theming,
MCP servers, skills, plugins, hooks, headless mode, sandboxing, and more.

## Repository layout

| Path | Contents |
|------|----------|
| `crates/codegen/xai-grok-pager-bin` | Composition-root package; builds the `xai-grok-pager` binary |
| `crates/codegen/xai-grok-pager` | The TUI: scrollback, prompt, modals, rendering |
| `crates/codegen/xai-grok-shell` | Agent runtime + leader/stdio/headless entry points |
| `crates/codegen/xai-grok-tools` | Tool implementations (terminal, file edit, search, ...) |
| `crates/codegen/xai-grok-workspace` | Host filesystem, VCS, execution, checkpoints |
| `crates/codegen/...` | The rest of the CLI crate closure (config, MCP, markdown, sandbox, ...) |
| `crates/common/`, `crates/build/`, `prod/mc/` | Small shared leaf crates pulled in by the closure |
| `third_party/` | Vendored upstream source (Mermaid diagram stack, SwiftTerm) |
| `desktop/macOS/` | Crok Desktop: SwiftUI client, ACP transport, tests, and app packaging |
| `crates/codegen/crok-remote` | Remote control on the computer: sign-in, credentials, the relay link, `crok remote` |
| `relay/` | Remote control relay (Convex) and web app (Next.js, Vercel, Clerk) |
| `mobile/iOS/`, `mobile/Android/` | The Crok phone apps (SwiftUI; Kotlin + Jetpack Compose) |
| `bin/` | `crok-test` launcher, `crok-import-grok`, `crok-build-cache`, and DotSlash tools |

A small `SOURCE_REV` file at the root records the upstream monorepo commit SHA
of the last upstream sync.

> [!IMPORTANT]
> The root `Cargo.toml` (workspace members, dependency versions, lints,
> profiles) is **generated** upstream — treat it as read-only. Prefer editing
> per-crate `Cargo.toml` files.

## Development

```sh
cargo check -p <crate>        # always target specific crates; full-workspace builds are slow
cargo test -p xai-grok-config # per-crate tests
cargo clippy -p <crate>       # lint config: clippy.toml at the repo root
cargo fmt --all               # rustfmt.toml at the repo root
swift test --package-path desktop/macOS   # desktop tests
make check                    # the checks that need no build (what CI's "Checks" job runs)
```

The whole `xai-grok-shell` suite needs a larger test stack and a home of its own (some of its tests
overflow the default 2 MiB stack in a debug build, and others read whatever the real `~/.crok` is
signed in to):

```sh
RUST_MIN_STACK=67108864 GROK_HOME="$(mktemp -d)" cargo test -p xai-grok-shell --lib
```

## Continuous integration

Every pull request into `main` runs [`.github/workflows/ci.yml`](.github/workflows/ci.yml),
which compiles each client, checks the release notes and runs the checks that
need no build:

| Job | Runner | Builds |
|-----|--------|--------|
| TUI | `macos-26` | `cargo build --locked -p xai-grok-pager-bin` (debug), with DotSlash for `bin/protoc` |
| Desktop (macOS 26 SDK) | `macos-26` | `swift build --configuration release` of `desktop/macOS` with the newest Xcode 26 |
| Desktop (macOS 15 SDK) | `macos-15` | the same against the newest macOS 15 SDK, like the macOS 15 release image |
| iOS | `macos-26` | `xcodebuild build` of `mobile/iOS` for iOS devices, unsigned, with the newest Xcode 26 |
| Android | `ubuntu-latest` | `./gradlew :app:assembleDebug` in `mobile/Android` |
| Release notes | `ubuntu-latest` | `release/notes/check.sh --unreleased`: a `VERSION` with no release yet needs its notes in `release/notes/v<version>/` |
| Checks | `ubuntu-latest` | `make check` (shellcheck over the fork's scripts, its Python, the eval runner's and observability tool's unit tests, the desktop tutorial against the terminal's pages, `cargo fmt --check`), then the relay's type checks and offline check scripts |

The last job, **All builds**, passes only when every job above succeeded. The
"Protect main" ruleset requires it with no bypass, so a pull request cannot merge
while any client fails to compile. A new job only needs adding to that job's
`needs` list; the ruleset stays as it is. Runs on `main` keep the build caches
warm for pull requests. Beyond **Checks**, CI only compiles: the Rust, Swift
and Kotlin test suites and `cargo clippy` stay local.

Merging a pull request that bumps `VERSION` releases that version:
[`.github/workflows/release.yml`](.github/workflows/release.yml) builds the
production TUI, both Crok Desktop disk images, the iOS app and the Android APK,
signs and checks them, and publishes them as one GitHub release with notes in six
languages. [`release/README.md`](release/README.md) ("Releases from GitHub
Actions") has the details and the one-time `release/ci-secrets.sh` setup.

The ruleset is kept in
[`.github/rulesets/protect-main.json`](.github/rulesets/protect-main.json):
pull requests only into the default branch, no deletion or force push, and the
**All builds** check from GitHub Actions. Apply it as a repository admin, to a
new repository or after changing the file (name the repository: `gh api`'s
`{owner}/{repo}` can resolve to the `upstream` remote):

```sh
gh api repos/CharryLee0426/crok-build/rulesets      # the ruleset's <id>
gh api -X PUT repos/CharryLee0426/crok-build/rulesets/<id> --input .github/rulesets/protect-main.json
gh api -X POST repos/<owner>/<repo>/rulesets --input .github/rulesets/protect-main.json   # a new repository
```

To repeat a job locally, run its command from the table. The macOS 15 SDK build
is the one that needs more than that:

```sh
SDKROOT=/Library/Developer/CommandLineTools/SDKs/MacOSX15.4.sdk \
  swift build --package-path desktop/macOS --configuration release --build-system native
```

## License

First-party code in this repository is licensed under the **Apache License,
Version 2.0** — see [`LICENSE`](LICENSE). This fork's changes are offered under
the same license. The Grok and Grok Build names belong to their owner; crok is
not affiliated with or endorsed by the upstream project.

Third-party and vendored code remains under its original licenses. See:

- [`THIRD-PARTY-NOTICES`](THIRD-PARTY-NOTICES) — crates.io / git dependencies,
  bundled UI themes, and **in-tree source ports** (including openai/codex and
  sst/opencode tool implementations)
- [`crates/codegen/xai-grok-tools/THIRD_PARTY_NOTICES.md`](crates/codegen/xai-grok-tools/THIRD_PARTY_NOTICES.md)
  — crate-local notice for the codex and opencode ports (license texts +
  Apache §4(b) change notice)
- [`third_party/NOTICE`](third_party/NOTICE) — vendored Mermaid-stack index
