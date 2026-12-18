# Sitzungsübergreifendes Gedächtnis

Das Gedächtnis lässt Crok Fakten, Entscheidungen und Muster aus früheren Sitzungen abrufen. Crok indiziert die Informationen, die Sie speichern, und durchsucht sie automatisch, sodass eine neue Sitzung relevanten Kontext wiederverwenden kann.

---

## Was ist das Gedächtnis?

Ohne Gedächtnis beginnt jede Crok-Sitzung bei null: Das Modell weiß nichts von früheren Sitzungen. Wenn Sie das Gedächtnis aktivieren, kann Crok:

- Projektkonventionen abrufen, die Sie zuvor erklärt haben.
- Debugging-Schritte wiederverwenden, die funktioniert haben.
- Architekturentscheidungen über Sitzungen hinweg weitertragen.
- Vermeiden, Fragen erneut zu stellen, auf die es bereits Antworten hat.

Das Gedächtnis ist experimentell und standardmäßig deaktiviert.

### Wie das Gedächtnis organisiert ist

Das Gedächtnis hat zwei Geltungsbereiche. Das globale Gedächtnis enthält Fakten, die für alle
Ihre Projekte gelten; das Workspace-Gedächtnis enthält Fakten über ein Repository. Klone und
Worktrees desselben Repositorys teilen sich einen Workspace-Bereich.

Jeder Bereich hält sein Wissen als gewöhnliche Markdown-Dateien. `topics/` enthält
kuratierte Notizen, eine Datei pro Thema, und wird von Crok zu Beginn einer
Sitzung gelesen. Neue Fakten, die nach jeder Runde erfasst werden, auch nach einer Runde, die Sie vor ihrem
Ende stoppen, landen als kleine Beobachtungen, die ein späterer Konsolidierungsdurchlauf (`/dream`)
in Themen einarbeitet. Ein begrenzter, generierter
Index beider Bereiche wird einmal pro Sitzung in den Kontext des Modells eingespeist, damit
es entscheiden kann, welche Themen es öffnet.

Notizen, die Sie mit früheren Versionen von Crok Build aufgezeichnet haben, werden
automatisch übernommen, wenn nach dem Update zum ersten Mal ein Workspace geöffnet wird: Jeder Abschnitt
der früheren Notizen wird zu einem Thema, und Abschnitte, deren Name bereits zu einem
Thema passt, werden ihm unter einer Überschrift „From earlier sessions“ angehängt. Die früheren
Dateien bleiben unverändert an ihrem Platz.

Die Produkt-Telemetrie des Gedächtnisses enthält nur feste Enums, Booleans, Zählwerte und
Dauern. Sie enthält niemals Prompts, Aussagen, Themennamen, Schlüsselwörter,
Pfade, Modellausgaben oder freie Fehlertexte.

---

## Das Gedächtnis aktivieren

### Konfiguration (dauerhaft)

```toml
# ~/.crok/config.toml
[memory]
enabled = true
```

### Umgebungsvariable

```bash
export CROK_MEMORY=1
crok
```

### Erzwungenes Deaktivieren

Um das Gedächtnis für den Prozess auszuschalten, auch wenn TOML oder Remote-Einstellungen es aktivieren:

```bash
export CROK_MEMORY=0
```

### Umschalten während der Sitzung

Schalten Sie das Gedächtnis während einer Sitzung ein oder aus, ohne neu zu starten: Öffnen Sie `/memory`
und drücken Sie `t`.

Der Schalter gilt nur für die Sitzung -- er wird nicht in `config.toml` gespeichert und funktioniert in beide Richtungen: Eine Sitzung, die mit `[memory] enabled = true` gestartet wurde, kann das Gedächtnis ausschalten, und eine Sitzung, die mit `[memory] enabled = false` gestartet wurde, kann es einschalten. Neue Sitzungen folgen wieder `config.toml`. Das Ausschalten entzieht den Zugriff auf die Gedächtnis-Tools und die Gedächtnis-Anweisungen im System-Prompt, lässt aber vorhandene Dateien auf der Festplatte. Das Einschalten initialisiert den Gedächtnisspeicher neu, registriert die Gedächtnis-Tools, stellt die Gedächtnis-Anweisungen wieder her und speist den Gedächtnisindex in der nächsten Runde ein. Das Einschalten wartet, bis eine laufende Runde beendet ist.

