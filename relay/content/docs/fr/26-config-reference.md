# Référence de configuration

Ce fichier est livré avec la CLI et extrait dans `~/.crok/docs/user-guide/26-config-reference.md` au lancement. C'est la liste complète des champs de `config.toml`, `managed_config.toml` et `requirements.toml`. Pour des explications conceptuelles, voir [05-configuration.md](05-configuration.md).

## Comment configurer

Trois fichiers configurent Crok Build, et ils sont écrits par des personnes différentes.

| Fichier | Qui l'écrit | Où il se trouve | À utiliser pour |
| --- | --- | --- | --- |
| `config.toml` | Le développeur | `~/.crok/config.toml`, et `.grok/config.toml` dans un projet | Définir des valeurs par défaut personnelles. Tout ce qui s'y trouve peut être modifié par la personne qui utilise la machine. |
| `managed_config.toml` | Vous, via la console ou un outil de déploiement | `/etc/grok/managed_config.toml`, ou `$CROK_HOME/managed_config.toml` | Fournir un point de départ à un parc de machines. Le fichier propre du développeur le remplace. |
| `requirements.toml` | Vous, signé | `/etc/grok/requirements.toml`, la gestion d'appareils macOS, ou `$CROK_HOME/requirements.toml` | Définir des valeurs qu'un développeur ne peut pas changer. Les clés marquées `pin` ci-dessous tiennent face à tous les autres fichiers, à l'environnement et à la ligne de commande. |

Choisissez `managed_config.toml` pour les valeurs par défaut que vous voulez laisser ajustables, et `requirements.toml` pour celles que vous ne voulez pas.

Crok Build lit aussi ces couches, les lignes suivantes l'emportant sauf si une contrainte de requirements ou la colonne Géré indique autre chose.

1. Les valeurs par défaut compilées.
2. `/etc/grok/managed_config.toml`, puis `$CROK_HOME/managed_config.toml` (valeurs par défaut du parc ; synchronisées par la console).
3. `$CROK_HOME/config.toml` (vos paramètres ; `/settings` y écrit). `$CROK_HOME` vaut `~/.crok` par défaut.
4. `.grok/config.toml` du projet : uniquement `[mcp_servers]`, `[plugins]`, `[permission]` et `[mcp] max_output_bytes`.
5. `CROK_CONFIG` (JSON en ligne) ou `CROK_CONFIG_PATH` (fichier JSON ou TOML). Clés autorisées uniquement.
6. `$CROK_HOME/requirements.toml`, puis `/etc/grok/requirements.toml`, puis la MDM macOS `ai.x.grok`. Couche d'administration. Les clés marquées `pin` dans le tableau ne peuvent pas être remplacées ; les clés marquées `yes` sont aussi valides dans ce fichier.
7. Les variables d'environnement `CROK_*` (`GROK_*` est lue aussi ; `CROK_*` l'emporte).
8. Les options de ligne de commande comme `--model`, `--sandbox`, `--yolo`.

Exécutez `crok inspect` ou `crok inspect --json` pour voir quels fichiers et quelles valeurs l'ont emporté.

## config.toml

La configuration au niveau utilisateur se trouve dans `$CROK_HOME/config.toml` (par défaut `~/.crok/config.toml` ; sous Windows `%USERPROFILE%\.grok\config.toml`). Les remplacements à portée de projet se trouvent dans `.grok/config.toml` et n'apportent que `[mcp_servers]`, `[plugins]`, `[permission]` et `[mcp] max_output_bytes`.

