# Configuration

Crok lit ses réglages dans des fichiers de configuration, des variables d'environnement et des options de CLI. Cette page couvre les options courantes. La liste des champs de `config.toml`, `managed_config.toml` et `requirements.toml` se trouve dans [26-config-reference.md](26-config-reference.md) (extrait dans `~/.crok/docs/user-guide/` au lancement).

---

## Priorité

Les réglages se résolvent par ordre de priorité décroissante :

1. **Options de CLI** (par ex. `--yolo`, `--model`, `--sandbox`)
2. **Variables d'environnement** (par ex. `XAI_API_KEY`, `CROK_MEMORY`)
3. **`requirements.toml` / MDM** (imposé par l'organisation ; borne chaque couche de configuration située en dessous, y compris la superposition)
4. **Superposition `CROK_CONFIG` / `CROK_CONFIG_PATH`** (au-dessus de `config.toml` et de la configuration gérée, en dessous de `requirements.toml` / MDM)
5. **config.toml** (`~/.crok/config.toml`)
6. **`managed_config.toml`** (valeurs par défaut déployées par l'organisation ; en dessous de `config.toml`)
7. **Valeurs par défaut intégrées**

Au sein du niveau des fichiers de configuration, les couches fusionnent de la plus basse à la plus haute : `managed_config.toml` → `config.toml` → superposition `CROK_CONFIG` → `requirements.toml` / MDM. Ainsi, `requirements.toml` et MDM bornent **à la fois** votre `config.toml` et la superposition.

`CROK_CONFIG` / `CROK_CONFIG_PATH` (niveau 4) sont des **superpositions** de configuration : une couche de configuration fusionnée, et non des variables d'environnement à effet direct comme `XAI_API_KEY` (niveau 2). Elles définissent des clés de configuration (soumises à la liste d'autorisation ci-dessous) ; considérez-les donc comme faisant partie du niveau des fichiers de configuration plutôt que de celui des variables d'environnement.

### Injecter de la configuration avec `CROK_CONFIG`

Un harnais ou un client ACP qui lance `crok agent stdio` peut injecter des réglages sans écrire de `config.toml` ni déplacer `$CROK_HOME` :

- **`CROK_CONFIG`** : une superposition sous forme d'objet JSON en ligne.
- **`CROK_CONFIG_PATH`** : une superposition de fichier *supplémentaire* (et non un remplacement de `config.toml`), un fichier JSON ou TOML lu selon son extension (`.json` → JSON, sinon TOML). `CROK_CONFIG` l'emporte si les deux sont définies. Un `CROK_CONFIG` vide est traité comme non défini, et un `CROK_CONFIG` mal formé consigne un avertissement et se rabat sur `CROK_CONFIG_PATH`.

La superposition est **fusionnée en profondeur** par-dessus votre `config.toml` (elle ne remplace que les clés qu'elle définit), placée au-dessus des couches utilisateur/gérées mais **en dessous** de `requirements.toml` / MDM, de sorte qu'une épingle d'entreprise l'emporte toujours. Un blob mal formé est ignoré avec un avertissement. Cela reproduit `CODEX_CONFIG` de l'adaptateur `codex-acp` (un objet JSON fusionné dans la configuration de session) ; Crok est natif ACP, donc la superposition vit dans l'agent lui-même. Elle n'affecte que les réglages lus depuis la configuration fusionnée, et ce n'est **pas** un chemin d'élévation de privilèges. La superposition est confinée, en mode fermé, à une **liste d'autorisation** de réglages souples (`models`, `features`, un `toolset` restreint, et un `shell_environment_policy` limité à ses champs de filtre, qui sélectionnent parmi des noms d'environnement que le lanceur contrôle déjà et ne peuvent pas injecter de valeur d'environnement dans les sous-processus d'outils) ; toute autre table est supprimée au point d'étranglement : la superposition ne peut donc ni lancer de commandes, ni définir de politique d'authentification, ni rediriger le trafic réseau, ni élever la confiance, ni ajouter une source de découverte. Même pour les réglages de la liste d'autorisation, un ensemble précis de verrous de sécurité lit les couches brutes du disque plutôt que la superposition. Le rustdoc de `ConfigLayers::env_overlay` est la liste de référence de ce que la superposition peut et ne peut pas atteindre et des verrous qui la lisent sans elle. Utilisez `CROK_DEFAULT_SELECTED_PERMISSION` pour le contrôle des autorisations en headless. Par exemple, pour définir l'effort de raisonnement par défaut :

```bash
CROK_CONFIG='{"models": {"default_reasoning_effort": "high"}}' crok agent stdio
```

---

## config.toml (configuration principale)

Emplacement : `~/.crok/config.toml`. Si le fichier est absent, Crok utilise ses valeurs par défaut intégrées : vous n'avez donc qu'à définir les valeurs que vous voulez remplacer.

### Réglages généraux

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

### Agent par défaut

Le `crok` interactif utilise `[agent]` dans `config.toml` quand vous ne passez ni `--plan`, ni `--ask-user`, ni `--agent-profile` :

```toml
[agent]
name = "my-custom-agent"
# definition = "/path/to/agent.md"   # path wins over name
```

`definition` est un fichier markdown avec un frontmatter YAML. `name` est un agent intégré ou découvert (`~/.crok/agents/`, `.grok/agents/`). Si l'agent nommé est introuvable, Crok utilise `CROK_AGENT`, puis la valeur par défaut intégrée. `--agent-profile`, `--plan` et `--ask-user` l'emportent toujours pour cette session. Liste des champs : [26-config-reference.md](26-config-reference.md).

#### Mode de saisie

`[ui] simple_mode` contrôle la façon dont vous modifiez le texte dans l'**invite** — l'éditeur de saisie. Cela n'a rien à voir avec votre déplacement dans l'historique de défilement ; c'est le rôle de [`vim_mode`](#vim-mode).

| Valeur | Comportement |
|-------|----------|
| `true` (par défaut) | **Édition readline.** Saisie de texte simple de type readline. |
| `false` | **Édition Vim (expérimental).** Édition modale de type Vim (modes normal et insertion). Quand l'invite est vide, elle démarre en mode normal avec le focus sur l'historique de défilement. |

Pour passer l'invite en édition de type Vim :

```toml
[ui]
simple_mode = false
```

Vous pouvez aussi le basculer depuis le panneau de réglages (`/settings` → **Désactiver le mode de saisie Vim**) ; Crok écrit votre choix dans `[ui] simple_mode`. `simple_mode` et `vim_mode` sont indépendants — l'un régit l'éditeur de l'invite, l'autre la navigation dans l'historique de défilement. Voir [Raccourcis clavier](03-keyboard-shortcuts.md) pour la référence complète des raccourcis.

#### Autorisation sélectionnée par défaut

Quand l'agent demande à exécuter une commande (ou une autre action d'outil), le menu d'approbation met une ligne en surbrillance par défaut. `[ui] default_selected_permission` définit laquelle sur la **première** demande d'une session.

| Valeur | Ligne présélectionnée |
|-------|-----------------|
| `always_allow_all_sessions` (par défaut) | La ligne « Toujours autoriser dans toutes les sessions ». |
| `allow_command_always` | La ligne « Toujours autoriser cette commande ». |
| `allow_once` | La ligne « Oui » / autoriser une fois. |
| `reject` | La ligne de refus. |

```toml
[ui]
default_selected_permission = "allow_once"
```

Après votre réponse à la première demande, le curseur devient **collant** : chaque demande suivante présélectionne ce que vous avez confirmé en dernier (choisissez « Non » une fois et les demandes suivantes démarrent sur leur ligne de refus), d'une demande de modification / bash / MCP à l'autre jusqu'au redémarrage. Ce réglage ne fixe donc que le point de départ.

Les valeurs sont comparées sans tenir compte de la casse ; une valeur non définie ou non reconnue se rabat sur `always_allow_all_sessions`. La ligne `allow_command_always` est toujours limitée à l'action précise approuvée (commande / outil / domaine / session de modification), jamais à une autorisation globale de tout — c'est le rôle de `always_allow_all_sessions`. Notez que les lignes « Toujours autoriser » par commande apparaissent tant que `[ui] remember_tool_approvals` est activé (la valeur par défaut ; définissez-le à `false` pour les masquer). Voir [22-permissions-and-safety.md](22-permissions-and-safety.md).

Vous pouvez aussi le remplacer avec `CROK_DEFAULT_SELECTED_PERMISSION`, pratique pour les exécutions headless ou les tests d'agent qui ne doivent pas modifier `config.toml`. Priorité : variable d'environnement → `config.toml` → `always_allow_all_sessions`.

#### Mode Vim

`[ui] vim_mode` contrôle si les raccourcis de type Vim sont actifs dans le panneau d'**historique de défilement**. Il n'affecte pas l'invite.

| Valeur | Comportement |
|-------|----------|
| `false` (par défaut) | Les touches de lettre seule et `Shift+lettre` (`j`/`k`, `h`/`l`, `g`/`G`, `y`/`Y`, `o`/`O`, `r`, `x`, `e`/`E`, `H`/`L`, ainsi que `i`) sont supprimées dans l'historique de défilement : appuyer sur l'une d'elles donne le focus à l'invite et saisit le caractère. Les flèches, `Tab`, `Space`, `PageUp`/`PageDown` et chaque raccourci `Ctrl+lettre` continuent de naviguer. `Esc` n'est **pas** une touche de l'historique de défilement — il n'annule jamais un tour en cours (`Ctrl+C` le fait), et à l'inactivité il suit la politique d'effacement / de retour en arrière (voir [Raccourcis clavier](03-keyboard-shortcuts.md#escape)). |
| `true` | Tous les raccourcis Vim de l'historique de défilement sont actifs, exactement comme listés dans [Raccourcis clavier](03-keyboard-shortcuts.md). Le comportement d'Esc est le même dans les deux réglages. |

Basculez-le à l'exécution avec `/vim-mode`, ou depuis `/settings` → **Navigation de retour arrière Vim**. Crok écrit le changement dans `[ui] vim_mode` immédiatement et l'applique à toutes les futures sessions du pager, y compris les nouveaux agents et sous-agents du même processus. Il n'y a pas de remplacement par session — `config.toml` fait foi au prochain lancement. `vim_mode` est indépendant de `simple_mode`.

#### Mode d'écran

`[ui] screen_mode` est le **mode d'affichage par défaut** des lancements de `crok` sans argument. Définissez-le depuis `/settings` → **Mode d'écran par défaut** (redémarrage requis) ou modifiez `config.toml` à la main — les deux écrivent le fichier. Les options de CLI (`--minimal` / `--fullscreen`) et les commandes slash (`/minimal` / `/fullscreen`) sont limitées à la session et n'écrivent **pas** cette clé ; après un changement par commande slash, la commande inverse vous ramène, pour cette session seulement.

| Valeur | Comportement |
|-------|----------|
| non défini | Les réglages affichent **Plein écran**. Il n'y a pas de préférence persistante au démarrage : l'ancien `[terminal] minimal` de `pager.toml` peut encore forcer le mode minimal, et les terminaux qui laissent fuir des rapports de souris (JediTerm/Windows) peuvent ouvrir automatiquement le mode minimal tant que vous ne définissez pas de valeur explicite. Sinon, la politique d'écran alternatif choisit entre plein écran et en ligne. |
| `"fullscreen"` | Non minimal persistant. Plein écran ou en ligne suit toujours la politique d'écran alternatif (`--no-alt-screen`, `[terminal] alt_screen`, détection automatique du terminal). |
| `"minimal"` | Mode minimal persistant (défilement natif du terminal). |

Une option de CLI l'emporte toujours sur la valeur de configuration pour cette invocation.

#### Ancrer l'invite en haut à l'envoi

Par défaut, envoyer une invite la fait défiler en haut de la zone d'affichage pour que la réponse démarre sur une page neuve. Définissez `[ui] page_flip_on_send = false` (ou basculez **Ancrer l'invite en haut à l'envoi** dans `/settings` → Apparence) pour ne pas toucher à la position de défilement quand vous envoyez. Cela prend effet à l'envoi suivant — sans redémarrage.

#### Défilement

Quatre réglages `[ui]` ajustent le défilement à la molette et au trackpad. Tous s'appliquent immédiatement et sont modifiables depuis le panneau de réglages (`/settings` → **Vitesse de défilement** / **Périphérique de défilement** / **Lignes de défilement** / **Inverser le défilement**).

| Clé | Valeurs (par défaut) | Comportement |
|-----|------------------|----------|
| `scroll_speed` | `1`–`100` (`50`) | Multiplicateur de vitesse pour la molette et le trackpad. `50` = 1,0x, `1` = 0,1x, `100` = 6,0x. |
| `scroll_mode` | `auto` \| `wheel` \| `trackpad` (`auto`) | La détection molette ou trackpad est heuristique (les événements de défilement du terminal ne portent aucune amplitude) ; forcez l'un des deux quand la détection automatique se trompe sur votre périphérique — par exemple un cran de molette qui saute trop loin, ou un trackpad qui paraît saccadé. |
| `scroll_lines` | `1`–`10` (non défini) | Lignes par cran de défilement, appliquées à la molette **et** au trackpad. Tant qu'il n'est pas défini, le profil propre à chaque terminal s'applique (par ex. 1 ligne prudente par événement sous tmux). Valider n'importe quelle valeur — même `3`, le nombre affiché par le panneau de réglages — bascule définitivement vers ce remplacement explicite. |
| `invert_scroll` | `false` \| `true` (`false`) | Inverse le sens du défilement vertical (défilement « naturel »). |

```toml
[ui]
scroll_speed = 50
scroll_mode = "auto"     # auto | wheel | trackpad
invert_scroll = false
# scroll_lines is unset by default: the per-terminal profile stays in charge.
# scroll_lines = 3
```

Chaque réglage a aussi un remplacement par variable d'environnement, appliqué au premier chargement seulement (là encore, pratique pour les exécutions headless / de test) : `CROK_SCROLL_SPEED`, `CROK_SCROLL_MODE`, `CROK_INVERT_SCROLL` (`1`/`true`/`0`/`false`) et `CROK_SCROLL_LINES`. Priorité : variable d'environnement → `config.toml` → valeur par défaut. Les valeurs non reconnues se rabattent sur la valeur par défaut, et les nombres hors plage sont ramenés dans la plage.

### Configuration des outils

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

`[toolset.browser]` est lu au démarrage d'une session. Voir [Navigateur et Computer Use](28-browser-and-computer-use.md) pour ce que font les outils navigateur et ordinateur et la façon dont ils demandent l'autorisation.

`allow_local` est désactivé par défaut (SSRF, échec en mode fermé). Activez-le (ou définissez `CROK_WEB_FETCH_ALLOW_LOCAL=1`) et `web_fetch` pourra atteindre uniquement des hôtes de bouclage **explicites** — les plages privées, de lien local et de métadonnées cloud restent bloquées. Résolution : TOML > env > désactivé par défaut.

`[toolset.web_search]` contraint les domaines de l'outil `web_search` — la liste d'autorisation/de refus sous laquelle la recherche elle-même s'exécute (et non un post-filtre). `allowed_domains` et `excluded_domains` sont **mutuellement exclusifs** ; si vous définissez les deux, la liste d'autorisation l'emporte et la liste de refus est abandonnée avec un avertissement. Une liste vide ou absente est sans limite. Cela s'applique à la fois à la recherche hébergée côté backend (modèles avec recherche côté serveur) et au repli côté client. Une politique configurée **fait foi** : le modèle ne peut pas la contourner — le `allowed_domains` propre à chaque appel du modèle est ignoré dès que vous avez défini `allowed_domains` ou `excluded_domains` ici (une liste de refus est donc un vrai blocage). La liste d'autorisation par appel du modèle ne s'applique que si vous n'avez rien configuré. Résolution : requirements → `config.toml` utilisateur → géré → valeur par défaut (non défini). La configuration est lue au démarrage de la session : modifiez-la avant de démarrer une session — les changements ne s'appliquent pas en cours de session.

`[toolset.ask_user_question]` est pris en compte dans **requirements.toml**, la **configuration gérée** et votre **`config.toml`** utilisateur. Priorité : requirements → env (`CROK_ASK_USER_QUESTION_TIMEOUT_ENABLED` / `CROK_ASK_USER_QUESTION_TIMEOUT_SECS`) → configuration utilisateur → gérée → valeurs par défaut. Définissez `timeout_enabled = false` dans votre configuration utilisateur pour désactiver pour vous-même le délai d'expiration automatique du questionnaire ; `timeout_secs` doit être un entier positif. Vous pouvez aussi basculer `timeout_enabled` depuis `/settings` → **Délai d'expiration Ask-Question** (sous Agent et approbation) ; les changements s'appliquent aux sessions nouvellement démarrées.

### Authentification

Voir [Authentification](02-authentication.md) pour tous les détails.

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

### Modèles personnalisés

Ajoutez des points de terminaison de modèles personnalisés pour utiliser des fournisseurs alternatifs ou des modèles auto-hébergés.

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

Résolution des identifiants : `api_key` > `env_key` > jeton de session connectée > `XAI_API_KEY`. Voir [Modèles personnalisés](11-custom-models.md#request-query-parameters) pour `query_params` et `env_http_headers`, et [Sandbox Mode](18-sandbox.md#shell-environment-policy) pour `[shell_environment_policy]`, qui restreint les variables d'environnement dont héritent les sous-processus d'outils.

Pour remplacer un modèle intégré, utilisez son nom comme clé de section et ne définissez que les champs nécessaires :

```toml
[model.grok-4.6]
api_key = "my-api-key"
```

### Serveurs MCP

Configurez des intégrations d'outils externes via le Model Context Protocol.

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

Les serveurs distants (HTTP/SSE) reçoivent un en-tête par défaut `User-Agent: grok-cli/<version>` ; une
entrée `User-Agent` valide dans `headers` le remplace (les serveurs Figma reçoivent le simple
`grok-cli`). Voir [Serveurs MCP](07-mcp-servers.md) pour les détails.

Les serveurs MCP peuvent aussi être définis par projet dans `.grok/config.toml`. La configuration de portée projet apporte les règles `[mcp_servers]`, `[plugins]` et `[permission]` ; toutes les autres sections ne se chargent que depuis `~/.crok/config.toml`.

Priorité pour `[mcp_servers]` et `[plugins]` : `.grok/config.toml` (répertoire courant) > `<repo-root>/.grok/config.toml` > `~/.crok/config.toml`. Les règles `[permission]` ne sont pas remplacées par priorité — elles fusionnent à travers tous les fichiers avec `deny` > `ask` > `allow` (voir [22-permissions-and-safety.md](22-permissions-and-safety.md)).

### Mémoire

Conserve les connaissances d'une session à l'autre. Activez-la avec `[memory] enabled = true` ou
`CROK_MEMORY=1` ; un `[memory] enabled = false` explicite la désactive même quand un
réglage distant géré l'active. Les notes enregistrées par les versions précédentes sont
reprises automatiquement. Voir [13-memory.md](13-memory.md).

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

### Sous-agents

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

Pour épingler le modèle qu'utilise un sous-agent, définissez son entrée sous `[subagents.models]`.

### Mode objectif et workflows en arrière-plan

`/goal` a deux pilotes, choisis par le réglage des workflows en arrière-plan. Avec les workflows activés, le moteur de workflows détenu par l'hôte évalue les tours et pilote la vérification d'achèvement ; avec eux désactivés, `/goal` se rabat sur l'ancien outil `update_goal` destiné au modèle. La disponibilité même de `/goal` est un interrupteur distinct (le réglage de la fonctionnalité d'objectif).

Les workflows en arrière-plan — l'outil `workflow`, les scripts `.grok/workflows/*.rhai` nommés, `/deep-research` et les lancements `/workflow` — sont **activés par défaut**. Désactivez-les par configuration, variable d'environnement ou réglages distants.

```toml
[workflows]
enabled = false                       # disable background workflows (or CROK_WORKFLOWS=0)
```

Les workflows de projet sont découverts dans `<repo-root>/.grok/workflows/` ; ceux de l'utilisateur dans `~/.crok/workflows/`. La découverte et l'invocation s'appuient sur le `meta.name` du script : gardez donc chaque nom de fichier aligné sur son `meta.name`. Les workflows intégrés l'emportent sur les noms de projet, et les noms de projet l'emportent sur les noms d'utilisateur : gardez donc des noms uniques d'une portée à l'autre.

Chaque lancement reçoit un identifiant d'affichage unique pour la session, tel que `deep-research-2`. Cet identifiant est ce que vous voyez dans le tableau de bord `/workflow runs` et ce que vous passez à `/workflow pause`, `resume` ou `stop` — les ID d'exécution internes n'apparaissent jamais dans les commandes. Un identifiant numéroté n'est pas un nom de définition réutilisable : le tableau de bord désactive donc **save** tant que vous n'avez pas choisi un nouveau `meta.name` unique et enregistré vous-même le script modifié. Voir [Commandes slash](04-slash-commands.md) pour des exemples.

### Skills

```toml
[skills]
paths = ["~/my-team-skills"]          # additional directories to scan
ignore = ["~/my-team-skills/wip"]     # paths to exclude
disabled = ["wip-skill"]              # skill names to keep listed but inactive
```

### Compatibilité avec les harnais

Contrôlez la compatibilité avec les fournisseurs Cursor, Claude et Codex. Chaque cellule vaut `true` par défaut. Les cellules de sessions restent en attente et inertes jusqu'à ce qu'un scanner de sessions étrangères les consomme, et chaque outil a besoin à la fois de sa cellule `sessions` et du skill correspondant `resume-claude`, `resume-codex` ou `resume-cursor` — un skill manquant signifie zéro E/S de système de fichiers pour les sessions étrangères.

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

Les cellules `skills`, `rules`, `agents`, `mcps` et `hooks` de Codex sont réservées et actuellement inertes — elles n'activent pas la découverte de `.codex`.

Pour Claude et Cursor, `rules` et `agents` sont indépendants : désactiver les fichiers d'instructions nommés ne désactive pas le répertoire de règles du dossier personnel ou du projet, et désactiver les règles ne désactive pas les fichiers nommés. La cellule `agents` de Claude contrôle les fichiers nommés du dossier personnel `~/.claude/` et les `<dir>/.claude/CLAUDE*.md` du projet ; les `Claude.md`, `CLAUDE.md` et `CLAUDE.local.md` génériques de premier niveau restent reconnus. Les chemins de règles de projet sont analysés à chaque répertoire, de la racine du dépôt jusqu'au répertoire courant.

Chaque cellule peut être définie par variable d'environnement ou dans `config.toml` ; voir la référence des variables d'environnement pour les noms. Résolution : variable d'environnement > config.toml > valeur par défaut (activé).

`crok inspect` signale par `?` les cellules qui nécessitent encore une résolution au démarrage de session, jusqu'à ce qu'une valeur soit disponible ; les cellules ayant une valeur explicite d'environnement ou de TOML utilisent cette valeur. Les entrées de découverte concernées indiquent `compatibilityStatus: "unresolved"` en JSON et `[compat unresolved]` en sortie lisible.

### Plugins

```toml
[plugins]
paths = ["~/my-plugins/custom-tools"]
disabled = ["user/a1b2c3d4/noisy-plugin"]
```

### Astuces

`[hints]` contient de petites préférences d'interface persistantes : réponses mémorisées et disposition des fenêtres modales. Crok les écrit pour vous pendant que vous utilisez le TUI, mais vous pouvez les modifier ou les supprimer à la main ; supprimer une clé rétablit la valeur par défaut.

`[hints]` est lu depuis la **fusion de configuration effective**, avec la priorité habituelle : géré système → `managed_config.toml` utilisateur → `config.toml` utilisateur → `requirements.toml` utilisateur → `requirements.toml` système, les couches supérieures l'emportant. Le TUI ne les **écrit** jamais que dans votre `~/.crok/config.toml` utilisateur.

```toml
[hints]
memory_modal_fullscreen = false        # remember the memory modal fullscreen state
new_session_worktree_mode = "never"    # /new worktree prompt: "ask" | "always" | "never"
fork_worktree_mode = "ask"             # /fork worktree prompt: "ask" | "always" | "never"
```

| Clé | Type | Par défaut | Description |
|-----|------|---------|-------------|
| `memory_modal_fullscreen` | bool | `false` | Mémorise si la fenêtre de mémoire a été ouverte en plein écran la dernière fois. |
| `new_session_worktree_mode` | string | `"never"` | Demande de worktree pour `/new` : `ask` affiche la fenêtre, `always` crée un worktree, `never` l'ignore. |
| `fork_worktree_mode` | string | `"ask"` | Demande de worktree pour `/fork` : `ask`, `always` ou `never`. |

### Notifications

Déclenche des notifications du terminal quand l'agent termine un tour ou a besoin d'une approbation. Elles utilisent des protocoles natifs du terminal (OSC 9, OSC 99, OSC 777 ou BEL) et dépendent du focus par défaut : elles ne se déclenchent que lorsque vous ne regardez pas le terminal.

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

| Option | Type | Par défaut | Description |
|--------|------|---------|-------------|
| `method` | string | `"auto"` | Protocole de notification. `auto` choisit le meilleur pour votre terminal. |
| `condition` | string | `"unfocused"` | Quand notifier : `unfocused` (uniquement quand le terminal a perdu le focus), `always` ou `never`. |
| `idle_threshold_secs` | integer | `3` | Nombre minimal de secondes sans focus avant le déclenchement d'une notification. |
| `events` | array | `["turn_complete", "approval_required"]` | Événements qui déclenchent des notifications. Options : `turn_complete`, `approval_required`, `session_ready`, `task_complete`, `agent_error`. |
| `sleep_prevention` | bool | `true` | Garde l'écran allumé pendant que l'agent travaille (macOS/Linux). |
| `progress_bar` | bool | `true` | Affiche un indicateur de progression dans l'onglet du terminal (OSC 9;4). |
| `title.enabled` | bool | `true` | Définit le titre du terminal pour refléter l'état de l'agent. |
| `title.items` | array | (voir ci-dessus) | Éléments affichés dans la barre de titre. Options : `action-required`, `spinner`, `activity`, `session-name`, `cwd`, `model`, `turn-timer`, `crok`. |

#### Matrice de prise en charge des terminaux

| Terminal | Protocole auto | Suivi du focus | Barre de progression |
|----------|---------------|----------------|--------------|
| iTerm2 | OSC 9 | Oui | Oui |
| Kitty | OSC 99 | Oui | Non |
| Ghostty | OSC 777 | Oui | Oui |
| WezTerm | OSC 9 | Oui | Oui |
| Warp | OSC 9 | Oui | Non |
| Alacritty | BEL | Oui | Non |
| VS Code | BEL | Oui | Non |
| Apple Terminal | BEL | Non | Non |
| VTE (GNOME Terminal) | OSC 777 | Oui | Non |
| Crok Desktop | Aucun (natif) | N/A | N/A |
| Inconnu | BEL | Non | Non |

Avec `method = "auto"`, Crok détecte la marque du terminal et choisit le meilleur protocole. Définissez `method` explicitement pour le remplacer.

#### Hooks de notification

Exécutez vos propres commandes quand des événements se produisent. Les hooks reçoivent `$GROK_EVENT`, `$GROK_MESSAGE` et `$GROK_SESSION_ID` dans l'environnement.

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

| Option de hook | Type | Par défaut | Description |
|-------------|------|---------|-------------|
| `command` | string | (obligatoire) | Commande shell à exécuter. |
| `events` | array | `[]` | Événements qui déclenchent ce hook (vide = tous les événements). |
| `only_unfocused` | bool | `true` | Ne se déclenche que lorsque le terminal a perdu le focus. |
| `timeout_secs` | integer | `10` | Tue le processus du hook après ce nombre de secondes. |

#### Dépannage

Exécutez `/doctor` dans la session concernée. Il affiche les problèmes de notification et de focus détectés, le fichier de configuration concerné et les étapes pour les résoudre. Un `method = "bel"` explicite est considéré comme intentionnel. `method = "none"` désactive les constats de notification et de focus.

**La prévention de la mise en veille ne prend pas effet :** sous macOS, la prévention de la mise en veille utilise `IOPMAssertionCreateWithName` via CoreFoundation ; sous Linux, `systemd-inhibit` (qui doit se trouver dans le `$PATH`). Assurez-vous que l'outil correspondant est disponible. La prévention n'est active que pendant les tours de l'agent et se libère automatiquement à la fin du tour.

### Ligne d'état

Une ligne facultative en bas du pager plein écran, désactivée par défaut. Activez-la avec `[ui.status_line]` :

```toml
[ui.status_line]
type = "builtin"                # builtin | command | disabled
items = ["cwd", "model", "context"]
```

Les autres clés sont `items` (quels segments intégrés afficher, dans l'ordre), `command`, `padding` et `refresh_interval` (en secondes ; relance une ligne `command` sur un minuteur, afin qu'une page d'incident ou un statut de CI parvienne à une session inactive). Le [guide de la ligne d'état](25-status-line.md) les documente toutes, avec le contrat JSON qu'un script `command` lit sur stdin et un exemple de script.

Le mode minimal n'a pas de ligne d'état ; il utilise à la place le titre de l'onglet du terminal (voir [Notifications](#notifications) `title.items`).

### Raccourcis clavier

Les raccourcis clavier ne sont **pas** configurables — tous les raccourcis sont intégrés. Voir [Raccourcis clavier](03-keyboard-shortcuts.md) pour la référence complète.

### Télémétrie

Ce sont des réglages indépendants (voir [Suivi de l'utilisation](24-monitoring-usage.md#related-settings)) :

- **`[features] telemetry`** / `CROK_TELEMETRY_ENABLED` — l'interrupteur général de l'analytique produit.
- **`[telemetry] trace_upload`** / `CROK_TELEMETRY_TRACE_UPLOAD` — traces de session ; suit la télémétrie quand il n'est pas défini.
- **`[telemetry] otel_*`** / `CROK_EXTERNAL_OTEL` — OTEL externe vers votre propre collecteur (ci-dessous).

Quand la télémétrie est activée, les entreprises qui font tourner leur propre collecteur peuvent la rediriger ou en désactiver des parties sous `[telemetry]` :

```toml
[telemetry]
events_url = "https://telemetry.your-company.com/events"  # send events to your own collector
events_api_key = "your-collector-token"                   # auth for your collector, if required
mixpanel_enabled = false                                  # disable Mixpanel product analytics
trace_upload = false                                      # disable session/trace uploads (inherits the telemetry toggle when unset)
```

Ne les définissez que pour diriger la télémétrie vers votre propre infrastructure ou pour en désactiver des parties. Le point de terminaison et les identifiants intégrés sont gérés par Crok — laissez-les non définis pour utiliser les valeurs par défaut.

La même table `[telemetry]` configure aussi le **flux OpenTelemetry externe**, un consentement indépendant (il ne requiert pas l'interrupteur de télémétrie ci-dessus) qui envoie un schéma d'utilisation organisé et sans contenu vers votre *propre* collecteur OTLP. L'authentification du collecteur provient de `OTEL_EXPORTER_OTLP_HEADERS` et n'est jamais stockée sur le disque. Voir [Suivi de l'utilisation](24-monitoring-usage.md) pour le schéma complet, les variables d'environnement et le modèle de confidentialité.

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

Les clés `[telemetry] otel_*` listées dans un `requirements.toml` signé **s'imposent** à
l'environnement du processus (verrouillage de la destination). `managed_config.toml` non. Il n'y a pas de
clé `headers` — les jetons du collecteur restent dans `OTEL_EXPORTER_OTLP_HEADERS`. Voir
[Suivi de l'utilisation](24-monitoring-usage.md).

### Épinglage de version

Contrôlez les versions vers lesquelles la CLI peut se mettre à jour automatiquement et celles qui peuvent s'exécuter. Définissez-les
dans `[cli]`, ou dans une couche gérée pour une politique à l'échelle du parc. Chacune a un
remplacement par variable d'environnement qui ne peut que resserrer la borne, pour la CI et les tests.

> **Modifié :** `minimum_version` ne bloque plus le démarrage. C'est désormais un plancher souple
> anti-rétrogradation pour le programme de mise à jour. Pour un plancher strict qui empêche les anciennes
> versions de démarrer, utilisez `required_minimum_version`.

```toml
[cli]
minimum_version = "0.2.109"          # updater won't downgrade below this
maximum_version = "0.2.180"          # updater won't install above this
required_minimum_version = "0.2.100" # refuse to start below this
required_maximum_version = "0.2.200" # refuse to start above this
```

- `minimum_version` (`CROK_MINIMUM_VERSION`) est un plancher souple anti-rétrogradation. Le
  programme de mise à jour ignore une cible inférieure et conserve la version actuelle. Il ne bloque jamais
  le démarrage.
- `maximum_version` (`CROK_MAXIMUM_VERSION`) est un plafond souple. Le programme de mise à jour plafonne
  sa cible à cette valeur et n'installe jamais au-dessus.
- `required_minimum_version` (`CROK_REQUIRED_MINIMUM_VERSION`) et
  `required_maximum_version` (`CROK_REQUIRED_MAXIMUM_VERSION`) sont des bornes strictes. Si
  la version en cours d'exécution est hors de la plage, la CLI se termine au démarrage et demande
  à l'utilisateur d'installer une version approuvée. `crok update` et `crok --version` continuent
  de fonctionner afin qu'une installation hors plage puisse être rétablie.
- Les bornes se résolvent d'une couche de configuration à l'autre en ne faisant que resserrer : un plancher prend la
  valeur la plus haute et un plafond la plus basse, de sorte qu'une borne gérée ne peut pas être assouplie,
  et qu'une borne d'utilisateur ou d'environnement ne peut pas annuler une borne stricte gérée. Une valeur invalide
  est ignorée afin qu'une mauvaise politique ne puisse pas bloquer le démarrage.
- Un `crok update --version X` explicite est autorisé au-dessus du plafond, pour se rétablir
  d'une installation trop récente, et rejeté en dessous du plancher strict.

### Déploiement en entreprise

Une configuration complète pour un usage en entreprise :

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

## pager.toml (configuration de l'apparence)

Emplacement : `~/.crok/pager.toml`. Il contrôle l'aspect du TUI. Les changements s'appliquent au redémarrage.

### Terminal

```toml
[terminal]
alt_screen = "auto"                   # fullscreen mode: "auto", "always", "never"
```

- `auto` (par défaut) : utilise l'écran alternatif quand le terminal le prend en charge.
- `always` : utilise toujours l'écran alternatif.
- `never` : s'exécute en ligne dans le tampon de défilement principal du terminal.

### Animation

```toml
[animation]
fps = 30                              # animation frame rate (ticks per second)
wave_rows = 32                        # rows per wave cycle for accent animation
```

### Invite

```toml
[prompt]
collapse_unfocused = true             # collapse prompt when scrollback is focused
mouse_hover = true                    # show hover highlight on the prompt widget
show_prefix = true                    # show the prompt prefix character
```

Le mode compact n'est pas persisté ici — contrôlez-le à l'exécution avec `[ui] compact_mode` ou la commande `/compact-mode`.

### Historique de défilement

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

`respect_manual_folds` est désactivé par défaut. Activez-le et un bloc que vous repliez à la main est épinglé : les mises à jour en streaming et les événements de fin (la fin d'un bloc de réflexion, par exemple) laissent son état de repli intact, et développer un bloc pendant que le mode suivi accompagne le nouveau contenu arrête le défilement automatique pour que la vue reste en place. Le suivi reprend avec `Shift+G`, `j` sur la dernière entrée, un défilement au-delà du bas, ou l'envoi d'une nouvelle invite. `Shift+E` efface toutes les épingles ; `Ctrl+E` efface les épingles sur les blocs de réflexion.

### Configuration des blocs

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

## Variables d'environnement

Les principales. Voir le README pour la liste complète.

### Authentification

| Variable | Description |
|----------|-------------|
| `XAI_API_KEY` | Clé d'API depuis console.x.ai |
| `CROK_AUTH_PROVIDER_COMMAND` | Chemin du binaire d'authentification externe |
| `CROK_AUTH_PROVIDER_LABEL` | Nom affiché sur l'écran de connexion du TUI |
| `CROK_AUTH_TOKEN_TTL` | Durée de vie du jeton en secondes |
| `CROK_AUTH_EARLY_INVALIDATION_SECS` | Secondes avant l'expiration pour actualiser (par défaut : 300) |
| `CROK_OIDC_ISSUER` | URL de l'émetteur OIDC |
| `CROK_OIDC_CLIENT_ID` | ID client OIDC |

### Points de terminaison

| Variable | Description |
|----------|-------------|
| `CROK_CLI_CHAT_PROXY_BASE_URL` | Remplace l'URL de base du proxy d'API |

### Fonctionnalités

| Variable | Description |
|----------|-------------|
| `CROK_MEMORY` | Active (`1`) ou désactive (`0`) la mémoire entre sessions |
| `CROK_SUBAGENTS` | Active (`1`) ou désactive (`0`) les sous-agents |
| `CROK_WORKFLOWS` | Active (`1`) ou désactive (`0`) les workflows en arrière-plan et sélectionne le pilote de `/goal` (activé par défaut : pilote de workflow détenu par l'hôte ; désactivé : ancien `update_goal`) |
| `CROK_WEB_FETCH` | Active (`1`) ou désactive (`0`) l'outil web_fetch |
| `CROK_WEB_FETCH_ALLOW_LOCAL` | Autorise `web_fetch` uniquement vers des hôtes de bouclage explicites (`localhost` / `127.0.0.0/8` / `::1`). Équivaut à `[toolset.web_fetch] allow_local`. Désactivé par défaut ; les plages privées et de métadonnées restent bloquées. |
| `CROK_AGENT` | Chemin ou nom d'une définition d'agent personnalisée |
| `CROK_SANDBOX` | Profil de sandbox (off, workspace, devbox, read-only, strict ; ou un nom de profil personnalisé) |
| `CROK_EXIT_TIMEOUT_SECS` | Secondes après une demande de sortie avant que le processus soit arrêté de force si l'arrêt se bloque (par défaut : 20, `0` désactive ; une sortie forcée suit 5 s plus tard) |

### Journalisation

| Variable | Description |
|----------|-------------|
| `CROK_LOG_FILE` | Écrit les journaux dans ce chemin de fichier (utilisé tel quel comme chemin) |
| `RUST_LOG` | Filtre de niveau de journalisation (par ex. `debug`) ; contrôle le journal `CROK_LOG_FILE` et la sortie stderr en headless |

### Chemins

| Variable | Description |
|----------|-------------|
| `CROK_HOME` | Remplace le répertoire de configuration (par défaut : `~/.crok`) |
| `CROK_RESPECT_GITIGNORE` | Force le filtrage gitignore activé (`1`) ou désactivé (`0`) ; remplace `[tools] respect_gitignore` |

### Télémétrie

| Variable | Description |
|----------|-------------|
| `CROK_TELEMETRY_ENABLED` | Active/désactive la télémétrie |
| `CROK_TELEMETRY_TRACE_UPLOAD` | Active/désactive l'envoi des traces de session |
| `CROK_TELEMETRY_MIXPANEL_ENABLED` | Active/désactive Mixpanel spécifiquement |
| `CROK_EXTERNAL_OTEL` | OTEL externe vers votre collecteur (voir [24-monitoring-usage.md](24-monitoring-usage.md)) |
| `CROK_FEEDBACK_ENABLED` | Active/désactive le système de feedback |
| `CROK_DEPLOYMENT_KEY` | Clé d'API de gestion pour l'entreprise |

---

## Emplacements des fichiers

| Chemin | Description |
|------|-------------|
| `~/.crok/config.toml` | Fichier de configuration principal |
| `~/.crok/pager.toml` | Configuration de l'apparence du TUI |
| `~/.crok/auth.json` | Identifiants d'authentification (gérés automatiquement) |
| `~/.crok/sessions/` | Sessions persistées (organisées par répertoire de travail) |
| `~/.crok/memory/` | Fichiers et index de la mémoire entre sessions |
| `~/.crok/skills/` | Définitions de skills à portée utilisateur |
| `~/.crok/plugins/` | Plugins à portée utilisateur |
| `~/.crok/agents/` | Définitions d'agents à portée utilisateur |
| `~/.crok/lsp.json` | Configuration des serveurs LSP (portée utilisateur) |
| `~/.crok/logs/` | Fichiers de journaux : `unified.jsonl` (à lire avec `crok logs`) et journaux des serveurs MCP |
| `.grok/config.toml` | Serveurs MCP, plugins et règles d'autorisation à portée projet |
| `.grok/skills/` | Définitions de skills à portée projet |
| `.grok/plugins/` | Plugins à portée projet |
| `.grok/agents/` | Définitions d'agents à portée projet |
| `.grok/hooks/` | Hooks à portée projet |
| `.grok/lsp.json` | Configuration des serveurs LSP |

### Lire le journal

L'agent, l'interface du terminal et Crok Desktop écrivent à la suite dans un seul fichier, `~/.crok/logs/unified.jsonl` : un objet JSON par ligne, maintenu sous 5 Mo en supprimant la moitié la plus ancienne. `crok logs` l'affiche sous forme de chronologie :

```bash
crok logs --errors                  # warnings and errors, newest last
crok logs -f                        # follow the log while you reproduce a problem
crok logs --session 01a0e1a1 -n 0   # everything logged for one session
crok logs --since 10m --src agent --grep acp.request_failed
crok logs --json | jq .ctx          # the stored lines, for your own tooling
```

`--level` définit le niveau le moins sévère affiché (`error`, `warn`, `info`, `debug`), `--src` choisit l'émetteur (`agent`, `tui`, `desktop`) et `--path` affiche l'emplacement du fichier.

Chaque requête que l'agent fait échouer est consignée sous `acp.request_failed` avec la méthode, le code d'erreur et les `data` de l'erreur, qui contiennent la cause quand le message est seulement « Internal error ». Les avertissements et erreurs de l'agent sont consignés avec l'emplacement du code source qui les a levés, dans `ctx.target` et `ctx.at`. Une source qui se répète est limitée à dix entrées par minute ; l'entrée suivante indique combien ont été abandonnées dans `ctx.suppressed`.

### Comment Crok enregistre `config.toml`

Les écritures dans **`~/.crok/config.toml`** (`/settings`, `/vim-mode` et les autres enregistrements de la configuration utilisateur) suivent un lien symbolique terminal. Le renommage atomique écrit le référent (un fichier de votre dépôt de dotfiles). Le lien reste un lien. Si le lien est pendant, l'écriture crée le référent comme un fichier ordinaire.

Les écritures dans un `.grok/config.toml` de **projet** (modifications MCP / plugins / autorisations) **remplacent** un lien symbolique terminal par un fichier ordinaire. Cela évite qu'un enregistrement ultérieur suive le lien hors du dépôt.

Un `config.toml` utilisateur qui ne peut pas être analysé n'est pas écrasé. Corrigez la syntaxe (ou restaurez une sauvegarde) et enregistrez à nouveau.

---

## Configuration de portée projet

Certains réglages peuvent être définis par projet en plaçant des fichiers dans `.grok/` à l'intérieur de votre dépôt :

| Fichier | Ce qu'il configure |
|------|--------------------|
| `.grok/config.toml` | Serveurs MCP, plugins, règles d'autorisation et plafond de résultat d'outil `[mcp] max_output_bytes` (les autres sections ne se chargent que depuis `~/.crok/config.toml`) |
| `.grok/skills/` | Skills propres au projet |
| `.grok/hooks/` | Hooks de cycle de vie propres au projet |
| `.grok/agents/` | Définitions d'agents propres au projet |
| `.grok/lsp.json` | Configuration des serveurs LSP |
| `.grok/sandbox.toml` | Profils de sandbox personnalisés |
| `AGENTS.md` | Instructions du projet (invite système) |

Les serveurs MCP de portée projet remplacent les serveurs globaux de même nom (remplacement complet, pas une fusion).

---

## Serveurs LSP

Les serveurs de langage alimentent les diagnostics passifs et l'outil facultatif `lsp` (voir l'indicateur de fonctionnalité [`lsp_tools`](#general-settings)). Les définitions proviennent de trois sources et fusionnent par nom de serveur :

| Source | Emplacement | Portée |
|--------|----------|-------|
| Utilisateur | `~/.crok/lsp.json` | Tous les projets |
| Projet | `.grok/lsp.json` | Dépôt courant |
| Plugin | Le fichier `.lsp.json` d'un plugin approuvé, ou un bloc `lspServers` en ligne dans son `plugin.json` | Partout où le plugin est activé |

Quand le même nom de serveur provient de plusieurs sources, il se résout par ordre de priorité décroissante :

1. **Projet** — `.grok/lsp.json`
2. **Utilisateur** — `~/.crok/lsp.json`
3. **Plugins** — `.lsp.json` basé sur un fichier, puis `lspServers` en ligne, dans l'ordre de chargement des plugins

Les entrées de projet et d'utilisateur remplacent celles de priorité inférieure portant le même nom. Les entrées de plugin n'ajoutent que des serveurs dont les noms ne sont pas déjà définis par un fichier local : un `lsp.json` local l'emporte donc toujours sur un plugin. Les serveurs LSP de plugin ne se chargent qu'une fois le plugin approuvé (voir [Plugins](09-plugins.md)).
