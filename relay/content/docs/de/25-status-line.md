# Statuszeile

Eine optionale Zeile am unteren Rand des Pagers -- im Vollbild über der Kürzelleiste, im Minimalmodus unter der Infozeile des Prompts -- und standardmäßig deaktiviert. Sie zeigt Live-Kontext der Sitzung, etwa Modell, Auslastung des Kontextfensters, Kosten, Verzeichnis und Git-Worktree, oder die Ausgabe eines beliebigen Skripts, das Sie konfigurieren. Aktivieren Sie sie mit `[ui.status_line]` in `~/.crok/config.toml`.

## Einrichten

### Eingebaut

```toml
[ui.status_line]
type = "builtin"
items = ["cwd", "model", "context"]   # default when omitted
```

Das rendert zum Beispiel `grok-shell-status-line │ Grok 4.5 │ 12% ctx`. Die Elemente erscheinen in der Reihenfolge, in der Sie sie auflisten, und lange werden mit `…` gekürzt: das Verzeichnis und der Sitzungsname bei 40 Spalten, das Modell bei 30.

| Element | Zeigt |
| --- | --- |
| `cwd` | Aktuelles Verzeichnis (Basisname) |
| `model` | Anzeigename des Modells |
| `context` | Prozent des Kontextfensters, bernsteinfarben an der Schwelle der automatischen Verdichtung oder bei 80 %, wenn der Agent keine meldet |
| `cost` | Sitzungskosten, unter 0,005 $ ausgeblendet, damit nie ein irreführendes `$0.00` erscheint |
| `turn-timer` | Verstrichene Zeit des laufenden Turns, ab einer Sekunde |
| `session-name` | Sitzungsname, wenn gesetzt |

### Befehl