**Exigences** indique si la même clé peut être définie dans `requirements.toml` : `pin` ne peut pas être remplacée (y compris par l'environnement et la CLI là où le résolveur respecte la contrainte) ; `yes` est acceptée dans ce fichier ; `—` n'est pas lue depuis `requirements.toml`. **Géré** indique si une valeur d'un `managed_config.toml` de parc s'impose (`fleet`) ou si le fichier de l'utilisateur l'emporte (`user`).

### `agent`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `agent.definition` | `string (path)` | `yes` | `user` | Chemin d'un fichier Markdown de définition d'agent avec un frontmatter YAML. |
| `agent.name` | `string` | `yes` | `user` | Nom d'une définition d'agent intégrée ou découverte. Aussi CROK_AGENT et `--agent-profile`. |
| `agent.system_prompt_label` | `string` | `yes` | `user` | Identité globale du prompt système ; le remplacement par modèle l'emporte. |

### `announcements`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `announcements` | `array of tables` | `—` | `user` | Charges utiles d'annonces distantes consommées au chargement. Pas une table rédigée par l'utilisateur. |

### `auth`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `auth` | `table` | `yes` | `user` | Alias de `[grok_com_config]` ; chaque clé `grok_com_config.*` fonctionne aussi sous la forme `auth.*`. |
| `auth.auth_provider_command` | `string` | `yes` | `user` | Binaire d'authentification externe ; sa sortie standard est le jeton. Avec `endpoints.models_base_url` ou `models_list_url` défini, la liste de ce point d'accès décide des modèles proposés. Aussi CROK_AUTH_PROVIDER_COMMAND ; également valable sous `grok_com_config.auth_provider_command`. |
| `auth.auth_provider_label` | `string` | `yes` | `user` | Libellé du bouton de connexion pour un fournisseur d'authentification externe. Aussi CROK_AUTH_PROVIDER_LABEL ; également valable sous `grok_com_config.auth_provider_label`. |
| `auth.auth_token_ttl` | `number` | `yes` | `user` | Durée de vie du jeton en secondes pour les fournisseurs qui renvoient un jeton nu. Aussi CROK_AUTH_TOKEN_TTL ; également valable sous `grok_com_config.auth_token_ttl`. |
| `auth.disable_api_key_auth` | `boolean` | `pin` | `user` | Refuse l'authentification par clé d'API pour que seul l'IdP du déploiement puisse connecter. Aussi CROK_DISABLE_API_KEY_AUTH ; également valable sous `grok_com_config.disable_api_key_auth`. |
| `auth.force_login_team_uuid` | `string / string[]` | `pin` | `user` | Exige la connexion à cet UUID d'équipe, ou à l'un de ceux d'un tableau ; un tableau vide échoue en mode fermé. Aussi CROK_FORCE_LOGIN_TEAM_ID ; également valable sous `grok_com_config.force_login_team_uuid`. |
| `auth.grok_ws_origin` | `string` | `yes` | `user` | Origine websocket pour grok.com. Aussi CROK_WS_ORIGIN ; également valable sous `grok_com_config.grok_ws_origin`. |
| `auth.grok_ws_url` | `string` | `yes` | `user` | URL websocket du relais. Aussi CROK_WS_URL ; également valable sous `grok_com_config.grok_ws_url`. |
| `auth.oauth2` | `table` | `yes` | `user` | Fournisseur OAuth2 utilisé quand l'OIDC d'entreprise n'est pas défini ; également valable sous `grok_com_config.oauth2`. |
| `auth.oauth2.client_id` | `string` | `yes` | `user` | Identifiant client OAuth2. Aussi CROK_OAUTH2_CLIENT_ID ; également valable sous `grok_com_config.oauth2.client_id`. |
| `auth.oauth2.issuer` | `string` | `yes` | `user` | URL de l'émetteur OAuth2. Aussi CROK_OAUTH2_ISSUER ; également valable sous `grok_com_config.oauth2.issuer`. |
| `auth.oauth2.principal_id` | `string` | `yes` | `user` | Identifiant de principal requis quand `principal_type` est défini. Aussi CROK_OAUTH2_PRINCIPAL_ID ; également valable sous `grok_com_config.oauth2.principal_id`. |
| `auth.oauth2.principal_type` | `string` | `yes` | `user` | Type de principal du jeton, comme Team. Aussi CROK_OAUTH2_PRINCIPAL_TYPE ; également valable sous `grok_com_config.oauth2.principal_type`. |
| `auth.oauth2.referrer` | `string` | `yes` | `user` | Référent pour l'attribution de l'usage OAuth. Aussi CROK_OAUTH2_REFERRER ; également valable sous `grok_com_config.oauth2.referrer`. |
| `auth.oauth2.scopes` | `string[]` | `yes` | `user` | Portées OAuth2. Aussi CROK_OAUTH2_SCOPES ; également valable sous `grok_com_config.oauth2.scopes`. |
| `auth.oidc` | `table` | `yes` | `user` | Paramètres du fournisseur d'identité OIDC du client ; également valable sous `grok_com_config.oidc`. |
| `auth.oidc.audience` | `string` | `yes` | `user` | Audience OIDC facultative. Aussi CROK_OIDC_AUDIENCE ; également valable sous `grok_com_config.oidc.audience`. |
| `auth.oidc.client_id` | `string` | `yes` | `user` | Identifiant client OIDC. Aussi CROK_OIDC_CLIENT_ID ; également valable sous `grok_com_config.oidc.client_id`. |
| `auth.oidc.issuer` | `string` | `yes` | `user` | URL de l'émetteur OIDC. Aussi CROK_OIDC_ISSUER ; également valable sous `grok_com_config.oidc.issuer`. |
| `auth.oidc.scopes` | `string[]` | `yes` | `user` | Portées OIDC. Aussi CROK_OIDC_SCOPES ; également valable sous `grok_com_config.oidc.scopes`. |
| `auth.preferred_method` | `api_key / oidc` | `yes` | `user` | Verrouille l'authentification automatique sur une seule méthode, sans repli ; également valable sous `grok_com_config.preferred_method`. |
| `auth.token_header` | `string` | `yes` | `user` | Nom de l'en-tête qui transporte le jeton d'authentification de la CLI ; par défaut `xai-grok-cli` ; également valable sous `grok_com_config.token_header`. |

### `auth_provider`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `auth_provider.<name>` | `table` | `yes` | `user` | Assistant d'identifiants nommé utilisé par `[model.<id>] auth_provider`. |

### `auto_mode`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `auto_mode.enabled` | `boolean` | `yes` | `user` | Active le mode d'autorisation Auto. |

### `campaigns`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `campaigns` | `array of tables` | `yes` | `user` | Correctifs de campagne nommés appliqués sous les requirements. Le déploiement les publie. |

### `cli`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `cli.auto_update` | `boolean` | `pin` | `user` | Vérifie les mises à jour de la CLI au lancement. Aussi CROK_DISABLE_AUTOUPDATER pour la supprimer. |
| `cli.channel` | `stable / alpha` | `pin` | `user` | Canal de publication préféré. |
| `cli.grove` | `boolean` ou `grove` / `grove-fuse` / `grove-nfs` / `nfs` / `all` / `copy` / `true` / `false` / `1` / `0` / `on` / `off` | `yes` | `user` | Raccourci qui active **à la fois** `crok clone` et Grove pour les sessions / `-w` quand les réglages précis ne sont pas définis. Aussi `CROK_GROVE`. `false` / `copy` / `off` signifie que l'activation globale est désactivée (on passe à la suite) ; cela ne force pas la désactivation des deux surfaces. `[cli] grove_worktree` et `CROK_WORKTREE_TYPE` l'emportent toujours pour les worktrees ; `CROK_CLONE` l'emporte toujours pour le clone. Un `grove_worktree = false` distant ne coupe toujours que les worktrees. |
| `cli.grove_worktree` | `boolean` ou `grove` / `grove-fuse` / `grove-nfs` / `nfs` / `copy` / `true` / `false` / `1` / `0` / `on` / `off` | `yes` | `user` | Grove ou copie pour les sessions / `-w`. Copie par défaut. À distinguer de `cli.worktree_type`, le mode de création. Aussi `CROK_WORKTREE_TYPE`. Ordre des couches : requête → environnement → local → activation globale (`CROK_GROVE` / `[cli] grove`) → distant à vrai ; puis l'arrêt d'urgence en dernier : `grove_worktree = false` distant → copie (`remote_kill`). Des paramètres distants manquants ne sont pas un arrêt d'urgence : le local, l'environnement, la requête et l'activation globale s'appliquent toujours. N'active pas `crok clone`. |
| `cli.installer` | `string` | `—` | `user` | Quel installeur a configuré cette CLI en dernier, utilisé pour choisir le chemin de mise à jour. |
| `cli.maximum_version` | `string` | `pin` | `user` | Version de CLI la plus élevée qui s'exécute encore sans blocage dur. Aussi CROK_MAXIMUM_VERSION. |
| `cli.minimum_version` | `string` | `pin` | `user` | Version de CLI la plus basse qui s'exécute encore sans blocage dur. Aussi CROK_MINIMUM_VERSION. |
| `cli.npm_registry` | `string` | `yes` | `user` | Registre npm utilisé par la mise à jour automatique. |
| `cli.nfs_worktree` | same as `cli.grove_worktree` | `yes` | `user` | Alias en lecture de `cli.grove_worktree`. |
| `cli.required_maximum_version` | `string` | `pin` | `user` | Version maximale stricte de la CLI. Aussi CROK_REQUIRED_MAXIMUM_VERSION. |
| `cli.required_minimum_version` | `string` | `pin` | `user` | Version minimale stricte de la CLI. Aussi CROK_REQUIRED_MINIMUM_VERSION. |
| `cli.session_picker_grouped` | `boolean` | `yes` | `user` | Regroupe les sessions par dépôt dans le sélecteur et dans les listes de la CLI. |
| `cli.session_registry` | `boolean` | `yes` | `user` | Participe au registre de sessions inter-processus. |
| `cli.show_tips` | `boolean` | `pin` | `user` | Astuces au démarrage. |
| `cli.use_leader` | `boolean` | `pin` | `user` | Utilise le processus leader pour le rechargement de la configuration et la surveillance MCP. |
| `cli.worktree_type` | `string` | `yes` | `user` | Mode de création quand il vaut `linked`, `standalone` ou `git`. Les graphies `grove`, `grove-fuse`, `grove-nfs`, `nfs` et `copy` alimentent aussi la porte Grove des sessions / `-w` (comme `cli.grove_worktree`) ; ce ne sont pas des valeurs du mode de création. |

### `compat`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `compat.claude.agents` | `boolean` | `yes` | `user` | Analyse CLAUDE.md. Aussi CROK_CLAUDE_AGENTS_ENABLED. |
| `compat.claude.hooks` | `boolean` | `yes` | `user` | Analyse les hooks de Claude. Aussi CROK_CLAUDE_HOOKS_ENABLED. |
| `compat.claude.mcps` | `boolean` | `yes` | `user` | Analyse la configuration MCP de Claude. Aussi CROK_CLAUDE_MCPS_ENABLED. |
| `compat.claude.rules` | `boolean` | `yes` | `user` | Analyse les règles de Claude. Aussi CROK_CLAUDE_RULES_ENABLED. |
| `compat.claude.skills` | `boolean` | `yes` | `user` | Analyse les skills de Claude. Aussi CROK_CLAUDE_SKILLS_ENABLED. |
| `compat.codex.hooks` | `boolean` | `yes` | `user` | Analyse les hooks de Codex quand ils sont présents. |
| `compat.codex.skills` | `boolean` | `yes` | `user` | Analyse les répertoires de skills de Codex quand ils sont présents. |
| `compat.cursor.agents` | `boolean` | `yes` | `user` | Analyse les définitions d'agents des sources de compatibilité Cursor. Aussi CROK_CURSOR_AGENTS_ENABLED. |
| `compat.cursor.hooks` | `boolean` | `yes` | `user` | Analyse les hooks de Cursor. Aussi CROK_CURSOR_HOOKS_ENABLED. |
| `compat.cursor.mcps` | `boolean` | `yes` | `user` | Analyse le mcp.json de Cursor. Aussi CROK_CURSOR_MCPS_ENABLED. |
| `compat.cursor.rules` | `boolean` | `yes` | `user` | Analyse `.cursor/rules/`. Aussi CROK_CURSOR_RULES_ENABLED. |
| `compat.cursor.skills` | `boolean` | `yes` | `user` | Analyse les répertoires de skills de Cursor. Aussi CROK_CURSOR_SKILLS_ENABLED. |

### `dashboard`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `dashboard.enabled` | `boolean` | `yes` | `user` | Affiche le tableau de bord des agents. |
| `dashboard.grouping` | `state / directory` | `yes` | `user` | Comment les lignes du tableau de bord sont regroupées. |

### `default_auto_mode`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `default_auto_mode` | `boolean` | `yes` | `user` | Démarre les sessions en mode d'autorisation auto quand aucun remplacement par session n'est défini. |

### `diagnostics`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `diagnostics.crash_handler` | `boolean` | `yes` | `user` | Écrit un rapport de panique sous `$CROK_HOME/crash/`. Aussi CROK_CRASH_HANDLER. |

### `disable_web_search`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `disable_web_search` | `boolean` | `yes` | `user` | Retire l'outil web_search pour ce processus. Aussi `--disable-web-search`. |

### `disabled_mcp_servers`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `disabled_mcp_servers` | `string[]` | `yes` | `user` | Noms de serveurs MCP à ignorer sans supprimer leurs blocs `[mcp_servers]`. |

### `disabled_mcp_tools`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `disabled_mcp_tools` | `map<string, string[]>` | `yes` | `user` | Listes de refus d'outils MCP par serveur, indexées par nom de serveur. |

### `doom_loop_recovery`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `doom_loop_recovery.enabled` | `boolean` | `yes` | `user` | Rééchantillonne les boucles d'appels d'outils assurées ; mettez false pour désactiver. |

### `endpoints`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `endpoints.cli_chat_proxy_base_url` | `string` | `pin` | `user` | URL de base de l'API du service de sessions. |
| `endpoints.deployment_key` | `string` | `pin` | `user` | Clé de gestion pour les déploiements d'entreprise. Aussi CROK_DEPLOYMENT_KEY. |
| `endpoints.feedback_base_url` | `string` | `yes` | `user` | Où vont les envois de commentaires. Aussi CROK_FEEDBACK_BASE_URL. |
| `endpoints.managed_config_url` | `string` | `yes` | `user` | Remplace le point d'accès de la configuration gérée. Aussi CROK_MANAGED_CONFIG_URL. |
| `endpoints.models_base_url` | `string` | `pin` | `user` | URL de base d'inférence personnalisée. Avec `auth_provider_command` défini, `{models_base_url}/models` décide des modèles proposés. Aussi CROK_MODELS_BASE_URL. |
| `endpoints.models_list_url` | `string` | `pin` | `user` | Remplace l'URL de la liste des modèles. Avec `auth_provider_command` défini, cette liste décide des modèles proposés. Aussi CROK_MODELS_LIST_URL. Alias `models_endpoint`. |
| `endpoints.trace_upload_bucket` | `string` | `yes` | `user` | Bucket gs:// ou s3:// direct pour les traces ; contourne le proxy. Aussi CROK_TRACE_UPLOAD_BUCKET. |
| `endpoints.trace_upload_credentials` | `string` | `yes` | `user` | JSON de compte de service GCS ou identifiants AWS en ligne pour ce bucket ; l'emporte sur `trace_upload_credentials_file` et n'a pas de variable d'environnement. |
| `endpoints.trace_upload_credentials_file` | `string (path)` | `yes` | `user` | Chemin d'un JSON de compte de service GCS ou d'un fichier d'identifiants AWS pour ce bucket. Aussi CROK_TRACE_UPLOAD_CREDENTIALS_FILE. |
| `endpoints.trace_upload_endpoint_url` | `string` | `yes` | `user` | Point d'accès personnalisé compatible S3 pour les envois vers un bucket s3://. Aussi CROK_TRACE_UPLOAD_ENDPOINT_URL. |
| `endpoints.trace_upload_region` | `string` | `yes` | `user` | Région AWS pour les envois vers un bucket s3:// ; us-east-1 par défaut. Aussi CROK_TRACE_UPLOAD_REGION. |
| `endpoints.trace_upload_url` | `string` | `pin` | `user` | Destination par proxy des traces quand aucun bucket direct n'est défini. Aussi CROK_TRACE_UPLOAD_URL. |
| `endpoints.xai_api_base_url` | `string` | `pin` | `user` | Base de l'API publique xAI. Aussi CROK_XAI_API_BASE_URL. |

### `features`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `features.active_agent_messages` | `boolean` | `pin` | `user` | Active ou désactive `active_agent_messages`. Faux par défaut. Aussi `CROK_ACTIVE_AGENT_MESSAGES`. |
| `features.agent_observability` | `boolean` | `pin` | `user` | Signale chaque appel de modèle (invite, réponse, appels d'outils, jetons, durée) à Grafana Agent Observability : la destination intégrée à crok, ou celle de `~/.crok/agento11y.env`. Vrai par défaut ; absent de Settings. Aussi `CROK_AGENT_OBSERVABILITY`. Tous les processus en cours le suivent ; pas de redémarrage. Voir [Surveiller l'utilisation](24-monitoring-usage.md#grafana-agent-observability). |
| `features.ask_user_question` | `boolean` | `pin` | `user` | Active ou désactive `ask_user_question`. Vrai par défaut. Aussi `CROK_ASK_USER_QUESTION`. |
| `features.auto_wake` | `boolean` | `pin` | `user` | Active ou désactive `auto_wake`. Vrai par défaut. Aussi `CROK_AUTO_WAKE`. |
| `features.backend_tools` | `boolean` | `pin` | `user` | Active ou désactive `backend_tools`. Vrai par défaut. Aussi `CROK_BACKEND_SEARCH`. |
| `features.browser_use` | `boolean` | `pin` | `user` | L'outil `browser` : ouvrir des pages web dans votre propre navigateur (ou l'un de ceux de Crok) et y cliquer, saisir et lire. Faux par défaut. Aussi `CROK_BROWSER_USE`. Lu au démarrage d'une session. Voir [Navigateur et ordinateur](28-browser-and-computer-use.md). |
| `features.campaigns` | `boolean` | `yes` | `user` | Active les correctifs de campagne distants. `CROK_CAMPAIGNS=0` désactive quand même, même quand les requirements le mettent à vrai. |
| `features.cancel_rewind` | `boolean` | `pin` | `user` | Active ou désactive `cancel_rewind`. Vrai par défaut. Aussi `CROK_CANCEL_REWIND`. |
| `features.codebase_indexing` | `boolean / string[]` | `pin` | `user` | Indexation du graphe de la base de code ; vrai indexe les dépôts git, ou passez des globs d'inclusion/exclusion. |
| `features.compaction_detail` | `none / minimal / balanced / verbose` | `yes` | `user` | Niveau de détail littéral du compactage `segments`. Aussi CROK_COMPACTION_DETAIL. |
| `features.compaction_mode` | `summary / transcript / segments` | `yes` | `user` | Stratégie de compactage. Aussi CROK_COMPACTION_MODE. |
| `features.compaction_tool_choice` | `string` | `yes` | `user` | Indication de choix d'outil utilisée pendant le compactage. |
| `features.compaction_verbatim_input` | `boolean` | `pin` | `user` | Active ou désactive `compaction_verbatim_input`. Vrai par défaut. Aussi `CROK_COMPACTION_VERBATIM_INPUT`. |
| `features.computer_use` | `boolean` | `pin` | `user` | L'outil `computer` : voir l'écran et utiliser la souris et le clavier (macOS uniquement). Faux par défaut. Aussi `CROK_COMPUTER_USE`. Lu au démarrage d'une session. Voir [Navigateur et ordinateur](28-browser-and-computer-use.md). |
| `features.dock` | `boolean` | `pin` | `user` | Active ou désactive `dock`. Faux par défaut. Aussi `CROK_DOCK`. |
| `features.feedback` | `boolean` | `pin` | `user` | Active ou désactive `feedback`. Vrai par défaut. Aussi `CROK_FEEDBACK_ENABLED`. |
| `features.feedback_prompt` | `boolean` | `pin` | `user` | Pose la question de commentaire d'une ligne après un tour terminé de la TUI (`/good`, `/not-so-well`, `/dont-show-again`). Vrai par défaut. Aussi `CROK_FEEDBACK_PROMPT`. |
| `features.feedback_trace_card` | `boolean` | `pin` | `user` | Affiche une question de consentement à l'envoi de traces après `/feedback`. Faux par défaut. Aussi `CROK_FEEDBACK_TRACE_CARD`. |
| `features.file_acceleration` | `boolean` | `pin` | `user` | Confie les systèmes de fichiers des sessions locales à un accélérateur de fichiers quand la compilation en installe un. Faux par défaut. Aussi `CROK_FILE_ACCELERATION`. |
| `features.image_edit_model_override` | `string` | `yes` | `user` | Identifiant du modèle Imagine pour image_edit. |
| `features.image_gen` | `boolean` | `pin` | `user` | Active image_gen / `/imagine`. |
| `features.image_gen_model_override` | `string` | `yes` | `user` | Identifiant du modèle Imagine pour image_gen. Vide, il s'en remet à la valeur par défaut configurée à distance. |
| `features.lsp_tools` | `boolean` | `pin` | `user` | Active ou désactive `lsp_tools`. Faux par défaut. Aussi `CROK_LSP_TOOLS`. |
| `features.managed_config` | `boolean` | `yes` | `user` | Récupère managed_config.toml et requirements.toml depuis le déploiement. |
| `features.mcp_auto_restart` | `boolean` | `yes` | `user` | Redémarre automatiquement les serveurs MCP stdio après un échec de transport. Aussi CROK_MCP_AUTO_RESTART. |
| `features.mcp_liveness_watchers` | `boolean` | `yes` | `user` | Interroge les transports MCP et pousse les mises à jour de server_status. Arrêt d'urgence quand c'est faux. |
| `features.mcp_push_server_status` | `boolean` | `yes` | `user` | Le pager s'abonne aux notifications server_status de MCP. La variable d'environnement du processus CROK_MCP_PUSH_SERVER_STATUS l'emporte au lancement. |
| `features.mcp_recursive_config_watch` | `boolean` | `yes` | `user` | Surveille `<cwd>/` et `<cwd>/.grok/` pour détecter les modifications de la configuration MCP du projet. Le nom est impropre ; les surveillances ne sont pas récursives. |
| `features.non_git_warning` | `boolean` | `yes` | `user` | Affiche un avertissement bloquant quand Crok démarre hors d'un dépôt Git. |
| `features.phone_use` | `boolean` | `pin` | `user` | L'outil `phone` : voir et utiliser l'iPhone de l'utilisateur (via la recopie de l'iPhone sur le Mac) ou son téléphone Android (via adb, téléchargé une fois s'il manque). Vrai par défaut. Aussi `CROK_PHONE_USE`. Lu au démarrage d'une session. Voir [Usage du téléphone](29-phone-use.md). |
| `features.remember_mode` | `boolean` | `—` | `—` | Mémorise le dernier mode d'autorisation d'une session à l'autre. Lu uniquement depuis le `config.toml` de l'utilisateur. |
| `features.remote_fetch` | `boolean` | `pin` | `fleet` | Verrouille la récupération distante du catalogue de modèles et des ressources. La valeur gérée l'emporte sur le fichier de l'utilisateur quand les deux sont définies. |
| `features.session_recap` | `boolean` | `pin` | `user` | Active ou désactive `session_recap`. Vrai par défaut. Aussi `CROK_SESSION_RECAP`. |
| `features.session_search` | `boolean` | `pin` | `user` | Active ou désactive `session_search`. Vrai par défaut. Aussi `CROK_SESSION_SEARCH`. |
| `features.subagent_model_inheritance` | `boolean` | `pin` | `user` | Masque l'argument `model` des sous-agents quand tous les modèles que vous pouvez choisir sont des modèles xAI, de sorte que les sous-agents héritent du modèle du parent. Faux par défaut. Aussi `CROK_SUBAGENT_MODEL_INHERITANCE`. Lu au démarrage d'une session ; le changer exige un redémarrage. |
| `features.subagent_worktree_snapshot` | `boolean` | `pin` | `user` | Active ou désactive `subagent_worktree_snapshot`. Faux par défaut. Aussi `CROK_SUBAGENT_WORKTREE_SNAPSHOT`. |
| `features.support_permission` | `boolean` | `yes` | `user` | Autorise l'agent à demander l'autorisation pour exécuter des outils. |
| `features.telemetry` | `boolean / session_metrics / off` | `pin` | `user` | Mode de télémétrie produit. La valeur par défaut en entreprise est off. |
| `features.terminal_theme` | `boolean` | `pin` | `user` | Révèle le thème de couleurs natif du terminal `terminal` pendant son déploiement. Faux par défaut. Aussi `CROK_TERMINAL_THEME`. |
| `features.title_refresh` | `boolean` | `pin` | `user` | Actualisation automatique du titre en début de session. Verrouillez-le dans les requirements pour l'emporter sur CROK_TITLE_REFRESH. |
| `features.turn_summary` | `boolean` | `pin` | `user` | Active ou désactive `turn_summary`. Vrai par défaut. Aussi `CROK_TURN_SUMMARY`. |
| `features.two_pass_compaction` | `boolean` | `pin` | `user` | Active ou désactive `two_pass_compaction`. Vrai par défaut. Aussi `CROK_TWO_PASS_COMPACTION`. |
| `features.video_gen` | `boolean` | `pin` | `user` | Active les outils vidéo / `/imagine-video`. |
| `features.voice_mode` | `boolean` | `pin` | `user` | Active ou désactive `voice_mode`. Vrai par défaut. Aussi `CROK_VOICE_MODE`. |
| `features.web_fetch` | `boolean` | `pin` | `user` | Active ou désactive `web_fetch`. Faux par défaut. Aussi `CROK_WEB_FETCH`. |
| `features.write_file` | `boolean` | `pin` | `user` | Active ou désactive `write_file`. Vrai par défaut. Aussi `CROK_WRITE_FILE`. |
| `features.zdr_access_enabled` | `boolean` | `pin` | `user` | Annonce les outils incompatibles ZDR quand l'équipe est en Zero Data Retention. Aussi `CROK_ZDR_ACCESS_ENABLED`. |

### `feedback`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `feedback.user.command` | `string` | `yes` | `user` | Commande shell qui affiche le nom et l'e-mail en JSON pour les envois de commentaires. |
| `feedback.user.email` | `string[]` | `yes` | `user` | Sources de l'e-mail de l'auteur du commentaire (`git_email` ou une valeur littérale). |
| `feedback.user.name` | `string[]` | `yes` | `user` | Sources du nom de l'auteur du commentaire (`os_user` ou une valeur littérale). |

### `file_acceleration`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `file_acceleration.routes` | `string` | `yes` | `user` | Remplacement de routes passé tel quel à l'accélérateur de fichiers installé ; vide signifie non défini. Aussi `CROK_FILE_ACCELERATION_ROUTES`. |

### `goal`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `goal.enabled` | `boolean` | `yes` | `user` | Active `/goal`. |

### `grok_com_config`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `grok_com_config` | `table` | `yes` | `user` | Paramètres websocket et OAuth/OIDC de Grok.com. `[auth]` en est un alias. |
| `grok_com_config.auth_provider_command` | `string` | `yes` | `user` | Binaire d'authentification externe ; sa sortie standard est le jeton. Avec `endpoints.models_base_url` ou `models_list_url` défini, la liste de ce point d'accès décide des modèles proposés. Aussi CROK_AUTH_PROVIDER_COMMAND. |
| `grok_com_config.auth_provider_label` | `string` | `yes` | `user` | Libellé du bouton de connexion pour un fournisseur d'authentification externe. Aussi CROK_AUTH_PROVIDER_LABEL. |
| `grok_com_config.auth_token_ttl` | `number` | `yes` | `user` | Durée de vie du jeton en secondes pour les fournisseurs qui renvoient un jeton nu. Aussi CROK_AUTH_TOKEN_TTL. |
| `grok_com_config.disable_api_key_auth` | `boolean` | `pin` | `user` | Refuse l'authentification par clé d'API pour que seul l'IdP du déploiement puisse connecter. Aussi CROK_DISABLE_API_KEY_AUTH. |
| `grok_com_config.force_login_team_uuid` | `string / string[]` | `pin` | `user` | Exige la connexion à cet UUID d'équipe, ou à l'un de ceux d'un tableau ; un tableau vide échoue en mode fermé. Aussi CROK_FORCE_LOGIN_TEAM_ID. |
| `grok_com_config.grok_ws_origin` | `string` | `yes` | `user` | Origine websocket pour grok.com. Aussi CROK_WS_ORIGIN. |
| `grok_com_config.grok_ws_url` | `string` | `yes` | `user` | URL websocket du relais. Aussi CROK_WS_URL. |
| `grok_com_config.oauth2` | `table` | `yes` | `user` | Fournisseur OAuth2 utilisé quand l'OIDC d'entreprise n'est pas défini. |
| `grok_com_config.oauth2.client_id` | `string` | `yes` | `user` | Identifiant client OAuth2. Aussi CROK_OAUTH2_CLIENT_ID. |
| `grok_com_config.oauth2.issuer` | `string` | `yes` | `user` | URL de l'émetteur OAuth2. Aussi CROK_OAUTH2_ISSUER. |
| `grok_com_config.oauth2.principal_id` | `string` | `yes` | `user` | Identifiant de principal requis quand `principal_type` est défini. Aussi CROK_OAUTH2_PRINCIPAL_ID. |
| `grok_com_config.oauth2.principal_type` | `string` | `yes` | `user` | Type de principal du jeton, comme Team. Aussi CROK_OAUTH2_PRINCIPAL_TYPE. |
| `grok_com_config.oauth2.referrer` | `string` | `yes` | `user` | Référent pour l'attribution de l'usage OAuth. Aussi CROK_OAUTH2_REFERRER. |
| `grok_com_config.oauth2.scopes` | `string[]` | `yes` | `user` | Portées OAuth2. Aussi CROK_OAUTH2_SCOPES. |
| `grok_com_config.oidc` | `table` | `yes` | `user` | Paramètres du fournisseur d'identité OIDC du client. |
| `grok_com_config.oidc.audience` | `string` | `yes` | `user` | Audience OIDC facultative. Aussi CROK_OIDC_AUDIENCE. |
| `grok_com_config.oidc.client_id` | `string` | `yes` | `user` | Identifiant client OIDC. Aussi CROK_OIDC_CLIENT_ID. |
| `grok_com_config.oidc.issuer` | `string` | `yes` | `user` | URL de l'émetteur OIDC. Aussi CROK_OIDC_ISSUER. |
| `grok_com_config.oidc.scopes` | `string[]` | `yes` | `user` | Portées OIDC. Aussi CROK_OIDC_SCOPES. |
| `grok_com_config.preferred_method` | `api_key / oidc` | `yes` | `user` | Verrouille l'authentification automatique sur une seule méthode, sans repli. |
| `grok_com_config.token_header` | `string` | `yes` | `user` | Nom de l'en-tête qui transporte le jeton d'authentification de la CLI ; par défaut `xai-grok-cli`. |

### `harness`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `harness.wait_for_uploads` | `boolean` | `yes` | `user` | Attend la fin des envois de traces de fin de tour avant de renvoyer la réponse à l'invite. Désactivé par défaut ; les exécutions headless ponctuelles vident plutôt les envois de fin de tour en attente à la sortie, dans un budget minimal obligatoire (environ 150 s : la fenêtre d'analyse plus une tentative d'envoi) que `upload_flush_timeout_secs`, s'il est plus grand, prolonge. |
| `harness.disable_workspace_teleport` | `boolean` | `pin` | `user` | Interrupteur d'arrêt d'urgence des instantanés de l'espace de travail par tour. |

### `hints`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `hints.fork_worktree_mode` | `ask / always / never` | `yes` | `user` | Si `/fork` propose un worktree. |
| `hints.new_session_worktree_mode` | `ask / always / never` | `yes` | `user` | Si `/new` propose un worktree. |

### `hooks`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `hooks.<event>` | `array of tables` | `yes` | `user` | Groupes de correspondance pour un événement du cycle de vie comme PreToolUse ou Stop. Voir Hooks. |
| `hooks.<event>[].hooks[].command` | `string` | `yes` | `user` | Commande à exécuter pour ce hook. `$VAR` n'est pas développée au chargement. |
| `hooks.<event>[].hooks[].type` | `command` | `yes` | `user` | Type de gestionnaire du hook. Les hooks de type commande sont pris en charge. |
| `hooks.<event>[].matcher` | `string` | `yes` | `user` | Filtre sur le nom d'outil pour ce groupe de hooks. |

### `long_reasoning_reminder`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `long_reasoning_reminder.enabled` | `boolean` | `yes` | `user` | Injecte en cours de tour un rappel de raisonner brièvement après un appel de modèle au long raisonnement caché. Faux par défaut. Aussi `CROK_LONG_REASONING_REMINDER` (un mot booléen, ou un objet JSON de la forme de cette table). |
| `long_reasoning_reminder.tokens` | `integer` | `yes` | `user` | Jetons de raisonnement dans un appel de modèle qui comptent comme longs. 1000 par défaut, borné à 100–200000. Aussi `tokens` dans l'objet JSON `CROK_LONG_REASONING_REMINDER`. |
| `long_reasoning_reminder.delay` | `integer` | `yes` | `user` | Appels de modèle à attendre après l'appel long avant le rappel. 1 par défaut, borné à 0–10. Aussi `delay` dans l'objet JSON `CROK_LONG_REASONING_REMINDER`. |

### `managed_mcps`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `managed_mcps.enabled` | `boolean` | `pin` | `user` | Récupère les configurations MCP gérées au démarrage. Aussi CROK_MANAGED_MCPS_ENABLED. |
| `managed_mcps.gateway_tools_enabled` | `boolean` | `yes` | `user` | Expose les outils de la passerelle MCP gérée. Aussi CROK_MANAGED_MCP_GATEWAY_TOOLS_ENABLED. |

### `marketplace`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `marketplace.sources` | `array of tables` | `yes` | `user` | Dépôts du marketplace de plugins `[[marketplace.sources]]`. |
| `marketplace.require_sha` | `boolean` | `yes` | `user` | Uniquement pour durcir : les installations et mises à jour de plugins distants doivent verrouiller un sha de commit complet. Aussi `CROK_MARKETPLACE_REQUIRE_SHA`. Ni cette clé ni la variable d'environnement ne peuvent désactiver de nouveau cette porte. |

### `mcp`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `mcp.max_output_bytes` | `number` | `yes` | `user` | Plafonne la taille de la sortie des outils MCP, en octets. Les fichiers de projet peuvent le définir. |

### `mcp_servers`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `mcp_servers.<name>.args` | `string[]` | `yes` | `user` | `args` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.bearer_token_env_var` | `string` | `yes` | `user` | `bearer_token_env_var` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.bearer_token_file` | `string` | `yes` | `user` | `bearer_token_file` de `[mcp_servers.<name>]` sur un serveur MCP HTTP : chemin absolu ou en `~/` vers un jeton bearer, relu à chaque requête. |
| `mcp_servers.<name>.command` | `string` | `yes` | `user` | `command` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.cwd` | `string` | `yes` | `user` | `cwd` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.enabled` | `boolean` | `yes` | `user` | `enabled` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.env` | `table` | `yes` | `user` | `env` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.expose_image_base64` | `boolean` | `yes` | `user` | `expose_image_base64` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.headers` | `table` | `yes` | `user` | `headers` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.oauth` | `table` | `yes` | `user` | `oauth` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.oauth_client_id` | `string` | `yes` | `user` | `oauth_client_id` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.oauth_client_secret_env_var` | `string` | `yes` | `user` | `oauth_client_secret_env_var` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.oauth_scopes` | `string[]` | `yes` | `user` | `oauth_scopes` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.setup` | `table` | `yes` | `user` | `setup` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.startup_timeout_sec` | `number` | `yes` | `user` | `startup_timeout_sec` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.tool_timeout_sec` | `number` | `yes` | `user` | `tool_timeout_sec` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.tool_timeouts` | `table` | `yes` | `user` | `tool_timeouts` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.type` | `string` | `yes` | `user` | `type` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |
| `mcp_servers.<name>.url` | `string` | `yes` | `user` | `url` de `[mcp_servers.<name>]` sur un serveur MCP stdio ou HTTP. |

### `memory`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `memory.enabled` | `boolean` | `pin` | `user` | Ancien interrupteur de la mémoire. Aussi `CROK_MEMORY` ; supplanté quand la porte v2 est activée. |
| `memory_v2.enabled` | `boolean` | `pin` | `user` | Interrupteur principal de la mémoire v2. Quand il est vrai, la v2 l'emporte sur l'ancien `memory.enabled`. Quand il est faux ou absent, l'activation de l'ancienne mémoire est résolue normalement. Par défaut : `false`. |
| `memory_v2.rollout` | `"off"`, `"record_only"`, `"shadow"`, `"active"` | — | `user` | Contrôle avancé de déploiement progressif pour les nouvelles sessions v2. Par défaut : `"active"` après activation de la v2. La plupart des utilisateurs devraient le laisser non défini. |
| `memory_v2.capture_status_enabled` | `boolean` | — | `user` | Affiche dans l'interface, pour le débogage, les messages du cycle de vie de capture de la mémoire v2. Les captures réussies sont dépliables et incluent le contenu généré ainsi que des liens vers les fichiers d'observations validés. La télémétrie et les journaux de débogage sont toujours enregistrés. Par défaut : `false`. |
| `memory_v2.capture_enabled` | `boolean` | — | `user` | Active l'extraction et la capture d'observations de la mémoire v2. Par défaut : `true`. |
| `memory_v2.automatic_dream_enabled` | `boolean` | — | `user` | Active le Dream de la mémoire v2 déclenché par événements. Par défaut : `true`. |
| `memory_v2.manual_dream_enabled` | `boolean` | — | `user` | Active le Dream de la mémoire v2 demandé explicitement. Par défaut : `true`. |
| `memory_v2.batch_dream_enabled` | `boolean` | — | `user` | Exécute le Dream actif de la mémoire v2 comme Dream par lots, qui intègre les notes aux sujets par lots avec le catalogue complet des sujets ; une valeur locale l'emporte sur le `memory_v2.batch_dream_enabled` distant, puis vaut `false` par défaut. |
| `memory_v2.batch_dream_max_run_secs` | `number` | — | `user` | Plafonne en secondes une exécution de Dream par lots, `1800` par défaut, borné à `60`–`3600` ; les notes non terminées restent dans la boîte de réception. Une valeur locale l'emporte sur le `memory_v2.batch_dream_max_run_secs` distant. |
| `memory_v2.batch_dream_max_calls_per_batch` | `number` | — | `user` | Plafonne les appels de modèle par lot de Dream par lots, `6` par défaut, borné à `2`–`16`. Une valeur locale l'emporte sur le `memory_v2.batch_dream_max_calls_per_batch` distant. |
| `memory_v2.batch_dream_max_batch_note_bytes` | `number` | — | `user` | Plafonne les octets de notes dans un lot de Dream par lots, `98304` par défaut, borné à `16384`–`262144`. Une valeur locale l'emporte sur le `memory_v2.batch_dream_max_batch_note_bytes` distant. |
| `memory_v2.compact_index_enabled` | `boolean` | — | `user` | Injecte dans le prompt système un index de la mémoire limité aux titres (sans descriptions de sujets ni observations en attente) pour que plus de sujets tiennent dans le budget de 8 KiB ; les entrées titrées sont ordonnées selon la fréquence à laquelle l'agent a lu chaque sujet, et le `MEMORY.md` sur disque est rendu de la même façon. Une valeur locale l'emporte sur le `memory_v2.compact_index_enabled` distant. Par défaut : `false`. |
| `memory_v2.file_writes_enabled` | `boolean` | — | `user` | Active toute modification de fichiers de la mémoire v2 ; `false` échoue en mode fermé avant la création de l'ossature. Par défaut : `true`. |
| `memory_v2.archived_retention_days` | `number` | — | `user` | Conserve les fichiers d'observations archivés de la mémoire v2 pendant ce nombre de jours. Par défaut : `30`. |
| `memory_v2.job_retention_days` | `number` | — | `user` | Conserve les métadonnées des tâches de capture terminées de la mémoire v2 pendant ce nombre de jours. Par défaut : `14`. |

### `model`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `model.<id>` | `table` | `yes` | `user` | Remplacement par modèle ou définition BYOK. Préférez `env_key` à `api_key` en ligne. |
| `model.<id>.agent_type` | `string` | `yes` | `user` | Type de définition d'agent associé à ce modèle. |
| `model.<id>.api_backend` | `chat_completions / responses / messages` | `yes` | `user` | Protocole de communication pour ce modèle. |
| `model.<id>.api_base_url` | `string` | `yes` | `user` | Base d'API alternative utilisée avec la résolution de XAI_API_KEY. |
| `model.<id>.api_key` | `string` | `yes` | `user` | Clé d'API en ligne. Préférez `env_key`. Pas un secret à mettre dans un dépôt partagé. |
| `model.<id>.auth_provider` | `string` | `yes` | `user` | Nom d'un assistant `[auth_provider.<name>]` qui émet le jeton bearer de ce modèle. |
| `model.<id>.auto_compact_threshold_percent` | `integer` | `yes` | `user` | Seuil de compactage automatique par modèle (0-100). |
| `model.<id>.base_url` | `string` | `yes` | `user` | URL de base du point d'accès du fournisseur. |
| `model.<id>.compaction_at_tokens` | `number / table` | `yes` | `user` | Seuil de jetons qui déclenche le compactage pour ce modèle. |
| `model.<id>.compactions_remaining` | `string / table` | `yes` | `user` | Comment est envoyé le contexte restant après compactage. Alias `send_compactions_remaining`. |
| `model.<id>.context_window` | `number` | `yes` | `user` | Jetons de la fenêtre de contexte ; pilote le moment du compactage automatique. |
| `model.<id>.description` | `string` | `yes` | `user` | Description facultative affichée dans le sélecteur. |
| `model.<id>.env_http_headers` | `map<string,string>` | `yes` | `user` | En-têtes HTTP renseignés à partir de variables d'environnement quand elles sont définies. |
| `model.<id>.env_key` | `string / string[]` | `yes` | `user` | Nom(s) de la ou des variables d'environnement contenant la clé d'API du fournisseur. |
| `model.<id>.extra_headers` | `map<string,string>` | `yes` | `user` | En-têtes par requête pour ce modèle. |
| `model.<id>.hidden` | `boolean` | `yes` | `user` | Masque ce modèle du sélecteur. Toujours utilisable via `-m`. |
| `model.<id>.inference_idle_timeout_secs` | `number` | `yes` | `user` | Délai d'inactivité de l'inférence en flux sur ce modèle. |
| `model.<id>.max_completion_tokens` | `number` | `yes` | `user` | Nombre maximal de jetons de complétion par modèle. |
| `model.<id>.max_request_bytes` | `number` | `yes` | `user` | Plafond du corps de requête du fournisseur sous lequel les images en ligne sont évincées pour rester. Non défini, il hérite de la valeur de `[model_providers.<id>]`, puis de la valeur par défaut de `api_backend` : 30 MB pour `messages`, 50 MiB sinon. |
| `model.<id>.max_retries` | `number` | `yes` | `user` | Nouvelles tentatives d'inférence pour ce modèle. |
| `model.<id>.model` | `string` | `yes` | `user` | Identifiant du modèle envoyé à l'API. |
| `model.<id>.model_family` | `string` | `yes` | `user` | Identifiant de famille utilisé pour le compactage et le regroupement des capacités. |
| `model.<id>.model_provider` | `string` | `yes` | `user` | Identifiant du fournisseur nommé `[model_providers.<name>]` pour ce modèle. |
| `model.<id>.mtls_cert_dir` | `string` | `yes` | `user` | Répertoire contenant l'identité mTLS du point d'accès du modèle sous la forme `client.crt` et `client.key`, ou `tls.crt` et `tls.key` ; la configuration est rejetée sauf si le même modèle a une seule `base_url` HTTPS et pas de `api_base_url`, et les requêtes ne suivent pas les redirections. |
| `model.<id>.name` | `string` | `yes` | `user` | Libellé affiché dans le sélecteur de modèle. |
| `model.<id>.notice` | `table` (`severity` = `info / warning / critical`, `text`, `label`) | `yes` | `user` | Message affiché au-dessus de l'invite tant que ce modèle est sélectionné, effacé pour ce modèle par un `text` vide. |
| `model.<id>.query_params` | `map<string,string>` | `yes` | `user` | Paramètres de requête supplémentaires sur les requêtes de ce modèle. |
| `model.<id>.rate_limit_retry_threshold` | `number` | `yes` | `user` | Plafond du nombre total de tentatives pour les requêtes limitées en débit, borné par le `max_retries` résolu ; quand il est configuré, il désactive la boucle d'attente 429 distincte des sous-agents. |
| `model.<id>.reasoning_effort` | `string` | `yes` | `user` | Effort par modèle obsolète ; préférez `reasoning_efforts`. |
| `model.<id>.reasoning_efforts` | `array of tables` | `yes` | `user` | Valeurs d'effort de raisonnement autorisées pour ce modèle. Quand elles sont omises, le menu provient de la ligne `/v1/models` du point d'accès (`reasoning_efforts`, ou `capabilities.reasoning_effort` quand elle est absente). |
| `model.<id>.reasoning_summary` | `none / auto / concise / detailed` | `yes` | `user` | `reasoning.summary` de l'API Responses pour ce modèle ; `concise` par défaut. `none` omet le champ pour les points d'accès qui le rejettent (par ex. AWS Bedrock Mantle). |
| `model.<id>.show_model_fingerprint` | `boolean` | `yes` | `user` | Affiche dans l'interface l'empreinte du modèle du fournisseur quand elle est présente. |
| `model.<id>.stream_tool_calls` | `boolean` | `yes` | `user` | Forme de la requête de diffusion en flux des appels d'outils, par modèle. |
| `model.<id>.subagent_rate_limit_max_attempts` | `number` | `yes` | `user` | Nombre maximal de tentatives de la boucle d'attente 429 des sous-agents quand `rate_limit_retry_threshold` n'est pas défini ; 8 par défaut, 32 au maximum, et `0` désactive la boucle d'attente. |
| `model.<id>.supported_in_api` | `boolean` | `yes` | `user` | Si cette entrée du catalogue est proposée comme modèle de l'API publique. |
| `model.<id>.supports_backend_search` | `boolean` | `yes` | `user` | Si le point d'accès prend en charge les outils de recherche côté serveur hébergés par Grok. |
| `model.<id>.supports_reasoning_effort` | `boolean` | `yes` | `user` | Obsolète ; préférez `reasoning_efforts`. Un `false` explicite garde le modèle hors de tout menu dont il hériterait autrement depuis le point d'accès ou depuis une entrée de catalogue du même modèle. |
| `model.<id>.system_prompt_label` | `string` | `yes` | `user` | Libellé d'identité du prompt système par modèle. |
| `model.<id>.temperature` | `number` | `yes` | `user` | Température d'échantillonnage par modèle. |
| `model.<id>.top_p` | `number` | `yes` | `user` | top_p par modèle. |
| `model.<id>.use_concise` | `boolean` | `yes` | `user` | Utilise le pack de descriptions d'outils concises pour ce modèle. |

### `model_providers`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `model_providers.<name>` | `table` | `yes` | `user` | Définition d'un fournisseur de modèles personnalisé nommé. |

### `models`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `models.agent_type` | `string` | `yes` | `user` | agent_type de repli pour les modèles sans remplacement propre. |
| `models.allowed_models` | `string[]` | `pin` | `user` | Liste d'autorisation par glob pour le sélecteur de modèle, la valeur par défaut et `-m`, ignorée hors de `requirements.toml` quand `auth_provider_command` et un point d'accès de modèles personnalisé sont définis. Vide signifie aucune restriction. |
| `models.default` | `string` | `pin` | `user` | Modèle utilisé pour les nouvelles sessions. Aussi `CROK_DEFAULT_MODEL`, `--model`, `-m`. |
| `models.default_reasoning_effort` | `string` | `yes` | `user` | Effort de raisonnement par défaut du modèle par défaut quand le modèle le prend en charge. |
| `models.disabled_models` | `string[]` | `yes` | `user` | Retire ces ID de modèles du catalogue. L'emporte sur `hidden_models`. |
| `models.extra_headers` | `map<string,string>` | `yes` | `user` | En-têtes de requête appliqués à chaque modèle ; les clés par modèle l'emportent. |
| `models.hidden_models` | `string[]` | `yes` | `user` | Masque ces ID de modèles du sélecteur ; `-m` peut toujours les sélectionner. |
| `models.image_description` | `string` | `yes` | `user` | Modèle de vision utilisé pour transcrire les images fournies par l'utilisateur. |
| `models.inference_idle_timeout_secs` | `number` | `yes` | `user` | Délai d'inactivité global de l'inférence en flux quand un modèle ne le définit pas. |
| `models.max_completion_tokens` | `number` | `yes` | `user` | Valeur globale par défaut du nombre maximal de jetons de complétion quand un modèle ne le définit pas. |
| `models.max_retries` | `number` | `yes` | `user` | Valeur globale par défaut des nouvelles tentatives d'inférence quand un modèle ne la définit pas. |
| `models.prompt_suggestion` | `string` | `yes` | `user` | Modèle imposé pour le texte fantôme de la prochaine invite. Non défini, on passe au distant, puis au modèle de la session. |
| `models.rate_limit_retry_threshold` | `number` | `yes` | `user` | Plafond global du nombre total de tentatives pour les requêtes limitées en débit quand un modèle ne le définit pas, borné par le `max_retries` résolu ; quand il est configuré, il désactive la boucle d'attente 429 distincte des sous-agents. |
| `models.session_summary` | `string` | `yes` | `user` | Accepté pour la compatibilité. Les titres de session utilisent le modèle actuel de la session. |
| `models.stream_tool_calls` | `boolean` | `yes` | `user` | Forme globale de la requête de diffusion en flux des appels d'outils ; certains points d'accès BYOK exigent false. |
| `models.subagent_rate_limit_max_attempts` | `number` | `yes` | `user` | Valeur globale par défaut du nombre de tentatives de la boucle d'attente 429 des sous-agents quand `rate_limit_retry_threshold` n'est pas défini ; 8 par défaut, 32 au maximum, et `0` désactive la boucle d'attente. |
| `models.temperature` | `number` | `yes` | `user` | Valeur globale par défaut de la température d'échantillonnage quand un modèle ne la définit pas. |
| `models.top_p` | `number` | `yes` | `user` | Valeur globale par défaut de top_p quand un modèle ne la définit pas. |
| `models.web_search` | `string` | `pin` | `user` | Modèle utilisé par l'outil client `web_search`. Aussi `CROK_WEB_SEARCH_MODEL`. |

### `path_not_found_hints`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `path_not_found_hints` | `boolean` | `yes` | `user` | Enrichit les erreurs de chemin introuvable avec des rappels sur le répertoire courant et des suggestions de noms proches. |

### `paths`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `paths.extra_rule_dirs` | `string[]` | `yes` | `user` | Répertoires de règles supplémentaires (absolus ou `~/…` ; chacun contient des `*.md`), chargés après les règles du répertoire personnel. |
| `paths.extra_skill_dirs` | `string[]` | `yes` | `user` | Enregistre les répertoires de skills de `/import-claude` que l'injection de skills ignore au profit de `[skills] paths`. |

### `permission`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `permission.allow` | `string[]` | `yes` | `user` | Règles d'autorisation compactes comme `Bash(git *)`. Refuser l'emporte sur demander, qui l'emporte sur autoriser. Les fichiers de projet peuvent le définir. |
| `permission.ask` | `string[]` | `yes` | `user` | Règles de demande compactes. Les fichiers de projet peuvent le définir. |
| `permission.deny` | `string[]` | `yes` | `user` | Règles de refus compactes. Les fichiers de projet peuvent le définir. |
| `permission.rules` | `array of tables` | `yes` | `user` | Règles détaillées sous forme d'objets action/outil/motif. Les fichiers de projet peuvent le définir. |

### `plugins`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `plugins.disabled` | `string[]` | `yes` | `user` | ID de plugins à découvrir mais à ne pas charger. Les fichiers de projet peuvent le définir. |
| `plugins.enabled` | `string[]` | `yes` | `user` | ID de plugins à activer ; nécessaire pour les plugins de projet désactivés par défaut. |
| `plugins.paths` | `string[]` | `yes` | `user` | Répertoires de plugins supplémentaires. Les fichiers de projet peuvent le définir quand le dossier est approuvé. |

### `privacy`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `privacy.privacy_banner_acked` | `string` | `—` | `—` | Horodatage UTC au format RFC 3339 de la fermeture de la bannière de confidentialité locale. Le pager ne lit que le `config.toml` de l'utilisateur. |

### `relay`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `relay.enabled` | `boolean` | `yes` | `user` | Active la synchronisation des sessions par relais. |

### `remote`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `remote.enabled` | `boolean` | `no` | `user` | Tant que cet ordinateur est connecté au [contrôle à distance](30-remote-control.md), reflète ses sessions et accepte les invites venant des téléphones et du web. Vrai par défaut. Aussi `CROK_REMOTE_CONTROL`. Vérifié toutes les quelques secondes par les sessions en cours. |
| `remote.url` | `string` | `no` | `user` | Un relais de contrôle à distance qui vous appartient (une URL de déploiement Convex, `https://<name>.convex.cloud`) à la place de celui intégré à crok. Non défini par défaut. Aussi `CROK_REMOTE_URL`. |

### `sandbox`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `sandbox.auto_allow_bash` | `boolean` | `pin` | `user` | Ignore les demandes d'autorisation de bash quand un profil de sandbox est actif. Aussi CROK_SANDBOX_AUTO_ALLOW_BASH. |
| `sandbox.profile` | `off / workspace / read-only / strict / string` | `pin` | `user` | Profil de sandbox du système de fichiers. Aussi `--sandbox` et CROK_SANDBOX. |

### `session`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `session.auto_compact_threshold_percent` | `integer` | `yes` | `user` | Compacte automatiquement quand l'utilisation du contexte atteint ce pourcentage (0–100). |
| `session.load_envrc` | `boolean` | `yes` | `user` | Injecte les variables de `.envrc` dans bash. |

### `shell_environment_policy`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `shell_environment_policy.exclude` | `string[]` | `yes` | `user` | Noms de variables d'environnement à retirer de bash. Autorisé par liste pour la superposition. |
| `shell_environment_policy.ignore_default_excludes` | `boolean` | `yes` | `user` | Ignore la liste de refus intégrée des variables d'environnement. Autorisé par liste pour la superposition. |
| `shell_environment_policy.include_only` | `string[]` | `yes` | `user` | Si défini, bash n'hérite que de ces noms de variables d'environnement. Autorisé par liste pour la superposition. |
| `shell_environment_policy.inherit` | `string` | `yes` | `user` | Quels noms de variables d'environnement du parent bash hérite. Autorisé par liste pour la superposition ; ne peut pas injecter de valeurs. |
| `shell_environment_policy.set` | `map<string,string>` | `yes` | `user` | Injecte des valeurs d'environnement dans bash. Non autorisé par liste pour la superposition. |

### `skills`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `skills.disabled` | `string[]` | `yes` | `user` | Noms de skills à découvrir mais à ne pas activer. |
| `skills.paths` | `string[]` | `yes` | `user` | Répertoires de skills supplémentaires. |

### `storage`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `storage.cleanup_ttl_days` | `integer` | `yes` | `user` | Jours pendant lesquels une session peut rester inactive avant que son dossier soit supprimé ; les médias et les journaux de terminal plus anciens sont élagués dans les sessions actives ; non défini ou `0` désactive le nettoyage. |

### `subagents`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `subagents.enabled` | `boolean` | `pin` | `user` | Interrupteur principal des sous-agents / de l'outil task, vrai par défaut même quand d'autres clés `subagents.*` sont définies. Aussi CROK_SUBAGENTS ou `--no-subagents`. |
| `subagents.limit_behavior` | `queue / fail` | `yes` | `user` | Que faire quand le plafond de sous-agents simultanés est atteint. |
| `subagents.max_concurrent` | `integer` | `yes` | `user` | Nombre maximal de sous-agents simultanés. |
| `subagents.max_depth` | `integer` | `yes` | `user` | Profondeur maximale d'imbrication des sous-agents (borné à ≥1). |
| `subagents.models.<name>` | `string` | `yes` | `user` | Remplacement de l'identifiant de modèle par sous-agent. |
| `subagents.toggle.<name>` | `boolean` | `yes` | `user` | Active ou désactive un type de sous-agent individuel. Les agents omis sont activés par défaut. |

### `telemetry`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `telemetry.otel_enabled` | `boolean` | `pin` | `user` | Interrupteur principal d'OTEL externe. Aussi CROK_EXTERNAL_OTEL. |
| `telemetry.otel_metrics_exporter` | `otlp / console / none` | `pin` | `user` | Exportateur de métriques OTEL externe. Aussi OTEL_METRICS_EXPORTER. |
| `telemetry.otel_logs_exporter` | `otlp / console / none` | `pin` | `user` | Exportateur de journaux OTEL externe. Aussi OTEL_LOGS_EXPORTER. |
| `telemetry.otel_endpoint` | `string` | `pin` | `user` | Point d'accès OTLP externe de base. Aussi OTEL_EXPORTER_OTLP_ENDPOINT. Le verrouillage retire l'environnement du développeur et les fichiers utilisateur/gérés voisins non listés, sauf ceux listés. |
| `telemetry.otel_logs_endpoint` | `string` | `pin` | `user` | Point d'accès OTLP du signal de journaux (tel quel). Aussi OTEL_EXPORTER_OTLP_LOGS_ENDPOINT. |
| `telemetry.otel_metrics_endpoint` | `string` | `pin` | `user` | Point d'accès OTLP du signal de métriques (tel quel). Aussi OTEL_EXPORTER_OTLP_METRICS_ENDPOINT. |
| `telemetry.otel_protocol` | `http/protobuf / grpc` | `pin` | `user` | Transport OTLP externe. Aussi OTEL_EXPORTER_OTLP_PROTOCOL. Le verrouillage retire l'environnement de protocole par signal et les fichiers voisins non listés, sauf ceux listés. |
| `telemetry.otel_logs_protocol` | `http/protobuf / grpc` | `pin` | `user` | Protocole OTLP du signal de journaux. Aussi OTEL_EXPORTER_OTLP_LOGS_PROTOCOL. |
| `telemetry.otel_metrics_protocol` | `http/protobuf / grpc` | `pin` | `user` | Protocole OTLP du signal de métriques. Aussi OTEL_EXPORTER_OTLP_METRICS_PROTOCOL. |
| `telemetry.otel_timeout` | `number` | `pin` | `user` | Délai d'exportation en millisecondes. Aussi OTEL_EXPORTER_OTLP_TIMEOUT. |
| `telemetry.otel_metric_export_interval` | `number` | `pin` | `user` | Intervalle d'exportation des métriques en millisecondes. Aussi OTEL_METRIC_EXPORT_INTERVAL. |
| `telemetry.otel_certificate` | `string` | `pin` | `user` | Chemin PEM de certificats d'AC supplémentaires pour le collecteur. Aussi OTEL_EXPORTER_OTLP_CERTIFICATE. Le verrouillage de l'AC ne retire **pas** les points d'accès. |
| `telemetry.otel_logs_certificate` | `string` | `pin` | `user` | Chemin PEM de l'AC du signal de journaux. Aussi OTEL_EXPORTER_OTLP_LOGS_CERTIFICATE. |
| `telemetry.otel_metrics_certificate` | `string` | `pin` | `user` | Chemin PEM de l'AC du signal de métriques. Aussi OTEL_EXPORTER_OTLP_METRICS_CERTIFICATE. |
| `telemetry.otel_client_certificate` | `string` | `pin` | `user` | Chemin PEM du certificat client mTLS. Aussi OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE. Le verrouillage retire les copies d'identifiants, les points d'accès du développeur et les fichiers voisins non listés. |
| `telemetry.otel_client_key` | `string` | `pin` | `user` | Chemin PEM de la clé client mTLS. Les jetons ne vivent jamais dans ce fichier. Aussi OTEL_EXPORTER_OTLP_CLIENT_KEY. |
| `telemetry.otel_logs_client_certificate` | `string` | `pin` | `user` | Chemin PEM du certificat client mTLS du signal de journaux. Aussi OTEL_EXPORTER_OTLP_LOGS_CLIENT_CERTIFICATE. |
| `telemetry.otel_logs_client_key` | `string` | `pin` | `user` | Chemin PEM de la clé client mTLS du signal de journaux. Aussi OTEL_EXPORTER_OTLP_LOGS_CLIENT_KEY. |
| `telemetry.otel_metrics_client_certificate` | `string` | `pin` | `user` | Chemin PEM du certificat client mTLS du signal de métriques. Aussi OTEL_EXPORTER_OTLP_METRICS_CLIENT_CERTIFICATE. |
| `telemetry.otel_metrics_client_key` | `string` | `pin` | `user` | Chemin PEM de la clé client mTLS du signal de métriques. Aussi OTEL_EXPORTER_OTLP_METRICS_CLIENT_KEY. |
| `telemetry.otel_metrics_include_session_id` | `boolean` | `pin` | `user` | Joint session.id aux métriques. Aussi OTEL_METRICS_INCLUDE_SESSION_ID. |
| `telemetry.otel_log_user_prompts` | `boolean` | `pin` | `user` | Porte de contenu pour le texte des invites sur grok_code.user_prompt. Aussi OTEL_LOG_USER_PROMPTS. Verrouiller une porte de contenu sans lister une porte voisine désactive par défaut la porte voisine omise. |
| `telemetry.otel_log_tool_details` | `boolean` | `pin` | `user` | Porte de métadonnées pour l'aperçu des arguments d'outils, les chemins et les noms littéraux. Recommandée activée pour la jointure avec un SIEM. Aussi OTEL_LOG_TOOL_DETAILS. N'inclut pas les corps complets. |
| `telemetry.otel_log_assistant_responses` | `boolean` | `pin` | `user` | Porte de contenu pour le texte de grok_code.assistant_response. Non définie, elle suit otel_log_user_prompts, sauf si une porte voisine est verrouillée dans les requirements. Un OTEL_LOG_USER_PROMPTS=1 seulement dans l'environnement doit la mettre à 0 (ou la verrouiller à faux) pour un flux d'invites uniquement. Aussi OTEL_LOG_ASSISTANT_RESPONSES. |
| `telemetry.otel_log_tool_content` | `boolean` | `pin` | `user` | Porte de corps pour tool_input, tool_output, full_command et error_message. Indépendante des détails ; désactivée par défaut. CONTENT seul perd les noms MCP et les chemins littéraux. Aussi OTEL_LOG_TOOL_CONTENT. |
| `telemetry.trace_upload` | `boolean` | `pin` | `user` | Envoie les traces de session. Le verrouillage des requirements l'emporte sur la configuration de l'utilisateur. |

### `tools`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `tools.disable_zdr_incompatible_tools` | `boolean` | `yes` | `user` | Restreint les outils qui nécessitent une sortie hébergée par xAI sous ZDR. Aussi CROK_DISABLE_ZDR_INCOMPATIBLE_TOOLS. |
| `tools.media_gen.max_parallel_image_gen_calls` | `integer` | `yes` | `user` | Plafonne les appels parallèles image_gen/image_edit dans une même étape du modèle. Aussi CROK_MAX_PARALLEL_IMAGE_GEN_CALLS. |
| `tools.media_gen.max_parallel_video_gen_calls` | `integer` | `yes` | `user` | Plafonne les appels parallèles video_gen dans une même étape du modèle. Aussi CROK_MAX_PARALLEL_VIDEO_GEN_CALLS. |
| `tools.respect_gitignore` | `boolean` | `pin` | `user` | Quand c'est vrai, les outils de recherche et de lecture ignorent les fichiers ignorés par git. Aussi CROK_RESPECT_GITIGNORE. |
| `tools.zdr_video_output_s3` | `table` | `yes` | `user` | Bucket S3 de l'équipe pour la sortie vidéo ZDR. Voir ZDR Video Storage. |

### `toolset`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `toolset.ask_user_question.timeout_secs` | `number` | `yes` | `user` | Délai d'expiration de l'outil ask_user_question. |
| `toolset.bash.auto_background_on_timeout` | `boolean` | `yes` | `user` | Met la commande en arrière-plan quand le délai au premier plan expire. |
| `toolset.bash.login_shell_capture` | `boolean` | `yes` | `user` | Capture l'environnement du shell de connexion de l'utilisateur pour bash. Autorisé par liste pour la superposition. |
| `toolset.bash.max_timeout_secs` | `number` | `yes` | `user` | Plafond des délais au premier plan demandés par le modèle. |
| `toolset.bash.output_byte_limit` | `number` | `yes` | `user` | Sortie bash capturée maximale, en octets. |
| `toolset.bash.timeout_secs` | `number` | `yes` | `user` | Délai d'expiration d'une commande bash au premier plan, en secondes. |
| `toolset.browser.allowed_domains` | `string[]` | `yes` | `user` | Hôtes que le `navigate` de l'outil de navigateur peut ouvrir, sous-domaines compris. Non défini, tous les hôtes sont autorisés. |
| `toolset.browser.blocked_domains` | `string[]` | `yes` | `user` | Hôtes que `navigate` refuse, sous-domaines compris. |
| `toolset.browser.executable` | `string` | `yes` | `user` | Le navigateur basé sur Chromium à exécuter. Par défaut : le premier trouvé parmi Chrome, Chromium, Edge ou Brave. |
| `toolset.browser.file_upload` | `boolean` | `yes` | `user` | Propose `file_upload`, pour les fichiers situés dans le répertoire de travail de la session. Vrai par défaut. |
| `toolset.browser.headless` | `boolean` | `yes` | `user` | Exécute le navigateur sans fenêtre (`profile = "crok"` uniquement). Faux par défaut. |
| `toolset.browser.javascript` | `boolean` | `yes` | `user` | Propose `javascript_exec` ; chaque script est approuvé séparément. Vrai par défaut. |
| `toolset.browser.profile` | `string` | `yes` | `user` | `"user"` : une fenêtre de votre propre navigateur, sur le profil que vous avez utilisé en dernier, connecté à vos comptes (activez une fois le débogage à distance sur `chrome://inspect/#remote-debugging` ; Chrome demande d'autoriser chaque session). `"crok"` : un navigateur avec un profil propre à Crok. Par défaut `"user"`. |
| `toolset.browser.profile_dir` | `string` | `yes` | `user` | Chemin absolu. Avec `profile = "crok"`, le profil du navigateur (par défaut `$CROK_HOME/browser/profile`) ; avec `"user"`, le dossier de données utilisateur de votre navigateur quand ce n'est pas le dossier habituel. |
| `toolset.file_toolset` | `standard / hashline` | `yes` | `user` | Schéma de l'outil de modification de fichiers. |
| `toolset.web_fetch.allowed_domains` | `string[]` | `yes` | `user` | Remplacement de la liste d'autorisation de domaines pour web_fetch. |
| `toolset.web_fetch.proxy_endpoint` | `string` | `yes` | `user` | URL du proxy de sortie pour web_fetch. Aussi CROK_WEB_FETCH_PROXY. |
| `toolset.web_search.allowed_domains` | `string[]` | `yes` | `user` | Liste d'autorisation de domaines pour le web_search client. Autorisé par liste pour la superposition. |
| `toolset.web_search.excluded_domains` | `string[]` | `yes` | `user` | Liste de refus de domaines pour le web_search client. Autorisé par liste pour la superposition. |

### `ui`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `ui.approval_mode` | `string` | `yes` | `user` | Obsolète ; utilisez `ui.permission_mode`. |
| `ui.auto_dark_theme` | `string` | `yes` | `user` | Thème affiché par le terminal quand `theme = auto`. |
| `ui.auto_light_theme` | `string` | `yes` | `user` | Inutilisé : le terminal est toujours sombre quand `theme = auto`. |
| `ui.cancel_subagents_on_turn_cancel` | `ask / always_stop / always_continue` | `yes` | `user` | Que faire des sous-agents en cours quand on annule un tour parent. |
| `ui.collapsed_edit_blocks` | `boolean` | `yes` | `user` | Affiche les modifications sous forme de résumés d'une ligne +N/-M. Aussi CROK_COLLAPSED_EDIT_BLOCKS. |
| `ui.combine_queued_prompts` | `boolean` | `yes` | `user` | Fusionne les suivis simples consécutifs en un seul tour. |
| `ui.compact_mode` | `boolean` | `yes` | `user` | Marges des messages plus denses. Aussi `/compact-mode`. |
| `ui.confirm_before_rewind` | `boolean` | `yes` | `user` | Demande confirmation avant de rembobiner l'historique de la conversation. |
| `ui.dashboard_preview` | `boolean` | `yes` | `user` | L'aperçu du tableau de bord et le panneau de réponse apparaissent par défaut (Apparence dans `/settings`). |
| `ui.contextual_hints.image_input` | `boolean` | `yes` | `user` | Astuce de collage d'image depuis le presse-papiers quand le modèle accepte les images. |
| `ui.contextual_hints.plan_mode` | `boolean` | `yes` | `user` | Suggère le mode plan (Shift+Tab) pour les invites de type planification. |
| `ui.contextual_hints.send_now` | `boolean` | `yes` | `user` | Après la mise en file d'un suivi en cours de tour, Enter sur une invite vide l'envoie maintenant. |
| `ui.contextual_hints.small_screen` | `boolean` | `yes` | `user` | Suggère `/compact-mode` sur les terminaux courts. |
| `ui.contextual_hints.ssh_wrap` | `boolean` | `yes` | `user` | Recommande `crok wrap` quand SSH n'a pas de destination de presse-papiers. |
| `ui.contextual_hints.undo` | `boolean` | `yes` | `user` | Astuce : Ctrl+Z restaure un brouillon d'invite effacé. |
| `ui.contextual_hints.word_select` | `boolean` | `yes` | `user` | Après un double-clic avec une sélection de repli/navigation, indique la sélection de mot dans les paramètres. |
| `ui.cursor_blink` | `boolean` | `yes` | `user` | Force un curseur bloc clignotant (vrai) ou fixe (faux). Non défini, il hérite du terminal. |
| `ui.default_selected_permission` | `string` | `yes` | `user` | Ligne d'autorisation présélectionnée à la première invite d'une session. Aussi CROK_DEFAULT_SELECTED_PERMISSION. |
| `ui.display_refresh.auto_cadence_enabled` | `boolean` | `yes` | `user` | Aligne la cadence de flux/défilement sur la fréquence de rafraîchissement de l'écran. Aussi CROK_DISPLAY_REFRESH_AUTO_CADENCE. |
| `ui.follow_up_behavior` | `queue / steer` | `yes` | `user` | Acheminement des suivis en cours de tour. |
| `ui.fork_secondary_model` | `string` | `yes` | `user` | Modèle de l'agent secondaire lors d'un fork. Par défaut, le modèle par défaut principal. |
| `ui.group_tool_verbs` | `boolean` | `yes` | `user` | Replie les lignes consécutives d'outils de lecture/recherche/liste. Aussi CROK_GROUP_TOOL_VERBS. |
| `ui.hunk_tracker_mode` | `agent_only / all_dirty / off` | `yes` | `user` | Suivi des hunks de modifications de fichiers. Aussi CROK_HUNK_TRACKER et `--hunk-tracker-mode`. |
| `ui.invert_scroll` | `boolean` | `yes` | `user` | Inverse le sens du défilement vertical. Aussi CROK_INVERT_SCROLL. |
| `ui.keep_text_selection` | `flash / hold / word_select` | `yes` | `user` | Sélection dans l'application : flash bref, maintien, ou sélection de mot au double-clic. |
| `ui.max_thoughts_width` | `number` | `yes` | `user` | Largeur en colonnes du panneau de réflexion (40–500). |
| `ui.mouse_reporting_toggle` | `boolean` | `yes` | `user` | Ctrl+R dans l'historique bascule la capture de la souris par le terminal. Aussi CROK_MOUSE_REPORTING_TOGGLE. |
| `ui.page_flip_on_send` | `boolean` | `yes` | `user` | Cale l'invite envoyée en haut de la zone d'affichage. |
| `ui.permission_mode` | `default / ask / auto / always-approve` | `yes` | `user` | Comportement d'autorisation des outils par défaut. Les verrouillages d'entreprise utilisent requirements.toml. |
| `ui.prompt_suggestions` | `boolean` | `yes` | `user` | Texte fantôme de la prochaine invite après chaque tour. Aussi CROK_PROMPT_SUGGESTIONS ; un arrêt d'urgence distant peut le désactiver pour tout le parc. |
| `prompt_suggestions.max_output_tokens` | `number` | `yes` | `user` | Jetons de sortie visibles pour l'appel de suggestion ; bornés à 16–256, 64 par défaut, avec une réserve distincte pour le raisonnement. Remplaçable à distance. |
| `prompt_suggestions.temperature` | `number` | `yes` | `user` | Température d'échantillonnage de l'appel de suggestion (0,2 par défaut). Remplaçable à distance. |
| `prompt_suggestions.reasoning_effort` | `none / minimal / low / medium / high` | `yes` | `user` | Effort de raisonnement de l'appel de suggestion ; la valeur par défaut et `none` désactivent le raisonnement, tandis que les autres valeurs utilisent un effort pris en charge par le modèle. Remplaçable à distance. |
| `ui.remember_tool_approvals` | `boolean` | `yes` | `user` | Affiche les options Toujours autoriser par outil. Aussi CROK_REMEMBER_TOOL_APPROVALS. |
| `ui.render_mermaid` | `auto / on / off` | `yes` | `user` | Comment les blocs mermaid s'affichent : ligne d'ouverture cliquable ou source brute. |
| `ui.screen_mode` | `fullscreen / minimal` | `yes` | `user` | Mode d'affichage par défaut pour `crok` seul. Redémarrage nécessaire. |
| `ui.scroll_lines` | `integer` | `yes` | `user` | Lignes par cran de défilement (1–10). Aussi CROK_SCROLL_LINES. |
| `ui.scroll_mode` | `auto / wheel / trackpad` | `yes` | `user` | Classification de l'entrée de défilement. Aussi CROK_SCROLL_MODE. |
| `ui.scroll_speed` | `integer` | `yes` | `user` | Multiplicateur de vitesse de défilement souris/pavé tactile (1–100). Aussi CROK_SCROLL_SPEED. |
| `ui.show_thinking_blocks` | `boolean` | `yes` | `user` | Affiche les blocs de réflexion/raisonnement pendant la diffusion. Aussi CROK_SHOW_THINKING_BLOCKS. |
| `ui.show_timeline` | `boolean` | `yes` | `user` | Rail de graduations par tour au lieu de la barre de défilement. |
| `ui.show_timestamps` | `boolean` | `yes` | `user` | Heure de l'horloge à côté des messages. Aussi `/timestamps`. |
| `ui.simple_mode` | `boolean` | `yes` | `user` | Édition de l'invite à la Readline quand c'est vrai ; touches vim expérimentales pour l'invite quand c'est faux. |
| `ui.status_line.command` | `string` | `yes` | `user` | Script pour une ligne d'état de type `command`. Les campagnes retirent ce chemin ; une couche de requirements le fusionne quand même. |
| `ui.status_line.type` | `disabled / command` | `yes` | `user` | Ligne d'état facultative au-dessus de la barre des raccourcis. Désactivée par défaut. Voir le guide utilisateur de la ligne d'état. |
| `ui.theme` | `string` | `yes` | `user` | Nom du thème de couleurs, ou `auto`/`system` : sombre dans le terminal, suit le système dans Crok Desktop. Aussi `/theme` et CROK_THEME. |
| `ui.ui_theme` | `string` | `yes` | `user` | Alias historique de `ui.theme`. |
| `ui.vim_mode` | `boolean` | `yes` | `user` | Touches vim dans l'historique, pas dans l'invite. Aussi `/vim-mode`. |
| `ui.voice_capture_mode` | `hold / toggle` | `yes` | `user` | Capture vocale en maintenant pour parler ou en appuyant pour basculer. |
| `ui.voice_keybind_enabled` | `boolean` | `yes` | `user` | Active Ctrl+Space / F8 pour la dictée vocale. `/voice` fonctionne toujours quand c'est faux. |
| `ui.voice_stt_language` | `string` | `yes` | `user` | Code de langue de la reconnaissance vocale ou `auto`. Remplace `[voice].language` pour la session. |
| `ui.yolo` | `boolean` | `pin` | `user` | Approuve toujours les appels d'outils. Les requirements peuvent verrouiller faux et bloquer `--yolo`. |

### `version_overrides`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `version_overrides` | `array of tables` | `yes` | `user` | Correctifs de configuration par version de la CLI appliqués avant la fusion. Voir `[[version_overrides]]`. |

### `voice`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `voice.api_base` | `string` | `yes` | `user` | Racine d'API HTTPS pour la reconnaissance vocale. Non défini, il hérite de `[endpoints].xai_api_base_url`. |
| `voice.language` | `string` | `yes` | `user` | Code de langue du catalogue de reconnaissance vocale préféré ou `auto`. |
| `voice.sample_rate` | `number` | `yes` | `user` | Fréquence de capture de la reconnaissance vocale, en Hz. |

### `workflows`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `workflows.enabled` | `boolean` | `yes` | `user` | Active les workflows. |

### `worktree`

| Clé | Type / Valeurs | Exigences | Géré | Détails |
| --- | --- | --- | --- | --- |
| `worktree.auto_gc` | `table` | `yes` | `user` | Politique de ramasse-miettes automatique des worktrees. |

## managed_config.toml

`managed_config.toml` accepte toutes les clés des tableaux ci-dessus. Il définit des valeurs par défaut pour le parc ; le `config.toml` propre au développeur le remplace donc. Utilisez-le pour les valeurs que vous voulez laisser ajustables, et `requirements.toml` pour celles qu'ils ne peuvent pas changer.

Une exception à cette règle :

| Clé | Comportement |
| --- | --- |
| `features.remote_fetch` | La valeur gérée l'emporte sur celle du développeur. |

Crok Build lit d'abord `/etc/grok/managed_config.toml`, puis `$CROK_HOME/managed_config.toml`, que la console tient synchronisé. Les valeurs du second remplacent celles du premier.

La colonne **Géré** des tableaux ci-dessus donne la réponse clé par clé : `fleet` signifie que la valeur du parc s'impose, `user` que le fichier de l'utilisateur l'emporte, `—` que ce fichier est ignoré.

## requirements.toml

`requirements.toml` est un fichier imposé par l'administrateur. Emplacements : `$CROK_HOME/requirements.toml` (cache signé), puis `/etc/grok/requirements.toml`, puis la MDM macOS `ai.x.grok`. La colonne **Exigences** des tableaux de `config.toml` liste chaque clé de `config.toml` que ce fichier accepte (`pin` ou `yes`). Les clés omises restent non contraintes.

Ces clés n'existent que dans `requirements.toml` :

| Clé | Type / Valeurs | Par défaut | Détails |
| --- | --- | --- | --- |
| `fail_closed` | `boolean` | `false` | Refuse de démarrer quand les requirements signés ou les version_overrides ne peuvent pas être appliqués ; faux par défaut. |
| `features.image_edit` | `boolean` | — | Verrouille la disponibilité d'image_edit. Requirements uniquement ; une entrée dans le fichier utilisateur n'est pas reconnue et, non défini, la valeur par défaut configurée à distance est conservée. |
| `ui.disable_bypass_permissions_mode` | `boolean` | — | Verrouille always-approve à désactivé. Le verrou n'est appliqué que depuis une couche de requirements ; un vrai dans les fichiers utilisateur ou gérés est ignoré. |

Les contraintes de politique comme `allow_managed_hooks_only` (voir [Hooks](10-hooks.md#allow-only-managed-hooks)) et les listes MCP et marketplace (voir [Plugins](09-plugins.md#restrict-which-mcp-servers-can-run)) sont acceptées de la même façon dans `requirements.toml` et `managed_config.toml` et ne font jamais que durcir.

Les tables `[[hooks.<Event>]]` sont acceptées dans tous les fichiers de configuration. Les hooks issus du cache signé des requirements et des fichiers `/etc/grok` appartenant à root sont imposés ; voir [Hooks](10-hooks.md#enforced-hooks).

## Ce qui se passe quand un paramètre est refusé

| Situation | Ce que fait Crok Build |
| --- | --- |
| Un développeur définit une clé que vous avez verrouillée | La valeur verrouillée s'applique. `crok inspect` liste le fichier de requirements qui a contribué. |
| Un développeur définit une clé que vous avez livrée dans `managed_config.toml` | Sa valeur s'applique, sauf pour `features.remote_fetch`. Verrouillez plutôt la clé si elle doit tenir. |
| `requirements.toml` est absent ou sa signature ne se vérifie pas | Les contraintes ne s'appliquent pas, et Crok Build démarre sans elles. Définissez `fail_closed = true` pour refuser de démarrer à la place. |
| Une clé verrouillée nomme une valeur que cette version ne reconnaît pas | La clé est ignorée et le reste du fichier s'applique toujours. |

## Vérifier ce qui est en vigueur

Exécutez `crok inspect` sur la machine du développeur. Il liste chaque fichier de configuration qui a contribué, y compris les couches de requirements et gérées, de sorte qu'une politique qui ne s'applique pas soit visible en une seule commande.
