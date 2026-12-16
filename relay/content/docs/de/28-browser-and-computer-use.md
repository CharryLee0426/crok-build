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

Das Tool `computer` macht Screenshots des Hauptbildschirms und bewegt den Zeiger, klickt, scrollt und tippt mit der echten Maus und Tastatur. macOS fragt zwei Berechtigungen ab, für die App, in der Crok läuft (Ihre Terminal-App oder Crok Desktop):

- **Bildschirmaufnahme**, um Screenshots zu machen.
- **Bedienungshilfen**, um den Zeiger zu bewegen, zu klicken und zu tippen.

Erteilen Sie sie unter **Systemeinstellungen → Datenschutz & Sicherheit**. Crok Desktop zeigt beide unter **Einstellungen → Browser- und Computernutzung**, mit einer Schaltfläche, die macOS nach der jeweils fehlenden fragt.

Jede Crok-Desktop-Version ist mit demselben Zertifikat signiert, sodass diese Berechtigungen bei einem Update erhalten bleiben. In einem Terminal gehören sie zur Terminal-App, die ein Crok-Update nicht anfasst.

Einige Dinge halten es vorhersagbar:

- Screenshots werden so skaliert, dass sie an der langen Kante in 1568 Pixel passen (etwa 1,15 Megapixel). Das Modell zeigt in Screenshot-Pixeln, und Crok bildet sie auf den Bildschirm ab.
- Immer nur eine Sitzung steuert Maus und Tastatur. Einer anderen Sitzung, die es versucht, wird mitgeteilt, dass der Computer in Benutzung ist, bis die erste zwei Minuten im Leerlauf war oder beendet wurde.
- Nur der Haupt-Agent erhält das Tool `computer`; Subagents nicht.
- Tasten und Maustasten, die das Modell gedrückt hält, werden losgelassen, wenn die Aktion endet oder fehlschlägt. `hold_key` und `wait` dauern höchstens 60 Sekunden, und ein `scroll` bewegt höchstens 30 Schritte.

Um Crok mitten in einer Aktion zu stoppen, stoppen Sie den Turn: `Ctrl+C` im Terminal oder die Stopp-Schaltfläche in Crok Desktop.

---

## Berechtigungen

Beide Tools durchlaufen dieselben Genehmigungen wie jedes andere Tool (siehe [Berechtigungen und Sicherheit](22-permissions-and-safety.md)):

- **Ansehen läuft ohne Nachfrage**: Screenshots, das Lesen einer Seite, das Suchen von Text, das Öffnen und Wechseln von Tabs, das Scrollen im Browser, das Bewegen des Zeigers und das Lesen der Konsole oder von Netzwerkanfragen werden wie das Lesen einer Datei behandelt.
- **Das Öffnen einer Adresse ist ein Web-Fetch**: Bei `navigate` wird pro Website gefragt, und `WebFetch(domain:…)`-Regeln und gemerkte Domains gelten dafür. Zurück, vor oder neu laden fragt nicht.
- **Handeln fragt zuerst**: Klicken, Tippen und die anderen Aktionen, die eine Seite oder den Bildschirm verändern. Antworten Sie **Ja, Browseraktionen in dieser Sitzung erlauben** (oder **Ja, Computernutzung in dieser Sitzung erlauben**), um bis zum Ende der Sitzung nicht mehr gefragt zu werden.
- **Skripte und Uploads fragen jedes Mal**: `javascript_exec` führt Code in der Seite aus, und `file_upload` sendet Dateien aus dem Arbeitsverzeichnis der Sitzung (nie von außerhalb). Schalten Sie eines davon mit `[toolset.browser] javascript = false` oder `file_upload = false` ab.

Always-approve und Auto-review gelten wie bei anderen Tools. Um den Browser auf bestimmten Websites zu halten, setzen Sie `allowed_domains` oder `blocked_domains` unter `[toolset.browser]`; `navigate` verweigert die anderen.

---

## Ein Modell wählen

Jedes Modell, das Tools aufruft, kann beide nutzen. Screenshots brauchen ein Modell, das Bilder liest: Die Computernutzung hängt von ihnen ab. Mit einem reinen Textmodell funktioniert der Browser weiterhin über `read_page`, `find` und `get_page_text`.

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
| Klicks und Tippen bewirken nichts | Erteilen Sie der App, in der Crok läuft, die Bedienungshilfen. |
| Die Systemeinstellungen zeigen Crok Desktop als eingeschaltet, aber Crok sagt, es sei nicht erlaubt | Die Berechtigung wurde einer anders signierten Kopie erteilt (einer ad hoc signierten Version vor dem Update). Entfernen Sie Crok Desktop mit **−** aus dieser Liste und erlauben Sie es dann erneut. |
| „Computer use is in use by another Crok session“ | Eine andere Sitzung nutzt den Computer; er wird zwei Minuten nach der letzten Aktion dieser Sitzung frei, oder wenn sie beendet wird. |
| Die Tools fehlen nach dem Einschalten | Sie werden gelesen, wenn eine Sitzung startet: Starten Sie Crok neu oder beginnen Sie in Crok Desktop eine neue Aufgabe. |
