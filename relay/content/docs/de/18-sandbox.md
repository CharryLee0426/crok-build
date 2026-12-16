# Sandbox-Modus

Der Sandbox-Modus schränkt mit Primitiven des Betriebssystem-Kernels (Landlock unter Linux, Seatbelt unter macOS) ein, worauf der Agent-Prozess und seine gestarteten Befehle in Ihrem Dateisystem und Netzwerk zugreifen können. Der Kernel setzt diese Grenzen für die Lebensdauer des Prozesses durch.

Der Sandbox-Modus ist standardmäßig aus.

---

## Schnellstart

```bash
# Run with workspace sandbox (read everywhere, write to CWD + temp dirs + ~/.crok/)
crok --sandbox workspace

# Read-only mode (read everywhere, write only to ~/.crok/ + temp dirs)
crok --sandbox read-only

# Most restrictive profile (read CWD + system paths + ~/.crok, write CWD + ~/.crok/sessions + temp dirs, no child network)
crok --sandbox strict
```

---

## Eingebaute Profile

| Profil                | Dateisystem lesen              | Dateisystem schreiben                          | Netzwerk der Kindprozesse | Anwendungsfall                    |
| --------------------- | ------------------------------ | ---------------------------------------------- | ------------- | --------------------------------- |
| `off` (Standard)      | Uneingeschränkt                | Uneingeschränkt                                | Uneingeschränkt | Keine Sandbox                     |
| `workspace`           | Überall                        | CWD + `~/.crok/` + `/tmp` + `/var/tmp`         | Erlaubt       | Normale Entwicklung               |
| `devbox`              | Überall                        | Alle Verzeichnisse der obersten Ebene außer `/data` | Erlaubt  | Wegwerf-Entwicklungs-VMs          |
| `read-only`           | Überall                        | `~/.crok/` + `/tmp` + `/var/tmp`               | Blockiert¹    | Erkundung, Code-Review            |
| `strict`              | CWD + Systempfade + `~/.crok`  | CWD + `~/.crok/sessions` + `/tmp` + `/var/tmp` | Blockiert¹    | Nicht vertrauenswürdiger Code     |

¹ Das Blockieren des Kind-Netzwerks wird **nur unter Linux** durchgesetzt (über seccomp). Unter macOS bewirkt es nichts -- diese Profile schränken dort das Netzwerk von Kindprozessen nicht ein.

