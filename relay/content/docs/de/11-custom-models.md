# Eigene Modelle

Crok verbindet sich mit eigenen Modell-Endpunkten für alternative Anbieter, selbst gehostete Modelle und zum Überschreiben eingebauter Einstellungen. Dieser Leitfaden erklärt, wie Sie Modelle auswählen, Endpunkte konfigurieren und Drittanbieter einbinden.

## OpenRouter-Modellerkennung

Nach `crok login openrouter` oder wenn `OPENROUTER_API_KEY` gesetzt ist, ruft Crok beim Start den öffentlichen Modellkatalog von OpenRouter ab, wenn sein Cache älter als eine Stunde ist. Laufende Agents prüfen stündlich und aktualisieren die Auswahl `/model` automatisch. Neu veröffentlichte Modelle erscheinen ohne Software-Update. Der zuletzt erfolgreiche Katalog bleibt bei Netzwerkausfällen in `~/.crok/openrouter-models.json` erhalten; Zugangsdaten werden nie in diesem Cache gespeichert. `[features] remote_fetch = false` deaktiviert die automatische Aktualisierung über das Netzwerk.

```bash
crok models             # list available models
crok models --refresh   # request a refresh immediately
crok --model openrouter/<provider>/<model>
```

OpenRouter-Modell-IDs in der Auswahl haben das Präfix `openrouter/`; Anfragen verwenden den ursprünglichen Slug aus Anbieter/Modell. Alle Chat-Modelle mit Textausgabe sind enthalten, auch solche ohne Tool-Unterstützung. Modelle ohne Tools können Prompts beantworten, aber keine Coding-Aktionen ausführen. Reine Bild-, reine Audio-, Embedding- und andere Nicht-Chat-Modelle liegen außerhalb der Text-Konversationsschnittstelle dieses Coding-Agents.

Die Katalog-Metadaten liefern Kontextgrenzen, Ausgabegrenzen und Fähigkeiten. Benutzer-Überschreibungen `[model.*]` haben Vorrang vor der Erkennung. So wählen Sie einen Standard:

```toml
[models]
default = "openrouter/anthropic/claude-sonnet-4.6"
```

Die eingebauten Anbieter-IDs `openrouter`, `openai-codex`, `anthropic`, `deepseek`, `meta`, `glm` und `glm-cn` funktionieren auch mit eigenen Aliasen, einschließlich neuer Modell-Slugs:

```toml
[model.my-router-model]
model_provider = "openrouter"
model = "anthropic/claude-sonnet-4.6"
context_window = 1000000

[model.my-codex]
model_provider = "openai-codex"
model = "gpt-6-astra"
context_window = 272000
```

Diese erben Endpunkt, Protokoll und gespeicherte Zugangsdaten des Anbieters. Optionale Einstellungen `[model_providers.openrouter]` gelten für erkannte Modelle ebenso wie für Aliase. Ausdrückliche API-Schlüssel bzw. Umgebungsschlüssel des Modells behalten den Vorrang. Das Ändern des Endpunkts eines eingebauten Anbieters erfordert ausdrückliche Zugangsdaten für diesen Endpunkt; gespeicherte Anbieter-Zugangsdaten sind auf die kanonische Anbieter-URL beschränkt.

### Ausgabegrenzen bei OpenRouter

Der Katalog von OpenRouter listet, wie viel Ausgabe jedes Modell annimmt, und Crok fordert genau so viel an, bis zu 131.072 Tokens pro Antwort. Der aufgeführte Wert ist nicht immer das, was der Anbieter des Modells akzeptiert. Lehnt ein Anbieter eine Anfrage ab, weil sie zu viel Ausgabe verlangt, liest Crok die Grenze aus der Ablehnung, sendet die Anfrage damit erneut und merkt sie sich 30 Tage lang in `~/.crok/learned-output-limits.json`, sodass ein neu gelistetes Modell weiterarbeitet, auch wenn sein Eintrag falsch ist. Löschen Sie diese Datei, damit Crok das Gelernte vergisst.

