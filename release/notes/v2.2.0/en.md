> **简体中文 · 日本語 · Español · Français · Deutsch**: translations of these notes follow the English text, under **Translations**.

Crok Desktop 2.2.0 is the native macOS app for this fork. It bundles crok, the agent runtime and the `crok` terminal UI, so there is nothing else to install. It follows 2.1.1, which brought the agent's questions to every device. 2.2.0 is a performance, reliability and polish release across the terminal harness, Crok Desktop, the remote-control relay and both phone apps: traces up to 500,000 records open in seconds, fast headless runs finish without waiting on disk bookkeeping, OpenRouter models whose listed output ceiling is higher than their backend allows now work automatically, Crok Desktop stops fetching remote images unasked and guards against hangs in streamed math, code and helper processes, and the phone apps now carry proper release version numbers along with cleaner sign-outs, history loading and error recovery.

This release is built and published by GitHub Actions, as soon as its pull request merges, as 2.1.1 was.

## Install

1. Download the disk image that matches your macOS version and open it. The table under **Which disk image to download** says which one.
2. Drag **Crok Desktop** onto **Applications**.
3. Open Crok Desktop from Applications. This build is not notarized, so the first time macOS says it cannot verify the app: click **Done**, open **System Settings › Privacy & Security**, click **Open Anyway** beside the Crok Desktop message, and confirm. You only do this once.
4. Sign in from **Settings › Accounts** with OpenRouter, OpenAI Codex, an Anthropic API key, a DeepSeek API key, a Meta Model API key or a GLM Coding Plan key.

Requires macOS 14 Sonoma or later on Apple silicon (M1 or later).

## Which disk image to download

Both images are Crok Desktop 2.2.0 and contain the same features. They differ only in the macOS SDK they were built against, which decides whether the window chrome uses Apple's Liquid Glass:

