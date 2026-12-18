# Agenten-Dashboard

Das Agenten-Dashboard listet jede Sitzung der obersten Ebene in diesem Pager-Prozess —
lokale Sitzungen und Forks — nach Zustand gruppiert. Von einem Bildschirm aus können Sie
einen Blick hineinwerfen, antworten, anhängen, anheften, umbenennen, stoppen oder einen neuen Agent
zuweisen. Subagents werden nicht aufgelistet; sie laufen unter ihrem Parent, an dem bereits
zu sehen ist, wenn Arbeit läuft.

Nicht zu verwechseln mit dem Agents-Dialog (`/config-agents` / `/agents` — Definitionen und
Personas), der Sitzungsauswahl (`/resume` / `Ctrl+R`, frühere Konversationen
auf der Festplatte) oder der Workflow-Lauf-Oberfläche (`/workflow runs`).

---

## Das Dashboard öffnen

- **`crok dashboard`** — startet die TUI im Dashboard.
- **`/dashboard`** (Aliase **`/agents-dashboard`**, **`/sessions`**) — öffnet es
  aus einer Sitzung heraus.
- **`Ctrl+\`** — dieselbe Ansicht wie der Slash-Befehl.

Im Minimal-Modus ausgeblendet. Setzen Sie `CROK_AGENT_DASHBOARD=0` oder
`[dashboard].enabled = false`, um es zu deaktivieren.

---

## Was Sie sehen

```
  main ~/xai [Choose Ctrl+l]                    ◆ 2 awaiting │ ⋮ 1 working │ ◇ 1 idle

  + New Agent                                Open Previous /resume │ Worktree Ctrl+w

▌● reviewer · audit token flow    Awaiting your input            2m
 ● implementer · fix login bug    Running: cargo test           12m
 ⋅ refactor · feat/login          Responding…                   24m
 ○ housekeeping                   idle                           1h
 ● implementer · add login tests  8 tools · 1.2k tok            14m
╭─────────────────────────────────────────────────────────────────╮
│ ❯ Dispatch a new agent                                          │
╰─ dispatch ──────────────────────────────────────────────────────╯
 ↑/↓ select (peek) · Enter open · Ctrl+R rename · Ctrl+T pin · Ctrl+X stop · ? help · Esc new
