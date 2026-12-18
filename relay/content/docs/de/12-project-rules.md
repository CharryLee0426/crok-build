# Projektregeln (AGENTS.md)

Mit Projektregeln konfigurieren Sie Crok pro Projekt oder Verzeichnis. Wenn Sie eine AGENTS.md-Datei in Ihr Repository legen, können Sie Coding-Konventionen, Build-Anweisungen, Styleguides und alle weiteren Anweisungen festlegen, denen Crok bei der Arbeit in dieser Codebasis folgen soll. Das Laden beim Start setzt das Vertrauen in den Ordner voraus (`--trust` oder eine interaktive Freigabe).

---

## Was sind Projektregeln?

Projektregeln sind Markdown-Dateien, die Crok liest und seinem Kontext hinzufügt. Crok befolgt ihren Inhalt bei jeder Interaktion in diesem Verzeichnisbaum.

Das ist der wichtigste Mechanismus, um Crok die Konventionen Ihres Projekts beizubringen, sodass Sie sie nicht in jeder Sitzung wiederholen müssen.

---

## Unterstützte Dateinamen

Crok sucht in jedem Verzeichnis nach diesen Dateinamen (in dieser Reihenfolge):

- `Agents.md`
- `Claude.md`
- `CLAUDE.md`
- `CLAUDE.local.md`
- `AGENT.md`
- `AGENTS.md`

Crok lädt jede passende Datei in einem Verzeichnis, sodass ein Ordner mit `AGENTS.md` und `CLAUDE.md` beide beisteuert. Auf Dateisystemen ohne Unterscheidung von Groß- und Kleinschreibung werden Namen, die auf dieselbe Datei verweisen (wie `Agents.md` und `AGENTS.md`), dedupliziert und einmal gezählt. `Claude.md`, `CLAUDE.md` und `CLAUDE.local.md` werden aus Kompatibilität mit Claude-Code-Workflows unterstützt. Ist die Claude-Kompatibilität aktiviert (der Standard), durchsucht Crok außerdem Ihr Home-Verzeichnis `~/.claude/` nach diesen Dateinamen und prüft auf jeder Verzeichnisebene `.claude/CLAUDE.md` und `.claude/CLAUDE.local.md` -- die Orte, die Claude Code für das Projektgedächtnis verwendet. Bei aktivierter Cursor-Kompatibilität wird das Home-Verzeichnis `~/.cursor/` auf dieselbe Weise durchsucht.

### Regelverzeichnisse

Zusätzlich zu AGENTS.md-Dateien durchsucht Crok auf jeder Ebene (`<dir>`) vom Repo-Root bis zum aktuellen Arbeitsverzeichnis Regelverzeichnisse nach `*.md`-Dateien:

| Ort | Hinweise |
|----------|-------|
| `<dir>/.grok/rules/` | Wird immer durchsucht |
| `<dir>/.claude/rules/` | Claude-Kompatibilität (konfigurierbar) |
| `<dir>/.cursor/rules/` | Cursor-Kompatibilität (konfigurierbar) |

Crok durchsucht außerdem Regeln im Home-Verzeichnis, unabhängig davon, wo es startet. Diese Wurzeln sind bereits anbieterspezifisch, daher liegen die Regeln direkt unter `rules/`:

| Ort | Hinweise |
|----------|-------|
| `$CROK_HOME/rules/` (Standard `~/.crok/rules/`) | Wird immer durchsucht; gilt für alle Projekte |
| `~/.claude/rules/` | Gesteuert durch `compat.claude.rules` |
| `~/.cursor/rules/` | Gesteuert durch `compat.cursor.rules` |
| Jeder Eintrag von `[paths] extra_rule_dirs` | Jedes absolute Verzeichnis, das Sie in `config.toml` auflisten; `~` wird erweitert |

Home-Regeln werden zuerst geladen, in der Reihenfolge der Tabelle, danach die Projektdateien vom Repo-Root bis zum aktuellen Verzeichnis. Innerhalb jedes Regelverzeichnisses sind die Dateien alphabetisch sortiert. Um Regeln aus einem Verzeichnis zu laden, das keiner der eingebauten Orte ist, listen Sie es unter `[paths]` auf:

```toml
[paths]
extra_rule_dirs = ["~/team-rules", "/opt/company/grok-rules"]
```

