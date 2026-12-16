# Fernsteuerung

Mit der Fernsteuerung verfolgen und lenken Sie die Sitzungen, die auf diesem Computer laufen, von der **Crok-App** auf
Ihrem Smartphone (iOS und Android) oder im **Web** aus:

- Sie sehen jede Sitzung auf jedem angemeldeten Computer mit ihrem Status (arbeitet, wartet auf Genehmigung, im Leerlauf, offline);
- Sie lesen das Transkript, während es eintrifft: Ihre Prompts, die Antworten, Tool-Aufrufe, den Plan;
- Sie senden einen Prompt in eine Sitzung, als hätten Sie ihn hier eingegeben;
- Sie stoppen den laufenden Turn;
- Sie sehen die Infos der Sitzung: Modell, Denkstufe, Ordner, Branch, Tokens, Kosten und Kontext.

Alles läuft über ein **Relay**, das Sie selbst betreiben: ein Convex-Deployment mit einer kleinen Web-App auf Vercel
(Anmeldung mit GitHub oder Google über Clerk). Sein Code liegt in
[`relay/`](../../../../../relay) im Repository.

Die Anmeldung hier ist **optional** und **unabhängig von der Anmeldung beim Modellanbieter**: Sie verknüpft diesen
Computer mit Ihrem Fernsteuerungskonto und hat nichts mit Modellschlüsseln zu tun. Solange Sie nicht angemeldet sind,
verlässt nichts diesen Computer.

---

## Anmelden

| Wo | Wie |
|---|---|
| Terminal | `crok remote login` |
| TUI | `/remote login` |
| Crok Desktop | **Settings** → **Remote control** → **Sign in…** |

Sie erhalten einen kurzen Code (`BCDF-GHJK`), einen Link und im Terminal einen QR-Code. Öffnen Sie den Link (Crok öffnet
ihn für Sie, wenn es kann), melden Sie sich mit GitHub oder Google an, prüfen Sie, ob die Seite diesen Computer nennt,
und genehmigen Sie ihn. Ein Smartphone, das bereits in der Crok-App angemeldet ist, kann ihn ebenfalls genehmigen:
**Settings** → **Link a computer**, dann den QR-Code scannen.

Genehmigen Sie nur eine Anmeldung, die Sie gerade selbst gestartet haben. Der Code ist zehn Minuten lang gültig.

Eine Adresse müssen Sie nicht eingeben: crok bringt sein Relay bereits mit. Der Link wird in
`$CROK_HOME/remote/credentials.json` gespeichert und ist nur für Sie lesbar. Test-Builds (crok-test, Crok Desktop Test)
melden sich an einem separaten Test-Relay an und speichern ihren Link in `credentials-dev.json`, sodass sie Ihre echte
Anmeldung nie berühren.

## Was geteilt wird

Solange dieser Computer angemeldet ist, spiegelt jeder laufende crok-Prozess seine Sitzungen zum Relay: die TUI und jede
Aufgabe in Crok Desktop. Eine Sitzung erscheint auf Ihrem Smartphone, sobald sie einen Prompt hat (oder sofort, wenn Sie
eine mit Verlauf fortsetzen), mit ihren letzten Turns.

Ihr Smartphone und das Web listen außerdem **jede andere Sitzung auf diesem Computer**, gruppiert nach Projekt (dem
Ordner oder dem Git-Repository, in dem sie liegt; die Sitzungen eines Worktrees gehören zum Repository, aus dem er
stammt). Ein laufender crok sendet diese Liste bei der Anmeldung und danach alle zehn Minuten, solange hier einer läuft;
Subagents, einmalige `crok -p`-Läufe und Sitzungen im temporären Ordner des Systems lässt er aus. Wenn Sie eine solche
Sitzung auf dem Smartphone öffnen, liest ein hier laufender crok ihre letzten Turns von der Festplatte. Sitzungen, die
kein crok ausführt, sind dort schreibgeschützt: Setzen Sie sie hier fort, um weiterzumachen. Projekte und Sitzungen
lassen sich auf dem Smartphone oder im Web beliebig anordnen; diese Reihenfolge wird zwischen beiden geteilt (die
Seitenleiste von Crok Desktop behält ihre eigene).

Smartphones und das Web können dann Prompts hineinsenden. Ein Prompt vom Smartphone läuft hier genau wie einer, den Sie
selbst eingeben: Die TUI zeigt ihn mit dem Hinweis **Prompt from <phone>**, Crok Desktop mit einer kleinen Beschriftung
**from <phone>**. Läuft bereits ein Turn, wartet der Prompt des Smartphones und läuft, sobald er endet.
Berechtigungsabfragen erscheinen weiterhin hier, auf diesem Computer; das Smartphone zeigt **Waiting for approval on
<computer>**.

Die Fußzeile zeigt **● remote**, solange die Verbindung steht (**○ remote**, während sie aufgebaut wird).

## Ausschalten

| | |
|---|---|
| Teilen beenden, angemeldet bleiben | `/remote off`, der Schalter **Share tasks with my phone** in Crok Desktop oder `[remote] enabled = false` |
| Diesen Computer abmelden | `crok remote logout`, `/remote logout` oder **Sign out** in Crok Desktop |
| Von woanders abmelden | **Devices** in der Crok-App oder im Web |

```toml
[remote]
enabled = true                                  # mirror sessions while signed in (default)
```

`CROK_REMOTE_CONTROL=0` schaltet sie für einen Lauf aus. Nur um ein eigenes Relay zu betreiben (`relay/`):
`[remote] url` oder `CROK_REMOTE_URL` ersetzt das eingebaute.

## Prüfen

```sh
crok remote status          # signed in? as whom, which relay, is the link still valid
crok remote status --json
```

`/remote` in der TUI zeigt dasselbe, dazu, ob die Verbindung gerade steht.

## Grenzen

- Sitzungen, die über den Leader laufen (`[cli] use_leader = true`), `crok agent serve` und headless `crok -p` werden
  nicht gespiegelt.
- Das Relay behält den Text jedes Eintrags bis zu 32 000 Zeichen (dieser Computer behält alles) und verwirft seine Kopie
  einer Sitzung 30 Tage nach der letzten Aktivität der Sitzung.
- Berechtigungsabfragen vom Smartphone aus zu beantworten, Push-Benachrichtigungen und neue Sitzungen vom Smartphone aus
  zu starten gibt es noch nicht.