Verweisen Sie mit `command` auf ein Skript. Crok leitet [JSON](#available-data) per Pipe auf stdin an dieses weiter und zeigt dessen stdout. Ein Präfix `~/` wird zu Ihrem Home-Verzeichnis expandiert.

```toml
[ui.status_line]
type = "command"
command = "~/.crok/statusline.sh"
```

Feldnamen und Verschachtelung folgen der üblichen Konvention für Statuszeilen, sodass ein portiertes Skript meist eine kleine Änderung statt einer Neufassung braucht. Alles, was die Tabelle unten nicht aufführt, wird nicht gesendet.

### Deaktiviert

`type = "disabled"`, der Standard, zeigt nichts; `off`, `none` und `hidden` werden als Schreibweisen von `disabled` akzeptiert.

### Optionen

| Schlüssel | Typ | Standard | Beschreibung |
| --- | --- | --- | --- |
| `type` | string | `disabled` | `builtin`, `command` oder `disabled`. |
| `items` | array | `["cwd", "model", "context"]` | Eingebaute Segmente, in der Reihenfolge. |
| `command` | string | keiner | Skript für `type = "command"`. |
| `padding` | integer | `0` | Horizontaler Abstand, in Zeichen pro Seite, auf 16 begrenzt. Ein so breiter Abstand, dass keine Spalten übrig bleiben, reserviert die Zeile, zeichnet aber nichts hinein. |
| `refresh_interval` | integer | nicht gesetzt | Nur `command`-Zeilen, in Sekunden, 1 bis 86.400. Führt das Skript in diesem Takt erneut aus, auch wenn sich nichts geändert hat, sodass eine ruhende Sitzung dennoch eine Änderung zeigen kann -- eine Störungsseite, einen CI-Status. Nicht gesetzt bleibt die Zeile ereignisgesteuert. Der damit geplante Lauf trägt `"trigger": "refresh_interval"`, und seine Fehler behalten die letzte Ausgabe, statt einen Fehler zu zeichnen (siehe [Refresh-Läufe](#refresh-runs)). Ein Skript, das ein Netzwerk aufruft, sollte ein längeres Intervall bevorzugen und bei `state`-Läufen einen Cache lesen. |

## So funktioniert es

- **Aktualisierung.** Die Zeile wird aktualisiert, wenn sich der Sitzungszustand ändert (Sitzungsstart, Turn-Ende, ein Wechsel von Modell oder Aufwand, eine Bewegung von HEAD, eine Verdichtung, das Anhängen eines Clients) und fortlaufend, solange ein Turn läuft, nicht per Timer. Eine ruhende Sitzung führt Ihr Skript nicht erneut aus, sodass eine Uhr darin nicht von selbst tickt -- es sei denn, Sie setzen `refresh_interval`, das zusätzlich zu allem oben einen Timer hinzufügt. Diese Aktualisierungen werden fest mit 300 ms entprellt, damit ein belebter Turn Ihr Skript nicht in jedem Frame ausführen kann; eine Änderung, die sofort sichtbar sein muss (eine Größenänderung, ein neuer Snapshot, ein Agent-Wechsel), wartet nur 100 ms. Ein bereits laufender Lauf wird nie abgebrochen: Die nächste Änderung wartet, bis er fertig ist. Crok liest `[ui.status_line]` beim Start, sodass Änderungen daran beim nächsten Start wirksam werden.
- **Ausgabe.** Jede Zeile, die Sie ausgeben, wird zu einer Zeile der Statuszeile, bis zu fünf, und jede wird bei 1024 Zeichen abgeschnitten, wobei die ANSI-Escapes selbst mitzählen, sodass eine stark farbige Zeile weniger Platz für Text hat. Ein kurzes Terminal nimmt weniger und lässt den Überschuss von unten weg. ANSI-Farben werden beachtet; jedes andere Escape (Cursorbewegung, Zeilenlöschen, Überschreiben per Wagenrücklauf) wird verworfen. OSC-8-Hyperlinks werden für Ziele mit `http`, `https` und `mailto` beachtet, und jedes andere Ziel wird als reiner Text gerendert. Stdout über 64 KiB wird abgeschnitten und das Skript gestoppt. Ein Skript, das erfolgreich ist und nichts ausgibt, nimmt die Zeile weg, statt auf die eingebauten Segmente zurückzufallen, sodass ein Skript, das nur manchmal etwas ausgibt, das Transkript um eine Zeile verschiebt, wenn sie kommt und geht.
- **Größe.** Crok setzt `COLUMNS` und `LINES` auf die Zeile, die Ihre Ausgabe füllt, nicht auf das Fenster: Der Innenabstand des Panels und Ihr `padding` sind bereits abgezogen. Auch `tput` meldet diese, da es sie liest, wenn stdout kein Terminal ist. `LINES` ist das, was die Zeile derzeit füllt, nicht das, worauf sie wachsen darf, daher lautet es `1`, bis Sie mehr ausgeben; die Obergrenze ist fünf, was immer dort steht. Bevor die Zeile einmal gezeichnet wurde, und bei einem Frame ohne Platz dafür, ist die Größe die letzte, bei der die Zeile gezeichnet wurde, oder 80x1, wenn nie.
- **Shell.** `command` ist eine Shell-Befehlszeile, sodass `jq -r '…'` und Pipes wie geschrieben funktionieren; ein Pfad wird direkt ausgeführt, wenn er eine ausführbare Datei benennt, und sonst über `sh -c`, was ein Skript ausführt, dessen `#!`-Zeile fehlt oder falsch ist. Setzen Sie einen Pfad mit Leerzeichen wie an einer Eingabeaufforderung in Anführungszeichen. Jeder Lauf ist ein frischer Prozess, sodass eine Änderung an der Skriptdatei beim nächsten Lauf wirkt.
- **Hintergrundarbeit überlebt nicht.** Alles, was ein Skript laufen lässt, wird beendet, wenn der Lauf endet, auf jedem Weg: einem sauberen Exit, einem Timeout oder zu viel Ausgabe. Der Lauf endet, wenn Ihr Skript beendet wird, sodass alles, was ein Hintergrundjob danach ausgibt, verloren geht.
- **Umgebung.** Skripte laufen im Arbeitsverzeichnis der Sitzung, dann im Repository-Root, dann im eigenen des Pagers, was immer zuerst ein lokaler Pfad ist, mit einem Timeout von 10 Sekunden, nach dem die Zeile `[status line: timed out]` zeigt. `COLUMNS` und `LINES` beschreiben die Zeile, die das Skript füllt, nicht das Fenster. Es werden keine Shell-rc-Dateien ausgeführt (`BASH_ENV` und `ENV` werden geleert), und `GIT_OPTIONAL_LOCKS=0`. Pager und Editoren werden so neutralisiert, wie der Rest von Crok sie neutralisiert, sodass ein `git`- oder `gh`-Aufruf in Ihrem Skript nicht blockiert, weil er auf einen wartet.
- **Eingabe.** Die JSON-Nutzlast wird mit einem abschließenden Zeilenumbruch auf stdin geschrieben, sodass `read -r line` und `input=$(cat)` beide funktionieren.

## Refresh-Läufe

Setzen Sie `refresh_interval` bei einer `command`-Zeile, und das Skript läuft zusätzlich per Timer erneut, sodass eine Störungsseite oder ein CI-Status die Zeile erreichen kann, während die Sitzung ruht:

```toml
[ui.status_line]
type = "command"
command = "~/.crok/statusline.sh"
refresh_interval = 300   # seconds
```

- **Die Nutzlast sagt, warum das Skript lief.** Ein Lauf, der den Timer beantwortet, trägt `"trigger": "refresh_interval"` -- eine Zustandsänderung, die eintrifft, während ein Timer-Auslösen aussteht, fährt in diesem Lauf mit --, und ein Lauf ohne ausstehendes Auslösen trägt `"trigger": "state"`. Greifen Sie bei `refresh_interval` auf das Netzwerk zu und lesen Sie bei `state` einen Cache, sonst wird ein belebter Turn -- der das Skript fortlaufend erneut ausführt -- zu einem Anfragesturm gegen alles, was das Skript aufruft.
- **Die Nutzlast ist die letzte, die Crok gesendet hat.** Ein Timer-Lauf führt Ihr Skript mit der Nutzlast der letzten Zustandsänderung erneut aus, sodass seine Sitzungszahlen -- Kosten, Kontext, Token -- den Stand dieser Änderung zeigen, nicht den des Auslösens. Nur das, was Ihr Skript selbst abruft, ist frisch.
- **Refresh-Fehler behalten die letzte Ausgabe.** Sobald Ihr Skript geantwortet hat -- eine Zeile ausgegeben hat oder bewusst nichts --, lässt ein Timer-Lauf, der fehlschlägt oder das Timeout überschreitet, die Zeile genau so, wie sie war, sei es die letzte Ausgabe oder ein Fehler, den ein Zustandslauf bereits gezeichnet hatte, und schreibt den Fehler nach `~/.crok/logs/unified.jsonl`, sodass ein wackeliger Endpunkt nicht über eine ruhige Nacht einen Fehler zeichnet. Drei aufeinanderfolgende Refresh-Fehler bedeuten, dass das Skript selbst kaputt ist, und der Fehler wird dann doch angezeigt; ein Refresh-Fehler, bevor das Skript irgendetwas beantwortet hat -- eine frische Sitzung oder direkt nach einem Agent-Wechsel --, wird ebenfalls sofort gezeichnet, da es nichts zu behalten gibt. Ein durch den Sitzungszustand ausgelöster Lauf meldet seinen Fehler weiterhin sofort, wie immer.
- **Verpasste Auslösungen werden zusammengefasst.** Solange die Zeile ausgeblendet ist (eine Subagent-Vollbildansicht, der Willkommensbildschirm) oder ein Lauf den Platz bereits belegt, wartet das Auslösen und der Zeile steht ein Lauf zu, sobald sie ihn haben kann -- nie ein Schwall für die Auslösungen, die ein Suspend oder ein langer Turn übersprungen hat. Der Timer behält seinen Takt, egal wie lange Ihr Skript läuft: Ein Auslösen, das fällig wird, während ein Lauf noch läuft, wird zum nächsten Lauf mitgenommen, statt hinter ihm gestapelt zu werden.
- **Der Timer gehört zu dem Modus, der ein Skript ausführt.** `refresh_interval` unter `builtin` plant nichts und wird über `crok inspect` gemeldet; unter `disabled` ist es wie alles andere aus.

## Verfügbare Daten

Lesen Sie beim Portieren eines Skripts dies genau. `workspace.repo_root` ist der Repository-Root, und es gibt kein `project_dir`, einen anderswo für ein Startverzeichnis verwendeten Namen. `context_window.session_usage` und die Token-Zahlen `session_*` sind für die Sitzung kumulativ, nicht für einen Aufruf, während das Live-Fenster `context_window.context_tokens` ist. Es gibt keine Liste zusätzlicher Sitzungsverzeichnisse, weil Crok keine hat. `transcript_path` nennt den eigenen Update-Strom von Crok statt eines Transkripts im Format eines anderen Tools, und `prompt_id` ist nur vorhanden, solange ein Turn läuft. In jedem Fall liest ein portiertes Skript nichts statt einer falschen Antwort, schützen Sie daher die, die Sie verwenden.

Nichts außerhalb der Tabelle unten wird gesendet. Ein portiertes Skript, das Zähler geänderter Zeilen des Agents, eine Zusammenfassung des Rate-Limits, einen Editor-Modus, ein Denk- oder Fast-Modus-Flag, einen Ausgabestil, einen Pull Request, zusätzliche Sitzungsverzeichnisse oder das Verzeichnis liest, aus dem ein Worktree erstellt wurde, wird sie fehlend vorfinden: Jedes ist entweder ein Feature, das Crok nicht hat, oder eine Zahl, die es nicht ehrlich beziehen kann.

| Feld | Beschreibung |
| --- | --- |
| `cwd`, `session_id` | Arbeitsverzeichnis und eindeutige Sitzungs-ID |
| `session_name` | Der Tab-Name der Sitzung, vom Client eingetragen. Vorhanden auf stdin bei `command`, nicht in der Benachrichtigung `SessionStatus` |
| `prompt_id` | UUID des gerade verarbeiteten Prompts. Nur während eines Turns vorhanden |
| `transcript_path` | Pfad zur `updates.jsonl` der Sitzung. Die Datei ist der eigene Update-Strom von Crok, sodass ein Skript, das das Transkriptformat eines anderen Tools parst, sie nicht lesen wird |
| `model.id`, `model.display_name` | Modellkennung und Anzeigename. Weggelassen, wenn der Agent das Modell der Sitzung nicht lesen kann |
| `workspace.current_dir` | Aktuelles Verzeichnis |
| `workspace.repo_root` | Der Repository-Root, außerhalb eines solchen nicht vorhanden. Nicht `project_dir`, ein anderswo für ein Startverzeichnis verwendeter Name |
| `workspace.branch` | Ausgecheckter Branch, in jedem Repo. Bei einem losgelösten HEAD nicht vorhanden |
| `workspace.git_worktree` | Worktree-Name, innerhalb eines verknüpften Worktrees |
| `workspace.repo.{host,owner,name}` | Aus dem Remote `origin` geparst, innerhalb eines Git-Repos. `owner` wird bei einem Remote ohne Owner-Segment weggelassen |
| `schema_version` | Revision der Nutzlastform. Das Hinzufügen eines Feldes erhöht sie nie; das Entfernen oder Umtypisieren eines Feldes schon. Testen Sie sie mit `>=` und verzweigen Sie auf sie statt auf `version` |
| `version` | Crok-Release, zur Anzeige |
| `cost.total_duration_ms` | Millisekunden, seit dieser Prozess die Sitzung angehängt hat. Eine fortgesetzte Sitzung zählt ab dem Fortsetzen, ebenso wie ihre Kosten |
| `cost.total_cost_usd`, `cost.total_api_duration_ms` | Sitzungskosten und API-Wartezeit in Millisekunden. Die Kosten fehlen, bis etwas in der Sitzung einen Preis trägt, und auch, wenn das Nutzungsbuch unlesbar ist, behandeln Sie fehlende Kosten also als unbekannt, nicht als null |
| `context_window.context_window_size` | Maximale Kontextgröße in Token. Weggelassen, bis das Fenster des Modells bekannt ist |
| `context_window.context_tokens` | Token, die die Unterhaltung gerade belegt, nur Eingabe gezählt, sodass der Wert nach einer Verdichtung fällt. Weggelassen, wenn der Agent die Zahl nicht lesen kann, sodass `0` immer einen leeren Kontext bedeutet |
| `context_window.session_input_tokens`, `.session_output_tokens` | Über die ganze Sitzung abgerechnet, sodass sie nur wachsen. Nach der Sitzung benannt, weil sie das zählen: `total_*` wird anderswo für das verwendet, was gerade im Fenster ist, was hier `context_tokens` ist. Teilt man diese durch `context_window_size`, überschreitet das Ergebnis 100 % und wächst weiter. Weggelassen, wenn das Nutzungsbuch unlesbar ist |
| `context_window.used_percentage`, `.remaining_percentage` | Wie voll das Fenster gerade ist, ganze Zahlen von 0 bis 100. Weggelassen zusammen mit `context_window_size` oder `context_tokens`, da ein Prozentsatz eines unbekannten Fensters keine Zahl ist |
| `context_window.session_usage.{input_tokens,output_tokens,cache_creation_input_tokens,cache_read_input_tokens}` | `input_tokens`, `cache_creation_input_tokens` und `cache_read_input_tokens`, die sich wieder zu `session_input_tokens` summieren, plus `output_tokens`. Für die Sitzung kumulativ, nicht für einen Turn. Vor dem ersten Aufruf nicht vorhanden |
| `context_window.auto_compact_threshold_percent` | Wo die Sitzung automatisch verdichtet. Weggelassen, wenn der Agent keine gemeldet hat |
| `effort.level` | Reasoning-Aufwand, wenn das Modell ihn unterstützt |
| `turn.started_at_ms` | Unix-Millisekunden, zu denen der laufende Turn begann, zwischen Turns nicht vorhanden. Ziehen Sie ihn von Ihrer eigenen Uhr ab, um eine verstrichene Zeit zu erhalten |
| `worktree.{name,path,branch,main_worktree_root}` | Aktiver Worktree, innerhalb eines verknüpften Worktrees. `name` wird bei einem Worktree an einem Dateisystem-Root weggelassen, und `main_worktree_root` ist der Ort, von dem der Worktree abgezweigt wurde |
| `trigger` | Warum dieser Lauf aufgerufen wurde: `refresh_interval` für einen Lauf, den der Timer angefordert hat, sonst `state`. Auf stdin einer Befehlszeile vorhanden, nicht in der Benachrichtigung `SessionStatus`, die die Sitzung beschreibt statt eines Laufs |

Felder, die Crok nicht beziehen kann, werden weggelassen, statt als Platzhalter gesendet zu werden, sodass die Zeile nie einen erfundenen Wert zeigt. Schützen Sie sie immer: `jq -r` gibt für einen fehlenden Schlüssel den wörtlichen Text `null` aus, schreiben Sie also `// 0` oder `// "?"` in jq und `?.` in JavaScript.

## Beispiel

Speichern Sie ein Skript (zum Beispiel `~/.crok/statusline.sh`), machen Sie es mit `chmod +x` ausführbar und legen Sie es als `command` fest. Dieses verwendet [`jq`](https://jqlang.org/); Python und Node.js parsen JSON nativ. Die Nutzlast trägt keine Zahl geänderter Dateien, daher ruft das Skript dafür `git` auf.

```bash
#!/bin/bash
input=$(cat)
DIR=$(echo "$input" | jq -r '.workspace.current_dir')
MODEL=$(echo "$input" | jq -r '.model.display_name // "?"')
PCT=$(echo "$input" | jq -r '.context_window.used_percentage // 0')
BRANCH=$(echo "$input" | jq -r '.workspace.branch // "detached"')
DIRTY=$(git diff --numstat 2>/dev/null | wc -l | tr -d ' ')
printf '%b\n' "${DIR##*/} │ $MODEL │ ${PCT}% ctx │ \033[32m$BRANCH\033[0m ~$DIRTY"
```

## Tipps

- Testen Sie mit Mock-Eingabe: `echo '{"session_id":"t","workspace":{"current_dir":"/tmp/demo"},"model":{"display_name":"Grok 4.5"},"context_window":{"used_percentage":25}}' | ./statusline.sh`
- Legen Sie langsame Befehle wie `git status` in einer temporären Datei im Cache ab, mit `session_id` als Schlüssel, und aktualisieren Sie sie alle paar Sekunden. `session_id` ist pro Sitzung stabil und über Sitzungen hinweg eindeutig.
- Verwenden Sie `printf '%b'` statt `echo -e` für zuverlässige Escapes.

## Fehlerbehebung

- **Nichts wird angezeigt.** Crok liest `[ui.status_line]` beim Start, starten Sie es also nach dem Bearbeiten von `config.toml` neu. Ein Neustart genügt: Hängt sich der neue Client an, schaltet der Agent die Zeile für eine noch laufende Sitzung ein. Die Zeile wird erst gerendert, wenn die Agent-Ansicht aktiv ist, also nicht auf dem Willkommensbildschirm oder während eine Subagent-Ansicht im Vollbild offen ist. Prüfen Sie, dass `type` nicht `disabled` ist und dass ein Befehlsskript ausführbar ist und auf stdout schreibt.
- **Eine Meldung in der Zeile.** Eine mit `[ui.status_line]` beginnende Zeile bedeutet, dass Crok diesen Abschnitt nicht wie geschrieben verwenden konnte: Sie nennt entweder den Schlüssel, den es nicht lesen konnte, oder das, was der gewählte Modus noch braucht. `crok inspect` listet dieselben Probleme auf, einschließlich Schlüsseln, die diese Version nicht kennt, und ist die Stelle, wo Sie nachsehen, wenn die Zeile abgeschaltet ist. Alles, was es lesen konnte, gilt weiterhin, und Crok lässt den Abschnitt so, wie Sie ihn geschrieben haben, statt einen unlesbaren umzuschreiben. Mit `type = "disabled"` verschwinden Zeile und Meldung.
- **Eine leere Zeile, die sich nie füllt.** Der Agent sendet keine Status-Updates, was meist einen `crok`- oder Leader-Prozess bedeutet, der älter ist als dieser Client. Starten Sie den Leader neu oder aktualisieren Sie Crok.
- **Nur Ihre eigene Konfiguration kann das festlegen.** Eine `command`-Zeile führt ein Programm aus, daher wird sie aus Ihrer `~/.crok/config.toml` und aus von Ihrem Administrator verwalteter Konfiguration gelesen. Ein Repository kann keine festlegen: Eine repo-lokale `.grok/config.toml` wird nur für MCP-Server gelesen, und `[ui.status_line]` gehört nicht zu den Schlüsseln, die eine projektbezogene Ebene liefern kann, sodass das Klonen eines Repos Crok nicht dazu bringen kann, dessen Skript auszuführen.
- **Eine gepushte Konfiguration blieb wirkungslos.** `[ui.status_line]` wird aus Kampagnen- und Versions-Überschreibungs-Patches entfernt, weil eine Statuszeile einen Befehl nennen kann, den Ihr Rechner ausführen würde. Legen Sie sie in Ihrer eigenen `config.toml` fest.
- **Fehler.** Alles, was Ihr Skript ausgibt, wird angezeigt, auch wenn es mit einem Wert ungleich null endet, sodass `printf …; [[ -n $dirty ]]` sich wie erwartet verhält. Ein Skript, das nichts ausgibt und fehlschlägt, zeigt `[status line: exit N]`, und das bleibt bis zum nächsten erfolgreichen Lauf -- bei einem durch den Sitzungszustand ausgelösten Lauf, der seinen Fehler sofort meldet; der Fehler eines Timer-Laufs behält stattdessen die letzte Ausgabe (siehe [Refresh-Läufe](#refresh-runs)). Die stderr Ihres Skripts wird nie gezeichnet, sodass ein Debugging-`echo` die Zeile nicht stört; starten Sie Crok mit `--debug`, um sie zu lesen. Ein Skript, das Crok gar nicht starten konnte, zeigt `[status line: could not start the script: …]`, was eine Datei ohne Ausführungsbit erzeugt, und eines, das das System beendet, zeigt `[status line: killed by signal]`. Eine `#!`-Zeile, die einen fehlenden Interpreter nennt, wird stattdessen unter `sh` erneut versucht, sodass sie einen Exit-Code zeigt.
