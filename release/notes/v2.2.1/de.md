Crok Desktop 2.2.1 ist die native macOS-App dieses Forks. Sie bringt crok mit, die Agent-Laufzeit und die Terminal-Oberfläche `crok`, sodass nichts weiter zu installieren ist. Sie folgt auf 2.2.0, das auf Trace-Leistung, Zuverlässigkeit und Feinschliff ausgerichtet war. 2.2.1 bringt Google-A2A-Agententeams und native interaktive A2UI-v1.0-Oberflächen über Backend und alle Clients hinweg, ein neues Übersicht-Seitenpanel sowie Anbieter-Icons in Crok Desktop, integrierte GitHub-Releases-Updates auf Android und die Crok-Versionsanzeige, vollständige Handbücher sowie einen `/btw`-Bildflacker-Fix im Terminal.

Dieses Release wird von GitHub Actions gebaut und veröffentlicht, sobald sein Pull Request gemergt wurde, wie es bei 2.2.0 der Fall war.

### Installation

1. Lade das Disk-Image herunter, das zu deiner macOS-Version passt, und öffne es. Welches das ist, sagt die Tabelle unter **Welches Disk-Image du herunterladen solltest**.
2. Ziehe **Crok Desktop** auf **Programme**.
3. Öffne Crok Desktop aus Programme. Dieser Build ist nicht notarisiert, daher meldet macOS beim ersten Mal, dass es die App nicht verifizieren kann. Schließe die Meldung, öffne **Systemeinstellungen › Datenschutz & Sicherheit**, klicke neben der Meldung zu Crok Desktop auf **Trotzdem öffnen** und bestätige. Das ist nur einmal nötig.
4. Melde dich unter **Einstellungen › Accounts** an: mit OpenRouter, OpenAI Codex, einem Anthropic-API-Schlüssel, einem DeepSeek-API-Schlüssel, einem Meta-Model-API-Schlüssel oder einem Schlüssel für den GLM Coding Plan.

Erfordert macOS 14 Sonoma oder neuer auf Apple Silicon (M1 oder neuer).

### Welches Disk-Image du herunterladen solltest

Beide Images sind Crok Desktop 2.2.1 und enthalten dieselben Funktionen. Sie unterscheiden sich nur im macOS-SDK, gegen das sie gebaut wurden, und das entscheidet, ob die Fensterumrandung Apples Liquid Glass nutzt:

