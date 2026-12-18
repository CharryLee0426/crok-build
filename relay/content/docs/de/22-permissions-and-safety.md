# Berechtigungen und Sicherheit

Steuern Sie, worauf Crok zugreifen und was es tun darf: Berechtigungsmodi, Allow-/Ask-/Deny-Regeln, Hooks und die optionale Sandbox auf Betriebssystemebene.

- **Modi** legen fest, wie oft Crok um Genehmigung bittet (always-approve, auto, ask und verwandte).
- **Regeln** legen innerhalb dieser Grundlinie fest, welche Tools erlaubt, nachgefragt oder blockiert werden.

---

## Berechtigungsmodi

Wenn Crok eine Datei bearbeitet, einen Befehl ausführt oder ein externes Tool aufruft, hält es möglicherweise für eine Genehmigung an. Berechtigungsmodi steuern, wie oft das geschieht.

Modi legen eine Grundlinie fest. Allow-, Ask- und Deny-[Regeln](#configuring-permissions) gelten weiterhin zusätzlich zu jedem Modus.

### Ausgangspunkte

| Situation | Modus |
| --------- | ---- |
| Interaktive TUI | Standard (ask), oder auto für weniger Abfragen mit Prüfungen im Hintergrund |
| Skripte, SDKs, CI, Agent-Server | Always-approve; fügen Sie [Deny-Regeln](#configuring-permissions) oder Hooks für harte Grenzen hinzu |

```bash
crok -p "Run the tests" --always-approve
crok agent --always-approve stdio
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

ACP-Clients können `"_meta": { "yoloMode": true }` bei `session/new` setzen. Siehe [Agent-Modus](15-agent-mode.md#automation-and-sdks).

### Verfügbare Modi

| Modus | Was ohne Nachfrage läuft | Am besten für |
| ---- | ------------------------ | -------- |
| `default` (**ask**) | Schreibgeschützte Tools und eingebaute schreibgeschützte Shell-Befehle | Interaktive tägliche Nutzung |
| `acceptEdits` | Dateiänderungen ohne Abfrage | Lokales Programmieren, bei dem Sie Diffs später prüfen |
| `plan` | Aus Kompatibilitätsgründen akzeptiert; nutzen Sie den [Plan-Modus](19-plan-mode.md) für gesteuerte Planung | Claude-kompatible Einstellungen |
| `auto` | Arbeit, die die Sicherheitsprüfung erlaubt; andere Aufrufe werden blockiert oder eskaliert | Interaktive Sitzungen mit weniger Abfragen |
| `dontAsk` | Nur vorab genehmigte Tools und die eingebaute schreibgeschützte Behandlung | Strikte CI-Allowlists |
| `bypassPermissions` (**always-approve**) | Tool-Aufrufe im Allgemeinen (`deny`-Regeln, Hooks und einige Shell-`ask`-Regeln gelten weiterhin) | Vertrauenswürdige Automatisierung und Agent-Server |

**Always-approve** ist der Produktname; Konfiguration und Claude-kompatible Einstellungen können für denselben Modus `bypassPermissions` verwenden. Always-approve und auto schließen sich gegenseitig aus (always-approve hat Vorrang, wenn beide angefordert werden).

### So legen Sie den Modus fest

**Interaktive TUI:** `Shift+Tab` / `Ctrl+O`, `/always-approve` oder `/auto`, oder `/settings` ([Tastenkürzel](03-keyboard-shortcuts.md), [Befehle](04-slash-commands.md)).

**CLI:**

```bash
crok --always-approve -p "Run the test suite"
crok --permission-mode auto
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

**Konfiguration:**

```toml
[ui]
permission_mode = "always-approve"   # or "auto", "ask", …
```

Das Claude-kompatible `defaultMode` in `.claude/settings.json` wird ebenfalls unterstützt (siehe [Claude-kompatible Einstellungen](#3-claude-code-compatibility-claudesettingsjson)). Die CLI überschreibt die Konfiguration für diesen Prozess.

### Always-approve

Überspringt gewöhnliche Berechtigungsabfragen, sodass Tools laufen, ohne auf einen Klick zu warten. `deny`-Regeln, Hooks und einige Shell-`ask`-Regeln gelten weiterhin. Administratoren können den Modus sperren (unten).

| Mechanismus | Beispiel |
| --------- | ------- |
| CLI | `--always-approve` (Alias `--yolo`) oder `--permission-mode bypassPermissions` |
| Konfiguration | `[ui] permission_mode = "always-approve"` |
| Interaktiv | `/always-approve`, `Ctrl+O` |
| ACP | `_meta.yoloMode: true` bei `session/new` |

#### Always-approve mit harten Grenzen

Behalten Sie always-approve für Automatisierung bei und fügen Sie Deny-Regeln für Pfade oder Befehle hinzu, die nie ausgeführt werden sollen:

```toml
# project .grok/config.toml
[ui]
permission_mode = "always-approve"

[permission]
deny = [
  "Bash(rm -rf *)",
  "MCPTool(sales__delete_*)",
]
```

```bash
crok -p "Deploy the service" --always-approve --deny 'Bash(rm -rf *)'
```

Deny gewinnt immer gegenüber Allow und gegenüber dem normalen Durchlass von always-approve. Siehe [Berechtigungen konfigurieren](#configuring-permissions).

### Auto-review-Modus

`permission_mode = "auto"`, `/auto` oder `Shift+Tab`. Verringert interaktive Abfragen, indem viele Tool-Aufrufe vor der Ausführung geprüft werden. Routinemäßige lokale Arbeit läuft oft durch. Ein Aufruf, den der Klassifizierer nicht automatisch erlaubt, zeigt eine Berechtigungsabfrage, damit Sie ihn erlauben oder ablehnen können. In nicht interaktiven Sitzungen (`crok -p`, nicht identifiziertes stdio) schlägt derselbe Aufruf fehl und wird dem Modell gemeldet (zum Beispiel `Auto mode blocked this action …`).

Für Automatisierung, die Tools ohne interaktive Genehmigung ausführen muss, verwenden Sie always-approve (und Deny-Regeln, wenn Sie harte Blockaden brauchen) statt Auto-review allein.

### Always-approve deaktivieren (Administratoren)

Organisationen können verhindern, dass always-approve über die CLI, die TUI oder `/always-approve` aktiviert wird. Legen Sie dies in `requirements.toml` fest (auf Benutzerebene unter `~/.crok/` oder systemweit unter `/etc/grok/`, für eine Durchsetzung, die Benutzer nicht entfernen können):

```toml
[ui]
disable_bypass_permissions_mode = true
```

Verwenden Sie `permission_mode` nicht für diese Sperre; dieser Schlüssel ist ein umschaltbarer Standard. Der ältere Schlüssel `[ui] yolo = false` in `requirements.toml` deaktiviert aus Kompatibilitätsgründen ebenfalls always-approve.

Crok kann weiterhin Berechtigungs-**Regeln** im Claude-Stil aus verwalteten Einstellungen laden; always-approve wird mit `requirements.toml` gesperrt, wie oben gezeigt.

---

## Wie ein Tool-Aufruf autorisiert wird

Fordert das Modell ein Tool an, erfolgen die folgenden Prüfungen in dieser Reihenfolge:

1. **`PreToolUse`-Hooks**. Ein Hook kann einen Tool-Aufruf vor jeder anderen Prüfung ablehnen. Ein Hook, der einen Aufruf zulässt, überspringt die folgenden Prüfungen nicht; er verzichtet nur darauf abzulehnen. Siehe [10-hooks.md](10-hooks.md).

2. **Berechtigungsregeln** (aus Konfigurationsdateien oder den Flags `--allow`/`--deny`)
   - Eine passende `deny`-Regel lehnt den Aufruf ab. `deny` gewinnt gegenüber jeder anderen Regel.
   - Eine passende `ask`-Regel fragt Sie, auch bei Dateilesevorgängen, Suchen und Shell-Befehlen, die sonst automatisch genehmigt würden.
   - Eine passende `allow`-Regel genehmigt den Aufruf.

3. **Gemerkte Freigaben**. Genehmigungen pro Befehl, die Sie bei früheren Abfragen gespeichert haben, gelten hier, begrenzt auf das aktuelle Projekt. Eine vorhandene Freigabe kann eine `ask`-Regel erfüllen, statt erneut zu fragen. Befehle auf der [Liste gefährlicher Befehle](#dangerous-commands) fragen erneut, statt ein gemerktes Präfix zu verwenden. Siehe [Interaktive Genehmigungen](#interactive-approvals-and-where-they-persist).

4. **Eingebaute automatische Genehmigungen**. Schreibgeschützte Tools und eine feste Menge schreibgeschützter Shell-Befehle laufen ohne Abfrage (siehe unten).

5. **Abfragerichtlinie** (festgelegt durch den [Berechtigungsmodus](#permission-modes)): Sie fragen, den Aufruf automatisch genehmigen oder automatisch ablehnen.

[Always-approve](#always-approve) schließt diese Pipeline nach Schritt 2 kurz: `deny`-Regeln, Hooks und `ask`-Regeln, die auf Segmente eines Shell-Befehls passen, gelten weiterhin, aber gemerkte Freigaben (einschließlich gemerkter „Nie erlauben“-Einträge) werden nicht befragt, und `ask`-Regeln für Nicht-Shell-Tools fragen nicht.

---

## Operationen, die standardmäßig nie nachfragen

Die folgenden Operationen werden als schreibgeschützt behandelt und laufen in jedem Modus, auch `dontAsk`, ohne Abfrage, es sei denn, eine passende `deny`-Regel oder ein Hook blockiert sie. Eine `ask`-Regel erzwingt eine Abfrage bei Dateilesevorgängen, Suchen und Shell-Befehlen (siehe [Wie ein Tool-Aufruf autorisiert wird](#how-a-tool-call-is-authorized)).

### Schreibgeschützte Tools

- `read_file`
- `list_dir`
- `grep` (Inhaltssuche)
- `web_search`
- `todo_write`
- `get_command_or_subagent_output` / `kill_command_or_subagent` (Subagent-Steuerung)
- Skills aufrufen

### Schreibgeschützte Shell-Befehle

Nach dem Aufteilen verketteter Befehle (bei `&&`, `||`, `;` und Pipes) werden die folgenden Befehle als schreibgeschützt erkannt, wenn sie als primärer Befehl auftreten. Diese Liste wird an Wortgrenzen abgeglichen, sodass `ls` nicht auf `lsof` oder `less` passt. (Ihre eigenen `Bash(...)`-Regeln werden anders abgeglichen; siehe [Referenz zum Regelabgleich](#rule-matching-reference).)

**Dateisystem (schreibgeschützte Ansicht):**
- `ls`, `cat`, `pwd`, `date`, `whoami`, `hostname`, `uptime`, `ps`
- `head`, `tail`, `wc`, `sort`, `uniq`, `tr`, `cut`

**Git (schreibgeschützt):**
- `git status`, `git branch`, `git log`, `git diff`, `git ls-files`, `git show`, `git rev-parse`
- `git blame`, `git describe`, `git merge-base`, `git shortlog`
- `git check-ignore`, `git check-attr`, `git cat-file`, `git ls-tree`, `git show-ref`, `git for-each-ref`, `git rev-list`, `git name-rev`, `git count-objects`

**Suche und Inspektion:**
- `grep`, `rg` (nicht `rg --pre` / `rg --pre=…`, die pro Datei einen Präprozessor starten)

**Kubernetes (schreibgeschützt):**
- `kubectl get`, `kubectl logs`, `kubectl describe`

> **Hinweis:** `tee` steht nicht auf dieser Liste, weil es seine Eingabe in beliebige Dateien schreiben kann. `cargo check` steht nicht auf dieser Liste, weil es `build.rs`, Proc-Macros und jeden `build.rustc-wrapper` aus dem Repo kompiliert und ausführt (im Ask-Modus fragt es daher nach; der Auto-Modus kann `cargo` heuristisch weiterhin als Projekt-Code-Runner erlauben). `sort --compress-program=…` (einschließlich eindeutiger Abkürzungen langer Optionen), Überschreibungen mit `git -c` / `--config-env` und ein Git-Befehl, dessen lokale/Worktree-Konfiguration einen ausführbaren Hook installiert (`core.fsmonitor`, ein Treiber `diff.*.command`/`textconv`/`external` oder ein Shell-`alias.<safe-subcommand> = !…`), heben eine Untergrenze auf Anfrageebene an und fragen nach, statt automatisch zu genehmigen, es sei denn, der Benutzer hat genau dieses vollständige Skript freigegeben oder always-approve ist aktiviert.

Diese Prüfungen gelten pro Segment. In einem Befehl wie `ls && rm -rf /` wird das Segment `ls` als schreibgeschützt erkannt, das Segment `rm` steht aber nicht auf der Liste. Im Modus `default` fragt das Segment `rm` nach; unter `dontAsk` wird es abgelehnt.

---

---

## Berechtigungen konfigurieren

Crok liest Berechtigungsregeln aus drei kompatiblen Quellen. Regeln aus allen Quellen werden zu einer Menge zusammengeführt; die Wirkung einer Regel hängt von ihrer Aktion ab (`deny` > `ask` > `allow`), nicht davon, aus welcher Datei sie stammt.

### Wo Berechtigungsregeln liegen (Geltungsbereiche)

Berechtigungsregeln können global (alle Projekte), projektbezogen (ein Repository) oder innerhalb eines Projekts persönlich für Sie gelten:

| Geltungsbereich | Datei | Mit Teammitgliedern geteilt |
|-------|------|-----------------------|
| Global (alle Projekte) | `~/.crok/config.toml` | Nein |
| Projekt (committet) | `<project>/.grok/config.toml` | Ja (committen) |
| Projekt (persönlich) | `<project>/.claude/settings.local.json` | Nein (in gitignore aufnehmen) |
| Interaktive Freigaben | Von Crok intern gespeichert, pro Projekt | Nein |

Hinweise zu den Geltungsbereichen:

- Crok erkennt eine `.grok/config.toml` auf jeder Verzeichnisebene vom Repository-Root bis zu Ihrem Arbeitsverzeichnis, sodass ein Unterverzeichnis Regeln zusätzlich zu denen des Repo-Roots hinzufügen kann.
- Regeln aus allen Geltungsbereichen werden zu einer Regelmenge zusammengeführt; `deny` > `ask` > `allow` gilt über Geltungsbereiche hinweg, sodass ein globales `deny` nicht durch ein Projekt-`allow` überschrieben werden kann.
- Crok hat keine native `config.local.toml`. Für persönliche, nicht committete Regeln in einem Projekt verwenden Sie `.claude/settings.local.json`; Crok liest sie direkt (siehe [Claude-Code-Kompatibilität](#3-claude-code-compatibility-claudesettingsjson)).
- Interaktive „Immer erlauben“-Entscheidungen werden außerhalb des Repositorys gespeichert, begrenzt auf das Projekt (siehe [Interaktive Genehmigungen](#interactive-approvals-and-where-they-persist)).

Um Abfragen für einen bestimmten Befehl in einem Projekt zu beenden, fügen Sie der `.grok/config.toml` dieses Projekts (oder `.claude/settings.json`) eine enge Allow-Regel hinzu:

```toml
[permission]
allow = ["Bash(cargo test *)", "Bash(npm run build)"]
```

Das genehmigt nur die aufgeführten Befehle. Der Always-approve-Modus dagegen genehmigt alle Tool-Aufrufe.

### 1. CLI-Flags

```bash
crok -p "Review the API changes" \
  --allow 'Bash(git *)' \
  --allow 'Bash(gh *)' \
  --allow 'Read' \
  --allow 'Grep' \
  --deny 'Bash(rm -rf *)'
```

`--allow RULE` und `--deny RULE` können wiederholt werden und werden immer durchgesetzt.

Beispiele für die Regelsyntax:
- `Bash(git *)` — jeder Befehl, der mit `git ` beginnt
- `Bash(npm run build)` — exakter Befehl (oder Präfix)
- `Bash(git commit:*)` — die Suffix-Form `cmd:*`, gleichbedeutend mit Präfixabgleich auf `git commit`
- `Read(src/**)` — Lesezugriff unter `src/`
- `Edit(**/*.rs)` — jede Rust-Datei bearbeiten
- `Grep` — alle Grep-Operationen
- `MCPTool(my-server__*)` — MCP-Tools eines bestimmten Servers

Die genaue Abgleichssemantik, einschließlich der Auswertung verketteter Befehle und Platzhalter, finden Sie in der [Referenz zum Regelabgleich](#rule-matching-reference).

### 2. Native Konfiguration (`~/.crok/config.toml` und `.grok/config.toml`)

```toml
[permission]
rules = [
  { action = "allow", tool = "bash", pattern = "git *" },
  { action = "allow", tool = "bash", pattern = "gh *" },
  { action = "allow", tool = "read" },
  { action = "allow", tool = "grep" },
  { action = "deny",  tool = "bash", pattern = "rm -rf *" },  # block a dangerous pattern
  { action = "ask",   tool = "edit" },
]
```

Das strukturierte Feld `tool` akzeptiert die kleingeschriebenen Namen `bash`, `read`, `edit`, `grep`, `mcp`, `webfetch` und `websearch`, die den Tool-Klassen unter [Tool-Namen](#tool-names) entsprechen.

Da `deny` immer gewinnt, können Sie diese `allow`-Regeln nicht mit einem allumfassenden `deny` auf `bash` kombinieren, um „nur git/gh erlauben“ auszudrücken; eine Regel `deny tool = "bash"` würde auch `git` und `gh` blockieren. Für „standardmäßig ablehnen“ verwenden Sie `defaultMode: "dontAsk"` in `.claude/settings.json` oder einen `PreToolUse`-Hook (unten).

Regeln aus der globalen `~/.crok/config.toml` und jeder Projekt-`.grok/config.toml` (vom Repo-Root bis zu Ihrem Arbeitsverzeichnis) werden zu einer Regelmenge zusammengeführt, zusammen mit allen Regeln aus `.claude/settings.json`.

Von Ihrer Organisation bereitgestellte verwaltete Konfiguration steuert ebenfalls `[permission]`-Regeln bei: die System-Datei `/etc/grok/managed_config.toml` und eine Kopie auf Benutzerebene, die Crok automatisch unter `~/.crok/managed_config.toml` pflegt. Verwaltete Regeln werden wie Regeln aus jeder anderen Quelle zusammengeführt, mit zwei Eigenschaften, die für verwaltete `allow`-Regeln spezifisch sind: Ihre eigenen `deny`- und `ask`-Regeln gewinnen gegenüber einem verwalteten `allow` (Schweregrad-Reihenfolge), und ein allumfassendes verwaltetes `allow` wird ignoriert, wenn always-approve gesperrt ist. Für Regeln, die Benutzer nicht wegbearbeiten können, verwenden Sie die root-eigene System-Datei `/etc/grok/requirements.toml`.

Berechtigungsregeln aus jeder Quelle werden einmal gelesen, wenn eine Sitzung startet. Änderungen gelten für die nächste Sitzung.

Der native Abschnitt `[permission]` akzeptiert auch die kompakte String-Array-Form `allow` / `deny` / `ask`, mit denselben Regel-Strings wie die Flags `--allow` / `--deny` und `.claude/settings.json`:

```toml
[permission]
deny = [
  "Read(/Users/you/private/**)",
  "Edit(/Users/you/private/**)",
  "Bash(rm -rf *)",
]
allow = [
  "Bash(git *)",
  "Bash(gh *)",
]
```

`deny` gewinnt immer gegenüber `allow` (die Auswertung ist `deny` > `ask` > `allow`), unabhängig von Reihenfolge oder Quelle. Um auch auf Betriebssystemebene Lesezugriffe auf Pfade außerhalb Ihres Projekts zu blockieren, kombinieren Sie Deny-Regeln mit dem Sandbox-Profil `strict` (siehe [18-sandbox.md](18-sandbox.md)).

### 3. Claude-Code-Kompatibilität (`.claude/settings.json`)

Crok liest `~/.claude/settings.json` und `~/.claude/settings.local.json` sowie die projektbezogenen `<project>/.claude/settings.json` und `settings.local.json` (bis zum Repo-Root aufwärts). Die native `.grok`-Quelle für Berechtigungsregeln ist `config.toml`, im Abschnitt oben beschrieben.

Beispiel:

```json
{
  "permissions": {
    "defaultMode": "dontAsk",
    "allow": [
      "Read",
      "Grep",
      "Bash(git *)",
      "Bash(gh *)"
    ],
    "deny": [
      "Bash(rm -rf *)"
    ]
  }
}
```

Unterstützte Werte für `defaultMode` sind unter anderem `default`, `auto`, `acceptEdits`, `bypassPermissions`, `dontAsk` und `plan`. Crok liest `defaultMode` an seinem kanonischen Ort unter `permissions`; ein `defaultMode` der obersten Ebene wird ebenfalls akzeptiert, wenn der verschachtelte Schlüssel fehlt.

Einträge in `permissions.allow`, `permissions.deny` und `permissions.ask` werden in native Regeln übersetzt und dann mit der Semantik aus der [Referenz zum Regelabgleich](#rule-matching-reference) abgeglichen. Hinweise zur Übersetzung:

- Regeln für MCP-Tools können entweder die Form `mcp__server__tool` aus `.claude/settings.json`-Dateien oder die native Form `MCPTool(server__tool)` verwenden (siehe [MCP-Regeln](#mcp-rules)).
- Regeln, die ein nicht erkanntes Tool nennen, und Parameterregeln wie `Agent(model:opus)` werden mit einer Warnung übersprungen, statt das Laden fehlschlagen zu lassen.
- `permissions.additionalDirectories` wird geparst, aber nicht unterstützt.

Sie können vorhandene Claude-Einstellungen interaktiv mit **Ctrl+I** importieren („Claude-Einstellungen importieren“).

---

## Referenz zum Regelabgleich

Dieser Abschnitt definiert genau, wie Regeln abgeglichen werden.

### Bash-Regeln

Ein `Bash(...)`-Muster passt auf einen Befehl (jedes verkettete Segment, bei `allow`-Regeln -- siehe „Verkettete Befehle“ unten) auf zwei Arten:

- **Präfix**: Der Befehl beginnt mit dem Mustertext, Zeichen für Zeichen verglichen. Es gibt keine Wortgrenzen-Anforderung, sodass `Bash(git)` ebenso auf `gitleaks` passt wie auf `git status`. Fügen Sie ein abschließendes Leerzeichen und einen Platzhalter hinzu (`Bash(git *)`), um zu verlangen, dass das Präfix ein ganzes Wort ist.
- **Glob**: Das Muster passt als Glob auf den ganzen Befehl (oder das ganze Segment). `*` kann an jeder Position stehen und passt auf beliebige Zeichen, einschließlich Leerzeichen und Schrägstrichen, sodass `Bash(git * main)` auf `git checkout main` passt. `?` und `[...]` werden ebenfalls unterstützt.

Der Abgleich beachtet die Groß-/Kleinschreibung. Führende Leerzeichen im Befehl werden vor dem Abgleich entfernt. Bei `deny`- und `ask`-Regeln wird der rohe Befehls-String ansonsten nicht normalisiert; Prüfungen auf Segmentebene gleichen zusätzlich normalisierte Formen ab (siehe unten).

Ein abschließendes Suffix `:*` bei einer Bash-Regel wird zu einem einfachen Präfix gekürzt: `Bash(git commit:*)` wird zum Präfix `git commit`. Da Präfixe keine Wortgrenze haben, blockiert ein als `Bash(sed:*)` geschriebenes `deny` auch Befehle wie `sed-custom`.

**Verkettete Befehle.** Crok parst jeden Befehl wie eine Shell und teilt ihn bei `&&`, `||`, `;`, `|` und Zeilenumbrüchen auf. Die Regelaktionen behandeln Segmente unterschiedlich:

- `deny`- und `ask`-Regeln werden gegen jedes Segment und gegen den ganzen String geprüft. Ein verweigertes Segment lehnt den gesamten Befehl ab.
- `allow`-Regeln sind konjunktiv: Der Befehl wird per Regel nur dann automatisch genehmigt, wenn **jedes** Segment unabhängig auf eine Allow-Regel passt. `Bash(git *)` genehmigt `git status && git diff`, aber nicht `git status && rm -rf /` — das Segment `rm` passt auf keine Allow-Regel, sodass der Befehl in die normale Behandlung des Modus fällt (eine Abfrage im Modus `default`; der Klassifizierer im Modus `auto`, der ihn dennoch genehmigen oder blockieren kann; eine Ablehnung unter `dontAsk`). Eine einzelne Allow-Regel kann daher nie eine Kette genehmigen, die einen fremden Befehl einschmuggelt.

> **Allow-Regeln sind keine geschlossene Allowlist.** Ein Befehl, der auf keine Allow-Regel passt, wird dadurch nicht abgelehnt — er fällt in den Modus. Im Modus `auto` kann der Klassifizierer Befehle genehmigen, die Ihre Regeln nie erwähnen. Für Richtlinien mit „standardmäßig ablehnen“ verwenden Sie `dontAsk` (oder always-approve plus `deny`-Regeln für harte Blockaden), wie unter [Berechtigungen konfigurieren](#configuring-permissions) beschrieben.

Befehle, die sich nicht in einfache Segmente aufteilen lassen (Subshells, Befehlssubstitution `$(...)`, Backticks, Hintergrund-`&`, Kontrollfluss), fragen als eine Einheit nach, wenn Bash-Einschränkungen konfiguriert sind.

Jedes Segment wird vor dem Regelabgleich normalisiert. Führende Umgebungszuweisungen wie `RUST_LOG=debug` werden entfernt, und eine feste Menge von Wrappern (`timeout`, `nice`, `ionice`, `chrt`, `stdbuf`, `env`) wird abgeschält, sodass Regeln auf den inneren Befehl passen: `Bash(npm test *)` genehmigt `RUST_LOG=debug timeout 30 npm test --workers=4`. Das gilt für `deny`-, `ask`- und `allow`-Regeln, gemerkte Freigaben und die Liste schreibgeschützter Befehle.

Einige weitere Abgleichsdetails:

- Regeln gelten auch innerhalb eines wörtlichen Skripts, das an `bash -c` übergeben wird. Bei `allow` muss jeder Befehl in diesem Skript selbst erlaubt sein.
- Wrapper, die nicht auf der Liste stehen (`sudo`, `xargs`, `nohup`, …), werden nicht abgeschält. Schreiben Sie Regeln, die sie ausdrücklich nennen.
- Kann der Parser eine Form nicht sicher abschälen (zum Beispiel `env -S`), fragt der Befehl nach, statt auf eine `allow`-Regel zu passen.
- Der Abgleich sieht geparste wörtliche Wörter, durch einzelne Leerzeichen verbunden, ohne Shell-Anführungszeichen. Wiederhergestellte Dateinamen-Variablen behalten ihre geschriebene Schreibweise; Werte werden für den Regelabgleich nie expandiert.
- Eine `allow`-Regel kann eine Dateinamen-Variable in Anführungszeichen abdecken, wenn sie ein Dateioperand von `ls` oder `rg` ist, der auf `--` folgt, ein wörtliches Präfix `/` oder `./` trägt oder früher im selben Skript einen wörtlichen Pfad zugewiesen bekam; `echo`, `head` und `tail` dürfen nur mit wörtlichen Argumenten daneben stehen, und dynamische Optionen, Schreibvorgänge, andere Programme und Read-/Edit-Einschränkungen fragen weiterhin nach. Die Variable behält ihre geschriebene Schreibweise, Anführungszeichen eingeschlossen (`rg -n ERROR "$LOG"`), gleichen Sie sie also mit `*` ab. Ask und Auto beachten beide ein solches deckendes `allow` (und eine exakte gemerkte Freigabe für das ganze Skript) ohne den Klassifizierer; andere Skripte mit variablen Argumenten gehen in Auto an den Klassifizierer.

### Gefährliche Befehle

Eine eingebaute Liste (`rm`, `chmod`, `chown`, `chgrp`, `chattr`, `pkill`, `kill`, `killall`, `git push`) fragt auch dann nach, wenn ein Segment durch ein gemerktes Befehlspräfix oder die Liste schreibgeschützter Befehle abgedeckt ist. Eine ausdrückliche `allow`-Regel in der Konfiguration genehmigt sie, und der Always-approve-Modus genehmigt sie wie jeden anderen Befehl automatisch; verwenden Sie `deny`-Regeln, um sie bedingungslos zu blockieren. Prüfen Sie Regeln wie `Bash(rm *)` sorgfältig, bevor Sie sie als Allow-Regeln hinzufügen.

### Read-, Edit- und Grep-Regeln

Pfadmuster sind Globs, die nach der lexikalischen Normalisierung gegen den Tool-Pfad abgeglichen werden (`.`/`..` aufgelöst; relative Pfade mit dem Arbeitsverzeichnis der Sitzung verbunden). Ein Tool-Pfad mit Präfix `~` wird wörtlich abgeglichen — nie mit dem Arbeitsverzeichnis verbunden —, weil Tools `~` erst nach der Berechtigungsprüfung zum Home-Verzeichnis expandieren:

- `*` und `?` überschreiten `/` nicht; `**` schon. `Read(src/*)` passt auf `src/main.rs`, aber nicht auf `src/nested/mod.rs`; verwenden Sie `Read(src/**)` für den ganzen Baum.
- Ein bloßer Dateiname passt nur auf genau diesen String. Verwenden Sie `**/.env`, um `.env` in jeder Tiefe zu treffen.
- Es gibt keine Anker-Präfixe: Ein führendes `//` oder `~/` in einem Muster wird als wörtlicher Glob-Text behandelt. Schreiben Sie stattdessen Muster mit absoluten Pfaden oder `**/`-Muster.
- Da `.`/`..` vor dem Abgleich aufgelöst werden, lassen sich verwurzelte Muster nicht durch Traversierung umgehen: `Read(./**)` beschränkt sich auf das Arbeitsverzeichnis (bloße relative Pfade wie `src/main.rs` passen; `./../../etc/passwd` nicht), und `Read(src/**)` bleibt unter `src/`. Nicht verwurzelte Muster (`*` oder ein führendes `**` wie in `**/*.rs`) passen absichtlich in jeder Tiefe und überall.
- `Read`-Regeln steuern auch `grep`-Suchen; `Grep(...)`-Regeln passen nur auf grep.
- Native Read-/Edit-/Grep-Prüfungen folgen Symlinks im Pfad bei deny und ask auf das aufgelöste Ziel. Ein `allow`, das nur auf das aufgelöste Ziel passt, gewährt kein allow für das Tool-Argument.
- Ein Symlink im Pfad, der sich nicht auflösen lässt, fragt nach, wenn für dieses Tool eine Deny- oder Ask-Dateiregel gilt.

`Read`- und `Edit`-Deny-Regeln gelten zusätzlich für Dateipfade, die Shell-Befehle berühren (zum Beispiel `cat` oder `sed` auf einem verweigerten Pfad), einschließlich wörtlicher Inline-Skripte, die mit `-c` an `bash`, `sh`, `dash`, `zsh` oder `ksh` übergeben werden. Die Prüfung auf Shell-Ebene verwendet dieselbe, das Arbeitsverzeichnis berücksichtigende Normalisierung und dasselbe Folgen von Symlinks bei deny/ask wie die oben beschriebenen direkten Tools Read/Edit/Grep (ein absoluter Operand unter dem Arbeitsverzeichnis passt auch auf verwurzelte Regeln wie `Read(src/**)`). Für eine Durchsetzung auf Betriebssystemebene, die jeden Prozess abdeckt, kombinieren Sie Deny-Regeln mit der Sandbox ([18-sandbox.md](18-sandbox.md)).

### MCP-Regeln

`MCPTool(...)`-Muster passen auf den vollständigen Crok-Tool-Namen in der Form `server__tool`, mit Glob-Unterstützung: `MCPTool(linear__*)` passt auf jedes Tool des Servers `linear`. Crok-Tool-Namen tragen kein Präfix `mcp__`.

Die in `.claude/settings.json`-Dateien verwendete Regelschreibweise mit `mcp__` wird ebenfalls akzeptiert und auf denselben Matcher umgeschrieben: `mcp__linear` (jedes Tool des Servers `linear`), `mcp__linear__get_issue` (ein Tool), `mcp__linear__*` (jedes Tool des Servers) und `mcp__*` (jedes MCP-Tool).

### WebFetch-Regeln

- `WebFetch(domain:example.com)` passt auf diesen Host und jede Subdomain (`api.example.com`), ohne Beachtung der Groß-/Kleinschreibung und unter Ignorieren eines führenden `www.`. Platzhalter werden innerhalb von `domain:`-Mustern nicht unterstützt.
- Ein Muster ohne das Präfix `domain:` wird als Glob gegen die gesamte URL abgeglichen: `WebFetch(https://api.example.com/*)`.
- Das `navigate` des Browser-Tools wird als Web-Fetch der geöffneten Adresse autorisiert, sodass dieselben Regeln und gemerkten Domains dafür gelten.

### Tool-Namen

Erkannte Tool-Namen: `Bash`, `Read`, `Edit` (und `Write`), `Grep` (und `Glob`), `MCPTool`, `WebFetch`, `WebSearch`. Eine bloße Regel `*` passt auf jedes Tool. Globs werden an der Position des Tool-Namens nicht unterstützt.

Regeln, die ein nicht erkanntes Tool nennen (zum Beispiel `Agent(model:opus)`), werden mit einer Warnung übersprungen, statt das Laden fehlschlagen zu lassen.

### Auswertungsreihenfolge

Regeln aus jeder Quelle werden zu einer Menge zusammengeführt und nach Schweregrad ausgewertet, nicht nach Reihenfolge: Jedes passende `deny` lehnt ab, sonst fragt jedes passende `ask`, sonst genehmigt jedes passende `allow`. Passt keine Regel, fällt die Anfrage zu den eingebauten automatischen Genehmigungen und dann zur Abfragerichtlinie, wie unter [Wie ein Tool-Aufruf autorisiert wird](#how-a-tool-call-is-authorized) beschrieben.

---

## Interaktive Genehmigungen und wo sie bestehen bleiben

Erfordert ein Tool-Aufruf eine Genehmigung, bietet die Berechtigungsabfrage diese Auswahlmöglichkeiten:

- **Einmal erlauben**: diesen einzelnen Aufruf genehmigen.
- **Einmal ablehnen**: ihn ablehnen, optional mit einer Nachricht an das Modell.
- **Always-approve-Modus aktivieren** („Ja, und bei nichts mehr fragen (Modus „Immer genehmigen“)“): genehmigt alle künftigen Tool-Aufrufe, nicht nur den, nach dem gefragt wird.
- **Alle Änderungen in dieser Sitzung erlauben** („Ja, alle Änderungen in dieser Sitzung erlauben“): wird bei Dateiänderungen angezeigt. Diese Freigabe wird nur im Speicher gehalten und überlebt keinen Neustart.
- **Browseraktionen / Computernutzung in dieser Sitzung erlauben** („Ja, Browseraktionen in dieser Sitzung erlauben“): wird für die [Browser- und Computer-Tools](28-browser-and-computer-use.md) angezeigt. Sie umfasst Klicken, Tippen und die anderen Aktionen, die eine Seite oder den Bildschirm verändern; Skripte (`javascript_exec`) und Datei-Uploads werden weiterhin einzeln abgefragt. Wird wie die Freigabe für Änderungen nur im Speicher gehalten.
- **Telefonaktionen in dieser Sitzung erlauben** („Ja, Telefonaktionen in dieser Sitzung erlauben“): wird für das [Telefon-Tool](29-phone-use.md) angezeigt. Sie umfasst Tippen, Eingeben, Wischen und die anderen Aktionen, die etwas auf dem Telefon verändern; das Ansehen des Bildschirms wird nie abgefragt. Wird wie die Freigabe für Änderungen nur im Speicher gehalten.

### „Immer erlauben“ pro Befehl

Eine engere Auswahl von Optionen merkt sich nur den konkreten Befehl, das MCP-Tool oder die Web-Fetch-Domain, nach der gefragt wird, zum Beispiel „Immer erlauben: `cargo test`“. Diese Zeilen sind standardmäßig aktiv. Deaktivieren Sie sie mit:

```toml
# ~/.crok/config.toml
[ui]
remember_tool_approvals = false
```

Organisationen können sie über denselben Schlüssel in `requirements.toml` oder der verwalteten Konfiguration deaktivieren. Bei aktiviertem Gate (dem Standard) erhalten Abfragen zusätzlich:

- **`Immer erlauben: <command>`**, was ein Allow für das Befehlspräfix dauerhaft speichert.
- Eine passende Zeile „Nie erlauben“, die auf dieselbe Weise ein Deny dauerhaft speichert.
- Entsprechende Zeilen „Immer erlauben“ und „Nie erlauben“ für MCP-Tools und Web-Fetch-Domains. Die Zeile „Nie erlauben“ merkt sich immer das exakte Tool (nie einen ganzen Server) oder die exakte Domain, nach der gefragt wird; ein gemerktes Deny gewinnt gegenüber jeder Freigabe, und eine verweigerte Domain deckt auch ihre Subdomains ab.

Das gemerkte Präfix ist auf eine Kurzform des Befehls begrenzt: Schreibgeschützte Befehle speichern nur ihr aufgeführtes Präfix (zum Beispiel `git status`, nicht die vollständige Argumentliste), und andere Befehle speichern ein kurzes führendes Präfix. Die Abfrage zeigt genau, was gemerkt wird, bevor Sie bestätigen.

Befehle auf der [Liste gefährlicher Befehle](#dangerous-commands) (zum Beispiel `git push` und `rm`) beachten nie ein gemerktes *Präfix*: Nur eine exakte Freigabe für den gesamten Befehl zählt, sodass ihre Zeile „Immer erlauben“ standardmäßig den vollständigen Befehl nimmt. Das Genehmigen beendet Abfragen nur für genau diesen Aufruf; andere Argumente fragen erneut nach. Kann keine merkbare Freigabe verhindern, dass ein Skript erneut nachfragt — ein gefährlicher Befehl hinter einem `env`-Präfix oder eine Kette, deren andere Schritte weiterhin eine Genehmigung bräuchten —, wird die Zeile „Immer erlauben“ gar nicht erst angeboten, statt eine Regel zu speichern, die nicht funktionieren würde.

### Persistenz gilt pro Projekt

Interaktive Freigaben werden im eigenen Zustandsverzeichnis von Crok unter Ihrem Home-Verzeichnis gespeichert, begrenzt auf das Git-Repository, in dem Sie Crok gestartet haben (sein Repository-Root), sodass eine am Repo-Root akzeptierte Freigabe auch in Sitzungen gilt, die aus einem Unterverzeichnis desselben Repositorys gestartet wurden. Außerhalb eines Git-Repositorys sind Freigaben auf das Startverzeichnis begrenzt, und jeder Git-Worktree behält seine eigenen Freigaben. Eine in einem Projekt erteilte Freigabe gilt nie in einem anderen, Freigaben werden nicht ins Repository geschrieben, und sie sind nicht zum manuellen Bearbeiten gedacht.

Um die Freigaben eines Projekts einzusehen oder zurückzusetzen, öffnen Sie das Unterverzeichnis `sessions` Ihres Crok-Home (das Verzeichnis `.grok` unter Ihrem Home-Verzeichnis oder `$CROK_HOME`): Jedes dortige Projektverzeichnis (URL-kodierter Scope-Root) enthält eine `permission.toml` (plus Varianten `permission_<client>.toml` pro Client), die die gemerkten Befehlspräfixe, Globs, MCP-Tools/-Server, Web-Fetch-Domains und „Nie erlauben“-Einträge auflistet. Das Löschen der Datei setzt die Freigaben dieses Projekts zurück; der nächste passende Tool-Aufruf fragt wieder nach. Behandeln Sie sie als schreibgeschützten Zustand — um Regeln *hinzuzufügen*, verwenden Sie stattdessen die deklarative `[permission]`-Konfiguration.

Interaktive Freigaben sind persönlicher Zustand pro Rechner. Für eine Allowlist, die Sie im Code-Review prüfen und mit Teammitgliedern teilen können, verwenden Sie stattdessen deklarative Regeln in der `.grok/config.toml` des Projekts.

---

## Bash per Hook auf bestimmte Befehle beschränken

Ein `PreToolUse`-Hook kann eine Allowlist für das Tool `Bash` durchsetzen, die in jedem Berechtigungsmodus gilt. Hooks werden vor dem Berechtigungssystem ausgewertet; ein Hook-Deny stoppt den Aufruf, und ein Hook-Allow fällt in die normalen Berechtigungsprüfungen (Ihre `deny`-Regeln gelten also weiterhin).

> **Hinweis:** Hooks schlagen offen fehl. Stürzt ein Hook-Skript ab, überschreitet es das Timeout oder fehlt es, läuft der Tool-Aufruf weiter, als hätte der Hook ihn zugelassen, und der Fehler wird in der Oberfläche gemeldet. Ein Hook, der als Sicherheitsgrenze dient, muss seine eigenen Fehler behandeln und verkettete Befehle berücksichtigen, wie es das Beispiel unten tut. Siehe [10-hooks.md](10-hooks.md).

### Beispiel: nur `git` und `gh` erlauben

**`~/.crok/hooks/git-gh-only.json`**

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "git-gh-only.sh",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

**`~/.crok/hooks/git-gh-only.sh`**

```bash
#!/bin/sh
# Allow only git and gh commands, including within chained commands.

set -eu

deny() {
  echo '{"decision": "deny", "reason": "'"$1"'"}'
  exit 2
}

INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.toolInput.command // empty')

[ -n "$CMD" ] || deny "Empty command is not allowed"

# Normalize '&&' and '||' to ';' so chains can be checked segment by
# segment, then reject constructs this script cannot inspect.
CMD=$(echo "$CMD" | sed 's/&&/;/g; s/||/;/g')
case "$CMD" in
  *'$('*|*'`'*|*'&'*|*'>'*|*'<'*) deny "Substitution, background, and redirection are not permitted" ;;
esac

# Split on the separators and require every segment to start with git or gh.
echo "$CMD" | tr ';|' '\n\n' | while IFS= read -r SEGMENT; do
  SEGMENT=$(echo "$SEGMENT" | sed 's/^[[:space:]]*//')
  [ -n "$SEGMENT" ] || continue
  case "$SEGMENT" in
    git\ *|git|gh\ *|gh) ;;
    *) deny "Only git and gh commands are permitted. Blocked segment: $SEGMENT" ;;
  esac
done
```

```bash
chmod +x ~/.crok/hooks/git-gh-only.sh
```

Dieser Hook lehnt jeden `Bash`-Befehl ab, es sei denn, jedes verkettete Segment beginnt mit `git` oder `gh`, und weist Befehlssubstitution, Hintergrundausführung und Umleitung grundsätzlich zurück, weil er nicht prüfen kann, was sie ausführen. Er funktioniert in jedem Berechtigungsmodus.

Zur Installation von Hooks, zum JSON-Format, zum Vertrauensmodell für Projekt-Hooks und zu anderen Ereignissen siehe [10-hooks.md](10-hooks.md), das auch ein ergänzendes Beispiel „gefährliche Muster blockieren“ enthält.

---

## Beispielkonfigurationen

### Headless nur git und gh (CI und Automatisierung)

```bash
crok -p "Implement the feature using only git and GitHub CLI" \
  --allow 'Read' \
  --allow 'Grep' \
  --allow 'Bash(git *)' \
  --allow 'Bash(gh *)'
```

Installieren Sie den obigen Hook `git-gh-only`, um jeden anderen `Bash`-Befehl abzulehnen. Für „standardmäßig ablehnen“ bei allen Tools setzen Sie zusätzlich `{"permissions": {"defaultMode": "dontAsk"}}` in `.claude/settings.json`.

### Schreibgeschützter Code-Reviewer

```toml
# .grok/config.toml
[permission]
rules = [
  { action = "allow", tool = "read" },
  { action = "allow", tool = "grep" },
  { action = "deny",  tool = "edit" },
  { action = "deny",  tool = "bash" },
]
```

### Interaktive Entwicklung

Verwenden Sie den Modus `default` plus enge `Bash(...)`-Allow-Regeln für die Befehle, die Sie am häufigsten ausführen (`git`, `cargo test`, `rg` und ähnliche).

---

## Kombination mit der Sandbox

Berechtigungen steuern, was das Modell anfordern darf. Die Sandbox auf Betriebssystemebene (siehe [18-sandbox.md](18-sandbox.md)) steuert, was der Prozess tun kann, selbst nachdem ein Befehl genehmigt wurde.

Empfohlene Kombination für nicht vertrauenswürdigen Code:

1. `dontAsk` plus enge Allow-Regeln oder ein restriktiver Hook
2. `--sandbox strict` oder ein eigenes Profil
3. Projektvertrauen plus Prüfung aller `SessionStart`-Hooks

---

## Berechtigungen in der TUI verwalten

- Berechtigungsentscheidungen erscheinen im Transkript.
- Der Befehl `/always-approve` schaltet den Always-approve-Modus um; andere Modi werden über `defaultMode` festgelegt (siehe [So legen Sie den Modus fest](#how-to-set-the-mode)).
- Berechtigungsabfragen enthalten Optionen „Immer erlauben“ pro Befehl, die nur für das aktuelle Projekt bestehen bleiben (standardmäßig an; deaktivieren mit `[ui] remember_tool_approvals = false`). Siehe [Interaktive Genehmigungen](#interactive-approvals-and-where-they-persist).
- Um Hooks und Plugins zu verwalten, führen Sie `/hooks` oder `/plugins` aus (in den meisten Terminals öffnet auch **Ctrl+L** das Erweiterungs-Modal; in VS Code, Cursor, Windsurf und Zed ist `Ctrl+L` stattdessen das Einwerfen mitten im Turn). Siehe [10-hooks.md](10-hooks.md).

---

## Bewährte Vorgehensweisen

1. **Bevorzugen Sie enge Muster.** `Bash(git *)` gewährt weniger Zugriff als eine bloße Allow-Regel `Bash`.
2. **Kombinieren Sie Ebenen.** `dontAsk`, enge Allow-Regeln, ein restriktiver Hook und die Sandbox schränken jeweils unabhängig ein.
3. **Prüfen Sie Projektkonfiguration aus unbekannten Quellen.** Das Ordner-Vertrauen steuert Projekt-Berechtigungsregeln in `.grok/config.toml` und `.claude/settings.json` sowie das Laden von Projektanweisungen und Skills beim Start. Ein Headless-Start mit diesen Quellen erfordert `--trust` oder eine frühere Freigabe. Prüfen Sie sie und alle Projekt-Hooks, bevor Sie einem unbekannten Checkout vertrauen (siehe [10-hooks.md](10-hooks.md)).
4. **Testen Sie Ihre Richtlinie.** Führen Sie mit gesetztem `defaultMode: "dontAsk"` (oder installiertem `PreToolUse`-Hook) repräsentative Befehle aus und bestätigen Sie, was blockiert wird.
5. **Betrachten Sie die Liste schreibgeschützter Befehle als Komfort, nicht als Sicherheitsgrenze.**

---

## Siehe auch

- [Hooks](10-hooks.md) — PreToolUse und andere Lebenszyklus-Skripte
- [Headless-Modus](14-headless-mode.md) — Einmalige CLI- und Automatisierungs-Flags
- [Agent-Modus](15-agent-mode.md) — ACP, stdio und Agent-Server
- [Sandbox](18-sandbox.md) — Isolationsprofile auf Betriebssystemebene
- [Konfiguration](05-configuration.md) — Struktur der nativen `config.toml`
- [Browser und Computernutzung](28-browser-and-computer-use.md) — Wonach die Browser- und Computer-Tools fragen, bevor sie handeln
- [Telefonnutzung](29-phone-use.md) — Wonach das Telefon-Tool fragt, bevor es handelt
