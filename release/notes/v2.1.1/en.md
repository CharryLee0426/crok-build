> **简体中文 · 日本語 · Español · Français · Deutsch**: translations of these notes follow the English text, under **Translations**.

Crok Desktop 2.1.1 is the native macOS app for this fork. It bundles crok, the agent runtime and the `crok` terminal UI, so there is nothing else to install. It follows 2.1.0, which added the Meta Model API and lighter glass. 2.1.1 is about the agent's questions: Crok Desktop's question card shows every question and choice again, so you no longer have to skip it, and the web and the phone apps can now answer a question the agent asks on any of your computers. Pasted text in the side panel's terminal can be read again in light mode.

This release is built and published by GitHub Actions, as soon as its pull request merged, as 2.1.0 was.

## Install

1. Download the disk image that matches your macOS version and open it. The table under **Which disk image to download** says which one.
2. Drag **Crok Desktop** onto **Applications**.
3. Open Crok Desktop from Applications. This build is not notarized, so the first time macOS says it cannot verify the app: click **Done**, open **System Settings › Privacy & Security**, click **Open Anyway** beside the Crok Desktop message, and confirm. You only do this once.
4. Sign in from **Settings › Accounts** with OpenRouter, OpenAI Codex, an Anthropic API key, a DeepSeek API key, a Meta Model API key or a GLM Coding Plan key.

Requires macOS 14 Sonoma or later on Apple silicon (M1 or later).

## Which disk image to download

Both images are Crok Desktop 2.1.1 and contain the same features. They differ only in the macOS SDK they were built against, which decides whether the window chrome uses Apple's Liquid Glass:

| Disk image | Built against | Use it on | Title bar |
| --- | --- | --- | --- |
| `Crok-Desktop-2.1.1-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 and later | Liquid Glass |
| `Crok-Desktop-2.1.1-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 and 15 | Frosted blur within the window |

On macOS 26 and later, prefer the macOS 26 SDK image for the Liquid Glass title bar. On macOS 14 or 15, take the macOS 15 SDK image. It also runs on later versions, so if you are not sure which macOS you have, it is the safe choice. The composer is drawn the same way in both images.

`crok-2.1.1-aarch64-apple-darwin.tar.gz` is the `crok` terminal UI on its own, for a Mac where you do not want the app: unpack it and put `crok` on your `PATH`. The phone apps are described under **Phone apps**. `SHA256SUMS.txt` lists the SHA-256 of every download, and `SHA256SUMS.txt.sig` is the signature of that list, which the updater checks.

## Phone apps

The Crok app for iPhone and Android follows your computers' sessions, shows their replies and permission requests, and starts or steers tasks from anywhere. This release's phone apps are new: when the agent asks a question, a question card above the composer lets you pick its answers or write your own, then send them or skip. Install them over the ones from 2.1.0 to get this. Phone apps from 2.1.0 and older keep working: they show the question as text with a **Skip** button. All three files sign in to the production relay.

- **Android 8.0 or later:** download `Crok-Android-2.1.1.apk` on the phone and open it, allowing your browser to install apps when Android asks, or run `adb install -r Crok-Android-2.1.1.apk`. It is signed with the release key that 2.0.0 introduced, so it installs over the APK of an earlier release. A Crok APK you built yourself is signed with another key and blocks the install: remove it first with `adb uninstall dev.chenli.crok.mobile`, or from the phone's settings.
- **iPhone and iPad, iOS 17 or later:** `Crok-iOS-2.1.1-unsigned.ipa` is not signed, because an app for iOS devices is signed with the Apple ID of whoever installs it. Install it with a sideloading tool such as AltStore or Sideloadly, which signs it with your Apple ID. With a free Apple ID, iOS stops opening the app after 7 days until you install it again. To build it yourself instead, use the **Release** configuration: Xcode's Run button builds Debug, which signs in to the test relay.
- **iOS Simulator:** `Crok-iOS-2.1.1-Simulator.zip` unpacks to `Crok.app`, for `xcrun simctl install booted Crok.app` on a Mac with Xcode.

