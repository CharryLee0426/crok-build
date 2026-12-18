> **简体中文 · 日本語 · Español · Français · Deutsch**: translations of these notes follow the English text, under **Translations**.

Crok 2.3.0 is the first release for Windows and Linux as well as the Mac. Crok Desktop now also comes as a Windows app with the macOS app's features, the `crok` terminal UI runs on Linux and on Windows with PowerShell, and `crok upgrade` updates all of them. On the Mac, a subagent's answer is shown as Markdown and opens at once, the session's cost moves while subagents work, and a web image in an A2UI card waits for a click before it loads. The web app has online docs in six languages, and every client shows the default agent as `crok-build`.

This release is built and published by GitHub Actions, as soon as its pull request merges, as 2.2.2 was.

## Install on a Mac

1. Download the disk image that matches your macOS version and open it. The table under **Which disk image to download** says which one.
2. Drag **Crok Desktop** onto **Applications**.
3. Open Crok Desktop from Applications. This build is not notarized, so the first time macOS says it cannot verify the app: click **Done**, open **System Settings › Privacy & Security**, click **Open Anyway** beside the Crok Desktop message, and confirm. You only do this once.
4. Sign in from **Settings › Accounts** with OpenRouter, OpenAI Codex, an Anthropic API key, a DeepSeek API key, a Meta Model API key or a GLM Coding Plan key.

Requires macOS 14 Sonoma or later on Apple silicon (M1 or later).

## Which disk image to download

Both images are Crok Desktop 2.3.0 and contain the same features. They differ only in the macOS SDK they were built against, which decides whether the window chrome uses Apple's Liquid Glass:

| Disk image | Built against | Use it on | Title bar |
| --- | --- | --- | --- |
| `Crok-Desktop-2.3.0-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 and later | Liquid Glass |
| `Crok-Desktop-2.3.0-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 and 15 | Frosted blur within the window |

On macOS 26 and later, prefer the macOS 26 SDK image for the Liquid Glass title bar. On macOS 14 or 15, take the macOS 15 SDK image. It also runs on later versions, so if you are not sure which macOS you have, it is the safe choice.

`crok-2.3.0-aarch64-apple-darwin.tar.gz` is the `crok` terminal UI on its own, for a Mac where you do not want the app: unpack it and put `crok` on your `PATH`. `SHA256SUMS.txt` lists the SHA-256 of every download, and `SHA256SUMS.txt.sig` is the signature of that list, which the updater checks.

## Install on Windows

Crok Desktop for Windows runs on 64-bit Windows 10 and 11 and comes in two forms:

- `Crok-Desktop-2.3.0-x64-Windows-Setup.exe` installs the app for the current user, with no administrator rights, adds Start menu and desktop shortcuts, and opens the app when it finishes.
- `Crok-Desktop-2.3.0-x64-Windows.zip` is the same app without an installer: unpack it anywhere and run `Crok Desktop.exe`.

The app includes `crok.exe`, so nothing else needs to be installed. Sign in from **Settings › Accounts**, as on the Mac. The app is not code-signed, so Microsoft Defender SmartScreen may stop the first launch with **Windows protected your PC**: click **More info**, then **Run anyway**.

It has the macOS app's conversation, cards, slash commands, sheets, Overview card, settings and remote control, in all six interface languages. The terminal in the side panel runs PowerShell 7 (`pwsh`) when it is installed, else Windows PowerShell; **Settings › Crok › Terminal shell** or `CROK_SHELL` picks another shell. To use crok in a terminal too, click **Install** beside **Settings › Crok › Command line tool**, which adds the app's `crok.exe` to your user `PATH`. A few slash-command messages and some doctor and usage rows are still in English.

`crok-2.3.0-x86_64-pc-windows-msvc.zip` is the terminal UI on its own: unpack it and put `crok.exe` on your `PATH`. Its shell tool and terminals use PowerShell on Windows.

## Install on Linux

`crok-2.3.0-x86_64-unknown-linux-gnu.tar.gz` (built against glibc {{LINUX_GLIBC_X86_64}}) and `crok-2.3.0-aarch64-unknown-linux-gnu.tar.gz` (glibc {{LINUX_GLIBC_AARCH64}}) hold the `crok` terminal UI for Linux with that glibc or later. Unpack the one for your machine and put `crok` on your `PATH`.

## Phone apps

The Crok app for iPhone and Android has no new features in this release; both carry release version `2.3.0`, so they match your computers. Install them over the ones from 2.2.2 if you like; on Android, **Profile** can also find and install the update. All three files sign in to the production relay.

- **Android 8.0 or later:** download `Crok-Android-2.3.0.apk` on the phone and open it, or run `adb install -r Crok-Android-2.3.0.apk`. It is signed with the release key that 2.0.0 introduced, so it installs over the APK of an earlier release. A Crok APK you built yourself blocks the install: remove it first with `adb uninstall dev.chenli.crok.mobile`.
- **iPhone and iPad, iOS 17 or later:** `Crok-iOS-2.3.0-unsigned.ipa` is not signed, because an app for iOS devices is signed with the Apple ID of whoever installs it. Install it with a sideloading tool such as AltStore or Sideloadly.
- **iOS Simulator:** `Crok-iOS-2.3.0-Simulator.zip` unpacks to `Crok.app`, for `xcrun simctl install booted Crok.app` on a Mac with Xcode.

To sign the phone in, tap **Continue with GitHub or Google**, sign in on the page that opens at https://crok.chenli.dev, and tap **Approve**. Then link each computer: run `crok remote login` on it and scan the QR code it shows from the app's **Settings › Link a computer**.