Der Schalter kann das prozessweite erzwungene Deaktivieren (`--no-memory` oder `CROK_MEMORY=0`) nicht überstimmen; diese blenden `/memory` für die ganze Sitzung aus.

### Rangfolge

1. Ein prozessweites erzwungenes Deaktivieren (Kompatibilitäts-Flag `--no-memory` oder
   `CROK_MEMORY=0`) schaltet das Gedächtnis aus.
2. Ein ausdrückliches `[memory] enabled = false` im wirksamen TOML schaltet das Gedächtnis aus,
   auch alles, was durch verwaltete Remote-Einstellungen aktiviert wurde. Der Schalter `t` in `/memory`
   kann es für die aktuelle Sitzung dennoch einschalten.
3. Andernfalls wird das Gedächtnis durch `CROK_MEMORY=1`, `[memory] enabled = true`
   oder eine verwaltete Remote-Einstellung aktiviert.

Steuerungen für gestaffelte Rollouts und Kill-Switches für Betreiber sind in den
internen Härtungsnotizen dokumentiert, nicht hier.

---

## Wie das Gedächtnis gespeichert wird

Ist v2 an (`[memory_v2] enabled`), speichert jeder Bereich Markdown unter `~/.crok/memory-v2/`: `topics/` für kuratierte Notizen und `observations/_inbox/` für neue Fakten. Ist v2 aus und das ältere Gedächtnis an, liegen die Dateien unter `~/.crok/memory/` (`MEMORY.md` plus Workspace-Verzeichnisse mit Hash-Namen). `[memory] enabled` und `[memory_v2] enabled` sind beide standardmäßig aus.

---

## Automatisches Speichern

Wenn eine Sitzung endet, speichert Crok eine strukturierte Metadaten-Zusammenfassung im Tageslog dieser Sitzung. Die Zusammenfassung enthält:

- Nachrichtenzahlen (Benutzer, Assistant und Tool-Ergebnisse).
- Themen: die ersten inhaltlichen Benutzer-Prompts der Sitzung, bis zu fünf.
- Datum und Uhrzeit der Sitzung (UTC).

Crok erstellt die Zusammenfassung aus Konversationsmetadaten ohne LLM-Aufruf und ohne zusätzliche Latenz. Bei trivialen Sitzungen überspringt Crok das Speichern -- bei solchen mit weniger als drei inhaltlichen Prompts oder weniger als 50 Bytes Benutzertext.

Die Zusammenfassung erfasst weder Tool-Nutzung noch Dateipfade oder Shell-Befehle. Die Sitzungs-ID ist Teil des Logdateinamens. Um das automatische Speichern auszuschalten, setzen Sie `session.save_on_end = false`. Für eine reichhaltigere Erfassung von Entscheidungen, Mustern und Überlegungen verwenden Sie `/flush`.

---

## Reichhaltiges Wissen mit /flush speichern

Für eine reichhaltigere Erfassung -- Entscheidungen, Muster, Debugging-Workflows, API-Entdeckungen -- verwenden Sie `/flush` in der TUI:

```
/flush
```

Das löst eine LLM-generierte Zusammenfassung der wichtigsten Inhalte der aktuellen Sitzung aus und schreibt sie in ein datiertes Sitzungslog. Die Zusammenfassung wird indiziert und ist in künftigen Sitzungen durchsuchbar.

Verwenden Sie `/flush`, wenn Sie wichtigen Kontext bewahren möchten:
- Vor der Komprimierung (die alte Konversationsrunden verwirft)
- Am Ende einer produktiven Debugging-Sitzung
- Nachdem Sie wichtige Muster oder Konventionen entdeckt haben

---

## Mit dem Gedächtnis arbeiten

### Merken

Bitten Sie Crok, sich etwas zu merken, und es hängt die Notiz an eine `MEMORY.md`-Datei an -- die Workspace-Datei für projektspezifische Dinge oder die globale `~/.crok/memory/MEMORY.md` für projektübergreifende Präferenzen:

```
> remember to always open PR links after pushing
```

Crok zeichnet Einträge als dauerhafte Aussagen unter geordneten Überschriften auf, etwa `## Preferences`, `## Project Context` oder `## Debugging`. Der Dateiwächter indiziert die Änderung bei der nächsten Gedächtnissuche neu, sodass der neue Eintrag noch in der aktuellen Sitzung durchsuchbar ist.

Sie können eine Notiz auch direkt mit dem Befehl `/remember` speichern:

```
/remember always open PR links after pushing
```

