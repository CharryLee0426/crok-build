# Terminal-Unterstützung und Fehlerbehebung

Crok Build läuft als TUI im Vollbild. Es setzt auf Terminal-Unterstützung für Farbe,
Zwischenablage, Tastatureingabe, Mauseingabe und Vollbildanzeige. Terminals,
Multiplexer, Container und SSH-Sitzungen können diese Funktionen unterschiedlich handhaben.

## Terminalprobleme diagnostizieren und beheben

Führen Sie `/doctor` in Crok aus, um die aktuelle Sitzung zu prüfen und verfügbare Korrekturen zu sehen. Kann
Crok nicht starten, führen Sie `crok doctor` in Ihrer Shell aus. Mit `crok doctor --json`
erhalten Sie einen maschinenlesbaren Bericht.

Doctor prüft das Terminal, den Multiplexer, die Farbunterstützung, das Verhalten von Tastatur
und Zeilenumbruch, die Wege zur Zwischenablage und die Verfügbarkeit des Mikrofons, wenn die Audioaufnahme
einbezogen ist. Der Befehl in der App kann außerdem Details der laufenden Sitzung prüfen, etwa
die Fokusverfolgung für Benachrichtigungen und Konflikte mit dem Sandbox-Profil.

Ein Bericht kann Probleme oder Empfehlungen enthalten und trotzdem erfolgreich beenden.
`crok doctor --json` meldet dieselbe Farbfähigkeit, wenn die Ausgabe umgeleitet wird. Die Mikrofonprüfungen
starten keine Aufnahme, daher kann Doctor Fehler bei der macOS-Berechtigung nicht erkennen,
die sich während der Aufnahme nur als Stille zeigen.

`/terminal-setup`, `/terminal-check` und `/terminal-info` bleiben Aliase für
`/doctor`.

Findet Doctor eine ausdrücklich ungesunde tmux-Einstellung, listet `/doctor fix` die
verfügbaren automatischen Korrekturen auf. Wenden Sie jeweils eine benannte Korrektur an, zum Beispiel
`/doctor fix tmux-clipboard` oder `crok doctor fix dcs-passthrough --yes`.
Doctor kann diese vier tmux-Optionen dauerhaft speichern:

- `terminal.tmux-clipboard` — `set -g set-clipboard on`
- `terminal.dcs-passthrough` — `set -wg allow-passthrough on`
- `terminal.tmux-extended-keys` — `set -g extended-keys on`
- `terminal.tmux-truecolor` — `set -as terminal-features ",*:RGB"`

Eine tmux-Korrektur ändert nur die dauerhafte Konfiguration auf dem Computer, der den betroffenen
tmux-Server hostet, auch bei Remote-Sitzungen. Einfaches tmux verwendet die echte
`$HOME/.tmux.conf`; Byobu-tmux verwendet sein effektives `BYOBU_CONFIG_DIR` und weigert sich zu
raten, wenn dieses Verzeichnis nicht verfügbar oder unsicher ist. Crok bewahrt Zeilenenden
und Modus der Datei, legt beim Ändern einer vorhandenen Datei ein Backup an und
lehnt widersprüchliche oder mehrdeutige direkte Zuweisungen ab.

Crok führt **bewusst nicht** `tmux source-file` aus und ändert den laufenden tmux-Server
nicht. Laden Sie mit dem nach dem Anwenden angezeigten Befehl neu oder trennen Sie sich und verbinden Sie sich erneut,
und führen Sie dann `/doctor` noch einmal aus. Bis zum Neuladen bleibt der Live-Befund erwartungsgemäß bestehen.
Die konservative Konfigurationsprüfung untersucht nur direkte globale Zuweisungen; prüfen Sie
eingebundene Dateien, Bedingungen, Plugins und generierte tmux-Konfiguration selbst.

---

## Erkannte Terminals

Crok erkennt diese Terminal-Emulatoren anhand von Umgebungsvariablen:

- **Apple Terminal**
- **Ghostty**
- **iTerm2**
- **Warp**
- **WezTerm**
- **Kitty**
- **Alacritty**
- **Rio**
- **foot** (Wayland-nativ, Linux)
- Integrierte Terminals von **VS Code**, **Cursor**, **Windsurf** und **Zed**
- Terminals der **JetBrains**-IDEs
- **Crok Desktop**
- **VTE**-basierte Terminals wie GNOME Terminal, GNOME Console und Tilix
- **Windows Terminal**

Die Erkennung hat diese Einschränkungen:

- In tmux erreichen Variablen, die das äußere Terminal identifizieren, Crok möglicherweise nicht.
- Über SSH werden viele Terminalvariablen nicht weitergeleitet.
- Die globale Umgebung von tmux spiegelt den ersten am Server angemeldeten Client wider,
  nicht unbedingt das aktuelle Terminal.

---

## Häufige Probleme und Lösungen

### Farben sehen falsch aus oder Truecolor fehlt

Führen Sie `/doctor` aus. Eine vollständig unterstützte Konfiguration zeigt `color truecolor` und `themes all`.
Ist das nicht der Fall, zeigt Doctor die erkannte Einschränkung und die passende Korrektur.

In tmux gibt es zwei getrennte Fragen: welche Farbe Crok ausgibt und welche
Farbe den Multiplexer übersteht. Die Zeile `color` beantwortet die erste. Zur
zweiten: Ist der angemeldete Client nicht als `RGB` markiert, schreibt tmux jede
24-Bit-Farbe auf die nächste Farbe um, die das Terminfo des äußeren Terminals anbietet,
und das können nur acht sein. Themes wirken dann blass, obwohl `color`
`truecolor` anzeigt. Doctor meldet das als `terminal.tmux-truecolor`. Laden Sie
Ihre tmux-Konfiguration neu und trennen Sie sich dann und verbinden Sie sich erneut: Der Server liest die neue Option
nur beim Neuladen, und ein Client legt seine Farbtiefe nur beim Verbinden fest, daher ändert keiner
der beiden Schritte allein etwas.

### Probleme mit der Zwischenablage

Crok schreibt über bis zu drei Wege, die `/doctor` unter **Zwischenablage** zeigt:

- **native** — die lokale Zwischenablage des Betriebssystems.
- **tmux** — der tmux-Einfügepuffer, wenn Crok in tmux läuft.
- **OSC 52** — eine Escape-Sequenz, die tmux, Container oder SSH überqueren kann.

#### Wayland

Moderne Wayland-Compositors können die Zwischenablage aktualisieren, ohne dass das
Terminal den Fokus behält. Ältere Compositors verlangen möglicherweise, dass Crok fokussiert bleibt, bis
die Kopiermeldung erscheint. Crok zeigt beim Start eine Warnung, wenn das zutrifft; führen Sie
`/doctor` aus, um den erkannten Status und die Schritte zu sehen.

`CROK_CLIPBOARD_NO_DATA_CONTROL=1` ist ein fortgeschrittener Fallback, der den
Data-Control-Weg deaktiviert. Kopiervorgänge verwenden dann Kommandozeilenwerkzeuge für die Zwischenablage.

#### OSC-52-Notausschalter

Crok sendet OSC 52 unter Linux und über tmux, SSH oder Container ohne Display, wenn
dieser Weg aktiviert ist. Ein Terminal, das OSC 52 nicht implementiert, zeigt die
kodierte Nutzlast möglicherweise als Text an. Setzen Sie `CROK_CLIPBOARD_NO_OSC52=1`, bevor Sie Crok starten, um
diesen Weg zu deaktivieren. `/doctor` zeigt dann `osc 52 off`; native und tmux-Wege
bleiben unverändert.

#### Linux-X11-Selektionen

X11 **PRIMARY** und **CLIPBOARD** sind getrennt:

- Ein unmodifizierter Mittelklick liest PRIMARY nur, wenn `DISPLAY` gesetzt ist. Unter
  XWayland müssen `xclip` oder `xsel` im `PATH` liegen.
