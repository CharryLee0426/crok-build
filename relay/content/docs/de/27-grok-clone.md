# crok clone

`crok clone` holt ein Git-Repository in einen Grove-Content-Store und mountet einen projizierten Arbeitsbaum (NFS unter
macOS, FUSE unter Linux). Jeder Aufruf liest `CROK_CLONE` / `GROVE_CLONE` in diesem Prozess, dann crok enable-all
(`CROK_GROVE` oder `[cli] grove` in `~/.crok/config.toml`), dann autorisiert `[clone] enabled` die Clone-IPC.

Dies aktiviert Grove **nicht** für Sitzungs- bzw. `-w`-Worktrees. Diese verwenden ein eigenes Gate (`CROK_WORKTREE_TYPE`
und `[cli] grove_worktree` in `~/.crok/config.toml`; siehe [Konfigurationsreferenz](26-config-reference.md)).
`CROK_WORKTREE_TYPE` und `[cli] grove_worktree` aktivieren `crok clone` **nicht**.
`CROK_CLONE` / `GROVE_CLONE` / `[clone] enabled` aktivieren Grove für Sitzungen bzw. `-w` **nicht**.

So schalten Sie **beide** Bereiche ein, ohne die einzelnen Schalter anzufassen:

```bash
export CROK_GROVE=1
# or in ~/.crok/config.toml:
# [cli]
# grove = true
```

Die spezifischen Schalter haben weiterhin Vorrang: `CROK_WORKTREE_TYPE=copy` hält Sitzungs-Worktrees beim Kopieren,
während Clone eingeschaltet bleiben kann; `CROK_CLONE=0` hält `crok clone` ausgeschaltet, während Worktrees
eingeschaltet bleiben können.

```bash
crok clone <url> [dir] [--branch NAME] [--full-history]
```

## Verlauf

**Standard ist ein Bootstrap mit Tiefe 1** des gewählten Branches (`blob:none` + `--depth=1`). Nur dieser Branch wird
als Remote-Tracking-Ref angeboten.

Verwenden Sie `--full-history`, wenn Sie beim Klonen den vollständigen Commit-Verlauf, Tags oder jeden Remote-Branch
brauchen (der frühere Standard).

Nach einem Clone mit Tiefe 1 vertiefen diese Befehle **nur den gewählten Branch**:

```bash
git fetch --deepen=N origin
git fetch --unshallow origin
```

Um einen anderen Branch zu holen, brauchen Sie einen expliziten, tiefenbegrenzten Refspec. Ein gewöhnliches
`git fetch origin` oder `git fetch origin other` holt den vollständigen Verlauf dieses Branches nicht über den
Standard-Refspec:

```bash
git fetch --depth=1 origin refs/heads/NAME:refs/remotes/origin/NAME
```

`clone_shallow`-RPC. Lehnt der Client ab, starten Sie den Daemon neu oder aktualisieren Sie ihn (oder übergeben Sie
`--full-history`):

```bash
```

Unter macOS können Sie zusätzlich einen KeepAlive-Agent installieren:

```bash
```

## Authentifizierung

Die beiden sind getrennte Welten:

| World | Covers | Commands | Store |
|-------|--------|----------|-------|
| Crok | the model and API | `crok login`, `crok logout` | `~/.crok/provider-auth/` |

`crok clone` liest nie die Modell-Zugangsdaten von Crok für Git. Die Anmeldung bei Crok gibt dem Daemon keine
Zugangsdaten für das Remote, und `[clone] enabled = true` tut das ebenfalls nicht: Dieses Flag ist ein **Produkt-Gate**,
das entscheidet, ob `crok clone` überhaupt läuft, keine Autorisierung für GitHub.

Wenn Grove einen Fehler als Problem mit den Zugangsdaten einstuft, gibt der Clone die Klasse und die Befehle aus, die
dafür zuständig sind, ohne die Remote-URL:

```
Grove Git credentials rejected (unavailable).
Check `grove status` then `grove reload-credentials`.
```