Führen Sie `/remember` ohne Text aus, um in den Merk-Modus zu wechseln, in dem die nächste Zeile, die Sie tippen, zur Notiz wird. In beiden Fällen öffnet Crok ein Prüfpanel, das die Notiz zeigt (mit einer optionalen umformulierten Version, die Sie mit `Tab` umschalten können); die Notiz wird erst nach Ihrer Bestätigung geschrieben. Beim Speichern zeigt Crok `Memory saved to ~/.crok/memory/MEMORY.md`.

### Vergessen

Bitten Sie Crok, etwas zu vergessen, und es findet den passenden Eintrag und entfernt ihn:

```
> forget the snake_case convention
```

Vergessen geschieht nach bestem Bemühen: Das Modell durchsucht das Gedächtnis und entfernt passende Einträge. Für ein garantiertes Entfernen bearbeiten Sie die Dateien unter `~/.crok/memory/` direkt und löschen den Eintrag selbst. Um eine Datei zu finden, öffnen Sie den Browser `/memory` und drücken `y`, um ihren Pfad zu kopieren.

### Abrufen

Fragen Sie, woran sich Crok erinnert:

```
> what do you remember?
```

Crok durchsucht alle Gedächtnisdateien und fasst zusammen, was es weiß, gruppiert nach Quelle: globale Präferenzen, projektspezifisches Wissen und Sitzungsverlauf. Mit `/memory` durchsuchen Sie die Rohdateien.

### Direktes Bearbeiten

Sie können Gedächtnisdateien direkt unter `~/.crok/memory/` bearbeiten. Der Dateiwächter indiziert Ihre Änderungen bei der nächsten Gedächtnissuche neu. Mit `/flush` speichern Sie die aktuelle Sitzung sofort, mit `/dream` konsolidieren Sie Sitzungslogs zu geordneten Themen.

---

## Das Gedächtnis mit /memory durchsuchen

Der Befehl `/memory` öffnet einen Dialog mit allen Gedächtnisdateien:

```
/memory
```

Die Dateien sind nach Geltungsbereich gruppiert:
- **Global** -- projektübergreifendes Gedächtnis (`MEMORY.md`).
- **Workspace** -- projektspezifisches Gedächtnis (`MEMORY.md`).
- **Sitzungen** -- Zusammenfassungen pro Sitzung, in umgekehrt chronologischer Reihenfolge.

Der Dialog nutzt ein geteiltes Layout: links die Dateiliste, rechts eine schreibgeschützte Inhaltsvorschau. Die Vorschau aktualisiert sich, während Sie sich durch die Liste bewegen.

### Tastaturkürzel

| Taste | Aktion |
|-----|--------|
| `↑`/`↓` oder `j`/`k` | In der Dateiliste bewegen |
| `PgUp`/`PgDn` | 10 Einträge springen |
| `/` | Dateiliste filtern |
| `Enter` | Die gewählte Notiz lesen: Die Vorschau erhält den Tastaturfokus (Pfeile, `PgUp`/`PgDn`, `Home`/`End` scrollen sie) |
| `y` | Den Pfad der gewählten Datei in die Zwischenablage kopieren |
| `x` | Die gewählte Notiz löschen (zur Bestätigung erneut `x` drücken) |
| `t` | Gedächtnis ein- oder ausschalten |
| `Ctrl+F` | Vollbild umschalten |
| `Esc` | Dialog schließen oder Filter- bzw. Vorschau-Fokus verlassen |

Der Filter gleicht Notiznamen und Notizinhalte ab; mehrere Wörter müssen alle passen. Beim Filtern scrollt die Vorschau zum ersten Treffer. Passt nichts, sagt das die Liste; `Backspace` löscht den Filter.

Der Vorschaubereich ist schreibgeschützt. Scrollen Sie ihn mit dem Mausrad, durch Ziehen seiner Bildlaufleiste oder nach `Enter` mit der Tastatur. Ziehen Sie über den Vorschautext, um ihn in die Zwischenablage zu kopieren; eine kurze Meldung unter der Dateiliste bestätigt jede Kopie. Generierte `MEMORY.md`-Indizes lassen sich nicht löschen.

Ist der Inhaltsbereich des Gedächtnisdialogs schmaler als 64 Spalten, zeigt der Dialog nur die Dateiliste und blendet die Größenspalte aus; mit `Enter` lesen Sie die gewählte Notiz in voller Breite und mit `Esc` kehren Sie zur Liste zurück.

