# Konfiguration

Crok liest Einstellungen aus Konfigurationsdateien, Umgebungsvariablen und CLI-Flags. Diese Seite behandelt die gängigen Optionen. Die Feldliste für `config.toml`, `managed_config.toml` und `requirements.toml` steht in [26-config-reference.md](26-config-reference.md) (beim Start nach `~/.crok/docs/user-guide/` entpackt).

---

## Rangfolge

Einstellungen werden von der höchsten Priorität an aufgelöst:

1. **CLI-Flags** (z. B. `--yolo`, `--model`, `--sandbox`)
2. **Umgebungsvariablen** (z. B. `XAI_API_KEY`, `CROK_MEMORY`)
3. **`requirements.toml` / MDM** (von der Organisation erzwungen; begrenzt jede darunterliegende Konfigurationsebene, einschließlich des Overlays)
4. **`CROK_CONFIG` / `CROK_CONFIG_PATH`-Overlay** (über `config.toml` und Managed, unter `requirements.toml` / MDM)
5. **config.toml** (`~/.crok/config.toml`)
6. **`managed_config.toml`** (von der Organisation ausgerollte Standards; unter `config.toml`)
7. **Eingebaute Standardwerte**

Innerhalb der Stufe der Konfigurationsdateien werden die Ebenen von der niedrigsten zur höchsten zusammengeführt: `managed_config.toml` → `config.toml` → `CROK_CONFIG`-Overlay → `requirements.toml` / MDM. `requirements.toml` und MDM begrenzen also **sowohl** Ihre `config.toml` als auch das Overlay.

`CROK_CONFIG` / `CROK_CONFIG_PATH` (Stufe 4) sind Konfigurations-**Overlays**: eine zusammengeführte Konfigurationsebene, keine Umgebungsvariablen, die direkt etwas setzen wie `XAI_API_KEY` (Stufe 2). Sie setzen Konfigurationsschlüssel (vorbehaltlich der Allowlist unten), betrachten Sie sie also als Teil der Stufe der Konfigurationsdateien statt der Stufe der Umgebungsvariablen.

### Konfiguration mit `CROK_CONFIG` einspeisen

Ein Harness oder ACP-Client, der `crok agent stdio` startet, kann Einstellungen einspeisen, ohne eine `config.toml` zu schreiben oder `$CROK_HOME` zu verlegen:

- **`CROK_CONFIG`**: ein Inline-JSON-Objekt als Overlay.
- **`CROK_CONFIG_PATH`**: ein *zusätzliches* Datei-Overlay (kein Ersatz für `config.toml`), eine JSON- oder TOML-Datei, die nach ihrer Endung gelesen wird (`.json` → JSON, sonst TOML). `CROK_CONFIG` gewinnt, wenn beide gesetzt sind. Ein leeres `CROK_CONFIG` gilt als nicht gesetzt, und ein fehlerhaftes protokolliert eine Warnung und fällt auf `CROK_CONFIG_PATH` durch.

Das Overlay wird **tief zusammengeführt** auf Ihre `config.toml` (es überschreibt nur die Schlüssel, die es setzt), über den Benutzer-/Managed-Ebenen, aber **unter** `requirements.toml` / MDM, sodass ein Enterprise-Pin weiterhin gewinnt. Ein fehlerhafter Blob wird mit einer Warnung ignoriert. Das spiegelt `CODEX_CONFIG` aus dem Adapter `codex-acp` (ein JSON-Objekt, das in die Sitzungskonfiguration zusammengeführt wird); Crok ist ACP-nativ, daher lebt das Overlay im Agent selbst. Es wirkt nur auf Einstellungen, die aus der zusammengeführten Konfiguration gelesen werden, und ist **kein** Weg zur Rechteausweitung. Das Overlay ist im Fehlerfall geschlossen auf eine **Allowlist** weicher Einstellungen beschränkt (`models`, `features`, ein eingeengtes `toolset` und eine `shell_environment_policy`, die auf ihre Filterfelder begrenzt ist, welche unter Umgebungsvariablen-Namen auswählen, die der Launcher ohnehin kontrolliert, und keinen Umgebungswert in Tool-Subprozesse einspeisen können); jede andere Tabelle wird am Engpass verworfen, sodass das Overlay keine Befehle starten, keine Auth-Richtlinie setzen, keinen Netzwerkverkehr umleiten, kein Vertrauen erhöhen und keine Discovery-Quelle hinzufügen kann. Selbst bei den Einstellungen der Allowlist lesen bestimmte Sicherheits-Gates die rohen Festplattenebenen statt des Overlays. Das rustdoc `ConfigLayers::env_overlay` ist die maßgebliche Liste dessen, was das Overlay erreichen kann und was nicht und welche Gates es ohne Overlay lesen. Verwenden Sie `CROK_DEFAULT_SELECTED_PERMISSION` für die Berechtigungssteuerung im Headless-Modus. Um zum Beispiel den Standard-Reasoning-Aufwand zu setzen:

```bash
CROK_CONFIG='{"models": {"default_reasoning_effort": "high"}}' crok agent stdio
```

---

## config.toml (Hauptkonfiguration)

Ort: `~/.crok/config.toml`. Fehlt die Datei, verwendet Crok seine eingebauten Standardwerte, sodass Sie nur die Werte setzen müssen, die Sie überschreiben möchten.

### Allgemeine Einstellungen

```toml
[cli]
auto_update = true                     # check for updates on launch

[agent]
# name = "crok-build"                  # default agent on interactive `crok` (no --plan / --agent-profile)
# definition = "/path/to/agent.md"     # path wins over name if both are set

[models]
default = "grok-4.5"                   # model used for new sessions
web_search = "grok-4.5"                # model used by the web_search tool
# Optional picker allowlist (globs on catalog key or model id). Empty = unrestricted.
# A signed policy pin replaces this list (model id only) and cannot be widened from here.
# allowed_models = ["grok-4.5", "grok-4*"]

# Defaults applied to every model; a per-model [model.<id>] value always wins.
# See "Custom Models" for the per-model overrides and full details.
extra_headers = { "X-Request-Tags" = "team=example,env=prod" }
temperature = 0.7
top_p = 0.95
max_completion_tokens = 8192
max_retries = 8
inference_idle_timeout_secs = 600
subagent_rate_limit_max_attempts = 8
stream_tool_calls = true

[ui]
simple_mode = true                     # readline-style prompt editing (default); false = vim editing in the prompt
vim_mode = false                       # vim-style scrollback navigation keys (default: false)
max_thoughts_width = 120               # max column width for reasoning display
default_selected_permission = "always_allow_all_sessions" # preselected row on the FIRST approval prompt
remember_tool_approvals = true         # show per-command "Always allow" options on permission prompts;
                                       # grants are remembered per project (default: true); see 22-permissions-and-safety.md
show_thinking_blocks = true            # show agent thinking blocks in the TUI (default: true)
group_tool_verbs = true                # fold runs of read/search/list tool calls and subagent rows
                                       # — and finished thoughts among them — into one row (default: true)
collapsed_edit_blocks = false          # show edits as one-line +N/-M diffstat summaries and merge
                                       # back-to-back same-file edits into one row, expand for the
                                       # diffs (default: false)
page_flip_on_send = true               # pin a just-sent prompt at the top of the viewport so the
                                       # response starts on a fresh page (default: true); set false
                                       # so sending never moves the scroll position
follow_up_behavior = "queue"           # mid-turn follow-ups: "queue" (wait for turn end; default) or
                                       # "steer" (plain Enter still queues visibly, then injects at the
                                       # next tool/model safe gap). See Keyboard Shortcuts → Mid-turn.
screen_mode = "fullscreen"             # default render mode: "fullscreen" | "minimal"
                                       # (unset → fullscreen); set via /settings → Default screen mode
ui_language = "auto"                   # interface language: "auto" | "en" | "zh-Hans" | "ja" |
                                       # "es" | "fr" | "de" (unset/auto follows the process locale);
                                       # shared with Crok Desktop via /settings → Interface language;
                                       # a running terminal or desktop app follows a change made in
                                       # the other within a few seconds

[features]
telemetry = false                      # anonymous usage telemetry
feedback = true                        # feedback system (default: true)
feedback_prompt = true                 # ask /good, /not-so-well or /dont-show-again after a turn (default: true)
lsp_tools = false                      # expose the lsp tool
codebase_indexing = true               # code graph indexing (default: true)
two_pass_compaction = true             # prefire two-pass compaction (default: true)
remote_fetch = true                    # allow optional online model-catalog fetches (default: true;
                                       # set false for firewalled/air-gapped deployments; background
                                       # managed-config sync has its own switch: managed_config)
browser_use = false                    # the browser tool (default: false; see Browser and Computer Use)
computer_use = false                   # the computer tool, macOS only (default: false)
phone_use = true                       # the phone tool: iPhone via iPhone Mirroring, Android via adb
                                       # (default: true; see Phone Use)
agent_observability = true             # report model calls to Grafana Agent Observability (the built-in
                                       # destination, or ~/.crok/agento11y.env); applies while running (default: true)

[session]
auto_compact_threshold_percent = 85    # auto-compact at this % of context window (default: 85)
load_envrc = true                      # load .envrc environment variables

[tools]
respect_gitignore = false              # default: false; set true to make every tool skip gitignored files

# Optional caps on parallel media generation in a single model step.
# Per tool name. First 2×-or-more burst: discard that step and retry once.
# Any other over-cap (including a second 2× burst) keeps the first K.
# Defaults: image 8, video 4.
# Env vars CROK_MAX_PARALLEL_IMAGE_GEN_CALLS / CROK_MAX_PARALLEL_VIDEO_GEN_CALLS
# override these values (see environment-variables doc).
# [tools.media_gen]
# max_parallel_image_gen_calls = 8
# max_parallel_video_gen_calls = 4
```

