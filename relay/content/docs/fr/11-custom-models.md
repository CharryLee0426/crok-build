# Modèles personnalisés

Crok se connecte à des points de terminaison de modèles personnalisés pour des fournisseurs alternatifs, des modèles auto-hébergés et le remplacement des réglages intégrés. Ce guide explique comment sélectionner des modèles, configurer des points de terminaison et intégrer des fournisseurs tiers.

## Découverte des modèles OpenRouter

Après `crok login openrouter`, ou quand `OPENROUTER_API_KEY` est définie, Crok récupère au démarrage le catalogue public de modèles d'OpenRouter lorsque son cache a plus d'une heure. Les agents en cours d'exécution vérifient toutes les heures et mettent à jour automatiquement le sélecteur `/model`. Les modèles nouvellement publiés apparaissent sans mise à jour du logiciel. Le dernier catalogue récupéré avec succès est conservé en cas de panne réseau dans `~/.crok/openrouter-models.json` ; les valeurs d'identifiants ne sont jamais stockées dans ce cache. `[features] remote_fetch = false` désactive l'actualisation automatique par le réseau.

```bash
crok models             # list available models
crok models --refresh   # request a refresh immediately
crok --model openrouter/<provider>/<model>
```

Les ID de modèles OpenRouter dans le sélecteur ont un préfixe `openrouter/` ; les requêtes utilisent le slug d'origine fournisseur/modèle. Tous les modèles de chat à sortie texte sont inclus, y compris ceux sans prise en charge des outils. Les modèles sans outils peuvent répondre aux invites mais ne peuvent pas exécuter d'actions de codage. Les modèles d'image seule, d'audio seul, d'embeddings et les autres modèles hors chat sortent de l'interface de conversation textuelle de cet agent de codage.

Les métadonnées du catalogue fournissent les limites de contexte, les limites de sortie et les capacités. Les remplacements `[model.*]` de l'utilisateur ont priorité sur la découverte. Pour choisir un modèle par défaut :

```toml
[models]
default = "openrouter/anthropic/claude-sonnet-4.6"
```

Les ID de fournisseurs intégrés `openrouter`, `openai-codex`, `anthropic`, `deepseek`, `meta`, `glm` et `glm-cn` fonctionnent aussi avec des alias personnalisés, y compris pour de nouveaux slugs de modèles :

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

Ceux-ci héritent du point de terminaison, du protocole et des identifiants enregistrés du fournisseur. Les réglages facultatifs `[model_providers.openrouter]` s'appliquent aux modèles découverts comme aux alias. Les clés d'API et clés d'environnement explicites d'un modèle restent prioritaires. Changer le point de terminaison d'un fournisseur intégré exige des identifiants explicites pour ce point de terminaison ; les identifiants de fournisseur enregistrés sont limités à l'URL canonique du fournisseur.

### Limites de sortie sur OpenRouter

Le catalogue d'OpenRouter indique la quantité de sortie que prend chaque modèle, et Crok en demande autant, jusqu'à 131 072 tokens par réponse. Le chiffre indiqué n'est pas toujours ce que le fournisseur du modèle accepte. Quand un fournisseur refuse une requête parce qu'elle demande trop de sortie, Crok lit la limite dans le refus, renvoie la requête avec cette limite et la mémorise dans `~/.crok/learned-output-limits.json` pendant 30 jours : un modèle récemment listé continue ainsi de fonctionner même quand sa fiche est erronée. Supprimez ce fichier pour que Crok oublie ce qu'il a appris.

Pour choisir la limite vous-même, définissez-la sur le modèle. Une valeur définie ainsi est envoyée telle quelle, y compris au-delà de 131 072, mais jamais au-dessus d'une limite que le fournisseur a refusée :

```toml
[model."openrouter/minimax/minimax-m4"]
max_completion_tokens = 262144
```

Références d'implémentation : [OpenRouter OAuth PKCE](https://openrouter.ai/docs/guides/overview/auth/oauth), [catalogue de modèles OpenRouter](https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties), [Pi Codex OAuth](https://github.com/badlogic/pi-mono/blob/main/packages/ai/src/auth/oauth/openai-codex.ts) et [authentification Codex](https://developers.openai.com/codex/auth/).

---

## Modèles par défaut

