# Subagents und Personas

Subagents sind unabhängige untergeordnete Sitzungen, die Aufgaben parallel bearbeiten. Jeder Subagent hat sein eigenes Kontextfenster, sodass der Haupt-Agent Arbeit (Recherche, Implementierung, Tests und Code-Review) delegieren kann, ohne seinen eigenen Kontext zu verbrauchen. Ein Subagent meldet dem Elternteil eine Zusammenfassung zurück, wenn er fertig ist.

Subagents sind standardmäßig aktiviert.

---

## Agents und Personas

Agents und Personas passen beide das Verhalten an, wirken aber auf unterschiedlichen Ebenen:

| | **Agents** | **Personas** |
|---|---|---|
| **Was sie konfigurieren** | Die ganze Sitzung: Modell, Tools, Prompt-Modus, System-Prompt | Eine Verhaltensschicht, die dem Prompt eines Subagents hinzugefügt wird |
| **Geltungsbereich** | Primäre Sitzung oder Subagent | Nur Subagents |
| **Wie Sie sie festlegen** | Beim Start oder mit Agent-Definitionen (`.md`-Dateien in `.grok/agents/` oder `~/.crok/agents/`) | In `config.toml` (`[subagents.personas]`) oder `.toml`-Dateien unter `.grok/personas/`; wird bei der Auflösung des Subagents angewendet |
| **Was sie steuern** | Modell, Tool-Verfügbarkeit, Prompt-Text, Skills | Tonfall, Ausgabeformat, Aufgabenfokus sowie Ein-/Ausgabe-Verträge |
| **Wer sie bearbeitet** | Sie -- im Agents-Modal erstellen, löschen oder umschalten oder Dateien bearbeiten | Sie -- eigene Personas in der Konfiguration oder in Dateien definieren; mitgelieferte Personas sind schreibgeschützt |
| **Beispiele** | `crok-build`, `explore`, `plan` | `researcher`, `concise` |

Ein Agent definiert die Sitzung selbst. Eine Persona prägt, wie sich ein Subagent innerhalb einer Sitzung verhält. Ein Subagent läuft immer als Agent-Typ (zum Beispiel `general-purpose`), und die Auflösung kann eine Persona darüberlegen.

Verwalten Sie beides im Agents-Modal. Öffnen Sie es mit `/config-agents` (Alias `/agents`) oder öffnen Sie den Tab Personas direkt mit `/personas`. Das Modal hat zwei Tabs: **Agenten** und **Personas**.

---

## Subagents deaktivieren

Deaktivieren Sie Subagents mit einem CLI-Flag, einer Umgebungsvariablen oder der Konfigurationsdatei (höchste Priorität zuerst). Dieselben Regeln gelten für die interaktive `crok`-TUI, `crok agent stdio` und Headless-Läufe.

```bash
crok --no-subagents                  # This session only
export CROK_SUBAGENTS=0              # Environment variable
```

```toml
# ~/.crok/config.toml
[subagents]
enabled = false
```

Nur ein ausdrückliches `enabled = false` schaltet Subagents ab. Eine Tabelle `[subagents]`, die `max_depth`, `[subagents.models]` oder `[subagents.toggle]` ohne Schlüssel `enabled` setzt, lässt sie eingeschaltet.

---

## So funktionieren Subagents

Erkennt der Haupt-Agent Arbeit, die er delegieren kann, ruft er das Tool `spawn_subagent` auf, um eine untergeordnete Sitzung zu starten. Das Kind läuft mit:

- Seinem eigenen Kontextfenster, unabhängig vom Elternteil
- Einem Tool-Set, das durch seinen Agent-Typ und einen optionalen Fähigkeitsmodus bestimmt wird
- Optionalen Persona-Anweisungen, die bei der Auflösung angewendet werden

Der Elternteil erhält die Ausgabe des Kindes -- meist eine Zusammenfassung --, wenn das Kind fertig ist.

---

## Eingebaute Agent-Typen