### Standard-Agent

Das interaktive `crok` verwendet `[agent]` in `config.toml`, wenn Sie weder `--plan`, `--ask-user` noch `--agent-profile` übergeben:

```toml
[agent]
name = "my-custom-agent"
# definition = "/path/to/agent.md"   # path wins over name
```

`definition` ist eine Markdown-Datei mit YAML-Frontmatter. `name` ist ein eingebauter oder gefundener Agent (`~/.crok/agents/`, `.grok/agents/`). Fehlt der genannte Agent, verwendet Crok `CROK_AGENT`, dann den eingebauten Standard. `--agent-profile`, `--plan` und `--ask-user` überschreiben diese Sitzung weiterhin. Feldliste: [26-config-reference.md](26-config-reference.md).

#### Eingabemodus

`[ui] simple_mode` steuert, wie Sie Text im **Prompt** bearbeiten — dem Eingabe-Editor. Es hat nichts damit zu tun, wie Sie sich im Scrollback bewegen; das ist [`vim_mode`](#vim-mode).

| Wert | Verhalten |
|-------|----------|
| `true` (Standard) | **Readline-Bearbeitung.** Einfache Texteingabe im Readline-Stil. |
| `false` | **Vim-Bearbeitung (experimentell).** Modale Bearbeitung im Vim-Stil (Normal- und Einfügemodus). Ist der Prompt leer, startet er im Normalmodus mit dem Fokus auf dem Scrollback. |

So schalten Sie den Prompt auf Bearbeitung im Vim-Stil um:

```toml
[ui]
simple_mode = false
```

Sie können es auch im Einstellungsbereich umschalten (`/settings` → **Vim-Eingabemodus deaktivieren**); Crok schreibt Ihre Wahl nach `[ui] simple_mode`. `simple_mode` und `vim_mode` sind unabhängig — das eine steuert den Prompt-Editor, das andere die Navigation im Scrollback. Die vollständige Referenz der Belegungen finden Sie unter [Tastaturkürzel](03-keyboard-shortcuts.md).

#### Standardmäßig ausgewählte Berechtigung

Wenn der Agent darum bittet, einen Befehl auszuführen (oder eine andere Tool-Aktion vorzunehmen), hebt das Genehmigungsmenü standardmäßig eine Zeile hervor. `[ui] default_selected_permission` legt fest, welche Zeile das beim **ersten** Prompt einer Sitzung ist.

| Wert | Vorausgewählte Zeile |
|-------|-----------------|
| `always_allow_all_sessions` (Standard) | Die Zeile „In allen Sitzungen immer erlauben“. |
| `allow_command_always` | Die Zeile „Diesen Befehl immer erlauben“. |
| `allow_once` | Die Zeile „Ja“ / einmal erlauben. |
| `reject` | Die Zeile zum Ablehnen. |

```toml
[ui]
default_selected_permission = "allow_once"
```

Nachdem Sie den ersten Prompt beantwortet haben, wird der Cursor **haftend**: Jeder spätere Prompt wählt vor, was Sie zuletzt bestätigt haben (wählen Sie einmal „Nein“, beginnen die folgenden Prompts auf ihrer Ablehnungszeile), über Edit-/Bash-/MCP-Prompts hinweg, bis Sie neu starten. Diese Einstellung legt also nur den Startpunkt fest.

Werte werden ohne Beachtung der Groß-/Kleinschreibung verglichen; ein nicht gesetzter oder unbekannter Wert fällt auf `always_allow_all_sessions` zurück. Die Zeile `allow_command_always` ist immer auf die konkrete genehmigte Aktion begrenzt (Befehl / Tool / Domain / Edit-Sitzung), nie ein globales „alles erlauben“ — dafür gibt es `always_allow_all_sessions`. Beachten Sie, dass die Zeilen „Immer erlauben“ pro Befehl erscheinen, solange `[ui] remember_tool_approvals` aktiviert ist (der Standard; setzen Sie es auf `false`, um sie auszublenden). Siehe [22-permissions-and-safety.md](22-permissions-and-safety.md).

Sie können dies auch mit `CROK_DEFAULT_SELECTED_PERMISSION` überschreiben, was für Headless- oder Agent-Testläufe praktisch ist, die `config.toml` nicht verändern sollen. Rangfolge: Umgebungsvariable → `config.toml` → `always_allow_all_sessions`.

#### Vim-Modus

`[ui] vim_mode` steuert, ob Belegungen im Vim-Stil im **Scrollback**-Bereich aktiv sind. Es betrifft den Prompt nicht.

| Wert | Verhalten |
|-------|----------|
| `false` (Standard) | Tasten ohne Modifikator und `Shift+Buchstabe` (`j`/`k`, `h`/`l`, `g`/`G`, `y`/`Y`, `o`/`O`, `r`, `x`, `e`/`E`, `H`/`L`, plus `i`) sind im Scrollback unterdrückt: Das Drücken einer solchen Taste fokussiert den Prompt und tippt das Zeichen. Pfeile, `Tab`, `Space`, `PageUp`/`PageDown` und jedes Kürzel mit `Ctrl+Buchstabe` navigieren weiterhin. `Esc` ist **keine** Scrollback-Taste — es bricht nie einen laufenden Turn ab (das tut `Ctrl+C`) und folgt im Leerlauf der Regel zum Leeren / Zurückspulen (siehe [Tastaturkürzel](03-keyboard-shortcuts.md#escape)). |
| `true` | Alle Scrollback-Belegungen im Vim-Stil sind aktiv, genau wie unter [Tastaturkürzel](03-keyboard-shortcuts.md) aufgeführt. Das Verhalten von Esc ist bei beiden Einstellungen gleich. |

Schalten Sie es zur Laufzeit mit `/vim-mode` um, oder über `/settings` → **Vim-Rückblätternavigation**. Crok schreibt die Änderung sofort nach `[ui] vim_mode` und wendet sie auf jede künftige Pager-Sitzung an, auch auf neue Agents und Subagents im selben Prozess. Es gibt keine Überschreibung pro Sitzung — `config.toml` ist beim nächsten Start die maßgebliche Quelle. `vim_mode` ist unabhängig von `simple_mode`.

#### Bildschirmmodus

`[ui] screen_mode` ist der **Standard-Darstellungsmodus** für einfache `crok`-Starts. Legen Sie ihn über `/settings` → **Standard-Bildschirmmodus** fest (Neustart erforderlich) oder bearbeiten Sie `config.toml` von Hand — beide schreiben die Datei. CLI-Flags (`--minimal` / `--fullscreen`) und Slash-Befehle (`/minimal` / `/fullscreen`) gelten pro Sitzung und schreiben diesen Schlüssel **nicht**; nach einem Wechsel per Slash-Befehl bringt Sie der umgekehrte Befehl nur für diese Sitzung zurück.

| Wert | Verhalten |
|-------|----------|
| nicht gesetzt | Die Einstellungen zeigen **Vollbild**. Es gibt beim Start keine festgelegte Präferenz: Das veraltete `[terminal] minimal` in `pager.toml` kann weiterhin Minimal erzwingen, und Terminals, die Mausmeldungen durchlassen (JediTerm/Windows), öffnen möglicherweise automatisch Minimal, bis Sie einen ausdrücklichen Wert setzen. Andernfalls wählt die Richtlinie für den alternativen Bildschirm Vollbild oder Inline. |
| `"fullscreen"` | Fest nicht minimal. Vollbild oder Inline folgt weiterhin der Richtlinie für den alternativen Bildschirm (`--no-alt-screen`, `[terminal] alt_screen`, automatische Terminalerkennung). |
| `"minimal"` | Fester Minimalmodus (Scrollback-nativ). |

Ein CLI-Flag gewinnt für diesen Aufruf immer gegenüber dem Konfigurationswert.

#### Prompt beim Senden nach oben ziehen

Standardmäßig scrollt das Senden eines Prompts diesen an den oberen Rand des Viewports, sodass die Antwort auf einer frischen Seite beginnt. Setzen Sie `[ui] page_flip_on_send = false` (oder schalten Sie **Eingabe beim Senden nach oben scrollen** in `/settings` → Erscheinungsbild um), damit die Scrollposition beim Senden unverändert bleibt. Es wirkt beim nächsten Senden — ohne Neustart.

#### Scrollen

Vier `[ui]`-Einstellungen stimmen das Scrollen mit Mausrad und Trackpad ab. Alle wirken sofort und lassen sich im Einstellungsbereich bearbeiten (`/settings` → **Scrollgeschwindigkeit** / **Scrolleingabe** / **Scrollzeilen** / **Scrollen umkehren**).

| Schlüssel | Werte (Standard) | Verhalten |
|-----|------------------|----------|
| `scroll_speed` | `1`–`100` (`50`) | Geschwindigkeitsfaktor für Mausrad und Trackpad. `50` = 1,0x, `1` = 0,1x, `100` = 6,0x. |
| `scroll_mode` | `auto` \| `wheel` \| `trackpad` (`auto`) | Die Unterscheidung zwischen Mausrad und Trackpad ist heuristisch (Scroll-Ereignisse des Terminals tragen keine Größe); erzwingen Sie eines, wenn die automatische Erkennung Ihr Gerät falsch deutet — z. B. eine Rasterstufe des Mausrads, die zu weit springt, oder ein Trackpad, das sich abgestuft anfühlt. |
| `scroll_lines` | `1`–`10` (nicht gesetzt) | Zeilen pro Scroll-Schritt, angewendet auf **beide**, Mausrad und Trackpad. Solange nicht gesetzt, gilt das eigene Profil des jeweiligen Terminals (z. B. konservativ 1 Zeile/Ereignis unter tmux). Das Festlegen eines beliebigen Werts — auch `3`, die Zahl, die der Einstellungsbereich zeigt — schaltet dauerhaft auf diese ausdrückliche Überschreibung um. |
| `invert_scroll` | `false` \| `true` (`false`) | Kehrt die vertikale Scrollrichtung um („natürliches“ Scrollen). |

```toml
[ui]
scroll_speed = 50
scroll_mode = "auto"     # auto | wheel | trackpad
invert_scroll = false
# scroll_lines is unset by default: the per-terminal profile stays in charge.
# scroll_lines = 3
```

Jede Einstellung hat auch eine Überschreibung über Umgebungsvariablen, die nur beim ersten Laden angewendet wird (wieder praktisch für Headless-/Testläufe): `CROK_SCROLL_SPEED`, `CROK_SCROLL_MODE`, `CROK_INVERT_SCROLL` (`1`/`true`/`0`/`false`) und `CROK_SCROLL_LINES`. Rangfolge: Umgebungsvariable → `config.toml` → Standard. Unbekannte Werte fallen auf den Standard zurück, und Zahlen außerhalb des Bereichs werden begrenzt.

### Tool-Konfiguration

```toml
[toolset.bash]
timeout_secs = 120.0                   # foreground command timeout in seconds (default: 120)
output_byte_limit = 20000              # max captured output in bytes (default: 20000)

[toolset.ask_user_question]
timeout_enabled = true                 # false = wait forever for answers (default: true)
timeout_secs = 1800                    # seconds to wait when enabled (default: 1800 / 30 min)

[toolset.web_fetch]
proxy_endpoint = "https://proxy.example.com"   # egress proxy URL
allowed_domains = ["docs.rs", "x.ai"]          # override the built-in allowlist
allow_local = false                            # true = allow localhost / 127.0.0.0/8 / ::1 only

[toolset.web_search]
# Restrict web_search to these domains (max 5). Mutually exclusive with excluded_domains.
allowed_domains = ["docs.x.ai", "arxiv.org"]
# ...or block these domains instead (leave allowed_domains unset):
# excluded_domains = ["reddit.com", "pinterest.com"]

[toolset.browser]                      # the browser tool, on with [features] browser_use
profile = "user"                       # "user": your own browser, signed in as you (default)
                                       # "crok": a browser with a profile of Crok's own
# executable = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
                                       # default: the first Chromium-based browser found
headless = false                       # true = no window (profile = "crok" only)
# profile_dir = "/Users/me/crok-browser"   # absolute path; "crok": its profile (default: $CROK_HOME/browser/profile)
                                       # "user": the browser's user data folder, when it is not the usual one
# allowed_domains = ["example.com"]    # hosts navigate may open, subdomains included (default: any)
blocked_domains = []                   # hosts navigate refuses, subdomains included
javascript = true                      # offer javascript_exec (asked about every time)
file_upload = true                     # offer file_upload, for files inside the working directory
```

`[toolset.browser]` wird gelesen, wenn eine Sitzung startet. Was die Browser- und Computer-Tools tun und wie sie um Erlaubnis bitten, lesen Sie unter [Browser and Computer Use](28-browser-and-computer-use.md).

`allow_local` ist standardmäßig aus (SSRF, im Fehlerfall geschlossen). Schalten Sie es ein (oder setzen Sie `CROK_WEB_FETCH_ALLOW_LOCAL=1`), und `web_fetch` darf nur **ausdrückliche** Loopback-Hosts erreichen — private, Link-Local- und Cloud-Metadaten-Bereiche bleiben blockiert. Auflösung: TOML > Umgebung > Standard aus.

`[toolset.web_search]` begrenzt die Domains des Tools `web_search` — die Allowlist/Blocklist, unter der die Suche selbst läuft (kein nachträglicher Filter). `allowed_domains` und `excluded_domains` schließen sich **gegenseitig aus**; setzen Sie beide, gewinnt die Allowlist, und die Blocklist wird mit einer Warnung verworfen. Eine leere oder fehlende Liste ist unbegrenzt. Das gilt sowohl für die im Backend gehostete Suche (Modelle mit serverseitiger Suche) als auch für den clientseitigen Fallback. Eine konfigurierte Richtlinie ist **maßgeblich**: Das Modell kann sie nicht umgehen — das eigene `allowed_domains` des Modells pro Aufruf wird ignoriert, sobald Sie hier `allowed_domains` oder `excluded_domains` gesetzt haben (eine Blocklist ist also eine echte Sperre). Die Allowlist des Modells pro Aufruf gilt nur, wenn Sie nichts konfiguriert haben. Auflösung: requirements → `config.toml` des Benutzers → managed → Standard (nicht gesetzt). Die Konfiguration wird beim Sitzungsstart gelesen, bearbeiten Sie sie also vor dem Start einer Sitzung — Änderungen gelten nicht mitten in der Sitzung.

`[toolset.ask_user_question]` wird in **requirements.toml**, der **Managed-Konfiguration** und Ihrer **`config.toml`** des Benutzers beachtet. Rangfolge: requirements → Umgebung (`CROK_ASK_USER_QUESTION_TIMEOUT_ENABLED` / `CROK_ASK_USER_QUESTION_TIMEOUT_SECS`) → Benutzerkonfiguration → managed → Standardwerte. Setzen Sie `timeout_enabled = false` in Ihrer Benutzerkonfiguration, um den automatischen Timeout des Fragebogens für sich zu deaktivieren; `timeout_secs` muss eine positive ganze Zahl sein. Sie können `timeout_enabled` auch über `/settings` → **Ask-Question-Timeout** umschalten (unter Agent & Approval); Änderungen gelten für neu gestartete Sitzungen.

### Authentifizierung

Die ganze Geschichte finden Sie unter [Authentifizierung](02-authentication.md).

```toml
[auth]
auth_provider_command = "/usr/local/bin/my-auth-provider"
auth_provider_label = "Acme Corp"
auth_token_ttl = 3600

[grok_com_config.oidc]
issuer = "https://acme.okta.com"
client_id = "0oa1b2c3d4e5f6g7h8i9"
# scopes = ["openid", "profile", "email", "offline_access", "api:access"]
# audience = "https://api.acme.com"
```

### Eigene Modelle

Fügen Sie eigene Modell-Endpunkte hinzu, um alternative Anbieter oder selbst gehostete Modelle zu verwenden.

```toml
[model.my-model]
model = "model-id"                    # model identifier sent to API
base_url = "https://api.example.com/v1"  # OpenAI-compatible endpoint
name = "Display Name"                 # shown in model picker
description = "Model description"      # optional
api_key = "sk-..."                    # API key for this provider
env_key = "XAI_API_KEY"               # env var(s) holding the API key; string or array (first set, non-empty wins)
temperature = 0.7                     # sampling temperature (0.0-2.0)
top_p = 0.95                          # nucleus sampling parameter
max_completion_tokens = 8192          # max tokens per response
context_window = 128000               # context window size (for auto-compact)
query_params = { api-version = "2026-07-22" } # query params appended to every request URL
env_http_headers = { "X-Tenant" = "TENANT_TOKEN" }    # request headers from env vars, resolved at client build
```

Auflösung der Zugangsdaten: `api_key` > `env_key` > Token der angemeldeten Sitzung > `XAI_API_KEY`. Zu `query_params` und `env_http_headers` siehe [Eigene Modelle](11-custom-models.md#request-query-parameters), zu `[shell_environment_policy]`, das die Umgebungsvariablen einschränkt, die Tool-Subprozesse erben, siehe [Sandbox-Modus](18-sandbox.md#shell-environment-policy).

Um ein eingebautes Modell zu überschreiben, verwenden Sie seinen Namen als Abschnittsschlüssel und setzen Sie nur die Felder, die Sie brauchen:

```toml
[model.grok-4.6]
api_key = "my-api-key"
```

### MCP-Server

Konfigurieren Sie externe Tool-Integrationen über das Model Context Protocol.

```toml
[mcp_servers.github]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-github"]
env = { GITHUB_PERSONAL_ACCESS_TOKEN = "ghp_xxx" }
enabled = true                        # enable/disable (default: true)
startup_timeout_sec = 30              # init timeout in seconds (default: 30)
tool_timeout_sec = 6000              # tool call timeout in seconds (default: 6000)
tool_timeouts = { create_issue = 120 }  # per-tool timeout overrides

[mcp_servers.postgres]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-postgres", "postgresql://user:pass@localhost/db"]

[mcp_servers.my-streamable-server]
url = "https://mcp.example.com/api/mcp"  # HTTP/SSE transport
headers = { "x-mcp-session-id" = "{{session_id}}" }
```

Remote-Server (HTTP/SSE) erhalten einen Standard-Header `User-Agent: grok-cli/<version>`; ein
gültiger Eintrag `User-Agent` in `headers` überschreibt ihn (Figma-Server erhalten das bloße
`grok-cli`). Details finden Sie unter [MCP-Server](07-mcp-servers.md).

MCP-Server lassen sich auch pro Projekt in `.grok/config.toml` setzen. Die projektbezogene Konfiguration trägt die Regeln `[mcp_servers]`, `[plugins]` und `[permission]` bei; jeder andere Abschnitt wird nur aus `~/.crok/config.toml` geladen.

Priorität für `[mcp_servers]` und `[plugins]`: `.grok/config.toml` (aktuelles Verzeichnis) > `<repo-root>/.grok/config.toml` > `~/.crok/config.toml`. `[permission]`-Regeln werden nicht per Priorität überschrieben — sie werden über alle Dateien hinweg zusammengeführt, mit `deny` > `ask` > `allow` (siehe [22-permissions-and-safety.md](22-permissions-and-safety.md)).

### Gedächtnis

Wissen sitzungsübergreifend speichern. Aktivieren Sie es mit `[memory] enabled = true` oder
`CROK_MEMORY=1`; ein ausdrückliches `[memory] enabled = false` schaltet es aus, auch wenn eine
verwaltete Remote-Einstellung es aktiviert. Notizen, die frühere Versionen aufgezeichnet haben, werden
automatisch übernommen. Siehe [13-memory.md](13-memory.md).

```toml
[memory]
enabled = true

[memory.session]
save_on_end = true                    # write metadata summary on session end

[memory.watcher]
enabled = true                        # watch memory files for external edits

[memory.search]
max_results = 6                       # default number of results
min_score = 0.7                       # minimum relevance score

[memory.initial_injection]
enabled = true                        # auto-inject memory on first turn
min_score = 0.9                       # score threshold for first-turn injection

[memory.embedding]
# model is unset by default, so retrieval uses full-text search only
dimensions = 1024                     # vector dimensions
```

### Subagents

```toml
[subagents]
enabled = true
sampling_limit = 12                   # concurrent in-flight subagent sampling calls per process; defaults to max_concurrent (32) when unset (CROK_SUBAGENT_SAMPLING_LIMIT)

[subagents.toggle]
explore = true                        # enable/disable specific types
plan = false

[subagents.models]
explore = "grok-4.6"               # route to different models
```

Um das Modell festzulegen, das ein Subagent verwendet, setzen Sie seinen Eintrag unter `[subagents.models]`.

### Goal-Modus und Hintergrund-Workflows

`/goal` hat zwei Treiber, gewählt über die Einstellung für Hintergrund-Workflows. Bei aktivierten Workflows bewertet die hosteigene Workflow-Engine Runden und steuert die Abschlussprüfung; bei deaktivierten fällt `/goal` auf das ältere modellseitige Tool `update_goal` zurück. Ob `/goal` überhaupt verfügbar ist, ist ein separater Schalter (die Einstellung der Goal-Funktion).

Hintergrund-Workflows — das Tool `workflow`, benannte Skripte `.grok/workflows/*.rhai`, `/deep-research` und Starts über `/workflow` — sind **standardmäßig an**. Deaktivieren Sie sie per Konfiguration, Umgebung oder Remote-Einstellungen.

```toml
[workflows]
enabled = false                       # disable background workflows (or CROK_WORKFLOWS=0)
```

Projekt-Workflows werden in `<repo-root>/.grok/workflows/` gefunden; Benutzer-Workflows in `~/.crok/workflows/`. Erkennung und Aufruf richten sich nach dem `meta.name` des Skripts, halten Sie also jeden Dateinamen mit seinem `meta.name` im Einklang. Eingebaute gewinnen über Projektnamen, und Projektnamen gewinnen über Benutzernamen, halten Sie die Namen daher über alle Bereiche hinweg eindeutig.

Jeder Start erhält ein sitzungseindeutiges Anzeige-Handle wie `deep-research-2`. Dieses Handle sehen Sie im Dashboard `/workflow runs` und übergeben es an `/workflow pause`, `resume` oder `stop` — die internen Lauf-IDs tauchen in Befehlen nie auf. Ein nummeriertes Handle ist kein wiederverwendbarer Definitionsname, daher deaktiviert das Dashboard **Speichern**, bis Sie ein neues eindeutiges `meta.name` wählen und das bearbeitete Skript selbst speichern. Beispiele finden Sie unter [Slash-Befehle](04-slash-commands.md).

### Skills

```toml
[skills]
paths = ["~/my-team-skills"]          # additional directories to scan
ignore = ["~/my-team-skills/wip"]     # paths to exclude
disabled = ["wip-skill"]              # skill names to keep listed but inactive
```

### Kompatibilität mit Harnesses

Steuern Sie die Anbieter-Kompatibilität für Cursor, Claude und Codex. Jede Zelle steht standardmäßig auf `true`. Sitzungszellen bleiben vorbereitet und inaktiv, bis ein Scanner für fremde Sitzungen sie verbraucht, und jedes Tool braucht sowohl seine Zelle `sessions` als auch den passenden Skill `resume-claude`, `resume-codex` oder `resume-cursor` — ein fehlender Skill bedeutet null Dateisystem-E/A für fremde Sitzungen.

```toml
[compat.cursor]
skills = true     # scan ~/.cursor/skills/ and <cwd>/.cursor/skills/
rules = true      # scan ~/.cursor/rules/ and <dir>/.cursor/rules/
agents = true     # scan ~/.cursor/ for named instruction files
mcps = true       # scan ~/.cursor/mcp.json and <cwd>/.cursor/mcp.json
hooks = true      # scan ~/.cursor/hooks.json and <cwd>/.cursor/hooks.json
sessions = true   # staged; no scanner consumer yet

[compat.claude]
skills = true     # scan ~/.claude/skills/ and <cwd>/.claude/skills/
rules = true      # scan ~/.claude/rules/ and <dir>/.claude/rules/
agents = true     # scan ~/.claude/ and <dir>/.claude/CLAUDE*.md
mcps = true       # scan ~/.claude.json for MCP servers
hooks = true      # scan ~/.claude/settings.json for hooks
sessions = true   # staged; no scanner consumer yet

[compat.codex]
sessions = true   # staged; no scanner consumer yet
```

Die Zellen `skills`, `rules`, `agents`, `mcps` und `hooks` von Codex sind reserviert und derzeit inaktiv — sie aktivieren keine `.codex`-Erkennung.

Bei Claude und Cursor sind `rules` und `agents` unabhängig voneinander: Das Ausschalten benannter Instruktionsdateien deaktiviert nicht das Regelverzeichnis im Home oder im Projekt, und das Ausschalten von Regeln deaktiviert keine benannten Dateien. Die Zelle `agents` von Claude steuert benannte Dateien im Home `~/.claude/` und im Projekt `<dir>/.claude/CLAUDE*.md`; generische `Claude.md`, `CLAUDE.md` und `CLAUDE.local.md` auf oberster Ebene werden weiterhin erkannt. Projekt-Regelpfade werden in jedem Verzeichnis von der Repository-Wurzel bis zum aktuellen abgesucht.

Jede Zelle lässt sich per Umgebungsvariable oder `config.toml` setzen; die Namen stehen in der Referenz der Umgebungsvariablen. Auflösung: Umgebungsvariable > config.toml > Standard (an).

`crok inspect` meldet Zellen, die noch eine Auflösung beim Sitzungsstart brauchen, als `?`, bis ein Wert verfügbar ist; Zellen mit einem ausdrücklichen Umgebungs- oder TOML-Wert verwenden diesen Wert. Betroffene Erkennungseinträge melden `compatibilityStatus: "unresolved"` in JSON und `[compat unresolved]` in der menschenlesbaren Ausgabe.

### Plugins

```toml
[plugins]
paths = ["~/my-plugins/custom-tools"]
disabled = ["user/a1b2c3d4/noisy-plugin"]
```

### Hinweise

`[hints]` enthält kleine gespeicherte Oberflächenpräferenzen: gemerkte Antworten und Modal-Layout. Crok schreibt diese für Sie, während Sie die TUI benutzen, Sie können sie aber von Hand bearbeiten oder löschen; das Entfernen eines Schlüssels stellt den Standard wieder her.

`[hints]` wird aus der **effektiven Konfigurationszusammenführung** gelesen, mit der üblichen Rangfolge: System-managed → `managed_config.toml` des Benutzers → `config.toml` des Benutzers → `requirements.toml` des Benutzers → System-`requirements.toml`, wobei höhere Ebenen gewinnen. Die TUI **schreibt** diese immer nur in Ihre `~/.crok/config.toml` des Benutzers.

```toml
[hints]
memory_modal_fullscreen = false        # remember the memory modal fullscreen state
new_session_worktree_mode = "never"    # /new worktree prompt: "ask" | "always" | "never"
fork_worktree_mode = "ask"             # /fork worktree prompt: "ask" | "always" | "never"
```

| Schlüssel | Typ | Standard | Beschreibung |
|-----|------|---------|-------------|
| `memory_modal_fullscreen` | bool | `false` | Merkt sich, ob das Gedächtnis-Modal zuletzt im Vollbild geöffnet wurde. |
| `new_session_worktree_mode` | string | `"never"` | Worktree-Abfrage für `/new`: `ask` zeigt das Popup, `always` erstellt einen Worktree, `never` überspringt ihn. |
| `fork_worktree_mode` | string | `"ask"` | Worktree-Abfrage für `/fork`: `ask`, `always` oder `never`. |

### Benachrichtigungen

Löst Terminal-Benachrichtigungen aus, wenn der Agent einen Turn beendet oder eine Genehmigung braucht. Sie verwenden terminalnative Protokolle (OSC 9, OSC 99, OSC 777 oder BEL) und sind standardmäßig an den Fokus gebunden, feuern also nur, wenn Sie nicht auf das Terminal schauen.

```toml
[ui.notifications]
method = "auto"           # auto|osc9|osc99|osc777|bel|none
condition = "unfocused"   # unfocused|always|never
idle_threshold_secs = 3   # seconds unfocused before a notification fires
events = ["turn_complete", "approval_required"]
sleep_prevention = true   # prevent display sleep during agent turns
progress_bar = true       # show tab progress bar (OSC 9;4)

[ui.notifications.title]
enabled = true
items = ["action-required", "spinner", "activity", "session-name", "crok"]
```

| Option | Typ | Standard | Beschreibung |
|--------|------|---------|-------------|
| `method` | string | `"auto"` | Benachrichtigungsprotokoll. `auto` wählt das beste für Ihr Terminal. |
| `condition` | string | `"unfocused"` | Wann benachrichtigt wird: `unfocused` (nur wenn das Terminal den Fokus verloren hat), `always` oder `never`. |
| `idle_threshold_secs` | integer | `3` | Mindestzahl an Sekunden ohne Fokus, bevor eine Benachrichtigung feuert. |
| `events` | array | `["turn_complete", "approval_required"]` | Ereignisse, die Benachrichtigungen auslösen. Optionen: `turn_complete`, `approval_required`, `session_ready`, `task_complete`, `agent_error`. |
| `sleep_prevention` | bool | `true` | Hält das Display wach, während der Agent arbeitet (macOS/Linux). |
| `progress_bar` | bool | `true` | Zeigt einen Fortschrittsanzeiger im Terminal-Tab (OSC 9;4). |
| `title.enabled` | bool | `true` | Setzt den Terminaltitel passend zum Agent-Zustand. |
| `title.items` | array | (siehe oben) | In der Titelleiste angezeigte Elemente. Optionen: `action-required`, `spinner`, `activity`, `session-name`, `cwd`, `model`, `turn-timer`, `crok`. |

#### Matrix der Terminal-Unterstützung

| Terminal | Auto-Protokoll | Fokusverfolgung | Fortschrittsbalken |
|----------|---------------|----------------|--------------|
| iTerm2 | OSC 9 | Ja | Ja |
| Kitty | OSC 99 | Ja | Nein |
| Ghostty | OSC 777 | Ja | Ja |
| WezTerm | OSC 9 | Ja | Ja |
| Warp | OSC 9 | Ja | Nein |
| Alacritty | BEL | Ja | Nein |
| VS Code | BEL | Ja | Nein |
| Apple Terminal | BEL | Nein | Nein |
| VTE (GNOME Terminal) | OSC 777 | Ja | Nein |
| Crok Desktop | Keines (nativ) | N/A | N/A |
| Unbekannt | BEL | Nein | Nein |

Mit `method = "auto"` erkennt Crok die Terminalmarke und wählt das beste Protokoll. Setzen Sie `method` ausdrücklich, um das zu überschreiben.

#### Benachrichtigungs-Hooks

Führen Sie eigene Befehle aus, wenn Ereignisse eintreten. Hooks erhalten `$GROK_EVENT`, `$GROK_MESSAGE` und `$GROK_SESSION_ID` in der Umgebung.

```toml
# macOS native notification
[[ui.notifications.hooks]]
command = "terminal-notifier -title 'Crok' -message '$GROK_MESSAGE'"
events = ["turn_complete", "approval_required"]
only_unfocused = true
timeout_secs = 10

# Push to ntfy server
[[ui.notifications.hooks]]
command = "curl -s -d '$GROK_MESSAGE' ntfy.sh/my-crok-alerts"
events = ["turn_complete"]
only_unfocused = true
timeout_secs = 10

# Play a sound
[[ui.notifications.hooks]]
command = "afplay /System/Library/Sounds/Glass.aiff"
events = ["turn_complete"]
only_unfocused = true
timeout_secs = 5
```

| Hook-Option | Typ | Standard | Beschreibung |
|-------------|------|---------|-------------|
| `command` | string | (erforderlich) | Auszuführender Shell-Befehl. |
| `events` | array | `[]` | Ereignisse, die diesen Hook auslösen (leer = alle Ereignisse). |
| `only_unfocused` | bool | `true` | Nur feuern, wenn das Terminal den Fokus verloren hat. |
| `timeout_secs` | integer | `10` | Beendet den Hook-Prozess nach dieser Zahl von Sekunden. |

#### Fehlerbehebung

Führen Sie `/doctor` in der betroffenen Sitzung aus. Es zeigt die erkannten Probleme mit Benachrichtigungen und Fokus, die relevante Konfigurationsdatei und die Schritte zur Behebung. Ein ausdrückliches `method = "bel"` gilt als beabsichtigt. `method = "none"` schaltet die Befunde zu Benachrichtigungen und Fokus ab.

**Die Schlafverhinderung wirkt nicht:** Unter macOS nutzt die Schlafverhinderung `IOPMAssertionCreateWithName` über CoreFoundation; unter Linux `systemd-inhibit` (das im `$PATH` liegen muss). Stellen Sie sicher, dass das jeweilige Tool verfügbar ist. Die Verhinderung ist nur während Agent-Turns aktiv und wird automatisch freigegeben, wenn der Turn endet.

### Statuszeile

Eine optionale Zeile am unteren Rand des Vollbild-Pagers, standardmäßig deaktiviert. Aktivieren Sie sie mit `[ui.status_line]`:

```toml
[ui.status_line]
type = "builtin"                # builtin | command | disabled
items = ["cwd", "model", "context"]
```

Die weiteren Schlüssel sind `items` (welche eingebauten Segmente in welcher Reihenfolge angezeigt werden), `command`, `padding` und `refresh_interval` (in Sekunden; führt eine `command`-Zeile per Timer erneut aus, sodass eine Incident-Seite oder ein CI-Status auch eine ruhende Sitzung erreicht). Der [Leitfaden zur Statuszeile](25-status-line.md) dokumentiert alle davon, zusammen mit dem JSON-Vertrag, den ein `command`-Skript auf stdin liest, und einem Beispielskript.

Der Minimalmodus hat keine Statuszeile; er nutzt stattdessen den Titel des Terminal-Tabs (siehe [Benachrichtigungen](#notifications) `title.items`).

### Tastaturkürzel

Tastaturkürzel sind **nicht** konfigurierbar — alle Belegungen sind eingebaut. Die vollständige Referenz finden Sie unter [Tastaturkürzel](03-keyboard-shortcuts.md).

### Telemetrie

Das sind unabhängige Schalter (siehe [Nutzung überwachen](24-monitoring-usage.md#related-settings)):

- **`[features] telemetry`** / `CROK_TELEMETRY_ENABLED` — der Hauptschalter der Produktanalytik.
- **`[telemetry] trace_upload`** / `CROK_TELEMETRY_TRACE_UPLOAD` — Sitzungs-Traces; folgt der Telemetrie, wenn nicht gesetzt.
- **`[telemetry] otel_*`** / `CROK_EXTERNAL_OTEL` — externes OTEL an Ihren eigenen Collector (unten).

Ist die Telemetrie an, können Unternehmen mit eigenem Collector sie umleiten oder Teile unter `[telemetry]` abschalten:

```toml
[telemetry]
events_url = "https://telemetry.your-company.com/events"  # send events to your own collector
events_api_key = "your-collector-token"                   # auth for your collector, if required
mixpanel_enabled = false                                  # disable Mixpanel product analytics
trace_upload = false                                      # disable session/trace uploads (inherits the telemetry toggle when unset)
```

Setzen Sie diese nur, um die Telemetrie auf Ihre eigene Infrastruktur zu richten oder Teile abzuschalten. Der eingebaute Endpunkt und die Zugangsdaten werden von Crok verwaltet — lassen Sie sie ungesetzt, um die Standardwerte zu verwenden.

Dieselbe Tabelle `[telemetry]` konfiguriert auch den **externen OpenTelemetry-Stream**, ein unabhängiges Opt-in (er erfordert den obigen Telemetrie-Schalter nicht), das ein kuratiertes, inhaltsfreies Nutzungsschema an Ihren *eigenen* OTLP-Collector sendet. Die Collector-Authentifizierung stammt aus `OTEL_EXPORTER_OTLP_HEADERS` und wird nie auf der Festplatte gespeichert. Das vollständige Schema, die Umgebungsvariablen und das Datenschutzmodell finden Sie unter [Nutzung überwachen](24-monitoring-usage.md).

```toml
[telemetry]
otel_enabled = true                                       # external OTEL master switch (= CROK_EXTERNAL_OTEL)
otel_metrics_exporter = "otlp"                            # otlp | console | none
otel_logs_exporter = "otlp"                               # otlp | console | none
otel_endpoint = "https://collector.corp.example:4318"     # OTLP base endpoint
otel_protocol = "http/protobuf"                           # http/protobuf | grpc
otel_certificate = "/etc/ssl/corp-ca.pem"                 # optional: trust private CA (path only)
otel_client_certificate = "/etc/ssl/client.crt"           # optional: mTLS client cert (path only)
otel_client_key = "/etc/ssl/client.key"                   # optional: mTLS client key (path only)
otel_log_user_prompts = false                             # content gate (admins pin via requirements)
otel_log_assistant_responses = false                      # unset follows prompts; pin false for prompts-only
otel_log_tool_details = true                              # metadata/preview; enterprise default on for SIEM join
otel_log_tool_content = false                             # full-body gate; independent of details — does not imply names/paths
```

Aufgeführte Schlüssel `[telemetry] otel_*` in der signierten `requirements.toml` **pinnen** gegenüber der
Prozessumgebung (Sperre des Ziels). `managed_config.toml` tut das nicht. Es gibt keinen
Schlüssel `headers` — Collector-Tokens bleiben in `OTEL_EXPORTER_OTLP_HEADERS`. Siehe
[Nutzung überwachen](24-monitoring-usage.md).

### Versions-Pinning

Steuern Sie, auf welche Versionen sich die CLI automatisch aktualisieren darf und welche Versionen laufen dürfen. Setzen Sie
diese in `[cli]` oder in einer verwalteten Ebene für flottenweite Richtlinien. Jede hat eine
Überschreibung über die Umgebung, die die Grenze nur verschärfen kann, für CI und Tests.

> **Geändert:** `minimum_version` blockiert den Start nicht mehr. Es ist jetzt eine weiche
> Untergrenze gegen Downgrades für den Updater. Für eine harte Untergrenze, die verhindert, dass alte
> Versionen starten, verwenden Sie `required_minimum_version`.

```toml
[cli]
minimum_version = "0.2.109"          # updater won't downgrade below this
maximum_version = "0.2.180"          # updater won't install above this
required_minimum_version = "0.2.100" # refuse to start below this
required_maximum_version = "0.2.200" # refuse to start above this
```

- `minimum_version` (`CROK_MINIMUM_VERSION`) ist eine weiche Untergrenze gegen Downgrades. Der
  Updater überspringt ein Ziel darunter und behält die aktuelle Version. Sie blockiert nie
  den Start.
- `maximum_version` (`CROK_MAXIMUM_VERSION`) ist eine weiche Obergrenze. Der Updater begrenzt
  sein Ziel darauf und installiert nie darüber.
- `required_minimum_version` (`CROK_REQUIRED_MINIMUM_VERSION`) und
  `required_maximum_version` (`CROK_REQUIRED_MAXIMUM_VERSION`) sind harte Grenzen. Liegt
  die laufende Version außerhalb des Bereichs, beendet sich die CLI beim Start und weist
  den Benutzer an, eine zugelassene Version zu installieren. `crok update` und `crok --version` funktionieren
  weiterhin, damit sich eine Installation außerhalb des Bereichs erholen kann.
- Grenzen werden über Konfigurationsebenen hinweg nur durch Verschärfung aufgelöst: Eine Untergrenze nimmt den
  höchsten Wert und eine Obergrenze den niedrigsten, sodass eine verwaltete Grenze nicht gelockert werden kann
  und eine Benutzer- oder Umgebungsgrenze eine verwaltete harte Grenze nicht aufheben kann. Ein ungültiger
  Wert wird ignoriert, damit eine fehlerhafte Richtlinie den Start nicht blockieren kann.
- Ein ausdrückliches `crok update --version X` ist über der Obergrenze erlaubt, um sich
  von einer zu neuen Installation zu erholen, und unter der harten Untergrenze abgelehnt.

### Enterprise-Deployment

Eine vollständige Konfiguration für den Enterprise-Einsatz:

```toml
[cli]
auto_update = false

[auth]
auth_provider_command = "/usr/local/bin/my-company-auth-provider"
auth_provider_label = "Acme Corp"
auth_token_ttl = 3600

[models]
default = "company-grok"

[model.company-grok]
model = "grok-4.6"
base_url = "https://grok-proxy.acme.com/"
name = "Grok 4.6 (Proxy)"
context_window = 128000

[features]
telemetry = false
```

---

## pager.toml (Konfiguration des Erscheinungsbilds)

Ort: `~/.crok/pager.toml`. Sie steuert Aussehen und Bedienung der TUI. Änderungen gelten nach einem Neustart.

### Terminal

```toml
[terminal]
alt_screen = "auto"                   # fullscreen mode: "auto", "always", "never"
```

- `auto` (Standard): den alternativen Bildschirm verwenden, wenn das Terminal ihn unterstützt.
- `always`: immer den alternativen Bildschirm verwenden.
- `never`: inline im Haupt-Scrollback-Puffer des Terminals laufen.

### Animation

```toml
[animation]
fps = 30                              # animation frame rate (ticks per second)
wave_rows = 32                        # rows per wave cycle for accent animation
```

### Prompt

```toml
[prompt]
collapse_unfocused = true             # collapse prompt when scrollback is focused
mouse_hover = true                    # show hover highlight on the prompt widget
show_prefix = true                    # show the prompt prefix character
```

Der Kompaktmodus wird hier nicht gespeichert — steuern Sie ihn zur Laufzeit mit `[ui] compact_mode` oder dem Befehl `/compact-mode`.

### Scrollback

```toml
[scrollback.layout]
outer_vpad = 1                        # vertical padding
outer_hpad_left = 2                   # left horizontal padding
outer_hpad_right = 2                  # right horizontal padding
block_pad_left = 2                    # padding inside block, left of content
block_pad_right = 2                   # padding inside block, right of content

[scrollback.scrollbar]
enabled = true                        # show scrollbar
gap_left = 0                          # gap between content and scrollbar
gap_right = 0                         # gap between scrollbar and screen edge

[scrollback.scroll]
margin = 0                            # minimum context lines above/below selection
min_page_fraction = 0                 # minimum scroll as % of viewport (0-100)
follow_indicator = "center"           # ▼/▲ scroll indicators: "center" or "none"
follow_auto_select = true             # auto-select latest entry in follow mode
follow_by_overscroll = true           # scrolling past bottom engages follow mode
anchor_on_fold = true                 # keep block position when folding
respect_manual_folds = true           # opt-in (default: false): keep manually folded blocks as-is during streaming/finish; expanding while following stops auto-scroll

[scrollback.display]
sticky_headers = true                 # pin user prompts as sticky headers
tab_width = 4                         # spaces per tab character
expandable_indicator = true           # show expand indicator on foldable entries
expandable_indicator_running = true   # show indicator on running entries
expandable_indicator_char = "›"       # character for the expand indicator (default: "›")
selection_buttons = false             # show copy/view buttons on selection
line_under_last_entry = false         # horizontal line below last entry
group_selection_split = true          # split selection box for expanded blocks
highlight_overlays_border = false     # highlight extends over selection box border
dim_accent = 0.5                      # dimming factor for collapsed accents (0.0-1.0)
```

`respect_manual_folds` ist standardmäßig aus. Schalten Sie es ein, und ein von Hand eingeklappter Block bleibt fixiert: Streaming-Updates und Abschlussereignisse (etwa das Ende eines Denkblocks) lassen seinen Faltzustand in Ruhe, und das Aufklappen eines Blocks, während der Folge-Modus neuen Inhalt verfolgt, stoppt das automatische Scrollen, sodass die Ansicht stehen bleibt. Der Folge-Modus setzt sich fort mit `Shift+G`, `j` beim letzten Eintrag, Scrollen über das Ende hinaus oder dem Senden eines neuen Prompts. `Shift+E` hebt alle Fixierungen auf; `Ctrl+E` hebt die Fixierungen bei Denkblöcken auf.

### Block-Konfiguration

```toml
[scrollback.blocks.edit]
indent = true                         # indent diff content
vpad = false                          # vertical padding
# expanded_by_default = true          # Unset follows Collapsed edit blocks. When that setting is on,
                                      # edits start collapsed even if this line is true.
dual_line_numbers = false             # two-column line numbers (old + new)
# line_summary = false                # show +N/-M in the collapsed header; unset follows the same flag
hunk_separator = "…"                  # separator between diff hunks (default: "…")

[scrollback.blocks.prompt]
vpad = true                           # vertical padding
show_prefix = true                    # show prompt prefix character
min_lines = 2                         # minimum content lines in sticky mode

[scrollback.blocks.thinking]
animate = true                        # animated accent while thinking
truncated_lines = 3                   # lines in truncated mode
```

### Plugins

```toml
disable_plugins = false               # hide hooks/plugins UI entirely
```

---

## Umgebungsvariablen

Die wichtigsten. Die vollständige Liste finden Sie in der README.

### Authentifizierung

| Variable | Beschreibung |
|----------|-------------|
| `XAI_API_KEY` | API-Schlüssel von console.x.ai |
| `CROK_AUTH_PROVIDER_COMMAND` | Pfad zum externen Auth-Binary |
| `CROK_AUTH_PROVIDER_LABEL` | Anzeigename auf dem Anmeldebildschirm der TUI |
| `CROK_AUTH_TOKEN_TTL` | Token-Lebensdauer in Sekunden |
| `CROK_AUTH_EARLY_INVALIDATION_SECS` | Sekunden vor Ablauf, zu denen erneuert wird (Standard: 300) |
| `CROK_OIDC_ISSUER` | OIDC-Issuer-URL |
| `CROK_OIDC_CLIENT_ID` | OIDC-Client-ID |

### Endpunkte

| Variable | Beschreibung |
|----------|-------------|
| `CROK_CLI_CHAT_PROXY_BASE_URL` | Basis-URL des API-Proxys überschreiben |

### Funktionen

| Variable | Beschreibung |
|----------|-------------|
| `CROK_MEMORY` | Sitzungsübergreifendes Gedächtnis aktivieren (`1`) oder deaktivieren (`0`) |
| `CROK_SUBAGENTS` | Subagents aktivieren (`1`) oder deaktivieren (`0`) |
| `CROK_WORKFLOWS` | Hintergrund-Workflows aktivieren (`1`) oder deaktivieren (`0`) und den Treiber von `/goal` wählen (Standard an: hosteigener Workflow-Treiber; aus: älteres `update_goal`) |
| `CROK_WEB_FETCH` | Das Tool web_fetch aktivieren (`1`) oder deaktivieren (`0`) |
| `CROK_WEB_FETCH_ALLOW_LOCAL` | `web_fetch` nur auf ausdrückliche Loopback-Hosts erlauben (`localhost` / `127.0.0.0/8` / `::1`). Entspricht `[toolset.web_fetch] allow_local`. Standard aus; private Bereiche und Metadaten bleiben blockiert. |
| `CROK_AGENT` | Pfad oder Name einer eigenen Agent-Definition |
| `CROK_SANDBOX` | Sandbox-Profil (off, workspace, devbox, read-only, strict; oder ein eigener Profilname) |
| `CROK_EXIT_TIMEOUT_SECS` | Sekunden nach einer Beendigungsanforderung, bevor der Prozess zwangsbeendet wird, wenn der Abbau hängt (Standard: 20, `0` deaktiviert; ein harter Exit folgt 5 s später) |

### Logging

| Variable | Beschreibung |
|----------|-------------|
| `CROK_LOG_FILE` | Logs in diesen Dateipfad schreiben (wörtlich als Pfad verwendet) |
| `RUST_LOG` | Filter für die Log-Stufe (z. B. `debug`); steuert das Log von `CROK_LOG_FILE` und die stderr-Ausgabe im Headless-Modus |

### Pfade

| Variable | Beschreibung |
|----------|-------------|
| `CROK_HOME` | Konfigurationsverzeichnis überschreiben (Standard: `~/.crok`) |
| `CROK_RESPECT_GITIGNORE` | Gitignore-Filterung erzwingen: an (`1`) oder aus (`0`); überschreibt `[tools] respect_gitignore` |

### Telemetrie

| Variable | Beschreibung |
|----------|-------------|
| `CROK_TELEMETRY_ENABLED` | Telemetrie aktivieren/deaktivieren |
| `CROK_TELEMETRY_TRACE_UPLOAD` | Upload von Sitzungs-Traces aktivieren/deaktivieren |
| `CROK_TELEMETRY_MIXPANEL_ENABLED` | Speziell Mixpanel aktivieren/deaktivieren |
| `CROK_EXTERNAL_OTEL` | Externes OTEL an Ihren Collector (siehe [24-monitoring-usage.md](24-monitoring-usage.md)) |
| `CROK_FEEDBACK_ENABLED` | Feedback-System aktivieren/deaktivieren |
| `CROK_DEPLOYMENT_KEY` | Management-API-Schlüssel für Enterprise |

---

## Dateiorte

| Pfad | Beschreibung |
|------|-------------|
| `~/.crok/config.toml` | Hauptkonfigurationsdatei |
| `~/.crok/pager.toml` | Konfiguration des TUI-Erscheinungsbilds |
| `~/.crok/auth.json` | Authentifizierungs-Zugangsdaten (automatisch verwaltet) |
| `~/.crok/sessions/` | Gespeicherte Sitzungen (nach Arbeitsverzeichnis organisiert) |
| `~/.crok/memory/` | Dateien und Index des sitzungsübergreifenden Gedächtnisses |
| `~/.crok/skills/` | Skill-Definitionen im Benutzerbereich |
| `~/.crok/plugins/` | Plugins im Benutzerbereich |
| `~/.crok/agents/` | Agent-Definitionen im Benutzerbereich |
| `~/.crok/lsp.json` | LSP-Server-Konfiguration (Benutzerbereich) |
| `~/.crok/logs/` | Logdateien: `unified.jsonl` (lesbar mit `crok logs`) und Logs der MCP-Server |
| `.grok/config.toml` | Projektbezogene MCP-Server, Plugins und Berechtigungsregeln |
| `.grok/skills/` | Projektbezogene Skill-Definitionen |
| `.grok/plugins/` | Projektbezogene Plugins |
| `.grok/agents/` | Projektbezogene Agent-Definitionen |
| `.grok/hooks/` | Projektbezogene Hooks |
| `.grok/lsp.json` | LSP-Server-Konfiguration |

### Das Log lesen

Der Agent, die Terminal-Oberfläche und Crok Desktop hängen an eine Datei an, `~/.crok/logs/unified.jsonl`: ein JSON-Objekt pro Zeile, unter 5 MB gehalten, indem die ältere Hälfte verworfen wird. `crok logs` gibt sie als Zeitleiste aus:

```bash
crok logs --errors                  # warnings and errors, newest last
crok logs -f                        # follow the log while you reproduce a problem
crok logs --session 01a0e1a1 -n 0   # everything logged for one session
crok logs --since 10m --src agent --grep acp.request_failed
crok logs --json | jq .ctx          # the stored lines, for your own tooling
```

`--level` legt die am wenigsten schwere angezeigte Stufe fest (`error`, `warn`, `info`, `debug`), `--src` wählt den Schreiber (`agent`, `tui`, `desktop`), und `--path` gibt aus, wo die Datei liegt.

Jede Anfrage, die der Agent fehlschlagen lässt, wird als `acp.request_failed` protokolliert, mit der Methode, dem Fehlercode und den `data` des Fehlers, die die Ursache enthalten, wenn die Meldung nur „Internal error“ lautet. Warnungen und Fehler des Agents werden mit der Quellcode-Stelle protokolliert, die sie ausgelöst hat, in `ctx.target` und `ctx.at`. Eine Quelle, die sich wiederholt, ist auf zehn Einträge pro Minute begrenzt; der nächste Eintrag meldet in `ctx.suppressed`, wie viele verworfen wurden.

### Wie Crok `config.toml` speichert

Schreibzugriffe auf **`~/.crok/config.toml`** (`/settings`, `/vim-mode` und andere Speichervorgänge der Benutzerkonfiguration) folgen einem Symlink am Blatt. Das atomare Umbenennen schreibt das Ziel (eine Datei in Ihrem Dotfiles-Repository). Der Link bleibt ein Link. Ist der Link verwaist, legt der Schreibzugriff das Ziel als reguläre Datei an.

Schreibzugriffe auf eine **Projekt**-`.grok/config.toml` (MCP-/Plugin-/Berechtigungsänderungen) **ersetzen** einen Symlink am Blatt durch eine reguläre Datei. So folgt ein späteres Speichern dem Link nicht aus dem Repository hinaus.

Eine `config.toml` des Benutzers, die sich nicht parsen lässt, wird nicht überschrieben. Beheben Sie die Syntax (oder stellen Sie ein Backup wieder her) und speichern Sie erneut.

---

## Projektbezogene Konfiguration

Einige Einstellungen lassen sich pro Projekt setzen, indem Sie Dateien in `.grok/` in Ihrem Repository ablegen:

| Datei | Was sie konfiguriert |
|------|--------------------|
| `.grok/config.toml` | MCP-Server, Plugins, Berechtigungsregeln und die Obergrenze `[mcp] max_output_bytes` für Tool-Ergebnisse (andere Abschnitte werden nur aus `~/.crok/config.toml` geladen) |
| `.grok/skills/` | Projektspezifische Skills |
| `.grok/hooks/` | Projektspezifische Lifecycle-Hooks |
| `.grok/agents/` | Projektspezifische Agent-Definitionen |
| `.grok/lsp.json` | LSP-Server-Konfiguration |
| `.grok/sandbox.toml` | Eigene Sandbox-Profile |
| `AGENTS.md` | Projektanweisungen (System-Prompt) |

Projektbezogene MCP-Server überschreiben globale mit demselben Namen (vollständiger Ersatz, keine Zusammenführung).

---

## LSP-Server

Language-Server liefern passive Diagnosen und das optionale Tool `lsp` (siehe das Feature-Flag [`lsp_tools`](#general-settings)). Definitionen stammen aus drei Quellen und werden nach Servername zusammengeführt:

| Quelle | Ort | Geltungsbereich |
|--------|----------|-------|
| Benutzer | `~/.crok/lsp.json` | Alle Projekte |
| Projekt | `.grok/lsp.json` | Aktuelles Repository |
| Plugin | Die Datei `.lsp.json` eines vertrauenswürdigen Plugins oder ein Inline-Block `lspServers` in seiner `plugin.json` | Überall, wo das Plugin aktiviert ist |

Stammt derselbe Servername aus mehr als einer Quelle, wird er mit der höchsten Priorität zuerst aufgelöst:

1. **Projekt** — `.grok/lsp.json`
2. **Benutzer** — `~/.crok/lsp.json`
3. **Plugins** — dateibasierte `.lsp.json`, dann Inline-`lspServers`, in der Ladereihenfolge der Plugins

Einträge von Projekt und Benutzer ersetzen solche mit niedrigerer Priorität und gleichem Namen. Plugin-Einträge fügen nur Server hinzu, deren Namen nicht bereits durch eine lokale Datei definiert sind, sodass eine lokale `lsp.json` immer über einem Plugin gewinnt. LSP-Server von Plugins werden erst geladen, nachdem dem Plugin vertraut wird (siehe [Plugins](09-plugins.md)).
