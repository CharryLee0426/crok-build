> **简体中文 · 日本語 · Español · Français · Deutsch**: translations of these notes follow the English text, under **Translations**.

Crok Desktop 2.2.2 is the native macOS app for this fork. It bundles crok, the agent runtime and the `crok` terminal UI, so there is nothing else to install. It follows 2.2.1, which added Google A2A agent teams and A2UI v1.0 interactive surfaces. 2.2.2 makes those interactive cards appear in the conversation with no setup on every client, moves the Overview onto a card over the conversation that also shows what the session has cost, makes `--permission-mode` apply to the whole session, and fixes the bugs that a new offline test suite found.

This release is built and published by GitHub Actions, as soon as its pull request merges, as 2.2.1 was.

## Install

1. Download the disk image that matches your macOS version and open it. The table under **Which disk image to download** says which one.
2. Drag **Crok Desktop** onto **Applications**.
3. Open Crok Desktop from Applications. This build is not notarized, so the first time macOS says it cannot verify the app: click **Done**, open **System Settings › Privacy & Security**, click **Open Anyway** beside the Crok Desktop message, and confirm. You only do this once.
4. Sign in from **Settings › Accounts** with OpenRouter, OpenAI Codex, an Anthropic API key, a DeepSeek API key, a Meta Model API key or a GLM Coding Plan key.

Requires macOS 14 Sonoma or later on Apple silicon (M1 or later).

## Which disk image to download

Both images are Crok Desktop 2.2.2 and contain the same features. They differ only in the macOS SDK they were built against, which decides whether the window chrome uses Apple's Liquid Glass:

