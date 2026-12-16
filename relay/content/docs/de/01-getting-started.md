# Erste Schritte

Crok Build ist ein terminalbasierter KI-Coding-Assistent, entstanden aus einem persönlichen Fork von Grok Build. Er läuft als TUI (Terminal User Interface), versteht Ihre Codebasis, führt Shell-Befehle aus, bearbeitet Dateien, durchsucht das Web und verwaltet Aufgaben.

Sie können ihn interaktiv als Vollbild-TUI nutzen, headless für Skripting und CI/CD ausführen oder über das Agent Client Protocol (ACP) in Editoren integrieren.

---

## Installation

Installieren Sie Crok aus einem signierten GitHub-Release (Crok Desktop `.dmg` unter macOS oder das eigenständige `crok`-Binary-Tarball) oder bauen Sie es aus einem Repository-Checkout (die Anforderungen an die Rust-Toolchain finden Sie in der README des Repositorys):

```bash
make deploy          # builds the release TUI and installs ~/.local/bin/crok
```

Nehmen Sie `~/.local/bin` in Ihren `PATH` auf und prüfen Sie dann die Installation:

```bash
crok --version
```

`crok upgrade` installiert das neueste Release dieses Forks von GitHub in das, was installiert ist: ein eigenständiges `crok` an seinem eigenen Pfad oder Crok Desktop in seinem eigenen Bundle, wenn es die mitgelieferte Kopie der App ist (**Check for Updates…** der App macht dasselbe). Ein Release muss die Signaturanforderung des installierten Codes erfüllen, denn daran bindet macOS Bedienungshilfen, Bildschirmaufnahme und seine übrigen Berechtigungen; so bleiben sie bei einem Update erhalten. Ein Release, das sie nicht erfüllt, wird abgelehnt, sofern Sie nicht `--allow-new-signature` angeben. Ein Source-Build innerhalb eines Checkouts wird nicht ersetzt; führen Sie dort `git pull` und erneut `make deploy` aus. Das eigene `crok update` von grok bleibt abgeschaltet, weil es das offizielle grok installieren würde. Unter macOS bringt Crok Desktop eine eigene Kopie von `crok` mit und kann sie in `/usr/local/bin` verlinken.

Crok wird neben einem offiziellen `grok` installiert und speichert seinen Zustand in `~/.crok`. Um mit den Einstellungen und Sitzungen eines vorhandenen grok zu starten, führen Sie einmal `make import-grok-config` im Checkout aus.

Um ein Repository über Grove abzurufen (NFS unter macOS, FUSE unter Linux), aktivieren Sie
`crok clone` mit `[clone] enabled = true` in der Grove-Konfiguration, `CROK_CLONE=1`
oder mit der Komfortoption `CROK_GROVE=1` / `[cli] grove = true`, die beides aktiviert, in
`~/.crok/config.toml`:

```bash
crok clone <url> [dir]
```

Standard ist ein Checkout des gewählten Branches mit Tiefe 1. Übergeben Sie `--full-history`
für einen vollständigen Clone. Die Aktivierung von Clone ist unabhängig von den Grove-Worktrees
für Sitzungen bzw. `-w` (die Komfortoption oben schaltet beides ein; die spezifischen Einstellungen haben weiterhin Vorrang).
Siehe [crok clone](27-grok-clone.md) und die
[Konfigurationsreferenz](26-config-reference.md).

---

## Erster Start

Starten Sie Crok mit:

```bash
crok
```

Beim ersten Start ohne Anbieter-Zugangsdaten fragt Crok, bei welchem Anbieter Sie sich anmelden möchten: OpenAI Codex (ein ChatGPT-Abonnement), OpenRouter, DeepSeek, ein GLM Coding Plan, die Claude API oder die Meta Model API. Sie können sich auch vorab anmelden:

```bash
crok login openai-codex
crok login openrouter
crok login deepseek      # asks for an API key
crok login anthropic     # Claude API; asks for an API key
crok login meta          # Meta Model API; asks for an API key
crok login glm           # GLM Coding Plan from z.ai; glm-cn for bigmodel.cn
```

Anbieter-Zugangsdaten werden in `~/.crok/provider-auth/` gespeichert und bleiben über Sitzungen hinweg erhalten; Codex-Tokens werden automatisch erneuert. Für CI/CD oder Umgebungen ohne Browser setzen Sie stattdessen `OPENROUTER_API_KEY`:

```bash
export OPENROUTER_API_KEY="sk-or-..."
crok
```

xAI-Konten werden nicht unterstützt; nutzen Sie Grok-Modelle über OpenRouter (zum Beispiel `openrouter/x-ai/grok-4`). Details finden Sie unter [Authentifizierung](02-authentication.md).

