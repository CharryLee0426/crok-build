# MCP-Server

MCP-Server (Model Context Protocol) erweitern Crok um Anbindungen an externe Tools. Sie lassen Crok mit jedem Dienst interagieren, der den MCP-Standard implementiert.

---

## Was sind MCP-Server?

Ein MCP-Server ist ein Prozess, der Crok über ein standardisiertes Protokoll Tools zur Verfügung stellt. Wenn Sie einen MCP-Server konfigurieren, stehen seine Tools dem Modell neben den eingebauten Tools von Crok zur Verfügung. Das Modell kann diese Tools während einer Sitzung entdecken und aufrufen.

Ein GitHub-MCP-Server könnte beispielsweise Tools wie `create_issue`, `list_pull_requests` und `search_code` bereitstellen. Ein Datenbankserver könnte `query`, `list_tables` und `describe_schema` bereitstellen.

Einzelheiten zum Protokoll finden Sie in der [MCP-Spezifikation](https://modelcontextprotocol.io).

---

## Konfiguration

MCP-Server werden in `~/.crok/config.toml` in Abschnitten `[mcp_servers.<name>]` konfiguriert.

Um MCP-Server in einem Team zu verteilen oder einzuschränken, welche Server Benutzer ausführen dürfen (`allowedMcpServers` / `deniedMcpServers` in `requirements.toml` / `managed_config.toml`, wobei Claude `managed-settings.json` für fremd definierte Server nur beratend wirkt), siehe [In einer Organisation verteilen](09-plugins.md#distribute-across-an-organization) im Plugins-Guide.

### stdio-Transport (lokaler Prozess)

Crok startet einen lokalen Prozess und kommuniziert über stdin/stdout:

```toml
[mcp_servers.my-server]
command = "/path/to/server"           # Server executable
args = ["--flag", "value"]            # Command arguments
env = { API_KEY = "sk-..." }          # Environment variables
enabled = true                        # Enable or disable the server (default: true)
startup_timeout_sec = 30              # Server startup timeout, seconds (default: 30)
tool_timeout_sec = 6000               # Per-tool-call timeout fallback, seconds (default: 6000)
tool_timeouts = { slow_op = 120 }     # Per-tool timeout overrides, seconds
```

> **Globale Überschreibung des Startup-Timeouts:** Statt `startup_timeout_sec`
> pro Server zu setzen, können Sie den Standard für alle Server über die
> Umgebungsvariable `MCP_TIMEOUT` (Millisekunden, kompatibel mit Claude Code) oder
> `CROK_MCP_STARTUP_TIMEOUT_SECS` (Sekunden) ändern. Ein `startup_timeout_sec`
> pro Server hat weiterhin Vorrang vor beiden. Kaltstart-Server mit `npx`/`uvx`, die
> beim ersten Start Pakete herunterladen, brauchen das oft; der Standard sind 30 s.
>
> **Größenlimit für MCP-Tool-Ergebnisse:** Große MCP-/`use_tool`-Ergebnisse werden
> inline abgeschnitten (die vollständige Nutzlast wird in den Sitzungsordner `mcp/`
> ausgelagert). Der Standard sind
> **20_000 Bytes**. Überschreiben Sie ihn über:
>
> - die Umgebungsvariable `CROK_MAX_MCP_OUTPUT_BYTES` oder `MAX_MCP_OUTPUT_BYTES` (Bytes; die Crok-eigene
>   gewinnt, wenn beide gesetzt sind; Name im Claude-Stil, aber wir begrenzen in **Bytes**, nicht in Token)
> - `config.toml` — auf Benutzerebene (`~/.crok/config.toml`) **oder auf Repo-Ebene**
>   (`.grok/config.toml` irgendwo auf der Kette vom cwd zum Git-Root; die tiefste
>   Datei gewinnt, und der Repo-Wert gilt erst, wenn der Ordner vertrauenswürdig ist):
>
> ```toml
> [mcp]
> max_output_bytes = 40000
> ```
>
> Rangfolge: requirements.toml > Umgebungsvariable > Repo-`.grok/config.toml` >
> Benutzer-/verwaltete Konfiguration > Standard. Änderungen im Repo gelten über Hot-Reload der Konfiguration
> für laufende Sitzungen in diesem Verzeichnis.

### HTTP-/SSE-Transport (entfernter Server)

Für entfernte MCP-Server, die über HTTP erreichbar sind:

```toml
[mcp_servers.remote-api]
url = "https://mcp.example.com/api"
headers = { "Authorization" = "Bearer token" }
```

MCP-Datenebenen-Anfragen (JSON-RPC und SSE) und die Sonde für anonymen Zugriff tragen
standardmäßig den Header `User-Agent: grok-cli/<version>`, wobei `<version>` die Version der Crok-Binärdatei ist.
OAuth-Erkennung, Client-Registrierung und Token-Anfragen werden vom
rmcp-OAuth-Client ausgeführt und behalten dessen eigenes Verhalten (kein Standard-`User-Agent`). Ein gültiger
`User-Agent`-Eintrag in den `headers` des Servers überschreibt den Standard; ein ungültiger
konfigurierter `User-Agent`-Wert wird beim Parsen des Headers verworfen (mit einer Warnung), sodass ein solcher
Server weiterhin den Standard erhält. Ausnahme: Figma-MCP-Server (Servername `figma`,
der ältere verwaltete Name `grok_com_figma` oder ein Host `figma.com` — jeweils ohne Beachtung der Groß- und Kleinschreibung)
senden das bloße Token `grok-cli` ohne Version, sofern die Konfiguration nicht einen eigenen
`User-Agent` liefert.

### Streamable HTTP mit Session-ID

```toml
[mcp_servers.my-streamable-server]
url = "https://mcp.example.com/api/mcp"
headers = { "x-mcp-session-id" = "{{session_id}}" }
```

---

## CLI-Verwaltung

Verwalten Sie MCP-Server auf der Kommandozeile, ohne Konfigurationsdateien zu bearbeiten:

```bash
# List configured MCP servers
crok mcp list
crok mcp list --json          # Machine-readable output

# Add a stdio server. Everything after -- is the server command, so flags
# like -y reach the server instead of being parsed by crok.
crok mcp add filesystem -- npx -y @modelcontextprotocol/server-filesystem /path/to/dir

# Add a stdio server with environment variables (-e is repeatable)
crok mcp add postgres -e DATABASE_URL=postgres://localhost/mydb -- npx -y @modelcontextprotocol/server-postgres

# Add a remote HTTP server
crok mcp add --transport http sentry https://mcp.sentry.dev/mcp

# Add a remote server with an authentication header (--header is repeatable)
crok mcp add --transport http api https://mcp.example.com/mcp --header "Authorization: Bearer YOUR_TOKEN"

# Add a remote SSE server
crok mcp add --transport sse linear https://mcp.linear.app/sse

# Remove a server
crok mcp remove github

# Enable or disable a local/TOML (or compat-sourced) server
crok mcp enable github
crok mcp disable github

# Diagnose a server's configuration and connectivity
crok mcp doctor               # Check every configured server
crok mcp doctor github        # Check one server
crok mcp doctor --json        # Machine-readable output
```

Der Transport ist standardmäßig `stdio`; übergeben Sie für entfernte Server `--transport http` oder `--transport sse`.

Standardmäßig schreibt `crok mcp add` nach `~/.crok/config.toml` (`--scope user`). Mit `--scope project` schreiben Sie stattdessen nach `.grok/config.toml` im aktuellen Verzeichnis, das sich committen und mit Ihrem Team teilen lässt (siehe [Projektbezogene MCP-Server](#project-scoped-mcp-servers)). Werte von Headern und Umgebungsvariablen werden unverändert gespeichert, verweisen Sie daher auf Geheimnisse als `${VAR}`, statt sie in eine committete Projektkonfiguration einzufügen (siehe [Beispielkonfigurationen](#example-configurations)). `crok mcp list` zeigt Server aus beiden Geltungsbereichen, wobei projektbezogene mit `(project)` und deaktivierte mit `(disabled)` markiert sind.

`crok mcp remove` durchsucht beide Geltungsbereiche und endet mit Exit-Code 0, nachdem der Server entfernt wurde. Er endet mit 1, wenn der Name nicht gefunden wird oder wenn der Name sowohl im Benutzer- als auch im Projektbereich definiert ist — geben Sie dann `--scope` an, um zu sagen, welcher entfernt werden soll.

`crok mcp enable` / `disable` speichern den persönlichen An-/Aus-Zustand in der Benutzerdatei `~/.crok/config.toml` (`disabled_mcp_servers` und `[mcp_servers.<name>].enabled`, wenn dieser Eintrag existiert). Geltungsbereich:

- **Bekannte Namen:** Benutzer-/Projekt-Crok-TOML, Namen, die bereits auf der Deaktiviert-Liste stehen, Kompatibilitätsquellen (`.mcp.json`, Claude, Cursor) und **Plugin**-MCP-Server (dieselbe Erkennung wie bei Doctor/`/mcps`).
- **Nur Aktivieren:** Hat die dem cwd nächste Projektdefinition ein festes `enabled = false`, wird dieser eine Schlüssel entfernt (Kommentare bleiben erhalten); Deaktivieren schreibt Projektkonfigurationen nie um.
- **Keine volle Parität mit `/mcps`:** Gateway-Connectors (`managed_gateway:…`, gespeichert unter `disabled_mcp_tools.__managed_gateway_connectors`) bleiben in der TUI der Leertaste vorbehalten. Idempotent; unbekannte Namen enden mit 1.

Inkompatible Änderungen gegenüber früheren Versionen: `--env` nimmt jetzt pro Flag ein `KEY=value` (verwenden Sie `-e A=1 -e B=2`, nicht `--env A=1 B=2`), und Servernamen dürfen nur Buchstaben, Ziffern, Bindestriche und Unterstriche enthalten.

---

## Projektbezogene MCP-Server

MCP-Server lassen sich pro Projekt konfigurieren, indem Sie eine `.grok/config.toml` in Ihr Repository legen:

```
my-project/
  .grok/
    config.toml
  src/
  ...
```

```toml
# .grok/config.toml
[mcp_servers.linear]
url = "https://mcp.linear.app/mcp"
enabled = true
```

Stellt ein Server einen nativen HTTP-/SSE-Endpunkt bereit, bevorzugen Sie die Form mit `url` gegenüber dem Einpacken in einen stdio-Proxy wie `npx mcp-remote <url>`. Crok verarbeitet HTTP/SSE und OAuth direkt, sodass die native Form einen zusätzlichen Subprozess pro Sitzung vermeidet. Sie registriert außerdem den eigenen OAuth-Client von Crok beim Anbieter.

Crok geht vom aktuellen Verzeichnis aufwärts bis zum Git-Repo-Root und lädt auf jeder Ebene `.grok/config.toml`:

| Ort | Geltungsbereich | Priorität |
|----------|-------|----------|
| `~/.crok/config.toml` | Alle Projekte | Niedrigste |
| `<repo-root>/.grok/config.toml` | Dieses Repository | Mittel |
| `<cwd>/.grok/config.toml` | Aktuelles Verzeichnis | Höchste |

Definiert ein Projekt einen Server mit demselben Namen wie ein globaler, ersetzt die Projektversion ihn vollständig (Felder werden nicht zusammengeführt).

Projektbezogene Dateien steuern Einträge für `[mcp_servers]`, `[plugins]` und `[permission]` bei. Die meisten anderen Konfigurationsabschnitte liest Crok nur aus `~/.crok/config.toml`.

---

## Tool-Benennung

MCP-Tools erhalten den Servernamen als Namensraum, um Kollisionen zu vermeiden. Der Katalogschlüssel ist `server__tool` (zwei Unterstriche):

- Server `filesystem` mit Tool `read_file` wird zu `filesystem__read_file`
- Server `github` mit Tool `create_issue` wird zu `github__create_issue`
- Ein Tool-Segment darf mit einer Ziffer beginnen: Server `auth` mit Tool `2fa_enable` wird zu `auth__2fa_enable`

### Was Crok zulässt

Crok nimmt ein aufgelistetes Tool in den Sitzungskatalog auf, wenn alle folgenden Bedingungen erfüllt sind (`xai-grok-mcp` `qualify_mcp_tool_name`):

| Teil | Regel |
| --- | --- |
| Servername | Beginnt mit einem Buchstaben oder Unterstrich. Danach nur ASCII-Buchstaben, Ziffern, Unterstriche und Bindestriche. |
| Tool-Name | Nicht leer. Nur ASCII-Buchstaben, Ziffern, Unterstriche und Bindestriche. Darf mit einer Ziffer beginnen. |
| Trennzeichen | Genau ein `__`. Namen mit einem zweiten `__` oder mit `___` werden übersprungen. |
| Katalogschlüssel | `server` + `__` + `tool` ist höchstens **256** Zeichen lang. |

Ein abgelehntes Tool wird übersprungen. Die Logzeile lautet `Skipping MCP tool` mit dem Grund. Die übrigen Tools dieses Servers werden weiterhin geladen.

Die Obergrenze von **64 Zeichen** ist ein Budget des Anbieters für **Funktionsnamen**. Sie gilt für die Meta-Tools `search_tool` und `use_tool` selbst. Sie gilt **nicht** für Katalogschlüssel. Ein Name `server__tool` mit mehr als 64 Zeichen bleibt im Katalog. Das Modell ruft ihn weiterhin über `use_tool` mit diesem vollständigen Namen auf. Früher hat Crok solche Tools bei 64 Zeichen verworfen. Das tut es nicht mehr.

Der Servername in `[mcp_servers.<name>]` / `crok mcp add` ist das Katalogpräfix. Ein Name, der mit einer Ziffer beginnt, ist ein gültiger TOML-Schlüssel. Die Katalogaufnahme lehnt ihn dennoch ab (`InvalidServerName`). Benennen Sie den Server so um, dass er mit einem Buchstaben oder Unterstrich beginnt.

Ein Servername, der auf `_` endet, lässt `server__tool` ein `___` enthalten. Die Aufnahme überspringt diesen Schlüssel (`InvalidOrAmbiguousQualifiedName`).

`search_tool` / `use_tool` nehmen den qualifizierten Katalogschlüssel, nicht den rohen MCP-Tool-Namen. Beispiel: `github__create_issue`, nicht `create_issue`.

---

## Server zur Laufzeit umschalten

Sie können MCP-Server aktivieren oder deaktivieren, ohne Crok neu zu starten (TUI `/mcps` oder CLI — siehe [CLI-Verwaltung](#cli-management)).

### Der Dialog /mcps

Öffnen Sie den MCP-Server-Dialog in der TUI:

- Führen Sie `/mcps` als Slash-Befehl aus
- Oder drücken Sie `Ctrl+L` (außerhalb der VS-Code-Familie) und navigieren Sie zum Tab MCP-Server; in der VS-Code-Familie verwenden Sie `/plugins` oder `/mcp` und öffnen den Tab MCP-Server

Im Dialog können Sie:

- Quelle, Aktivierungszustand und Tool-Anzahl jedes Servers sehen
- Einen Server mit `Space` aktivieren oder deaktivieren
- Einen Server aufklappen, um die Tools zu sehen, die er bereitstellt
- Die Liste mit `r` aktualisieren, nachdem Sie `config.toml` bearbeitet haben
- Einen OAuth-Server mit `i` authentifizieren
- Einen Server mit `a` hinzufügen oder einen lokalen Server mit `x` entfernen (der Dialog fragt nach Bestätigung; drücken Sie kleines `y` zum Entfernen oder eine beliebige andere Taste zum Abbrechen)

### Tool-Erkennung

Das Modell hat Zugriff auf zwei eingebaute Tools für die Arbeit mit MCP-Servern:

- `search_tool` — Entdeckt verfügbare Integrations-Tools über alle aktivierten MCP-Server hinweg. Damit finden Sie Tools nach Name oder Beschreibung.
- `use_tool` — Ruft ein über `search_tool` entdecktes Integrations-Tool auf. Geben Sie den vollqualifizierten Tool-Namen an (z. B. `github__create_issue`).

---

## Dateibasierte MCP-Argumente

Im lokalen Dateisystem der Rust-Shell (Linux, macOS und Windows) akzeptiert `use_tool` genau eine Form:

| Form | Aufruf | Dateiinhalt |
|------|------|---------------|
| Inline | `{"tool_name":"example__update_page","tool_input":{"body":"Hello"}}` | Keiner |
| Argumentdatei | `{"tool_name":"example__update_page","tool_input_file":"/tmp/mcp-arguments.json"}` | Das vollständige Remote-Objekt, etwa `{"body":"Hello"}`; es kann das Ziel nicht überschreiben. |
| Aufrufdatei | `{"file":"/tmp/mcp-call.json"}` | Kanonisch `{"tool_name":"example__update_page","tool_input":{"body":"Hello"}}`. |

Verwenden Sie einen Serialisierer für große Dokumente oder für Server, die JSON innerhalb eines Strings verlangen:

```python
import json
from pathlib import Path

body = Path("/tmp/page.html").read_text(encoding="utf-8")
arguments = {"input": json.dumps({"page_id": "123", "body": body})}
Path("/tmp/mcp-arguments.json").write_text(json.dumps(arguments), encoding="utf-8")
Path("/tmp/mcp-call.json").write_text(
    json.dumps({"tool_name": "example__update_page", "tool_input": arguments}),
    encoding="utf-8",
)
```

Verschachtelte JSON-Strings werden nicht erneut dekodiert; die Remote-Schlüssel `file` und `tool_input_file` bleiben Serverdaten. Mischen Sie die Formen nicht, delegieren Sie nicht an eine andere Datei und benennen Sie kein natives Tool. Schlüssel in Aufrufdateien auf der Festplatte bleiben kanonisch, auch wenn Wrapper-Parameter umbenannt werden.

Quellen müssen vollständige, reguläre UTF-8-JSON-Objekte von höchstens **8 MiB** sein. Fehlerhaftes oder nachgestelltes JSON, doppelte Envelope-Schlüssel, fehlende Felder, Null-Pfade und Aufrufargumente, die keine Objekte sind, werden abgelehnt. Jeder vorbereitete Batch erlaubt **16 MiB** Quelleingabe und **32 MiB** serialisierte effektive Aufrufe, einschließlich Hook-Umschreibungen. Dateioperationen haben eine Frist von **10 Sekunden** ohne Wartezeiten auf Berechtigungen. Diese Limits ändern keine gewöhnlichen Lesefenster, garantieren keine Annahme durch den Remote-Server und unterbrechen keine Kernel-I/O.

Leseautorisierung sowie Einschränkungen bei Pfad, Gedächtnis, Symlinks und ausdrücklich einbezogenen ignorierten Dateien gelten vor dem Laden; Transport-Lesevorgänge erfüllen nicht „Lesen vor Bearbeiten“. Ziel-Hooks sehen dann die geladenen Argumente, und die separate MCP-Genehmigung zeigt das aufgelöste Ziel und die Quelle. Hooks dürfen Argumente umschreiben, aber nicht das Ziel ändern oder eine andere Datei laden. Authentifizierungs-Wiederholungen verwenden den genehmigten Snapshot weiter, auch wenn sich die Datei ändert. Der Verlauf behält die verfasste Referenz; begrenzte Hooks/Genehmigungen sehen die effektiven Argumente. Server-Echos und von Hooks hinzugefügter Kontext bleiben unverändert.

ACP-Client-Dateisysteme unterstützen noch keine begrenzte Beschaffung und lehnen den Dateimodus ohne agent-lokalen Fallback ab. Dateibasierter Aufruf wird nur über das `use_tool` der Rust-Shell unterstützt; andere einbettende Hosts lehnen ungelöste Dateieingaben ab, und direkte MCP-APIs bleiben unverändert.

---

## Kompatibilität

Crok lädt MCP-Server-Konfigurationen aus mehreren Quellen, um kompatibel zu sein:

| Quelle | Format | Ort | Konfigurierbar |
|--------|--------|----------|-------------|
| `config.toml` | Native Crok-Konfiguration | `~/.crok/config.toml`, `.grok/config.toml` | Immer an |
| `.claude.json` | Claude-Code-Format | `~/.claude.json` | `[compat.claude] mcps` |
| `.cursor/mcp.json` | Cursor-Format | `~/.cursor/mcp.json`, `<project>/.cursor/mcp.json` | `[compat.cursor] mcps` |
| `.mcp.json` | MCP-Standardformat | Projekt-Root (cwd bis Git-Root) | Wird geladen, solange Sie die Claude-Import-Abfrage nicht importiert oder verworfen haben (die Import-Markierung ist gesetzt) |

Alle Quellen werden in Prioritätsreihenfolge zusammengeführt: config.toml > Claude > Cursor > `.mcp.json`. Server aus Quellen höherer Priorität haben bei Namenskonflikten Vorrang.

Die MCP-Quellen von Claude und Cursor werden standardmäßig durchsucht. Um das Durchsuchen für einen bestimmten Anbieter abzuschalten, setzen Sie `[compat.<vendor>] mcps = false` in `~/.crok/config.toml` oder die entsprechende Umgebungsvariable (`CROK_CURSOR_MCPS_ENABLED`, `CROK_CLAUDE_MCPS_ENABLED`). Einzelheiten siehe [Konfiguration](05-configuration.md#harness-compatibility). Mit `crok inspect` sehen Sie, welche MCP-Server geladen wurden und woher sie stammen (`[cursor]`, `[claude]`).

---

## MCP-OAuth

Für MCP-Server, die eine OAuth-Authentifizierung verlangen, übernimmt Crok den Ablauf der Zugangsdaten automatisch. Fordert ein MCP-Server OAuth-Zugangsdaten an, öffnet Crok einen browserbasierten Autorisierungsablauf und speichert die resultierenden Token für die spätere Verwendung.

---

## Beispielkonfigurationen

Verwenden Sie die Form `url` für gehostete MCP-Server und die Form `command` / `args` für lokale stdio-Tools.

### Natives HTTP (gehostete Dienste)

OAuth-basierte MCP-Server müssen Sie authentifizieren, bevor Sie sie nutzen können. Crok speichert die resultierenden Token unter `~/.crok/mcp_credentials.json` als lokalen Klartext mit Dateiberechtigungen nur für den Besitzer (`0600` unter Unix). Bevorzugen Sie eine Festplattenverschlüsselung auf dem Host. Nachdem Sie `config.toml` bearbeitet haben, drücken Sie `r` im Dialog `/mcps`, um die Serverliste zu aktualisieren.

```toml
[mcp_servers.linear]
url = "https://mcp.linear.app/mcp"
enabled = true

[mcp_servers.sentry]
url = "https://mcp.sentry.dev/mcp"
enabled = true

[mcp_servers.mixpanel]
url = "https://mcp.mixpanel.com/mcp"
enabled = true
```

Für interne oder selbst gehostete Server, die sich mit einem statischen Bearer-Token statt mit OAuth authentifizieren, setzen Sie den Header `Authorization` ausdrücklich:

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
enabled = true

[mcp_servers.internal-tools.headers]
Authorization = "Bearer <token>"
```

Um keine Geheimnisse in der Konfigurationsdatei abzulegen, verweisen Sie mit `${VAR}` (oder `${VAR:-default}`) auf eine Umgebungsvariable. Crok erweitert String-Felder in `[mcp_servers.*]` — `url`, `command`, `args` und die Werte in `env` und `headers` — beim Laden:

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
enabled = true
headers = { "Authorization" = "Bearer ${INTERNAL_MCP_TOKEN}" }
```

Hält ein anderer Prozess ein kurzlebiges Token in einer Datei (ein Credential-Helper, ein Sidecar oder ein Cron-Job), verweisen Sie mit `bearer_token_file` darauf. Crok liest die Datei bei jeder Anfrage an den Server und sendet `Authorization: Bearer <contents>`, wobei umgebende Leerzeichen entfernt werden, sodass ein rotiertes Token bei der nächsten Anfrage wirksam wird, ohne Crok neu zu starten oder den Server neu zu verbinden:

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
bearer_token_file = "~/.config/internal-tools/token"
```

Der Pfad muss absolut sein oder mit `~/` beginnen und darf `${VAR}` enthalten; jeder andere Pfad lässt den Server mit einem Fehler scheitern. `bearer_token_file` funktioniert für HTTP- und SSE-Server und ersetzt einen Header `Authorization` oder `bearer_token_env_var`. Server mit einer Token-Datei überspringen die OAuth-Erkennung. Eine Anfrage scheitert mit einem Fehler, der den Pfad nennt, wenn die Datei fehlt, leer ist, größer als 16 KiB ist, nicht UTF-8 ist oder Zeichen enthält, die in einem HTTP-Header nicht erlaubt sind.

Ersetzen Sie die Token-Datei atomar: Schreiben Sie das neue Token in eine temporäre Datei im selben Verzeichnis und benennen Sie sie dann über die alte um. Ein Schreiber, der die Datei an Ort und Stelle kürzt und neu schreibt, kann mit einer Anfrage in Konflikt geraten, die dann fehlschlägt oder ein unvollständiges Token sendet.

### Lokales stdio

Verwenden Sie stdio für Tools, die lokal laufen müssen (Dateisystemzugriff, lokale Datenbanken, hauseigene Server).

```toml
# Filesystem access scoped to a directory
[mcp_servers.filesystem]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-filesystem", "/path/to/allowed/directory"]

# Local Postgres
[mcp_servers.postgres]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-postgres", "postgresql://user:pass@localhost/db"]

# Custom server with a longer startup timeout and tuned per-tool timeouts
[mcp_servers.my-tools]
command = "/usr/local/bin/my-mcp-server"
args = ["--config", "/etc/my-mcp.json"]
startup_timeout_sec = 30
tool_timeout_sec = 120
tool_timeouts = { slow_analysis = 300, quick_lookup = 10 }
```

Unter Windows installiert npm Starter wie `npx`, `npm`, `pnpm` und `yarn` als `.cmd`-Batch-Shims (es gibt kein `npx.exe`). Crok löst ein bloßes `command` wie `npx` vor dem Start zu seinem echten Starterpfad in `PATH` auf (unter Beachtung von `PATHEXT`), sodass diese ohne manuelles Einpacken in `cmd /c` funktionieren. Ein `command`, das als absoluter Pfad oder mit einem Pfadtrenner angegeben ist, wird unverändert verwendet.

---

## Verfügbare MCP-Server

Eine unvollständige Liste von MCP-Servern, die Sie mit den oben gezeigten Formen `url` oder `command` konfigurieren können. Prüfen Sie den aktuellen Endpunkt oder Paketnamen vor der Verwendung beim jeweiligen Anbieter:

| Server | Transport | Endpunkt / Paket |
|--------|-----------|--------------------|
| Linear | HTTP (OAuth) | `https://mcp.linear.app/mcp` |
| Sentry | HTTP (OAuth) | `https://mcp.sentry.dev/mcp` |
| Mixpanel | HTTP (OAuth) | `https://mcp.mixpanel.com/mcp` |
| Filesystem | stdio | `@modelcontextprotocol/server-filesystem` |
| Git | stdio | `@modelcontextprotocol/server-git` |
| GitHub | stdio | `@modelcontextprotocol/server-github` |
| GitLab | stdio | `@modelcontextprotocol/server-gitlab` |
| PostgreSQL | stdio | `@modelcontextprotocol/server-postgres` |
| SQLite | stdio | `@modelcontextprotocol/server-sqlite` |
| Puppeteer | stdio | `@modelcontextprotocol/server-puppeteer` |

Die vollständige Liste der Community-Server finden Sie in der [MCP-Server-Registry](https://github.com/modelcontextprotocol/servers), Protokolldetails in der [MCP-Spezifikation](https://modelcontextprotocol.io).

---

## Subagents und MCP

Erscheint derselbe Servername sowohl in `config.toml` / `.mcp.json` als auch im Frontmatter `mcpServers` des aktiven Agents, **gewinnt agent.md** (einschließlich HTTP-Headern). Das Overlay wird bei Hot-Reload der Konfiguration, Plugin-Reload und Agent-Wechsel erneut angewendet, damit ein erneutes Materialisieren von der Festplatte die Header aus der TOML nicht wiederherstellen kann. Ein Agent-Wechsel ersetzt das Overlay nur durch den neuen Platz: Server, die der neue Agent auslässt, entfallen, und ein Agent ohne `mcpServers` leert das vorherige Overlay.

Subagents erben standardmäßig die verbundenen MCP-Server der übergeordneten Sitzung, auch plugin-bereitgestellte Agents. Mit dem Agent-Frontmatter `mcpInheritance` schränken Sie diese Menge ein (`all`, `none`, `named` oder `except`). Einzelheiten stehen unter [Subagents — MCP-Vererbung](16-subagents.md#mcp-inheritance).

Listet ein Kind `search_tool` / `use_tool`, liefert aber einen leeren Katalog, prüfen Sie Folgendes:

1. Die übergeordnete Sitzung hat den Server tatsächlich verbunden (siehe Extensions / `crok inspect`)
2. `mcpInheritance` des Agents ist nicht `none` und kein Filter, der den Server ausschließt
3. Plugin-Agents können im Frontmatter keine eigenen `mcpServers` deklarieren — sie sehen nur vom Parent verbundene Server

---

## Fehlerbehebung

### Server startet nicht

```bash
# Test the server command manually
npx -y @modelcontextprotocol/server-filesystem /path

# Increase startup timeout
# In config.toml:
[mcp_servers.filesystem]
startup_timeout_sec = 30
```

Bei stdio-Servern fängt Crok die Standardfehlerausgabe des Prozesses in `~/.crok/logs/mcp/<server>.stderr.log` ab, die bei jedem Start gekürzt wird. Prüfen Sie diese Datei, wenn ein Server startet, aber den Handshake nicht besteht:

```bash
tail -f ~/.crok/logs/mcp/filesystem.stderr.log
```

### Durch Organisationsrichtlinie blockiert

Setzt die native TOML-Richtlinie oder Claude `managed-settings.json` `deniedMcpServers`, ein nicht leeres `allowedMcpServers` oder `allowManagedMcpServersOnly`, verwirft Crok nicht passende Server beim Zusammenführen und protokolliert `MCP server blocked by managed settings policy`. Native Crok-Ebenen binden jeden Server; die Claude-Datei bindet nur fremd definierte Server. `crok inspect` zeigt die Listen, den Geltungsbereich der Sperre und jeden verbleibenden Server. Einzelheiten und Beispiele: [Einschränken, welche MCP-Server laufen dürfen](09-plugins.md#restrict-which-mcp-servers-can-run).

### Ein aufgelistetes Tool erscheint nie

Der Server startet und `tools/list` liefert das Tool, aber `/mcps` und `search_tool` lassen es aus.

1. Suchen Sie `Skipping MCP tool` in `CROK_LOG_FILE` / `--debug`. Der Grund nennt die Regel, die verletzt wurde (ungültiger Servername, ungültiger Tool-Name, mehrdeutiges `__` oder Katalogschlüssel länger als 256 Zeichen).
2. Prüfen Sie, dass der Konfigurationsschlüssel des Servers mit einem Buchstaben oder Unterstrich beginnt. Ein Schlüssel, der mit einer Ziffer beginnt, gelangt nie in den Katalog. Ein Schlüssel, der auf `_` endet, wird als mehrdeutiger Name mit `___` übersprungen.
3. Prüfen Sie, dass der Tool-Name nur `[A-Za-z0-9_-]` verwendet. Punkte und Doppelpunkte im rohen MCP-Namen werden übersprungen.
4. Kürzen Sie einen Schlüssel `server__tool` nicht auf 64 Zeichen. Katalogschlüssel dürfen bis zu 256 lang sein. Die Obergrenze von 64 Zeichen gilt nur für `search_tool` / `use_tool` als Funktionsnamen. Siehe [Tool-Benennung](#tool-naming).

Das ist etwas anderes als ein Tool, das beim **ersten** Prompt fehlt, weil der Handshake noch läuft. Senden Sie einen zweiten Prompt, sobald der Server oben ist, oder führen Sie `crok mcp doctor` aus.

### Serverstatus ansehen

Mit `crok inspect` sehen Sie alle geladenen MCP-Server und ihre Quellen:

```bash
crok inspect          # Human-readable
crok inspect --json   # Machine-readable
```

### Debug-Protokollierung

```bash
RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok
tail -f /tmp/crok.log
```

Suchen Sie nach Logeinträgen mit `mcp`, um Serverstart, Tool-Erkennung und Ausführung von Tool-Aufrufen nachzuverfolgen.