Eingebaute Typen existieren weiterhin als Host-Typen. Das Modell kann sie nicht beim Namen wählen. Ein weggelassener `subagent_type` ist `general-purpose`.

| Typ               | Beschreibung                                         |
| ----------------- | ---------------------------------------------------- |
| `general-purpose` | Standardtyp. Agent mit vollem Funktionsumfang für jede Aufgabe.    |
| `explore`         | Recherche-Agent. Durchsucht, liest, greppt und führt Shell-Befehle aus, bearbeitet aber keine Dateien. Verwenden Sie ihn für die Untersuchung der Codebasis. |
| `plan`            | Planungs-Agent. Erkundet die Codebasis und erstellt einen strukturierten Implementierungsplan; bearbeitet keine Dateien. |

Von Projekt oder Benutzer definierte Agents können neue Typen hinzufügen oder diese eingebauten Typen namentlich überlagern.

`spawn_subagent` hat ein optionales Enum `subagent_type`, wenn Plugin-, Projekt- oder Benutzer-Agents existieren. Seine Werte sind diese Agents, zum Beispiel `my-plugin:reviewer`. Eingebaute Namen und von xAI mitgelieferte Agents werden nicht aufgeführt. Schränkt die `tools`-Liste eines Elternteils das Starten mit `Agent(...)` ein, zeigt das Enum nur die erlaubten Typen. Ein unbekannter Typ lässt den Aufruf mit der Liste der gültigen Typen fehlschlagen.

---

## Personas

Eine Persona ist eine benannte Verhaltensschicht. Ihre Anweisungen werden als `<system-reminder>` in die Unterhaltung des Subagents eingefügt, was Tonfall, Ausgabeformat und Aufgabenfokus prägt, ohne den Agent-Typ, das Modell oder die Tools des Subagents zu ändern.

Definieren Sie Personas in `config.toml` oder in `.toml`-Dateien:

```toml
[subagents.personas.researcher]
instructions = "You are a thorough researcher. Always cite specific file paths."
description = "Deep investigator."
```

Crok Build erkennt dateibasierte Personas an diesen Orten, in der Reihenfolge ihrer Priorität:

- `.grok/personas/*.toml` (Projekt)
- `~/.crok/personas/*.toml` (Benutzer)
- Das Verzeichnis der mitgelieferten Personas (niedrigste Priorität)

Jede Datei definiert eine Persona, und der Dateiname (ohne Endung) wird zum Namen der Persona. Inline-Personas in `config.toml` haben Vorrang vor Dateien. Es werden nur `.toml`-Dateien erkannt.

Verwalten Sie Personas im Tab Personas des Agents-Modals (`/personas`). Mitgelieferte Personas sind schreibgeschützt; von Ihnen definierte Personas sind bearbeitbar.

> **Hinweis:** Crok Build wendet Personas über die Auflösung von Subagents und Rollen an, nicht über einen Parameter von `spawn_subagent`. Der Haupt-Agent übergibt beim Starten eines Kindes keinen Persona-Namen.

### Persona-Felder

| Feld                | Beschreibung                                                         |
| ------------------- | ------------------------------------------------------------------- |
| `instructions`      | Inline-Anweisungstext, der als Persona-Schicht angewendet wird.               |
| `instructions_file` | Pfad zu einer Anweisungsdatei, die beim Start geladen und nach `instructions` zusammengeführt wird. |
| `description`       | Kurze Zusammenfassung im Persona-Katalog. Fällt auf den ersten Absatz von `instructions` zurück. |
| `inputs` / `outputs`| Deklarierter Eingabe- und Ausgabe-Vertrag (siehe unten).                     |
| `model`             | Modell-Überschreibung, die angewendet wird, wenn die Persona verwendet wird.                    |
| `reasoning_effort`  | Reasoning-Aufwand, der angewendet wird, wenn die Persona verwendet wird.                  |
| `default_isolation` | Standard-Isolationsmodus (`none` oder `worktree`).                      |