| Class | Meaning | Next step |
|-------|---------|-----------|
| `unavailable` | der Daemon hatte keine brauchbaren Zugangsdaten, oder das Remote hat sie abgelehnt | `grove status` nennt den aktiven Provider; beheben Sie diese Quelle, dann `grove reload-credentials` |
| `expired-static` | das Token ist abgelaufen und dieses Deployment erneuert keine Tokens | starten Sie eine neue Sitzung oder aktivieren Sie `GROVE_TOKEN_ROTATION=expected` |
| `carrier-stale` | der Daemon hat auf ein Neuschreiben des Carriers gewartet und hält weiterhin das abgelehnte Token | warten Sie auf das Neuschreiben oder führen Sie `grove reload-credentials` aus |
| `other` | der Credential-Provider ist aus einem anderen Grund fehlgeschlagen | `grove status`, dann `grove reload-credentials` |

Nur `expired-static` und `carrier-stale` fügen der Meldung eine eigene Zeile hinzu. Der Rat für `unavailable` hängt
davon ab, welchen Provider der Daemon hält, und die

Eine Ablehnung der Zugangsdaten bleibt unklassifiziert: Wenn ein Token ein privates Repository nicht sehen kann,
antwortet GitHub, als gäbe es das Repository nicht. Das ist von einem Tippfehler in einer öffentlichen URL nicht zu
unterscheiden, daher meldet der Clone es als fehlendes Repository, statt bei den Zugangsdaten zu raten.

`grove status` gibt auch ohne Mounts einen Auth-Block auf Daemon-Ebene aus:

```
  auth: mode=auto live=git-delegate health=ok last=- reload=supported
        hint=credentials look healthy
```

`mode` ist der konfigurierte `auth_mode`; `live` ist der Provider, den der Daemon tatsächlich hält. `mode` und `live`
können voneinander abweichen — genau diesen Fall soll `grove reload-credentials` beheben. Zum Beispiel bleibt bei
`auth_mode = auto` ein Daemon, der vor dem Schreiben einer Token-Datei gestartet wurde, bei `git-delegate`, bis die
Zelle neu aufgebaut wird.

```bash
grove reload-credentials
# grove: credentials reloaded → token-file
```

Reload baut die Zelle aus Umgebung und Festplatte neu auf und gibt den Provider aus, bei dem sie gelandet ist; es gibt
keine Geheimnisse aus. Es kann keine Anmeldung erzeugen: Bei `auto` oder `git` und ohne Carrier-Token richten Sie
zuerst `git credential` oder `gh auth` ein und laden dann neu.

`auth.degraded`, `auth.unavailable`, `auth.daemon-down` oder `auth.old-daemon`.

## Daemon

`crok` fährt den Daemon oder seine Mounts nicht herunter) und wartet auf den Socket.

Das Binary `grove` wird aus `PATH` aufgelöst, dann aus dem Verzeichnis der `crok`-Programmdatei (zum Beispiel
`~/.crok/bin/grove` neben `crok`). Es gibt keinen separaten Installationsort. macOS hat kein PATH-Paket für grove;
bauen Sie es aus dem Monorepo:

```bash
cargo build -p grove --release
```

Unter Linux braucht Clone ein nutzbares FUSE, bevor es einen Daemon startet: `/dev/fuse` muss existieren, und entweder
kann dieser Benutzer es öffnen oder ein setuid-`fusermount3` / `fusermount`
Fehler mit Installationsbefehlen, kein Hängenbleiben. Läuft bereits ein Daemon, wird die Prüfung übersprungen, da
dieser Daemon Rechte haben kann, die dieser Prozess nicht hat.

Unter Windows mountet Clone über ProjFS (Windows Projected File System),
ob es aktiviert ist. Build-Ausgabeverzeichnisse wie `target` und `node_modules` werden als NTFS-Junctions aus dem
projizierten Baum umgeleitet (`[redirects] windows_junction`, standardmäßig an).
