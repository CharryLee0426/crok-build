Crok Desktop 2.1.1 ist die native macOS-App dieses Forks. Sie bringt crok mit, die Agent-Laufzeit und die Terminal-Oberfläche `crok`, sodass nichts weiter zu installieren ist. Sie folgt auf 2.1.0, das die Meta Model API und leichteres Glas gebracht hat. In 2.1.1 geht es um die Fragen des Agenten: Die Fragekarte von Crok Desktop zeigt wieder jede Frage und jede Auswahl, sodass du sie nicht mehr überspringen musst, und Web und Telefon-Apps können jetzt eine Frage beantworten, die der Agent auf einem deiner Computer stellt. Eingefügter Text im Terminal der Seitenleiste ist im hellen Modus wieder lesbar.

Dieses Release wird von GitHub Actions gebaut und veröffentlicht, sobald sein Pull Request gemergt wurde, wie es bei 2.1.0 der Fall war.

### Installation

1. Lade das Disk-Image herunter, das zu deiner macOS-Version passt, und öffne es. Welches das ist, sagt die Tabelle unter **Welches Disk-Image du herunterladen solltest**.
2. Ziehe **Crok Desktop** auf **Programme**.
3. Öffne Crok Desktop aus Programme. Dieser Build ist nicht notarisiert, daher meldet macOS beim ersten Mal, dass es die App nicht verifizieren kann. Schließe die Meldung, öffne **Systemeinstellungen › Datenschutz & Sicherheit**, klicke neben der Meldung zu Crok Desktop auf **Trotzdem öffnen** und bestätige. Das ist nur einmal nötig.
4. Melde dich unter **Einstellungen › Accounts** an: mit OpenRouter, OpenAI Codex, einem Anthropic-API-Schlüssel, einem DeepSeek-API-Schlüssel, einem Meta-Model-API-Schlüssel oder einem Schlüssel für den GLM Coding Plan.

Erfordert macOS 14 Sonoma oder neuer auf Apple Silicon (M1 oder neuer).

### Welches Disk-Image du herunterladen solltest

Beide Images sind Crok Desktop 2.1.1 und enthalten dieselben Funktionen. Sie unterscheiden sich nur im macOS-SDK, gegen das sie gebaut wurden, und das entscheidet, ob die Fensterumrandung Apples Liquid Glass nutzt:

| Disk-Image | Gebaut gegen | Verwende es auf | Titelleiste |
| --- | --- | --- | --- |
| `Crok-Desktop-2.1.1-arm64-macOS26-SDK.dmg` | macOS {{SDK26}} SDK | macOS 26 und neuer | Liquid Glass |
| `Crok-Desktop-2.1.1-arm64-macOS15-SDK.dmg` | macOS {{SDK15}} SDK | macOS 14 und 15 | Milchglasartige Unschärfe im Fenster |

Unter macOS 26 und neuer nimm für die Liquid-Glass-Titelleiste das Image mit dem macOS 26 SDK. Unter macOS 14 oder 15 nimm das Image mit dem macOS 15 SDK. Es läuft auch auf neueren Versionen, ist also die sichere Wahl, wenn du nicht weißt, welches macOS du hast. Das Eingabefeld wird in beiden Images gleich gezeichnet.

`crok-2.1.1-aarch64-apple-darwin.tar.gz` ist die Terminal-Oberfläche `crok` für sich allein, für einen Mac, auf dem du die App nicht haben möchtest: Entpacke das Archiv und lege `crok` in deinen `PATH`. Die Apps für Telefone sind unter **Telefon-Apps** beschrieben. `SHA256SUMS.txt` listet die SHA-256-Prüfsummen aller Downloads auf, und `SHA256SUMS.txt.sig` ist die Signatur dieser Liste, die die Aktualisierung prüft.

### Telefon-Apps

Die Crok-App für iPhone und Android verfolgt die Sitzungen deiner Computer, zeigt ihre Antworten und Berechtigungsanfragen und startet oder steuert Aufgaben von überall aus. Die Telefon-Apps dieses Releases sind neu: Wenn der Agent eine Frage stellt, kannst du in einer Fragekarte über dem Eingabefeld seine Antworten auswählen oder eine eigene schreiben und sie dann senden oder überspringen. Installiere sie über die Apps von 2.1.0, um das zu bekommen. Telefon-Apps von 2.1.0 und älter funktionieren weiter: Sie zeigen die Frage als Text mit einer Schaltfläche **Skip**. Alle drei Dateien melden sich beim Produktions-Relay an.

