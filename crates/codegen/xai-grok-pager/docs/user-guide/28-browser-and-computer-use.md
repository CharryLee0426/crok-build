# Browser and Computer Use

Two optional tools let Crok work outside the terminal:

- **`browser`** works in your own web browser, signed in to your accounts, or in one of Crok's own: it opens pages, reads them, clicks, types, fills in forms, and manages tabs.
- **`computer`** sees your screen and uses the mouse and keyboard, in any app (macOS only).

Both are off until you turn them on. They are Crok's own tools, so they work with every model provider you can sign in to (OpenRouter, OpenAI Codex, the Claude API, DeepSeek, the Meta Model API, and the GLM Coding Plan), not only with Anthropic's API. Their actions follow Anthropic's browser and computer toolsets (`browser_toolset_20260801` and `computer_toolset_20260801`), so a model that knows those finds the same names, inputs, and replies.

---

## Turning Them On

| Where | How |
|---|---|
| Terminal | `/browser-use` and `/computer-use` (`on`, `off`, or nothing to switch), or `/settings` → **Browser use** / **Computer use** |
| Crok Desktop | **Settings** → **Browser and computer use**, or the same two commands |
| `config.toml` | `browser_use` and `computer_use` under `[features]` |
| Environment | `CROK_BROWSER_USE=1`, `CROK_COMPUTER_USE=1` |

```toml
[features]
browser_use = true
computer_use = true     # macOS only
```

The switches are read when a session starts. In the terminal, restart Crok after changing one; in Crok Desktop, every new task gets the change.

---

## The Browser

By default Crok works in **your own browser**: it opens a window of its own in the Chrome you already use, on the profile you used last, so every site you are signed in to stays signed in and you never sign in again for Crok. It uses the first Chromium-based browser it finds (Google Chrome, Chromium, Microsoft Edge, or Brave), or the one named by `[toolset.browser] executable`. Crok sees and controls only the tabs it opens; your own tabs and windows are never shown to the model. Every session works in tabs of its own, and closes them when it ends.

### Letting Crok In

Chrome lets another app into your browser only when you say so, in two steps:

1. **Once:** in Chrome, open `chrome://inspect/#remote-debugging` and turn on **Allow remote debugging for this browser instance** (Chrome 144 or later). It stays on, across restarts, until you turn it off there.
2. **Each session:** the first time a Crok session uses the browser, Chrome asks **Allow remote debugging?** Click **Allow**. That is once per Crok Desktop task, or once per run of `crok` in a terminal; Crok waits two minutes for your answer.

While Crok is connected, Chrome shows "Chrome is being controlled by automated test software" across its windows. If Chrome is not running, Crok starts it as you would; when a session ends, Chrome keeps running. Downloads go where your browser's settings say.

Chrome's own warning applies: an app you allow gets the same control of the browser that you have, including your signed-in sites. Crok still asks before it acts in a page and before it opens each new site (see [Permissions](#permissions)), and the switch only lets apps *ask*: nothing gets in without your **Allow**. Other Chromium-based browsers work the same way where their inspect page has the same switch.

### A Profile of Crok's Own

To keep Crok apart from your own browsing, give it a browser profile of its own:

```toml
[toolset.browser]
profile = "crok"
```

Crok then runs a browser with the profile `$CROK_HOME/browser/profile` (or `profile_dir`): sites Crok should be signed in to, you sign in to once in that window. Nothing needs allowing, the browser can run without a window (`headless = true`), and downloads go to `$CROK_HOME/browser/downloads`. The browser starts on the first browser action, or Crok connects to the one already running with that profile, and Crok quits it when the last session leaves it with no tabs. In Crok Desktop, choose it under **Settings** → **Browser and computer use** → **Browser profile**.

### What the Model Can Do

