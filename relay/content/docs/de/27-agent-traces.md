# Agent-Trace-Explorer

Verwenden Sie `/trace` in einer Sitzung oder `crok trace view` in einer Shell, um zu untersuchen, wie ein
Agent gelaufen ist: seine Prompts und aufgezeichnetes Reasoning, Tool-Aufrufe und Ergebnisse, Rundengrenzen,
Fehler, Nutzung und gespeicherte Konfiguration. Die Ansichten im Terminal und in HTML
lesen denselben lokalen Snapshot.

`/trace` öffnet den Explorer über der aktuellen Konversation (nur im Vollbildmodus).
Mit `r` erstellen Sie einen neuen Snapshot einer Sitzung, die noch läuft; `Esc` oder `q` kehrt
zur Konversation zurück.

```sh
# Open a saved session in the terminal explorer.
crok trace view <session-id>

# Inspect a session directory or an exported trace bundle.
crok trace view ~/.crok/sessions/<encoded-cwd>/<session-id>
crok trace view ./session.tar.gz

# Generate a portable HTML report and open it in a browser.
crok trace view <session-id> --html --open
crok trace view ./session.tar.gz --format html -o trace.html

# Export the normalized data for your own analysis.
crok trace view ./updates.jsonl --format json -o trace.json
crok trace view <session-id> --format json -o -
```

`--format` akzeptiert `tui` (Standard), `html` und `json`. `--html` ist die Kurzform
von `--format html`. Ohne `-o` werden HTML- und JSON-Dateien in
`$CROK_HOME/trace-exports/` gespeichert (normalerweise `~/.crok/trace-exports/`). `--open` ist
für HTML-Dateien verfügbar. Die Untersuchung im Terminal erfordert ein interaktives Terminal;
verwenden Sie in CI und umgeleiteten Shells HTML oder JSON.

## Einen Trace lesen

Beide Ansichten öffnen sich auf dem aufgezeichneten Transkript: dem System-Prompt, den Benutzer-Prompts und
eingespeistem Kontext, Reasoning, Assistant-Antworten und Tool-Aufrufen mit ihren Ergebnissen.
Streaming-Chunks, Phasenwechsel und andere Lifecycle-Datensätze sind in dieser
Liste ausgelassen. Drücken Sie `v` (oder wählen Sie **All records** in HTML), um jeden Rohdatensatz zu durchsuchen,
auch diese. Die Auswahl eines Transkripteintrags zeigt seinen Inhalt, bei Tool-Aufrufen die Tool-Ein- und
-Ausgabe sowie die Rohdatensätze, aus denen er aufgebaut wurde.

Über der Liste hat die Zeitleiste je eine Spur für **System**, **User**,
**Reasoning**, **Assistant** und **Tools**, und jeder Typ hat seine eigene Farbe. Ein Balken
beginnt, wenn der Eintrag begann, und ist so breit wie seine aufgezeichnete Ausführungszeit:

- Ein Reasoning- oder Assistant-Balken umfasst den Modellaufruf, der ihn erzeugt hat. Sein hellerer
  vorderer Teil ist das Warten auf das erste Token.
- Ein Tool-Balken umfasst die aufgezeichnete Ausführungszeit des Tools, ohne Wartezeit
  auf Berechtigungen.
- Prompts und Kontext sind Zeitpunkte, als dünne Markierungen gezeichnet.
- Parallele Tool-Aufrufe stapeln sich in zusätzlichen Zeilen der Spur Tools.
- Rundengrenzen sind markiert. Standardmäßig wird Leerlaufzeit von mehr als zwei Sekunden
  zwischen aufgezeichneter Aktivität (zum Beispiel, während Sie eine Antwort lesen) entfernt und
  als gestrichelte Linie gezeigt. Wechseln Sie zu **Wall clock** (`w` im Terminal), um
  die real verstrichene Zeit darzustellen.

In HTML zoomen Sie mit dem Mausrad, verschieben durch Ziehen und setzen per Doppelklick zurück. Im
Terminal verwenden Sie `+`, `-` und `0`; die gezoomte Zeitleiste folgt dem gewählten Eintrag.
Klicken Sie auf einen Balken, um seinen Eintrag auszuwählen.

Die Artefakt-Ansicht bewahrt verfügbaren Kontext wie den System-Prompt,
Tool-Definitionen, Prompt-Kontext, Sitzungsmetadaten, Nutzung und Subagent-Metadaten.
Die Untersuchung dieses Kontexts hilft zu erklären, welche Anweisungen und Tools dem Modell
zur Verfügung standen. Subagent-Metadaten beschreiben aufgezeichnete Beziehungen; separate Kind-
Sitzungen lassen sich über ihre eigene Sitzungs-ID öffnen.

In HTML öffnet die Auswahl eines Eintrags seinen Inspektor: Tool-Einträge haben die Tabs Input, Output und
Raw, andere Einträge haben Content und Raw. **Session details** enthält
Nutzung, Rundenzusammenfassungen, Aufzeichnungshinweise und alle gespeicherten Dateien. Große Traces werden
seitenweise geladen, ohne Datensätze aus Suche oder Export zu verlieren.

