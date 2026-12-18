# Tastenkürzel

Referenz der Tastenbelegungen in der Crok Build TUI. Die Belegungen sind fest eingebaut und lassen sich derzeit nicht umbelegen.

---

## Eingabemodi

Crok hat zwei Eingabemodi, die steuern, wie Sie im Scrollback navigieren:

- **Einfacher Modus** (Standard): Pfeiltasten zur Navigation, `Shift+Arrow` zur Navigation zwischen Turns, `Space` zum Fokussieren des Prompts, und jede Buchstabentaste fokussiert den Prompt automatisch.
- **Vim-Modus** (optional): `j`/`k` zur Navigation, `H`/`L` zur Navigation zwischen ausgewählten Turns, `J`/`K` für Sprünge zum Turn am oberen Rand des Viewports (wie die Pfeile der Timeline), `h`/`l` zum Falten, `e`/`E` zum Auf-/Zuklappen und `i`/`Tab`/`Space` zum Fokussieren des Prompts.

Der einfache Modus ist standardmäßig aktiv. Um in den Vim-Modus zu wechseln, setzen Sie `vim_mode = true` unter `[ui]` in `~/.crok/config.toml` oder schalten Sie ihn zur Laufzeit mit `/vim-mode` um. Details finden Sie unter [Konfiguration](05-configuration.md).

Die folgenden Tabellen dokumentieren die Belegungen für beide Modi. Die Spalte „Taste“ zeigt die Belegung im Vim-Modus, die Spalte „Alternative Taste“ die Entsprechung im einfachen Modus (Pfeiltasten usw.).

> **Vim-Modus erforderlich**: Einzelbuchstaben- und `Shift+Buchstabe`-Belegungen im
> Kontext **Scrollback** (`j/k`, `h/l`, `g/G`, `L/H`, `y/Y`, `o/O`, `r`,
> `x`, `e/E` und die `i`-Alternative für den Einfügemodus) erfordern `[ui].vim_mode = true`
> in `~/.crok/config.toml` (oder `/vim-mode` zum Umschalten). Pfeiltasten, `Tab`,
> `Esc`, `Space`, `PageUp/Down` und jedes `Ctrl+Buchstabe`-Kürzel funktionieren
> in beiden Modi.

---

## Navigation (Scrollback fokussiert)

Bewegen Sie sich durch die Gesprächseinträge im Scrollback-Bereich.

| Taste | Alternative Taste | Aktion |
|-----|---------|--------|
| `j` | `Down` | Nächsten Eintrag auswählen |
| `k` | `Up` | Vorherigen Eintrag auswählen |
| `⇧L` | `Shift+Right` | Zum nächsten Turn (Benutzer-Prompt) springen |
| `⇧H` | `Shift+Left` | Zum vorherigen Turn (Benutzer-Prompt) springen |
| `⇧J` | | Zum nächsten Turn am oberen Rand des Viewports springen |
| `⇧K` | | Zum vorherigen Turn am oberen Rand des Viewports springen |
| `g` | | Zum Anfang des Scrollbacks gehen |
| `⇧G` | | Zum Ende des Scrollbacks gehen |
| `Ctrl+K` | | Eine Zeile nach oben scrollen (ohne die Auswahl zu ändern) |
| `Ctrl+J` | | Eine Zeile nach unten scrollen (ohne die Auswahl zu ändern) |
| `PageUp` | | Eine Seite nach oben scrollen (die Auswahl wandert an den oberen Rand des Viewports) |
| `PageDown` | | Eine Seite nach unten scrollen (die Auswahl wandert an den unteren Rand des Viewports) |
| `Ctrl+U` | | Eine halbe Seite nach oben scrollen |
| `Ctrl+D` (`Shift+D` in VSCode) | | Eine halbe Seite nach unten scrollen |

`PageUp` und `PageDown` scrollen die Unterhaltung auch dann, wenn der normale Prompt
fokussiert ist, ohne den Fokus zu verschieben oder den Entwurf zu ändern. Ein aktiver Prompt-Verlauf,
eine `@`-Dateisuche, das Slash-Menü oder ein Vervollständigungs-Dropdown behält die Tasten
für die eigene Navigation.

---

## Ansicht (Scrollback fokussiert)

Steuern Sie, wie Einträge im Scrollback angezeigt werden.

| Taste | Alternative Taste | Aktion |
|-----|---------|--------|
| `h` | `Left` | Ausgewählten Eintrag zuklappen |
| `l` | `Right` | Ausgewählten Eintrag aufklappen |
| `e` | | Faltung des ausgewählten Eintrags umschalten |
| `⇧E` | | Alle Einträge aufklappen / alle zuklappen |
| `Ctrl+E` | | Alle Denkblöcke auf-/zuklappen |
| `r` | | Rohes Markdown für den ausgewählten Eintrag umschalten |

Wenn Sie `respect_manual_folds = true` unter `[scrollback.scroll]` in
`pager.toml` setzen (optional, standardmäßig aus -- siehe
[Konfiguration](05-configuration.md)), bleibt ein von Hand gefalteter Block fixiert:
Streaming-Updates und Abschlussereignisse (zum Beispiel das Ende eines Denkblocks)
lassen ihn in Ruhe, statt ihn zurückzusetzen, und das Aufklappen eines Blocks, während
das automatische Scrollen dem Ende folgt, beendet das Folgen, damit Sie lesen können; setzen Sie es fort
mit `⇧G`, `j` beim letzten Eintrag, Scrollen über das Ende hinaus oder dem Senden eines neuen
Prompts. `⇧E` hebt alle Fixierungen auf, und `Ctrl+E` hebt die Fixierungen bei Denkblöcken auf.

### Blockinhalt

| Taste | Aktion |
|-----|--------|
| `y` | Blockinhalt in die Zwischenablage kopieren |
| `⇧Y` | Block-Metadaten (z. B. den Shell-Befehl) in die Zwischenablage kopieren |
| `Enter` | Blockinhalt im Vollbild-Viewer öffnen |
| `Ctrl+F` | Blockinhalt im Vollbild-Viewer öffnen (alternative Belegung) |

---

## Fokus

Wechseln Sie zwischen der Prompt-Eingabe und dem Scrollback-Bereich.

