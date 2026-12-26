Crok 2.4.0 bündelt Fragen, Freigabeanfragen und fertige Ergebnisse im Posteingang. Du kannst deinen Mac in Echtzeit steuern und unter Windows leichter zwischen Modellen und Git-Branches wechseln.

### Highlights

- Gib im Vollbildterminal `/inbox` ein oder öffne den Posteingang in Crok Desktop. Zuerst erscheinen offene Anfragen, danach Fehler und ungelesene Ergebnisse. Laufende Sitzungen erhöhen den Zähler nicht. Öffne die ursprüngliche Sitzung, um zu antworten oder eine Aktion freizugeben.
- Wenn die Sitzung Subagenten unterstützt, gib nach `/coordinate` dein Ziel ein, um unabhängige Aufgaben zu verteilen. Mit `/coordinate status` siehst du den gespeicherten Fortschritt der untergeordneten Sitzungen ohne Modellaufruf.
- Unter macOS zeigt `/computer-use mode guide` Hinweise auf dem Bildschirm. Die Desktop-App arbeitet standardmäßig im Hintergrund, das Terminal simuliert Aktionen. Die direkte Steuerung von Maus und Tastatur erfordert deine Zustimmung. Du kannst die Aufnahme auf eine App beschränken.
- Mit Gemini Live oder OpenAI Realtime kannst du in Crok Desktop sprechen oder im Terminal schreiben. Die Bildschirmfreigabe bleibt beim Sitzungswechsel aktiv. Beende sie mit `/computer-use stop`. Häufige Befehle wie Scrollen lassen sich lokal ausführen.
- Unter Windows kannst du im Eingabebereich Modelle suchen, Git-Branches wechseln und den Git-Graphen öffnen. Mit `/trace` siehst du den Ablauf einer Aufgabe. Die Übersicht aktualisiert die Kosten der Aufgabe und ihrer Subagenten während der Arbeit. In beiden Desktop-Apps blockieren Aufgaben auf anderen Computern kein bereitstehendes Update mehr.

### Installation auf dem Mac

1. Lade das Disk-Image für deine macOS-Version herunter und öffne es. Die Tabelle unter **Welches Disk-Image du herunterladen solltest** sagt, welches.
2. Ziehe **Crok Desktop** auf **Programme**.
3. Öffne Crok Desktop aus Programme. Dieser Build ist nicht notarisiert, deshalb meldet macOS beim ersten Mal, dass es die App nicht überprüfen kann: Klicke auf **Fertig**, öffne **Systemeinstellungen › Datenschutz & Sicherheit**, klicke neben der Meldung zu Crok Desktop auf **Dennoch öffnen** und bestätige. Das ist nur einmal nötig.
4. Melde dich unter **Einstellungen › Accounts** mit OpenRouter, OpenAI Codex, einem Anthropic-API-Schlüssel, einem DeepSeek-API-Schlüssel, einem Meta-Model-API-Schlüssel oder einem GLM-Coding-Plan-Schlüssel an.

Erfordert macOS 14 Sonoma oder neuer auf Apple Silicon (M1 oder neuer).

### Welches Disk-Image du herunterladen solltest

Beide Images sind Crok Desktop 2.4.0 und haben dieselben Funktionen. Sie unterscheiden sich nur im macOS-SDK, mit dem sie gebaut wurden, und das entscheidet, ob das Fenster Apples Liquid Glass verwendet:

| Disk-Image | Gebaut mit | Für | Titelleiste |
| --- | --- | --- | --- |
| `Crok-Desktop-2.4.0-arm64-macOS26-SDK.dmg` | macOS-{{SDK26}}-SDK | macOS 26 und neuer | Liquid Glass |
| `Crok-Desktop-2.4.0-arm64-macOS15-SDK.dmg` | macOS-{{SDK15}}-SDK | macOS 14 und 15 | Milchglas-Unschärfe im Fenster |