Die Seite enthält ihre Daten und Assets, funktioniert offline und passt sich schmalen Bildschirmen an.
Zeitleiste und Ledger folgen dem
[Trajectory-Viewer des DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness/tree/master/packages/client/ui-trajectory).
Drücken Sie `/` zum Suchen, `j` / `k` oder die Pfeiltasten, um benachbarte Einträge zu inspizieren, `v`, um
zwischen dem Transkript und allen Datensätzen umzuschalten, `e`, um den nächsten Fehler zu finden, und
`Esc`, um den Inspektor zu schließen oder Filter zu löschen. Tastaturhinweise gibt es in beiden
Ansichten.

Steuerung im Terminal:

| Taste | Aktion |
| --- | --- |
| `↑` / `↓`, `j` / `k` | Im fokussierten Bereich bewegen |
| `Tab` / `Enter` | Zwischen Liste und Details wechseln |
| `1`–`5` | Übersicht, Details, Tool-E/A, Roh-JSON, Artefakte |
| `v` | Zwischen dem Transkript und allen Rohdatensätzen wechseln |
| `+` / `-` / `0` | Die Zeitleiste vergrößern / verkleinern / zurücksetzen |
| `w` | Die Zeitleiste zwischen aktiver Zeit und Wanduhrzeit umschalten |
| `/` | Eintragstext, Tool-E/A und Rohfelder durchsuchen |
| `f` | Durch Eintragstypen wechseln |
| `t` | Auf die gewählte Runde filtern |
| `[` / `]` | Vorherige / nächste Runde |
| `e` | Zum nächsten Fehler springen |
| `J` / `K`, `PgUp` / `PgDn` | Details scrollen / den fokussierten Bereich seitenweise durchgehen |
| `Esc` | Suche und Filter löschen; schließen, wenn keine gesetzt sind |
| `r` | Einen neuen Snapshot erstellen (nur `/trace`) |
| `?` | Hilfe anzeigen |
| `q` / `Ctrl-C` | Beenden (`Ctrl-C` nur in `crok trace view`) |

Auf schmalen Terminals wechselt `Tab` zwischen den beiden Bereichen in voller Breite. Terminals
mit weniger als 24 Zeilen blenden die Zeitleistenspuren aus.

## Was die Daten Ihnen sagen können

Der Viewer zeigt aufgezeichnete Informationen. Er stellt kein nicht aufgezeichnetes Modell-
Reasoning wieder her, schließt nicht auf einen verborgenen Ausführungsschritt und behandelt eine fehlende Token-Zahl nicht als null.
Die Transkriptdatei (`chat_history.jsonl`) hat keine Zeitstempel, daher werden Einträge anhand
des Ereignislogs (`events.jsonl`) und der Client-Updates (`updates.jsonl`) platziert: nach Rundennummer,
Reihenfolge der Modellaufrufe und Tool-Call-ID. Ein Eintrag, der nicht zugeordnet werden kann, bleibt
in der Liste und wird nicht auf der Zeitleiste gezeichnet. Hat die Komprimierung das Transkript durch eine Zusammenfassung ersetzt, wird das Transkript aus den Client-Updates neu aufgebaut, die
Kontext auslassen, den der Harness vor der Komprimierung eingespeist hat.
Verschiedene Streams können unterschiedliche Zeitstempelabdeckung haben. Der Bericht markiert
fehlende Zeitangaben, fehlerhafte Datensätze, unvollständige Daten und unsichere Reihenfolge über Streams hinweg.
Die Stream-Reihenfolge bleibt erhalten, wo keine Zeitstempel verfügbar sind. Dauermessungen
stammen aus aufgezeichneten Zeitstempeln oder Dauerfeldern, nicht aus der
Position einer Zeile auf der Zeitleiste.

Dies ist ein Snapshot, kein Live-Tail. Öffnen oder erzeugen Sie den Bericht erneut, um
neue Ereignisse einer laufenden Sitzung einzuschließen. Die ursprünglichen Datensätze bleiben zur
Untersuchung verfügbar, auch wenn dem Viewer ein Ereignistyp unbekannt ist.

Der Reader akzeptiert bis zu 256 MiB pro Textdatei, 512 MiB ausgewählten Inhalt,
1 GiB entpackte Archivdaten und 500.000 Ereignisse. Zu große Dateien werden
in den Aufzeichnungshinweisen genannt; zu große Archive oder Ereignissammlungen führen zu
einem Fehler. Symlinks werden übersprungen, Archive werden ohne Entpacken gelesen, und binäre
Anhänge bleiben Verweise in den Rohdatensätzen. Komprimierungs-Checkpoints erscheinen
als historische Artefakte und nicht als zusätzliche Live-Ereignisse.

## Exportieren und Teilen

Das Ansehen eines Traces authentifiziert nicht, kontaktiert nicht den Modellanbieter und lädt keine
Sitzungsinhalte hoch. Bestehende Trace-Exporte funktionieren weiterhin:

```sh
crok trace <session-id> --local -o session.tar.gz
crok trace <session-id> --local --json
```

HTML und JSON enthalten die aufgezeichneten Prompts, Quellcode, Tool-Argumente, Ausgaben
und andere Sitzungsdaten. Prüfen Sie den Inhalt, bevor Sie ihn teilen. Neue Berichtsdateien werden
unter Unix mit Berechtigungen nur für den Besitzer angelegt. Der Viewer führt aufgezeichnete
Tool-Aufrufe nie aus und behandelt Trace-Text nie als HTML.