To sign the phone in, tap **Continue with GitHub or Google**, sign in on the page that opens at https://crok.chenli.dev, and tap **Approve**. Then link each computer: run `crok remote login` on it and scan the QR code it shows from the app's **Settings › Link a computer**, or approve the computer on the web page that opens.

## Highlights

- **Every question and choice in Crok Desktop's question card.** When the agent asked a question, the card under the conversation was squeezed to about 40 points: only the first question and its first choice showed, the field for your own words was hidden, and **Continue** stayed greyed out, so **Skip** was the only way on. The card now takes the height it needs, up to 320 points, and scrolls past that. Each choice is a full-width row with its description under the label, questions that take several answers use check boxes and say **Choose any that apply**, and a picked choice can be cleared. **Continue** works as soon as one question is answered and counts the questions answered so far (**Continue (1 of 2)**); questions you leave out are left out of the answer instead of being sent empty. The card's words are in all six interface languages.
- **Answer the agent's questions from any device.** A question the agent asks in a session you follow remotely used to be answerable only on the computer that ran it, so the web and the phones showed a waiting session with nothing to answer, and a session started from a phone had its questions refused. Now the web, iOS and Android show a question card above the composer: one pick, or several where the question allows, an **Other answer…** field for your own words, **Skip**, and **Send**, which counts the questions answered so far (**Send (1 of 2)**). The card scrolls inside itself, so the composer stays in sight. The computer asks at the same time, and the first answer from any device counts: the card on every other device goes away.
- **Questions from your other computers.** A session of another computer that you open in the terminal or in Crok Desktop asks its questions there like a local one, and sends your answer back. The terminal and Crok Desktop close a question card that another device answered.
- **Readable pastes in the side panel's terminal.** zsh highlights pasted text in reverse video. The side panel's terminal has a transparent background so the glass shows through, and in light mode the paste came out black on a near-black block. Wherever the terminal has to paint its background as a colour (reverse video, the character under a block cursor, a program asking for the terminal's colours), it now uses black or white, whichever stands out against what it is drawn on. A program that asks for the background colour in light mode is told white instead of black.

## Remote control

Every crok in this release signs in to the production relay at https://crok.chenli.dev, as 2.1.0 does, and keeps the sign-in it already has. The production relay serves this release's web changes when this release is published; what happens on a computer comes with crok 2.1.1 there.

- **Questions on the relay.** crok 2.1.1 puts the agent's questions on the relay as a new kind of pending request, next to permission requests, with every question and its choices. The relay checks each answer against what was asked, and the agent hears it as if it were answered on the computer: the chosen choices, with your own words as notes.
- **Older crok.** A computer that runs crok 2.1.0 or older keeps its questions to itself, as before: answer them on that computer. Update it to crok 2.1.1 to answer from anywhere.
- **Older phone apps.** The web shows the new card as soon as this release is published. Phone apps from 2.1.0 and older show a question as its text with a **Skip** button, so the agent can go on; install this release's phone apps, as **Phone apps** above says, to answer it.

## Feedback and Agent Observability

Reporting is unchanged from 2.1.0: every crok reports each model call it makes, with its turns, tool runs, steps and guard checks, to [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) on the maintainer's Grafana Cloud stack, and `crok version --json` shows the host under `agentObservability`. A thumbs up or down from Crok Desktop or the terminal is recorded on that turn's conversation and as the `crok_feedback_rating` gauge; taking it back records it as neutral.

To turn reporting off, add `agent_observability = false` under `[features]` in `~/.crok/config.toml`, or set `CROK_AGENT_OBSERVABILITY=0`. To report to your own stack, write `~/.crok/agento11y.env` with `crates/codegen/xai-grok-agento11y/setup.sh` from the repository.

## For developers

- Relay: a pending request can be `kind: "question"` with `questions: [{question, multiSelect, options: [{label, description?}]}]` (at most 8 questions of at most 12 choices). `commands:answer` takes `optionId: "answer"` with `answers: [{question, selected, text?}]`, or `optionId: "skip"`, and throws `INVALID` for an answer that does not fit the request. For clients that predate questions, `detail` lists every question and `options` is a single Skip. `relay/DESIGN.md` §2, "Questions from any device", and `mobile/DESIGN.md` describe the contract.
- Bridge: `x.ai/ask_user_question` in a mirrored session is offered on the relay while the front end asks too; the first answer wins and the other side's card is withdrawn with `x.ai/remote/permission_resolved`. A session only the bridge runs is asked on the relay instead of refusing. Permission requests share the same race (`first_answer`).
- `relay/scripts/questions-e2e.mjs` (28 checks) runs the whole flow against a local relay, and `mock-llm.py` has an "ask me" mode for it.
- Desktop: the question list in `ConversationView.swift` measures its own height, up to 320 points, and partial answers leave unanswered questions out (`QuestionResponseTests`). The vendored SwiftTerm (`third_party/SwiftTerm`) stands in black or white for a fully transparent default background in reverse video, reverse-screen mode, the block cursor and OSC 10/11 colour reports (`TerminalColorTests`).
- Releases are made by `.github/workflows/release.yml` as before: when a pull request that bumps `VERSION` merges into `main`, it builds, checks and signs every file, runs the eval gate and publishes the release with the notes in `release/notes/v2.1.1/`.

## Signing

2.1.1 is signed by the same "Crok Code Signing" certificate as 2.1.0, 2.0.4, 2.0.3, 2.0.2, 2.0.1, 2.0.0, 1.5.2 and 1.5.3. macOS ties privacy permissions to the signature, so what you allowed for 2.1.0 (Screen Recording, Accessibility, microphone, speech recognition) carries over to 2.1.1. The build is not notarized, so a new install needs the **Open Anyway** step above once.

The Android app is signed with the release key that 2.0.0 introduced. The iOS app is not signed, as **Phone apps** explains. The signed list of checksums is a separate thing: it lets the updater check a download, and it does not change how macOS treats the app.

## Upgrading from 2.1.0

Use **Crok Desktop › Check for Updates…**, or `crok upgrade` in a terminal with Crok Desktop quit. This update is made in place, into the installed `Crok Desktop.app`, so it keeps its place in the Dock and Finder and no old copy is left in the Trash. It takes the image built against the same SDK as the installed app (macOS26-SDK or macOS15-SDK), never the other one.

Sign-in to your model providers, settings, tasks and the relay all carry over: 2.1.1 talks to the same production relay as 2.1.0. Update every computer you use with the relay to crok 2.1.1 so that its questions can be answered from anywhere, and install this release's phone apps, as **Phone apps** above says.

## Details

- Bundles crok `{{CROK_VERSION}}`.
- Built by GitHub Actions from tag `desktop-v2.1.1` at `{{COMMIT}}` on `main`. The macOS 26 SDK image was built with Xcode {{XCODE26}} against the macOS {{SDK26}} SDK, the macOS 15 SDK image with Xcode {{XCODE15}} against the macOS {{SDK15}} SDK, and the standalone `crok` against the macOS {{TUI_SDK}} SDK.
- Both images are arm64, signed by the Crok Code Signing certificate and not notarized, and both run on macOS 14 Sonoma or later.
- The iOS app (`dev.chenli.crok.mobile`) is a Release build made with Xcode {{XCODE26}}; the Android app is a release build for Android 8.0 or later.
- The SHA-256 checksums are at the end of these notes and in `SHA256SUMS.txt`, which covers the phone apps too. `release/README.md` in the repository shows how to check the list's signature by hand.
