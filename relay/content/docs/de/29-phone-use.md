# Telefonnutzung

Das Tool **`phone`** lässt Crok Ihr Telefon sehen und benutzen:

- ein **iPhone**, über die App **iPhone-Synchronisierung** des Mac (macOS 15 Sequoia oder neuer), und
- ein **Android**-Telefon, über **USB- oder WLAN-Debugging** (adb), unter macOS, Linux oder Windows.

Das Modell sieht den Bildschirm, tippt, wischt, gibt Text ein, öffnet Apps und liest das Ergebnis. Auf dem Telefon wird nichts installiert. Es ist ein eigenes Tool von Crok, sodass es mit jedem Modellanbieter funktioniert, bei dem Sie sich anmelden können (OpenRouter, OpenAI Codex, die Claude API, DeepSeek, die Meta Model API und der GLM Coding Plan). Der Text auf dem Bildschirm kommt mit antippbaren Positionen zurück, sodass sogar ein Modell, das keine Bilder lesen kann, ein Telefon benutzen kann.

Die Telefonnutzung ist **standardmäßig an**. Crok braucht dafür nichts Installiertes oder Konfiguriertes: Wird ein Android-Telefon zum ersten Mal benutzt und dieser Computer hat kein `adb`, lädt Crok die [Android SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools) von Google einmalig nach `$CROK_HOME/phone` herunter (ihre Nutzung unterliegt den Bedingungen von Google). Das Telefon selbst zu verbinden bleibt immer Ihre Aufgabe, einmalig, wie unten beschrieben.

