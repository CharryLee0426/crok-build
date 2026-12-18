# Sitzungsverwaltung

Crok speichert jede Konversation automatisch auf der Festplatte. Ob Sie in der TUI, im Headless-Modus oder über Agent-stdio arbeiten: Crok zeichnet den Austausch als Sitzung auf. Sie können sie fortsetzen, zurückspulen oder komprimieren. Dieses Dokument beschreibt, wie Sie Sitzungen verwalten.

---

## Was Sitzungen sind

Eine Sitzung ist eine dauerhafte Konversation mit vollständigem Verlauf. Sie umfasst:

- Alle Benutzer-Prompts und Agent-Antworten
- Tool-Aufrufe und ihre Ergebnisse
- Zustand der TODO-/Aufgabenliste
- Rewind-Punkte zum Rückgängigmachen späterer Runden
- Token-Nutzung und Rundenzahlen
- Subagent-Sitzungen (wenn aktiviert)

Sitzungen werden durch eine eindeutige Sitzungs-ID identifiziert (eine UUIDv7, wenn Crok sie erzeugt; ein Client kann mit `-s` eine eigene ID mitgeben) und unter `~/.crok/sessions/` auf der Festplatte gespeichert. Mit `CROK_HOME` überschreiben Sie das Basisverzeichnis; ist die Variable nicht gesetzt, verwendet Crok `~/.crok`.

---

## Speicherstruktur

Für eine durchsuchbare Ansicht gespeicherter Ereignisse, Tool-Eingaben/-Ergebnisse, Nutzung und Kontext
führen Sie `/trace` in einer Sitzung oder `crok trace view <session-id>` in einer Shell aus. Mit
`--html --open` erhalten Sie einen Offline-Browserbericht. Siehe
[Agent-Trace-Explorer](27-agent-traces.md).

Crok speichert jede Sitzung in einem eigenen Verzeichnis, gruppiert nach Arbeitsverzeichnis. Es kodiert das Arbeitsverzeichnis URL-konform, um die Gruppe zu benennen. Überschreitet der kodierte Name 255 Bytes, verwendet es stattdessen einen Slug plus Hash und hält den ursprünglichen Pfad in einer Datei `.cwd` innerhalb der Gruppe fest.

```
~/.crok/sessions/<encoded-cwd>/<session-id>/
  summary.json            # metadata: summary/title, timestamps, model ID, message counts
  updates.jsonl           # ACP session update stream (conversation + tool calls)
  chat_history.jsonl      # raw chat messages sent to the model
  system_prompt.txt       # the rendered system prompt, as sent to the model
  prompt_context.json     # the inputs the system prompt was rendered from
  tool_definitions.json   # function tools sent on the latest model call (no MCP server__tool entries)
  plan.json               # TODO/task list state
  rewind_points.jsonl     # rewind points for /rewind undo
  signals.json            # session signals (token usage, tool/turn counters)
  feedback.jsonl          # user feedback and ratings
  compaction_checkpoints/ # saved state from compaction (manual or auto)
  subagents/              # per-subagent metadata (meta.json); the child sessions live in the normal sessions tree
```

`summary.json` ist der Indexeintrag. Sie hält die Sitzungszusammenfassung und den generierten Titel, die Modell-ID, die Zeitstempel für Erstellung und Aktualisierung, die Nachrichtenzahlen und einen Verweis auf die übergeordnete Sitzung bei verzweigten oder wiederhergestellten Sitzungen fest. Außerdem enthält sie die neueste Zusammenfassung der letzten Runde und den Sitzungs-Recap, damit Listenansichten sie anzeigen können. `updates.jsonl` ist das maßgebliche Konversationslog, das `/resume` und die Sitzungswiederherstellung antreibt. `tool_definitions.json` lässt MCP-Einträge `server__tool` aus, weil das Modell diese über `search_tool` und `use_tool` erreicht, die aufgelistet sind. Token- und Kostensummen pro Runde sind über `crok usage` verfügbar.

