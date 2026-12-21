#!/usr/bin/env python3
"""Offline ACP fixture for Crok Desktop tests and manual UI inspection.

Launch with CROK_DESKTOP_HARNESS pointing to this executable. It never runs tools, writes
project files, contacts a service, or reads credentials. Every response is marked
as fixture data. Prompts containing `fixture:permission`, `fixture:question`,
`fixture:plan`, or `fixture:trust` display the corresponding interaction;
`fixture:subagents` streams a simulated child agent lifecycle, and `fixture:think`
streams several seconds of reasoning (CROK_FIXTURE_THINK_SECONDS, default 8).
CROK_FIXTURE_LOAD_DELAY (seconds) slows session/load, as a large real session is, and
CROK_FIXTURE_HISTORY names a JSON file of {sessionId: [session updates]} to replay (an
entry with `params` is a recorded record, sent with its own method and metadata).
`fixture:wait` waits for Stop and `fixture:error` returns a protocol error.
`fixture:cost` bills the turn as one model response (`response_completed` with the session's totals),
and `_x.ai/session/usage` then answers with the session's tokens and cost, as the harness's ledger does.
`fixture:live-cost` bills a first model response ($0.10) while the turn is still running, holds the
turn open until CROK_FIXTURE_GATE_FILE exists (CROK_FIXTURE_GATE_FILE unset: no hold), then bills a
second response ($0.20) and finishes: the cost moves mid-turn as a real turn's does.
With `fixture:subagent-bill` the child of `fixture:subagents` spends too: the session's usage counts what
it has spent so far while it works, and its final bill once it completes (a stopped one leaves the bill
incomplete, with only a floor for the cost). The child's final answer is Markdown; `_x.ai/subagent/get`
returns it, `fixture:subagent-silent` leaves it out of the finish notification, and
`fixture:subagent-record` writes it where the harness records it, under a CROK_HOME a test has set.
`fixture:long[:N[:M]]` streams one long agentic turn for performance tests: N rounds
(default 3000) as fast as the client reads, then M rounds at a model's streaming pace (see
`stream_long_task`); `fixture:mixed[:N[:M]]` is the same with rows of a real task's varied heights
(see `mixed_round`), and `fixture:marathon[:N[:M]]` with reasoning of three lengths, three commands
running at once in every round, and replies in every Markdown format (see `marathon_round`).
`fixture:replay` plays back a recorded session (a trace export or a
session's updates.jsonl, named by CROK_FIXTURE_REPLAY) at its recorded pace, and with
CROK_FIXTURE_REPLAY_BY_TURN every prompt plays back its next turn (see `replay_session`).
The ordinary scenario streams Markdown, a plan, and a simulated tool result, and
names any image or resource-link attachments it received. `fixture:remote` then runs a
prompt "from a phone" the way the remote-control bridge does (see `remote_turn`),
CROK_FIXTURE_REMOTE_STATUS reports the bridge's link, and `remote login|logout|status`
stands in for `crok remote` (see `remote_cli`). Sessions of another computer (`relay:` ids) are
served the way the remote-control viewer serves them: `_x.ai/remote/new_session` starts one, its
load lists that computer's models, and its first prompt runs there (see `load_relay_session`).
`_x.ai/remote/sessions` returns the JSON in CROK_FIXTURE_REMOTE_COMPUTERS (else no computers), and
CROK_FIXTURE_REMOTE_REFRESH_LOG records each `_x.ai/remote/refresh`. Side questions
(`_x.ai/btw`), the command catalog, MCPs, skills, and goals are also simulated over ACP.
`trace view <session> --format html -o <file>` writes a small self-contained trace page for `/trace`
(CROK_FIXTURE_TRACE_FAIL fails it, CROK_FIXTURE_TRACE_BYTES pads a long page, CROK_FIXTURE_TRACE_DELAY
slows it and CROK_FIXTURE_TRACE_LOG appends each call's arguments).
"""

import base64
import json
import os
import queue
import random
import re
import struct
import sys
import tempfile
import threading
import time
import urllib.parse
import zlib

# CROK_FIXTURE_DOCS=1 (or a language code: en, zh-Hans, ja, es, fr, de) is for the online docs' screenshots (desktop/windows/tests/screenshots): what the fixture shows
# reads like a real project instead of "fixture", and the default reply answers the screenshots' prompt. The protocol,
# the ids the app sends back and every test (which never set it) are unchanged.
DOCS_LANG = {"": "", "1": "en"}.get(os.environ.get("CROK_FIXTURE_DOCS", ""), os.environ.get("CROK_FIXTURE_DOCS", ""))
DOCS_MODE = bool(DOCS_LANG)
# The plan's two steps and the reply, in the interface language the screenshot is taken in.
DOCS_PLAN = {
    "en": ("Find the settings page and its theme state", "Add the switch and a test"),
    "zh-Hans": ("找到设置页面及其主题状态", "添加开关和测试"),
    "ja": ("設定ページとテーマの状態を確認する", "スイッチとテストを追加する"),
    "es": ("Buscar la página de ajustes y su estado de tema", "Añadir el interruptor y una prueba"),
    "fr": ("Trouver la page des réglages et l'état du thème", "Ajouter l'interrupteur et un test"),
    "de": ("Einstellungsseite und Theme-Zustand finden", "Schalter und Test hinzufügen"),
}
DOCS_CODE = '```tsx\n<Switch checked={theme === "dark"} onChange={toggleTheme} label="Dark mode" />\n```'
DOCS_ANSWERS = {
    "en": ("## Dark mode is in\n\nI added a **Dark mode** switch to the Appearance section of the settings page.\n\n"
           "- `useTheme()` keeps the choice in `localStorage` and follows the system until you pick one\n"
           "- The switch sets `data-theme` on `<html>`, so every page picks up the dark palette\n"
           "- A new test turns it on, reloads, and checks it stays on\n\n" + DOCS_CODE + "\n\nAll 214 tests pass."),
    "zh-Hans": ("## 深色模式已加好\n\n我在设置页面的“外观”部分加了一个 **深色模式** 开关。\n\n"
                "- `useTheme()` 把选择保存在 `localStorage` 里，在你选择之前跟随系统\n"
                "- 开关会设置 `<html>` 上的 `data-theme`，所有页面都会使用深色配色\n"
                "- 新增的测试会打开它、刷新页面，并检查它保持开启\n\n" + DOCS_CODE + "\n\n214 个测试全部通过。"),
    "ja": ("## ダークモードを追加しました\n\n設定ページの「外観」セクションに **ダークモード** のスイッチを追加しました。\n\n"
           "- `useTheme()` は選択を `localStorage` に保存し、選ぶまではシステムの設定に従います\n"
           "- スイッチが `<html>` の `data-theme` を設定するので、すべてのページがダークの配色になります\n"
           "- 新しいテストでオンにして再読み込みし、オンのままか確認します\n\n" + DOCS_CODE + "\n\n214 件のテストがすべて通りました。"),
    "es": ("## El modo oscuro ya está\n\nAñadí un interruptor de **Modo oscuro** en la sección Apariencia de la página de ajustes.\n\n"
           "- `useTheme()` guarda la elección en `localStorage` y sigue al sistema hasta que elijas uno\n"
           "- El interruptor pone `data-theme` en `<html>`, así que todas las páginas usan la paleta oscura\n"
           "- Una prueba nueva lo activa, recarga y comprueba que sigue activado\n\n" + DOCS_CODE + "\n\nLas 214 pruebas pasan."),
    "fr": ("## Le mode sombre est en place\n\nJ'ai ajouté un interrupteur **Mode sombre** dans la section Apparence de la page des réglages.\n\n"
           "- `useTheme()` garde le choix dans `localStorage` et suit le système tant que vous n'en avez pas choisi\n"
           "- L'interrupteur définit `data-theme` sur `<html>`, donc toutes les pages prennent la palette sombre\n"
           "- Un nouveau test l'active, recharge la page et vérifie qu'il reste activé\n\n" + DOCS_CODE + "\n\nLes 214 tests passent."),
    "de": ("## Der Dunkelmodus ist da\n\nIch habe im Bereich „Darstellung“ der Einstellungsseite einen Schalter **Dunkelmodus** hinzugefügt.\n\n"
           "- `useTheme()` speichert die Wahl in `localStorage` und folgt dem System, bis Sie eine treffen\n"
           "- Der Schalter setzt `data-theme` auf `<html>`, sodass jede Seite die dunkle Palette übernimmt\n"
           "- Ein neuer Test schaltet ihn ein, lädt neu und prüft, dass er eingeschaltet bleibt\n\n" + DOCS_CODE + "\n\nAlle 214 Tests bestehen."),
}
DOCS_ANSWER = DOCS_ANSWERS.get(DOCS_LANG, DOCS_ANSWERS["en"])
DOCS_TEXT = [
    ("Grok Build (fixture)", "GLM-5.3"),
    ("Grok Fast (fixture)", "GLM-5.3 Flash"),
    ("Explore the desktop harness (fixture)", "Fix the flaky login test"),
    ("Preview desktop fixture", "Read src/settings/SettingsPage.tsx"),
    ("Inspect the fixture", DOCS_PLAN.get(DOCS_LANG, DOCS_PLAN["en"])[0]),
    ("Summarize the result", DOCS_PLAN.get(DOCS_LANG, DOCS_PLAN["en"])[1]),
    ("Review a change using the offline skill", "Review a change for bugs, style and missing tests"),
    ("Review with an offline plugin skill", "Review a change against the team's checklist"),
    ("Offline review skill", "Review a change"),
    ("Fixture review", "Code review"),
    ("Plugin review", "Team review"),
    ("/fixture/skills/review/SKILL.md", "~/.crok/skills/code-review/SKILL.md"),
    ("/fixture/plugins/review/SKILL.md", "~/.crok/plugins/team-tools/skills/review/SKILL.md"),
    ("fixture-tools", "team-tools"),
    ("fixture-review", "code-review"),
    ("Fixture files", "GitHub"),
    ("fixture-files", "github"),
    ("/fixture/never-executed", "github-mcp-server"),
    ("Read offline fixture data", "Search issues and pull requests"),
    ("read_fixture", "search_issues"),
    ("Inspect fixture context usage", "Show context usage"),
    ("Compact fixture context", "Compact the conversation"),
    ("Clear fixture context", "Clear the conversation"),
    ("Set or manage a fixture goal", "Set or manage a goal"),
    ("Manage fixture MCP servers", "Manage MCP servers"),
    ("Offline fixture completed. No commands were executed and no files were changed.", "Read 84 lines."),
]


def fixture_png(width, height, hue):
    """A small gradient PNG, so image fixtures show something recognizable without Pillow."""
    rows = []
    for y in range(height):
        row = bytearray([0])
        for x in range(width):
            t = x / max(1, width - 1)
            u = y / max(1, height - 1)
            row += bytes([int(40 + 180 * t) ^ hue & 0xFF, int(60 + 150 * u), int(200 - 120 * t * u) ^ (hue >> 1) & 0xFF])
        rows.append(bytes(row))

    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(b"".join(rows))) + chunk(b"IEND", b"")


