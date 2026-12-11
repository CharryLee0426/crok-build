# Where to Go Next

You know enough to be productive. When you want more:

## Built-in help

- **`/help`** or **`Ctrl+P`** — searchable command palette with commands,
  keyboard shortcuts (`Ctrl+.`), and guides.
- **`/docs`** — full How-to Guides inside the TUI (extracted to
  `~/.crok/docs/user-guide/`). Covers providers, shortcuts, slash commands,
  remote control, browser/computer/phone use, traces, and more.
- **`/btw <question>`** — ask a quick side question about your task or
  how to use Crok TUI without interrupting a running turn.
- **Ask Crok itself** — it can read its own user guide and set itself up.
  Try: "How do I run you in CI?" or "add an MCP server for GitHub".

## Good habits

- Sessions save automatically. Resume the latest with `crok -c`, or pick
  one with `/resume` (`Ctrl+R`).
- Long session getting slow? `/compact` frees context; `/context` shows
  where it's going.
- Automate anything: `crok -p "summarize new TODOs" --output-format json`
  runs headless — great for scripts and CI.
- Stay current with `crok upgrade`; see what changed with `/release-notes`.
- Something feel off? `/feedback <text>` goes straight to the team, and bare
  `/feedback` opens a form with your saved drafts.

## Reopen this tutorial

Type **`/tutorial`** anytime.

Now go build something.
