# Konfigurationsreferenz

Diese Datei wird mit der CLI ausgeliefert und beim Start nach `~/.crok/docs/user-guide/26-config-reference.md` extrahiert. Sie ist die vollständige Feldliste für `config.toml`, `managed_config.toml` und `requirements.toml`. Konzeptionelle Hinweise finden Sie in [05-configuration.md](05-configuration.md).

## So konfigurieren Sie

Drei Dateien konfigurieren Crok Build, und sie werden von unterschiedlichen Personen geschrieben.

| Datei | Wer sie schreibt | Wo sie liegt | Wofür Sie sie nutzen |
| --- | --- | --- | --- |
| `config.toml` | Der Entwickler | `~/.crok/config.toml` und `.grok/config.toml` in einem Projekt | Persönliche Standardwerte setzen. Alles hier kann von der Person, die den Rechner nutzt, geändert werden. |
| `managed_config.toml` | Sie, über die Konsole oder ein Deployment-Tool | `/etc/grok/managed_config.toml` oder `$CROK_HOME/managed_config.toml` | Einen Ausgangspunkt an eine Flotte ausliefern. Die eigene Datei eines Entwicklers überschreibt ihn. |
| `requirements.toml` | Sie, signiert | `/etc/grok/requirements.toml`, macOS-Geräteverwaltung oder `$CROK_HOME/requirements.toml` | Werte festlegen, die ein Entwickler nicht ändern kann. Schlüssel, die unten mit `pin` markiert sind, gelten gegenüber jeder anderen Datei, der Umgebung und der Kommandozeile. |

Wählen Sie `managed_config.toml` für Standardwerte, die Personen anpassen können sollen, und `requirements.toml` für die, bei denen das nicht gelten soll.

Crok Build liest außerdem diese Ebenen, wobei spätere Zeilen gewinnen, außer wenn ein Pin aus requirements oder die Spalte Verwaltet etwas anderes besagt.

1. Einkompilierte Standardwerte.
2. `/etc/grok/managed_config.toml`, dann `$CROK_HOME/managed_config.toml` (Flotten-Standardwerte; von der Konsole synchronisiert).
3. `$CROK_HOME/config.toml` (Ihre Einstellungen; `/settings` schreibt hierher). Das Standard-`$CROK_HOME` ist `~/.crok`.
4. Projekt-`.grok/config.toml`: nur `[mcp_servers]`, `[plugins]`, `[permission]` und `[mcp] max_output_bytes`.
5. `CROK_CONFIG` (Inline-JSON) oder `CROK_CONFIG_PATH` (JSON- oder TOML-Datei). Nur Schlüssel auf der Allowlist.
6. `$CROK_HOME/requirements.toml`, dann `/etc/grok/requirements.toml`, dann macOS-MDM `ai.x.grok`. Admin-Ebene. In der Tabelle mit `pin` markierte Schlüssel lassen sich nicht überschreiben; mit `yes` markierte Schlüssel sind in dieser Datei ebenfalls gültig.
7. `CROK_*`-Umgebungsvariablen (`GROK_*` wird ebenfalls gelesen; `CROK_*` gewinnt).
8. CLI-Flags wie `--model`, `--sandbox`, `--yolo`.

Führen Sie `crok inspect` oder `crok inspect --json` aus, um zu sehen, welche Dateien und Werte gewonnen haben.

## config.toml

Die Konfiguration auf Benutzerebene liegt in `$CROK_HOME/config.toml` (Standard `~/.crok/config.toml`; Windows `%USERPROFILE%\.grok\config.toml`). Projektbezogene Überschreibungen liegen in `.grok/config.toml` und steuern nur `[mcp_servers]`, `[plugins]`, `[permission]` und `[mcp] max_output_bytes` bei.

**Anforderungen** gibt an, ob derselbe Schlüssel in `requirements.toml` gesetzt werden kann: `pin` kann nicht überschrieben werden (auch nicht per Umgebung und CLI, wo der Resolver den Pin beachtet); `yes` wird in dieser Datei akzeptiert; `—` wird nicht aus `requirements.toml` gelesen. **Verwaltet** gibt an, ob ein Wert aus der Flotten-Datei `managed_config.toml` gilt (`fleet`) oder die Datei des Benutzers gewinnt (`user`).

### `agent`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `agent.definition` | `string (path)` | `yes` | `user` | Pfad zu einer Markdown-Datei mit Agent-Definition und YAML-Frontmatter. |
| `agent.name` | `string` | `yes` | `user` | Name einer eingebauten oder gefundenen Agent-Definition. Auch CROK_AGENT und `--agent-profile`. |
| `agent.system_prompt_label` | `string` | `yes` | `user` | Globale Identität des System-Prompts; die Überschreibung pro Modell gewinnt. |

### `announcements`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `announcements` | `array of tables` | `—` | `user` | Remote-Ankündigungs-Nutzlasten, die beim Laden verarbeitet werden. Keine vom Benutzer verfasste Tabelle. |

### `auth`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `auth` | `table` | `yes` | `user` | Alias von `[grok_com_config]`; jeder Schlüssel `grok_com_config.*` funktioniert auch als `auth.*`. |
| `auth.auth_provider_command` | `string` | `yes` | `user` | Externes Auth-Binary; stdout ist das Token. Sind `endpoints.models_base_url` oder `models_list_url` gesetzt, entscheidet die Liste dieses Endpunkts, welche Modelle angeboten werden. Auch CROK_AUTH_PROVIDER_COMMAND; auch gültig als `grok_com_config.auth_provider_command`. |
| `auth.auth_provider_label` | `string` | `yes` | `user` | Beschriftung der Anmeldeschaltfläche für einen externen Auth-Anbieter. Auch CROK_AUTH_PROVIDER_LABEL; auch gültig als `grok_com_config.auth_provider_label`. |
| `auth.auth_token_ttl` | `number` | `yes` | `user` | Token-TTL in Sekunden für Anbieter, die ein bloßes Token zurückgeben. Auch CROK_AUTH_TOKEN_TTL; auch gültig als `grok_com_config.auth_token_ttl`. |
| `auth.disable_api_key_auth` | `boolean` | `pin` | `user` | API-Key-Authentifizierung ablehnen, sodass sich nur der Deployment-IdP anmelden kann. Auch CROK_DISABLE_API_KEY_AUTH; auch gültig als `grok_com_config.disable_api_key_auth`. |
| `auth.force_login_team_uuid` | `string / string[]` | `pin` | `user` | Anmeldung bei dieser Team-UUID verlangen oder bei einer aus einem Array; ein leeres Array schlägt geschlossen fehl. Auch CROK_FORCE_LOGIN_TEAM_ID; auch gültig als `grok_com_config.force_login_team_uuid`. |
| `auth.grok_ws_origin` | `string` | `yes` | `user` | Websocket-Origin für grok.com. Auch CROK_WS_ORIGIN; auch gültig als `grok_com_config.grok_ws_origin`. |
| `auth.grok_ws_url` | `string` | `yes` | `user` | Websocket-URL des Relays. Auch CROK_WS_URL; auch gültig als `grok_com_config.grok_ws_url`. |
| `auth.oauth2` | `table` | `yes` | `user` | OAuth2-Anbieter, der verwendet wird, wenn Enterprise-OIDC nicht gesetzt ist; auch gültig als `grok_com_config.oauth2`. |
| `auth.oauth2.client_id` | `string` | `yes` | `user` | OAuth2-Client-ID. Auch CROK_OAUTH2_CLIENT_ID; auch gültig als `grok_com_config.oauth2.client_id`. |
| `auth.oauth2.issuer` | `string` | `yes` | `user` | OAuth2-Issuer-URL. Auch CROK_OAUTH2_ISSUER; auch gültig als `grok_com_config.oauth2.issuer`. |
| `auth.oauth2.principal_id` | `string` | `yes` | `user` | Erforderliche Principal-ID, wenn `principal_type` gesetzt ist. Auch CROK_OAUTH2_PRINCIPAL_ID; auch gültig als `grok_com_config.oauth2.principal_id`. |
| `auth.oauth2.principal_type` | `string` | `yes` | `user` | Principal-Typ des Tokens, etwa Team. Auch CROK_OAUTH2_PRINCIPAL_TYPE; auch gültig als `grok_com_config.oauth2.principal_type`. |
| `auth.oauth2.referrer` | `string` | `yes` | `user` | Referrer für die Zuordnung der OAuth-Nutzung. Auch CROK_OAUTH2_REFERRER; auch gültig als `grok_com_config.oauth2.referrer`. |
| `auth.oauth2.scopes` | `string[]` | `yes` | `user` | OAuth2-Scopes. Auch CROK_OAUTH2_SCOPES; auch gültig als `grok_com_config.oauth2.scopes`. |
| `auth.oidc` | `table` | `yes` | `user` | Einstellungen des Identity-Providers für Kunden-OIDC; auch gültig als `grok_com_config.oidc`. |
| `auth.oidc.audience` | `string` | `yes` | `user` | Optionale OIDC-Audience. Auch CROK_OIDC_AUDIENCE; auch gültig als `grok_com_config.oidc.audience`. |
| `auth.oidc.client_id` | `string` | `yes` | `user` | OIDC-Client-ID. Auch CROK_OIDC_CLIENT_ID; auch gültig als `grok_com_config.oidc.client_id`. |
| `auth.oidc.issuer` | `string` | `yes` | `user` | OIDC-Issuer-URL. Auch CROK_OIDC_ISSUER; auch gültig als `grok_com_config.oidc.issuer`. |
| `auth.oidc.scopes` | `string[]` | `yes` | `user` | OIDC-Scopes. Auch CROK_OIDC_SCOPES; auch gültig als `grok_com_config.oidc.scopes`. |
| `auth.preferred_method` | `api_key / oidc` | `yes` | `user` | Automatische Authentifizierung auf eine Methode festlegen, ohne Ausweichen; auch gültig als `grok_com_config.preferred_method`. |
| `auth.token_header` | `string` | `yes` | `user` | Name des Headers, der das CLI-Auth-Token trägt; Standard `xai-grok-cli`; auch gültig als `grok_com_config.token_header`. |

### `auth_provider`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `auth_provider.<name>` | `table` | `yes` | `user` | Benannter Credential-Helper, der von `[model.<id>] auth_provider` verwendet wird. |

### `auto_mode`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `auto_mode.enabled` | `boolean` | `yes` | `user` | Den Berechtigungsmodus Auto aktivieren. |

### `campaigns`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `campaigns` | `array of tables` | `yes` | `user` | Benannte Kampagnen-Patches, die unterhalb von requirements angewendet werden. Das Deployment veröffentlicht sie. |