| Taste | Alternative Taste | Kontext | Aktion |
|-----|---------|---------|--------|
| `Tab` | `Space` (und `i` im Vim-Modus) | Scrollback fokussiert | Prompt-Eingabe fokussieren |
| `Tab` | | Prompt fokussiert | Scrollback fokussieren (im einfachen wie im Vim-Scrollback-Modus) |
| `Tab` | `Shift+Tab` (rückwärts) | Eine blockierende Karte ist fokussiert (Frage, Berechtigungsabfrage, Turn-Abbruch-Panel) | Die Zeilen dieser Karte durchlaufen, an den Enden umbrechend. Der Fokus bleibt in der Karte |
| `Tab` | `Space` (und `i` im Vim-Modus) | Scrollback fokussiert, eine Karte geparkt | Die Tastatur an die Karte zurückgeben (der Fokushinweis der Leiste nennt sie) |
| `Enter` | | Prompt fokussiert | Den aktuellen Prompt senden |

**Esc ist keine Fokustaste.** Es folgt den unten beschriebenen Semantiken zum Leeren / Zurückspulen und bricht nie einen laufenden Turn ab (das tut `Ctrl+C`). Nichts an Esc hängt von `[ui].vim_mode` (Scrollback-Navigation) oder `[ui].simple_mode` (Prompt-Editor) ab. Overlays, Modals, Slash-/Datei-Dropdowns, Sprache, Suche und Auswahl greifen Esc weiterhin zuerst ab.

## Blockierende Karten

Vier Oberflächen blockieren den Agent, bis Sie antworten, und übernehmen die Tastatur,
solange sie offen sind: die **Fragekarte** (`ask_user_question`), die **MCP-
Elicitation-Karte** (`x.ai/mcp/elicit`), die **Berechtigungsabfrage** und das
**Turn-Abbruch-Panel**. Sind mehrere offen, hat zuerst die Berechtigungsabfrage
die Tastatur, dann das Turn-Abbruch-Panel, dann die Frage, dann die Elicitation --
und die Kürzelleiste zeigt immer die Tasten dessen, was sie gerade erhält.

Sie folgen alle demselben Vertrag:

- `Tab` / `Shift+Tab` durchlaufen die Zeilen dieser Karte und brechen an beiden Enden um. Sie
  verschieben den Fokus nie aus der Karte heraus, sodass der Cursor immer an einer sichtbaren Stelle ist.
- `Esc` geht Stufe für Stufe zurück: Zuerst löscht es, was die Karte
  gerade offen hat, und erst wenn nichts mehr zu löschen ist, verlässt es die Karte.
  Wohin es führt, ist das Einzige, was sich je Karte unterscheidet -- die Fragekarte
  und die Berechtigungsabfrage parken die Tastatur im Scrollback, damit Sie
  nach oben scrollen und den Kontext dahinter lesen können (die Karte bleibt auf dem Bildschirm), während
  „Weiterlaufen lassen“ im Turn-Abbruch-Panel das Panel schließt und den
  Turn (samt Subagents) weiterlaufen lässt. Enter oder `1`–`4` wählen weiterhin
  eine Abbruch-und-Subagent-Option.
- Bei geparkter Tastatur zeigt die Kürzelleiste die eigenen Tasten des Scrollbacks,
  und ihr Fokushinweis nennt die Karte statt des Prompts: `Tab/Space:
  question`. Dieser Hinweis ist angeheftet, sodass eine schmale Leiste nie den einzigen
  Weg zurück wegkürzen kann.