| Disk image | Built against | Use it on | Title bar |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.2-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 and later | Liquid Glass |
| `Crok-Desktop-2.2.2-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 and 15 | Frosted blur within the window |

On macOS 26 and later, prefer the macOS 26 SDK image for the Liquid Glass title bar. On macOS 14 or 15, take the macOS 15 SDK image. It also runs on later versions, so if you are not sure which macOS you have, it is the safe choice. The composer is drawn the same way in both images.

`crok-2.2.2-aarch64-apple-darwin.tar.gz` is the `crok` terminal UI on its own, for a Mac where you do not want the app: unpack it and put `crok` on your `PATH`. The phone apps are described under **Phone apps**. `SHA256SUMS.txt` lists the SHA-256 of every download, and `SHA256SUMS.txt.sig` is the signature of that list, which the updater checks.

## Phone apps

The Crok app for iPhone and Android follows your computers' sessions, shows their replies, permission requests, questions and interactive A2UI surfaces, and starts or steers tasks from anywhere. Both phone apps carry release version `2.2.2`. Their A2UI cards now match Crok Desktop's: they accept cards in the older A2UI v0.8 and v0.9 formats as well as v1.0, show Markdown in a card's text, open a card's links, and draw secondary buttons the way the platform does. On Android a single-choice picker keeps its choice, a card's action is sent only once the card's checks pass, and a card the agent closed leaves a short notice instead of vanishing. Install them over the ones from 2.2.1 to get these changes; on Android, **Profile** can also find and install the update, as 2.2.1 added. All three files sign in to the production relay.

- **Android 8.0 or later:** download `Crok-Android-2.2.2.apk` on the phone and open it, allowing your browser to install apps when Android asks, or run `adb install -r Crok-Android-2.2.2.apk`. It is signed with the release key that 2.0.0 introduced, so it installs over the APK of an earlier release. A Crok APK you built yourself is signed with another key and blocks the install: remove it first with `adb uninstall dev.chenli.crok.mobile`, or from the phone's settings.
- **iPhone and iPad, iOS 17 or later:** `Crok-iOS-2.2.2-unsigned.ipa` is not signed, because an app for iOS devices is signed with the Apple ID of whoever installs it. Install it with a sideloading tool such as AltStore or Sideloadly, which signs it with your Apple ID. With a free Apple ID, iOS stops opening the app after 7 days until you install it again. To build it yourself instead, use the **Release** configuration: Xcode's Run button builds Debug, which signs in to the test relay.
- **iOS Simulator:** `Crok-iOS-2.2.2-Simulator.zip` unpacks to `Crok.app`, for `xcrun simctl install booted Crok.app` on a Mac with Xcode.

To sign the phone in, tap **Continue with GitHub or Google**, sign in on the page that opens at https://crok.chenli.dev, and tap **Approve**. Then link each computer: run `crok remote login` on it and scan the QR code it shows from the app's **Settings › Link a computer**, or approve the computer on the web page that opens.

## Highlights

- **Interactive A2UI cards in the conversation, with no setup.** When an agent builds an interactive card, it now appears in the conversation in Crok Desktop, the web app, iOS and Android without any configuration; in 2.2.1 the card tool was missing from the default toolsets and its live updates never reached the app. The card tool is in every default toolset, showing a card never asks for permission and never holds up plan or auto mode, and what you type or choose in a card is kept when the agent updates it. In Crok Desktop a card is a row of the transcript: it keeps its full height, is there again when you reopen the conversation, and is found by search and included in Markdown export. Cards in the older A2UI v0.8 and v0.9 formats work beside v1.0 ones.
- **The Overview is a card over the conversation, with the session's cost.** The Overview leaves the side panel for a card in the conversation's top-right corner. Show or hide it from its toolbar button or with ⌥⌘O, or fold it to a one-line summary; Crok Desktop remembers the choice. The card keeps Review, Pull Requests and Subagents, and adds what the session has cost so far, from crok's own record. A cost crok has not reported shows as unknown, never as $0.00, and an estimated or partial one is marked as such. While the card is open, the transcript moves left so your messages never sit under it; in a window too narrow for that, the card folds instead. The links to Files, Terminal, Side chat, Browser and Plugins stay in the side panel.
- **`--permission-mode` applies to the whole session.** `crok -p … --permission-mode acceptEdits` now approves edits by itself, in headless runs and in the terminal UI alike. Before, the flag only reached subagents. Your organization's managed `defaultMode` still wins over the flag, and the flag wins over the `defaultMode` of your own user, project and local settings.
- **Fixes found by a new test suite.** Every part this fork adds now has offline tests, and they found these bugs, all fixed:
  - A2A: a failed delegation no longer stays "working"; a task waiting for your input or for a sign-in is no longer marked complete, and ends its stream; a canceled task stays canceled when a late update arrives; a malformed request gets a proper JSON-RPC error; and a team agent can be named by its display name as well as its id.
  - A2UI: a link that hides a script behind a tab or a control character is refused as unsafe, and an update into a list inside a card is no longer dropped.
  - Web app: a dragged row can be dropped into the last place, and a pinch zoom in the photo viewer is no longer undone when you let go.
  - `crok upgrade` on Linux no longer fails with "text file busy".

## Remote control

Every crok in this release signs in to the production relay at https://crok.chenli.dev, as 2.2.1 does, and keeps the sign-in it already has. The relay's web app now shows Markdown in card headings and captions and accepts the older A2UI v0.8 and v0.9 card formats, and the relay no longer writes a computer's commands, pending questions and attachments again when they have not changed. Update each computer to crok 2.2.2 and install this release's phone apps to get the A2UI fixes everywhere.

## Feedback and Agent Observability

Reporting is unchanged from 2.2.1: every crok reports each model call it makes, with its turns, tool runs, steps and guard checks, to [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) on the maintainer's Grafana Cloud stack, and `crok version --json` shows the host under `agentObservability`. A thumbs up or down from Crok Desktop or the terminal is recorded on that turn's conversation and as the `crok_feedback_rating` gauge; taking it back records it as neutral.

To turn reporting off, add `agent_observability = false` under `[features]` in `~/.crok/config.toml`, or set `CROK_AGENT_OBSERVABILITY=0`. To report to your own stack, write `~/.crok/agento11y.env` with `crates/codegen/xai-grok-agento11y/setup.sh` from the repository.

## For developers

- Tests: every suite runs offline, with no model, no network and no signed-in `~/.crok`. `make test` runs the quick ones and `make test-e2e` the ones that build the whole binary or drive a browser; **Testing** in `README.md` lists them. They cover the fork's crates, the `crok` binary end to end against a scripted mock model (CLI, headless runs, ACP, the TUI in a pseudo-terminal), the relay's units, React components and Convex functions, the telemetry bridge, and the scripts.
- CI: `.github/workflows/a2ui-e2e.yml` renders A2UI cards on macOS, the iOS Simulator and Android and keeps the screenshots, `.github/workflows/overview-e2e.yml` does the same for the Overview card, and the Checks job now runs the relay's vitest suites.
- Permissions: `--permission-mode` is now a tier of permission resolution, between managed `defaultMode` and the `defaultMode` of user, project and local settings, recorded as coming from the command line. `bypassPermissions` and `auto` still come from the launch flags, and leader mode warns that the other modes have no effect there.
- A2UI: `render_a2ui` is in the default and primary toolsets and counts as read-only for permissions, and on `x.ai/a2ui/action` the card's edited data model is synced back before the agent is prompted.
- Releases are made by `.github/workflows/release.yml` as before: when a pull request that bumps `VERSION` merges into `main`, it builds, checks and signs every file, runs the eval gate and publishes the release with the notes in `release/notes/v2.2.2/`.

## Signing

2.2.2 is signed by the same "Crok Code Signing" certificate as 2.2.1, 2.2.0, 2.1.1, 2.1.0, 2.0.4, 2.0.3, 2.0.2, 2.0.1, 2.0.0, 1.5.2 and 1.5.3. macOS ties privacy permissions to the signature, so what you allowed for 2.2.1 (Screen Recording, Accessibility, microphone, speech recognition) carries over to 2.2.2. The build is not notarized, so a new install needs the **Open Anyway** step above once.

The Android app is signed with the release key that 2.0.0 introduced. The iOS app is not signed, as **Phone apps** explains. The signed list of checksums is a separate thing: it lets the updater check a download, and it does not change how macOS treats the app.

## Upgrading from 2.2.1

Use **Crok Desktop › Check for Updates…**, or `crok upgrade` in a terminal with Crok Desktop quit. This update is made in place, into the installed `Crok Desktop.app`, so it keeps its place in the Dock and Finder and no old copy is left in the Trash. It takes the image built against the same SDK as the installed app (macOS26-SDK or macOS15-SDK), never the other one.

Sign-in to your model providers, settings, tasks and the relay all carry over: 2.2.2 talks to the same production relay as 2.2.1. Update every computer you use with the relay to crok 2.2.2 and install this release's phone apps, as **Phone apps** above says.

## Details

- Bundles crok `{{CROK_VERSION}}`.
- Built by GitHub Actions from tag `desktop-v2.2.2` at `{{COMMIT}}` on `main`. The macOS 26 SDK image was built with Xcode {{XCODE26}} against the macOS {{SDK26}} SDK, the macOS 15 SDK image with Xcode {{XCODE15}} against the macOS {{SDK15}} SDK, and the standalone `crok` against the macOS {{TUI_SDK}} SDK.
- Both images are arm64, signed by the Crok Code Signing certificate and not notarized, and both run on macOS 14 Sonoma or later.
- The iOS app (`dev.chenli.crok.mobile`) is a Release build made with Xcode {{XCODE26}}; the Android app is a release build for Android 8.0 or later.
- The SHA-256 checksums are at the end of these notes and in `SHA256SUMS.txt`, which covers the phone apps too. `release/README.md` in the repository shows how to check the list's signature by hand.