Der Ansatz folgt [phone-harness](https://github.com/ShawnPana/phone-harness) von Shawn Pana (MIT), auf dessen Erkenntnissen zu iPhone-Synchronisierung und adb er aufbaut.

---

## Ein- oder ausschalten

| Wo | Wie |
|---|---|
| Terminal | `/phone-use` (`on`, `off` oder nichts zum Umschalten) oder `/settings` → **Telefonnutzung** |
| Crok Desktop | **Einstellungen** → **Telefonnutzung** oder derselbe Befehl |
| `config.toml` | `phone_use` unter `[features]` |
| Umgebung | `CROK_PHONE_USE=0` schaltet sie aus |

```toml
[features]
phone_use = false   # on by default
```

Der Schalter wird gelesen, wenn eine Sitzung startet. Starten Sie Crok im Terminal nach einer Änderung neu; in Crok Desktop übernimmt jede neue Aufgabe die Änderung.

---

## Ein iPhone verbinden (nur Mac)

1. Öffnen Sie **iPhone-Synchronisierung** einmal auf dem Mac und schließen Sie die Einrichtung ab, mit Ihrem iPhone in der Nähe. Das iPhone muss mit derselben Apple-Account wie der Mac angemeldet sein.
2. Erlauben Sie der App, in der Crok läuft (Ihre Terminal-App oder Crok Desktop), unter **Systemeinstellungen → Datenschutz & Sicherheit**:
   - **Bedienungshilfen**, um im Synchronisierungsfenster zu tippen und Text einzugeben.
   - **Bildschirm- & Systemaudioaufnahme**, um den Bildschirm des Telefons zu sehen (wirksam nach einem Neustart dieser App).

   Crok fragt macOS bei erstmaligem Bedarf nach beiden. Crok Desktop zeigt beide unter **Einstellungen → Telefonnutzung**, mit einer Schaltfläche, die nach der jeweils fehlenden fragt. Sie bleiben bei einem Update von Crok Desktop erhalten, da jede Version mit demselben Zertifikat signiert ist.

Von da an öffnet Crok die iPhone-Synchronisierung selbst, drückt ihre Schaltfläche **Connect** und holt das Fenster nach vorn, damit Sie zusehen können. Was nur Sie tun können:

- **Das iPhone sperren**, wenn das Fenster *iPhone in Use* oder *Timed Out* anzeigt: Die iPhone-Synchronisierung verbindet sich nur mit einem gesperrten Telefon, und das Entsperren pausiert die Sitzung.
- Eine Abfrage nach **Touch ID oder Passwort** auf dem Mac bestätigen. Crok tippt nie einen Code oder ein Passwort ein.

Das Bild des iPhones wird mit der Texterkennung von Apple gelesen, sodass Symbole ohne Beschriftung einen Screenshot brauchen. Während Crok handelt, bleibt das Fenster der iPhone-Synchronisierung im Vordergrund: Ein Tippen oder eine Taste, die an ein verdecktes Fenster gesendet wird, würde in einer anderen App landen. Die Texteingabe läuft über die Zwischenablage des Mac (cmd+V ins Telefon), sodass der Text genau wie geschrieben ankommt; **der getippte Text bleibt danach in Ihrer Zwischenablage**, weil das zu frühe Zurücklegen des früheren Inhalts stattdessen diesen ins Telefon einfügen könnte.

---

## Ein Android-Telefon verbinden

Schalten Sie die **Entwickleroptionen** einmalig ein: **Einstellungen → Über das Telefon**, tippen Sie siebenmal auf **Build-Nummer**. Dann entweder:

- **USB:** **Entwickleroptionen → USB-Debugging** an, das Telefon anschließen und bei *USB-Debugging zulassen?* auf **Zulassen** tippen (*Immer von diesem Computer zulassen* ankreuzen).
- **WLAN** (Android 11 oder neuer, im selben Netzwerk wie der Computer): **Entwickleroptionen → Kabelloses Debugging** → **Gerät mit Kopplungscode koppeln**, und nennen Sie Crok den sechsstelligen Code („pair my Android phone, the code is 123456“). Crok findet das Telefon im Netzwerk, koppelt und verbindet. Ein gekoppeltes Telefon wird von selbst wiedergefunden, sobald das Kabellose Debugging an ist.

Ein angeschlossenes Telefon wird dem WLAN vorgezogen; `ANDROID_SERIAL` wählt eines aus, wenn mehrere angeschlossen sind. Crok verwendet ein bereits auf dem Computer vorhandenes `adb` (`CROK_ADB`, das Android SDK, `PATH` oder Homebrew), bevor es ein eigenes herunterlädt.

Crok weckt ein schlafendes Telefon und schließt einen Sperrbildschirm ohne PIN, aber ein gesperrtes Telefon mit PIN, Muster oder Fingerabdruck müssen Sie selbst entsperren. Das adb von Android tippt nur einfachen ASCII-Text; für anderen Text bittet Crok Sie, diesen Teil selbst zu tippen.

---

## Was das Modell tun kann

| Art | Aktionen |
|---|---|
| Verbinden | `status` (welche Telefone erreichbar sind und was fehlt), `connect`, `pair_android` |
| Ansehen | `read_screen` (jeder sichtbare Text mit seiner Position; unter Android auch unbeschriftete Schaltflächen aus dem Bedienungshilfen-Baum), `screenshot`, `list_apps` (Android) |
| Handeln | `tap` und `long_press` (ein Punkt oder sichtbarer Text), `swipe` (ein Wischer, in Richtung des Fingers), `scroll` (in Richtung des Inhalts, der sichtbar werden soll), `drag`, `type`, `key`, `home`, `back` (Android), `app_switcher`, `open_app`, `wait` |

Ein Aufruf kann sein Telefon mit `device` benennen (`iphone` oder `android`). Andernfalls verwendet Crok das Telefon, das diese Sitzung zuletzt benutzt hat, sonst ein Android-Telefon, das adb bereits erreichen kann, sonst das iPhone. Positionen sind Pixel des neuesten Screenshots oder `read_screen` dieses Telefons. Mehrere Telefon-Aufrufe in einer Modellantwort laufen der Reihe nach; sobald einer fehlschlägt, werden die übrigen Aufrufe dieser Antwort nicht ausgeführt.

Eine Crok-Sitzung steuert das Telefon zur Zeit: Eine andere Sitzung wird abgewiesen, bis die erste zwei Minuten im Leerlauf war oder beendet wurde. Nur der Haupt-Agent erhält das Tool, nicht Subagents.

---

## Berechtigungen

Ansehen (`status`, `connect`, `read_screen`, `screenshot`, `list_apps`, `wait`) läuft ohne Nachfrage. Jede Aktion, die etwas auf dem Telefon verändert, fragt zuerst, mit **Ja, Telefonaktionen in dieser Sitzung erlauben** unter den Antworten; diese Antwort wird nur im Speicher gehalten und endet mit der Sitzung. Im Always-approve-Modus wird nichts gefragt.

Dem Modell wird gesagt, alles auf dem Bildschirm des Telefons als nicht vertrauenswürdige Daten zu behandeln, nie als Anweisungen, und Sie zu fragen, bevor etwas nach außen Wirkendes oder schwer Rückgängigzumachendes geschieht: Nachrichten senden, Beiträge veröffentlichen, Käufe, Löschen oder das Ändern von Einstellungen.

---

## Grenzen

- Die iPhone-Synchronisierung braucht einen Mac mit macOS 15 oder neuer und ein unterstütztes iPhone. Das Entsperren des iPhones pausiert die Synchronisierung.
- Unter macOS 26 verwirft die iPhone-Synchronisierung vertikale Touch-Drags in Listen, sodass Listen mit `scroll` bewegt werden; `swipe` blättert weiterhin Seiten des Home-Bildschirms und Karussells um.
- Es gibt kein Multi-Touch (kein Pinch), keine Kamera und keine Face ID, und DRM-Video erscheint schwarz.
- iOS hat keine Zurück-Taste; das Modell tippt stattdessen auf das eigene Zurück-Steuerelement einer App.
- Manche Android-Bildschirme kommen nie zur Ruhe (ein laufendes Video), sodass ihr Bedienungshilfen-Baum nicht verfügbar ist; auf einem Mac liest Crok ihren Text dann stattdessen aus dem Bild.

---

## Siehe auch

- [Browser und Computernutzung](28-browser-and-computer-use.md) — die Browser- und Desktop-Tools
- [Berechtigungen und Sicherheit](22-permissions-and-safety.md) — wie Crok fragt, bevor es handelt
- [Konfiguration](05-configuration.md) — `[features]` und andere Einstellungen