Les modèles de Crok proviennent du fournisseur auquel vous vous connectez : `crok login openai-codex` ajoute les modèles de l'abonnement Codex (`openai-codex/...`), `crok login openrouter` ou `OPENROUTER_API_KEY` ajoute le catalogue OpenRouter (`openrouter/...`, y compris les modèles Grok sous `openrouter/x-ai/...`), `crok login deepseek` ou `DEEPSEEK_API_KEY` ajoute les modèles de votre compte DeepSeek (`deepseek/...`, récupérés à la connexion puis toutes les heures ; `crok models --refresh` les récupère immédiatement), `crok login glm` ou `crok login glm-cn` ajoute les modèles du GLM Coding Plan (`glm/glm-5.3`, `glm/glm-5.3-flash`, ou les mêmes sous `glm-cn/`), `crok login anthropic` ou `ANTHROPIC_API_KEY` ajoute les modèles de votre compte d'API Claude (`anthropic/...`, récupérés à la connexion puis toutes les heures), et `crok login meta` ou `META_API_KEY` ajoute les modèles de la Meta Model API (`meta/...`, récupérés à la connexion puis toutes les heures). Un modèle que le fournisseur publie plus tard peut être utilisé aussitôt par son ID préfixé, par exemple `crok --model glm/<new-model>`. Les modèles servis via `XAI_API_KEY`, comme `grok-4.5`, sont masqués tant que cette clé n'est pas définie. Définissez `[models] default` pour choisir le modèle avec lequel démarrent les nouvelles sessions.

Lister tous les modèles disponibles :

```bash
crok models
```

---

## Sélectionner un modèle

### Option de la CLI

```bash
crok -p "Hello" -m grok-4.6
```

### Commande slash

Dans le TUI, changez de modèle pendant une session :

```
/model grok-4.6
```

Ou utilisez l'alias :

```
/m grok-4.6
```

### Sélecteur de modèle (Ctrl+M)

Appuyez sur `Ctrl+M` depuis le panneau d'historique de défilement pour ouvrir le sélecteur de modèle. Il liste tous les modèles disponibles, intégrés comme personnalisés, et vous permet d'en changer d'une seule frappe. Quand l'invite a le focus, `Ctrl+M` bascule plutôt la saisie multiligne -- utilisez `/model` pour changer sans quitter l'invite.

### Liste d'autorisation du parc (`requirements.toml`)

Les hôtes d'entreprise peuvent épingler l'ensemble **sélectionnable** — pas seulement le modèle par défaut — dans un `requirements.toml` signé. Cette liste **remplace** tout `allowed_models` de l'utilisateur (ce n'est pas une union), de sorte que `/model`, `Ctrl+M` et `-m` ne peuvent pas proposer de modèles en dehors de celle-ci.

```toml
[models]
default = "grok-4.5"
allowed_models = ["grok-4.5", "grok-4*"]
```

Une épingle de parc correspond à l'**ID du modèle** (et non à une clé de catalogue choisie par l'utilisateur) : une entrée locale `[model.<name>]` ne peut donc pas élargir l'ensemble. Le `allowed_models` de la configuration utilisateur correspond toujours à la clé de catalogue ou à l'ID du modèle. Omettez la clé pour laisser la configuration utilisateur en vigueur. Un tableau vide n'impose aucune restriction. Une épingle présente mais illisible échoue en mode fermé (rien n'est sélectionnable). Une valeur par défaut ou `-m` en dehors de l'ensemble épinglé est rejetée une fois le catalogue de modèles récupéré — contactez votre administrateur ; la liste n'est pas modifiable par l'utilisateur.

### Valeur par défaut dans la configuration

Définissez une valeur par défaut persistante dans `~/.crok/config.toml` :

```toml
[models]
default = "grok-4.5"
```

---

## Backends d'API pris en charge

Définissez `api_backend` dans votre configuration `[model.*]` pour choisir le protocole utilisé par le modèle :