Unter macOS 26 und neuer nimm das Image mit dem macOS-26-SDK für die Liquid-Glass-Titelleiste. Unter macOS 14 oder 15 nimm das Image mit dem macOS-15-SDK. Es läuft auch auf neueren Versionen; wenn du nicht weißt, welches macOS du hast, ist es die sichere Wahl.

`crok-2.4.0-aarch64-apple-darwin.tar.gz` ist die Terminaloberfläche `crok` allein, für einen Mac, auf dem du die App nicht willst: Entpacke sie und lege `crok` in deinen `PATH`. `SHA256SUMS.txt` listet den SHA-256 jedes Downloads, und `SHA256SUMS.txt.sig` ist die Signatur dieser Liste, die der Updater prüft.

### Installation unter Windows

Crok Desktop für Windows läuft auf 64-Bit-Windows 10 und 11 und gibt es in zwei Formen:

- `Crok-Desktop-2.4.0-x64-Windows-Setup.exe` installiert die App für den aktuellen Benutzer ohne Administratorrechte, legt Verknüpfungen im Startmenü und auf dem Desktop an und öffnet die App am Ende.
- `Crok-Desktop-2.4.0-x64-Windows.zip` ist dieselbe App ohne Installationsprogramm: Entpacke sie an einen beliebigen Ort und starte `Crok Desktop.exe`.

Die App enthält `crok.exe`, es muss also nichts weiter installiert werden. Melde dich wie auf dem Mac unter **Einstellungen › Accounts** an. Die App hat keine Codesignatur, daher kann Microsoft Defender SmartScreen den ersten Start mit **Der Computer wurde durch Windows geschützt** anhalten: Klicke auf **Weitere Informationen** und dann auf **Trotzdem ausführen**.

Sie hat die Unterhaltung, Karten, Slash-Befehle, Sheets, die Übersichtskarte, die Einstellungen und die Fernsteuerung der macOS-App, in allen sechs Oberflächensprachen. Das Terminal in der Seitenleiste nutzt PowerShell 7 (`pwsh`), wenn es installiert ist, sonst Windows PowerShell; **Einstellungen › Crok › Terminal-Shell** oder `CROK_SHELL` wählen eine andere Shell. Um crok auch in einem Terminal zu nutzen, klicke neben **Einstellungen › Crok › Befehlszeilenwerkzeug** auf **Installieren**; das fügt die `crok.exe` der App deinem Benutzer-`PATH` hinzu. Einige Meldungen von Slash-Befehlen und manche Zeilen der Diagnose und der Nutzung sind noch auf Englisch.

`crok-2.4.0-x86_64-pc-windows-msvc.zip` ist die Terminaloberfläche allein: Entpacke sie und lege `crok.exe` in deinen `PATH`. Unter Windows nutzen ihr Shell-Werkzeug und ihre Terminals PowerShell.

### Installation unter Linux

`crok-2.4.0-x86_64-unknown-linux-gnu.tar.gz` (gebaut gegen glibc {{LINUX_GLIBC_X86_64}}) und `crok-2.4.0-aarch64-unknown-linux-gnu.tar.gz` (glibc {{LINUX_GLIBC_AARCH64}}) enthalten die Terminaloberfläche `crok` für Linux mit dieser glibc oder neuer. Entpacke das Archiv für deinen Rechner und lege `crok` in deinen `PATH`.

### Telefon-Apps

Öffne unter iOS, Android und im Web den Posteingang in der Sitzungsliste, um die Arbeit auf allen verbundenen Computern zu sehen. Die nächste Prüfung öffnet den Eintrag mit der höchsten Priorität.

- **Android 8.0 oder neuer:** Lade `Crok-Android-2.4.0.apk` auf dem Telefon herunter und öffne sie, oder führe `adb install -r Crok-Android-2.4.0.apk` aus. Sie ist mit dem Release-Schlüssel signiert, den 2.0.0 eingeführt hat, und installiert sich daher über die APK einer früheren Version. Eine selbst gebaute Crok-APK blockiert die Installation: Entferne sie zuerst mit `adb uninstall dev.chenli.crok.mobile`.
- **iPhone und iPad, iOS 17 oder neuer:** `Crok-iOS-2.4.0-unsigned.ipa` ist nicht signiert, weil eine App für iOS-Geräte mit der Apple-ID der Person signiert wird, die sie installiert. Installiere sie mit einem Sideloading-Werkzeug wie AltStore oder Sideloadly.
- **iOS-Simulator:** `Crok-iOS-2.4.0-Simulator.zip` entpackt sich zu `Crok.app`, für `xcrun simctl install booted Crok.app` auf einem Mac mit Xcode.

