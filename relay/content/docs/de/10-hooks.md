# Hooks

Mit Hooks führen Sie ein Skript aus oder senden eine HTTP-Anfrage zu wichtigen Zeitpunkten einer Crok-Sitzung. Nutzen Sie sie, um Aufgaben zu automatisieren, Sicherheitsprüfungen durchzusetzen, Aktivitäten zu protokollieren, Benachrichtigungen zu senden und Ihre eigenen Tools einzubinden.

---

## Was sind Hooks?

Ein Hook ist ein Shell-Befehl oder HTTP-Endpunkt, den Crok aufruft, wenn ein bestimmtes Lebenszyklus-Ereignis eintritt. Hooks können:

- **Aktionen blockieren**: Ein `PreToolUse`-Hook kann einen gefährlichen Befehl ablehnen, bevor er läuft.
- **Den Agent weiterarbeiten lassen**: Ein `Stop`-Hook kann verhindern, dass der Agent seinen Turn beendet, bis eine Bedingung erfüllt ist (z. B. die Testsuite besteht), und den Grund an das Modell zurückgeben.
- **Auf Ereignisse reagieren**: Ein `PostToolUse`-Hook kann jede Tool-Ausführung in eine Datei protokollieren.
- **Einen Aufruf nach der Ausführung korrigieren**: Ein `PostToolUse`-Hook kann dem Modell sagen, was ein Tool-Ergebnis bedeutet, oder die Ausgabe ersetzen, die das Modell liest -- ein Geheimnis schwärzen, eine Wand aus Logzeilen kürzen --, während das echte Ergebnis in den Aufzeichnungen erhalten bleibt.
- **Kontext einrichten**: Ein `SessionStart`-Hook kann Umgebungsvariablen exportieren oder Setup-Skripte ausführen.

---

## Häufige Anwendungsfälle

- **Sicherheitsvorkehrungen**: Befehle wie `rm -rf /` blockieren, bevor sie laufen.
- **Audit-Protokollierung**: Tool-Nutzung und Sitzungen in einer Datei oder einem externen Dienst festhalten.
- **Benachrichtigungen**: Eine Nachricht senden, wenn eine Aufgabe abgeschlossen ist.
- **Automatische Formatierung**: `cargo fmt` oder `prettier` nach Änderungen ausführen.
- **Umgebungseinrichtung**: Variablen beim Sitzungsstart exportieren.
- **Eigene Workflows**: Builds, Tests oder Deployments bei bestimmten Ereignissen auslösen.

---

## Schnellstart

1. Legen Sie das Hooks-Verzeichnis an:

   ```sh
   mkdir -p ~/.crok/hooks
   ```

2. Legen Sie eine Hook-Datei an, z. B. `~/.crok/hooks/session-start.json`:

   ```json
   {
     "hooks": {
       "SessionStart": [
         {
           "hooks": [
             { "type": "command", "command": "echo 'Crok session started in '$(pwd)" }
           ]
         }
       ]
     }
   }
   ```

3. Starten (oder starten Sie neu) eine Crok-Sitzung. Der Hook läuft automatisch bei `SessionStart`.

4. Drücken Sie `Ctrl+L` in Terminals außerhalb der VS-Code-Familie (oder führen Sie überall `/hooks` aus -- in der VS-Code-Familie vorzuziehen) und prüfen Sie im Tab Hooks, ob er geladen wurde.

---

## Hook-Speicherorte

Hooks werden an mehreren Stellen erkannt (alle werden zusammengeführt):