| Valeur | API | Par défaut |
|-------|-----|---------|
| `"chat_completions"` | OpenAI Chat Completions (`/v1/chat/completions`) | Oui |
| `"responses"` | OpenAI Responses (`/v1/responses`) | |
| `"messages"` | Anthropic Messages (`/v1/messages`) | |
| `"openrouter"` | OpenRouter Chat Completions avec prise en charge du raisonnement propre au fournisseur | |
| `"openai_codex"` | Responses de l'abonnement ChatGPT Codex | |
| `"deepseek"` | DeepSeek Chat Completions : la réflexion est activée requête par requête et le raisonnement antérieur est renvoyé via une boucle d'outils | |
| `"glm"` | Zhipu GLM Chat Completions, tel que le sert le GLM Coding Plan : le raisonnement est toujours activé et les appels d'outils sont diffusés en streaming | |
| `"meta"` | Meta Model API Chat Completions : le raisonnement est toujours activé, les schémas JSON natifs sont conservés et un appel d'outil forcé devient `auto` | |

Quand vous omettez `api_backend`, Crok utilise le backend du fournisseur configuré, ou `chat_completions` pour un modèle personnalisé autonome.

Pour envoyer des en-têtes d'authentification ou de version propres à un fournisseur -- par exemple le `x-api-key` d'Anthropic -- utilisez le champ `extra_headers` décrit ci-dessous. Crok envoie ces en-têtes tels quels avec chaque requête vers le point de terminaison.

---

## Configurer des modèles personnalisés

Ajoutez des points de terminaison de modèles personnalisés dans `~/.crok/config.toml` sous des sections `[model.<name>]` :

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

### Résolution des identifiants

Crok résout la clé d'API dans cet ordre :

1. Le champ `api_key` de la configuration du modèle
2. La ou les variables d'environnement nommées par `env_key` — une chaîne unique ou un tableau de noms. La première valeur définie et non vide l'emporte (par exemple `env_key = ["ANTHROPIC_AUTH_TOKEN", "LC_ANTHROPIC_AUTH_TOKEN"]` pour la transmission SSH de `LC_*`)
3. L'identifiant de fournisseur connecté (issu de `crok login <provider>`, ou de la clé d'environnement du fournisseur), pour un modèle de fournisseur sans `api_key`/`env_key` propre. Il n'est envoyé qu'au point de terminaison de ce fournisseur : un modèle de fournisseur dont le `base_url` ou l'`api_backend` est modifié ne reçoit aucun identifiant
4. La variable d'environnement `XAI_API_KEY` (repli global ; Crok accepte aussi `CROK_CODE_XAI_API_KEY` pour la rétrocompatibilité)

### Fenêtre de contexte

La valeur `context_window` indique à Crok quand déclencher le compactage automatique. Quand vous remplacez un modèle connu, Crok hérite de la fenêtre de contexte de ce modèle. Quand vous définissez un nouveau modèle et omettez `context_window`, Crok prend 200 000 tokens par défaut : définissez-la donc explicitement pour correspondre à votre fournisseur.

### Limite de taille des requêtes

`max_request_bytes` est la plus grande taille de corps de requête que votre point de terminaison accepte. Crok évince les images en ligne les plus anciennes de la conversation pour rester en dessous : une session contenant beaucoup de captures d'écran continue donc de fonctionner au lieu d'être rejetée. Quand vous l'omettez, Crok choisit la valeur par défaut selon l'`api_backend` : 30 Mo pour `messages`, et 50 Mio pour `chat_completions` et `responses`. Ne la définissez que si votre hôte impose un plafond différent.

Le plafond est une propriété du point de terminaison ; il fonctionne donc aussi sur un bloc partagé `[model_providers.<id>]`, dont héritent tous les modèles qui pointent vers ce fournisseur ; un `max_request_bytes` sur le modèle lui-même remplace la valeur du fournisseur.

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

### En-têtes par défaut globaux

Pour appliquer les mêmes en-têtes à *chaque* modèle du catalogue -- intégré, prérécupéré depuis `/v1/models` ou personnalisé -- définissez-les une seule fois dans la section globale `[models]` au lieu de les répéter modèle par modèle :

```toml
[models]
extra_headers = { "X-Request-Tags" = "team=example,env=prod" }
```

Ils servent de base aux requêtes d'inférence de chaque modèle. Une entrée `[model.<id>].extra_headers` propre à un modèle remplace la valeur globale par défaut **clé par clé** (comparaison insensible à la casse) : une clé définie sur le modèle l'emporte, tandis que les clés présentes uniquement au niveau global restent héritées par ce modèle. Comme le champ propre au modèle, ils accompagnent les appels d'inférence de ce modèle -- pas ceux de services distincts comme la génération d'images ou de vidéos -- ce qui les rend pratiques pour des étiquettes d'attribution (par exemple le suivi des coûts) sans avoir à les redéclarer à chaque apparition d'un nouveau modèle.