### Sitzungstitel

Der im Dashboard und in `/resume` angezeigte Sitzungstitel wird automatisch aus der Konversation erzeugt. Der Rand des Prompts zeigt einen Titel erst nach einem manuellen `/rename`, neben der Beschriftung `Im Stash`, wenn ein Entwurf im Stash liegt. Die Titelerzeugung beginnt direkt nach Ihrem ersten Prompt, sodass eine Sitzung immer einen Titel hat; danach wird der Titel bei ein paar frühen Runden aus der gesamten Konversation neu erzeugt und eingefroren. So kann der Titel einen vagen ersten Prompt hinter sich lassen und widerspiegeln, worum es in der Sitzung wirklich geht, und bleibt danach stabil, damit Sie den Überblick über Ihre Sitzungen nicht verlieren. Ein manuelles `/rename` gewinnt immer: Sobald Sie eine Sitzung umbenannt haben, überschreibt die automatische Erzeugung den Titel nie. Mit `/rename --auto` geben Sie den Titel an die automatische Erzeugung zurück.

---

## Sitzungen starten und beenden

### Neue Sitzung

Die TUI erzeugt bei jedem Start eine neue Sitzung. Um mitten in einer Sitzung ausdrücklich neu zu beginnen:

```
/new
```

Das leert den aktuellen Kontext und beginnt eine neue Konversation. Alias: `/clear`.

### Beenden

Beendet die Sitzung und schließt Crok:

```
/quit
```

Alias: `/exit`. Um die aktuelle Sitzung zu verlassen, aber in Crok zu bleiben, kehren Sie mit `/home` zum Willkommensbildschirm zurück.

### Die aktuelle Sitzung löschen

```
/delete
```

Fragt nach Bestätigung und entfernt dann den Sitzungsverlauf dauerhaft. Kehrt zum Willkommensbildschirm zurück oder zum Dashboard, wenn Sie die Sitzung aus dem Dashboard geöffnet haben. Aus `/resume` oder der Sitzungsliste des Willkommensbildschirms drücken Sie `d` und dann `y`. Im [Agenten-Dashboard](23-dashboard.md) löscht zweimaliges `Ctrl+X` (oder Hover über `[✗]`) dauerhaft.

---

## Sitzungen fortsetzen

### Aus der TUI

Mit dem Befehl `/resume` durchsuchen und setzen Sie frühere Sitzungen fort:

```
/resume
```

Das öffnet eine Sitzungsauswahl, die die letzten Sitzungen des aktuellen Workspace auflistet. Wählen Sie eine Sitzung, um sie fortzusetzen. Der Befehl nimmt keine Argumente.

Tippen in der Auswahl filtert die Liste nach Titel und durchsucht beim Tippen auch den Inhalt Ihrer Konversationen; Inhaltstreffer erscheinen unter der Überschrift „Erweiterte Suchergebnisse“. Drücken Sie `Ctrl+/`, um sofort ohne die kurze Pause zu suchen.

