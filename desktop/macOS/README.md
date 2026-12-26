# Crok Desktop for macOS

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

## Session Inbox

Open **Inbox** in the sidebar or type `/inbox` to find decisions across projects and connected computers.
The badge counts sessions with a pending request, a failure, or an unread result.
Pending requests come first, oldest first. Failures and unread results follow, newest first
within each group. Expand **Working** to check running tasks without adding them to the badge.

Select a row or press **⌥⌘I** for **Task › Next in Inbox**. Switching keeps your draft in
its original conversation. Opening a request leaves the decision to you in its existing
approval or question card. A computer action that needs the companion’s confirmation
still uses its on-screen prompt. The companion’s emergency stop applies to local turns
using the computer even when you have switched to another task.

When the harness offers `/coordinate`, use `/coordinate <objective>` to delegate work
and `/coordinate status` to review child sessions in the current conversation.

## Updates

**Crok Desktop › Check for Updates…** (also at the bottom of Settings) looks for
a newer [GitHub release](https://github.com/CharryLee0426/crok-build/releases)
of Crok. **Install and Relaunch** downloads the disk image for this copy,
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

## Build and launch

`make help`, run from the repository root, lists the build, install and
packaging targets.

The test app (`make build-test-desktop`) shows a performance monitor: a
see-through black panel over the window with live numbers and one-minute charts
for frame rate, main-thread lag (250 ms or more is a hang), CPU, memory, the
processes the app started (one `crok agent` per open task, plus terminals), and
ACP messages per second. Drag it anywhere, or fold it to one line with its
chevron. It is on by default and **Settings › Developer** turns it off. Release
builds never show it or the Developer section. It samples twice a second, and
only while it is visible.

## Use the app

1. Start a task and send a prompt. A new task greets you for the time of day and
   rolls through starter prompts (explore the codebase, build something, review
   changes); click one to put it in the composer. Responses stream into the
   conversation, with expandable thinking and tool output, plan progress, permission requests,
   project trust decisions, and agent questions. While the model thinks, the
   thinking block's sparkle turns; a running tool call spins and sweeps in blue, and
   turns green when it completes or red when it fails. Messages you send while Crok is
   working wait in a queue above the composer and are sent in order.
2. Attach images, files, and folders from **+ › Add photos & files** (⌘U) or
   **+ › Add folder**, by dragging them onto the conversation or the prompt, or by
   pasting a screenshot or copied file with ⌘V. Attachments preview above the
   prompt (click one for Quick Look, hover to remove it) and stay with that draft
   until you send. Images go to the model as images, downscaled when large; files
   and folders go as links, and the harness reads small text files inline.
3. Press **⌘J**, or click the side panel button in the toolbar, for the side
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
   bookmarks across once macOS has confirmed it's you. Drag the panel's left edge to
   resize it; double-click the edge to reset it. Drag a file from the panel onto
   the prompt to attach it.
4. The **Overview** card floats over the conversation's top-right corner, side
   panel open or not. It shows what the session has cost so far (from the
   harness's own ledger; click it for Session usage), the changes to **Review**
   (which opens Changes), the branch's pull requests, and the task's subagents,
   running ones first. The conversation moves left to make room for it when the
   window is wide enough. Its chevron folds it into a one-line summary (cost,
   changes, pull request, subagents); click the summary to open it again. Hide
   or show it with the toolbar's Overview button or **⌥⌘O**; the choice is kept
   between launches.
5. Type **/** in the composer, or press **⇧⌘P**, to browse commands and skills.
   Use the arrow keys to navigate, **Tab** to complete a command, **Return** to
   select it, and **Escape** to dismiss. Commands with arguments fill the composer
   so you can add details before sending. The **+** menu and **Extensions** menu
   provide direct access to the same features.
6. Under the composer, click the branch name to switch branches: search local and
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
  out. The sidebar's **Other computers** opens
  their sessions here: the composer footer shows that session's branch, input
  and output tokens, cache rate and output speed, and **Git Graph** and the
  branch picker read and switch that computer's repository through the relay.
  The other computer needs a crok from this version for Git Graph.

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
end, so a list whose items begin in bold does not draw a rule before each one. `/timestamps`, `/timeline`, `/find` (⌘F), `/jump`, and `/vim-mode`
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

The window's close button hides the window and leaves the app running in the
background, with its tasks, terminals and browser pages. Click the Dock icon, choose
the app under **Window**, or use a menu command for the window, such as New Task or
Settings, to bring it back as it was. In full screen it leaves full screen first.
⌘Q quits.

`/multiline` changes Return to insert a newline and ⌘Return to send. The side
chat's field takes the same keys as the prompt. `/compact-mode`
toggles a denser transcript layout. The full list, including the palette, theme
picker, jump, and vim-style transcript keys, is in the Keyboard Shortcuts sheet.

## Validation

Replies with tables have their own checks, `swift test --filter TableLayout`. A
regression there does not fail; it never returns, or ends the run with an
exception.

Long tasks have their own checks. `swift test -c release --filter LongTask`
prints the reducer, save, and launch costs of a 3,000-round task, and
`desktop/macOS/scripts/perf/run-perf.sh <GrokDesktop executable> <out-dir>`
measures a running build from outside. Its probe needs Accessibility permission
for the terminal, and the app's window must stay on the current Space: a window
behind a full-screen app is neither laid out nor drawn.

The conversation's rows are AppKit: `TranscriptListView` keeps a height for every
message, lays out and makes views only for the rows near what is in sight, and
decides itself what stays put when heights change, so no row is ever measured in
a loop however long the task. `swift test --filter TranscriptListTests` checks it
alone on a 15,000-message session and prints what opening, streaming, resizing,
and scrolling through all of it cost;
`CROK_DESKTOP_SNAPSHOT_DIR=<dir> swift test --filter TranscriptListSnapshot`
draws every kind of row beside the SwiftUI row it replaced.
`CROK_DESKTOP_UI_TESTS=1 swift test --filter TranscriptMarathon` sends 3,000
rounds through an offscreen conversation at once, then keeps it streaming while
the window is dragged to other sizes, taken to a screen's size and back as full
screen does, scrolled to the middle, searched, and returned to its end.

Those windows are never on screen, and what draws them (`cacheDisplay`) shows
neither the window's title bar nor Core Animation's masks and motion as the
screen does. `CROK_DESKTOP_WINDOW_SHOTS=<folder> swift test --filter TranscriptWindow`
opens the real main window instead, under the desktop where nobody sees it, and
has the window server picture it. The pictures are of the app's own window, so
they need no screen-recording permission. `--filter MotionWindow` pictures the
same way what should move.

## Distribution

`make dmg-desktop` builds the app and then runs
[`scripts/build-dmg.sh`](scripts/build-dmg.sh), which writes
`dist/Crok-Desktop-<version>-<arch>.dmg`: the app beside an **Applications**
shortcut, laid out by Finder, with the app icon on the volume.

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
