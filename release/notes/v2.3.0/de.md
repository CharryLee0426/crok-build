Crok 2.3.0 ist die erste Version für Windows und Linux zusätzlich zum Mac. Crok Desktop gibt es jetzt auch als Windows-App mit den Funktionen der macOS-App, die Terminaloberfläche `crok` läuft unter Linux und unter Windows mit PowerShell, und `crok upgrade` aktualisiert sie alle. Auf dem Mac wird die Antwort eines Subagenten als Markdown angezeigt und öffnet sich sofort, die Kosten der Sitzung laufen mit, während Subagenten arbeiten, und ein Webbild in einer A2UI-Karte wartet auf einen Klick, bevor es geladen wird. Die Web-App hat eine Online-Dokumentation in sechs Sprachen, und alle Clients zeigen den Standardagenten als `crok-build` an.

Diese Version wird von GitHub Actions gebaut und veröffentlicht, sobald ihr Pull Request gemergt ist, wie schon 2.2.2.

### Installation auf dem Mac

1. Lade das Disk-Image für deine macOS-Version herunter und öffne es. Die Tabelle unter **Welches Disk-Image du herunterladen solltest** sagt, welches.
2. Ziehe **Crok Desktop** auf **Programme**.
3. Öffne Crok Desktop aus Programme. Dieser Build ist nicht notarisiert, deshalb meldet macOS beim ersten Mal, dass es die App nicht überprüfen kann: Klicke auf **Fertig**, öffne **Systemeinstellungen › Datenschutz & Sicherheit**, klicke neben der Meldung zu Crok Desktop auf **Dennoch öffnen** und bestätige. Das ist nur einmal nötig.
4. Melde dich unter **Einstellungen › Accounts** mit OpenRouter, OpenAI Codex, einem Anthropic-API-Schlüssel, einem DeepSeek-API-Schlüssel, einem Meta-Model-API-Schlüssel oder einem GLM-Coding-Plan-Schlüssel an.

Erfordert macOS 14 Sonoma oder neuer auf Apple Silicon (M1 oder neuer).

### Welches Disk-Image du herunterladen solltest

Beide Images sind Crok Desktop 2.3.0 und haben dieselben Funktionen. Sie unterscheiden sich nur im macOS-SDK, mit dem sie gebaut wurden, und das entscheidet, ob das Fenster Apples Liquid Glass verwendet:

| Disk-Image | Gebaut mit | Für | Titelleiste |
| --- | --- | --- | --- |
| `Crok-Desktop-2.3.0-arm64-macOS26-SDK.dmg` | macOS-{{SDK26}}-SDK | macOS 26 und neuer | Liquid Glass |
| `Crok-Desktop-2.3.0-arm64-macOS15-SDK.dmg` | macOS-{{SDK15}}-SDK | macOS 14 und 15 | Milchglas-Unschärfe im Fenster |

Unter macOS 26 und neuer nimm das Image mit dem macOS-26-SDK für die Liquid-Glass-Titelleiste. Unter macOS 14 oder 15 nimm das Image mit dem macOS-15-SDK. Es läuft auch auf neueren Versionen; wenn du nicht weißt, welches macOS du hast, ist es die sichere Wahl.

`crok-2.3.0-aarch64-apple-darwin.tar.gz` ist die Terminaloberfläche `crok` allein, für einen Mac, auf dem du die App nicht willst: Entpacke sie und lege `crok` in deinen `PATH`. `SHA256SUMS.txt` listet den SHA-256 jedes Downloads, und `SHA256SUMS.txt.sig` ist die Signatur dieser Liste, die der Updater prüft.

### Installation unter Windows

Crok Desktop für Windows läuft auf 64-Bit-Windows 10 und 11 und gibt es in zwei Formen:

- `Crok-Desktop-2.3.0-x64-Windows-Setup.exe` installiert die App für den aktuellen Benutzer ohne Administratorrechte, legt Verknüpfungen im Startmenü und auf dem Desktop an und öffnet die App am Ende.
- `Crok-Desktop-2.3.0-x64-Windows.zip` ist dieselbe App ohne Installationsprogramm: Entpacke sie an einen beliebigen Ort und starte `Crok Desktop.exe`.