Für die laufenden Sitzungen der obersten Ebene in diesem Pager (Eltern und Forks) — wechseln, umbenennen, ansehen, zuweisen oder schließen — nutzen Sie das [Agenten-Dashboard](23-dashboard.md): `/dashboard` (Aliase `/sessions`, `/agents-dashboard`) oder `Ctrl+\`.

### Von der Kommandozeile

Setzen Sie eine bestimmte Sitzung per ID oder Titel fort:

```bash
crok --resume <session-id-or-title>
```

Ein Wert, der keine Sitzungs-ID ist, wird mit den Sitzungstiteln des aktuellen Verzeichnisses abgeglichen, ohne Beachtung der Groß- und Kleinschreibung (ein einfacher Kleinschreibungsvergleich) — praktisch nach `/rename`. Teilen sich mehrere Sitzungen den Titel, gewinnt eine einzelne manuell umbenannte Sitzung gegenüber automatisch erzeugten Duplikaten; andernfalls schlägt der Befehl fehl und listet die passenden IDs auf. Werte in UUID-Form werden immer als Sitzungs-IDs behandelt, nie als Titel. Skripte sollten IDs bevorzugen.

Führen Sie `crok --resume` ohne Wert aus, um die letzte Sitzung des aktuellen Verzeichnisses fortzusetzen.

### Vom Willkommensbildschirm

Wenn Sie `crok` starten, listet der Willkommensbildschirm die letzten Sitzungen des aktuellen Verzeichnisses auf. Wählen Sie eine, um sie fortzusetzen.

---

## Sitzungen forken und umbenennen

### Fork

Verzweigt die aktuelle Sitzung in einen gleichrangigen Agent, der mit einer Kopie der Konversation startet:

```
/fork [--worktree|--no-worktree] [directive]
```

Übergeben Sie eine optionale `directive`, um den ersten Prompt der neuen Sitzung festzulegen. Mit `--worktree` oder `--no-worktree` wählen Sie, ob der Fork in einem neuen Git-Worktree läuft; lassen Sie beides weg, werden Sie jedes Mal gefragt. Das Flag `--at <turn>` wird in dieser Version nicht unterstützt.

### Umbenennen

Benennt den Titel der aktuellen Sitzung um:

```
/rename <title>
/rename --auto
```

Alias: `/title`. `/rename --auto` löscht einen manuellen Titel und aktiviert die automatische Titelvergabe wieder.

---

## Der Befehl /rewind

`/rewind` (Alias `/undo`) spult die Konversation auf eine frühere Runde zurück und verwirft spätere Runden. Dateiänderungen, die nach dieser Runde vorgenommen wurden, bleiben auf der Festplatte unverändert.

```
/rewind
/undo
```

Wenn Sie `/rewind` oder `/undo` ausführen (oder bei Leerlauf mit leerem Prompt und vorhandenen Konversationsnachrichten innerhalb von 800 ms **Esc Esc** drücken), tut Crok Folgendes:

1. Zeigt eine Liste der Rewind-Punkte (einer pro Benutzer-Prompt)
2. Lässt Sie wählen, auf welchen Punkt zurückgespult wird
3. Kürzt den Konversationsverlauf bis zu diesem Punkt

Ist **Vor dem Rückspulen bestätigen** an (Standard in `/settings`), fragt jede Auswahl nach Bestätigung (Ja / Ja, und nicht mehr fragen / Nein). **Ja, und nicht mehr fragen** schaltet diese Einstellung aus. Ist die Einstellung aus, werden Auswahlen sofort ausgeführt.

**Wichtig:** `/rewind` stellt keine Dateien auf der Festplatte wieder her. Nur der Konversationsverlauf wird gekürzt.

---

## Der Befehl /compact

`/compact` komprimiert den Konversationsverlauf, um Platz im Kontextfenster zu sparen. Verwenden Sie ihn in langen Sitzungen, in denen frühe Nachrichten nicht mehr relevant sind.

```
/compact
```

### Auto-Compact

Crok komprimiert die Konversation automatisch, wenn das Kontextfenster sein Limit erreicht. Sie sehen eine Benachrichtigung, wenn Auto-Compact auslöst. Die Einstellung `context_window` in Ihrer Modellkonfiguration steuert, wann diese Schwelle erreicht wird.

---

## Der Befehl /session-info

Zeigt Details zur aktuellen Sitzung:

```
/session-info
```

Das zeigt:

- Sitzungstitel (wenn gesetzt)
- Shell-Version
- Authentifizierungsmethode
- Sitzungs-ID
- Arbeitsverzeichnis
- Modell (mit einem Modell-Hash bei Coding-Modellen)
- API-Backend und Sandbox-Profil (wenn gesetzt)
- Nutzung des Kontextfensters (verwendete und gesamte Token, mit dem genutzten Prozentsatz)
- Ausgabegeschwindigkeit: der Durchschnitt der Sitzung, Ausgabe-Token pro Sekunde Generierungszeit über jede zeitlich erfasste Antwort seit Beginn der Sitzung, Fortsetzungen eingeschlossen (sobald eine Antwort gemessen wurde)

Auf dem Tab Sitzungsinfo klicken Sie auf einen Wert, um ihn zu kopieren, oder ziehen, um einen Bereich auszuwählen (dieselbe Hervorhebung wie im Tool-Viewer). `c` kopiert die Sitzungs-ID und `y` den gesamten Block. Das Kopieren nutzt denselben Zwischenablage-Weg wie der Rest von Crok, einschließlich `crok wrap`.

---

## Headless-Sitzungsverwaltung

Im Headless-Modus verwalten Sie Sitzungen über Kommandozeilen-Flags:

```bash
# New session each time (default)
crok -p "Hello"