### Valeurs par défaut globales

Quelques réglages courants par modèle peuvent aussi être définis une seule fois sous `[models]` comme valeur par défaut de *chaque* modèle. Une valeur propre à un `[model.<id>]` l'emporte toujours ; la valeur globale ne remplit que là où un modèle (ou la liste de modèles du serveur) a laissé le champ non défini :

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

C'est un petit ensemble fixe de réglages valables pour tout l'environnement. Les réglages qui identifient un modèle précis (`model`, `base_url`, `api_key`, `context_window`, ...) ne peuvent pas recevoir de valeur par défaut de cette façon, et quelques réglages dotés de leur propre configuration dédiée -- le compactage automatique (`[session]`), le libellé de l'invite système (`[agent]`) et l'effort de raisonnement (`[models].default_reasoning_effort`) -- gardent leur emplacement actuel.

`rate_limit_retry_threshold` et `subagent_rate_limit_max_attempts` sélectionnent des chemins de nouvelle tentative 429 différents pour les sous-agents. Configurer `rate_limit_retry_threshold` fait gérer ces nouvelles tentatives par l'échantillonneur et désactive la boucle d'attente distincte des sous-agents, y compris son budget d'attente cumulée de 150 secondes et sa télémétrie d'attente. `subagent_rate_limit_max_attempts` ne s'applique que lorsque le seuil de l'échantillonneur n'est pas défini.

> **Remarque sur `stream_tool_calls` :** celui-ci affecte la *forme* de la requête, pas seulement l'échantillonnage. Quelques points de terminaison (certains fournisseurs BYOK) s'attendent à ce qu'il reste non défini ; si un `stream_tool_calls = true` global pose problème pour un tel modèle, désactivez-le pour ce modèle avec `stream_tool_calls = false` dans son bloc `[model.<id>]`.

### Paramètres de requête

Certaines passerelles routent ou versionnent selon la chaîne de requête. `query_params` ajoute des paramètres de requête encodés en pourcentage à chaque requête que Crok effectue pour un modèle. Par exemple, une passerelle qui sélectionne ainsi une version d'API :

```toml
[model.my-gateway]
model = "my-model"
base_url = "https://gateway.example/v1"
api_backend = "responses"
env_key = "GATEWAY_API_KEY"
query_params = { api-version = "2026-07-22" }
```