- `Ctrl+V` liest CLIPBOARD und fällt nie auf PRIMARY zurück.
- `Shift+Insert` bleibt das Einfügen des markierten Textes durch das Terminal.

#### SSH und markierter Text

Ein entfernter Crok-Prozess kann die Selektion des lokalen Terminals normalerweise nicht lesen. Verwenden Sie
das terminaleigene `Shift+Insert` oder halten Sie `Shift` beim Mittelklick gedrückt, wenn das
Terminal diese Geste zum Umgehen der Mausmeldung nutzt.

Kann Crok das äußere Terminal über SSH nicht identifizieren, nimmt es an, dass OSC 52
gesendet wird, markiert den Weg aber als nicht verifiziert. Der Kopier-Toast nennt dann
die Backup-Datei, damit Sie den Text abrufen können. Führen Sie `/doctor` für weitere Kopieroptionen aus.

#### Apple Terminal über SSH

Apple Terminal unterstützt OSC 52 nicht, daher kann ein Remote-Kopiervorgang die lokale
Zwischenablage nicht erreichen. Jede Kopie wird trotzdem in einer Backup-Datei gespeichert (standardmäßig `~/.crok/last-copy.txt`;
überschreiben Sie dies mit `CROK_COPY_FILE`); der Toast nennt diesen Pfad, wenn die Zustellung
nicht verifiziert ist oder die Zwischenablage nicht erreichbar ist. Sie können auch `/copy <file>` oder
`/minimal` verwenden.

Für die direkte Weiterleitung der Zwischenablage führen Sie den SSH-Befehl vom lokalen Computer
über `crok wrap` aus, zum Beispiel `crok wrap ssh user@host`. Derselbe Befehl kann
Shells in Containern und Pods umschließen. Er stellt außerdem die Terminalmodi nach einer getrennten
Verbindung wieder her.

Nutzt eine SSH-Sitzung `crok wrap` nicht, zeigt Crok den einmaligen Tipp
„Run `/doctor` for details and fixes.“ Der Tipp erscheint nicht mehr, sobald die Sitzung
über Wrap gestartet wurde. Schalten Sie ihn mit `/settings` → **Kontexthinweise anzeigen**
→ **SSH-Wrap** aus oder setzen Sie `ssh_wrap = false` unter
`[ui.contextual_hints]` in `$CROK_HOME/config.toml`. Diese Einstellung blendet
die Doctor-Empfehlung nicht aus.

Für wiederholte SSH-Nutzung bietet Doctor `crok doctor fix ssh-wrap` an. Es zeigt außerdem
den einmaligen Befehl, die Datei, die sich ändern würde, und die Fälle, in denen der Alias
umgangen werden sollte. Die ID `terminal.ssh-wrap` wird weiterhin akzeptiert und erscheint in
JSON.

> **Warnung**: `crok wrap` ist experimentell und funktioniert möglicherweise nicht in jeder Konfiguration.

#### iTerm2

iTerm2 kann eine Berechtigung für den OSC-52-Zugriff auf die Zwischenablage verlangen. Führen Sie `/doctor` aus; die
Empfehlung `terminal.iterm2-clipboard-permission` zeigt die Einstellung, die Sie
prüfen sollten.

### Vollbild oder alternativer Bildschirm wird nicht aktiviert

Zellij und der tmux-Steuermodus können den alternativen Bildschirm einschränken. Crok verwendet in diesen Umgebungen
normalerweise den Inline-Modus. Führen Sie `/doctor` aus, um die erkannte Bedingung zu sehen.
Sie können `[terminal] alt_screen` in `~/.crok/pager.toml` konfigurieren oder
`crok --no-alt-screen` ausführen, um zu bestätigen, dass der Inline-Modus funktioniert.

### Zellij-Tastenbelegungen stören Crok

Zellij kann Ctrl-/Alt-Tasten abfangen, bevor sie Crok erreichen. Verwenden Sie ab Zellij 0.41
die Voreinstellung **Unlock-First (non-colliding)**:

1. Drücken Sie `Ctrl+o`, dann `c`.
2. Öffnen Sie **Change Mode Behavior**.
3. Wählen Sie **Unlock-First (non-colliding)**.
4. Drücken Sie `Enter`, um sie anzuwenden.