- **Android 8.0 oder neuer:** Lade `Crok-Android-2.1.1.apk` auf dem Telefon herunter und öffne sie, wobei du deinem Browser erlaubst, Apps zu installieren, wenn Android danach fragt, oder führe `adb install -r Crok-Android-2.1.1.apk` aus. Sie ist mit dem Release-Schlüssel signiert, den 2.0.0 eingeführt hat, und installiert sich daher über die APK einer früheren Version. Eine selbst gebaute Crok-APK ist mit einem anderen Schlüssel signiert und blockiert die Installation: Entferne sie vorher mit `adb uninstall dev.chenli.crok.mobile` oder in den Einstellungen des Telefons.
- **iPhone und iPad, iOS 17 oder neuer:** `Crok-iOS-2.1.1-unsigned.ipa` ist nicht signiert, weil eine App für iOS-Geräte mit der Apple ID der Person signiert wird, die sie installiert. Installiere sie mit einem Sideloading-Werkzeug wie AltStore oder Sideloadly, das sie mit deiner Apple ID signiert. Mit einer kostenlosen Apple ID öffnet iOS die App nach 7 Tagen nicht mehr, bis du sie erneut installierst. Wenn du sie selbst bauen möchtest, nutze die **Release**-Konfiguration: Die Run-Schaltfläche von Xcode baut Debug, und das meldet sich beim Test-Relay an.
- **iOS-Simulator:** `Crok-iOS-2.1.1-Simulator.zip` entpackt sich zu `Crok.app`, für `xcrun simctl install booted Crok.app` auf einem Mac mit Xcode.

Um das Telefon anzumelden, tippe auf **Weiter mit GitHub oder Google**, melde dich auf der Seite an, die sich unter https://crok.chenli.dev öffnet, und tippe auf **Genehmigen**. Verknüpfe dann jeden Computer: Führe dort `crok remote login` aus und scanne den angezeigten QR-Code in der App unter **Einstellungen › Computer verknüpfen**, oder genehmige den Computer auf der Webseite, die sich öffnet.

### Highlights

- **Jede Frage und jede Auswahl in der Fragekarte von Crok Desktop.** Wenn der Agent eine Frage stellte, war die Karte unter der Konversation auf etwa 40 Punkt zusammengedrückt: Nur die erste Frage und ihre erste Auswahl waren zu sehen, das Feld für eine eigene Antwort war verborgen, und **Weiter** blieb ausgegraut, sodass **Überspringen** der einzige Weg weiter war. Die Karte nimmt jetzt die Höhe ein, die sie braucht, bis zu 320 Punkt, und scrollt darüber hinaus. Jede Auswahl ist eine Zeile über die ganze Breite mit ihrer Beschreibung unter der Bezeichnung, Fragen mit mehreren Antworten nutzen Kontrollkästchen und sagen **Alle zutreffenden auswählen**, und eine gewählte Auswahl lässt sich wieder abwählen. **Weiter** funktioniert, sobald eine Frage beantwortet ist, und zählt die bisher beantworteten Fragen (**Weiter (1 von 2)**); Fragen, die du auslässt, werden in der Antwort ausgelassen, statt leer gesendet zu werden. Die Texte der Karte gibt es in allen sechs Sprachen der Oberfläche.
- **Fragen des Agenten von jedem Gerät aus beantworten.** Eine Frage, die der Agent in einer Sitzung stellt, die du aus der Ferne verfolgst, ließ sich bisher nur auf dem Computer beantworten, auf dem sie lief. Web und Telefone zeigten daher eine wartende Sitzung, ohne dass es etwas zu beantworten gab, und in einer Sitzung, die von einem Telefon gestartet wurde, wurden die Fragen abgelehnt. Jetzt zeigen Web, iOS und Android eine Fragekarte über dem Eingabefeld: eine Auswahl, oder mehrere, wo die Frage es erlaubt, ein Feld **Andere Antwort…** für eigene Worte, **Überspringen** und **Senden**, das die bisher beantworteten Fragen zählt (**Senden (1 von 2)**). Die Karte scrollt in sich selbst, sodass das Eingabefeld sichtbar bleibt. Der Computer fragt gleichzeitig, und die erste Antwort von irgendeinem Gerät zählt: Die Karte verschwindet auf allen anderen Geräten.
- **Fragen von deinen anderen Computern.** Eine Sitzung eines anderen Computers, die du im Terminal oder in Crok Desktop öffnest, stellt ihre Fragen dort wie eine lokale Sitzung und sendet deine Antwort zurück. Terminal und Crok Desktop schließen eine Fragekarte, die ein anderes Gerät beantwortet hat.
- **Lesbar eingefügter Text im Terminal der Seitenleiste.** zsh hebt eingefügten Text in inverser Darstellung hervor. Das Terminal der Seitenleiste hat einen transparenten Hintergrund, damit das Glas durchscheint, und im hellen Modus erschien der eingefügte Text schwarz auf einem fast schwarzen Block. Überall, wo das Terminal seinen Hintergrund als Farbe malen muss (inverse Darstellung, das Zeichen unter einem Block-Cursor, ein Programm, das die Farben des Terminals abfragt), nutzt es jetzt Schwarz oder Weiß, je nachdem, was sich von seinem Untergrund abhebt. Ein Programm, das im hellen Modus die Hintergrundfarbe abfragt, erhält Weiß statt Schwarz.