| Geltungsbereich | Pfad | Vertrauenswürdig? | Hinweise |
|-------|------|----------|-------|
| Global | `~/.crok/hooks/*.json` | Immer | Persönliche Hooks |
| Global | `~/.claude/settings.json` (und `settings.local.json`) | Immer | Kompatibilität mit Claude Code (konfigurierbar) |
| Global | `~/.cursor/hooks.json` | Immer | Kompatibilität mit Cursor (konfigurierbar) |
| Projekt | `<project>/.grok/hooks/*.json` | Erfordert Vertrauen | Automatisierung pro Repo |
| Projekt | `<project>/.claude/settings.json` (und `settings.local.json`) | Erfordert Vertrauen | Kompatibilität mit Claude (konfigurierbar) |
| Projekt | `<project>/.cursor/hooks.json` | Erfordert Vertrauen | Kompatibilität mit Cursor (konfigurierbar) |
| Konfiguration | `~/.crok/config.toml` | Immer | Ihre Hooks neben dem Rest Ihrer Konfiguration |
| Konfiguration | `managed_config.toml` (`$CROK_HOME` und `/etc/grok`) | Immer | Von der Organisation verteilte Hooks (serversynchronisiert und auf dem Gerät) |
| Konfiguration | `requirements.toml` (signierter Cache und `/etc/grok`) | Immer | Von der Organisation erzwungene Hooks; siehe [Erzwungene Hooks](#enforced-hooks) |
| Plugin | In installierten Plugins gebündelt | Pro Plugin | Geteilte Team-Hooks |

Hooks in Konfigurationsdateien liegen im selben TOML, das Ihre Organisation ohnehin kontrolliert; das Format finden Sie unter [Hooks in Konfigurationsdateien](#hooks-in-config-files). Die kompatiblen Hook-Quellen von Anbietern werden standardmäßig durchsucht. Um das Durchsuchen für einen bestimmten Anbieter zu deaktivieren, setzen Sie `[compat.<vendor>] hooks = false` in `~/.crok/config.toml` oder die entsprechende Umgebungsvariable. Details finden Sie unter [Konfiguration](05-configuration.md#harness-compatibility).

**Ein Projekt als vertrauenswürdig einstufen**: Wenn Sie ein Projekt mit Hooks zum ersten Mal öffnen, müssen Sie ihm vertrauen, bevor seine Projekt-Hooks laufen; bis dahin werden sie stillschweigend übersprungen. Erteilen Sie das Vertrauen mit `/hooks-trust` (oder beim Start mit `--trust`); die Entscheidung wird im einheitlichen Ordner-Vertrauensspeicher (`~/.crok/trusted_folders.toml`) festgehalten, demselben Tor, das auch repo-lokale MCP-/LSP-Server regelt. Globale Hooks in `~/.crok/hooks/` sind immer vertrauenswürdig und brauchen keinen Eintrag. Das verhindert, dass nicht vertrauenswürdige Repos beliebigen Code ausführen.

Da Hooks unter dem Ordner-Vertrauen vereinheitlicht sind, vertraut eine Erteilung per `--trust` / `/hooks-trust` dem ganzen Ordner für **MCP, LSP, Hooks, Projektanweisungen und Projekt-Skills** gemeinsam und gilt auch für Unterverzeichnisse desselben Repositorys. Ein verschachtelter Git-Checkout unter diesem Ordner ist ein eigener Workspace und nicht abgedeckt. Umgekehrt hebt das Deaktivieren des Ordner-Vertrauens (`CROK_FOLDER_TRUST=0` oder `[folder_trust] enabled = false`) die Sperre dieser Oberflächen gemeinsam auf.

---

## Hook-Ereignisse

Ereignisse treten in drei Takten auf: einmal pro Sitzung (`SessionStart`, `SessionEnd`), einmal pro Turn (`UserPromptSubmit`, `Stop`, `StopFailure`) und bei jedem Tool-Aufruf innerhalb des Turns (`PreToolUse`, `PostToolUse`, `PostToolUseFailure`).

| Ereignis | Wann es auftritt | Blockierend? |
|-------|---------------|-----------|
| `SessionStart` | Eine Sitzung startet. Tritt nicht für die eigene Sitzung eines Subagents auf. | Nein |
| `UserPromptSubmit` | Sie senden einen Prompt ab. | Ja: kann den Prompt blockieren |
| `PreToolUse` | Ein Tool wird gleich ausgeführt. | Ja: kann ablehnen |
| `PostToolUse` | Ein Tool ist fertig ausgeführt (einschließlich eines eingebauten logischen Fehlers wie einem Exit-Code ungleich null bei `run_terminal_command`; ein Dispatch-Fehler oder ein MCP-Fehlerergebnis löst stattdessen `PostToolUseFailure` aus). | Nein, kann dem Modell aber Feedback geben und die Ausgabe ersetzen, die das Modell sieht |
| `PostToolUseFailure` | Ein Tool lässt sich nicht dispatchen, oder ein MCP-Tool liefert ein Fehlerergebnis. | Nein, kann dem Modell aber `additionalContext` geben |
| `PermissionDenied` | Das Berechtigungssystem lehnt einen Tool-Aufruf ab. | Nein |
| `Stop` | Ein Agent-Turn endet mit einem echten Abschluss (ein Abbruch löst stattdessen `StopCancelled` aus). | Ja: kann das Beenden blockieren |
| `StopFailure` | Ein Turn endet wegen eines API-Fehlers. | Nein |
| `StopCancelled` | Läuft anstelle von `Stop`, wenn ein Turn ohne Abschluss endet: ein Benutzerabbruch (Ctrl+C / ein Client-Stopp), eine abgelehnte Berechtigungsabfrage, das Limit `--max-turns` oder ein Ausstieg wegen fehlenden Fortschritts. | Nein |
| `Notification` | Ereignisse, die Aufmerksamkeit des Benutzers erfordern (`idle_prompt`, `permission_prompt`, `task_complete`, …). | Nein |
| `SubagentStart` | Ein Subagent startet. | Nein |
| `SubagentStop` | Der Turn eines Subagents endet (tritt einmal auf, im Subagent, mit Stopp-Entscheidungskontrolle). | Ja: kann das Beenden blockieren |
| `PreCompact` | Die Verdichtung der Unterhaltung wird gleich ausgeführt. | Nein |
| `PostCompact` | Die Verdichtung der Unterhaltung ist abgeschlossen. | Nein |
| `SessionEnd` | Die Sitzung endet. Trägt `subagentType` für eine untergeordnete Sitzung, sodass ein Host den Abbau eines Kindes vom eigenen unterscheiden kann. | Nein |

`SubagentEnd` wird als Alias für `SubagentStop` akzeptiert. `PreToolUse` kann einen Tool-Aufruf blockieren, `UserPromptSubmit` kann einen Prompt blockieren (siehe unten), und `Stop`/`SubagentStop` können den Agent am Beenden hindern (siehe [Stopp-Entscheidungskontrolle](#stop-decision-control)). `PostToolUse` läuft zu spät, um etwas zu blockieren, aber seine stdout wird gelesen: Es kann dem Modell Feedback geben und die Tool-Ausgabe ersetzen, die das Modell sieht (siehe [PostToolUse-Ausgabe](#posttooluse-output)). Jedes andere Ereignis ist passiv.

### Entscheidungskontrolle bei UserPromptSubmit

Ein `UserPromptSubmit`-Hook kann einen Prompt ablehnen: Exit 2 blockiert (stderr wird zur Nachricht), ebenso JSON `{"decision": "block", "reason": "..."}` auf stdout, bei jedem Exit-Code. Der Grund wird Ihnen angezeigt und nie zum Kontext des Modells hinzugefügt. Nur ein von Ihnen getippter Prompt kann blockiert werden: Automatisch geweckte Turns (Abschlüsse von Tasks und Subagents, Scheduler-Auslösungen) und Subagent-Sitzungen führen den Hook nur beobachtend aus. Das Standard-Timeout für dieses Ereignis beträgt 30 Sekunden; ein Hook, der das Timeout überschreitet oder abstürzt, schlägt offen fehl, und der Prompt läuft weiter.

Nach einem Block laufen hinter dem blockierten Prompt eingereihte Prompts nicht automatisch: Die Warteschlange hält, bis Sie handeln (einen Prompt senden oder eine eingereihte Zeile bearbeiten / entfernen / umsortieren / erzwungen ausführen). Ein blockierter Prompt wird nicht aufgezeichnet: Er gelangt weder in den Gesprächsverlauf, den das Modell in späteren Turns sieht, noch in die Sitzungsaufzeichnung auf der Festplatte oder die Sitzungszusammenfassung. Er bleibt im Live-Scrollback sichtbar und wird vorn in der Warteschlange gehalten, damit Sie ihn bearbeiten, erneut senden oder verwerfen können -- nach einem Neustart der Sitzung ist die blockierte Sprechblase jedoch aus dem Scrollback verschwunden, genau weil nichts gespeichert wurde. Eine bewusste Ausnahme: Der lokale Prompt-Verlauf Ihres Clients (der Abruf mit der Aufwärtstaste) behält den Text, aufgezeichnet beim Absenden, bevor der Hook läuft, sodass ein verworfener Prompt weiterhin wiederherstellbar ist. Eine aktuelle Einschränkung: Die stdout eines zulassenden Hooks wird verworfen (kein `additionalContext`).

### Cursor-Hook-Kompatibilität

Crok akzeptiert die camelCase-Hook-Ereignisnamen von Cursor, sodass `~/.cursor/hooks.json` unverändert geladen wird:

| Cursor-Ereignis | Wird abgebildet auf |
|---|---|
| `sessionStart`, `sessionEnd` | `SessionStart`, `SessionEnd` |
| `preToolUse`, `postToolUse`, `postToolUseFailure` | `PreToolUse`, `PostToolUse`, `PostToolUseFailure` |
| `beforeShellExecution`, `beforeMCPExecution`, `beforeReadFile` | `PreToolUse` |
| `afterShellExecution`, `afterMCPExecution`, `afterFileEdit` | `PostToolUse` |
| `afterAgentResponse`, `afterAgentThought` | `PostToolUse` |
| `beforeSubmitPrompt` | `UserPromptSubmit` |
| `subagentStart`, `subagentStop` | `SubagentStart`, `SubagentStop` |
| `preCompact`, `stop` | `PreCompact`, `Stop` |

Die Hooks pro Operation von Cursor (`beforeShellExecution`, `afterFileEdit` usw.) werden auf die generischen Ereignisse `PreToolUse`/`PostToolUse` abgebildet. Das Hook-Skript erhält den Tool-Namen in der JSON-Eingabe und kann entsprechend filtern oder das Feld `matcher` verwenden.

---

## Das Hook-JSON-Format

Jede `.json`-Datei kann Hooks für mehrere Ereignisse definieren:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "bin/safety-check.sh", "timeout": 10 }
        ]
      }
    ],
    "PostToolUse": [
      {
        "hooks": [
          { "type": "command", "command": "bin/log-activity.sh" }
        ]
      }
    ]
  }
}
```

### Wichtige Felder

- **Ereignisname** (Schlüssel der obersten Ebene): jedes in den [Hook-Ereignissen](#hook-events) aufgeführte Ereignis. Crok überspringt unbekannte Ereignisnamen, damit eine geteilte Einstellungsdatei von Claude oder Cursor weiterhin geladen wird.
- **matcher** (optional): Ein regulärer Ausdruck, der auswählt, welche Aufrufe den Hook auslösen. Was er prüft, hängt vom Ereignis ab: den Tool-Namen bei Tool-Ereignissen (`PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionDenied`), den Benachrichtigungstyp bei `Notification`, den Subagent-Typ bei `SubagentStart`/`SubagentStop` (z. B. `explore`), die Startquelle bei `SessionStart` (`startup`, `resume`, …), den Endegrund bei `SessionEnd`, den Verdichtungsauslöser bei `PreCompact`/`PostCompact` (`manual` oder `auto`), den Fehlertyp bei `StopFailure` (`rate_limit`, `authentication_failed`, `invalid_request`, `server_error`, `max_output_tokens` oder `unknown`) und den Grund bei `StopCancelled` (`user_interrupt`, `permission_rejected`, `permission_cancelled`, `max_turns`, `no_progress` oder `unknown`). Ein Matcher bei `Stop` oder `UserPromptSubmit` wird mit einer Warnung ignoriert (diese Ereignisse treten immer auf). Ein leerer oder weggelassener Matcher trifft auf alles zu. Ein Signalton nach dem Ende des Denkens sollte `matcher` bei `Notification` auf `idle_prompt` setzen (jedes Turn-Ende, dann anhaltender Leerlauf); `permission_prompt` tritt nur auf, wenn tatsächlich eine Berechtigungsoberfläche wartet. Der Matcher prüft den echten Tool-Namen; MCP-Aufrufe, die über den internen Dispatcher `use_tool` laufen, erscheinen als qualifizierter Name `server__tool` (z. B. `linear__save_issue`), gleichen Sie also darauf ab, nicht auf den Dispatcher-Namen.
- **type**: `"command"` (ein Skript oder einen Shell-Einzeiler ausführen) oder `"http"` (das Ereignis per POST an eine URL senden).
- **command**: Pfad zu einer ausführbaren Datei (relativ zur JSON-Datei) oder Inline-Shell-Befehl.
- **timeout**: Sekunden, bevor der Hook beendet wird (Standard: 5, oder 600 für die Gates `Stop`/`SubagentStop`/`PostToolUse`). Alle Hook-Fehler (Timeouts, Abstürze, fehlerhafte Ausgabe, fehlende erforderliche Umgebungsvariablen) schlagen offen fehl: Der Fehler wird für den Scrollback der Oberfläche aufgezeichnet, aber der Tool-Aufruf wird nicht blockiert. Nur eine ausdrückliche `deny`-Entscheidung des Hooks blockiert einen Tool-Aufruf.

### Tool-Namen-Aliase

In einem `matcher` bildet Crok Tool-Namen im Claude-Stil auf seine eigenen ab, damit von Claude migrierte Hooks korrekt auslösen. Häufige Aliase sind:

- `Bash` → `run_terminal_command`
- `Read` → `read_file`
- `Edit`, `Write` und `MultiEdit` → `search_replace`
- `Grep` → `grep`
- `Glob` und `ListDir` → `list_dir`
- `WebSearch` → `web_search`
- `Task` → `spawn_subagent`

Ein Matcher behält auch seinen ursprünglichen Namen, sodass `Bash` sowohl auf `Bash` als auch auf `run_terminal_command` zutrifft.

---

## Wie ein Hook aufgelöst wird

Wenn ein Ereignis auftritt, löst Crok es in vier Schritten auf:

1. **Passende Gruppen auswählen.** Für dieses Ereignis läuft jede Matcher-Gruppe, deren `matcher` auf das Feld des Ereignisses passt. Der Matcher prüft bei Tool-Ereignissen den Tool-Namen, bei `Notification` den Benachrichtigungstyp usw. (siehe [Wichtige Felder](#key-fields)). Ein leerer oder weggelassener Matcher trifft auf alles zu.
2. **Die Handler der Reihe nach ausführen.** Handler in den ausgewählten Gruppen laufen in der Reihenfolge der Konfiguration, jeder erhält das Ereignis als JSON auf stdin, bis einer `deny` zurückgibt (was die Kette stoppt). Handler aus verschiedenen Quellen (global, Projekt, Plugin, Konfiguration) werden zusammengeführt, und identische Handler werden dedupliziert. Jeder Handler sieht die ursprüngliche Tool-Eingabe des Modells; ein `updatedInput` von `PreToolUse` wird erst angewendet, nachdem alle Handler fertig sind, sodass ein Handler die Umschreibung eines anderen nicht sehen kann (die letzte Umschreibung gewinnt).
3. **Die Entscheidung anwenden.** Bei einem `PreToolUse`-Gate blockiert das erste `deny` den Aufruf und sein Grund wird dem Modell gezeigt, ein `updatedInput` schreibt die Tool-Eingabe um, und sonst läuft der Aufruf weiter. Bei `Stop` und `SubagentStop` hält ein `block` den Agent am Arbeiten. Bei `PostToolUse` ist das Tool bereits gelaufen, sodass nichts blockiert wird und jeder Hook läuft: Ein `block`-Grund und jeder `additionalContext` werden dem Modell mit dem Tool-Ergebnis zugestellt, und eine Ausgabe-Ersetzung schreibt die Kopie des Ergebnisses für das Modell um. Jedes andere Ereignis ist passiv: Seine Ausgabe wird aufgezeichnet, ändert aber den Kontrollfluss nicht.
4. **Offen fehlschlagen.** Ein Handler, der das Timeout überschreitet, abstürzt oder fehlerhafte Ausgabe erzeugt, wird im Scrollback aufgezeichnet, blockiert die Aktion aber nie. Die einzige Ausnahme ist ein `updatedInput` von `PreToolUse`, das das Schema des Tools verletzt: Die Umschreibung kann nicht sicher laufen, daher wird der Aufruf blockiert und als Fehler wegen ungültiger Eingabe gemeldet. Ansonsten blockiert nur ein ausdrückliches `deny` einen Tool-Aufruf.

---

## Hooks in Konfigurationsdateien

Hooks können auch direkt in Ihrer Crok-Konfiguration liegen, sodass ein Team sie zusammen mit dem Rest der Konfiguration verteilen kann, statt separate JSON-Dateien auszuliefern. Dasselbe `hooks`-Objekt wird aus drei TOML-Dateien gelesen:

| Datei | Ebene | Wer sie setzt |
|------|------|-------------|
| `~/.crok/config.toml` | Benutzer | Sie |
| `managed_config.toml` (`$CROK_HOME`, `/etc/grok`) | Verwaltet / System | Ihre Organisation |
| `requirements.toml` (signierter Cache in `$CROK_HOME`, `/etc/grok`) | Anforderungen | Ihre Organisation |

Das TOML ist strukturell identisch mit dem JSON-Hook-Objekt, sodass sich ein vorhandener Hook direkt übertragen lässt:

```toml
[[hooks.PreToolUse]]
matcher = "Bash|Write|Edit"
hooks = [
  { type = "command", command = "/opt/guard/pretooluse.sh", timeout = 10 },
]
```

Jede Matcher-Gruppe ist ein Eintrag `[[hooks.<Event>]]` mit einem optionalen `matcher` und einem inneren `hooks`-Array von Handlern. Die Handler-Felder (`type`, `command`, `url`, `timeout`, `env`) und Ereignisnamen sind genau dieselben wie im [JSON-Format](#the-hook-json-format).

TOML bietet zwei gleichwertige Schreibweisen für die inneren Handler, und beide ergeben dieselbe Struktur. Das oben gezeigte Array aus Inline-Tabellen wird empfohlen: Es liest sich im häufigen Fall eines einzelnen Handlers am besten. Die verschachtelte Form als Array von Tabellen wird ebenfalls akzeptiert:

```toml
[[hooks.PreToolUse]]
matcher = "Bash|Write|Edit"
[[hooks.PreToolUse.hooks]]
type = "command"
command = "/opt/guard/pretooluse.sh"
timeout = 10
```

Bevorzugen Sie die Inline-Form, um die Wiederholung des Headers `[[hooks.<Event>.hooks]]` für jeden Handler zu vermeiden.

- **Additiv über alle Ebenen.** Die Hooks jeder Ebene laufen; eine Ebene mit niedrigerer Priorität fügt Hooks hinzu, ersetzt aber nie den Block einer anderen Ebene. Ein Hook, der in mehr als einer Ebene identisch definiert ist, wird dedupliziert, wobei die Kopie mit der höchsten Autorität erhalten bleibt.
- **Herkunftslabels.** Konfigurations-Hooks erscheinen in `/hooks` mit ihrer Herkunft gekennzeichnet (`managed:`, `requirements/signed:`, `requirements/user:`, `user:` usw.), sodass Sie sehen können, welche Ebene jeden beigesteuert hat.
- **Keine Expansion beim Lesen.** Ein wörtliches `${VAR}` in einem `command` oder einer `url` erreicht den Hook-Runner unverändert, entsprechend der Semantik von JSON-Hook-Dateien; der Runner führt die einzige Expansion durch.

### Erzwungene Hooks

Hooks aus den Konfigurationsebenen, die Ihre Organisation kontrolliert, werden erzwungen: Sie tragen in `/hooks` ein `[policy]`-Badge, `Space` verweigert ihr Deaktivieren, ein Eintrag in `~/.crok/disabled-hooks` überspringt sie nicht, und ihre Quelle lässt sich nicht entfernen. Zwei Ebenen qualifizieren sich:

- Die root-eigenen Systemdateien `/etc/grok/requirements.toml` und `/etc/grok/managed_config.toml` (Namen `requirements/system:` und `system_managed:`).
- Die `~/.crok/requirements.toml`, die die Deployment-Synchronisierung schreibt, solange ihre Bytes zur signierten Richtlinie passen, die der Server gesendet hat (Namen `requirements/signed:`). Wird die Datei bearbeitet oder ist ihre Signaturdatei fehlend oder unlesbar, laden ihre Hooks als Ihre eigenen (Namen `requirements/user:`) und lassen sich wieder deaktivieren; eine unlesbare `requirements.toml` steuert keine Hooks bei. Organisationen, die die Datei intakt halten müssen, setzen `fail_closed = true` in denselben Anforderungen, was den Start bei einer bearbeiteten Kopie oder fehlenden Signatur verweigert (eine unlesbare Datei ist ein Lesefehler und startet weiterhin). Siehe [Konfiguration](26-config-reference.md#requirementstoml).

Hooks in `~/.crok/managed_config.toml` und `~/.crok/config.toml` sind Verteilung, keine Erzwingung: Sie können sie deaktivieren.

### Nur verwaltete Hooks zulassen

Eine Organisation kann einen Rechner auf die Hooks beschränken, die sie erzwingt:

```toml
# /etc/grok/requirements.toml
allow_managed_hooks_only = true
```

Mit dieser Einstellung:

- **Was läuft.** Nur [erzwungene Hooks](#enforced-hooks): die aus der root-eigenen `/etc/grok/requirements.toml` und `/etc/grok/managed_config.toml` sowie die in der synchronisierten `~/.crok/requirements.toml`, solange sie zu ihrer Signatur passt. Eine bearbeitete synchronisierte Datei lädt als Ihre eigenen Hooks, die die Fixierung überspringt.
- **Was übersprungen wird.** Jeder andere Hook, beim Dispatch: `~/.crok/hooks`, jede `~/.crok/*.toml`-Datei, Projekt-Hooks, Plugin-Hooks, Hooks im Agent-Frontmatter und die Kompatibilitätsdateien von Claude und Cursor. In `/hooks` zeigen sie `[disabled]`, und das Aktivieren wird verweigert („Hooks outside managed policy are disabled by your organization.“); `crok inspect` nennt die Datei, die die Fixierung gesetzt hat.
- **Was weiterhin läuft.** Hooks, die der einbettende Client über ACP registriert (eine IDE oder die Desktop-App), wie bei `allowManagedHooksOnly` von Claude Code. Die Befehle `[[ui.notifications.hooks]]` des Pagers sind ein separater Mechanismus.
- **Windows.** Es gibt keine root-eigene Ebene (kein `/etc/grok`), daher laufen nur die Hooks der signierten, synchronisierten `requirements.toml` und ACP-Client-Hooks weiter.

Der Schlüssel ist eine nur verschärfende Richtlinienfixierung: Jede native Richtlinienebene (`requirements.toml` oder `managed_config.toml` in `$CROK_HOME` oder `/etc/grok`, oder macOS MDM) oder `managed-settings.json` von Claude kann sie setzen, das camelCase-`allowManagedHooksOnly` wird überall akzeptiert, keine Ebene kann sie aufheben, und ein nicht boolescher Wert aktiviert sie. Wie die anderen Richtlinienfixierungen wird sie einmal beim Start gelesen, sodass eine mitten in der Sitzung hinzugefügte Fixierung beim nächsten Start gilt, nicht beim Neuladen mit `/hooks`. `crok inspect` listet sie unter **Enforced by policy** als „Hooks outside managed policy disabled“ mit der Datei auf, die sie gesetzt hat.

---

## Hook-Skripte schreiben

### Eingabe

Das Ereignis wird als JSON auf **stdin** gesendet (zum Beispiel ein `PreToolUse`-Ereignis; die Nutzlast enthält außerdem immer `toolUseId` und `toolInputTruncated`):

```json
{
  "hookEventName": "pre_tool_use",
  "hook_event_name": "PreToolUse",
  "sessionId": "abc-123",
  "cwd": "/Users/you/project",
  "workspaceRoot": "/Users/you/project",
  "permissionMode": "default",
  "toolName": "run_terminal_command",
  "toolInput": { "command": "npm test" },
  "timestamp": "2026-04-14T12:00:00Z"
}
```

Jedes Ereignis trägt dieselben gemeinsamen Felder: `hookEventName`, `sessionId`, `cwd`, `workspaceRoot`, `timestamp`, `permissionMode` (`default`, `auto`, `plan` oder `bypassPermissions`) und `promptId` (der Turn, zu dem das Ereignis gehört; bei sitzungsbezogenen Ereignissen nicht vorhanden), dazu ereignisspezifische Felder wie `toolName` oben. Der `hook_event_name` (Schlüssel in snake_case) trägt den PascalCase-Wert von Claude; `hookEventName` (Schlüssel in camelCase) trägt den snake_case-Wert von crok.

### Ausgabe (blockierende Hooks)

Für `PreToolUse`-Hooks schreiben Sie JSON auf **stdout**:

- **Zulassen**: `{"decision": "allow"}`
- **Ablehnen**: `{"decision": "deny", "reason": "Unsafe command detected"}`
- **Den Benutzer fragen**: `{"decision": "ask", "reason": "Confirm this deploy"}`
- **Keine Meinung äußern**: `{"decision": "defer"}`
- **Die Tool-Eingabe umschreiben**: `{"hookSpecificOutput": {"hookEventName": "PreToolUse", "updatedInput": {"command": "npm test"}}}`
- **Dem Modell etwas mitteilen**: `{"hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": "This repo builds with xb, not cargo"}}`

Die Entscheidung kann als `decision` der obersten Ebene oder als `hookSpecificOutput.permissionDecision` geschrieben werden. Beide nehmen `allow`, `deny`, `ask` oder `defer` (die älteren Schreibweisen `approve` und `block` funktionieren ebenfalls), jeweils mit eigenem Grundfeld -- `reason` und `permissionDecisionReason`. Die kanonische `permissionDecision` entscheidet, wenn vorhanden; das `decision` der obersten Ebene gilt nur, wenn sie fehlt. Die Nachricht bei deny oder ask ist `permissionDecisionReason`, falls vorhanden, sonst `reason`. Ein `allow` bedeutet nur „nicht blockiert“ -- es genehmigt nicht automatisch einen Aufruf, bei dem der Benutzer sonst gefragt würde. Ein Entscheidungswert außerhalb dieser Menge ist ein Hook-Fehler, der offen fehlschlägt, es sei denn, der Hook beendet sich auch mit 2; dann gilt das deny und trägt den Fehler in seinem Grund.

Ein `ask` lässt den Aufruf die Berechtigungsabfrage erreichen: Nichts, was ihn sonst ohne Nachfrage genehmigen würde -- Always-approve-Modus, Auto-Modus, eine gespeicherte „Immer erlauben“-Freigabe, ein sicherer Befehl --, greift, und die Abfrage nennt Ihren Hook und zeigt Ihren Grund. Es gibt nie eine zweite Abfrage: Wo Sie ohnehin gefragt worden wären, beschriftet das ask nur diese eine um. Genehmigen führt aus; Ablehnen blockiert als gewöhnliche Berechtigungsablehnung. Ein Client im vollständigen Always-approve-/YOLO-Modus (der jede Abfrage automatisch beantwortet) genehmigt den Aufruf trotzdem automatisch, entsprechend `bypassPermissions` von Claude Code: Das ask überschreibt die Always-approve-, Auto-, Gespeicherte-Freigabe- und Sicherer-Befehl-Pfade des Managers, nicht einen Client, der pauschal jede Abfrage genehmigt.

Ein `ask` kann nichts erweitern, daher entscheiden ein Verbot der Berechtigungsrichtlinie, eine Sperre des Auto-Modus oder der Plan-Modus weiterhin über den Aufruf. Im Auto-Modus führt ein `ask` des Hooks weiterhin den Klassifizierer aus, bevor die Abfrage erscheint: Der Klassifizierer kann den Aufruf ablehnen, aber nie stillschweigend einen genehmigen, nach dem der Hook gefragt hat. Der Modus `dontAsk` lehnt ab, wonach er fragen müsste, sodass dort ein ask einen sonst genehmigten Aufruf in eine Ablehnung verwandelt.

Nur in einer Einstellungsdatei konfigurierte Hooks (Befehls- und HTTP-Hooks) können fragen, zurückstellen oder `additionalContext` senden: Ein über das grok-agent-sdk registrierter `PreToolUse`-Hook kann zulassen oder ablehnen, der Rest wird verworfen -- ein `ask` oder `defer` dort überlässt den Aufruf dem normalen Berechtigungsablauf und wird als nicht erkannte Entscheidung protokolliert, und `additionalContext` erreicht das Modell nie.

`updatedInput` ersetzt die Eingabe des Tools, bevor es läuft, stillschweigend: Das Modell erfährt nichts davon und in den Scrollback wird nichts geschrieben, sodass das einzige Zeichen einer Umschreibung die umgeschriebenen Argumente selbst sind, die der Benutzer sieht, wenn der Aufruf eine Berechtigungsabfrage erreicht. Das Plan-Modus-Gate, die Berechtigungsabfrage, das Tool selbst und die spätere `PostToolUse`-Nutzlast sehen alle die umgeschriebene Eingabe, sodass ein Hook einen Aufruf normalisieren oder härten kann, statt nur zuzulassen oder abzulehnen. Hooks laufen vor dem Plan-Modus-Gate, daher löst ein Hook mit Seiteneffekten auch dann aus, wenn der Plan-Modus den Aufruf später ablehnt.

Der Wert muss ein JSON-Objekt sein; ein Nicht-Objekt lässt den Hook fehlschlagen. Verletzt die umgeschriebene Eingabe das Schema des Tools, wird der Aufruf als Hook-Ablehnung blockiert -- die Annotation im Scrollback nennt den Hook --, statt auf das Original zurückzufallen. Eine Umschreibung darf die Argumente eines Aufrufs ändern, aber nicht, welches Tool läuft; eine, die einen `use_tool`-Aufruf umlenkt, wird daher ebenfalls blockiert. Ein Hook, der mit einem Wert ungleich null endet, behält sein `deny`, verliert aber sein `updatedInput` und seinen `additionalContext`.

Ein `deny` verwirft jedes `updatedInput`; wenn mehrere Hooks eines zurückgeben, gewinnt das letzte. Wird `decision` weggelassen, während `updatedInput` zurückgegeben wird, lässt das den Aufruf zu und wendet die Umschreibung an.

Ein `defer` blockiert den Aufruf weder, noch genehmigt es ihn: Der Aufruf nimmt den normalen Berechtigungsablauf, genau als hätte Ihr Hook nicht geantwortet, und eine Warnung mit dem Namen des Hooks geht ins Log. Es wirkt auch auf nichts anderes, was Sie gesendet haben -- ein `updatedInput` oder `additionalContext` neben einem `defer` wird ignoriert und im Log genannt. Über Hooks hinweg steht `defer` unter `ask`, sodass crok nachfragt, wenn einer Ihrer Hooks zurückstellt und ein anderer fragt.

`additionalContext` ist eine Notiz für das Modell. Sie trifft ein, nachdem der Aufruf gelaufen ist -- nie davor --, mit den Ergebnissen des Batches, zu dem der Aufruf gehört, verpackt in das Erinnerungs-Tag Ihres Harness (standardmäßig `<system-reminder>`) und mit dem Namen des Hooks, der sie geschrieben hat, sodass das Modell Ihren Text von dem des Benutzers unterscheiden kann. Jeder Hook, der eine sendet, wird zugestellt, in der Reihenfolge, in der die Hooks liefen (anders als bei `updatedInput`, wo der letzte Schreiber gewinnt). Ein `deny` verwirft alles davon, da der Aufruf nie läuft, und nennt das Verwerfen im Log. Text über 10.000 Zeichen wird abgeschnitten, dieselbe Obergrenze, die das Feedback von `Stop` hat.

### PostToolUse-Ausgabe

`PostToolUse` läuft, nachdem das Tool fertig ist, und blockiert daher nichts. Seine stdout wird dennoch gelesen, denn sie bestimmt, was das Modell als Nächstes sieht. Schreiben Sie JSON auf **stdout**:

```json
{
  "decision": "block",
  "reason": "The diff still contains a debug print",
  "hookSpecificOutput": {
    "hookEventName": "PostToolUse",
    "additionalContext": "This file is generated; edit the template instead",
    "updatedToolOutput": { "type": "Bash", "command": "…", "exit_code": 0, "output_for_prompt": "[redacted]" }
  }
}
```

| Feld | Wirkung |
|-------|--------|
| `decision: "block"` + `reason` | Stellt `reason` dem Modell neben dem Tool-Ergebnis zu. Die eigene Ausgabe des Tools kommt weiterhin an; „block“ bedeutet „dem Modell mitteilen, dass etwas schiefgelaufen ist“, nicht „den Aufruf stoppen“. |
| `additionalContext` | Fügt neben dem Tool-Ergebnis eine Notiz für das Modell hinzu. |
| `updatedToolOutput` | Ersetzt die Kopie des Ergebnisses für das Modell. Universeller Schlüssel; funktioniert für jedes Tool. |
| `updatedMCPToolOutput` | Nur für MCP gedachter Alias für `updatedToolOutput`. Wird bei einem eingebauten Tool ignoriert. |

- **Zustellung.** Der Block-Grund und `additionalContext` treffen nach dem Tool-Ergebnis ein, verpackt in das Erinnerungs-Tag Ihres Harness und mit dem Namen des Hooks, der sie geschrieben hat, sodass das Modell noch im selben Turn handeln kann. Block-Grund und `additionalContext` jedes Hooks werden in der Reihenfolge zugestellt, in der die Hooks liefen, sodass der Befund eines Hooks den eines anderen nicht verdrängen kann. Nur Ersetzungen sind „der letzte Schreiber gewinnt“: Wenn zwei Hooks eine zurückgeben, überlebt die letzte, und das Verwerfen wird im Log genannt.
- **`updatedToolOutput` aufbauen.** Bei einem eingebauten Tool muss es die eigene Ausgabeform von crok für das gelaufene Tool tragen, ein getaggtes Objekt wie `{"type": "Bash", …}`. Nehmen Sie das `toolResult`, das Ihnen das Ereignis übergeben hat, bearbeiten Sie es und senden Sie es zurück -- genau gegen diese Form wird validiert. Eine Ersetzung, die sich nicht parsen lässt oder als Ausgabe eines anderen Tools geparst wird, wird ignoriert und das Original bleibt bestehen, aber der Lauf des Hooks wird mit dem Grund als `Failed` aufgezeichnet; ein Hook mit Exit 0, der „failed“ anzeigt, meldet also eine verworfene Ersetzung, nicht, dass er nie lief. Eine falsch getippte `decision` (nur `"block"` wird beachtet) wird genauso gemeldet. Prüfen Sie zuerst `toolResultTruncated`: Eine übergroße Nutzlast erreicht den Hook als einfacher String und kann nicht zurückgespiegelt werden.
- **MCP-Tools.** Es gibt keine Form zu erzwingen, daher gehen sowohl `updatedToolOutput` als auch `updatedMCPToolOutput` ungeprüft durch -- ein JSON-String wird wörtlich zum für das Modell bestimmten Text, jeder andere Wert wird serialisiert --, und der letzte Hook, der schreibt, gewinnt über beide Schlüssel hinweg.
- **Obergrenzen.** Der Block-Grund und `additionalContext` werden bei 10.000 Zeichen abgeschnitten, der Obergrenze, die das Feedback von `Stop` und der Kontext von `PreToolUse` teilen. Eine Ersetzung bekommt 64 K Zeichen. Die Obergrenzen werden am gerenderten, für das Modell bestimmten Text gemessen und angewendet, nachdem die Ersetzung gerendert wurde, sodass ein langes `updatedToolOutput` wie ein String abgeschnitten und nicht wegen seiner Größe verworfen wird. Eine strukturierte Ersetzung wird nur verworfen, wenn sie nicht zur eigenen Ausgabeform des Tools passt.
- **Defekter Hook.** Ein Exit-Code ungleich null -- Exit 2 eingeschlossen -- behält den Block-Grund und verwirft alles andere: `additionalContext` und die Ersetzung werden verworfen und das Verwerfen wird im Log genannt, dieselbe Regel, die `PreToolUse` auf `updatedInput` anwendet. Der Block ist die sichere Richtung.
- **Aufzeichnung vs. Modell.** Eine Ersetzung schreibt nur die Kopie des Modells um. Scrollback, Transkript und Telemetrie behalten das Original, sodass das Schwärzen eines Geheimnisses es vor dem Modell verbirgt, nicht vor Ihnen, und ein als Erfolg umgeschriebener Fehler in den Aufzeichnungen real bleibt. Bilder werden unter einer Ersetzung nicht zugestellt, sodass ein ersetzter Screenshot oder PDF-Lesevorgang das Modell nur als Ihr Text erreicht. Alles, was ein Hook sendet (Notiz, Block-Grund, Ersetzung), wird maskiert, damit es das Erinnerungs-Tag nicht schließen und sich nicht als Anweisung des Harness oder des Benutzers ausgeben kann.
- **Ausgabe-Ersetzung gibt es nur in Einstellungsdateien.** Befehls- und HTTP-Hooks können all das. Ein über das grok-agent-sdk registrierter `PostToolUse`-Hook kann einen `block`-Grund und `additionalContext` beisteuern, aber die Tool-Ausgabe nicht ersetzen.
- **Wann es auslöst.** `PostToolUse` löst für jedes Tool aus, das tatsächlich lief, auch eines, dessen Ergebnis ein eingebauter logischer Fehler ist, etwa ein Exit-Code ungleich null bei `run_terminal_command`. Ein Tool, das sich nicht dispatchen ließ, oder ein MCP-Tool, das ein Fehlerergebnis lieferte, löst stattdessen `PostToolUseFailure` aus -- nur Kontext: Es kann dem Modell `additionalContext` geben, aber die Ausgabe weder blockieren noch ersetzen. Der Hook erbt den Gate-Standard von 600 Sekunden (er führt üblicherweise einen Linter oder Tests aus); setzen Sie `timeout` nur dann ausdrücklich, wenn die Prüfung länger oder kürzer braucht. Ein Hook mit Timeout wird als Fehler aufgezeichnet und steuert nichts bei.

### Exit-Codes

| Exit-Code | Bedeutung |
|-----------|---------|
| `0` | Erfolg / zulassen (bei blockierenden Hooks) |
| `2` | Ausdrückliches Ablehnen (`PreToolUse`), Block des Stopps mit stderr als Feedback (`Stop`/`SubagentStop`) oder Feedback an das Modell (`PostToolUse`). Bei `PreToolUse` wird die erste stderr-Zeile (begrenzt) zum Ablehnungsgrund, wenn das JSON keinen trägt; `Stop`/`SubagentStop` und `PostToolUse` geben die vollständige stderr an das Modell, und ein JSON-`reason` hat Vorrang. |
| Andere | Offenes Fehlschlagen -- der Fehler wird aufgezeichnet (als `exit code N: <first stderr line>`), aber nichts wird blockiert. Bei `PreToolUse` wird eine `deny`-Entscheidung im stdout-JSON unabhängig vom Exit-Code beachtet. Bei `Stop`/`SubagentStop` hat ein gültiges Entscheidungs-JSON auf stdout Vorrang vor dem Exit-Code; der Exit-Code entscheidet nur, wenn stdout kein verwertbares JSON hat, wobei Exit 2 dann mit stderr als Feedback blockiert. Bei `PostToolUse` ist das Tool bereits gelaufen, sodass in beiden Fällen nichts blockiert wird; der Fehler wird weiterhin aufgezeichnet, und der Hook behält seinen Block-Grund, verliert aber seinen `additionalContext` und seine Ausgabe-Ersetzung. |

**`PostToolUse` mit Exit 2 ist eine Verhaltensänderung.** Früher war es ein gewöhnlicher aufgezeichneter Fehler, der nichts änderte; jetzt gibt es die stderr des Hooks an das Modell. Ein als `run_checker; exit $?` geschriebener Logging-Hook übergibt dem Modell daher alles, was der Checker ausgegeben hat, wann immer der Checker mit 2 endet -- `mypy`, `grep`, `pytest` und `argparse` verwenden alle Exit 2 für „kein Treffer“ oder „falsche Verwendung“. Beenden Sie einen solchen Hook mit einem ausdrücklichen `exit 0`, um ihn still zu halten.

Schreiben Sie menschenlesbare Diagnosen auf **stderr**: Das ist der Feedback-Kanal des Hooks. Bei Fehlern erscheint die erste stderr-Zeile im Scrollback-Eintrag und in den Logs statt eines bloßen Exit-Codes.

### Stopp-Entscheidungskontrolle

`Stop`- und `SubagentStop`-Hooks laufen, wenn der Agent gleich seinen Turn beenden will, und können ihn am Arbeiten halten (kompatibel mit Claude Code). Schreiben Sie JSON auf **stdout**:

- **Den Stopp blockieren**: `{"decision": "block", "reason": "The test suite hasn't been run yet"}`. Der Grund wird dem Modell als Benutzernachricht zurückgegeben, und der Agent führt im selben Turn eine weitere Runde aus.
- **Feedback ohne Fehler**: `{"hookSpecificOutput": {"hookEventName": "Stop", "additionalContext": "Run the linter before finishing"}}`. Hält den Agent ebenfalls am Arbeiten, wird aber als Hook-Feedback statt als Hook-Fehler angezeigt.
- **Das Beenden erzwingen**: `{"continue": false, "stopReason": "Budget exhausted"}`. Beendet den Turn und überschreibt alle Blocks.
- **Den Stopp zulassen**: Exit 0 ohne Ausgabe (oder mit jeder Nicht-JSON-Ausgabe).

Ein Beenden mit Code `2` blockiert den Stopp ebenfalls, mit **stderr** als Feedback.

Die Hook-Eingabe enthält `stopHookActive` und `lastAssistantMessage`. `stopHookActive` ist wahr, wenn der Agent wegen eines früheren Stop-Hook-Blocks in diesem Turn bereits weitermacht; prüfen Sie es oder das Transkript, um nicht bei einer Bedingung zu blockieren, die sich nie auflöst. `lastAssistantMessage` trägt den Text der letzten Antwort des Agents in diesem Turn, sodass Hooks darauf reagieren können, ohne das Transkript zu parsen. Jedes Ereignis, das dieses Feld trägt, schneidet es bei 32.768 Zeichen ab, mit derselben Markierung `… [+N chars]` wie die anderen Freitextfelder. Das ist weit großzügiger als die 1.000 bei `errorDetails` und Verwandten, weil es eine ganze Antwort statt eines Labels trägt, und es ist auf dieselbe Größenordnung wie die Obergrenze der Tool-Nutzlast ausgelegt. Nach **8 Fortsetzungen** (Blocks oder Feedback ohne Fehler) in einem Turn wird das Gate übergangen und der Turn endet; für diesen letzten, erzwungenen Stopp werden Hooks nicht befragt. Der Zähler gilt pro Turn: Der nächste Benutzer-Prompt beginnt neu, sodass sich ein lang laufendes Ziel über Turns erstrecken kann. Hook-Fehler schlagen offen fehl: Der Agent hält normal an.

`Stop`-, `SubagentStop`- und `PostToolUse`-Hooks haben standardmäßig ein Timeout von 600 Sekunden, weil diese Gates üblicherweise Builds oder Testsuiten ausführen und ein Hook mit Timeout offen fehlschlägt, die Prüfung also ohnehin nicht blockiert. Jedes andere Ereignis behält den Standard von 5 Sekunden. Setzen Sie `timeout` ausdrücklich, wenn ein Gate mehr braucht: `{ "type": "command", "command": "bin/verify.sh", "timeout": 1200 }`.

Das Gate läuft nur bei echten Abschlüssen. Ein Turn, der unterbrochen (Ctrl+C), verweigert oder am Turn-Limit abgeschnitten wurde, überspringt das Stop-Gate, wobei ein Ctrl+C, das eintrifft, während ein Stop-Hook bereits läuft, ihn mitten im Lauf beendet (siehe unten); Turns mit API-Fehler lösen `StopFailure` aus, und abgebrochene Turns lösen `StopCancelled` aus. `Esc` bricht nie einen laufenden Turn ab. Ein separates Stop tritt außerdem am Sitzungsende auf (`reason: "channel_closed"` oder `"shutdown"`); seine Entscheidungsausgabe wird geparst, aber ignoriert, da kein Turn mehr übrig ist, der fortgesetzt werden könnte. Ein Skript, das Stop-Auslösungen zählt oder darauf prüft, sollte `reason == "end_turn"` prüfen, damit die Auslösung am Sitzungsende es nicht verfälscht.

`StopFailure` dient nur der Beobachtung (nutzen Sie es, um Fehler zu protokollieren oder Warnungen zu senden; Ausgabe und Exit-Code werden ignoriert). Seine Eingabe trägt `error` (der klassifizierte Typ, den der Matcher prüft: `rate_limit`, `authentication_failed`, `invalid_request`, `server_error`, `max_output_tokens` oder `unknown` für alles, was die Laufzeit nicht unterscheiden kann; Kapazitätsfehler werden als `rate_limit` klassifiziert), `errorDetails` (das rohe Fehlerdetail, wenn verfügbar, bei 1000 Zeichen abgeschnitten; bei einer Verweigerung nicht vorhanden, deren Erklärung allein in `lastAssistantMessage` mitgeführt wird), `lastAssistantMessage` (der gerenderte Fehlertext, der in der Unterhaltung angezeigt wird; bei diesem Ereignis ist es der Fehler-String, nicht die Ausgabe des Assistenten) und `subagentType` (der Typ des Subagents, wenn der Turn in einem lief).

`StopCancelled` dient ebenfalls nur der Beobachtung. **Es läuft anstelle von `Stop`, wenn der Turn ohne Abschluss endet**, genauso wie `StopFailure` bei einem API-Fehler anstelle von `Stop` läuft.

Ein Turn meldet **höchstens eines** der drei, mit einer unten genannten Ausnahme: Auf einen `Stop`-Hook, der vollständig durchgelaufen ist, kann dennoch `StopCancelled` folgen, wenn der Benutzer während des Gates unterbricht, denn dann wurde dem Hook bereits mitgeteilt, dass der Turn endete. Jeder Turn, der das Modell ausführt und dann endet, fehlschlägt oder abgebrochen wird, meldet eines, mit Ausnahme der unten aufgeführten Fälle.

Wenn Ihr Host nie einen Wechsel in den Leerlauf verpassen darf, lauschen Sie zusätzlich auf die `Notification` `idle_prompt`. Sie deckt jede Ausnahme ab, in der die Sitzung noch lebt, mit einer Lücke: Eine Sitzung, deren einzige Aktivität ein vollständig durchgelaufener Bash-Modus-Befehl war, erhält weder die Meldung noch den Ping, während das Unterbrechen eines solchen beides erhält. `SessionEnd` deckt den Abbau ab. Der `idle_prompt`-Ping tritt etwa eine Minute nach der Beruhigung der Sitzung auf, setzt voraus, dass mindestens ein Turn geendet hat, und wird abgebrochen, wenn Sie zuvor eine weitere Nachricht senden.

Die Meldung eines abgebrochenen Turns wird außerhalb der Befehlsschleife der Sitzung verschickt, sodass eine Unterbrechung nie durch Ihren Hook verzögert wird. Die Meldung kann daher **nach** dem `UserPromptSubmit` des nächsten Turns eintreffen, und Turn-Ende-Meldungen sind über verschiedene Pfade hinweg nicht gegeneinander geordnet.

Ein Skript, das Beschäftigt und Leerlauf verfolgt, sollte nach den folgenden Regeln auf `promptId` schlüsseln. crok vergibt eine pro Turn, aber ein Client, der in `_meta` eine eigene liefert, ist für deren Eindeutigkeit selbst verantwortlich; behandeln Sie die ID daher als opak und beschränken Sie sie auf die Sitzung.

Jede Turn-Ende-Meldung läuft über einen Worker, sodass ein langsamer Hook die nächste Meldung verzögert, aber nie den Turn, zu dem sie gehört. Halten Sie die Timeouts von Beobachter-Hooks kurz.

Eine Unterbrechung, während ein `Stop`-Hook läuft, beendet diesen Hook mitten im Lauf, und der Turn meldet dann `StopCancelled`: Ein gestarteter `Stop`-Hook ist kein Versprechen, dass der Turn abgeschlossen wurde. Ein `StopFailure`-Hook läuft außerhalb des Turns, sodass eine Unterbrechung ihn nicht beenden kann, und dieser Turn hat bereits gemeldet, sodass kein `StopCancelled` folgt.

`Stop` ist ein Gate, daher löst es bei einem blockierenden Stop-Hook für jede Fortsetzungsrunde erneut aus; nur die Auslösung, die den Turn enden lässt, ist die Meldung, und ein Turn, der nach einem blockierten `Stop` abgebrochen wird oder fehlschlägt, meldet stattdessen das. Ein passiver Beobachter kann eine Fortsetzungs-Auslösung nicht von der letzten unterscheiden (`stopHookActive` ist bei beiden wahr), sodass eine nur auf `Stop` gestützte Oberfläche ab der ersten Fortsetzungs-Auslösung bis zum nächsten Prompt des Benutzers einen falschen Leerlauf zeigt, da kein `UserPromptSubmit` eine Fortsetzungsrunde markiert. Lassen Sie `Stop` im Zustandsskript weg, wenn Sie auch ein blockierendes Gate betreiben, und verlassen Sie sich stattdessen auf die `Notification` `idle_prompt`.

Manche Turns melden keines der drei:

- der Bash-Modus (`!`) und eingebaute Slash-Befehle, die vollständig durchlaufen. Das Unterbrechen eines solchen meldet weiterhin `user_interrupt`, ohne vorheriges `UserPromptSubmit`.
- ein Abbrechen-und-Senden, ein Zurückspulen oder ein eingereihter Prompt, der entfernt wurde, bevor er lief.
- der Sitzungsabbau, gemeldet durch das `Stop` am Sitzungsende und `SessionEnd`.
- ein Turn, dessen Stop-Hooks den Agent am Arbeiten hielten, bis das Fortsetzungslimit pro Turn den Stopp erzwang.
- ein Turn, in dem kein Stop-Hook vollständig durchlief, weil alle deaktiviert, nicht vertrauenswürdig oder fehlgeschlagen waren oder -- in einem Subagent -- weil ihre Matcher alle nicht zutrafen. Den Turn ungemeldet zu lassen ist Absicht: Ein späterer Abbruch oder Fehler kann ihn dann melden.
- ein Turn, der vom nächsten abgelöst wurde, während seine Meldung noch aufgebaut wurde.
- eine Meldung, die noch in der Warteschlange steht, wenn die Sitzung endet: Der Abbau wartet eine halbe Sekunde auf eingereihte Turn-Ende-Hooks, verwirft dann den Rest und bricht jeden noch laufenden Hook ab.
- ein Turn, der abgeschlossen wurde, sein `Stop` ausführte und erst dann beim Schreiben auf die Festplatte fehlschlug: Er meldete `Stop`, sodass kein `StopFailure` folgt. Der Fehler erscheint weiterhin in der Unterhaltung.

Die Eingabe von `StopCancelled` trägt:

- `reason`: die klassifizierte Ursache und der Wert, den der Matcher prüft. `user_interrupt` (Ctrl+C, eine Stopp-Schaltfläche des Clients oder ein `session/cancel` des Clients), `permission_rejected` (Sie haben einen Tool-Aufruf abgelehnt), `permission_cancelled` (Sie haben die Abfrage verworfen), `max_turns`, `no_progress` (der Agent stieg nach wiederholten Runden ohne Wirkung aus) oder `unknown` (ein Abbruch, den die Laufzeit nicht klassifizieren konnte, und der vorwärtskompatible Fallback). Der Matcher prüft nur dieses Feld, sodass ein Hook, der jeden vom Benutzer ausgelösten Stopp will, auf die Gründe abgleicht, die ihn interessieren, und `cancelledBy` aus der Nutzlast liest. Mit der Zeit können neue Gründe hinzukommen, behandeln Sie einen unbekannten Wert daher so, wie Sie `unknown` behandeln.
- `cancelledBy`: `user` für eine Unterbrechung, einen abgelehnten Tool-Aufruf oder eine verworfene Abfrage; `runtime` für alles, was der Agent selbst entschieden hat, etwa `max_turns` und `no_progress`; `unknown`, wenn `reason` `unknown` ist, da ein Abbruch, den die Laufzeit nicht klassifizieren konnte, nicht behaupten kann, der Benutzer sei unbeteiligt gewesen. Abgeleitet aus `reason`, sodass ein neuer Grund automatisch klassifiziert wird. Auch hier können Werte hinzukommen: Behandeln Sie einen unbekannten so, wie Sie `unknown` behandeln, statt anzunehmen, alles, was nicht `user` ist, sei die Laufzeit gewesen.
- `cancelTrigger`: die Geste, wenn der Client eine benannt hat, bei 64 Zeichen abgeschnitten, da ein Gestenname ein Token ist. Der mitgelieferte Pager sendet eine von dreien: `ctrl_c`, `mouse` (die Stopp-Schaltfläche auf dem Bildschirm) oder `dashboard_stop`. Er sendet nie `esc` (Esc bricht keinen Turn ab). Ein anderer Client kann einen beliebigen String senden, auch `esc`, und er wird wörtlich durchgereicht. Jeder Wert hier wird als `user_interrupt` klassifiziert, auch einer, der zufällig einen internen Namen wie `shutdown` buchstabiert, denn ein Client, der einen Abbruch verlangt, ist der Benutzer, der einen Abbruch verlangt; lesen Sie `cancelledBy` aus der Nutzlast, statt diesen String zu parsen. Weggelassen bei einem bloßen `session/cancel` und bei jedem von der Laufzeit ausgelösten Grund.
- `reasonDetails`: dieselbe Art Detail, die `StopFailure` in `errorDetails` ablegt, wenn die Laufzeit eines hat. Bei einem abgelehnten Tool-Aufruf ist es `<tool>: <why>`. Bei 1000 Zeichen abgeschnitten, wie `errorDetails` von `StopFailure`.
- `lastAssistantMessage`: was immer der Turn zum Zeitpunkt der Unterbrechung in die Unterhaltung übernommen hatte, falls etwas. Ein Ctrl+C während der Schlussantwort hinterlässt den zuletzt übernommenen Text oder nichts, wenn der Turn nie etwas übernommen hat. Abgeschnitten wie dasselbe Feld bei `Stop` und `StopFailure`.
- `subagentType`: der Typ des Subagents, wenn der Turn in einem lief, sodass ein Hook den Stopp eines verschachtelten Agents von dem der Sitzung unterscheiden kann. In der Hauptsitzung nicht vorhanden.

Der `timestamp` des Umschlags wird gesetzt, wenn der Hook dispatcht wird, nicht wenn der Turn endete. Die drei Turn-Ende-Ereignisse reihen sich hinter einem Worker ein, sodass eine Meldung, die auf einen langsamen Hook vor ihr wartet, einen späteren Zeitstempel trägt als der Moment, den sie beschreibt. Verwenden Sie `promptId` zur Korrelation, nicht die Uhr.

`StopCancelled` kann nicht blockieren: Der Turn ist bereits vorbei, und einen Hook einen Turn wieder öffnen zu lassen, den der Benutzer bewusst gestoppt hat, würde gegen den Benutzer arbeiten. Verwenden Sie `Stop`, wenn Sie den Agent am Arbeiten halten wollen.

Ein „Abbrechen-und-Senden“ (Tippen einer neuen Nachricht, während ein Turn läuft) löst **nicht** `StopCancelled` aus, weil der Turn ersetzt, nicht gestoppt wird und der Agent beschäftigt bleibt. Innerhalb eines Subagents löst ein `user_interrupt` ebenfalls nicht aus: Er folgt dem Abbruch des Elternteils, und das Signal auf Sitzungsebene ist das nützliche. Das eigene `max_turns`, `no_progress` oder eine abgelehnte Berechtigung eines Subagents löst dagegen aus. Der Matcher prüft nur `reason`, sodass ein Skript, das meldet, ob die Sitzung im Leerlauf ist, früh beenden sollte, wenn `subagentType` vorhanden ist.

Ein vollständiger Beschäftigt-/Leerlauf-Indikator braucht fünf Registrierungen. `UserPromptSubmit` markiert die Sitzung als beschäftigt;
`Stop`, `StopFailure` und `StopCancelled` lösen den Zustand auf, wie auch immer der Turn endete; die `Notification`
`idle_prompt` ist das Sicherheitsnetz für die Turns, die keines der drei melden. Wenn Sie nur
`StopCancelled` registrieren, bleibt der Host nach jedem normalen Turn beschäftigt.

```json
{
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "bin/turn-started.sh" }] }],
    "Stop": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh", "timeout": 10 }] }],
    "StopFailure": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }],
    "StopCancelled": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }],
    "Notification": [
      { "matcher": "idle_prompt", "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }
    ]
  }
}
```

Was die beiden Skripte richtig machen müssen:

- **Die neueste `promptId` verfolgen und Meldungen älterer Turns ignorieren.** Die Meldung eines abgebrochenen Turns wird außerhalb der Befehlsschleife verschickt, sodass sie nach dem `UserPromptSubmit` des nächsten Turns eintreffen kann.
- **Bedingungslos auflösen, wenn es keine `promptId` gibt.** Dann meldet crok über die Sitzung statt über einen Turn:
  den `idle_prompt`-Ping und das `Stop` am Sitzungsende. Das sorgt dafür, dass das Sicherheitsnetz bei einem Zurückspulen oder einem abgelösten Turn funktioniert, die nichts melden.
- **Eine `promptId`, deren Start Sie nie gesehen haben, als Leerlauf behandeln.** Ein unterbrochener Bash-Modus-Turn meldet ohne vorheriges `UserPromptSubmit`.
- **Früh beenden, wenn `subagentType` vorhanden ist.** Der Stopp eines Subagents ist nicht der der Sitzung.
- **Den Host auflösen, bevor Sie den Turn als erledigt aufzeichnen,** damit ein mitten im Lauf beendeter Hook den Turn korrigierbar zurücklässt. Lesen Sie diese Aufzeichnung zuerst erneut, damit Sie nur einen Turn löschen, den Sie selbst aufgezeichnet haben.
- **Auf einen lokalen Schreibvorgang beschränken.** Der Abbau gibt der gesamten Warteschlange der Turn-Ende-Meldungen eine halbe Sekunde,
  und jeder `SessionEnd`-Hook ist danach durch sein eigenes Timeout begrenzt (Standard 1,5 s; setzen Sie
  `CROK_SESSION_END_HOOKS_TIMEOUT_MS` in Millisekunden, um diesen Standard zu ändern, begrenzt auf 60 s).

`Stop` ist ein Gate, daher läuft dieser Eintrag auf dem kritischen Pfad des Turns: Halten Sie ihn schnell, geben Sie ihm ein `timeout` und beenden Sie mit 0, denn Exit 2 blockiert den Stopp und hält den Agent am Arbeiten. Lassen Sie `Stop` weg, wenn Sie auch ein blockierendes `Stop`-Gate betreiben, da eine Fortsetzungs-Auslösung den Host auflösen würde, während der Agent noch arbeitet; registrieren Sie stattdessen `SessionEnd`, das als Einziges eine Sitzung auflöst, die vor dem Ping endet.

Beide Skripte laufen auch in der eigenen Sitzung eines Subagents. Jedes Ereignis, das eines der Skripte liest, trägt dort `subagentType` und lässt es in der Hauptsitzung weg, sodass `[ -n "$subagentType" ] && exit 0` ein Kind aus beiden Hälften herausfiltert. Das ist am wichtigsten bei einem Hintergrund-Subagent, der den Turn des Elternteils überlebt und den Host sonst beschäftigt hielte, nachdem der Elternteil in den Leerlauf gegangen ist.

Die `Stop`-Eingabe trägt außerdem `backgroundTasks` und `sessionCrons`, sodass ein Hook „die Sitzung ist fertig“ von „die Sitzung pausiert und wartet darauf, dass Hintergrundarbeit sie wieder weckt“ unterscheiden kann. Beide Arrays sind leer, wenn nichts läuft oder geplant ist. Jeder Eintrag in `backgroundTasks` beschreibt einen laufenden Task: `id`, `type` (`shell`, `monitor` oder `subagent`), `status` und (je nach Typ) `command` (nur Shell-Tasks), `description` (die beobachtete Befehlszeile eines Monitors oder die Aufgabenbeschreibung eines Subagents) und `agentType` (Subagents). Jeder Eintrag in `sessionCrons` beschreibt ein geplantes Wecken (`scheduler_create` oder `/loop`): `id`, `schedule`, `recurring` und `prompt`. Der Wert `schedule` ist ein menschenlesbares Intervall wie `every 5 minutes`; crok-Zeitpläne sind Intervalle, keine Cron-Ausdrücke. Freitext-Felder der Einträge sind auf 1000 Zeichen begrenzt, mit einer Markierung `… [+N chars]` im String.

In einem Subagent löst das Gate als `SubagentStop` aus (`Stop`-Hooks im Agent-Frontmatter werden automatisch umgeleitet). Ein `Stop`-Hook steuert nur den Haupt-Agent.

`SubagentStop` löst einmal pro Subagent aus, am Ende des eigenen Turns des Subagents, wie bei Claude Code. Seine Eingabe trägt ein Feld `phase` (derzeit immer `"gate"`), das für die Vorwärtskompatibilität reserviert ist.

**Stop-Hooks von Claude Code portieren**: Das Ausgabevokabular (`decision`, `reason`, `continue`, `stopReason`, `additionalContext`) funktioniert unverändert. Prüfen Sie diese Liste auf das, was nicht zu Claude passt:

- **camelCase-Eingabe**: Der stdin-Umschlag von crok verwendet durchgehend camelCase-Schlüssel, wo Claude snake_case verwendet. Ein Skript, das `.stop_hook_active` oder `.background_tasks[].agent_type` liest, muss auf `.stopHookActive` und `.backgroundTasks[].agentType` umstellen (der snake_case-Schlüssel `hook_event_name` trägt den PascalCase-Wert von Claude, z. B. `"Stop"`; der camelCase-Schlüssel `hookEventName` trägt den snake_case-Wert von crok, z. B. `"stop"`). Über das grok-agent-sdk registrierte Hooks wandeln sowohl die Schlüssel der obersten Ebene als auch die Eintragsschlüssel von `backgroundTasks`/`sessionCrons` in snake_case um, sodass das `.backgroundTasks[].agentType` der Leitung im SDK als `.background_tasks[].agent_type` gelesen wird.
- **Feld `toolResult`**: Die Tool-Ausgabe von `PostToolUse` ist `toolResult` (SDK: `tool_result`); crok gibt außerdem einen snake-Alias `tool_response` aus, der `toolResult` kopiert, sodass ein Hook, der das `.tool_response` von Claude liest, unverändert funktioniert.
- **`updatedToolOutput` trägt bei eingebauten Tools die eigene Ausgabeform von crok**: Eine `PostToolUse`-Ersetzung für ein eingebautes Tool wird gegen die Ausgabe des Tools validiert, wie crok sie serialisiert -- das getaggte Objekt im `toolResult` dieses Ereignisses --, sodass eine gegen die Feldnamen einer anderen Laufzeit geschriebene als falsche Form geparst und ignoriert wird. Bei einem MCP-Tool gibt es keine Form zu erzwingen, daher geht `updatedToolOutput` wie sein Alias `updatedMCPToolOutput` durch. Siehe [PostToolUse-Ausgabe](#posttooluse-output).
- **Auslösung am Sitzungsende**: Am Sitzungsende tritt ein zusätzliches, nur beobachtendes Stop auf; filtern Sie auf `reason == "end_turn"` (siehe oben).
- **Intervall-Zeitpläne**: `sessionCrons[].schedule` ist ein menschenlesbares Intervall, nie ein Cron-Ausdruck.
- **Task-Typen**: `backgroundTasks[].type` ist nur `shell`, `monitor` oder `subagent`; die anderen Labels von Claude (`workflow`, `teammate`, …) werden nicht ausgegeben.
- **StopFailure-Klassen**: crok gibt sechs aus (`rate_limit`, `authentication_failed`, `invalid_request`, `server_error`, `max_output_tokens`, `unknown`). Kapazitätsfehler (503/529) werden als `rate_limit` klassifiziert. Ein Matcher auf eine Fehlerklasse, die crok nicht ausgibt, löst nie aus.
- **Standard-Timeout**: crok setzt für Beobachter-Hooks standardmäßig 5 Sekunden, was kürzer ist als bei den meisten. Setzen Sie bei einem importierten Hook, der echte Arbeit leistet, `timeout` ausdrücklich.
- **`UserPromptSubmit` blockiert, mit einer Lücke**: Exit 2 und `decision: "block"` lehnen den Prompt wie bei Claude ab, und ein blockierter Prompt gelangt nie in den Gesprächsverlauf -- aber stdout / `additionalContext` eines zulassenden Hooks wird verworfen, statt als Kontext hinzugefügt zu werden.
- **`StopCancelled` ist crok-spezifisch**: Eine Konfiguration, die es verwendet, ist nicht auf eine Laufzeit ohne Unterbrechungs-Hook portierbar.
- **`idle_prompt` löst bei jedem Turn-Ende aus**: crok löst es auch nach einem unterbrochenen oder fehlerhaften Turn aus, nicht nur nach einem abgeschlossenen, weil es einen Zustand statt eines Ergebnisses meldet. Seine `message` ist Anzeigetext und kann sich zwischen Releases ändern, gleichen Sie daher auf `notificationType` ab.
- **Die Subagent-Identität ist `subagentType`, nicht `agent_type`**: crok legt sie in die Nutzlast der Ereignisse, die in einem Subagent auslösen können, passend zu den eigenen `SubagentStart`/`SubagentStop`, statt in die gemeinsamen Felder.
- **Werte von permission_mode**: crok gibt `default`, `auto`, `plan` oder `bypassPermissions` aus. `acceptEdits`/`dontAsk` von Claude haben kein Gegenstück in crok (das `auto` von crok kommt dem am nächsten), sodass eine Prüfung wie `permission_mode === "acceptEdits"` nie zutrifft.
- **Gate-Timeouts von Clients (SDK)**: SDK-Gates für `Stop`/`SubagentStop` haben wie Datei-Hooks standardmäßig 600 Sekunden; Client-Gates für `PreToolUse` standardmäßig 30 Sekunden (der interaktive heiße Pfad). Beide lassen sich pro Matcher-Gruppe über `timeoutS` überschreiben, begrenzt auf 600.
- **`/goal`**: Die Zielschleife von crok ist ein eigenes Feature, das vor dem Stop-Gate läuft; sie ist kein Stop-Hook vom Typ Prompt.

Eine vollständige Weiterarbeits-Richtlinie in einem Skript:

```bash
#!/bin/bash
input=$(cat)
# Gate only genuine turn ends, not the session-end observe fire.
if [ "$(echo "$input" | jq -r '.reason')" != "end_turn" ]; then exit 0; fi
if ! bin/verify.sh >/dev/null 2>&1; then
  echo '{"decision": "block", "reason": "verify.sh failed; fix the failures before finishing"}'
fi
```

registriert als `{ "type": "command", "command": "bin/stop-gate.sh", "timeout": 300 }`, wobei `timeout` auf den Verifizierungsschritt abgestimmt ist. Der Hook löst nach jeder Fortsetzung erneut aus, und die eingebaute Obergrenze beendet den Turn nach 8; prüfen Sie `stopHookActive`, um bei Feedback, mit dem der Agent offensichtlich nichts anfangen kann, früher aufzugeben.

### Passive Hooks

Bei Ereignissen wie `SessionStart` oder `Notification` wird stdout ignoriert. Beenden Sie einfach bei Erfolg mit 0. Die Ausnahmen sind `PreToolUse` (siehe [Ausgabe (blockierende Hooks)](#output-blocking-hooks)), `Stop`/`SubagentStop` (siehe [Stopp-Entscheidungskontrolle](#stop-decision-control)) und `PostToolUse`, dessen stdout gelesen wird, obwohl es nichts blockiert (siehe [PostToolUse-Ausgabe](#posttooluse-output)).

### Umgebungsvariablen

Crok setzt bei jedem Hook-Prozess mehrere Umgebungsvariablen. Sie sind nützlich beim Schreiben kontext- oder Plugin-bewusster Hook-Skripte. Sie behalten die `GROK_`-Namen von grok, sodass für grok geschriebene Hooks und Plugins unverändert laufen; die `CROK_`-Namen gelten nur für Einstellungen, die crok liest.

#### Vom Runner eingefügte Variablen (immer verfügbar)

Diese Variablen werden vom Hook-Runner für **jeden** Hook gesetzt:

| Variable              | Beschreibung |
|-----------------------|-------------|
| `GROK_HOOK_EVENT`     | Der Name des Ereignisses, das den Hook ausgelöst hat (z. B. `pre_tool_use`, `session_start`, `post_tool_use`, `session_end`, `stop`, `notification`). |
| `GROK_HOOK_NAME`      | Der konfigurierte Name dieses bestimmten Hooks (enthält bei von Plugins bereitgestellten Hooks das Plugin-Präfix). |
| `GROK_SESSION_ID`     | Die eindeutige Kennung der aktuellen Crok-Sitzung. |
| `GROK_WORKSPACE_ROOT` | Absoluter Pfad zum Root des aktuellen Workspace. |
| `CLAUDE_PROJECT_DIR`  | Absoluter Pfad zum Workspace-Root. Ein mit Claude Code kompatibler Alias für `GROK_WORKSPACE_ROOT`, für jeden Hook gesetzt. |

Diese Variablen sind **reserviert**. Alle Werte, die Sie über das Feld `env` in Ihrem Hook-JSON dafür zu setzen versuchen, werden beim Laden entfernt (eine Warnung wird protokolliert), und der Runner fügt beim Start immer die echten Werte ein.

#### Variablen für Plugin-Hooks

Stammt ein Hook aus einem Plugin, fügt Crok zusätzlich die folgenden Variablen ein:

| Variable             | Beschreibung |
|----------------------|-------------|
| `GROK_PLUGIN_ROOT`   | Absoluter Pfad zum installierten Verzeichnis des Plugins. |
| `GROK_PLUGIN_DATA`   | Absoluter Pfad zum beschreibbaren Datenverzeichnis des Plugins (für Plugin-Zustand, Caches usw.). |

Diese Werte stellt das Plugin-System bereit. Bei den vier Plugin-bezogenen Schlüsseln (`GROK_PLUGIN_ROOT`, `GROK_PLUGIN_DATA` und ihre Claude-Aliase) stellt der Plugin-Adapter sicher, dass die offiziellen Plugin-Werte immer vor allen vom Benutzer deklarierten Werten in der `env`-Map des Hooks gewinnen.

#### Benutzerdefinierte Umgebungsvariablen

Sie können einem einzelnen Hook-Handler mit dem Feld `env` zusätzliche Umgebungsvariablen mitgeben:

```json
{
  "type": "command",
  "command": "bin/my-hook.sh",
  "env": {
    "MY_SECRET": "value",
    "LOG_LEVEL": "debug"
  }
}
```

Diese Variablen werden an den Hook-Prozess durchgereicht, können aber die oben aufgeführten reservierten Runner- oder Plugin-Variablen nicht überschreiben.

#### Variablen in den Feldern `command` und `url` verwenden

Sowohl `command` als auch `url` unterstützen die Expansion von `${VAR}` und `$VAR`. In Windows PowerShell werden bekannte `$VAR`-Verweise in `$env:VAR` umgeschrieben, damit sie die Umgebung des Kindprozesses lesen. Zur Expansion beim Laden vs. zur Laufzeit, zur Suchreihenfolge der `env`-Map und zu Parameter-Expansions-Modifikatoren (z. B. `${VAR:-default}`) siehe die Referenz zu benutzerdefinierten Hooks.

---

## HTTP-Hooks

Rufen Sie statt eines lokalen Skripts einen entfernten Endpunkt auf:

```json
{ "type": "http", "url": "https://hooks.example.com/grok-event", "timeout": 15 }
```

Der vollständige Ereignis-Umschlag wird als JSON per POST gesendet.

---

## Hooks in der TUI verwalten

### Der Tab Hooks

Drücken Sie `Ctrl+L` in Terminals außerhalb der VS-Code-Familie, um das Erweiterungs-Modal (Tab Plugins) zu öffnen, oder führen Sie `/hooks` aus (jedes Terminal; erforderlich in der VS-Code-Familie, wo `Ctrl+L` das Einwerfen ist), um es im Tab Hooks zu öffnen. Im Tab **Hooks**:

| Taste | Aktion |
|-----|--------|
| `r` | Alle Hooks von der Festplatte neu laden |
| `a` | Einen eigenen Hook per Pfad hinzufügen |
| `x` | Die ausgewählte Hook-Quelle entfernen (fragt nach Bestätigung; zum Bestätigen kleines `y` drücken) |
| `Space` | Den ausgewählten Hook aktivieren oder deaktivieren |
| `f` | Den Statusfilter durchschalten (Alle / Aktiviert / Deaktiviert) |

Hooks sind nach Quelle gruppiert: **Global**, **Projekt**, **Plugin** und **Benutzerdefiniert**.

Jeder Hook zeigt:
- das **Ereignis**, bei dem er auslöst
- den **Befehl** oder die **URL**, die ausgeführt wird
- die **Timeout**-Dauer
- den **Status**: aktiviert oder `[disabled]`

### Slash-Befehle

```
/hooks-list           # Show hooks loaded in this session
/hooks-trust          # Trust this project for hook execution
/hooks-add <path>     # Add a custom hook file or directory
/hooks-remove <path>  # Remove a custom hook
/hooks-untrust        # Revoke trust for this project
```

In der TUI-Pager-Ansicht erscheinen die einzelnen `/hooks-*`-Befehle nicht in der Slash-Befehl-Liste. Das Modal `/hooks` deckt das Auflisten, Hinzufügen, Entfernen sowie Aktivieren oder Deaktivieren von Hooks ab; das Projektvertrauen wird über `/hooks-trust` (oder die Aktion Trust des Modals) verwaltet, die den oben beschriebenen einheitlichen Ordner-Vertrauensspeicher schreibt.

### Aktivieren/Deaktivieren pro Hook

Aktivieren oder deaktivieren Sie einen einzelnen Hook zur Laufzeit, indem Sie im Tab Hooks `Space` drücken. Die Änderung wirkt sofort, ohne die Sitzung neu zu starten.

### Neuladen mitten in der Sitzung

Drücken Sie `r` im Tab Hooks, um alle Hooks von der Festplatte neu zu laden. Crok liest jede Hook-Quelle erneut, sodass Änderungen an Hook-Dateien, die Sie während der Sitzung vorgenommen haben, übernommen werden.

---

## Hooks in der Statuszeile und im Scrollback

Hooks sind leise, es sei denn, sie halten den Turn auf oder ändern seinen Kurs:

- Solange der Turn auf einen Hook-Batch blockiert ist (ein `PreToolUse`-Gate vor einem Tool, das `UserPromptSubmit`-Gate, ein `Stop`-Gate), zeigt die Statuszeile `Running pre_tool_use hook…` (oder `Running 3 stop hooks…`), sobald der Batch etwa 300 ms gelaufen ist. Der Timer zählt ab dem Start des Batches, sodass ein langsamer Hook seine volle Wartezeit zeigt; ein schneller zeigt sich nie.
- Ein Hook, der lief und zuließ, hinterlässt keine Spur. Seine stdout wird nicht angezeigt.
- Ein Hook, der einen Tool-Aufruf ablehnt, einen Prompt blockiert oder den Agent stoppt oder fortsetzt, erhält eine Annotationszeile mit dem Grund. Hooks aus `~/.crok`, Projekt- und Plugin-Dateien werden namentlich genannt; Hooks aus der verwalteten Konfiguration lesen sich als „a managed policy hook“.
- Ein Hook, der fehlschlägt (Exit-Code ungleich null, Timeout, Absturz, fehlerhafte Ausgabe), erhält eine Zeile: `<event> hook (<name>) failed, ignored: <reason>`, wobei der Grund der Exit-Code mit der ersten stderr-Zeile oder das Timeout ist. „Ignored“ ist wörtlich gemeint: Fehler schlagen offen fehl, sodass der Tool-Aufruf oder Turn weiterläuft, als hätte der Hook zugelassen.

Zeilen für Ablehnung und Fehler tragen denselben Aufzählungspunkt wie die Tool-Zeilen, sodass sie sich als Teil des Tool-Aufrufs darüber lesen.

Diese Zeilen erscheinen nur, wenn die Plugins-Oberfläche aktiviert ist (der Standard).

---

## Beispiel: sicherer Shell-Wächter

Gefährliche Shell-Befehle blockieren:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "bin/safe-shell.sh", "timeout": 5 }
        ]
      }
    ]
  }
}
```

Wobei `bin/safe-shell.sh` lautet:

```bash
#!/bin/sh
INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.toolInput.command // empty')

# Block destructive patterns
if echo "$CMD" | grep -qE '(rm -rf /|mkfs|dd if=|:(){ :|& };:)'; then
  echo '{"decision": "deny", "reason": "Blocked potentially destructive command"}' 
  exit 2
fi

echo '{"decision": "allow"}'
```

---

## Sicherheitshinweise

- Globale Hooks (`~/.crok/hooks/`) laufen mit Ihren Benutzerrechten; behandeln Sie sie wie Shell-Skripte.
- Projekt-Hooks erfordern Ordner-Vertrauen (`/hooks-trust` oder `--trust`, dasselbe Tor wie bei repo-lokalen MCP-/LSP-Servern), um Supply-Chain-Angriffe durch bösartige Repos zu verhindern.
- HTTP-Hooks senden Sitzungsdaten; verwenden Sie nur vertrauenswürdige Endpunkte.
- Ein `PostToolUse`-Hook bestimmt, was das Modell für diesen Tool-Aufruf liest -- er kann Anweisungen hinzufügen oder die Ausgabe ganz ersetzen --, vertrauen Sie ihm also so, wie Sie einem `PreToolUse`-Gate vertrauen. Scrollback und Transkript behalten die echte Ausgabe, sodass eine Ersetzung für Sie immer sichtbar ist.

---

## Bewährte Vorgehensweisen

1. **Halten Sie Hooks schnell**: Lang laufende Hooks blockieren die Oberfläche. Verwenden Sie wo möglich Hintergrundprozesse (`&`) oder asynchrone Verarbeitung.
2. **Blockieren Sie mit einem ausdrücklichen `deny`**: Hooks schlagen bei jedem Fehler offen fehl, sodass ein Hook, der abstürzt, das Tool nicht blockiert. Um eine Richtlinie durchzusetzen, muss Ihr Hook vollständig durchlaufen und `{"decision":"deny","reason":"..."}` auf stdout ausgeben. Behandeln Sie Fehler immer innerhalb Ihres Skripts, damit es eine ausdrückliche Entscheidung zurückgeben kann.
3. **Verwenden Sie absolute Pfade oder Pfade relativ zur Hook-Datei**: Skripte in `bin/` neben der JSON-Datei sind portabel.
4. **Testen Sie mit dem Modal**: Drücken Sie `Ctrl+L` (außerhalb der VS-Code-Familie) oder führen Sie `/hooks` aus, um zu prüfen, dass Hooks geladen sind und zutreffen, bevor Sie sich auf sie verlassen.
5. **Versionieren Sie Projekt-Hooks**: Committen Sie `.grok/hooks/` (aber nie Geheimnisse).

---

## Fehlerbehebung

- **Hook läuft nicht?** Drücken Sie `Ctrl+L` außerhalb der VS-Code-Familie (oder führen Sie überall `/hooks` aus), um zu sehen, ob er geladen ist und zutrifft.
- **Projekt-Hooks werden ignoriert?** Der Ordner ist möglicherweise nicht vertrauenswürdig. Führen Sie `/hooks-trust` aus (oder starten Sie mit `--trust` neu).
- **Skript nicht gefunden?** Prüfen Sie, dass der Pfad relativ zur `.json`-Datei ist und das Skript ausführbar ist (`chmod +x`).
- **Fehler sehen?** Erfassen Sie Logs, indem Sie mit `RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok` starten, und prüfen Sie dann `/tmp/crok.log`.
