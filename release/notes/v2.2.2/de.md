Crok Desktop 2.2.2 ist die native macOS-App dieses Forks. Sie bringt crok mit, die Agent-Laufzeit und die Terminal-Oberfläche `crok`, sodass nichts weiter zu installieren ist. Sie folgt auf 2.2.1, das Google-A2A-Agententeams und interaktive A2UI-v1.0-Oberflächen gebracht hat. 2.2.2 lässt diese interaktiven Karten auf jedem Client ohne Einrichtung in der Konversation erscheinen, verlegt die Übersicht auf eine Karte über der Konversation, die auch zeigt, was die Sitzung gekostet hat, lässt `--permission-mode` für die ganze Sitzung gelten und behebt die Fehler, die eine neue Offline-Testsuite gefunden hat.

Dieses Release wird von GitHub Actions gebaut und veröffentlicht, sobald sein Pull Request gemergt wurde, wie es bei 2.2.1 der Fall war.

### Installation

1. Lade das Disk-Image herunter, das zu deiner macOS-Version passt, und öffne es. Welches das ist, sagt die Tabelle unter **Welches Disk-Image du herunterladen solltest**.
2. Ziehe **Crok Desktop** auf **Programme**.
3. Öffne Crok Desktop aus Programme. Dieser Build ist nicht notarisiert, daher meldet macOS beim ersten Mal, dass es die App nicht verifizieren kann. Schließe die Meldung, öffne **Systemeinstellungen › Datenschutz & Sicherheit**, klicke neben der Meldung zu Crok Desktop auf **Trotzdem öffnen** und bestätige. Das ist nur einmal nötig.
4. Melde dich unter **Einstellungen › Accounts** an: mit OpenRouter, OpenAI Codex, einem Anthropic-API-Schlüssel, einem DeepSeek-API-Schlüssel, einem Meta-Model-API-Schlüssel oder einem Schlüssel für den GLM Coding Plan.

Erfordert macOS 14 Sonoma oder neuer auf Apple Silicon (M1 oder neuer).

### Welches Disk-Image du herunterladen solltest

Beide Images sind Crok Desktop 2.2.2 und enthalten dieselben Funktionen. Sie unterscheiden sich nur im macOS-SDK, gegen das sie gebaut wurden, und das entscheidet, ob die Fensterumrandung Apples Liquid Glass nutzt:

| Disk-Image | Gebaut gegen | Verwende es auf | Titelleiste |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.2-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 und neuer | Liquid Glass |
| `Crok-Desktop-2.2.2-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 und 15 | Milchglasartige Unschärfe im Fenster |

Unter macOS 26 und neuer nimm für die Liquid-Glass-Titelleiste das Image mit dem macOS 26 SDK. Unter macOS 14 oder 15 nimm das Image mit dem macOS 15 SDK. Es läuft auch auf neueren Versionen, ist also die sichere Wahl, wenn du nicht weißt, welches macOS du hast. Das Eingabefeld wird in beiden Images gleich gezeichnet.

`crok-2.2.2-aarch64-apple-darwin.tar.gz` ist die Terminal-Oberfläche `crok` für sich allein, für einen Mac, auf dem du die App nicht haben möchtest: Entpacke das Archiv und lege `crok` in deinen `PATH`. Die Apps für Telefone sind unter **Telefon-Apps** beschrieben. `SHA256SUMS.txt` listet die SHA-256-Prüfsummen aller Downloads auf, und `SHA256SUMS.txt.sig` ist die Signatur dieser Liste, die die Aktualisierung prüft.

### Telefon-Apps

Die Crok-App für iPhone und Android verfolgt die Sitzungen deiner Computer, zeigt ihre Antworten, Berechtigungsanfragen, Fragen und interaktiven A2UI-Oberflächen und startet oder steuert Aufgaben von überall aus. Beide Telefon-Apps tragen die Release-Version `2.2.2`. Ihre A2UI-Karten entsprechen jetzt denen von Crok Desktop: Sie nehmen Karten in den älteren A2UI-Formaten v0.8 und v0.9 ebenso an wie in v1.0, zeigen Markdown im Text einer Karte, öffnen die Links einer Karte und zeichnen sekundäre Schaltflächen im Stil der jeweiligen Plattform. Auf Android behält eine Einzelauswahl die getroffene Wahl, die Aktion einer Karte wird erst gesendet, wenn die Prüfungen der Karte bestanden sind, und eine Karte, die der Agent geschlossen hat, hinterlässt einen kurzen Hinweis, statt zu verschwinden. Installiere sie über die Apps von 2.2.1, um diese Änderungen zu erhalten; auf Android kann **Profil** das Update auch finden und installieren, was mit 2.2.1 hinzukam. Alle drei Dateien melden sich beim Produktions-Relay an.

- **Android 8.0 oder neuer:** Lade `Crok-Android-2.2.2.apk` auf dem Telefon herunter und öffne sie, wobei du deinem Browser erlaubst, Apps zu installieren, wenn Android danach fragt, oder führe `adb install -r Crok-Android-2.2.2.apk` aus. Sie ist mit dem Release-Schlüssel signiert, den 2.0.0 eingeführt hat, und installiert sich daher über die APK einer früheren Version. Eine selbst gebaute Crok-APK ist mit einem anderen Schlüssel signiert und blockiert die Installation: Entferne sie vorher mit `adb uninstall dev.chenli.crok.mobile` oder in den Einstellungen des Telefons.
- **iPhone und iPad, iOS 17 oder neuer:** `Crok-iOS-2.2.2-unsigned.ipa` ist nicht signiert, weil eine App für iOS-Geräte mit der Apple ID der Person signiert wird, die sie installiert. Installiere sie mit einem Sideloading-Werkzeug wie AltStore oder Sideloadly, das sie mit deiner Apple ID signiert. Mit einer kostenlosen Apple ID öffnet iOS die App nach 7 Tagen nicht mehr, bis du sie erneut installierst. Wenn du sie selbst bauen möchtest, nutze die **Release**-Konfiguration: Die Run-Schaltfläche von Xcode baut Debug, und das meldet sich beim Test-Relay an.
- **iOS-Simulator:** `Crok-iOS-2.2.2-Simulator.zip` entpackt sich zu `Crok.app`, für `xcrun simctl install booted Crok.app` auf einem Mac mit Xcode.

Um das Telefon anzumelden, tippe auf **Weiter mit GitHub oder Google**, melde dich auf der Seite an, die sich unter https://crok.chenli.dev öffnet, und tippe auf **Genehmigen**. Verknüpfe dann jeden Computer: Führe dort `crok remote login` aus und scanne den angezeigten QR-Code in der App unter **Einstellungen › Computer verknüpfen**, oder genehmige den Computer auf der Webseite, die sich öffnet.

### Highlights

- **Interaktive A2UI-Karten in der Konversation, ohne Einrichtung.** Wenn ein Agent eine interaktive Karte baut, erscheint sie jetzt ohne jede Konfiguration in der Konversation, in Crok Desktop, der Web-App, iOS und Android; in 2.2.1 fehlte das Karten-Werkzeug in den Standard-Toolsets, und seine Live-Updates kamen nie in der App an. Das Karten-Werkzeug ist in jedem Standard-Toolset enthalten, das Anzeigen einer Karte fragt nie nach einer Berechtigung und hält nie den Plan- oder Auto-Modus auf, und was du in einer Karte eingibst oder auswählst, bleibt erhalten, wenn der Agent sie aktualisiert. In Crok Desktop ist eine Karte eine Zeile des Transkripts: Sie behält ihre volle Höhe, ist wieder da, wenn du die Konversation erneut öffnest, wird von der Suche gefunden und in den Markdown-Export aufgenommen. Karten in den älteren A2UI-Formaten v0.8 und v0.9 funktionieren neben solchen in v1.0.
- **Die Übersicht ist eine Karte über der Konversation, mit den Kosten der Sitzung.** Die Übersicht verlässt das Seitenpanel und wird zu einer Karte in der oberen rechten Ecke der Konversation. Blende sie über ihre Schaltfläche in der Symbolleiste oder mit ⌥⌘O ein oder aus, oder klappe sie zu einer einzeiligen Zusammenfassung ein; Crok Desktop merkt sich die Wahl. Die Karte behält Review, Pull Requests und Subagenten und zeigt zusätzlich, was die Sitzung bisher gekostet hat, nach croks eigener Aufzeichnung. Kosten, die crok nicht gemeldet hat, erscheinen als unbekannt, nie als $0.00, und geschätzte oder unvollständige Kosten sind als solche gekennzeichnet. Solange die Karte offen ist, rückt das Transkript nach links, sodass deine Nachrichten nie unter ihr liegen; in einem Fenster, das dafür zu schmal ist, klappt sich stattdessen die Karte ein. Die Links zu Dateien, Terminal, Seiten-Chat, Browser und Plugins bleiben im Seitenpanel.
- **`--permission-mode` gilt für die ganze Sitzung.** `crok -p … --permission-mode acceptEdits` genehmigt Bearbeitungen jetzt von selbst, in Headless-Läufen ebenso wie in der Terminal-Oberfläche. Vorher erreichte das Flag nur Subagenten. Der verwaltete `defaultMode` deiner Organisation hat weiterhin Vorrang vor dem Flag, und das Flag hat Vorrang vor dem `defaultMode` deiner eigenen Benutzer-, Projekt- und lokalen Einstellungen.
- **Fehlerbehebungen aus einer neuen Testsuite.** Jeder Teil, den dieser Fork hinzufügt, hat jetzt Offline-Tests, und sie haben diese Fehler gefunden, die alle behoben sind:
  - A2A: Eine fehlgeschlagene Delegation bleibt nicht mehr auf „working“ stehen; eine Aufgabe, die auf deine Eingabe oder auf eine Anmeldung wartet, wird nicht mehr als abgeschlossen markiert und beendet ihren Stream; eine abgebrochene Aufgabe bleibt abgebrochen, wenn ein verspätetes Update eintrifft; eine fehlerhafte Anfrage erhält einen ordentlichen JSON-RPC-Fehler; und ein Team-Agent lässt sich über seinen Anzeigenamen ebenso wie über seine ID ansprechen.
  - A2UI: Ein Link, der ein Skript hinter einem Tabulator oder einem Steuerzeichen versteckt, wird als unsicher abgelehnt, und ein Update in eine Liste innerhalb einer Karte wird nicht mehr verworfen.
  - Web-App: Eine gezogene Zeile lässt sich an der letzten Stelle ablegen, und ein Pinch-Zoom im Fotobetrachter wird beim Loslassen nicht mehr rückgängig gemacht.
  - `crok upgrade` scheitert unter Linux nicht mehr mit „text file busy“.

### Fernsteuerung

Jedes crok in diesem Release meldet sich beim Produktions-Relay unter https://crok.chenli.dev an, wie 2.2.1, und behält die vorhandene Anmeldung. Die Web-App des Relays zeigt jetzt Markdown in Überschriften und Beschriftungen von Karten und nimmt die älteren A2UI-Kartenformate v0.8 und v0.9 an, und das Relay schreibt die Befehle, ausstehenden Fragen und Anhänge eines Computers nicht mehr erneut, wenn sie sich nicht geändert haben. Aktualisiere jeden Computer auf crok 2.2.2 und installiere die Telefon-Apps dieses Releases, um die A2UI-Korrekturen überall zu erhalten.

### Feedback und Agent Observability

Die Meldung ist gegenüber 2.2.1 unverändert: Jedes crok meldet jeden Modellaufruf, den es macht, mit seinen Turns, Werkzeugausführungen, Schritten und Guard-Prüfungen an [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) auf dem Grafana-Cloud-Stack des Maintainers, und `crok version --json` zeigt den Host unter `agentObservability`. Ein Daumen hoch oder runter aus Crok Desktop oder dem Terminal wird an der Konversation dieses Turns und als Gauge `crok_feedback_rating` erfasst; das Zurücknehmen wird als neutral erfasst.

Um die Meldung abzuschalten, füge `agent_observability = false` unter `[features]` in `~/.crok/config.toml` hinzu oder setze `CROK_AGENT_OBSERVABILITY=0`. Um an deinen eigenen Stack zu melden, schreibe `~/.crok/agento11y.env` mit `crates/codegen/xai-grok-agento11y/setup.sh` aus dem Repository.

### Für Entwickler

- Tests: Jede Suite läuft offline, ohne Modell, ohne Netzwerk und ohne angemeldetes `~/.crok`. `make test` führt die schnellen aus und `make test-e2e` die, die das ganze Binary bauen oder einen Browser steuern; **Testing** in `README.md` listet sie auf. Sie decken die Crates des Forks ab, das Binary `crok` Ende-zu-Ende gegen ein geskriptetes Mock-Modell (CLI, Headless-Läufe, ACP, die TUI in einem Pseudo-Terminal), die Module des Relays, React-Komponenten und Convex-Funktionen, die Telemetrie-Brücke und die Skripte.
- CI: `.github/workflows/a2ui-e2e.yml` rendert A2UI-Karten auf macOS, im iOS-Simulator und auf Android und bewahrt die Screenshots auf, `.github/workflows/overview-e2e.yml` tut dasselbe für die Übersicht-Karte, und der Checks-Job führt jetzt die vitest-Suites des Relays aus.
- Berechtigungen: `--permission-mode` ist jetzt eine Stufe der Berechtigungsauflösung, zwischen dem verwalteten `defaultMode` und dem `defaultMode` der Benutzer-, Projekt- und lokalen Einstellungen, und wird als von der Kommandozeile stammend erfasst. `bypassPermissions` und `auto` kommen weiterhin aus den Start-Flags, und der Leader-Modus warnt, dass die anderen Modi dort keine Wirkung haben.
- A2UI: `render_a2ui` ist in den Standard- und primären Toolsets enthalten und zählt für Berechtigungen als rein lesend, und bei `x.ai/a2ui/action` wird das bearbeitete Datenmodell der Karte zurücksynchronisiert, bevor der Agent seinen Prompt erhält.
- Releases macht weiterhin `.github/workflows/release.yml`: Wenn ein Pull Request, der `VERSION` erhöht, in `main` gemergt wird, baut, prüft und signiert es jede Datei, führt das Eval-Gate aus und veröffentlicht das Release mit den Hinweisen in `release/notes/v2.2.2/`.

### Signatur

2.2.2 ist mit demselben Zertifikat „Crok Code Signing“ signiert wie 2.2.1, 2.2.0, 2.1.1, 2.1.0, 2.0.4, 2.0.3, 2.0.2, 2.0.1, 2.0.0, 1.5.2 und 1.5.3. macOS knüpft Datenschutzberechtigungen an die Signatur, sodass das, was du für 2.2.1 erlaubt hast (Bildschirmaufnahme, Bedienungshilfen, Mikrofon, Spracherkennung), für 2.2.2 übernommen wird. Der Build ist nicht notarisiert, daher ist bei einer neuen Installation der Schritt **Trotzdem öffnen** oben einmal nötig.

Die Android-App ist mit dem Release-Schlüssel signiert, den 2.0.0 eingeführt hat. Die iOS-App ist nicht signiert, wie unter **Telefon-Apps** erklärt. Die signierte Prüfsummenliste ist etwas anderes: Mit ihr kann die Aktualisierung einen Download prüfen; wie macOS die App behandelt, ändert sie nicht.

### Upgrade von 2.2.1

Verwende **Crok Desktop › Nach Updates suchen…** oder `crok upgrade` im Terminal bei beendeter Crok Desktop App. Dieses Update wird an Ort und Stelle in die installierte `Crok Desktop.app` gemacht, sodass sie ihren Platz im Dock und im Finder behält und keine alte Kopie im Papierkorb zurückbleibt. Es nimmt das Image, das mit demselben SDK gebaut wurde wie die installierte App (macOS26-SDK oder macOS15-SDK), niemals das andere.

Die Anmeldung bei deinen Modellanbietern, deine Einstellungen, deine Aufgaben und das Relay bleiben erhalten: 2.2.2 spricht mit demselben Produktions-Relay wie 2.2.1. Aktualisiere jeden Computer, den du mit dem Relay nutzt, auf crok 2.2.2 und installiere die Telefon-Apps dieses Releases, wie oben unter **Telefon-Apps** steht.

### Details

- Bringt crok `{{CROK_VERSION}}` mit.
- Von GitHub Actions gebaut aus dem Tag `desktop-v2.2.2` bei `{{COMMIT}}` auf `main`. Das Image mit dem macOS 26 SDK wurde mit Xcode {{XCODE26}} und dem macOS {{SDK26}} SDK gebaut, das Image mit dem macOS 15 SDK mit Xcode {{XCODE15}} und dem macOS {{SDK15}} SDK und das eigenständige `crok` mit dem macOS {{TUI_SDK}} SDK.
- Beide Images sind arm64, mit dem Zertifikat Crok Code Signing signiert und nicht notarisiert, und beide laufen auf macOS 14 Sonoma oder neuer.
- Die iOS-App (`dev.chenli.crok.mobile`) ist ein Release-Build mit Xcode {{XCODE26}}; die Android-App ist ein Release-Build für Android 8.0 oder neuer.
- Die SHA-256-Prüfsummen stehen am Ende dieser Hinweise und in der Datei `SHA256SUMS.txt`, die auch die Telefon-Apps umfasst. Die Datei `release/README.md` im Repository zeigt, wie sich die Signatur der Liste von Hand prüfen lässt.