### Ein-/Ausgabe-Verträge

Eine Persona kann die Eingaben deklarieren, die sie erwartet, und die Ausgaben, die sie erzeugt. Der Eltern-Agent liest sie, um zu wissen, welchen Kontext er liefern und welche Artefakte er erwarten soll. So können Sie Personas verketten, sodass die Ausgabedatei einer Persona zur Eingabedatei der nächsten wird:

```toml
[[subagents.personas.reviewer.inputs]]
name = "review_file"
io_type = "file"
required = true
description = "Path to the code under review"

[[subagents.personas.reviewer.outputs]]
name = "summary_file"
io_type = "file"
required = false
description = "Path to write review notes"
```

Jedes Feld hat einen `name`, einen `io_type` (Standard `file`), ein Flag `required` und eine `description`.

### Persona-Auflösung

Wenn eine Persona gilt, löst Crok Build das wirksame Modell und den Reasoning-Aufwand in dieser Reihenfolge auf, höchste Priorität zuerst:

1. Ausdrückliche Überschreibung beim Start
2. Standard der Rolle
3. Standard der Persona
4. Eltern-Sitzung

Die Isolation folgt für die ersten drei Schritte derselben Reihenfolge, hat aber den Standard `none` (kein Worktree), statt von der Eltern-Sitzung zu erben.

Wird eine Persona angefordert, kann aber nicht aufgelöst werden -- sie wird nicht gefunden, hat keine Anweisungen oder ihre `instructions_file` ist unlesbar --, schlägt der Start fehl.

---

## Subagents starten

Der Haupt-Agent ruft das Tool `spawn_subagent` auf. Seine Parameter:

| Parameter           | Beschreibung                                                       |
| ------------------- | ---------------------------------------------------------------- |
| `prompt`            | Der vollständige Aufgaben-Prompt für den Subagent.                           |
| `description`       | Ein kurzes Label für die Aufgabe (3-5 Wörter).                          |
| `run_in_background` | Im Hintergrund ausführen und eine Subagent-ID zurückgeben. Standardmäßig `true`. |
| `isolation`         | `none` (gemeinsamer Workspace, der Standard) oder `worktree` (isolierter Git-Worktree). |
| `resume_from`       | Die Unterhaltung eines abgeschlossenen Subagents fortsetzen. Übergeben Sie dessen Subagent-ID. |
| `cwd`               | Arbeitsverzeichnis für den Subagent. Schließt sich mit `isolation: worktree` gegenseitig aus; wird ignoriert, wenn `resume_from` gesetzt ist (das fortgesetzte Kind erbt das Verzeichnis seiner Quelle). |

Wenn Sie einen Subagent im Hintergrund ausführen, rufen Sie sein Ergebnis später mit `get_command_or_subagent_output` ab.

### Nachrichten an Subagents senden

Das Tool `send_subagent_message` ist standardmäßig aus. Aktivieren Sie es mit `CROK_ACTIVE_AGENT_MESSAGES` oder `[features] active_agent_messages`.

Die Root-Sitzung kann einem Subagent, den sie besitzt, ein Follow-up senden. Ist das Flag an, erhält auch ein berechtigtes Kind das Tool:

- `subagent_id: "parent"` zielt auf den aktiven Eltern-Subagent dieses Kindes.
- Eine dauerhafte Agent-ID zielt auf einen anderen lokalen Subagent. Ein geeigneter abgeschlossener Subagent wird mit derselben Identität fortgesetzt.

Ein Kind, dessen Elternteil die Root-Sitzung ist, kann der Root keine Nachricht senden. Kuratierte Harness-Tool-Sets erhalten das Tool nie. Ein Fähigkeitsmodus, der diese Art ausschließt, entfernt es ebenfalls.

Kind-Absender sind begrenzt: 4 Nachrichten gleichzeitig unterwegs pro Absender-Ziel-Paar und 32 ausgehende Nachrichten pro Absenderversuch. Ein Senden über dem Limit gibt `QuotaExceeded` zurück.

