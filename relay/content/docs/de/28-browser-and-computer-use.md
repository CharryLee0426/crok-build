# Browser und Computernutzung

Zwei optionale Tools lassen Crok außerhalb des Terminals arbeiten:

- **`browser`** arbeitet in Ihrem eigenen Webbrowser, angemeldet bei Ihren Konten, oder in einem eigenen von Crok: Es öffnet und liest Seiten, klickt, tippt, füllt Formulare aus und verwaltet Tabs.
- **`computer`** sieht Ihren Bildschirm und bedient Maus und Tastatur, in jeder App (nur macOS).

Beide sind aus, bis Sie sie einschalten. Es sind eigene Tools von Crok, sodass sie mit jedem Modellanbieter funktionieren, bei dem Sie sich anmelden können (OpenRouter, OpenAI Codex, die Claude API, DeepSeek, die Meta Model API und der GLM Coding Plan), nicht nur mit der API von Anthropic. Ihre Aktionen folgen den Browser- und Computer-Toolsets von Anthropic (`browser_toolset_20260801` und `computer_toolset_20260801`), sodass ein Modell, das diese kennt, dieselben Namen, Eingaben und Antworten vorfindet.

---

## Einschalten

| Wo | Wie |
|---|---|
| Terminal | `/browser-use` und `/computer-use` (`on`, `off` oder nichts zum Umschalten) oder `/settings` → **Browsernutzung** / **Computernutzung** |
| Crok Desktop | **Einstellungen** → **Browser- und Computernutzung** oder dieselben beiden Befehle |
| `config.toml` | `browser_use` und `computer_use` unter `[features]` |
| Umgebung | `CROK_BROWSER_USE=1`, `CROK_COMPUTER_USE=1` |

```toml
[features]
browser_use = true
computer_use = true     # macOS only
```

Die Schalter werden gelesen, wenn eine Sitzung startet. Starten Sie Crok im Terminal nach einer Änderung neu; in Crok Desktop übernimmt jede neue Aufgabe die Änderung.

---

## Der Browser

Standardmäßig arbeitet Crok in **Ihrem eigenen Browser**: Es öffnet ein eigenes Fenster in dem Chrome, den Sie bereits nutzen, mit dem zuletzt verwendeten Profil, sodass jede Website, bei der Sie angemeldet sind, angemeldet bleibt und Sie sich für Crok nie erneut anmelden müssen. Es verwendet den ersten Chromium-basierten Browser, den es findet (Google Chrome, Chromium, Microsoft Edge oder Brave), oder den, der durch `[toolset.browser] executable` benannt ist. Crok sieht und steuert nur die Tabs, die es selbst öffnet; Ihre eigenen Tabs und Fenster werden dem Modell nie gezeigt. Jede Sitzung arbeitet in eigenen Tabs und schließt sie, wenn sie endet.

### Crok hereinlassen

Chrome lässt eine andere App nur in Ihren Browser, wenn Sie es sagen, in zwei Schritten:

1. **Einmalig:** Öffnen Sie in Chrome `chrome://inspect/#remote-debugging` und schalten Sie **Allow remote debugging for this browser instance** ein (Chrome 144 oder neuer). Es bleibt über Neustarts hinweg an, bis Sie es dort ausschalten.
2. **Bei jeder Sitzung:** Wenn eine Crok-Sitzung den Browser zum ersten Mal nutzt, fragt Chrome **Allow remote debugging?** Klicken Sie auf **Allow**. Das gilt einmal pro Crok-Desktop-Aufgabe oder einmal pro Lauf von `crok` in einem Terminal; Crok wartet zwei Minuten auf Ihre Antwort.

Solange Crok verbunden ist, zeigt Chrome in seinen Fenstern „Chrome is being controlled by automated test software“. Läuft Chrome nicht, startet Crok es wie Sie; wenn eine Sitzung endet, läuft Chrome weiter. Downloads landen dort, wo die Einstellungen Ihres Browsers es vorgeben.