```

Der **Kopfbereich** zeigt, wo ein neuer Agent laufen wird — den Git-Branch und das
Arbeitsverzeichnis — mit Chips für die Zustandszahlen rechts (dasselbe Symbol
und dieselbe Farbe wie die Zeilen, plus ein Label). Klicken Sie auf den Ort
(oder drücken Sie `Ctrl+L`), um ein anderes Verzeichnis zu **wählen**; `/cd <path>` macht
dasselbe aus dem Dispatch-Feld.

Die **Aktionszeile** darunter enthält `+ Neuer Agent` (das Standardziel des Cursors,
wenn keine Zeile gewählt ist) und rechts `Vorherige öffnen` (die Sitzungsauswahl;
nur im Workspace-Dashboard) sowie den **Worktree-Schalter**. `→` / `←`
bewegen den Cursor in dieser Reihenfolge entlang der Zeile und halten an beiden Enden an. Wie
jeder Pfeil im Dashboard navigieren sie, solange die Liste den Fokus hat (`Tab`)
oder das Dispatch-Feld leer ist, und bearbeiten den Entwurf, sobald Sie
etwas getippt haben; im Suchmodus ist das leere Feld weiterhin die Suchanfrage, sie bearbeiten also. Im
Vim-Modus tun `l` / `h` dasselbe, brauchen aber den Fokus auf der Liste und bleiben im
Suchmodus wirkungslos. `Enter` wirkt wie ein Klick auf das fokussierte Element — anlegen, die
Auswahl öffnen oder den Worktree-Modus umschalten — und `Esc` geht zurück zu `+ Neuer Agent`. Dieselben
Aktionen sind immer einen Klick oder `/resume` / `Ctrl+W` entfernt. Ist der Worktree-Modus in einem Git-Repo an, lautet die Zeile
`+ Neuer Agent im Worktree` / `Worktree deaktivieren`, und die nächste Zuweisung
legt den Agent in einem frischen Git-Worktree an.

Jede Zeile ist ein Agent der obersten Ebene. Sortieren Sie nach Zustand (Eingabe erforderlich → Arbeitet → Leerlauf →
Inaktiv → Abgeschlossen → Fehlgeschlagen), sodass Zeilen gleichen Zustands beieinander stehen, oder nach Arbeitsverzeichnis
(`Ctrl+G` schaltet um). **Inaktiv** sind Sitzungen, die nur in der Liste stehen, anderen Pager-Prozessen gehören und von diesem Prozess nicht
geladen wurden — Hintergrundrauschen, daher **startet** der Abschnitt
**eingeklappt** (aufklappen mit `→` / Klick).

Angeheftete Zeilen behalten in beiden Gruppierungsmodi ihre manuelle Reihenfolge. Agent-Aktivität
und aktuelle Aktualisierungen verschieben sie nicht; `Shift+↑` / `Shift+↓` ändert ihre Reihenfolge.

Damit **Leerlauf** überschaubar bleibt, bleiben nur die jüngsten untätigen Agents sichtbar —
die 8 frischesten, plus alle, die in der letzten Stunde aktiv waren. Der Rest faltet sich in eine
Zeile **„N weitere“** am Ende der Gruppe; wählen Sie sie und drücken Sie `Enter` /
`→` (oder klicken Sie) zum Aufklappen, `←` zum erneuten Falten. Die Kopfzeile von Leerlauf zeigt immer
die wahre Gesamtzahl. Das Falten ist ausgesetzt, solange ein Filter oder eine Suche aktiv ist.

Die Zustandssymbole entsprechen anderen Sitzungslisten in Crok Build:

- `⋅`/`:`/`⸬`/`⁙` — animierter Spinner für **Arbeitet**
- `●` — gefüllter Kreis für **Eingabe erforderlich**, **Abgeschlossen**, **Fehlgeschlagen**,
  **Blockiert** (Farbe: gelb / grün / rot / bernstein)
- `○` — hohler Kreis für **Leerlauf** und **Inaktiv**

Eine Zeile bleibt **Arbeitet**, solange sie aktive Hintergrundarbeit hat, auch wenn ihre Runde
beendet ist — eine Hintergrundaufgabe, ein `monitor` oder ein aktives geplantes
`/loop`. Die Aktivitätszeile sagt, was noch läuft (zum Beispiel
`1 monitor · 2 loops still running`).

Es gibt keine Inline-Gruppenköpfe; die Sortierung hält Zeilen gleichen Zustands nebeneinander,
und der Punkt plus die Farbe pro Zeile zeigen die Gruppe.

Die **Dashboard-Vorschau** finden Sie unter **Erscheinungsbild** in `/settings` (suchen Sie nach „preview“).
Die Liste gewinnt Platz, wenn Sie die Vorschau und das Antwort-Panel ausschalten.
Bei ausgeschalteter Vorschau müssen Sie eine Sitzung öffnen, um zu antworten oder Berechtigungen zu beantworten.
Der Prompt für neue Agents bleibt verfügbar.
Die Einstellung bleibt über Neustarts hinweg erhalten.
Sie können sie an derselben Stelle wieder einschalten.
`[ui] dashboard_preview = true` in `config.toml` aktiviert sie ebenfalls.

Das Dispatch-Feld nutzt dasselbe Prompt-Chrome wie die Agent-Ansicht. Drücken Sie
`Ctrl+/`, um es in den **Suchmodus** umzuschalten: Das Präfix `❯` wird zu einem gelben
`Search:`, und Tippen filtert die Liste live, statt zuzuweisen.

---

## Tastenbelegung

| Taste | Aktion |
| --- | --- |
| `↑` / `↓`, `j` / `k` | Zeilen und Abschnittstitel navigieren (das Auswählen einer Zeile öffnet die Vorschau) |
| `→` / `←` (auf einem Abschnittstitel) | Abschnitt auf-/zuklappen (`l` / `h` im Vim-Modus) |
| `Enter` (auf einem Abschnittstitel) | Abschnitt zu-/aufklappen umschalten |
| `Enter` (leere Antwort) | Den gewählten Agent im Vollbild öffnen (Detailansicht) |
| `Ctrl+S` | Die Vorschau-Antwort senden und den Agent öffnen (oder zuweisen und eine neue Sitzung anhängen) |
| `Shift+Enter` / `Alt+Enter` | Zeilenumbruch im Antwort-/Dispatch-Feld |
| `1`–`9` | Eine ausstehende Berechtigungs-/Rückfrage beantworten, wenn die Vorschau Optionen zeigt |
| `Enter` (getippte Antwort) | Die Antwort an den gewählten Agent senden / einreihen |
| `/` | Ein wörtliches `/` in den Prompt |
| `Ctrl+/` | Suchmodus umschalten (Zeilen live filtern) |
| `Ctrl+R` | Gewählte Zeile umbenennen |
| `Ctrl+T` | Anheften / lösen |
| `Ctrl+G` | Gruppierung umschalten (Zustand ↔ Verzeichnis) |
| `Ctrl+X` | Eine laufende Runde abbrechen, oder innerhalb von 2 s zweimal drücken, um dauerhaft zu löschen |
| Hover + Klick auf `[✗]` | Eine untätige/fertige Zeile dauerhaft löschen (zur Bestätigung erneut klicken) |
| `Shift+↑` / `Shift+↓` | Angeheftete Zeilen umsortieren |
| `Esc` | Schrittweise zurück: Suche abbrechen → Vorschau schließen → Filter löschen → Dispatch-Fokus lösen → Zeilenauswahl aufheben → beenden. Löscht nie einen getippten Dispatch-Entwurf (dafür `Ctrl+U` / `Ctrl+C`) |
| `Ctrl+\` | Aus der Detailansicht zurückkehren oder das Dashboard verlassen |
| `Ctrl+.` (alt.: `?`) | Cheatsheet der Tastaturkürzel. Die Fußzeile zeigt `?`, wenn `Ctrl+.` nicht zugestellt werden kann. Ein bloßes `?` öffnet die Hilfe, wenn die Liste den Fokus hat oder der Entwurf leer ist |

Bei der Gruppierung nach Zustand hat jede Gruppe einen **Abschnittstitel** (zum Beispiel
`Working`, `Idle`) mit einer Markierung `▸`/`▾`. Wählen Sie einen Titel und drücken Sie `→` /
`←` zum Auf- oder Zuklappen (`l` / `h` im Vim-Modus). Klicken schaltet um; Hover
hellt auf. Der Einklapp-Zustand wird gemerkt, solange das Dashboard geöffnet bleibt.
**Inaktiv** startet bei jedem Start des Pagers eingeklappt; Aufklappen bleibt bestehen,
bis Sie beenden.

Das Öffnen einer Zeile zeigt die Konversation des Agents in der **Detailansicht**. Die
eigene Kopfzeile der Sitzung leistet die Arbeit — kein zusätzliches Titelband: Der Name des Agents
steht vorn (`name │ main ~/xai`; bei einer unbenannten Sitzung weggelassen), und
rechts, nach den üblichen Chips, stehen `‹ 2/5 ›` (Ihre Position unter den Agents des
Dashboards; ausgeblendet, wenn es nur einen gibt) und `[Dashboard]`. Tasten
gehen an den angehängten Agent; `Esc` / `Ctrl+\` (oder `[Dashboard]`) kehren zum
Dashboard zurück; `‹` / `›` wechseln zwischen Agents. Die Kürzelleiste zeigt
`Ctrl+\: back to dashboard`. Stolperfalle: `Esc` kehrt nur zurück; `/exit` im
Agent schließt die Sitzung (Dashboard-Toast: „Sitzung geschlossen“).

Jede Sitzung bei aktiviertem Dashboard zeigt `[Dashboard]` in ihrer Kopfzeile,
nicht nur die aus dem Dashboard geöffneten; ein Klick darauf entspricht `Ctrl+\`.
Das Deaktivieren des Dashboards (siehe den Anfang dieser Seite) entfernt auch die Schaltfläche.

`Ctrl+X` in der Detailansicht ist zustandsabhängig. Während eine **Runde läuft**,
bricht es die Runde ab (wie `Ctrl+C`, einschließlich der Abfrage zum Behalten von Subagents)
und schließt die Sitzung nie. Andernfalls — **untätig**, bei einem laufenden Slash-Befehl oder einem noch ausstehenden Abbruch — löst `Ctrl+X` eine Bestätigungsabfrage aus: Drücken Sie erneut
innerhalb von 2 Sekunden, um die Sitzung zu schließen und zum Dashboard zurückzukehren. Jede andere
Taste bricht die Bestätigung ab; eine Runde, die innerhalb des Fensters startet, macht
den bestätigten Tastendruck stattdessen zu einem Abbruch. (Ist `Ctrl+X` in Ihrem Terminal auch die
Belegung für das Cheatsheet, verwenden Sie `Ctrl+.` in der Detailansicht.)

Siehe [Tastaturkürzel](03-keyboard-shortcuts.md#agent-dashboard).

---

## Eine Sitzung abschließen oder schließen

Es gibt **keinen** Befehl „als abgeschlossen markieren“. Der Zeilenzustand wird vom Agent abgeleitet:

- **Abgeschlossen** / **Fehlgeschlagen**, wenn die Arbeit von selbst endet (Runde beendet und keine
  Hintergrundaufgabe / kein Monitor / kein `/loop` mehr läuft).
- **Einmal `Ctrl+X`**, während eine Runde läuft, bricht die Runde ab.
- **Zweimal `Ctrl+X`** (innerhalb von 2 s) **löscht die Sitzung dauerhaft**
  (wie `/delete`). Fahren Sie über eine untätige/fertige Zeile, um das Alter gegen `[✗]` zu tauschen, und
  klicken Sie zweimal zur Bestätigung.
- In der Detailansicht schließt `/exit` ebenfalls die Sitzung (Esc kehrt nur zurück).
  `/delete` in einem angehängten Agent löscht diese Sitzung und kehrt zum
  Dashboard zurück.

Es gibt kein manuelles Abschluss-Flag. Mit `/exit` verlassen Sie eine Sitzung, ohne
den Verlauf zu löschen.

---

## Dispatch-Feld

Das untere Textfeld **erzeugt immer eine neue Sitzung**. Eine gewählte Zeile ist der
Navigations-Cursor, kein Antwortziel — öffnen Sie einen Agent, um mit ihm zu sprechen.

- Freier Text → neue Sitzung der obersten Ebene, mit dem Prompt vorbelegt. Text wird nie
  als Filter behandelt (auch wenn er mit `/`, `s:`, `a:` oder `#` beginnt);
  gefiltert wird im Suchmodus mit `Ctrl+/`. Ein führendes `/` führt einen Pager-globalen Slash-Befehl aus.