Um die Grenze selbst zu wählen, legen Sie sie am Modell fest. Ein so gesetzter Wert wird wie geschrieben gesendet, auch über 131.072, jedoch nie über eine Grenze, die der Anbieter abgelehnt hat:

```toml
[model."openrouter/minimax/minimax-m4"]
max_completion_tokens = 262144
```

Implementierungsreferenzen: [OpenRouter OAuth PKCE](https://openrouter.ai/docs/guides/overview/auth/oauth), [OpenRouter-Modellkatalog](https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties), [Pi Codex OAuth](https://github.com/badlogic/pi-mono/blob/main/packages/ai/src/auth/oauth/openai-codex.ts) und [Codex-Authentifizierung](https://developers.openai.com/codex/auth/).

---

## Standardmodelle

Die Modelle von Crok stammen von dem Anbieter, bei dem Sie sich anmelden: `crok login openai-codex` fügt die Modelle des Codex-Abonnements hinzu (`openai-codex/...`), `crok login openrouter` oder `OPENROUTER_API_KEY` fügt den OpenRouter-Katalog hinzu (`openrouter/...`, einschließlich Grok-Modellen unter `openrouter/x-ai/...`), `crok login deepseek` oder `DEEPSEEK_API_KEY` fügt die Modelle Ihres DeepSeek-Kontos hinzu (`deepseek/...`, bei der Anmeldung und danach stündlich abgerufen; `crok models --refresh` ruft sie sofort ab), `crok login glm` oder `crok login glm-cn` fügt die Modelle des GLM Coding Plans hinzu (`glm/glm-5.3`, `glm/glm-5.3-flash` oder dieselben unter `glm-cn/`), `crok login anthropic` oder `ANTHROPIC_API_KEY` fügt die Modelle Ihres Claude-API-Kontos hinzu (`anthropic/...`, bei der Anmeldung und danach stündlich abgerufen) und `crok login meta` oder `META_API_KEY` fügt die Modelle der Meta Model API hinzu (`meta/...`, bei der Anmeldung und danach stündlich abgerufen). Ein Modell, das ein Anbieter später veröffentlicht, lässt sich sofort über seine präfixierte ID nutzen, zum Beispiel `crok --model glm/<new-model>`. Modelle, die über `XAI_API_KEY` bereitgestellt werden, etwa `grok-4.5`, sind ausgeblendet, sofern dieser Schlüssel nicht gesetzt ist. Legen Sie `[models] default` fest, um das Modell zu wählen, mit dem neue Sitzungen starten.

Alle verfügbaren Modelle auflisten:

```bash
crok models
```

---

## Ein Modell auswählen

### CLI-Flag

```bash
crok -p "Hello" -m grok-4.6
```

### Slash-Befehl

Wechseln Sie in der TUI die Modelle während einer Sitzung:

```
/model grok-4.6
```

Oder verwenden Sie den Alias:

```
/m grok-4.6
```

### Modellauswahl (Ctrl+M)

Drücken Sie `Ctrl+M` im Scrollback-Bereich, um die Modellauswahl zu öffnen. Sie listet alle verfügbaren Modelle, eingebaute wie eigene, und lässt Sie mit einem einzigen Tastendruck wechseln. Bei fokussiertem Prompt schaltet `Ctrl+M` stattdessen die mehrzeilige Eingabe um -- verwenden Sie `/model`, um zu wechseln, ohne den Prompt zu verlassen.

### Flotten-Allowlist (`requirements.toml`)

Enterprise-Hosts können die **wählbare** Menge — nicht nur den Standard — in der signierten `requirements.toml` festschreiben. Diese Liste **ersetzt** jedes `allowed_models` des Benutzers (es ist keine Vereinigung), sodass `/model`, `Ctrl+M` und `-m` keine Modelle außerhalb davon anbieten können.

```toml
[models]
default = "grok-4.5"
allowed_models = ["grok-4.5", "grok-4*"]
```

Ein Flotten-Pin trifft die **Modell-ID** (nicht einen vom Benutzer gewählten Katalogschlüssel), sodass ein lokaler Eintrag `[model.<name>]` die Menge nicht erweitern kann. `allowed_models` in der Benutzerkonfiguration trifft weiterhin Katalogschlüssel oder Modell-ID. Lassen Sie den Schlüssel weg, damit die Benutzerkonfiguration gilt. Ein leeres Array ist uneingeschränkt. Ein vorhandener, aber unlesbarer Pin schließt im Fehlerfall (nichts ist wählbar). Ein Standard oder `-m`-Wert außerhalb der festgelegten Menge wird abgelehnt, sobald der Modellkatalog abgerufen ist — wenden Sie sich an Ihren Administrator; die Liste ist für Benutzer nicht bearbeitbar.

### Standard in der Konfiguration

Legen Sie einen dauerhaften Standard in `~/.crok/config.toml` fest:

```toml
[models]
default = "grok-4.5"
```

---

## Unterstützte API-Backends

Setzen Sie `api_backend` in Ihrer `[model.*]`-Konfiguration, um zu wählen, welches Protokoll das Modell verwendet:

| Wert | API | Standard |
|-------|-----|---------|
| `"chat_completions"` | OpenAI Chat Completions (`/v1/chat/completions`) | Ja |
| `"responses"` | OpenAI Responses (`/v1/responses`) | |
| `"messages"` | Anthropic Messages (`/v1/messages`) | |
| `"openrouter"` | OpenRouter Chat Completions mit anbieterspezifischer Reasoning-Unterstützung | |
| `"openai_codex"` | ChatGPT-Codex-Abonnement, Responses | |
| `"deepseek"` | DeepSeek Chat Completions: Das Denken wird pro Anfrage umgeschaltet, und früheres Reasoning wird über eine Tool-Schleife zurückgesendet | |
| `"glm"` | Zhipu GLM Chat Completions, wie der GLM Coding Plan sie bereitstellt: Reasoning ist immer an, und Tool-Aufrufe werden gestreamt | |
| `"meta"` | Meta Model API Chat Completions: Reasoning ist immer an, native JSON-Schemas bleiben erhalten, und ein erzwungener Tool-Aufruf wird zu `auto` | |

Lassen Sie `api_backend` weg, verwendet Crok das Backend des konfigurierten Anbieters oder `chat_completions` für ein eigenständiges eigenes Modell.

Um anbieterspezifische Authentifizierungs- oder Versions-Header zu senden -- zum Beispiel `x-api-key` von Anthropic --, verwenden Sie das unten beschriebene Feld `extra_headers`. Crok sendet diese Header unverändert mit jeder Anfrage an den Endpunkt.

---

## Eigene Modelle konfigurieren

Fügen Sie eigene Modell-Endpunkte in `~/.crok/config.toml` in Abschnitten `[model.<name>]` hinzu:

```toml
[model.my-model]
model = "model-id"                        # Model identifier sent to the API
base_url = "https://api.example.com/v1"   # OpenAI-compatible endpoint
name = "Display Name"                     # Shown in the model picker
description = "Model description"          # Optional description
api_key = "sk-..."                        # API key for this provider (optional)
env_key = "XAI_API_KEY"                   # Env var holding the API key (optional; string or array)
api_backend = "chat_completions"          # See the backend table above
reasoning_summary = "concise"             # Responses API only: "none", "auto", "concise", or "detailed"
temperature = 0.7                         # Sampling temperature
top_p = 0.95                              # Nucleus sampling parameter
max_completion_tokens = 8192              # Maximum tokens per response
context_window = 128000                   # Total context window in tokens
extra_headers = { "x-api-key" = "sk-..." } # Extra request headers, sent verbatim (optional)
query_params = { api-version = "2026-07-22" } # Query params appended to every request URL (optional)
env_http_headers = { "X-Tenant" = "TENANT_TOKEN" }    # Headers from env vars, resolved at client build (optional)
```

### Auflösung der Zugangsdaten

Crok löst den API-Schlüssel in dieser Reihenfolge auf:

1. Das Feld `api_key` in der Modellkonfiguration
2. Die durch `env_key` benannte(n) Umgebungsvariable(n) — ein einzelner String oder ein Array von Namen. Der erste gesetzte, nicht leere Wert gewinnt (zum Beispiel `env_key = ["ANTHROPIC_AUTH_TOKEN", "LC_ANTHROPIC_AUTH_TOKEN"]` für die SSH-Weiterleitung von `LC_*`)
3. Die Zugangsdaten des angemeldeten Anbieters (aus `crok login <provider>` oder dem Umgebungsschlüssel des Anbieters), für ein Anbieter-Modell ohne eigenes `api_key`/`env_key`. Sie werden nur an den eigenen Endpunkt dieses Anbieters gesendet: Ein Anbieter-Modell, dessen `base_url` oder `api_backend` geändert wurde, erhält keine Zugangsdaten
4. Die Umgebungsvariable `XAI_API_KEY` (globaler Fallback; Crok akzeptiert aus Gründen der Abwärtskompatibilität auch `CROK_CODE_XAI_API_KEY`)

### Kontextfenster

Der Wert `context_window` sagt Crok, wann die automatische Kompaktierung ausgelöst wird. Überschreiben Sie ein bekanntes Modell, erbt Crok dessen Kontextfenster. Definieren Sie ein neues Modell und lassen `context_window` weg, verwendet Crok standardmäßig 200.000 Tokens; legen Sie ihn daher ausdrücklich passend zu Ihrem Anbieter fest.

### Grenze der Anfragegröße

`max_request_bytes` ist der größte Anfrage-Body, den Ihr Endpunkt akzeptiert. Crok entfernt ältere Inline-Bilder aus der Konversation, um darunter zu bleiben, sodass eine Sitzung mit vielen Screenshots weiterläuft, statt abgelehnt zu werden. Lassen Sie ihn weg, wählt Crok den Standard für das `api_backend`: 30 MB für `messages` und 50 MiB für `chat_completions` und `responses`. Setzen Sie ihn nur, wenn Ihr Host eine andere Obergrenze durchsetzt.

Die Obergrenze ist eine Eigenschaft des Endpunkts, daher funktioniert sie auch in einem gemeinsamen Block `[model_providers.<id>]`, in dem jedes Modell, das auf diesen Anbieter zeigt, sie erbt; ein `max_request_bytes` am Modell selbst überschreibt den Wert des Anbieters.

```toml
[model_providers.messages-gateway]
base_url = "https://gateway.example/v1"
api_backend = "messages"
max_request_bytes = 25000000   # every model on this provider inherits it

[model.claude-sonnet]
model = "claude-sonnet"
model_provider = "messages-gateway"   # inherits 25 MB

[model.claude-opus]
model = "claude-opus"
model_provider = "messages-gateway"
max_request_bytes = 20000000   # per-model override
```

### Globale Standard-Header

Um dieselben Header auf *jedes* Modell im Katalog anzuwenden -- eingebaut, von `/v1/models` vorab abgerufen oder eigen --, legen Sie sie einmal im globalen Abschnitt `[models]` fest, statt sie pro Modell zu wiederholen:

```toml
[models]
extra_headers = { "X-Request-Tags" = "team=example,env=prod" }
```

Diese dienen als Basis für die Inferenz-Anfragen jedes Modells. Ein Eintrag `[model.<id>].extra_headers` pro Modell überschreibt den globalen Standard **pro Schlüssel** (ohne Beachtung der Groß-/Kleinschreibung verglichen): Ein am Modell gesetzter Schlüssel gewinnt, während rein globale Schlüssel von diesem Modell weiterhin geerbt werden. Wie das Feld pro Modell begleiten sie die Inferenz-Aufrufe dieses Modells -- nicht aber separate Dienste wie die Bild- oder Videogenerierung --, was sie praktisch für Attributions-Tags macht (zum Beispiel zur Kostenverfolgung), ohne sie erneut zu deklarieren, wann immer ein neues Modell erscheint.

### Globale Standardwerte

Einige gängige Einstellungen pro Modell lassen sich auch einmal unter `[models]` als Standard für *jedes* Modell festlegen. Ein Wert pro Modell `[model.<id>]` gewinnt immer; der globale füllt nur dort auf, wo ein Modell (oder die Modellliste des Servers) das Feld nicht gesetzt hat:

```toml
[models]
temperature                 = 0.7
top_p                       = 0.95
max_completion_tokens       = 8192
max_retries                 = 8
rate_limit_retry_threshold  = 4
inference_idle_timeout_secs = 600
subagent_rate_limit_max_attempts = 8
stream_tool_calls           = true
```

Das ist ein kleiner, fester Satz umgebungsweiter Schalter. Einstellungen, die ein bestimmtes Modell identifizieren (`model`, `base_url`, `api_key`, `context_window`, ...), lassen sich so nicht als Standard festlegen, und einige Einstellungen mit eigener dedizierter Konfiguration -- die automatische Kompaktierung (`[session]`), das Label des System-Prompts (`[agent]`) und der Reasoning-Aufwand (`[models].default_reasoning_effort`) -- behalten ihr bisheriges Zuhause.

`rate_limit_retry_threshold` und `subagent_rate_limit_max_attempts` wählen unterschiedliche 429-Wiederholungspfade für Subagents. Das Konfigurieren von `rate_limit_retry_threshold` bewirkt, dass der Sampler diese Wiederholungen übernimmt, und deaktiviert die separate Warteschleife der Subagents, einschließlich ihres kumulativen Wartebudgets von 150 Sekunden und der Warte-Telemetrie. `subagent_rate_limit_max_attempts` gilt nur, wenn der Schwellenwert des Samplers nicht gesetzt ist.

> **Hinweis zu `stream_tool_calls`:** Dieses beeinflusst die *Form* der Anfrage, nicht nur das Sampling. Einige Endpunkte (manche BYOK-Anbieter) erwarten, dass es ungesetzt bleibt; verursacht ein globales `stream_tool_calls = true` bei einem solchen Modell Probleme, nehmen Sie dieses Modell mit `stream_tool_calls = false` in seinem Block `[model.<id>]` davon aus.

### Query-Parameter der Anfrage

Manche Gateways routen oder versionieren über den Query-String. `query_params` hängt prozentkodierte Query-Parameter an jede Anfrage an, die Crok für ein Modell stellt. Zum Beispiel ein Gateway, das auf diese Weise eine API-Version wählt:

```toml
[model.my-gateway]
model = "my-model"
base_url = "https://gateway.example/v1"
api_backend = "responses"
env_key = "GATEWAY_API_KEY"
query_params = { api-version = "2026-07-22" }
```

Ein Schlüssel, der auch im Query-String der `base_url` vorkommt, wird überschrieben (der letzte Wert gewinnt), statt doppelt zu erscheinen. Query-Parameter werden in der Sitzung gespeichert, legen Sie also keine Geheimnisse darin ab: Nutzen Sie `env_http_headers` für ein Geheimnis.

### Header aus Umgebungsvariablen

`env_http_headers` ordnet einem Anfrage-Header den Namen einer Umgebungsvariablen zu, die seinen Wert liefert, sodass ein Geheimnis pro Anfrage nie in `config.toml` geschrieben werden muss:

```toml
[model.gateway]
model = "my-model"
base_url = "https://gateway.example/v1"
env_http_headers = { "X-Tenant-Token" = "GATEWAY_TENANT_TOKEN" }
```

Crok liest jede Variable, wenn es den Client für eine Sitzung aufbaut, und setzt den Wert nur in die Anfrage-Header, nie auf die Festplatte. Ein Header wird übersprungen, wenn seine Variable nicht gesetzt oder leer ist, und ein aufgelöster Wert überschreibt einen Eintrag `extra_headers` mit demselben Namen. Verwenden Sie `extra_headers` für einen statischen Wert und `env_http_headers` für einen, der aus der Umgebung kommt.

Beide Felder funktionieren auch in einem gemeinsamen Block `[model_providers.<id>]`. Ein Modell, das mit `model_provider = "<id>"` auf einen Anbieter zeigt, erbt dessen `query_params` und `env_http_headers`, wenn es selbst keine setzt, so wie `extra_headers` geerbt wird.

### Modellhinweis

`notice` zeigt eine Nachricht über dem Prompt, solange das Modell ausgewählt ist. Das Banner lässt sich nicht schließen. Es verschwindet, wenn Sie zu einem Modell ohne Hinweis wechseln.

```toml
[model.legacy]
model = "legacy-model"
base_url = "https://gateway.example/v1"
notice = { severity = "warning", text = "This model is deprecated on Oct 15. Switch to grok-4.6.", label = "deprecated" }
```

`severity` legt die Bannerfarbe fest und ist `info`, `warning` oder `critical`. Standard ist `info`. `text` ist erforderlich, und langer Text wird umbrochen. `label` ist ein optionales kurzes Etikett, das vor dem Text angezeigt wird. Ein Endpunkt für eigene Modelle kann dasselbe Objekt als `notice` oder `_meta.notice` an einem Modelleintrag senden. Um einen Hinweis zu entfernen, den ein eingebautes oder Remote-Modell trägt, setzen Sie `notice = { text = "" }`.

---

## Eingebaute Modelle überschreiben

Sie können einzelne Felder eingebauter Modelle überschreiben, ohne alles neu zu definieren. Geben Sie nur die Felder an, die Sie ändern möchten:

```toml
# Override only the API key for a default model
[model.grok-4.6]
api_key = "my-api-key"

# Override temperature and add a custom API key
[model.grok-4.6]
temperature = 0.5
api_key = "sk-custom"
```

Überschreiben Sie ein eingebautes Modell, beginnt Crok mit der Standardkonfiguration (einschließlich der korrekten `base_url`) und wendet dann nur die von Ihnen angegebenen Felder an. Nicht angegebene Felder erben vom Standard.

### Prioritätsreihenfolge

1. Ihre Konfiguration (`[model.*]`) -- höchste Priorität
2. Vorab abgerufene Modelle von Remote-`/v1/models`
3. Fest einprogrammierte Standardwerte -- niedrigste Priorität

---

## Anbieter-Beispiele

### Anthropic (Claude)

Für die Claude-API selbst melden Sie sich an, statt einen Eintrag zu schreiben: `crok login anthropic` (oder `ANTHROPIC_API_KEY`) fügt jedes Modell Ihres Kontos unter `anthropic/...` hinzu, mit dem Schlüssel in dem Header, den Anthropic erwartet, und Anfragen, die für den Prompt-Cache geformt sind. Siehe [Authentifizierung](02-authentication.md#anthropic-claude-api).

Ein Eintrag `[model.*]` ist für ein Gateway oder einen anderen Dienst, der das Anthropic-Messages-Protokoll spricht:

```toml
[model.claude-gateway]
model = "claude-opus-5-5"
base_url = "https://gateway.example.com/v1"
name = "Claude Opus 5.5 (gateway)"
api_backend = "messages"
context_window = 1000000
extra_headers = { "x-api-key" = "gateway-key", "anthropic-version" = "2023-06-01" }
```

Das Backend `messages` verwendet das Anthropic-Messages-Protokoll. Ein Dienst, der sich mit einem Header `x-api-key` statt `Authorization: Bearer` authentifiziert, erhält seinen Schlüssel über `extra_headers`, das Crok unverändert sendet.

### OpenAI (Chat Completions)

```toml
[model.gpt-4o]
model = "gpt-4o"
base_url = "https://api.openai.com/v1"
name = "GPT-4o"
env_key = "OPENAI_API_KEY"
```

`api_backend` ist standardmäßig `"chat_completions"`, Sie müssen es für OpenAI also nicht ausdrücklich setzen.

### OpenAI (Responses API)

Wenn Ihr Anbieter die neuere Responses API unterstützt:

```toml
[model.gpt-4o-responses]
model = "gpt-4o"
base_url = "https://api.openai.com/v1"
name = "GPT-4o (Responses)"
api_backend = "responses"
env_key = "OPENAI_API_KEY"
```

Bei der Responses API fordert Crok standardmäßig eine `concise`-Reasoning-Zusammenfassung an; daraus stammt der Reasoning-Text, der in der Oberfläche angezeigt wird. `reasoning_summary` ändert die Anfrage: `detailed` oder `auto` für eine ausführlichere Zusammenfassung oder `none`, um das Feld für Gateways wegzulassen, die es ablehnen.

### AWS Bedrock (Mantle)

Das OpenAI-kompatible Gateway von Bedrock lehnt `reasoning.summary` ab, setzen Sie daher `reasoning_summary = "none"`. Es authentifiziert sich mit einem Bedrock-API-Schlüssel als Bearer-Token; das folgende Beispiel erzeugt über einen benannten Auth-Provider einen kurzlebigen:

```toml
[auth_provider.bedrock]
command = "aws-bedrock-token"   # prints a Bedrock API key on stdout (e.g. via aws-bedrock-token-generator)
token_ttl_secs = 3600

[model."bedrock-grok-4.6"]
model = "xai.grok-4.6"
base_url = "https://bedrock-mantle.us-west-2.api.aws/openai/v1"
name = "Grok 4.6 (Bedrock)"
api_backend = "responses"
reasoning_summary = "none"
auth_provider = "bedrock"
context_window = 500000
```

### Ollama (lokale Modelle)

Führen Sie Modelle lokal mit [Ollama](https://ollama.ai) aus:

```toml
[model.ollama-codellama]
model = "codellama"
base_url = "http://localhost:11434/v1"
name = "CodeLlama (Ollama)"
```

Stellen Sie sicher, dass Ollama läuft (`ollama serve`) und das Modell geladen ist (`ollama pull codellama`).

### Together AI

```toml
[model.together-mixtral]
model = "mistralai/Mixtral-8x7B-Instruct-v0.1"
base_url = "https://api.together.xyz/v1"
name = "Mixtral 8x7B"
env_key = "TOGETHER_API_KEY"
```

### Lokaler OpenAI-kompatibler Server

Jeder Server, der die OpenAI-Chat-Completions- oder -Responses-API implementiert:

```toml
[model.local-llama]
model = "llama-3.1-70b"
base_url = "http://localhost:8080/v1"
name = "Local Llama"
temperature = 0.8
```

---

## Endpunkt für eigene Modelle

Richten Sie Crok statt auf den Standard auf einen eigenen OpenAI-kompatiblen `/v1/models`-Endpunkt. Nutzen Sie das, wenn Ihre Modelle hinter einem Unternehmens-Gateway oder einem selbst gehosteten Inferenzdienst liegen.

### Umgebungsvariablen

| Variable | Erforderlich | Beschreibung |
|----------|----------|-------------|
| `CROK_MODELS_BASE_URL` | Ja | Basis-URL für die Inferenz. Crok ruft die Modellliste von `{base_url}/models` ab. |
| `XAI_API_KEY` | Ja | API-Schlüssel, gesendet als `Authorization: Bearer`. Crok akzeptiert auch `CROK_CODE_XAI_API_KEY`. |
| `CROK_MODELS_LIST_URL` | Nein | Überschreibt die URL der Modellliste, wenn sie von `{base_url}/models` abweicht. |

### Einrichtung

```bash
export CROK_MODELS_BASE_URL="https://api.acme.com/v1"
export XAI_API_KEY="xai-..."
crok
```

### Alternative über die Konfigurationsdatei

```toml
[endpoints]
models_base_url = "https://api.acme.com/v1"

# Override only the API key for a specific model
[model.grok-4.6]
api_key = "my-api-key"
```

Verwenden Sie `[endpoints]` mit partiellen Modell-Überschreibungen, erbt Crok die `base_url` aus der Endpunkt-Konfiguration. Sie müssen sie nicht in jedem Abschnitt `[model.*]` angeben. `XAI_API_KEY` ist weiterhin erforderlich. Ein `api_key` oder `env_key` pro Modell authentifiziert die Inferenz-Anfragen für dieses Modell. Der Abruf der Modellliste beim Start verwendet immer `XAI_API_KEY`.

### Authentifizierungsverhalten

Setzen Sie `models_base_url`, authentifiziert Crok die Anfrage der Modellliste nur mit `XAI_API_KEY` (`Authorization: Bearer`). Diese Anfrage nutzt nie eine `crok login`-Sitzung. Mit einem externen Auth-Provider (`auth_provider_command`) und ohne `XAI_API_KEY` sendet sie stattdessen das Token des Providers. Ist `XAI_API_KEY` sonst nicht gesetzt, schlägt der Abruf mit einem Fehler fehl, der Sie bittet, es zu setzen. Inferenz-Anfragen an den eigenen Host authentifizieren sich separat. Ein `api_key` oder `env_key` an jedem Modell lässt auch diese Anfragen einen API-Schlüssel verwenden.

---

## Websuche-Modell

Das Tool `web_search` verwendet ein separates Modell. Konfigurieren Sie es mit:

```toml
[models]
web_search = "grok-4.5"
```

Oder über eine Umgebungsvariable:

```bash
export CROK_WEB_SEARCH_MODEL="grok-4.5"
```

Richten Sie die Websuche auf ein eigenes Modell, brauchen Sie außerdem einen Eintrag `[model.*]`, damit Crok es erreichen kann. Die serverseitige („Backend“-)Websuche läuft nur, wenn das Modell `supports_backend_search = true` setzt (und der Build die Backend-Suche aktiviert); sie hängt nicht von `api_backend` ab:

```toml
[models]
web_search = "my-custom-model"

[model.my-custom-model]
model = "my-custom-model"
supports_backend_search = true
```

---

## Eigene Modelle verwenden

```bash
# List available models (including custom)
crok models

# Use in the TUI via slash command
/model my-model

# Use in headless mode
crok -p "Hello" -m my-model

# Set as default in config.toml:
[models]
default = "my-model"
```

---

## Enterprise-Deployment

Eine vollständige Konfiguration für ein Enterprise-Deployment mit eigenen Modellen:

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

## Fehlerbehebung

### Modell nicht gefunden

```bash
# List available models
crok models

# Check config.toml for typos in [model.*] sections
```

### Verbindungsfehler

Prüfen Sie, ob der Endpunkt erreichbar ist:

```bash
curl -s https://api.example.com/v1/models \
  -H "Authorization: Bearer $XAI_API_KEY"
```

### Debug-Logging

```bash
RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok
tail -f /tmp/crok.log
```

Suchen Sie nach Log-Einträgen mit `model` oder `sampling`, um die Modellauswahl und API-Aufrufe nachzuverfolgen.