| Disk image | Built against | Use it on | Title bar |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.0-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 and later | Liquid Glass |
| `Crok-Desktop-2.2.0-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 and 15 | Frosted blur within the window |

On macOS 26 and later, prefer the macOS 26 SDK image for the Liquid Glass title bar. On macOS 14 or 15, take the macOS 15 SDK image. It also runs on later versions, so if you are not sure which macOS you have, it is the safe choice. The composer is drawn the same way in both images.

`crok-2.2.0-aarch64-apple-darwin.tar.gz` is the `crok` terminal UI on its own, for a Mac where you do not want the app: unpack it and put `crok` on your `PATH`. The phone apps are described under **Phone apps**. `SHA256SUMS.txt` lists the SHA-256 of every download, and `SHA256SUMS.txt.sig` is the signature of that list, which the updater checks.

## Phone apps

The Crok app for iPhone and Android follows your computers' sessions, shows their replies, permission requests and questions, and starts or steers tasks from anywhere. Both phone apps now carry the real release version (`2.2.0`) and build number instead of `1.0 (1)`, keep older history reachable when a long session's transcript splits into parts, let you retry a permission or question answer if the computer fails or drops it, and clear cached photos and files on sign-out. Install them over the ones from 2.1.1 to get these fixes. All three files sign in to the production relay.

- **Android 8.0 or later:** download `Crok-Android-2.2.0.apk` on the phone and open it, allowing your browser to install apps when Android asks, or run `adb install -r Crok-Android-2.2.0.apk`. It is signed with the release key that 2.0.0 introduced, so it installs over the APK of an earlier release. A Crok APK you built yourself is signed with another key and blocks the install: remove it first with `adb uninstall dev.chenli.crok.mobile`, or from the phone's settings.
- **iPhone and iPad, iOS 17 or later:** `Crok-iOS-2.2.0-unsigned.ipa` is not signed, because an app for iOS devices is signed with the Apple ID of whoever installs it. Install it with a sideloading tool such as AltStore or Sideloadly, which signs it with your Apple ID. With a free Apple ID, iOS stops opening the app after 7 days until you install it again. To build it yourself instead, use the **Release** configuration: Xcode's Run button builds Debug, which signs in to the test relay.
- **iOS Simulator:** `Crok-iOS-2.2.0-Simulator.zip` unpacks to `Crok.app`, for `xcrun simctl install booted Crok.app` on a Mac with Xcode.

To sign the phone in, tap **Continue with GitHub or Google**, sign in on the page that opens at https://crok.chenli.dev, and tap **Approve**. Then link each computer: run `crok remote login` on it and scan the QR code it shows from the app's **Settings › Link a computer**, or approve the computer on the web page that opens.

## Highlights

- **Traces up to 500,000 records, opened in seconds.** The trace viewer raises its limit from 100,000 to 500,000 records (256 MiB per file, 512 MiB total, 1 GiB decompressed archive) so long sessions are no longer truncated. Indexed lookups in the transcript builder and background preparation of the searchable explorer cut a ~465,000-record trace from minutes to a few seconds, and reloads in the git commit graph no longer cancel an active search.
- **Faster session persistence and startup.** Session persistence now batches `summary.json` counter rewrites per burst of appends and avoids redundant `F_FULLFSYNC` flushes on macOS, cutting post-answer waits on fast headless runs from ~20 seconds to under half a second. Startup uses cached provider model lists immediately and refreshes them in the background instead of blocking on slow network fetches.
- **OpenRouter models with overstated output limits just work.** Default OpenRouter `max_tokens` is capped at 131,072 (explicit per-model `max_completion_tokens` in `config.toml` is still honoured), and when a provider rejects an output limit, crok parses the allowed maximum, retries the request at once and remembers the limit in `~/.crok/learned-output-limits.json` for 30 days.
- **Privacy and rendering stability in Crok Desktop.** Replies and the side chat no longer auto-fetch remote web images unasked (showing a click-to-load link or placeholder instead, capped at 32 MiB); local reply images follow their saved copy and update when redrawn; image saves are atomic; and "Actual Size" in the image viewer uses the image's own pixels on Retina displays. Streamed LaTeX math and Dockerfile/Makefile code blocks can no longer hang or crash the app.
- **Durable desktop state and responsive helpers.** An unreadable `state.json` is now set aside with its transcripts instead of wiping history on the next launch; thumbs ratings and remote origin metadata are persisted to disk; imported harness tasks keep their fractional-second timestamps; cancelled updates no longer report failure; timed-out CLI runs and dead harnesses with open child pipes are cleaned up; and Files-panel filtering runs off the main thread.
- **More reliable browser, computer and terminal tools.** Computer use no longer leaves modifier keys stuck after chords or splits emojis across UTF-16 boundaries. Browser use no longer mistakes a busy browser for a dead one or opens new tabs in the user's own window after its last tab closes. Locale detection follows POSIX order (`LC_ALL`, `LC_MESSAGES`, `LANG`), and feedback slash commands are reserved against skill name collisions.
- **Resilient remote control across bridge, relay, web and phones.** The computer-side bridge survives transient token-refresh failures without signing out, truncates oversized diffs safely, drops stale offline viewer mutations, and resyncs dropped transcript writes from disk. The relay scales cleanly past 500 offline sessions per host and adds timeouts to stuck history and config commands. Web, iOS and Android re-enable permission and question cards when an answer fails or times out after 20 seconds, and both phone apps fix split-history pagination, clean up cached attachments on sign-out and surface actionable errors.

## Remote control

Every crok in this release signs in to the production relay at https://crok.chenli.dev, as 2.1.1 does, and keeps the sign-in it already has. Update each computer to crok 2.2.0 and install this release's phone apps to get the bridge, history-pagination and sign-out fixes.

## Feedback and Agent Observability

Reporting works as in 2.1.1: every crok reports each model call it makes, with its turns, tool runs, steps and guard checks, to [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) on the maintainer's Grafana Cloud stack, and `crok version --json` shows the host under `agentObservability`. A thumbs up or down from Crok Desktop or the terminal is recorded on that turn's conversation and as the `crok_feedback_rating` gauge; taking it back records it as neutral. In 2.2.0, an unreadable observability settings file no longer silently falls back to reporting, and concurrent crok versions keep each other's bridge runtime intact for 30 days.

To turn reporting off, add `agent_observability = false` under `[features]` in `~/.crok/config.toml`, or set `CROK_AGENT_OBSERVABILITY=0`. To report to your own stack, write `~/.crok/agento11y.env` with `crates/codegen/xai-grok-agento11y/setup.sh` from the repository.

## For developers

- CI and local verification: `make check` and the CI **Checks** job verify `cargo fmt`, shellcheck across the fork's scripts, Python syntax, eval and observability unit tests, desktop tutorial parity, 96 cross-client parity constants, desktop/TUI command parity and tracked document references; the **All builds** job now always runs so cancelled runs cannot pass as green.
- Releases: phone apps are versioned from `VERSION` with monotonic build numbers, `release/publish.sh` checks existing tags before building and builds with `--locked`, and `release/notes/assemble.py` enforces GitHub's release-body size cap upfront.
- Evals and observability: eval fixture checks strip secret environment variables, enforce a 5-minute timeout and disable Python bytecode caching; the release eval job rejects artifacts containing the provider key; o11y backfill tracks exported score ids and preserves alerts for temporarily quiet metrics.
- Releases are made by `.github/workflows/release.yml` as before: when a pull request that bumps `VERSION` merges into `main`, it builds, checks and signs every file, runs the eval gate and publishes the release with the notes in `release/notes/v2.2.0/`.

## Signing

2.2.0 is signed by the same "Crok Code Signing" certificate as 2.1.1, 2.1.0, 2.0.4, 2.0.3, 2.0.2, 2.0.1, 2.0.0, 1.5.2 and 1.5.3. macOS ties privacy permissions to the signature, so what you allowed for 2.1.1 (Screen Recording, Accessibility, microphone, speech recognition) carries over to 2.2.0. The build is not notarized, so a new install needs the **Open Anyway** step above once.

The Android app is signed with the release key that 2.0.0 introduced. The iOS app is not signed, as **Phone apps** explains. The signed list of checksums is a separate thing: it lets the updater check a download, and it does not change how macOS treats the app.

## Upgrading from 2.1.1

Use **Crok Desktop › Check for Updates…**, or `crok upgrade` in a terminal with Crok Desktop quit. This update is made in place, into the installed `Crok Desktop.app`, so it keeps its place in the Dock and Finder and no old copy is left in the Trash. It takes the image built against the same SDK as the installed app (macOS26-SDK or macOS15-SDK), never the other one.

Sign-in to your model providers, settings, tasks and the relay all carry over: 2.2.0 talks to the same production relay as 2.1.1. Update every computer you use with the relay to crok 2.2.0 and install this release's phone apps, as **Phone apps** above says.

## Details

- Bundles crok `{{CROK_VERSION}}`.
- Built by GitHub Actions from tag `desktop-v2.2.0` at `{{COMMIT}}` on `main`. The macOS 26 SDK image was built with Xcode {{XCODE26}} against the macOS {{SDK26}} SDK, the macOS 15 SDK image with Xcode {{XCODE15}} against the macOS {{SDK15}} SDK, and the standalone `crok` against the macOS {{TUI_SDK}} SDK.
- Both images are arm64, signed by the Crok Code Signing certificate and not notarized, and both run on macOS 14 Sonoma or later.
- The iOS app (`dev.chenli.crok.mobile`) is a Release build made with Xcode {{XCODE26}}; the Android app is a release build for Android 8.0 or later.
- The SHA-256 checksums are at the end of these notes and in `SHA256SUMS.txt`, which covers the phone apps too. `release/README.md` in the repository shows how to check the list's signature by hand.