- Leere Eingabe → die gewählte Zeile öffnen oder einen neuen Agent anlegen, wenn
  `+ Neuer Agent` fokussiert ist.

`/usage` öffnet den Nutzungsdialog über dem Dashboard. Das Dashboard hat keine
Sitzung, daher zeigt der Tab **Nutzungslimit** Ihr Kontingent, während die
beiden Sitzungs-Tabs „Keine aktive Sitzung“ anzeigen; öffnen Sie einen Agent für seine Kontext- und
Token-Summen (`/context` und `/session-info` funktionieren nur innerhalb einer Sitzung).
`Esc` oder `[✗]` schließt ihn.

`Ctrl+S` nach dem Tippen weist zu **und** hängt an; ein einfaches `Enter` bleibt im
Dashboard, damit Sie mehrere Sitzungen zuweisen können. `Shift+Enter` / `Alt+Enter`
fügen einen Zeilenumbruch ein; das Feld wächst mit dem Entwurf (bis zu einer Grenze, dann wird gescrollt).

Leere oder nur aus Leerraum bestehende Prompts werden ignoriert. Prompts über 64 KiB werden
mit einem Toast abgelehnt.

### Fokus: Eingabeleiste ↔ Übersichtsliste (`Tab`)

Zwei Fokusbereiche: das **Dispatch-Feld** und die **Übersichtsliste**. `Tab`
wechselt zwischen ihnen; das inaktive Feld dimmt seinen Rahmen und blendet seinen Cursor aus.