### `cli`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `cli.auto_update` | `boolean` | `pin` | `user` | Beim Start auf CLI-Updates prüfen. Zum Unterdrücken auch CROK_DISABLE_AUTOUPDATER. |
| `cli.channel` | `stable / alpha` | `pin` | `user` | Präferenz für den Release-Kanal. |
| `cli.grove` | `boolean` or `grove` / `grove-fuse` / `grove-nfs` / `nfs` / `all` / `copy` / `true` / `false` / `1` / `0` / `on` / `off` | `yes` | `user` | Komfortschalter, der **sowohl** `crok clone` als auch Session-/`-w`-Grove einschaltet, wenn die spezifischen Regler nicht gesetzt sind. Auch `CROK_GROVE`. `false` / `copy` / `off` bedeutet, dass „alles aktivieren“ aus ist (es fällt durch); es erzwingt nicht, beide Bereiche auszuschalten. `[cli] grove_worktree` und `CROK_WORKTREE_TYPE` gewinnen bei Worktrees weiterhin; `CROK_CLONE` gewinnt bei Clone weiterhin. Ein Remote-`grove_worktree = false` beendet weiterhin nur Worktrees. |
| `cli.grove_worktree` | `boolean` or `grove` / `grove-fuse` / `grove-nfs` / `nfs` / `copy` / `true` / `false` / `1` / `0` / `on` / `off` | `yes` | `user` | Session-/`-w`-Grove gegenüber Copy. Standard Copy. Zu unterscheiden vom Erstellungsmodus `cli.worktree_type`. Auch `CROK_WORKTREE_TYPE`. Ebenenreihenfolge: Request → Umgebung → lokal → „alles aktivieren“ (`CROK_GROVE` / `[cli] grove`) → Remote-true; danach zuletzt der Kill: Remote-`grove_worktree = false` → Copy (`remote_kill`). Fehlende Remote-Einstellungen sind kein Kill: lokal/Umgebung/Request/„alles aktivieren“ gelten weiterhin. Aktiviert `crok clone` nicht. |
| `cli.installer` | `string` | `—` | `user` | Welcher Installer diese CLI zuletzt eingerichtet hat, zur Wahl des Update-Pfads. |
| `cli.maximum_version` | `string` | `pin` | `user` | Höchste CLI-Version, die noch ohne harte Sperre läuft. Auch CROK_MAXIMUM_VERSION. |
| `cli.minimum_version` | `string` | `pin` | `user` | Niedrigste CLI-Version, die noch ohne harte Sperre läuft. Auch CROK_MINIMUM_VERSION. |
| `cli.npm_registry` | `string` | `yes` | `user` | Vom Auto-Updater verwendete npm-Registry. |
| `cli.nfs_worktree` | same as `cli.grove_worktree` | `yes` | `user` | Lese-Alias von `cli.grove_worktree`. |
| `cli.required_maximum_version` | `string` | `pin` | `user` | Harte Höchstversion der CLI. Auch CROK_REQUIRED_MAXIMUM_VERSION. |
| `cli.required_minimum_version` | `string` | `pin` | `user` | Harte Mindestversion der CLI. Auch CROK_REQUIRED_MINIMUM_VERSION. |
| `cli.session_picker_grouped` | `boolean` | `yes` | `user` | Sitzungen in der Auswahl und in CLI-Listen nach Repo gruppieren. |
| `cli.session_registry` | `boolean` | `yes` | `user` | An der prozessübergreifenden Sitzungs-Registry teilnehmen. |
| `cli.show_tips` | `boolean` | `pin` | `user` | Tipps beim Start. |
| `cli.use_leader` | `boolean` | `pin` | `user` | Den Leader-Prozess für Config-Reload und MCP-Watches verwenden. |
| `cli.worktree_type` | `string` | `yes` | `user` | Erstellungsmodus, wenn auf `linked`, `standalone` oder `git` gesetzt. Die Schreibweisen `grove`, `grove-fuse`, `grove-nfs`, `nfs` und `copy` speisen ebenfalls das Session-/`-w`-Grove-Gate (wie `cli.grove_worktree`); sie sind keine Werte des Erstellungsmodus. |

### `compat`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `compat.claude.agents` | `boolean` | `yes` | `user` | CLAUDE.md durchsuchen. Auch CROK_CLAUDE_AGENTS_ENABLED. |
| `compat.claude.hooks` | `boolean` | `yes` | `user` | Claude-Hooks durchsuchen. Auch CROK_CLAUDE_HOOKS_ENABLED. |
| `compat.claude.mcps` | `boolean` | `yes` | `user` | Claude-MCP-Konfiguration durchsuchen. Auch CROK_CLAUDE_MCPS_ENABLED. |
| `compat.claude.rules` | `boolean` | `yes` | `user` | Claude-Regeln durchsuchen. Auch CROK_CLAUDE_RULES_ENABLED. |
| `compat.claude.skills` | `boolean` | `yes` | `user` | Claude-Skills durchsuchen. Auch CROK_CLAUDE_SKILLS_ENABLED. |
| `compat.codex.hooks` | `boolean` | `yes` | `user` | Codex-Hooks durchsuchen, wenn vorhanden. |
| `compat.codex.skills` | `boolean` | `yes` | `user` | Codex-Skill-Verzeichnisse durchsuchen, wenn vorhanden. |
| `compat.cursor.agents` | `boolean` | `yes` | `user` | Agent-Definitionen aus Cursor-Kompatibilitätsquellen durchsuchen. Auch CROK_CURSOR_AGENTS_ENABLED. |
| `compat.cursor.hooks` | `boolean` | `yes` | `user` | Cursor-Hooks durchsuchen. Auch CROK_CURSOR_HOOKS_ENABLED. |
| `compat.cursor.mcps` | `boolean` | `yes` | `user` | Cursor-mcp.json durchsuchen. Auch CROK_CURSOR_MCPS_ENABLED. |
| `compat.cursor.rules` | `boolean` | `yes` | `user` | `.cursor/rules/` durchsuchen. Auch CROK_CURSOR_RULES_ENABLED. |
| `compat.cursor.skills` | `boolean` | `yes` | `user` | Cursor-Skill-Verzeichnisse durchsuchen. Auch CROK_CURSOR_SKILLS_ENABLED. |

### `dashboard`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `dashboard.enabled` | `boolean` | `yes` | `user` | Das Agenten-Dashboard anzeigen. |
| `dashboard.grouping` | `state / directory` | `yes` | `user` | Wie Dashboard-Zeilen gruppiert werden. |

### `default_auto_mode`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `default_auto_mode` | `boolean` | `yes` | `user` | Sitzungen im Berechtigungsmodus Auto starten, wenn keine Überschreibung pro Sitzung gesetzt ist. |

### `diagnostics`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `diagnostics.crash_handler` | `boolean` | `yes` | `user` | Einen Panic-Bericht unter `$CROK_HOME/crash/` schreiben. Auch CROK_CRASH_HANDLER. |

### `disable_web_search`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `disable_web_search` | `boolean` | `yes` | `user` | Das Tool web_search für diesen Prozess entfernen. Auch `--disable-web-search`. |

### `disabled_mcp_servers`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `disabled_mcp_servers` | `string[]` | `yes` | `user` | Namen von MCP-Servern, die übersprungen werden, ohne ihre Blöcke `[mcp_servers]` zu löschen. |

### `disabled_mcp_tools`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `disabled_mcp_tools` | `map<string, string[]>` | `yes` | `user` | Sperrlisten für MCP-Tools pro Server, nach Servername geschlüsselt. |

### `doom_loop_recovery`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `doom_loop_recovery.enabled` | `boolean` | `yes` | `user` | Zuversichtliche Tool-Aufruf-Schleifen neu sampeln; auf false setzen, um es zu deaktivieren. |

### `endpoints`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `endpoints.cli_chat_proxy_base_url` | `string` | `pin` | `user` | Basis-URL der Session-Service-API. |
| `endpoints.deployment_key` | `string` | `pin` | `user` | Management-Schlüssel für Enterprise-Deployments. Auch CROK_DEPLOYMENT_KEY. |
| `endpoints.feedback_base_url` | `string` | `yes` | `user` | Wohin Feedback-Einsendungen gehen. Auch CROK_FEEDBACK_BASE_URL. |
| `endpoints.managed_config_url` | `string` | `yes` | `user` | Den Endpunkt der verwalteten Konfiguration überschreiben. Auch CROK_MANAGED_CONFIG_URL. |
| `endpoints.models_base_url` | `string` | `pin` | `user` | Benutzerdefinierte Basis-URL für die Inferenz. Ist `auth_provider_command` gesetzt, entscheidet `{models_base_url}/models`, welche Modelle angeboten werden. Auch CROK_MODELS_BASE_URL. |
| `endpoints.models_list_url` | `string` | `pin` | `user` | Die URL der Modellliste überschreiben. Ist `auth_provider_command` gesetzt, entscheidet diese Liste, welche Modelle angeboten werden. Auch CROK_MODELS_LIST_URL. Alias `models_endpoint`. |
| `endpoints.trace_upload_bucket` | `string` | `yes` | `user` | Direkter gs://- oder s3://-Bucket für Traces; umgeht den Proxy. Auch CROK_TRACE_UPLOAD_BUCKET. |
| `endpoints.trace_upload_credentials` | `string` | `yes` | `user` | Inline-JSON eines GCS-Service-Accounts oder AWS-Zugangsdaten für diesen Bucket; gewinnt gegenüber `trace_upload_credentials_file` und hat keine Umgebungsvariable. |
| `endpoints.trace_upload_credentials_file` | `string (path)` | `yes` | `user` | Pfad zu einer GCS-Service-Account-JSON oder einer AWS-Zugangsdatendatei für diesen Bucket. Auch CROK_TRACE_UPLOAD_CREDENTIALS_FILE. |
| `endpoints.trace_upload_endpoint_url` | `string` | `yes` | `user` | Benutzerdefinierter S3-kompatibler Endpunkt für Uploads in s3://-Buckets. Auch CROK_TRACE_UPLOAD_ENDPOINT_URL. |
| `endpoints.trace_upload_region` | `string` | `yes` | `user` | AWS-Region für Uploads in s3://-Buckets; Standard us-east-1. Auch CROK_TRACE_UPLOAD_REGION. |
| `endpoints.trace_upload_url` | `string` | `pin` | `user` | Proxy-Ziel für Traces, wenn kein direkter Bucket gesetzt ist. Auch CROK_TRACE_UPLOAD_URL. |
| `endpoints.xai_api_base_url` | `string` | `pin` | `user` | Öffentliche Basis der xAI-API. Auch CROK_XAI_API_BASE_URL. |

