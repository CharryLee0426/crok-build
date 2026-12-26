> **简体中文 · 日本語 · Español · Français · Deutsch** — see **Translations** below.

Crok 2.4.0 brings questions, approvals and finished work into one Inbox. It also adds live computer use on macOS and makes it easier to switch models and branches on Windows.

## Highlights

- Use `/inbox` in the full-screen terminal or open Inbox in Crok Desktop. Requests come first, followed by failures and unread results. A running session adds nothing to the badge. Open the original session to answer or approve.
- In a session with subagents enabled, use `/coordinate` followed by a goal to delegate independent tasks. Use `/coordinate status` to read the saved progress of that session’s children without a model call.
- On macOS, try `/computer-use mode guide` for on-screen instructions. Desktop starts in background mode, the terminal in dry-run mode. Drive mode requires permission to use the mouse and keyboard. You can limit capture to a single app.
- With Gemini Live or OpenAI Realtime, use voice in Crok Desktop or text in the terminal. Changing sessions leaves screen sharing active. Run `/computer-use stop` to end it. Common commands such as scrolling can run locally.
- On Windows, search models, switch Git branches and open Git Graph from the composer. Use `/trace` to inspect a task. Overview updates costs as the parent and its subagents work. On both desktops, a task running on another computer no longer holds up a ready update.

## Install on a Mac

1. Download the disk image that matches your macOS version and open it. The table under **Which disk image to download** says which one.
2. Drag **Crok Desktop** onto **Applications**.
3. Open Crok Desktop from Applications. This build is not notarized, so the first time macOS says it cannot verify the app: click **Done**, open **System Settings › Privacy & Security**, click **Open Anyway** beside the Crok Desktop message, and confirm. You only do this once.
4. Sign in from **Settings › Accounts** with OpenRouter, OpenAI Codex, an Anthropic API key, a DeepSeek API key, a Meta Model API key or a GLM Coding Plan key.

Requires macOS 14 Sonoma or later on Apple silicon (M1 or later).

## Which disk image to download

Both images are Crok Desktop 2.4.0 and contain the same features. They differ only in the macOS SDK they were built against, which decides whether the window chrome uses Apple's Liquid Glass:

| Disk image | Built against | Use it on | Title bar |
| --- | --- | --- | --- |
| `Crok-Desktop-2.4.0-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 and later | Liquid Glass |
| `Crok-Desktop-2.4.0-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 and 15 | Frosted blur within the window |

On macOS 26 and later, prefer the macOS 26 SDK image for the Liquid Glass title bar. On macOS 14 or 15, take the macOS 15 SDK image. It also runs on later versions, so if you are not sure which macOS you have, it is the safe choice.

`crok-2.4.0-aarch64-apple-darwin.tar.gz` is the `crok` terminal UI on its own, for a Mac where you do not want the app: unpack it and put `crok` on your `PATH`. `SHA256SUMS.txt` lists the SHA-256 of every download, and `SHA256SUMS.txt.sig` is the signature of that list, which the updater checks.

## Install on Windows

Crok Desktop for Windows runs on 64-bit Windows 10 and 11 and comes in two forms:

- `Crok-Desktop-2.4.0-x64-Windows-Setup.exe` installs the app for the current user, with no administrator rights, adds Start menu and desktop shortcuts, and opens the app when it finishes.
- `Crok-Desktop-2.4.0-x64-Windows.zip` is the same app without an installer: unpack it anywhere and run `Crok Desktop.exe`.

The app includes `crok.exe`, so nothing else needs to be installed. Sign in from **Settings › Accounts**, as on the Mac. The app is not code-signed, so Microsoft Defender SmartScreen may stop the first launch with **Windows protected your PC**: click **More info**, then **Run anyway**.

It has the macOS app's conversation, cards, slash commands, sheets, Overview card, settings and remote control, in all six interface languages. The terminal in the side panel runs PowerShell 7 (`pwsh`) when it is installed, else Windows PowerShell; **Settings › Crok › Terminal shell** or `CROK_SHELL` picks another shell. To use crok in a terminal too, click **Install** beside **Settings › Crok › Command line tool**, which adds the app's `crok.exe` to your user `PATH`. A few slash-command messages and some doctor and usage rows are still in English.