Beim Öffnen liegt der Fokus standardmäßig auf der **Übersichtsliste**, wenn mindestens ein Agent
existiert (damit `↑`/`↓` / Vim `j`/`k` sofort navigieren). Bei **keinen** Agents
bleibt der Fokus auf dem **Dispatch-Feld**. In beiden Fällen startet der Cursor auf
`+ Neuer Agent` (keine Agent-Zeile vorgewählt).

- **Eingabefeld fokussiert**: einen Prompt für eine neue Sitzung tippen. Leerer Prompt: `↑`/`↓`
  navigieren Zeilen; nicht leer: bewegen den Cursor. `Esc` löst den Fokus zur Liste
  (Entwurf bleibt).
- **Übersicht fokussiert**: `↑`/`↓` (und Vim `j`/`k`) bewegen zwischen Zeilen. `Enter`
  öffnet den hervorgehobenen Agent (auf `+ Neuer Agent` sendet es einen getippten Entwurf oder
  legt eine neue Sitzung an). `Esc` bleibt auf der Liste und geht schrittweise zurück — Filter
  löschen, dann Auswahl aufheben (→ `+ Neuer Agent`), dann beenden. `Tab`, `i` (Vim) oder
  jede druckbare Taste kehrt zur Eingabe zurück.

---

