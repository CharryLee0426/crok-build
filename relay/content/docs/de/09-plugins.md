# Plugins

Ein Plugin bündelt Skills, Slash-Befehle, Agents, Hooks und MCP-Server zu einer installierbaren Einheit. Sie beziehen Plugins aus einem Marketplace, installieren die gewünschten, und Crok lädt, was sie hinzufügen. Wie Sie eigene erstellen und teilen, lesen Sie unter [Eigenen Marketplace erstellen](#create-your-own-marketplace).

---

## So funktionieren Marketplaces

Ein Marketplace ist ein Katalog von Plugins, die jemand veröffentlicht und geteilt hat. Seine Nutzung besteht aus zwei Schritten, wie bei einem App-Store: Das Hinzufügen des Marketplace lässt Sie seine Plugins durchstöbern, und dann wählen Sie, welche Sie installieren.

1. **Fügen Sie den Marketplace hinzu**, damit Crok zeigen kann, was er bietet. Noch wird nichts installiert.
2. **Installieren Sie die gewünschten Plugins**, eines nach dem anderen.

Plugins bleiben aus, bis Sie sie installieren und aktivieren, und die Hooks und MCP-Server eines Plugins bleiben inaktiv, bis Sie ihm [vertrauen](#trust-and-security).

---

## Marketplace hinzufügen

Eine Marketplace-Quelle ist ein GitHub-Repository, eine Git-URL auf einem beliebigen Host oder ein lokaler Ordner. Fügen Sie eine über die Kommandozeile hinzu:

```bash
crok plugin marketplace add my-org/team-plugins                  # GitHub shorthand (owner/repo)
crok plugin marketplace add https://gitlab.com/acme/plugins.git  # any git host, include https:// and .git
crok plugin marketplace add ./my-marketplace                     # a local folder
```

Quellen listen, aktualisieren und entfernen Sie mit `crok plugin marketplace list`, `crok plugin marketplace update [<name>]` und `crok plugin marketplace remove <url>`.

Sie können Quellen auch in der Konfiguration deklarieren, damit sie immer vorhanden sind.

### In config.toml

Jede Quelle braucht einen `name` und entweder eine `git`-URL (mit optionalem `branch`) oder einen lokalen `path`:

```toml
[[marketplace.sources]]
name = "My Team Plugins"
git = "https://github.com/my-org/plugins.git"

[[marketplace.sources]]
name = "Local Dev"
path = "~/dev/my-plugins"
```

### In settings.json

Fügen Sie Quellen unter `extraKnownMarketplaces` hinzu, nach Namen geschlüsselt. Die `source` jedes Eintrags ist `git` (mit `url`), `github` (mit `repo`) oder `local` (mit `path`):

```json
{
  "extraKnownMarketplaces": {
    "my-marketplace": {
      "source": { "source": "git", "url": "git@github.com:my-org/plugins.git" }
    }
  }
}
```

Legen Sie diese Datei unter `~/.crok/settings.json` oder `~/.claude/settings.json` ab.

---

## Plugin installieren und verwenden

Ist ein Marketplace hinzugefügt, installieren Sie ein Plugin über seinen Namen. Sie können auch direkt aus einem Repository oder einem lokalen Pfad installieren:

```bash
crok plugin install deploy-tools --trust
```

Die Quelle, die Sie installieren, akzeptiert mehrere Formen:

- `owner/repo` (GitHub-Kurzform), `owner/repo@v1.0` (eine Ref), `owner/repo@<commit-sha>` (ein exakter Commit, nach dem Abruf verifiziert) oder `owner/repo#subdir`
- eine vollständige Git-URL (`https://github.com/user/repo.git`) oder SSH (`git@github.com:user/repo.git`)
- ein lokaler Pfad (`./local-dir` oder `/absolute/path`)

Führen Sie `crok plugin install <source>` ohne `--trust` aus, zeigt Crok die Quelle, warnt, dass die Installation die Hooks, MCP-Server und Skills des Plugins aktiviert, und hält dann an. Fügen Sie `--trust` hinzu, um fortzufahren. Installieren Sie nur Plugins aus Quellen, denen Sie vertrauen (siehe [Vertrauen und Sicherheit](#trust-and-security)).

Die Skills eines Plugins erscheinen im Slash-Menü. Ist ein Skill-Name mehrdeutig, zeigt Crok die qualifizierte Form mit dem Plugin-Namen als Präfix, zum Beispiel `/deploy-tools:release`. Um ein neu installiertes Plugin zu übernehmen, drücken Sie `r` im Tab Plugins oder starten Sie eine neue Sitzung.

---

## Plugins verwalten

### Über die Kommandozeile

```bash
crok plugin list [--json] [--available]   # installed plugins (--available requires --json)
crok plugin uninstall <name> [--confirm] [--keep-data]   # aliases: rm, remove
crok plugin update [<name>]               # omit the name to update every plugin
crok plugin enable <name>
crok plugin disable <name>
crok plugin details <name>                # show the plugin's component inventory
```

### In der Terminal-Oberfläche

Öffnen Sie das Plugin-Modal mit `Ctrl+L` (außerhalb der VS-Code-Familie) oder `/plugins` (jedes Terminal, und in der VS-Code-Familie erforderlich). Es hat sechs Tabs: **Hooks**, **Plugins**, **Marketplace**, **Skills**, **Workflows** und **MCP Servers**; wechseln Sie mit `Tab` / `Shift+Tab`. Die Befehle `/hooks`, `/marketplace`, `/skills`, `/workflows` und `/mcps` öffnen das Modal im passenden Tab.

Drücken Sie im Tab **Plugins** `Enter`, um ein Plugin aufzuklappen und seinen Namen, seine Version, seinen Geltungsbereich (`cli`, `project`, `user`, `custom path` oder den Namen der Marketplace-Quelle), Skills, Agents, Hooks, MCP-Server (als `blocked` angezeigt, wenn dem Plugin nicht vertraut wird), die Beschreibung und den Pfad zu sehen. Dann:

| Taste | Aktion |
|-----|--------|
| `r` | Alle Plugins neu laden |
| `a` | Ein Plugin aus `owner/repo`, einer URL oder einem lokalen Pfad hinzufügen |
| `Space` | Das ausgewählte Plugin aktivieren oder deaktivieren |
| `x` | Das ausgewählte Plugin deinstallieren |
| `f` | Nach Status filtern (alle, aktiviert oder deaktiviert) |
| `/` | Nach Namen suchen |

Im Tab **Marketplace** durchsuchen und installieren Sie aus Ihren Quellen:

| Taste | Aktion |
|-----|--------|
| `i` | Das ausgewählte Plugin installieren |
| `d` | Das ausgewählte Plugin deinstallieren |
| `a` | Eine Marketplace-Quelle hinzufügen |
| `x` | Die ausgewählte Quelle und ihre Plugins entfernen |
| `r` | Quellen aktualisieren |
| `u` | Das ausgewählte Plugin aktualisieren |

Zusammenfassungen der Komponenten im Tab Marketplace erscheinen nur für Marketplaces, die einen Katalog [`plugin-index.json`](#add-a-catalog-optional) veröffentlichen. Destruktive Aktionen fragen nach einer Bestätigung: Drücken Sie das kleine `y` zum Bestätigen, jede andere Taste (auch `Esc`) zum Abbrechen.

Im Tab **Workflows** (direkt mit `/workflows` öffnen oder mit `Tab` von den obigen Befehlen aus) durchsuchen Sie die gespeicherten Workflows, die Crok gefunden hat: eingebaute, projektbezogene aus `.grok/workflows/` und benutzerbezogene aus `~/.crok/workflows/`. Jede Zeile zeigt Name, Quelle und Beschreibung des Workflows; drücken Sie `Enter`, um seinen Pfad und die Hinweise zur Verwendung aufzuklappen, `r`, um die Liste neu zu laden, und `/`, um zu suchen. Die Zeilen dienen nur zum Durchstöbern — führen Sie einen Workflow mit `/workflow <name>` oder seinem eigenen Slash-Befehl aus.

### Plugins in der Konfiguration ein- oder ausschalten

Legen Sie dies in `~/.crok/config.toml` fest:

```toml
[plugins]
paths = ["~/my-plugins/custom-tools"]        # extra plugin directories
disabled = ["user/a1b2c3d4/noisy-plugin"]    # names or IDs to skip
enabled = ["project/9f8e7d6c/team-tools"]    # names or IDs to force on
```

Plugins sind standardmäßig aus; führen Sie eines in `enabled` auf, um es einzuschalten, oder in `disabled`, um es zu finden, aber nicht zu laden. Jeder Eintrag ist ein einfacher Plugin-Name (aus `crok plugin list`) oder eine vollständige ID (`<scope>/<hash>/<name>`).

Um die Plugin- und Hook-Oberfläche ganz auszublenden, setzen Sie `disable_plugins = true` in `~/.crok/pager.toml`.

---

## Vertrauen und Sicherheit

Plugins laufen mit Ihren Rechten, behandeln Sie sie also wie jede Software, die Sie installieren: Fügen Sie nur Marketplaces hinzu und installieren Sie nur Plugins aus Quellen, denen Sie vertrauen.

Aktivierte Plugins brauchen Vertrauen, um Skills, Befehle, Hooks, MCP-Server und LSP-Server zu laden. Agents nicht vertrauenswürdiger Plugins bleiben nur mit ihrem Frontmatter aufgelistet. Crok vertraut Plugins in `~/.crok/plugins/` automatisch; Projekt-Plugins in `.grok/plugins/` erfordern Vertrauen. Mit `--trust` installieren Sie und erteilen es:

```bash
crok plugin install <source> --trust
```

Die `.mcp.json`-Server vertrauenswürdiger Plugins werden wie andere MCP-Konfiguration an die Sitzung angehängt, und untergeordnete Agents erben sie. Plugin-Agents (`plugin-name:agent-name`) verwenden standardmäßig die MCP-Server der übergeordneten Sitzung, genau wie Benutzer-Agents unter `~/.crok/agents/`; schränken Sie das mit dem Frontmatter `mcpInheritance` ein (siehe [Subagents](16-subagents.md#mcp-inheritance)). Aus Sicherheitsgründen darf das Frontmatter von Plugin-Agents weder `mcpServers` oder Hooks deklarieren noch `permissionMode: bypassPermissions` setzen.

---

## Eigenen Marketplace erstellen

Ein Marketplace ist ein Git-Repository (oder ein lokaler Ordner), das eine Reihe von Plugins auflistet. Ihn hinzuzufügen funktioniert wie das Hinzufügen eines App-Stores: Er lässt Leute Ihre Plugins durchstöbern, und sie wählen, welche sie installieren. Einen eigenen zu veröffentlichen ist der Weg, wie ein Team oder eine Organisation ihre Skills, Befehle, Agents, Hooks und MCP-Server an einem Ort teilt.

Sie brauchen drei Dinge: ein Git-Repository, einen Ordner pro Plugin und eine einzelne Indexdatei, die sie auflistet.

### Das Repository einrichten

1. **Erstellen Sie ein Git-Repository.** Ein privates Repository ist in Ordnung; der Zugriff nutzt die eigenen Git-Zugangsdaten jeder Person.
2. **Fügen Sie jedes Plugin als Ordner hinzu.** Ein Plugin-Ordner enthält beliebige von `skills/`, `commands/`, `agents/`, `hooks/hooks.json`, `.mcp.json` und ein optionales Manifest `plugin.json` (siehe [Was ein Plugin enthält](#what-a-plugin-contains)).
3. **Listen Sie die Plugins in `.grok-plugin/marketplace.json` auf.** Das ist der Index, den Crok liest.
4. **Pushen Sie das Repository.**

Ein typisches Layout:

```
my-org-plugins/
  .grok-plugin/
    marketplace.json      # the index Crok reads (required)
    plugin-index.json     # optional catalog for richer browsing
  plugins/
    gdrive/
      plugin.json         # optional manifest
      skills/gdrive/SKILL.md
      .mcp.json           # MCP servers this plugin adds
```

Crok liest den Index aus `.grok-plugin/marketplace.json`. Es akzeptiert auch `.grok-plugin/plugin.json` und die Entsprechungen in `.claude-plugin/`.

### Den Index schreiben

`marketplace.json` benennt den Marketplace und listet jedes Plugin auf:

```json
{
  "name": "My Org Plugins",
  "description": "Internal skills and tools",
  "owner": { "name": "Platform Team", "email": "platform@example.com" },
  "plugins": [
    {
      "name": "gdrive",
      "description": "Search and edit Google Drive, Docs, Sheets, and Slides",
      "category": "productivity",
      "source": { "type": "local", "path": "./plugins/gdrive" }
    }
  ]
}
```

Die `source` jedes Plugins verweist auf seine Dateien, auf zwei Arten:

- **In diesem Repository**: `{ "type": "local", "path": "./plugins/gdrive" }`. Der einfache String `"./plugins/gdrive"` funktioniert ebenfalls.
- **In einem separaten Repository**: `{ "source": "url", "url": "https://github.com/my-org/gdrive.git", "sha": "<full commit sha>" }`. Legen Sie ein `sha` fest, damit Installationen reproduzierbar sind (erforderlich, wenn Sie [festgelegte Versionen verlangen](#require-pinned-versions)).

Optionale Felder pro Plugin: `version`, `author`, `homepage`, `tags` und `keywords`.

### Einen Katalog hinzufügen (optional)

Ein Katalog `plugin-index.json` lässt den Marketplace-Browser die Skills, Befehle, Hooks und Agents jedes Plugins zeigen, bevor es jemand installiert. Er dient nur der Anzeige, Installationen funktionieren auch ohne ihn, und Teams erzeugen ihn meist in der CI:

```json
{
  "version": 1,
  "plugins": {
    "gdrive": {
      "components": {
        "skills": [{ "name": "gdrive", "description": "Google Drive access" }]
      }
    }
  }
}
```

### Prüfen und teilen

Validieren Sie ein Plugin vor der Veröffentlichung mit `crok plugin validate [<path>]` und taggen Sie ein Release aus der Manifest-Version mit `crok plugin tag [<path>] [--push]`. Verweisen Sie dann Leute auf das Repository. Sie fügen es einmal hinzu und installieren die gewünschten Plugins:

```bash
crok plugin marketplace add my-org/my-org-plugins   # GitHub shorthand, a git URL, or a local path
crok plugin install gdrive --trust
```

Um es automatisch für alle statt Person für Person zu installieren, siehe [In einer Organisation verteilen](#distribute-across-an-organization).

---

## In einer Organisation verteilen

Admins steuern Plugins, Marketplaces und MCP-Server über die TOML-Ebenen von crok plus eine optionale Claude-Richtliniendatei:

- **`managed_config.toml` / `requirements.toml`** (und macOS-MDM) sind **native** Richtlinien. Legen Sie hier Allowlists, Denylists und Pins ab, wenn crok sie auf jedem Server und Marketplace durchsetzen soll, auch auf solchen, die in der eigenen Konfiguration des Benutzers oder durch Plugins definiert sind. `requirements.toml` / MDM ist die manipulationssichere Stufe; vom Benutzer beschreibbare Kopien in `~/.crok` sind nur selbst auferlegt.
- **Claude `managed-settings.json`** ist **beratend**. Seine MCP- und Marketplace-Beschränkungen binden nur **fremde** Subjekte — Projektdateien (`.grok/config.toml`, `.mcp.json`), importierte Claude-Konfigurationen, CLI-Überschreibungen und vom Client eingeschleuste Server. Sie binden nie grok-native Subjekte (Benutzer-/System-`config.toml`, von Plugins bereitgestellte Definitionen, Admin-Pins). Das **Hinzufügen** eines Marketplace oder die Installation einer neuen Quelle gilt immer als fremd, sodass eine beratende strikte Liste nicht aufgeführte Quellen bei `marketplace add` / `plugin install` trotzdem ablehnt.

Ebenen werden nach **Strengste-gewinnt** kombiniert: Jedes Verbot gewinnt, jede eingeschränkte Quelle muss erlauben, und boolesche Pins verschärfen nur (`false` bleibt bestehen; ein späteres `true` kann den Pin nicht lösen). In TOML werden sowohl CamelCase-Schlüssel von Claude als auch snake_case-Schlüssel von crok akzeptiert.

`crok inspect` (und `crok inspect --json`) zeigt die geladenen MCP-/Marketplace-Listen, ob `allowManagedMcpServersOnly` `off` / `advisory` / `enforced` ist, zusätzliche Marketplace-Pins und nur verschärfende Pins unter **Enforced by policy**.

### Einen Marketplace für alle ausrollen

Fügen Sie die Quelle hinzu und schalten Sie die gewünschten Plugins in `managed_config.toml` ein:

```toml
[[marketplace.sources]]
name = "My Org Plugins"
git = "https://github.com/my-org/my-org-plugins.git"

# Plugins stay off until enabled. List plugin names (from `crok plugin list`)
# or full IDs (`<scope>/<hash>/<name>`).
[plugins]
enabled = ["gdrive"]
```

Für eine unbeaufsichtigte Installation ohne Schritt pro Person legen Sie die Dateien des Plugins zusätzlich dort ab, wo Crok sie automatisch findet und ihnen vertraut: `~/.crok/plugins/` oder ein Verzeichnis, das Ihr Geräteverwaltungs-Tool verwaltet und auf das Sie mit `[plugins].paths` verweisen. Aktivieren Sie sie dann mit `[plugins].enabled`.

Ein verwalteter Workspace kann Skills auch direkt an Benutzer synchronisieren, ohne Plugin. Synchronisierte Skills erscheinen mit dem Geltungsbereich `server` und werden vom Workspace verwaltet; ein eigener Skill des Benutzers mit demselben Namen überdeckt den synchronisierten. Siehe [Skills](08-skills.md).

### Einschränken, welche Marketplaces hinzugefügt werden können

Listen Sie die einzigen Git-Quellen auf, die Leute hinzufügen dürfen. Jede andere Git-URL wird abgelehnt. Berücksichtigte Einträge sind `{ "source": "git", "url": "…" }` und `{ "source": "github", "repo": "owner/repo" }` (kanonisiert zu `https://github.com/owner/repo.git`). Ein optionales `ref` / `branch` wird bei zusätzlichen Pins gespeichert; es ist nicht Teil der Identität in der Allowlist. `local`-Einträge in der strikten Liste werden mit einer Warnung verworfen; sie erlauben nie etwas.

Dass der Schlüssel **vorhanden** ist, schränkt ein: Eine leere Liste (`strict_known_marketplaces = []`), eine Liste, deren Einträge alle nicht unterstützt sind, oder ein Schlüssel mit falschem Typ ist eine vollständige Sperre, die jedes Hinzufügen und jede Installation ablehnt, bis sie behoben ist. Lassen Sie den Schlüssel weg, um Marketplaces uneingeschränkt zu lassen.

Das Hinzufügen eines **lokalen Pfads**, solange eine bindende strikte Liste vorhanden ist, wird abgelehnt (Pfade passen nie auf eine Allowlist mit Git-URLs; im Zweifel geschlossen), es sei denn, ein **Admin**-Pin `extraKnownMarketplaces` nennt genau diesen Pfad. Ein Pin aus einer vom Benutzer beschreibbaren Ebene `~/.crok` kann diese Ausnahme nicht schaffen. Bestehende Git-Quellen, die die Liste nicht erfüllen, werden beim Laden verworfen (`Marketplace source blocked by allowlist`).

```toml
# /etc/grok/requirements.toml  (native: binds every marketplace)
[[strict_known_marketplaces]]
source = "git"
url = "git@github.enterprise.example:ACME/my-org-plugins.git"

[[strict_known_marketplaces]]
source = "github"
repo = "ACME/more-plugins"
```

Dieselben Listen funktionieren in Claude `managed-settings.json` (beratend für bereits konfigurierte crok-native Quellen). Beim URL-Vergleich wird die Groß-/Kleinschreibung **nur bei Schema und Host** ignoriert, und genau ein abschließendes `.git` wird entfernt (`repo.git.git` ist ein anderes Repository). Mit `crok inspect` sehen Sie die geladene Allowlist.

Zusätzliche Quellen stellen Sie per Richtlinie mit `extraKnownMarketplaces` / `extra_known_marketplaces` bereit. Die erste pinnende Ebene gewinnt einen Namen; eine konfigurierte Quelle, die diesen Namen bereits mit einer anderen URL trägt, wird nicht überschrieben (wird protokolliert). `autoUpdate = false` bei einem zusätzlichen Pin schaltet das **globale** automatische Plugin-Update beim Sitzungsstart aus (es gibt kein Pro-Marketplace-Äquivalent in crok).

```toml
[extra_known_marketplaces.acme]
source = { source = "git", url = "https://github.com/ACME/my-org-plugins.git", ref = "main" }
```

### Einschränken, welche MCP-Server laufen dürfen

Crok setzt MCP-Allow-/Deny-Listen aus jeder nativen TOML-Richtlinienebene und aus Claude `managed-settings.json` durch (beratend; siehe oben). `crok inspect` gibt die zusammengeführten Listen aus.

Jeder Allow- oder Deny-Eintrag ist einer von:

| Feld | Trifft zu auf |
| --- | --- |
| `serverUrl` / `server_url` | HTTP-/SSE-Server-URL. Host und Pfad folgen auf beiden Listen den Claude-Regeln für `serverUrl`: `*`-Wildcards treffen Host und Pfad getrennt (`https://*.example.com/*` kann keinen ähnlich aussehenden Pfad auf einem anderen Host treffen); ein Muster ohne Pfad (`https://mcp.example.com` oder mit einem bloßen abschließenden `/`) trifft jeden Pfad auf diesem Host; ein Muster mit Pfad trifft nur diesen Pfad, verwenden Sie also `/mcp/*`, um eine Freigabe einzugrenzen. **Allow-Einträge** sind bei Schema und Port strenger als bei Claude. Das Schema ist wörtlich oder ein bloßes `*` (`*` trifft die unterstützten Remote-Schemata, http und https, und nichts sonst); ein schemaloses `*.example.com/*` oder ein partielles Schema-Glob wie Claudes `http*://` trifft nie und protokolliert beim Start eine Warnung. Ports bleiben wörtlich (ein ausdrückliches `:443` bei https und kein Port sind dasselbe Ziel); ein Glob-Port wie Claudes `http://localhost:*/*` trifft nie und protokolliert beim Start eine Warnung — führen Sie jeden Port einzeln auf. **Deny-Einträge** treffen nach Host und Pfad über jedes Schema und jeden Port: `mcp.untrusted.example/*` und `http://mcp.untrusted.example:*/*` blockieren beide diesen Host bei jedem Schema und Port, ohne Warnung. |
| `command` | Name der stdio-Programmdatei, exakte Übereinstimmung mit dem konfigurierten Befehl (nicht mit dem Rest von argv). |
| `serverCommand` / `server_command` | stdio-argv, exakte Übereinstimmung mit `[command, args…]`. Ein partielles Array (kein String oder leer) würde den falschen Befehl treffen: In einer Allow-Liste erlaubt es nichts; in einer Deny-Liste sperrt es die Quelle (siehe unten). |
| `serverName` / `server_name` | Konfigurationsname bei jedem Transport. Der Vergleich ignoriert die Groß-/Kleinschreibung, nachdem Leerzeichen zu `_` wurden; ein Präfix `grok_com_` des Laufzeitnamens wird entfernt. |

**Deny gewinnt.** Ein Server, der auf `deniedMcpServers` trifft, wird blockiert, auch wenn er ebenfalls auf `allowedMcpServers` trifft. Ist `allowedMcpServers` vorhanden, wird jeder nicht aufgeführte Server blockiert; eine vorhandene, aber leere Liste (`allowed_mcp_servers = []`) blockiert jeden Server, den die Datei bindet, liefern Sie sie also nicht als Gerüst aus. Eine Datei nur mit Deny blockiert die aufgeführten Server und lässt den Rest in Ruhe (eine leere Deny-Liste ist harmlos). Über Ebenen hinweg muss ein Server **jede** eingeschränkte Quelle passieren.

**Fehlkonfiguration sperrt, statt offen zu bleiben.** Ein Richtlinienschlüssel mit falschem Typ (eine Tabelle oder ein String, wo eine Liste hingehört), ein Schlüssel, der in beiden Schreibweisen mit unterschiedlichen Werten steht, eine Allow-Liste, deren Einträge alle nicht unterstützt sind, oder ein Deny-Eintrag, der nicht durchgesetzt werden kann (unbekannte Felder, ein partielles `serverCommand`, eine `serverUrl`, die nie passen kann), sperrt die MCP-Richtlinie dieser Datei: Jeder Server, den sie bindet, wird mit dem Grund `locked down by policy (<file>)` blockiert, bis die Datei behoben ist. Die Start-Logs nennen die Datei und den fehlerhaften Schlüssel. Ein unbrauchbarer **Allow**-Eintrag erlaubt nur nichts.

`allowManagedMcpServersOnly = true` (oder `allow_managed_mcp_servers_only`) ist eine Sperre: Eine positive Übereinstimmung mit einem Allow-Eintrag ist erforderlich, auch wenn die Allow-Liste leer ist. Natives TOML erscheint in inspect als `enforced`; nur Claude erscheint als `advisory` (grok-native Server sind ausgenommen).

`enableAllProjectMcpServers = false` verwirft projektbezogenes MCP, sofern der Server nicht ebenfalls auf einen Allow-Eintrag trifft.

```toml
# /etc/grok/requirements.toml
allow_managed_mcp_servers_only = true
enable_all_project_mcp_servers = false

[[allowed_mcp_servers]]
server_url = "https://*.example.com/*"

[[allowed_mcp_servers]]
command = "npx"

[[allowed_mcp_servers]]
server_command = ["npx", "@corp/mcp"]

[[allowed_mcp_servers]]
server_name = "linear"

[[denied_mcp_servers]]
command = "node"

[[denied_mcp_servers]]
server_url = "https://mcp.untrusted.example/*"
```

Die Listen gelten, nachdem Crok Benutzer-, Projekt-, Plugin- und importierte MCP-Konfiguration zusammengeführt hat. Ein blockierter Server wird aus der Sitzung entfernt (protokolliert als `MCP server blocked by managed settings policy`), mit einem Grund aus: trifft auf `deniedMcpServers`, nicht in `allowedMcpServers`, durch Richtlinie gesperrt oder der Pin für Projekt-MCP, plus dem Pfad der Richtliniendatei (inspect/JSON/Logs behalten den vollständigen Pfad; Ablehnungen für Benutzer zeigen den Dateinamen).

Das Deployment kann MCP-Server auch direkt an Benutzer senden. Native Allowlists begrenzen weiterhin, was jede Konfiguration, verwaltet oder persönlich, ausführen darf.

### Das automatische Plugin-Update beim Sitzungsstart ausschalten

`plugin_auto_update = false` / `pluginAutoUpdate = false` verschärft nur. Dieser globale Pin ist ein eigener Schlüssel von Crok ohne Entsprechung bei Claude. Ist er gepinnt, durchsucht der Sitzungsstart keine Marketplaces und startet keine Updates pro Plugin (kein Toast). Das manuelle `crok plugin update` funktioniert weiterhin. Claudes `extraKnownMarketplaces.<name>.autoUpdate: false` pro Marketplace pinnt denselben globalen Schalter.

### Festgelegte Versionen verlangen

Lehnen Sie jede Remote-Plugin-Installation oder -Aktualisierung ab, die nicht auf ein vollständiges Commit-SHA festgelegt ist:

```toml
[marketplace]
require_sha = true
```

Sie können auch `CROK_MARKETPLACE_REQUIRE_SHA=1` setzen. Beide verschärfen die Richtlinie nur; keines schaltet sie wieder aus. Veröffentlichen Sie `sha`-Werte in der `plugin-index.json` Ihres Marketplace, damit Installationen daraus die Regel erfüllen. Plugins, die direkt in einem Marketplace-Repository mitgeliefert werden, werden aus dem Checkout dieses Repositorys kopiert; legen Sie sie also genauso fest, mit `sha`-Werten in `plugin-index.json`.

### Die Plugin-Oberfläche ausschalten

Um die Plugin- und Hook-Oberfläche auszublenden, setzen Sie dies in `pager.toml`:

```toml
disable_plugins = true
```

### Was das nicht abdeckt

Marketplaces verteilen Crok-Inhalte: Skills, Befehle, Agents, Hooks und MCP-Server-Konfigurationen. Sie installieren kein Programm auf einem Rechner. Ein Skill oder MCP-Server, der ein Hilfs-Binary ausführt (zum Beispiel ein eigenes Anmelde-Tool), braucht dieses Binary weiterhin separat geliefert, mit Ihrem Deployment gebündelt oder über Ihr Geräteverwaltungs-Tool verteilt.

---

## Fehlerbehebung

**Ein installiertes Plugin erscheint nicht.** Plugins sind aus, bis sie aktiviert werden. Prüfen Sie `crok plugin list`, fügen Sie dann den Namen oder die ID des Plugins zu `[plugins].enabled` hinzu oder drücken Sie im Tab Plugins `Space` darauf. Laden Sie mit `r` im Tab Plugins neu oder starten Sie eine neue Sitzung.

**Skills, Hooks oder MCP-Server eines Plugins werden nicht geladen.** Sie bleiben inaktiv, bis dem Plugin vertraut wird. Installieren Sie mit `--trust` neu oder legen Sie das Plugin unter `~/.crok/plugins/` ab (automatisch vertraut). Siehe [Vertrauen und Sicherheit](#trust-and-security).

**Ein Skill oder MCP-Server aus einem Marketplace fehlt.** Aktualisieren Sie die Quelle mit `crok plugin marketplace update`, vergewissern Sie sich, dass das Plugin installiert und aktiviert ist, und prüfen Sie, falls Ihre Organisation Quellen einschränkt, ob der Marketplace noch erlaubt ist (siehe [In einer Organisation verteilen](#distribute-across-an-organization)). Manche MCP-Server erfordern eine Anmeldung und erscheinen erst, wenn Sie sich authentifizieren.

**Ein MCP-Server ist konfiguriert, startet aber nie.** Möglicherweise hat ihn die Org-Richtlinie blockiert. `crok inspect` listet `allowedMcpServers` / `deniedMcpServers`, `mcpManagedServersOnly`, gesperrte Richtliniendateien und die Quelle jedes Servers auf. Ein Deny-Treffer, eine Allowlist / Sperre, die den Server nicht freigibt, eine gesperrte Richtliniendatei oder `enableAllProjectMcpServers = false` bei einem projektbezogenen Server verwirft ihn vor dem Start. Siehe [Einschränken, welche MCP-Server laufen dürfen](#restrict-which-mcp-servers-can-run).

**Das Hinzufügen eines Marketplace wird abgelehnt.** Eine Liste `strictKnownMarketplaces` ist in Kraft. Nur die aufgeführten Git-/GitHub-URLs können hinzugefügt werden; das Hinzufügen lokaler Pfade wird abgelehnt, es sei denn, ein Admin-Pin `extraKnownMarketplaces` nennt genau diesen Pfad. Zeigt `crok inspect` die Liste als gesperrt, ist der Schlüssel vorhanden, aber leer, fehlerhaft oder nennt nur nicht unterstützte Quellen, und nichts kann hinzugefügt werden, bis das behoben ist.

**Eine Installation wird als nicht festgelegt abgelehnt.** Ihr Deployment verlangt festgelegte Commits. Installieren Sie einen exakten Commit (`owner/repo@<sha>`) oder verwenden Sie einen Marketplace, dessen `plugin-index.json` `sha`-Werte veröffentlicht. Siehe [Festgelegte Versionen verlangen](#require-pinned-versions).

**Genau sehen, was geladen wurde.** Führen Sie `crok inspect` aus (mit `--json` für maschinenlesbare Ausgabe), um jedes gefundene Plugin und die Skills, Agents, Hooks und MCP-Server aufzulisten, die es bereitstellt, jeweils mit seiner Quelle `plugin: <name>` gekennzeichnet.

---

## Referenz

### Was ein Plugin enthält

Ein Plugin ist ein Verzeichnis mit beliebiger Kombination aus:

- **Skills**: ein Verzeichnis `skills/` mit SKILL.md-Dateien
- **Slash-Befehle**: ein Verzeichnis `commands/`
- **Agents**: ein Verzeichnis `agents/`
- **Hooks**: eine Datei `hooks/hooks.json`
- **MCP-Server**: eine Datei `.mcp.json`
- **LSP-Server**: eine Datei `.lsp.json`

Ein optionales Manifest `plugin.json` kann Pfade überschreiben oder Metadaten hinzufügen; ohne ein solches findet Crok Komponenten in diesen Standardverzeichnissen. Ein Plugin `team-tools` könnte zum Beispiel einen Deploy-Skill, einen Code-Review-Agent, Pre-Commit-Hooks und einen Linear-MCP-Server bündeln, in einem Schritt zusammen installiert.

Ein Skill oder Befehl kann ein **Hilfsskript** neben seiner SKILL.md mitliefern (zum Beispiel eine Python-Datei, die er aufruft). Legen Sie das Skript im Plugin ab und lassen Sie den Skill es über einen relativen Pfad ausführen; es wird mit dem Plugin auf den Rechner kopiert. Die Laufzeit des Skripts und alle importierten Pakete müssen bereits vorhanden sein, Plugins liefern Dateien, keine Laufzeiten oder nativen Binaries (siehe [Was das nicht abdeckt](#what-this-does-not-cover)).

### Wo Crok nach Plugins sucht

Crok findet Plugins an diesen Orten, in Prioritätsreihenfolge. Die Entsprechungen unter `.claude/plugins/` funktionieren ebenfalls, und wenn zwei Plugins denselben Namen haben, gewinnt das mit der höheren Priorität:

| Ort | Geltungsbereich | Vertrauen |
|----------|-------|-------|
| `_meta.pluginDirs` (`session/new` / `session/load`) | Sitzung, nur diese Sitzung | Automatisch vertraut |
| `--plugin-dir` (das Flag von `crok agent … stdio`) | Prozess, nur dieser Agent-Prozess | Automatisch vertraut |
| `.grok/plugins/` | Projekt, über die Versionskontrolle geteilt | Erfordert Vertrauen |
| `~/.crok/plugins/` | Benutzer, jedes Projekt | Automatisch vertraut |
| `[plugins].paths` (Konfiguration) | Eigene Verzeichnisse, die Sie hinzufügen | Hängt vom Ort ab |

Das Feld `_meta.pluginDirs` in den Anfragen `session/new` und `session/load` lädt Plugins für eine einzelne Sitzung; weil der Aufrufer das Verzeichnis liefert, wird diesen Plugins automatisch vertraut, und sie bleiben nach der Sitzung nicht bestehen. `--plugin-dir` ist das prozessweite Gegenstück für einen dedizierten Prozess `crok agent … stdio`, wiederholbar (`crok agent --no-leader --plugin-dir A --plugin-dir B stdio`), und wird im Leader-Modus ignoriert, in dem der gemeinsame Leader seine eigenen Plugins findet.

### Umgebungsvariablen in Plugin-Hooks

Plugin-Hooks erhalten zwei Variablen zusätzlich zur Standardumgebung von Hooks:

| Variable | Beschreibung |
|----------|-------------|
| `GROK_PLUGIN_ROOT` | Absoluter Pfad zum installierten Verzeichnis des Plugins. |
| `GROK_PLUGIN_DATA` | Absoluter Pfad zum beschreibbaren Datenverzeichnis des Plugins, für Zustand, Caches und Logs. |

Crok setzt diese und überschreibt jeden gleichnamigen Wert in der `env`-Map des Hooks (die Aliase `CLAUDE_PLUGIN_ROOT` und `CLAUDE_PLUGIN_DATA` werden ebenfalls gesetzt). Alle an Hooks übergebenen Variablen finden Sie im [Hooks-Leitfaden](10-hooks.md).

### Tastenkürzel

Diese Tasten funktionieren in jedem Tab des Plugin-Modals:

| Taste | Aktion |
|-----|--------|
| `Tab` / `Shift+Tab` | Nächster / vorheriger Tab |
| `j` / `k` oder Pfeiltasten | Die Auswahl bewegen |
| `Enter` | Das ausgewählte Element auf- oder zuklappen |
| `/` | Den aktuellen Tab nach Namen durchsuchen |
| `Esc` | Die Suche löschen oder das Modal schließen |