Ein inaktiver Subagent wacht immer mit der Nachricht als nächstem Turn auf. Bei einem aktiven Subagent steuert der optionale Parameter `delivery`, wie die Nachricht ankommt:

- `steer` (der Standard) steigt an seinem nächsten sicheren Punkt in den aktuellen Turn ein.
- `queue` wartet als geschützter späterer Turn, statt in den aktiven Turn einzutreten.
- `interject` ist dringend: Es wird vor ausstehenden Steers am frühestmöglichen sicheren Punkt zugestellt und unterbricht einen Subagent, der blockiert auf Hintergrundarbeit wartet, damit der Subagent die Nachricht sofort liest. Nur der Warte-Aufruf endet früher. Die Hintergrundarbeit läuft weiter.

Ist der Subagent aktiv, aber zwischen zwei Turns, werden `steer` und `interject` jeweils zu einem geschützten eingereihten Turn, mit dem der Subagent startet. Das ältere Flag `queue: true` wird weiterhin akzeptiert und bedeutet `delivery: "queue"`. `delivery` gewinnt, wenn beide vorhanden sind.

Das Transkript zeigt jedes Senden als einzeilige `Message`-Zeile: ein Verb für das Ergebnis, dann das Label des Subagents (seine Persona, Rolle, sein Tag oder der Ersatz Subagent) und seine Beschreibung in geschwungenen Anführungszeichen, wie seine Scrollback-Zeile `Subagent …: “…”` sie zitiert, begrenzt auf die erste Zeile und 40 Zeichen. Das Verb trägt die Zustellart, sodass ein Steer unmarkiert bleibt:

- `Message sent to Subagent “find callers”` (steer)
- `Message queued for Subagent “find callers”` / `Message interjected to Subagent “find callers”`
- `Message sending to …` mit einem animierten Aufzählungspunkt, solange das Senden unterwegs ist
- `Message rejected · Subagent “find callers”` bei einem abgelehnten Senden, `Message unconfirmed · Subagent “find callers”` bei einem, das die Shell nicht bestätigen konnte
- `Message sent to parent`, wenn ein Kind seinem Elternteil eine Nachricht sendet

Die eingeklappte Zeile zeigt nie die Nachricht oder den Grund. **Right** (oder `l`/`e` im Vim-Modus) klappt die Zeile auf und zeigt die angeforderte Zustellart, den vollständigen Nachrichtentext und den Grund eines abgelehnten oder unbestätigten Sendens; **Left** (oder `h`) klappt sie wieder zu. **Enter**, **Ctrl+F** oder ein Doppelklick auf die Zeile öffnet die Ansicht dieses Subagents, genau wie bei seiner `Subagent`-Zeile (Right/Left falten sie weiterhin). Wurde der Subagent in dieser Sitzung nie gestartet (ein Headless-`crok export` oder eine ID aus einer anderen Sitzung), nennt die Zeile ihn `subagent …xxxxxxxx` aus den letzten 8 Zeichen seiner ID, zeigt aufgeklappt die rohe `Subagent ID:` und lässt sich nicht öffnen.

---

## Fähigkeitsmodi

Der Fähigkeitsmodus ist kein Argument beim Start. Die Tools eines Kindes ergeben sich aus seinem **Agent-Typ** und jedem **Standard von Rolle / Definition**. `general-purpose` ist uneingeschränkt (`all`). Die eingebauten Typen `explore` und `plan` lesen, durchsuchen und führen Shell-Befehle aus, können aber keine Dateien bearbeiten.