## Vorschau-Panel

Das Auswählen einer Agent-Zeile zeigt das **Vorschau-Panel** anstelle des Dispatch-Felds.
Ist keine Zeile gewählt (`+ Neuer Agent` oder nach `Esc`), kehrt das Dispatch-Feld
zurück. Wählen Sie eine Zeile, um mit einem bestehenden Agent zu sprechen; heben Sie die Auswahl auf, um einen neuen
zu starten.

Von oben nach unten: Kopfzeile (**Typ der letzten Antwort** — `Thinking` / `Thought` /
`Response` / `Edit` / `Read` / `Bash` / … — und **Zeit**), die jüngste
Antwort (umbrochen, bis zu etwa 3 Zeilen; `…` bei Kürzung) und ein Live-Eingabefeld
`❯ reply`.

Das **Modell** des gewählten Agents und, im Always-approve-Modus (Yolo), ein
Flag **`always-approve`** stehen am unteren Rand des Panels (derselbe Badge-Platz wie beim
Dispatch-Feld), auch während Fragen beantwortet werden. Listenzeilen wiederholen Modell- oder
Always-approve-Badges nicht mehr.

**`Shift+Tab` wechselt den Modus des angesehenen Agents** (Normal → Plan → Auto-Prüfung
(wenn aktiviert) → Immer genehmigen → Normal) beim **laufenden** Agent. Im Dispatch-Feld
stellt Shift+Tab den Modus nur für den *nächsten* Agent bereit.

Anders als Dispatch (nur neue Sitzungen) **spricht** die Vorschau-Antwort **mit dem gewählten
Agent**:

- **Tippen Sie in `❯ reply`, dann `Enter`** zum Senden. Untätige Agents starten sofort;
  beschäftigte Agents **reihen** die Nachricht **ein** (wie beim Prompt der Agent-Ansicht). `Ctrl+S`
  antwortet und öffnet die Detailansicht; `Shift+Enter` / `Alt+Enter` fügen einen
  Zeilenumbruch ein (die Antwort wächst mit dem Entwurf).