Sie können `/memory` auch über die Befehlspalette öffnen.

---

## Gedächtnis-Benachrichtigungen

Wenn Sie eine Notiz mit `/remember` speichern, bestätigt Crok im Scrollback:

```
Memory saved to ~/.crok/memory/MEMORY.md
```

Hintergrundspeicherungen — automatisches Flush, automatisches Dream und Sitzungsende — laufen still und posten keine Scrollback-Meldung. `/flush` und `/dream` melden ihr Ergebnis im Scrollback, wenn Sie sie selbst ausführen. Mit `/memory` sehen Sie jederzeit, was Crok gespeichert hat.

---

## Dream-Konsolidierung mit /dream

Der Befehl `/dream` konsolidiert verstreute Gedächtnisfragmente zu geordneten Themen:

```
/dream
```

Dream ordnet einzelne Sitzungslogs und Gedächtniseinträge zu einer zusammenhängenden, deduplizierten Wissensbasis um, was Rauschen verringert und die Suchqualität mit der Zeit verbessert. `/dream` setzt ein aktiviertes Gedächtnis voraus.

### Auto-Dream

Dream läuft auch automatisch. Standardmäßig prüft Crok die Konsolidierungsbedingungen beim Start und regelmäßig während einer Sitzung und führt Dream aus, sobald genug Zeit vergangen ist und sich genug Sitzungen angesammelt haben:

```toml
[memory.dream]
enabled = true     # Run automatic consolidation (default: true)
min_hours = 24     # Minimum hours between consolidations
min_sessions = 5   # Minimum sessions since the last consolidation
check_interval_secs = 3600 # Also check the gates hourly
```

---

## Wie das Gedächtnis Prompts beeinflusst

### Einspeisung in der ersten Runde

In der ersten Runde jeder Sitzung durchsucht Crok das Gedächtnis automatisch nach Inhalten, die für das aktuelle Projekt relevant sind, und speist sie als Kontext ein. So startet Crok ohne Erinnerung mit dem Wissen früherer Sitzungen.

Die Einspeisung in der ersten Runde lässt sich konfigurieren:

```toml
[memory.initial_injection]
enabled = true     # Enable or disable first-turn injection
min_score = 0.9    # Score threshold for first-turn injection
```

### Nach der Komprimierung

Das Gedächtnis wird auch nach der automatischen Komprimierung durchsucht, um relevanten Kontext wiederzugewinnen, der möglicherweise verworfen wurde.

---

## Gedächtnissuche

Crok durchsucht das Gedächtnis automatisch, Sie können Suchen aber auch manuell im Chat auslösen:

```
Search memory for "auth middleware patterns"
Read my workspace MEMORY.md
```

Das Modell hat Zugriff auf zwei Gedächtnis-Tools:
- `memory_search` -- Durchsucht das gesamte Gedächtnis
- `memory_get` -- Liest eine bestimmte Gedächtnisdatei anhand ihres Pfads

### Such-Scoring

Das Standard-Embedding-Modell ist nicht gesetzt, daher startet das Gedächtnis im reinen Volltextmodus. Konfigurieren Sie ein Embedding-Modell, kombiniert die Suche Vektorähnlichkeit (Gewicht `0.7`) mit BM25-Textähnlichkeit (Gewicht `0.3`). Ergebnisse werden nach einem Mindest-Score gefiltert (Standard: `0.7`).

### Quellgewichte

Auf den Score jeder Gedächtnisquelle wird ein Gewichtungsfaktor angewendet. Alle Quellen haben standardmäßig `1.0`, und Sie können jede unter `[memory.search.source_weights]` anpassen:

| Quelle | Gewicht | Beschreibung |
|--------|--------|-------------|
| `workspace` | 1.0 | Projektspezifisches Gedächtnis |
| `session` | 1.0 | Sitzungslogs |
| `global` | 1.0 | Projektübergreifendes Gedächtnis |

### Zeitlicher Zerfall

Sitzungserinnerungen zerfallen mit der Zeit, sodass jüngere Sitzungen bevorzugt werden:

```toml
[memory.search.temporal_decay]
enabled = true           # Enable time-based decay
half_life_days = 30.0    # Score halves after this many days
```

Nur Sitzungs-Chunks zerfallen. Globale und Workspace-Erinnerungen sind ausgenommen, da sie kuratiertes Langzeitwissen enthalten.

### MMR (Maximal Marginal Relevance)

