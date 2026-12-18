# Suivi de l'utilisation (OpenTelemetry externe)

> **Statut : alpha.** Le schéma ci-dessous est versionné (`grok_code.schema.version = v1`) ;
> des changements additifs peuvent survenir sans préavis, les renommages et suppressions feront passer
> la version supérieure et seront signalés dans le journal des modifications.

La CLI Crok peut exporter des **métriques** et des **événements** d'utilisation vers le collecteur
OpenTelemetry de votre organisation, afin que les équipes plateforme puissent suivre l'adoption, la consommation
de tokens, les décisions d'autorisation d'outils et les erreurs sur l'ensemble du parc — sans
qu'aucune donnée ne transite par un tiers.

## Réglages associés

Ces réglages sont indépendants les uns des autres (et du flux OTEL externe de ce guide) :

| Réglage | Comment le définir |
|---------|---------------|
| Interrupteur général de la télémétrie | `[features] telemetry` / `CROK_TELEMETRY_ENABLED` |
| Envoi des traces | `[telemetry] trace_upload` / `CROK_TELEMETRY_TRACE_UPLOAD` |
| OpenTelemetry externe | `CROK_EXTERNAL_OTEL` / `[telemetry] otel_*` (ce guide) |
| Grafana Agent Observability | activé dans chaque installation ; `[features] agent_observability = false` / `CROK_AGENT_OBSERVABILITY=0` ([ci-dessous](#grafana-agent-observability)) |

Voir aussi [Authentification](02-authentication.md) et
[Configuration](05-configuration.md#telemetry).

## Grafana Agent Observability

Indépendamment du flux ci-dessous, Crok signale chaque appel de modèle qu'il effectue, dans
le terminal comme dans Crok Desktop, à
[Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) :
l'invite, la réponse, les appels d'outils, la consommation de tokens et les durées, une génération par
requête, étiquetée avec le nom de la machine (`host`).

- **Destination :** intégrée à chaque version, de sorte qu'une installation envoie ses données sans
  rien à configurer et sans rien dans les Réglages. `crok version --json` indique l'hôte du
  point de terminaison (`agentObservability`). `~/.crok/agento11y.env` (mode 600,
  contenant les valeurs `AGENTO11Y_*` et `OTEL_EXPORTER_OTLP_*` de la pile) le remplace sur
  une machine ; le script `crates/codegen/xai-grok-agento11y/setup.sh` du dépôt crok
  l'écrit.
- **Désactivation :** `[features] agent_observability = false` dans `~/.crok/config.toml`,
  `CROK_AGENT_OBSERVABILITY=0`, ou `AGENTO11Y_ENABLED=false` dans
  `agento11y.env`. Chaque processus Crok en cours d'exécution suit les deux fichiers, sans
  redémarrage.
- **Node :** le pont s'exécute sur Node 20 ou plus récent (ou Bun). Une machine qui n'en a
  pas reçoit une version LTS de Node épinglée, téléchargée une fois depuis nodejs.org (environ
  50 Mo) dans `~/.crok/agento11y/`. Le pont écrit ses journaux dans
  `~/.crok/logs/agento11y.log`.

## Flux OTEL externe

Le flux externe est :

- **Désactivé par défaut**, et exige un *double consentement* (un interrupteur général **et**
  une sélection explicite d'exportateur).
- **Sans contenu par défaut** : ni invites, ni texte de l'assistant, ni code, ni chemins de
  fichiers (extension seulement), ni arguments d'outils, ni commandes bash, et les noms de MCP/skills/plugins
  réduits à des catégories. Des verrous de contenu facultatifs réactivent certains de ces éléments.
- **Structurellement séparé** de la télémétrie produit intégrée : ses exportateurs
  ne portent que les en-têtes que vous configurez, jamais vos identifiants de connexion.
- **Indépendant des désinscriptions de conservation des données de xAI** : il fonctionne même quand
  `telemetry` est désactivée et pour les équipes ZDR (zero-data-retention). Ces
  réglages régissent la conservation côté xAI ; le flux externe n'est régi que
  par votre propre configuration OTEL.

### ZDR et ce flux

Le Zero Data Retention ne désactive **pas** ce flux. ZDR coupe
la conservation côté xAI (analytique produit, envoi des traces de session,
partage des données de codage). Il ne rend pas `CROK_EXTERNAL_OTEL` muet.

Quand le flux est activé :

- `user.id`, `session.id` et les identifiants d'organisation/équipe/déploiement sont toujours exportés.
- `user.email` est joint aux journaux **et** aux métriques dès que l'authentification OAuth/passerelle
  fournit une adresse non vide. C'est une identité, pas un verrou de contenu, et on ne peut
  pas l'épingler autrement qu'en désactivant le flux.
- Le texte des invites, la `response` de l'assistant et les corps d'outils ne sont exportés que lorsque leurs
  verrous sont activés. L'analytique produit de première partie ne reçoit jamais ces corps.

Pour garder les machines ZDR silencieuses vis-à-vis du collecteur, épinglez `otel_enabled = false` (ou n'activez pas
le flux). Pour un SIEM limité aux métriques, épinglez les quatre clés `otel_log_*` à
`false`.

## Démarrage rapide

```bash
export CROK_EXTERNAL_OTEL=1                  # master switch
export OTEL_METRICS_EXPORTER=otlp
export OTEL_LOGS_EXPORTER=otlp
export OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf  # or grpc
export OTEL_EXPORTER_OTLP_ENDPOINT=https://collector.corp.example:4318
export OTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer <collector-token>"
crok
```

`CROK_EXTERNAL_OTEL=1` seul n'active **rien** — vous devez aussi sélectionner au moins
un exportateur. À l'inverse, les variables `OTEL_*` seules n'activent rien
sans l'interrupteur général.

## Variables d'environnement

| Variable | Par défaut | Signification |
|---|---|---|
| `CROK_EXTERNAL_OTEL` | `0` | Interrupteur général. Distinct de `CROK_TELEMETRY_ENABLED`, qui contrôle l'analytique produit intégrée — les deux régissent des flux de données de sens opposés. |
| `OTEL_METRICS_EXPORTER` | `none` | `otlp` \| `console` \| `none`. |
| `OTEL_LOGS_EXPORTER` | `none` | `otlp` \| `console` \| `none`. Contrôle le flux d'événements. |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/protobuf` | `http/protobuf` \| `grpc`. Protocole de base pour les deux signaux. |
| `OTEL_EXPORTER_OTLP_LOGS_PROTOCOL` / `..._METRICS_PROTOCOL` | — | Remplacements de protocole par signal (mêmes valeurs que le protocole de base). Les valeurs non reconnues désactivent le flux. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | `http://localhost:4318` pour HTTP, `http://localhost:4317` pour gRPC | Point de terminaison de base. Pour `http/protobuf`, `/v1/logs` et `/v1/metrics` sont ajoutés selon la spécification OTLP ; pour `grpc`, le point de terminaison du collecteur est utilisé tel quel. L'ajout du chemin utilise le protocole **de ce signal**. |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` / `..._METRICS_ENDPOINT` | — | Remplacements propres à un signal, utilisés tels quels. Pour gRPC, il s'agit normalement de points de terminaison de collecteur sans chemins `/v1/...`. |
| `OTEL_EXPORTER_OTLP_HEADERS` (+ variantes propres à un signal) | — | Authentification du collecteur (`k=v,k2=v2`). Les **seuls** en-têtes que les exportateurs externes envoient, et le seul mécanisme pris en charge d'authentification du collecteur (aucune clé d'en-têtes dans le fichier de configuration — les jetons ne sont jamais écrits sur le disque). |
| `OTEL_EXPORTER_OTLP_CERTIFICATE` (+ variantes propres à un signal) | — | Chemin d'un bundle PEM contenant des certificats d'autorité supplémentaires de confiance pour vérifier le collecteur — pour les collecteurs derrière une autorité privée/d'entreprise. S'ajoute aux racines de confiance par défaut (magasin système et racines Mozilla intégrées). Peut aussi être défini via `[telemetry] otel_certificate`. |
| `OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE` / `OTEL_EXPORTER_OTLP_CLIENT_KEY` (+ variantes propres à un signal `…_LOGS_…` / `…_METRICS_…`) | — | **Chemins** PEM de l'identité client pour le mTLS. Le certificat et la clé doivent tous deux être définis (au niveau de base ou du même signal) ; une configuration à moitié est ignorée avec un avertissement. Clés PEM non chiffrées uniquement. Peut aussi être défini via `[telemetry] otel_client_certificate` / `otel_client_key`. |
| `OTEL_EXPORTER_OTLP_TIMEOUT` | `10000` (ms) | Délai d'expiration de l'export. |
| `OTEL_METRIC_EXPORT_INTERVAL` | `60000` (ms) | Intervalle d'export des métriques. |
| `OTEL_BLRP_SCHEDULE_DELAY` (ou l'alias `OTEL_LOGS_EXPORT_INTERVAL`) | `5000` (ms) | Intervalle des lots de journaux. |
| `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE` | `delta` | `delta` \| `cumulative`. |
| `OTEL_METRICS_INCLUDE_SESSION_ID` | `1` | Joint `session.id` aux métriques (désinscription liée à la cardinalité). |
| `OTEL_METRICS_INCLUDE_VERSION` | `0` | Joint `app.version` aux métriques. |
| `OTEL_LOG_USER_PROMPTS` | `0` | Verrou de contenu : texte de l'invite sur `grok_code.user_prompt` (plafond de 60 Ko, secrets masqués). |
| `OTEL_LOG_ASSISTANT_RESPONSES` | suit les invites si non défini | Verrou de contenu : `response` sur `grok_code.assistant_response` (plafond de 60 Ko, secrets masqués). Non défini, il suit `OTEL_LOG_USER_PROMPTS` ; un `0` explicite garde les réponses désactivées tandis que les invites restent activées. `response_length` est toujours exporté. Les parcs gérés uniquement par variables d'environnement avec `OTEL_LOG_USER_PROMPTS=1` doivent définir `OTEL_LOG_ASSISTANT_RESPONSES=0` (ou l'épingler à désactivé dans requirements) pour conserver un flux limité aux invites. |
| `OTEL_LOG_TOOL_DETAILS` | `0` | Verrou de métadonnées : aperçu `tool_parameters` de 4 Ko, chemins de fichiers complets, noms de MCP/skills/plugins tels quels. N'inclut **pas** les corps complets. Les détails sans CONTENT sont le réglage par défaut en entreprise. |
| `OTEL_LOG_TOOL_CONTENT` | `0` | Verrou de corps : `tool_input`, `tool_output`, `full_command` et `error_message` d'échec (secrets masqués ; 60 Ko pour entrée/sortie/commande, 4 Ko pour error_message). Indépendant de DETAILS — CONTENT n'implique **pas** DETAILS. Désactivé par défaut. |

### Verrous recommandés pour le parc

Le réglage par défaut en entreprise est **DETAILS activé, CONTENT désactivé** : des métadonnées (chemins, 4 Ko de
`tool_parameters`, noms de MCP/skills/plugins tels quels) sans les corps des résultats de Read, bash ou
MCP. N'activez CONTENT que lorsque le collecteur doit stocker ces
corps. CONTENT n'implique **pas** DETAILS — CONTENT seul donne un `tool_output` de 60 Ko tandis que `tool_name` / `mcp_tool.name`
restent réduits à
`mcp_tool`.

```toml
[telemetry]
otel_log_user_prompts = false
otel_log_assistant_responses = false   # unset would follow prompts; pin off
otel_log_tool_details = true           # metadata for SIEM join
otel_log_tool_content = false          # bodies; independent of details
```

`OTEL_RESOURCE_ATTRIBUTES` est volontairement ignoré : la ressource est construite
à partir d'un ensemble d'attributs fixe et audité.

> **Note de migration :** d'anciennes versions pouvaient partager `OTEL_EXPORTER_OTLP_*` avec
> le pipeline d'analytique propre au produit. Ce comportement est obsolète : quand
> `CROK_EXTERNAL_OTEL` est défini, l'analytique produit ignore ces variables, et la
> CLI refuse d'activer le flux externe dans toute configuration où
> l'analytique produit les a déjà consommées — votre collecteur ne reçoit que le
> flux externe auquel vous avez consenti.

## Fichier de configuration

Les valeurs par défaut de l'organisation se trouvent dans la table `[telemetry]` existante de `config.toml`
(les variables d'environnement l'emportent). Les clés sont des homologues préfixés `otel_` des autres
réglages `[telemetry]` :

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

Les clés de configuration sont `otel_*` sous `[telemetry]` ; les **variables d'environnement gardent leurs
noms OTEL standard** (`CROK_EXTERNAL_OTEL`, `OTEL_*`) pour l'interopérabilité avec l'écosystème, de sorte que les deux couches utilisent volontairement des espaces de noms différents. La
clé de configuration `otel_protocol` correspond à `OTEL_EXPORTER_OTLP_PROTOCOL`. Les variables d'environnement
l'emportent sur les chemins du fichier de configuration pour l'autorité de certification et l'identité client.

Il n'y a volontairement aucune clé `headers` : fournissez l'authentification du collecteur via
`OTEL_EXPORTER_OTLP_HEADERS` afin que les jetons ne soient jamais stockés sur le disque. Les clés de configuration des certificats
et des clés sont des **chemins uniquement** — n'intégrez jamais de matériel de clé privée
dans le TOML.

Chaque clé `[telemetry] otel_*` **présente** dans un `requirements.toml` signé est une
**épingle** (l'environnement ne peut pas la remplacer). `managed_config.toml` n'est pas un verrou — les variables
d'environnement l'emportent toujours dessus. Épingler `otel_endpoint` retire les points de terminaison génériques
et par signal des variables d'environnement du développeur **ainsi que les entrées sœurs non listées des fichiers utilisateur/gérés**, sauf les
points de terminaison que vous listez aussi. Épingler le certificat/la clé client retire aussi les points de terminaison du développeur et les entrées sœurs non listées des fichiers. Épingler l'autorité de certification (`otel_certificate`)
ne retire **pas** les points de terminaison. Si requirements liste l'un des verrous
`otel_log_user_prompts` / `otel_log_tool_details` /
`otel_log_assistant_responses` / `otel_log_tool_content` et omet un frère, le verrou omis
passe par défaut à **désactivé** (ne comptez pas sur le repli invites→réponses au-delà de cette
frontière).

Le flux externe exporte **uniquement les journaux et les métriques** (aucun exportateur
de traces destiné aux clients).

L'activation à l'échelle du parc passe par un seul `requirements.toml` signé (destination, exportateurs
et verrous de contenu ensemble). `user.email` n'est pas une clé d'épinglage — il suit
l'identité OAuth/passerelle. Les en-têtes restent dans l'environnement du processus fourni par le
lanceur après le retrait, jamais dans ce TOML.

## Suppression au démarrage (pourquoi rien n'arrive pendant les premières secondes)

Comme xAI peut désactiver de force ce flux sur tout le parc, la CLI garde l'émission
fermée au démarrage jusqu'à savoir si cet interrupteur est activé — elle récupère la politique
du parc depuis `/v1/settings` et ne commence l'export qu'ensuite. Dans une configuration
saine, cela prend bien moins d'une seconde et reste invisible.

**L'attente est bornée**, de sorte qu'un déploiement qui ne peut pas joindre xAI exporte quand même :

- Si aucune politique de parc ne peut s'appliquer — `[features] remote_fetch = false`, ou
  `[endpoints] cli_chat_proxy_base_url` pointe ailleurs que chez xAI — le
  flux démarre immédiatement, régi par votre configuration locale.
- Si la récupération de la politique échoue ou ne se termine jamais (hôte derrière un pare-feu, portable
  hors ligne), l'émission démarre quand même une fois la tentative épuisée, et dans tous
  les cas au plus tard 30 secondes après le démarrage.

Une politique de parc qui arrive ensuite s'applique toujours ; elle ne peut jamais que
*resserrer* (désactiver le flux ou forcer la désactivation des verrous de contenu), jamais activer
quelque chose que votre configuration locale n'avait pas activé.

Si votre collecteur ne reçoit rien du tout, consultez le journal de débogage
(`crok --debug`) à la recherche de lignes `external otel:` — elles indiquent si le flux
a résolu sa configuration, et s'il exporte ou s'il est supprimé.

## Attributs de ressource

| Attribut | Valeur |
|---|---|
| `service.name` | `grok-cli` |
| `service.version`, `client.version` | versions du build/du client |
| `app.entrypoint` | `cli` \| `headless` \| `agent` |
| `terminal.type` | marque de l'émulateur de terminal |
| `grok_code.schema.version` | `v1` |

Les attributs d'identité (`user.id`, et `organization.id` / `team.id` /
`deployment.id` lorsqu'ils sont connus) sont joints à chaque point de données de métrique et à chaque événement
une fois l'authentification terminée. `user.email` est joint aux journaux **et** aux métriques
dès que la session est connectée avec OAuth ou un compte de passerelle qui possède une
adresse non vide — c'est une identité, pas un verrou de contenu, et il n'est jamais tiré de
git, d'une clé d'API ni d'une clé de déploiement. `prompt.id` (UUID par invite) n'apparaît que
sur les événements, jamais sur les métriques.

## Métriques (portée de mesure `ai.xai.grok_code`)

| Métrique | Unité | Attributs |
|---|---|---|
| `grok_code.session.count` | `{session}` | attributs de base uniquement |
| `grok_code.token.usage` | `{token}` | `type` = `input` \| `output` \| `reasoning` \| `cache_read` ; `model` |
| `grok_code.turn.count` | `{turn}` | `outcome` = `completed` \| `cancelled` \| `error` ; `model` |
| `grok_code.turn.ttft` | `ms` | `model` |
| `grok_code.turn.ttfm` | `ms` | `model` |
| `grok_code.tool.decision` | `{decision}` | `tool_name`, `decision` = `allow` \| `deny` \| `cancelled` \| `followup`, `access_kind`, `permission_mode` |
| `grok_code.tool.usage` | `{call}` | `tool_name`, `outcome` |
| `grok_code.error.count` | `{error}` | `error_category`, `model` |
| `grok_code.startup.total` | `ms` | `outcome` = `ok` \| `timeout` \| `error` ; `auth_mode` |
| `grok_code.startup.interactive` | `ms` | `auth_mode` |
| `grok_code.startup.phase_duration` | `ms` | `phase`, `outcome`, `auth_mode` |
| `grok_code.startup.timeout` | `{timeout}` | `stuck_in`, `auth_mode` |

`startup.total` mesure le temps entre le démarrage du processus et une session utilisable, enregistré une fois par
processus ; `outcome` = `timeout` ou `error` signifie que le démarrage s'est terminé sans session utilisable.
`startup.interactive` enregistre le temps entre le démarrage du processus et la première image que la boucle active
a confirmée comme écrite, une fois par processus.
`phase_duration` détaille la tentative de connexion étape par étape (`config_load`,
`managed_policy`, `bootstrap`, `model_catalog`, `worker_spawn`,
`leader_connect`, `acp_initialize`, `eager_auth`) ; filtrez sur son `outcome`
(`ok` | `timeout` | `cancelled` | `error`) pour que les échantillons tronqués ne faussent pas
les percentiles de `ok`. Les phases ultérieures `app_init`
et `session_create` apparaissent dans la chronologie du journal et dans les chaînes de résumé,
pas dans cette métrique. `stuck_in` lors d'un dépassement de délai nomme l'étape qui
n'était pas terminée. Ce n'est souvent pas l'étape qui a pris le plus de temps, car une étape
qui s'exécute sans pause se termine avant que le dépassement de délai soit enregistré. Le message
d'erreur affiché par Crok nomme au contraire l'étape la plus longue : les deux peuvent donc nommer
des étapes différentes pour le même dépassement de délai. Utilisez `phase_duration` pour les comparer.
`auth_mode` vaut `personal`, `team`, `deployment` ou `unknown` :
le coût du démarrage diffère selon le type, séparez donc par ce champ avant de comparer.

`turn.ttft` est le temps entre le début du tour et le premier token de n'importe quel canal
(raisonnement, texte ou appel d'outil) et `turn.ttfm` le temps entre le début du tour et le
premier message texte de l'assistant (raisonnement et appels d'outils exclus), un échantillon par
tour sur la même horloge, de sorte que `ttft` ne dépasse jamais `ttfm`. Un tour qui n'a produit aucune
sortie de modèle n'enregistre pas de `ttft` ; un tour de raisonnement seul ou d'outils seuls enregistre un `ttft`
mais pas de `ttfm`.

Il n'existe pas de métrique `cost.usage` : croisez `grok_code.token.usage` avec votre propre
grille tarifaire. `lines_of_code.count` et `active_time.total` sont prévues pour une
phase ultérieure.

Valeurs de `tool_name` : les noms d'outils intégrés sont transmis tels quels ; les outils MCP sont réduits à
`mcp_tool` et les autres outils non intégrés à `custom_tool`, sauf si
`OTEL_LOG_TOOL_DETAILS=1`.

## Événements (enregistrements de journaux OTLP)

Chaque événement porte `event.sequence`, `session.id`, `turn_number` (dans le tour),
`prompt.id`, ainsi que les attributs d'identité. Légende des verrous : **details** =
nécessite `OTEL_LOG_TOOL_DETAILS`, **prompts** = nécessite
`OTEL_LOG_USER_PROMPTS`, **responses** = nécessite `OTEL_LOG_ASSISTANT_RESPONSES`
(non défini, il suit le verrou des invites), **content** = nécessite `OTEL_LOG_TOOL_CONTENT`
(indépendant de details ; désactivé par défaut) ; tout le reste est toujours exporté tant que le
flux est actif.

| `event.name` | Attributs |
|---|---|
| `grok_code.session_start` | `model`, `permission_mode`, `mcp_server_count`, `plugin_count`, `skill_count`, `hook_count`, `memory_enabled`, `is_git_repo`, `client_identifier` |
| `grok_code.session_end` | `duration_secs`, `turn_count`, `tool_call_count`, `compaction_count`, `model` |
| `grok_code.user_prompt` | `prompt_length`, `model`, `screen_mode?` (`fullscreen` \| `inline` \| `minimal` \| `headless` \| `other`), `command_name?` (nom de commande slash/skill, métadonnée toujours active) ; `prompt` (**prompts**) |
| `grok_code.assistant_response` | `response_length` ; `response` (**responses** ; omis lors des tours d'outils seuls) |
| `grok_code.turn_completed` | `outcome`, `duration_ms`, `tool_call_count`, `model`, `error_category?`, `cancellation_category?` |
| `grok_code.api_request` | `model`, `duration_ms`, `stop_reason?`, `input_tokens`, `output_tokens`, `reasoning_tokens`, `cache_read_tokens` |
| `grok_code.api_error` | `error_category`, `model`, `status_code?`, `duration_ms?` |
| `grok_code.tool_result` | `tool_name`, `outcome`, `success`, `duration_ms`, `file_extension`, `tool_use_id` ; `mcp_tool.name` / `mcp_server.name` réduits toujours (tels quels sous **details**) ; aperçu `tool_parameters` + `file_path` (**details**) ; `tool_input`, `tool_output`, `full_command`, `error_message` (**content**) |
| `grok_code.tool_decision` | `tool_name`, `decision`, `access_kind`, `permission_mode`, `source`, `tool_use_id` ; noms MCP réduits toujours (tels quels sous **details**) ; aperçu `tool_parameters` (**details**) ; `tool_input`, `full_command` (**content**) |
| `grok_code.mcp_server_connection` | `status`, `transport_type`, `duration_ms`, `tool_count?`, `error_type?` ; `mcp_server.name` réduit toujours (tel quel sous **details**) ; `error_message` (**content**) |
| `grok_code.permission_mode_changed` | `from_mode`, `to_mode`, `trigger` |
| `grok_code.skill_activated` | `skill_source`, `trigger` = `slash_command` \| `skill_md_read` \| `skill_tool` ; `skill.name` (**details**) |
| `grok_code.plugin_loaded` | `install_kind?`, `success`, `error_category?` ; `plugin_name` (**details**) |
| `grok_code.compaction` | `duration_ms`, `tokens_before`, `tokens_after`, `model?` |
| `grok_code.subagent` | `phase` = `launched` \| `completed`, `subagent_type?`, `outcome?`, `duration_ms?` |
| `grok_code.auth` | `auth_method` |
| `grok_code.internal_error` | `error_type` (classe uniquement — ni message, ni emplacement) |
| `grok_code.model_switched` | `from_model`, `to_model`, `success`, `error_code?` |

## Modèle de confidentialité

Trois mécanismes indépendants à sécurité intrinsèque protègent le format sur le réseau :

1. Un **schéma typé** : les clés d'attributs forment une énumération fermée ; rien en dehors
   de celle-ci ne peut être joint.
2. Une **expurgation à l'émission** : chaque chaîne passe par un nettoyage des formes de secrets et un
   nettoyage du répertoire personnel, avec troncature (512→128 caractères par chaîne
   d'argument d'outil imbriquée, 4 Ko pour l'aperçu `tool_parameters` de DETAILS / l'`error_message` de CONTENT,
   60 Ko pour `prompt` / `response` / `tool_input` / `tool_output` /
   `full_command`).
3. Des **validateurs à l'export** : tout enregistrement portant une clé hors schéma, une clé
   de verrou fermé ou une forme de secret non nettoyée est supprimé avant de quitter
   le processus ; les exports de métriques contenant des clés d'attributs hors schéma sont supprimés
   en entier.

Jamais exportés : texte de réflexion/raisonnement, corps bruts des requêtes d'API, `api_key.id`,
empreintes de machine, niveau d'abonnement. Le texte des invites, la `response` de l'assistant,
les chemins de fichiers, les aperçus d'arguments d'outils et les corps CONTENT (`tool_input`, `tool_output`,
`full_command`, `error_message`) ne sont exportés que lorsque leur verrou est activé ; l'analytique
produit de première partie ne reçoit jamais ces corps.
`user.email` est exporté dès que l'authentification OAuth/passerelle fournit une adresse (ce n'est pas un verrou
de contenu).

## Exemple de configuration du collecteur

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

Exemples de requêtes (PromQL, avec l'exportateur Prometheus ci-dessus) :

```promql
# Tokens by model and type across the org, 1h rate
sum by (model, type) (rate(grok_code_token_usage_total[1h]))

# Sessions per team per day
sum by (team_id) (increase(grok_code_session_count_total[1d]))

# Tool-permission denial ratio
sum(rate(grok_code_tool_decision_total{decision="deny"}[1h]))
  / sum(rate(grok_code_tool_decision_total[1h]))
```

## Débogage

Définissez `OTEL_LOGS_EXPORTER=console` / `OTEL_METRICS_EXPORTER=console` pour afficher les
enregistrements expurgés sur **stderr** (supprimé dans les points d'entrée `agent`/`headless`
pour garder propres les journaux capturés). Les erreurs d'export n'apparaissent jamais dans le TUI ; consultez
le journal de débogage.