| Modus        | Lesen | Schreiben | Ausführen | Beschreibung                                  |
| ------------ | ---- | ----- | ------- | -------------------------------------------- |
| `read-only`  | Ja  | Nein    | Nein      | Lesen, durchsuchen und untersuchen (auch Websuche und LSP); keine Dateiänderungen und keine Shell. |
| `read-write` | Ja  | Ja   | Nein      | Lesen, dazu Dateien erstellen, bearbeiten, löschen und verschieben. Keine Shell. |
| `execute`    | Ja  | Nein    | Ja      | Lesen, dazu Shell-Befehle und Hintergrundaufgaben ausführen. Keine Dateiänderungen. |
| `all`        | Ja  | Ja   | Ja     | Uneingeschränkter Tool-Zugriff. Standard für `general-purpose`. |

---

## Kontextvererbung

### resume_from

Der Parameter `resume_from` lässt einen neuen Subagent dort weitermachen, wo ein abgeschlossener aufgehört hat, was bei mehrstufigen Workflows nützlich ist:

1. Starten Sie einen Recherche-Subagent, um ein Problem zu untersuchen.
2. Starten Sie einen zweiten Subagent mit `resume_from` auf die ID des ersten Subagents, damit er mit dem vollständigen Recherche-Kontext weitermacht.

Der neue Subagent erbt Transkript, Tool-Zustand und Modell der Quelle; sein System-Prompt und seine Tools werden aus der aktuellen Agent-Definition neu gerendert. Die Quelle muss abgeschlossen (nicht laufend) sein, zur aktuellen Sitzung gehören und denselben Agent-Typ verwenden.

### MCP-Vererbung

Die primäre Sitzung legt das Frontmatter `mcpServers` des aktiven Agents namentlich über die Zusammenführung von Festplatte und Client (Header aus agent.md schlagen `config.toml`). Das Wechseln des primären Agents ersetzt diese Überlagerung nur durch den neuen Platz. Inline-`mcpServers` eines Kindes werden weiterhin zu eigenen Clients und schlagen geerbte gemeinsame Clients. Plugin-Agents können keine `mcpServers` deklarieren.

Subagents erben standardmäßig die **bereits verbundenen** MCP-Server der Eltern-Sitzung. Das umfasst lokale stdio-/HTTP-Server und Plugin-Agents (zum Beispiel `my-plugin:reviewer`). Das Kind entdeckt und ruft diese Tools mit `search_tool` / `use_tool` auf dieselbe Weise auf wie der Elternteil.

Steuern Sie die Vererbung mit dem Agent-Frontmatter `mcpInheritance`:

| Wert | Wirkung |
| ----- | ------ |
| `all` (Standard, wenn weggelassen) | Jeden vom Elternteil verbundenen MCP-Server erben |
| `none` | Keine MCP-Server des Elternteils erben |
| `named: [server, …]` | Nur die aufgeführten Servernamen erben |
| `except: [server, …]` | Alle Server des Elternteils außer den aufgeführten Namen erben |

Beispiel:

```yaml
---
name: research-only
description: Read MCP tools but not internal connectors
tools: search_tool, use_tool, Read
mcpInheritance:
  except:
    - internal-tools
---
```

**Plugin-Agents** erben MCP des Elternteils auf dieselbe Weise. Aus Sicherheitsgründen dürfen sie weiterhin nicht:

- Eigene `mcpServers` im Agent-Frontmatter deklarieren (wird mit einer Warnung ignoriert)
- Hooks im Agent-Frontmatter deklarieren
- `permissionMode: bypassPermissions` setzen

In Plugins gebündelte MCP-Server (Plugin-`.mcp.json`) werden, nachdem dem Plugin vertraut wurde, weiterhin an den **Elternteil / die Sitzung** angehängt -- sie sind keine nur für Kinder geltende Frontmatter-Deklaration. Siehe [Plugins](09-plugins.md) und [MCP-Server](07-mcp-servers.md).

---

## Isolation: Worktree-Modus

Für Aufgaben, die Dateien ändern, führen Sie einen Subagent mit `isolation: worktree` in einem isolierten Git-Worktree aus. So geraten die Änderungen des Kindes nicht mit denen des Elternteils in Konflikt:

- Der Subagent arbeitet in seiner eigenen Kopie des Arbeitsbaums.
- Seine Änderungen bleiben vom Elternteil isoliert, bis Sie sie zusammenführen.
- Das Ergebnis des Subagents enthält den Worktree-Pfad.

Crok Build verwaltet Worktrees über die Erweiterungsmethoden `x.ai/git/worktree/*`, einschließlich einer Apply-Operation, die Änderungen ins Haupt-Arbeitsverzeichnis zurückführt.

---

## Konfiguration

### Umschalter pro Typ und Modell-Überschreibungen

Deaktivieren Sie bestimmte Agent-Typen oder leiten Sie sie auf ein anderes Modell um:

```toml
[subagents.toggle]
explore = true                       # default -- omit to keep enabled
plan = false                         # disable the plan subagent

[subagents.models]
explore = "grok-4.6"                 # route explore to a specific model
```

Modell-Überschreibungen pro Typ gelten für jeden Elternteil. Ohne Überschreibung erbt ein Subagent das Modell des Elternteils.

### Modellauswahl durch den Agent

Das Tool `spawn_subagent` bietet dem Agent ein Argument `model`, und seine Beschreibung listet die Modelle auf, die Sie wählen können, für den Fall, dass Sie ausdrücklich einen Subagent mit einem anderen Modell verlangen. Mit `[features] subagent_model_inheritance = true` (oder `CROK_SUBAGENT_MODEL_INHERITANCE=1`) werden beide ausgeblendet, sobald jedes Modell in Ihrer Auswahl ein xAI-Modell ist: Subagents erben dann immer das Modell des Elternteils, und ein Start, der dennoch eines nennt, schlägt mit einer Nachricht fehl, die den Agent bittet, es ohne zu wiederholen. Kataloge mit einem Drittanbieter-Modell, einem Modell ohne deklarierte Familie oder einem noch ladenden Katalog behalten das Argument. `[subagents.models]`-Fixierungen, Rollen und Personas bleiben unberührt. Wird beim Start einer Sitzung gelesen; eine Änderung erfordert einen Neustart. Rangfolge: eine Fixierung per `requirements.toml`/MDM, dann die Umgebungsvariable, dann `config.toml`, dann Remote-Einstellungen, dann der Standard (aus).

Sie können es auch über `/settings` → Modelle → **Subagenten-Modellvererbung** umschalten:

- An: Crok kann keine Modelle für Subagents festlegen
- Aus: Crok darf für einen Subagent ein anderes Modell wählen. Wirkt nach einem Neustart.
- HINWEIS: Diese Einstellung gilt nur, wenn alle Modelle die xAI-„model_family“ haben. Sie müssen diese Einstellung wahrscheinlich nicht konfigurieren.

Die Zeile zeigt den Wert, der nach dem Neustart gilt. Das Umschalten schreibt `[features] subagent_model_inheritance = true` oder `= false` (ein ausdrückliches `false` überschreibt ein Remote-`true`); `d` (Zurücksetzen) löscht den Schlüssel, sodass `managed_config.toml`, Remote-Einstellungen oder der Standard wieder gelten. Bereits laufende Agents behalten den Modus, mit dem sie gestartet sind. Entscheidet eine Ebene über den Wert, die Ihre `config.toml` nicht überschreiben kann -- eine Fixierung per `requirements.toml`/MDM, die Umgebungsvariable, die Überlagerung `CROK_CONFIG` oder eine aktive Kampagne --, werden sowohl das Umschalten als auch das Zurücksetzen mit einem Toast abgelehnt, der diese Ebene nennt.

### Eigene Rollen und Personas

Definieren Sie eigene Rollen mit eigenen Fähigkeits- und Modell-Standards:

```toml
[subagents.roles.researcher]
description = "Deep research agent"
default_capability_mode = "read-only"
model = "grok-4.6"
prompt_file = ".grok/prompts/researcher.md"
```