Das MMR-Re-Ranking bestraft redundante Ergebnisse, um die Vielfalt zu erhöhen:

```toml
[memory.search.mmr]
enabled = true           # Enable diversity re-ranking
lambda = 0.7             # 0.0 = max diversity, 1.0 = pure relevance
```

---

## CLI-Befehle

Der Befehl `crok memory` verwaltet das Gedächtnis von der Shell aus. Er hat einen Unterbefehl, `clear`:

```bash
# Clear workspace memory (MEMORY.md, sessions/, and index.sqlite). This is the default scope.
crok memory clear

# The same scope, stated explicitly
crok memory clear --workspace

# Clear the global MEMORY.md
crok memory clear --global

# Clear both workspace and global memory
crok memory clear --all

# Skip the confirmation prompt (-y is the short form)
crok memory clear --yes
```

Um das Gedächtnis von der Shell aus zu bearbeiten, öffnen Sie die Dateien direkt in Ihrem Editor -- zum Beispiel `$EDITOR ~/.crok/memory/MEMORY.md`.

---

## Konfigurationsreferenz

### Kerneinstellungen (`[memory]`)

| Schlüssel | Standard | Beschreibung |
|-----|---------|-------------|
| `enabled` | `false` | Gedächtnis aktivieren |
| `session.save_on_end` | `true` | Metadaten-Zusammenfassung beim Sitzungsende schreiben |
| `watcher.enabled` | `true` | `~/.crok/memory/` auf externe Änderungen überwachen und neu indizieren |

### Index-Einstellungen (`[memory.index]`)

| Schlüssel | Standard | Beschreibung |
|-----|---------|-------------|
| `max_chunk_chars` | `1600` | Maximale Chunk-Größe in Zeichen |
| `chunk_overlap_chars` | `320` | Zeichenüberlappung zwischen Chunks |

### Embedding-Einstellungen (`[memory.embedding]`)

| Schlüssel | Standard | Beschreibung |
|-----|---------|-------------|
| `provider` | `"api"` | Embedding-Anbieter (derzeit `"api"`) |
| `model` | nicht gesetzt | Name des Embedding-Modells. Nicht gesetzt oder `""` verwendet reine Volltextsuche. |
| `dimensions` | `1024` | Dimensionen des Embedding-Vektors |

### Sucheinstellungen (`[memory.search]`)

| Schlüssel | Standard | Beschreibung |
|-----|---------|-------------|
| `max_results` | `6` | Maximale Anzahl Suchergebnisse |
| `min_score` | `0.7` | Minimaler Relevanz-Score |
| `vector_weight` | `0.7` | Gewicht der Vektorähnlichkeit |
| `text_weight` | `0.3` | Gewicht der BM25-Textähnlichkeit |

### Einstellungen für die anfängliche Einspeisung (`[memory.initial_injection]`)

| Schlüssel | Standard | Beschreibung |
|-----|---------|-------------|
| `enabled` | `true` | Einspeisung des Gedächtnisses in der ersten Runde aktivieren |
| `min_score` | `0.9` | Score-Schwelle für Ergebnisse der ersten Runde |

### Dream-Einstellungen (`[memory.dream]`)

| Schlüssel | Standard | Beschreibung |
|-----|---------|-------------|
| `enabled` | `true` | Automatische Dream-Konsolidierung aktivieren |
| `min_hours` | `24` | Mindeststunden zwischen Konsolidierungen |
| `min_sessions` | `5` | Mindestanzahl Sitzungen seit der letzten Konsolidierung |
| `stale_lock_secs` | `3600` | Sekunden, bevor eine veraltete Konsolidierungssperre zurückgewonnen wird |
| `check_interval_secs` | `3600` | Intervall der periodischen Dream-Prüfung in Sekunden. `0` schaltet periodische Prüfungen aus. |

### Flush-Einstellungen (`[compaction.memory_flush]`)

Sie konfigurieren Flush unter `[compaction]`, nicht unter `[memory]`, weil es ein Komprimierungsverhalten ist.