### Fernsteuerung

Jedes crok in diesem Release meldet sich beim Produktions-Relay unter https://crok.chenli.dev an, wie 2.1.0, und behält die vorhandene Anmeldung. Das Produktions-Relay liefert die Web-Änderungen dieses Releases aus, wenn es veröffentlicht wird; was auf einem Computer passiert, kommt mit crok 2.1.1 dorthin.

- **Fragen über das Relay.** crok 2.1.1 stellt die Fragen des Agenten als neue Art ausstehender Anfrage auf das Relay, neben die Berechtigungsanfragen, mit jeder Frage und ihren Auswahlmöglichkeiten. Das Relay prüft jede Antwort gegen das, was gefragt wurde, und der Agent erhält sie, als wäre sie auf dem Computer gegeben worden: die gewählten Antworten, mit deinen eigenen Worten als Notizen.
- **Älteres crok.** Ein Computer, auf dem crok 2.1.0 oder älter läuft, behält seine Fragen wie bisher für sich: Beantworte sie auf diesem Computer. Aktualisiere ihn auf crok 2.1.1, um von überall aus zu antworten.
- **Ältere Telefon-Apps.** Das Web zeigt die neue Karte, sobald dieses Release veröffentlicht ist. Telefon-Apps von 2.1.0 und älter zeigen eine Frage als ihren Text mit einer Schaltfläche **Skip**, damit der Agent weitermachen kann; installiere die Telefon-Apps dieses Releases, wie oben unter **Telefon-Apps** beschrieben, um sie zu beantworten.

### Feedback und Agent Observability

Die Meldung ist gegenüber 2.1.0 unverändert: Jedes crok meldet jeden Modellaufruf, den es macht, mit seinen Turns, Werkzeugausführungen, Schritten und Guard-Prüfungen an [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) auf dem Grafana-Cloud-Stack des Maintainers, und `crok version --json` zeigt den Host unter `agentObservability`. Ein Daumen hoch oder runter aus Crok Desktop oder dem Terminal wird an der Konversation dieses Turns und als Gauge `crok_feedback_rating` erfasst; das Zurücknehmen wird als neutral erfasst.

Um die Meldung abzuschalten, füge `agent_observability = false` unter `[features]` in `~/.crok/config.toml` hinzu oder setze `CROK_AGENT_OBSERVABILITY=0`. Um an deinen eigenen Stack zu melden, schreibe `~/.crok/agento11y.env` mit `crates/codegen/xai-grok-agento11y/setup.sh` aus dem Repository.

### Für Entwickler