Die eigene Warnung von Chrome gilt: Eine App, die Sie zulassen, erhält dieselbe Kontrolle über den Browser wie Sie, einschließlich Ihrer angemeldeten Websites. Crok fragt trotzdem, bevor es in einer Seite handelt und bevor es jede neue Website öffnet (siehe [Berechtigungen](#permissions)), und der Schalter lässt Apps nur *anfragen*: Ohne Ihr **Allow** kommt nichts herein. Andere Chromium-basierte Browser funktionieren genauso, wenn ihre Inspect-Seite denselben Schalter hat.

### Ein eigenes Profil für Crok

Um Crok von Ihrem eigenen Surfen getrennt zu halten, geben Sie ihm ein eigenes Browserprofil:

```toml
[toolset.browser]
profile = "crok"
```

Crok führt dann einen Browser mit dem Profil `$CROK_HOME/browser/profile` (oder `profile_dir`) aus: Websites, bei denen Crok angemeldet sein soll, melden Sie einmal in diesem Fenster an. Nichts muss zugelassen werden, der Browser kann ohne Fenster laufen (`headless = true`), und Downloads gehen nach `$CROK_HOME/browser/downloads`. Der Browser startet bei der ersten Browser-Aktion, oder Crok verbindet sich mit dem bereits laufenden mit diesem Profil, und Crok beendet ihn, wenn die letzte Sitzung ihn ohne Tabs zurücklässt. In Crok Desktop wählen Sie es unter **Einstellungen** → **Browser- und Computernutzung** → **Browserprofil**.

### Was das Modell tun kann

| Art | Aktionen |
|---|---|
| Ansehen | `screenshot`, `zoom`, `read_page` (die Elemente der Seite, jedes mit einer Referenz wie `ref_12`), `find`, `get_page_text` |
| Handeln | `navigate` (eine Adresse, `back`, `forward` oder `reload`), `left_click`, `right_click`, `middle_click`, `double_click`, `triple_click`, `hover`, `left_click_drag`, `left_mouse_down`, `left_mouse_up`, `mouse_move`, `scroll`, `scroll_to`, `type`, `key`, `hold_key`, `form_input`, `file_upload`, `wait` |
| Tabs | `new_tab`, `list_tabs`, `switch_tab`, `close_tab` |
| Debuggen | `read_console`, `read_network`, `javascript_exec` |

Klicks und andere Zeigeraktionen nehmen entweder eine Elementreferenz aus `read_page` oder `find` oder einen Punkt im letzten Screenshot. Jede Antwort endet mit den Tabs der Sitzung und welcher davon aktiv ist. Mehrere Browser-Aufrufe in einer Modellantwort laufen der Reihe nach; sobald einer fehlschlägt, werden die übrigen Aufrufe dieser Antwort nicht ausgeführt, sodass das Modell erneut hinsieht, bevor es weitermacht.

Seiten können die Arbeit nicht mit einem Dialog aufhalten: Alerts werden akzeptiert, Bestätigungen und Eingabeaufforderungen werden verworfen, und die Antwort sagt, welche Dialoge erschienen sind. Downloads werden ebenfalls gemeldet.

---

## Der Computer (macOS)

Unter macOS bietet das Tool `computer` in **Crok Desktop** und in der **Terminal-TUI** einen Begleiter mit Automatisierung nach dem Vorbild von Skydive und Freefall. Es liest den Bildschirm in Echtzeit und die `#N`-Elementtabelle der Bedienungshilfen, führt lokale Sofortbefehle ohne Modellaufruf aus und zeigt einen schwebenden 60-Hz-Zeiger mit Markierungen an. Mit **Esc × 2** übernehmen Sie jederzeit wieder die Kontrolle.

### Vier Ausführungsmodi

| Modus | Funktion |
|---|---|
| `background` | **Standard in Crok Desktop.** Sendet über die Bedienungshilfen (`press_element`, `type_element`, `focus_element`) gezielte Hintergrundereignisse an die App. Ihr Mauszeiger bleibt an Ort und Stelle und Sie können in anderen Apps weiterarbeiten. |
| `dry-run` | **Standard im Terminal.** Plant Aktionen und zeigt die Zielposition des Begleiters in der Vorschau, ohne Eingaben an das Betriebssystem zu senden. |
| `drive` | Verwendet Ihre Maus und Tastatur (`CGEventPost`) nach ausdrücklicher Zustimmung (`drive_consent = true`). Sobald Sie Maus oder Tastatur bedienen, pausiert der Agent. |
| `guide` | Schreibgeschützte Anleitung mit Zeigern, Kreisen, Pfeilen, Hervorhebungen und Antwortkarten in Markdown. Sicherheitsprüfung und Ausführung lehnen Klicks, Texteingaben und Tastendrücke ab. |

### Begleiter, Live und Fast Stream

Eine Live-Verbindung in der TUI gehört der Sitzung, die sie gestartet hat. Mit `/inbox` können Sie währenddessen andere Sitzungen prüfen. Um Anfragen zu senden oder Antworten zu lesen, kehren Sie zur ursprünglichen Sitzung zurück. Mit `/computer-use stop` beenden Sie Live aus jeder Sitzung derselben TUI, auch während des Verbindungsaufbaus. **Beim Sitzungswechsel bleibt die Bildschirmfreigabe aktiv.**

Nach dem Aktivieren der Computernutzung in Crok Desktop oder im Terminal stehen Ihnen diese Funktionen zur Verfügung.

- **Menüleiste und schwebendes Befehlsfeld.** Klicken Sie auf das Zeigersymbol in der macOS-Menüleiste, drücken Sie **`⇧⌘Space`** oder wählen Sie **Aufgabe → Computernutzungs-Begleiter**. Beim Öffnen des Felds oder Gedrückthalten von **`⌃Space`** werden ScreenCaptureKit und die `#N`-Tabelle der Bedienungshilfen vorbereitet. So entfällt beim ersten Durchgang die Wartezeit für den Start der Aufnahme.
- Klicken Sie im Befehlsfeld auf **Live** oder führen Sie in der TUI `/computer-use live start` aus. Die dauerhafte WebSocket-Verbindung zu Gemini Live oder OpenAI Realtime überträgt Bildschirmbilder und ermöglicht Tool-Aufrufe (`act`, `find`, `draw`, `say`, `stop`). Das Terminal sendet und empfängt Text. In Crok Desktop steht auch Sprache zur Verfügung.
- **Zeilenweises SSE-Streaming für alle Anbieter.** Selbst ohne Schlüssel für Gemini Live oder OpenAI Realtime und **ohne geöffnetes Projekt** in Crok Desktop empfängt Fast Stream (`live_backend = "fast"` oder automatischer Rückgriff) Freefall-Befehle als Klartext per SSE von OpenRouter, Anthropic, OpenAI oder Gemini. Sobald `\n` eintrifft, wird die erste Zeile ausgeführt, während das Modell noch die zweite schreibt.
- **Sofortbefehle in unter 10 ms.** Diese Befehle laufen lokal ohne Modellaufruf — `scroll down`, `scroll up`, `page down`, `page up`, `again`, `undo`, `redo`, `copy`, `paste`, `next tab`, `zoom in`, `open Safari`, `open github.com`, `stop`. Bei einem Browser im Vordergrund sind auch `reload`, `back`, `forward`, `new tab`, `find` verfügbar.
- **Semantische Auswahl `@"target"` und Elementnummern `#N`.** Modelle und Live-Tools können Bedienelemente mit `click @"Send button"`, `scroll @"second tab" 0 -5` oder `action: "find"` (liefert `@t1`) ansprechen. Die lokale Suche im Baum der Bedienungshilfen dauert `< 2 ms`, bevorzugt offene Menüs und Dialoge und berücksichtigt Rollen, Ordnungszahlen sowie chinesische, japanische und koreanische Zeichen.
- **Systemprompt `<computer_use>`.** Mit `[features].computer_use = true` unter macOS erhält der Hauptagent einen dynamischen `<computer_use>`-Block für den aktiven Modus (`background` / `guide` / `drive` / `dry-run`), die Beschränkung auf eine App, die Adressierung mit `#N` / `@"target"`, die Bündelung mit `command_lines` (bis zu sechs Schritte), die automatische Beobachtung, Schutz vor nicht vertrauenswürdigen Bildschirmtexten und abgegrenzte App-Notizen.
- **Kurze Reaktionszeit.** Die lokale Brücke hält eine `TCP_NODELAY`-Verbindung offen. `wait_change` reagiert, sobald sich der Bildschirm stabilisiert. Die automatische Beobachtung nach Aktionen (`auto_observe_after_act = true`) halbiert die Zahl der Modellanfragen. Ein `CGEvent` sendet bis zu 20 UTF-16-Codeeinheiten. Die Abstände beim Klicken, Ziehen und bei Tastenkombinationen sind kürzer, der Begleiter bewegt sich schnell (`companion_speed = "fast"`).
- **Schwebender 60-Hz-Begleiter und Markierungen.** Der tropfenförmige Zeiger folgt Bézierkurven zum Ziel und zeigt Klickwellen, Mikrofonpegel, Latenz und Status an. Bestätigungen pausieren beim Überfahren und ignorieren 0,5 Sekunden lang simulierte Eingaben, um versehentliche Klicks zu verhindern. Die Anleitung unterstützt 15 Formen, darunter `circle`, `box`, `arrow`, `highlight`, `step`, `card`, `answer`.
- **Brücke zwischen Terminal und Desktop.** Bei geöffnetem Crok Desktop verbindet sich `crok` automatisch über eine authentifizierte lokale Dauerverbindung (`127.0.0.1`, temporärer Port und zufälliges 32-Byte-Token in `$CROK_HOME/computer-bridge.json`, Modus `0600`). Terminalsitzungen teilen sich die Aufnahme per ScreenCaptureKit, `wait_change`, die Elemente der Bedienungshilfen und die schwebende Anzeige.

### Datenschutz und Sicherheit

- **Nur eine App aufnehmen.** Wählen Sie **Privat (eine App)** (`capture_mode = "app"`, `target_app = "Safari"`), um Aufnahme, Elementtabelle und Klicks auf eine laufende Instanz (`pid + launch time`) zu beschränken. Wenn sie beendet wird oder kein Fenster hat, werden keine Bilder übertragen.
- **Passwortschutz.** Mit der Standardeinstellung `hide_password_managers = true` werden Fenster bekannter Passwortmanager wie 1Password, Bitwarden, Schlüsselbundverwaltung, KeePassXC und Dashlane vor der Übertragung vom Mac geschwärzt. Bei Fokus auf einem Passwortfeld pausiert die Übertragung.
- **Sicherheitsprüfung und Bestätigung.** Crok blockiert gefährliche oder verschleierte Shell-Befehle und Tastenkombinationen zum Sperren, Abmelden und sofortigen Beenden. Im Hintergrund und im privaten Modus sperrt es auch globale Kurzbefehle. Das Beenden einer App (`⌘Q`), Schließen von Fenstern oder Tabs (`⌘W`) und Eingeben von Passwörtern oder Zugangsdaten erfordern selbst mit `confirmations = false` oder einer Sitzungsfreigabe eine Bestätigung.
- **Notstopp und Übernahme.** Drücken Sie innerhalb einer Sekunde **zweimal Esc**, um in jedem Modus den aktuellen Durchgang zu stoppen und gedrückte Tasten und Maustasten freizugeben. In `drive` und `dry-run` pausiert der Agent bei Mausbewegung oder Tasteneingabe sofort. Als Empfindlichkeit stehen `sensitive`, `standard` sowie `assistive` für Kopfsteuerung oder Gamepads zur Wahl.
- **App-Notizen und sechs Zeitmessungen.** Speichern Sie kurze Hinweise in `$CROK_HOME/computer-app-notes.json`. Nur bei aktiver App werden sie ohne Prompt-Strukturmarkierungen und abgegrenzt als nicht vertrauenswürdige Daten übertragen. Mit `/computer-use replay` prüfen Sie die Laufzeiten.

### macOS-Berechtigungen

macOS fordert die Berechtigungen für die App an, in der Crok läuft, also Crok Desktop oder Ihre Terminal-App.

- **Bildschirmaufnahme** erfasst den Bildschirm in Echtzeit.
- **Bedienungshilfen** erlauben das Lesen der `#N`-Tabelle, Klicks im Hintergrund und Eingaben.
- **Eingabeüberwachung** erkennt Esc × 2 und übergibt Ihnen bei Maus- oder Tastatureingaben sofort die Kontrolle.
- **Mikrofon** (optional) ermöglicht in Crok Desktop Sprechen per Tastendruck und durchgehende Sprachgespräche in Live.

Erteilen Sie die Rechte unter **Systemeinstellungen → Datenschutz & Sicherheit**. Crok Desktop zeigt alle vier unter **Einstellungen → Browser- und Computernutzung** an. Neben jedem fehlenden Recht steht **Erlauben…**.

Jede Crok-Desktop-Version ist mit demselben Zertifikat signiert, sodass diese Berechtigungen bei einem Update erhalten bleiben. In einem Terminal gehören sie zur Terminal-App, die ein Crok-Update nicht anfasst.

### Slash-Befehle für `/computer-use`

| Befehl | Funktion |
|---|---|
| `/computer-use [on\|off]` | `[features].computer_use` umschalten oder festlegen |
| `/computer-use mode <dry-run\|background\|drive\|guide>` | Ausführungsmodus wechseln |
| `/computer-use live [start\|stop\|status\|backend <auto\|gemini\|openai\|fast>]` | Live-WebSocket oder zeilenweises SSE-Streaming steuern |
| `/computer-use speed <slow\|normal\|fast>` | Zeigergeschwindigkeit einstellen (Standard `fast`) |
| `/computer-use auto-observe <on\|off>` | Automatische Beobachtung nach Aktionen umschalten (Standard `on`) |
| `/computer-use capture <screen\|app> [AppName]` | Zwischen dem ganzen Bildschirm und einer einzelnen App wechseln |
| `/computer-use target <AppName\|clear>` | Ziel-App festlegen oder lösen |
| `/computer-use drive-consent <on\|off>` | Steuerung von Maus und Tastatur im Modus `drive` erlauben oder widerrufen |
| `/computer-use tolerance <sensitive\|standard\|assistive>` | Empfindlichkeit der Zeigerübernahme einstellen |
| `/computer-use confirm <on\|off>` | Allgemeine Bestätigungen umschalten (Beenden, Schließen und Zugangsdaten erfordern weiter eine Bestätigung) |
| `/computer-use privacy <on\|off>` | Abdeckung von Passwortmanagern und geschützten Feldern umschalten |
| `/computer-use notes [list\|add <App> <note>\|rm <App> [idx]]` | App-Notizen in `$CROK_HOME/computer-app-notes.json` verwalten |
| `/computer-use do <request>` | Sofortaktion lokal ohne Modell ausführen, an Live weiterleiten oder per zeilenweisem SSE-Streaming ausführen |
| `/computer-use prompt` | Aktiven `<computer_use>`-Block des Systemprompts ausgeben |
| `/computer-use status` / `doctor` | Modus, Berechtigungen, Brückenverbindung und aktuelle Telemetrie prüfen |
| `/computer-use replay` | Tabelle der sechs Zeitmessungen des letzten Laufs anzeigen (`$CROK_HOME/computer-runs/`) |
| `/computer-use stop` | Notstopp auslösen, Live beenden und gedrückte Tasten und Maustasten freigeben |

Einige Dinge halten es vorhersagbar:

- Screenshots werden an der langen Seite auf maximal 1568 Pixel (etwa 1,15 Megapixel) skaliert. Ein Helligkeitsvergleich mit 256 × 160 Pixeln verwirft unveränderte Bilder. Vor dem Klick blockiert Crok veraltete Aktionen, wenn sich lokale Pixel bei über 1,5 Sekunden alten Bildern geändert haben oder ein Element um mehr als einen Punkt gewandert ist.
- Immer nur eine Sitzung steuert Maus und Tastatur. Einer anderen Sitzung, die es versucht, wird mitgeteilt, dass der Computer in Benutzung ist, bis die erste zwei Minuten im Leerlauf war oder beendet wurde.
- Nur der Haupt-Agent erhält das Tool `computer`; Subagents nicht.
- Bei Abschluss, Fehler oder Abbruch werden Tasten und Maustasten freigegeben. `hold_key` und `wait` dauern höchstens 60 Sekunden, ein `scroll` bewegt höchstens 30 Schritte.

Zum Unterbrechen drücken Sie **zweimal Esc**, bedienen im Modus `drive` Maus oder Tastatur, drücken im Terminal `Ctrl+C` oder klicken auf die Stopptaste des Begleiters.

---

## Berechtigungen

Beide Tools durchlaufen dieselben Genehmigungen wie jedes andere Tool (siehe [Berechtigungen und Sicherheit](22-permissions-and-safety.md)):

- **Ansehen erfordert keine Freigabe.** Screenshots, `observe`, `find`, Seitenlesen, Textsuche, Öffnen und Wechseln von Tabs, Scrollen im Browser, Zeigerbewegungen, `point`/`draw`/`clear_drawings`/`say` im Anleitungsmodus sowie das Lesen von Konsole oder Netzwerkanfragen gelten wie das Lesen einer Datei.
- **Das Öffnen einer Adresse ist ein Web-Fetch**: Bei `navigate` wird pro Website gefragt, und `WebFetch(domain:…)`-Regeln und gemerkte Domains gelten dafür. Zurück, vor oder neu laden fragt nicht.
- **Handeln fragt zuerst**: Klicken, Drücken von `#N`-Elementen, Tippen und die anderen Aktionen, die eine Seite oder den Bildschirm verändern. Antworten Sie **Ja, Browseraktionen in dieser Sitzung erlauben** (oder **Ja, Computernutzung in dieser Sitzung erlauben**), um bis zum Ende der Sitzung nicht mehr gefragt zu werden.
- **Sensible Aktionen erfordern jedes Mal eine Freigabe.** `javascript_exec`, `file_upload`, das Beenden einer App (`⌘Q`), Schließen von Fenstern oder Tabs (`⌘W`), destruktive Kurzbefehle und Eingaben von Passwörtern oder Zugangsdaten sind von der Sitzungsfreigabe ausgenommen. Mit `[toolset.browser] javascript = false` oder `file_upload = false` deaktivieren Sie Browserskripte oder Uploads.

Always-approve und Auto-review gelten wie bei anderen Tools. Um den Browser auf bestimmten Websites zu halten, setzen Sie `allowed_domains` oder `blocked_domains` unter `[toolset.browser]`; `navigate` verweigert die anderen.

---

## Ein Modell wählen

Jedes Modell mit Tool-Aufrufen kann beide Tools verwenden. Screenshots erfordern Bildverständnis. Textmodelle können den Browser über `read_page`, `find` und `get_page_text` nutzen und die `#N`-Elementtabelle der Bedienungshilfen mit `observe` auslesen.

---

## Konfiguration

```toml
[toolset.browser]
profile = "user"                       # "user": your own browser, signed in as you; "crok": a profile of Crok's own
# executable = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
headless = false                       # true = no window (profile = "crok" only)
# profile_dir = "/Users/me/crok-browser"   # absolute path; "crok": its profile (default: $CROK_HOME/browser/profile)
                                       # "user": the browser's user data folder, when it is not the usual one
# allowed_domains = ["example.com"]    # hosts navigate may open, subdomains included (default: any)
blocked_domains = []                   # hosts navigate refuses, subdomains included
javascript = true                      # offer javascript_exec
file_upload = true                     # offer file_upload

[toolset.computer]
mode = "dry-run"                       # "dry-run" | "background" (Desktop default) | "drive" | "guide"
drive_consent = false                  # required before "drive" mode can move the real mouse/keyboard
capture_mode = "screen"                # "screen" (whole display) | "app" (Private: single app only)
# target_app = "Safari"                # app name or bundle ID (required when capture_mode = "app")
confirmations = true                   # ask before send/delete/pay/credentials (quit & close always ask)
hide_password_managers = true          # black out password managers and pause on focused secure fields
pointer_tolerance = "standard"         # "sensitive" | "standard" | "assistive"
auto_observe_after_act = true          # reactively wait for screen settle and attach fresh frame after acting
companion_speed = "fast"               # "slow" | "normal" | "fast" (companion cursor flight speed)
live_backend = "auto"                  # "auto" | "gemini" | "openai" | "fast" (Live WebSocket or SSE Fast Stream)
# live_model = "gemini-2.5-flash-native-audio-preview-12-2025"  # optional override for Live WebSocket model
# fast_stream_model = "google/gemini-2.5-flash"                 # optional override for Fast SSE Stream model
live_audio_out = true                  # play native voice replies during Live WebSocket sessions with barge-in
speak_replies = false                  # opt-in macOS on-device speech for companion replies
drawings_visible = true                # let the model see its own guide drawings in full-screen frames
stale_ms = 1500                        # drop actions on frames older than this when local pixels changed
app_notes = true                       # include per-app hints from $CROK_HOME/computer-app-notes.json
show_companion = true                  # floating Skydive teardrop companion overlay (Crok Desktop)
follow_cursor = true                   # companion rests near pointer when idle (Crok Desktop)
menu_bar_companion = true              # menu bar icon and quick command popover (Crok Desktop)
```

Jeder Schlüssel ist in der [Konfigurationsreferenz](26-config-reference.md) aufgeführt.

---

## Fehlerbehebung

| Was Sie sehen | Was zu tun ist |
|---|---|
| „No Chromium-based browser was found“ | Installieren Sie Chrome, Chromium, Edge oder Brave oder setzen Sie `[toolset.browser] executable`. |
| „Google Chrome is running, but it does not let Crok connect“ | Schalten Sie **Allow remote debugging for this browser instance** unter `chrome://inspect/#remote-debugging` ein (Chrome 144 oder neuer). Hat Ihr Browser keinen solchen Schalter, setzen Sie `[toolset.browser] profile = "crok"`. |
| „Google Chrome refused the connection“ | Klicken Sie auf **Allow**, wenn Chrome fragt. **Cancel**, das Schließen des Dialogs und **Turn off in settings** lehnen alle ab; die nächste Browser-Aktion fragt erneut. |
| „refused the connection without asking“ | Chrome fragt in einem seiner Fenster, und keines war offen. Öffnen Sie ein Chrome-Fenster und versuchen Sie es erneut. |
| „No one answered … within 120 s“ | Der Dialog liegt möglicherweise hinter anderen Fenstern oder auf einem anderen Desktop. Versuchen Sie es erneut und suchen Sie ihn in Chrome. |
| Der Browser bittet Sie, sich erneut anzumelden | Mit `profile = "crok"` hat der Browser von Crok ein eigenes Profil: Melden Sie sich einmal in seinem Fenster an, oder verwenden Sie `profile = "user"`, um in Ihrem eigenen Browser zu arbeiten. |
| Computer-Screenshots schlagen fehl oder zeigen nur den Desktop | Erteilen Sie der App, in der Crok läuft, die Bildschirmaufnahme, und beenden und öffnen Sie diese App dann neu. |
| Klicks und Eingaben bleiben wirkungslos | Erlauben Sie der App, in der Crok läuft, die Bedienungshilfen und prüfen Sie, ob `[toolset.computer] mode` auf `dry-run` oder `guide` steht. |
| „drive_consent_required“ im Drive-Modus | Aktivieren Sie in den Einstellungen von Crok Desktop **Drive-Modus erlauben** oder führen Sie `/computer-use drive-consent on` aus. |
| Esc × 2 oder Mausübernahme unterbrechen die Aktion nicht | Erlauben Sie Crok Desktop oder der Terminal-App die **Eingabeüberwachung** unter **Systemeinstellungen → Datenschutz & Sicherheit**. |
| „Screen paused: a password field is focused“ | Der Datenschutz ist aktiv. Verlassen Sie das Passwortfeld oder schließen Sie die Anmeldung selbst ab, um die Freigabe fortzusetzen. |
| Die Systemeinstellungen zeigen Crok Desktop als eingeschaltet, aber Crok sagt, es sei nicht erlaubt | Die Berechtigung wurde einer anders signierten Kopie erteilt (einer ad hoc signierten Version vor dem Update). Entfernen Sie Crok Desktop mit **−** aus dieser Liste und erlauben Sie es dann erneut. |
| „Computer use is in use by another Crok session“ | Eine andere Sitzung nutzt den Computer; er wird zwei Minuten nach der letzten Aktion dieser Sitzung frei, oder wenn sie beendet wird. |
| Die Tools fehlen nach dem Einschalten | Sie werden gelesen, wenn eine Sitzung startet: Starten Sie Crok neu oder beginnen Sie in Crok Desktop eine neue Aufgabe. |
