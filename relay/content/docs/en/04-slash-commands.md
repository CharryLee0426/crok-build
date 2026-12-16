# Slash Commands

Type `/` in the prompt to open the command menu. It fuzzy-matches as you type, and picking a command runs it immediately.

Commands come from two places: **shell builtins**, handled by the agent backend (xai-grok-shell), and **pager builtins**, handled by the pager frontend (xai-grok-pager). Both show up in the same menu, and any enabled skill with `user-invocable: true` appears there too. If a skill reuses a built-in name such as `help`, the built-in keeps `/help` and the skill stays available as `/plugin-name:help` — the menu badges both so the collision is visible.

Every command below lists its aliases where it has them. A few commands only appear when a feature or session state enables them; those cases are called out inline. The menu is also filtered by render mode — see [`/minimal` and `/fullscreen`](#minimal-and-fullscreen).

---

## Session Management

### `/new`

Start a fresh session and clear the current conversation. Alias: `/clear`.

### `/resume`

Open the session picker to reload a previous session from disk.

### `/dashboard`

Open the [Agent Dashboard](23-dashboard.md): live roster of top-level sessions in this pager (peek, reply, dispatch, pin, rename, stop, attach). Aliases: `/agents-dashboard`, `/sessions`.

Not `/config-agents` (alias `/agents`), which manages agent *definitions* and personas. Hidden in minimal mode; disable with `CROK_AGENT_DASHBOARD=0` or `[dashboard].enabled = false`.

### `/compact`

Compress conversation history to reclaim context-window space.

Crok also auto-compacts once the context window hits 85% (tune it with `[session] auto_compact_threshold_percent`).

### `/context`

Show the context window split into System prompt, Messages, Reasoning/overhead, and Free.
Rows for Tool definitions, Skills, and MCP servers are already counted in those totals.

### `/session-info`

Show session details — auth method, model, turn count, context usage, and the session's average output speed. Aliases: `/status`, `/info`. Click a value or drag to select and copy; `c` copies the session ID and `y` copies the whole block.

### `/fork`

Branch the current session into a new agent, keeping history up to this point.

### `/rewind` (alias: `/undo`)

Roll the conversation back to an earlier turn and discard everything after it. `/undo` is the same command.

### `/copy`

Copy the most recent response's source markdown to the clipboard. Pass a number to copy the Nth-latest response instead, or a file path to write the text to a file rather than the clipboard (handy over SSH, where the local clipboard is often unreachable).

```
/copy
/copy 2
/copy out.txt
/copy 2 ~/exports/last-reply.md
```

Every copy is also written to a backup file — `~/.crok/last-copy.txt` by default, or `CROK_COPY_FILE` if set. Confirmed copies toast briefly (e.g. `Copied!`). Unverified OSC 52 deliveries and clipboard-unreachable fallbacks name the backup path so you can recover the text.

### `/export`

Export the conversation to a file or the clipboard.

### `/trace`

Open the trace explorer for the current session without leaving the TUI. It shows the recorded transcript on a timeline with one lane each for system, user, reasoning, assistant, and tool entries; each bar spans the entry's recorded execution time. Select an entry to read its content, tool input and output, and raw records. Press `v` for every raw record (including phase changes and streamed chunks), `r` to take a new snapshot of a running session, and `Esc` or `q` to return to the conversation. Fullscreen only. See [Agent Trace Explorer](27-agent-traces.md).

### `/git-graph`

Browse the commit graph of the repository you're working in without leaving the TUI. Every branch runs in its own coloured lane, with merges and forks joined by rounded lines; `●` is a commit, `○` a merge, `◉` the commit HEAD points to, and `◌` your uncommitted changes. Each row shows its branch and tag labels, subject, author, age, and short hash; the selected commit's full message, parents, and changed files (with added and removed line counts) appear beside the list, or in its place on narrow terminals (`Tab`). Press `/` to search subjects, authors, hashes, and branch names (`n`/`N` for the next and previous match), `a` to switch between all branches and the current branch, `m` to read more history, `r` to reload, and `Esc` or `q` to return to the conversation. Aliases: `/graph`, `/gitgraph`. Fullscreen only.

### `/quit`

Quit the application. Alias: `/exit`.

### `/home`

Leave the current session and return to the welcome screen. Alias: `/welcome`.

### `/delete`

Delete the current session's history. Confirms first. Stops any running turn, background tasks, and subagents before wiping history. Returns to the welcome screen, or to the dashboard when you opened the session from the dashboard.

To delete a session you are not in, open `/resume` or the welcome session list and press `d` then `y`. On the dashboard, press `Ctrl+X` twice or click `[✗]`.

### `/rename`

Rename the current session. Alias: `/title`.

```
/rename new session title
/rename --auto
```

`--auto` unpins a manual title and lets auto-titling resume. It applies to Build sessions only — chat conversations have no local auto-titler. It must be the only argument (`/rename --auto Something` is an error). A session cannot be named `--auto` via this command; use the dashboard rename editor (`Ctrl+R`) for that pathological case.

### `/recap`

Summarize the session so far ("where was I") as a short scrollback line without adding anything to the model conversation. Alias: `/summarize`. Shown when the shell enables session recap.

### `/transcript`

Render the current session's full transcript to a temporary Markdown file and open it in `$PAGER` (default `less`). Alias: `/log`. Works in both fullscreen and minimal modes.

### `/tasks`

List running background commands, subagents, and scheduled tasks as a read-only summary in the scrollback. Works in both fullscreen and minimal modes.

### `/queue`

List the prompts queued behind the running turn as a read-only summary in the scrollback. Works in both fullscreen and minimal modes.

### `/find`

Search the conversation scrollback for text and jump between matches (`n`/`N` or arrow keys, `Enter` to jump, `Esc` to dismiss). Fullscreen only; in Vim mode, pressing `/` while the scrollback is focused opens the same search.

### `/jump`

Open a picker listing your prompts in the current session to jump straight to any turn. Fullscreen only.

### `/cd [path]`

Change the working directory new sessions spawn in from the [Agent Dashboard](23-dashboard.md). With no argument, opens the dashboard's location picker. Dashboard only.

### `/share`

Share the current session via a public URL (temporarily disabled in this build).

---

## Model and Mode

### `/model <name>`

Switch models. Accepts a model ID or display name (case-insensitive). When the model offers more than one context window, you can add a window size next. For reasoning models you can add an effort level last. The picker asks in the same order: model, then window, then effort. Alias: `/m`.

```
/model grok-4.6
/model Grok 4.6
/model Reasoning X high
/model Reasoning X 500k high
```

### `/effort <level>`

Set reasoning effort on the **current** model without reselecting it. Levels are `low`, `medium`, `high`, and `xhigh`, and it only applies when the active model supports reasoning effort.

```
/effort high
```

### `/context-window <size>`

Set the context window for the current model. The command is listed only when the model supports more than one size. It accepts the short label or the raw token count. The choice lasts for the session. It carries over to a new model that supports the same size. A size smaller than the current usage starts an auto-compact.

```
/context-window 500k
/context-window 256000
```

### `/always-approve` and `/auto`

Both are real toggles for the permission mode: they stay in the menu, and running the mode you're already in turns it back off.

| Command | When off | When already on |
|---|---|---|
| `/always-approve` | Skip all permission prompts | Back to ask |
| `/auto` | Auto-review: a classifier approves safe tools (dangerous ones may still prompt) | Back to ask |

Running one while the other is active switches modes — for example, `/auto` while always-approve is on switches to Auto-review. `/auto` only appears when the Auto-review permission-mode feature is enabled. You can also change mode with `Shift+Tab` (cycles Normal / Plan / Auto-review (when enabled) / Always-approve), `Ctrl+O`, or `/settings`.

### `/browser-use` and `/computer-use`

Turn the [browser and computer tools](28-browser-and-computer-use.md) on or off: pass `on` or `off`, or nothing to switch. The choice is saved under `[features]` in `config.toml` and read when a session starts, so restart Crok for it to apply (in Crok Desktop, new tasks get it). `/computer-use` works on macOS only. Both switches are also in `/settings`.

### `/phone-use`

Turn the [phone tool](29-phone-use.md) on or off: pass `on` or `off`, or nothing to switch. Phone use is on by default; the choice is saved as `phone_use` under `[features]` in `config.toml` and read when a session starts, so restart Crok for it to apply (in Crok Desktop, new tasks get it). The switch is also in `/settings`.

### `/remote`

[Remote control](30-remote-control.md): follow and steer this computer's sessions from your phone or the web. With no argument it shows whether this computer is signed in, as whom, and whether the link is up. `/remote login` signs this computer in (a code to approve on the web or from the Crok app), `/remote logout` signs it out, and `/remote on` / `/remote off` start or stop sharing without signing out (`[remote] enabled`). The footer shows **● remote** while phones can reach this session. Outside the TUI: `crok remote login | logout | status`.

### `/multiline`

Toggle multiline input. When it's on, `Enter` inserts a newline and `Shift+Enter` (or `Alt+Enter`) sends the message. Mid-turn, a bare `Enter` on an empty composer still force-sends the top queued follow-up. Alias: `/ml`. With multiline off, the composer footer shows the newline chord once the draft is non-empty.

### `/history`

Open prompt-history search: fuzzy-search this session's prompts newest-first, then press `Enter` or `Tab` to drop a match back into the prompt.

For quick recall, press `↑` on an empty prompt instead. With prompts queued, that moves focus into the queue pane, highlighting the last row; otherwise the panel opens with your most recent prompt already filled in, and `↑`/`↓` step through entries (each lands in the input), `↓` past the newest entry closes the panel, and typing edits the recalled prompt in place.

### `/compact-mode`

Toggle compact display — less padding and tighter spacing for denser output.

### `/vim-mode`

Toggle vim-style scrollback keys (`j`/`k`, `h`/`l`, `g`/`G`, `y`/`Y`, and so on). With it off (the default), a bare letter or `Shift+letter` in the scrollback just focuses the prompt and types the character. The setting persists to `[ui] vim_mode`.

### `/edit-prompt`

Open an external editor for the prompt, in either render mode. Crok resolves `$VISUAL`, then `$EDITOR`, then `vi`; command values may include quoted arguments. Saving replaces the draft without sending it, and saving an empty file clears it. Typing `/edit-prompt` necessarily replaces the composer's contents, so the editor starts from an empty draft; to edit an **existing** draft, choose **Edit Prompt in External Editor** from the command palette (or press `Ctrl+G` in minimal mode), which preserves the text and refuses pasted, file-reference, or image chips without flattening them.

```
/edit-prompt
```

### `/minimal` and `/fullscreen`

Switch the current session to the other render mode, in place. `/minimal` (offered while you're in fullscreen) switches to the experimental scrollback-native mode; `/fullscreen` (offered while you're in minimal; alias `/full`) switches back to standard fullscreen mode. The switch happens inside the running process — nothing restarts, so a running turn keeps streaming and your composer draft, queued prompts, and permission mode all carry over; a marker (committed line in minimal, toast in fullscreen) reminds you how to switch back. Both are session-scoped — they don't touch `config.toml` — and the `--minimal` / `--fullscreen` CLI flags are session-scoped the same way. To make plain `crok` open in a given mode by default, use `/settings` → **Default screen mode** or set `[ui] screen_mode`. (If the in-place transition misbehaves in an exotic terminal, `CROK_SCREEN_MODE_SWITCH=exec` restores the old behavior of relaunching the pager onto the same session.)

A handful of commands only work in one of the two modes, because the surface they drive doesn't exist in the other: `/find`, `/jump`, `/timeline`, `/theme`, `/tutorial`, and `/dashboard` are fullscreen-only, while `/expand` is minimal-only. (`/workflow runs` is different: it opens the run pane in fullscreen and degrades to a text overview in minimal rather than refusing.) Those are hidden from the command menu and the palette in the mode they can't run in. If you type one out anyway, Crok says why — and points you at whichever is actually useful. When the other mode is the only way to get it, that's the mode switch: `/theme isn't available in minimal mode (minimal renders with your terminal's own palette). Run /fullscreen to switch this session.` When this mode already does the job another way, it names that instead: `/expand isn't available in fullscreen mode: press Tab to focus the scrollback, then → on the block.` Everything else works in both. Note that `--no-alt-screen` still counts as fullscreen here, so it keeps the fullscreen-only commands.

### `/plan`

Enter plan mode.

```
/plan [description]
```

### `/view-plan`

Open a preview of the current saved plan. Aliases: `/show-plan`, `/plan-view`.

---

## Memory

`/flush` and `/dream` require memory enabled through `CROK_MEMORY=1`, `[memory] enabled = true`, or managed remote settings. `/memory` is available whenever a memory store is configured for the session, including when `[memory] enabled = false` turned memory off, so you can browse saved notes and turn memory on for the session from inside the modal. It is hidden only when no memory store is configured, or when `--no-memory` / `CROK_MEMORY=0` turned memory off for the whole process. `/remember` is always available.

### `/memory`

Browse, view, and manage saved memories. Alias: `/mem`. Inside the modal, `t`
turns memory on or off for the session, `x` deletes the selected note, and `s`
shows content-free queue, lease, retention, and pinned-rollout diagnostics.
The `t` toggle is session-scoped: it does not edit `config.toml`, and new
sessions follow the config again. It cannot override `--no-memory` or
`CROK_MEMORY=0`.

```
/memory
```

### `/flush`

Save the current session's knowledge to memory right now, triggering an LLM summary of the most important content. Reach for it before compaction, or any time you want to lock in context. The status line shows "Flushing memory…" while it runs, and a scrollback line reports the outcome (for example "Memory flushed through turn 12").

### `/dream`

Run memory consolidation — merge session logs into organized topics. The status line shows "Consolidating memory…" while it runs, and a scrollback line reports what happened: how many observations were merged into how many topics, that there was nothing to consolidate, or that another session is already consolidating.

### `/remember`

Save a note to memory immediately, without waiting for an automatic summary.

```
/remember the staging deploy uses the eu-west cluster
```

---

## Hooks and Plugins

`/hooks`, `/plugins`, `/marketplace`, `/skills`, and `/workflows` all open the same extensions modal, each on its own tab.

### `/hooks`

Open the extensions modal on the Hooks tab, where you can view loaded hooks, add or remove custom ones, and toggle them individually. The modal does not grant project trust — see [10-hooks.md](10-hooks.md) for the trust model.

The shell also advertises individual `/hooks-list`, `/hooks-trust`, `/hooks-add`, `/hooks-remove`, and `/hooks-untrust` commands; in the pager these are folded into the `/hooks` modal.

### `/plugins`

Open the extensions modal on the Plugins tab to view installed plugins, install new ones from the marketplace, and manage trust.

The shell additionally supports subcommands (`/plugins list`, `/plugins install <source>`, `/plugins uninstall <name>`, `/plugins update`, `/plugins reload`). In the pager, the modal does the same work visually.

### `/marketplace`

Open the extensions modal on the Marketplace tab to browse and install plugins.

### `/skills`

Open the extensions modal on the Skills tab to view installed skills.

---

## Media Generation

### `/imagine <description>`

Generate an image from a text description.

```
/imagine a golden sunset over a calm ocean with silhouetted palm trees
```

### `/imagine-video <description>`

Generate a video from a text (or image) description. It plans shots, generates source images, and animates them with `image_to_video`.

```
/imagine-video a cat playing piano in a jazz club
```

---

## Scheduling

### `/loop [interval] <prompt>`

Run a prompt on a recurring interval. Give the interval as `30m`, `1 hour`, or `every 2 days`; leave it out and Crok will ask.

```
/loop 30m check deploy status
/loop check deploy status every hour
```

Intervals are `Ns` (seconds, minimum 60), `Nm` (minutes), `Nh` (hours), or `Nd` (days); anything under 60 seconds is raised to the minimum. Recurring tasks expire after 7 days, and you can cancel one with `scheduler_delete` using the job ID reported when the loop is created.

---

## Workflows and Goals

### `/goal`

Set, manage, or check an autonomous goal. Crok works across rounds and only marks the goal complete after an independent evidence review confirms the claim; if that review can't reproduce the result or has no usable evidence, the goal stays active or pauses with concrete gaps.

```
/goal Migrate the auth module to the new API
/goal status
/goal pause
/goal resume
/goal clear
```

Arguments are `<objective> [--budget <tokens>]`, or one of `status`, `pause`, `resume`, `clear`. The `--budget` here is a **token** budget for the goal run, separate from the agent-count budgets that workflows use. `/goal` appears when goal mode is enabled for the session. Which driver runs it depends on background workflows: with them on, the host evaluates each model round and runs adversarial verification on completion candidates; with them off, the legacy model-facing `update_goal` path reports progress and triggers verification.

### `/deep-research <query>`

Kick off a background research workflow. It plans a bounded set of questions, gathers structured claims with source evidence, cross-checks each claim on an independent verifier shard, and renders only the claims that survive, with their verified source locators. Failed shards, dropped claims, and researcher uncertainties are reported as coverage limitations, and the report is marked **Partial** whenever any remain.

```
/deep-research Compare the migration risks of PostgreSQL 17 and MySQL 9
```

The command returns right away — follow progress in `/workflow runs`, and the final report appears in the conversation on its own.

Workflows use an absolute cumulative `agent_budget` cap on logical child-agent calls: every `agent()` call and every item in a `parallel()` panel spends one slot, while schema-correction retries don't. The default is 128, explicit values run 1–1,024, and a panel that would cross the remaining budget is rejected before any of its children launch. Model-launched workflows set `agent_budget` on the `workflow` tool; named slash launches accept `--agent-budget N` or an `agent_budget` field in their JSON args. Named launches can also set child reasoning effort with `--effort LEVEL` or JSON `effort`, without changing the current session's `/effort`; a child script's own `effort` option takes precedence. Separately, a host-configured cap (32 by default) bounds how many children run at a time per run; larger panels queue and still act as a barrier. `budget()` reports the cap as `total`, admitted calls as `spent`, `reserved` (always zero), and `remaining`.

### `/workflow`

Launch a saved workflow, or manage a running one by its session-unique display name. Launch the same workflow twice and the display names are numbered (`review-changes`, `review-changes-2`); you never need the internal run IDs. Bare `/workflow` prints a text overview of this session's runs.

Type `/workflow` and a space to autocomplete saved workflow names (built-in, project, and user) plus the manage verbs `runs`, `pause`, `resume`, `stop`, and `save`. Picking a name fills it in and offers launch flags before you add args; it does not launch until you press Enter. `pause` / `resume` / `stop` / `save` then list this session's run handles — a bare `/workflow stop` does not pick a run.

```
/workflow review-changes --agent-budget 256 --effort high {"target":"origin/main...HEAD"}
/workflow review-changes {"target":"origin/main...HEAD","agent_budget":256,"effort":"high"}
/workflow runs
/workflow pause review-changes
/workflow resume review-changes
/workflow stop review-changes-2
/workflow save review-changes
```

`/workflow runs` opens the live **Workflow Runs** dashboard in the fullscreen TUI — active and retained runs, not a catalog of saved definitions. Each row shows the run's display name, phase, agent roster, progress, and result. Inside a run's detail view, `p` pauses, `r` resumes an ordinary pause, and `x` stops. Budget-limited runs can't bare-resume: `r` returns the shell's rejection (raise the cap with a model/tool resume that passes a higher `agent_budget`), while `x` still stops. `s` saves the run's script, but it's hidden for known built-ins and numbered duplicate handles — for those, choose a new unique `meta.name` and save the edited script explicitly. In minimal mode and non-TUI clients, `/workflow runs` prints the same text overview as bare `/workflow`.

Project workflows live in `.grok/workflows/*.rhai`; user workflows live in `~/.crok/workflows/*.rhai`. A same-process pause/resume continues the original immutable script, args, and `agent_budget` cap from committed host-call results — to iterate, edit the returned script copy and launch it as a new run.

A budget-limited run is different: it only resumes through a model/tool resume request that supplies an `agent_budget` above the admitted agent count. A bare `/workflow resume <name>` can't raise the cap, so it rejects budget-limited runs. Runs interrupted by a process restart aren't resumed at all, because external effects have no stable cross-process identity. And resume is not exactly-once: an external effect whose result wasn't committed before a same-process pause can run again.

### `/workflows`

Open the extensions modal on the **Workflows** tab — a browse-only catalog of the saved workflows Crok discovered (built-ins, project `.grok/workflows/`, and user `~/.crok/workflows/`), with each entry's source, description, and path. The same catalog is listed for the model under the skill listing in the session preamble. Launch one with `/workflow <name>` (or its own slash command), then watch it in `/workflow runs`.

---

## Other

### `/theme`

Switch the color theme. Alias: `/t`.

### `/feedback [message]`

Report an issue or send feedback. Bare `/feedback` opens the feedback form in every mode, including `--minimal`. Its **Write** tab is a report box: `Enter` sends, `Esc` closes. Its **Drafts** tab (`Ctrl+Tab` switches) holds reports saved for later — failed sends and feedback the agent drafted for you — and `Enter` loads one into Write so you can review, pick a type, and send it. `/feedback <message>` sends the message immediately, in any mode; if the send fails, the message is saved to Drafts.

```
/feedback
/feedback Something isn't working correctly
```

### `/good`, `/not-so-well`, `/dont-show-again`

Answer the one-line feedback question that appears under a finished turn:

```
How was this response?  [ /good ]  [ /not-so-well ]  [ /dont-show-again ]
```

`/good` records a thumbs up for that turn, `/not-so-well` (aliases `/bad`, `/not_so_well`) a thumbs
down, and `/dont-show-again` stops the question and writes `[features] feedback_prompt = false` to
`config.toml`. Set it back to `true` to bring the question back. The question is skipped in minimal
mode, on very short terminals, and when the turn was cancelled or failed.

The verdict goes to Grafana Agent Observability and the `crok_feedback_rating` gauge behind the
feedback evaluation.

### `/btw`

Send an aside to the agent without interrupting the current task. In fullscreen mode the answer opens in a docked panel above the prompt (`Up`/`Down`/`PageUp`/`PageDown` scroll when focused, `Esc` dismisses and saves it to scrollback as a collapsed block); in minimal mode (`--minimal`), `Esc` dismisses it, a finished answer is saved into native scrollback, and a late reply to an already-dismissed panel is dropped. The side question and its answer aren't part of the main turn.

`/btw` can also answer questions about Crok Build itself — slash commands, keyboard shortcuts, providers, configuration, remote control, device use, and how-to guides — using Crok's built-in help reference and extracted guides without needing tool calls.

`/btw` can also appear mid-message: the whole message (minus the token) becomes the side question and nothing goes to the main turn. Only `/btw` works this way; other commands must start the message. For a multi-line side question, use `Alt+Enter` (over SSH) or `Shift+Enter`, a trailing `\`, or `/ml`. Do not rely on `Cmd+Enter`: Apple Terminal inserts a newline locally via CoreGraphics; a delivered `SUPER+Enter` (Kitty) also inserts a newline rather than sending; over SSH Cmd never arrives and the chord sends.

```
/btw also check the error handling
/btw what shortcut switches focus between scrollback and prompt?
fix the retry loop first. /btw what does WBC stand for?
```

### `/help`

Open the searchable command palette (the same browser as `Ctrl+P`, or `?` from the scrollback). Filter by command name, alias, label, or description to run slash commands, open the full **Keyboard Shortcuts** cheatsheet (`Ctrl+.` / `Ctrl+X`), browse **How-to Guides** (`/docs`), or launch the **Tutorial** (`/tutorial`).

### `/mcps`

Open the MCP servers management modal.

### `/doctor`

Check the current session for terminal, clipboard, color, input, notification, and sandbox issues. Doctor shows what it found and how to resolve each issue. Run `/doctor fix` to list available automatic fixes; other findings include manual steps. `/terminal-setup`, `/terminal-check`, and `/terminal-info` remain aliases.

### `/release-notes`

View release notes for the current version. Alias: `/changelog`.

### `/announcements hide | show`

Hide or show the session announcement banner. Only shown in the menu when session announcements are active.

### `/docs`

Browse the built-in How-to Guides, open the online Build docs, or jump straight to a guide by title. Aliases: `/howto`, `/guides`.

```
/docs
/docs web
/docs Getting Started
```

- Bare `/docs` (or `/docs how-to`) opens the How-to Guides picker.
- `/docs web` opens the online docs at https://crok.chenli.dev/docs in your browser, in the interface language: these guides, translated into English, 简体中文, 日本語, Español, Français and Deutsch, with screenshots.
- `/docs <title>` opens a specific guide by case-insensitive title match.

### `/tutorial`

Open the onboarding tutorial: a short list of topics (your first prompt, attaching context, navigation, slash commands, worktrees, plan mode, customization, switching from another agent tool) — each a ~30-second read, with `→` flowing straight to the next topic. Nothing auto-shows — this command (or the command palette) is the way in.

```
/tutorial
```

Aliases: `/tour`, `/onboarding`

### `/import-claude`

Open the Claude import modal to bring over `~/.claude` settings: permissions, environment variables, MCP servers, hooks, and paths.

---

## Agents and Personas

### `/config-agents`

Open the agents modal to view and manage agent definitions, set the default, and switch the active one. Alias: `/agents`.

Not the live multi-session [Agent Dashboard](23-dashboard.md) (`/dashboard` / `Ctrl+\`).

### `/personas`

Create, edit, and delete personas. A subagent can apply a persona to shape how it behaves.

---

## Usage

### `/usage`

View session usage. Alias: `/cost`.

```
/usage
```

Inside a session this opens the usage modal with that session's context and token totals. The totals cover the session since it began: turns from before a `/resume`, or from another client such as Crok Desktop, are included.

Its cost line is what the provider reported when it reports one (xAI, OpenRouter). Every other provider, subscription plans included, is priced at the model's standard pay-as-you-go API price, and the line says `(estimated at standard API prices)`. A model with no known API price leaves the cost `not available`.

The status bar shows the same totals as they change, beside the context meter: `↑1.2M ↓45K │ 83% cached │ 61 tok/s`. `↑` is every prompt token sent this session and `↓` every token generated; `cached` is the share of the prompt served from the provider's cache; `tok/s` is the output speed of the last response. While a response streams, the output count and a speed marked `~` are estimated from the text received, and the provider's figures replace them when the response ends. A narrow terminal drops the speed first, then the cache rate. Minimal mode shows the same figures in the line under the prompt, after the context usage.

For persisted per-turn token and cost totals of any local session, use `crok usage <session-id> [turn]` from the shell. See [Session Management](17-sessions.md#the-crok-usage-subcommand).

xAI account commands (`/login`, `/logout`, `/privacy`, and `/usage manage` billing) are not available; sign in to a provider with `crok login <provider>` (`openai-codex`, `openrouter`, `anthropic`, `deepseek`, `meta`, `glm` or `glm-cn`) from the shell. See [Authentication](02-authentication.md).

---

## Configuration and UI

### `/settings`

Open the settings modal to view and change configuration interactively. Aliases: `/config`, `/preferences`, `/prefs`.

### `/timestamps`

Toggle message timestamps on or off.

### `/timeline`

Toggle the turn timeline rail along the side of the scrollback. Fullscreen only.

### `/expand`

Expand or collapse verbose tool/thinking blocks in minimal mode (minimal mode only; in fullscreen mode, focus the scrollback with `Tab` and press `→`/`←`).

### `/voice`

Toggle voice dictation into the prompt (`Ctrl+Space` or `F8`; `Esc` or `Enter` stops, and `Enter` also sends). Capture behavior (`toggle` or `hold` on Kitty-protocol terminals) follows `[ui] voice_capture_mode`. Shown when voice mode is enabled.

### `/toggle-mouse-reporting`

Toggle terminal mouse capture on or off so you can use native terminal click-drag copy/paste without leaving the session. Requires `[ui] mouse_reporting_toggle = true` in `~/.crok/config.toml`.

---

## Skills as Slash Commands

Any enabled skill with `user-invocable: true` in its SKILL.md frontmatter shows up as a slash command. (Turn a skill off via `/skills` and it stops being advertised.) So a skill at `~/.crok/skills/commit/SKILL.md` runs as:

```
/commit fix typo in README
```

Skills from plugins work the same way. When two skills share a name across scopes, qualify it:

```
/local:commit      # Project-scoped skill
/user:commit       # User-scoped skill
```

Built-in commands always win the bare name. Name a skill "compact" and `/compact` still runs the built-in — the skill stays available as `/local:compact` (or `/acme:compact` for a plugin). Both appear in the slash menu: the built-in is tagged `built-in` and the skill is tagged `skill · local` / `skill · acme`.

---

## Autocomplete

The menu supports fuzzy search: start typing after `/` to filter. Each entry shows the command name, its description, an argument hint when it takes arguments, and its source (builtin, skill scope, or plugin name). Press `Tab` or `Enter` to accept the highlighted command.
