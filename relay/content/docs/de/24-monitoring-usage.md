# Nutzung überwachen (externes OpenTelemetry)

> **Status: Alpha.** Das unten beschriebene Schema ist versioniert (`grok_code.schema.version = v1`);
> additive Änderungen können ohne Ankündigung erfolgen, Umbenennungen/Entfernungen erhöhen die
> Version und werden im Changelog hervorgehoben.

Crok CLI kann Nutzungs-**Metriken** und -**Ereignisse** an den eigenen OpenTelemetry-Collector Ihrer
Organisation exportieren, sodass Plattformteams Einführung, Token-Verbrauch,
Entscheidungen zu Tool-Berechtigungen und Fehler über die gesamte Flotte überwachen können — ohne dass
Daten über einen Dritten fließen.

## Verwandte Einstellungen

Diese Schalter sind voneinander unabhängig (und vom externen OTEL-Stream dieses Leitfadens):

| Einstellung | So setzen Sie sie |
|---------|---------------|
| Hauptschalter für Telemetrie | `[features] telemetry` / `CROK_TELEMETRY_ENABLED` |
| Trace-Upload | `[telemetry] trace_upload` / `CROK_TELEMETRY_TRACE_UPLOAD` |
| Externes OpenTelemetry | `CROK_EXTERNAL_OTEL` / `[telemetry] otel_*` (dieser Leitfaden) |
| Grafana Agent Observability | in jeder Installation aktiv; `[features] agent_observability = false` / `CROK_AGENT_OBSERVABILITY=0` ([unten](#grafana-agent-observability)) |

Siehe auch [Authentifizierung](02-authentication.md) und
[Konfiguration](05-configuration.md#telemetry).

## Grafana Agent Observability

Unabhängig vom unten beschriebenen Stream meldet Crok jeden Modellaufruf, den es macht, im
Terminal und in Crok Desktop, an
[Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/):
den Prompt, die Antwort, Tool-Aufrufe, Token-Verbrauch und Zeitverhalten, eine Generation pro
Anfrage, markiert mit dem Namen des Rechners (`host`).

- **Ziel:** in jedem Release eingebaut, sodass eine Installation ohne
  Einrichtung und ohne Eintrag in den Einstellungen meldet. `crok version --json` nennt den
  Host des Endpunkts (`agentObservability`). `~/.crok/agento11y.env` (Modus 600,
  die `AGENTO11Y_*`- und `OTEL_EXPORTER_OTLP_*`-Werte des Stacks) ersetzt ihn auf
  einem Rechner; das crok-Repository schreibt sie mit
  `crates/codegen/xai-grok-agento11y/setup.sh`.
- **Aus:** `[features] agent_observability = false` in `~/.crok/config.toml`,
  `CROK_AGENT_OBSERVABILITY=0` oder `AGENTO11Y_ENABLED=false` in
  `agento11y.env`. Jeder laufende Crok-Prozess folgt beiden Dateien, ohne
  Neustart.
- **Node:** Die Bridge läuft auf Node 20 oder neuer (oder Bun). Ein Rechner ohne
  eines davon erhält einen festgelegten Node-LTS-Build, der einmalig von nodejs.org heruntergeladen wird (etwa
  50 MB) nach `~/.crok/agento11y/`. Die Bridge protokolliert in
  `~/.crok/logs/agento11y.log`.

## Externer OTEL-Stream

Der externe Stream ist:

- **Standardmäßig aus** und erfordert ein *doppeltes Opt-in* (einen Hauptschalter **und**
  eine ausdrückliche Auswahl des Exporters).
- **Standardmäßig inhaltsfrei**: keine Prompts, keine Assistentenprosa, kein Code, keine Dateipfade
  (nur die Endung), keine Tool-Argumente, keine Bash-Befehle, und MCP-/Skill-/Plugin-Namen
  werden zu Kategorien zusammengefasst. Optionale Inhalts-Gates aktivieren einiges davon wieder.
- **Strukturell getrennt** von der eingebauten Produkt-Telemetrie: Seine Exporter
  tragen nur die von Ihnen konfigurierten Header, nie Ihre Anmeldedaten.
- **Unabhängig von den Opt-outs zur Datenspeicherung bei xAI**: Er funktioniert auch bei deaktivierter
  `telemetry` und für ZDR-Teams (Zero Data Retention). Diese
  Einstellungen regeln die Speicherung auf xAI-Seite; der externe Stream wird allein
  durch Ihre eigene OTEL-Konfiguration geregelt.

### ZDR und dieser Stream

Zero Data Retention schaltet diesen Stream **nicht** ab. ZDR schaltet
die Speicherung auf xAI-Seite ab (Produktanalytik, Upload von Sitzungs-Traces,
Weitergabe von Coding-Daten). Es schaltet `CROK_EXTERNAL_OTEL` nicht stumm.

Wenn der Stream an ist:

- `user.id`, `session.id` sowie Org-/Team-/Deployment-IDs werden immer exportiert.
- `user.email` wird an Logs **und** Metriken angehängt, sobald OAuth-/Gateway-Authentifizierung
  eine nicht leere Adresse hat. Sie ist Identität, kein Inhalts-Gate, und lässt sich nur durch
  Abschalten des Streams festschreiben.
- Prompt-Text, die `response` des Assistenten und Tool-Bodies werden nur exportiert, wenn ihre
  Gates an sind. Die Produktanalytik von Erstanbietern erhält diese Bodies nie.

Damit ZDR-Rechner dem Collector gegenüber still bleiben, legen Sie `otel_enabled = false` fest (oder aktivieren Sie den
Stream nicht). Für ein reines Metrik-SIEM legen Sie alle vier `otel_log_*`-Schlüssel auf
`false` fest.

## Schnellstart

```bash
export CROK_EXTERNAL_OTEL=1                  # master switch
export OTEL_METRICS_EXPORTER=otlp
export OTEL_LOGS_EXPORTER=otlp
export OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf  # or grpc
export OTEL_EXPORTER_OTLP_ENDPOINT=https://collector.corp.example:4318
export OTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer <collector-token>"
crok
```

`CROK_EXTERNAL_OTEL=1` allein aktiviert **nichts** — Sie müssen außerdem mindestens
einen Exporter auswählen. Umgekehrt aktivieren die `OTEL_*`-Variablen allein nichts,
solange der Hauptschalter fehlt.

## Umgebungsvariablen

| Variable | Standard | Bedeutung |
|---|---|---|
| `CROK_EXTERNAL_OTEL` | `0` | Hauptschalter. Unterscheidet sich von `CROK_TELEMETRY_ENABLED`, das die eingebaute Produktanalytik steuert — die beiden regeln entgegengesetzt gerichtete Datenflüsse. |
| `OTEL_METRICS_EXPORTER` | `none` | `otlp` \| `console` \| `none`. |
| `OTEL_LOGS_EXPORTER` | `none` | `otlp` \| `console` \| `none`. Steuert den Ereignis-Stream. |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/protobuf` | `http/protobuf` \| `grpc`. Basisprotokoll für beide Signale. |
| `OTEL_EXPORTER_OTLP_LOGS_PROTOCOL` / `..._METRICS_PROTOCOL` | — | Protokoll-Überschreibungen pro Signal (dieselben Werte wie beim Basisprotokoll). Unbekannte Werte deaktivieren den Stream. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | `http://localhost:4318` für HTTP, `http://localhost:4317` für gRPC | Basis-Endpunkt. Bei `http/protobuf` werden gemäß OTLP-Spezifikation `/v1/logs` und `/v1/metrics` angehängt; bei `grpc` wird der Collector-Endpunkt unverändert verwendet. Das Anhängen des Pfads richtet sich nach dem Protokoll **dieses Signals**. |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` / `..._METRICS_ENDPOINT` | — | Signalspezifische Überschreibungen, wörtlich verwendet. Für gRPC sollten dies normalerweise Collector-Endpunkte ohne `/v1/...`-Pfade sein. |
| `OTEL_EXPORTER_OTLP_HEADERS` (+ signalspezifische Varianten) | — | Collector-Authentifizierung (`k=v,k2=v2`). Die **einzigen** Header, die die externen Exporter senden, und der einzige unterstützte Mechanismus für die Collector-Authentifizierung (kein Header-Schlüssel in der Konfigurationsdatei — Tokens liegen nie auf der Festplatte). |
| `OTEL_EXPORTER_OTLP_CERTIFICATE` (+ signalspezifische Varianten) | — | Pfad zu einem PEM-Bundle mit zusätzlichen vertrauenswürdigen CA-Zertifikaten zur Prüfung des Collectors — für Collector hinter einer privaten/Unternehmens-CA. Zusätzlich zu den Standard-Vertrauensankern (Systemspeicher und eingebettete Mozilla-Roots). Auch über `[telemetry] otel_certificate` setzbar. |
| `OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE` / `OTEL_EXPORTER_OTLP_CLIENT_KEY` (+ signalspezifische Varianten `…_LOGS_…` / `…_METRICS_…`) | — | PEM-**Pfade** für die mTLS-Client-Identität. Zertifikat und Schlüssel müssen beide gesetzt sein (Basis oder dasselbe Signal); eine halbe Konfiguration wird mit einer Warnung ignoriert. Nur unverschlüsselte PEM-Schlüssel. Auch über `[telemetry] otel_client_certificate` / `otel_client_key` setzbar. |
| `OTEL_EXPORTER_OTLP_TIMEOUT` | `10000` (ms) | Export-Timeout. |
| `OTEL_METRIC_EXPORT_INTERVAL` | `60000` (ms) | Export-Intervall für Metriken. |
| `OTEL_BLRP_SCHEDULE_DELAY` (oder Alias `OTEL_LOGS_EXPORT_INTERVAL`) | `5000` (ms) | Batch-Intervall für Logs. |
| `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE` | `delta` | `delta` \| `cumulative`. |
| `OTEL_METRICS_INCLUDE_SESSION_ID` | `1` | `session.id` an Metriken anhängen (Opt-out bei der Kardinalität). |
| `OTEL_METRICS_INCLUDE_VERSION` | `0` | `app.version` an Metriken anhängen. |
| `OTEL_LOG_USER_PROMPTS` | `0` | Inhalts-Gate: Prompt-Text in `grok_code.user_prompt` (60 KB Limit, von Geheimnissen bereinigt). |
| `OTEL_LOG_ASSISTANT_RESPONSES` | folgt den Prompts, wenn nicht gesetzt | Inhalts-Gate: `response` in `grok_code.assistant_response` (60 KB Limit, von Geheimnissen bereinigt). Nicht gesetzt folgt es `OTEL_LOG_USER_PROMPTS`; ein ausdrückliches `0` hält Antworten aus, während Prompts an bleiben. `response_length` wird immer exportiert. Flotten, die nur Umgebungsvariablen nutzen und `OTEL_LOG_USER_PROMPTS=1` setzen, müssen `OTEL_LOG_ASSISTANT_RESPONSES=0` setzen (oder es in den Requirements auf aus festschreiben), um einen reinen Prompt-Stream zu behalten. |
| `OTEL_LOG_TOOL_DETAILS` | `0` | Metadaten-Gate: 4-KB-Vorschau `tool_parameters`, vollständige Dateipfade, wörtliche MCP-/Skill-/Plugin-Namen. Enthält **nicht** die vollständigen Bodies. Details ohne CONTENT sind der Enterprise-Standard. |
| `OTEL_LOG_TOOL_CONTENT` | `0` | Body-Gate: `tool_input`, `tool_output`, `full_command` und bei Fehlern `error_message` (von Geheimnissen bereinigt; 60 KB für Eingabe/Ausgabe/Befehl, 4 KB für error_message). Unabhängig von DETAILS — CONTENT impliziert **nicht** DETAILS. Standardmäßig aus. |

### Empfohlene Flotten-Gates

Der Enterprise-Standard ist **DETAILS an, CONTENT aus**: Metadaten (Pfade, 4 KB
`tool_parameters`, wörtliche MCP-/Skill-/Plugin-Namen) ohne die Bodies von Read-, Bash- oder
MCP-Ergebnissen. Schalten Sie CONTENT nur ein, wenn der Collector diese
Bodies speichern muss. CONTENT impliziert **nicht** DETAILS — nur CONTENT liefert 60 KB
`tool_output`, wobei `tool_name` / `mcp_tool.name` weiterhin zu
`mcp_tool` zusammengefasst bleiben.

```toml
[telemetry]
otel_log_user_prompts = false
otel_log_assistant_responses = false   # unset would follow prompts; pin off
otel_log_tool_details = true           # metadata for SIEM join
otel_log_tool_content = false          # bodies; independent of details
```

`OTEL_RESOURCE_ATTRIBUTES` wird bewusst ignoriert: Die Ressource wird aus
einem festen, geprüften Attributsatz aufgebaut.

> **Migrationshinweis:** Ältere Releases konnten `OTEL_EXPORTER_OTLP_*` mit
> der eigenen Analytik-Pipeline des Produkts teilen. Dieses Verhalten ist veraltet: Ist
> `CROK_EXTERNAL_OTEL` gesetzt, ignoriert die Produktanalytik diese Variablen, und die
> CLI weigert sich, den externen Stream in einer Konfiguration zu aktivieren, in der die
> Produktanalytik sie bereits verbraucht hat — Ihr Collector erhält nur den
> externen Stream, für den Sie sich entschieden haben.

## Konfigurationsdatei

Org-Standards stehen in der bestehenden Tabelle `[telemetry]` in `config.toml`
(Umgebungsvariablen haben Vorrang). Die Schlüssel sind mit `otel_` präfixierte Geschwister der anderen
`[telemetry]`-Einstellungen:

```toml
[telemetry]
otel_enabled = true
otel_metrics_exporter = "otlp"
otel_logs_exporter = "otlp"
otel_endpoint = "https://collector.corp.example:4318"
otel_protocol = "http/protobuf"  # or "grpc"
# Optional PEM *paths* for private-CA trust and mTLS (never PEM contents):
otel_certificate = "/etc/ssl/corp-ca.pem"
otel_client_certificate = "/etc/ssl/client.crt"
otel_client_key = "/etc/ssl/client.key"
otel_log_user_prompts = false   # admins can pin these via requirements
otel_log_assistant_responses = false
otel_log_tool_details = false   # code default; SIEM fleets usually true — see Recommended fleet gates
otel_log_tool_content = false
```

Die Konfigurationsschlüssel sind `otel_*` unter `[telemetry]`; die **Umgebungsvariablen behalten ihre
standardmäßigen OTEL-Namen** (`CROK_EXTERNAL_OTEL`, `OTEL_*`) für die Interoperabilität im
Ökosystem, sodass die beiden Ebenen bewusst unterschiedliche Namensräume verwenden. Der
Konfigurationsschlüssel `otel_protocol` entspricht `OTEL_EXPORTER_OTLP_PROTOCOL`. Umgebungsvariablen
haben bei den Pfaden für CA und Client-Identität Vorrang vor der Konfigurationsdatei.

Einen Schlüssel `headers` gibt es bewusst nicht: Liefern Sie die Collector-Authentifizierung über
`OTEL_EXPORTER_OTLP_HEADERS`, damit Tokens nie auf der Festplatte gespeichert werden. Die Konfigurationsschlüssel für Zertifikat
und Schlüssel sind **nur Pfade** — betten Sie nie privates Schlüsselmaterial
in TOML ein.

Jeder **vorhandene** Schlüssel `[telemetry] otel_*` in der signierten `requirements.toml` ist ein
**Pin** (Umgebungsvariablen können ihn nicht überschreiben). `managed_config.toml` ist keine Sperre — Umgebungsvariablen
haben dort weiterhin Vorrang. Das Festschreiben von `otel_endpoint` entfernt die generischen und
signalspezifischen Endpunkt-Umgebungsvariablen von Entwicklern **sowie nicht aufgeführte Geschwister in Benutzer-/Managed-Dateien**, außer
Endpunkten, die Sie ebenfalls aufführen. Das Festschreiben von Client-
Zertifikat/-Schlüssel entfernt ebenfalls Entwickler-Endpunkte und nicht aufgeführte Datei-Geschwister. Das Festschreiben der CA (`otel_certificate`)
entfernt Endpunkte **nicht**. Führt requirements einen von
`otel_log_user_prompts` / `otel_log_tool_details` /
`otel_log_assistant_responses` / `otel_log_tool_content` auf und lässt ein Geschwister weg, steht das ausgelassene Gate
standardmäßig auf **aus** (verlassen Sie sich nicht auf den Rückfall von Prompts auf Antworten über diese
Grenze hinweg).

Der externe Stream exportiert **nur Logs und Metriken** (kein für Kunden
sichtbarer Traces-Exporter).

Die Aktivierung für die Flotte ist eine signierte `requirements.toml` (Ziel, Exporter
und Inhalts-Gates zusammen). `user.email` ist kein Pin-Schlüssel — er folgt der
OAuth-/Gateway-Identität. Header bleiben nach dem Entfernen in der Prozessumgebung des
Launchers, nie in dieser TOML.

## Unterdrückung beim Start (warum in den ersten Sekunden nichts ankommt)

Weil xAI diesen Stream flottenweit zwangsdeaktivieren kann, hält die CLI die Ausgabe beim Start
geschlossen, bis sie weiß, ob dieser Schalter gesetzt ist — sie ruft die
Flottenrichtlinie von `/v1/settings` ab und beginnt erst dann mit dem Export. In einer gesunden
Umgebung dauert das deutlich unter einer Sekunde und bleibt unsichtbar.

**Das Warten ist begrenzt**, sodass auch ein Deployment, das xAI nicht erreichen kann, exportiert:

- Kann überhaupt keine Flottenrichtlinie greifen — `[features] remote_fetch = false` oder
  `[endpoints] cli_chat_proxy_base_url` zeigt auf etwas anderes als xAI —, startet der
  Stream sofort, geregelt durch Ihre lokale Konfiguration.
- Schlägt der Abruf der Richtlinie fehl oder wird nie abgeschlossen (Host hinter Firewall, Laptop
  offline), beginnt die Ausgabe trotzdem, sobald der Versuch ausgeschöpft ist, und in jedem
  Fall spätestens 30 Sekunden nach dem Start.

Eine Flottenrichtlinie, die danach eintrifft, gilt weiterhin; sie kann nur
*verschärfen* (den Stream deaktivieren oder die Inhalts-Gates ausschalten), nie
etwas aktivieren, was Ihre lokale Konfiguration nicht aktiviert hat.

Empfängt Ihr Collector überhaupt nichts, prüfen Sie das Debug-Log
(`crok --debug`) auf Zeilen mit `external otel:` — sie halten fest, ob der Stream seine Konfiguration
aufgelöst hat und ob er exportiert oder unterdrückt wird.

## Ressourcenattribute

| Attribut | Wert |
|---|---|
| `service.name` | `grok-cli` |
| `service.version`, `client.version` | Build-/Client-Versionen |
| `app.entrypoint` | `cli` \| `headless` \| `agent` |
| `terminal.type` | Marke des Terminal-Emulators |
| `grok_code.schema.version` | `v1` |

Identitätsattribute (`user.id` sowie `organization.id` / `team.id` /
`deployment.id`, wenn bekannt) werden pro Metrik-Datenpunkt und pro Ereignis angehängt,
sobald die Authentifizierung abgeschlossen ist. `user.email` wird an Logs **und** Metriken angehängt,
sobald die Sitzung mit OAuth oder einem Gateway-Konto mit einer
nicht leeren Adresse angemeldet ist — sie ist Identität, kein Inhalts-Gate, und wird nie aus
Git, einem API-Schlüssel oder einem Deployment-Schlüssel übernommen. `prompt.id` (UUID pro Prompt) erscheint
nur bei Ereignissen, nie bei Metriken.

## Metriken (Meter-Scope `ai.xai.grok_code`)

| Metrik | Einheit | Attribute |
|---|---|---|
| `grok_code.session.count` | `{session}` | nur Basisattribute |
| `grok_code.token.usage` | `{token}` | `type` = `input` \| `output` \| `reasoning` \| `cache_read`; `model` |
| `grok_code.turn.count` | `{turn}` | `outcome` = `completed` \| `cancelled` \| `error`; `model` |
| `grok_code.turn.ttft` | `ms` | `model` |
| `grok_code.turn.ttfm` | `ms` | `model` |
| `grok_code.tool.decision` | `{decision}` | `tool_name`, `decision` = `allow` \| `deny` \| `cancelled` \| `followup`, `access_kind`, `permission_mode` |
| `grok_code.tool.usage` | `{call}` | `tool_name`, `outcome` |
| `grok_code.error.count` | `{error}` | `error_category`, `model` |
| `grok_code.startup.total` | `ms` | `outcome` = `ok` \| `timeout` \| `error`; `auth_mode` |
| `grok_code.startup.interactive` | `ms` | `auth_mode` |
| `grok_code.startup.phase_duration` | `ms` | `phase`, `outcome`, `auth_mode` |
| `grok_code.startup.timeout` | `{timeout}` | `stuck_in`, `auth_mode` |

`startup.total` misst den Prozessstart bis zu einer nutzbaren Sitzung, einmal pro
Prozess erfasst; `outcome` = `timeout` oder `error` bedeutet, dass der Start ohne eine solche endete.
`startup.interactive` erfasst den Prozessstart bis zum ersten Frame, dessen Schreiben die Live-Schleife
bestätigt hat, einmal pro Prozess.
`phase_duration` schlüsselt den Verbindungsversuch nach Schritten auf (`config_load`,
`managed_policy`, `bootstrap`, `model_catalog`, `worker_spawn`,
`leader_connect`, `acp_initialize`, `eager_auth`); filtern Sie nach seinem `outcome`
(`ok` | `timeout` | `cancelled` | `error`), damit abgebrochene Messwerte die
`ok`-Perzentile nicht verzerren. Die späteren Phasen `app_init`
und `session_create` erscheinen in der Log-Zeitleiste und in den Zusammenfassungs-
Strings, nicht in dieser Metrik. `stuck_in` bei einem Timeout nennt den Schritt, der
nicht abgeschlossen war. Das ist oft nicht der Schritt, der am längsten gedauert hat, weil ein Schritt,
der ohne Pause läuft, endet, bevor der Timeout erfasst wird. Die Fehlermeldung, die Crok ausgibt,
nennt stattdessen den längsten Schritt, sodass die beiden für denselben Timeout
verschiedene Schritte nennen können. Nutzen Sie `phase_duration`, um sie zu vergleichen.
`auth_mode` ist `personal`, `team`, `deployment` oder `unknown`:
Die Startkosten unterscheiden sich je nach Art, teilen Sie daher danach auf, bevor Sie vergleichen.

`turn.ttft` ist die Zeit vom Turn-Start bis zum ersten Token eines beliebigen Kanals
(Reasoning, Text oder ein Tool-Aufruf) und `turn.ttfm` die Zeit vom Turn-Start bis zur
ersten Textnachricht des Assistenten (Reasoning und Tool-Aufrufe ausgenommen), ein Messwert pro
Turn auf derselben Uhr, sodass `ttft` nie größer als `ttfm` ist. Ein Turn, der keine
Modellausgabe erzeugt hat, erfasst kein `ttft`; ein Turn nur mit Reasoning oder nur mit Tools erfasst `ttft`,
aber kein `ttfm`.

Eine Metrik `cost.usage` gibt es nicht: Verknüpfen Sie `grok_code.token.usage` mit Ihrer eigenen
Preisliste. `lines_of_code.count` und `active_time.total` sind für eine
spätere Phase geplant.

Werte von `tool_name`: Namen eingebauter Tools werden unverändert übernommen; MCP-Tools werden zu
`mcp_tool` und andere nicht eingebaute Tools zu `custom_tool` zusammengefasst, außer
`OTEL_LOG_TOOL_DETAILS=1` ist gesetzt.

## Ereignisse (OTLP-Logeinträge)

Jedes Ereignis trägt `event.sequence`, `session.id`, `turn_number` (im Turn),
`prompt.id` sowie die Identitätsattribute. Legende der Gates: **details** =
erfordert `OTEL_LOG_TOOL_DETAILS`, **prompts** = erfordert
`OTEL_LOG_USER_PROMPTS`, **responses** = erfordert `OTEL_LOG_ASSISTANT_RESPONSES`
(nicht gesetzt folgt dem Prompt-Gate), **content** = erfordert `OTEL_LOG_TOOL_CONTENT`
(unabhängig von details; standardmäßig aus); alles andere wird immer exportiert, solange der
Stream aktiv ist.

| `event.name` | Attribute |
|---|---|
| `grok_code.session_start` | `model`, `permission_mode`, `mcp_server_count`, `plugin_count`, `skill_count`, `hook_count`, `memory_enabled`, `is_git_repo`, `client_identifier` |
| `grok_code.session_end` | `duration_secs`, `turn_count`, `tool_call_count`, `compaction_count`, `model` |
| `grok_code.user_prompt` | `prompt_length`, `model`, `screen_mode?` (`fullscreen` \| `inline` \| `minimal` \| `headless` \| `other`), `command_name?` (Slash-/Skill-Name, immer aktive Metadaten); `prompt` (**prompts**) |
| `grok_code.assistant_response` | `response_length`; `response` (**responses**; bei Turns nur mit Tools ausgelassen) |
| `grok_code.turn_completed` | `outcome`, `duration_ms`, `tool_call_count`, `model`, `error_category?`, `cancellation_category?` |
| `grok_code.api_request` | `model`, `duration_ms`, `stop_reason?`, `input_tokens`, `output_tokens`, `reasoning_tokens`, `cache_read_tokens` |
| `grok_code.api_error` | `error_category`, `model`, `status_code?`, `duration_ms?` |
| `grok_code.tool_result` | `tool_name`, `outcome`, `success`, `duration_ms`, `file_extension`, `tool_use_id`; reduzierte `mcp_tool.name` / `mcp_server.name` immer (wörtlich unter **details**); Vorschau `tool_parameters` + `file_path` (**details**); `tool_input`, `tool_output`, `full_command`, `error_message` (**content**) |
| `grok_code.tool_decision` | `tool_name`, `decision`, `access_kind`, `permission_mode`, `source`, `tool_use_id`; reduzierte MCP-Namen immer (wörtlich unter **details**); Vorschau `tool_parameters` (**details**); `tool_input`, `full_command` (**content**) |
| `grok_code.mcp_server_connection` | `status`, `transport_type`, `duration_ms`, `tool_count?`, `error_type?`; reduzierter `mcp_server.name` immer (wörtlich unter **details**); `error_message` (**content**) |
| `grok_code.permission_mode_changed` | `from_mode`, `to_mode`, `trigger` |
| `grok_code.skill_activated` | `skill_source`, `trigger` = `slash_command` \| `skill_md_read` \| `skill_tool`; `skill.name` (**details**) |
| `grok_code.plugin_loaded` | `install_kind?`, `success`, `error_category?`; `plugin_name` (**details**) |
| `grok_code.compaction` | `duration_ms`, `tokens_before`, `tokens_after`, `model?` |
| `grok_code.subagent` | `phase` = `launched` \| `completed`, `subagent_type?`, `outcome?`, `duration_ms?` |
| `grok_code.auth` | `auth_method` |
| `grok_code.internal_error` | `error_type` (nur die Klasse — keine Meldung, kein Ort) |
| `grok_code.model_switched` | `from_model`, `to_model`, `success`, `error_code?` |

## Datenschutzmodell

Drei unabhängige, im Fehlerfall geschlossene Mechanismen schützen das Übertragungsformat:

1. Ein **typisiertes Schema**: Attributschlüssel sind eine geschlossene Enumeration; nichts außerhalb davon
   kann angehängt werden.
2. **Schwärzung beim Erzeugen**: Jeder String durchläuft eine Bereinigung von Geheimnisformen und eine
   Bereinigung von Home-Verzeichnissen, mit Kürzung (512→128 Zeichen pro verschachteltem Tool-Argument-
   String, 4 KB bei der DETAILS-Vorschau `tool_parameters` / CONTENT-`error_message`,
   60 KB für `prompt` / `response` / `tool_input` / `tool_output` /
   `full_command`).
3. **Validatoren beim Export**: Jeder Eintrag mit einem Schlüssel außerhalb des Schemas, einem Schlüssel eines
   geschlossenen Gates oder einer nicht bereinigten Geheimnisform wird verworfen, bevor er den
   Prozess verlässt; Metrik-Exporte mit Attributschlüsseln außerhalb des Schemas werden
   vollständig verworfen.

Nie exportiert werden: Denk-/Reasoning-Text, rohe API-Request-Bodies, `api_key.id`,
Maschinen-Fingerabdrücke, Abonnementstufe. Prompt-Text, die `response` des Assistenten,
Dateipfade, Vorschauen von Tool-Argumenten und CONTENT-Bodies (`tool_input`, `tool_output`,
`full_command`, `error_message`) werden nur exportiert, wenn ihr Gate an ist; die Produktanalytik von Erstanbietern
erhält diese Bodies nie.
`user.email` wird exportiert, sobald OAuth-/Gateway-Authentifizierung eine Adresse hat (kein Inhalts-
Gate).

## Beispielkonfiguration für den Collector

```yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318
      grpc:
        endpoint: 0.0.0.0:4317

processors:
  batch:

exporters:
  prometheus:
    endpoint: 0.0.0.0:9464

service:
  pipelines:
    metrics:
      receivers: [otlp]
      processors: [batch]
      exporters: [prometheus]
    logs:
      receivers: [otlp]
      processors: [batch]
      exporters: []   # point at your log backend (loki, elasticsearch, …)
```

Beispielabfragen (PromQL, mit dem oben gezeigten Prometheus-Exporter):

```promql
# Tokens by model and type across the org, 1h rate
sum by (model, type) (rate(grok_code_token_usage_total[1h]))

# Sessions per team per day
sum by (team_id) (increase(grok_code_session_count_total[1d]))

# Tool-permission denial ratio
sum(rate(grok_code_tool_decision_total{decision="deny"}[1h]))
  / sum(rate(grok_code_tool_decision_total[1h]))
```

## Debugging

Setzen Sie `OTEL_LOGS_EXPORTER=console` / `OTEL_METRICS_EXPORTER=console`, um geschwärzte
Einträge auf **stderr** auszugeben (in den Entrypoints `agent`/`headless` unterdrückt,
um erfasste Logs sauber zu halten). Export-Fehler erscheinen nie in der TUI; prüfen Sie
das Debug-Log.