- Innerhalb des Sitzungs-Overlays des Dashboards gibt es eine weitere Stufe: Ist die
  Tastatur geparkt, kehrt das nächste `Esc` zum Dashboard zurück und lässt die Karte
  offen. (`Ctrl+\` verlässt weiterhin aus jedem Zustand.)

### MCP-Elicitation-Karte (`x.ai/mcp/elicit`)

Wird angezeigt, wenn ein MCP-Server eine Benutzereingabe anfordert (Formularfelder oder URL-Zustimmung).
Der Titel enthält immer den Namen des MCP-Servers.

| Taste | Aktion |
|-----|--------|
| `↑` / `↓`, `j` / `k`, `Tab` | Zwischen Feldern / Aktionen wechseln |
| `Space` / `Enter` auf einem Feld | Text bearbeiten oder Boolean / Enum umschalten |
| `←` / `→` bei Aktionen | Annehmen oder Ablehnen |
| `Enter` bei Annehmen | Absenden (das Formular wird zuerst validiert; eine URL öffnet den Browser) |
| `d` / Ablehnen | Die Anfrage ablehnen |
| `Esc` | Einen Schritt zurück: zuerst die Textbearbeitung verlassen, dann den Fokus im Scrollback parken (`Tab` kehrt zurück). Nur beim Warten auf eine akzeptierte URL schließt es die Karte |
| `Ctrl+C` | Die Anfrage abbrechen |
| `o` | URL erneut öffnen, während auf den Abschluss gewartet wird |

### Fragekarte (`ask_user_question`)

| Taste | Aktion |
|-----|--------|
| `↑` / `↓`, `j` / `k` | Zwischen Antworten wechseln (an den Enden begrenzt) |
| `Tab` / `Shift+Tab` | Die Antworten dieser Frage in einer Schleife durchlaufen -- von der letzten Antwort zurück zur ersten. Es führt Sie nie in eine andere Frage |
| `←` / `→`, `h` / `l`, `[` / `]` | Vorherige / nächste Frage |
| `1`–`9`, `a`–`f` | Diese Antwort direkt wählen |
| `z` | Zur Freitextzeile springen und mit der Eingabe beginnen |
| `Space` | Die fokussierte Antwort umschalten (Mehrfachauswahl) oder in der Freitextzeile mit der Eingabe beginnen |
| `Enter` | Auswählen und weiter, bei der letzten Frage absenden oder die Freitextzeile bearbeiten |
| `Esc` | Die Antwort dieser Frage abwählen; ist nichts ausgewählt, den Fokus im Scrollback parken (`Tab` kehrt zurück). Bei der *ersten* Frage im Sitzungs-Overlay des Dashboards kehrt es stattdessen zum Dashboard zurück -- von einer späteren Frage ist `←` weiterhin der Weg zurück, daher kommt zuerst das Parken und das nächste `Esc` verlässt. Die Kürzelleiste nennt jeweils die aktive Stufe |
| `y` | Die fokussierte Antwort kopieren |
| `Shift+X` | Die Frage verwerfen (der Agent macht ohne Antwort weiter) |
| `Ctrl+F` | Die Karte im Vollbild anzeigen |

Das `/feedback`-Formular ist die einzige Ausnahme von dieser Tabelle: Sein Berichtsfeld hat
keine Antworten zum Durchlaufen, daher hat es eigene Tasten (unten).

Während Sie eine Freitextantwort eingeben, sendet `Enter` ab und `Esc` kehrt zu den
Antwortzeilen zurück; jede andere Taste geht an das Textfeld.

### `/feedback`-Formular

| Taste | Aktion |
|-----|--------|
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Zwischen den Tabs Schreiben und Entwürfe wechseln |
| `Esc` | Das Formular schließen (eine fokussierte Labelzeile oder eine offene Bestätigung wird zuerst verworfen) |

Tab Schreiben:

| Taste | Aktion |
|-----|--------|
| `Enter` | Den Bericht senden |
| `Tab` | Die Labelzeilen für Typ/Aufgabe/Fehler fokussieren (sichtbar, wenn ein Entwurf sie liefert); erneutes `Tab` kehrt zum Berichtsfeld zurück |
| `←` / `→` | Einen Wert in der fokussierten Labelzeile wählen |

Tab Entwürfe:

| Taste | Aktion |
|-----|--------|
| `↑` / `↓`, `j` / `k` | Einen gespeicherten Entwurf auswählen |
| `Enter` | Den ausgewählten Entwurf in Schreiben laden |
| `d` | Den ausgewählten Entwurf löschen (mit `y` bestätigen) |
| `/` | Die Entwürfe durchsuchen |

Wenn ein Trace-Upload angeboten werden kann, zeigt `Enter` beim Bericht zuerst eine Upload-
Frage (`↑`/`↓` wählen, `Enter` sendet mit Ihrer Auswahl, `Esc` überspringt den
Upload und sendet den Bericht trotzdem).

### Berechtigungsabfrage

| Taste | Aktion |
|-----|--------|
| `↑` / `↓`, `j` / `k` | Zwischen Optionen wechseln (an den Enden begrenzt) |
| `Tab` / `Shift+Tab` | Die Optionen in einer Schleife durchlaufen |
| `1`–`9` | Diese Option direkt wählen |
| `Enter` | Die fokussierte Option wählen |
| `←` / `→` | Den Geltungsbereich erweitern / verengen, den eine „Immer“-Antwort sich merken würde |
| `e` | Das Always-allow-Muster von Hand bearbeiten (Bash-Abfragen) |
| `Ctrl+F` | Die vollständigen Argumente auf-/zuklappen |
| `Ctrl+O` | Den Always-approve-Modus einschalten |
| `Esc` | Den Fokus im Scrollback parken (`Tab` kehrt zurück). Es beantwortet oder verwirft die Anfrage nie |
| `Ctrl+C` | Die Anfrage abbrechen |

Wenn Sie in der Zeile „Nein“ tippen, beginnt stattdessen eine Nachricht an den Agent; `Enter`
sendet sie und `Esc` kehrt zu den Optionen zurück.

### Turn-Abbruch-Panel

| Taste | Aktion |
|-----|--------|
| `↑` / `↓`, `j` / `k`, `Tab` / `Shift+Tab` | Zwischen den Auswahlmöglichkeiten wechseln |
| `1`–`4`, `Enter` | Diese Auswahl bestätigen |
| `Esc` | Alles weiterlaufen lassen. Das löst das Panel auf, es ist also nie eine Sackgasse und muss nie parken |

## Escape

| Zustand | Geste | Wirkung |
|--------|---------|--------|
| Turn läuft (jeder Modus und jeder Bereich) | `Esc` | Bricht **nicht** ab. Zeigt einen Toast „Press Ctrl+c to cancel the turn“; der Entwurf bleibt unberührt. Verwenden Sie `Ctrl+C` (oder die Palette / andere Abbruch-Einstiegspunkte). |
| Turn wird abgebrochen | `Esc` | Verschluckt, ohne Wirkung. `Ctrl+C` steigert sich in diesem Zustand in Richtung Beenden. |
| Leerlauf + nicht leerer Prompt (Text oder Bild-Chips), **Prompt fokussiert** | **2× `Esc` innerhalb von 800 ms** | Den Prompt leeren; der geleerte Entwurf wird zurückgelegt (`Ctrl+S`, `Alt+S` oder ein direkt nach dem Leeren gedrücktes `Ctrl+Z` stellt ihn wieder her, Bilder eingeschlossen). Der erste Druck zeigt „press again to clear“. |
| Leerlauf + leerer Prompt + Gesprächsnachrichten, **Prompt oder Scrollback fokussiert** | **2× `Esc` innerhalb von 800 ms** | Die Zurückspul-Auswahl öffnen (wie `/rewind`). Der erste Druck ist still (kein Toast). |
| Leerlauf + leer + keine Nachrichten, **oder Scrollback fokussiert mit Entwurf / Eingabefeld in einem Sondermodus (`!` `#`) / offenem Overlay mit ausstehender Eingabe / offener Verlaufssuche** | `Esc` | Verschluckt, ohne Wirkung (fokussiert den Scrollback nicht). Das Leeren gilt nur im Prompt-Bereich; Zurückspulen erfordert ein leeres Eingabefeld im Normalmodus, kein ausstehendes Overlay und keine offene Verlaufssuche. Das Lesen des Scrollbacks verändert nie Ihren Entwurf, den Modus Ihres Eingabefelds, eine auf Antwort wartende Frage oder eine laufende Suche. |

**Esc-Schonfrist mitten im Turn:** Etwa eine Sekunde nach einem Esc mitten im Turn bleibt der Zurückspul-Zweig im Leerlauf unterdrückt -- wildes Esc-Hämmern bei einem Turn, der dann endet, kann nicht unbemerkt die Zurückspul-Auswahl öffnen. Nur der Zurückspul-Zweig wird gehalten; jedes andere Esc-Verhalten bleibt unberührt.

**Steal-Esc (läuft vor dem Hinweis mitten im Turn und vor Leeren / Zurückspulen):** Overlays, Modals, Slash-/Datei-/Vervollständigungs-Dropdowns, Verlaufssuche, Scrollback-Suche, Textauswahl, Linkhervorhebung, Sprache und das **Verlassen des Bash-/Remember-Modus**, wenn der Prompt leer ist (Esc verlässt den Modus `!` / `#` und kehrt zum normalen Prompt zurück, auch während ein Turn läuft). Ein bloßes `/feedback` öffnet das Feedback-Formular; Esc schließt es.

**Ctrl+C vs. Esc:** Bei einem nicht leeren Entwurf, während ein Turn läuft, leert Ctrl+C den Entwurf und behält den Turn; ein zweites Ctrl+C bei leerem Prompt bricht ab. Esc bricht nie ab: Mitten im Turn verweist es nur auf Ctrl+C und lässt den Entwurf in Ruhe. Im Leerlauf leert ein Ctrl+C bei nicht leerem Prompt in einem Druck; Esc braucht zwei Drücke innerhalb von 800 ms. Die beiden Arten des Leerens unterscheiden sich darin, was sie zurücklassen: `Esc Esc` legt den Entwurf zurück, sodass `Ctrl+S` (oder ein direkt danach gedrücktes `Ctrl+Z`) ihn zurückbringt, während `Ctrl+C` ihn verwirft (`Ctrl+Z` macht dieses Leeren trotzdem rückgängig, nur Text).

---

## Agent-Ebene

Aktionen, die die Agent-Sitzung betreffen und vom Agent-Bildschirm aus verfügbar sind.

| Taste | Kontext | Aktion |
|-----|---------|--------|
| `Ctrl+P` | Agent-Bildschirm | Die Befehlspalette öffnen |
| `?` (Shift+/) | Agent-Bildschirm | Die Befehlspalette öffnen (alternative Belegung) |
| `Ctrl+M` | Agent-Bildschirm | Die Modellauswahl öffnen / Modell wechseln |
| `Ctrl+M` | Prompt fokussiert | Den mehrzeiligen Eingabemodus umschalten |
| `Ctrl+C` | Agent-Bildschirm | Den aktuellen Turn abbrechen (oder zuerst einen nicht leeren Entwurf leeren; siehe Tabelle Escape) |
| `Ctrl+O` | Agent-Bildschirm | Den Always-approve-Modus (YOLO) umschalten |
| `Ctrl+R` | Agent-Bildschirm | Die Sitzungsauswahl öffnen (eine frühere Sitzung fortsetzen, wie `/resume`) |
| `Ctrl+;` (alternativ: `Ctrl+'`) | Agent-Bildschirm | Das Prompt-Warteschlangen-Panel umschalten (wenn nicht leer). Nur **lokale macOS**-VS-Code-Familie: primär **`Ctrl+4`** (`;` / `'` weiterhin alternativ). SSH und Nicht-Mac behalten **`Ctrl+;`** / **`Ctrl+'`**. |
| `Shift+Tab` | Prompt fokussiert | Modus wechseln (Normal → Plan → Auto-review (wenn aktiviert) → Always-approve) |
| `Ctrl+B` | Agent-Bildschirm | Den laufenden Vordergrundbefehl in den Hintergrund schicken |
| `Ctrl+T` | Agent-Bildschirm | Das Todos-Panel umschalten |
| `Ctrl+G` | Agent-Bildschirm (volle TUI) | Das Aufgaben-Panel umschalten |
| `Ctrl+G` | Normales Eingabefeld (Minimalmodus) | Den aktuellen Entwurf in einem externen Editor bearbeiten, ohne ihn zu senden. Reserviert das Terminal diese Tastenkombination, wählen Sie in der Befehlspalette **Eingabe im externen Editor bearbeiten**. |
| `Ctrl+L` | Agent-Bildschirm | Das Erweiterungs-Modal öffnen (**nur außerhalb der VS-Code-Familie**; in VS Code / Cursor / Windsurf / Zed ist `Ctrl+L` das **Einwerfen** mitten im Turn, und Erweiterungen öffnen sich über `/plugins` / `/hooks`) |
| `↑` | Prompt fokussiert (leerer Prompt, normaler Eingabemodus) | Sind Prompts eingereiht, den Fokus ins Warteschlangen-Panel verschieben, mit hervorgehobener letzter Zeile (`e` bearbeitet sie, `Enter` sendet sie sofort). Andernfalls das Verlaufs-Panel mit Ihrem letzten Prompt öffnen; `↑`/`↓` gehen durch die Einträge (jeder landet in der Eingabe), `↓` beim neuesten schließt das Panel, und Tippen bearbeitet den abgerufenen Prompt an Ort und Stelle. Abgerufene `!`-Shell-Befehle wechseln wieder in den Shell-Modus. `↓` öffnet nie den Verlauf. |
| `Ctrl+S` (alternativ: `Alt+S`) | Prompt fokussiert | Den Entwurf zurücklegen / zurückholen, im Stil von `git stash`. Mit Text oder Bildern im Eingabefeld: zurücklegen und neu beginnen. Bei leerem Eingabefeld: den neuesten Stash wiederherstellen (Bilder und Shell-Modus `!` eingeschlossen). Nach dem Wiederherstellen steht der Cursor am Ende des wiederhergestellten Entwurfs. Ein direkt nach dem Zurücklegen gedrücktes `Ctrl+Z` stellt ihn ebenfalls wieder her (jede andere Taste, die Sie im Prompt tippen, hebt das auf). Ein per Tastenkombination zurückgelegter Entwurf wird außerdem **automatisch wiederhergestellt, nachdem Sie Ihren nächsten Prompt gesendet haben** (ein per doppeltem Esc geleerter Entwurf bleibt zurückgelegt, da diese Geste ein Verwerfen ist). Immer nur ein Entwurf: Ein neuer Stash ersetzt den alten. |
| `!` | Prompt fokussiert | In den Shell-Modus wechseln (`!` bei leerem Prompt eingeben) |
| `Ctrl+.` (alternativ: `Ctrl+X`) | Agent-Bildschirm | Die Hilfe zu den Tastenkürzeln öffnen |
| `F2` (alternativ: `Ctrl+,` / `Cmd+,`) | Agent-Bildschirm | Das Einstellungs-Modal öffnen |

**Hinweis:** Solange eine **Subagent-Vollbildansicht** offen ist, ist das Eingabefeld ausgeblendet. Nur-Root-Tastenkombinationen (`Ctrl+P`, `Ctrl+M`, `Ctrl+R`, `Ctrl+O`, `Ctrl+B`, Einstellungen, Erweiterungen, Shift+Tab) tun nichts. `Ctrl+C` bricht den Turn des **Kindes** ab. `q` / `Esc` schließt die Ansicht. `Ctrl+Q` beendet weiterhin (`Ctrl+D` in der VS-Code-Familie). Siehe [Subagents in der TUI ansehen](16-subagents.md#fullscreen-framed-view-the-child-transcript).

**Hinweis:** `Ctrl+M` ist kontextabhängig. Ist der Prompt fokussiert, schaltet es den mehrzeiligen Eingabemodus um. Andernfalls öffnet es die Modellauswahl.

**Hinweis:** Solange ein Entwurf zurückgelegt ist, steht im oberen Rand des Prompts `Im Stash` (neben dem `/rename`-Titel, falls Sie einen gesetzt haben). Der Minimalmodus zeichnet keinen Rand, daher gibt er bei jedem Zurücklegen oder Wiederherstellen eine Zeile im Scrollback aus. Der Stash liegt nur im Speicher: Er ist beim Beenden weg und wandert nicht in eine fortgesetzte Sitzung. Ein neuer Stash ersetzt den alten; der ersetzte Entwurf wird verworfen.

**Hinweis:** Externes Bearbeiten funktioniert in jedem Render-Modus: Der Minimalmodus belegt `Ctrl+G`, und die volle TUI nutzt `/edit-prompt` oder die Befehlspalette. Crok löst `$VISUAL`, dann `$EDITOR`, dann `vi` auf. Werte dürfen Argumente in Anführungszeichen enthalten. Speichern ersetzt nur den Entwurf (der abschließende Zeilenumbruch, den Editoren beim Speichern anhängen, wird entfernt); eine leere Datei leert ihn. Entwürfe mit eingefügten Chips für Text/Dateien/Bilder müssen im Eingabefeld bearbeitet werden, damit Anhänge nicht eingeebnet werden.

**Hinweis:** `Ctrl+'` ist eine Windows-Alternative zu `Ctrl+;` -- manche Windows-Konsolen verlieren den `Ctrl`-Modifikator bei Satzzeichentasten.

**Hinweis:** `Ctrl+.` braucht das Kitty-Tastaturprotokoll (oder tmux `extended-keys on`, damit dieses Protokoll durchgereicht werden kann). In den integrierten Terminals von VS Code / Cursor / Windsurf / Zed, in VTE, Apple Terminal, Windows Terminal, JetBrains, tmux mit `extended-keys off`, screen und ähnlichen Setups ohne KKP bewirbt Crok stattdessen **`Ctrl+X`** als primäre Taste für die Kürzel-Übersicht. **`Ctrl+X` funktioniert immer** als klassisches Steuerzeichen, auch wenn `Ctrl+.` nicht funktioniert. Führen Sie `/doctor` aus, wenn modifizierte Tasten in tmux nicht richtig funktionieren.

---

## Bilder einfügen und per Drag-and-drop

| Aktion | macOS | Linux | Windows |
|---|---|---|---|
| Bild aus dem Dateimanager in den Prompt ziehen | Finder ✓ | Files / Dolphin ✓ | Explorer ✓ |
| Eine Datei im Dateimanager kopieren, dann einfügen | `Cmd+V` | `Ctrl+V` | `Ctrl+V` |
| Screenshot oder „Bild kopieren“ in der Zwischenablage, dann einfügen | `Cmd+V` | `Ctrl+V` | **`Alt+V`** |

Dateien, die keine Bilder sind, fügen stattdessen ihren absoluten Pfad als Text ein, nicht als Chip.

> **`Alt+V` unter Windows** ist crok-spezifisch. Das standardmäßige `Ctrl+V` von Windows Terminal fügt nur reinen Text ein und verwirft Bilder in der Zwischenablage stillschweigend; `Alt+V` umgeht diesen Abfangmechanismus. Um `Ctrl+V` auch für Bilder zu verwenden, fügen Sie `{ "command": null, "keys": "ctrl+v" }` zu `actions` in Ihrer Windows-Terminal-`settings.json` hinzu.

### Linux PRIMARY und CLIPBOARD

Linux X11 hat zwei unabhängige Textauswahlen:

- `Ctrl+V` liest **CLIPBOARD**, die ausdrückliche Kopier-/Ausschneide-Auswahl. Es fällt nie auf PRIMARY zurück. Um Text mit `xclip` dorthin zu legen, verwenden Sie `printf %s "text" | xclip -selection clipboard`.
- Ein Mittelklick ohne Modifikator liest in Crok **PRIMARY**, die aktuelle Mausauswahl, nur wenn `DISPLAY` nicht leer ist. Reines X11 kann seinen nativen Reader-Fallback nutzen; XWayland erfordert `xclip` oder `xsel` im `PATH`, damit Crok die X11-Auswahl statt Wayland PRIMARY liest. Der Druck wird einmal verarbeitet; das Loslassen fügt nicht erneut ein.
- `Shift+Insert` ist der terminal-native Weg, ausgewählten Text einzufügen. Viele Terminals nutzen außerdem `Shift+Mittelklick`, um das Mouse-Reporting der Anwendung zu umgehen.

Über SSH kann der entfernte Crok-Prozess normalerweise nicht auf die lokale X11-Auswahl des Terminals zugreifen. Verwenden Sie das terminal-native `Shift+Insert` oder `Shift+Mittelklick`, damit das lokale Terminal den ausgewählten Text durch das PTY sendet.

---

## Während eines aktiven Turns (Agent läuft)

Während der Agent generiert:

- **Einfaches `Enter`** (mit Text im Eingabefeld) **reiht** ein Follow-up für später **ein**. Standardmäßig (`[ui].follow_up_behavior = "queue"`) laufen diese Follow-ups, nachdem der aktuelle Turn endet -- und sie **warten** bewusst, solange der Agent blockiert auf Hintergrundaufgaben oder einen Subagent wartet (ein Hinweis erklärt das Warten und wie man eines sofort sendet). Mit `"steer"` zeigt dasselbe Enter die Zeile weiterhin in der Warteschlange, danach fügt die Shell es mitten im Turn an der nächsten sicheren Lücke bei Tool oder Modell ein (siehe [Konfiguration](05-configuration.md)).
- **Erneutes `Enter` bei geleertem Eingabefeld** (doppeltes Enter) sendet das **oberste** eingereihte Follow-up sofort.
- Die Tastenkombination **Jetzt senden** ist **Abbrechen-und-Senden**: Sie stoppt den aktuellen Turn (Hintergrundaufgaben, Subagents und der Rest der Warteschlange laufen weiter) und sendet Ihre Nachricht als nächsten Turn, sodass sie immer am Ende des Transkripts erscheint:
  - **Nicht leeres Eingabefeld** → abbrechen und diesen Text jetzt senden.
  - **Leeres Eingabefeld** + ein eingereihtes Follow-up → das **oberste** eingereihte Follow-up jetzt senden (das Warteschlangen-Panel muss dafür nicht fokussiert werden). Im Warteschlangen-Panel sendet dieselbe Tastenkombination (oder die Schaltfläche **[Jetzt senden]**) die **ausgewählte** Zeile.
  - **Leerlauf** oder **leeres Eingabefeld ohne Eingereihtes** → für diese Taste ohne Wirkung.
- Während der Agent **blockiert wartet** (auf Task-Ausgabe oder einen Subagent), liefert einfaches `Enter` mit Text ebenfalls sofort aus -- die Shell bricht den blockierten Turn ab und führt Ihre Nachricht als Nächstes aus.

| Terminal | Primär | Alternativen | Aktion |
|----------|---------|------------|--------|
| Standard | `Ctrl+Enter` | `Ctrl+I` | Jetzt senden (bricht den aktuellen Turn ab, führt Ihre Nachricht als Nächstes aus) |
| Apple Terminal | `Ctrl+O` | `Ctrl+Enter`, `Ctrl+I` | Jetzt senden |
| VS-Code-Familie (VS Code, Cursor, Windsurf, Zed) | **`Ctrl+L`** | *(keine)* | Jetzt senden (`Ctrl+I` wird nicht verwendet -- Tab / Host-Chat; Plugins über `/plugins`) |

Im Modus `/multiline` sendet `Shift+Enter` (oder `Alt+Enter`), während einfaches `Enter` einen Zeilenumbruch einfügt -- außer bei einem **leeren** Eingabefeld mitten im Turn mit eingereihtem Follow-up, wo einfaches `Enter` die oberste Zeile weiterhin **jetzt sendet** (wie im Normalmodus). (`Ctrl+Enter` ist mitten im Turn „Jetzt senden“, wenn es außerhalb der VS-Code-Familie belegt ist; es sendet keinen neuen Turn im Leerlauf.)

„Jetzt senden“ unterbricht absichtlich -- es bedeutet „hör auf, was du tust, und nimm dies“. Um dem Agent eine Notiz zu übergeben, **ohne** ihn zu stoppen, reihen Sie mit einfachem `Enter` ein; der Agent nimmt sie an der nächsten Turn-Grenze auf.

> **WezTerm**: Diese modifizierten Enter-Tasten brauchen `enable_kitty_keyboard = true` in Ihrer WezTerm-Konfiguration. Die vollständigen Schritte und ein einzeiliger Workaround stehen im [Terminal-Support-Handbuch](21-terminal-support.md#ctrlenter-does-not-interject-in-wezterm).

> **Windows (außerhalb der VS-Code-Familie)**: Manche Konsolen verlieren den `Ctrl`-Modifikator bei `Ctrl+Enter` (es kann zu einem bloßen `Enter` oder `Ctrl+J` zusammenfallen). Verwenden Sie `Ctrl+I` als Alternative -- Ctrl-Kombinationen mit Buchstabentasten sind überall stabil. In der VS-Code-Familie verwenden Sie **`Ctrl+L`**.

> **`Ctrl+L` in der VS-Code-Familie**: Crok verwendet es zum Einwerfen und lässt die Erweiterungs-Tastenkombination unbelegt (öffnen Sie Plugins mit `/plugins` oder der Befehlspalette). Wenn Ihr Terminalprofil **Clear** (oder einen anderen Befehl) weiterhin auf `Ctrl+L` legt, kann diese Host-Belegung die Tastenkombination abgreifen -- belegen Sie sie um oder entfernen Sie sie, damit das PTY den Seitenvorschub (`\x0c`) erhält.

---

## Global

Aktionen, die von jedem Bildschirm aus verfügbar sind.

| Taste | Alternative Taste | Aktion | Bestätigung |
|-----|---------|--------|-------------|
| `Ctrl+N` | | Eine neue Sitzung erstellen (optional in einem Git-Worktree) | Ja (Doppeldruck innerhalb von 1000 ms) |
| `Ctrl+\` | | Das [Agent-Dashboard](23-dashboard.md) öffnen oder umschalten | Nein |
| `Ctrl+Q` | `Ctrl+D` | Die Anwendung beenden | Ja (Doppeldruck innerhalb von 1000 ms) |

**Terminal der VS-Code-Familie** (integrierte Terminals von VS Code, Cursor, Windsurf, Zed): `Ctrl+Q` wird vom Host abgefangen, daher macht Crok **`Ctrl+D` zur einzigen Beenden-Taste** (`Ctrl+Q` ist nicht belegt). Halbe Seite nach unten ist auf bloßes **`Shift+D`** umbelegt. Das Einwerfen mitten im Turn nutzt **`Ctrl+L`** (keine Alternativen), weil `Ctrl+Enter` / `Ctrl+I` das PTY nicht zuverlässig erreichen; Erweiterungen werden statt über `Ctrl+L` über `/plugins` geöffnet.

> **Die Rückkehr zum Willkommensbildschirm hat keine Tastenbelegung** -- verwenden Sie innerhalb einer Sitzung den Slash-Befehl `/home` (Alias `/welcome`). Siehe [Slash-Befehle](04-slash-commands.md).

### Bestätigung bei destruktiven Aktionen

Aktionen, die in der Bestätigungsspalte mit „Ja“ markiert sind, erfordern einen Doppeldruck innerhalb von 1000 ms. Drücken Sie die Taste einmal, um eine Bestätigungsabfrage zu sehen, und drücken Sie erneut, um zu bestätigen. Das verhindert den versehentlichen Verlust einer Sitzung.

---

## Willkommensbildschirm

Belegungen, die nur auf dem Willkommensbildschirm greifen (bevor eine Agent-Sitzung geöffnet ist).

| Taste | Aktion |
|-----|--------|
| `Ctrl+P` | Die Befehlspalette öffnen und den Startbildschirm verlassen |
| `?` | `?` eingeben, wenn der Willkommens-Prompt fokussiert ist |
| `Ctrl+R` | Sitzung fortsetzen (die Sitzungsauswahl öffnen) |
| `Ctrl+W` | Den Dialog „Neuer Worktree“ öffnen (nur innerhalb eines Git-Repositorys) |
| `Ctrl+I` | Claude-Einstellungen importieren (wenn verfügbar) |
| `Ctrl+Shift+I` | Die Zeile zum Claude-Import verwerfen (wenn verfügbar) |

`Ctrl+W`, `Ctrl+I` und `Ctrl+Shift+I` sind nur auf dem Willkommensbildschirm aktiv. `Ctrl+R` öffnet die Sitzungsauswahl sowohl auf dem Willkommensbildschirm als auch innerhalb einer Agent-Sitzung (wo sie als Modal-Overlay erscheint, wie der Befehl `/resume`). Ist `ui.mouse_reporting_toggle` aktiviert, schaltet `Ctrl+R` die Mausaufnahme um, solange der Scrollback-Bereich fokussiert ist; die Auswahl bleibt aus dem Prompt weiterhin auf `Ctrl+R`. `Ctrl+S` ist innerhalb einer Sitzung der Prompt-Stash (auf dem Willkommensbildschirm tut es nichts, da es dort keinen Entwurf zum Beiseitelegen gibt). `Ctrl+Q` ist dieselbe globale Beenden-Belegung wie oben dokumentiert, kein Willkommensbildschirm-spezifischer Handler.

---

## Agent-Dashboard

Belegungen, solange das [Agent-Dashboard](23-dashboard.md) fokussiert ist (`Ctrl+\` oder `/dashboard`).

| Taste | Aktion |
|-----|--------|
| `↑` / `↓`, `j` / `k` | Durch die Agent-Zeilen navigieren (das Auswählen einer Zeile öffnet die Vorschau) |
| `Enter` | Den ausgewählten Agent öffnen oder eine eingegebene Vorschau-Antwort / einen Dispatch-Prompt senden |
| `Ctrl+S` | Antworten oder dispatchen **und** an diesen Agent anhängen |
| `Ctrl+/` | Such-/Filtermodus umschalten |
| `Ctrl+R` | Den ausgewählten Agent umbenennen |
| `Ctrl+T` | Anheften / Lösen |
| `Ctrl+G` | Gruppierung umschalten (Status ↔ Arbeitsverzeichnis) |
| `Ctrl+X` | Einen laufenden Turn abbrechen, oder innerhalb von 2 s zweimal drücken, um dauerhaft zu löschen |
| `Ctrl+O` | Always-approve für den ausgewählten Agent umschalten |
| `Tab` | Den Fokus zwischen der Liste und der Dispatch-/Vorschau-Eingabe wechseln |
| `Esc` | Einen Schritt zurück (Suche abbrechen → Vorschau schließen → Filter leeren → Fokus aufheben → Auswahl aufheben → beenden) |
| `Ctrl+\` | Das Dashboard verlassen (oder von einem angehängten Agent zurückkehren) |
| `Ctrl+.` (alternativ: `?`) | Kürzel-Übersicht |

Details (Vorschau vs. Dispatch, Such-Präfixe, Persistenz): [Agent-Dashboard](23-dashboard.md).

---

## Befehlspalette

Drücken Sie `Ctrl+P` oder `?`, um die Befehlspalette zu öffnen -- eine durchsuchbare Liste häufiger Aktionen, die jeweils ihre Tastenbelegung oder ihren Slash-Befehl zeigt. Sie enthält Sitzungsaktionen, die Tabs des Erweiterungs-Modals (Hooks, Plugins, Marketplace, Skills, Workflows, MCP-Server) und mehr.

Tippen Sie zum Filtern und drücken Sie dann `Enter`, um die ausgewählte Aktion auszuführen.

---

## Kürzelleiste

Am unteren Rand der TUI zeigt eine kontextabhängige Kürzelleiste die für den aktuellen Zustand relevantesten Tastenbelegungen. Die Hinweise ändern sich abhängig davon,

- welcher Bereich fokussiert ist (Scrollback vs. Prompt)
- ob der Agent gerade läuft
- welche Art von Eintrag ausgewählt ist

---

## Mausunterstützung

Die TUI unterstützt Mausinteraktion:

- **Klicken** auf einen Scrollback-Eintrag, um ihn auszuwählen
- **Mausrad**, um durch den Scrollback zu scrollen
- **Klicken** auf den Prompt-Bereich, um ihn zu fokussieren
- **Darüberfahren** über den Prompt, um eine Hervorhebung zu sehen (konfigurierbar über `pager.toml`)
- **Mittelklick** unter Linux X11/XWayland, um die PRIMARY-Auswahl einzufügen

---

## Kurzreferenzkarte

### Wenn der Scrollback fokussiert ist (einfacher Modus -- Standard)

```
Navigation:       Up/Down (prev/next entry)  Shift+Left/Right (prev/next turn)
Scrolling:        Ctrl+J/K (line)  PgUp/PgDn (page)  Ctrl+U/D (half page)
Focus prompt:     Space or any letter key (auto-focuses and types)
```

### Wenn der Scrollback fokussiert ist (Vim-Modus)

```
Navigation:       j/k (up/down)  H/L (prev/next turn)  K/J (viewport-top turn)  g/G (top/bottom)
Scrolling:        Ctrl+J/K (line)  Ctrl+U/D (half page; D=Shift+D in VSCode)  PgUp/PgDn (page)
Folding:          h/l (collapse/expand)  e (toggle)  E (all)
Content:          y (copy)  Y (copy cmd)  Enter (fullscreen)
View:             r (raw markdown)  Ctrl+E (thinking)
Focus prompt:     i, Tab, or Space
```

### Wenn der Prompt fokussiert ist

```
Send:             Enter
Newline:          Shift+Enter or Alt+Enter
Multiline:        Ctrl+M (toggle)
Paste:            Ctrl+V (text, files, screenshots on macOS/Linux)
Selected text:    Middle click or Shift+Insert (Linux X11/XWayland PRIMARY)
Paste image:      Alt+V (Windows only — for screenshots / "Copy Image")
Select all:       Cmd+A (macOS, Ghostty only — see note below)
Select text:      Shift+←/→ (char) · Alt+Shift+←/→ (word) ·
                  Cmd+Shift+←/→ (visual row) · Shift+Home/End (logical line) ·
                  Shift+↑/↓ (row)
Copy / Cut:       Cmd+C / Cmd+X (with a selection; Kitty-protocol terminals)
Leave:            Tab (back to scrollback)
Cancel (running): Ctrl+C (empty prompt; non-empty draft clears first)
Clear (idle):     Esc Esc within 800ms (non-empty prompt)
Rewind (idle):    Esc Esc within 800ms (empty prompt + messages)
```

Die Fußzeile des Eingabefelds zeigt die Zeilenumbruch-Tastenkombination neben `Enter:send` (oder
`Enter:queue`, während ein Turn läuft), sobald der Entwurf nicht leer ist
(einschließlich `/btw` und anderer Slash-Befehle, die ein Argument erfordern). Über SSH, altes
tmux oder Terminals, die Shift+Enter nicht von Enter unterscheiden können, bevorzugt die Fußzeile
`Alt+Enter`.

`Cmd+Enter` ist keine beworbene Sende- oder Zeilenumbruch-Tastenkombination. Viele Terminals
belegen sie mit Vollbild, daher ist `SUPER` aus dem Shift/Alt-Zeilenumbruch-
Matcher und aus der Bare-Enter-Sendebelegung des Agents ausgeschlossen. Liefert ein Terminal,
das das Kitty-Tastaturprotokoll spricht, `SUPER+Enter`, fügt das
Eingabefeld dennoch einen Zeilenumbruch ein: Die Taste verfehlt das Senden und landet im
Textbereich, der jedes Enter als Zeilenumbruch behandelt. Apple Terminal ist ein
eigener lokaler Pfad: Die CoreGraphics-Rettung behandelt gehaltenes Cmd als modifiziertes
Enter und fügt bei dem, was als bloßes Enter ankommt, einen Zeilenumbruch ein. Über SSH kommt der
Cmd-/`SUPER`-Modifikator nie an (iTerm2 + tmux eingeschlossen), sodass die
Tastenkombination wie ein bloßes Enter aussieht und sendet. Aus der Ferne verwenden Sie `Alt+Enter`, ein
abschließendes `\` und dann Enter, oder `/ml`.

Bei aktiver Auswahl ersetzen Tippen / `Enter` / Einfügen sie, Lösch- und
Wort-Lösch-Kombinationen löschen nur die Auswahl, Pfeile klappen sie an den
passenden Rand zusammen (Wort-/Zeilenbewegungen setzen von diesem Rand aus fort), und `Esc` oder `Tab`
entfernen die Hervorhebung und führen dabei weiterhin ihre normale Aktion aus. Beachten Sie:
`Shift+←/→` wählt nur aus, solange der **Prompt** fokussiert ist; bei fokussiertem Scrollback
springen dieselben Tastenkombinationen zwischen Turns (siehe Navigation oben).

> **Cmd+A ist auf Ghostty beschränkt.** Der In-App-Handler für `Cmd+A` in Crok wird nur
> angebunden, wenn das erkannte Terminal Ghostty ist. Andere Terminals
> verschlucken `Cmd+A` entweder auf Terminal-Ebene (Apple Terminal, Standard-
> iTerm2) oder wenden ihr eigenes „Alles auswählen“ im Terminal an (Kitty,
> WezTerm). In einem Nicht-Ghostty-Terminal tut die Belegung nichts, und die
> Taste fällt auf das native Verhalten des Terminals durch.
>
> Fügen Sie in Ghostty die einzeilige Aufhebung der Belegung zu `~/.config/ghostty/config` hinzu, damit
> der Tastendruck die laufende TUI erreicht:
>
> ```ini
> keybind = cmd+a=unbind
> ```
>
> Nachdem Ghostty neu geladen hat (es überwacht die Konfigurationsdatei), wählt `Cmd+A` im
> Prompt jedes Zeichen im Prompt-Puffer aus, einschließlich eingefügter
> Bild-Chips. Bild-Chips sind immer pfadfrei (`[Image #N]`); der
> Dateipfad (wenn bekannt) erscheint nur im Bildvorschau-Overlay beim
> Darüberfahren oder wenn der Cursor auf oder direkt hinter dem Chip steht. `[Image #N]`-Text,
> der als reiner Text zurückkommt (Ctrl+K dann Ctrl+Y, Rückgängig, ein Einfügen
> als reiner Text), wird wieder als Chip angehängt, solange das Eingabefeld das Bild noch hält;
> ein Platzhalter für ein Bild, das es nicht mehr hält, wird als Text gesendet, mit einem
> Toast, der das mitteilt.

### Immer verfügbar

```
Command palette:  Ctrl+P or ?
Model picker:     Ctrl+M (from scrollback)
Cancel:           Ctrl+C (see Escape table)
Always-approve:   Ctrl+O (toggle YOLO)
New session:      Ctrl+N (press again, then choose normal/worktree)
Quit:             Ctrl+Q (or Ctrl+D in VSCode)
```