Die App enthält `crok.exe`, es muss also nichts weiter installiert werden. Melde dich wie auf dem Mac unter **Einstellungen › Accounts** an. Die App hat keine Codesignatur, daher kann Microsoft Defender SmartScreen den ersten Start mit **Der Computer wurde durch Windows geschützt** anhalten: Klicke auf **Weitere Informationen** und dann auf **Trotzdem ausführen**.

Sie hat die Unterhaltung, Karten, Slash-Befehle, Sheets, die Übersichtskarte, die Einstellungen und die Fernsteuerung der macOS-App, in allen sechs Oberflächensprachen. Das Terminal in der Seitenleiste nutzt PowerShell 7 (`pwsh`), wenn es installiert ist, sonst Windows PowerShell; **Einstellungen › Crok › Terminal-Shell** oder `CROK_SHELL` wählen eine andere Shell. Um crok auch in einem Terminal zu nutzen, klicke neben **Einstellungen › Crok › Befehlszeilenwerkzeug** auf **Installieren**; das fügt die `crok.exe` der App deinem Benutzer-`PATH` hinzu. Einige Meldungen von Slash-Befehlen und manche Zeilen der Diagnose und der Nutzung sind noch auf Englisch.

`crok-2.3.0-x86_64-pc-windows-msvc.zip` ist die Terminaloberfläche allein: Entpacke sie und lege `crok.exe` in deinen `PATH`. Unter Windows nutzen ihr Shell-Werkzeug und ihre Terminals PowerShell.

### Installation unter Linux

`crok-2.3.0-x86_64-unknown-linux-gnu.tar.gz` (gebaut gegen glibc {{LINUX_GLIBC_X86_64}}) und `crok-2.3.0-aarch64-unknown-linux-gnu.tar.gz` (glibc {{LINUX_GLIBC_AARCH64}}) enthalten die Terminaloberfläche `crok` für Linux mit dieser glibc oder neuer. Entpacke das Archiv für deinen Rechner und lege `crok` in deinen `PATH`.

### Telefon-Apps

Die Crok-App für iPhone und Android hat in dieser Version keine neuen Funktionen; beide tragen die Version `2.3.0`, passend zu deinen Computern. Installiere sie bei Bedarf über die von 2.2.2; unter Android kann **Profil** das Update auch finden und installieren. Alle drei Dateien melden sich beim Produktions-Relay an.

- **Android 8.0 oder neuer:** Lade `Crok-Android-2.3.0.apk` auf dem Telefon herunter und öffne sie, oder führe `adb install -r Crok-Android-2.3.0.apk` aus. Sie ist mit dem Release-Schlüssel signiert, den 2.0.0 eingeführt hat, und installiert sich daher über die APK einer früheren Version. Eine selbst gebaute Crok-APK blockiert die Installation: Entferne sie zuerst mit `adb uninstall dev.chenli.crok.mobile`.
- **iPhone und iPad, iOS 17 oder neuer:** `Crok-iOS-2.3.0-unsigned.ipa` ist nicht signiert, weil eine App für iOS-Geräte mit der Apple-ID der Person signiert wird, die sie installiert. Installiere sie mit einem Sideloading-Werkzeug wie AltStore oder Sideloadly.
- **iOS-Simulator:** `Crok-iOS-2.3.0-Simulator.zip` entpackt sich zu `Crok.app`, für `xcrun simctl install booted Crok.app` auf einem Mac mit Xcode.

Um das Telefon anzumelden, tippe auf **Mit GitHub oder Google fortfahren**, melde dich auf der Seite an, die sich unter https://crok.chenli.dev öffnet, und tippe auf **Genehmigen**. Verknüpfe dann jeden Computer: Führe dort `crok remote login` aus und scanne den angezeigten QR-Code in der App unter **Einstellungen › Computer verknüpfen**.

### Highlights