Drücken Sie `Ctrl+g`, wenn Sie die eigenen Pane- oder Sitzungssteuerungen von Zellij brauchen. Erreicht
`Ctrl+G` Crok im Minimalmodus weiterhin nicht, öffnen Sie die Befehlspalette und wählen Sie
**Eingabe im externen Editor bearbeiten**. Das bewahrt den aktuellen Entwurf; die Eingabe von
`/edit-prompt` startet einen leeren Editor-Entwurf, weil der Befehl selbst die Eingabezeile belegt.

### Ctrl+Enter unterbricht in WezTerm nicht

WezTerm wird mit deaktiviertem Kitty-Tastaturprotokoll ausgeliefert. Führen Sie `/doctor` in Crok aus.
Der Befund `terminal.wezterm-kitty` zeigt die Einstellung und den Neustartschritt. Über
SSH zeigt Doctor nur die Umgehung, die in der aktuellen Sitzung funktionieren kann.
Apple Terminal verwendet `Ctrl+O` zum Unterbrechen, weil es die
modifizierte Enter-Kombination nicht unterscheiden kann.

### Shift+Enter fügt in VS Code keinen Zeilenumbruch ein

Die Terminals von VS Code, Cursor, Windsurf und Zed verwenden xterm.js, das das Kitty-Tastaturprotokoll nur teilweise
implementiert und einige druckbare Tasten mit Shift falsch kodiert. Crok verhandelt das Protokoll dort daher nicht,
und Shift+Enter kann als dasselbe `CR` wie Enter ankommen. Das betrifft auch VS Code über SSH, wenn
`TERM_PROGRAM` nicht weitergeleitet wird. Verwenden Sie `Alt+Enter`, um einen Zeilenumbruch einzufügen; `/doctor`
meldet `terminal.newline-fallback` mit der erkannten Erklärung und Umgehung.

### Cmd+Enter ist keine beworbene Sende- oder Zeilenumbruch-Kombination

`Cmd+Enter` ist keine beworbene Sende- oder Zeilenumbruch-Kombination. Crok bewirbt
nur `Shift+Enter` und `Alt+Enter` als Zeilenumbruch. Viele Terminals belegen
Cmd+Enter mit Vollbild, daher ist `SUPER` vom Zeilenumbruch-Matcher ausgeschlossen,
und ein zugestelltes `SUPER+Enter` passt nicht zur Sende-Belegung des Agenten mit bloßem Enter. Wenn Kitty (oder ein anderes Protokoll, das `SUPER` zustellen kann)
`SUPER+Enter` tatsächlich zustellt, fügt die Eingabezeile trotzdem einen Zeilenumbruch ein: Die Taste
verfehlt das Senden und landet im Textfeld, das jedes Enter als Zeilenumbruch
behandelt. Apple Terminal ist ein eigener lokaler Pfad: Die CoreGraphics-Rettung
behandelt gehaltenes Cmd als modifiziertes Enter und fügt bei einem als bloßes Enter
ankommenden Tastendruck einen Zeilenumbruch ein. Über SSH kommt der Cmd-Modifikator nie an, sodass die Kombination
wie bloßes Enter aussieht und sendet.