Um das Telefon anzumelden, tippe auf **Mit GitHub oder Google fortfahren**, melde dich auf der Seite an, die sich unter https://crok.chenli.dev öffnet, und tippe auf **Genehmigen**. Verknüpfe dann jeden Computer: Führe dort `crok remote login` aus und scanne den angezeigten QR-Code in der App unter **Einstellungen › Computer verknüpfen**.

### Feedback und Agent Observability

Windows meldet die Modellnutzung jetzt auch dann an [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) des Projektbetreibers, wenn Node im Systempfad fehlt. Mit `crok version --json` siehst du den Host unter `agentObservability`. Bewertungen werden als `crok_feedback_rating` erfasst.

Um die Berichte abzuschalten, füge `agent_observability = false` unter `[features]` in `~/.crok/config.toml` hinzu oder setze `CROK_AGENT_OBSERVABILITY=0`.

### Signatur

Die Mac-Dateien von 2.4.0 sind mit demselben Zertifikat „Crok Code Signing“ signiert wie 2.3.0 und jede Version bis zurück zu 1.5.2. Was du 2.3.0 erlaubt hast (Bildschirmaufnahme, Bedienungshilfen, Mikrofon, Spracherkennung), bleibt daher erhalten. Der Build ist nicht notarisiert, deshalb braucht eine Neuinstallation einmal den Schritt **Dennoch öffnen** von oben.

Die Windows- und Linux-Dateien haben keine Codesignatur. Wie alle anderen Dateien sind sie durch `SHA256SUMS.txt` und dessen Signatur abgedeckt, die `crok upgrade` prüft. Die Android-App ist mit dem Release-Schlüssel signiert, den 2.0.0 eingeführt hat, und die iOS-App ist nicht signiert, wie **Telefon-Apps** erklärt.

### Aktualisieren von 2.3.0

Auf dem Mac nutze **Crok Desktop › Nach Updates suchen…** oder `crok upgrade` in einem Terminal, während Crok Desktop beendet ist. Das Update erfolgt an Ort und Stelle und nimmt das Image, das mit demselben SDK wie die installierte App gebaut wurde. Die Anmeldung bei deinen Modellanbietern, Einstellungen, Aufgaben und das Relay bleiben erhalten.

Wähle unter Windows **Hilfe › Nach Updates suchen…**. Für die eigenständige Terminalversion unter Windows oder Linux führe `crok upgrade` aus.

### Details

- Enthält crok `{{CROK_VERSION}}`.
- Von GitHub Actions gebaut aus dem Tag `desktop-v2.4.0` bei `{{COMMIT}}` auf `main`. Das Image mit dem macOS-26-SDK wurde mit Xcode {{XCODE26}} gegen das macOS-{{SDK26}}-SDK gebaut, das mit dem macOS-15-SDK mit Xcode {{XCODE15}} gegen das macOS-{{SDK15}}-SDK, und das eigenständige `crok` gegen das macOS-{{TUI_SDK}}-SDK.
- Crok Desktop für Windows läuft auf Electron {{WINDOWS_ELECTRON}} und ist für x64 gebaut.
- Die iOS-App (`dev.chenli.crok.mobile`) ist ein Release-Build mit Xcode {{XCODE26}}; die Android-App ist ein Release-Build für Android 8.0 oder neuer.
- Die SHA-256-Prüfsummen stehen am Ende dieser Notizen und in `SHA256SUMS.txt`. `release/README.md` im Repository zeigt, wie man die Signatur der Liste von Hand prüft.
