# Crok Desktop for macOS

A native SwiftUI client for the Crok Build harness in this repository. It brings a
project sidebar, persistent tasks, a focused conversation view, and a changes
inspector to the existing agent runtime. The app launches `crok agent stdio` and
communicates through ACP v1; the harness continues to run tools, manage sandboxing,
and load provider credentials and configuration.

## Install

A [release](https://github.com/CharryLee0426/crok-build/releases) carries two disk
images: `Crok-Desktop-<version>-arm64-macOS26-SDK.dmg` for macOS 26 and later
(Liquid Glass), and `Crok-Desktop-<version>-arm64-macOS15-SDK.dmg` for macOS 14
and 15. Open the one for your macOS and drag **Crok Desktop** to
**Applications**. The app includes Crok Build, the same runtime and `crok` TUI as
the CLI, so nothing else needs to be installed. It requires macOS 14 or later on
Apple silicon. On first launch, connect a model provider in **Settings › Accounts**:
sign in to OpenRouter or OpenAI Codex, or add a Claude API, DeepSeek, Meta Model API or GLM Coding Plan API key.
xAI accounts are not supported; Grok models are available through OpenRouter.

The app is signed with the project's own certificate, not an Apple Developer ID,
and is not notarized, so macOS blocks the first launch with a message that it
cannot verify the app. Open **System Settings › Privacy & Security**, click
**Open Anyway** beside the Crok Desktop message, and confirm. macOS remembers the
choice. Every version is signed with the same certificate, so the permissions you
give Crok Desktop (Screen Recording and Accessibility for computer and phone use,
the microphone for dictation) carry over to the next version.

To use Crok Build in a terminal, turn on **Settings › Command line › `crok` command
in Terminal**. It links `/usr/local/bin/crok` to the app's copy of the TUI, so
`crok` works in any terminal and updates when you install a newer Crok Desktop.
macOS asks for an administrator password when that folder is not writable. The
switch replaces another program's `crok` link only after you confirm, never
replaces an installed file, and removes only its own link. If the app moves,
Settings offers to repair the link. The terminal in the side panel runs the app's
`crok` even with the switch off, unless another `crok` comes earlier in `PATH`.

## Updates

**Crok Desktop › Check for Updates…** (also at the bottom of Settings) looks for
a newer [GitHub release](https://github.com/CharryLee0426/crok-build/releases)
of this fork. **Install and Relaunch** downloads the disk image for this copy,
checks it, quits the app, installs the new version into this copy and opens it
again, which then says the new version is installed. The update happens inside
the installed bundle: `Crok Desktop.app` itself stays where it is, with what
macOS attached to it, and only its `Contents` folder is exchanged for the new one
in a single rename; the old version is deleted rather than left in the Trash as a
second Crok Desktop. Before anything changes, the updater checks that the new app
and its `crok` meet the installed copy's code requirement, the one macOS keeps
Accessibility, Screen Recording, the microphone and its other permissions for, so
an update keeps every permission you gave the app. A release signed by another
certificate would lose them, and is refused (`crok upgrade --allow-new-signature`
installs it anyway). The image follows the SDK the
installed app was built with, whatever macOS it runs on: a copy from the macOS 26
SDK image only takes the next macOS 26 SDK image, a copy from the macOS 15 SDK
image only the next macOS 15 SDK one, and a release without that image is not
offered (the sheet's subtitle names the SDK, and the image to install is shown
under the release). If tasks are running when the update is ready, the sheet says
how many stop and offers **Quit and Install**; or keep working, and the update
installs whenever the app quits next. If the update fails after the app has quit,
the old version opens again and Software Update shows why. The bundled `crok` is
part of the bundle, so the `crok` command in Terminal is updated at the same
moment; `crok` sessions already open keep running the old version until they are
restarted.

The same updater is `crok upgrade` in a terminal (`crok upgrade --check` only
reports). Run from the app's `crok`, it updates the app in place, the same way;
run from a standalone `crok` (for example `~/.local/bin/crok` from `make deploy`),
it renames the release's binary over that one, at the same path, after the same
signature check. It asks you to quit Crok Desktop first rather than updating a
running app. A source build inside a checkout is refused; use
`git pull` and `make deploy` there.

What makes it safe without a server or a Developer ID: every release carries
`SHA256SUMS.txt` signed with the maintainer's key (`ssh-keygen -Y sign`), and the
public key is compiled into `crok`. The updater verifies that signature before it
trusts anything in the release, checks each download against the signed
manifest, and checks the new app's code signature with `codesign` before the
swap. No file of the installed app is rewritten: the new version is staged beside
it and exchanged for the old one in a single rename, and the old one is then
deleted (it is not left in the Trash as a second Crok Desktop). See
[`release/README.md`](../../release/README.md) for the release side.

On macOS 13 and later, a terminal that replaces an app in `/Applications` may
need **App Management** permission (System Settings › Privacy & Security); macOS
asks the first time. The app updating itself needs no permission.

## Build requirements

- macOS 14 Sonoma or later.
- Xcode 15 or later, or compatible Command Line Tools with Swift 5.9+ and the
  macOS 14+ SDK. Build with Xcode 26+ to enable native Liquid Glass on macOS 26+.
  Earlier systems use the native material fallback. Run `xcode-select --install`
  if the tools are not installed.
- A Crok CLI with `agent stdio` support, preferably built from this checkout.

The desktop package uses Apple's system frameworks and one third-party package,
[SwiftTerm](https://github.com/migueldeicaza/SwiftTerm) (MIT), which draws the
embedded terminal. It is vendored under [`third_party/SwiftTerm`](../../third_party/SwiftTerm)
and used as a local path dependency, so building needs no network access.
Building the Rust harness has its own requirements, documented in the
[repository README](../../README.md#building-from-source).

## Build and launch

Run these commands from the repository root:

```sh
# Build the release harness and package the desktop app explicitly.
make build-desktop
open "desktop/macOS/dist/Crok Desktop.app"

# Build a separate workspace-local test app with a TESTING-badged icon:
make build-test-desktop
open "target/test-builds/desktop/Crok Desktop Test.app"

# Or build and install it to ~/Applications:
make deploy-desktop

# Or build the installer disk image for new users:
make dmg-desktop
```

The repository default commands (`make`, `make build`, and `make deploy`) only
build or install the CLI/TUI. They do not compile or install the desktop app.
Use `make deploy-desktop DESKTOP_INSTALL_DIR=/Applications` to choose a different
app destination, provided it is writable. `make build-test-desktop` keeps the
packaged test app and its state under the repository's `target/test-builds/`
directory. Its app has a separate bundle identity, state file, an icon with an
orange **TESTING** pill, and disabled global `crok` command switch, so it remains
separate from the production desktop app.

The test app also shows a performance monitor: a see-through black panel over the
window with live numbers and one-minute charts for frame rate, main-thread lag
(250 ms or more is a hang), CPU, memory, the processes the app started (one
`crok agent` per open task, plus terminals), and ACP messages per second. Drag it
anywhere, or fold it to one line with its chevron. It is on by default and
**Settings › Developer** turns it off. Release builds never show it or the
Developer section. It samples twice a second, and only while it is visible.

The test app also records hangs. When its main thread has not answered for three
seconds, it writes two files to `target/test-builds/desktop-state/hang-reports/`:
what the window and the tasks were doing, and every thread's call stack from the
system's `sample` tool. They are written while the app is still hung, so a force
quit leaves them in place, and **Settings › Developer › Hang reports** opens the
folder. Release builds do not record.

The packaging script embeds the release harness as `Contents/Resources/crok`,
signs that executable, and then signs the app. It also bundles the `crok` command's
launcher, [`Resources/crok-command.sh`](Resources/crok-command.sh), as
`Contents/Resources/bin/crok`: it runs the embedded harness with grok's updater
off, and answers `crok update` by pointing to `crok upgrade`. The app's
version comes from the repository's [`VERSION`](../../VERSION), which the TUI
embeds as well (see [Updates](#updates)). Rebuilding while the app runs is safe;
the running copy and its tasks keep their executables. To reuse an existing
harness and skip its Rust build:

```sh
make build-desktop CROK_BINARY="/absolute/path/to/crok"
```

The lower-level `./desktop/macOS/scripts/build-app.sh` command remains available
for packaging a prebuilt harness; it requires `target/release/xai-grok-pager` or
an explicit `CROK_BINARY`.

Packaging requires a harness and embeds it as the fixed application default.
Settings does not expose an executable path, and old path preferences are ignored.
For unpackaged development, the app discovers builds in the selected project,
common Crok installation locations, and the inherited `PATH`. `CROK_BUILD_ROOT`
can identify a repository containing a debug or release harness.

For development without packaging:

```sh
swift run --package-path desktop/macOS GrokDesktop
swift test --package-path desktop/macOS
```

## Use the app

1. Choose **Open Project** and select the folder Crok should work in.
2. In **Settings**, check **Accounts** (`/login` opens the same place). OpenRouter
   and OpenAI Codex sign in with the browser. Anthropic (the Claude API), DeepSeek,
   the Meta Model API and the GLM Coding Plan take an API key: choose **Add Key…**, paste it, and for GLM pick the site you
   subscribed on (z.ai or bigmodel.cn; a key from one is refused by the other). The
   key is checked with the provider before it is saved, and a refused key shows the
   reason under the list. Existing CLI credentials from `crok login <provider>`, and
   keys in `OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `META_API_KEY`,
   `MODEL_API_KEY`, `ZAI_API_KEY` or `ZHIPU_API_KEY`,
   are reused. Each provider shows its saved account identity when available, and
   connected accounts cannot start another sign-in. API keys do not include an
   account name; this is stated explicitly. xAI accounts (xAI sign-in,
   `XAI_API_KEY`) are not supported; use Grok models through OpenRouter. To sign
   out or remove a key, use the **⋯** menu on a connected account, or run
   `crok logout <provider>` (or `crok logout` for every provider) in the side
   panel's Terminal. A key that comes from the environment has no menu; unset the
   variable instead.
3. Start a task and send a prompt. A new task greets you for the time of day and
   rolls through starter prompts (explore the codebase, build something, review
   changes); click one to put it in the composer. Responses stream into the
   conversation, with expandable thinking and tool output, plan progress, permission requests,
   project trust decisions, and agent questions. While the model thinks, the
   thinking block's sparkle turns; a running tool call spins and sweeps in blue, and
   turns green when it completes or red when it fails. Messages you send while Crok is
   working wait in a queue above the composer and are sent in order.
4. Attach images, files, and folders from **+ › Add photos & files** (⌘U) or
   **+ › Add folder**, by dragging them onto the conversation or the prompt, or by
   pasting a screenshot or copied file with ⌘V. Attachments preview above the
   prompt (click one for Quick Look, hover to remove it) and stay with that draft
   until you send. Images go to the model as images, downscaled when large; files
   and folders go as links, and the harness reads small text files inline.
5. Press **⌘J**, or click the side panel button in the toolbar, for the side
   panel. **Files** browses the project as Git sees it (tracked and untracked,
   without ignored files) with a filter, previews files with syntax highlighting,
   and switches to **Changes** for staged, unstaged, and untracked files and
   their diffs. **Side chat** asks Crok about the task without interrupting it
   (the same as `/btw`); each task keeps its thread. **Terminal** (⌃\`) runs your
   login shell in the project folder and keeps running while you switch tabs or
   tasks. **Browser** (⌥⌘B, or `/browser [address or search]`) is a web browser
   beside the task: tabs, back and forward, bookmarks, address-bar suggestions
   from its history, downloads to your Downloads folder, and Web Inspector from a
   page's context menu. `localhost:3000` and other addresses on this Mac load
   over plain HTTP, a path opens a local file, and anything that is not an
   address is searched for. ⌘W closes the tab it is showing, wherever the
   keyboard is, and never the main window: quitting is ⌘Q. A tab on its own
   keeps its close button. Its **⋯** menu adds the page's link to the prompt,
   and **Import from Chrome…** brings a Chrome profile's sign-ins, history, and
   bookmarks across once macOS has confirmed it's you (see
   [Local data](#local-data-and-current-scope)). Drag the panel's left edge to
   resize it; double-click the edge to reset it. Drag a file from the panel onto
   the prompt to attach it.
6. Type **/** in the composer, or press **⇧⌘P**, to browse commands and skills.
   Use the arrow keys to navigate, **Tab** to complete a command, **Return** to
   select it, and **Escape** to dismiss. Commands with arguments fill the composer
   so you can add details before sending. The **+** menu and **Extensions** menu
   provide direct access to the same features.
7. Under the composer, click the branch name to switch branches: search local and
   remote branches (a remote one is checked out as a local tracking branch), or
   type a new name to create a branch from the current commit. Uncommitted changes
   come along, and Git refuses a switch that would overwrite them; switching waits
   while a task is working in the project. **Git Graph** beside it (⌥⌘G, or
   `/git-graph`) opens the project's history in coloured lanes: **All** branches,
   remote branches, and tags; **Local** branches only, the readable view of a
   repository with hundreds of remote branches; or the **Current** branch. Lanes
   narrow to fit the list, and columns give way on a narrow window. It shows
   branch, remote, and tag badges, search, and each commit's files and diffs;
   drag the divider to resize the details. Double-click a branch badge to switch
   to it. Right of **Git Graph**, the task's token figures update as it works:
   input (↑) and output (↓) tokens this session, the share of the prompt read
   from the provider's cache, and the output speed in tokens per second. While
   a reply streams, the output count and a speed marked `~` are estimated from
   the text received; the provider's figures replace them when the response
   ends. Hover for the full numbers, or click for **Session usage** (`/usage`).
   A narrow footer drops the speed first, then the cache rate.

The command catalog is loaded from the harness for the selected project and
updated during the session. User-invocable skills retain their exact qualified
names, including plugin and scope prefixes. Desktop commands open native views;
shell commands retain the harness's normal slash-command execution semantics.
Unknown commands produce an error instead of becoming ordinary model prompts.

- **MCP servers:** inspect connection status and tools, add remote or local
  servers, enable/disable servers and individual tools, reconnect, authorize, and
  remove locally configured servers. Configuration changes go through the harness.
- **Skills, plugins, hooks, and workflows:** browse discovered extensions, toggle
  supported entries, add a skill folder, install/reload plugins, and prepare skill
  or workflow invocations in the composer.
- **Plan:** `/plan [description]` changes the actual session mode before sending
  the description. `/view-plan` shows the saved Markdown plan, checklist progress,
  and pending approval controls.
- **Goal:** `/goal <objective> [--budget N]` starts a harness goal. The status card
  shows progress and usage; pause, resume, clear, and status controls use the
  harness lifecycle. Pausing a running goal cancels the active turn immediately.
- **Subagents:** inspect live activity, output and failure details, stop children,
  and message addressable agents. Agent definitions and personas have separate
  browsers. Spawning and delegation remain managed by Crok's tools.
- **Other task actions:** `/btw` (in the side panel's Side chat), `/fork`, `/recap`,
  `/rewind`, `/tasks`, `/usage`, history, transcript search, copy/export, and
  model/thinking selection have native interfaces. `/changes`, `/terminal`, and
  `/browser` open the side panel's Changes, Terminal, and Browser. Image/video commands appear when their
  tools are advertised.
- **Browser and computer use:** **Settings › Browser and computer use** (or
  `/browser-use` and `/computer-use`) lets new tasks drive a Chromium-based
  browser of Crok's own, separate from the side panel's Browser, and see the
  screen and use the mouse and keyboard. These work with every provider. The
  section shows whether macOS has granted Screen Recording and Accessibility,
  with **Allow…** to ask for them. Each action appears in the conversation as
  its own row (a globe for the browser, a pointer for the computer) worded in
  the interface language, and the approval card names the action and offers
  to allow such actions for the rest of the session. See the
  **Browser and Computer Use** guide (`/docs Browser and Computer Use`).
- **Phone use:** on by default. New tasks can see and use your iPhone through
  the Mac's iPhone Mirroring, or an Android phone over USB or Wi‑Fi debugging,
  with every provider; Crok downloads Google's adb by itself when the Mac has
  none. **Settings › Phone use** (or `/phone-use`) turns it off, shows whether
  macOS has granted the iPhone's Screen Recording and Accessibility with
  **Allow…**, and opens iPhone Mirroring. Each action appears as its own row
  with a phone icon, and the approval card offers to allow phone actions for
  the rest of the session. See the **Phone Use** guide (`/docs Phone Use`).
- **Remote control:** optional. **Settings › Remote control** (or `/remote`)
  signs this Mac in to a relay with the bundled `crok remote login`, apart from
  the model providers under Accounts: it shows a code, opens the sign-in page,
  and waits for the approval. While signed in, every open task's harness shares
  it with the Crok app on your phone and the web, which can follow it and send
  it prompts or stop it; a prompt sent that way shows with a "from …" caption
  and the task works as if it were typed here. **Share tasks with my phone**
  (`[remote] enabled`, or `/remote on|off`) pauses sharing without signing
  out. Helper harnesses (model and command catalogs, history import, panels)
  run with `CROK_REMOTE_BRIDGE=0`. The sidebar's **Other computers** opens
  their sessions here: the composer footer shows that session's branch, input
  and output tokens, cache rate and output speed, and **Git Graph** and the
  branch picker read and switch that computer's repository through the relay.
  The other computer needs a crok from this version for Git Graph. See
  `relay/DESIGN.md`.

Every terminal command has a desktop equivalent. [COMMANDS.md](COMMANDS.md)
records all 76 pager commands, shell built-ins, CLI families, exact ACP
contracts, and what each command does in the desktop app. Commands that open a
picker or panel in the terminal open a native sheet or window here: usage and
context, session info, feedback, release notes, guides, the tutorial,
themes, resume, the session dashboard, tasks and workflow runs, the trace
viewer, diagnostics (`/doctor`), memory, `/remember`, marketplace, personas,
agent definitions, and Import Claude settings. Preferences the terminal also
reads (`[ui]` keys such as `theme`, `show_timestamps`, `permission_mode`, and
the `[models]` defaults) are saved to `~/.crok/config.toml` one key at a time,
leaving the rest of the file as it was. `/share` reports that sharing is
disabled, as it does in the terminal; `/toggle-mouse-reporting` explains that it
has no desktop meaning. Native panels open even while a reply is streaming;
harness commands typed then are queued, and the few commands that need an idle
task (such as `/plan <description>`) keep your draft and say why they must wait.

### Conversations

Replies and thinking render full Markdown: headings, lists and task lists,
quotes and GitHub callouts, tables with column alignment, links, images, and
footnotes. LaTeX math (`$…$`, `$$…$$`, `\(…\)`, `\[…\]`, and environments such
as `aligned`, `cases`, and `pmatrix`) is typeset natively with the system's STIX
Two Math font, and copying typeset math copies its LaTeX. Code blocks are
syntax-highlighted for over a hundred languages and have a Copy button. Links are blue,
in the theme's link colour. A path to an image file in a reply, in code (`` `/tmp/qr/auth.png` ``)
or in its text, is a link too: rest the pointer on it to see the image in a popover, large
enough to scan a QR code, and click the path or the image to open the file in Preview. The
file is read when the pointer rests on it, so the popover shows it as it is now, or says that
it is gone. Each reply is
one selectable text, so a selection can run across paragraphs, tables, and code. Thinking
renders in a scrolling text view that follows the stream, so long reasoning stays
responsive. While a reply or thinking streams, a last line that so far could only be
a rule or a heading's underline (`* **`, `---`) waits for its next characters or its
end, so a list whose items begin in bold no longer draws a rule before each one. `/timestamps`, `/timeline`, `/find` (⌘F), `/jump`, and `/vim-mode`
add timestamps, a turn rail, search, a turn picker, and keyboard navigation.
A task that has run for hours shows all of its messages: the rows are an AppKit
list that lays out and draws only what is in sight, so scrolling to the start,
find, `/jump`, the timeline, and vim keys reach any of them, and streaming costs
the same at round 3,000 as at round 1. Opening a reasoning or tool block keeps it
where it was clicked while the rows after it slide.

### Sidebar

The sidebar follows the Codex layout. **Projects** lists each folder with its
tasks, most recently updated first; click a folder to fold it (folding is
remembered), and hover it to start a task in that project or reach its actions.
**Recents** lists every task from every project, newest first, and starts folded
on each launch. Pinned tasks also appear under **Pinned**. Each row shows a
compact age (5m, 2h, 3d), a spinner while the task runs, a raised hand when it
needs your answer, and a dot when it finished while you were elsewhere. Hover a
row to pin, archive, or reach more actions; search covers every project.
Deleting a task deletes the harness session too (after confirmation), so it does
not come back through `/resume`; archive a task to hide it instead. Active tasks
must be stopped first. The sync button beside **Projects** imports saved harness
sessions for every project; each folder's menu imports its own. Selecting an
imported task loads its transcript and lets you continue it.

Drag a folder by its header, a task within its folder, or a pinned task to put
them in your own order: the row lifts and follows the pointer, the rows it passes
slide aside, and it settles where you let go (letting go well away from the list
puts it back). The order is saved. New tasks appear at the top of a folder you
have ordered, and **Sort Tasks by Recent Activity** in the folder's menu (or
**Sort by Recent Activity** on the Pinned header) returns to newest first.
Recents, Archived, and search results always follow activity. VoiceOver offers
Move Up and Move Down on each row instead of dragging.

Available model choices load before the first message and when reopening a task;
the model picker searches both names and provider IDs. The composer displays the
model, the thinking level when it is adjustable, the permission mode as its icon
(hover for its name), and the conversation mode. Changes
are acknowledged by the harness before sending is re-enabled, and model/thinking
choices persist across relaunches. What a change or a command reports ("⚠ Always-approve
ON: all tool actions auto-run", an error) shows in a banner above the conversation for five
seconds; it stays while the pointer rests on it, and its × closes it sooner. Left of the microphone, a ring fills as the
task's context window does, turning amber from 75% and red from 95% as the
terminal's meter does. Hover it for the tokens used and free, or click it for a
popover with a larger ring divided into the system prompt, messages, and
reasoning, a mark where auto-compact begins, and each part's tokens; **Usage
details** there opens **Context** (`/context`). The ring is dashed
until the task's session reports: a task reopened after a relaunch reports once it
connects, or when the ring is clicked. Settings includes the terminal's themes
(auto, Crok Night, Crok Day, Tokyo Night, Rosé Pine Moon, Oscura Midnight),
permission mode, conversation display, and dictation. The interface uses system typography and native toolbar
controls. Every window is glass: the desktop shows through, blurred, most clearly in the sidebar, and controls such as
the composer are frosted glass drawn to look like the system's Liquid Glass. Real Liquid Glass is rendered again whenever
anything in its window changes, a blinking caret included, which kept the GPU busy in a window doing nothing and made
Mission Control heavier. **Settings › Appearance › Transparency** sets how
much shows through, from Solid to Clear; the terminal themes tint the glass with their own colours. As with the
system's own sidebars, only the active window's glass is live: a window behind other apps is solid, and the welcome
page's starters stop rolling, so there and in Mission Control it costs about what a plain window does. Reduce
Transparency in System Settings makes windows solid, and reduced motion is respected. Unsent drafts and their
attachments are retained while switching between tasks and projects during the app session.

The app uses the CLI's account and configuration files, including provider
credentials under `~/.crok` (or the harness's configured home). It does not copy
API keys into desktop preferences. Apps launched from Finder do not necessarily
inherit environment variables from your shell; saved CLI credentials work across
both launch methods. See the [authentication guide](../../crates/codegen/xai-grok-pager/docs/user-guide/02-authentication.md).

## Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| New task | ⌘N |
| Open project | ⇧⌘O |
| Search tasks | ⌘K |
| Command palette | ⇧⌘P |
| Enter plan mode | ⌥⌘P |
| Toggle sidebar | ⌘B |
| Toggle side panel (files, side chat, terminal, browser) | ⌘J |
| Terminal | ⌃\` |
| Browser | ⌥⌘B |
| In a web page: address bar, reload, back, forward | ⌘L, ⌘R, ⌘[, ⌘] |
| In a web page: new tab, zoom | ⌘T, ⌘+ / ⌘− / ⌘0 |
| Close the browser's tab while the browser is showing, or a secondary window | ⌘W |
| Git Graph | ⌥⌘G |
| Attach photos and files | ⌘U |
| Settings | ⌘, |
| Find in conversation | ⌘F, then ⌘G / ⇧⌘G |
| Dictate | ⇧⌘D |
| Keyboard shortcuts | ⌘/ |
| Send message (or queue it while Crok works) | Return |
| Insert a new line | Shift-Return, Option-Return, or ⌃J |
| Stop the current task | ⌘. |

The window's close button hides the window and leaves the app running in the
background, with its tasks, terminals and browser pages. Click the Dock icon, choose
the app under **Window**, or use a menu command for the window, such as New Task or
Settings, to bring it back as it was. In full screen it leaves full screen first.
⌘Q quits.

`/multiline` changes Return to insert a newline and ⌘Return to send. The side
chat's field takes the same keys as the prompt. `/compact-mode`
toggles a denser transcript layout. The full list, including the palette, theme
picker, jump, and vim-style transcript keys, is in the Keyboard Shortcuts sheet.

## Local data and current scope

Projects, session IDs, pins, sidebar order, and archive state are saved locally
in `~/Library/Application Support/Crok Desktop/state.json`, and each task's
transcript beside it in `state-transcripts/<task>.jsonl` (one message per line,
rewritten from the first changed message, so saving a long task costs only what
changed), all with owner-only file permissions. A `state.json` from an earlier
version, which kept transcripts inside it, still loads and moves them out on the
next save; an earlier version reading the new file reloads each task's history
from the harness. Appearance is stored in macOS preferences; the harness is selected at build time. The harness separately retains its own session history and sends
prompts to the configured model provider as usual.

Quitting stops active desktop connections and saves conversations. Reopening a
task resumes its saved harness session when you send another prompt; work does
not continue in the desktop app after it quits.

The Files tab is read-only; it does not stage, commit, or revert files. File
previews and diffs are capped at 1 MiB (diffs per section), and the tree lists up
to 50,000 files. Side chats are saved with their task in the desktop state file.
The browser keeps its history, bookmarks, and open tabs in `browser/` beside the
state file, and its cookies and site data in a WebKit store of its own; nothing
is made until the Browser tab is first opened, and a tab starts WebKit only when
it loads a page. Tabs reopen at the next launch and load when shown. Pages do
not get the camera or the microphone. **Import from Chrome…** (the browser's ⋯
menu, a new tab, or **Settings › Browser**) reads a Chrome profile's cookies,
history (the 20,000 pages visited last), and bookmarks. Nothing is read until
macOS confirms you with Touch ID or your login password; the cookies are
encrypted with a key in your keychain, so macOS then asks for your login
keychain password to release "Chrome Safe Storage" (deny it and history and
bookmarks still import). Chrome's files are copied to a private temporary
folder, read, and removed; Chrome and its data are not changed. Cookies that
are expired or partitioned to an embedding site are left out, and passwords,
autofill, and extensions are not imported. A few sites tie a sign-in to the
browser it was made in and ask you to sign in again. **Settings › Browser**
also chooses the search engine and clears the browser's data.
The terminal runs your login shell with your privileges, exactly as Terminal
does; it ends when you quit the app or restart it from the panel. Pasted and
dragged image data waits in a temporary folder until it is sent. `/fork --worktree` (or the ask sheet)
creates a git worktree and adds it as a project; `/trace` and `/export` run the
bundled `crok` executable. After you open the app, it clears the download
quarantine from its bundled `crok` so terminals can run it. Dictation needs microphone permission; it transcribes
each utterance with an OpenRouter model (chosen in **Settings › Behavior**) using your OpenRouter sign-in or
`OPENROUTER_API_KEY`, and without one uses on-device recognition. GBOOM runs at full speed only in release builds.

## Logs

The app, its harness, and the terminal UI write one log, `~/.crok/logs/unified.jsonl`
(`$CROK_HOME/logs/` when that is set): one JSON object per line with a UTC time
(`ts`), the writer (`src`: `grok-desktop`, `shell` for the harness, `grok-pager`
for the terminal UI), its process id, version, level, session (`sid`), an event
name (`msg`), and the details (`ctx`). The file is kept under 5 MB by dropping
its older half. **Help › Reveal Log File** shows it in Finder, and `crok logs`
prints it as a timeline:

```sh
crok logs --errors                  # warnings and errors, newest last
crok logs -f --src desktop          # follow what the app writes while you reproduce a problem
crok logs --session 01a0e1a1 -n 0   # everything about one session, from all three writers
crok logs --since 10m --grep acp.request_failed
```

What the app writes:

| Event | When |
|-------|------|
| `app.launch`, `app.terminate` | The app starts (bundle, macOS version, state file, test build or not) and quits. |
| `harness.start`, `harness.stop` | A harness process is started for a task or a panel, with its pid, and stopped by the app. |
| `harness.start_failed` | The harness could not be run at all. |
| `harness.stderr` | Each line the harness prints to standard error: its error diagnostics, and a panic or a loader failure on the way down. |
| `harness.disconnected` | The harness exited or its connection broke: the reason, exit status, and the requests left unanswered. |
| `acp.request` | A request the harness answered: method, duration (level `debug`). |
| `acp.request_failed` | A request that failed: method, duration, `kind` (`remote`, `timeout`, `disconnected`, `cancelled`), and for a harness error its `code`, message, and `data`. |
| `task.failed` | A turn ended with an error: what the transcript showed, and the error behind it. |
| `ui.banner`, `ui.system_message`, `ui.feature_error` | Text the app showed in the banner, in a transcript's system line, or in a panel. |
| `ui.hang` | A test build's main thread stopped answering (see the hang report it names). |

Requests are logged by method and outcome only; prompts, replies, and other
parameters are not written. `harness_pid` in the app's entries is the `pid` of the
harness's own entries, so the two sides of one failure line up.

The harness adds `acp.request_failed` for every request it fails, with the
error's `data`, and mirrors each of its warnings and errors with the source
location that raised it (`ctx.target`, `ctx.at`). An error the harness reports as
the bare "Internal error" is shown in the app with the cause from its `data`;
when the harness sent none, the message says where to look, and the entries
around that time in `crok logs --errors` have it.

## Validation

`swift test --package-path desktop/macOS` runs process-backed ACP tests, task
lifecycle and transcript tests, question-response tests, and temporary Git
repository fixtures. These tests use isolated state and an offline harness;
they require no provider account and do not modify your real projects.
Command integration tests cover catalog refresh, native routing, exact slash
arguments, qualified skills, MCP management, plan transitions, live goals,
subagent activity, and extension errors. Saved-plan tests use temporary artifacts.
Each command area has unit and harness-level tests against a subclassed offline
fixture, and the Markdown parser, math typesetter, and syntax highlighter have
their own corpus, fuzz, and streaming tests. Configuration tests write only to
temporary `CROK_HOME` directories.

Views can be rendered offscreen for review: set `CROK_DESKTOP_SNAPSHOT_DIR` to a
folder and run `swift test --filter Snapshot` to write light and dark PNGs of
the sidebar, conversation, side panel, attachments, and every command sheet and
window. Glass is not drawn offscreen, so surfaces show only their tints there.

For manual UI testing without inference, build a separate development bundle
with `CROK_BINARY="$PWD/desktop/macOS/Tests/Fixtures/mock-grok.py"` passed to the
packaging script. It clearly labels its output as an offline fixture. Prompts containing `fixture:permission`, `fixture:question`,
`fixture:plan`, `fixture:trust`, or `fixture:wait` exercise the interactive flows; replies name any attachments they
received, and side questions get fixture answers.
Rebuild with the real harness afterward.

Replies with tables have theirs: `swift test --filter TableLayout` lays them out
and draws them from two points wide up, alone and inside list items, quotes, and
callouts, and opens the main window on a task that ends in each. A regression
there does not fail; it never returns, or ends the run with an exception.

Long tasks have their own checks. `swift test -c release --filter LongTask`
prints the reducer, save, and launch costs of a 3,000-round task, and
`desktop/macOS/scripts/perf/run-perf.sh <GrokDesktop executable> <out-dir>`
measures a running build from outside: `fixture:long:N:M` streams N rounds as
fast as the app reads them and M more at a model's pace, and an accessibility
probe records how long the main thread takes to answer every 50 ms, alongside
CPU and memory. It also times launching with, and switching to, a saved
3,000-round task (`ROUNDS` and `PACED` change the sizes). The probe needs
Accessibility permission for the terminal, and the app's window must stay on the
current Space: a window behind a full-screen app is neither laid out nor drawn.

The side panel and its browser have theirs. `swift test -c release --filter BrowserPerformance`
prints what importing a 20,000-page, 3,000-cookie Chrome profile costs (and the
longest main-thread stall while it runs), suggestion latency over 20,000 and
100,000 pages, and that a browser nobody opened made no tab, web view, or file.
With `CROK_DESKTOP_UI_TESTS=1` it also times opening the tab and loading pages,
and `--filter SidePanelPerformance` streams a `fixture:mixed` task while the
panel is closed and on each tab in turn, times tab switches, and lays the main
window out from a saved state. Those run in a window that is never shown, so
they need no screen; `SidePanelPerformanceTests` uses only what 1.2.1 had, so
copying it into an older tree measures that tree the same way.
`CROK_LAUNCH_TABLES=1` makes its saved replies end in tables, which Crok Desktop
1.2.1 never finished laying out (run that against an older tree under a watchdog).

Two scripts compare builds without a screen. `scripts/perf/offscreen-ab.sh <base
desktop/macOS> <head desktop/macOS> <out-dir>` runs those offscreen suites
against two trees in turn, and `ab-summary.py <out-dir>` prints each PERF line as
the median across rounds, one tree beside the other. `scripts/perf/launch-ab.sh
<out-dir> <rounds> <label>=<app> …` launches packaged apps from private copies
with scratch state and records how long each takes to own its window, the CPU it
used by then and after, its memory once idle, and the libraries it loaded.

A recorded session can be replayed the same way. `fixture:replay` streams the
session named by `CROK_FIXTURE_REPLAY`, a `/trace` export or a session's
`updates.jsonl`, at its recorded pace, and `REPLAY=<file> run-perf.sh <app> <out> replay`
measures a build while it does, sampling whether the conversation still shows
its rows. `fixture:mixed:N:M` is `fixture:long` with rows of a real task's varied
heights. With it, `CROK_DESKTOP_UI_TESTS=1 swift test --filter TranscriptVisibility`
streams a long task through an offscreen conversation for about a minute and fails
if the transcript goes blank. Crok Desktop 1.2.0 did after a few hundred messages
(`CROK_TRANSCRIPT_REPLAY=<file>` runs it on a recording instead).

The conversation's rows are AppKit: `TranscriptListView` keeps a height for every
message, lays out and makes views only for the rows near what is in sight, and
decides itself what stays put when heights change, so no row is ever measured in
a loop however long the task. `swift test --filter TranscriptListTests` checks it
alone on a 15,000-message session (what has views, following, a reader's place
kept through arriving output, resizes, and opened blocks, jumping to a message
never laid out) and prints what opening, streaming, resizing, and scrolling
through all of it cost; `CROK_DESKTOP_SNAPSHOT_DIR=<dir> swift test --filter TranscriptListSnapshot`
draws every kind of row beside the SwiftUI row it replaced. `fixture:marathon:N:M`
is the session those are sized for: reasoning that is a line, a paragraph, or
pages long in turn, three commands running at once in every round with a few
lines to hundreds of lines of output, and every fifth reply in every Markdown
format. `CROK_DESKTOP_UI_TESTS=1 swift test --filter TranscriptMarathon` sends
3,000 rounds of it through an offscreen conversation at once (`CROK_MARATHON_ROUNDS`
changes that), then keeps it streaming while the window is dragged to other
sizes, taken to a screen's size and back as full screen does, scrolled to the
middle, searched, and returned to its end.

The side panel's Side chat is AppKit the same way: `SideChatListView` measures each
message once for a width and makes views only near what is in sight, a long pasted
question shows in a box that scrolls and is measured from its start alone, and its
field is the prompt's text view, so it takes the same keys (Return asks; Shift-Return,
Option-Return, and ⌃J start a line). `swift test --filter SideChatTests` checks those
keys, the field growing to six lines, each task keeping its draft, Retry and Clear,
and a 600-message side chat, and prints what typing after a megabyte paste costs.
`CROK_DESKTOP_UI_TESTS=1 swift test --filter SideChatWindowTests` pastes 200 KB into
the field round after round in a real window, sends it with Return, and prints the
longest main-thread stall while pasting, typing, being answered, and resizing; the
SwiftUI side chat it replaced stalled for a quarter of a second at every keystroke.

Those windows are never on screen, and what draws them (`cacheDisplay`) shows
neither the window's title bar nor Core Animation's masks and motion as the
screen does. `CROK_DESKTOP_WINDOW_SHOTS=<folder> swift test --filter TranscriptWindow`
opens the real main window instead, under the desktop where nobody sees it, and
has the window server picture it: the rows clear of the title bar and the find
bar, a long task kept at its end as the window and the side panel change, a
block opening in place while the rows after it slide, the fade at the top
of reasoning that streams, a reply's links in blue with the image a path names
previewed under the pointer, and a banner gone five seconds after it came. The pictures are of the app's own window, so they
need no screen-recording permission. `--filter MotionWindow` pictures the same
way what should move: a running tool call's spinner (clockwise) and blue sweep,
the thinking sparkle, and the welcome page's starters, and that a finished call
is still.

A session that ended or hung the app can be replayed as it was sent, on the Mac
where it did. `CROK_TRACE_HTML=<its /trace export> swift test --filter TraceSessionReplay`
sends its prompts one by one through an offscreen main window, each answered with
its recorded turn, relaunches after the first so the session is loaded back, and
then resizes the window. A main thread that stops for six seconds is sampled and
the run ends there, naming the file. `CROK_TRACE_PIECE=1` streams each reply a
character at a time, so every partial text is laid out and drawn, and
`CROK_TRACE_BURST=5:0.2` in a provider's bursts, cut differently on every run;
the test's header lists the window, side panel, and timeline settings. It also
prints which partial texts hold a block the finished reply does not. The fixture
does the same for a running build: with `CROK_FIXTURE_REPLAY_BY_TURN=1` every
prompt plays back the recording's next turn, and `CROK_FIXTURE_HISTORY` takes the
recording's records for `session/load`.

For isolated development runs, `CROK_DESKTOP_STATE_FILE` selects an absolute path
for desktop state, `CROK_DESKTOP_HARNESS` selects a test executable,
`CROK_HOME` points the app's shared configuration at a scratch directory, and
`CROK_DESKTOP_BROWSER` opens the side panel's browser on an address at launch
(`run-perf.sh <app> <out> browser` streams a long task beside a page that keeps
changing; with a state file named this way the browser keeps no cookies or site
data on disk). `CROK_DESKTOP_UPDATE=install` runs Check for Updates at launch and
installs what it finds, quit and relaunch included; with `CROK_UPGRADE_REPO_URL`
pointing at a local server that serves a signed release, it checks the whole update
without a click. The normal
packaged app continues to use its embedded runtime and standard local state.

## App icon

The icon is the labubu artwork in two versions, one for each appearance:
[`Resources/AppIcon-LightMode.jpg`](Resources/AppIcon-LightMode.jpg), the light
tile shown in light mode, and
[`Resources/AppIcon-DarkMode.jpg`](Resources/AppIcon-DarkMode.jpg), the dark
tile shown in dark mode. Both follow Apple's macOS icon grid, like the other
coding agents' icons: the artwork fills an 824 pt tile with continuous corners of
radius 185.4 pt on the 1024 pt canvas (Claude's icon has the same outline), with a
faint bezel and the system's soft drop shadow. The test build adds an orange
TESTING pill below the face.

The bundle's icon, which Finder and the Dock show while the app is not running,
is the light-mode one. While the app runs it sets the Dock icon from the window
appearance: Crok Day shows the light-mode icon, the dark themes show the
dark-mode one, and the auto theme follows the system as it switches between light
and dark.

[`Resources/GrokMark.svg`](Resources/GrokMark.svg) is the editable vector source
of the in-app mark: the labubu head traced from the artwork, with its strokes
thickened a little so the face stays legible at sidebar sizes. The terminal's
braille logo and the sign-in page show the same head.

The packaging script regenerates the icons before building. To regenerate them
independently, run from the repository root:

```sh
swift desktop/macOS/scripts/make-icon.swift
```

The generator writes `Resources/AppIcon.icns` and `Resources/AppIconDark.icns` at
every ICNS size, a side-by-side PNG preview in `dist/`, and the native
`GrokSymbol.swift` shape. Replace a JPEG (square, at least 1024 px) to change an
icon, or edit `GrokMark.svg` to change the in-app mark, then regenerate; avoid
editing the generated Swift shape directly.

## Distribution

`make dmg-desktop` builds the app and then runs
[`scripts/build-dmg.sh`](scripts/build-dmg.sh), which writes
`dist/Crok-Desktop-<version>-<arch>.dmg`: the app beside an **Applications**
shortcut, laid out by Finder, with the app icon on the volume. The image is
LZMA-compressed; set `DMG_FORMAT` to choose another `hdiutil` format, or
`DMG_FINDER_LAYOUT=0` to skip the Finder step (for example without a login
session). Before reporting success, the script mounts the finished image, checks
the app's signature, and runs its `crok` command. It refuses to run while another
volume named "Crok Desktop" is mounted, because Finder lays out the window by
volume name.

The generated app and its `crok` are signed by the "Crok Code Signing" certificate
that [`release/codesign.sh`](../../release/codesign.sh) makes on first use, in
`~/.crok-codesign` (see [Releases and updates](../../release/README.md#the-code-signing-certificate)).
macOS keeps privacy permissions for a signature's designated requirement, and with
one certificate that requirement is the same for every build, so each build,
version and test app keeps the permissions the user gave the one before (ad hoc
signatures lost them on every build). The app is not Developer ID signed or
notarized, so each Mac asks its user to approve the first launch (see
[Install](#install)). Later versions arrive through **Check for Updates…** or
`crok upgrade` (see [Updates](#updates)), which install a signed release without
that question; the bundled `crok` command updates with the app. `SIGN_IDENTITY`
selects another signing identity for the app and the image (`-` for ad hoc), but
the scripts do not enable the hardened runtime or notarize. The build targets the architecture of
the build machine: a disk image built on Apple silicon runs only on Apple silicon.

### Publishing a release

A pull request that bumps `VERSION` releases that version when it merges into
`main`: [`.github/workflows/release.yml`](../../.github/workflows/release.yml)
builds both disk images, the standalone `crok` tarball and the iOS and Android
apps, writes and signs `SHA256SUMS.txt`, verifies the files the way `crok
upgrade` will, tags `desktop-v<version>` and creates the GitHub release.
[`release/publish.sh`](../../release/publish.sh) still makes the Mac files of a
release on a Mac. [`release/README.md`](../../release/README.md) describes the
files, the keys, the workflow and the checks.

The notes go in the same pull request, in `release/notes/v<version>/`. Write them
in English first (`en.md`), then translate all of them into the app's other
interface languages, 简体中文, 日本語, Español, Français and Deutsch (`zh.md`,
`ja.md`, `es.md`, `fr.md`, `de.md`), with headings one level down: the release
shows each translation in a collapsed `<details>` block after the English.
`release/notes/check.sh` checks them, and CI runs it on the pull request; the
last release's folder shows the layout.