- **Crok Desktop für Windows.** Eine Portierung der macOS-App, beschrieben unter **Installation unter Windows**. Seit der letzten Vorschau zeigt sie auch die Antworten von Subagenten als Markdown, rechnet ihre Ausgaben in die Kosten ein, lädt A2UI-Webbilder auf einen Klick, begrüßt dich wie der Mac in Schreibschrift, und ihre Panels, Sheets, Einstellungen und Menüs sind übersetzt.
- **Die Terminaloberfläche unter Linux und Windows.** Unter Windows führen crok's Shell-Werkzeug und Terminals PowerShell 7 oder Windows PowerShell aus, und `CROK_SHELL` wählt auf jedem System eine beliebige Shell. `crok upgrade` kennt die Linux-Archive, das Windows-Zip und den Installationsordner der Windows-App.
- **Antworten von Subagenten als Markdown, sofort geöffnet.** Die Antwort eines fertigen Subagenten wird wie eine normale Antwort dargestellt (Überschriften, Listen, Tabellen, Formeln, Code mit Kopieren) in der Übersichtskarte und im Subagenten-Panel, und ein neues Sheet zeigt sie vollständig, auch aus dem Aufgaben-Sheet. Die Zeile eines fertigen Subagenten zeigt seine Antwort sofort, ohne crok erneut zu fragen. Ein Fehler oder Abbruchgrund bleibt reiner Text.
- **Ausgaben von Subagenten zählen, während sie arbeiten.** Ein laufender Subagent meldet seinem übergeordneten Agenten alle zwei Sekunden, was er ausgegeben hat. So laufen die Nutzung der Sitzung, die Statuszeile und die Kosten der Übersichtskarte mit, während Subagenten arbeiten, statt am Ende zu springen. Wenn die Abrechnung unvollständig sein kann, zeigen die Kosten das sicher Ausgegebene als Untergrenze. Die Sitzungsnutzung nennt, wie viele Subagenten ihre Summen enthalten.
- **A2UI-Webbilder warten auf einen Klick.** Ein Bild unter einer Webadresse in einer A2UI-Karte wird nicht mehr geladen, sobald die Karte erscheint; das verriet dem Server, wann und von wo die Karte gelesen wurde. Es zeigt einen Platzhalter mit dem Hostnamen und lädt auf einen Klick, wie Bilder in Antworten. Bilder in der Karte selbst oder auf deinem Computer erscheinen sofort, und eine unlesbare Adresse zeigt **Bild nicht verfügbar**.
- **Online-Dokumentation.** Alle Crok-Build-Anleitungen stehen unter https://crok.chenli.dev/docs auf Englisch, 简体中文, 日本語, Spanisch, Französisch und Deutsch, mit Suche, Screenshots jedes Clients und Sprachwechsel. **Online-Dokumentation** im Anleitungsfenster, `/docs web` in der TUI und beide Desktop-Apps öffnen sie in deiner Oberflächensprache, bei der Anleitung auf dem Bildschirm.
- **Der Standardagent heißt `crok-build`.** Die Build-Agenten behalten ihre IDs (`grok-build`, `grok-build-plan` usw.) in `config.toml`, Sitzungen und dem Protokoll und werden in der TUI, beiden Desktop-Apps, dem Aufgaben-Board und den Antworten als `crok-build` angezeigt. Beide Namen werden als Eingabe akzeptiert.

### Fernsteuerung

Jedes crok dieser Version meldet sich beim Produktions-Relay unter https://crok.chenli.dev an und behält seine bestehende Anmeldung. Crok Desktop für Windows verknüpft sich wie die Mac-App mit dem Relay. Die Web-App bekommt die Online-Dokumentation und zeigt ihre Version als 2.3.0.

### Feedback und Agent Observability

Die Berichte sind gegenüber 2.2.2 unverändert: Jedes crok auf jedem System meldet jeden Modellaufruf an [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) im Grafana-Cloud-Stack des Maintainers, und `crok version --json` zeigt den Host unter `agentObservability`. Ein Daumen hoch oder runter wird als Messwert `crok_feedback_rating` erfasst.

