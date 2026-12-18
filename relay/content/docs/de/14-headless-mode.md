# Headless-Modus und Scripting

Der Headless-Modus führt Crok nicht interaktiv von der Kommandozeile aus. Er nimmt einen einzelnen Prompt entgegen, führt ihn mit vollem Tool-Zugriff aus und gibt das Ergebnis zurück. Nutzen Sie ihn, um Aufgaben zu automatisieren, Workflows zu skripten, Integrationen zu bauen und Ausgaben programmatisch auszuwerten.

---

## Grundlegende Verwendung

Wird ein Prompt nicht interaktiv übergeben, startet der Headless-Modus. Am gebräuchlichsten ist das Flag `-p` (Kurzform von `--single`); auch `--prompt-json` und `--prompt-file` lösen ihn aus:

```bash
crok -p "Your prompt here"
```

Crok verarbeitet den Prompt, führt alle nötigen Tools aus und gibt das Ergebnis auf stdout aus. Der Prozess beendet sich, wenn die Antwort vollständig ist.

---

## Kommandozeilenoptionen

| Flag                    | Beschreibung                                          |
| ----------------------- | ----------------------------------------------------- |
| `-p, --single <PROMPT>` | Der zu sendende Prompt (oder verwenden Sie `--prompt-json` / `--prompt-file`) |
| `-m, --model <MODEL>`   | Zu verwendendes Modell (z. B. `grok-4.6`)             |
| `-s, --session-id <ID>` | Erstellt eine **neue** Sitzung mit dieser **UUID** (Fehler bei ungültiger UUID oder wenn sie im Zielverzeichnis der Sitzungen bereits verwendet wird; setzt nicht fort, verwenden Sie `-r`/`-c`) |
| `--fork-session`        | Mit `-r`/`-c` in eine neue Sitzungs-ID verzweigen, statt an die ursprüngliche anzuhängen |
| `-r, --resume <ID_OR_TITLE>` | Setzt eine bestehende Sitzung über die ID fort, oder über den Titel für das aktuelle Verzeichnis, ohne Beachtung der Groß-/Kleinschreibung (ein einziger manuell umbenannter Treffer gewinnt unter Duplikaten; verbleibende Duplikate führen zu einem Fehler mit ihren IDs; UUID-förmige Werte nehmen immer den ID-Pfad; Skripte sollten IDs bevorzugen) |
| `-c, --continue`        | Setzt die letzte Sitzung im aktuellen Verzeichnis fort |
| `--cwd <PATH>`          | Arbeitsverzeichnis festlegen                          |
| `--output-format <FMT>` | Ausgabeformat: `plain`, `json`, `streaming-json`, `streaming-messages-json` |
| `--include-partial-messages` | Gibt rohe `stream_event`-Deltas aus. Wirkt nur bei `--output-format streaming-messages-json`; sonst (mit einer Warnung) ignoriert. |
| `--yolo`                | Alle Tool-Ausführungen automatisch genehmigen         |
| `--rules <TEXT>`        | Eigene Regeln für den System-Prompt                   |
| `--tools <TOOLS>`       | Allowlist eingebauter Tools (kommagetrennt). MCP-Meta-Tools bleiben verfügbar, sofern sie nicht verweigert werden. Nur Headless. |
| `--disallowed-tools <TOOLS>` | Denylist eingebauter Tools, die entfernt werden (kommagetrennt). Unterstützt `Agent`-Einträge. Nur Headless. |
| `--max-turns <N>`       | Maximale Anzahl agentischer Turns vor dem Stopp. Nur Headless. |
| `--reasoning-effort` / `--effort <LEVEL>` | Reasoning-Aufwand für Reasoning-Modelle. Kanonische Stufen: `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` (jeweils eine eigene Stufe; ein Modell akzeptiert nur die Stufen, die sein Menü anbietet). Akzeptiert auch modellspezifische Menüoptions-IDs (z. B. `deep` → zugeordneter Wire-Wert), wie `/effort`. Funktioniert in der TUI und im Headless-Modus. |
| `--permission-mode <MODE>` | Berechtigungsmodus. `bypassPermissions` aktiviert „Immer genehmigen“ (siehe [Berechtigungen und Sicherheit](22-permissions-and-safety.md#permission-modes)); für „standardmäßig verweigern“ verwenden Sie `defaultMode` in `.claude/settings.json`. |
| `--allow <RULE>`        | Erlaubnisregel mit Glob-Mustern (wiederholbar). Funktioniert in der TUI und im Headless-Modus. |
| `--deny <RULE>`         | Verbotsregel mit Glob-Mustern (wiederholbar). Funktioniert in der TUI und im Headless-Modus. |
| `--prompt-json <JSON>`  | Prompt als JSON-Inhaltsblöcke                         |
| `--prompt-file <PATH>`  | Prompt aus einer Datei                                |
| `--verbatim`            | Prompt genau wie angegeben senden                     |
| `--no-auto-update`      | Update-Prüfungen für diese Sitzung deaktivieren       |
| `--sandbox <PROFILE>`   | Sandbox-Profil für den Zugriff auf Dateisystem/Netzwerk |

> **Hinweis:** `--tools`, `--disallowed-tools`, `--max-turns` und `--agents` sind reine Headless-Flags. Werden sie in der interaktiven TUI verwendet, wird eine Warnung ausgegeben und das Flag ignoriert. `--reasoning-effort`/`--effort`, `--permission-mode`, `--allow` und `--deny` funktionieren in beiden Modi. Weitere Flags (Agents und Worktrees) finden Sie unter [Weitere Headless-Flags](#additional-headless-flags).

### Tool-Filterung

Verwenden Sie `--tools`, um den Agent auf eine ausdrückliche Menge von Tools zu beschränken (Allowlist), oder `--disallowed-tools`, um bestimmte Tools aus der Standardmenge zu entfernen (Denylist). Beide akzeptieren kommagetrennte Tool-Namen.

Tool-Namen sind interne Tool-IDs (z. B. heißt das Shell-Tool `run_terminal_cmd`, nicht `bash`).

```bash
# Only allow read-only tools
crok -p "Explain this codebase" --tools "read_file,grep,list_dir"

# Remove web access and file editing
crok -p "Review this code" --disallowed-tools "web_search,web_fetch,search_replace"

# Remove shell access
crok -p "Review this code" --disallowed-tools "run_terminal_cmd"
```

`--disallowed-tools` unterstützt auch spezielle `Agent`-Einträge, um das Starten von Subagents zu steuern:

| Eintrag                | Wirkung                                 |
| ---------------------- | --------------------------------------- |
| `Agent`                | Blockiert jedes Starten von Subagents   |
| `Agent(explore)`       | Blockiert nur den Subagent-Typ `explore` |
| `Agent(explore, plan)` | Blockiert mehrere bestimmte Typen       |

```bash
# Prevent the agent from spawning any subagents
crok -p "Fix this bug" --disallowed-tools "Agent"

# Block only the explore subagent
crok -p "Refactor this module" --disallowed-tools "Agent(explore)"
```

`--tools` bewahrt die Injektionsrichtlinie des gewählten Agent-Profils: Standardprofile injizieren aktivierte optionale Tools, bevor die Allowlist angewendet wird, während kuratierte Profile strikt bleiben. Das endgültige Toolset behält die angeforderten Tools plus die stets aktiven MCP-Meta-Tools. Sind beide Flags vorhanden, gewinnt `--disallowed-tools`.

### Berechtigungsregeln (`--allow` / `--deny`)

Berechtigungsregeln steuern, ob bestimmte Tool-Aufrufe automatisch genehmigt, verweigert oder vom Benutzer bestätigt werden müssen. Anders als `--disallowed-tools` (das Tools vollständig entfernt) lassen Berechtigungsregeln Tools verfügbar, steuern aber ihre Ausführung.

Regeln verwenden die Syntax `ToolPrefix(glob_pattern)`:

| Präfix        | Was es steuert                     |
| ------------- | ---------------------------------- |
| `Bash(...)`   | Ausführung von Shell-Befehlen      |
| `Edit(...)`   | Dateien bearbeiten (Pfad-Glob)     |
| `Write(...)`  | Dateien schreiben (Pfad-Glob)      |
| `Read(...)`   | Dateien lesen (Pfad-Glob)          |
| `Grep(...)`   | Suchvorgänge (Pfad-Glob)           |
| `WebFetch(...)` | URL-Abrufe (Glob oder `domain:host`) |
| `MCPTool(...)` | Aufrufe von MCP-Tools             |

Bei Pfadregeln (`Read`, `Edit`, `Write`, `Grep`) ist `*` ein Wildcard auf einer Ebene und `**` rekursiv. Bei `Bash`-Regeln trifft `*` beliebige Zeichen einschließlich Leerzeichen. Ein bloßes Präfix ohne Klammern trifft alle Aufrufe dieses Typs, und `Bash(cmd:*)` entspricht dem Präfix-Abgleich auf `cmd`. Die vollständige Abgleichssemantik finden Sie in [22-permissions-and-safety.md](22-permissions-and-safety.md#rule-matching-reference).

```bash
# Deny shell commands matching "rm*"
crok -p "Clean up this project" --deny "Bash(rm*)"

# Allow npm commands, deny sudo
crok -p "Set up the project" --allow "Bash(npm*)" --deny "Bash(sudo*)"

# Allow all bash commands (auto-approve without prompting)
crok -p "Build the project" --allow "Bash"
```

`--allow` und `--deny` können wiederholt werden. Verbotsregeln haben Vorrang vor Erlaubnisregeln.

---

## Ausgabeformate

Der Headless-Modus unterstützt vier Ausgabeformate, gewählt mit `--output-format`.

### plain (Standard)

Menschenlesbarer Text, geeignet für die direkte Anzeige oder zum Weiterleiten per Pipe:

```
Here's a summary of the codebase...
```

### json

Ein einzelnes JSON-Objekt, das ausgegeben wird, nachdem die Antwort abgeschlossen ist: Antworttext,
Stoppgrund, Sitzungs-ID, Anfrage-ID (plus `thought`, wenn Reasoning vorhanden ist).
Hat der Prompt das Modell erreicht, trägt dasselbe Objekt auch die Verbrauchsfelder
(`usage`, `num_turns`, `modelUsage`, Kosten). `stopReason` ist das snake_case-
ACP-/Messages-Token (`end_turn`, `max_tokens`, …).

```json
{
  "text": "Here's a summary of the codebase...",
  "stopReason": "end_turn",
  "sessionId": "abc123",
  "requestId": "xyz789",
  "num_turns": 7,
  "usage": {
    "input_tokens": 7210,
    "cache_read_input_tokens": 41000,
    "cache_creation_input_tokens": 0,
    "output_tokens": 1893,
    "reasoning_tokens": 412,
    "total_tokens": 50103
  },
  "modelUsage": {
    "grok-4.6": {
      "inputTokens": 7210,
      "outputTokens": 1893,
      "cacheReadInputTokens": 41000,
      "modelCalls": 7,
      "costUSD": 0.01268905
    }
  },
  "total_cost_usd": 0.01268905,
  "total_cost_usd_ticks": 126890500
}
```

Hinweise zur Nutzung:

- `usage` summiert die Tokens für den Prompt, einschließlich Subagents, die
  vor dem Ende des Turns fertig wurden (auch unter ihren eigenen `modelUsage`-Schlüsseln). Kompaktierung und
  andere Aufrufe von Nebenmodellen sind ausgeschlossen.
- **Richtlinie für Token-Felder (Headless-Ergebnis / `end` / Fehler-Verbrauch):**
  - `usage.input_tokens` und `modelUsage.*.inputTokens` sind **nur nicht zwischengespeichert**.
  - `cache_read_input_tokens` / `cacheReadInputTokens` sind Cache-Treffer.
  - `total_tokens` ist die vollständige Eingabe + Ausgabe (enthält beide Cache-Bereiche):
    `total_tokens = input_tokens + cache_read_input_tokens + cache_creation_input_tokens + output_tokens`.
  - ACP `_meta.usage.inputTokens` (PromptUsage) ist weiterhin die **vollständige** Prompt-
    Summe; nur der Headless-Projektor zieht den Cache ab. Bevorzugen Sie die Headless-Felder
    für Verbrauchsautomatisierung.
- `num_turns` zählt Modellrunden des Haupt-Agents, die im Prompt-Ledger erfasst sind
  (Runden der Tool-Schleife, die Nutzung gemeldet haben). Sampler-Aufrufe von Subagents
  erhöhen es nicht. Aufrufzahlen pro Modell (einschließlich Subagents) bleiben in
  `modelUsage.*.modelCalls`. Das ist dieselbe Zählerfamilie wie bei `--max-turns`,
  keine Garantie für exakte Gleichheit, wenn Runden keine Nutzung melden oder auf Gates treffen.
- `total_cost_usd` erscheint nur, wenn der Server **vollständige** Kosten gemeldet hat.
  Fehlt es, heißt das nicht gemeldet oder unvollständig, nie kostenlos. Kosten werden derzeit
  für API-Schlüssel-Verkehr gestempelt; Pool-/OAuth-Pfade lassen sie oft weg, bis der Server
  Kosten stempelt. Fehlten bei einigen Aufrufen Kosten, ist `cost_is_partial` wahr, und
  **alle** Kosten-Floats werden weggelassen (`total_cost_usd` und jedes
  `modelUsage.*.costUSD`), damit Konsumenten Modellzeilen nicht zu einer falschen
  vollständigen Rechnung addieren können.
- Ein Anbieter, der keine Kosten meldet (alle außer xAI und OpenRouter, Abonnement-
  Pläne eingeschlossen), wird zum Standard-API-Preis des Modells bewertet, und das Ergebnis
  trägt dann `cost_is_estimated: true` neben `total_cost_usd`. Ein Aufruf eines
  Modells ohne bekannten API-Preis zählt als Aufruf ohne Kosten.
- `total_cost_usd_ticks` ist derselbe Wert in exakten ganzzahligen Ticks
  (1 USD = 10^10 Ticks) und erscheint unter denselben Bedingungen. Nutzen Sie ihn für den
  Abgleich der Abrechnung: Die Summe der Ticks pro Aufruf stimmt exakt mit dem Nutzungsexport des Servers
  überein, was Dollar-Floats nicht garantieren können.
- Konnte die Nutzung von Subagents nicht angewendet werden, war die Nutzung verschachtelter Subagents unvollständig
  oder lief das Abfließen im Erfolgspfad in einen Timeout (bis zu 120 s im Turn-Task),
  ist `usage_is_incomplete` wahr, und Kosten-Floats werden auf dieselbe Weise weggelassen
  (Token-Summen können Subagents zu niedrig zählen). Abbruch-Snapshots entstehen ohne dieses lange
  Abfließen und markieren unvollständig, solange Subagents noch laufen. Unvollständig ohne
  erfasste Tokens gibt nur `usage_is_incomplete` aus (kein `usage`-Objekt mit Nullen).
- Ein Prompt, der das Modell nie erreicht hat, lässt die Verbrauchsfelder weg.

Das Feld `sessionId` ist nützlich, um die Konversation später fortzusetzen.

Bei einem Fehler gibt Crok ein Fehlerobjekt aus (Prozess beendet mit Exit-Code ungleich null). Fehler auf Prompt-Ebene
können auch eingefrorene Verbrauchsfelder enthalten, wenn Nutzung erfasst wurde:

```json
{"type":"error","message":"Couldn't start session: ..."}
```

### streaming-json

Zeilengetrenntes JSON, ein mit `type` markiertes Objekt pro Zeile, abgeleitet aus den ACP-Sitzungs-Updates des Agents. Die Namen der Blattfelder (`toolCallId`, `kind`, `rawInput`, `rawOutput`) folgen ACP; `toolName` und die Zeile `usage` sind Ergänzungen von xAI. Verarbeiten Sie es, indem Sie nach `type` verzweigen.

```json
{"type":"thought","data":"Analyzing the directory structure..."}
{"type":"tool_call","toolCallId":"call_1","title":"Read","kind":"read","status":"in_progress","toolName":"read_file","rawInput":{"path":"src/main.rs"},"content":[],"locations":[]}
{"type":"tool_call_update","toolCallId":"call_1","status":"completed","content":[],"rawOutput":{"lines":42},"locations":[]}
{"type":"text","data":"Here's a summary"}
{"type":"usage","messageId":"resp_1","stopReason":"end_turn","usage":{"input_tokens":812,"output_tokens":45,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"reasoning_tokens":0},"signature":"..."}
{"type":"end","stopReason":"end_turn","sessionId":"abc123","requestId":"xyz789","usage":{...},"num_turns":7,"modelUsage":{...}}
```

Ereignistypen:

| Typ                | Beschreibung                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `text`             | Ein Stück des Antworttexts des Agents                                                         |
| `thought`          | Internes Reasoning (Denk-Tokens)                                                              |
| `tool_call`        | Ein Tool-Aufruf, den der Agent gestartet hat (`toolCallId`, `toolName`, `kind`, `status`, `rawInput`, `content`, `locations`) |
| `tool_call_update` | Fortschritt oder Ergebnis eines Tool-Aufrufs (`status`, `rawOutput`, `content`, `locations`)  |
| `usage`            | Grenze pro Antwort (`messageId`, `stopReason`, `usage`, `signature`), eine pro Modellantwort  |
| `plan`             | Der aktuelle Plan des Agents (`entries`)                                                      |
| `available_commands` | Listen der Tools und Slash-Befehle (`tools`, `commands`)                                    |
| `end`              | Abschließendes Ereignis mit Metadaten und, wenn verfügbar, Verbrauchsfeldern                  |
| `error`            | Ein Fehler ist aufgetreten (trägt `message` und gegebenenfalls Verbrauchsfelder)              |

`end` ist immer das letzte Ereignis. Verbrauchsfelder bei `end` entsprechen der Form des json-Objekts
(snake_case, nicht zwischengespeichertes `input_tokens`, sichere Kosten-Floats). `end.stopReason`
ist der Stoppgrund des Turns in snake_case (`end_turn`, `max_tokens`,
`max_turn_requests`, `refusal`, `cancelled`); der wörtliche Grund des Anbieters pro Antwort
(z. B. `tool_use`, `pause_turn`) steht im `stopReason` der Zeile `usage`.
`message_id`/`stopReason`/`signature` pro Antwort werden beim Messages-
API-Backend befüllt; andere Backends melden, was sie tragen.

Crok kann außerdem Ereignisse `max_turns_reached` und `auto_compact_*` ausgeben; betrachten Sie die Liste als nicht vollständig und verzweigen Sie nach `type`.

### streaming-messages-json

Zeilengetrenntes JSON im Wire-Format `stream-json` der Messages API. Die datentragende Oberfläche entspricht exakt der Messages-Form. Dazu gehören die Bodies der Nachrichten `assistant`/`user`, `usage`, `tool_use`/`tool_result`, die Inline-Websuche, `stop_reason` und die Ereignis-Rahmung von `--include-partial-messages`. Ein Konsument, der Nachrichten rekonstruiert, Verbrauch liest oder Fehler erkennt, funktioniert ohne Änderungen.

Die Zeilen `system`/`init` und das abschließende `result` tragen Metadaten. Crok gibt die Felder aus, für die es echte Daten hat, und lässt reine Platzhalterfelder weg, die es nicht füllen kann, statt sie mit Nullen aufzufüllen. Dadurch bestehen diese beiden Zeilen möglicherweise keine strikte Schema-Validierung für `init`/`result`. Die einzelnen Felder sind unten aufgeführt. Lesen Sie die Hinweise zur Treue, bevor Sie ein einzelnes Feld als maßgeblich behandeln. Für einen sauberen xAI-nativen Stream ohne Platzhalterform verwenden Sie `streaming-json`.

Der Stream beginnt mit einer Zeile `system`/`init`, dann folgen `assistant`-Nachrichten, deren `message.content[]` Blöcke `text`, `thinking` und `tool_use` enthält, `user`-Nachrichten mit `tool_result`-Blöcken und ein abschließendes `result`:

```json
{"type":"system","subtype":"init","session_id":"abc123","apiKeySource":"user","model":"grok-4.6","cwd":"/repo","permissionMode":"default","tools":["read_file","bash"],"slash_commands":["review"],"mcp_servers":[{"name":"linear","status":"connected"}],"skills":[],"uuid":"..."}
{"type":"assistant","message":{"id":"msg_0","type":"message","role":"assistant","model":"grok-4.6","content":[{"type":"text","text":"Let me read the file."},{"type":"tool_use","id":"call_1","name":"read_file","input":{"path":"src/main.rs"}}],"stop_reason":"tool_use","stop_sequence":null,"usage":{...}},"parent_tool_use_id":null,"session_id":"abc123","uuid":"..."}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_1","content":"fn main() {}","is_error":false}]},"parent_tool_use_id":null,"session_id":"abc123","uuid":"..."}
{"type":"result","subtype":"success","is_error":false,"duration_ms":0,"duration_api_ms":0,"num_turns":7,"result":"Here's a summary...","stop_reason":"end_turn","total_cost_usd":0.0127,"usage":{"input_tokens":812,"output_tokens":210,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"server_tool_use":{"web_search_requests":0}},"modelUsage":{},"session_id":"abc123","uuid":"..."}
```

Nachrichtentypen:

| Typ         | Beschreibung                                                             |
| ----------- | ---------------------------------------------------------------------- |
| `system`    | Sitzungs-Präambel (`subtype: "init"`) mit Modell, cwd, Berechtigungsmodus, Tools, Slash-Befehlen und MCP-Servern. `subtype: "compact_boundary"` markiert eine automatische Kompaktierung |
| `assistant` | Eine Modellnachricht; `message.content[]` enthält `text`/`thinking`/`tool_use`, dazu `server_tool_use`/`web_search_tool_result` für die Inline-Backend-Websuche |
| `user`      | Tool-Ergebnisse, als `tool_result`-Blöcke in `message.content[]`         |
| `result`    | Abschließende Nachricht mit Endtext, Stoppgrund und Verbrauchsfeldern   |

Die Nachrichten `assistant` und `user` tragen `session_id`, `uuid` und `parent_tool_use_id` (`null` für die Hauptkonversation). Die Zeilen `system`/`init` und das abschließende `result` tragen `session_id` und `uuid`, aber kein `parent_tool_use_id`.

Die `uuid` jeder Zeile wird pro ausgegebener Zeile neu erzeugt. Sie ist keine Anbieter-, Nachrichten- oder Ereignis-ID und kein Korrelationsschlüssel. Sie stimmt nicht mit der `message.id` des Anbieters überein (dieser Wert steht in `assistant.message.id`). Sie ist pro Zeile eindeutig, auch bei Zeilen, die dieselbe Nachricht beschreiben, und trägt keine zeilen- oder laufübergreifende Identität. Verwenden Sie sie nicht zum Korrelieren oder Deduplizieren.

Text- und Reasoning-Stücke werden pro Modellantwort zu einer Assistentennachricht gruppiert. Die parallelen `tool_result`-Blöcke einer Antwort werden zu einer einzigen `user`-Nachricht gruppiert. `result.result` ist der Text der letzten Assistentennachricht. Eine Modellantwort, die keine Inhaltsblöcke erzeugt, gibt im Standardmodus keine `assistant`-Zeile aus. Nur `--include-partial-messages` macht eine solche Antwort sichtbar, als ihren leeren Rahmen `message_start` … `message_stop`.

Bei `init` ist `skills` live. Es listet die vom Benutzer aufrufbaren Skill-Namen der Sitzung, eine Teilmenge von `slash_commands`, die aus den angebotenen Befehlen der Sitzung stammt, oder `[]`, wenn die Sitzung keine Skills anbietet. Die Zeile `init` wird einmal ausgegeben, auf die erste Ausgabezeile verschoben, damit sie die angebotenen `tools`, `slash_commands` und `skills` der Sitzung erfasst. Das Messages-Schema definiert kein zweites `init`, daher wird eine Befehlsliste, die sich nach Beginn des Streamings ändert, nicht erneut angekündigt.

Die anderen `init`-Felder tragen echte Daten:

- `apiKeySource` ist `user` bei API-Schlüssel-Authentifizierung und sonst `oauth`. Crok unterscheidet die Quellen `project`, `org` und `temporary` des Schemas nicht.
- `permissionMode` ist der wirksame Headless-Modus, abgebildet auf die Messages-Enumeration: der Wert von `--permission-mode`, oder `bypassPermissions` bei `--yolo`, sonst `default`. Modi nur für Crok wie `auto` werden zu `default` zusammengefasst.
- `mcp_servers[].status` ist ein Snapshot von `x.ai/mcp/list`, nur für `streaming-messages-json` ausgegeben: `connected`, `failed`, `needs-auth`, `pending` oder `disabled`. Server, die noch den Handshake durchlaufen, sind `pending`. `disabled` wird erst gestempelt, nachdem die Sitzung `sessionMcpResolved` meldet; eine nicht aufgelöste Listenzeile ist `pending`, auch wenn `enabled` noch false ist. Der Snapshot wartet nicht auf die Blocking-Startschonfrist; diese gilt weiterhin für das Toolset des Prompts. Andere Ausgabeformate lassen das Array weg und rufen `x.ai/mcp/list` nicht auf.

Crok lässt die reinen Platzhalter-Felder von `init` aus dem Schema weg, für die es keine Daten hat, statt Dummy-Werte auszugeben: `claude_code_version`, `output_style` und `plugins`.

`result` enthält `duration_ms`, `duration_api_ms`, `num_turns`, `stop_reason`, `total_cost_usd`, `usage` (Form `message.usage` der Messages API) und `modelUsage`. Bei den Fehler-Subtypen enthält es außerdem `errors[]`. Crok lässt das stets leere `permission_denials` des Schemas weg, weil es keine Berechtigungsverweigerungen sammelt. `structured_output` (mit `--json-schema`) ist snake_case und entspricht dem Schema.

`model` erscheint bei `init` und in jedem `assistant`-Frame. Es ist die echte Modell-ID, wenn bekannt, und der wörtliche Wert `"unknown"` nur, wenn zum Zeitpunkt der Ausgabe kein Modell bekannt ist.

Das `stop_sequence` des Assistenten-Frames ist durchgängig verdrahtet. Es trägt die zutreffende Stoppsequenz des Anbieters, wenn das Modell bei einer konfigurierten angehalten hat (`stop_reason: "stop_sequence"`), und ist bei jedem anderen Stoppgrund und Backend `null`. In der Rahmung von `--include-partial-messages` steht die zutreffende Sequenz sowohl im geleerten `assistant`-Frame als auch im partiellen `message_delta.stop_sequence`, sodass eine partielle Rekonstruktion dem Frame entspricht. Nur das partielle `message_start.stop_sequence` bleibt `null`, weil die zutreffende Sequenz beim Öffnen der Nachricht nicht bekannt ist.

Die ausgegebenen Fehler-Subtypen sind `error_max_turns`, `error_during_execution` und `error_max_structured_output_retries`. Der Subtyp `error_max_budget_usd` des Schemas wird nie ausgegeben, weil crok keine Budget-Funktion hat.

`result.usage` meldet die Form `message.usage` der Messages API mit drei disjunkten Token-Bereichen: `input_tokens` (nicht zwischengespeichert), `cache_read_input_tokens` und `cache_creation_input_tokens`. Crok leitet diese aus dem aggregierten Ledger des Turns ab, umgeformt in diese Bereiche. Das Cache-Anlegen von Subagents ist in `cache_creation_input_tokens` enthalten. Das aggregierte Ledger führt es als eigenen Bereich, sodass es nicht mehr in `input_tokens` einfließt.

`result.usage` gibt immer numerische Bereiche aus, auch wenn Daten fehlen. Das passiert, wenn das Nutzungs-Ledger des Turns unvollständig ist (dieselbe Bedingung, die `usage_is_incomplete` im Format `json` sichtbar macht) oder wenn gar kein aggregiertes Ledger den Reducer erreicht hat. Jeder Bereich, den crok nicht erklären kann, fällt auf `0` zurück, weil das Schema der Messages API keine Markierung für unvollständige oder fehlende Nutzung kennt. Der Reducer schreibt in beiden Fällen eine Warnung auf stderr. Lesen Sie ein `usage` mit lauter Nullen hier als „unbekannt“, nicht als „kostenlos“.

Der verschachtelte Zähler `server_tool_use` wird befüllt. `web_search_requests` ist die Anzahl der in diesem Lauf ausgegebenen *erfolgreichen* Backend-Websuchen. Fehlgeschlagene Suchen und Aktionen `WebSearch` ohne Suche wie open_page sind ausgeschlossen, passend zur Messages API, die fehlerhafte Suchen nicht abrechnet. Eine fehlgeschlagene Backend-Suche gibt weiterhin ein `web_search_tool_result` in der Fehlerform aus (`content.type: "web_search_tool_result_error"`), wird aber nicht gezählt. Ihr `error_code` ist ein fester Platzhalter `"unavailable"`, kein vom Backend weitergereichter Code. Einen Schlüssel `web_fetch_requests` gibt es nicht, weil crok kein serverseitiges `web_fetch` hat, daher wird der Platzhalter weggelassen.

Die Backend-Websuche ist inline. Sie wird in denselben `assistant`-Frame wie der umgebende Text gefaltet. Der Frame trägt einen Block `server_tool_use` (`name: "web_search"`, `input.query`), unmittelbar gefolgt von einem Block `web_search_tool_result`. Die `tool_use_id` dieses Ergebnisblocks entspricht der `server_tool_use.id`, und sein `content` ist ein Array von Treffern `web_search_result` aus `{type, url, title}`. Das entspricht der Inline-Server-Tool-Form der Messages API, statt die Antwort auf mehrere Frames aufzuteilen.

X-Suche und Code-Interpreter sind eine dokumentierte Abweichung. Sie bleiben generisch und erscheinen als Client-Block `tool_use` plus ein `user`-`tool_result`, weil die Messages API für sie keinen Inline-Blocktyp definiert. Jedes andere Client-Tool behält ebenso die Aufteilung in `tool_use`/`tool_result`.

`--include-partial-messages` gibt die rohe Ereignis-Rahmung aus, sodass ein Konsument jede Nachricht mit dem Streaming-Akkumulator der Messages API rekonstruieren kann. Die Rahmung besteht aus `message_start`, `content_block_start`/`content_block_delta`/`content_block_stop`, `message_delta` und `message_stop`. Sie trägt die strukturellen Ereignisse, die ein Akkumulator braucht. Die Deltas sind gröber als das Token-genaue Streaming der Messages API: Die Tool-Eingabe kommt als einzelnes `input_json_delta`, und `citations_delta` wird nie erzeugt (siehe unten). Das Ergebnis ist eine getreue Rekonstruktion jeder Nachricht statt einer Wiedergabe Token für Token.

Beim Messages-API-Backend ist die Rahmung getreu. `message_start` trägt die echte `message.id` des Anbieters und die eingabeseitige `usage`. Ein Denkblock gibt sein `signature_delta` der Reihe nach aus, vor dem `content_block_stop` des Blocks. Die Eingabeseite von `message_start.usage` meldet alle drei beim Öffnen der Nachricht bekannten Prompt-seitigen Bereiche: `input_tokens` (der nicht zwischengespeicherte Anteil), `cache_read_input_tokens` und `cache_creation_input_tokens`. Ein Cache-Treffer ist daher bei `message_start` sichtbar, statt erst später bei `message_delta`/`result` aufzutauchen. `output_tokens` startet dort mit `0` und wird bei `message_delta` finalisiert. Eine Antwort, die beginnt, aber keinen Inhalt erzeugt, gibt weiterhin den Rahmen `message_start` … `message_stop` ohne Inhaltsblöcke aus.

Manche Backends liefern Metadaten pro Antwort erst am Ende des Turns. Diese Backends fallen auf eine synthetisierte `message_start.id` und eine mit Nullen vorbelegte Eingabe-`usage` zurück. Sie verschieben die Reasoning-`signature` auf die letzte `assistant`-Zeile, die in diesem Fall maßgeblich ist.

Die Tool-Aufruf-Eingabe wird als einzelnes `input_json_delta` mit dem vollständigen Argumenten-JSON ausgegeben, gefolgt von `content_block_stop`. Es ist keine Folge von Token-Fragmenten. Das ist eine bewusste Abweichung vom inkrementellen `partial_json`-Streaming der Messages API. Der ACP-Tool-Aufruf-Pfad von Crok liefert jeden Tool-Aufruf als ein validiertes JSON-Objekt, sobald die Argumente vollständig geparst sind, daher ist ein einzelnes Delta die zutreffende Darstellung. Ein Konsument, der `partial_json` verkettet, setzt in beiden Fällen dasselbe Objekt zusammen. Das `input.query` des Blocks `server_tool_use` der Backend-Websuche wird genauso ausgegeben, als ein `input_json_delta`.

Das `citations_delta` der Messages API trägt Inline-Zitate für zitierte Textspannen, etwa aus der Websuche. Dieser Stream erzeugt es nicht. Die Inhalts-Deltas der Messages bei Crok beschränken sich auf Text, Thinking, Signatur und Tool-Eingabe-JSON, daher gibt es keine Zitatdaten, die als `citations_delta` ausgegeben werden könnten. Quell-URLs der Backend-Websuche werden stattdessen inline im abgeschlossenen Block `web_search_tool_result` gemeldet (siehe oben), nicht als Zitate pro Textspanne.

Für einige Felder gelten Einschränkungen der Treue.

`duration_ms` ist die Wanduhrzeit der Prompt-Ausführung. `duration_api_ms` ist die Summe der *gemeldeten* Modellzeit pro Aufruf. Ein Modellaufruf, der seine eigene Dauer nicht meldet, trägt `0` bei, daher kann `duration_api_ms` die tatsächliche API-Zeit zu niedrig angeben.

`num_turns` und `total_cost_usd` sind maßgeblich, wenn bekannt. Sind sie es nicht, fällt `num_turns` auf die Anzahl der in diesem Turn abgeschlossenen Modellantworten zurück, und `total_cost_usd` fällt auf `0` zurück. Eine abgeschlossene, aber inhaltslose Antwort gibt keine `assistant`-Zeile aus, zählt aber dennoch als Turn. Der Verbrauch wird nie zu hoch angegeben.

`modelUsage` trägt die Token- und Kostenfelder pro Modell, die crok verfolgt, plus `webSearchRequests`, dem aktiven Modell zugeordnet. Der Reducer verfolgt einen einzigen globalen Zähler für Websuchen statt pro Modell, sodass die gesamte Zahl beim aktuellen oder letzten Modell landet und andere Zeilen `0` bleiben. Ein `modelUsage.*.costUSD` pro Modell ist `0`, wenn die Kosten dieses Modells unbekannt oder zurückgehalten sind. Das ist dasselbe Verhalten „im Zweifel null“ wie bei `total_cost_usd` auf oberster Ebene. Das Format `json` lässt Kosten-Floats bei Teilangaben ganz weg, dieser Stream behält das Feld aber bei und setzt es auf `0`. `contextWindow` ist das echte gesamte Kontextfenster des aktuellen Modells (derselbe Wert, den crok für die automatische Kompaktierung nutzt) und erscheint nur in der Zeile des aktuellen Modells. Andere Zeilen lassen es weg, ebenso die aktuelle Zeile, wenn das Fenster unbekannt ist. `maxOutputTokens` hat keinen crok-Katalog, daher wird dieser Schlüssel ganz weggelassen. `modelUsage` ist `{}`, wenn keine Aufschlüsselung pro Modell verfügbar ist.

Wie `streaming-json` ist dieser Stream nur lesend. Tool-Genehmigungen und andere bidirektionale Abläufe nutzen die ACP-Schnittstelle (`crok agent`).

---

## Sitzungsverwaltung im Headless-Modus

Standardmäßig erzeugt jeder Aufruf von `crok -p` eine frische Sitzung. Um den Kontext über Aufrufe hinweg zu erhalten, verwenden Sie die Sitzungs-Flags.

### Benannte Sitzungen (`-s`)

Um den Kontext über Headless-Aufrufe hinweg mitzunehmen, verwenden Sie `-r/--resume` oder `-c/--continue`. Verwenden Sie `-s/--session-id` nur für eine **neue** Sitzung mit einer **UUID** (Fehler, wenn es keine UUID ist oder sie im Zielverzeichnis bereits verwendet wird). Das frühere verborgene Upsert-/Fortsetzungsverhalten von `-s` gibt es nicht mehr. Verwenden Sie `-r`/`-c` zum Fortsetzen. Mit `-r`/`-c` erfordert `-s` die Angabe `--fork-session`:

```bash
# Start a headless session and capture its ID
crok -p "Review the changes in this PR" --output-format json | jq -r '.sessionId'

# Continue in the same session
crok -p "Now check for security issues" --resume "<id>"

# Optional: create with a client-chosen UUID (must not already exist)
crok -p "hello" --session-id "$(uuidgen | tr '[:upper:]' '[:lower:]')" --output-format json
```

> **Hinweis:** `-s/--session-id` erstellt nur eine neue Sitzung (gültige UUID; Fehler, wenn sie bereits verwendet wird). Verwenden Sie `-r` zum Fortsetzen.

### Fortsetzen (`-r`)

Das Flag `-r/--resume` setzt eine bestimmte Sitzung über die ID fort, oder über den Titel für das aktuelle Verzeichnis, wenn der Wert keine ID ist, ohne Beachtung der Groß-/Kleinschreibung (ein einziger manuell umbenannter Treffer gewinnt unter Duplikaten; verbleibende Duplikate führen zu einem Fehler mit ihren IDs; UUID-förmige Werte nehmen immer den ID-Pfad, Skripte sollten also IDs bevorzugen). Es gibt einen Fehler, wenn die Sitzung nicht existiert:

```bash
# Get the session ID from a previous JSON response
crok -p "Remember: the secret number is 42" --output-format json
# Output includes "sessionId": "abc123"

# Resume that exact session
crok -p "What's the secret number?" --resume abc123
```

### Fortfahren (`-c`)

Das Flag `-c/--continue` setzt die letzte Sitzung im aktuellen Arbeitsverzeichnis fort:

```bash
crok -p "Continue where we left off" -c
```

### Sitzungs-IDs extrahieren

Verwenden Sie `--output-format json` und werten Sie das Feld `sessionId` aus:

```bash
crok -p "Hello" --output-format json | jq -r '.sessionId'
```

---

## Eingabe und Ausgabe per Pipe

Der Headless-Modus arbeitet selbstverständlich mit Unix-Pipes und Umleitung zusammen.

### Standardausgabe

```bash
# Pipe output to a file
crok -p "Generate a README" > README.md

# Parse JSON output with jq
crok -p "List files" --output-format json | jq -r '.text'
```

### Standardeingabe

Der Headless-Modus liest per Pipe übergebenes stdin nicht in den Prompt ein. Übergeben Sie externe Inhalte per Befehlsersetzung oder `--prompt-file`:

```bash
# Include git diff as context via command substitution
crok -p "Write a concise commit message for these changes:

$(git diff --staged)"

# Or read the prompt from a file
crok --prompt-file ./prompt.txt
```

---

## Beispiele für die CI/CD-Integration

### Automatisiertes Code-Review

```bash
crok -p "Review changes for bugs and security issues." \
  --output-format json --yolo | jq -r '.text' > review.md
```

### Pre-Commit-Hook

```bash
crok -p "Review staged changes for obvious bugs. Reply OK if fine, or list issues." \
  --yolo --output-format json | jq -r '.text' | grep -q "^OK" || exit 1
```

### Stapelverarbeitung

```bash
for file in src/*.js; do
  crok -p "Migrate $file from CommonJS to ES modules." --yolo
done
```

---

## Scripting-Muster

### Python-Wrapper

Der Headless-Modus von Crok lässt sich als OpenAI-kompatible Chat-Completion-API einpacken:

```python
import asyncio
import json
import os

class CrokChat:
    """Simple OpenAI-compatible wrapper using headless mode."""

    def __init__(self, cwd="."):
        self.cwd = cwd
        self.env = {**os.environ}

    def _build_cmd(self, prompt, model, stream):
        return ["crok", "-p", prompt, "-m", model, "--cwd", self.cwd,
                "--output-format", "streaming-json" if stream else "json",
                "--yolo"]

    async def create(self, messages, model="grok-4.6", stream=False):
        prompt = messages[-1]["content"] if len(messages) == 1 else "\n".join(
            f"{m['role']}: {m['content']}" for m in messages
        )
        cmd = self._build_cmd(prompt, model, stream)

        if stream:
            return self._stream(cmd)

        proc = await asyncio.create_subprocess_exec(
            *cmd, env=self.env, stdout=asyncio.subprocess.PIPE
        )
        stdout, _ = await proc.communicate()
        data = json.loads(stdout.decode()) if stdout else {"text": ""}
        return {
            "choices": [{
                "message": {"role": "assistant", "content": data.get("text", "")},
                "finish_reason": "stop"
            }]
        }

    async def _stream(self, cmd):
        proc = await asyncio.create_subprocess_exec(
            *cmd, env=self.env, stdout=asyncio.subprocess.PIPE
        )
        async for line in proc.stdout:
            if not line.strip():
                continue
            event = json.loads(line)
            if event.get("type") == "text":
                yield {"choices": [{"delta": {"content": event["data"]}}]}
            elif event.get("type") == "end":
                yield {"choices": [{"delta": {}, "finish_reason": "stop"}]}


async def main():
    client = CrokChat(cwd=".")
    response = await client.create(
        [{"role": "user", "content": "What files are here?"}]
    )
    print(response["choices"][0]["message"]["content"])

asyncio.run(main())
```

### Shell-Skript

```bash
#!/bin/bash
# Run a code review and exit with failure if issues are found

RESULT=$(crok -p "Review this PR for bugs. Output JSON with 'issues' array." \
  --output-format json --yolo | jq -r '.text')

ISSUE_COUNT=$(echo "$RESULT" | jq '.issues | length' 2>/dev/null || echo "0")

if [ "$ISSUE_COUNT" -gt 0 ]; then
  echo "Found $ISSUE_COUNT issues"
  echo "$RESULT" | jq '.issues[]'
  exit 1
fi

echo "No issues found"
```

---

## „Immer genehmigen“ für die Automatisierung

`--always-approve` (Alias `--yolo`, entspricht `--permission-mode bypassPermissions`) führt Tool-Aufrufe ohne interaktive Berechtigungsabfragen aus. Verbotsregeln, Hooks und Admin-Sperren gelten weiterhin (siehe [Berechtigungen und Sicherheit](22-permissions-and-safety.md#permission-modes)).

```bash
crok -p "Format all files" --always-approve
crok -p "Run the tests and fix any failures" --cwd ~/projects/my-app --always-approve
```

Für Agent-Server und SDKs siehe [Agent-Modus](15-agent-mode.md#automation-and-sdks).

---

## Umgebungsvariablen für Headless

Wichtige Umgebungsvariablen, die den Headless-Modus beeinflussen:

| Variable                        | Beschreibung                                                  |
| ------------------------------- | ------------------------------------------------------------- |
| `OPENROUTER_API_KEY`            | OpenRouter-API-Schlüssel (die einfachste Zugangsdaten-Variante für CI) |
| `ANTHROPIC_API_KEY`             | Claude-API-Schlüssel (Modelle `anthropic/...`)                |
| `CROK_ANTHROPIC_CACHE_TTL`      | `5m` oder `1h` (Standard): wie lange Anthropic den Prompt-Cache zwischen Anfragen behält. `5m` ist günstiger, wenn Anfragen ohne Pause aufeinanderfolgen |
| `CROK_ANTHROPIC_CACHE_DIAGNOSTICS` | `off` hindert Anfragen daran, Anthropic zu fragen, wo sie sich von der vorherigen unterscheiden (siehe [Cache-Diagnose](02-authentication.md#cache-diagnostics)) |
| `DEEPSEEK_API_KEY`              | DeepSeek-API-Schlüssel                                        |
| `META_API_KEY`                  | Meta-Model-API-Schlüssel (Modelle `meta/...`); `MODEL_API_KEY` funktioniert ebenfalls |
| `ZAI_API_KEY`                   | Schlüssel für den GLM Coding Plan von z.ai (Modelle `glm/...`) |
| `ZHIPU_API_KEY`                 | Schlüssel für den GLM Coding Plan von bigmodel.cn (Modelle `glm-cn/...`) |
| `XAI_API_KEY`                   | Einfacher xAI-API-Schlüssel für Modelle der eigenen API von xAI (optional) |
| `CROK_HOME`                    | Überschreibt das Konfigurationsverzeichnis (Standard: `~/.crok`) |
| `CROK_LOG_FILE`                | Pfad zu einer Logdatei (wörtlich als Pfad verwendet; funktioniert im Headless-Modus und in der TUI, beachtet `RUST_LOG`) |
| `RUST_LOG`                     | Filter für die Log-Stufe (z. B. `debug`). Headless protokolliert auf stderr. |

Für CI-Umgebungen ohne Browserzugriff setzen Sie `OPENROUTER_API_KEY`:

```bash
export OPENROUTER_API_KEY="sk-or-..."
crok -p "Run the test suite" --yolo -m openrouter/x-ai/grok-4
```

---

## Exit-Codes

| Code | Bedeutung                            |
| ---- | ------------------------------------ |
| `0`  | Erfolg. Der Prompt wurde normal abgeschlossen |
| `1`  | Fehler. Authentifizierungsfehler, Netzwerkfehler oder Laufzeitfehler |
| `130` | Durch SIGINT unterbrochen (Ctrl+C)                               |
| `143` | Durch SIGTERM beendet                                            |

---

## Authentifizierung für Headless-Umgebungen

Authentifizieren Sie sich für die Headless-Nutzung mit einer der folgenden Möglichkeiten:

- **`OPENROUTER_API_KEY`**: am einfachsten für CI. Siehe [Umgebungsvariablen](#environment-variables-for-headless) oben.
- **`crok login openrouter --with-api-key`**: speichert einen von stdin gelesenen Schlüssel, ohne Browser.
- **`crok login openai-codex`**: Browser-Anmeldung bei einem ChatGPT-Abonnement. Führen Sie es auf einem Rechner mit Browser aus und kopieren Sie bei Bedarf `~/.crok/provider-auth/` auf das Ziel.

Gespeicherte Anbieter-Zugangsdaten werden automatisch verwendet. Siehe [Authentifizierung](02-authentication.md#headless-and-ci).

---

## Tipps

- Der Headless-Modus startet **standardmäßig eine frische Sitzung**. Verwenden Sie `-r/--resume` oder `-c/--continue`, um den Kontext über Aufrufe hinweg zu erhalten.
- Die Antwort von `--output-format json` enthält immer eine `sessionId`, die Sie mit `--resume` für Folgeaufrufe verwenden können.
- Kombinieren Sie `--yolo` mit `--rules`, um Leitplanken zu setzen: `crok -p "..." --yolo --rules "Never delete files"`.
- Zum Debuggen erhöhen Sie die Log-Stufe und erfassen stderr: `RUST_LOG=debug crok -p "..." 2> debug.log`.

---

## Erkennung des Projektstamms

Beim Start ermittelt Crok den Projektstamm, indem es von `--cwd`
(oder dem aktuellen Verzeichnis) aufwärts läuft, bis es ein Verzeichnis `.git` findet.

Hinweis: Liegt `--cwd` innerhalb eines großen Repositorys (etwa eines Monorepos),
erkennt Crok dieses Repository als Projektstamm und beschränkt seine Erkennung (AGENTS.md, Skills, Git-Verlauf) darauf, was den
Start verlangsamen kann. Richten Sie `--cwd` auf das konkrete Teilprojekt, in dem Sie arbeiten möchten, um den
Umfang klein zu halten.

---

## Dateiorte

Crok speichert Daten in `~/.crok` (überschreibbar mit `CROK_HOME`; siehe [Umgebungsvariablen für Headless](#environment-variables-for-headless)):

| Pfad                     | Inhalt                                |
| ------------------------ | ------------------------------------- |
| `config.toml`            | Benutzerkonfiguration                 |
| `provider-auth/`         | Gespeicherte Anbieter-Zugangsdaten (OpenRouter, Codex, Anthropic, DeepSeek, GLM) |
| `sessions/`              | Sitzungs-Transkripte (SQLite)         |
| `memory/`                | Sitzungsübergreifender Speicher       |
| `logs/`                  | Interne Logdateien (zum Beispiel `unified.jsonl`) |
| `logs/mcp/`              | Logs der MCP-Server                   |
| `skills/`                | Benutzerdefinierte Skills             |
| `personas/`              | Agent-Personas im Benutzerbereich     |
| `crash/`                 | Absturzberichte                       |
| `trace-exports/`         | Exporte von Sitzungs-Traces           |
| `worktrees/`             | Metadaten der Git-Worktrees           |

### Schreibgeschütztes `~/.crok`

Für Container oder CI binden Sie `~/.crok` schreibgeschützt ein:

- Befüllen Sie `provider-auth/` vorab oder verwenden Sie `OPENROUTER_API_KEY`
- Das Speichern von Sitzungen schlägt stillschweigend fehl (flüchtig)

```bash
export OPENROUTER_API_KEY="sk-or-..."
export CROK_DISABLE_AUTOUPDATER=1
crok -p "..." --no-auto-update
```

---

## Unterdrückung der Update-Prüfung

Aus diesem Fork gebautes Crok prüft nie auf Updates und aktualisiert sich nie selbst, daher ändern die folgenden Einstellungen dafür nichts. Sie bleiben zur Kompatibilität mit für grok geschriebenen Skripten erhalten.

| Methode                         | Geltungsbereich |
| ------------------------------- | --------- |
| `--no-auto-update`              | Sitzung   |
| `CROK_DISABLE_AUTOUPDATER=1`    | Prozess   |
| Stderr ohne TTY (automatisch erkannt)  | Automatisch |
| `[cli] auto_update = false`     | Dauerhaft |

`CROK_DISABLE_AUTOUPDATER` mit einem falsy-Wert (`0`, `false`, `off`, `no` oder leer, in beliebiger
Schreibweise) gilt als nicht gesetzt. Die Agent-SDKs
setzen `CROK_DISABLE_AUTOUPDATER=1` für die Agents ohne Leader, die sie starten (ein falsy-Wert in
der Isolationsumgebung des SDKs lässt Updates an), und der stdio-Agent überspringt sein Hintergrund-Update,
sofern er nicht aus der verwalteten Installation läuft (`$CROK_HOME/bin/grok`).

Update-Meldungen gehen an **stderr**. Stdout bleibt sauber für `--output-format json`. Siehe auch [Umgebungsvariablen für Headless](#environment-variables-for-headless).

---

## Weitere Headless-Flags

Diese Flags ergänzen die Tabelle [Kommandozeilenoptionen](#command-line-options) oben. Flags, die dort bereits aufgeführt sind (`--prompt-json`, `--prompt-file`, `--verbatim`, `--sandbox`, `--no-auto-update`), werden hier nicht wiederholt.

| Flag                          | Beschreibung                                      |
| ----------------------------- | ------------------------------------------------- |
| `--agent <NAME>`              | Agent-Name oder Pfad einer Definitionsdatei       |
| `--agents <JSON>`             | Inline-Subagent-Definitionen als JSON             |
| `--system-prompt-override`    | Den System-Prompt des Agents überschreiben        |
| `--no-plan`                   | Planungsmodus deaktivieren                        |
| `--no-subagents`              | Starten von Subagents deaktivieren                |
| `CROK_MEMORY=0`                | Sitzungsübergreifenden Speicher für den Prozess deaktivieren |
| `--disable-web-search`        | Websuche- und Abruf-Tools deaktivieren            |
| `--no-alt-screen`             | Inline ausführen (ohne alternativen Bildschirm)   |
| `--worktree [NAME]`           | Erstellt einen Git-Worktree aus dem aktuellen Checkout (ungespeicherte Änderungen eingeschlossen) und führt die Sitzung dort aus. Beim Start aus einem Unterverzeichnis landen Sie im selben Unterverzeichnis des Worktrees. Mit `-r` wird die Sitzung in den neuen Worktree fortgesetzt. Nicht kombinierbar mit `--fork-session`. |
| `--ref <REF>` / `--worktree-ref <REF>` | Branch/Tag/Commit, auf dem der Worktree basiert (mit `--worktree`); ein sauberer Checkout, ohne Überlagerung ungespeicherter Änderungen |

---

## Unterbrochene Headless-Läufe

Bei SIGINT/SIGTERM:

- Der Sitzungszustand wird bis zum letzten abgeschlossenen Tool-Aufruf gespeichert
- Dateiänderungen durch Tools werden **nicht zurückgerollt**
- Der Exit-Code ist **130** bei SIGINT (`128 + 2`) und **143** bei SIGTERM (`128 + 15`); CI-Pipelines können diese von einem normalen Fehler (Exit-Code `1`) unterscheiden
- Fortsetzen: `crok -p "continue" --resume "<id>"` oder `crok -p "continue" --continue`

Details zu benannten Sitzungen und den Flags `-s`/`-r`/`-c` finden Sie unter [Sitzungsverwaltung im Headless-Modus](#session-management-in-headless-mode).
