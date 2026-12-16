# Skills

Skills sind wiederverwendbare Prompt-Pakete, die Crok um aufgabenspezifische Anweisungen erweitern. Mit ihnen halten Sie eine wiederholbare Vorgehensweise einmal fest, statt sie in jeder Sitzung neu zu erklären. Die Erkennung beim Start überspringt Projekt-Skills und -Befehle in nicht vertrauenswürdigen Ordnern.

---

## Was sind Skills?

Ein Skill ist ein Verzeichnis, das eine `SKILL.md`-Datei enthält. Ihr Markdown-Text sagt Crok, wie es eine bestimmte Art von Aufgabe angehen soll: Schritt-für-Schritt-Anweisungen, Konventionen und Muster für die Tool-Nutzung.

Verwenden Sie einen Skill für eine wiederholbare Vorgehensweise, die zu spezifisch für AGENTS.md, aber zu lang zum erneuten Eintippen ist. Crok aktiviert einen Skill nur, wenn er auf Ihre aktuelle Aufgabe passt.

---

## Skill-Speicherorte

Crok erkennt Skills in diesen Verzeichnissen, in der Reihenfolge ihrer Priorität:

| Speicherort | Geltungsbereich | Priorität | Hinweise |
|----------|-------|----------|-------|
| `./.grok/skills/`, `./.grok/commands/` | Lokal (CWD) | Höchste | Skills des aktuellen Verzeichnisses / Markdown älterer Befehle |
| `<repo_root>/.grok/skills/`, `…/commands/` | Repo | Mittel | Im gesamten Repo geteilt |
| `~/.crok/skills/`, `~/.crok/commands/` | Benutzer | Niedrigste | Persönliche Skills für alle Projekte |
| `~/.claude/skills/`, `~/.claude/commands/` | Benutzer | Niedrigste | Kompatibilität mit Claude Code (konfigurierbar) |
| `./.claude/skills/`, `./.claude/commands/` | Lokal / Repo | Hoch | Projekt-Skills von Claude und ältere benutzerdefinierte Slash-Befehle |
| `~/.cursor/skills/` | Benutzer | Niedrigste | Kompatibilität mit Cursor (konfigurierbar) |
| `./.cursor/skills/` | Lokal / Repo | Hoch | Projekt-Skills von Cursor (wenn Cursor-Kompatibilitäts-Skills aktiviert sind) |

Crok dedupliziert Skills nach Namen -- ein Speicherort mit höherer Priorität überschreibt einen mit niedrigerer. Crok durchsucht außerdem `.agents/skills/` (und `commands/`) auf jeder Ebene (neben `.grok/`) und geht jedes Verzeichnis zwischen Ihrem Arbeitsverzeichnis und dem Repo-Root durch.

Flache `*.md`-Dateien in einem `commands/`-Verzeichnis werden zu vom Benutzer aufrufbaren Slash-Befehlen (Dateiname ohne Endung = Befehlsname), passend zum älteren Layout benutzerdefinierter Befehle von Claude Code.

Die Erkennung von Skills und Befehlen verwendet **nicht** `.gitignore`. Pfade unter bekannten Skill-Wurzeln (`.grok/`, `.agents/`, `.claude/`, `.cursor/`) werden immer geladen, wenn sie auf der Festplatte vorhanden sind -- Teams ignorieren `.claude/**` oft als rein lokale Konfiguration und erwarten trotzdem, dass Projektbefehle im Stil von `/frontend` funktionieren. Um einen Skill auszublenden, verwenden Sie `[skills] ignore` in der Konfiguration (nicht Repo-Ignore-Regeln).