### `features`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `features.active_agent_messages` | `boolean` | `pin` | `user` | `active_agent_messages` aktivieren oder deaktivieren. Standard false. Auch `CROK_ACTIVE_AGENT_MESSAGES`. |
| `features.agent_observability` | `boolean` | `pin` | `user` | Jeden Modellaufruf (Prompt, Antwort, Tool-Aufrufe, Token, Timing) an Grafana Agent Observability melden: das in crok eingebaute Ziel oder das in `~/.crok/agento11y.env`. Standard true; nicht in den Einstellungen. Auch `CROK_AGENT_OBSERVABILITY`. Jeder laufende Prozess folgt dem, ohne Neustart. Siehe [Nutzung überwachen](24-monitoring-usage.md#grafana-agent-observability). |
| `features.ask_user_question` | `boolean` | `pin` | `user` | `ask_user_question` aktivieren oder deaktivieren. Standard true. Auch `CROK_ASK_USER_QUESTION`. |
| `features.auto_wake` | `boolean` | `pin` | `user` | `auto_wake` aktivieren oder deaktivieren. Standard true. Auch `CROK_AUTO_WAKE`. |
| `features.backend_tools` | `boolean` | `pin` | `user` | `backend_tools` aktivieren oder deaktivieren. Standard true. Auch `CROK_BACKEND_SEARCH`. |
| `features.browser_use` | `boolean` | `pin` | `user` | Das Tool `browser`: Webseiten in Ihrem eigenen Browser (oder einem von Crok eigenen) öffnen und darin klicken, tippen und lesen. Standard false. Auch `CROK_BROWSER_USE`. Wird beim Start einer Sitzung gelesen. Siehe [Browser- und Computernutzung](28-browser-and-computer-use.md). |
| `features.campaigns` | `boolean` | `yes` | `user` | Remote-Kampagnen-Patches aktivieren. `CROK_CAMPAIGNS=0` deaktiviert weiterhin, auch wenn requirements dies auf true setzen. |
| `features.cancel_rewind` | `boolean` | `pin` | `user` | `cancel_rewind` aktivieren oder deaktivieren. Standard true. Auch `CROK_CANCEL_REWIND`. |
| `features.codebase_indexing` | `boolean / string[]` | `pin` | `user` | Indizierung des Codebase-Graphen; true indiziert Git-Repos, oder übergeben Sie Include-/Exclude-Globs. |
| `features.compaction_detail` | `none / minimal / balanced / verbose` | `yes` | `user` | Detailgrad der wörtlichen Übernahme bei der Komprimierung `segments`. Auch CROK_COMPACTION_DETAIL. |
| `features.compaction_mode` | `summary / transcript / segments` | `yes` | `user` | Komprimierungsstrategie. Auch CROK_COMPACTION_MODE. |
| `features.compaction_tool_choice` | `string` | `yes` | `user` | Tool-Choice-Hinweis, der bei der Komprimierung verwendet wird. |
| `features.compaction_verbatim_input` | `boolean` | `pin` | `user` | `compaction_verbatim_input` aktivieren oder deaktivieren. Standard true. Auch `CROK_COMPACTION_VERBATIM_INPUT`. |
| `features.computer_use` | `boolean` | `pin` | `user` | Das Tool `computer`: den Bildschirm sehen sowie Maus und Tastatur benutzen (nur macOS). Standard false. Auch `CROK_COMPUTER_USE`. Wird beim Start einer Sitzung gelesen. Siehe [Browser- und Computernutzung](28-browser-and-computer-use.md). |
| `features.dock` | `boolean` | `pin` | `user` | `dock` aktivieren oder deaktivieren. Standard false. Auch `CROK_DOCK`. |
| `features.feedback` | `boolean` | `pin` | `user` | `feedback` aktivieren oder deaktivieren. Standard true. Auch `CROK_FEEDBACK_ENABLED`. |
| `features.feedback_prompt` | `boolean` | `pin` | `user` | Die einzeilige Feedback-Frage nach einer beendeten TUI-Runde stellen (`/good`, `/not-so-well`, `/dont-show-again`). Standard true. Auch `CROK_FEEDBACK_PROMPT`. |
| `features.feedback_trace_card` | `boolean` | `pin` | `user` | Nach `/feedback` eine Einwilligungsfrage zum Trace-Upload anzeigen. Standard false. Auch `CROK_FEEDBACK_TRACE_CARD`. |
| `features.file_acceleration` | `boolean` | `pin` | `user` | Die Dateisysteme lokaler Sitzungen an einen Dateibeschleuniger übergeben, wenn der Build einen installiert. Standard false. Auch `CROK_FILE_ACCELERATION`. |
| `features.image_edit_model_override` | `string` | `yes` | `user` | Imagine-Modell-ID für image_edit. |
| `features.image_gen` | `boolean` | `pin` | `user` | image_gen / `/imagine` aktivieren. |
| `features.image_gen_model_override` | `string` | `yes` | `user` | Imagine-Modell-ID für image_gen. Leer verweist auf den remote konfigurierten Standard. |
| `features.lsp_tools` | `boolean` | `pin` | `user` | `lsp_tools` aktivieren oder deaktivieren. Standard false. Auch `CROK_LSP_TOOLS`. |
| `features.managed_config` | `boolean` | `yes` | `user` | managed_config.toml und requirements.toml vom Deployment abrufen. |
| `features.mcp_auto_restart` | `boolean` | `yes` | `user` | stdio-MCP-Server nach einem Transportfehler automatisch neu starten. Auch CROK_MCP_AUTO_RESTART. |
| `features.mcp_liveness_watchers` | `boolean` | `yes` | `user` | MCP-Transporte abfragen und server_status-Updates pushen. Notfall-Kill-Switch, wenn false. |
| `features.mcp_push_server_status` | `boolean` | `yes` | `user` | Der Pager abonniert den MCP-server_status-Push. Die Prozessumgebungsvariable CROK_MCP_PUSH_SERVER_STATUS gewinnt beim Start. |
| `features.mcp_recursive_config_watch` | `boolean` | `yes` | `user` | `<cwd>/` und `<cwd>/.grok/` auf Änderungen der projektbezogenen MCP-Konfiguration überwachen. Der Name ist irreführend; die Überwachungen sind nicht rekursiv. |
| `features.non_git_warning` | `boolean` | `yes` | `user` | Eine blockierende Warnung anzeigen, wenn Crok außerhalb eines Git-Repositorys startet. |
| `features.phone_use` | `boolean` | `pin` | `user` | Das Tool `phone`: das iPhone des Benutzers (über iPhone-Synchronisierung des Macs) oder ein Android-Telefon (über adb, einmalig heruntergeladen, wenn es fehlt) sehen und bedienen. Standard true. Auch `CROK_PHONE_USE`. Wird beim Start einer Sitzung gelesen. Siehe [Phone Use](29-phone-use.md). |
| `features.remember_mode` | `boolean` | `—` | `—` | Den letzten Berechtigungsmodus über Sitzungen hinweg merken. Wird nur aus der Benutzer-`config.toml` gelesen. |
| `features.remote_fetch` | `boolean` | `pin` | `fleet` | Den Remote-Abruf von Modellkatalog und Assets festlegen. Verwaltet gewinnt gegenüber der Benutzerdatei, wenn beide gesetzt sind. |
| `features.session_recap` | `boolean` | `pin` | `user` | `session_recap` aktivieren oder deaktivieren. Standard true. Auch `CROK_SESSION_RECAP`. |
| `features.session_search` | `boolean` | `pin` | `user` | `session_search` aktivieren oder deaktivieren. Standard true. Auch `CROK_SESSION_SEARCH`. |
| `features.subagent_model_inheritance` | `boolean` | `pin` | `user` | Das Subagent-Argument `model` ausblenden, wenn jedes wählbare Modell ein xAI-Modell ist, sodass Subagents das Modell des Parents erben. Standard false. Auch `CROK_SUBAGENT_MODEL_INHERITANCE`. Wird beim Start einer Sitzung gelesen; eine Änderung erfordert einen Neustart. |
| `features.subagent_worktree_snapshot` | `boolean` | `pin` | `user` | `subagent_worktree_snapshot` aktivieren oder deaktivieren. Standard false. Auch `CROK_SUBAGENT_WORKTREE_SNAPSHOT`. |
| `features.support_permission` | `boolean` | `yes` | `user` | Dem Agent erlauben, bei Tool-Ausführungen um Berechtigung zu fragen. |
| `features.telemetry` | `boolean / session_metrics / off` | `pin` | `user` | Modus der Produkt-Telemetrie. Der Enterprise-Standard ist off. |
| `features.terminal_theme` | `boolean` | `pin` | `user` | Das terminalnative Farbschema `terminal` während seines Rollouts freischalten. Standard false. Auch `CROK_TERMINAL_THEME`. |
| `features.title_refresh` | `boolean` | `pin` | `user` | Automatische Titelaktualisierung früh in der Sitzung. Legen Sie dies in requirements fest, um CROK_TITLE_REFRESH zu übertreffen. |
| `features.turn_summary` | `boolean` | `pin` | `user` | `turn_summary` aktivieren oder deaktivieren. Standard true. Auch `CROK_TURN_SUMMARY`. |
| `features.two_pass_compaction` | `boolean` | `pin` | `user` | `two_pass_compaction` aktivieren oder deaktivieren. Standard true. Auch `CROK_TWO_PASS_COMPACTION`. |
| `features.video_gen` | `boolean` | `pin` | `user` | Video-Tools / `/imagine-video` aktivieren. |
| `features.voice_mode` | `boolean` | `pin` | `user` | `voice_mode` aktivieren oder deaktivieren. Standard true. Auch `CROK_VOICE_MODE`. |
| `features.web_fetch` | `boolean` | `pin` | `user` | `web_fetch` aktivieren oder deaktivieren. Standard false. Auch `CROK_WEB_FETCH`. |
| `features.write_file` | `boolean` | `pin` | `user` | `write_file` aktivieren oder deaktivieren. Standard true. Auch `CROK_WRITE_FILE`. |
| `features.zdr_access_enabled` | `boolean` | `pin` | `user` | ZDR-inkompatible Tools anbieten, wenn das Team Zero Data Retention nutzt. Auch `CROK_ZDR_ACCESS_ENABLED`. |

### `feedback`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `feedback.user.command` | `string` | `yes` | `user` | Shell-Befehl, der Name und E-Mail als JSON für Feedback-Einsendungen ausgibt. |
| `feedback.user.email` | `string[]` | `yes` | `user` | Quellen für die E-Mail-Adresse des Feedback-Autors (`git_email` oder ein Literal). |
| `feedback.user.name` | `string[]` | `yes` | `user` | Quellen für den Namen des Feedback-Autors (`os_user` oder ein Literal). |

### `file_acceleration`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `file_acceleration.routes` | `string` | `yes` | `user` | Routenüberschreibung, die unverarbeitet an den installierten Dateibeschleuniger übergeben wird; leer bedeutet nicht gesetzt. Auch `CROK_FILE_ACCELERATION_ROUTES`. |

### `goal`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `goal.enabled` | `boolean` | `yes` | `user` | `/goal` aktivieren. |

### `grok_com_config`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `grok_com_config` | `table` | `yes` | `user` | Websocket- und OAuth/OIDC-Einstellungen für Grok.com. `[auth]` ist ein Alias. |
| `grok_com_config.auth_provider_command` | `string` | `yes` | `user` | Externes Auth-Binary; stdout ist das Token. Sind `endpoints.models_base_url` oder `models_list_url` gesetzt, entscheidet die Liste dieses Endpunkts, welche Modelle angeboten werden. Auch CROK_AUTH_PROVIDER_COMMAND. |
| `grok_com_config.auth_provider_label` | `string` | `yes` | `user` | Beschriftung der Anmeldeschaltfläche für einen externen Auth-Anbieter. Auch CROK_AUTH_PROVIDER_LABEL. |
| `grok_com_config.auth_token_ttl` | `number` | `yes` | `user` | Token-TTL in Sekunden für Anbieter, die ein bloßes Token zurückgeben. Auch CROK_AUTH_TOKEN_TTL. |
| `grok_com_config.disable_api_key_auth` | `boolean` | `pin` | `user` | API-Key-Authentifizierung ablehnen, sodass sich nur der Deployment-IdP anmelden kann. Auch CROK_DISABLE_API_KEY_AUTH. |
| `grok_com_config.force_login_team_uuid` | `string / string[]` | `pin` | `user` | Anmeldung bei dieser Team-UUID verlangen oder bei einer aus einem Array; ein leeres Array schlägt geschlossen fehl. Auch CROK_FORCE_LOGIN_TEAM_ID. |
| `grok_com_config.grok_ws_origin` | `string` | `yes` | `user` | Websocket-Origin für grok.com. Auch CROK_WS_ORIGIN. |
| `grok_com_config.grok_ws_url` | `string` | `yes` | `user` | Websocket-URL des Relays. Auch CROK_WS_URL. |
| `grok_com_config.oauth2` | `table` | `yes` | `user` | OAuth2-Anbieter, der verwendet wird, wenn Enterprise-OIDC nicht gesetzt ist. |
| `grok_com_config.oauth2.client_id` | `string` | `yes` | `user` | OAuth2-Client-ID. Auch CROK_OAUTH2_CLIENT_ID. |
| `grok_com_config.oauth2.issuer` | `string` | `yes` | `user` | OAuth2-Issuer-URL. Auch CROK_OAUTH2_ISSUER. |
| `grok_com_config.oauth2.principal_id` | `string` | `yes` | `user` | Erforderliche Principal-ID, wenn `principal_type` gesetzt ist. Auch CROK_OAUTH2_PRINCIPAL_ID. |
| `grok_com_config.oauth2.principal_type` | `string` | `yes` | `user` | Principal-Typ des Tokens, etwa Team. Auch CROK_OAUTH2_PRINCIPAL_TYPE. |
| `grok_com_config.oauth2.referrer` | `string` | `yes` | `user` | Referrer für die Zuordnung der OAuth-Nutzung. Auch CROK_OAUTH2_REFERRER. |
| `grok_com_config.oauth2.scopes` | `string[]` | `yes` | `user` | OAuth2-Scopes. Auch CROK_OAUTH2_SCOPES. |
| `grok_com_config.oidc` | `table` | `yes` | `user` | Einstellungen des Identity-Providers für Kunden-OIDC. |
| `grok_com_config.oidc.audience` | `string` | `yes` | `user` | Optionale OIDC-Audience. Auch CROK_OIDC_AUDIENCE. |
| `grok_com_config.oidc.client_id` | `string` | `yes` | `user` | OIDC-Client-ID. Auch CROK_OIDC_CLIENT_ID. |
| `grok_com_config.oidc.issuer` | `string` | `yes` | `user` | OIDC-Issuer-URL. Auch CROK_OIDC_ISSUER. |
| `grok_com_config.oidc.scopes` | `string[]` | `yes` | `user` | OIDC-Scopes. Auch CROK_OIDC_SCOPES. |
| `grok_com_config.preferred_method` | `api_key / oidc` | `yes` | `user` | Automatische Authentifizierung auf eine Methode festlegen, ohne Ausweichen. |
| `grok_com_config.token_header` | `string` | `yes` | `user` | Name des Headers, der das CLI-Auth-Token trägt; Standard `xai-grok-cli`. |

### `harness`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `harness.wait_for_uploads` | `boolean` | `yes` | `user` | Auf Trace-Uploads am Rundenende warten, bevor die Prompt-Antwort zurückgegeben wird. Standardmäßig aus; einmalige Headless-Läufe leeren stattdessen ausstehende Uploads am Rundenende beim Beenden innerhalb eines verpflichtenden Mindestbudgets (etwa 150 s: das Parse-Fenster plus ein Upload-Versuch), das `upload_flush_timeout_secs` verlängert, wenn es größer ist. |
| `harness.disable_workspace_teleport` | `boolean` | `pin` | `user` | Kill-Switch für Workspace-Snapshots pro Runde. |

### `hints`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `hints.fork_worktree_mode` | `ask / always / never` | `yes` | `user` | Ob `/fork` einen Worktree anbietet. |
| `hints.new_session_worktree_mode` | `ask / always / never` | `yes` | `user` | Ob `/new` einen Worktree anbietet. |

### `hooks`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `hooks.<event>` | `array of tables` | `yes` | `user` | Matcher-Gruppen für ein Lifecycle-Ereignis wie PreToolUse oder Stop. Siehe Hooks. |
| `hooks.<event>[].hooks[].command` | `string` | `yes` | `user` | Befehl, der für diesen Hook ausgeführt wird. `$VAR` wird beim Laden nicht erweitert. |
| `hooks.<event>[].hooks[].type` | `command` | `yes` | `user` | Handler-Typ des Hooks. Command-Hooks werden unterstützt. |
| `hooks.<event>[].matcher` | `string` | `yes` | `user` | Matcher für Tool-Namen dieser Hook-Gruppe. |

### `long_reasoning_reminder`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `long_reasoning_reminder.enabled` | `boolean` | `yes` | `user` | Nach einem Modellaufruf mit langem verborgenem Reasoning mitten in der Runde eine Erinnerung einfügen, kurz zu überlegen. Standard false. Auch `CROK_LONG_REASONING_REMINDER` (ein Bool-Wort oder ein JSON-Objekt in der Form dieser Tabelle). |
| `long_reasoning_reminder.tokens` | `integer` | `yes` | `user` | Reasoning-Token in einem Modellaufruf, die als lang gelten. Standard 1000, begrenzt auf 100–200000. Auch `tokens` im JSON-Objekt `CROK_LONG_REASONING_REMINDER`. |
| `long_reasoning_reminder.delay` | `integer` | `yes` | `user` | Modellaufrufe, die nach dem langen Aufruf vor der Erinnerung abgewartet werden. Standard 1, begrenzt auf 0–10. Auch `delay` im JSON-Objekt `CROK_LONG_REASONING_REMINDER`. |

### `managed_mcps`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `managed_mcps.enabled` | `boolean` | `pin` | `user` | Verwaltete MCP-Konfigurationen beim Start abrufen. Auch CROK_MANAGED_MCPS_ENABLED. |
| `managed_mcps.gateway_tools_enabled` | `boolean` | `yes` | `user` | Tools des verwalteten MCP-Gateways bereitstellen. Auch CROK_MANAGED_MCP_GATEWAY_TOOLS_ENABLED. |

### `marketplace`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `marketplace.sources` | `array of tables` | `yes` | `user` | Plugin-Marketplace-Repos in `[[marketplace.sources]]`. |
| `marketplace.require_sha` | `boolean` | `yes` | `user` | Nur verschärfend: Remote-Plugin-Installationen und -Updates müssen einen vollständigen Commit-SHA festlegen. Auch `CROK_MARKETPLACE_REQUIRE_SHA`. Weder dieser Schlüssel noch die Umgebungsvariable können das Gate wieder ausschalten. |

### `mcp`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `mcp.max_output_bytes` | `number` | `yes` | `user` | Die Größe der MCP-Tool-Ausgabe in Bytes begrenzen. Projektdateien dürfen dies setzen. |

### `mcp_servers`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `mcp_servers.<name>.args` | `string[]` | `yes` | `user` | `[mcp_servers.<name>]` `args` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.bearer_token_env_var` | `string` | `yes` | `user` | `[mcp_servers.<name>]` `bearer_token_env_var` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.bearer_token_file` | `string` | `yes` | `user` | `[mcp_servers.<name>]` `bearer_token_file` bei einem HTTP-MCP-Server: absoluter oder `~/`-Pfad zu einem Bearer-Token, bei jeder Anfrage neu gelesen. |
| `mcp_servers.<name>.command` | `string` | `yes` | `user` | `[mcp_servers.<name>]` `command` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.cwd` | `string` | `yes` | `user` | `[mcp_servers.<name>]` `cwd` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.enabled` | `boolean` | `yes` | `user` | `[mcp_servers.<name>]` `enabled` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.env` | `table` | `yes` | `user` | `[mcp_servers.<name>]` `env` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.expose_image_base64` | `boolean` | `yes` | `user` | `[mcp_servers.<name>]` `expose_image_base64` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.headers` | `table` | `yes` | `user` | `[mcp_servers.<name>]` `headers` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.oauth` | `table` | `yes` | `user` | `[mcp_servers.<name>]` `oauth` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.oauth_client_id` | `string` | `yes` | `user` | `[mcp_servers.<name>]` `oauth_client_id` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.oauth_client_secret_env_var` | `string` | `yes` | `user` | `[mcp_servers.<name>]` `oauth_client_secret_env_var` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.oauth_scopes` | `string[]` | `yes` | `user` | `[mcp_servers.<name>]` `oauth_scopes` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.setup` | `table` | `yes` | `user` | `[mcp_servers.<name>]` `setup` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.startup_timeout_sec` | `number` | `yes` | `user` | `[mcp_servers.<name>]` `startup_timeout_sec` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.tool_timeout_sec` | `number` | `yes` | `user` | `[mcp_servers.<name>]` `tool_timeout_sec` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.tool_timeouts` | `table` | `yes` | `user` | `[mcp_servers.<name>]` `tool_timeouts` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.type` | `string` | `yes` | `user` | `[mcp_servers.<name>]` `type` bei einem stdio- oder HTTP-MCP-Server. |
| `mcp_servers.<name>.url` | `string` | `yes` | `user` | `[mcp_servers.<name>]` `url` bei einem stdio- oder HTTP-MCP-Server. |

### `memory`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `memory.enabled` | `boolean` | `pin` | `user` | Älterer Gedächtnisschalter. Auch `CROK_MEMORY`; wird abgelöst, wenn das v2-Gate aktiviert ist. |
| `memory_v2.enabled` | `boolean` | `pin` | `user` | Primärer Gedächtnisschalter für v2. Bei true hat v2 Vorrang vor dem älteren `memory.enabled`. Bei false oder fehlend wird die ältere Aktivierung normal aufgelöst. Standard: `false`. |
| `memory_v2.rollout` | `"off"`, `"record_only"`, `"shadow"`, `"active"` | — | `user` | Erweiterte Steuerung des gestaffelten Rollouts für neue v2-Sitzungen. Standard: `"active"` nach dem Aktivieren von v2. Die meisten Benutzer sollten dies ungesetzt lassen. |
| `memory_v2.capture_status_enabled` | `boolean` | — | `user` | Zeigt zum Debuggen Meldungen zum Lebenszyklus der v2-Erfassung in der Oberfläche. Erfolgreiche Erfassungen sind aufklappbar und enthalten generierten Inhalt sowie Links zu den festgeschriebenen Beobachtungsdateien. Telemetrie und Debug-Logs werden immer aufgezeichnet. Standard: `false`. |
| `memory_v2.capture_enabled` | `boolean` | — | `user` | Aktiviert Extraktion und Beobachtungserfassung von v2. Standard: `true`. |
| `memory_v2.automatic_dream_enabled` | `boolean` | — | `user` | Aktiviert das ereignisgesteuerte Dream von v2. Standard: `true`. |
| `memory_v2.manual_dream_enabled` | `boolean` | — | `user` | Aktiviert das ausdrücklich angeforderte Dream von v2. Standard: `true`. |
| `memory_v2.batch_dream_enabled` | `boolean` | — | `user` | Führt das aktive Dream von v2 als Batch-Dream aus, das Notizen mit dem vollständigen Themenkatalog stapelweise in Themen einarbeitet; ein lokaler Wert gewinnt gegenüber dem Remote-Wert `memory_v2.batch_dream_enabled`, danach gilt standardmäßig `false`. |
| `memory_v2.batch_dream_max_run_secs` | `number` | — | `user` | Begrenzt einen Batch-Dream-Lauf in Sekunden, Standard `1800`, begrenzt auf `60`–`3600`; unfertige Notizen bleiben im Posteingang. Ein lokaler Wert gewinnt gegenüber dem Remote-Wert `memory_v2.batch_dream_max_run_secs`. |
| `memory_v2.batch_dream_max_calls_per_batch` | `number` | — | `user` | Begrenzt Modellaufrufe pro Batch-Dream-Stapel, Standard `6`, begrenzt auf `2`–`16`. Ein lokaler Wert gewinnt gegenüber dem Remote-Wert `memory_v2.batch_dream_max_calls_per_batch`. |
| `memory_v2.batch_dream_max_batch_note_bytes` | `number` | — | `user` | Begrenzt die Notiz-Bytes in einem Batch-Dream-Stapel, Standard `98304`, begrenzt auf `16384`–`262144`. Ein lokaler Wert gewinnt gegenüber dem Remote-Wert `memory_v2.batch_dream_max_batch_note_bytes`. |
| `memory_v2.compact_index_enabled` | `boolean` | — | `user` | Speist einen Gedächtnisindex nur mit Titeln in den System-Prompt ein (keine Themenbeschreibungen, keine ausstehenden Beobachtungen), sodass mehr Themen in das 8-KiB-Budget passen; Einträge mit Titel werden danach geordnet, wie oft der Agent jedes Thema gelesen hat, und die `MEMORY.md` auf der Festplatte wird genauso gerendert. Ein lokaler Wert gewinnt gegenüber dem Remote-Wert `memory_v2.compact_index_enabled`. Standard: `false`. |
| `memory_v2.file_writes_enabled` | `boolean` | — | `user` | Aktiviert alle Dateiänderungen von v2; `false` schlägt vor dem Anlegen des Gerüsts geschlossen fehl. Standard: `true`. |
| `memory_v2.archived_retention_days` | `number` | — | `user` | Bewahrt archivierte Beobachtungsdateien von v2 für so viele Tage auf. Standard: `30`. |
| `memory_v2.job_retention_days` | `number` | — | `user` | Bewahrt Metadaten abgeschlossener Erfassungsjobs von v2 für so viele Tage auf. Standard: `14`. |

### `model`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `model.<id>` | `table` | `yes` | `user` | Überschreibung pro Modell oder BYOK-Definition. Bevorzugen Sie `env_key` gegenüber einem Inline-`api_key`. |
| `model.<id>.agent_type` | `string` | `yes` | `user` | Mit diesem Modell verknüpfter Typ der Agent-Definition. |
| `model.<id>.api_backend` | `chat_completions / responses / messages` | `yes` | `user` | Wire-Protokoll für dieses Modell. |
| `model.<id>.api_base_url` | `string` | `yes` | `user` | Alternative API-Basis, die bei der Auflösung von XAI_API_KEY verwendet wird. |
| `model.<id>.api_key` | `string` | `yes` | `user` | Inline-API-Schlüssel. Bevorzugen Sie `env_key`. Kein Geheimnis, das in ein gemeinsames Repo gehört. |
| `model.<id>.auth_provider` | `string` | `yes` | `user` | Name eines Helpers `[auth_provider.<name>]`, der das Bearer-Token dieses Modells erzeugt. |
| `model.<id>.auto_compact_threshold_percent` | `integer` | `yes` | `user` | Schwelle der automatischen Komprimierung pro Modell (0-100). |
| `model.<id>.base_url` | `string` | `yes` | `user` | Basis-URL des Anbieter-Endpunkts. |
| `model.<id>.compaction_at_tokens` | `number / table` | `yes` | `user` | Token-Schwelle, die für dieses Modell die Komprimierung auslöst. |
| `model.<id>.compactions_remaining` | `string / table` | `yes` | `user` | Wie der Restkontext der Komprimierung gesendet wird. Alias `send_compactions_remaining`. |
| `model.<id>.context_window` | `number` | `yes` | `user` | Token des Kontextfensters; bestimmt den Zeitpunkt der automatischen Komprimierung. |
| `model.<id>.description` | `string` | `yes` | `user` | Optionale Beschreibung, die in der Auswahl angezeigt wird. |
| `model.<id>.env_http_headers` | `map<string,string>` | `yes` | `user` | HTTP-Header, die aus Umgebungsvariablen befüllt werden, wenn diese gesetzt sind. |
| `model.<id>.env_key` | `string / string[]` | `yes` | `user` | Name(n) der Umgebungsvariable(n), die den API-Schlüssel des Anbieters enthalten. |
| `model.<id>.extra_headers` | `map<string,string>` | `yes` | `user` | Header pro Anfrage für dieses Modell. |
| `model.<id>.hidden` | `boolean` | `yes` | `user` | Dieses Modell in der Auswahl ausblenden. Weiterhin über `-m` nutzbar. |
| `model.<id>.inference_idle_timeout_secs` | `number` | `yes` | `user` | Leerlauf-Timeout für Streaming-Inferenz bei diesem Modell. |
| `model.<id>.max_completion_tokens` | `number` | `yes` | `user` | Maximale Completion-Token pro Modell. |
| `model.<id>.max_request_bytes` | `number` | `yes` | `user` | Obergrenze des Request-Bodys beim Anbieter, unter der Inline-Bilder verdrängt werden. Nicht gesetzt erbt den Wert von `[model_providers.<id>]`, dann den Standard von `api_backend`: 30 MB bei `messages`, sonst 50 MiB. |
| `model.<id>.max_retries` | `number` | `yes` | `user` | Inferenz-Wiederholungen für dieses Modell. |
| `model.<id>.model` | `string` | `yes` | `user` | An die API gesendete Modell-ID. |
| `model.<id>.model_family` | `string` | `yes` | `user` | Familien-ID für die Gruppierung bei Komprimierung und Fähigkeiten. |
| `model.<id>.model_provider` | `string` | `yes` | `user` | Benannte Anbieter-ID `[model_providers.<name>]` für dieses Modell. |
| `model.<id>.mtls_cert_dir` | `string` | `yes` | `user` | Verzeichnis mit der mTLS-Identität des Modell-Endpunkts als `client.crt` und `client.key` oder `tls.crt` und `tls.key`; die Konfiguration wird abgelehnt, es sei denn, dasselbe Modell hat genau eine HTTPS-`base_url` und keine `api_base_url`, und Anfragen folgen keinen Weiterleitungen. |
| `model.<id>.name` | `string` | `yes` | `user` | In der Modellauswahl angezeigte Beschriftung. |
| `model.<id>.notice` | `table` (`severity` = `info / warning / critical`, `text`, `label`) | `yes` | `user` | Meldung, die über dem Prompt angezeigt wird, solange dieses Modell gewählt ist; ein leerer `text` löscht sie für dieses Modell. |
| `model.<id>.query_params` | `map<string,string>` | `yes` | `user` | Zusätzliche Query-Parameter bei den Anfragen dieses Modells. |
| `model.<id>.rate_limit_retry_threshold` | `number` | `yes` | `user` | Obergrenze der Gesamtversuche bei ratenbegrenzten Anfragen, begrenzt durch das aufgelöste `max_retries`; ist sie konfiguriert, deaktiviert sie die separate 429-Warteschleife der Subagents. |
| `model.<id>.reasoning_effort` | `string` | `yes` | `user` | Veralteter Effort pro Modell; bevorzugen Sie `reasoning_efforts`. |
| `model.<id>.reasoning_efforts` | `array of tables` | `yes` | `user` | Erlaubte Reasoning-Effort-Werte für dieses Modell. Wenn weggelassen, stammt das Menü aus der `/v1/models`-Zeile des Endpunkts (`reasoning_efforts` oder `capabilities.reasoning_effort`, wenn jenes fehlt). |
| `model.<id>.reasoning_summary` | `none / auto / concise / detailed` | `yes` | `user` | `reasoning.summary` der Responses API für dieses Modell; Standard `concise`. `none` lässt das Feld für Endpunkte weg, die es ablehnen (z. B. AWS Bedrock Mantle). |
| `model.<id>.show_model_fingerprint` | `boolean` | `yes` | `user` | Den Modell-Fingerprint des Anbieters in der Oberfläche anzeigen, wenn vorhanden. |
| `model.<id>.stream_tool_calls` | `boolean` | `yes` | `user` | Form der Streaming-Anfrage für Tool-Aufrufe pro Modell. |
| `model.<id>.subagent_rate_limit_max_attempts` | `number` | `yes` | `user` | Maximale Versuche der 429-Warteschleife der Subagents, wenn `rate_limit_retry_threshold` nicht gesetzt ist; Standard 8, Maximum 32, und `0` deaktiviert die Warteschleife. |
| `model.<id>.supported_in_api` | `boolean` | `yes` | `user` | Ob dieser Katalogeintrag als öffentliches API-Modell angeboten wird. |
| `model.<id>.supports_backend_search` | `boolean` | `yes` | `user` | Ob der Endpunkt von Grok gehostete serverseitige Suchtools unterstützt. |
| `model.<id>.supports_reasoning_effort` | `boolean` | `yes` | `user` | Veraltet; bevorzugen Sie `reasoning_efforts`. Ein ausdrückliches `false` hält das Modell aus jedem Menü heraus, das es sonst vom Endpunkt oder von einem Katalogeintrag desselben Modells erben würde. |
| `model.<id>.system_prompt_label` | `string` | `yes` | `user` | Label der System-Prompt-Identität pro Modell. |
| `model.<id>.temperature` | `number` | `yes` | `user` | Sampling-Temperatur pro Modell. |
| `model.<id>.top_p` | `number` | `yes` | `user` | top_p pro Modell. |
| `model.<id>.use_concise` | `boolean` | `yes` | `user` | Das knappe Paket mit Tool-Beschreibungen für dieses Modell verwenden. |

### `model_providers`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `model_providers.<name>` | `table` | `yes` | `user` | Definition eines benannten benutzerdefinierten Modellanbieters. |

### `models`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `models.agent_type` | `string` | `yes` | `user` | Ausweich-agent_type für Modelle ohne Überschreibung pro Modell. |
| `models.allowed_models` | `string[]` | `pin` | `user` | Glob-Allowlist für die Modellauswahl, den Standard und `-m`, außerhalb von `requirements.toml` ignoriert, wenn `auth_provider_command` und ein benutzerdefinierter Modell-Endpunkt gesetzt sind. Leer bedeutet keine Einschränkung. |
| `models.default` | `string` | `pin` | `user` | Für neue Sitzungen verwendetes Modell. Auch `CROK_DEFAULT_MODEL`, `--model`, `-m`. |
| `models.default_reasoning_effort` | `string` | `yes` | `user` | Standard-Reasoning-Effort für das Standardmodell, wenn das Modell ihn unterstützt. |
| `models.disabled_models` | `string[]` | `yes` | `user` | Diese Modell-IDs aus dem Katalog entfernen. Gewinnt gegenüber `hidden_models`. |
| `models.extra_headers` | `map<string,string>` | `yes` | `user` | Request-Header, die auf jedes Modell angewendet werden; Schlüssel pro Modell gewinnen. |
| `models.hidden_models` | `string[]` | `yes` | `user` | Diese Modell-IDs in der Auswahl ausblenden; `-m` kann sie weiterhin wählen. |
| `models.image_description` | `string` | `yes` | `user` | Vision-Modell zur Transkription von vom Benutzer gelieferten Bildern. |
| `models.inference_idle_timeout_secs` | `number` | `yes` | `user` | Globales Leerlauf-Timeout für Streaming-Inferenz, wenn ein Modell es nicht setzt. |
| `models.max_completion_tokens` | `number` | `yes` | `user` | Globaler Standard für maximale Completion-Token, wenn ein Modell ihn nicht setzt. |
| `models.max_retries` | `number` | `yes` | `user` | Globaler Standard für Inferenz-Wiederholungen, wenn ein Modell ihn nicht setzt. |
| `models.prompt_suggestion` | `string` | `yes` | `user` | Modellfestlegung für den Ghost-Text des nächsten Prompts. Nicht gesetzt fällt auf Remote zurück, dann auf das Sitzungsmodell. |
| `models.rate_limit_retry_threshold` | `number` | `yes` | `user` | Globale Obergrenze der Gesamtversuche bei ratenbegrenzten Anfragen, wenn ein Modell sie nicht setzt, begrenzt durch das aufgelöste `max_retries`; ist sie konfiguriert, deaktiviert sie die separate 429-Warteschleife der Subagents. |
| `models.session_summary` | `string` | `yes` | `user` | Aus Kompatibilitätsgründen akzeptiert. Sitzungstitel verwenden das aktuelle Modell der Sitzung. |
| `models.stream_tool_calls` | `boolean` | `yes` | `user` | Globale Form der Streaming-Anfrage für Tool-Aufrufe; einige BYOK-Endpunkte brauchen false. |
| `models.subagent_rate_limit_max_attempts` | `number` | `yes` | `user` | Globaler Standard für Versuche der 429-Warteschleife der Subagents, wenn `rate_limit_retry_threshold` nicht gesetzt ist; Standard 8, Maximum 32, und `0` deaktiviert die Warteschleife. |
| `models.temperature` | `number` | `yes` | `user` | Globaler Standard der Sampling-Temperatur, wenn ein Modell ihn nicht setzt. |
| `models.top_p` | `number` | `yes` | `user` | Globaler top_p-Standard, wenn ein Modell ihn nicht setzt. |
| `models.web_search` | `string` | `pin` | `user` | Vom Client-Tool `web_search` verwendetes Modell. Auch `CROK_WEB_SEARCH_MODEL`. |

### `path_not_found_hints`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `path_not_found_hints` | `boolean` | `yes` | `user` | Fehler „Pfad nicht gefunden“ um CWD-Erinnerungen und Vorschläge ähnlicher Namen anreichern. |

### `paths`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `paths.extra_rule_dirs` | `string[]` | `yes` | `user` | Weitere Regelverzeichnisse (absolut oder `~/…`; jedes enthält `*.md`), die nach den Home-Regeln geladen werden. |
| `paths.extra_skill_dirs` | `string[]` | `yes` | `user` | Hält Skill-Verzeichnisse aus `/import-claude` fest, die die Skill-Einspeisung zugunsten von `[skills] paths` ignoriert. |

### `permission`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `permission.allow` | `string[]` | `yes` | `user` | Kompakte Allow-Regeln wie `Bash(git *)`. Deny schlägt Ask schlägt Allow. Projektdateien dürfen dies setzen. |
| `permission.ask` | `string[]` | `yes` | `user` | Kompakte Ask-Regeln. Projektdateien dürfen dies setzen. |
| `permission.deny` | `string[]` | `yes` | `user` | Kompakte Deny-Regeln. Projektdateien dürfen dies setzen. |
| `permission.rules` | `array of tables` | `yes` | `user` | Ausführliche Objektregeln aus Aktion/Tool/Muster. Projektdateien dürfen dies setzen. |

### `plugins`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `plugins.disabled` | `string[]` | `yes` | `user` | Plugin-IDs, die gefunden, aber nicht geladen werden. Projektdateien dürfen dies setzen. |
| `plugins.enabled` | `string[]` | `yes` | `user` | Plugin-IDs, die aktiviert werden; nötig für Projekt-Plugins, die standardmäßig aus sind. |
| `plugins.paths` | `string[]` | `yes` | `user` | Zusätzliche Plugin-Verzeichnisse. Projektdateien dürfen dies setzen, wenn dem Ordner vertraut wird. |

### `privacy`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `privacy.privacy_banner_acked` | `string` | `—` | `—` | RFC-3339-UTC-Zeitstempel, zu dem das lokale Datenschutz-Banner geschlossen wurde. Der Pager liest nur die Benutzer-`config.toml`. |

### `relay`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `relay.enabled` | `boolean` | `yes` | `user` | Die Sitzungs-Relay-Synchronisierung aktivieren. |

### `remote`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `remote.enabled` | `boolean` | `no` | `user` | Solange dieser Computer bei der [Fernsteuerung](30-remote-control.md) angemeldet ist, seine Sitzungen spiegeln und Prompts von Telefonen und dem Web annehmen. Standard true. Auch `CROK_REMOTE_CONTROL`. Wird von laufenden Sitzungen alle paar Sekunden geprüft. |
| `remote.url` | `string` | `no` | `user` | Ein eigenes Fernsteuerungs-Relay (eine Convex-Deployment-URL, `https://<name>.convex.cloud`) statt des in crok eingebauten. Standardmäßig nicht gesetzt. Auch `CROK_REMOTE_URL`. |

### `sandbox`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `sandbox.auto_allow_bash` | `boolean` | `pin` | `user` | Bash-Berechtigungsabfragen überspringen, wenn ein Sandbox-Profil aktiv ist. Auch CROK_SANDBOX_AUTO_ALLOW_BASH. |
| `sandbox.profile` | `off / workspace / read-only / strict / string` | `pin` | `user` | Dateisystem-Sandbox-Profil. Auch `--sandbox` und CROK_SANDBOX. |

### `session`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `session.auto_compact_threshold_percent` | `integer` | `yes` | `user` | Automatisch komprimieren, wenn die Kontextnutzung diesen Prozentwert erreicht (0–100). |
| `session.load_envrc` | `boolean` | `yes` | `user` | Variablen aus `.envrc` in bash einspeisen. |

### `shell_environment_policy`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `shell_environment_policy.exclude` | `string[]` | `yes` | `user` | Umgebungsvariablennamen, die aus bash entfernt werden. Overlay-Allowlist. |
| `shell_environment_policy.ignore_default_excludes` | `boolean` | `yes` | `user` | Die eingebaute Sperrliste für Umgebungsvariablen überspringen. Overlay-Allowlist. |
| `shell_environment_policy.include_only` | `string[]` | `yes` | `user` | Falls gesetzt, erbt bash nur diese Umgebungsvariablennamen. Overlay-Allowlist. |
| `shell_environment_policy.inherit` | `string` | `yes` | `user` | Welche Umgebungsvariablennamen des Parents bash erbt. Overlay-Allowlist; kann keine Werte einspeisen. |
| `shell_environment_policy.set` | `map<string,string>` | `yes` | `user` | Umgebungswerte in bash einspeisen. Nicht auf der Overlay-Allowlist. |

### `skills`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `skills.disabled` | `string[]` | `yes` | `user` | Skill-Namen, die gefunden, aber nicht aktiviert werden. |
| `skills.paths` | `string[]` | `yes` | `user` | Zusätzliche Skill-Verzeichnisse. |

### `storage`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `storage.cleanup_ttl_days` | `integer` | `yes` | `user` | Tage, die eine Sitzung untätig bleiben darf, bevor ihr Ordner gelöscht wird; Medien und Terminal-Logs, die älter sind, werden aus laufenden Sitzungen bereinigt; nicht gesetzt oder `0` deaktiviert die Bereinigung. |

### `subagents`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `subagents.enabled` | `boolean` | `pin` | `user` | Hauptschalter für Subagents / das Task-Tool, Standard true, auch wenn andere Schlüssel `subagents.*` gesetzt sind. Auch CROK_SUBAGENTS oder `--no-subagents`. |
| `subagents.limit_behavior` | `queue / fail` | `yes` | `user` | Was geschieht, wenn die Obergrenze gleichzeitiger Subagents erreicht ist. |
| `subagents.max_concurrent` | `integer` | `yes` | `user` | Maximale Anzahl gleichzeitiger Subagents. |
| `subagents.max_depth` | `integer` | `yes` | `user` | Maximale Schachtelungstiefe von Subagents (auf ≥1 begrenzt). |
| `subagents.models.<name>` | `string` | `yes` | `user` | Überschreibung der Modell-ID pro Subagent. |
| `subagents.toggle.<name>` | `boolean` | `yes` | `user` | Einen einzelnen Subagent-Typ aktivieren oder deaktivieren. Ausgelassene Agents sind standardmäßig an. |

### `telemetry`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `telemetry.otel_enabled` | `boolean` | `pin` | `user` | Hauptschalter für externes OTEL. Auch CROK_EXTERNAL_OTEL. |
| `telemetry.otel_metrics_exporter` | `otlp / console / none` | `pin` | `user` | Exporter für externe OTEL-Metriken. Auch OTEL_METRICS_EXPORTER. |
| `telemetry.otel_logs_exporter` | `otlp / console / none` | `pin` | `user` | Exporter für externe OTEL-Logs. Auch OTEL_LOGS_EXPORTER. |
| `telemetry.otel_endpoint` | `string` | `pin` | `user` | Externer OTLP-Basisendpunkt. Auch OTEL_EXPORTER_OTLP_ENDPOINT. Ein Pin entfernt die Umgebung des Entwicklers und nicht aufgeführte Geschwister aus Benutzer-/verwalteten Dateien, außer den aufgeführten. |
| `telemetry.otel_logs_endpoint` | `string` | `pin` | `user` | OTLP-Endpunkt des Log-Signals (unverändert). Auch OTEL_EXPORTER_OTLP_LOGS_ENDPOINT. |
| `telemetry.otel_metrics_endpoint` | `string` | `pin` | `user` | OTLP-Endpunkt des Metrik-Signals (unverändert). Auch OTEL_EXPORTER_OTLP_METRICS_ENDPOINT. |
| `telemetry.otel_protocol` | `http/protobuf / grpc` | `pin` | `user` | Externer OTLP-Transport. Auch OTEL_EXPORTER_OTLP_PROTOCOL. Ein Pin entfernt Protokoll-Umgebungsvariablen pro Signal und nicht aufgeführte Datei-Geschwister, außer den aufgeführten. |
| `telemetry.otel_logs_protocol` | `http/protobuf / grpc` | `pin` | `user` | OTLP-Protokoll des Log-Signals. Auch OTEL_EXPORTER_OTLP_LOGS_PROTOCOL. |
| `telemetry.otel_metrics_protocol` | `http/protobuf / grpc` | `pin` | `user` | OTLP-Protokoll des Metrik-Signals. Auch OTEL_EXPORTER_OTLP_METRICS_PROTOCOL. |
| `telemetry.otel_timeout` | `number` | `pin` | `user` | Export-Timeout in Millisekunden. Auch OTEL_EXPORTER_OTLP_TIMEOUT. |
| `telemetry.otel_metric_export_interval` | `number` | `pin` | `user` | Export-Intervall der Metriken in Millisekunden. Auch OTEL_METRIC_EXPORT_INTERVAL. |
| `telemetry.otel_certificate` | `string` | `pin` | `user` | PEM-Pfad zusätzlicher CA-Zertifikate für den Collector. Auch OTEL_EXPORTER_OTLP_CERTIFICATE. Ein CA-Pin entfernt Endpunkte **nicht**. |
| `telemetry.otel_logs_certificate` | `string` | `pin` | `user` | CA-PEM-Pfad des Log-Signals. Auch OTEL_EXPORTER_OTLP_LOGS_CERTIFICATE. |
| `telemetry.otel_metrics_certificate` | `string` | `pin` | `user` | CA-PEM-Pfad des Metrik-Signals. Auch OTEL_EXPORTER_OTLP_METRICS_CERTIFICATE. |
| `telemetry.otel_client_certificate` | `string` | `pin` | `user` | PEM-Pfad des mTLS-Clientzertifikats. Auch OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE. Ein Pin entfernt Kopien von Zugangsdaten, Endpunkte des Entwicklers und nicht aufgeführte Datei-Geschwister. |
| `telemetry.otel_client_key` | `string` | `pin` | `user` | PEM-Pfad des mTLS-Client-Schlüssels. Token liegen nie in dieser Datei. Auch OTEL_EXPORTER_OTLP_CLIENT_KEY. |
| `telemetry.otel_logs_client_certificate` | `string` | `pin` | `user` | PEM-Pfad des mTLS-Clientzertifikats des Log-Signals. Auch OTEL_EXPORTER_OTLP_LOGS_CLIENT_CERTIFICATE. |
| `telemetry.otel_logs_client_key` | `string` | `pin` | `user` | PEM-Pfad des mTLS-Client-Schlüssels des Log-Signals. Auch OTEL_EXPORTER_OTLP_LOGS_CLIENT_KEY. |
| `telemetry.otel_metrics_client_certificate` | `string` | `pin` | `user` | PEM-Pfad des mTLS-Clientzertifikats des Metrik-Signals. Auch OTEL_EXPORTER_OTLP_METRICS_CLIENT_CERTIFICATE. |
| `telemetry.otel_metrics_client_key` | `string` | `pin` | `user` | PEM-Pfad des mTLS-Client-Schlüssels des Metrik-Signals. Auch OTEL_EXPORTER_OTLP_METRICS_CLIENT_KEY. |
| `telemetry.otel_metrics_include_session_id` | `boolean` | `pin` | `user` | session.id an Metriken anhängen. Auch OTEL_METRICS_INCLUDE_SESSION_ID. |
| `telemetry.otel_log_user_prompts` | `boolean` | `pin` | `user` | Inhalts-Gate für den Prompt-Text bei grok_code.user_prompt. Auch OTEL_LOG_USER_PROMPTS. Das Pinnen eines Inhalts-Gates, ohne ein Geschwister aufzuführen, setzt das ausgelassene Geschwister standardmäßig auf aus. |
| `telemetry.otel_log_tool_details` | `boolean` | `pin` | `user` | Metadaten-Gate für Tool-Argument-Vorschau, Pfade und wörtliche Namen. Für den SIEM-Join empfohlen an. Auch OTEL_LOG_TOOL_DETAILS. Enthält keine vollständigen Bodys. |
| `telemetry.otel_log_assistant_responses` | `boolean` | `pin` | `user` | Inhalts-Gate für den Text von grok_code.assistant_response. Nicht gesetzt folgt otel_log_user_prompts, es sei denn, ein Geschwister-Gate ist in requirements gepinnt. Bei reinem Umgebungswert OTEL_LOG_USER_PROMPTS=1 muss dies auf 0 gesetzt (oder auf false gepinnt) werden, um einen Strom nur mit Prompts zu erhalten. Auch OTEL_LOG_ASSISTANT_RESPONSES. |
| `telemetry.otel_log_tool_content` | `boolean` | `pin` | `user` | Body-Gate für tool_input, tool_output, full_command und error_message. Unabhängig von details; standardmäßig aus. Nur CONTENT verliert wörtliche MCP-Namen und Pfade. Auch OTEL_LOG_TOOL_CONTENT. |
| `telemetry.trace_upload` | `boolean` | `pin` | `user` | Sitzungs-Traces hochladen. Ein Pin in requirements schlägt die Benutzerkonfiguration. |

### `tools`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `tools.disable_zdr_incompatible_tools` | `boolean` | `yes` | `user` | Tools einschränken, die unter ZDR eine von xAI gehostete Ausgabe brauchen. Auch CROK_DISABLE_ZDR_INCOMPATIBLE_TOOLS. |
| `tools.media_gen.max_parallel_image_gen_calls` | `integer` | `yes` | `user` | Parallele Aufrufe von image_gen/image_edit in einem Modellschritt begrenzen. Auch CROK_MAX_PARALLEL_IMAGE_GEN_CALLS. |
| `tools.media_gen.max_parallel_video_gen_calls` | `integer` | `yes` | `user` | Parallele Aufrufe von video_gen in einem Modellschritt begrenzen. Auch CROK_MAX_PARALLEL_VIDEO_GEN_CALLS. |
| `tools.respect_gitignore` | `boolean` | `pin` | `user` | Bei true überspringen Such- und Lese-Tools von gitignore erfasste Dateien. Auch CROK_RESPECT_GITIGNORE. |
| `tools.zdr_video_output_s3` | `table` | `yes` | `user` | S3-Bucket des Teams für die ZDR-Videoausgabe. Siehe ZDR-Videospeicherung. |

### `toolset`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `toolset.ask_user_question.timeout_secs` | `number` | `yes` | `user` | Timeout für das Tool ask_user_question. |
| `toolset.bash.auto_background_on_timeout` | `boolean` | `yes` | `user` | Den Befehl in den Hintergrund schicken, wenn das Vordergrund-Timeout auslöst. |
| `toolset.bash.login_shell_capture` | `boolean` | `yes` | `user` | Die Login-Shell-Umgebung des Benutzers für bash erfassen. Overlay-Allowlist. |
| `toolset.bash.max_timeout_secs` | `number` | `yes` | `user` | Obergrenze für vom Modell angeforderte Vordergrund-Timeouts. |
| `toolset.bash.output_byte_limit` | `number` | `yes` | `user` | Maximal erfasste bash-Ausgabe in Bytes. |
| `toolset.bash.timeout_secs` | `number` | `yes` | `user` | Timeout für bash-Befehle im Vordergrund in Sekunden. |
| `toolset.browser.allowed_domains` | `string[]` | `yes` | `user` | Hosts, die `navigate` des Browser-Tools öffnen darf, Subdomains eingeschlossen. Nicht gesetzt erlaubt jeden Host. |
| `toolset.browser.blocked_domains` | `string[]` | `yes` | `user` | Hosts, die `navigate` ablehnt, Subdomains eingeschlossen. |
| `toolset.browser.executable` | `string` | `yes` | `user` | Der auszuführende Chromium-basierte Browser. Standard: der erste gefundene aus Chrome, Chromium, Edge oder Brave. |
| `toolset.browser.file_upload` | `boolean` | `yes` | `user` | `file_upload` anbieten, für Dateien im Arbeitsverzeichnis der Sitzung. Standard true. |
| `toolset.browser.headless` | `boolean` | `yes` | `user` | Den Browser ohne Fenster ausführen (nur `profile = "crok"`). Standard false. |
| `toolset.browser.javascript` | `boolean` | `yes` | `user` | `javascript_exec` anbieten; jedes Skript wird einzeln genehmigt. Standard true. |
| `toolset.browser.profile` | `string` | `yes` | `user` | `"user"`: ein Fenster Ihres eigenen Browsers, mit dem zuletzt verwendeten Profil, bei Ihren Konten angemeldet (schalten Sie das Remote-Debugging einmal unter `chrome://inspect/#remote-debugging` ein; Chrome fragt bei jeder Sitzung nach Erlaubnis). `"crok"`: ein Browser mit einem eigenen Profil von Crok. Standard `"user"`. |
| `toolset.browser.profile_dir` | `string` | `yes` | `user` | Absoluter Pfad. Mit `profile = "crok"` das Profil des Browsers (Standard `$CROK_HOME/browser/profile`); mit `"user"` der Benutzerdatenordner Ihres Browsers, wenn er nicht der übliche ist. |
| `toolset.file_toolset` | `standard / hashline` | `yes` | `user` | Schema des Datei-Bearbeitungs-Tools. |
| `toolset.web_fetch.allowed_domains` | `string[]` | `yes` | `user` | Überschreibung der Domain-Allowlist für web_fetch. |
| `toolset.web_fetch.proxy_endpoint` | `string` | `yes` | `user` | Egress-Proxy-URL für web_fetch. Auch CROK_WEB_FETCH_PROXY. |
| `toolset.web_search.allowed_domains` | `string[]` | `yes` | `user` | Domain-Allowlist für das Client-web_search. Overlay-Allowlist. |
| `toolset.web_search.excluded_domains` | `string[]` | `yes` | `user` | Domain-Sperrliste für das Client-web_search. Overlay-Allowlist. |

### `ui`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `ui.approval_mode` | `string` | `yes` | `user` | Veraltet; verwenden Sie `ui.permission_mode`. |
| `ui.auto_dark_theme` | `string` | `yes` | `user` | Farbschema, das das Terminal bei `theme = auto` zeigt. |
| `ui.auto_light_theme` | `string` | `yes` | `user` | Ungenutzt: Das Terminal ist bei `theme = auto` immer dunkel. |
| `ui.cancel_subagents_on_turn_cancel` | `ask / always_stop / always_continue` | `yes` | `user` | Was mit laufenden Subagents geschieht, wenn eine Runde des Parents abgebrochen wird. |
| `ui.collapsed_edit_blocks` | `boolean` | `yes` | `user` | Änderungen als einzeilige Zusammenfassungen +N/-M anzeigen. Auch CROK_COLLAPSED_EDIT_BLOCKS. |
| `ui.combine_queued_prompts` | `boolean` | `yes` | `user` | Aufeinanderfolgende einfache Folgenachrichten zu einer Runde zusammenführen. |
| `ui.compact_mode` | `boolean` | `yes` | `user` | Dichterer Nachrichten-Innenabstand. Auch `/compact-mode`. |
| `ui.confirm_before_rewind` | `boolean` | `yes` | `user` | Vor dem Zurückspulen des Konversationsverlaufs nachfragen. |
| `ui.dashboard_preview` | `boolean` | `yes` | `user` | Die Dashboard-Vorschau und das Antwort-Panel erscheinen standardmäßig (Erscheinungsbild in `/settings`). |
| `ui.contextual_hints.image_input` | `boolean` | `yes` | `user` | Tipp zum Einfügen von Bildern aus der Zwischenablage, wenn das Modell Bilder akzeptiert. |
| `ui.contextual_hints.plan_mode` | `boolean` | `yes` | `user` | Den Planungsmodus (Shift+Tab) bei Prompts im Planungsstil vorschlagen. |
| `ui.contextual_hints.send_now` | `boolean` | `yes` | `user` | Nach dem Einreihen einer Folgenachricht mitten in der Runde sendet Enter bei leerem Prompt sofort. |
| `ui.contextual_hints.small_screen` | `boolean` | `yes` | `user` | `/compact-mode` auf kurzen Terminals vorschlagen. |
| `ui.contextual_hints.ssh_wrap` | `boolean` | `yes` | `user` | `crok wrap` empfehlen, wenn SSH keine Zwischenablage-Senke hat. |
| `ui.contextual_hints.undo` | `boolean` | `yes` | `user` | Tipp, dass Ctrl+Z einen gelöschten Prompt-Entwurf wiederherstellt. |
| `ui.contextual_hints.word_select` | `boolean` | `yes` | `user` | Nach einem Doppelklick mit Falt-/Navigationsauswahl auf Wortauswahl in den Einstellungen hinweisen. |
| `ui.cursor_blink` | `boolean` | `yes` | `user` | Blinkenden (true) oder stetigen (false) Block-Cursor erzwingen. Nicht gesetzt übernimmt das Terminal. |
| `ui.default_selected_permission` | `string` | `yes` | `user` | Vorausgewählte Genehmigungszeile beim ersten Prompt einer Sitzung. Auch CROK_DEFAULT_SELECTED_PERMISSION. |
| `ui.display_refresh.auto_cadence_enabled` | `boolean` | `yes` | `user` | Stream-/Scroll-Takt an die Bildwiederholrate anpassen. Auch CROK_DISPLAY_REFRESH_AUTO_CADENCE. |
| `ui.follow_up_behavior` | `queue / steer` | `yes` | `user` | Weiterleitung von Folgenachrichten mitten in der Runde. |
| `ui.fork_secondary_model` | `string` | `yes` | `user` | Modell für den sekundären Agent beim Forken. Standard ist das Haupt-Standardmodell. |
| `ui.group_tool_verbs` | `boolean` | `yes` | `user` | Aufeinanderfolgende Tool-Zeilen für Lesen/Suchen/Auflisten falten. Auch CROK_GROUP_TOOL_VERBS. |
| `ui.hunk_tracker_mode` | `agent_only / all_dirty / off` | `yes` | `user` | Verfolgung von Hunks bei Dateiänderungen. Auch CROK_HUNK_TRACKER und `--hunk-tracker-mode`. |
| `ui.invert_scroll` | `boolean` | `yes` | `user` | Vertikale Scrollrichtung umkehren. Auch CROK_INVERT_SCROLL. |
| `ui.keep_text_selection` | `flash / hold / word_select` | `yes` | `user` | Auswahl in der App: kurzes Aufblitzen, Halten oder Wortauswahl per Doppelklick. |
| `ui.max_thoughts_width` | `number` | `yes` | `user` | Spaltenbreite des Gedanken-Panels (40–500). |
| `ui.mouse_reporting_toggle` | `boolean` | `yes` | `user` | Ctrl+R im Scrollback schaltet die Maus-Erfassung des Terminals um. Auch CROK_MOUSE_REPORTING_TOGGLE. |
| `ui.page_flip_on_send` | `boolean` | `yes` | `user` | Den gesendeten Prompt an den oberen Rand des Viewports springen lassen. |
| `ui.permission_mode` | `default / ask / auto / always-approve` | `yes` | `user` | Standardverhalten der Tool-Berechtigungen. Enterprise-Sperren verwenden requirements.toml. |
| `ui.prompt_suggestions` | `boolean` | `yes` | `user` | Ghost-Text für den nächsten Prompt nach jeder Runde. Auch CROK_PROMPT_SUGGESTIONS; ein Remote-Kill-Switch kann ihn flottenweit deaktivieren. |
| `prompt_suggestions.max_output_tokens` | `number` | `yes` | `user` | Sichtbare Ausgabe-Token für den Vorschlagsaufruf; auf 16–256 begrenzt, Standard 64, mit einer separaten Reserve für Reasoning. Remote überschreibbar. |
| `prompt_suggestions.temperature` | `number` | `yes` | `user` | Sampling-Temperatur für den Vorschlagsaufruf (Standard 0.2). Remote überschreibbar. |
| `prompt_suggestions.reasoning_effort` | `none / minimal / low / medium / high` | `yes` | `user` | Reasoning-Effort für den Vorschlagsaufruf; Standard und `none` deaktivieren Reasoning, andere Werte verwenden einen unterstützten Effort des Modells. Remote überschreibbar. |
| `ui.remember_tool_approvals` | `boolean` | `yes` | `user` | Optionen „Immer erlauben“ pro Tool anzeigen. Auch CROK_REMEMBER_TOOL_APPROVALS. |
| `ui.render_mermaid` | `auto / on / off` | `yes` | `user` | Wie Mermaid-Fences gerendert werden: anklickbare Öffnen-Zeile oder roher Quelltext. |
| `ui.screen_mode` | `fullscreen / minimal` | `yes` | `user` | Standard-Darstellungsmodus für ein einfaches `crok`. Neustart erforderlich. |
| `ui.scroll_lines` | `integer` | `yes` | `user` | Zeilen pro Scroll-Tick (1–10). Auch CROK_SCROLL_LINES. |
| `ui.scroll_mode` | `auto / wheel / trackpad` | `yes` | `user` | Klassifizierung der Scroll-Eingabe. Auch CROK_SCROLL_MODE. |
| `ui.scroll_speed` | `integer` | `yes` | `user` | Multiplikator der Scrollgeschwindigkeit für Maus/Trackpad (1–100). Auch CROK_SCROLL_SPEED. |
| `ui.show_thinking_blocks` | `boolean` | `yes` | `user` | Thinking-/Reasoning-Blöcke beim Streamen anzeigen. Auch CROK_SHOW_THINKING_BLOCKS. |
| `ui.show_timeline` | `boolean` | `yes` | `user` | Tick-Leiste pro Runde statt der Bildlaufleiste. |
| `ui.show_timestamps` | `boolean` | `yes` | `user` | Uhrzeit neben Nachrichten. Auch `/timestamps`. |
| `ui.simple_mode` | `boolean` | `yes` | `user` | Bei true Readline-Prompt-Bearbeitung; bei false experimentelle Vim-Tasten im Prompt. |
| `ui.status_line.command` | `string` | `yes` | `user` | Skript für eine Statuszeile vom Typ `command`. Campaigns entfernen diesen Pfad; eine requirements-Ebene führt ihn weiterhin zusammen. |
| `ui.status_line.type` | `disabled / command` | `yes` | `user` | Optionale Statuszeile über der Kürzelleiste. Standardmäßig aus. Siehe die Benutzeranleitung zur Statuszeile. |
| `ui.theme` | `string` | `yes` | `user` | Name des Farbschemas oder `auto`/`system`: dunkel im Terminal, folgt in Crok Desktop dem Betriebssystem. Auch `/theme` und CROK_THEME. |
| `ui.ui_theme` | `string` | `yes` | `user` | Älterer Alias für `ui.theme`. |
| `ui.vim_mode` | `boolean` | `yes` | `user` | Vim-Tasten im Scrollback, nicht im Prompt. Auch `/vim-mode`. |
| `ui.voice_capture_mode` | `hold / toggle` | `yes` | `user` | Sprachaufnahme per Halten zum Sprechen oder per Umschalten durch Drücken. |
| `ui.voice_keybind_enabled` | `boolean` | `yes` | `user` | Ctrl+Space / F8 für das Sprachdiktat aktivieren. `/voice` funktioniert bei false weiterhin. |
| `ui.voice_stt_language` | `string` | `yes` | `user` | Sprachcode für Speech-to-Text oder `auto`. Überschreibt `[voice].language` für die Sitzung. |
| `ui.yolo` | `boolean` | `pin` | `user` | Tool-Aufrufe immer genehmigen. requirements können false pinnen und `--yolo` blockieren. |

### `version_overrides`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `version_overrides` | `array of tables` | `yes` | `user` | Konfigurations-Patches pro CLI-Version, die vor dem Zusammenführen angewendet werden. Siehe `[[version_overrides]]`. |

### `voice`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `voice.api_base` | `string` | `yes` | `user` | HTTPS-API-Root für Speech-to-Text. Nicht gesetzt erbt `[endpoints].xai_api_base_url`. |
| `voice.language` | `string` | `yes` | `user` | Bevorzugter STT-Sprachcode aus dem Katalog oder `auto`. |
| `voice.sample_rate` | `number` | `yes` | `user` | STT-Aufnahmerate in Hz. |

### `workflows`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `workflows.enabled` | `boolean` | `yes` | `user` | Workflows aktivieren. |

### `worktree`

| Schlüssel | Typ / Werte | Anforderungen | Verwaltet | Details |
| --- | --- | --- | --- | --- |
| `worktree.auto_gc` | `table` | `yes` | `user` | Richtlinie für die automatische Garbage Collection von Worktrees. |

## managed_config.toml

`managed_config.toml` akzeptiert jeden Schlüssel aus den obigen Tabellen. Sie setzt Flotten-Standardwerte, sodass die eigene `config.toml` eines Entwicklers sie überschreibt. Verwenden Sie sie für Werte, die Personen anpassen können sollen, und `requirements.toml` für Werte, die sie nicht ändern können.

Eine Ausnahme von dieser Regel:

| Schlüssel | Verhalten |
| --- | --- |
| `features.remote_fetch` | Der verwaltete Wert gewinnt gegenüber dem des Entwicklers. |

Crok Build liest zuerst `/etc/grok/managed_config.toml`, dann `$CROK_HOME/managed_config.toml`, die die Konsole synchron hält. Werte in der zweiten ersetzen Werte in der ersten.

Die Spalte **Verwaltet** in den obigen Tabellen ist die Antwort pro Schlüssel: `fleet` bedeutet, dass der Flottenwert gilt, `user` bedeutet, dass die Datei des Benutzers gewinnt, `—` bedeutet, dass diese Datei ignoriert wird.

## requirements.toml

`requirements.toml` ist eine vom Admin erzwungene Datei. Orte: `$CROK_HOME/requirements.toml` (signierter Cache), dann `/etc/grok/requirements.toml`, dann macOS-MDM `ai.x.grok`. Die Spalte **Anforderungen** in den Tabellen zu `config.toml` listet jeden Schlüssel aus `config.toml` auf, den diese Datei akzeptiert (`pin` oder `yes`). Ausgelassene Schlüssel bleiben unbeschränkt.

Diese Schlüssel gibt es nur in `requirements.toml`:

| Schlüssel | Typ / Werte | Standard | Details |
| --- | --- | --- | --- |
| `fail_closed` | `boolean` | `false` | Den Start verweigern, wenn signierte requirements oder version_overrides nicht angewendet werden können; Standard false. |
| `features.image_edit` | `boolean` | — | Die Verfügbarkeit von image_edit festlegen. Nur requirements; ein Eintrag in der Benutzerdatei wird nicht erkannt, und nicht gesetzt belässt den remote konfigurierten Standard. |
| `ui.disable_bypass_permissions_mode` | `boolean` | — | Always-approve gesperrt halten. Die Sperre wird nur von einer requirements-Ebene erzwungen; true in Benutzer- oder verwalteten Dateien wird ignoriert. |

Richtlinien-Pins wie `allow_managed_hooks_only` (siehe [Hooks](10-hooks.md#allow-only-managed-hooks)) und die Listen für MCP und Marketplace (siehe [Plugins](09-plugins.md#restrict-which-mcp-servers-can-run)) werden in `requirements.toml` und `managed_config.toml` gleichermaßen akzeptiert und verschärfen immer nur.

Tabellen `[[hooks.<Event>]]` werden in jeder Konfigurationsdatei akzeptiert. Hooks aus dem signierten requirements-Cache und den Dateien in `/etc/grok`, die root gehören, werden erzwungen; siehe [Hooks](10-hooks.md#enforced-hooks).

## Was passiert, wenn eine Einstellung abgelehnt wird

| Situation | Was Crok Build tut |
| --- | --- |
| Ein Entwickler setzt einen Schlüssel, den Sie gepinnt haben | Der gepinnte Wert gilt. `crok inspect` listet die requirements-Datei auf, die beigetragen hat. |
| Ein Entwickler setzt einen Schlüssel, den Sie in `managed_config.toml` ausgeliefert haben | Sein Wert gilt, außer bei `features.remote_fetch`. Pinnen Sie den Schlüssel stattdessen, wenn er gelten muss. |
| `requirements.toml` fehlt oder ihre Signatur wird nicht verifiziert | Die Pins gelten nicht, und Crok Build startet ohne sie. Setzen Sie `fail_closed = true`, um stattdessen den Start zu verweigern. |
| Ein gepinnter Schlüssel nennt einen Wert, den diese Version nicht erkennt | Der Schlüssel wird ignoriert, und der Rest der Datei gilt weiterhin. |

## Prüfen, was wirksam ist

Führen Sie `crok inspect` auf dem Rechner des Entwicklers aus. Es listet jede Konfigurationsdatei auf, die beigetragen hat, einschließlich der requirements- und verwalteten Ebenen, sodass eine Richtlinie, die nicht greift, mit einem Befehl sichtbar wird.