# Resume an existing session by ID or title (errors if it does not exist)
crok -p "Continue where we left off" -r <session-id-or-title>

# Continue the most recent session in the current directory
crok -p "What were we doing?" -c
```

Im Headless-Modus setzen Sie eine bestehende Sitzung mit `-r`/`--resume` fort, was fehlschlägt, wenn die Sitzung nicht existiert, oder setzen die letzte Sitzung im aktuellen Verzeichnis mit `-c`/`--continue` fort. Ein Wert, der keine ID ist, wird mit den Sitzungstiteln des aktuellen Verzeichnisses abgeglichen, ohne Beachtung der Groß- und Kleinschreibung (ein einzelner manuell umbenannter Treffer gewinnt unter Duplikaten; verbleibende Duplikate schlagen mit ihren IDs fehl; Werte in UUID-Form nehmen immer den ID-Pfad) — Skripte sollten die Sitzungs-ID aus der JSON-Ausgabe (siehe unten) an `-r` übergeben.

Verwenden Sie `-s`/`--session-id` nur, um eine neue Sitzung mit einer **UUID** zu **erstellen** (schlägt fehl, wenn der Wert keine UUID ist oder wenn diese ID im Zielverzeichnis der Sitzungen bereits eine Sitzung hat). Es setzt **keine** bestehende Sitzung fort — das war das alte, versteckte Upsert-Verhalten; verwenden Sie stattdessen `-r`/`-c`. Kombinieren Sie `-s` nur dann mit `-r`/`-c`, wenn Sie auch `--fork-session` übergeben (verzweigt den Verlauf in eine neue ID; ein optionales `-s` benennt die Kind-UUID). Das entspricht dem Überschreibschutz-Modell von Claude Code (Preflight des Clients unter dem Schreib-cwd; sequenzielle Nutzung ist zuverlässig, gleichzeitige Nutzung derselben ID nach bestem Bemühen).

Um die Sitzungs-ID zurückzulesen, fordern Sie JSON-Ausgabe an:

```bash
crok -p "Hello" --output-format json | jq -r '.sessionId'
```

---

## Agent-stdio-Sitzungsverwaltung

Beim Entwickeln mit ACP werden Sitzungen über Protokollmethoden verwaltet:

```typescript
// Create new session
const { sessionId } = await connection.request("session/new", {
  cwd: "/path/to/project",
  mcpServers: [],
});

// Load existing session
await connection.request("session/load", {
  sessionId: "existing-session-id",
  cwd: "/path/to/project",
  mcpServers: [],
});

// Change a live option (model or reasoning_effort).
// session/new and session/load already return the typed configOptions list.
await connection.request("session/set_config_option", {
  sessionId,
  configId: "model",
  value: { value: "grok-4.6" },
});
```

Der Agent speichert alle Sitzungsaktualisierungen automatisch. Clients können sich wieder verbinden und frühere Sitzungen per ID laden. Die Options-IDs, die Wertform und das Leader-Mode-Snoop finden Sie unter [Agent-Modus](15-agent-mode.md#session-config-options).

---

## Der Unterbefehl crok sessions

Listen oder durchsuchen Sie Sitzungen von der Kommandozeile. `crok sessions` verlangt einen Unterbefehl:

```bash
# List recent sessions for the current directory
crok sessions list