Um die Berichte abzuschalten, füge `agent_observability = false` unter `[features]` in `~/.crok/config.toml` hinzu oder setze `CROK_AGENT_OBSERVABILITY=0`.

### Für Entwickler

- Die CI bekommt TUI-Jobs unter Linux x86_64 und aarch64 und unter Windows mit PowerShell sowie einen Windows-Desktop-Job (Typprüfung, Unit-, Komponenten-, End-to-End- und Paketierungstests); **All builds** verlangt sie.
- Crok Desktop für Windows liegt in `desktop/windows` (Electron, React und TypeScript). Seine Texte kommen aus dem Katalog der macOS-App, und `make test-desktop-windows` führt seine Testsuiten aus.
- `x.ai/session/usage` rechnet die Berichte laufender Subagenten in die Summen der Sitzung ein und liefert `costUsdTicksAtLeast`, wenn eine Abrechnung zu niedrig ausfallen kann.
- `VERSION` ist die einzige Versionsnummer: Die Web-App, iOS und Android tragen sie jetzt auch, und `release/set-version.sh` schreibt jede Kopie.
- Releases erstellt wie bisher `.github/workflows/release.yml`, jetzt mit Linux- und Windows-Builds und mit den Notizen in `release/notes/v2.3.0/`.

### Signatur

Die Mac-Dateien von 2.3.0 sind mit demselben Zertifikat „Crok Code Signing“ signiert wie 2.2.2 und jede Version bis zurück zu 1.5.2. Was du 2.2.2 erlaubt hast (Bildschirmaufnahme, Bedienungshilfen, Mikrofon, Spracherkennung), bleibt daher erhalten. Der Build ist nicht notarisiert, deshalb braucht eine Neuinstallation einmal den Schritt **Dennoch öffnen** von oben.

Die Windows- und Linux-Dateien haben keine Codesignatur. Wie alle anderen Dateien sind sie durch `SHA256SUMS.txt` und dessen Signatur abgedeckt, die `crok upgrade` prüft. Die Android-App ist mit dem Release-Schlüssel signiert, den 2.0.0 eingeführt hat, und die iOS-App ist nicht signiert, wie **Telefon-Apps** erklärt.

### Aktualisieren von 2.2.2

Auf dem Mac nutze **Crok Desktop › Nach Updates suchen…** oder `crok upgrade` in einem Terminal, während Crok Desktop beendet ist. Das Update erfolgt an Ort und Stelle und nimmt das Image, das mit demselben SDK wie die installierte App gebaut wurde. Die Anmeldung bei deinen Modellanbietern, Einstellungen, Aufgaben und das Relay bleiben erhalten.

Unter Windows und Linux gibt es nichts zu aktualisieren: Installiere wie oben beschrieben. Spätere Versionen aktualisierst du in der Windows-App über **Hilfe › Nach Updates suchen…** und ein eigenständiges `crok` mit `crok upgrade`.

### Details

- Enthält crok `{{CROK_VERSION}}`.
- Von GitHub Actions gebaut aus dem Tag `desktop-v2.3.0` bei `{{COMMIT}}` auf `main`. Das Image mit dem macOS-26-SDK wurde mit Xcode {{XCODE26}} gegen das macOS-{{SDK26}}-SDK gebaut, das mit dem macOS-15-SDK mit Xcode {{XCODE15}} gegen das macOS-{{SDK15}}-SDK, und das eigenständige `crok` gegen das macOS-{{TUI_SDK}}-SDK.
- Crok Desktop für Windows läuft auf Electron {{WINDOWS_ELECTRON}} und ist für x64 gebaut.
- Die iOS-App (`dev.chenli.crok.mobile`) ist ein Release-Build mit Xcode {{XCODE26}}; die Android-App ist ein Release-Build für Android 8.0 oder neuer.
- Die SHA-256-Prüfsummen stehen am Ende dieser Notizen und in `SHA256SUMS.txt`. `release/README.md` im Repository zeigt, wie man die Signatur der Liste von Hand prüft.