---

## Grundlegende Bedienung

Nach der Authentifizierung zeigt Crok eine Vollbild-TUI mit zwei Hauptbereichen:

- **Scrollback** -- der Gesprächsverlauf mit Ihren Prompts, den Antworten von Crok, Tool-Aufrufen, Dateiänderungen und mehr.
- **Prompt** -- der Eingabebereich am unteren Rand, in dem Sie Nachrichten eingeben.

Geben Sie eine Nachricht ein und drücken Sie `Enter`, um sie zu senden. Crok liest Dateien, führt Befehle aus und bearbeitet Code, wie es nötig ist. Jeder Tool-Lauf wird in Echtzeit in den Scrollback gestreamt.

Drücken Sie `Tab`, um den Fokus zwischen Prompt und Scrollback zu wechseln. Während ein Turn läuft, bricht `Ctrl+C` ihn ab, sobald das Eingabefeld leer ist -- bei einem Entwurf löscht der erste Druck nur diesen. `Esc` bricht nie einen Turn ab; mitten im Turn zeigt es einen Hinweis, `Ctrl+C` zu verwenden. Im Leerlauf drücken Sie zweimal innerhalb von 800 ms `Esc`, um einen nicht leeren Prompt zu leeren oder (bei leerem Prompt und vorhandenen Gesprächsnachrichten) das Zurückspulen zu öffnen -- siehe [Tastenkürzel](03-keyboard-shortcuts.md#escape). Ist der Scrollback fokussiert, wählen Sie mit den Pfeiltasten Einträge aus und klappen sie zu oder auf. Um stattdessen mit `j`/`k` zu navigieren und mit `h`/`l` zu falten, aktivieren Sie den Vim-Modus.

### Dateireferenzen

Verwenden Sie `@` in Ihrem Prompt, um Dateien anzuhängen:

```
@src/main.rs              # Attach a file
@src/main.rs:10-50        # Attach lines 10-50
@src/                     # Browse a directory
```

Der Operator `@` öffnet eine Fuzzy-Dateiauswahl. Standardmäßig beachtet sie `.gitignore` und blendet Dotfiles aus. Stellen Sie `!` voran, um versteckte Dateien zu durchsuchen:

```
@!.github                 # Search hidden files
@!.env                    # Attach a .env file
```

### Berechtigungen

Standardmäßig fragt Crok um Erlaubnis, bevor es Shell-Befehle ausführt oder Dateien bearbeitet. Sie können einzeln genehmigen oder den Always-approve-Modus umschalten:

- Drücken Sie `Ctrl+O`, um den Always-approve-Modus umzuschalten
- Verwenden Sie beim Start das Flag `--yolo`: `crok --yolo`
- Geben Sie `/always-approve` im Prompt ein, um den Modus umzuschalten

---

## Zentrale Konzepte

### Sitzungen

Jede Unterhaltung ist eine **Sitzung**. Sitzungen werden automatisch in `~/.crok/sessions/` gespeichert und können später fortgesetzt werden. Jede Sitzung erfasst den vollständigen Gesprächsverlauf, Tool-Aufrufe, Dateiänderungen und den Aufgabenstatus.

- Neue Sitzung starten: `Ctrl+N` oder `/new`
- Frühere Sitzung fortsetzen: `/resume` in der TUI oder `--resume <ID>` über die CLI
- Die letzte Sitzung fortsetzen: `crok -c`

### Scrollback

Der Scrollback ist der Hauptanzeigebereich. Er zeigt:

- **Benutzer-Prompts** -- Ihre Nachrichten, dargestellt als angeheftete Kopfzeilen
- **Agent-Nachrichten** -- die Antworten von Crok mit vollständigem Markdown-Rendering und Syntaxhervorhebung
- **Denkblöcke** -- der Denkprozess von Crok (einklappbar)
- **Tool-Aufrufe** -- Dateiänderungen (mit Inline-Diffs), Befehlsausführungen, Suchergebnisse und mehr
- **Aufgabenlisten** -- TODO-Einträge zur Fortschrittsverfolgung

Klappen Sie den ausgewählten Eintrag mit den Pfeiltasten `Left`/`Right` zu oder auf (im Vim-Modus mit `h`/`l` und `e`). Im Vim-Modus kopiert `y` den Inhalt und `Y` die Metadaten (zum Beispiel den ausgeführten Befehl). Drücken Sie `Enter`, um den Eintrag im Vollbild-Viewer zu öffnen (in jedem Modus).

### Tools

Crok hat eingebaute Tools für:

| Tool | Beschreibung |
|------|-------------|
| `read_file` / `search_replace` | Dateien lesen und mit zeilengenauen Änderungen bearbeiten |
| `grep` | Regex-Suche in Ihrer Codebasis (auf Basis von ripgrep) |
| `list_dir` | Verzeichnisinhalte auflisten |
| `run_terminal_command` | Shell-Befehle ausführen |
| `web_search` / `web_fetch` | Das Web durchsuchen und URLs abrufen |
| `todo_write` | Aufgabenlisten erstellen und verwalten |
| `spawn_subagent` | Parallele Subagent-Sitzungen starten |
| `memory_search` | Sitzungsübergreifendes Memory durchsuchen |

Tools lassen sich mit [MCP-Servern](05-configuration.md#mcp-servers) erweitern, etwa für Integrationen wie GitHub, Datenbanken und mehr.

### Slash-Befehle

Geben Sie `/` im Prompt ein, um Befehle aufzurufen. Sie bieten schnelle Aktionen, ohne dass Sie einen vollständigen Prompt schreiben müssen:

```
/model openrouter/x-ai/grok-4     # Switch model
/compact                          # Compress conversation history
/always-approve                   # Toggle always-approve mode
/new                              # Start a new session
```

Die vollständige Referenz finden Sie unter [Slash-Befehle](04-slash-commands.md).

---

## Häufige Startoptionen

```bash
# Launch the interactive TUI and submit an initial prompt as the first turn
crok "fix the failing auth test and run it"

# Initial prompt in a new git worktree. Use --worktree=<name> (with `=`) so the
# prompt isn't swallowed as the worktree name — `crok -w "refactor module X"`
# would treat "refactor module X" as the worktree label, not the prompt.
crok --worktree=feat "refactor module X"

# Base the worktree on a specific branch (e.g. main) instead of the current HEAD:
crok -w --ref main "implement feature from main"


# Start in a specific project directory
crok --cwd ~/projects/my-app

# Add project-specific rules
crok --rules "Always use TypeScript. Prefer functional components."

# Auto-approve all tool executions
crok --yolo

# Use a specific model
crok -m openrouter/x-ai/grok-4

# Resume a previous session
crok --resume <session-id>

# Continue the most recent session
crok -c

# Experimental scrollback-native render mode. Sticky: plain `crok` reopens in
# the mode last chosen via --minimal/--fullscreen (or /minimal//fullscreen).
crok --minimal

# Back to the standard fullscreen TUI (and make it sticky again)
crok --fullscreen

# Headless mode (for scripts)
crok -p "Explain this codebase"
```

---

## Headless-Modus

Führen Sie Crok nicht interaktiv aus, für Skripting, CI/CD und Automatisierung:

```bash
crok -p "Your prompt here"
```

Ausgabeformate:

| Format | Flag | Beschreibung |
|--------|------|-------------|
| `plain` | (Standard) | Menschenlesbarer Text |
| `json` | `--output-format json` | Einzelnes JSON-Objekt mit `text`, `stopReason`, `sessionId` und `requestId` |
| `streaming-json` | `--output-format streaming-json` | NDJSON-Ereignisstrom für die Echtzeitverarbeitung |

Beispiel für die Nutzung in CI/CD:

```bash
crok -p "Review changes for bugs" --output-format json --yolo | jq -r '.text'
```

---

## Projektregeln (AGENTS.md)

Fügen Sie projektspezifische Anweisungen hinzu, indem Sie in Ihrem Repository eine Datei `AGENTS.md` anlegen. Crok liest diese Dateien und fügt ihren Inhalt als Projektanweisungs-Nachricht an den Anfang der Unterhaltung ein:

```
~/.crok/AGENTS.md           # Global rules (apply to all projects)
<repo-root>/AGENTS.md       # Repository-level rules
<cwd>/AGENTS.md             # Directory-level rules (highest priority)
```

Tiefer liegende Dateien haben Vorrang. Crok liest aus Kompatibilitätsgründen auch `CLAUDE.md`-Dateien.

---

## Wie es weitergeht

| Dokument | Was Sie lernen |
|----------|-------------------|
| [Authentifizierung](02-authentication.md) | Anmeldung bei OpenRouter und OpenAI Codex sowie Schlüssel für Claude API, DeepSeek, Meta Model API und GLM Coding Plan |
| [Tastenkürzel](03-keyboard-shortcuts.md) | Vollständige Referenz aller Tastenbelegungen |
| [Slash-Befehle](04-slash-commands.md) | Alle verfügbaren `/`-Befehle |
| [Konfiguration](05-configuration.md) | config.toml, pager.toml, Umgebungsvariablen |