# Limit the number of results (default 20)
crok sessions list --limit 50

# Search sessions by keyword (matches titles and prompts)
crok sessions search "rate limit"
```

`crok sessions list` zeigt Sitzungen des aktuellen Arbeitsverzeichnisses, gruppiert nach Worktree-Label. Jede Zeile nennt die Sitzungs-ID, die Erstellungs- und Aktualisierungsdaten, den Quellstatus und die Zusammenfassung. `crok sessions search` kombiniert einen lokalen SQLite-Index mit Remote-Ergebnissen.

---

## Der Unterbefehl crok usage

Gibt die gespeicherte Token- und Kostennutzung einer Sitzung aus. Verwenden Sie ihn, statt Sitzungsdateien zu lesen:

```bash
# Session totals plus every recorded turn
crok usage <session-id>

# One turn
crok usage <session-id> 3
```

Die Ausgabe ist JSON mit `sessionId`, `updatedAt`, `session` und `turns`. Eine bestimmte Runde nutzt denselben Umschlag mit einem Element in `turns`. Die Sitzungssummen umfassen die gesamte Konversation, einschließlich des durch Fortsetzen oder Fork geerbten Verlaufs. `costUsdTicks` hat 10¹⁰ Ticks pro USD (für Dollar durch `1e10` teilen). Eine fehlende Rundennummer ist ein Fehler. Interaktives Guthaben und Abrechnung bleiben bei `/usage` in der TUI.

---

## Worktree-Sitzungen

Bei der Arbeit mit Subagents oder Sitzungs-Forks kann Crok pro Sitzung isolierte Git-Worktrees anlegen. Jeder Worktree erhält seine eigene Kopie des Arbeitsverzeichnisses, sodass Dateiänderungen in einer Sitzung keine andere beeinflussen.

Worktree-Sitzungen werden intern über die Erweiterungsmethoden `x.ai/git/worktree/*` verwaltet. Wichtige Operationen:

- **Create**: Einen neuen Worktree für eine isolierte Sitzung anlegen
- **Apply**: Worktree-Änderungen zurück ins Haupt-Arbeitsverzeichnis mergen
- **Remove**: Einen Worktree aufräumen, wenn die Sitzung beendet ist

Setzen Sie eine Sitzung in einem frischen Worktree mit `crok -w -r <session-id>` fort.

`crok worktree create [NAME]` legt denselben Worktree an wie `crok -w [NAME]`, ohne eine Sitzung zu starten. Es gibt das Verzeichnis aus, in dem die Sitzung geöffnet worden wäre. Dieser Pfad ist die einzige Ausgabe auf stdout, sodass `cd "$(crok worktree create my-fix)"` funktioniert. Standardmäßig startet der Worktree bei HEAD, mit Ihren kopierten, nicht committeten Änderungen. Mit `--ref <ref>` starten Sie von einem sauberen Checkout eines Branches, Tags oder Commits. Fehlt im neuen Worktree das Verzeichnis, aus dem Sie den Befehl ausgeführt haben, etwa bei einem `--ref`-Checkout, der älter ist, oder einem ignorierten Verzeichnis, gibt der Befehl das Worktree-Root aus.

### Grove-Umleitungen verwalten

Ein Grove-Worktree kann ignorierte Artefaktverzeichnisse wie `target` und `node_modules` auf Speicher außerhalb des projizierten Baums umleiten. Die Umleitungsbefehle nehmen den Mount-Pfad als erstes Argument.

```bash
crok worktree redirect list /path/to/worktree
crok worktree redirect list /path/to/worktree --json
crok worktree redirect add /path/to/worktree target bind
crok worktree redirect del /path/to/worktree target
crok worktree redirect fixup /path/to/worktree
crok worktree redirect unmount /path/to/worktree target
```

`list` gibt `repo_path`, `type`, `mechanism`, `target`, `source` und `state` aus. Führen Sie `unmount` ohne repo-relativen Pfad aus, um jede Umleitung auf dem Mount abzubauen. Mit `fixup --force` ersetzen Sie Grove-eigene Rückstände. Mit `fixup --strict` lehnen Sie ein befülltes einfaches Verzeichnis ab.


```bash
crok clone https://example.com/org/repo.git --redirect-ignored
crok clone https://example.com/org/repo.git \
  --redirect-ignored --redirect-dir build --redirect-dir '**/node_modules'
