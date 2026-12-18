# Agent-Modus (ACP) und IDE-Integration

Der Agent-Modus betreibt Crok als langlebigen Server, mit dem Clients über [ACP](https://agentclientprotocol.com) (JSON-RPC) sprechen. Nutzen Sie ihn aus IDEs, SDKs, Eval-Harnesses und eigenen Apps. Für einen einmaligen Prompt, der ausgibt und beendet, verwenden Sie stattdessen `crok -p` ([Headless-Modus](14-headless-mode.md)).

---

## Automatisierung und SDKs

Starten Sie für Skripte, CI, Evals und Agent-Server mit „Immer genehmigen“, damit Tools ohne interaktive Berechtigungsabfragen laufen. Deny-Regeln und Hooks gelten weiterhin.

```bash
# stdio (local process / many SDKs)
crok agent --always-approve stdio

# WebSocket server
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

Sie können „Immer genehmigen“ auch pro Sitzung bei `session/new` setzen:

```json
{
  "cwd": "/path/to/project",
  "mcpServers": [],
  "_meta": { "yoloMode": true }
}
```

Interaktive TUI-Benutzer belassen in der Regel den Standardmodus „Nachfragen“ (oder nutzen Auto). Siehe [Berechtigungen und Sicherheit](22-permissions-and-safety.md).

---

## Was ist ACP?

Das [Agent Client Protocol (ACP)](https://agentclientprotocol.com) legt fest, wie Clients über JSON-RPC mit Coding-Agents sprechen. Mit Crok deckt es ab:

- Sitzungen (erstellen, laden, fortsetzen)
- Prompts und gestreamte Antworten
- Updates zu Tool-Aufrufen
- Reasoning-/Gedanken-Streams
- Berechtigungsabfragen, wenn die Sitzung nicht auf „Immer genehmigen“ steht

---

## stdio-Transport

stdio ist der übliche lokale Integrationsweg. Der Agent spricht JSON-RPC über stdin und stdout:

```bash
crok agent --always-approve stdio
```

Typische Clients: IDE-Erweiterungen (Zed, Neovim, Emacs), eigene Tools und ACP-SDKs.

### Optionen

Agent-Optionen gelten für jeden Transport (`stdio`, `serve`, `headless`, `leader`). Sie stehen nach `agent` und vor dem Modusnamen. Modusspezifische Flags stehen nach dem Modus (zum Beispiel `serve --bind`).

```bash
crok agent --always-approve --model grok-4.6 stdio
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

| Flag | Beschreibung |
| ---- | ----------- |
| `-m, --model <MODEL>` | Modell-ID (zum Beispiel `grok-4.6`). |
| `--always-approve` | Ohne interaktive Berechtigungsabfragen für Tools ausführen. Alias: `--yolo`. |
| `--reauth` | Vor dem Start des Agents authentifizieren. |
| `--agent-profile <PATH>` | Ein Agent-Profil aus einer Datei laden. |
| `--leader` / `--no-leader` | Mit einem gemeinsamen Leader-Prozess verbinden oder einen lokalen Agent erzwingen. Wird ein Sandbox-Profil ungleich `off` angefordert, wird der Leader-Modus abgelehnt, damit Tools im Prozess bleiben (siehe [Sandbox-Modus](18-sandbox.md)). |

---

## Server-Modus

```bash
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

Clients verbinden sich über WebSocket und authentifizieren sich mit dem geheimen Token. Lassen Sie `--secret` weg, gibt der Agent beim Start ein generiertes Token aus; alternativ setzen Sie `CROK_AGENT_SECRET`. Der Prozess behält den Zustand über Neuverbindungen von Clients hinweg. Die Berechtigungen entsprechen den anderen Einstiegspunkten; siehe [Berechtigungen und Sicherheit](22-permissions-and-safety.md).

Das ist ein Server, den Sie selbst betreiben — die gehosteten Cloud-Sandboxes von Crok führen `crok agent serve` nicht aus.

---

## WebSocket-Relay

Um den Agent über das Internet zu erreichen, verbinden Sie den Agent mit einem Relay und richten Browser auf dasselbe Relay:

```bash
crok agent --always-approve headless --grok-ws-url wss://your-relay.example.com/ws
```

---

## Grundlagen des ACP-Protokolls

Die Kommunikation folgt dem JSON-RPC-2.0-Format. Ein typischer Sitzungslebenszyklus:

1. **Initialisieren** -- Der Client sendet `initialize` mit seinen Fähigkeiten
2. **Sitzung erstellen** -- Der Client sendet `session/new` mit dem Arbeitsverzeichnis
3. **Prompts senden** -- Der Client sendet `session/prompt` mit Benutzernachrichten
4. **Updates empfangen** -- Der Agent sendet `session/update`-Benachrichtigungen mit gestreamten Inhalten
5. **Berechtigungen behandeln** -- Der Agent kann die Genehmigung einer Tool-Ausführung anfordern (oder je nach Berechtigungsmodus erlauben bzw. ablehnen)

### Architektur

```
+------------------------------------------+
|           ACP Client                     |
|  (IDE, Editor, Custom Application)       |
+-------------------+----------------------+
                    | JSON-RPC over stdio
+-------------------v----------------------+
|           crok agent stdio               |
|                                          |
|  +---------+  +---------+  +---------+   |
|  | Session |  |  Tools  |  |   MCP   |   |
|  | Manager |  | Registry|  | Servers |   |
|  +---------+  +---------+  +---------+   |
+------------------------------------------+
```

---

## Streaming-Updates

ACP streamt strukturierte Ereignisse. Jede `session/update`-Benachrichtigung trägt ein Feld `sessionUpdate`, das den Update-Typ angibt:

| Wert von `sessionUpdate` | Beschreibung                                           |
| --------------------- | ----------------------------------------------------- |
| `agent_message_chunk` | Ein Stück des Antworttexts des Agents.                |
| `agent_thought_chunk` | Ein Stück des internen Reasonings des Agents.         |
| `tool_call`           | Ein neuer Tool-Aufruf (Titel, Art, Status, Eingabe).  |
| `tool_call_update`    | Ein Status- oder Ergebnis-Update für einen laufenden Tool-Aufruf. |
| `plan`                | Der Ausführungsplan des Agents.                       |

Jedes Update nennt seinen Typ, sodass ein Client eigene Bereiche für Reasoning, Tool-Aufrufe und Antworttext darstellen kann.

---

## Erweiterungsmethoden

Über das Basisprotokoll von ACP hinaus definiert Crok Erweiterungsmethoden unter dem Präfix `x.ai/` für Funktionen, die dem Basisprotokoll fehlen. Sie decken ab:

| Kategorie                  | Präfix               | Beispiele                                        |
| -------------------------- | -------------------- | ------------------------------------------------ |
| **Dateisystem**            | `x.ai/fs/*`          | `list`, `exists`, `read_file`, `write_file`      |
| **Git**                    | `x.ai/git/*`         | `status`, `stage`, `commit`, `diffs`, `discard`  |
| **Git Worktree**           | `x.ai/git/worktree/*`| `create`, `remove`, `apply`, `list`, `gc`        |
| **Suche**                  | `x.ai/search/*`      | `fuzzy/open`, `fuzzy/change`, `content`          |
| **Terminal**               | `x.ai/terminal/*`    | `create`, `kill`, `output`, `wait_for_exit`      |
| **Sitzungsverwaltung**     | `x.ai/session/*`     | `fork`, `resolve_local_for_worktree_resume`      |
| **Konversation und Verlauf** | `x.ai/*`           | `prompt_history`, `rewind/*`, `compact_conversation` |
| **Authentifizierung**      | `x.ai/auth/*`        | `get_url`, `submit_code`                         |
| **Feedback und Telemetrie** | `x.ai/*`            | `feedback`, `telemetry/*`                        |

Die Tabellen hier zeigen repräsentative Methoden je Kategorie. Der Satz `x.ai/*` ist spezifisch für dieses Harness und kann sich mit Releases erweitern; betrachten Sie ihn daher als nicht vollständig und ermitteln Sie die verfügbaren Methoden aus der `initialize`-Antwort des Agents.

### Benachrichtigungen (Agent an Client)

Der Agent sendet Push-Benachrichtigungen an Clients für Echtzeit-Updates:

| Benachrichtigung           | Beschreibung                         |
| -------------------------- | ------------------------------------ |
| `x.ai/search/fuzzy/status` | Update der Ergebnisse der Fuzzy-Suche |
| `x.ai/git/worktree/status` | Fortschritt beim Erstellen eines Worktrees |
| `x.ai/fs_notify`           | Benachrichtigung über Dateisystemänderungen |
| `x.ai/fs/index`            | Vollständiges Update des Dateiindex  |
| `x.ai/fs/index/delta`      | Inkrementelles Update des Dateiindex |
| `x.ai/session_notification`| Sitzungsspezifische Updates (Diff-Review, Retry-Status, Auto-Compact) |
| `x.ai/session/update`      | Sitzungs-Update (Tool-Aufrufe, Inhalt) |

---

## Sitzungs-Konfigurationsoptionen

Die Antworten von `session/new` und `session/load` enthalten eine typisierte Liste `configOptions` (Standard-ACP, keine `x.ai/`-Erweiterung). Ändern Sie eine laufende Option mit `session/set_config_option`.

| `configId` | Kategorie | Wirkung |
|------------|----------|--------|
| `model` | `model` | Wechselt das Sitzungsmodell (`allowed_models`, Chat-Gateway-Routing). Der Wert muss eine String-ID sein. |
| `reasoning_effort` | `thought_level` | Wendet den Aufwand auf das aktuelle Modell an, ohne das Modell zu wechseln (kein Umschreiben des Prompts, kein `allowed_models`-Gate). Der Wert muss eine String-ID sein (`minimal`, `low`, `medium`, `high`, `xhigh`). Wird mit einer Warnung verworfen, wenn das Modell `supportsReasoningEffort` nicht ankündigt. |

```json
{
  "sessionId": "…",
  "configId": "reasoning_effort",
  "value": { "value": "high" }
}
```

Die Antwort ist die **vollständige, aktualisierte** Optionsliste. Eine Sitzungsbenachrichtigung `config_option_update` spiegelt sie an jeden abonnierten Client. Im Leader-Modus liest der Proxy `configId: model` mit, damit der `default_model` jedes Clients synchron bleibt. Boolesche Werte werden abgelehnt; boolesche Optionen bereitzustellen ist noch nicht implementiert.

---

## Sitzungs-`_meta`-Optionen

Optionale Felder bei `session/new`:

| Feld | Beschreibung |
| ----- | ----------- |
| `rules` | Zusätzliche Regeln, die an den System-Prompt angehängt werden. |
| `systemPromptOverride` | Ersatz-System-Prompt. |
| `agentProfile` | Name eines Agent-Profils oder JSON-Objekt. |
| `yoloMode` | Bei `true` „Immer genehmigen“ für diese Sitzung. |
| `autoMode` | Bei `true` der Auto-Berechtigungsmodus für diese Sitzung. Wird verdrängt, wenn „Immer genehmigen“ bereits aktiv ist. |

```json
{
  "cwd": "/path/to/project",
  "mcpServers": [],
  "_meta": { "yoloMode": true }
}
```

---

## ACP-SDKs

Offizielle SDK-Bibliotheken sind für mehrere Sprachen verfügbar:

| Sprache    | Paket                                                                                    |
| ---------- | ---------------------------------------------------------------------------------------- |
| TypeScript | [`@agentclientprotocol/sdk`](https://www.npmjs.com/package/@agentclientprotocol/sdk)     |
| Rust       | [`agent-client-protocol`](https://crates.io/crates/agent-client-protocol)                |
| Python     | [`agent-client-protocol-python`](https://github.com/PsiACE/agent-client-protocol-python) |
| Go         | [`acp-go-sdk`](https://github.com/coder/acp-go-sdk)                                     |
| Kotlin     | [`acp`](https://github.com/agentclientprotocol/kotlin-sdk)                               |

---

## Kompatible Clients

| Client                                                   | Status      |
| -------------------------------------------------------- | ----------- |
| [Zed](https://zed.dev/docs/ai/external-agents)           | Unterstützt |
| [Neovim](https://neovim.io) (CodeCompanion, avante.nvim) | Unterstützt |
| [Emacs](https://github.com/xenodium/agent-shell)         | Unterstützt |
| [marimo notebook](https://github.com/marimo-team/marimo) | Unterstützt |
| JetBrains                                                | Demnächst   |

---

## Integrationsbeispiel: ein TypeScript-ACP-Client

```typescript
import { spawn, ChildProcess } from "child_process";
import * as readline from "readline";

class CrokACPChat {
  private proc!: ChildProcess;
  private sessionId!: string;
  private rl!: readline.Interface;

  constructor(private cwd = ".") {}

  async init() {
    this.proc = spawn("crok", ["agent", "--always-approve", "stdio"]);
    this.rl = readline.createInterface({ input: this.proc.stdout! });

    await this.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: true, writeTextFile: true },
        terminal: true,
      },
    });

    const { sessionId } = await this.request("session/new", {
      cwd: this.cwd,
      mcpServers: [],
      _meta: { yoloMode: true },
    });
    this.sessionId = sessionId;
    return this;
  }

  private async request(method: string, params: any): Promise<any> {
    return new Promise((resolve) => {
      const msg = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
      this.proc.stdin!.write(msg + "\n");

      this.rl.once("line", (line) => {
        resolve(JSON.parse(line).result || {});
      });
    });
  }

  async *streamPrompt(text: string) {
    const msg = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "session/prompt",
      params: {
        sessionId: this.sessionId,
        prompt: [{ type: "text", text }],
      },
    });
    this.proc.stdin!.write(msg + "\n");

    for await (const line of this.rl) {
      const data = JSON.parse(line);

      if (data.method === "session/update") {
        const update = data.params.update;
        yield update; // { sessionUpdate, content, title, ... }
      } else if (data.result) {
        break; // Final response
      }
    }
  }
}

// Usage
const client = await new CrokACPChat(".").init();

for await (const update of client.streamPrompt("List the files in this project")) {
  switch (update.sessionUpdate) {
    case "agent_message_chunk":
      process.stdout.write(update.content?.text || "");
      break;
    case "agent_thought_chunk":
      console.log(`\n[Thinking: ${update.content?.text}]`);
      break;
    case "tool_call":
      console.log(`\n[Tool: ${update.title}]`);
      break;
  }
}
```

---

## Ressourcen

- [ACP-Spezifikation](https://agentclientprotocol.com/protocol/prompt-turn)
- [Einführung in das Protokoll](https://agentclientprotocol.com/overview/introduction)
