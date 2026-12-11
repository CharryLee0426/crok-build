> **简体中文 · 日本語 · Español · Français · Deutsch**: translations of these notes follow the English text, under **Translations**.

Crok Desktop 2.2.1 is the native macOS app for this fork. It bundles crok, the agent runtime and the `crok` terminal UI, so there is nothing else to install. It follows 2.2.0, which focused on trace performance, reliability and polish. 2.2.1 adds Google A2A agent team orchestration and native A2UI v1.0 interactive surface rendering across the backend and every client, a new Overview side panel and model provider icons in Crok Desktop, built-in GitHub Releases updates on Android, and Crok version reporting, complete guides and a `/btw` image-flicker fix in the terminal UI.

This release is built and published by GitHub Actions, as soon as its pull request merges, as 2.2.0 was.

## Install

1. Download the disk image that matches your macOS version and open it. The table under **Which disk image to download** says which one.
2. Drag **Crok Desktop** onto **Applications**.
3. Open Crok Desktop from Applications. This build is not notarized, so the first time macOS says it cannot verify the app: click **Done**, open **System Settings › Privacy & Security**, click **Open Anyway** beside the Crok Desktop message, and confirm. You only do this once.
4. Sign in from **Settings › Accounts** with OpenRouter, OpenAI Codex, an Anthropic API key, a DeepSeek API key, a Meta Model API key or a GLM Coding Plan key.

Requires macOS 14 Sonoma or later on Apple silicon (M1 or later).

## Which disk image to download

Both images are Crok Desktop 2.2.1 and contain the same features. They differ only in the macOS SDK they were built against, which decides whether the window chrome uses Apple's Liquid Glass:

| Disk image | Built against | Use it on | Title bar |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.1-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 and later | Liquid Glass |
| `Crok-Desktop-2.2.1-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 and 15 | Frosted blur within the window |

On macOS 26 and later, prefer the macOS 26 SDK image for the Liquid Glass title bar. On macOS 14 or 15, take the macOS 15 SDK image. It also runs on later versions, so if you are not sure which macOS you have, it is the safe choice. The composer is drawn the same way in both images.

`crok-2.2.1-aarch64-apple-darwin.tar.gz` is the `crok` terminal UI on its own, for a Mac where you do not want the app: unpack it and put `crok` on your `PATH`. The phone apps are described under **Phone apps**. `SHA256SUMS.txt` lists the SHA-256 of every download, and `SHA256SUMS.txt.sig` is the signature of that list, which the updater checks.

## Phone apps

The Crok app for iPhone and Android follows your computers' sessions, shows their replies, permission requests, questions and interactive A2UI surfaces, and starts or steers tasks from anywhere. Both phone apps carry release version `2.2.1` and render native A2UI v1.0 surfaces (SwiftUI on iOS, Jetpack Compose Material 3 on Android). The Android app can also check GitHub Releases from **Profile**, verify the signed checksums (`SHA256SUMS.txt` and `SHA256SUMS.txt.sig`), show localized release notes and install updates directly. Install them over the ones from 2.2.0 to get these features. All three files sign in to the production relay.

- **Android 8.0 or later:** download `Crok-Android-2.2.1.apk` on the phone and open it, allowing your browser to install apps when Android asks, or run `adb install -r Crok-Android-2.2.1.apk`. It is signed with the release key that 2.0.0 introduced, so it installs over the APK of an earlier release. A Crok APK you built yourself is signed with another key and blocks the install: remove it first with `adb uninstall dev.chenli.crok.mobile`, or from the phone's settings.
- **iPhone and iPad, iOS 17 or later:** `Crok-iOS-2.2.1-unsigned.ipa` is not signed, because an app for iOS devices is signed with the Apple ID of whoever installs it. Install it with a sideloading tool such as AltStore or Sideloadly, which signs it with your Apple ID. With a free Apple ID, iOS stops opening the app after 7 days until you install it again. To build it yourself instead, use the **Release** configuration: Xcode's Run button builds Debug, which signs in to the test relay.
- **iOS Simulator:** `Crok-iOS-2.2.1-Simulator.zip` unpacks to `Crok.app`, for `xcrun simctl install booted Crok.app` on a Mac with Xcode.

To sign the phone in, tap **Continue with GitHub or Google**, sign in on the page that opens at https://crok.chenli.dev, and tap **Approve**. Then link each computer: run `crok remote login` on it and scan the QR code it shows from the app's **Settings › Link a computer**, or approve the computer on the web page that opens.

## Highlights

- **Google A2A agent teams and A2UI v1.0 across backend and every client.** Crok now speaks Google A2A v0.3.0 (AgentCard discovery, JSON-RPC and HTTP+JSON client/server, SSE streaming and a hybrid remote+local team manager) and Google A2UI v1.0 interactive surfaces. Agents can coordinate remote and local peers with `a2a_team` and render rich interactive surfaces with `render_a2ui`; the CLI adds `crok a2a serve` and `crok a2a discover`. Native A2UI v1.0 Basic Catalog renderers and interactive action dispatch ship in Crok Desktop (alongside an A2A Team inspector), the web app, iOS and Android.
- **Crok Desktop Overview side panel.** The right side panel now opens on an **Overview** tab with workspace shortcuts, GitHub pull request status (CI checks, review decisions and diff stats via the `gh` CLI with a public GitHub REST API fallback) and live or settled subagents with inline inspect, stop and message controls plus an active-subagent indicator dot.
- **Provider company icons in Crok Desktop.** Model pickers, compact conversation rows, the model popover and the Models panel now display monochrome vector provider marks for OpenAI, Anthropic, xAI, Google, DeepSeek, Meta, Z.ai, OpenRouter, Mistral, Qwen, Moonshot and MiniMax (resolving OpenRouter models to their creator when known), and the thinking-level picker drops the brain icon.
- **Built-in update checks on Android.** From **Profile**, Crok for Android now checks GitHub Releases for newer versions, verifies the Ed25519 signature of `SHA256SUMS.txt` and the APK's SHA-256 digest, shows release notes in your language and starts the system installer.
- **Crok version in the TUI, `/btw` flicker fix and complete guides.** The terminal UI now shows Crok's own release version (`2.2.1`) in the welcome banner, `/session-info`, status line and CLI version output (keeping `upstreamVersion` in `crok version --json`). Opening `/btw` during a running task no longer flickers inline scrollback images. `/help` now covers the full command catalog with alias/description search and argument pickers, all user guides are embedded, and `/btw` questions about Crok TUI usage include compact on-disk guide excerpts.

## Remote control

Every crok in this release signs in to the production relay at https://crok.chenli.dev, as 2.2.0 does, and keeps the sign-in it already has. The relay adds support for A2UI surface events (`a2ui`) and interactive surface actions (`a2ui_action` via `commands:sendA2uiAction`). Update each computer to crok 2.2.1 and install this release's phone apps to use A2UI surfaces remotely and the new Android updater.

## Feedback and Agent Observability

Reporting is unchanged from 2.2.0: every crok reports each model call it makes, with its turns, tool runs, steps and guard checks, to [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) on the maintainer's Grafana Cloud stack, and `crok version --json` shows the host under `agentObservability`. A thumbs up or down from Crok Desktop or the terminal is recorded on that turn's conversation and as the `crok_feedback_rating` gauge; taking it back records it as neutral.

To turn reporting off, add `agent_observability = false` under `[features]` in `~/.crok/config.toml`, or set `CROK_AGENT_OBSERVABILITY=0`. To report to your own stack, write `~/.crok/agento11y.env` with `crates/codegen/xai-grok-agento11y/setup.sh` from the repository.

## For developers

- A2A and A2UI: the new `xai-grok-a2a` crate implements A2A v0.3.0 and A2UI v1.0 (surface registry, RFC 6901 JSON Pointer, Basic Catalog validation and A2A DataPart bridging); `[a2a]` and `[a2ui]` configure them in `~/.crok/config.toml`, with ACP extensions `x.ai/a2ui/action` and `x.ai/a2a/status`.
- Relay schema: `relay/convex/schema.ts` adds the `a2ui` event kind and `a2ui_action` command type (`commands:sendA2uiAction`); both additions are backward-compatible with existing rows.
- Releases are made by `.github/workflows/release.yml` as before: when a pull request that bumps `VERSION` merges into `main`, it builds, checks and signs every file, runs the eval gate and publishes the release with the notes in `release/notes/v2.2.1/`.

## Signing

2.2.1 is signed by the same "Crok Code Signing" certificate as 2.2.0, 2.1.1, 2.1.0, 2.0.4, 2.0.3, 2.0.2, 2.0.1, 2.0.0, 1.5.2 and 1.5.3. macOS ties privacy permissions to the signature, so what you allowed for 2.2.0 (Screen Recording, Accessibility, microphone, speech recognition) carries over to 2.2.1. The build is not notarized, so a new install needs the **Open Anyway** step above once.

The Android app is signed with the release key that 2.0.0 introduced. The iOS app is not signed, as **Phone apps** explains. The signed list of checksums is a separate thing: it lets the updater check a download, and it does not change how macOS treats the app.

## Upgrading from 2.2.0

Use **Crok Desktop › Check for Updates…**, or `crok upgrade` in a terminal with Crok Desktop quit. This update is made in place, into the installed `Crok Desktop.app`, so it keeps its place in the Dock and Finder and no old copy is left in the Trash. It takes the image built against the same SDK as the installed app (macOS26-SDK or macOS15-SDK), never the other one.

Sign-in to your model providers, settings, tasks and the relay all carry over: 2.2.1 talks to the same production relay as 2.2.0. Update every computer you use with the relay to crok 2.2.1 and install this release's phone apps, as **Phone apps** above says.

## Details

- Bundles crok `{{CROK_VERSION}}`.
- Built by GitHub Actions from tag `desktop-v2.2.1` at `{{COMMIT}}` on `main`. The macOS 26 SDK image was built with Xcode {{XCODE26}} against the macOS {{SDK26}} SDK, the macOS 15 SDK image with Xcode {{XCODE15}} against the macOS {{SDK15}} SDK, and the standalone `crok` against the macOS {{TUI_SDK}} SDK.
- Both images are arm64, signed by the Crok Code Signing certificate and not notarized, and both run on macOS 14 Sonoma or later.
- The iOS app (`dev.chenli.crok.mobile`) is a Release build made with Xcode {{XCODE26}}; the Android app is a release build for Android 8.0 or later.
- The SHA-256 checksums are at the end of these notes and in `SHA256SUMS.txt`, which covers the phone apps too. `release/README.md` in the repository shows how to check the list's signature by hand.