Jede `*.md` direkt in einem aufgelisteten Verzeichnis wird als Regel geladen (Unterverzeichnisse werden nicht durchsucht), in jedem Projekt und unabhängig vom Ordnervertrauen, von der `.gitignore` des Repositorys oder den Kompatibilitätszellen; das Modell erhält sie als Benutzerregeln, und `crok inspect` listet sie als `global` auf. Einträge müssen absolut sein oder mit `~/` beginnen; ein relativer oder fehlender Eintrag lädt nichts. `/import-claude` schreibt Ihre vorhandenen `~/.claude/rules/` hierher, damit sie weiter geladen werden, nachdem der Claude-Kompatibilitätsscan abgeschaltet wurde. Die `rules`-Zellen der Anbieter steuern Home- und Projektregeln unabhängig von den entsprechenden `agents`-Zellen. Die `agents`-Zelle von Claude steuert benannte Dateien unter `~/.claude/` und Projekt-`<dir>/.claude/CLAUDE*.md`; generische Namen der obersten Ebene wie `Claude.md`, `CLAUDE.md` und `CLAUDE.local.md` werden weiterhin erkannt. Siehe [Konfiguration](05-configuration.md#harness-compatibility).

---

## Wie die Erkennung funktioniert

Crok durchsucht Projektregeln in dieser Reihenfolge:

1. **Home-Regeln**: `$CROK_HOME`, dann die aktivierten Quellen `~/.claude/` und `~/.cursor/`, dann `[paths] extra_rule_dirs`
2. **Repo-Regeln**: Innerhalb eines Git-Repos jedes Verzeichnis vom Repo-Root bis zum aktuellen Arbeitsverzeichnis (einschließlich)
3. **Nur CWD**: Außerhalb eines Git-Repos nur das aktuelle Arbeitsverzeichnis

### Beispiel

Gegeben sei diese Projektstruktur:

```
~/projects/my-app/
  AGENTS.md              # "Use TypeScript. Follow ESLint rules."
  src/
    AGENTS.md            # "Prefer functional components."
    components/
      AGENTS.md          # "Use CSS modules for styling."
```

Läuft Crok in `~/projects/my-app/src/components/`, lädt es alle drei Dateien. Die Anweisungen summieren sich, sodass Crok alle sieht.

### Tiefere Dateien haben Vorrang

Crok ordnet die Dateien vom Repo-Root bis zum aktuellen Arbeitsverzeichnis, sodass Dateien in tieferen Verzeichnissen später in seinem Kontext erscheinen und bei widersprüchlichen Anweisungen Vorrang haben. Sagt im obigen Beispiel das Root „Use styled-components“, aber `components/AGENTS.md` sagt „Use CSS modules“, gewinnt die CSS-Modules-Anweisung, weil sie später erscheint.

### Verhalten beim automatischen Laden

- Crok lädt die Dateien vom Repo-Root bis zum aktuellen Arbeitsverzeichnis beim Sitzungsstart automatisch.
- Liest, listet oder bearbeitet Crok Dateien in Verzeichnissen außerhalb dieser Anfangsmenge, erkennt es dort vorhandene Projektanweisungsdateien, vermerkt ihre Pfade und liest sie, wenn sie für die Aufgabe gelten.

---

## Was in Projektregeln gehört

### Coding-Konventionen

```markdown
# Coding Standards

- Use TypeScript for all new code
- Prefer functional components with hooks over class components
- Use `const` by default; only use `let` when reassignment is needed
- Maximum line length: 100 characters
```

### Build- und Testanweisungen

```markdown
# Build & Test

- Run `npm test` before committing
- Use `npm run lint` to check code style
- Build with `npm run build` -- ensure no TypeScript errors
- Integration tests: `npm run test:e2e` (requires Docker)
```

### Styleguides

```markdown
# Style Guide

- Follow the Airbnb JavaScript Style Guide
- Use 2-space indentation
- Always use trailing commas in multi-line arrays/objects
- Prefer template literals over string concatenation
```

### Anforderungen an PRs und Commits

```markdown
# Version Control

- Write commit messages in conventional commits format
- Prefix branch names with `feature/`, `fix/`, or `chore/`
- All PRs require at least one approval before merge
- Squash-merge feature branches
```

### Architekturhinweise

```markdown
# Architecture

- API routes go in `src/routes/` with one file per resource
- Business logic goes in `src/services/`
- Database queries go in `src/repositories/`
- Never import from `src/routes/` in `src/services/`
```

---

## Regeln auf Unterverzeichnisse begrenzen

AGENTS.md-Dateien gelten für den gesamten Verzeichnisbaum, der an ihrem Ordner wurzelt. Nutzen Sie das, um unterschiedliche Teile Ihrer Codebasis mit unterschiedlichen Anweisungen zu versehen:

```
my-monorepo/
  AGENTS.md                    # Monorepo-wide rules
  packages/
    frontend/
      AGENTS.md                # "Use React. Prefer CSS modules."
    backend/
      AGENTS.md                # "Use Express. Follow REST conventions."
    shared/
      AGENTS.md                # "No framework-specific code in this package."
```

---

## Flags für Sitzungsregeln

Um Regeln für eine einzelne Sitzung hinzuzufügen, ohne Dateien zu bearbeiten, übergeben Sie `--rules` (Alias `--append-system-prompt`):

```bash
crok --rules "Always use TypeScript. Prefer functional components."
```

Crok hängt diesen Text an den System-Prompt der Sitzung an. Nutzen Sie das für sitzungsspezifische Anpassungen.

Um den System-Prompt vollständig zu ersetzen, übergeben Sie `--system-prompt-override` (Alias `--system-prompt`). Crok verwendet den Text unverändert und überspringt sowohl den Standard-System-Prompt als auch `--rules`. (Mit `--rules` übergebener Text wird dagegen in einen Block `<human_rules>` eingebettet und an den Standard-Prompt angehängt.)

---

## Dateigröße

Crok lädt jede Projektanweisungsdatei vollständig; es gibt weder eine Zeichenobergrenze noch eine Kürzung. Halten Sie Anweisungen trotzdem knapp und fokussiert. Kürzere, konkrete Regeln sind für Crok leichter zu befolgen als lange, und jede geladene Datei verbraucht Kontext.

---

## Gitignore-Filterung

Von `.gitignore` ignorierte Dateien werden bei der Erkennung übersprungen. Um persönliche Überschreibungen aus dem gemeinsamen Repository herauszuhalten, tragen Sie einen erkannten Dateinamen wie `CLAUDE.local.md` in die Gitignore ein:

```gitignore
# .gitignore
CLAUDE.local.md
```

Als Anweisungsdateien der obersten Ebene erkennt Crok nur die unter [Unterstützte Dateinamen](#supported-file-names) aufgeführten Dateinamen — keine benutzerdefinierten Namen wie `AGENTS.local.md` oder `notes.md`. (In einem Regelverzeichnis wie `.grok/rules/` wird jede `*.md`-Datei unabhängig vom Namen geladen.)

---

## Das Projektverzeichnis .grok/

Über AGENTS.md-Dateien hinaus kann das Verzeichnis `.grok/` in Ihrem Projekt-Root weitere Konfiguration auf Projektebene enthalten:

| Pfad | Zweck |
|------|---------|
| `.grok/config.toml` | Projektbezogene MCP-Server, Plugins und Berechtigungsregeln (andere Einstellungen werden nur aus `~/.crok/config.toml` geladen) |
| `.grok/skills/` | Projektbezogene Skill-Definitionen |
| `.grok/plugins/` | Projektbezogene Plugins |
| `.grok/agents/` | Projektbezogene Agent-Definitionen |
| `.grok/hooks/` | Projektbezogene Lifecycle-Hooks |
| `.grok/lsp.json` | LSP-Server-Konfiguration |

Alle diese sind optional. Einzelheiten zu jedem finden Sie in den jeweiligen Anleitungen.

---

## Geladene Regeln prüfen

Mit `crok inspect` sehen Sie alle geladenen Projektanweisungen:

```bash
crok inspect
```

Das zeigt jede gefundene Projektanweisungsdatei mit Pfad und ungefährer Token-Anzahl. Damit prüfen Sie, ob Crok Ihre Regeln aufnimmt.

---

## Best Practices

1. **Beginnen Sie beim Root.** Legen Sie die wichtigsten, projektweiten Regeln in die AGENTS.md im Repo-Root.

2. **Seien Sie konkret.** „Use TypeScript“ ist besser als „Use modern JavaScript“. „Run `cargo fmt` before committing“ ist besser als „Format your code“.

3. **Fassen Sie sich kurz.** Knappe Anweisungen werden eher befolgt als lange.

4. **Nutzen Sie Unterverzeichnis-Scoping bei großen Repos.** Verschiedene Teile eines Monorepos können unterschiedliche Konventionen haben. Verwenden Sie je Verzeichnis eine AGENTS.md, um Regeln passend zu begrenzen.

5. **Versionieren Sie Ihre Regeln.** Committen Sie AGENTS.md ins Repository, damit das ganze Team profitiert. Benutzerspezifische Überschreibungen gehören nach `~/.crok/` (globale Regeln).

6. **Duplizieren Sie keine Dokumentation.** AGENTS.md sollte umsetzbare Anweisungen enthalten, keine Kopie der README Ihres Projekts. Verlinken Sie bei Bedarf auf externe Docs.

7. **Prüfen Sie regelmäßig.** Wenn sich Ihr Projekt weiterentwickelt, aktualisieren Sie Ihre Regeln entsprechend den aktuellen Konventionen.
