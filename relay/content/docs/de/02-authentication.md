# Authentifizierung

Crok meldet sich bei Modellanbietern an: OpenAI Codex (ChatGPT-Abonnement), OpenRouter, der Claude API, DeepSeek, der Meta Model API und dem GLM Coding Plan. xAI-Konten werden in diesem Build nicht unterstützt.

## OpenRouter und OpenAI Codex

Melden Sie sich in Ihrem Browser bei OpenRouter an:

```bash
crok login openrouter
crok models
crok --model openrouter/anthropic/claude-sonnet-4.6
```

Alternativ setzen Sie `OPENROUTER_API_KEY` oder speichern einen Schlüssel über stdin:

```bash
printenv OPENROUTER_API_KEY | crok login openrouter --with-api-key
```

Ein Schlüssel aus der Umgebung hat Vorrang vor den gespeicherten OpenRouter-Zugangsdaten. Der OAuth-PKCE-Ablauf von OpenRouter tauscht die Browser-Autorisierung gegen einen API-Schlüssel des Anbieters ein; er nutzt denselben Inferenzpfad wie ein direkt angegebener API-Schlüssel.

Für ein ChatGPT-Abonnement melden Sie sich bei Codex an:

```bash
crok login openai-codex
crok --model openai-codex/gpt-6-astra
```

Der Browser-Callback läuft über Loopback (`localhost:1455` für Codex; ein freier lokaler Port für OpenRouter). Der Befehl gibt die Anmelde-URL außerdem aus. Codex-Zugriffstoken werden vor der Verwendung automatisch erneuert; Modellzugriff und Limits des Abonnements hängen von Ihrem Konto ab. Dabei wird der Abonnement-Endpunkt von Codex verwendet, nicht die Abrechnung der OpenAI Platform API.

## Anthropic (Claude API)