- Leere Antwort + `Enter` öffnet den Agent.
- **`↑`/`↓` bewegen den Cursor**, sobald die Antwort Inhalt hat. Solange sie leer ist (oder
  über `Tab` ohne Fokus), **wechseln `↑`/`↓` den gewählten Agent** — das Panel
  folgt, und ein halb getippter Entwurf wird gelöscht, damit er nicht beim falschen
  Agent landet. (Mit `Tab` zur Liste, um zu navigieren, während ein Entwurf in der Antwort steht.)
- **`Esc` hebt die Auswahl auf**: zuerst eine getippte Antwort löschen, dann die Auswahl aufheben und
  `+ Neuer Agent` fokussieren.
- **`Tab`** wechselt den Fokus zwischen Antwort und Zeilenliste; eine druckbare Taste
  fokussiert die Antwort erneut.
- Vollständiger Prompt-Editor (wie Dispatch / Agent-Prompt): mehrzeilige Einfüge-Chips,
  Maus-Auswahl, Wortnavigation, `Ctrl+A`/`Ctrl+E`, `Alt+Backspace`,
  `Ctrl+W`/`Ctrl+U`/`Ctrl+K`, Rückgängig, Auswahl mit Shift+Pfeil, `Ctrl+Shift+V`
  Inline-Einfügen. **`@`** öffnet die Dateiauswahl mit dem Arbeitsverzeichnis **des angesehenen Agents** als Wurzel; die Dropdown-Liste schwebt über dem Panel. Dashboard-Tastenkombinationen
  (`Ctrl+X` stoppen, `Ctrl+T` anheften, `Shift+↑/↓` umsortieren, …) haben weiterhin Vorrang, solange das
  Panel offen ist.
- Ausstehende **Berechtigungs-/Ask-Tool**-Frage: `❯ reply` wird ausgeblendet; stattdessen erscheint die Optionsliste.
  **`↑`/`↓` heben hervor**, **`Enter` beantwortet**, **`1`–`9`** beantworten
  direkt. Freitext **Nein / Ablehnen** und Ask-Tool **Andere** akzeptieren eine getippte
  Antwort in der Freitextzeile. Ask-Formulare mit mehreren Fragen gehen eine nach der anderen durch
  (`(i/N)`); Formulare mit Mehrfachauswahl brauchen die eigene Ansicht des Agents.

Auf sehr kurzen Terminals passt das Panel womöglich nicht; das Dispatch-Feld bleibt auch
bei gewählter Zeile.

---

## Suchen / Filtern (`Ctrl+/`)

`Ctrl+/` schaltet den Suchmodus um, damit normales Tippen immer zuweist. Das Präfix
wechselt von `❯` zu gelbem `Search:`; jeder Tastenanschlag filtert die Liste live.

- `Enter` — bestätigen: den Filter behalten und zum Dispatch-Prompt zurückkehren.
- `Esc` oder `Ctrl+/` — abbrechen: den Filter löschen und die Suche beenden.
- `↑` / `↓` — gefilterte Zeilen navigieren.

Präfixe (nur im Suchmodus):

- `a:<name>` — Agent-Label (Teilstring ohne Beachtung der Groß- und Kleinschreibung; Persona / Rolle).
- `s:<state>` — Zeilenzustand: `working`, `idle`, `completed`, `failed`,
  `needs-input`, `blocked` und Synonyme (`busy`/`running`/`done`/usw.).
- `#<text>` — Teilstring-Treffer auf `#<text>` (wörtliches `#` in Labels).
- alles andere — Teilstring über Label + Arbeitsverzeichnis.

---

## Persistenz

Benutzereinstellungen unter `[dashboard]` in `~/.crok/config.toml`:

```toml
[dashboard]
enabled = true
grouping = "state"   # or "directory"
pinned   = ["top:<session_id>"]
reorder  = ["top:<session_id>"]
```

Einträge für Angeheftet/Reihenfolge verwenden die **Sitzungs-ID** (nicht einen Agent-Slot pro Prozess), sodass
sie Neustarts überstehen.
