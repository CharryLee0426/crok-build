# Hintergrundaufgaben und Überwachung

Crok führt langlebige Prozesse aus, ohne die Konversation zu blockieren. Dieses Dokument behandelt Hintergrundbefehle, den Befehl `/loop`, das Tool `monitor` und den Scheduler.

---

## Hintergrundbefehle

Setzen Sie `background: true` am Tool `run_terminal_command`, um einen Befehl im Hintergrund auszuführen. Es gibt sofort eine Task-ID zurück; die Ausgabe rufen Sie mit `get_command_or_subagent_output` ab.

### So funktioniert es

1. Der Agent ruft `run_terminal_command` mit `background: true` auf.
2. Der Befehl startet im Hintergrund.
3. Der Agent erhält eine `task_id` zur späteren Bezugnahme.
4. Wenn der Befehl abgeschlossen ist, erscheint eine Benachrichtigung in der Konversation.

### Ausgabe abrufen

Mit `get_command_or_subagent_output` prüfen Sie einen Hintergrundbefehl oder Subagent. Übergeben Sie `task_ids` als Liste (eine ID ist ein Array mit einem Element; maximal 20):

- Lassen Sie `timeout_ms` weg oder übergeben Sie `0` für einen nicht blockierenden Schnappschuss.
- Ein positives `timeout_ms` wartet auf den Abschluss. Bei mehreren IDs wird gewartet, bis **alle** abgeschlossen sind.

Ein positives `timeout_ms` wird auf **1 Stunde** (`3600000` ms) begrenzt. Hosts mit einer kürzeren Transportfrist setzen `CROK_MAX_WAIT_BLOCK_MS` (reine Millisekunden; nicht parsbare Werte behalten den Standard).

Kehrt das Warten zurück, während das Kind noch läuft, lassen Sie es in Ruhe: Beenden Sie es nicht und sagen Sie ihm nicht, dass es stoppen soll. Der Abschluss weckt den Parent automatisch. Fragen Sie nur erneut ab, wenn Sie einen weiteren Schnappschuss brauchen.

### Hintergrundaufgaben beenden

Mit `kill_command_or_subagent(task_id)` beenden Sie eine laufende Hintergrundaufgabe oder einen Subagent. Das Tool sendet an Shell-Prozesse SIGTERM, dann SIGKILL, und an Subagents Cancel und Shutdown. Es meldet Erfolg, wenn die Aufgabe beendet wurde oder bereits beendet war.

### Häufige Anwendungsfälle

- **Dev-Server**: Einen Entwicklungsserver starten und weiter programmieren
- **Test-Suites**: Tests im Hintergrund laufen lassen, während Sie an Korrekturen arbeiten
- **Build-Prozesse**: Einen Build starten und die Ergebnisse später prüfen
- **Lange Kompilierungen**: Eine Kompilierung starten und mit anderen Aufgaben fortfahren

---

## Eine laufende Aufgabe in den Hintergrund schicken

In der interaktiven TUI drücken Sie `Ctrl+B`, um den laufenden Vordergrundbefehl in den Hintergrund zu schicken. Es ist das einzige Kürzel dafür, wobei auch das Senden einer neuen Nachricht mitten im Befehl diesen in den Hintergrund schickt, statt ihn zu beenden. Tun Sie das, wenn:

- Ein Befehl länger dauert als erwartet.
- Sie dem Agent etwas anderes fragen möchten, während ein Befehl läuft.
- Sie merken, dass ein Prozess langlaufend ist, nachdem er gestartet wurde.

Die Aufgabe läuft weiter, und Sie erhalten eine Benachrichtigung, wenn sie abgeschlossen ist.

---

## Der Befehl /loop

`/loop` führt einen Prompt in einem wiederkehrenden Intervall aus. Er eignet sich für Polling-Aufgaben, regelmäßige Prüfungen und kontinuierliche Überwachung.

### Syntax

```
/loop [interval] <prompt>
```

Das Intervallformat unterstützt:

| Format | Beispiel | Beschreibung        |
| ------ | ------- | ------------------ |
| `Ns`   | `60s`   | Alle N Sekunden (Minimum 60) |
| `Nm`   | `5m`    | Alle N Minuten    |
| `Nh`   | `2h`    | Alle N Stunden      |
| `Nd`   | `1d`    | Alle N Tage       |

### Beispiele

```
/loop 5m Check if the test suite passes and report any failures
/loop 2h Summarize new commits since the last check
/loop 60s Check if the dev server at localhost:3000 is responding
```

### Verhalten

- Der Prompt wird beim Anlegen sofort ausgelöst und wiederholt sich dann im angegebenen Intervall
- Jede Auslösung läuft in einem losgelösten Hintergrund-Subagent, nicht als Runde in Ihrer Konversation. Die Auslösung kann die Konversation nicht sehen, der gespeicherte Prompt muss also für sich allein stehen; nur sein Ergebnis kommt zurück
- Wiederkehrende Aufgaben laufen nach 7 Tagen automatisch ab
- Höchstens 50 geplante Aufgaben können gleichzeitig aktiv sein