Crok durchsucht standardmäßig die Skill-Verzeichnisse von Claude und Cursor. Um das Durchsuchen eines Anbieters zu beenden, setzen Sie dessen Zelle `skills` unter `[compat.cursor]` oder `[compat.claude]` in `~/.crok/config.toml` auf `false`, oder setzen Sie die Umgebungsvariable `CROK_CURSOR_SKILLS_ENABLED` oder `CROK_CLAUDE_SKILLS_ENABLED` auf `false`. Details finden Sie unter [Konfiguration](05-configuration.md#harness-compatibility). Crok filtert bekannte, vom Anbieter mitgelieferte Standard-Skills (etwa `shell`, `canvas` und `statusline` von Cursor) unabhängig von diesen Einstellungen immer heraus.

### Zusätzliche Skill-Verzeichnisse

Fügen Sie Verzeichnisse hinzu, schließen Sie Pfade aus oder deaktivieren Sie einzelne Skills über `[skills]` in `~/.crok/config.toml`:

```toml
[skills]
paths = ["~/my-team-skills"]          # Additional directories to scan
ignore = ["~/my-team-skills/wip"]     # Paths to exclude (hidden entirely)
disabled = ["wip-skill"]              # Skill names to keep listed but inactive
```

Jeder Eintrag in `paths` ist eine `SKILL.md`-Datei oder ein Verzeichnis, das Crok rekursiv durchläuft. `ignore` blendet einen Skill vollständig aus; `disabled` behält ihn in der Liste, schließt ihn aber vom System-Prompt und vom Aufruf aus. `paths` und `ignore` nehmen Dateisystempfade und unterstützen die Expansion von `~`; `disabled` nimmt Skill-Namen.

`[paths] extra_skill_dirs` wird von `/import-claude` geschrieben. Es fügt keine Skills ein. Legen Sie zusätzliche Verzeichnisse in `[skills] paths` ab.

---

## Einen Skill erstellen

### Verzeichnisstruktur

Jeder Skill liegt in einem eigenen Verzeichnis mit einer `SKILL.md`-Datei:

```
~/.crok/skills/
  commit/
    SKILL.md
  review-pr/
    SKILL.md
  deploy/
    SKILL.md
```

### SKILL.md-Format

Eine Skill-Datei hat YAML-Frontmatter, gefolgt von Markdown-Anweisungen:

```markdown
---
name: commit
description: Create well-formatted git commits following conventional commit standards. Use when the user wants to commit changes or asks for /commit.
---

# Git Commit Skill

Review staged changes and create a commit with a clear, conventional message.

## Steps

1. Run `git diff --staged` to see changes
2. Summarize what changed and why
3. Create commit message following conventional commits format
4. Run `git commit -m "..."` with the message
```

### Zentrale Frontmatter-Felder

| Feld | Beschreibung |
|-------|-------------|
| `name` | Skill-Bezeichner. Verwenden Sie Kleinbuchstaben, Ziffern und Bindestriche, bis zu 64 Zeichen. Crok normalisiert Leerzeichen und Unterstriche zu Bindestrichen. Lassen Sie `name` weg, verwendet Crok den Verzeichnisnamen des Skills. |
| `description` | Was der Skill tut und wann er zu verwenden ist. Crok liest dies, um zu entscheiden, ob der Skill aufgerufen wird. Lassen Sie es weg, verwendet Crok den ersten Absatz des Textes. |

Schreiben Sie eine spezifische `description`. Sie bestimmt, wann Crok den Skill automatisch aufruft. Nennen Sie die auslösenden Formulierungen und Anwendungsfälle.

### Optionale Frontmatter-Felder

Frontmatter-Schlüssel aus mehreren Wörtern verwenden Kebab-Case (Schlüssel aus einem Wort wie `model` werden unverändert geschrieben).

| Feld | Beschreibung |
|-------|-------------|
| `when-to-use` | Auslösende Formulierungen für den automatischen Aufruf, getrennt von `description` gehalten. |
| `allowed-tools` | Tools, die der Skill verwendet, als YAML-Liste oder als durch Komma oder Leerzeichen getrennter String. |
| `argument-hint` | Hinweistext in der Autovervollständigung der Slash-Befehle (zum Beispiel `commit message`). |
| `user-invocable` | Ob Sie den Skill als Slash-Befehl ausführen können. Standardmäßig `true`; setzen Sie `false`, um ihn aus den Slash-Befehlen auszublenden. (Um zu verhindern, dass das Modell einen Skill aufruft, setzen Sie stattdessen `disable-model-invocation`.) |
| `disable-model-invocation` | Bei `true` führt nur Ihr Slash-Befehl den Skill aus -- das Modell kann ihn nicht automatisch aufrufen. Standardmäßig `false`. |
| `model` | Modell-Überschreibung für die Ausführung des Skills. |
| `effort` | Überschreibung des Reasoning-Aufwands. |
| `license` | Lizenzbezeichner (zum Beispiel `Apache-2.0`). |
| `compatibility` | Umgebungsanforderungen (zum Beispiel `Requires git, docker, jq`). |
| `metadata` | Beliebige String-Schlüssel-Wert-Paare. Crok hebt `metadata.author` und `metadata.short-description` für die Anzeige hervor. |

---

## Skills mit /create-skill erstellen

Der Befehl `/create-skill` führt Sie interaktiv durch die Erstellung eines neuen Skills. Crok fragt, was Sie möchten, entwirft die Dateien und schreibt sie auf die Festplatte.

### So funktioniert es

Wenn Sie `/create-skill` ausführen, geht Crok so vor:

1. **Anforderungen sammeln.** Crok fragt nach dem Skill-Namen, dem Geltungsbereich, unter dem er gespeichert werden soll, und einer Beschreibung des Workflows, den Sie festhalten möchten. Verwenden Sie einen Namen aus Kleinbuchstaben, Ziffern und Bindestrichen (2–64 Zeichen, beginnend und endend mit einem Buchstaben oder einer Ziffer).

2. **Die Beschreibung entwerfen.** Crok schreibt eine `description`, die angibt, was der Skill tut, welche Formulierungen ihn auslösen und wie der Slash-Befehl heißt. Sie genehmigen oder bearbeiten den Entwurf, bevor es weitergeht.

3. **Das Skill-Verzeichnis anlegen.** Crok legt das Verzeichnis `<scope>/.grok/skills/<name>/` an, dazu Unterverzeichnisse `scripts/` oder `references/`, wenn der Skill sie braucht.

4. **SKILL.md schreiben.** Crok schreibt das Frontmatter (`name` und `description`) und einen Markdown-Text mit Anweisungen, zusammen mit allen unterstützenden Dateien.

5. **Prüfen und bestätigen.** Crok liest die Datei zurück, bestätigt, dass sie korrekt geschrieben wurde, und sagt Ihnen, wie Sie den Skill ausführen.

### Einen Geltungsbereich wählen

Crok fragt, wo der Skill gespeichert werden soll:

- **Projekt** (`<repo_root>/.grok/skills/<name>/`) -- nur in diesem Repository verfügbar und über die Versionsverwaltung mit Teammitgliedern teilbar. Crok empfiehlt diesen Geltungsbereich innerhalb eines Git-Repositorys.
- **Benutzer** (`~/.crok/skills/<name>/`) -- in allen Ihren Projekten verfügbar.

Um einen Skill an ein ganzes Team oder eine Organisation zu verteilen, verpacken Sie ihn in einem Plugin und veröffentlichen Sie ihn über einen Marketplace. Siehe [Eigenen Marketplace erstellen](09-plugins.md#create-your-own-marketplace) und [In einer Organisation verteilen](09-plugins.md#distribute-across-an-organization).

Der neue Skill erscheint innerhalb weniger Sekunden im Slash-Menü, weil Crok Skills neu lädt, wenn sich Dateien auf der Festplatte ändern.

---

## Skills verwenden

### Einen Skill über seinen Namen ausführen

Jeder Skill ist ein Slash-Befehl, der nach dem Skill benannt ist. Führen Sie einen aus, indem Sie seinen Namen eingeben:

```
/commit              # Runs the "commit" skill
/review-pr           # Runs the "review-pr" skill
```

Das Ausführen eines Skills lädt seine Anweisungen in die Unterhaltung und weist das Modell an, ihnen zu folgen. Um Argumente zu übergeben, geben Sie sie nach dem Namen ein:

```
/commit fix the build
```

Um Ihre Skills zu durchsuchen, geben Sie `/` ein, um das Slash-Befehl-Menü zu öffnen. Crok listet jeden eingebauten Befehl und Skill auf und filtert sie, während Sie tippen. Um Skills stattdessen über die Kommandozeile aufzulisten, führen Sie `crok inspect` aus (siehe [Skill-Details ansehen](#viewing-skill-details)).

### Qualifizierte Namen

Kollidiert der Name eines Skills mit einem anderen Skill oder einem eingebauten Befehl, hält Crok **beide** aufrufbar. Der eingebaute Befehl behält den einfachen Namen (`/compact`, `/model`, …). Der Skill wird unter einem qualifizierten Namen angeboten, dem sein Geltungsbereich vorangestellt ist -- `local:`, `repo:`, `user:` oder der Plugin-Name:

```
/local:commit        # The "commit" skill from ./.grok/skills/
/user:commit         # The "commit" skill from ~/.crok/skills/
/acme:login          # A plugin skill named "login" (built-in /login is unchanged)
```

Wenn Sie `/compact` im Slash-Menü eingeben, werden beide Zeilen angezeigt, mit einem rechtsbündigen Badge **built-in** oder **skill · Plugin-Name**, damit Sie sie unterscheiden können. Benennen Sie den Skill (oder sein Verzeichnis) um, wenn Sie den einfachen Namen `/name` stattdessen für den Skill möchten.

`crok inspect` kennzeichnet kollidierende Skills mit `[collides with /login → /acme:login]`.

### Automatischer Aufruf

Crok kann einen Skill von sich aus aufrufen, wenn es eine passende Aufgabe erkennt. Crok gleicht Ihren Prompt mit den Feldern `description` und `when-to-use` des Skills ab, schreiben Sie also beide so, dass sie die auslösende Situation beschreiben.

Sagt die Beschreibung eines Skills zum Beispiel „Use when the user wants to commit changes“, kann der Satz „commit my changes“ diesen Skill automatisch auslösen. Um einen ausdrücklichen Slash-Befehl zu verlangen und den automatischen Aufruf zu verhindern, setzen Sie `disable-model-invocation: true` im Frontmatter.

---

## Skill-Details ansehen

Führen Sie `crok inspect` aus, um jeden von Crok erkannten Skill zusammen mit dem Rest Ihrer Konfiguration zu sehen:

```bash
crok inspect          # Human-readable summary
crok inspect --json   # Machine-readable report
```

In der menschenlesbaren Ausgabe listet der Abschnitt Skills den Namen jedes Skills und seine Quelle auf -- `project`, `user`, `bundled`, `config` (ein Eintrag in `[skills].paths`), `server` (Skills, die in verwalteten Workspaces aus dem Skill-Store synchronisiert wurden) oder `plugin: <name>`. Crok kennzeichnet jeden über `[skills].disabled` oder von einer deaktivierten Anbieteroberfläche deaktivierten Skill mit `[disabled]`.

Der Bericht berücksichtigt Ihre `[skills]`-Konfiguration auf dieselbe Weise wie eine Live-Sitzung: Skills aus `paths` werden aufgelistet, Skills unter einem `ignore`-Präfix werden ausgeblendet, und in `disabled` genannte Skills bleiben aufgelistet, aber mit `[disabled]` gekennzeichnet.

Der `--json`-Bericht enthält die vollständigen Details zu jedem Skill: seinen `name`, `description`, `source` (mit dem Pfad zur SKILL.md-Datei) und das Flag `userInvocable`. Skills, deren einfacher Slash-Name umstritten ist -- durch einen eingebauten Befehl oder einen anderen Skill --, enthalten außerdem `collidesWith` (der umstrittene Name) und `invocableAs` (der qualifizierte Befehl, den Sie eingeben).

---

## Mitgelieferte Skills und Plugin-Skills

Crok verteilt Plattform-Skills getrennt von Ihren persönlichen Skills. Mitgelieferte Skills werden unter `~/.crok/bundled/skills/` zwischengespeichert; Crok schreibt sie nie nach `~/.crok/skills/`. Ein gleichnamiger lokaler, Repo- oder Benutzer-Skill überschreibt die mitgelieferte Kopie. `crok inspect` beschriftet jede Definition mit ihrer tatsächlichen Quelle. (Ein gleichnamiger Plugin-Skill überschreibt keinen nativen Skill; er bleibt unter seiner qualifizierten Form `plugin:name` verfügbar.)

Skills können auch aus Plugins stammen. Wenn Sie ein Plugin installieren, das Skills enthält, erscheinen sie neben Ihren Benutzer- und Projekt-Skills. `crok inspect` beschriftet jeden von einem Plugin bereitgestellten Skill mit seiner Quelle als `plugin: <name>`.

Weitere Informationen zur Installation von Plugins, die Skills bereitstellen, finden Sie im [Plugins-Handbuch](09-plugins.md).

---

## Bewährte Vorgehensweisen

1. **Schreiben Sie spezifische Beschreibungen.** Die Beschreibung steuert den automatischen Aufruf. „Create git commits“ ist zu vage; „Create well-formatted git commits following conventional commit standards. Use when the user wants to commit changes or asks for /commit.“ funktioniert besser.

2. **Nehmen Sie konkrete Schritte auf.** Skills funktionieren am besten, wenn sie Crok eine klare, geordnete Vorgehensweise vorgeben.

3. **Nennen Sie Tools beim Namen.** Stützt sich ein Skill auf bestimmte Tools (etwa `run_terminal_cmd` oder `search_replace`), nennen Sie sie, damit das Modell weiß, was es verwenden soll.

4. **Halten Sie Skills fokussiert.** Schreiben Sie einen Skill pro Workflow. Ein Skill „deploy“ und ein Skill „rollback“ funktionieren besser als ein einziger Skill „deploy-and-rollback“.

5. **Versionieren Sie Projekt-Skills.** Committen Sie `.grok/skills/` in Ihr Repository, damit das ganze Team profitiert. Benutzer-Skills in `~/.crok/skills/` bleiben persönlich und ungeteilt.

6. **Testen Sie durch Ausführen.** Rufen Sie `/name` auf und bestätigen Sie, dass der Skill funktioniert, bevor Sie sich auf den automatischen Aufruf verlassen.

7. **Halten Sie den Text unter dem Dateilese-Limit.** Crok fügt höchstens die ersten 25.000 Token eines Skill-Textes inline ein (dasselbe Limit wie bei `read_file`). Legen Sie lange Referenzmaterialien in Geschwisterdateien ab und weisen Sie Crok an, sie mit einem Zeilen-Offset und -Limit zu lesen.