Une clé qui apparaît aussi dans la chaîne de requête de `base_url` est remplacée (la dernière valeur l'emporte) plutôt que dupliquée. Les paramètres de requête sont enregistrés dans la session : n'y mettez donc pas de secrets, utilisez `env_http_headers` pour un secret.

### En-têtes issus de variables d'environnement

`env_http_headers` associe un en-tête de requête au nom d'une variable d'environnement qui en fournit la valeur, de sorte qu'un secret propre à chaque requête n'a jamais besoin d'être écrit dans `config.toml` :

```toml
[model.gateway]
model = "my-model"
base_url = "https://gateway.example/v1"
env_http_headers = { "X-Tenant-Token" = "GATEWAY_TENANT_TOKEN" }
```

Crok lit chaque variable quand il construit le client d'une session et place la valeur uniquement dans les en-têtes de la requête, jamais sur le disque. Un en-tête est ignoré quand sa variable n'est pas définie ou est vide, et une valeur résolue remplace une entrée `extra_headers` du même nom. Utilisez `extra_headers` pour une valeur statique et `env_http_headers` pour une valeur issue de l'environnement.

Les deux champs fonctionnent aussi sur un bloc partagé `[model_providers.<id>]`. Un modèle qui pointe vers un fournisseur avec `model_provider = "<id>"` hérite des `query_params` et `env_http_headers` du fournisseur quand il n'en définit aucun, comme `extra_headers` est hérité.

### Avis de modèle

`notice` affiche un message au-dessus de l'invite tant que le modèle est sélectionné. La bannière ne peut pas être fermée. Elle disparaît quand vous passez à un modèle sans avis.

```toml
[model.legacy]
model = "legacy-model"
base_url = "https://gateway.example/v1"
notice = { severity = "warning", text = "This model is deprecated on Oct 15. Switch to grok-4.6.", label = "deprecated" }
```

`severity` définit la couleur de la bannière et vaut `info`, `warning` ou `critical`. Elle vaut `info` par défaut. `text` est obligatoire, et un texte long est replié. `label` est une courte étiquette facultative affichée avant le texte. Un point de terminaison de modèles personnalisé peut envoyer le même objet sous `notice` ou `_meta.notice` sur une entrée de modèle. Pour retirer un avis que porte un modèle intégré ou distant, définissez `notice = { text = "" }`.

---

## Remplacer des modèles intégrés

Vous pouvez remplacer des champs précis de modèles intégrés sans tout redéfinir. Ne précisez que les champs que vous voulez changer :

```toml
# Override only the API key for a default model
[model.grok-4.6]
api_key = "my-api-key"

# Override temperature and add a custom API key
[model.grok-4.6]
temperature = 0.5
api_key = "sk-custom"
```

Quand vous remplacez un modèle intégré, Crok part de la configuration par défaut (y compris le bon `base_url`), puis n'applique que les champs que vous précisez. Les champs non précisés héritent de la valeur par défaut.

### Ordre de priorité

1. Votre configuration (`[model.*]`) -- priorité la plus haute
2. Modèles prérécupérés depuis le `/v1/models` distant
3. Valeurs par défaut codées en dur -- priorité la plus basse

---

## Exemples de fournisseurs

### Anthropic (Claude)

Pour l'API Claude elle-même, connectez-vous au lieu d'écrire une entrée : `crok login anthropic` (ou `ANTHROPIC_API_KEY`) ajoute chaque modèle de votre compte sous `anthropic/...`, avec la clé dans l'en-tête qu'Anthropic attend et des requêtes façonnées pour son cache de prompts. Voir [Authentification](02-authentication.md#anthropic-claude-api).

Une entrée `[model.*]` sert pour une passerelle ou un autre service qui parle le protocole Anthropic Messages :

```toml
[model.claude-gateway]
model = "claude-opus-5-5"
base_url = "https://gateway.example.com/v1"
name = "Claude Opus 5.5 (gateway)"
api_backend = "messages"
context_window = 1000000
extra_headers = { "x-api-key" = "gateway-key", "anthropic-version" = "2023-06-01" }
```

Le backend `messages` utilise le protocole Anthropic Messages. Un service qui s'authentifie avec un en-tête `x-api-key` plutôt qu'avec `Authorization: Bearer` reçoit sa clé via `extra_headers`, que Crok envoie tel quel.

### OpenAI (Chat Completions)

```toml
[model.gpt-4o]
model = "gpt-4o"
base_url = "https://api.openai.com/v1"
name = "GPT-4o"
env_key = "OPENAI_API_KEY"
```

`api_backend` vaut `"chat_completions"` par défaut : vous n'avez donc pas besoin de le définir explicitement pour OpenAI.

### OpenAI (API Responses)

Si votre fournisseur prend en charge la nouvelle API Responses :

```toml
[model.gpt-4o-responses]
model = "gpt-4o"
base_url = "https://api.openai.com/v1"
name = "GPT-4o (Responses)"
api_backend = "responses"
env_key = "OPENAI_API_KEY"
```

Avec l'API Responses, Crok demande par défaut un résumé de raisonnement `concise` ; c'est de là que vient le texte de raisonnement affiché dans l'interface. `reasoning_summary` modifie la requête : `detailed` ou `auto` pour un résumé plus complet, ou `none` pour omettre le champ avec les passerelles qui le rejettent.

### AWS Bedrock (Mantle)

La passerelle compatible OpenAI de Bedrock rejette `reasoning.summary` : définissez donc `reasoning_summary = "none"`. Elle s'authentifie avec une clé d'API Bedrock comme jeton porteur ; l'exemple ci-dessous en génère une de courte durée via un fournisseur d'authentification nommé :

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

### Ollama (modèles locaux)

Exécutez des modèles en local avec [Ollama](https://ollama.ai) :

```toml
[model.ollama-codellama]
model = "codellama"
base_url = "http://localhost:11434/v1"
name = "CodeLlama (Ollama)"
```

Vérifiez qu'Ollama est en cours d'exécution (`ollama serve`) et que le modèle est téléchargé (`ollama pull codellama`).

### Together AI

```toml
[model.together-mixtral]
model = "mistralai/Mixtral-8x7B-Instruct-v0.1"
base_url = "https://api.together.xyz/v1"
name = "Mixtral 8x7B"
env_key = "TOGETHER_API_KEY"
```

### Serveur local compatible OpenAI

Tout serveur qui implémente l'API OpenAI Chat Completions ou Responses :

```toml
[model.local-llama]
model = "llama-3.1-70b"
base_url = "http://localhost:8080/v1"
name = "Local Llama"
temperature = 0.8
```

---

## Point de terminaison de modèles personnalisé

Dirigez Crok vers un point de terminaison `/v1/models` personnalisé compatible OpenAI au lieu de celui par défaut. Utilisez-le quand vos modèles se trouvent derrière une passerelle d'entreprise ou un service d'inférence auto-hébergé.

### Variables d'environnement

| Variable | Obligatoire | Description |
|----------|----------|-------------|
| `CROK_MODELS_BASE_URL` | Oui | URL de base pour l'inférence. Crok récupère la liste des modèles à `{base_url}/models`. |
| `XAI_API_KEY` | Oui | Clé d'API envoyée comme `Authorization: Bearer`. Crok accepte aussi `CROK_CODE_XAI_API_KEY`. |
| `CROK_MODELS_LIST_URL` | Non | Remplace l'URL de la liste de modèles quand elle diffère de `{base_url}/models`. |

### Mise en place

```bash
export CROK_MODELS_BASE_URL="https://api.acme.com/v1"
export XAI_API_KEY="xai-..."
crok
```

### Alternative par fichier de configuration

```toml
[endpoints]
models_base_url = "https://api.acme.com/v1"

# Override only the API key for a specific model
[model.grok-4.6]
api_key = "my-api-key"
```

Quand vous utilisez `[endpoints]` avec des remplacements partiels de modèles, Crok hérite du `base_url` de la configuration des points de terminaison. Vous n'avez pas besoin de le préciser dans chaque section `[model.*]`. `XAI_API_KEY` reste obligatoire. Un `api_key` ou `env_key` propre à un modèle authentifie les requêtes d'inférence de ce modèle. La récupération de la liste de modèles au démarrage utilise toujours `XAI_API_KEY`.

### Comportement de l'authentification

Quand vous définissez `models_base_url`, Crok authentifie la requête de la liste de modèles avec `XAI_API_KEY` uniquement (`Authorization: Bearer`). Cette requête n'utilise jamais une session `crok login`. Avec un fournisseur d'authentification externe (`auth_provider_command`) et sans `XAI_API_KEY`, elle envoie à la place le jeton du fournisseur. Sinon, si `XAI_API_KEY` n'est pas définie, la récupération échoue avec une erreur vous demandant de la définir. Les requêtes d'inférence vers l'hôte personnalisé s'authentifient séparément. Un `api_key` ou `env_key` sur chaque modèle fait aussi utiliser une clé d'API à ces requêtes.

---

## Modèle de recherche web

L'outil `web_search` utilise un modèle distinct. Configurez-le avec :

```toml
[models]
web_search = "grok-4.5"
```

Ou via une variable d'environnement :

```bash
export CROK_WEB_SEARCH_MODEL="grok-4.5"
```

Si vous dirigez la recherche web vers un modèle personnalisé, il vous faut aussi une entrée `[model.*]` pour que Crok puisse l'atteindre. La recherche web côté serveur (« backend ») ne s'exécute que lorsque le modèle définit `supports_backend_search = true` (et que le build active la recherche backend) ; elle ne dépend pas de `api_backend` :

```toml
[models]
web_search = "my-custom-model"

[model.my-custom-model]
model = "my-custom-model"
supports_backend_search = true
```

---

## Utiliser des modèles personnalisés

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

## Déploiement en entreprise

Une configuration complète pour un déploiement en entreprise avec des modèles personnalisés :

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

## Dépannage

### Modèle introuvable

```bash
# List available models
crok models

# Check config.toml for typos in [model.*] sections
```

### Erreurs de connexion

Vérifiez que le point de terminaison est joignable :

```bash
curl -s https://api.example.com/v1/models \
  -H "Authorization: Bearer $XAI_API_KEY"
```

### Journalisation de débogage

```bash
RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok
tail -f /tmp/crok.log
```

Cherchez les entrées de journal contenant `model` ou `sampling` pour suivre la sélection du modèle et les appels d'API.