- Relay: Eine ausstehende Anfrage kann `kind: "question"` mit `questions: [{question, multiSelect, options: [{label, description?}]}]` sein (höchstens 8 Fragen mit jeweils höchstens 12 Auswahlmöglichkeiten). `commands:answer` nimmt `optionId: "answer"` mit `answers: [{question, selected, text?}]` oder `optionId: "skip"` entgegen und wirft `INVALID` bei einer Antwort, die nicht zur Anfrage passt. Für Clients, die älter als die Fragen sind, listet `detail` jede Frage auf, und `options` ist ein einzelnes Skip. `relay/DESIGN.md` §2, „Questions from any device“, und `mobile/DESIGN.md` beschreiben den Vertrag.
- Bridge: `x.ai/ask_user_question` wird in einer gespiegelten Sitzung auf dem Relay angeboten, während auch das Frontend fragt; die erste Antwort gewinnt, und die Karte der anderen Seite wird mit `x.ai/remote/permission_resolved` zurückgezogen. Eine Sitzung, die nur die Bridge ausführt, fragt über das Relay, statt abzulehnen. Berechtigungsanfragen teilen dasselbe Wettrennen (`first_answer`).
- `relay/scripts/questions-e2e.mjs` (28 Prüfungen) führt den gesamten Ablauf gegen ein lokales Relay aus, und `mock-llm.py` hat dafür einen „ask me“-Modus.
- Desktop: Die Fragenliste in `ConversationView.swift` misst ihre eigene Höhe, bis zu 320 Punkt, und Teilantworten lassen unbeantwortete Fragen aus (`QuestionResponseTests`). Das mitgelieferte SwiftTerm (`third_party/SwiftTerm`) setzt Schwarz oder Weiß an die Stelle eines vollständig transparenten Standardhintergrunds bei inverser Darstellung, im inversen Bildschirmmodus, beim Block-Cursor und bei den Farbmeldungen für OSC 10/11 (`TerminalColorTests`).
- Releases macht weiterhin `.github/workflows/release.yml`: Wenn ein Pull Request, der `VERSION` erhöht, in `main` gemergt wird, baut, prüft und signiert es jede Datei, führt das Eval-Gate aus und veröffentlicht das Release mit den Hinweisen in `release/notes/v2.1.1/`.

### Signatur

2.1.1 ist mit demselben Zertifikat „Crok Code Signing“ signiert wie 2.1.0, 2.0.4, 2.0.3, 2.0.2, 2.0.1, 2.0.0, 1.5.2 und 1.5.3. macOS knüpft Datenschutzberechtigungen an die Signatur, sodass das, was du für 2.1.0 erlaubt hast (Bildschirmaufnahme, Bedienungshilfen, Mikrofon, Spracherkennung), für 2.1.1 übernommen wird. Der Build ist nicht notarisiert, daher ist bei einer neuen Installation der Schritt **Trotzdem öffnen** oben einmal nötig.

Die Android-App ist mit dem Release-Schlüssel signiert, den 2.0.0 eingeführt hat. Die iOS-App ist nicht signiert, wie unter **Telefon-Apps** erklärt. Die signierte Prüfsummenliste ist etwas anderes: Mit ihr kann die Aktualisierung einen Download prüfen; wie macOS die App behandelt, ändert sie nicht.

### Upgrade von 2.1.0

Verwende **Crok Desktop › Nach Updates suchen…** oder `crok upgrade` im Terminal bei beendeter Crok Desktop App. Dieses Update wird an Ort und Stelle in die installierte `Crok Desktop.app` gemacht, sodass sie ihren Platz im Dock und im Finder behält und keine alte Kopie im Papierkorb zurückbleibt. Es nimmt das Image, das mit demselben SDK gebaut wurde wie die installierte App (macOS26-SDK oder macOS15-SDK), niemals das andere.

Die Anmeldung bei deinen Modellanbietern, deine Einstellungen, deine Aufgaben und das Relay bleiben erhalten: 2.1.1 spricht mit demselben Produktions-Relay wie 2.1.0. Aktualisiere jeden Computer, den du mit dem Relay nutzt, auf crok 2.1.1, damit seine Fragen von überall aus beantwortet werden können, und installiere die Telefon-Apps dieses Releases, wie oben unter **Telefon-Apps** steht.

### Details

- Bringt crok `{{CROK_VERSION}}` mit.
- Von GitHub Actions gebaut aus dem Tag `desktop-v2.1.1` bei `{{COMMIT}}` auf `main`. Das Image mit dem macOS 26 SDK wurde mit Xcode {{XCODE26}} und dem macOS {{SDK26}} SDK gebaut, das Image mit dem macOS 15 SDK mit Xcode {{XCODE15}} und dem macOS {{SDK15}} SDK und das eigenständige `crok` mit dem macOS {{TUI_SDK}} SDK.
- Beide Images sind arm64, mit dem Zertifikat Crok Code Signing signiert und nicht notarisiert, und beide laufen auf macOS 14 Sonoma oder neuer.
- Die iOS-App (`dev.chenli.crok.mobile`) ist ein Release-Build mit Xcode {{XCODE26}}; die Android-App ist ein Release-Build für Android 8.0 oder neuer.
- Die SHA-256-Prüfsummen stehen am Ende dieser Hinweise und in der Datei `SHA256SUMS.txt`, die auch die Telefon-Apps umfasst. Die Datei `release/README.md` im Repository zeigt, wie sich die Signatur der Liste von Hand prüfen lässt.