Die Fußzeile der Eingabe zeigt die funktionierende Zeilenumbruch-Kombination, wenn der Entwurf
nicht leer ist. Über SSH bevorzugt sie `Alt+Enter`. Sie können auch `\` und dann
Enter eingeben oder `/ml`. Erwarten Sie nicht, dass Cmd+Enter in einer Remote-Sitzung einen Zeilenumbruch einfügt.

### Das Scrollen mit der Maus funktioniert nicht mehr

Erhält Crok keine Mauseingaben mehr, aktivieren Sie die Mausmeldung im Terminal erneut:

- **Apple Terminal**: **View → Allow Mouse Reporting** (`Cmd+R`).
- **iTerm2**: **Settings → Profiles → Terminal → Enable mouse reporting**.

### Das Sprachdiktat nimmt nichts auf

Nach etwa 10 Sekunden ohne Transkript beendet Crok die Aufnahme und zeigt
**„No speech was detected. Voice stopped.“** mit Schritten zur Behebung von Mikrofonproblemen. Unter macOS
kann eine verweigerte Mikrofonfreigabe wie Stille aussehen, weil die Berechtigung dem
Terminal gehört, das Crok hostet. Öffnen Sie **System Settings → Privacy & Security →
Microphone**, aktivieren Sie das Terminal und starten Sie es neu. Ist der Zugriff bereits aktiv, prüfen Sie
das Eingabegerät und den Pegel unter **System Settings → Sound → Input** und versuchen Sie es
erneut.

Führen Sie `crok doctor` aus oder `/doctor`, während der Sprachmodus an ist. Der Abschnitt **Spracheingabe**
zeigt das Mikrofon, das Crok verwenden würde. Ist kein Eingabegerät verfügbar, zeigt Doctor
`voice.no-input-device` und die nächsten Schritte. Doctor kann einen verweigerten
macOS-Mikrofonzugriff nicht passiv erkennen, wenn macOS Stille liefert.

Unter macOS verwendet jedes Diktat einen kurzlebigen Aufnahme-Hilfsprozess, damit der Speicher des Audio-Stacks
freigegeben wird, wenn die Aufnahme endet. Könnte der Hilfsprozess selbst das Problem sein,
setzen Sie `CROK_VOICE_CAPTURE=inprocess`, um zum Vergleich den In-Process-Fallback zu verwenden.

### Byobu mit GNU screen

Byobu auf GNU screen wird nur eingeschränkt unterstützt. `/doctor` meldet
`terminal.byobu-screen` und erklärt, wie Sie zum tmux-Backend von Byobu wechseln.

### Arabischer und persischer (RTL) Text

Viele Terminals ordnen rechts-nach-links-Text bereits selbst um (VTE-basierte
Terminals, Terminal.app, Konsole, mlterm und andere). Crok Build ordnet RTL daher
standardmäßig **nicht** um.

Wird Arabisch oder Persisch im **Scrollback** (oder in Listeninhalten) rückwärts angezeigt,
aktivieren Sie die App-seitige Umordnung in `~/.crok/pager.toml` (oder der Projektkonfiguration):

```toml
[scrollback.display]
rtl_bidi = true
```

Die Einstellung wird mit der Darstellungskonfiguration neu geladen (kein vollständiger Neustart nötig). Sieht der Text
mit der Standardeinstellung richtig aus und wird nach dem Aktivieren falsch, schalten Sie sie
wieder aus — Ihr Terminal kümmert sich bereits um Bidi.

Wenn aktiviert:

- Ordnet vollständige Inhaltszeilen im Scrollback, in Listeninhalten und im Vollbild-
  Block-Viewer um (sowie in der Dashboard-Peek-Vorschau und im Hook-Popup, die den
  Scrollback spiegeln). Chrome, Dropdowns und Modals bleiben logisch, damit ihre Treffererkennung
  konsistent bleibt.
- Lässt Spalten von Markdown-Tabellen unverändert.
- Suchtreffer-Hervorhebungen, Auswahl/Ziehen-Kopieren, Doppelklick-Auswahl von Wörtern/URLs und
  Link-Trefferziele werden alle zwischen den gezeichneten (visuellen) Zellen und dem logischen
  Text derselben Zeile abgebildet, sodass Hervorhebungen auf dem Bildschirm auf den richtigen Glyphen landen, während
  das Einfügen aus der Zwischenablage in logischer Reihenfolge bleibt.
- Die Grundrichtung wird pro gezeichneter Zeile bestimmt. Eine weich umbrochene Fortsetzung,
  die mit Englisch beginnt, kann eine andere Grundrichtung haben als die erste Zeile des Absatzes.

Das ist keine vollständig gespiegelte RTL-Oberfläche.

---

## Immer noch festgefahren?

Führen Sie `/feedback` aus, um es zu melden.