---

## Das Tool monitor

Das Tool `monitor` streamt Ereignisse eines langlaufenden Skripts. Jede Ausgabezeile wird zu einer Benachrichtigung in der Konversation. Das Tool `monitor` ist das Streaming-Gegenstück zu `/loop`: Verwenden Sie `/loop` für periodische Prüfungen und `monitor` für Echtzeit-Ereignisströme.

### So funktioniert es

1. Sie geben einen Shell-Befehl (`command`) und eine kurze `description` an, die in jeder Benachrichtigung erscheint.
2. Crok führt stdout und stderr des Befehls in einer einzigen Ausgabedatei zusammen.
3. Jede neue Zeile in dieser Datei wird zu einer Benachrichtigung, die in die Konversation zugestellt wird.
4. Der Monitor läuft, bis der Befehl endet oder Sie ihn stoppen.

### Richtlinien für Skripte

- **Verwenden Sie in Pipes immer `grep --line-buffered`.** Ohne das verzögert das Pipe-Buffering Ereignisse um Minuten.
- **Behandeln Sie vorübergehende Fehler in Poll-Schleifen** (`curl ... || true`). Eine fehlgeschlagene Anfrage sollte den Monitor nicht stoppen.
- **Verwenden Sie selektive Filter.** Jede Zeile wird zu einer Nachricht, leiten Sie also niemals rohe Logs durch.
- **Stimmen Sie Poll-Intervalle auf die Quelle ab.** Verwenden Sie 30 Sekunden oder mehr für Remote-APIs, um Ratenlimits einzuhalten, und 0,5 bis 1 Sekunde für lokale Prüfungen.
- **Sowohl stdout als auch stderr erzeugen Ereignisse.** Leiten Sie Ausgaben um, die Sie nicht als Ereignisse wollen — hängen Sie zum Beispiel `2>/dev/null` an — oder filtern Sie sie heraus.

### Beispiele

```bash
# Watch for errors in a log file
tail -f /var/log/app.log | grep --line-buffered "ERROR"

# Monitor file changes in a directory
inotifywait -m --format '%e %f' /watched/dir

# Poll GitHub for new PR comments
last=$(date -u +%Y-%m-%dT%H:%M:%SZ)
while true; do
  now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  gh api "repos/owner/repo/issues/123/comments?since=$last" \
    --jq '.[] | "\(.user.login): \(.body)"'
  last=$now; sleep 30
done
```

### Persistente Monitore

Setzen Sie `persistent: true` für Monitore, die für die Lebensdauer der Sitzung laufen sollen:

- PR-Überwachung
- Log-Tailing
- Beobachtung des CI-Status

Persistente Monitore stoppen Sie mit `kill_command_or_subagent(task_id)`.

### Mengensteuerung

Erzeugt ein Monitor zu viele Ereignisse, stoppt Crok ihn automatisch. Passiert das, starten Sie den Monitor mit einem engeren Filter neu. Bevorzugen Sie `grep --line-buffered`, `awk` oder ein Wrapper-Skript, das nur die Ereignisse ausgibt, die Sie interessieren.

---

## Der Scheduler

Der Scheduler bietet eine Low-Level-API zum Anlegen wiederkehrender Aufgaben. `/loop` ist ein Komfort-Wrapper um den Scheduler.

### scheduler_create

Legt eine geplante Aufgabe an:

| Parameter        | Beschreibung                                              |
| ---------------- | -------------------------------------------------------- |
| `interval`       | Wie oft sie läuft: `"5m"`, `"2h"`, `"1d"`, `"60s"`       |
| `prompt`         | Der Prompt-Text, der bei jeder Auslösung ausgeführt wird                  |
| `fire_immediately`| Beim Anlegen zusätzlich zum Intervall auslösen (Standard: `false`) |
| `recurring`      | Wiederholen (Standard: `true`) oder einmal auslösen (`false`)          |
| `durable`        | Über Sitzungen hinweg erhalten (Standard: `false`)               |

Jede Auslösung läuft in einem losgelösten Hintergrund-Subagent; es gibt keine Option, eine als Runde in der Konversation auszuführen.

### scheduler_list

Listet alle aktiven geplanten Aufgaben mit ihren IDs, Prompts, Intervallen und nächsten Auslösezeiten auf.

### scheduler_delete

Bricht eine geplante Aufgabe per ID ab. Gibt Erfolg zurück, wenn die Aufgabe gefunden und entfernt wurde.

---

## Das Aufgaben-Panel

In der interaktiven TUI schalten Sie das Aufgaben-Panel mit `Ctrl+G` um. Dieses Panel listet in einer einzigen Ansicht:

- Laufende Subagents und ihren Fortschritt
- Aktive Hintergrundaufgaben und ihren Status
- Monitor- und `/loop`-Aufgaben, jeweils mit einem Live-Zeilenzähler-Badge
- Die Task-ID jedes Eintrags

Um stattdessen die Prompt-Warteschlange umzuschalten, drücken Sie `Ctrl+;`.

---

## Die Statuszeile „Läuft noch“

Immer wenn Hintergrundarbeit noch läuft, während der Agent untätig wirkt — zwischen Runden oder während eine Runde auf ein vom Benutzer unterbrechbares Warten blockiert ist —, erscheint über dem Prompt eine dauerhafte Statuszeile:

```
◎ 1 command · 2 monitors · 1 loop · 1 subagent still running
```

Sie zählt laufende Hintergrundbefehle, Monitore, geplante `/loop`-Aufgaben und Hintergrund-Subagents und aktualisiert sich live, sobald jeweils einer fertig ist. Jeder von ihnen kann den Agent für eine neue Runde wecken (Befehle und Subagents bei Abschluss, Monitore bei Ereignissen, Loops durch ihren Timer), sodass der Hinweis bestehen bleibt, bis nichts mehr übrig ist. Die laufenden Zähler existieren nur in dieser Statuszeile: Abschlüsse landen im Transkript als einzelner Chip „Aufgabe abgeschlossen“, und die Marker „{time} lang gearbeitet“ bleiben schlicht — das Transkript wiederholt oder erläutert die laufenden Zähler nie.

Während eine Runde auf Hintergrundarbeit wartet (blockiert in `get_command_or_subagent_output`), ergänzt die Statuszeile einen Hinweis, dass Tippen sofort übernimmt:

```
◎ 1 command still running · send a message to interrupt
```

Derselbe Hinweis erscheint als `◎ waiting · send a message to interrupt`, wenn der Agent auf etwas ohne Live-Zähler wartet (ein Sleep oder bereits beendete Arbeit). Das Senden einer Nachricht unterbricht das Warten und führt Ihre Nachricht sofort aus. Das Transkript behält durchgehend seine übliche Form: ein Marker „{time} lang gearbeitet“, wenn die Runde endet. Weckt ein Abschluss den Agent und er antwortet, erhält diese Antwort einen eigenen Marker „{time} lang gearbeitet“; ein Wecken, das der Agent stillschweigend beantwortet, hinterlässt keine Spur im Transkript — es sei denn, es schlägt fehl: Dann erscheint auch bei einem stillen Wecken eine Zeile „Zug fehlgeschlagen“, damit eine dauerhafte Anweisung nie unsichtbar aufhört, ausgeführt zu werden.

---

## Anwendungsfälle und Muster

### Dev-Server + Programmieren

Starten Sie einen Dev-Server im Hintergrund und programmieren Sie weiter:

```
Start the dev server with `npm run dev` in the background, then implement the login form.
```

Der Agent führt den Dev-Server mit `background: true` aus und schreibt weiter Code. Wenn der Server startet, sehen Sie eine Benachrichtigung.

### Kontinuierliche Testüberwachung

```
/loop 5m Run the test suite and report any new failures since the last run
```

Alle 5 Minuten führt der Agent Tests aus und meldet nur neue Fehlschläge.

### Log-Überwachung

Verwenden Sie `monitor`, um auf bestimmte Ereignisse zu achten:

```
Monitor the application log for ERROR and WARN entries. Use:
tail -f /var/log/app.log | grep --line-buffered -E "ERROR|WARN"
```

Jeder Fehler und jede Warnung erscheint als Benachrichtigung in der Konversation.

### CI-Pipeline beobachten

```
/loop 2m Check the status of the GitHub Actions run for this PR. Report when it completes.
```

---

## Best Practices

- **Verwenden Sie `background` für einmalige lange Befehle** (Builds, Test-Suites, Serverstarts)
- **Verwenden Sie `/loop` für periodische Prüfungen** (CI-Status, Testläufe, Health-Checks)
- **Verwenden Sie `monitor` für Echtzeit-Ereignisströme** (Log-Tailing, Dateibeobachtung)
- **Verwenden Sie `scheduler_create` mit `recurring: false`** für verzögerte einmalige Aufgaben
- **Halten Sie Monitor-Filter eng** — bevorzugen Sie `grep --line-buffered` gegenüber rohen Log-Strömen
- **Verwenden Sie keine Sleep-Schleifen** in normalen Befehlen zum Pollen — nutzen Sie stattdessen `get_command_or_subagent_output` mit `timeout_ms`
- **Wählen Sie vernünftige Poll-Intervalle** — 30 s+ für Remote-APIs, um Ratenlimits zu vermeiden, kürzer für lokale Prüfungen