Um bestimmte Dateien (z. B. `.env` oder Pfade mit Zugangsdaten) zusätzlich zu einem Profil zu blockieren, definieren Sie ein [eigenes Profil](#custom-profiles) mit einer `deny`-Liste -- sie wird vom Kernel durchgesetzt (Lesen + Schreiben/Umbenennen) und unterstützt Glob-Muster wie `**/*.pem`.

### Profildetails

**workspace** -- Das empfohlene Profil für die tägliche Entwicklung. Der Agent kann jede Datei im System lesen (um Abhängigkeiten, Systembibliotheken usw. zu verstehen), aber nur in das aktuelle Arbeitsverzeichnis, `~/.crok/` und temporäre Verzeichnisse (`/tmp`, `/var/tmp` sowie die temporären Verzeichnisse von macOS) schreiben. Netzwerkzugriff ist erlaubt, für Tools wie `web_search` und MCP-Server.

**devbox** -- Ein reserviertes eingebautes Profil für Wegwerf-Entwicklungs-VMs. Der Agent kann überall lesen und in jedes Verzeichnis der obersten Ebene außer `/data` und den virtuellen Dateisystemen (`/proc`, `/sys`, `/dev`) schreiben, einschließlich des Home-Verzeichnisses. Netzwerkzugriff ist erlaubt. `--sandbox devbox` führt das eingebaute Profil aus, das jedes von Ihnen in `sandbox.toml` definierte `[profiles.devbox]` überlagert.

**read-only** -- Verwenden Sie es, wenn der Agent Code analysieren soll, ohne Ihre Projektdateien zu verändern. Der Agent kann alles lesen, aber nur in `~/.crok/` (für die Sitzungspersistenz nötig) und temporäre Verzeichnisse schreiben. Der Netzwerkzugriff von Kindprozessen ist unter Linux blockiert (unter macOS ohne Wirkung).

**strict** -- Das restriktivste Profil, zum Prüfen von nicht vertrauenswürdigem Code. Der Agent kann das aktuelle Arbeitsverzeichnis, wesentliche Systempfade und `~/.crok` lesen. Schreibzugriffe sind auf CWD, `~/.crok/sessions` und temporäre Verzeichnisse beschränkt -- nicht auf den gesamten Baum `~/.crok`. Der Netzwerkzugriff von Kindprozessen ist unter Linux blockiert (unter macOS ohne Wirkung).

### Schutz vor direktem globalem Schreiben

Unter `workspace`, `read-only` und `strict` (und eigenen Profilen, die diese Basen erweitern) **verweigert** der Kernel das Schreiben auf die direkten, Crok gehörenden Festplattenpfade, die als benutzerglobale Hook-Quellen dienen, sowie auf seine Konfigurations- und Vertrauensdateien (sie bleiben lesbar, wenn dies gewährt ist). Das eingebaute `strict` kann `~/.crok` lesen (sie bleiben lesbar); geschrieben wird in CWD + `~/.crok/sessions` + temporäre Verzeichnisse, nicht im ganzen Baum. Die Schreibverweigerung gilt weiterhin dort, wo das Profil Schreibzugriff gewährt:

- `~/.crok/hooks/` (Hook-Verzeichnis)
- `~/.crok/hooks-paths` (Registrierungsdatei; wird nicht als Hook-JSON geladen -- nur ihre absoluten Ziele)
- Absolute Ziele, die in `hooks-paths` aufgeführt sind (relative Zeilen werden ignoriert; fehlende Ziele verweigern den Sandbox-Start)
- `~/.crok/config.toml`, `~/.crok/trusted_folders.toml`, `~/.crok/managed_config.toml`, `~/.crok/requirements.toml`, `~/.crok/sandbox.toml` (Einstellungen, Ordner-Vertrauen, verwaltete Richtlinie, Anforderungen und Sandbox-Profile)

Da diese Dateien unter diesen Profilen schreibgeschützt sind, gilt eine Änderung, die darin gespeichert würde, nur für die aktuelle Sitzung. Das Akzeptieren einer Ordner-Vertrauensabfrage, das Wechseln des Modells mit `/model` und das Ändern des Berechtigungsmodus (`/auto` oder Shift+Tab) wirken für die Sitzung, werden aber nicht gespeichert. Um das Ordner-Vertrauen zu speichern, führen Sie vor dem Start der Sandbox `crok --trust` im Verzeichnis aus. Um das Standardmodell oder den Standard-Berechtigungsmodus zu ändern, bearbeiten Sie `~/.crok/config.toml` direkt.

Beim ersten Start unter diesen Profilen legt Crok ein echtes leeres Verzeichnis `hooks/` und eine leere Datei `hooks-paths` an, wenn sie fehlen (nie Symlinks oder falsche Typen). Globale Einstellungen von Claude/Cursor werden von dieser Schreibverweigerung **nicht** erfasst; die Erkennung dieser Anbieter bleibt separat durch Kompatibilitätseinstellungen gesteuert.

Ein per Symlink verlinktes `$CROK_HOME` oder ein Eintrag in `hooks-paths` mit einer Symlink-Komponente wird beim Sandbox-Start abgelehnt (verhindert ein Umlenken). Vorhandene übergeordnete Verzeichnisse geschützter Pfade werden fixiert, damit sie nicht unter der Verweigerung weg umbenannt werden können (Geschwister bleiben beschreibbar). Unter Linux sind verschachtelte Benutzer-Namespaces innerhalb von bubblewrap deaktiviert, sodass Mount-Binds nicht umgeordnet werden können. Projekt-Hooks bleiben durch das Ordner-Vertrauen gesteuert. Das Profil `devbox` wendet diesen Schutz nicht an (Wegwerf-VMs). Profile, die ihn verlangen, verweigern den Start, wenn die Kernel-Richtlinie nicht angewendet werden kann (einschließlich Linux ohne verifizierte schreibgeschützte Mounts).

---

## Eigene Profile

Erstellen Sie eigene Sandbox-Profile in `~/.crok/sandbox.toml` (global) oder `.grok/sandbox.toml` (pro Projekt):

```toml
[profiles.project]
# Start from a built-in profile, then add overrides
extends = "workspace"
restrict_network = true

# Paths the agent can read but NOT write/delete
read_only = ["/data"]

# Additional writable paths
read_write = ["/tmp/scratch"]

# Paths or globs to kernel-deny (read + write/rename, enforced; see notes below)
deny = ["/data/shared-secrets", "**/.env", "**/*.pem"]
```

Verwenden Sie das eigene Profil:

```bash
crok --sandbox project
```

Ein eigenes Profil darf keinen eingebauten Namen wiederverwenden. `--sandbox devbox` führt immer das eingebaute Profil `devbox` aus und überlagert jedes von Ihnen definierte `[profiles.devbox]`.

Definieren die Benutzer- und die Projektdatei dasselbe eigene Profil unterschiedlich, verwendet Crok das Benutzerprofil und zeigt beim Start eine Warnung. Führen Sie `/doctor` aus, um beide Dateispeicherorte und die Auflösung des Konflikts zu sehen. Identische Definitionen erzeugen keine Warnung.

### Felder eigener Profile

| Feld               | Typ      | Beschreibung                                         |
| ------------------ | -------- | ---------------------------------------------------- |
| `extends`          | String   | Eingebautes Basisprofil, von dem geerbt wird (`workspace`, `devbox`, `read-only`, `strict`). Standardmäßig `workspace`, wenn weggelassen |
| `restrict_network` | Boolean  | Netzwerkzugriff für Kindprozesse blockieren             |
| `read_only`        | String[] | Zusätzliche schreibgeschützte Pfade                           |
| `read_write`       | String[] | Zusätzliche Lese-/Schreib-Pfade                          |
| `deny`             | String[] | Pfade oder Globs, die der Kernel verweigert (Lesen + Schreiben/Umbenennen; siehe Hinweise). Ein Eintrag mit `*`, `?` oder `[` ist ein Glob |

> **Hinweis zu `read_only` / `read_write`:** Dies sind **wörtliche Verzeichnisfreigaben**,
> keine Globs. Ein abschließendes `/**` (oder `/*`) wird als das übergeordnete Verzeichnis behandelt, sodass
> `…/cache/**` `…/cache` freigibt (und ein bloßes `/**` gibt `/` frei). Jeder Eintrag, der
> danach noch `*`, `?` oder `[` enthält (z. B. `/home/**/cache` oder ein
> Verzeichnis, das wörtlich `dir[1]` heißt), wird mit einer Warnung übersprungen -- listen Sie die
> konkreten Verzeichnisse auf, die Sie brauchen, oder legen Sie Globs unter `deny` ab. Einträge mit
> führenden oder abschließenden Leerzeichen werden ebenfalls mit einer Warnung übersprungen: Leerzeichen
> sind in wörtlichen Pfaden bedeutsam, korrigieren Sie also den Eintrag, statt sich auf
> Trimmen zu verlassen.

> **Hinweis zu `deny`:** Eine nicht leere `deny`-Liste wird **vom Kernel durchgesetzt**. Verweigerte Pfade
> sind **lese-verweigert und schreib-/umbenennungs-verweigert**, über Seatbelt unter macOS und ein bwrap-
> Bind-over unter Linux, sodass ein verweigerter Pfad weder gelesen (über `bash`, `grep` oder
> Subagents) noch aus der Verweigerungsmenge verschoben und anderswo gelesen werden kann (der
> Umgehungstrick `mv secret x && cat x` ist geschlossen). Unter **Linux** erfordert die Leseverweigerung
> `bubblewrap`: Fehlt es (oder lässt sich ein einzelner verweigerter Pfad nicht binden), verweigert Crok
> den Start, statt mit offengelegten verweigerten Pfaden zu laufen (`devbox`, das nur `/data`
> schreib-verweigert, fällt weiterhin auf Landlock zurück). Schreibzugriffe auf Pfade, die **nicht** in
> `deny` stehen, werden durch das gesteuert, was Sie in `read_write` gewähren.

> **Globs in `deny`:** Ein Eintrag ist ein **Glob**, wenn er `*`, `?` oder `[` enthält.
> Diese Zeichen bedeuten **immer** Glob -- um eine wörtliche Datei zu verweigern, deren Name
> sie enthält, nennen Sie stattdessen ein übergeordnetes Verzeichnis. Die unterstützte Teilmenge
> im Stil von gitignore ist:
>
> - `*` -- eine beliebige Zeichenfolge innerhalb eines Pfadsegments (stoppt bei `/`)
> - `?` -- genau ein Zeichen innerhalb eines Segments
> - `**` -- erstreckt sich über Verzeichnisse (als ganzes Pfadsegment, z. B. `**/`, `a/**`); `**/`
>   passt auch auf null Verzeichnisse, sodass `**/.env` auf `.env` und `sub/.env` passt
> - `[abc]` / `[a-z]` -- Zeichenklassen; ein führendes `!` **oder** `^` negiert
>   (`[!a]` und `[^a]` bedeuten beide „nicht `a`“)
>
> Klammer-Alternation (`{a,b}`), Backslash-Escapes, leere Pfadsegmente (ein
> doppeltes `//` oder ein abschließendes `/`), Segmente `.` oder `..` sowie die ungewöhnlichen Klassen-
> Formen `[]…]` (wörtliches `]` zuerst) und POSIX-`[[:…:]]` werden **nicht** unterstützt,
> damit die beiden Plattformen
> einen Glob nie unterschiedlich interpretieren können. Ein Glob mit einem nicht unterstützten
> Metazeichen oder ein fehlerhafter lässt Crok auf **beiden** Plattformen den **Start verweigern** (sicher
> gesperrt) -- schreiben Sie `*.pem` und `*.key` als separate Einträge
> statt `*.{pem,key}`.
>
> Relative Globs sind am Workspace verankert; absolute Globs (z. B.
> `/home/**/.ssh`) an ihrem wörtlichen Präfix. Nicht-Glob-Einträge behalten den exakten Pfadabgleich.
> Ein relativer Glob trifft **nur innerhalb des Workspace** zu. Um
> Dateien anderswo zu verweigern, schreiben Sie den Eintrag als absoluten Pfad. Die Durchsetzung
> unterscheidet sich ansonsten je nach Plattform:
>
> - **macOS ist lückenlos:** Jeder Glob wird zu einem Seatbelt-Regex, der zur Laufzeit angewendet wird,
>   sodass passende Dateien verweigert werden, **auch wenn sie nach dem Start von Crok erstellt werden**.
> - **Linux ist Best-Effort:** Ein Mount-Namespace kann zur Laufzeit keine Globs auflösen, daher wird jeder
>   Glob zu den Dateien expandiert, die **beim Start existieren**, und diese werden
>   überbunden. **Später** erstellte Dateien, die auf einen Glob passen, werden **nicht** erfasst --
>   nennen Sie exakte Pfade für alles, was unter Linux lückenlos sein muss. Ein passender Symlink
>   wird zusammen mit seinem aufgelösten Ziel maskiert. Ein Glob, der zu viele
>   Dateien trifft oder dessen Baum zu tief oder zu breit zum Scannen ist, lässt Crok den **Start
>   verweigern**, statt zu wenig durchzusetzen; der Fehler nennt die Globs und das
>   Verzeichnis, an dem der Scan stoppte. Der Start-Scan beginnt am
>   wörtlichen Präfix jedes Globs und schließt ignorierte (gitignore) und versteckte Dateien ein, daher bevorzugen Sie bei sehr großen
>   Workspaces verankerte Globs (`certs/**/*.pem` scannt nur `certs/`)
>   gegenüber bloßen `**`-Mustern.

---

## So funktioniert es

Die Sandbox wird beim Start auf den **gesamten crok-Prozess** angewendet, mit Kernel-Primitiven -- nicht durch Umhüllen einzelner Befehle. Das bedeutet, dass alle Tool-Operationen abgedeckt sind:

- `read_file`, `search_replace`, `list_dir` -- durch Landlock/Seatbelt im Prozess eingeschränkt
- `bash`-Befehle, `grep` (rg) -- Kindprozesse erben die Dateisystem-Einschränkungen automatisch
- Netzwerk -- unter Linux können Kindprozesse über seccomp blockiert werden; unter macOS bewirkt das nichts

Wenn ein Sandbox-Profil ungleich `off` **angefordert** wird (CLI, `CROK_SANDBOX`, Konfiguration oder eine verwaltete Anforderung):

- Der Agent läuft **im Prozess**, nicht über den gemeinsamen Leader, sodass Tool-Aufrufe in diesem Prozess bleiben, wenn das Profil durchgesetzt wird. Wäre sonst der Leader-Modus aktiv gewesen, sagt eine einzeilige Notiz beim Start das
- Lässt sich ein eingebautes Profil nicht anwenden, warnt Crok und läuft ohne Durchsetzung weiter (siehe [Plattformunterstützung](#platform-support)), verweigert aber weiterhin den Leader, damit Tools nicht anderswohin delegiert werden
- `crok workspace start`, `restart` und `resume` sind nicht verfügbar; `pause`, `stop` und `status` funktionieren weiterhin

Deaktivieren Sie das Profil an der Quelle, die es gewählt hat, um die verweigerten Befehle zu nutzen.

Die Sandbox ist nach dem Anwenden **unumkehrbar**. Der Agent kann die Einschränkungen zur Laufzeit nicht lockern.

---

## Sitzungen fortsetzen

Das Profil, mit dem eine Sitzung gestartet wurde, wird mit der Sitzung gespeichert und ist **für die
Lebensdauer der Sitzung festgelegt**. Setzen Sie sie fort (`crok --resume <id>`,
`crok --continue` oder `crok -r`), stellt Crok dasselbe Profil automatisch wieder her --
sodass eine mit `--sandbox workspace` gestartete Sitzung nicht stillschweigend unter einem
strengeren Standard zurückkehrt und bisher funktionierende Befehle bricht.

Das Fortsetzen ändert die Sandbox einer Sitzung **nicht**:

- Wird `--sandbox` beim Fortsetzen weggelassen, wird das gespeicherte Profil der Sitzung verwendet.
- `--sandbox <profile>`, das **zum** gespeicherten Profil **passt**, ist erlaubt.
- `--sandbox <profile>`, das **vom** gespeicherten Profil **abweicht**, wird
  **mit einem Fehler abgelehnt** -- die Sandbox einer fortgesetzten Sitzung zu ändern ist eine Sicherheitsfalle
  (es könnte den Zugriff erweitern, auf den die Sitzung beschränkt sein sollte, oder
  eine Sitzung brechen, die auf breiterem Zugriff beruhte). Starten Sie eine neue Sitzung, um ein
  anderes Profil zu verwenden.

Reihenfolge der Profilauflösung für eine **neue** Sitzung:

1. Ein ausdrückliches Flag `--sandbox <profile>` oder die Umgebungsvariable `CROK_SANDBOX`
2. Das `[sandbox] profile` in Ihrer Konfiguration
3. `off` (keine Sandbox)

---

## Plattformunterstützung

| Plattform | Mechanismus | Mindestversion         |
| -------- | --------- | ---------------------- |
| Linux    | Landlock  | Kernel 5.13 oder neuer |
| macOS    | Seatbelt  | macOS (alle Versionen) |

Lässt sich die Sandbox nicht anwenden (z. B. nicht unterstützter Kernel, fehlende Entitlements), protokolliert Crok eine Warnung und läuft ohne Durchsetzung weiter. Die Ausnahme ist ein ausdrücklich angefordertes **eigenes Profil**: Auf **macOS und Linux** verweigert Crok den Start, wenn es sich nicht anwenden lässt (unbekanntes Profil, fehlerhafte `sandbox.toml` oder -- unter Linux -- `bubblewrap` nicht verfügbar bei einem nicht leeren `deny`), statt mit offengelegten verweigerten Pfaden zu laufen.

---

## Netzwerkbeschränkungen

Unter Linux blockieren Profile mit `restrict_network` den Netzwerkzugriff in **Kindprozessen** (Bash-Befehle, Skripte) über seccomp. Unter macOS bewirkt das Blockieren des Netzwerks nichts. Eingebaute Tools, die HTTP-Anfragen im Prozess stellen (Websuche, LLM-API-Aufrufe), sind nie betroffen -- der Agent braucht Netzwerkzugriff, um zu funktionieren.

In der Praxis bedeutet das unter Linux:

- `web_search`, `web_fetch` und die LLM-API haben immer Netzwerkzugriff
- `bash`-Befehle wie `curl`, `wget` und `npm install` werden blockiert, wenn `restrict_network` aktiviert ist

---

## Shell-Umgebungsrichtlinie

Die Sandbox steuert, welche Dateien und welches Netzwerk ein Unterprozess erreichen kann. Die Tabelle `[shell_environment_policy]` der obersten Ebene steuert, welche Umgebungsvariablen er erbt, sodass ein Tool-Befehl, den das Modell ausführt, kein Geheimnis lesen kann, das zufällig in Ihrer Shell-Umgebung liegt.

```toml
[shell_environment_policy]
inherit = "core"                 # all (default) | core | none
ignore_default_excludes = false  # also drop *KEY* / *SECRET* / *TOKEN*
exclude = ["ACME_*", "CI_*"]     # drop these names
include_only = ["PATH", "HOME"]  # if set, keep only these names
set = { MY_FLAG = "1" }          # force these values
```

Crok baut die Umgebung des Kindes der Reihe nach auf: Es beginnt bei `inherit` (`all` behält alles, `core` behält einen kleinen Plattform-Satz wie `PATH` und `HOME`, `none` beginnt leer); verwirft die eingebauten Geheimnis-Muster `*KEY*`, `*SECRET*` und `*TOKEN*`, sofern nicht `ignore_default_excludes = true` gilt; verwirft alle Treffer von `exclude`; wendet `set` an; und behält, wenn `include_only` nicht leer ist, nur die passenden Namen. Muster sind Globs ohne Beachtung der Groß-/Kleinschreibung (`*`, `?`).

Der Standard (`inherit = "all"`, `ignore_default_excludes = true`) lässt die Umgebung unberührt, sodass sich nichts ändert, bis Sie eine Richtlinie konfigurieren. Beim nicht persistenten Backend filtert die Richtlinie auch Variablen, die aus Ihrer Login-Shell erfasst wurden, sodass ein Export in einer `.rc`-Datei kein Geheimnis an `exclude` oder `include_only` vorbeischleusen kann. Die persistente Shell ist eine Ausnahme: Sie wendet die Richtlinie auf ihre Basisumgebung an, aber Variablen, die eine `.rc`-Datei beim Login exportiert, werden aus einem Snapshot wiedergegeben und nicht erneut gefiltert; halten Sie dort also Geheimnisse aus den Shell-Startdateien heraus. Die Durchsetzung deckt das Bash-Tool und Terminals unter macOS, Linux und Windows ab.

---

## Ereignisprotokollierung

Sandbox-Ereignisse werden zur Fehlersuche in `~/.crok/sessions` protokolliert. Ereignisse umfassen:

- Angewendetes Profil (welches Profil, Zeitstempel)
- Verstöße (versuchter Zugriff auf verweigerte Pfade)

---

## Wann der Sandbox-Modus sinnvoll ist

**Verwenden Sie `workspace`, wenn:**

- Sie an Ihren eigenen Projekten arbeiten und einen grundlegenden Schreibschutz wollen
- Sie in gemeinsam genutzten Umgebungen laufen und den Umfang von Änderungen begrenzen wollen

**Definieren Sie ein eigenes Profil mit einer `deny`-Liste, wenn:**

- Sie bestimmte Dateien (z. B. `.env` oder Pfade mit Zugangsdaten) zusätzlich zu einem Basisprofil blockieren müssen
- Sie eine Kernel-Durchsetzung brauchen, die `bash`, `grep` und Subagents abdeckt -- nicht nur das Tool `read_file`

**Verwenden Sie `read-only`, wenn:**

- Sie Code prüfen, dem Sie nicht vertrauen
- Sie eine Codebasis ohne das Risiko versehentlicher Änderungen erkunden
- Sie Codeanalysen oder Audits durchführen

**Verwenden Sie `strict`, wenn:**

- Sie nicht vertrauenswürdigen Code oder Code von Drittanbietern analysieren
- Sie in sicherheitsempfindlichen Umgebungen laufen
- Sie maximale Isolation wollen

**Verzichten Sie auf die Sandbox, wenn:**

- Der Agent Abhängigkeiten installieren muss (`npm install`, `pip install`)
- Der Agent Dateien außerhalb des Arbeitsverzeichnisses ändern muss
- Sie in einer vertrauenswürdigen Umgebung arbeiten und maximale Flexibilität wollen

---

## Abwägungen

| Aspekt      | Ohne Sandbox               | Mit Sandbox                     |
| ----------- | -------------------------- | ------------------------------- |
| Sicherheit  | Der Agent hat vollen Systemzugriff | Der Agent ist auf die Profilregeln beschränkt |
| Fähigkeiten | Kann alles tun             | Durch das Profil begrenzt       |
| Leistung    | Kein Overhead              | Vernachlässigbarer Overhead     |
| Wiederherstellung | Sie müssen dem Agent vertrauen | Der Kernel erzwingt die Grenzen |

Die Sandbox setzt Grenzen auf Betriebssystemebene durch -- über Landlock oder einen Mount-Namespace unter Linux und Seatbelt unter macOS --, nicht über eine separate VM.