crok clone https://example.com/org/repo.git --no-redirects
```

`GROVE_REDIRECTS=0` bleibt ein Kill-Switch zur Laufzeit. Crok speichert den Kill-Switch nicht als Umleitungswahl des Klons.

### Speicherbelegung prüfen

`crok du` (Alias: `crok disk-usage`) meldet, was das Crok-Home (`~/.crok`) auf der Festplatte belegt. Es listet jedes Verzeichnis der obersten Ebene, das größte zuerst, dann jeden Worktree mit Größe, Typ, Alter, Label und Pfad. Worktrees, die die Registry nicht verfolgt, erscheinen als `untracked`. Mit `--json` erhalten Sie denselben Bericht als maschinenlesbare Ausgabe.

```text
Disk usage for ~/.crok
    412.3 GB  worktrees
      1.2 GB  sessions
    412.0 MB  (top-level files)
    413.9 GB  total
  Worktree clones share storage with their source, so the total can exceed real disk use.

Worktrees
        SIZE  TYPE                AGE        LABEL  PATH
    380.0 GB  session             12d ago    my-fix ~/.crok/worktrees/xai/worktree-abc
     32.3 GB  untracked (session) 40d ago           ~/.crok/worktrees/xai/worktree-old

To reclaim space, run `crok worktree gc --max-age 7d --dry-run`, then the same command without `--dry-run`. Without `--max-age`, gc expires nothing, and it keeps a worktree whose work it cannot find elsewhere, naming each one.
Untracked rows are not in the registry, so gc never visits them. Remove one with `crok worktree rm --dry-run <path>`, then without `--dry-run`.
```

Nach der Tabelle zum Crok-Home kann `crok du` **Redirections**, **Orphaned redirections** und **Unattributed redirect directories** ausgeben. Diese Bytes liegen in Grove-Escape-Jails, nicht in der Summe des Crok-Home. Ein leerer Scan gibt nichts aus. Eine aktive Jail geben Sie mit `crok worktree clean-artifacts` frei. Aktive Jails plus nachgewiesene Waisen bereinigen Sie mit `crok du --clean --yes`. Nur nachgewiesene Waisen löschen Sie mit `crok du --clean-orphaned --yes`.

`AGE` ist der Wert, den `crok worktree gc` misst: die Zeit seit dem letzten Zugriff auf den Worktree oder seit seiner Erstellung, wenn diese jünger ist. Sitzungs- und Agent-Aktivität aktualisieren ihn; eine im Verzeichnis offen gelassene Shell oder ein Editor tut das nicht. Ein nicht verfolgter Worktree hat keinen Registry-Eintrag, sein Alter stammt daher von der neuesten Datei darunter.

Größen sind unter Unix physische Blockzahlen und anderswo logische Dateigrößen, passend zu dem, was `crok worktree show` meldet. Ein Worktree-Klon teilt sich Speicher mit seiner Quelle, und jede Kopie wird voll gezählt, sodass die Summe sowohl `du -sh` als auch den tatsächlich belegten Platz übersteigen kann. Übersteigt die Summe den belegten Platz auf dem Volume, sagt der Bericht das. `--json` trägt dieselben Zahlen als `volume_capacity_bytes` und `volume_available_bytes`.

Der Bericht misst ein einzelnes Dateisystem, nämlich das, auf dem das Crok-Home liegt. Ein Verzeichnis auf einem anderen Dateisystem bleibt außerhalb der Summe und wird in `other_filesystem_dirs` gezählt, und seine Worktree-Zeilen zeigen `-` als Größe (`null` in `--json`). Ein Symlink der obersten Ebene auf ein Verzeichnis, etwa ein verlagertes `worktrees`, wird in `unfollowed_dir_symlinks` gezählt; sein Ziel bleibt außerhalb der Summe, obwohl die Zeilen darunter weiterhin bemessen werden. Verzeichnisse und Einträge, die der Bericht nicht lesen konnte, werden in `unreadable_dirs` und `unstatable_entries` gezählt. Führen Sie `RUST_LOG=debug crok du` aus, um jeden einzelnen zu benennen.

Jede Worktree-Zeile in `--json` trägt außerdem `created_at`, `last_accessed_at` und `last_modified_at` in Unix-Sekunden sowie `repo_name` und `git_ref`. Registry-Felder sind bei nicht verfolgten Zeilen `null`. `git_ref` ist der Branch, der bei der Registrierung des Worktrees festgehalten wurde, nicht der aktuell ausgecheckte Branch.

Ist die Registry nicht verfügbar, erscheint jede Zeile als `untracked`, und der Bericht nennt den Grund. Das `--json`-Feld `registry` trägt denselben Wert: `read`, `absent`, `busy`, `unopenable` oder `corrupt`. Eine `busy`-Registry wird von einem anderen Prozess gehalten, versuchen Sie es also erneut. Eine `unopenable` hat ein Berechtigungs- oder E/A-Problem, prüfen Sie also die Datei. Nur eine `corrupt` erfordert ein Löschen: Entfernen Sie die Datei, die der Bericht nennt, und führen Sie dann `crok worktree db rebuild` aus.

Um Platz freizugeben, führen Sie `crok worktree gc --max-age 7d` aus, was verfolgte Worktrees entfernt, die älter sind als das angegebene Alter. Ohne `--max-age` lässt gc nichts ablaufen und besucht nur Worktrees, die die Registry verfolgt. Einen nicht verfolgten Worktree entfernen Sie mit `crok worktree rm <path>`. Beide Befehle nehmen `--dry-run` und melden, was sie tun würden: gc zählt die Worktrees, die es entfernen würde, und `rm` nennt den Pfad.

Jeder Lauf beurteilt so viele Worktrees, wie er in etwa einer Minute schafft, weil derselbe Durchlauf per Timer neben Ihrer Sitzung läuft und das Lesen eines ganzen Arbeitsbaums nicht kostenlos ist. Alles, was er nicht erreicht hat, wird als `Not judged this pass` gezählt und wartet auf den nächsten Lauf; auf einem Rechner mit viel Freizugebendem führen Sie gc daher erneut aus, bis diese Zahl null ist.

Bevor gc einen abgelaufenen Worktree entfernt, prüft es, ob das Entfernen Arbeit zerstören würde: nicht committete, nicht verfolgte oder ignorierte Dateien, einen Commit, den keine verbleibende Ref hält, oder Zustand, der nur im Git-Verzeichnis dieses Worktrees liegt. Ein Worktree, den es nicht prüfen kann, bleibt ebenfalls erhalten. Der Bericht zählt behaltene Worktrees und nennt den Grund, getrennt von denen, die ein lebender Prozess zurückgehalten hat. `--force` überspringt die Prüfung nicht, und `crok worktree rm` wendet sie nicht an: Es entfernt den Pfad, den Sie nennen.

Ignorierte Dateien zählen als Arbeit, mit einer Ausnahme: ein Verzeichnis, das die eigenen Ignore-Regeln des Repositorys ausschließen und das entweder ein Cache-Tag eines Tools trägt oder wie eines seiner Ausgabeverzeichnisse heißt (`target`, `node_modules`, `.venv` und die übrigen). Ein Name allein genügt nie, sodass ein handgeschriebenes `build/`, das niemand ausgeschlossen hat, den Worktree weiterhin behält.

Ein Commit, den nur das eigene Reflog eines Worktrees nennt, wie ihn ein `reset --hard` oder ein Amend hinterlässt, erhält einen dauerhaften Namen unter `refs/grok/reclaimed/<worktree>/<commit>` in dem Repository, aus dem der Worktree stammt. Git zählt ein Reflog beim Prune als Erreichbarkeit; ohne diesen Namen würde das Entfernen des Worktrees den Commit unerreichbar machen. Stellen Sie einen mit `git log refs/grok/reclaimed/` und `git branch <name> <commit>` wieder her.

Diese Namen sammeln sich nicht an. Jeder gc-Durchlauf verwirft die, die nichts mehr halten: Der Commit ist inzwischen von einer echten Ref erreichbar oder älter als 30 Tage. Der Bericht zählt sie als `names_collected`.

---

## Details zum Sitzungsspeicher

### Persistenzformat

Crok speichert die Konversation als zeilengetrenntes JSON (JSONL). Jede Zeile in `updates.jsonl` ist ein in sich geschlossenes ACP-Sitzungsaktualisierungs-Ereignis. Dieses Format unterstützt:

- Inkrementelle Schreibvorgänge (nur anhängend während einer Sitzung)
- Effizientes Streaming-Lesen (für die Sitzungswiederherstellung)
- Einfaches Debugging (jede Zeile ist gültiges JSON)

Die kleineren Zustandsdateien -- `summary.json`, `plan.json` und `signals.json` -- sind einfaches JSON statt JSONL. JSONL ist die Quelle der Wahrheit für den Sitzungsinhalt; `crok sessions search` pflegt zusätzlich einen lokalen SQLite-FTS5-Index über Sitzungstitel und Prompts für die schnelle Stichwortsuche.

### Sitzungsmetadaten

`summary.json` hält unter anderem fest:

- `info` -- die Sitzungs-ID und das Arbeitsverzeichnis
- `session_summary` und `generated_title` -- die Sitzungszusammenfassung und ihr vom Modell generierter Titel
- `title_is_manual` -- wahr, wenn der Titel durch ein manuelles `/rename` gesetzt wurde (die automatische Erzeugung lässt ihn dann in Ruhe)
- `created_at` und `updated_at` -- Zeitstempel für Erstellung und letzte Aktualisierung
- `num_messages` und `num_chat_messages` -- Zahlen der Aktualisierungen und Chatnachrichten
- `current_model_id` -- das verwendete Modell
- `parent_session_id` -- die Quellsitzung bei einem Fork oder einer Wiederherstellung
- `agent_name` -- benannte Agents speichern nur dies; eine Inline-Sitzung mit `--agent-profile` speichert zusätzlich JSON `agent_profile`
- `last_turn_summary` -- eine ultrakurze Zusammenfassung der letzten Runde
- `last_recap` -- eine begrenzte Vorschau des neuesten Sitzungs-Recaps

### Speicherbelegung

Der Sitzungsverlauf (`updates.jsonl`, `chat_history.jsonl`) dominiert in langen Sitzungen die Speicherbelegung. Mit `/compact` verkleinern Sie den Verlauf.

---

## Tipps

- Verwenden Sie `/new`, um neu zu beginnen, wenn Ihr aktueller Kontext nicht mehr relevant ist.
- Verwenden Sie `/compact` vorausschauend in langen Sitzungen, damit das Kontextfenster wirksam bleibt.
- Verwenden Sie `/rewind`, um Fehler rückgängig zu machen; es spult die Konversation auf eine frühere Runde zurück (Dateiänderungen aus entfernten Runden bleiben unverändert).
- Erfassen Sie im Headless-Modus die `sessionId` aus der JSON-Ausgabe und übergeben Sie sie an `-r`, um mehrstufige Automatisierungen zu bauen, die den Kontext behalten.
- Prüfen Sie `/session-info`, um zu sehen, wie viel Ihres Kontextfensters verbraucht ist.