`crok-2.4.0-x86_64-pc-windows-msvc.zip` is the terminal UI on its own: unpack it and put `crok.exe` on your `PATH`. Its shell tool and terminals use PowerShell on Windows.

## Install on Linux

`crok-2.4.0-x86_64-unknown-linux-gnu.tar.gz` (built against glibc {{LINUX_GLIBC_X86_64}}) and `crok-2.4.0-aarch64-unknown-linux-gnu.tar.gz` (glibc {{LINUX_GLIBC_AARCH64}}) hold the `crok` terminal UI for Linux with that glibc or later. Unpack the one for your machine and put `crok` on your `PATH`.

## Phone apps

On iOS, Android and the web, open Inbox from Sessions to review work across linked computers. Review next opens the highest-priority item.

- **Android 8.0 or later:** download `Crok-Android-2.4.0.apk` on the phone and open it, or run `adb install -r Crok-Android-2.4.0.apk`. It is signed with the release key that 2.0.0 introduced, so it installs over the APK of an earlier release. A Crok APK you built yourself blocks the install: remove it first with `adb uninstall dev.chenli.crok.mobile`.
- **iPhone and iPad, iOS 17 or later:** `Crok-iOS-2.4.0-unsigned.ipa` is not signed, because an app for iOS devices is signed with the Apple ID of whoever installs it. Install it with a sideloading tool such as AltStore or Sideloadly.
- **iOS Simulator:** `Crok-iOS-2.4.0-Simulator.zip` unpacks to `Crok.app`, for `xcrun simctl install booted Crok.app` on a Mac with Xcode.

To sign the phone in, tap **Continue with GitHub or Google**, sign in on the page that opens at https://crok.chenli.dev, and tap **Approve**. Then link each computer: run `crok remote login` on it and scan the QR code it shows from the app's **Settings › Link a computer**.

## Feedback and Agent Observability

Windows now reports model usage to the maintainer’s [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) service even when Node is missing from the system path. Run `crok version --json` to see the host under `agentObservability`. Ratings use `crok_feedback_rating`.

To turn reporting off, add `agent_observability = false` under `[features]` in `~/.crok/config.toml`, or set `CROK_AGENT_OBSERVABILITY=0`.

## Signing

The Mac files of 2.4.0 are signed by the same "Crok Code Signing" certificate as 2.3.0 and every release back to 1.5.2, so what you allowed for 2.3.0 (Screen Recording, Accessibility, microphone, speech recognition) carries over. The build is not notarized, so a new install needs the **Open Anyway** step above once.

The Windows and Linux files are not code-signed. Like every other file, they are covered by `SHA256SUMS.txt` and its signature, which is what `crok upgrade` checks. The Android app is signed with the release key that 2.0.0 introduced, and the iOS app is not signed, as **Phone apps** explains.

## Upgrading from 2.3.0

On a Mac, use **Crok Desktop › Check for Updates…**, or `crok upgrade` in a terminal with Crok Desktop quit. The update is made in place and takes the image built against the same SDK as the installed app. Sign-in to your model providers, settings, tasks and the relay all carry over.

On Windows, choose **Help › Check for Updates…**. For a standalone terminal installation on Windows or Linux, run `crok upgrade`.

## Details

- Bundles crok `{{CROK_VERSION}}`.
- Built by GitHub Actions from tag `desktop-v2.4.0` at `{{COMMIT}}` on `main`. The macOS 26 SDK image was built with Xcode {{XCODE26}} against the macOS {{SDK26}} SDK, the macOS 15 SDK image with Xcode {{XCODE15}} against the macOS {{SDK15}} SDK, and the standalone `crok` against the macOS {{TUI_SDK}} SDK.
- Crok Desktop for Windows runs on Electron {{WINDOWS_ELECTRON}} and is built for x64.
- The iOS app (`dev.chenli.crok.mobile`) is a Release build made with Xcode {{XCODE26}}; the Android app is a release build for Android 8.0 or later.
- The SHA-256 checksums are at the end of these notes and in `SHA256SUMS.txt`. `release/README.md` in the repository shows how to check the list's signature by hand.