| Schlüssel | Standard | Beschreibung |
|-----|---------|-------------|
| `enabled` | `true` | Das Gedächtnis-Flush vor der Komprimierung aktivieren |
| `soft_threshold_tokens` | `4000` | Token-Spielraum vor der Komprimierungsschwelle, der ein Flush auslöst |
| `max_flush_write_chars` | `8000` | Maximale Zeichenzahl, die das Flush ins Gedächtnis schreiben darf |
| `flush_model` | nicht gesetzt | Modell für die Flush-Runde. Nicht gesetzt oder `""` verwendet Crok das Hauptmodell der Sitzung. |
| `idle_timeout_secs` | `300` | Leerlaufsekunden vor einem Hintergrund-Flush. `0` schaltet Leerlauf-Flushes aus. |
| `semantic_dedup_threshold` | nicht gesetzt | Schwelle der Kosinusähnlichkeit zum Deduplizieren geflushter Inhalte. Nicht gesetzt gilt `0.92`. |

### Bereinigungs-Einstellungen (`[compaction.pruning]`)

Sie konfigurieren das Bereinigen unter `[compaction]`, nicht unter `[memory]`, weil es ein Komprimierungsverhalten ist.

| Schlüssel | Standard | Beschreibung |
|-----|---------|-------------|
| `enabled` | `true` | Bereinigung von Tool-Ergebnissen aktivieren |
| `keep_last_n_turns` | `3` | Anzahl jüngster Runden, deren Tool-Ergebnisse nie bereinigt werden |
| `soft_trim_threshold` | `4000` | Zeichenschwelle, oberhalb der alte Tool-Ergebnisse weich gekürzt werden |
| `soft_trim_head` | `1500` | Zeichen, die vom Anfang eines weich gekürzten Ergebnisses erhalten bleiben |
| `soft_trim_tail` | `1500` | Zeichen, die vom Ende eines weich gekürzten Ergebnisses erhalten bleiben |
| `hard_clear_age_turns` | `10` | Rundenalter, ab dem Tool-Ergebnisse durch einen Platzhalter ersetzt werden |
| `prune_every_n_turns` | `5` | Nur bei jedem N-ten Prompt bereinigen. Das Bereinigen schreibt alte Tool-Ergebnisse um, und der Prompt-Cache des Anbieters enthält dann nichts mehr nach dem ersten umgeschriebenen, sodass die Konversation ab dort einmal als neue Eingabe abgerechnet wird. `1` bereinigt bei jedem Prompt |

---

## Veralten von Erinnerungen

Ist eine Sitzungserinnerung alt, versieht Crok sie in den Suchergebnissen mit einem Hinweis auf Veralterung. Ältere Ergebnisse erhalten eine stärkere Mahnung, den aktuellen Stand zu prüfen, bevor Sie sich darauf verlassen. Diese Hinweise helfen Ihnen, gespeicherte Fakten zu erkennen, die möglicherweise nicht mehr stimmen. Globale und Workspace-Erinnerungen erhalten nie Veralterungshinweise, da sie kuratiertes Langzeitwissen enthalten.

---

## Dateiwächter

Standardmäßig überwacht Crok `~/.crok/memory/` auf externe Dateiänderungen. Bearbeiten Sie Gedächtnisdateien direkt (z. B. in Ihrem Editor), werden die Änderungen bei der nächsten Gedächtnissuche automatisch übernommen:

- Erstellte oder geänderte Dateien werden neu indiziert.
- Bei gelöschten Dateien werden ihre veralteten Chunks aus dem Index entfernt.

```toml
[memory.watcher]
enabled = true    # default
```

---

## Fehlerbehebung

### Das Gedächtnis funktioniert nicht

1. Prüfen Sie, ob das Gedächtnis aktiviert ist: Sehen Sie sich die Ausgabe von `crok inspect` an.
2. Prüfen Sie `CROK_MEMORY` oder `[memory] enabled` im wirksamen TOML.
3. Prüfen Sie, ob `CROK_MEMORY=0` oder ein veraltetes Kompatibilitäts-Flag die Konfiguration überschreibt.

### Das Gedächtnis erscheint nicht in Sitzungen

Das Gedächtnis wird in der ersten Runde eingespeist. Haben Sie eine Sitzung gestartet, bevor Sie das Gedächtnis aktiviert haben, starten Sie mit `/new` eine neue Sitzung.

### Gedächtnisdateien ansehen

Mit `/memory` in der TUI durchsuchen Sie alle Gedächtnisdateien mit Vorschau. Sie können auch direkt darauf zugreifen:

```bash
ls ~/.crok/memory/
cat ~/.crok/memory/MEMORY.md
$EDITOR ~/.crok/memory/MEMORY.md
```

### Debug-Protokollierung

```bash
RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok
grep "memory" /tmp/crok.log
```