Definieren Sie eigene Personas mit Verhaltensanweisungen:

```toml
[subagents.personas.concise]
instructions = "Be concise. No filler words."
# instructions_file = ".grok/personas/concise.md"  # or load from a file
```

Crok Build erkennt Rollen auch aus `.grok/roles/*.toml` und Personas aus `.grok/personas/*.toml`. Inline-Definitionen in `config.toml` haben Vorrang vor Dateien.

---

## Das Aufgaben-Panel (TUI)

Crok Build zeigt laufende und abgeschlossene Arbeit in Seiten-Panels auf dem Agent-Bildschirm:

- Drücken Sie `Ctrl+G`, um das Aufgaben-Panel umzuschalten, das aktive und abgeschlossene Subagents und Hintergrundbefehle mit ihrem Status auflistet.
- Drücken Sie `Ctrl+T`, um das separate Todo-Panel umzuschalten.

Um die verfügbaren Agent-Typen und Personas zu sehen, öffnen Sie die Befehlspalette mit `Ctrl+P` und wählen Sie **Agenten verwalten** (`/config-agents`).

Subagents erscheinen oben im Aufgaben-Panel in ihrer eigenen einklappbaren Gruppe „Subagents“.

---

## Subagents in der TUI ansehen

Subagents erscheinen an mehreren Stellen der interaktiven TUI:

### Scrollback (Gesprächsverlauf des Elternteils)

Wird ein Subagent gestartet, wird dem Scrollback des *Elternteils* ein kompakter Lebenszyklus-Block hinzugefügt:

- `Subagent running: "do the thing" (Implementer · grok-4.6) · Thinking`
- Oder bei Hintergrund-Subagents: `Subagent started: "..."`

Während der Ausführung zeigt der Block einen Live-Aktivitätszusatz (z. B. „Running: cargo test“, „Compacting“, „Retrying (2/3)“), der aus dem Turn-Tracker des Kindes stammt. Der Aufzählungspunkt animiert sich (oder wird eingefärbt) je nach Zustand.

Drücken Sie **Enter** (oder Ctrl-F) auf dem Block, um das vollständige Transkript des Subagents zu öffnen.

Bei blockierenden Subagents ändert der einzelne Eintrag die Farbe seines Aufzählungspunkts, wenn das Kind fertig ist. Bei Hintergrund-Subagents wird ein nachfolgender Block `Subagent completed/failed/cancelled in Xs: "..."` angehängt.

### Aufgaben-Panel (Ctrl+G)

Wie oben erwähnt -- unter „Subagents“ gruppiert, mit Spinnern, verstrichenen Zeiten und schnellem Zugriff zum Beenden oder Untersuchen. Drücken Sie `h`, um zwischen Abgeschlossene ausblenden / Alle anzeigen umzuschalten.

### Dock (wenn aktiviert)

Das Dock über dem Prompt listet Subagents auf. Bei fokussiertem Dock schaltet `h` zwischen Abgeschlossene ausblenden / Alle anzeigen um (derselbe Filter wie im Aufgaben-Panel). Left / Right klappen eine Abschnittsüberschrift zu und auf.

### Vollbild-Rahmenansicht (das Transkript des Kindes)

Öffnen Sie einen Subagent (aus einem Scrollback-Block oder dem Aufgaben-Panel), ersetzt ein umrahmter Rahmen die Ansicht des Elternteils und zeigt das vollständige Transkript des Kindes:

- Titelleiste im Rahmen: Statussymbol (Spinner / ✓ / ✗), Label + fette Beschreibung + Modell, optionales Badge „resumed“/„forked“, Live-Aktivität · verstrichene Zeit und die Schaltfläche [✗] zum Schließen.
- Der eigene Scrollback, die Denkblöcke und die Tool-Aufrufe des Kindes werden im Rahmen gerendert.
- Das Aufgaben-Panel, das Todo-Panel und das Dock des Elternteils werden für die Dauer der Ansicht ausgeblendet.