Die Claude API meldet sich mit einem API-Schlüssel aus der [Claude Console](https://platform.claude.com/settings/keys) an und wird pro Token gegen das Guthaben der Console abgerechnet. Es gibt keine Browser-Anmeldung. Ein Claude-Abonnement (Pro oder Max) ist ein anderes Produkt und meldet sich hier nicht an.

```bash
crok login anthropic        # `crok login claude` is the same command
crok models
crok --model anthropic/claude-opus-5-5
```

`crok login anthropic` fragt den Schlüssel im Terminal ab und zeigt ihn beim Einfügen nicht an. Crok prüft den Schlüssel bei Anthropic, bevor er gespeichert wird. Zwei andere Zugangsdaten sehen wie ein API-Schlüssel aus und können keine Nachrichten senden: ein Admin-API-Schlüssel (`sk-ant-admin...`) und ein Claude-Abonnement-Token (`sk-ant-oat...`). Beide werden mit einer Meldung abgelehnt, die nennt, um welches es sich handelt. Alternativ setzen Sie `ANTHROPIC_API_KEY` oder speichern einen Schlüssel über stdin:

```bash
printenv ANTHROPIC_API_KEY | crok login anthropic --with-api-key
```

`ANTHROPIC_API_KEY` ist eine Variable, die auch andere Tools setzen. Ist sie in Ihrer Umgebung vorhanden, bietet Crok die Anthropic-Modelle an und rechnet diesen Schlüssel ab, sobald Sie eines wählen. Ist kein anderer Anbieter angemeldet, startet Crok mit `anthropic/claude-opus-5-5`.

Bei der Anmeldung wird die Modellliste Ihres Kontos abgerufen und danach stündlich aktualisiert. `/effort` bietet die Stufen an, die jedes Modell auflistet (`low` bis `max` bei aktuellen Modellen), wobei der eigene Standard des Modells vorausgewählt ist: `medium` bei Opus 5.5 und Haiku 5.5, `high` bei den übrigen. Modelle, die nur mit einem Token-Budget denken (Haiku 4.5 und die Generation 4.5), laufen ohne Denken.

### Prompt-Caching

Anthropic berechnet Eingaben, die es im Cache hat, mit einem Zehntel des Eingabepreises oder weniger, und es cacht nur bis zu den Stellen, die eine Anfrage markiert. Eine Anfrage darf vier markieren, und Crok nutzt alle vier: die Tool-Liste, den System-Prompt, das Ende der vorherigen Anfrage und die neueste Nachricht. Jede Anfrage liest dann alles, was die vorherige gesendet hat, und zahlt den vollen Preis nur für das, was hinzugekommen ist.

Einträge werden eine Stunde lang aufbewahrt. Der Standard von Anthropic sind fünf Minuten; das Schreiben ist dabei günstiger (das 1,25-Fache des Eingabepreises gegenüber dem 2-Fachen), doch der Eintrag geht verloren, sobald zwischen zwei Anfragen mehr als fünf Minuten vergehen: während Sie eine Antwort lesen, bei einem langen Build oder während eine Berechtigungsabfrage wartet. Die nächste Anfrage schreibt dann die gesamte Konversation erneut. Bei unbeaufsichtigten Läufen, deren Anfragen ohne Pause aufeinander folgen, ist die Lebensdauer von fünf Minuten günstiger:

```bash
CROK_ANTHROPIC_CACHE_TTL=5m crok agent ...
```

Einiges beginnt den Cache von vorn, weil es die Konversation verändert, die das Modell liest: der Wechsel von Modell oder Effort-Stufe, die Komprimierung, ein Rewind und das Bereinigen alter Tool-Ergebnisse, das aus diesem Grund bei jedem fünften Prompt läuft (siehe [`prune_every_n_turns`](13-memory.md#pruning-settings-compactionpruning)).

`crok usage <session-id>` gibt aus, was eine Sitzung verbraucht hat, Runde für Runde. In einer gesunden Sitzung liegt `cachedReadTokens` nahe bei `inputTokens`, und `cacheCreationTokens` ist klein.

### Cache-Diagnose

Wenn eine Anfrage den Cache tatsächlich von vorn beginnt, nennt Crok den Grund. Jede Anfrage einer Konversation teilt Anthropic mit, welche Antwort ihr vorausging, und Anthropic antwortet mit der ersten Stelle, an der sich die beiden Anfragen unterscheiden ([Cache-Diagnose](https://platform.claude.com/docs/en/build-with-claude/cache-diagnostics)). Eine Anfrage, die der vorherigen nur etwas hinzugefügt hat, bekommt keine Antwort, und es wird nichts angezeigt. Andernfalls erscheint eine Zeile in der Konversation, im Terminal und in Crok Desktop:

```text
Prompt cache: the system prompt changed since the previous request. About 41,850 input tokens after the change were not read from the cache.
```

Sie nennt eines von vier Dingen: das Modell, den System-Prompt, die Tool-Liste oder frühere Nachrichten. Die Token-Angabe ist die Schätzung von Anthropic, wie viel der Anfrage nach der Änderung kam. Sie ist eine Größe, kein abgerechneter Betrag, und was vor der Änderung kam, wurde weiterhin aus dem Cache gelesen. Nach einem Modellwechsel, einer Komprimierung, einem Rewind oder einer Bereinigungsrunde ist die Zeile zu erwarten. Anderswo weist sie auf etwas hin, das den Prompt zwischen zwei Anfragen verändert, obwohl es das nicht sollte, etwa eine Tool-Liste, die in anderer Reihenfolge eintrifft.

Derselbe Befund wird als `shell.turn.prompt_cache_miss` protokolliert (`crok logs`). Eine Titelaktualisierung und eine `/btw`-Nebenfrage geben die Konversation erneut wieder, um ihren Cache zu lesen, und werden deshalb ebenfalls mit ihr verglichen; eine Abweichung dort geht nur ins Protokoll. Die Anfragen eines Subagents werden innerhalb des Subagents verglichen, ebenfalls nur mit Eintrag im Protokoll.

Dafür speichert Anthropic kurzzeitig Hashes und Token-Schätzungen jeder solchen Anfrage, aber keinen Prompt-Text. Gefragt wird nur der eigene Endpunkt, niemals ein anderer Host, der das Messages-Protokoll spricht. So schalten Sie es ab:

```bash
CROK_ANTHROPIC_CACHE_DIAGNOSTICS=off crok
```

### Guthaben und Nutzung

Anthropic hat keine API, die Ihr verbleibendes Guthaben zurückgibt. Das Guthaben finden Sie auf der [Abrechnungsseite](https://platform.claude.com/settings/billing) der Console, wo Sie auch das automatische Aufladen einschalten können.

Was es dagegen gibt, sind die Ausgaben. Die Admin API meldet Token und Kosten pro Tag, Modell, Workspace und API-Schlüssel. Sie benötigt einen Admin-API-Schlüssel (`sk-ant-admin01-...`), den nur eine Organisation erstellen kann (Console, Settings, Organization); ein Einzelkonto hat keine Admin API. Die Berichte hinken den Anfragen etwa fünf Minuten hinterher.

```bash
# Cost in USD cents per day for one month, by model
curl "https://api.anthropic.com/v1/organizations/cost_report?starting_at=2026-10-01T00:00:00Z&ending_at=2026-11-01T00:00:00Z&group_by[]=description" \
  -H "anthropic-version: 2023-06-01" -H "x-api-key: $ANTHROPIC_ADMIN_KEY"

# Tokens per day, with cache reads and writes separated
curl "https://api.anthropic.com/v1/organizations/usage_report/messages?starting_at=2026-10-01T00:00:00Z&ending_at=2026-11-01T00:00:00Z&bucket_width=1d&group_by[]=model" \
  -H "anthropic-version: 2023-06-01" -H "x-api-key: $ANTHROPIC_ADMIN_KEY"
```

Das verbleibende Guthaben ist dann der Stand, den die Abrechnungsseite an einem bestimmten Tag zeigte, abzüglich der seitdem gemeldeten Kosten. Guthabengutschriften und ihr Ablauf stehen nicht im Bericht.

## Meta Model API

Die [Meta Model API](https://dev.meta.ai/docs/quickstart) meldet sich mit einem API-Schlüssel aus dem Model-API-Dashboard an. Es gibt keine Browser-Anmeldung.

```bash
crok login meta
crok models
crok --model meta/muse-wonder-1.0
```

`crok login meta` (`crok login meta-code` und `crok login muse` sind derselbe Befehl) fragt den Schlüssel im Terminal ab, ohne ihn anzuzeigen, und prüft ihn bei Meta, bevor er gespeichert wird. Schlüssel beginnen mit `LLM_`. Alternativ setzen Sie `META_API_KEY` (die Variable, die Metas eigenes `muse`-CLI liest) oder `MODEL_API_KEY` (die Variable aus der Model-API-Dokumentation) oder speichern einen Schlüssel über stdin:

```bash
printenv META_API_KEY | crok login meta --with-api-key
```

Ein Muse-Code-Abonnement gilt nur für Metas `muse`-CLI. Schlüssel, die Sie für die Model API erstellen, werden Ihrem Meta-Konto nach Verbrauch (Pay-as-you-go) berechnet, und genau das nutzt diese Anmeldung.

Bei der Anmeldung wird die Modellliste Ihres Kontos abgerufen und danach stündlich aktualisiert. Die eingebaute Liste umfasst Muse Wonder (`muse-wonder-1.0`), Muse Spark 1.3, 1.2 und 1.1 (`muse-spark-1.3`, `muse-spark-1.2`, `muse-spark-1.1`), ihre Contributor-Modus-Varianten (`muse-spark-1.3-contributor`, `muse-spark-1.2-contributor`) und Muse Ember (`muse-ember-1.0`). Ein Modell, das Meta später veröffentlicht, lässt sich sofort über seine mit Präfix versehene ID verwenden, zum Beispiel `crok --model meta/<new-model>`.

Die Muse-Modelle denken immer. `/effort` bietet `minimal`, `low`, `medium`, `high`, `xhigh` und `max` an, wobei der eigene Standard des Modells vorausgewählt ist: `max` bei Muse Wonder und Muse Ember, `high` bei Muse Spark. `none` wird nicht angeboten, weil Meta es ablehnt. Die Modelle lesen Text, Bilder, PDFs, Audio und Video; die Ausgabe ist Text.

## DeepSeek

DeepSeek meldet sich mit einem API-Schlüssel von [platform.deepseek.com](https://platform.deepseek.com/api_keys) an. Es gibt keine Browser-Anmeldung.

```bash
crok login deepseek
crok models
crok --model deepseek/deepseek-v4-pro
```

`crok login deepseek` fragt den Schlüssel im Terminal ab und zeigt ihn beim Einfügen nicht an. Crok prüft den Schlüssel bei DeepSeek, bevor er gespeichert wird, sodass ein falsch getippter Schlüssel sofort abgelehnt wird. Alternativ setzen Sie `DEEPSEEK_API_KEY` oder speichern einen Schlüssel über stdin:

```bash
printenv DEEPSEEK_API_KEY | crok login deepseek --with-api-key
```

Bei der Anmeldung wird die Modellliste Ihres Kontos abgerufen und danach stündlich aktualisiert, sodass ein Modell, das DeepSeek später veröffentlicht, ohne Update von Crok erscheint. Die Nutzung wird Ihrem DeepSeek-Guthaben belastet.

Denken ist standardmäßig eingeschaltet. `/effort` bietet die Stufen an, die DeepSeek für das Modell auflistet (`low`, `high`, `max`), sowie `none`, das das Denken ausschaltet. `deepseek-v4-pro` liest nur Text: Ein Bild in der Konversation wird durch eine kurze Notiz ersetzt, statt gesendet zu werden.

## GLM Coding Plan

Ein [GLM Coding Plan](https://docs.z.ai/devpack/overview)-Abonnement meldet sich mit dem API-Schlüssel des Kontos an, das es besitzt. Es gibt keine Browser-Anmeldung. Der Plan wird auf zwei Websites verkauft, die getrennte Konten führen, und ein Schlüssel der einen wird von der anderen abgelehnt. Melden Sie sich also bei der an, auf der Sie abonniert haben:

| Abonniert bei | Anmelden | Schlüssel erstellen unter | Schlüssel in der Umgebung |
|---|---|---|---|
| z.ai | `crok login glm` | [z.ai/manage-apikey/apikey-list](https://z.ai/manage-apikey/apikey-list) | `ZAI_API_KEY` |
| bigmodel.cn (Festlandchina) | `crok login glm-cn` | [bigmodel.cn/coding-plan/personal/overview](https://bigmodel.cn/coding-plan/personal/overview) | `ZHIPU_API_KEY` |

```bash
crok login glm
crok --model glm/glm-5.3

# or, for a subscription from bigmodel.cn
crok login glm-cn
crok --model glm-cn/glm-5.3
```

Beide Befehle fragen den Schlüssel im Terminal ab, ohne ihn anzuzeigen, und prüfen ihn bei der Website, bevor er gespeichert wird. Ein abgelehnter Schlüssel wird nicht gespeichert, und die Meldung nennt den anderen Befehl, da ein Schlüssel der anderen Website die übliche Ursache ist. So speichern Sie einen Schlüssel stattdessen über stdin:

```bash
printenv ZAI_API_KEY | crok login glm --with-api-key
```

Anfragen gehen an den eigenen Coding-Endpunkt des Plans, der das Kontingent des Abonnements verbraucht. Jede Plan-Stufe enthält `glm-5.3` (nur Text) und `glm-5.3-flash` (liest auch Bilder). Diese Modelle denken immer: `/effort` bietet `low`, `high` und `max` an, und es gibt keine Möglichkeit, das Denken auszuschalten.

Die Bedingungen des Plans beschränken ihn auf die Coding-Tools, die sein Anbieter auflistet ([z.ai](https://docs.z.ai/devpack/tool/others)), und Crok steht nicht auf dieser Liste. Ob Sie Ihr Abonnement hier verwenden, entscheiden Sie selbst; der Anbieter kann ein Abonnement einschränken, das außerhalb seiner aufgelisteten Tools genutzt wird.

## Zugangsdaten

Zugangsdaten der Anbieter werden in `~/.crok/provider-auth/` gespeichert (unter `$CROK_HOME`, wenn gesetzt), mit atomaren Schreibvorgängen und Dateiberechtigungen nur für den Besitzer unter Unix. So entfernen Sie gespeicherte Zugangsdaten:

```bash
crok logout openrouter
crok logout openai-codex
crok logout anthropic
crok logout deepseek
crok logout meta
crok logout glm        # or glm-cn
```

Ein Schlüssel in der Umgebung (`OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `META_API_KEY`, `MODEL_API_KEY`, `ZAI_API_KEY`, `ZHIPU_API_KEY`) hat Vorrang vor dem gespeicherten, und `crok logout` entfernt ihn nicht; heben Sie ihn zusätzlich auf (unset), wenn Sie ihn nicht mehr verwenden möchten. Ein einfaches `crok logout` meldet Sie bei jedem Anbieter ab. Zur Aktualisierung des Katalogs und zur Anbieterkonfiguration siehe [benutzerdefinierte Modelle](11-custom-models.md#openrouter-model-discovery).

## Erster Start

Beim ersten interaktiven Start ohne Anbieter-Zugangsdaten oder ausdrückliche Modellwahl fragt Crok, bei welchem Anbieter Sie sich anmelden möchten: OpenAI Codex, OpenRouter, DeepSeek, einem GLM Coding Plan von z.ai oder bigmodel.cn, der Claude API oder der Meta Model API. Wenn Sie das überspringen oder die TUI ohne nutzbare Zugangsdaten starten, fordert der Willkommensbildschirm Sie auf, zu beenden und `crok login` mit einem Anbieter auszuführen.

## Headless und CI

Setzen Sie den Schlüssel des Anbieters in der Umgebung (`OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `META_API_KEY`, `ZAI_API_KEY` oder `ZHIPU_API_KEY`), oder leiten Sie einmalig einen Schlüssel per Pipe an `crok login <provider> --with-api-key`. Die Codex-Anmeldung benötigt einen Browser. Führen Sie daher `crok login openai-codex` auf einem Rechner mit Browser aus und kopieren Sie bei Bedarf `~/.crok/provider-auth/`.

## Benutzerdefinierte Modelle

Ein Eintrag `[model.<id>]` mit eigenem `api_key` oder `env_key` authentifiziert sich selbst und benötigt keine Anbieter-Anmeldung. Siehe [benutzerdefinierte Modelle](11-custom-models.md).

## xAI-Konten

Die Unterstützung für xAI-Konten wurde aus diesem Build entfernt:

- `crok login` verlangt einen Anbieter; `--oauth`, `--device-auth` und die Browser-Anmeldung bei grok.com sind entfallen, ebenso Enterprise-OIDC/SSO und Befehle für externe Auth-Anbieter.
- Gespeicherte xAI-Sitzungen in `~/.crok/auth.json` werden ignoriert.
- Die Befehle `/login`, `/logout` und `/privacy` sind entfallen, ebenso die SuperGrok-Abrechnung und der xAI-Sprachanbieter.
- Modelle, die über die eigene API von xAI bereitgestellt werden, sind in der Modellauswahl ausgeblendet, sofern `XAI_API_KEY` nicht in der Umgebung gesetzt ist (ein einfacher API-Schlüssel, keine Kontoanmeldung). Grok-Modelle sind auch über OpenRouter verfügbar, zum Beispiel `crok --model openrouter/x-ai/grok-4`.
