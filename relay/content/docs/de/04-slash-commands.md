# Slash-Befehle

Geben Sie `/` im Prompt ein, um das Befehlsmenü zu öffnen. Es gleicht unscharf ab, während Sie tippen, und ein gewählter Befehl wird sofort ausgeführt.

Befehle stammen aus zwei Quellen: **Shell-Builtins**, die vom Agent-Backend (xai-grok-shell) verarbeitet werden, und **Pager-Builtins**, die vom Pager-Frontend (xai-grok-pager) verarbeitet werden. Beide erscheinen im selben Menü, und jeder aktivierte Skill mit `user-invocable: true` erscheint dort ebenfalls. Verwendet ein Skill einen Builtin-Namen wie `help` erneut, behält der Builtin `/help`, und der Skill bleibt als `/plugin-name:help` verfügbar — das Menü kennzeichnet beide, damit die Kollision sichtbar ist.

Jeder Befehl unten nennt seine Aliase, sofern er welche hat. Einige Befehle erscheinen nur, wenn eine Funktion oder ein Sitzungszustand sie aktiviert; diese Fälle sind jeweils vermerkt. Das Menü wird außerdem nach Darstellungsmodus gefiltert — siehe [`/minimal` und `/fullscreen`](#minimal-and-fullscreen).

---

## Sitzungsverwaltung

### `/new`

Startet eine neue Sitzung und leert die aktuelle Konversation. Alias: `/clear`.

### `/resume`

Öffnet die Sitzungsauswahl, um eine frühere Sitzung von der Festplatte neu zu laden.

### `/dashboard`

Öffnet das [Agenten-Dashboard](23-dashboard.md): eine Live-Liste der Sitzungen der obersten Ebene in diesem Pager (ansehen, antworten, zuweisen, anheften, umbenennen, stoppen, anhängen). Aliase: `/agents-dashboard`, `/sessions`.

Nicht zu verwechseln mit `/config-agents` (Alias `/agents`), das Agent-*Definitionen* und Personas verwaltet. Im Minimal-Modus ausgeblendet; abschaltbar mit `CROK_AGENT_DASHBOARD=0` oder `[dashboard].enabled = false`.

### `/compact`

Komprimiert den Konversationsverlauf, um Platz im Kontextfenster zurückzugewinnen.

Crok komprimiert außerdem automatisch, sobald das Kontextfenster 85 % erreicht (einstellbar mit `[session] auto_compact_threshold_percent`).

### `/context`

Zeigt das Kontextfenster aufgeteilt in System-Prompt, Nachrichten, Reasoning/Overhead und Frei.
Die Zeilen für Tool-Definitionen, Skills und MCP-Server sind in diesen Summen bereits enthalten.

### `/session-info`

Zeigt Sitzungsdetails — Authentifizierungsmethode, Modell, Rundenzahl, Kontextnutzung und die durchschnittliche Ausgabegeschwindigkeit der Sitzung. Aliase: `/status`, `/info`. Klicken Sie auf einen Wert oder ziehen Sie, um auszuwählen und zu kopieren; `c` kopiert die Sitzungs-ID und `y` den gesamten Block.

### `/fork`

Verzweigt die aktuelle Sitzung in einen neuen Agent und behält den Verlauf bis zu diesem Punkt.

### `/rewind` (Alias: `/undo`)

Setzt die Konversation auf eine frühere Runde zurück und verwirft alles danach. `/undo` ist derselbe Befehl.

### `/copy`

Kopiert das Quell-Markdown der letzten Antwort in die Zwischenablage. Mit einer Zahl kopieren Sie stattdessen die N-letzte Antwort, mit einem Dateipfad schreiben Sie den Text in eine Datei statt in die Zwischenablage (praktisch über SSH, wo die lokale Zwischenablage oft nicht erreichbar ist).

```
/copy
/copy 2
/copy out.txt
/copy 2 ~/exports/last-reply.md
```

Jede Kopie wird zusätzlich in eine Sicherungsdatei geschrieben — standardmäßig `~/.crok/last-copy.txt` oder `CROK_COPY_FILE`, falls gesetzt. Bestätigte Kopien erscheinen kurz als Toast (z. B. `Copied!`). Nicht verifizierte OSC-52-Zustellungen und Ausweichlösungen bei unerreichbarer Zwischenablage nennen den Pfad der Sicherung, damit Sie den Text wiederherstellen können.

### `/export`

Exportiert die Konversation in eine Datei oder in die Zwischenablage.

### `/trace`

Öffnet den Trace-Explorer für die aktuelle Sitzung, ohne die TUI zu verlassen. Er zeigt das aufgezeichnete Transkript auf einer Zeitleiste mit je einer Spur für System-, Benutzer-, Reasoning-, Assistant- und Tool-Einträge; jeder Balken umfasst die aufgezeichnete Ausführungszeit des Eintrags. Wählen Sie einen Eintrag, um seinen Inhalt, die Tool-Ein- und -Ausgabe sowie die Rohdatensätze zu lesen. Mit `v` sehen Sie alle Rohdatensätze (einschließlich Phasenwechsel und gestreamter Chunks), mit `r` erstellen Sie einen neuen Snapshot einer laufenden Sitzung, und mit `Esc` oder `q` kehren Sie zur Konversation zurück. Nur im Vollbild. Siehe [Agent-Trace-Explorer](27-agent-traces.md).

### `/git-graph`

Durchsuchen Sie den Commit-Graphen des Repositorys, in dem Sie arbeiten, ohne die TUI zu verlassen. Jeder Branch läuft in einer eigenen farbigen Spur, Merges und Forks sind durch abgerundete Linien verbunden; `●` ist ein Commit, `○` ein Merge, `◉` der Commit, auf den HEAD zeigt, und `◌` Ihre nicht committeten Änderungen. Jede Zeile zeigt ihre Branch- und Tag-Labels, den Betreff, den Autor, das Alter und den kurzen Hash; die vollständige Nachricht, die Eltern und die geänderten Dateien (mit Zahlen hinzugefügter und entfernter Zeilen) des gewählten Commits erscheinen neben der Liste, auf schmalen Terminals an ihrer Stelle (`Tab`). Mit `/` durchsuchen Sie Betreffs, Autoren, Hashes und Branch-Namen (`n`/`N` für den nächsten und vorherigen Treffer), mit `a` wechseln Sie zwischen allen Branches und dem aktuellen Branch, mit `m` lesen Sie mehr Verlauf, mit `r` laden Sie neu, und mit `Esc` oder `q` kehren Sie zur Konversation zurück. Aliase: `/graph`, `/gitgraph`. Nur im Vollbild.

### `/quit`

Beendet die Anwendung. Alias: `/exit`.

### `/home`

Verlässt die aktuelle Sitzung und kehrt zum Willkommensbildschirm zurück. Alias: `/welcome`.

### `/delete`

Löscht den Verlauf der aktuellen Sitzung. Fragt zuvor nach Bestätigung. Stoppt vor dem Löschen des Verlaufs jede laufende Runde, alle Hintergrundaufgaben und Subagents. Kehrt zum Willkommensbildschirm zurück oder zum Dashboard, wenn Sie die Sitzung aus dem Dashboard geöffnet haben.

Um eine Sitzung zu löschen, in der Sie nicht sind, öffnen Sie `/resume` oder die Sitzungsliste des Willkommensbildschirms und drücken `d`, dann `y`. Im Dashboard drücken Sie zweimal `Ctrl+X` oder klicken auf `[✗]`.

### `/rename`

Benennt die aktuelle Sitzung um. Alias: `/title`.

```
/rename new session title
/rename --auto
```

`--auto` löst einen manuell gesetzten Titel und lässt die automatische Titelvergabe wieder arbeiten. Es gilt nur für Build-Sitzungen — Chat-Konversationen haben keine lokale automatische Titelvergabe. Es muss das einzige Argument sein (`/rename --auto Something` ist ein Fehler). Eine Sitzung kann über diesen Befehl nicht `--auto` heißen; verwenden Sie für diesen pathologischen Fall den Umbenennen-Editor des Dashboards (`Ctrl+R`).

### `/recap`

Fasst die Sitzung bisher zusammen („wo war ich?“) als kurze Scrollback-Zeile, ohne der Konversation mit dem Modell etwas hinzuzufügen. Alias: `/summarize`. Wird angezeigt, wenn die Shell die Sitzungszusammenfassung aktiviert.

### `/transcript`

Rendert das vollständige Transkript der aktuellen Sitzung in eine temporäre Markdown-Datei und öffnet sie in `$PAGER` (Standard `less`). Alias: `/log`. Funktioniert im Vollbild- wie im Minimal-Modus.

### `/tasks`

Listet laufende Hintergrundbefehle, Subagents und geplante Aufgaben als schreibgeschützte Übersicht im Scrollback auf. Funktioniert im Vollbild- wie im Minimal-Modus.

### `/queue`

Listet die Prompts, die hinter der laufenden Runde in der Warteschlange stehen, als schreibgeschützte Übersicht im Scrollback auf. Funktioniert im Vollbild- wie im Minimal-Modus.

### `/find`

Durchsucht den Konversations-Scrollback nach Text und springt zwischen den Treffern (`n`/`N` oder Pfeiltasten, `Enter` zum Springen, `Esc` zum Schließen). Nur im Vollbild; im Vim-Modus öffnet `/` bei fokussiertem Scrollback dieselbe Suche.

### `/jump`

Öffnet eine Auswahl, die Ihre Prompts in der aktuellen Sitzung auflistet, um direkt zu einer beliebigen Runde zu springen. Nur im Vollbild.

### `/cd [path]`

Ändert das Arbeitsverzeichnis, in dem neue Sitzungen aus dem [Agenten-Dashboard](23-dashboard.md) starten. Ohne Argument öffnet es die Ortsauswahl des Dashboards. Nur im Dashboard.

### `/share`

Teilt die aktuelle Sitzung über eine öffentliche URL (in diesem Build vorübergehend deaktiviert).

---

## Modell und Modus

### `/model <name>`

Wechselt das Modell. Akzeptiert eine Modell-ID oder einen Anzeigenamen (ohne Unterscheidung von Groß- und Kleinschreibung). Bietet das Modell mehr als ein Kontextfenster, können Sie als Nächstes eine Fenstergröße angeben. Bei Reasoning-Modellen können Sie zuletzt eine Effort-Stufe angeben. Die Auswahl fragt in derselben Reihenfolge: Modell, dann Fenster, dann Effort. Alias: `/m`.

```
/model grok-4.6
/model Grok 4.6
/model Reasoning X high
/model Reasoning X 500k high
```

### `/effort <level>`

Legt den Reasoning-Effort für das **aktuelle** Modell fest, ohne es neu auszuwählen. Die Stufen sind `low`, `medium`, `high` und `xhigh`, und der Befehl wirkt nur, wenn das aktive Modell Reasoning-Effort unterstützt.

```
/effort high
```

### `/context-window <size>`

Legt das Kontextfenster für das aktuelle Modell fest. Der Befehl wird nur aufgelistet, wenn das Modell mehr als eine Größe unterstützt. Er akzeptiert die Kurzbezeichnung oder die rohe Token-Anzahl. Die Wahl gilt für die Sitzung. Sie wird auf ein neues Modell übertragen, das dieselbe Größe unterstützt. Eine Größe unterhalb der aktuellen Nutzung löst eine automatische Komprimierung aus.

```
/context-window 500k
/context-window 256000
```

### `/always-approve` und `/auto`

Beide sind echte Schalter für den Berechtigungsmodus: Sie bleiben im Menü, und wer den Modus ausführt, in dem er sich schon befindet, schaltet ihn wieder aus.

| Befehl | Wenn aus | Wenn bereits an |
|---|---|---|
| `/always-approve` | Alle Berechtigungsabfragen überspringen | Zurück zu Fragen |
| `/auto` | Auto-Prüfung: Ein Klassifikator genehmigt sichere Tools (gefährliche fragen unter Umständen weiterhin nach) | Zurück zu Fragen |

Wird einer ausgeführt, während der andere aktiv ist, wechselt der Modus — zum Beispiel wechselt `/auto` bei aktivem Immer-genehmigen zur Auto-Prüfung. `/auto` erscheint nur, wenn die Funktion des Berechtigungsmodus Auto-Prüfung aktiviert ist. Den Modus ändern Sie auch mit `Shift+Tab` (wechselt zwischen Normal / Plan / Auto-Prüfung (wenn aktiviert) / Immer genehmigen), `Ctrl+O` oder `/settings`.

### `/browser-use` und `/computer-use`

Schaltet die [Browser- und Computer-Tools](28-browser-and-computer-use.md) ein oder aus: Geben Sie `on` oder `off` an, oder nichts, um umzuschalten. Die Wahl wird unter `[features]` in `config.toml` gespeichert und beim Start einer Sitzung gelesen, starten Sie Crok also neu, damit sie wirkt (in Crok Desktop erhalten neue Aufgaben sie). `/computer-use` funktioniert nur unter macOS. Beide Schalter finden sich auch in `/settings`.

### `/phone-use`

Schaltet das [Telefon-Tool](29-phone-use.md) ein oder aus: Geben Sie `on` oder `off` an, oder nichts, um umzuschalten. Phone Use ist standardmäßig an; die Wahl wird als `phone_use` unter `[features]` in `config.toml` gespeichert und beim Start einer Sitzung gelesen, starten Sie Crok also neu, damit sie wirkt (in Crok Desktop erhalten neue Aufgaben sie). Der Schalter findet sich auch in `/settings`.

### `/remote`

[Fernsteuerung](30-remote-control.md): Verfolgen und steuern Sie die Sitzungen dieses Computers von Ihrem Telefon oder über das Web. Ohne Argument zeigt der Befehl, ob dieser Computer angemeldet ist, als wer und ob die Verbindung steht. `/remote login` meldet diesen Computer an (ein Code, der im Web oder in der Crok-App bestätigt wird), `/remote logout` meldet ihn ab, und `/remote on` / `/remote off` starten oder beenden das Teilen, ohne sich abzumelden (`[remote] enabled`). Die Fußzeile zeigt **● remote**, solange Telefone diese Sitzung erreichen können. Außerhalb der TUI: `crok remote login | logout | status`.

### `/multiline`

Schaltet die mehrzeilige Eingabe um. Ist sie an, fügt `Enter` einen Zeilenumbruch ein, und `Shift+Enter` (oder `Alt+Enter`) sendet die Nachricht. Mitten in einer Runde sendet ein bloßes `Enter` bei leerem Eingabefeld weiterhin die oberste Folgenachricht der Warteschlange erzwungen ab. Alias: `/ml`. Bei ausgeschalteter Mehrzeiligkeit zeigt die Fußzeile des Eingabefelds die Zeilenumbruch-Tastenkombination, sobald der Entwurf nicht leer ist.

### `/history`

Öffnet die Prompt-Verlaufssuche: Durchsucht die Prompts dieser Sitzung unscharf, die neuesten zuerst; mit `Enter` oder `Tab` übernehmen Sie einen Treffer zurück in den Prompt.

Für schnelles Abrufen drücken Sie stattdessen `↑` bei leerem Prompt. Stehen Prompts in der Warteschlange, wechselt der Fokus damit in den Warteschlangenbereich und hebt die letzte Zeile hervor; andernfalls öffnet sich das Panel mit Ihrem letzten Prompt bereits eingetragen, `↑`/`↓` gehen durch die Einträge (jeder landet in der Eingabe), `↓` über den neuesten Eintrag hinaus schließt das Panel, und Tippen bearbeitet den abgerufenen Prompt an Ort und Stelle.

### `/compact-mode`

Schaltet die kompakte Darstellung um — weniger Innenabstand und engerer Zeilenabstand für dichtere Ausgabe.

### `/vim-mode`

Schaltet Vim-artige Scrollback-Tasten um (`j`/`k`, `h`/`l`, `g`/`G`, `y`/`Y` und so weiter). Ist er aus (der Standard), fokussiert ein bloßer Buchstabe oder `Shift`+Buchstabe im Scrollback nur den Prompt und tippt das Zeichen. Die Einstellung wird in `[ui] vim_mode` gespeichert.

### `/edit-prompt`

Öffnet einen externen Editor für den Prompt, in beiden Darstellungsmodi. Crok löst `$VISUAL`, dann `$EDITOR`, dann `vi` auf; Befehlswerte dürfen Argumente in Anführungszeichen enthalten. Speichern ersetzt den Entwurf, ohne ihn zu senden, und Speichern einer leeren Datei leert ihn. Das Eintippen von `/edit-prompt` ersetzt zwangsläufig den Inhalt des Eingabefelds, daher startet der Editor mit einem leeren Entwurf; um einen **bestehenden** Entwurf zu bearbeiten, wählen Sie **Eingabe im externen Editor bearbeiten** in der Befehlspalette (oder drücken Sie im Minimal-Modus `Ctrl+G`), was den Text bewahrt und eingefügte Chips, Dateireferenz-Chips oder Bild-Chips ablehnt, ohne sie einzuebnen.

```
/edit-prompt
```

### `/minimal` und `/fullscreen`

Wechselt die aktuelle Sitzung an Ort und Stelle in den anderen Darstellungsmodus. `/minimal` (angeboten, solange Sie im Vollbild sind) wechselt in den experimentellen Modus mit nativem Scrollback; `/fullscreen` (angeboten, solange Sie im Minimal-Modus sind; Alias `/full`) wechselt zurück in den Standard-Vollbildmodus. Der Wechsel geschieht im laufenden Prozess — nichts startet neu, eine laufende Runde streamt also weiter, und Ihr Entwurf im Eingabefeld, die Prompts in der Warteschlange und der Berechtigungsmodus bleiben erhalten; eine Markierung (eine festgeschriebene Zeile im Minimal-Modus, ein Toast im Vollbild) erinnert Sie daran, wie Sie zurückwechseln. Beides gilt nur für die Sitzung — `config.toml` bleibt unberührt — und die CLI-Flags `--minimal` / `--fullscreen` gelten auf dieselbe Weise nur für die Sitzung. Damit ein einfaches `crok` standardmäßig in einem bestimmten Modus öffnet, verwenden Sie `/settings` → **Standard-Bildschirmmodus** oder setzen `[ui] screen_mode`. (Verhält sich der Wechsel an Ort und Stelle in einem exotischen Terminal fehlerhaft, stellt `CROK_SCREEN_MODE_SWITCH=exec` das alte Verhalten wieder her, den Pager auf derselben Sitzung neu zu starten.)

Eine Handvoll Befehle funktioniert nur in einem der beiden Modi, weil die Oberfläche, die sie steuern, im anderen nicht existiert: `/find`, `/jump`, `/timeline`, `/theme`, `/tutorial` und `/dashboard` sind nur im Vollbild verfügbar, `/expand` nur im Minimal-Modus. (`/workflow runs` ist anders: Es öffnet im Vollbild das Lauf-Panel und weicht im Minimal-Modus auf eine Textübersicht aus, statt abzulehnen.) Diese werden in dem Modus, in dem sie nicht laufen können, im Befehlsmenü und in der Palette ausgeblendet. Tippen Sie einen trotzdem aus, sagt Crok, warum — und weist Sie auf das hin, was tatsächlich hilft. Ist der andere Modus die einzige Möglichkeit, ist das der Moduswechsel: `/theme isn't available in minimal mode (minimal renders with your terminal's own palette). Run /fullscreen to switch this session.` Erledigt dieser Modus die Aufgabe bereits auf andere Weise, nennt es diese: `/expand isn't available in fullscreen mode: press Tab to focus the scrollback, then → on the block.` Alles andere funktioniert in beiden. Beachten Sie, dass `--no-alt-screen` hier weiterhin als Vollbild zählt und daher die Nur-Vollbild-Befehle behält.

### `/plan`

Wechselt in den Planungsmodus.

```
/plan [description]
```

### `/view-plan`

Öffnet eine Vorschau des aktuell gespeicherten Plans. Aliase: `/show-plan`, `/plan-view`.

---

## Gedächtnis

`/flush` und `/dream` setzen ein aktiviertes Gedächtnis voraus, über `CROK_MEMORY=1`, `[memory] enabled = true` oder verwaltete Remote-Einstellungen. `/memory` ist verfügbar, sobald für die Sitzung ein Gedächtnisspeicher konfiguriert ist, auch wenn `[memory] enabled = false` das Gedächtnis ausgeschaltet hat, sodass Sie gespeicherte Notizen durchsuchen und das Gedächtnis aus dem Dialog heraus für die Sitzung einschalten können. Er ist nur ausgeblendet, wenn kein Gedächtnisspeicher konfiguriert ist oder wenn `--no-memory` / `CROK_MEMORY=0` das Gedächtnis für den ganzen Prozess ausgeschaltet hat. `/remember` ist immer verfügbar.

### `/memory`

Gespeicherte Erinnerungen durchsuchen, ansehen und verwalten. Alias: `/mem`. Im Dialog schaltet `t`
das Gedächtnis für die Sitzung ein oder aus, `x` löscht die gewählte Notiz, und `s`
zeigt inhaltsfreie Diagnosen zu Warteschlange, Lease, Aufbewahrung und angehefteten Rollouts.
Der Schalter `t` gilt nur für die Sitzung: Er ändert `config.toml` nicht, und neue
Sitzungen folgen wieder der Konfiguration. Er kann `--no-memory` oder
`CROK_MEMORY=0` nicht überstimmen.

```
/memory
```

### `/flush`

Speichert das Wissen der aktuellen Sitzung sofort im Gedächtnis und löst dafür eine LLM-Zusammenfassung der wichtigsten Inhalte aus. Nutzen Sie es vor einer Komprimierung oder jederzeit, wenn Sie Kontext sichern möchten. Die Statuszeile zeigt „Gedächtnis wird gesichert…“, solange es läuft, und eine Scrollback-Zeile meldet das Ergebnis (zum Beispiel „Memory flushed through turn 12“).

### `/dream`

Führt die Gedächtniskonsolidierung aus — fasst Sitzungsprotokolle zu geordneten Themen zusammen. Die Statuszeile zeigt „Gedächtnis wird konsolidiert…“, solange es läuft, und eine Scrollback-Zeile meldet, was passiert ist: wie viele Beobachtungen zu wie vielen Themen zusammengeführt wurden, dass es nichts zu konsolidieren gab oder dass eine andere Sitzung bereits konsolidiert.

### `/remember`

Speichert sofort eine Notiz im Gedächtnis, ohne auf eine automatische Zusammenfassung zu warten.

```
/remember the staging deploy uses the eu-west cluster
```

---

## Hooks und Plugins

`/hooks`, `/plugins`, `/marketplace`, `/skills` und `/workflows` öffnen alle denselben Erweiterungsdialog, jeweils auf einem eigenen Tab.

### `/hooks`

Öffnet den Erweiterungsdialog auf dem Tab Hooks, wo Sie geladene Hooks ansehen, eigene hinzufügen oder entfernen und einzeln umschalten können. Der Dialog gewährt kein Projektvertrauen — zum Vertrauensmodell siehe [10-hooks.md](10-hooks.md).

Die Shell kündigt außerdem einzelne Befehle `/hooks-list`, `/hooks-trust`, `/hooks-add`, `/hooks-remove` und `/hooks-untrust` an; im Pager sind diese im Dialog `/hooks` zusammengefasst.

### `/plugins`

Öffnet den Erweiterungsdialog auf dem Tab Plugins, um installierte Plugins anzusehen, neue aus dem Marketplace zu installieren und Vertrauen zu verwalten.

Die Shell unterstützt zusätzlich Unterbefehle (`/plugins list`, `/plugins install <source>`, `/plugins uninstall <name>`, `/plugins update`, `/plugins reload`). Im Pager erledigt der Dialog dieselbe Arbeit visuell.

### `/marketplace`

Öffnet den Erweiterungsdialog auf dem Tab Marketplace, um Plugins zu durchsuchen und zu installieren.

### `/skills`

Öffnet den Erweiterungsdialog auf dem Tab Skills, um installierte Skills anzusehen.

---

## Mediengenerierung

### `/imagine <description>`

Erzeugt ein Bild aus einer Textbeschreibung.

```
/imagine a golden sunset over a calm ocean with silhouetted palm trees
```

### `/imagine-video <description>`

Erzeugt ein Video aus einer Text- (oder Bild-)Beschreibung. Es plant Einstellungen, erzeugt Quellbilder und animiert sie mit `image_to_video`.

```
/imagine-video a cat playing piano in a jazz club
```

---

## Zeitplanung

### `/loop [interval] <prompt>`

Führt einen Prompt in einem wiederkehrenden Intervall aus. Geben Sie das Intervall als `30m`, `1 hour` oder `every 2 days` an; lassen Sie es weg, fragt Crok nach.

```
/loop 30m check deploy status
/loop check deploy status every hour
```

Intervalle sind `Ns` (Sekunden, Minimum 60), `Nm` (Minuten), `Nh` (Stunden) oder `Nd` (Tage); alles unter 60 Sekunden wird auf das Minimum angehoben. Wiederkehrende Aufgaben laufen nach 7 Tagen ab, und Sie können eine mit `scheduler_delete` abbrechen, mit der Job-ID, die beim Anlegen der Schleife gemeldet wird.

---

## Workflows und Ziele

### `/goal`

Setzt, verwaltet oder prüft ein autonomes Ziel. Crok arbeitet über mehrere Runden und markiert das Ziel erst als erreicht, nachdem eine unabhängige Prüfung der Belege die Behauptung bestätigt hat; kann diese Prüfung das Ergebnis nicht reproduzieren oder hat sie keine verwertbaren Belege, bleibt das Ziel aktiv oder pausiert mit konkreten Lücken.

```
/goal Migrate the auth module to the new API
/goal status
/goal pause
/goal resume
/goal clear
```

Die Argumente sind `<objective> [--budget <tokens>]` oder eines von `status`, `pause`, `resume`, `clear`. Das `--budget` ist hier ein **Token**-Budget für den Ziel-Lauf, getrennt von den Agent-Anzahl-Budgets, die Workflows verwenden. `/goal` erscheint, wenn der Zielmodus für die Sitzung aktiviert ist. Welcher Treiber es ausführt, hängt von Hintergrund-Workflows ab: Sind sie an, bewertet der Host jede Modellrunde und führt eine kontradiktorische Verifikation der Abschlusskandidaten durch; sind sie aus, meldet der ältere, dem Modell zugewandte Pfad `update_goal` den Fortschritt und löst die Verifikation aus.

### `/deep-research <query>`

Startet einen Recherche-Workflow im Hintergrund. Er plant eine begrenzte Menge von Fragen, sammelt strukturierte Aussagen mit Quellenbelegen, prüft jede Aussage auf einem unabhängigen Verifier-Shard gegen und gibt nur die Aussagen aus, die bestehen, mit ihren verifizierten Quellenverweisen. Fehlgeschlagene Shards, verworfene Aussagen und Unsicherheiten der Recherchierenden werden als Abdeckungseinschränkungen gemeldet, und der Bericht wird als **Partial** markiert, solange welche bestehen.

```
/deep-research Compare the migration risks of PostgreSQL 17 and MySQL 9
```

Der Befehl kehrt sofort zurück — verfolgen Sie den Fortschritt in `/workflow runs`, und der Abschlussbericht erscheint von selbst in der Konversation.

Workflows verwenden eine absolute, kumulative Obergrenze `agent_budget` für logische Aufrufe von Kind-Agents: Jeder `agent()`-Aufruf und jedes Element eines `parallel()`-Panels verbraucht einen Platz, Wiederholungen zur Schema-Korrektur dagegen nicht. Der Standard ist 128, ausdrückliche Werte reichen von 1 bis 1.024, und ein Panel, das das verbleibende Budget überschreiten würde, wird abgelehnt, bevor eines seiner Kinder startet. Vom Modell gestartete Workflows setzen `agent_budget` am Tool `workflow`; benannte Slash-Starts akzeptieren `--agent-budget N` oder ein Feld `agent_budget` in ihren JSON-Argumenten. Benannte Starts können außerdem den Reasoning-Effort der Kinder mit `--effort LEVEL` oder JSON `effort` festlegen, ohne das `/effort` der aktuellen Sitzung zu ändern; die eigene Option `effort` eines Kind-Skripts hat Vorrang. Davon getrennt begrenzt eine vom Host konfigurierte Obergrenze (standardmäßig 32), wie viele Kinder pro Lauf gleichzeitig laufen; größere Panels werden in die Warteschlange gestellt und wirken weiterhin als Barriere. `budget()` meldet die Obergrenze als `total`, zugelassene Aufrufe als `spent`, `reserved` (immer null) und `remaining`.

### `/workflow`

Startet einen gespeicherten Workflow oder verwaltet einen laufenden über seinen sitzungsweit eindeutigen Anzeigenamen. Starten Sie denselben Workflow zweimal, werden die Anzeigenamen nummeriert (`review-changes`, `review-changes-2`); interne Lauf-IDs brauchen Sie nie. Ein bloßes `/workflow` gibt eine Textübersicht der Läufe dieser Sitzung aus.

Geben Sie `/workflow` und ein Leerzeichen ein, um gespeicherte Workflow-Namen (eingebaute, Projekt- und Benutzer-Workflows) sowie die Verwaltungsverben `runs`, `pause`, `resume`, `stop` und `save` automatisch zu vervollständigen. Ein gewählter Name wird eingefügt und bietet Start-Flags an, bevor Sie Argumente hinzufügen; gestartet wird erst, wenn Sie `Enter` drücken. `pause` / `resume` / `stop` / `save` listen dann die Lauf-Handles dieser Sitzung auf — ein bloßes `/workflow stop` wählt keinen Lauf aus.

```
/workflow review-changes --agent-budget 256 --effort high {"target":"origin/main...HEAD"}
/workflow review-changes {"target":"origin/main...HEAD","agent_budget":256,"effort":"high"}
/workflow runs
/workflow pause review-changes
/workflow resume review-changes
/workflow stop review-changes-2
/workflow save review-changes
```

`/workflow runs` öffnet in der Vollbild-TUI das Live-Dashboard **Workflow-Läufe** — aktive und aufbewahrte Läufe, kein Katalog gespeicherter Definitionen. Jede Zeile zeigt den Anzeigenamen des Laufs, die Phase, die Agent-Besetzung, den Fortschritt und das Ergebnis. In der Detailansicht eines Laufs pausiert `p`, `r` setzt eine gewöhnliche Pause fort, und `x` stoppt. Läufe mit erreichtem Budget lassen sich nicht ohne Weiteres fortsetzen: `r` gibt die Ablehnung der Shell zurück (erhöhen Sie die Obergrenze mit einer Modell-/Tool-Fortsetzung, die ein höheres `agent_budget` übergibt), während `x` weiterhin stoppt. `s` speichert das Skript des Laufs, ist aber für bekannte Builtins und nummerierte doppelte Handles ausgeblendet — wählen Sie dafür ein neues eindeutiges `meta.name` und speichern Sie das bearbeitete Skript ausdrücklich. Im Minimal-Modus und in Nicht-TUI-Clients gibt `/workflow runs` dieselbe Textübersicht aus wie ein bloßes `/workflow`.

Projekt-Workflows liegen in `.grok/workflows/*.rhai`; Benutzer-Workflows liegen in `~/.crok/workflows/*.rhai`. Ein Pausieren/Fortsetzen im selben Prozess setzt das ursprüngliche unveränderliche Skript, die Argumente und die Obergrenze `agent_budget` anhand festgeschriebener Host-Call-Ergebnisse fort — um zu iterieren, bearbeiten Sie die zurückgegebene Skriptkopie und starten sie als neuen Lauf.

Ein Lauf mit erreichtem Budget ist anders: Er wird nur über eine Modell-/Tool-Fortsetzungsanfrage fortgesetzt, die ein `agent_budget` oberhalb der zugelassenen Agent-Anzahl liefert. Ein bloßes `/workflow resume <name>` kann die Obergrenze nicht anheben und lehnt daher Läufe mit erreichtem Budget ab. Durch einen Prozessneustart unterbrochene Läufe werden gar nicht fortgesetzt, weil externe Effekte keine stabile prozessübergreifende Identität haben. Und das Fortsetzen ist nicht genau einmal: Ein externer Effekt, dessen Ergebnis vor einer Pause im selben Prozess nicht festgeschrieben wurde, kann erneut ausgeführt werden.

### `/workflows`

Öffnet den Erweiterungsdialog auf dem Tab **Workflows** — ein reiner Katalog der gespeicherten Workflows, die Crok gefunden hat (eingebaute, Projekt-Workflows aus `.grok/workflows/` und Benutzer-Workflows aus `~/.crok/workflows/`), mit Quelle, Beschreibung und Pfad jedes Eintrags. Derselbe Katalog wird dem Modell unter der Skill-Liste in der Sitzungspräambel aufgeführt. Starten Sie einen mit `/workflow <name>` (oder seinem eigenen Slash-Befehl) und beobachten Sie ihn in `/workflow runs`.

---

## Sonstiges

### `/theme`

Wechselt das Farbschema. Alias: `/t`.

### `/feedback [message]`

Meldet ein Problem oder sendet Feedback. Ein bloßes `/feedback` öffnet das Feedback-Formular in jedem Modus, auch mit `--minimal`. Sein Tab **Schreiben** ist ein Meldungsfeld: `Enter` sendet, `Esc` schließt. Sein Tab **Entwürfe** (`Ctrl+Tab` wechselt) enthält für später gespeicherte Meldungen — fehlgeschlagene Sendungen und Feedback, das der Agent für Sie entworfen hat —, und `Enter` lädt eine in Schreiben, damit Sie sie prüfen, einen Typ wählen und senden können. `/feedback <message>` sendet die Nachricht sofort, in jedem Modus; schlägt das Senden fehl, wird die Nachricht in den Entwürfen gespeichert.

```
/feedback
/feedback Something isn't working correctly
```

### `/good`, `/not-so-well`, `/dont-show-again`

Beantworten die einzeilige Feedback-Frage, die unter einer beendeten Runde erscheint:

```
How was this response?  [ /good ]  [ /not-so-well ]  [ /dont-show-again ]
```

`/good` hält für diese Runde einen Daumen hoch fest, `/not-so-well` (Aliase `/bad`, `/not_so_well`) einen Daumen
runter, und `/dont-show-again` beendet die Frage und schreibt `[features] feedback_prompt = false` in
`config.toml`. Setzen Sie es zurück auf `true`, um die Frage wieder einzublenden. Die Frage entfällt im Minimal-Modus,
auf sehr kurzen Terminals und wenn die Runde abgebrochen wurde oder fehlgeschlagen ist.

Das Urteil geht an Grafana Agent Observability und an das Gauge `crok_feedback_rating` hinter der
Feedback-Auswertung.

### `/btw`

Sendet dem Agent einen Einwurf, ohne die aktuelle Aufgabe zu unterbrechen. Im Vollbildmodus öffnet sich die Antwort in einem angedockten Panel über dem Prompt (`Up`/`Down`/`PageUp`/`PageDown` scrollen, wenn es fokussiert ist, `Esc` schließt es und speichert es als eingeklappten Block im Scrollback); im Minimal-Modus (`--minimal`) schließt `Esc` es, eine fertige Antwort wird im nativen Scrollback gespeichert, und eine verspätete Antwort auf ein bereits geschlossenes Panel wird verworfen. Die Nebenfrage und ihre Antwort sind kein Teil der Hauptrunde.

`/btw` kann auch Fragen zu Crok Build selbst beantworten — Slash-Befehle, Tastenkürzel, Anbieter, Konfiguration, Fernsteuerung, Geräteverwendung und Anleitungen —, und zwar anhand der eingebauten Hilfereferenz und der extrahierten Guides von Crok, ohne Tool-Aufrufe.

`/btw` kann auch mitten in einer Nachricht stehen: Die ganze Nachricht (ohne das Token) wird zur Nebenfrage, und nichts geht an die Hauptrunde. Nur `/btw` funktioniert so; andere Befehle müssen am Anfang der Nachricht stehen. Für eine mehrzeilige Nebenfrage verwenden Sie `Alt+Enter` (über SSH) oder `Shift+Enter`, ein abschließendes `\` oder `/ml`. Verlassen Sie sich nicht auf `Cmd+Enter`: Apple Terminal fügt lokal über CoreGraphics einen Zeilenumbruch ein; ein zugestelltes `SUPER+Enter` (Kitty) fügt ebenfalls einen Zeilenumbruch ein, statt zu senden; über SSH kommt Cmd nie an, und die Tastenkombination sendet.

```
/btw also check the error handling
/btw what shortcut switches focus between scrollback and prompt?
fix the retry loop first. /btw what does WBC stand for?
```

### `/help`

Öffnet die durchsuchbare Befehlspalette (derselbe Browser wie `Ctrl+P` oder `?` aus dem Scrollback). Filtern Sie nach Befehlsname, Alias, Label oder Beschreibung, um Slash-Befehle auszuführen, das vollständige Cheatsheet **Tastaturkürzel** (`Ctrl+.` / `Ctrl+X`) zu öffnen, die **Anleitungen** (`/docs`) zu durchsuchen oder das **Tutorial** (`/tutorial`) zu starten.

### `/mcps`

Öffnet den Verwaltungsdialog für MCP-Server.

### `/doctor`

Prüft die aktuelle Sitzung auf Probleme mit Terminal, Zwischenablage, Farben, Eingabe, Benachrichtigungen und Sandbox. Doctor zeigt, was er gefunden hat und wie sich jedes Problem beheben lässt. Mit `/doctor fix` listen Sie verfügbare automatische Korrekturen auf; andere Befunde enthalten manuelle Schritte. `/terminal-setup`, `/terminal-check` und `/terminal-info` bleiben Aliase.

### `/release-notes`

Zeigt die Release Notes der aktuellen Version. Alias: `/changelog`.

### `/announcements hide | show`

Blendet das Ankündigungsbanner der Sitzung aus oder ein. Wird im Menü nur angezeigt, wenn Sitzungsankündigungen aktiv sind.

### `/docs`

Durchsucht die eingebauten Anleitungen, öffnet die Online-Docs von Build oder springt direkt per Titel zu einer Anleitung. Aliase: `/howto`, `/guides`.

```
/docs
/docs web
/docs Getting Started
```

- Ein bloßes `/docs` (oder `/docs how-to`) öffnet die Auswahl der Anleitungen.
- `/docs web` öffnet die Online-Docs unter https://crok.chenli.dev/docs in Ihrem Browser, in der Sprache der Oberfläche: diese Anleitungen, übersetzt in English, 简体中文, 日本語, Español, Français und Deutsch, mit Screenshots.
- `/docs <title>` öffnet eine bestimmte Anleitung per Titelabgleich ohne Beachtung der Groß- und Kleinschreibung.

### `/tutorial`

Öffnet das Einführungs-Tutorial: eine kurze Liste von Themen (Ihr erster Prompt, Kontext anhängen, Navigation, Slash-Befehle, Worktrees, Planungsmodus, Anpassung, Wechsel von einem anderen Agent-Tool) — jedes in etwa 30 Sekunden gelesen, wobei `→` direkt zum nächsten Thema führt. Nichts erscheint von selbst — dieser Befehl (oder die Befehlspalette) ist der Weg hinein.

```
/tutorial
```

Aliase: `/tour`, `/onboarding`

### `/import-claude`

Öffnet den Claude-Import-Dialog, um Einstellungen aus `~/.claude` zu übernehmen: Berechtigungen, Umgebungsvariablen, MCP-Server, Hooks und Pfade.

---

## Agents und Personas

### `/config-agents`

Öffnet den Agents-Dialog, um Agent-Definitionen anzusehen und zu verwalten, den Standard festzulegen und den aktiven zu wechseln. Alias: `/agents`.

Nicht zu verwechseln mit dem Live-[Agenten-Dashboard](23-dashboard.md) für mehrere Sitzungen (`/dashboard` / `Ctrl+\`).

### `/personas`

Erstellt, bearbeitet und löscht Personas. Ein Subagent kann eine Persona anwenden, um sein Verhalten zu prägen.

---

## Nutzung

### `/usage`

Zeigt die Sitzungsnutzung. Alias: `/cost`.

```
/usage
```

In einer Sitzung öffnet das den Nutzungsdialog mit den Kontext- und Token-Summen dieser Sitzung. Die Summen umfassen die Sitzung seit ihrem Beginn: Runden von vor einem `/resume` oder von einem anderen Client wie Crok Desktop sind eingeschlossen.

Die Kostenzeile ist das, was der Anbieter gemeldet hat, sofern er etwas meldet (xAI, OpenRouter). Jeder andere Anbieter, Abonnement-Pläne eingeschlossen, wird zum Standard-Pay-as-you-go-API-Preis des Modells berechnet, und die Zeile lautet `(estimated at standard API prices)`. Bei einem Modell ohne bekannten API-Preis bleiben die Kosten `not available`.

Die Statusleiste zeigt dieselben Summen, während sie sich ändern, neben der Kontextanzeige: `↑1.2M ↓45K │ 83% cached │ 61 tok/s`. `↑` ist jedes in dieser Sitzung gesendete Prompt-Token und `↓` jedes erzeugte Token; `cached` ist der Anteil des Prompts, der aus dem Cache des Anbieters bedient wurde; `tok/s` ist die Ausgabegeschwindigkeit der letzten Antwort. Während eine Antwort streamt, werden die Ausgabezahl und eine mit `~` gekennzeichnete Geschwindigkeit aus dem empfangenen Text geschätzt, und die Zahlen des Anbieters ersetzen sie, wenn die Antwort endet. Ein schmales Terminal lässt zuerst die Geschwindigkeit weg, dann die Cache-Rate. Der Minimal-Modus zeigt dieselben Zahlen in der Zeile unter dem Prompt, nach der Kontextnutzung.

Für gespeicherte Token- und Kostensummen pro Runde einer beliebigen lokalen Sitzung verwenden Sie `crok usage <session-id> [turn]` in der Shell. Siehe [Sitzungsverwaltung](17-sessions.md#the-crok-usage-subcommand).

xAI-Kontobefehle (`/login`, `/logout`, `/privacy` und die Abrechnung über `/usage manage`) sind nicht verfügbar; melden Sie sich in der Shell mit `crok login <provider>` (`openai-codex`, `openrouter`, `anthropic`, `deepseek`, `meta`, `glm` oder `glm-cn`) bei einem Anbieter an. Siehe [Authentifizierung](02-authentication.md).

---

## Konfiguration und Oberfläche

### `/settings`

Öffnet den Einstellungsdialog, um die Konfiguration interaktiv anzusehen und zu ändern. Aliase: `/config`, `/preferences`, `/prefs`.

### `/timestamps`

Schaltet Nachrichten-Zeitstempel ein oder aus.

### `/timeline`

Schaltet die Rundenzeitleiste am Rand des Scrollbacks um. Nur im Vollbild.

### `/expand`

Klappt ausführliche Tool-/Thinking-Blöcke im Minimal-Modus auf oder zu (nur im Minimal-Modus; im Vollbildmodus fokussieren Sie den Scrollback mit `Tab` und drücken `→`/`←`).

### `/voice`

Schaltet die Sprachdiktat-Eingabe in den Prompt um (`Ctrl+Space` oder `F8`; `Esc` oder `Enter` beendet, und `Enter` sendet zudem). Das Aufnahmeverhalten (`toggle` oder `hold` auf Terminals mit Kitty-Protokoll) folgt `[ui] voice_capture_mode`. Wird angezeigt, wenn der Sprachmodus aktiviert ist.

### `/toggle-mouse-reporting`

Schaltet die Maus-Erfassung des Terminals ein oder aus, damit Sie das native Kopieren und Einfügen per Klicken und Ziehen im Terminal nutzen können, ohne die Sitzung zu verlassen. Erfordert `[ui] mouse_reporting_toggle = true` in `~/.crok/config.toml`.

---

## Skills als Slash-Befehle

Jeder aktivierte Skill mit `user-invocable: true` im Frontmatter seiner SKILL.md erscheint als Slash-Befehl. (Schalten Sie einen Skill über `/skills` ab, wird er nicht mehr angeboten.) Ein Skill unter `~/.crok/skills/commit/SKILL.md` läuft also so:

```
/commit fix typo in README
```

Skills aus Plugins funktionieren genauso. Teilen sich zwei Skills über Geltungsbereiche hinweg einen Namen, qualifizieren Sie ihn:

```
/local:commit      # Project-scoped skill
/user:commit       # User-scoped skill
```

Eingebaute Befehle gewinnen immer den bloßen Namen. Nennen Sie einen Skill „compact“, führt `/compact` weiterhin den Builtin aus — der Skill bleibt als `/local:compact` (oder `/acme:compact` bei einem Plugin) verfügbar. Beide erscheinen im Slash-Menü: Der Builtin ist mit `built-in` gekennzeichnet, der Skill mit `skill · local` / `skill · acme`.

---

## Autovervollständigung

Das Menü unterstützt die unscharfe Suche: Beginnen Sie nach `/` zu tippen, um zu filtern. Jeder Eintrag zeigt den Befehlsnamen, seine Beschreibung, einen Argument-Hinweis, wenn er Argumente nimmt, und seine Quelle (Builtin, Skill-Geltungsbereich oder Plugin-Name). Drücken Sie `Tab` oder `Enter`, um den hervorgehobenen Befehl zu übernehmen.