Diese Ansicht dient nur der Beobachtung. Das Eingabefeld ist ausgeblendet (null Zeilen). Sie können es nicht fokussieren, keinen Prompt tippen, keinen Entwurf zurücklegen und kein Follow-up senden. Die Eltern-Sitzung besitzt weiterhin die Prompts. Um ein laufendes Kind zu steuern, schließen Sie die Ansicht und verwenden Sie `send_subagent_message` vom Elternteil aus (siehe [Nachrichten an Subagents senden](#sending-messages-to-subagents)).

**Was weiterhin funktioniert**

- Scrollen, falten, kopieren, Links öffnen und den Block-Viewer auf dem Transkript des Kindes öffnen.
- `Ctrl+C` bricht den Turn **dieses Kindes** ab. Es bricht den Elternteil nicht ab.
- `Ctrl+.` / `Ctrl+X` öffnet die Kürzel-Übersicht für die Tasten des Kindes.
- Die Kind-Ansicht zeichnet keine Schaltfläche `[Dashboard]`. Innerhalb des Dashboard-Overlays ist die Schaltfläche der Weg zurück.
- `Enter` im Leerlauf im **Block-Viewer** zitiert die ausgewählte Zeile in das Eingabefeld des Elternteils und schließt die Ansicht.

**Was nichts bewirkt (sicher gesperrt)**

Nur-Root-Tastenkombinationen starten auf dieser Oberfläche nie. Sie öffnen kein Modal im Kind, und sie sickern nicht zum Elternteil durch:

- Befehlspalette (`Ctrl+P`), Modellauswahl (`Ctrl+M`), Sitzungsauswahl (`Ctrl+R`)
- Einstellungen, Erweiterungen, Always-approve (`Ctrl+O`), In-den-Hintergrund-Senden (`Ctrl+B`)
- Externer Prompt-Editor, Moduswechsel mit Shift+Tab

Eine verweigerte Aktion ist ein stilles Neuzeichnen. Es gibt keinen Toast.

Erscheint ein Prompt-Warteschlangen-Overlay, ist es ein **schreibgeschützter Spiegel**. Sie können keine Zeilen bearbeiten, sofort senden oder entfernen. Warteschlangen-RPCs zielen immer auf die Eltern-Sitzung.

**So verlassen Sie die Ansicht**

- `q` oder `Esc` im bloßen Scrollback, oder auf [✗] klicken.
- Ist die Scrollback-Suche offen, schließt `q` / `Esc` zuerst die Suche. Ein späterer Druck schließt die Ansicht.
- `Ctrl+Q` beendet Crok immer. Es wird hier nie verschluckt.

Der Scrollback des Elternteils zeigt den Status des Subagents weiter an, nachdem Sie geschlossen haben.

---

## Tiefenlimits

Nur die Sitzung der obersten Ebene startet Subagents. Ein Subagent kann keine eigenen Subagents starten: Die maximale Verschachtelungstiefe ist eins. Ruft ein Subagent `spawn_subagent` auf, schlägt der Aufruf mit einem Tiefenlimit-Fehler fehl. Das hält den Agent-Baum flach und verhindert ausufernde Starts.

---

## Wann Subagents sinnvoll sind

**Gute Anwendungsfälle:**

- Eine Codebasis recherchieren, während der Elternteil andere Arbeit fortsetzt
- Tests parallel ausführen, während der Elternteil Änderungen implementiert
- Generierte Änderungen prüfen, bevor Sie sie committen
- Unabhängige Aufgaben delegieren, die nicht voneinander abhängen

**Wann nicht:**

- Einfache Aufgaben, die der Elternteil direkt erledigen kann
- Aufgaben, die enges Hin und Her mit dem Benutzer erfordern, da ein Subagent autonom läuft und für interaktiven Austausch nicht geeignet ist
- Aufgaben, bei denen der Aufwand für die Kontexteinrichtung den Nutzen der Parallelität übersteigt