## Highlights

- **Crok Desktop for Windows.** A port of the macOS app, described under **Install on Windows**. Since the last preview it also shows subagents' answers as Markdown, counts their spend in the cost, loads A2UI web images on a click, greets you in a script hand as the Mac does, and has its panels, sheets, settings and menus translated.
- **The terminal UI on Linux and Windows.** crok's shell tool and terminals run PowerShell 7 or Windows PowerShell on Windows, and `CROK_SHELL` picks any shell on every system. `crok upgrade` knows the Linux archives, the Windows zip and the Windows app's install folder.
- **Subagents' answers as Markdown, opened at once.** A finished subagent's answer is drawn like a reply (headings, lists, tables, math, code with Copy) in the Overview card and the Subagents panel, and a new sheet shows it in full, also from the Tasks sheet. Opening a finished subagent's row shows its answer immediately, with no round trip to crok. An error or stop reason stays plain text.
- **Subagents' spend counts while they work.** A running subagent reports what it has spent to its parent every two seconds, so the session's usage, the status line and the Overview card's cost move while subagents work instead of jumping at the end. When the bill may be incomplete, the cost shows what is known to have been spent as a floor. Session usage says how many subagents its totals include.
- **A2UI web images wait for a click.** An image at a web address in an A2UI card no longer loads the moment the card is shown, which told that server when and from where the card was read. It shows a placeholder naming the host and loads on a click, as images in replies already do. Images in the card itself or on your computer show at once, and an address that cannot be read says **Image unavailable**.
- **Online docs.** Every Crok Build guide is at https://crok.chenli.dev/docs in English, 简体中文, 日本語, Español, Français and Deutsch, with search, screenshots of each client and a language switch. **Online docs** in the guides window, the TUI's `/docs web` and both desktop apps open it in your interface language, at the guide on screen.
- **The default agent is shown as `crok-build`.** The Build agents keep their ids (`grok-build`, `grok-build-plan` and so on) in `config.toml`, sessions and the protocol, and are shown as `crok-build` in the TUI, both desktop apps, the Tasks board and answers. Either name is accepted as input.

## Remote control

Every crok in this release signs in to the production relay at https://crok.chenli.dev and keeps the sign-in it already has. Crok Desktop for Windows links to the relay as the Mac app does. The web app adds the online docs and shows its version as 2.3.0.

## Feedback and Agent Observability

Reporting is unchanged from 2.2.2: every crok, on every system, reports each model call it makes to [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) on the maintainer's Grafana Cloud stack, and `crok version --json` shows the host under `agentObservability`. A thumbs up or down is recorded as the `crok_feedback_rating` gauge.

To turn reporting off, add `agent_observability = false` under `[features]` in `~/.crok/config.toml`, or set `CROK_AGENT_OBSERVABILITY=0`.

## For developers

- CI adds TUI jobs on Linux x86_64 and aarch64 and on Windows with PowerShell, and a Windows desktop job (typecheck, unit, component, end-to-end and packaging tests); **All builds** requires them.
- Crok Desktop for Windows lives in `desktop/windows` (Electron, React and TypeScript). Its strings come from the macOS app's catalog, and `make test-desktop-windows` runs its suites.
- `x.ai/session/usage` adds running subagents' reports to the session's totals and gives `costUsdTicksAtLeast` when a bill may under-count.
- `VERSION` is the one release number: the web app, iOS and Android now carry it too, and `release/set-version.sh` writes every copy.
- Releases are made by `.github/workflows/release.yml` as before, now with Linux and Windows builds, and with the notes in `release/notes/v2.3.0/`.

## Signing

The Mac files of 2.3.0 are signed by the same "Crok Code Signing" certificate as 2.2.2 and every release back to 1.5.2, so what you allowed for 2.2.2 (Screen Recording, Accessibility, microphone, speech recognition) carries over. The build is not notarized, so a new install needs the **Open Anyway** step above once.

The Windows and Linux files are not code-signed. Like every other file, they are covered by `SHA256SUMS.txt` and its signature, which is what `crok upgrade` checks. The Android app is signed with the release key that 2.0.0 introduced, and the iOS app is not signed, as **Phone apps** explains.

## Upgrading from 2.2.2

On a Mac, use **Crok Desktop › Check for Updates…**, or `crok upgrade` in a terminal with Crok Desktop quit. The update is made in place and takes the image built against the same SDK as the installed app. Sign-in to your model providers, settings, tasks and the relay all carry over.

On Windows and Linux there is nothing to upgrade from: install as above. Later releases update through **Help › Check for Updates…** in the Windows app, and through `crok upgrade` for a standalone `crok`.

## Details

- Bundles crok `{{CROK_VERSION}}`.
- Built by GitHub Actions from tag `desktop-v2.3.0` at `{{COMMIT}}` on `main`. The macOS 26 SDK image was built with Xcode {{XCODE26}} against the macOS {{SDK26}} SDK, the macOS 15 SDK image with Xcode {{XCODE15}} against the macOS {{SDK15}} SDK, and the standalone `crok` against the macOS {{TUI_SDK}} SDK.
- Crok Desktop for Windows runs on Electron {{WINDOWS_ELECTRON}} and is built for x64.
- The iOS app (`dev.chenli.crok.mobile`) is a Release build made with Xcode {{XCODE26}}; the Android app is a release build for Android 8.0 or later.
- The SHA-256 checksums are at the end of these notes and in `SHA256SUMS.txt`. `release/README.md` in the repository shows how to check the list's signature by hand.