class MockHarness:
    def __init__(self):
        self.output_lock = threading.Lock()
        self.state_lock = threading.RLock()
        self.authenticated = False
        self.sequence = 0
        self.reverse_sequence = 0
        self.pending = {}
        self.turns = {}
        self.sessions = {
            "fixture-history-001": {
                "sessionId": "fixture-history-001",
                "cwd": os.getcwd(),
                "title": "Explore the desktop harness (fixture)",
                "updatedAt": "2026-09-21T12:00:00Z",
            }
        }
        self.history = {
            "fixture-history-001": [
                {"sessionUpdate": "user_message_chunk", "content": {"type": "text", "text": "Show the desktop workflow."}},
                {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "This is **offline fixture history**. The real app connects to `crok agent stdio`."}},
            ]
        }
        history_file = os.environ.get("CROK_FIXTURE_HISTORY")
        if history_file:
            with open(history_file) as handle:
                self.history.update(json.load(handle))
        self.model_id = "fixture-grok-build"
        self.mode_id = "build"
        self.reasoning_id = "medium"
        self.skill_enabled = True
        self.plugin_skill_enabled = True
        self.mcp_enabled = True
        self.mcp_tool_enabled = True
        self.extra_mcps = {}
        self.deleted_mcps = set()
        self.extra_skills = []
        self.advertised_tools = ["read_fixture", "image_gen", "image_to_video"]
        self.rewind_conflicts = []
        self.goal = None
        self.subagents = {}
        # Finished children by id, as `_x.ai/subagent/get` snapshots.
        self.finished_subagents = {}
        # `fixture:subagent-bill`: what each session's running child has spent so far, and the sessions
        # whose bill a stopped child left incomplete.
        self.subagent_spend = {}
        self.incomplete_bills = set()
        self.replayed_turns = {}
        self.replayed_usage = {}
        # `fixture:cost`: what each session has been billed, in `_x.ai/session/usage`'s shape.
        self.billed = {}
        # Another computer's choices, for `relay:` sessions: its own models, apart from this Mac's.
        self.relay_model_id = "other-claude"
        self.relay_reasoning_id = "medium"
        self.relay_started = set()

    def commands(self):
        commands = [
            {"name": "context", "description": "Inspect fixture context usage"},
            {"name": "fixture-echo", "description": "Echo a harness command offline"},
            {"name": "compact", "description": "Compact fixture context"},
            {"name": "clear", "description": "Clear fixture context"},
            {"name": "goal", "description": "Set or manage a fixture goal", "input": {"hint": "<objective> [--budget <tokens>] | status | pause | resume | clear"}},
            {"name": "mcp", "description": "Manage fixture MCP servers", "input": {"hint": "restart"}},
            {"name": "fixture-fail", "description": "Return a recoverable command error"},
        ]
        if self.skill_enabled:
            commands.append({"name": "fixture-review", "description": "Review a change using the offline skill", "input": {"hint": "change to review"}, "_meta": {"scope": "local", "path": "/fixture/skills/review/SKILL.md"}})
        if self.plugin_skill_enabled:
            commands.append({"name": "fixture-tools:review", "description": "Review with an offline plugin skill", "input": {"hint": "change to review"}, "_meta": {"scope": "plugin", "pluginName": "fixture-tools", "path": "/fixture/plugins/review/SKILL.md"}})
        commands.extend({"name": skill["name"], "description": skill["description"], "_meta": {"scope": skill["scope"], "path": skill["path"]}} for skill in self.extra_skills)
        return commands

    def skills(self):
        return [
            {"name": "fixture-review", "display_name": "Fixture review", "description": "Review a change using the offline skill", "short_description": "Offline review skill", "argument_hint": "change to review", "path": "/fixture/skills/review/SKILL.md", "scope": "local", "enabled": self.skill_enabled, "user_invocable": True, "disable_model_invocation": False, "has_user_specified_description": True},
            {"name": "review", "display_name": "Plugin review", "description": "Review with an offline plugin skill", "path": "/fixture/plugins/review/SKILL.md", "scope": "plugin", "plugin_name": "fixture-tools", "enabled": self.plugin_skill_enabled, "user_invocable": True, "disable_model_invocation": False, "has_user_specified_description": True},
        ] + self.extra_skills

    def mcp_servers(self, session_id):
        entry = {"name": "fixture-files", "displayName": "Fixture files", "source": "local", "type": "stdio", "command": "/fixture/never-executed", "args": []}
        if session_id:
            entry["session"] = {"enabled": self.mcp_enabled, "status": "ready", "tools": [{"name": "read_fixture", "description": "Read offline fixture data", "enabled": self.mcp_tool_enabled}]}
        return [server for name, server in {"fixture-files": entry, **self.extra_mcps}.items() if name not in self.deleted_mcps]

    def extended_update(self, session_id, update):
        with self.state_lock:
            self.history.setdefault(session_id, []).append(update)
        self.emit({"method": "_x.ai/session/update", "params": {"sessionId": session_id, "update": update}})

    def goal_update(self, session_id):
        self.extended_update(session_id, {"sessionUpdate": "goal_updated", **self.goal})

    def slash_prompt(self, session_id, prompt):
        """The real harness resolves advertised slash commands inside session/prompt."""
        name, _, arguments = prompt[1:].partition(" ")
        if name not in [command["name"] for command in self.commands()]:
            raise ValueError("Unknown fixture command: /" + name)
        if name == "fixture-fail":
            raise ValueError("Offline fixture: command execution failed.")
        if name == "goal":
            action = arguments.strip()
            if action not in ("", "status", "pause", "resume", "clear"):
                budget = re.search(r"\s+--budget\s+([1-9][0-9]*)$", action)
                self.goal = {"goal_id": "fixture-goal", "objective": action[:budget.start()] if budget else action,
                             "status": "active", "phase": "executing", "tokens_used": 256, "elapsed_ms": 120,
                             "total_deliverables": 1, "completed_deliverables": 0, "total_worker_rounds": 1,
                             "total_verify_rounds": 0, "token_baseline": 0, "finished_subagent_tokens": 0}
                if budget:
                    self.goal["token_budget"] = int(budget.group(1))
            elif self.goal and action in ("pause", "resume", "clear"):
                self.goal["status"] = {"pause": "user_paused", "resume": "active", "clear": "cleared"}[action]
            if self.goal:
                self.goal_update(session_id)
        self.update(session_id, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "Offline fixture command: " + prompt}})

    # What the fixture child answers with as it completes: Markdown, as a model writes a report.
    SUBAGENT_ANSWER = (
        "## Fixture findings\n\n"
        "Offline fixture inspection completed.\n\n"
        "- **Two** fixtures were read\n"
        "- `read_fixture` ran without errors\n\n"
        "| Fixture | Verdict |\n| --- | --- |\n| alpha | passed |\n| beta | skipped |\n\n"
        "```swift\nlet verdict = \"ready\"\n```\n"
    )

    # `fixture:subagent-bill`: what the child has spent while it works ($0.25), and its final bill ($0.40).
    SUBAGENT_RUNNING_BILL = {"inputTokens": 2_000, "cachedReadTokens": 0, "outputTokens": 500, "reasoningTokens": 0,
                             "modelCalls": 2, "apiDurationMs": 2_000, "costUsdTicks": 2_500_000_000}
    SUBAGENT_FINAL_BILL = {"inputTokens": 3_000, "cachedReadTokens": 0, "outputTokens": 800, "reasoningTokens": 0,
                           "modelCalls": 3, "apiDurationMs": 3_200, "costUsdTicks": 4_000_000_000}

    def spawn_fixture_subagent(self, session_id, bills=False):
        child = "fixture-child-1"
        with self.state_lock:
            self.finished_subagents.pop(child, None)
            if bills:
                # Its spend so far is the session's from its first report on.
                self.subagent_spend[session_id] = dict(self.SUBAGENT_RUNNING_BILL)
        self.subagents[child] = {"subagentId": child, "parentSessionId": session_id, "childSessionId": child,
                                "subagentType": "explore", "description": "Inspect offline fixtures",
                                "startedAtEpochMs": 1790000000000, "durationMs": 120, "turnCount": 1,
                                "toolCallCount": 2, "tokensUsed": 480, "contextWindowTokens": 128000,
                                "contextUsagePct": 1, "toolsUsed": ["read_fixture"], "errorCount": 0}
        self.extended_update(session_id, {"sessionUpdate": "subagent_spawned", "subagent_id": child,
            "parent_session_id": session_id, "child_session_id": child, "subagent_type": "explore",
            "description": "Inspect offline fixtures", "agentAddress": "fixture-child-address"})
        self.extended_update(session_id, {"sessionUpdate": "subagent_progress", "subagent_id": child,
            "parent_session_id": session_id, "child_session_id": child, "duration_ms": 120,
            "turn_count": 1, "tool_call_count": 2, "tokens_used": 480, "context_window_tokens": 128000,
            "context_usage_pct": 1, "tools_used": ["read_fixture"], "error_count": 0})

    def finish_fixture_subagent(self, session_id, status="completed", silent=False, record=False):
        """Ends the fixture child. A completed one answers with `SUBAGENT_ANSWER`: in its finish
        notification unless `silent`, in `_x.ai/subagent/get`, and with `record` on disk as well."""
        child = "fixture-child-1"
        row = self.subagents.pop(child, None)
        if row is None:
            return
        completed = status == "completed"
        with self.state_lock:
            # What it spent becomes the session's: its final bill, or, stopped before it could send one,
            # what it had reported, which leaves the session's bill incomplete.
            spent = self.subagent_spend.pop(session_id, None)
            if spent is not None:
                usage = self.billed.setdefault(session_id, dict.fromkeys(self.TURN_BILL, 0))
                for key, value in (self.SUBAGENT_FINAL_BILL if completed else spent).items():
                    usage[key] += value
                if not completed:
                    self.incomplete_bills.add(session_id)
            snapshot = {key: row[key] for key in ("subagentId", "parentSessionId", "childSessionId", "subagentType",
                                                  "description", "startedAtEpochMs")}
            snapshot.update({"durationMs": 240, "status": status})
            if completed:
                snapshot.update({"output": self.SUBAGENT_ANSWER, "toolCalls": 2, "turns": 1})
            self.finished_subagents[child] = snapshot
        update = {"sessionUpdate": "subagent_finished", "subagent_id": child, "child_session_id": child,
                  "status": status, "tool_calls": 2, "turns": 1, "duration_ms": 240, "tokens_used": 480}
        if completed:
            # The harness records the answer before it says the child has finished.
            if record:
                self.record_fixture_answer(session_id, child)
            if not silent:
                update["output"] = self.SUBAGENT_ANSWER
        self.extended_update(session_id, update)

    def record_fixture_answer(self, session_id, child):
        """Writes the child's answer where the harness keeps it: `subagents/<id>/output.json` in the
        parent session's directory. Only under a CROK_HOME a test has set, never the user's own."""
        home = os.environ.get("CROK_HOME")
        cwd = self.sessions.get(session_id, {}).get("cwd")
        if not home or not cwd:
            return
        folder = os.path.join(home, "sessions", urllib.parse.quote(cwd, safe=""), session_id, "subagents", child)
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "output.json"), "w", encoding="utf-8") as output:
            json.dump({"schema_version": 1, "output": self.SUBAGENT_ANSWER}, output)

    def record_session(self, session_id):
        """Writes the session's folder where the harness keeps it. Only under a CROK_HOME a test has
        set, never the user's own; `/trace` resolves the folder like the harness's readers do."""
        home = os.environ.get("CROK_HOME")
        cwd = self.sessions.get(session_id, {}).get("cwd")
        if not home or not cwd:
            return
        folder = os.path.join(home, "sessions", urllib.parse.quote(cwd, safe=""), session_id)
        os.makedirs(folder, exist_ok=True)
        summary = os.path.join(folder, "summary.json")
        if not os.path.exists(summary):
            with open(summary, "w", encoding="utf-8") as handle:
                json.dump({"sessionId": session_id, "cwd": cwd, "title": "Desktop task (fixture)", "updatedAt": "2026-09-21T12:00:00Z"}, handle)

    @staticmethod
    def mixed_round(index):
        """A round of `fixture:mixed`: like `long_round`, but its rows vary in height as a real
        task's do. Most are a line or two; every few rounds a long plan of reasoning, a reply with a
        table and code, or a tool with a large output comes through."""
        thought, title, output, reply = MockHarness.long_round(index)
        if index % 4 == 0:
            thought = "\n\n".join("**Step {0}.** {1}".format(step + 1, thought) for step in range(12))
        else:
            thought = thought.split(";")[0] + "."
        if index % 7 == 3:
            rows = "\n".join("| module_{0} | {1} | {2} ms | ok |".format(row, (index + row) % 13, (index * row) % 400) for row in range(30))
            code = "\n".join("    let value_{0} = compute({0}, {1});".format(line, index) for line in range(40))
            reply = ("## Round {0} report\n\n{1}\n\n| Module | Warnings | Time | Result |\n|---|---|---|---|\n{2}\n\n"
                     "```rust\nfn round_{0}() {{\n{3}\n}}\n```\n\n{1}").format(index + 1, reply.split("\n")[0], rows, code)
        elif index % 3 == 1:
            reply = reply.split("\n")[0]
        if index % 5 == 2:
            output = "\n".join(output for _ in range(30))
        return thought, title, output, reply

    EVERY_FORMAT = r"""# Heading one
## Heading two
### Heading three
#### Heading four

A paragraph with **bold**, *italic*, ***both***, ~~strikethrough~~, `inline code`, a [link](https://example.com/docs "Docs"), a bare URL https://example.org/path_(x), a footnote[^1], and inline math $E = mc^2$ and $\frac{a_1}{b}$. Prices are $5 and $10, not math.
A second line after a single newline.

- First bullet
- Second bullet with `code`
  - Nested bullet
    - Third level
- [x] A finished task
- [ ] An open task

1. **Install** the dependencies
2. **Configure** the project:
   ```bash
   export PATH="$HOME/bin:$PATH"
   make build -j8
   ```
3. Verify:
   $$
   \sum_{i=1}^{n} i = \frac{n(n+1)}{2}
   $$

| Option | Type | Default | Notes |
|:-------|:----:|--------:|-------|
| `timeout` | `Int` | 30 | seconds, see $t_{max}$ |
| `retries` | `Int` | 3 | uses **exponential** backoff |
| `mode` | `String` | "fast" | one of `fast`, `safe` |

> A block quote with **bold** text
> on two lines.

> [!NOTE]
> A note callout with a list:
> - item one
> - item two

> [!WARNING]
> A warning callout.

```swift
struct Row: Identifiable {
    let id = UUID()
    var height: CGFloat = 44  // estimated until measured
    func top(after previous: Row) -> CGFloat { previous.height + 23 }
}
```

```
plain code without a language
```

---

$$
\int_{0}^{\infty} e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
$$

<details><summary>Inline HTML</summary>stays visible</details>

Final paragraph.

[^1]: The footnote's text.
"""

    @staticmethod
    def marathon_round(index, piece, partial=True):
        """A round of `fixture:marathon`, as the session updates it sends: reasoning that is a
        line, a paragraph, or pages long in turn; three commands that start together, print
        while the others do, and finish out of order, with a few lines, a screen, or hundreds of
        lines of output; and a reply that every fifth round holds every Markdown format a reply
        can. Text streams in chunks of `piece` characters; without `partial` each command reports
        its output once, when it finishes."""
        thought, _, _, reply = MockHarness.long_round(index)
        if index % 3 == 1:
            thought = " ".join("Step {0} of round {1}: {2}".format(step + 1, index + 1, thought) for step in range(4))
        elif index % 3 == 2:
            thought = "\n\n".join("**Step {0}.** {1}\n\n- compare `module_{2}.rs` with the last run\n- note what changed in round {3}".format(
                step + 1, thought, (index + step) % 11, index + 1) for step in range(18))
        if index % 5 == 2:
            reply = "Round {0} in full.\n\n".format(index + 1) + MockHarness.EVERY_FORMAT
        updates = [{"sessionUpdate": "agent_thought_chunk", "content": {"type": "text", "text": thought[offset:offset + piece]}}
                   for offset in range(0, len(thought), piece)]
        lengths = [(3, 40, 600)[(index + command) % 3] for command in range(3)]
        tools = ["marathon-tool-{}-{}".format(index, command) for command in range(3)]
        def output(command, lines):
            return "\n".join("test crate_{0}::case_{1:03} ... ok ({2} ms)".format((index + command) % 37, line, (index * 7 + line) % 90)
                             for line in range(lines))
        for command, tool in enumerate(tools):
            updates.append({"sessionUpdate": "tool_call", "toolCallId": tool, "kind": "execute", "status": "in_progress",
                            "title": "Run `cargo test -p crate_{}`".format((index + command) % 37), "rawInput": {"round": index}})
        # They print by turns: each update carries what its command has printed so far.
        for part in (1, 2, 3) if partial else ():
            for command, tool in enumerate(tools):
                updates.append({"sessionUpdate": "tool_call_update", "toolCallId": tool, "status": "in_progress",
                                "content": [{"type": "content", "content": {"type": "text", "text": output(command, max(1, lengths[command] * part // 3))}}]})
        for command in (1, 2, 0):
            updates.append({"sessionUpdate": "tool_call_update", "toolCallId": tools[command], "status": "failed" if (index + command) % 17 == 0 else "completed",
                            "content": [{"type": "content", "content": {"type": "text", "text": output(command, lengths[command])}}]})
        updates += [{"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": reply[offset:offset + piece]}}
                    for offset in range(0, len(reply), piece)]
        return updates

    @staticmethod
    def long_round(index):
        """One agent round of a long task: reasoning, a tool call with output, and a reply."""
        crate = "crate_{}".format(index % 37)
        thought = ("Round {0}: the last run of `{1}` left {2} warnings. Checking whether the change in "
                   "`src/lib.rs` explains them before touching the tests; if not, the fixture's "
                   "constraints point at module {3}, so I will read that next.").format(index + 1, crate, index % 5, index % 11)
        output = "\n".join("test {0}::case_{1:03} ... ok ({2} ms)".format(crate, line, (index * 7 + line) % 90)
                           for line in range(40))
        output += "\n\ntest result: ok. 40 passed; 0 failed; finished in 0.{0:02}s".format(index % 100)
        reply = ("Round {0} passed: **40 tests** in `{1}`. Next I will look at `module_{2}.rs`:\n\n"
                 "- keep the fixture offline\n- compare the warning count\n\n"
                 "```rust\nfn round_{0}() -> usize {{ {0} }}\n```").format(index + 1, crate, index % 11)
        return thought, "Run `cargo test -p {}`".format(crate), output, reply

    def stream_long_task(self, session_id, rounds, paced_rounds, stop, mixed=False, marathon=False):
        """`fixture:long[:N[:M]]`: a long agentic turn. N rounds (3000 by default) stream as fast
        as the client reads them, or each followed by CROK_FIXTURE_ROUND_SECONDS; then M more
        rounds stream at a model's pace, one chunk every CROK_FIXTURE_CHUNK_SECONDS (0.02). Each
        round is three messages: reasoning, a tool call, a reply. With CROK_FIXTURE_DONE_FILE
        set, `<file>.fill` records when the N rounds were sent and `<file>` when all were."""
        done = os.environ.get("CROK_FIXTURE_DONE_FILE")
        def mark(path):
            if done:
                with open(path, "w") as handle:
                    handle.write("{:.3f}\n".format(time.time()))
        pause = float(os.environ.get("CROK_FIXTURE_ROUND_SECONDS", "0"))
        chunk_pause = float(os.environ.get("CROK_FIXTURE_CHUNK_SECONDS", "0.02"))
        for index in range(rounds + paced_rounds):
            if index == rounds and done:
                mark(done + ".fill")
            paced = index >= rounds
            def send(update):
                if paced and stop.wait(chunk_pause):
                    return False
                self.update(session_id, update)
                return not stop.is_set()
            if marathon:
                # The rounds sent at once come in large pieces, so thousands of them arrive in seconds.
                updates = self.marathon_round(index, 24 if paced else 4000, partial=paced)
            else:
                thought, title, output, reply = self.mixed_round(index) if mixed else self.long_round(index)
                tool_id = "long-tool-{}".format(index)
                updates = [{"sessionUpdate": "agent_thought_chunk", "content": {"type": "text", "text": thought[offset:offset + 24]}}
                           for offset in range(0, len(thought), 24)]
                updates.append({"sessionUpdate": "tool_call", "toolCallId": tool_id, "title": title, "kind": "execute", "status": "in_progress", "rawInput": {"round": index}})
                updates.append({"sessionUpdate": "tool_call_update", "toolCallId": tool_id, "status": "completed",
                                "content": [{"type": "content", "content": {"type": "text", "text": output}}]})
                updates += [{"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": reply[offset:offset + 24]}}
                            for offset in range(0, len(reply), 24)]
            for update in updates:
                if not send(update):
                    return False
            if not paced and pause and stop.wait(pause):
                return False
        if paced_rounds == 0 and done:
            mark(done + ".fill")
        mark(done)
        return True

    @staticmethod
    def recorded_updates(path):
        """The session updates a recording holds, in order: a session folder's `updates.jsonl`, a
        JSON list of its records, or a trace export (`/trace` HTML), whose updates.jsonl events
        carry the records as `raw`."""
        with open(path) as handle:
            text = handle.read()
        if path.endswith(".html"):
            found = re.search(r'<script type="application/json" id="trace-data">(.*?)</script>', text, re.S)
            events = json.loads(found.group(1))["events"] if found else []
            records = [event["raw"] for event in sorted(events, key=lambda event: event["index"]) if event.get("source") == "updates.jsonl"]
        elif text.lstrip().startswith("["):
            records = json.loads(text)
        else:
            records = [json.loads(line) for line in text.splitlines() if line.strip()]
        return [record for record in records if isinstance(record.get("params", {}).get("update"), dict)]

    @staticmethod
    def recorded_turn(records, turn):
        """The updates of one recorded turn, from the record after its prompt to its `turn_completed`.
        A turn past the recording's last repeats the last."""
        turns = [[]]
        for record in records:
            kind = record["params"]["update"].get("sessionUpdate")
            if kind == "user_message_chunk":
                # What the harness sent between turns (a reload's snapshots) is not part of either.
                turns[-1] = []
                continue
            turns[-1].append(record)
            if kind == "turn_completed":
                turns.append([])
        turns = [records for records in turns if any(record["params"]["update"].get("sessionUpdate") == "turn_completed" for record in records)]
        return turns[min(turn, len(turns) - 1)] if turns else []

    def complete_response(self, session_id, usage):
        """The harness reports each model response's token counts as it ends (`response_completed`),
        which a recording does not keep. A replayed turn reports its recorded usage as one response,
        with the session's totals since this process started."""
        call = {
            "input_tokens": max(0, usage.get("inputTokens", 0) - usage.get("cachedReadTokens", 0)),
            "output_tokens": usage.get("outputTokens", 0),
            "cache_read_input_tokens": usage.get("cachedReadTokens", 0),
            "cache_creation_input_tokens": usage.get("cacheCreationTokens", 0),
        }
        with self.state_lock:
            totals = self.replayed_usage.setdefault(session_id, dict.fromkeys(call, 0))
            for key, value in call.items():
                totals[key] += value
            totals = dict(totals)
        update = {"sessionUpdate": "response_completed", "stop_reason": "end_turn", "usage": call, "session_usage": totals}
        seconds = usage.get("apiDurationMs", 0) / 1000
        if seconds and call["output_tokens"]:
            update["tokens_per_sec"] = round(call["output_tokens"] / seconds, 1)
        self.emit({"method": "_x.ai/session/update", "params": {"sessionId": session_id, "update": update}})

    # One `fixture:cost` turn: $0.01234 (10^10 ticks to the dollar) for 1,200 prompt tokens, 800 of them cached.
    TURN_BILL = {"inputTokens": 1_200, "cachedReadTokens": 800, "outputTokens": 300, "reasoningTokens": 20,
                 "modelCalls": 1, "apiDurationMs": 1_500, "costUsdTicks": 123_400_000}
    # `fixture:live-cost`: a first response mid-turn ($0.10), then a second when the turn completes ($0.20).
    LIVE_FIRST_BILL = {"inputTokens": 1_000, "cachedReadTokens": 0, "outputTokens": 200, "reasoningTokens": 0,
                       "modelCalls": 1, "apiDurationMs": 500, "costUsdTicks": 1_000_000_000}
    LIVE_SECOND_BILL = {"inputTokens": 1_500, "cachedReadTokens": 0, "outputTokens": 300, "reasoningTokens": 0,
                        "modelCalls": 1, "apiDurationMs": 700, "costUsdTicks": 2_000_000_000}

    def bill_response(self, session_id, bill):
        """Counts `bill` as one model response, reported as the harness reports it: the call's usage
        and the session's totals since it began, with a running subagent's spend so far included."""
        with self.state_lock:
            usage = self.billed.setdefault(session_id, dict.fromkeys(self.TURN_BILL, 0))
            for key, value in bill.items():
                usage[key] += value
            usage = dict(usage)
            running = dict(self.subagent_spend.get(session_id, {}))
        for key, value in running.items():
            usage[key] = usage.get(key, 0) + value
        call = {"input_tokens": max(0, bill["inputTokens"] - bill["cachedReadTokens"]),
                "output_tokens": bill["outputTokens"],
                "cache_read_input_tokens": bill["cachedReadTokens"],
                "cache_creation_input_tokens": bill.get("cacheCreationTokens", 0)}
        totals = {"input_tokens": max(0, usage["inputTokens"] - usage["cachedReadTokens"] - usage.get("cacheCreationTokens", 0)),
                  "output_tokens": usage["outputTokens"],
                  "cache_read_input_tokens": usage["cachedReadTokens"],
                  "cache_creation_input_tokens": usage.get("cacheCreationTokens", 0)}
        self.emit({"method": "_x.ai/session/update", "params": {"sessionId": session_id, "update": {
            "sessionUpdate": "response_completed", "stop_reason": "end_turn", "usage": call, "session_usage": totals,
            "tokens_per_sec": 200.0}}})

    def bill_turn(self, session_id):
        """`fixture:cost`: counts the turn as one model response, reported as the harness reports it."""
        self.bill_response(session_id, self.TURN_BILL)

    def wait_for_fixture_gate(self, stop):
        """`fixture:live-cost`: holds the running turn until CROK_FIXTURE_GATE_FILE exists (or Stop)."""
        gate = os.environ.get("CROK_FIXTURE_GATE_FILE")
        if not gate:
            return
        deadline = time.time() + 60
        while not stop.is_set() and not os.path.exists(gate) and time.time() < deadline:
            stop.wait(0.05)

    def session_usage(self, request_id, params):
        """`_x.ai/session/usage` for a session of this computer: its totals since it began, with what
        its subagents have spent: the finished ones in full, a running one so far."""
        session_id = params.get("sessionId", "")
        with self.state_lock:
            usage = dict(self.billed.get(session_id, {}))
            running = dict(self.subagent_spend.get(session_id, {}))
            incomplete = session_id in self.incomplete_bills
        for key, value in running.items():
            usage[key] = usage.get(key, 0) + value
        if not usage:
            self.result(request_id, {"usage": {"inputTokens": 0, "outputTokens": 0, "totalTokens": 0, "modelCalls": 0}})
            return
        usage["totalTokens"] = usage["inputTokens"] + usage["outputTokens"]
        response = {"usage": usage}
        if incomplete:
            # As the harness does: a bill that may under-count names no cost, only what is known of it.
            usage["usageIsIncomplete"] = True
            response["costUsdTicksAtLeast"] = usage.pop("costUsdTicks")
        self.result(request_id, response)

    def replay_session(self, session_id, stop, turn=None):
        """`fixture:replay`: plays a recorded session back as one turn. CROK_FIXTURE_REPLAY names
        the recording (see `recorded_updates`). Updates keep their recorded spacing divided by
        CROK_FIXTURE_REPLAY_SPEED (1 by default; 0 sends them as fast as the client reads), with
        gaps cut to CROK_FIXTURE_REPLAY_MAX_GAP seconds (30). A recording keeps each reply and
        reasoning block as one chunk, so they stream in pieces of CROK_FIXTURE_REPLAY_PIECE
        characters (24; 1 shows every partial text a stream can stop at), one every
        CROK_FIXTURE_CHUNK_SECONDS (0.02), as a model's output does; or, with
        CROK_FIXTURE_REPLAY_BURST=N:S, in tokens of one to six characters, N at once and then S
        seconds, cut at different places on every run. The first
        CROK_FIXTURE_REPLAY_FAST_TURNS turns (0) are sent at once, so the recorded pace starts on
        a transcript that is already long. Prompts after the first are left out: the client shows
        the prompts it sends. With CROK_FIXTURE_DONE_FILE set, `<file>` records when the replay ended.

        With CROK_FIXTURE_REPLAY_BY_TURN set, every prompt, whatever it says, plays back one recorded
        turn instead (`turn`: the session's first prompt the first, its second the next), so the
        session is rebuilt prompt by prompt as it was sent; CROK_FIXTURE_REPLAY_FAST_TURNS then
        counts those turns."""
        records = self.recorded_updates(os.environ["CROK_FIXTURE_REPLAY"])
        if turn is not None:
            records = self.recorded_turn(records, turn)
        speed = float(os.environ.get("CROK_FIXTURE_REPLAY_SPEED", "1"))
        max_gap = float(os.environ.get("CROK_FIXTURE_REPLAY_MAX_GAP", "30"))
        fast_turns = int(os.environ.get("CROK_FIXTURE_REPLAY_FAST_TURNS", "0"))
        size = max(1, int(os.environ.get("CROK_FIXTURE_REPLAY_PIECE", "24")))
        burst = os.environ.get("CROK_FIXTURE_REPLAY_BURST")
        if burst:
            count, _, gap = burst.partition(":")
            burst = (max(1, int(count)), float(gap or "0.2"))
        def recorded_at(record):
            meta = record["params"].get("_meta") or {}
            return (meta.get("agentTimestampMs") or record.get("timestamp", 0) * 1000) / 1000
        started = time.time()
        schedule = 0.0
        previous = recorded_at(records[0]) if records else 0
        turns = 0
        for record in records:
            update = dict(record["params"]["update"])
            kind = update.get("sessionUpdate")
            if kind == "turn_completed":
                turns += 1
                self.complete_response(session_id, update.get("usage") or {})
            if kind == "user_message_chunk":
                continue
            at = recorded_at(record)
            fast = (turn if turn is not None else turns) < fast_turns
            if fast or not at:
                previous = at or previous
                started = time.time() - schedule / speed if speed > 0 else started
            else:
                schedule += min(max(0.0, at - previous), max_gap)
                previous = at
            if speed > 0 and not fast and stop.wait(max(0.0, started + schedule / speed - time.time())):
                return False
            chunk_pause = float(os.environ.get("CROK_FIXTURE_CHUNK_SECONDS", "0.02")) if speed > 0 and not fast else 0
            method = "_x.ai/session/update" if record.get("method", "").startswith("_") else "session/update"
            text = (update.get("content") or {}).get("text") if kind in ("agent_message_chunk", "agent_thought_chunk") else None
            pieces = [text[offset:offset + size] for offset in range(0, len(text), size)] if text and not fast else [None]
            pauses = [chunk_pause] * len(pieces)
            if burst and text and not fast and speed > 0:
                # Tokens of a few characters, several at once and then a gap, as a provider's stream arrives.
                pieces, offset = [], 0
                while offset < len(text):
                    length = random.randint(1, 6)
                    pieces.append(text[offset:offset + length])
                    offset += length
                pauses = [burst[1] if (index + 1) % burst[0] == 0 else 0 for index in range(len(pieces))]
            for piece, pause in zip(pieces, pauses):
                if piece is not None:
                    update = dict(update, content={"type": "text", "text": piece})
                with self.state_lock:
                    self.history.setdefault(session_id, []).append(update)
                params = {"sessionId": session_id, "update": update}
                if record["params"].get("_meta"):
                    params["_meta"] = record["params"]["_meta"]
                self.emit({"method": method, "params": params})
                if stop.wait(pause) if pause else stop.is_set():
                    return False
        done = os.environ.get("CROK_FIXTURE_DONE_FILE")
        if done:
            with open(done, "w") as handle:
                handle.write("{:.3f}\n".format(time.time()))
        return True

    def emit(self, message):
        with self.output_lock:
            try:
                line = json.dumps({"jsonrpc": "2.0", **message}, ensure_ascii=False)
                if DOCS_MODE:
                    for before, after in DOCS_TEXT:
                        line = line.replace(before, after)
                sys.stdout.write(line + "\n")
                sys.stdout.flush()
            except BrokenPipeError:
                os._exit(0)

    def result(self, request_id, value):
        self.emit({"id": request_id, "result": value})

    def error(self, request_id, code, message):
        self.emit({"id": request_id, "error": {"code": code, "message": message}})

    def update(self, session_id, update, remember=True):
        if remember:
            with self.state_lock:
                self.history.setdefault(session_id, []).append(update)
        self.emit({"method": "session/update", "params": {"sessionId": session_id, "update": update}})

    def models(self):
        return {
            "currentModelId": self.model_id,
            "availableModels": [
                {"modelId": "fixture-grok-build", "name": "Grok Build (fixture)", "_meta": {"supportsReasoningEffort": True, "reasoningEffort": self.reasoning_id, "reasoningEfforts": ["low", "medium", "high"]}},
                {"modelId": "fixture-grok-fast", "name": "Grok Fast (fixture)", "_meta": {"supportsReasoningEffort": True, "reasoningEffort": self.reasoning_id, "reasoningEfforts": ["low", "medium", "high"]}},
            ],
        }

    def config_options(self):
        return [
            {"id": "model", "type": "select", "currentValue": self.model_id, "options": [
                {"value": model["modelId"], "name": model["name"]} for model in self.models()["availableModels"]]},
            {"id": "reasoning_effort", "type": "select", "currentValue": self.reasoning_id, "options": [
                {"value": value, "name": value.title()} for value in ["low", "medium", "high"]]},
        ]

    def session_state(self):
        return {
            "models": self.models(),
            "configOptions": self.config_options(),
            "modes": {"currentModeId": self.mode_id, "availableModes": [
                {"id": "build", "name": "Build"}, {"id": "plan", "name": "Plan"},
            ]},
        }

    RELAY_MODELS = [
        {"modelId": "other-claude", "name": "Claude Opus (Office PC)", "efforts": ["low", "medium", "high", "max"]},
        {"modelId": "other-gpt", "name": "GPT-5 (Office PC)", "efforts": ["low", "high"]},
        {"modelId": "other-plain", "name": "Plain (Office PC)", "efforts": []},
    ]

    def relay_models(self):
        """What the viewer's load returns as `models` for another computer's session."""
        def entry(model):
            meta = {"supportsReasoningEffort": bool(model["efforts"])}
            if model["efforts"]:
                meta.update({"reasoningEfforts": model["efforts"], "reasoningEffort": self.relay_reasoning_id if model["modelId"] == self.relay_model_id else "medium"})
            return {"modelId": model["modelId"], "name": model["name"], "_meta": meta}
        return {"currentModelId": self.relay_model_id, "availableModels": [entry(model) for model in self.RELAY_MODELS]}

    def relay_config_options(self):
        current = next(model for model in self.RELAY_MODELS if model["modelId"] == self.relay_model_id)
        options = [{"id": "model", "type": "select", "currentValue": self.relay_model_id, "options": [
            {"value": model["modelId"], "name": model["name"]} for model in self.RELAY_MODELS]}]
        if current["efforts"]:
            options.append({"id": "reasoning_effort", "type": "select", "currentValue": self.relay_reasoning_id, "options": [
                {"value": value, "name": value.title()} for value in current["efforts"]]})
        return options

    def remote_new_session(self, request_id, params):
        """`_x.ai/remote/new_session`: the relay adds the session at once; its id carries the prompt here, so the
        harness that later loads it (another process) knows what that computer is running."""
        text = (params.get("text") or "").strip()
        if params.get("deviceId") == "fixture-offline":
            self.error(request_id, -32603, "Fixture PC is offline: start crok or Crok Desktop there.")
            return
        if not os.path.isabs(params.get("path", "")):
            self.error(request_id, -32603, "Choose a folder on the computer (a full path).")
            return
        def encode(value):
            return base64.urlsafe_b64encode(value.encode()).decode().rstrip("=")
        session_id = "relay:fixture-new-" + encode(text)
        # The model and thinking level picked for it ride along too: that computer opens the session with them.
        if params.get("model"):
            if not any(m["modelId"] == params["model"] for m in self.RELAY_MODELS):
                self.error(request_id, -32603, "That model is not one of the computer's.")
                return
            session_id += "~" + encode(params["model"]) + "~" + encode(params.get("effort") or "")
        self.result(request_id, {"sessionId": session_id})

    @staticmethod
    def decode_part(part):
        return base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)).decode()

    @classmethod
    def relay_start_choice(cls, session_id):
        """The model and thinking level a new session was started with, if any (see `remote_new_session`)."""
        parts = session_id.split("~")
        if not session_id.startswith("relay:fixture-new-") or len(parts) != 3:
            return None
        return cls.decode_part(parts[1]), cls.decode_part(parts[2])

    def remote_models(self, request_id, params):
        """`_x.ai/remote/models`: what another computer can run before a session there exists."""
        if params.get("deviceId") == "fixture-offline":
            self.result(request_id, {"deviceId": params["deviceId"], "models": None, "availableModels": []})
            return
        listed = self.relay_models()["availableModels"]
        for entry in listed:
            entry["_meta"].pop("reasoningEffort", None)
        self.result(request_id, {"deviceId": params.get("deviceId"), "models": [], "availableModels": listed})

    @staticmethod
    def relay_first_prompt(session_id):
        encoded = session_id[len("relay:fixture-new-"):].split("~")[0] if session_id.startswith("relay:fixture-new-") else ""
        if not encoded:
            return None
        return base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)).decode()

    def load_relay_session(self, request_id, params):
        """`session/load` of another computer's session. A new session's first prompt runs there: it is announced
        with `_x.ai/remote/prompt` (`fromKind` computer, no user-message echo), streams, and ends with
        `_x.ai/session/prompt_complete`. With `fixture:quick` that computer started it before the load, so the
        prompt and the reply come with the history and nothing announces the turn."""
        session_id = params["sessionId"]
        self.sessions.setdefault(session_id, {"sessionId": session_id, "cwd": params.get("cwd", ""), "title": "Remote task (fixture)", "updatedAt": "2026-10-16T12:00:00Z"})
        choice = self.relay_start_choice(session_id)
        if choice and session_id not in self.relay_started:
            model = next(m for m in self.RELAY_MODELS if m["modelId"] == choice[0])
            self.relay_model_id = model["modelId"]
            self.relay_reasoning_id = choice[1] or (model["efforts"][0] if model["efforts"] else "")
        first = self.relay_first_prompt(session_id)
        answer = "Started on the other computer: this reply is **fixture** data."
        if first and "fixture:quick" in first and session_id not in self.relay_started:
            self.relay_started.add(session_id)
            with self.state_lock:
                self.history.setdefault(session_id, []).extend([
                    {"sessionUpdate": "user_message_chunk", "content": {"type": "text", "text": first}},
                    {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": answer}},
                ])
        for update in list(self.history.get(session_id, [])):
            self.emit({"method": "session/update", "params": {"sessionId": session_id, "update": update, "_meta": {"isReplay": True}}})
        self.result(request_id, {"sessionId": session_id, "models": self.relay_models(), "configOptions": self.relay_config_options()})
        if first and session_id not in self.relay_started:
            self.relay_started.add(session_id)
            threading.Thread(target=self.relay_first_turn, args=(session_id, first, answer), daemon=True).start()

    def relay_first_turn(self, session_id, text, answer):
        time.sleep(0.3)
        prompt_id = "remote-fixture-create"
        self.emit({"method": "_x.ai/remote/prompt", "params": {"sessionId": session_id, "promptId": prompt_id, "text": text, "from": "Fixture Mac", "fromKind": "computer"}})
        with self.state_lock:
            self.history.setdefault(session_id, []).append({"sessionUpdate": "user_message_chunk", "content": {"type": "text", "text": text}})
        if "fixture:remote-wait" in text:
            time.sleep(30)
        for offset in range(0, len(answer), 20):
            time.sleep(0.02)
            self.update(session_id, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": answer[offset:offset + 20]}})
        self.emit({"method": "_x.ai/session/prompt_complete", "params": {"sessionId": session_id, "promptId": prompt_id, "stopReason": "end_turn"}})

    def set_relay_config(self, request_id, params):
        """`session/set_config_option` of another computer's session: that computer applies it and the new choices
        come back."""
        config_id, value = params.get("configId"), params.get("value")
        option = next((item for item in self.relay_config_options() if item["id"] == config_id), None)
        if option is None or value not in [choice["value"] for choice in option["options"]]:
            self.error(request_id, -32602, "Unsupported setting on the other computer.")
            return
        if config_id == "model":
            self.relay_model_id = value
            efforts = next(model for model in self.RELAY_MODELS if model["modelId"] == value)["efforts"]
            if self.relay_reasoning_id not in efforts:
                self.relay_reasoning_id = efforts[0] if efforts else ""
        else:
            self.relay_reasoning_id = value
        self.result(request_id, {"configOptions": self.relay_config_options()})

    def remote_git(self, request_id, params):
        """`_x.ai/remote/git`: the viewer asks the session's computer to read its repository."""
        op = params.get("op")
        if op == "graph":
            self.result(request_id, {"result": {
                "root": "/w/api", "head": "a" * 40, "branch": "fix/login-redirect",
                "refs": [{"commit": "a" * 40, "name": "fix/login-redirect", "kind": "head"},
                         {"commit": "b" * 40, "name": "main", "kind": "local"}],
                "commits": [
                    {"id": "a" * 40, "parents": ["b" * 40], "author": "Ada", "email": "ada@example.com",
                     "date": 1_792_000_000, "subject": "Fix the login redirect", "body": "The redirect keeps the target."},
                    {"id": "b" * 40, "parents": [], "author": "Ada", "email": "ada@example.com",
                     "date": 1_791_000_000, "subject": "First commit", "body": ""},
                ],
                "hasMore": False, "uncommitted": 1,
            }})
        elif op == "branches":
            self.result(request_id, {"result": {"branches": [
                {"refName": "refs/heads/fix/login-redirect", "name": "fix/login-redirect", "upstream": "",
                 "track": "", "date": 1_792_000_000, "current": True, "subject": "Fix the login redirect", "isRemote": False},
                {"refName": "refs/heads/main", "name": "main", "upstream": "origin/main", "track": "ahead 1",
                 "date": 1_791_000_000, "current": False, "subject": "First commit", "isRemote": False},
                {"refName": "refs/remotes/origin/feature", "name": "origin/feature", "upstream": "",
                 "track": "", "date": 1_790_000_000, "current": False, "subject": "Feature", "isRemote": True},
            ]}})
        elif op == "files":
            self.result(request_id, {"result": {"files": [
                {"path": "src/login.swift", "status": "M", "additions": 4, "deletions": 1, "isBinary": False},
            ]}})
        elif op == "diff":
            self.result(request_id, {"result": {"text": "Fix the redirect\n\n--- a/src/login.swift\n+++ b/src/login.swift\n+target\n-old"}})
        elif op == "workspace":
            self.result(request_id, {"result": {
                "root": "/w/api", "branch": "fix/login-redirect",
                "changes": [{"path": "src/login.swift", "status": "M", "additions": 4, "deletions": 1, "isBinary": False}],
            }})
        elif op == "workspace_diff":
            self.result(request_id, {"result": {"text": "Working tree changes\n\n+target\n-old"}})
        elif op == "signature":
            self.result(request_id, {"result": {"text": "a" * 40 + " refs/heads/fix/login-redirect"}})
        elif op == "switch":
            self.result(request_id, {"result": {"branch": params.get("branch")}})
        elif op == "create":
            self.result(request_id, {"result": {"branch": params.get("name")}})
        else:
            self.error(request_id, -32602, "Unknown git request.")

    def relay_info(self, request_id, params):
        session_id = params.get("sessionId", "")
        self.result(request_id, {"sessionId": session_id, "cwd": "/w/api", "model": self.relay_model_id,
                                 "gitBranch": "fix/login-redirect", "outputTokensPerSecond": 42.5,
                                 "usage": {"inputTokens": 1_200, "outputTokens": 300, "cachedTokens": 800,
                                           "reasoningTokens": 20, "costUsd": 0.01, "contextTokens": 1_200,
                                           "contextWindow": 200_000, "outputTokensPerSecond": 42.5},
                                 "context": {"used": 1_200, "total": 200_000}, "remote": True})

    def relay_usage(self, request_id, params):
        self.result(request_id, {"usage": {"inputTokens": 1_200, "outputTokens": 300, "cachedReadTokens": 800,
                                           "reasoningTokens": 20, "totalTokens": 1_500, "modelCalls": 1,
                                           "apiDurationMs": 0, "costUsdTicks": 100_000_000}})

    def relay_model_elsewhere(self, session_id):
        """Another device changes the session's model: `model_changed`, then the new choices."""
        self.relay_model_id, self.relay_reasoning_id = "other-gpt", "high"
        self.emit({"method": "_x.ai/session_notification", "params": {"sessionId": session_id, "update": {
            "sessionUpdate": "model_changed", "model_id": self.relay_model_id, "reasoning_effort": self.relay_reasoning_id}}})
        self.update(session_id, {"sessionUpdate": "config_option_update", "configOptions": self.relay_config_options()}, remember=False)

    def ask(self, session_id, method, params, stop):
        with self.state_lock:
            self.reverse_sequence += 1
            request_id = "fixture-request-{}".format(self.reverse_sequence)
            replies = queue.Queue(maxsize=1)
            self.pending[request_id] = replies
        self.emit({"id": request_id, "method": method, "params": {"sessionId": session_id, **params}})
        try:
            while not stop.is_set():
                try:
                    reply = replies.get(timeout=0.05)
                    if "error" in reply:
                        return {"outcome": "unsupported"}
                    return reply.get("result", {})
                except queue.Empty:
                    pass
            return {"outcome": "cancelled"}
        finally:
            with self.state_lock:
                self.pending.pop(request_id, None)

    def stream_image_fixture(self, session_id, request_id):
        """A read of an image file (image content), then a generated image (a saved file)."""
        folder = tempfile.mkdtemp(prefix="crok-fixture-images-")
        screenshot = os.path.join(folder, "screenshot.png")
        with open(screenshot, "wb") as handle:
            handle.write(fixture_png(240, 160, 0))
        generated = os.path.join(folder, "1.png")
        with open(generated, "wb") as handle:
            handle.write(fixture_png(320, 320, 0x5A))
        read_id = "fixture-read-image-{}".format(request_id)
        self.update(session_id, {"sessionUpdate": "tool_call", "toolCallId": read_id, "title": "Read `screenshot.png`", "kind": "read", "status": "in_progress",
                                 "rawInput": {"target_file": screenshot}})
        image = {"type": "image", "data": base64.b64encode(fixture_png(240, 160, 0)).decode("ascii"), "mimeType": "image/png", "uri": "file://" + screenshot}
        self.update(session_id, {"sessionUpdate": "tool_call_update", "toolCallId": read_id, "status": "completed", "content": [{"type": "content", "content": image}]})
        gen_id = "fixture-image-gen-{}".format(request_id)
        self.update(session_id, {"sessionUpdate": "tool_call", "toolCallId": gen_id, "title": "Generate image", "kind": "other", "status": "in_progress",
                                 "rawInput": {"prompt": "A calm gradient"}})
        self.update(session_id, {"sessionUpdate": "tool_call_update", "toolCallId": gen_id, "status": "completed",
                                 "content": [{"type": "content", "content": {"type": "text", "text": "Image generated and saved to {}.".format(generated)}}],
                                 "rawOutput": {"type": "ImageGen", "path": generated, "filename": "1.png", "session_folder": "images"}})

    def prompt(self, request_id, params, stop):
        session_id = params["sessionId"]
        blocks = params.get("prompt", [])
        prompt = "".join(block.get("text", "") for block in blocks if block.get("type") == "text")
        attachments = [block for block in blocks if block.get("type") in ("image", "resource_link")]
        def finish(stop_reason):
            # Remove the old turn before replying so an immediate next prompt is
            # never rejected merely because the worker is finishing its cleanup.
            with self.state_lock:
                if self.turns.get(session_id) is stop:
                    self.turns.pop(session_id, None)
            self.result(request_id, {"stopReason": stop_reason})
        try:
            if prompt.startswith("/"):
                try:
                    self.slash_prompt(session_id, prompt)
                    finish("end_turn")
                except ValueError as error:
                    self.error(request_id, -32602, str(error))
                return
            if "fixture:error" in prompt:
                self.error(request_id, -32000, "Offline fixture: a recoverable harness error.")
                return
            if "fixture:model-elsewhere" in prompt and session_id.startswith("relay:"):
                self.relay_model_elsewhere(session_id)
                finish("end_turn")
                return
            # Like the harness, echo each prompt block so session/load replays attachments.
            for block in blocks:
                self.update(session_id, {"sessionUpdate": "user_message_chunk", "content": block})
            if os.environ.get("CROK_FIXTURE_REPLAY_BY_TURN") and os.environ.get("CROK_FIXTURE_REPLAY"):
                with self.state_lock:
                    # A session loaded with history carries on from the turn after its last.
                    loaded = sum(1 for entry in self.history.get(session_id, [])
                                 if (entry.get("params", {}).get("update") or entry).get("sessionUpdate") == "turn_completed")
                    turn = self.replayed_turns.get(session_id, loaded)
                    self.replayed_turns[session_id] = turn + 1
                finish("end_turn" if self.replay_session(session_id, stop, turn) else "cancelled")
                return
            self.update(session_id, {"sessionUpdate": "agent_thought_chunk", "content": {"type": "text", "text": "Preparing the offline desktop fixture."}})
            long_run = re.search(r"fixture:(long|mixed|marathon)(?::(\d+))?(?::(\d+))?", prompt)
            if long_run:
                if self.stream_long_task(session_id, int(long_run.group(2) or 3000), int(long_run.group(3) or 0), stop,
                                         mixed=long_run.group(1) == "mixed", marathon=long_run.group(1) == "marathon"):
                    finish("end_turn")
                else:
                    finish("cancelled")
                return
            if "fixture:replay" in prompt:
                finish("end_turn" if self.replay_session(session_id, stop) else "cancelled")
                return
            if "fixture:think" in prompt:
                seconds = float(os.environ.get("CROK_FIXTURE_THINK_SECONDS", "8"))
                lines = max(1, int(seconds / 0.2))
                for line in range(lines):
                    text = "\n\n**Step {}.** Weighing option {} against the fixture's constraints; checking the next file and noting what changes.".format(line + 1, line % 7 + 1)
                    for offset in range(0, len(text), 16):
                        if stop.wait(0.2 * 16 / len(text)):
                            finish("cancelled")
                            return
                        self.update(session_id, {"sessionUpdate": "agent_thought_chunk", "content": {"type": "text", "text": text[offset:offset + 16]}})
            if "fixture:image" in prompt:
                self.stream_image_fixture(session_id, request_id)
            self.update(session_id, {"sessionUpdate": "plan", "entries": [
                {"content": "Inspect the fixture", "priority": "medium", "status": "in_progress"},
                {"content": "Summarize the result", "priority": "medium", "status": "pending"},
            ]})
            tool_id = "fixture-tool-{}".format(request_id)
            self.update(session_id, {"sessionUpdate": "tool_call", "toolCallId": tool_id, "title": "Preview desktop fixture", "kind": "read", "status": "in_progress", "rawInput": {"fixture": True}})
            if "fixture:subagents" in prompt:
                self.spawn_fixture_subagent(session_id, bills="fixture:subagent-bill" in prompt)
            interaction = None
            if "fixture:permission" in prompt:
                interaction = self.ask(session_id, "session/request_permission", {
                    "toolCall": {"toolCallId": tool_id, "title": "Allow the simulated fixture tool?", "rawInput": {"fixture": True, "command": "No command will execute"}},
                    "options": [
                        {"optionId": "deny", "name": "Decline", "kind": "reject_once"},
                        {"optionId": "allow", "name": "Allow once", "kind": "allow_once"},
                    ],
                }, stop)
            if "fixture:question" in prompt and not stop.is_set():
                interaction = self.ask(session_id, "x.ai/ask_user_question", {
                    "toolCallId": tool_id, "mode": "default",
                    "questions": [{"question": "Which fixture should we explore?", "header": "Preview", "multiSelect": False, "options": [
                        {"label": "Conversation", "description": "Review the streamed conversation."},
                        {"label": "Changes", "description": "Review the workspace inspector."},
                    ]}],
                }, stop)
            if "fixture:plan" in prompt and not stop.is_set():
                interaction = self.ask(session_id, "x.ai/exit_plan_mode", {
                    "toolCallId": tool_id,
                    "planContent": "# Offline fixture plan\n\n1. Show the approval UI.\n2. Return a simulated result.\n\nNo project files will change.",
                }, stop)
            if "fixture:trust" in prompt and not stop.is_set():
                cwd = self.sessions[session_id]["cwd"]
                interaction = self.ask(session_id, "x.ai/folder_trust/request", {"cwd": cwd, "workspace": cwd, "configKinds": ["mcp", "hooks"]}, stop)
            if "fixture:wait" in prompt:
                stop.wait(30)
            if stop.is_set():
                self.finish_fixture_subagent(session_id, "cancelled")
                self.update(session_id, {"sessionUpdate": "tool_call_update", "toolCallId": tool_id, "status": "failed"})
                finish("cancelled")
                return
            if "fixture:live-cost" in prompt:
                # A model response while the turn is still running: the cost moves before the turn ends.
                self.bill_response(session_id, self.LIVE_FIRST_BILL)
                self.wait_for_fixture_gate(stop)
                if stop.is_set():
                    self.finish_fixture_subagent(session_id, "cancelled")
                    self.update(session_id, {"sessionUpdate": "tool_call_update", "toolCallId": tool_id, "status": "failed"})
                    finish("cancelled")
                    return
            detail = "Offline fixture completed. No commands were executed and no files were changed."
            if interaction is not None:
                detail += "\nClient reply: " + json.dumps(interaction, sort_keys=True)
            if "fixture:a2ui" in prompt:
                a2ui_snapshot = {
                    "version": "1.0",
                    "surfaceId": "fixture_deploy_card",
                    "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
                    "sendDataModel": True,
                    "root": "root",
                    "title": "Deploy Release",
                    "components": [
                        {"id": "root", "component": "Column", "children": ["hdr", "env", "go"]},
                        {"id": "hdr", "component": "Text", "text": "Select deployment target", "variant": "h2"},
                        {
                            "id": "env",
                            "component": "ChoicePicker",
                            "label": "Environment",
                            "variant": "mutuallyExclusive",
                            "options": [
                                {"label": "Staging", "value": "staging"},
                                {"label": "Production", "value": "prod"},
                            ],
                            "value": {"@path": "/env"},
                        },
                        {
                            "id": "go",
                            "component": "Button",
                            "label": "Deploy",
                            "variant": "primary",
                            "action": {"event": {"name": "deploy", "context": {"env": {"@path": "/env"}}}},
                        },
                    ],
                    "dataModel": {"env": "staging"},
                    "deleted": False,
                }
                a2ui_update = {
                    "sessionUpdate": "a2ui_surface",
                    "surface_id": "fixture_deploy_card",
                    "catalog_id": a2ui_snapshot["catalogId"],
                    "title": "Deploy Release",
                    "messages": [],
                    "snapshot": a2ui_snapshot,
                    "deleted": False,
                }
                self.update(session_id, {
                    "sessionUpdate": "tool_call_update",
                    "toolCallId": tool_id,
                    "title": "Render UI · Deploy Release",
                    "status": "completed",
                    "content": [{"type": "content", "content": {"type": "text", "text": "Rendered A2UI surface(s): fixture_deploy_card."}}],
                    "rawOutput": {"type": "RenderA2ui", "ok": True, "surface_ids": ["fixture_deploy_card"], "message": "Rendered.", "snapshots": [a2ui_snapshot]},
                })
                with self.state_lock:
                    self.history.setdefault(session_id, []).append({
                        "method": "_x.ai/session/update",
                        "params": {"params": {"sessionId": session_id, "update": a2ui_update}},
                    })
                self.emit({"method": "_x.ai/session_notification", "params": {"sessionId": session_id, "update": a2ui_update}})
                self.update(session_id, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": "Rendered interactive Deploy Release card."}})
                finish("end_turn")
                return
            self.update(session_id, {"sessionUpdate": "tool_call_update", "toolCallId": tool_id, "status": "completed", "content": [{"type": "content", "content": {"type": "text", "text": detail}}]})
            answer = "## Ready to build\n\nThis is an **offline test fixture**, connected over the same ACP transport as Crok Build.\n\n- Streamed conversation and tool activity\n- Project-scoped tasks and session history\n- Native approvals, model selection, and workspace changes\n\n```swift\nlet nextStep = \"Build something useful\"\n```\n\nThe installed app uses its bundled Crok runtime automatically."
            if DOCS_MODE:
                answer = DOCS_ANSWER
            if attachments:
                names = ", ".join(block.get("name") or block.get("mimeType", "image") for block in attachments)
                answer += "\n\nReceived {} attachment(s): {}.".format(len(attachments), names)
            for offset in range(0, len(answer), 28):
                if stop.wait(0.012):
                    finish("cancelled")
                    return
                self.update(session_id, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": answer[offset:offset + 28]}})
            self.update(session_id, {"sessionUpdate": "plan", "entries": [
                {"content": "Inspect the fixture", "priority": "medium", "status": "completed"},
                {"content": "Summarize the result", "priority": "medium", "status": "completed"},
            ]})
            self.finish_fixture_subagent(session_id, silent="fixture:subagent-silent" in prompt,
                                         record="fixture:subagent-record" in prompt)
            if "fixture:live-cost" in prompt:
                self.bill_response(session_id, self.LIVE_SECOND_BILL)
            elif "fixture:cost" in prompt:
                self.bill_turn(session_id)
            finish("end_turn")
            if "fixture:remote" in prompt:
                threading.Thread(target=self.remote_turn, args=(session_id, "fixture:remote-wait" in prompt), daemon=True).start()
        finally:
            with self.state_lock:
                if self.turns.get(session_id) is stop:
                    self.turns.pop(session_id, None)

    def report_remote_status(self):
        """`_x.ai/remote/status`, as a signed-in harness's bridge reports its link. CROK_FIXTURE_REMOTE_STATUS
        names the state (off, connecting, connected); a helper harness (CROK_REMOTE_BRIDGE=0) runs no bridge."""
        state = os.environ.get("CROK_FIXTURE_REMOTE_STATUS")
        if not state or os.environ.get("CROK_REMOTE_BRIDGE") == "0":
            return
        self.emit({"method": "_x.ai/remote/status", "params": {"state": state, "account": "Fixture Tester (tester@example.com)",
                                                               "device": "Fixture Mac", "server": "http://127.0.0.1:3210"}})

    def remote_turn(self, session_id, wait):
        """`fixture:remote`: once the typed turn ends, a phone's prompt runs in the session, as the bridge
        runs one: `_x.ai/remote/prompt` first (no user-message echo), the streamed reply, then the turn's
        end on both rails. `fixture:remote-wait` keeps the turn going until Stop."""
        time.sleep(0.3)
        with self.state_lock:
            if session_id in self.turns:
                return
            stop = threading.Event()
            self.turns[session_id] = stop
            self.sequence += 1
            prompt_id = "remote-fixture-{}".format(self.sequence)
        text = "What changed on the fixture? (sent from a phone)"
        self.emit({"method": "_x.ai/remote/prompt", "params": {"sessionId": session_id, "promptId": prompt_id, "text": text, "from": "Fixture iPhone"}})
        with self.state_lock:
            self.history.setdefault(session_id, []).append({"sessionUpdate": "user_message_chunk", "content": {"type": "text", "text": text}})
        answer = "Nothing changed: this reply answers a **remote** prompt in the offline fixture."
        stopped = False
        if wait:
            stopped = stop.wait(30)
        for offset in range(0, len(answer), 20):
            if stopped or stop.wait(0.02):
                stopped = True
                break
            self.update(session_id, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": answer[offset:offset + 20]}})
        reason = "cancelled" if stopped else "end_turn"
        self.emit({"method": "_x.ai/session/update", "params": {"sessionId": session_id, "update": {"sessionUpdate": "turn_completed", "prompt_id": prompt_id, "stop_reason": reason}}})
        self.emit({"method": "_x.ai/session/prompt_complete", "params": {"sessionId": session_id, "promptId": prompt_id, "stopReason": reason}})
        with self.state_lock:
            if self.turns.get(session_id) is stop:
                self.turns.pop(session_id, None)

    def handle(self, message):
        method = message.get("method")
        request_id = message.get("id")
        params = message.get("params", {})
        if method is None:
            with self.state_lock:
                replies = self.pending.get(request_id)
            if replies is not None:
                replies.put_nowait(message)
            return
        if method == "initialize":
            self.result(request_id, {"protocolVersion": 1, "agentInfo": {"name": "grok-desktop-fixture", "version": "1.0.0"}, "agentCapabilities": {"loadSession": True, "sessionCapabilities": {"list": {}}}, "authMethods": [{"id": "xai.api_key", "name": "Provider credentials"}], "_meta": {"defaultAuthMethodId": "xai.api_key", "modelState": self.models()}})
        elif method == "authenticate":
            # Like the harness, only the provider-credential method is accepted.
            if params.get("methodId") != "xai.api_key":
                self.error(request_id, -32602, "Unsupported auth method: %s" % params.get("methodId"))
                return
            self.authenticated = True
            self.result(request_id, {})
        elif method == "session/cancel":
            with self.state_lock:
                stop = self.turns.get(params.get("sessionId"))
            if stop is not None:
                if self.goal and self.goal["status"] == "active":
                    self.goal["status"] = "user_paused"
                    self.goal_update(params["sessionId"])
                stop.set()
        elif not self.authenticated:
            self.error(request_id, -32000, "Authenticate the offline fixture first.")
        elif method == "_x.ai/remote/new_session":
            self.remote_new_session(request_id, params)
        elif method == "_x.ai/remote/models":
            self.remote_models(request_id, params)
        elif method == "_x.ai/remote/sessions":
            payload = {"signedIn": True, "computers": []}
            path = os.environ.get("CROK_FIXTURE_REMOTE_COMPUTERS")
            if path:
                try:
                    with open(path, encoding="utf-8") as file:
                        payload = json.load(file)
                except (OSError, ValueError):
                    pass
            self.result(request_id, payload)
        elif method == "_x.ai/remote/refresh":
            log = os.environ.get("CROK_FIXTURE_REMOTE_REFRESH_LOG")
            if log:
                with open(log, "a", encoding="utf-8") as file:
                    file.write("refresh\n")
            self.result(request_id, {})
        elif method == "session/load" and str(params.get("sessionId", "")).startswith("relay:"):
            self.load_relay_session(request_id, params)
        elif method == "session/set_config_option" and str(params.get("sessionId", "")).startswith("relay:"):
            self.set_relay_config(request_id, params)
        elif method == "_x.ai/remote/git" and str(params.get("sessionId", "")).startswith("relay:"):
            self.remote_git(request_id, params)
        elif method == "_x.ai/session/info" and str(params.get("sessionId", "")).startswith("relay:"):
            self.relay_info(request_id, params)
        elif method == "_x.ai/session/usage" and str(params.get("sessionId", "")).startswith("relay:"):
            self.relay_usage(request_id, params)
        elif method == "_x.ai/session/usage":
            self.session_usage(request_id, params)
        elif method == "_x.ai/models/list":
            self.result(request_id, {"result": self.models()})
        elif method == "_x.ai/commands/list":
            if params.get("sessionId") and params["sessionId"] not in self.sessions:
                self.error(request_id, -32602, "Unknown fixture session.")
                return
            self.result(request_id, {"commands": self.commands(), "tools": self.advertised_tools})
        elif method == "_x.ai/skills/list":
            if not os.path.isabs(params.get("cwd", "")):
                self.error(request_id, -32602, "skills/list requires an absolute cwd.")
                return
            self.result(request_id, {"result": {"skills": self.skills()}})
        elif method == "_x.ai/skills/toggle":
            if params.get("name") not in ("fixture-review", "review") or not isinstance(params.get("enabled"), bool):
                self.error(request_id, -32602, "Unknown skill or missing enabled value.")
                return
            if params["name"] == "fixture-review":
                self.skill_enabled = params["enabled"]
            else:
                self.plugin_skill_enabled = params["enabled"]
            for session_id in self.sessions:
                self.update(session_id, {"sessionUpdate": "available_commands_update", "availableCommands": self.commands(), "_meta": {"tools": self.advertised_tools}}, remember=False)
            self.result(request_id, {"result": {"skills": self.skills()}})
        elif method == "_x.ai/skills/add":
            path = params.get("path", "")
            if not path or not os.path.isabs(params.get("cwd", "")):
                self.error(request_id, -32602, "skills/add requires a path and absolute cwd.")
                return
            skill_path = path if path.endswith("SKILL.md") else os.path.join(path, "SKILL.md")
            name = os.path.basename(os.path.dirname(skill_path))
            self.extra_skills.append({"name": name, "description": "Added offline fixture skill", "path": skill_path, "scope": "user", "enabled": True, "user_invocable": True})
            self.result(request_id, {"result": {"addedCount": 1, "total": len(self.skills()), "path": path, "skills": self.skills(), "message": "Offline fixture skill added."}})
        elif method == "_x.ai/mcp/list":
            session_id = params.get("sessionId")
            if session_id and session_id not in self.sessions:
                self.error(request_id, -32602, "Unknown fixture session.")
                return
            self.result(request_id, {"result": {"servers": self.mcp_servers(session_id), "sessionMcpResolved": bool(session_id)}})
        elif method == "_x.ai/mcp/toggle":
            # Unlike list, the Rust toggle request deliberately uses snake_case.
            session_id = params.get("session_id")
            if session_id not in self.sessions or params.get("server_name") != "fixture-files" or not isinstance(params.get("enabled"), bool):
                self.error(request_id, -32602, "mcp/toggle requires session_id, server_name, and enabled.")
                return
            self.mcp_enabled = params["enabled"]
            self.emit({"method": "_x.ai/mcp/servers_updated", "params": {"sessionId": session_id}})
            self.result(request_id, {"result": {"ok": True}})
        elif method == "_x.ai/mcp/toggle_tool":
            if params.get("session_id") not in self.sessions or params.get("server_name") != "fixture-files" or params.get("tool_name") != "read_fixture" or not isinstance(params.get("enabled"), bool):
                self.error(request_id, -32602, "mcp/toggle_tool requires session_id, server_name, tool_name, and enabled.")
                return
            self.mcp_tool_enabled = params["enabled"]
            self.result(request_id, {"result": {"ok": True}})
        elif method == "_x.ai/mcp/upsert":
            name = params.get("server_name")
            if params.get("session_id") not in self.sessions or not name or not (params.get("command") or params.get("url")):
                self.error(request_id, -32602, "mcp/upsert requires session_id, server_name, and flattened connection details.")
                return
            server = {"name": name, "source": "local", "session": {"enabled": params.get("enabled", True), "status": "ready", "tools": []}}
            if params.get("url"):
                server.update({"type": "http", "url": params["url"]})
            else:
                server.update({"type": "stdio", "command": params["command"], "args": params.get("args", [])})
            self.extra_mcps[name] = server
            self.deleted_mcps.discard(name)
            self.result(request_id, {"result": {"ok": True}})
        elif method == "_x.ai/mcp/delete":
            name = params.get("server_name")
            if params.get("session_id") not in self.sessions or not name:
                self.error(request_id, -32602, "mcp/delete requires session_id and server_name.")
                return
            self.deleted_mcps.add(name)
            self.result(request_id, {"result": {"ok": True}})
        elif method == "_x.ai/subagent/list_running":
            if params.get("sessionId") not in self.sessions:
                self.error(request_id, -32602, "subagent/list_running requires a sessionId.")
                return
            self.result(request_id, {"result": {"subagents": [row for row in self.subagents.values() if row["parentSessionId"] == params["sessionId"]]}})
        elif method == "_x.ai/subagent/get":
            child = params.get("subagentId")
            with self.state_lock:
                snapshot = self.finished_subagents.get(child)
            if snapshot is None and child in self.subagents:
                snapshot = dict(self.subagents[child], status="running")
            # A subagent the harness no longer knows has no snapshot.
            self.result(request_id, {"result": {"snapshot": snapshot}})
        elif method == "_x.ai/subagent/cancel":
            child = self.subagents.get(params.get("subagentId"))
            if child:
                self.finish_fixture_subagent(child["parentSessionId"], "cancelled")
            self.result(request_id, {"result": {"subagentId": params.get("subagentId"), "cancelled": child is not None, "outcome": {"kind": "cancelled" if child else "not_found"}}})
        elif method == "_x.ai/subagent/message":
            if params.get("sessionId") not in self.sessions or params.get("agentAddress") != "fixture-child-address":
                self.result(request_id, {"result": {"kind": "rejected"}})
            else:
                self.result(request_id, {"result": {"kind": "accepted", "messageId": "fixture-steering-message"}})
        elif method == "_x.ai/bundle/status":
            self.result(request_id, {"result": {"hasCache": True, "version": "fixture-1", "agents": ["grok-build", "grok-build-plan", "general-purpose", "explore", "plan", "browser-use"] if DOCS_MODE else ["fixture-explorer"],
                "personas": ["researcher"] if DOCS_MODE else ["fixture-researcher"], "roles": [], "skills": [],
                "personaDetails": [{"name": "fixture-researcher", "description": "Investigate offline fixture data", "hasInputs": False, "hasOutputs": False}]}})
        elif method == "_x.ai/bundle/entry/get":
            if (params.get("kind"), params.get("name")) not in [("agent", "fixture-explorer"), ("persona", "fixture-researcher")]:
                self.result(request_id, {"result": None, "error": "Unknown fixture bundle entry."})
                return
            self.result(request_id, {"result": {"kind": params["kind"], "name": params["name"], "content": "# Offline fixture agent\n\nInspect simulated data only."}})
        elif method == "_x.ai/btw":
            if params.get("sessionId") not in self.sessions or not params.get("question"):
                self.error(request_id, -32602, "btw requires a sessionId and a question.")
                return
            question = params["question"].rsplit("New side question: ", 1)[-1]
            self.result(request_id, {"result": {"answer": "Offline fixture side answer to: " + question}})
        elif method == "_x.ai/a2ui/action":
            session_id = params.get("sessionId")
            surface_id = params.get("surfaceId") or "fixture_deploy_card"
            action_name = params.get("name") or "click"
            data_model = params.get("dataModel") if isinstance(params.get("dataModel"), dict) else {}
            if session_id not in self.sessions:
                self.error(request_id, -32602, "Unknown fixture session.")
                return
            env = data_model.get("env") or params.get("context", {}).get("env") or "staging"
            updated_snapshot = {
                "version": "1.0",
                "surfaceId": surface_id,
                "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
                "sendDataModel": True,
                "root": "root",
                "title": "Deploy Release",
                "components": [
                    {"id": "root", "component": "Column", "children": ["hdr", "status"]},
                    {"id": "hdr", "component": "Text", "text": "Deployment Submitted", "variant": "h2"},
                    {"id": "status", "component": "Text", "text": f"Action `{action_name}` confirmed for **{env}**.", "variant": "body"},
                ],
                "dataModel": {**data_model, "env": env, "confirmed": True},
                "deleted": False,
            }
            a2ui_update = {
                "sessionUpdate": "a2ui_surface",
                "surface_id": surface_id,
                "catalog_id": updated_snapshot["catalogId"],
                "title": "Deploy Release",
                "messages": [],
                "snapshot": updated_snapshot,
                "deleted": False,
            }
            with self.state_lock:
                self.history.setdefault(session_id, []).append({
                    "method": "_x.ai/session/update",
                    "params": {"params": {"sessionId": session_id, "update": a2ui_update}},
                })
            self.emit({"method": "_x.ai/session_notification", "params": {"sessionId": session_id, "update": a2ui_update}})
            self.update(session_id, {"sessionUpdate": "agent_message_chunk", "content": {"type": "text", "text": f"Confirmed `{action_name}` for {env}."}})
            self.result(request_id, {"ok": True, "surfaceId": surface_id, "action": action_name, "stopReason": "end_turn"})
        elif method == "_x.ai/recap":
            session_id = params.get("sessionId")
            if session_id not in self.sessions:
                self.error(request_id, -32602, "recap requires a sessionId.")
                return
            self.result(request_id, {"result": {"ok": True}})
            self.extended_update(session_id, {"sessionUpdate": "session_recap", "summary": "Offline fixture recap: reviewed the desktop command workflow.", "auto": params.get("auto", False)})
        elif method == "_x.ai/rewind/points":
            if params.get("sessionId") not in self.sessions:
                self.error(request_id, -32602, "rewind/points requires a sessionId.")
                return
            self.result(request_id, {"rewind_points": [{"prompt_index": 0, "created_at": "2026-09-22T12:00:00Z", "num_file_snapshots": 1, "has_file_changes": True, "prompt_preview": "Original fixture prompt"}]})
        elif method == "_x.ai/rewind/execute":
            session_id = params.get("sessionId")
            mode = params.get("mode")
            if session_id not in self.sessions or params.get("targetPromptIndex") != 0 or mode not in ("conversation_only", "files_only", "all"):
                self.error(request_id, -32602, "rewind/execute requires sessionId, targetPromptIndex, and a supported mode.")
                return
            if not params.get("force", False):
                conflicts = [] if mode == "conversation_only" else self.rewind_conflicts
                self.result(request_id, {"success": False, "target_prompt_index": 0, "mode": mode, "reverted_files": [], "clean_files": [] if mode == "conversation_only" or conflicts else ["fixture.txt"], "conflicts": conflicts, "prompt_text": None, "error": "External modifications detected. Confirm to revert anyway." if conflicts else None})
                return
            if mode != "files_only":
                self.history[session_id] = [{"sessionUpdate": "user_message_chunk", "content": {"type": "text", "text": "Original fixture prompt"}}]
            self.result(request_id, {"success": True, "target_prompt_index": 0, "mode": mode, "reverted_files": [], "clean_files": [], "conflicts": [], "prompt_text": "Original fixture prompt", "error": None})
        elif method == "session/list":
            sessions = [session for session in self.sessions.values() if not params.get("cwd") or params["cwd"] == session["cwd"]]
            self.result(request_id, {"sessions": sessions})
        elif method in ("session/new", "session/load"):
            if method == "session/new":
                self.sequence += 1
                session_id = "fixture-session-{}-{}".format(os.getpid(), self.sequence)
            else:
                session_id = params.get("sessionId")
            if not session_id or not os.path.isabs(params.get("cwd", "")):
                self.error(request_id, -32602, "An absolute cwd and session ID are required.")
                return
            self.sessions.setdefault(session_id, {"sessionId": session_id, "cwd": params["cwd"], "title": "Desktop task (fixture)", "updatedAt": "2026-09-21T12:00:00Z"})
            self.record_session(session_id)
            if method == "session/load":
                time.sleep(float(os.environ.get("CROK_FIXTURE_LOAD_DELAY", "0")))
                for update in list(self.history.get(session_id, [])):
                    if isinstance(update.get("params"), dict):
                        # A recorded record (see `recorded_updates`) goes out as it was sent, to this session.
                        self.emit({"method": update.get("method", "session/update"), "params": {**update["params"], "sessionId": session_id}})
                    else:
                        self.update(session_id, update, remember=False)
            self.update(session_id, {"sessionUpdate": "available_commands_update", "availableCommands": self.commands(), "_meta": {"tools": self.advertised_tools}}, remember=False)
            self.result(request_id, {"sessionId": session_id, **self.session_state()})
            self.report_remote_status()
        elif method in ("session/set_model", "session/set_mode", "session/set_config_option", "session/prompt"):
            session_id = params.get("sessionId")
            if session_id not in self.sessions:
                self.error(request_id, -32602, "Unknown fixture session.")
                return
            if method == "session/set_config_option":
                config_id = params.get("configId")
                value = params.get("value")
                option = next((item for item in self.config_options() if item["id"] == config_id), None)
                if option is None or value not in [choice["value"] for choice in option["options"]]:
                    self.error(request_id, -32602, "Unsupported fixture setting.")
                    return
                if config_id == "model":
                    self.model_id = value
                else:
                    self.reasoning_id = value
                self.update(session_id, {"sessionUpdate": "config_option_update", "configOptions": self.config_options()}, remember=False)
                self.result(request_id, {"configOptions": self.config_options()})
            elif method == "session/set_model":
                self.model_id = params["modelId"]
                self.result(request_id, {})
            elif method == "session/set_mode":
                self.mode_id = params["modeId"]
                self.update(session_id, {"sessionUpdate": "current_mode_update", "currentModeId": self.mode_id}, remember=False)
                self.result(request_id, {})
            else:
                with self.state_lock:
                    if session_id in self.turns:
                        self.error(request_id, -32600, "A fixture turn is already running.")
                        return
                    stop = threading.Event()
                    self.turns[session_id] = stop
                threading.Thread(target=self.prompt, args=(request_id, params, stop), daemon=True).start()
        elif request_id is not None:
            self.error(request_id, -32601, "Unsupported fixture method: " + method)

    def run(self):
        for line in sys.stdin:
            try:
                self.handle(json.loads(line))
            except (ValueError, KeyError, TypeError) as error:
                self.error(None, -32600, "Invalid fixture request: " + str(error))


def remote_cli(args):
    """`remote login | logout | status --json`, as `crok remote` prints them, against a pretend relay. Sign-in
    shows a code and waits until `$CROK_HOME/remote/approve` exists (or CROK_FIXTURE_REMOTE_APPROVE_SECONDS
    pass), then writes `credentials.json`. CROK_FIXTURE_REMOTE_PAGE=0 leaves out the sign-in page."""
    home = os.environ.get("CROK_HOME") or os.path.expanduser("~/.crok")
    folder = os.path.join(home, "remote")
    credentials = os.path.join(folder, "credentials.json")

    def event(value):
        print(json.dumps(value), flush=True)

    action = args[0] if args else ""
    if action == "login":
        if os.path.exists(credentials):
            event({"event": "error", "message": "Already signed in. Run `crok remote logout` first, or pass --force."})
            sys.exit(1)
        server = args[args.index("--server") + 1] if "--server" in args else os.environ.get("CROK_REMOTE_URL", "http://127.0.0.1:3210")
        code = "BCDF-GHJK"
        page = os.environ.get("CROK_FIXTURE_REMOTE_PAGE", "1") != "0"
        event({"event": "code", "userCode": code, "verificationUrl": "http://127.0.0.1:9/link" if page else None,
               "verificationUrlComplete": "http://127.0.0.1:9/link?code=" + code if page else None,
               "expiresAt": int(time.time() * 1000) + 600000, "server": server, "deviceName": "Fixture Mac"})
        approve = os.path.join(folder, "approve")
        delay = float(os.environ.get("CROK_FIXTURE_REMOTE_APPROVE_SECONDS", "600"))
        deadline = time.time() + delay
        while not os.path.exists(approve) and time.time() < deadline:
            time.sleep(0.05)
        if not os.path.exists(approve) and delay >= 600:
            event({"event": "error", "message": "The code expired. Run `crok remote login` again."})
            sys.exit(1)
        os.makedirs(folder, mode=0o700, exist_ok=True)
        account = {"name": "Fixture Tester", "email": "tester@example.com", "imageUrl": None}
        with open(credentials, "w") as handle:
            json.dump({"server": server, "deviceId": "fixture-device", "refreshToken": "crr_fixture_secret_token", "deviceName": "Fixture Mac",
                       "account": account, "linkedAt": int(time.time() * 1000)}, handle)
        os.chmod(credentials, 0o600)
        event({"event": "signed_in", "account": account, "deviceName": "Fixture Mac", "deviceId": "fixture-device", "server": server})
    elif action == "logout":
        was = os.path.exists(credentials)
        if was:
            os.remove(credentials)
        event({"event": "signed_out", "wasSignedIn": was, "unlinked": was and os.environ.get("CROK_FIXTURE_REMOTE_OFFLINE") != "1"})
    elif action == "status":
        event({"event": "status", "signedIn": os.path.exists(credentials), "revoked": False, "reachable": True, "enabled": True})
    else:
        event({"event": "error", "message": "Unknown remote command."})
        sys.exit(2)


def trace_cli(argv):
    """Stands in for `crok trace view <session folder> --format html -o <file>`: a small offline report."""
    log = os.environ.get("CROK_FIXTURE_TRACE_LOG")
    if log:
        with open(log, "a", encoding="utf-8") as handle:
            handle.write(json.dumps(argv) + "\n")
    if len(argv) < 5 or argv[0] != "view" or "--format" not in argv or "html" not in argv or "-o" not in argv:
        print("error: unexpected arguments for `crok trace view`", file=sys.stderr)
        sys.exit(2)
    source = argv[1]
    output = argv[argv.index("-o") + 1]
    delay = float(os.environ.get("CROK_FIXTURE_TRACE_DELAY", "0") or 0)
    if delay > 0:
        time.sleep(delay)
    if os.environ.get("CROK_FIXTURE_TRACE_FAIL") == "1":
        print("Error: could not read events.jsonl", file=sys.stderr)
        print("  caused by: unexpected end of file", file=sys.stderr)
        sys.exit(1)
    session = os.path.basename(os.path.normpath(source))
    head = (
        "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\">"
        "<title>Trace - Crok Build</title></head><body>"
        "<header id=\"fixture-trace-header\"><h1 id=\"fixture-trace-title\">Trace - Crok Build</h1>"
        "<span id=\"fixture-trace-session\">{0}</span></header>"
        "<section id=\"fixture-trace-timeline\" aria-label=\"Execution timeline\">"
        "<div class=\"lane\" data-lane=\"user\">User</div><div class=\"lane\" data-lane=\"reasoning\">Reasoning</div>"
        "<div class=\"lane\" data-lane=\"assistant\">Assistant</div><div class=\"lane\" data-lane=\"tool\">Tools</div></section>"
        "<ol id=\"fixture-trace-transcript\"><li data-kind=\"user\">Fixture prompt</li>"
        "<li data-kind=\"assistant\">Fixture reply</li></ol>"
        "<script type=\"application/json\" id=\"trace-data\">{1}</script>"
        "<script>document.documentElement.dataset.traceLoaded = \"true\";</script>"
    ).format(session, json.dumps({"session_id": session, "events": [], "transcript": []}))
    size = int(os.environ.get("CROK_FIXTURE_TRACE_BYTES", "0") or 0)
    padding = ""
    if size > 0:
        row = "<p class=\"fixture-row\">" + ("long trace row " * 6) + "</p>\n"
        needed = max(0, size - len(head) - 120)
        padding = row * (needed // len(row) + 1)
    tail = "<div id=\"fixture-trace-tail\">END-OF-LONG-TRACE</div></body></html>\n"
    folder = os.path.dirname(os.path.abspath(output))
    if folder:
        os.makedirs(folder, exist_ok=True)
    with open(output, "w", encoding="utf-8") as handle:
        handle.write(head + padding + tail)
    print("Trace saved to " + output, file=sys.stderr)


if __name__ == "__main__":
    if sys.argv[1:] == ["agent", "stdio"]:
        MockHarness().run()
    elif sys.argv[1:] and sys.argv[1] == "login":
        print("Offline fixture: authentication is simulated. No credentials were used.")
    elif sys.argv[1:] and sys.argv[1] == "remote":
        remote_cli(sys.argv[2:])
    elif sys.argv[1:] and sys.argv[1] == "trace":
        trace_cli(sys.argv[2:])
    else:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