| Disk-Image | Gebaut gegen | Verwende es auf | Titelleiste |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.1-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 und neuer | Liquid Glass |
| `Crok-Desktop-2.2.1-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 und 15 | Milchglasartige Unschärfe im Fenster |

Unter macOS 26 und neuer nimm für die Liquid-Glass-Titelleiste das Image mit dem macOS 26 SDK. Unter macOS 14 oder 15 nimm das Image mit dem macOS 15 SDK. Es läuft auch auf neueren Versionen, ist also die sichere Wahl, wenn du nicht weißt, welches macOS du hast. Das Eingabefeld wird in beiden Images gleich gezeichnet.

`crok-2.2.1-aarch64-apple-darwin.tar.gz` ist die Terminal-Oberfläche `crok` für sich allein, für einen Mac, auf dem du die App nicht haben möchtest: Entpacke das Archiv und lege `crok` in deinen `PATH`. Die Apps für Telefone sind unter **Telefon-Apps** beschrieben. `SHA256SUMS.txt` listet die SHA-256-Prüfsummen aller Downloads auf, und `SHA256SUMS.txt.sig` ist die Signatur dieser Liste, die die Aktualisierung prüft.

### Telefon-Apps

Die Crok-App für iPhone und Android verfolgt die Sitzungen deiner Computer, zeigt ihre Antworten, Berechtigungsanfragen, Fragen und interaktiven A2UI-Oberflächen und startet oder steuert Aufgaben von überall aus. Beide Telefon-Apps tragen die Release-Version `2.2.1` und rendern A2UI-v1.0-Oberflächen nativ (SwiftUI auf iOS, Jetpack Compose Material 3 auf Android). Die Android-App kann außerdem unter **Profil** auf GitHub Releases nach Updates suchen, die signierten Prüfsummen (`SHA256SUMS.txt` und `SHA256SUMS.txt.sig`) prüfen, lokalisierte Versionshinweise anzeigen und Updates direkt installieren. Installiere sie über die Apps von 2.2.0, um diese Funktionen zu erhalten. Alle drei Dateien melden sich beim Produktions-Relay an.

- **Android 8.0 oder neuer:** Lade `Crok-Android-2.2.1.apk` auf dem Telefon herunter und öffne sie, wobei du deinem Browser erlaubst, Apps zu installieren, wenn Android danach fragt, oder führe `adb install -r Crok-Android-2.2.1.apk` aus. Sie ist mit dem Release-Schlüssel signiert, den 2.0.0 eingeführt hat, und installiert sich daher über die APK einer früheren Version. Eine selbst gebaute Crok-APK ist mit einem anderen Schlüssel signiert und blockiert die Installation: Entferne sie vorher mit `adb uninstall dev.chenli.crok.mobile` oder in den Einstellungen des Telefons.
- **iPhone und iPad, iOS 17 oder neuer:** `Crok-iOS-2.2.1-unsigned.ipa` ist nicht signiert, weil eine App für iOS-Geräte mit der Apple ID der Person signiert wird, die sie installiert. Installiere sie mit einem Sideloading-Werkzeug wie AltStore oder Sideloadly, das sie mit deiner Apple ID signiert. Mit einer kostenlosen Apple ID öffnet iOS die App nach 7 Tagen nicht mehr, bis du sie erneut installierst. Wenn du sie selbst bauen möchtest, nutze die **Release**-Konfiguration: Die Run-Schaltfläche von Xcode baut Debug, und das meldet sich beim Test-Relay an.
- **iOS-Simulator:** `Crok-iOS-2.2.1-Simulator.zip` entpackt sich zu `Crok.app`, für `xcrun simctl install booted Crok.app` auf einem Mac mit Xcode.

Um das Telefon anzumelden, tippe auf **Weiter mit GitHub oder Google**, melde dich auf der Seite an, die sich unter https://crok.chenli.dev öffnet, und tippe auf **Genehmigen**. Verknüpfe dann jeden Computer: Führe dort `crok remote login` aus und scanne den angezeigten QR-Code in der App unter **Einstellungen › Computer verknüpfen**, oder genehmige den Computer auf der Webseite, die sich öffnet.

### Highlights

- **Google-A2A-Agententeams und A2UI v1.0 im Backend und in allen Clients.** Crok unterstützt jetzt Google A2A v0.3.0 (AgentCard-Erkennung, JSON-RPC- und HTTP+JSON-Client/Server, SSE-Streaming und einen hybriden Team-Manager für entfernte und lokale Agenten) sowie interaktive Google-A2UI-v1.0-Oberflächen. Agenten können entfernte und lokale Partner über `a2a_team` koordinieren und interaktive Oberflächen mit `render_a2ui` darstellen; die CLI erhält `crok a2a serve` und `crok a2a discover`. Native Renderer für den A2UI-v1.0-Basic-Catalog samt Aktionsübermittlung sind in Crok Desktop (mit A2A-Team-Inspektor), der Web-App, iOS und Android enthalten.
- **Übersicht-Seitenpanel in Crok Desktop.** Das rechte Seitenpanel öffnet sich nun im Tab **Übersicht** mit Arbeitsbereich-Kurzbefehlen, GitHub-Pull-Request-Status (CI-Checks, Review-Entscheidungen und Diff-Statistiken über die `gh`-CLI mit Fallback auf die öffentliche GitHub-REST-API) sowie laufenden und abgeschlossenen Subagenten mit direkter Inspektion, Stopp- und Nachrichtensteuerung plus Aktivitätspunkt.
- **Anbieter-Icons in Crok Desktop.** Modellauswahl, kompakte Sitzungszeile, Modell-Popover und das Modelle-Panel zeigen nun monochrome Vektor-Icons für OpenAI, Anthropic, xAI, Google, DeepSeek, Meta, Z.ai, OpenRouter, Mistral, Qwen, Moonshot und MiniMax (wobei OpenRouter-Modelle nach Möglichkeit dem eigentlichen Anbieter zugeordnet werden); das Gehirn-Symbol am Denkstufen-Auswahlfeld entfällt.
- **Eingebaute Update-Prüfung auf Android.** Unter **Profil** sucht Crok für Android jetzt in GitHub Releases nach neueren Versionen, prüft die Ed25519-Signatur von `SHA256SUMS.txt` sowie den SHA-256-Hash der APK, zeigt Hinweise in deiner Sprache an und startet den System-Installer.
- **Crok-Version in der TUI, `/btw`-Flacker-Fix und vollständige Handbücher.** Die Terminal-Oberfläche zeigt nun Croks eigene Release-Version (`2.2.1`) im Begrüßungsbanner, in `/session-info`, in der Statuszeile und in der CLI-Versionsausgabe (während `upstreamVersion` in `crok version --json` erhalten bleibt). Das Öffnen von `/btw` während einer laufenden Aufgabe lässt Inline-Bilder im Verlauf nicht mehr flackern. `/help` deckt den gesamten Befehlskatalog mit Alias-/Beschreibungssuche und Argumentauswahl ab, alle Benutzerhandbücher sind eingebettet, und `/btw`-Fragen zur Nutzung der Crok-TUI hängen kompakte Auszüge aus den lokalen Handbüchern an.

### Fernsteuerung

Jedes crok in diesem Release meldet sich beim Produktions-Relay unter https://crok.chenli.dev an, wie 2.2.0, und behält die vorhandene Anmeldung. Das Relay unterstützt jetzt A2UI-Oberflächenereignisse (`a2ui`) und interaktive Oberflächenaktionen (`a2ui_action` über `commands:sendA2uiAction`). Aktualisiere jeden Computer auf crok 2.2.1 und installiere die Telefon-Apps dieses Releases, um A2UI-Oberflächen aus der Ferne und den neuen Android-Updater zu nutzen.

### Feedback und Agent Observability

Die Meldung ist gegenüber 2.2.0 unverändert: Jedes crok meldet jeden Modellaufruf, den es macht, mit seinen Turns, Werkzeugausführungen, Schritten und Guard-Prüfungen an [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) auf dem Grafana-Cloud-Stack des Maintainers, und `crok version --json` zeigt den Host unter `agentObservability`. Ein Daumen hoch oder runter aus Crok Desktop oder dem Terminal wird an der Konversation dieses Turns und als Gauge `crok_feedback_rating` erfasst; das Zurücknehmen wird als neutral erfasst.

Um die Meldung abzuschalten, füge `agent_observability = false` unter `[features]` in `~/.crok/config.toml` hinzu oder setze `CROK_AGENT_OBSERVABILITY=0`. Um an deinen eigenen Stack zu melden, schreibe `~/.crok/agento11y.env` mit `crates/codegen/xai-grok-agento11y/setup.sh` aus dem Repository.

### Für Entwickler

- A2A und A2UI: Die neue Crate `xai-grok-a2a` implementiert A2A v0.3.0 und A2UI v1.0 (Oberflächenregister, RFC 6901 JSON Pointer, Basic-Catalog-Validierung und A2A-DataPart-Brücke); konfiguriert wird über `[a2a]` und `[a2ui]` in `~/.crok/config.toml`, ergänzt um die ACP-Erweiterungen `x.ai/a2ui/action` und `x.ai/a2a/status`.
- Relay-Schema: `relay/convex/schema.ts` ergänzt den Ereignistyp `a2ui` und den Befehlstyp `a2ui_action` (`commands:sendA2uiAction`); beide Erweiterungen sind abwärtskompatibel zu bestehenden Einträgen.
- Releases macht weiterhin `.github/workflows/release.yml`: Wenn ein Pull Request, der `VERSION` erhöht, in `main` gemergt wird, baut, prüft und signiert es jede Datei, führt das Eval-Gate aus und veröffentlicht das Release mit den Hinweisen in `release/notes/v2.2.1/`.

### Signatur

2.2.1 ist mit demselben Zertifikat „Crok Code Signing“ signiert wie 2.2.0, 2.1.1, 2.1.0, 2.0.4, 2.0.3, 2.0.2, 2.0.1, 2.0.0, 1.5.2 und 1.5.3. macOS knüpft Datenschutzberechtigungen an die Signatur, sodass das, was du für 2.2.0 erlaubt hast (Bildschirmaufnahme, Bedienungshilfen, Mikrofon, Spracherkennung), für 2.2.1 übernommen wird. Der Build ist nicht notarisiert, daher ist bei einer neuen Installation der Schritt **Trotzdem öffnen** oben einmal nötig.

Die Android-App ist mit dem Release-Schlüssel signiert, den 2.0.0 eingeführt hat. Die iOS-App ist nicht signiert, wie unter **Telefon-Apps** erklärt. Die signierte Prüfsummenliste ist etwas anderes: Mit ihr kann die Aktualisierung einen Download prüfen; wie macOS die App behandelt, ändert sie nicht.

### Upgrade von 2.2.0

Verwende **Crok Desktop › Nach Updates suchen…** oder `crok upgrade` im Terminal bei beendeter Crok Desktop App. Dieses Update wird an Ort und Stelle in die installierte `Crok Desktop.app` gemacht, sodass sie ihren Platz im Dock und im Finder behält und keine alte Kopie im Papierkorb zurückbleibt. Es nimmt das Image, das mit demselben SDK gebaut wurde wie die installierte App (macOS26-SDK oder macOS15-SDK), niemals das andere.

Die Anmeldung bei deinen Modellanbietern, deine Einstellungen, deine Aufgaben und das Relay bleiben erhalten: 2.2.1 spricht mit demselben Produktions-Relay wie 2.2.0. Aktualisiere jeden Computer, den du mit dem Relay nutzt, auf crok 2.2.1 und installiere die Telefon-Apps dieses Releases, wie oben unter **Telefon-Apps** steht.

### Details

- Bringt crok `{{CROK_VERSION}}` mit.
- Von GitHub Actions gebaut aus dem Tag `desktop-v2.2.1` bei `{{COMMIT}}` auf `main`. Das Image mit dem macOS 26 SDK wurde mit Xcode {{XCODE26}} und dem macOS {{SDK26}} SDK gebaut, das Image mit dem macOS 15 SDK mit Xcode {{XCODE15}} und dem macOS {{SDK15}} SDK und das eigenständige `crok` mit dem macOS {{TUI_SDK}} SDK.
- Beide Images sind arm64, mit dem Zertifikat Crok Code Signing signiert und nicht notarisiert, und beide laufen auf macOS 14 Sonoma oder neuer.
- Die iOS-App (`dev.chenli.crok.mobile`) ist ein Release-Build mit Xcode {{XCODE26}}; die Android-App ist ein Release-Build für Android 8.0 oder neuer.
- Die SHA-256-Prüfsummen stehen am Ende dieser Hinweise und in der Datei `SHA256SUMS.txt`, die auch die Telefon-Apps umfasst. Die Datei `release/README.md` im Repository zeigt, wie sich die Signatur der Liste von Hand prüfen lässt.