| Kind | Actions |
|---|---|
| Look | `screenshot`, `zoom`, `read_page` (the page's elements, each with a reference like `ref_12`), `find`, `get_page_text` |
| Act | `navigate` (an address, `back`, `forward`, or `reload`), `left_click`, `right_click`, `middle_click`, `double_click`, `triple_click`, `hover`, `left_click_drag`, `left_mouse_down`, `left_mouse_up`, `mouse_move`, `scroll`, `scroll_to`, `type`, `key`, `hold_key`, `form_input`, `file_upload`, `wait` |
| Tabs | `new_tab`, `list_tabs`, `switch_tab`, `close_tab` |
| Debug | `read_console`, `read_network`, `javascript_exec` |

Clicks and other pointer actions take either an element reference from `read_page` or `find`, or a point in the last screenshot. Each reply ends with the session's tabs and which one is active. Several browser calls in one model response run in order; once one fails, the rest of that response's calls are not run, so the model looks again before going on.

Pages cannot stop the work with a dialog: alerts are accepted, confirmations and prompts are dismissed, and the reply says which dialogs appeared. Downloads are reported too.

---

## The Computer (macOS)

The `computer` tool brings a Skydive / Freefall-style desktop companion and automation engine to both **Crok Desktop** and the **terminal TUI** (macOS only). It sees live screen frames, reads Accessibility `#N` UI element tables, executes zero-LLM instant commands, draws guides on screen, and gives you instant user-priority control with a global **Esc × 2** kill switch.

The orange companion cursor appears while Crok works, including when it points to a target or draws a guide. You can leave Computer Use enabled without a second cursor following your mouse. Status messages and approval controls remain available.

### Four Execution Modes

| Mode | What it does |
|---|---|
| `background` | **Default in Crok Desktop.** Acts inside the target app via Accessibility (`press_element`, `type_element`, `focus_element`) with targeted background events. Your real mouse pointer never moves, so you can keep working in other apps. |
| `dry-run` | **Default in the terminal.** Plans actions and previews where the companion would act without posting OS input. |
| `drive` | Uses your real mouse and keyboard (`CGEventPost`). Requires explicit opt-in (`drive_consent = true`). Touching your mouse or keyboard immediately pauses the agent so you keep priority. |
| `guide` | Read-only teaching mode. Points, circles, arrows, highlights, and Markdown answer cards only — every clicking, typing, and key-press action is refused in both the safety gate and the executor. |

### Companion, Live and Fast Stream

In the TUI, a Live connection belongs to the session that started it. You can open `/inbox` to review other sessions while it runs. Return to the original session to send a request or inspect its replies. Run `/computer-use stop` from any session in that TUI to cancel Live, including a connection still starting. Switching sessions leaves screen sharing on.

When Computer Use is enabled in Crok Desktop or the terminal:

- **Menu bar & floating command box**: Click the cursor icon in the macOS menu bar, press **`⇧⌘Space`**, or choose **Task → Computer Use Companion** to open the quick command box. Opening the box or holding **`⌃Space`** immediately **speculatively pre-warms** ScreenCaptureKit and the Accessibility `#N` table so turn 1 executes with zero capture cold-start delay.
- Click **Live** in the command box or run `/computer-use live start` in the TUI to open a persistent WebSocket with Gemini Live or OpenAI Realtime. Both can receive screen frames and issue tool calls (`act`, `find`, `draw`, `say`, `stop`). The terminal uses text for requests and replies. Voice is available in Crok Desktop.
- **Fast Line-by-Line SSE Streaming (every Crok provider)**: Even without a Gemini Live / OpenAI Realtime key — and even with **no project open** in Crok Desktop — Fast Stream (`live_backend = "fast"` or automatic fallback) streams plain-text Freefall commands over SSE from OpenRouter, Anthropic, OpenAI, or Gemini and **executes line 1 the millisecond `\n` arrives** while line 2 is still generating.
- **Zero-LLM instant commands (< 10 ms)**: Common commands run locally with zero LLM call — `scroll down`, `scroll up`, `page down`, `page up`, `again`, `undo`, `redo`, `copy`, `paste`, `next tab`, `zoom in`, `open Safari`, `open github.com`, `stop`, plus browser-only shortcuts (`reload`, `back`, `forward`, `new tab`, `find`) when a browser is frontmost.
- **Semantic `@"target"` & `#N` Accessibility resolution**: Models and Live tools can target controls semantically (`click @"Send button"`, `scroll @"second tab" 0 -5`, or `action: "find"` returning `@t1`), resolved locally against the Accessibility tree in `< 2 ms` (with open-menu/dialog priority, role hints, ordinals, and CJK matching).
- **Dedicated `<computer_use>` system prompt**: When `[features].computer_use = true` on macOS, Crok's primary agent automatically receives a dynamic `<computer_use>` prompt block tuned to your active mode (`background` / `guide` / `drive` / `dry-run`), Private single-app scope, `#N` / `@"target"` addressing, `command_lines` batching (up to 6 steps), auto-observe rules, untrusted-screen-text defense, and fenced per-app notes.
- **End-to-end snappiness**: A persistent `TCP_NODELAY` loopback bridge socket, reactive `wait_change` screen-settle wake-ups, **reactive auto-observe after actions** (`auto_observe_after_act = true`, halving model round-trips), batched UTF-16 `CGEvent` typing (up to 20 code units per event), tightened click/drag/chord intervals, and fast companion flight arcs (`companion_speed = "fast"`).
- **Floating 60 Hz companion & Guide markup**: A teardrop companion flies along Bezier paths to show where actions land, renders click ripples, live mic waveform bars, latency badges, status pills, and hover-pausing confirmation pills (with a 0.5 s anti-self-click settle window that ignores injected input), and draws 15 shapes (`circle`, `box`, `arrow`, `highlight`, `step`, `card`, `answer`, etc.) in Guide mode.
- **Terminal ↔ Desktop bridge**: When Crok Desktop is open, `crok` in the terminal automatically connects over a persistent authenticated loopback bridge (`127.0.0.1`, ephemeral port + 32-byte random token in `$CROK_HOME/computer-bridge.json`, mode `0600`) so terminal sessions share ScreenCaptureKit capture, reactive `wait_change`, Accessibility elements, and the floating companion overlay.

### Privacy & Safety Guardrails

- **Private single-app capture**: Switch screen sharing to **Private (one app)** (`capture_mode = "app"`, `target_app = "Safari"`) to bind capture, Accessibility element tables, and clicks strictly to a single running app instance (`pid + launch time`). Private mode fails closed — if the app closes or has no window, zero frames are shared.
- **Password manager & secure field blackout**: With `hide_password_managers = true` (on by default), known password manager windows (1Password, Bitwarden, Keychain Access, KeePassXC, Dashlane, etc.) are automatically blacked out before frames leave your Mac, and frames pause fail-closed whenever a password field is focused.
- **Safety gate & always-ask actions**: Dangerous or obfuscated shell commands, session-lock/logout/Force Quit chords, and global shortcuts in Background/Private modes are refused. Quitting an app (`⌘Q`), closing windows or tabs (`⌘W`), and typing into password/credential fields always require confirmation — even when `confirmations = false` or session approval is active.
- **Esc × 2 & pointer takeover**: Pressing **Escape twice** within 1 second stops any running computer-use turn and releases held keys/buttons in every mode. In `drive` and `dry-run` modes, moving the mouse (configurable as `sensitive`, `standard`, or `assistive` for head/gamepad pointers) or typing immediately pauses the agent.
- **Per-app notes & six-clock replay telemetry**: Save short per-app hints in `$CROK_HOME/computer-app-notes.json` (sent only while that app is active, stripped of prompt-structure markers and fenced as untrusted data) and inspect action timings with `/computer-use replay`.

### macOS Permissions

macOS asks for permissions for the app Crok runs in (Crok Desktop, or your terminal app):

- **Screen Recording**, to capture live screen frames.
- **Accessibility**, to read `#N` UI element tables, click in Background mode, and post input.
- **Input Monitoring**, to detect Esc × 2 emergency stop and yield immediately when you touch your mouse or keyboard.
- **Microphone** *(optional)*, for hold-to-talk and always-on Live voice in Crok Desktop.

Grant them in **System Settings → Privacy & Security**. Crok Desktop shows all four in **Settings → Browser and computer use**, with an **Allow…** button for each missing permission.

Every Crok Desktop version is signed with the same certificate, so these permissions carry over when it updates. In a terminal they belong to the terminal app, which a Crok update does not touch.

### `/computer-use` Slash Commands

| Command | What it does |
|---|---|
| `/computer-use [on\|off]` | Toggle or set `[features].computer_use` |
| `/computer-use mode <dry-run\|background\|drive\|guide>` | Switch execution mode |
| `/computer-use live [start\|stop\|status\|backend <auto\|gemini\|openai\|fast>]` | Control always-on Live WebSocket or Fast Line-by-Line SSE Streaming |
| `/computer-use speed <slow\|normal\|fast>` | Adjust companion cursor flight speed (default: `fast`) |
| `/computer-use auto-observe <on\|off>` | Toggle reactive post-action auto-observe (default: `on`) |
| `/computer-use capture <screen\|app> [AppName]` | Switch between Whole screen and Private single-app capture |
| `/computer-use target <AppName\|clear>` | Bind or clear the target app |
| `/computer-use drive-consent <on\|off>` | Opt in or out of real mouse/keyboard control in `drive` mode |
| `/computer-use tolerance <sensitive\|standard\|assistive>` | Adjust pointer takeover sensitivity |
| `/computer-use confirm <on\|off>` | Toggle general confirmations (quit/close/credentials still always ask) |
| `/computer-use privacy <on\|off>` | Toggle password manager & secure field blackout |
| `/computer-use notes [list\|add <App> <note>\|rm <App> [idx]]` | Manage per-app notes in `$CROK_HOME/computer-app-notes.json` |
| `/computer-use do <request>` | Run a zero-LLM instant action, route to an active Live session, or execute via Fast Line-by-Line SSE Streaming |
| `/computer-use prompt` | Print the active `<computer_use>` system prompt block |
| `/computer-use status` / `doctor` | Check mode, permissions, bridge connection, and recent telemetry |
| `/computer-use replay` | Show the six-clock timing table for the latest run (`$CROK_HOME/computer-runs/`) |
| `/computer-use stop` | Trigger emergency stop, end any Live session, and release held keys/buttons |

A few things keep it predictable:

- Screenshots are scaled to fit 1568 pixels on the long edge (about 1.15 megapixels) and passed through a 256 × 160 luma change gate so unchanged frames are dropped and stale actions (>1.5 s with local pixel changes or >1 pt element drift) are refused before clicking.
- One session at a time controls computer input. Another session that tries is told the computer is in use until the first has been idle for two minutes or has quit.
- Only the main agent gets the `computer` tool; subagents do not.
- Keys and mouse buttons the model holds down are released when the action ends, fails, or stops. `hold_key` and `wait` last 60 seconds at most, and one `scroll` moves 30 steps at most.

To stop Crok mid-action, press **Esc twice**, touch your mouse/keyboard in `drive` mode, press `Ctrl+C` in the terminal, or click the stop button on the companion pill.

---

## Permissions

Both tools go through the same approvals as every other tool (see [Permissions and Safety](22-permissions-and-safety.md)):

- **Looking runs without asking**: screenshots, `observe`, `find`, reading a page, finding text, opening and switching tabs, scrolling in the browser, moving the pointer, Guide-mode `point`/`draw`/`clear_drawings`/`say`, and reading the console or network requests are treated like reading a file.
- **Opening an address is a web fetch**: `navigate` is asked about per site, and `WebFetch(domain:…)` rules and remembered domains apply to it. Going back, forward, or reloading does not ask.
- **Acting asks first**: clicking, pressing `#N` elements, typing, and the other actions that change a page or the screen. Answer **Yes, allow browser actions for this session** (or **Yes, allow computer use for this session**) to stop being asked until the session ends.
- **Sensitive actions always ask every time**: `javascript_exec`, `file_upload`, quitting apps (`⌘Q`), closing windows/tabs (`⌘W`), destructive shortcuts, and credential/password fields never receive a blanket session grant. Turn browser scripts or uploads off with `[toolset.browser] javascript = false` or `file_upload = false`.

Always-approve and Auto-review apply as they do to other tools. To keep the browser on certain sites, set `allowed_domains` or `blocked_domains` under `[toolset.browser]`; `navigate` refuses the others.

---

## Choosing a Model

Any model that calls tools can use both. Screenshots need a model that reads images: computer use depends on them. With a text-only model, the browser still works through `read_page`, `find`, and `get_page_text`, and computer use still exposes Accessibility `#N` element tables via `observe`.

---

## Configuration

```toml
[toolset.browser]
profile = "user"                       # "user": your own browser, signed in as you; "crok": a profile of Crok's own
# executable = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
headless = false                       # true = no window (profile = "crok" only)
# profile_dir = "/Users/me/crok-browser"   # absolute path; "crok": its profile (default: $CROK_HOME/browser/profile)
                                       # "user": the browser's user data folder, when it is not the usual one
# allowed_domains = ["example.com"]    # hosts navigate may open, subdomains included (default: any)
blocked_domains = []                   # hosts navigate refuses, subdomains included
javascript = true                      # offer javascript_exec
file_upload = true                     # offer file_upload

[toolset.computer]
mode = "dry-run"                       # "dry-run" | "background" (Desktop default) | "drive" | "guide"
drive_consent = false                  # required before "drive" mode can move the real mouse/keyboard
capture_mode = "screen"                # "screen" (whole display) | "app" (Private: single app only)
# target_app = "Safari"                # app name or bundle ID (required when capture_mode = "app")
confirmations = true                   # ask before send/delete/pay/credentials (quit & close always ask)
hide_password_managers = true          # black out password managers and pause on focused secure fields
pointer_tolerance = "standard"         # "sensitive" | "standard" | "assistive"
auto_observe_after_act = true          # reactively wait for screen settle and attach fresh frame after acting
companion_speed = "fast"               # "slow" | "normal" | "fast" (companion cursor flight speed)
live_backend = "auto"                  # "auto" | "gemini" | "openai" | "fast" (Live WebSocket or SSE Fast Stream)
# live_model = "gemini-2.5-flash-native-audio-preview-12-2025"  # optional override for Live WebSocket model
# fast_stream_model = "google/gemini-3.5-flash-lite"            # OpenRouter default for Fast Stream
live_audio_out = true                  # play native voice replies during Live WebSocket sessions with barge-in
speak_replies = false                  # opt-in macOS on-device speech for companion replies
drawings_visible = true                # let the model see its own guide drawings in full-screen frames
stale_ms = 1500                        # drop actions on frames older than this when local pixels changed
app_notes = true                       # include per-app hints from $CROK_HOME/computer-app-notes.json
show_companion = true                  # floating Skydive teardrop companion overlay (Crok Desktop)
follow_cursor = true                   # status follows pointer between actions (Crok Desktop)
menu_bar_companion = true              # menu bar icon and quick command popover (Crok Desktop)
```

Every key is listed in the [Configuration Reference](26-config-reference.md).

---

## Troubleshooting

| What you see | What to do |
|---|---|
| "No Chromium-based browser was found" | Install Chrome, Chromium, Edge, or Brave, or set `[toolset.browser] executable`. |
| "Google Chrome is running, but it does not let Crok connect" | Turn on **Allow remote debugging for this browser instance** at `chrome://inspect/#remote-debugging` (Chrome 144 or later). Where your browser has no such switch, set `[toolset.browser] profile = "crok"`. |
| "Google Chrome refused the connection" | Click **Allow** when Chrome asks. **Cancel**, closing the dialog, and **Turn off in settings** all refuse; the next browser action asks again. |
| "refused the connection without asking" | Chrome asks in one of its windows and none was open. Open a Chrome window and try again. |
| "No one answered … within 120 s" | The dialog may be behind other windows or on another desktop. Try again and look for it in Chrome. |
| The browser asks you to sign in again | With `profile = "crok"`, Crok's browser has its own profile: sign in once in its window, or use `profile = "user"` to work in your own browser. |
| Computer screenshots fail or show only the desktop | Grant Screen Recording to the app Crok runs in, then quit and reopen that app. |
| Fast Stream returns HTTP 404 from OpenRouter | Fast Stream selects its own model independently of the chat picker. In `~/.crok/config.toml` under `[toolset.computer]`, remove an outdated `fast_stream_model` override or set it to an available vision model such as `"google/gemini-3.5-flash-lite"`. Restart Crok. If the notice mentions a data policy, check your OpenRouter provider settings. |
| Clicks and typing do nothing | Grant Accessibility to the app Crok runs in, or check whether `[toolset.computer] mode` is `dry-run` or `guide`. |
| "drive_consent_required" when using Drive mode | Turn on **Allow Drive mode** in Crok Desktop Settings or run `/computer-use drive-consent on`. |
| Esc × 2 or mouse takeover does not interrupt | Grant **Input Monitoring** to Crok Desktop (or your terminal app) in **System Settings → Privacy & Security**. |
| "Screen paused: a password field is focused" | Normal privacy guard — move focus out of the password field (or complete login yourself) to resume sharing. |
| System Settings shows Crok Desktop switched on, but Crok says it is not allowed | The permission was given to a differently signed copy (an ad hoc signed version before the update). Remove Crok Desktop from that list with **−**, then allow it again. |
| "Computer use is in use by another Crok session" | Another session is using the computer; it frees up two minutes after that session's last action, or when it quits. |
| The tools are missing after turning them on | They are read when a session starts: restart Crok, or start a new task in Crok Desktop. |
