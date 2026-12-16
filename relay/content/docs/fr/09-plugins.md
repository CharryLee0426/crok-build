# Plugins

Un plugin regroupe des skills, des commandes slash, des agents, des hooks et des serveurs MCP en une seule unité installable. Vous obtenez des plugins depuis une marketplace, vous installez ceux que vous voulez, et Crok charge ce qu'ils apportent. Pour créer et partager les vôtres, voir [Créer votre propre marketplace](#create-your-own-marketplace).

---

## Comment fonctionnent les marketplaces

Une marketplace est un catalogue de plugins que quelqu'un a publié et partagé. Son utilisation se fait en deux étapes, comme pour une boutique d'applications : ajouter la marketplace vous permet de parcourir ses plugins, puis vous choisissez lesquels installer.

1. **Ajoutez la marketplace** pour que Crok puisse montrer ce qu'elle propose. Rien n'est installé pour l'instant.
2. **Installez les plugins que vous voulez**, un par un.

Les plugins restent désactivés tant que vous ne les installez pas et ne les activez pas, et les hooks et serveurs MCP d'un plugin restent inactifs tant que vous ne lui [faites pas confiance](#trust-and-security).

---

## Ajouter une marketplace

La source d'une marketplace est un dépôt GitHub, une URL git sur n'importe quel hébergeur, ou un dossier local. Ajoutez-en une depuis la ligne de commande :

```bash
crok plugin marketplace add my-org/team-plugins                  # GitHub shorthand (owner/repo)
crok plugin marketplace add https://gitlab.com/acme/plugins.git  # any git host, include https:// and .git
crok plugin marketplace add ./my-marketplace                     # a local folder
```

Listez, actualisez et supprimez des sources avec `crok plugin marketplace list`, `crok plugin marketplace update [<name>]` et `crok plugin marketplace remove <url>`.

Vous pouvez aussi déclarer des sources dans la configuration pour qu'elles soient toujours présentes.

### Dans config.toml

Chaque source a besoin d'un `name` et soit d'une URL `git` (avec une `branch` facultative), soit d'un `path` local :

```toml
[[marketplace.sources]]
name = "My Team Plugins"
git = "https://github.com/my-org/plugins.git"

[[marketplace.sources]]
name = "Local Dev"
path = "~/dev/my-plugins"
```

### Dans settings.json

Ajoutez des sources sous `extraKnownMarketplaces`, indexées par nom. Le `source` de chaque entrée est soit `git` (avec `url`), soit `github` (avec `repo`), soit `local` (avec `path`) :

```json
{
  "extraKnownMarketplaces": {
    "my-marketplace": {
      "source": { "source": "git", "url": "git@github.com:my-org/plugins.git" }
    }
  }
}
```

Placez ce fichier dans `~/.crok/settings.json` ou `~/.claude/settings.json`.

---

## Installer et utiliser un plugin

Une fois une marketplace ajoutée, installez un plugin par son nom. Vous pouvez aussi installer directement depuis un dépôt ou un chemin local :

```bash
crok plugin install deploy-tools --trust
```

La source que vous installez accepte plusieurs formes :

- `owner/repo` (raccourci GitHub), `owner/repo@v1.0` (une référence), `owner/repo@<commit-sha>` (un commit exact, vérifié après la récupération) ou `owner/repo#subdir`
- une URL git complète (`https://github.com/user/repo.git`) ou SSH (`git@github.com:user/repo.git`)
- un chemin local (`./local-dir` ou `/absolute/path`)

Exécutez `crok plugin install <source>` sans `--trust` : Crok affiche la source, avertit que l'installation active les hooks, les serveurs MCP et les skills du plugin, puis s'arrête. Ajoutez `--trust` pour continuer. N'installez que des plugins provenant de sources de confiance (voir [Confiance et sécurité](#trust-and-security)).

Les skills d'un plugin apparaissent dans le menu slash. Quand un nom de skill est ambigu, Crok affiche la forme qualifiée préfixée par le nom du plugin, par exemple `/deploy-tools:release`. Pour prendre en compte un plugin fraîchement installé, appuyez sur `r` dans l'onglet Plugins ou démarrez une nouvelle session.

---

## Gérer les plugins

### Depuis la ligne de commande

```bash
crok plugin list [--json] [--available]   # installed plugins (--available requires --json)
crok plugin uninstall <name> [--confirm] [--keep-data]   # aliases: rm, remove
crok plugin update [<name>]               # omit the name to update every plugin
crok plugin enable <name>
crok plugin disable <name>
crok plugin details <name>                # show the plugin's component inventory
```

### Dans l'interface du terminal

Ouvrez la fenêtre des plugins avec `Ctrl+L` (hors de la famille VS Code) ou `/plugins` (n'importe quel terminal, et obligatoire dans la famille VS Code). Elle comporte six onglets, **Hooks**, **Plugins**, **Marketplace**, **Skills**, **Workflows** et **Serveurs MCP** ; passez de l'un à l'autre avec `Tab` / `Shift+Tab`. Les commandes `/hooks`, `/marketplace`, `/skills`, `/workflows` et `/mcps` ouvrent la fenêtre sur l'onglet correspondant.

Dans l'onglet **Plugins**, appuyez sur `Enter` pour développer un plugin et voir son nom, sa version, sa portée (`cli`, `project`, `user`, `custom path`, ou le nom de la source de marketplace), ses skills, agents, hooks, serveurs MCP (affichés `blocked` quand le plugin n'est pas approuvé), sa description et son chemin. Ensuite :

| Touche | Action |
|-----|--------|
| `r` | Recharger tous les plugins |
| `a` | Ajouter un plugin depuis `owner/repo`, une URL ou un chemin local |
| `Space` | Activer ou désactiver le plugin sélectionné |
| `x` | Désinstaller le plugin sélectionné |
| `f` | Filtrer par statut (tous, activés ou désactivés) |
| `/` | Rechercher par nom |

Dans l'onglet **Marketplace**, parcourez et installez depuis vos sources :

| Touche | Action |
|-----|--------|
| `i` | Installer le plugin sélectionné |
| `d` | Désinstaller le plugin sélectionné |
| `a` | Ajouter une source de marketplace |
| `x` | Supprimer la source sélectionnée et ses plugins |
| `r` | Actualiser les sources |
| `u` | Mettre à jour le plugin sélectionné |

Les résumés des composants dans l'onglet Marketplace n'apparaissent que pour les marketplaces qui publient un catalogue [`plugin-index.json`](#add-a-catalog-optional). Les actions destructrices demandent confirmation : appuyez sur `y` minuscule pour confirmer, sur n'importe quelle autre touche (y compris `Esc`) pour annuler.

Dans l'onglet **Workflows** (ouvrez-le directement avec `/workflows`, ou avec `Tab` depuis les commandes ci-dessus), parcourez les workflows enregistrés que Crok a découverts : intégrés, ceux du projet dans `.grok/workflows/` et ceux de l'utilisateur dans `~/.crok/workflows/`. Chaque ligne affiche le nom, la source et la description du workflow ; appuyez sur `Enter` pour développer son chemin et ses notes sur quand l'utiliser, sur `r` pour recharger la liste et sur `/` pour rechercher. Les lignes sont en consultation seule — exécutez-en une avec `/workflow <name>` ou sa propre commande slash.

### Activer ou désactiver des plugins dans la configuration

Définissez ces valeurs dans `~/.crok/config.toml` :

```toml
[plugins]
paths = ["~/my-plugins/custom-tools"]        # extra plugin directories
disabled = ["user/a1b2c3d4/noisy-plugin"]    # names or IDs to skip
enabled = ["project/9f8e7d6c/team-tools"]    # names or IDs to force on
```

Les plugins sont désactivés par défaut : listez-en un dans `enabled` pour l'activer, ou dans `disabled` pour le découvrir sans le charger. Chaque entrée est un simple nom de plugin (issu de `crok plugin list`) ou un identifiant complet (`<scope>/<hash>/<name>`).

Pour masquer entièrement l'interface des plugins et des hooks, définissez `disable_plugins = true` dans `~/.crok/pager.toml`.

---

## Confiance et sécurité

Les plugins s'exécutent avec vos privilèges : traitez-les comme n'importe quel logiciel que vous installez et n'ajoutez que des marketplaces et des plugins provenant de sources de confiance.

Les plugins activés ont besoin de la confiance pour charger leurs skills, commandes, hooks, serveurs MCP et serveurs LSP. Les agents d'un plugin non approuvé restent listés avec leur seul frontmatter. Crok fait automatiquement confiance aux plugins de `~/.crok/plugins/` ; les plugins de projet dans `.grok/plugins/` exigent la confiance. Installez avec `--trust` pour l'accorder :

```bash
crok plugin install <source> --trust
```

Les serveurs `.mcp.json` d'un plugin approuvé se rattachent à la session comme les autres configurations MCP, et les agents enfants en héritent. Les agents de plugin (`plugin-name:agent-name`) utilisent par défaut les serveurs MCP de la session parente, comme les agents utilisateur sous `~/.crok/agents/` ; restreignez cela avec le frontmatter `mcpInheritance` (voir [Sous-agents](16-subagents.md#mcp-inheritance)). Par sécurité, le frontmatter d'un agent de plugin ne peut pas déclarer `mcpServers` ni de hooks, ni définir `permissionMode: bypassPermissions`.

---

## Créer votre propre marketplace

Une marketplace est un dépôt git (ou un dossier local) qui liste un ensemble de plugins. En ajouter une revient à ajouter une boutique d'applications : elle permet aux gens de parcourir vos plugins, et ils choisissent lesquels installer. Publier la vôtre est la façon dont une équipe ou une organisation partage ses skills, commandes, agents, hooks et serveurs MCP depuis un seul endroit.

Il vous faut trois choses : un dépôt git, un dossier par plugin et un seul fichier d'index qui les liste.

### Préparer le dépôt

1. **Créez un dépôt git.** Un dépôt privé convient ; l'accès utilise les identifiants git de chaque personne.
2. **Ajoutez chaque plugin sous forme de dossier.** Un dossier de plugin contient n'importe lesquels parmi `skills/`, `commands/`, `agents/`, `hooks/hooks.json`, `.mcp.json` et un manifeste `plugin.json` facultatif (voir [Ce que contient un plugin](#what-a-plugin-contains)).
3. **Listez les plugins dans `.grok-plugin/marketplace.json`.** C'est l'index que lit Crok.
4. **Poussez le dépôt.**

Une arborescence typique :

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

Crok lit l'index depuis `.grok-plugin/marketplace.json`. Il accepte aussi `.grok-plugin/plugin.json` et les équivalents de `.claude-plugin/`.

### Écrire l'index

`marketplace.json` nomme la marketplace et liste chaque plugin :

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

Le `source` de chaque plugin désigne ses fichiers, de l'une de ces deux façons :

- **Dans ce dépôt** : `{ "type": "local", "path": "./plugins/gdrive" }`. La simple chaîne `"./plugins/gdrive"` fonctionne aussi.
- **Dans un dépôt distinct** : `{ "source": "url", "url": "https://github.com/my-org/gdrive.git", "sha": "<full commit sha>" }`. Épinglez un `sha` pour que les installations soient reproductibles (obligatoire quand vous [exigez des versions épinglées](#require-pinned-versions)).

Champs facultatifs par plugin : `version`, `author`, `homepage`, `tags` et `keywords`.

### Ajouter un catalogue (facultatif)

Un catalogue `plugin-index.json` permet au navigateur de marketplace d'afficher les skills, commandes, hooks et agents de chaque plugin avant que quiconque l'installe. Il ne sert qu'à l'affichage, les installations fonctionnent sans lui, et les équipes le génèrent généralement en CI :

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

### Vérifier et partager

Validez un plugin avant de le publier avec `crok plugin validate [<path>]`, et étiquetez une version à partir de la version du manifeste avec `crok plugin tag [<path>] [--push]`. Dirigez ensuite les gens vers le dépôt. Ils l'ajoutent une fois et installent les plugins qu'ils veulent :

```bash
crok plugin marketplace add my-org/my-org-plugins   # GitHub shorthand, a git URL, or a local path
crok plugin install gdrive --trust
```

Pour l'installer automatiquement pour tout le monde plutôt que personne par personne, voir [Distribuer dans une organisation](#distribute-across-an-organization).

---

## Distribuer dans une organisation

Les administrateurs contrôlent les plugins, les marketplaces et les serveurs MCP via les couches TOML de crok ainsi qu'un fichier de politique Claude facultatif :

- **`managed_config.toml` / `requirements.toml`** (et MDM sur macOS) sont une politique **native**. Placez-y les listes d'autorisation, les listes de refus et les épingles quand crok doit les appliquer à chaque serveur et marketplace, y compris à ceux définis dans la configuration de l'utilisateur ou par des plugins. `requirements.toml` / MDM est le niveau résistant à la falsification ; les copies de `~/.crok` modifiables par l'utilisateur ne sont qu'auto-imposées.
- **Claude `managed-settings.json`** est **indicatif**. Ses restrictions MCP et de marketplace ne lient que des sujets **étrangers** — fichiers de projet (`.grok/config.toml`, `.mcp.json`), configurations Claude importées, remplacements en CLI et serveurs injectés par le client. Elles ne lient jamais les sujets natifs de grok (`config.toml` utilisateur/système, définitions fournies par des plugins, épingles d'administrateur). **Ajouter** une marketplace ou installer une nouvelle source est toujours considéré comme étranger : une liste stricte indicative refuse donc quand même les sources non listées pour `marketplace add` / `plugin install`.

Les couches se combinent selon la règle **la plus stricte l'emporte** : tout refus l'emporte, chaque source restreinte doit autoriser, et les épingles booléennes ne font que resserrer (`false` reste ; un `true` ultérieur ne peut pas désépingler). Les clés Claude en camelCase et les clés crok en snake_case sont toutes deux acceptées en TOML.

`crok inspect` (et `crok inspect --json`) affiche les listes MCP/marketplace chargées, si `allowManagedMcpServersOnly` vaut `off` / `advisory` / `enforced`, les épingles de marketplaces supplémentaires et les épingles qui ne font que resserrer, sous **Appliqué par la politique**.

### Déployer une marketplace pour tout le monde

Ajoutez la source, et activez les plugins voulus, dans `managed_config.toml` :

```toml
[[marketplace.sources]]
name = "My Org Plugins"
git = "https://github.com/my-org/my-org-plugins.git"

# Plugins stay off until enabled. List plugin names (from `crok plugin list`)
# or full IDs (`<scope>/<hash>/<name>`).
[plugins]
enabled = ["gdrive"]
```

Pour une installation sans intervention individuelle, placez aussi les fichiers du plugin là où Crok les découvre et leur fait confiance automatiquement : `~/.crok/plugins/`, ou un répertoire géré par votre outil de gestion d'appareils et indiqué avec `[plugins].paths`. Activez-les ensuite avec `[plugins].enabled`.

Un espace de travail géré peut aussi synchroniser des skills directement vers les utilisateurs, sans plugin. Les skills synchronisés apparaissent avec la portée `server` et sont administrés par l'espace de travail ; un skill de l'utilisateur portant le même nom masque celui qui est synchronisé. Voir [Skills](08-skills.md).

### Restreindre les marketplaces qui peuvent être ajoutées

Listez les seules sources git que les gens peuvent ajouter. Toute autre URL git est refusée. Les entrées prises en compte sont `{ "source": "git", "url": "…" }` et `{ "source": "github", "repo": "owner/repo" }` (canonisée en `https://github.com/owner/repo.git`). Un `ref` / `branch` facultatif est stocké sur les épingles supplémentaires ; il ne fait pas partie de l'identité dans la liste d'autorisation. Les entrées `local` de la liste stricte sont ignorées avec un avertissement ; elles n'autorisent jamais rien.

C'est la **présence** de la clé qui restreint : une liste vide (`strict_known_marketplaces = []`), une liste dont chaque entrée n'est pas prise en charge, ou une clé du mauvais type constitue un verrouillage complet qui refuse tout ajout et toute installation jusqu'à correction. Omettez la clé pour laisser les marketplaces sans restriction.

Ajouter un **chemin local** alors qu'une liste stricte contraignante est présente est refusé (les chemins ne correspondent jamais à une liste d'autorisation d'URL git ; échec en mode fermé), sauf si une épingle `extraKnownMarketplaces` d'**administrateur** nomme ce chemin exact. Une épingle issue d'une couche `~/.crok` modifiable par l'utilisateur ne peut pas créer cette exception. Les sources git existantes qui échouent à la liste sont supprimées au chargement (`Marketplace source blocked by allowlist`).

```toml
# /etc/grok/requirements.toml  (native: binds every marketplace)
[[strict_known_marketplaces]]
source = "git"
url = "git@github.enterprise.example:ACME/my-org-plugins.git"

[[strict_known_marketplaces]]
source = "github"
repo = "ACME/more-plugins"
```

Les mêmes listes fonctionnent dans Claude `managed-settings.json` (indicatif pour les sources natives de crok déjà configurées). La comparaison d'URL ignore la casse sur le **schéma et l'hôte uniquement**, et retire exactement un `.git` final (`repo.git.git` est un autre dépôt). Utilisez `crok inspect` pour voir la liste d'autorisation chargée.

Provisionnez des sources supplémentaires depuis la politique avec `extraKnownMarketplaces` / `extra_known_marketplaces`. La première couche d'épinglage qui nomme une source l'emporte ; une source configurée qui porte déjà ce nom avec une URL différente n'est pas écrasée (consigné dans les journaux). `autoUpdate = false` sur une épingle supplémentaire désactive la mise à jour automatique **globale** des plugins au démarrage de session (il n'existe pas d'équivalent par marketplace dans crok).

```toml
[extra_known_marketplaces.acme]
source = { source = "git", url = "https://github.com/ACME/my-org-plugins.git", ref = "main" }
```

### Restreindre les serveurs MCP qui peuvent s'exécuter

Crok applique les listes d'autorisation/de refus MCP de chaque couche TOML native et de Claude `managed-settings.json` (indicatif ; voir ci-dessus). `crok inspect` affiche les listes fusionnées.

Chaque entrée d'autorisation ou de refus est l'une des suivantes :

| Champ | Correspond à |
| --- | --- |
| `serverUrl` / `server_url` | L'URL d'un serveur HTTP/SSE. L'hôte et le chemin suivent les règles `serverUrl` de Claude sur les deux listes : les jokers `*` correspondent séparément à l'hôte et au chemin (`https://*.example.com/*` ne peut pas correspondre à un chemin trompeur sur un autre hôte) ; un motif sans chemin (`https://mcp.example.com`, ou avec un simple `/` final) correspond à tous les chemins de cet hôte ; un motif avec un chemin ne correspond qu'à ce chemin : utilisez donc `/mcp/*` pour délimiter une autorisation. Les **entrées d'autorisation** sont plus strictes que Claude sur le schéma et le port. Le schéma est littéral ou un simple `*` (`*` correspond aux schémas distants pris en charge, http et https, et à rien d'autre) ; un `*.example.com/*` sans schéma ou un joker de schéma partiel comme le `http*://` de Claude ne correspond jamais et consigne un avertissement au démarrage. Les ports restent littéraux (un `:443` explicite sur https et l'absence de port désignent la même cible) ; un joker de port comme le `http://localhost:*/*` de Claude ne correspond jamais et consigne un avertissement au démarrage — listez chaque port. Les **entrées de refus** correspondent par hôte et par chemin pour tous les schémas et tous les ports : `mcp.untrusted.example/*` et `http://mcp.untrusted.example:*/*` bloquent tous deux cet hôte sur n'importe quel schéma et port, sans avertissement. |
| `command` | Le nom de l'exécutable stdio, correspondance exacte avec la commande configurée (pas avec le reste d'argv). |
| `serverCommand` / `server_command` | L'argv stdio, correspondance exacte avec `[command, args…]`. Un tableau partiel (non-chaîne ou vide) correspondrait à la mauvaise commande : dans une liste d'autorisation, il n'accorde rien ; dans une liste de refus, il verrouille la source (voir ci-dessous). |
| `serverName` / `server_name` | Le nom de configuration, sur n'importe quel transport. La comparaison ignore la casse une fois les espaces remplacés par `_` ; un préfixe `grok_com_` sur le nom d'exécution est retiré. |

**Le refus l'emporte.** Un serveur qui correspond à `deniedMcpServers` est bloqué même s'il correspond aussi à `allowedMcpServers`. Si `allowedMcpServers` est présent, tout serveur non listé est bloqué ; une liste présente mais vide (`allowed_mcp_servers = []`) bloque tous les serveurs que le fichier lie : ne la livrez donc pas comme squelette. Un fichier à liste de refus seule bloque les serveurs listés et laisse les autres tranquilles (une liste de refus vide est inoffensive). D'une couche à l'autre, un serveur doit satisfaire **chaque** source restreinte.

**Une mauvaise configuration verrouille au lieu d'ouvrir.** Une clé de politique du mauvais type (une table ou une chaîne là où une liste est attendue), une clé écrite dans les deux graphies avec des valeurs différentes, une liste d'autorisation dont chaque entrée n'est pas prise en charge, ou une entrée de refus impossible à appliquer (champs inconnus, `serverCommand` partiel, `serverUrl` qui ne peut jamais correspondre) verrouille la politique MCP de ce fichier : chaque serveur qu'il lie est bloqué avec la raison `locked down by policy (<file>)` jusqu'à correction du fichier. Les journaux de démarrage nomment le fichier et la clé fautive. Une entrée d'**autorisation** inutilisable n'accorde simplement rien.

`allowManagedMcpServersOnly = true` (ou `allow_managed_mcp_servers_only`) est un verrouillage : une correspondance positive avec une entrée d'autorisation est requise même quand la liste d'autorisation est vide. Un TOML natif apparaît comme `enforced` dans inspect ; une source Claude seule apparaît comme `advisory` (les serveurs natifs de grok sont exemptés).

`enableAllProjectMcpServers = false` supprime le MCP de portée projet, sauf si le serveur correspond aussi à une entrée d'autorisation.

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

Les listes s'appliquent après que Crok a fusionné les configurations MCP de l'utilisateur, du projet, des plugins et importées. Un serveur bloqué est retiré de la session (consigné comme `MCP server blocked by managed settings policy`) avec pour raison une correspondance avec `deniedMcpServers`, une absence de `allowedMcpServers`, un verrouillage par la politique ou l'épingle MCP de projet, ainsi que le chemin du fichier de politique (inspect, JSON et journaux conservent le chemin complet ; les refus visibles par l'utilisateur affichent le nom du fichier).

Le déploiement peut aussi envoyer des serveurs MCP directement aux utilisateurs. Les listes d'autorisation natives bornent toujours ce que toute configuration, gérée ou personnelle, a le droit d'exécuter.

### Désactiver la mise à jour automatique des plugins au démarrage de session

`plugin_auto_update = false` / `pluginAutoUpdate = false` ne fait que resserrer. Cette épingle globale est une clé propre à Crok, sans équivalent Claude. Quand elle est épinglée, le démarrage de session n'analyse pas les marketplaces et ne lance pas de mises à jour par plugin (aucune notification). La commande manuelle `crok plugin update` fonctionne toujours. Le `extraKnownMarketplaces.<name>.autoUpdate: false` par marketplace de Claude épingle ce même interrupteur global.

### Exiger des versions épinglées

Refusez toute installation ou mise à jour de plugin distant qui n'est pas épinglée à un sha de commit complet :

```toml
[marketplace]
require_sha = true
```

Vous pouvez aussi définir `CROK_MARKETPLACE_REQUIRE_SHA=1`. Les deux ne font que resserrer la politique ; aucun ne peut la désactiver. Publiez des valeurs `sha` dans le `plugin-index.json` de votre marketplace pour que les installations qui en proviennent satisfassent la règle. Les plugins intégrés directement dans un dépôt de marketplace sont copiés depuis l'extraction de ce dépôt ; épinglez-les donc de la même façon, avec des valeurs `sha` dans `plugin-index.json`.

### Désactiver l'interface des plugins

Pour masquer l'interface des plugins et des hooks, définissez ceci dans `pager.toml` :

```toml
disable_plugins = true
```

### Ce que cela ne couvre pas

Les marketplaces distribuent du contenu Crok : skills, commandes, agents, hooks et configurations de serveurs MCP. Elles n'installent pas de programme sur une machine. Un skill ou un serveur MCP qui exécute un binaire d'assistance (par exemple un outil de connexion personnalisé) a toujours besoin que ce binaire soit livré séparément, inclus dans votre déploiement ou poussé via votre outil de gestion d'appareils.

---

## Dépannage

**Un plugin que vous avez installé n'apparaît pas.** Les plugins sont désactivés tant qu'ils ne sont pas activés. Vérifiez `crok plugin list`, puis ajoutez le nom ou l'identifiant du plugin à `[plugins].enabled`, ou appuyez sur `Space` dessus dans l'onglet Plugins. Rechargez avec `r` dans l'onglet Plugins ou démarrez une nouvelle session.

**Les skills, hooks ou serveurs MCP d'un plugin ne se chargent pas.** Ils restent inactifs tant que le plugin n'est pas approuvé. Réinstallez avec `--trust`, ou placez le plugin sous `~/.crok/plugins/` (approuvé automatiquement). Voir [Confiance et sécurité](#trust-and-security).

**Un skill ou un serveur MCP issu d'une marketplace est absent.** Actualisez la source avec `crok plugin marketplace update`, vérifiez que le plugin est installé et activé et, si votre organisation restreint les sources, vérifiez que la marketplace est toujours autorisée (voir [Distribuer dans une organisation](#distribute-across-an-organization)). Certains serveurs MCP exigent une connexion et n'apparaîtront qu'après authentification.

**Un serveur MCP est configuré mais ne démarre jamais.** La politique de l'organisation l'a peut-être bloqué. `crok inspect` liste `allowedMcpServers` / `deniedMcpServers`, `mcpManagedServersOnly`, les éventuels fichiers de politique verrouillés et la source de chaque serveur. Une correspondance de refus, une liste d'autorisation / un verrouillage qui n'accorde pas le serveur, un fichier de politique verrouillé ou `enableAllProjectMcpServers = false` sur un serveur de portée projet le supprime avant le lancement. Voir [Restreindre les serveurs MCP qui peuvent s'exécuter](#restrict-which-mcp-servers-can-run).

**L'ajout d'une marketplace est refusé.** Une liste `strictKnownMarketplaces` est en vigueur. Seules les URL git / GitHub listées peuvent être ajoutées ; les ajouts par chemin local sont refusés sauf si une épingle `extraKnownMarketplaces` d'administrateur nomme ce chemin exact. Si `crok inspect` affiche la liste comme verrouillée, la clé est présente mais vide, mal formée ou ne nomme que des sources non prises en charge, et rien ne peut être ajouté tant que ce n'est pas corrigé.

**Une installation est refusée car non épinglée.** Votre déploiement exige des commits épinglés. Installez un commit exact (`owner/repo@<sha>`), ou utilisez une marketplace dont le `plugin-index.json` publie des valeurs `sha`. Voir [Exiger des versions épinglées](#require-pinned-versions).

**Voir exactement ce qui a été chargé.** Exécutez `crok inspect` (ajoutez `--json` pour une sortie lisible par une machine) pour lister chaque plugin découvert ainsi que les skills, agents, hooks et serveurs MCP qu'il fournit, chacun étiqueté avec sa source `plugin: <name>`.

---

## Référence

### Ce que contient un plugin

Un plugin est un répertoire contenant n'importe quelle combinaison de :

- **Skills** : un répertoire `skills/` de fichiers SKILL.md
- **Commandes slash** : un répertoire `commands/`
- **Agents** : un répertoire `agents/`
- **Hooks** : un fichier `hooks/hooks.json`
- **Serveurs MCP** : un fichier `.mcp.json`
- **Serveurs LSP** : un fichier `.lsp.json`

Un manifeste `plugin.json` facultatif peut remplacer des chemins ou ajouter des métadonnées ; sans lui, Crok découvre les composants dans ces répertoires standard. Par exemple, un plugin `team-tools` peut regrouper un skill de déploiement, un agent de revue de code, des hooks de pré-commit et un serveur MCP Linear, installés ensemble en une seule étape.

Un skill ou une commande peut fournir un **script d'assistance** à côté de son SKILL.md (par exemple un fichier Python qu'il appelle). Placez le script dans le plugin et faites-le exécuter par le skill via un chemin relatif ; il est copié sur la machine avec le plugin. L'environnement d'exécution du script et les paquets qu'il importe doivent déjà être présents : les plugins livrent des fichiers, pas des environnements d'exécution ni des binaires natifs (voir [Ce que cela ne couvre pas](#what-this-does-not-cover)).

### Où Crok cherche les plugins

Crok découvre les plugins à ces emplacements, par ordre de priorité. Les équivalents de `.claude/plugins/` fonctionnent aussi, et quand deux plugins portent le même nom, celui de plus haute priorité l'emporte :

| Emplacement | Portée | Confiance |
|----------|-------|-------|
| `_meta.pluginDirs` (`session/new` / `session/load`) | Session, cette session uniquement | Approuvé automatiquement |
| `--plugin-dir` (l'option `crok agent … stdio`) | Processus, ce processus d'agent uniquement | Approuvé automatiquement |
| `.grok/plugins/` | Projet, partagé via le contrôle de version | Exige la confiance |
| `~/.crok/plugins/` | Utilisateur, tous les projets | Approuvé automatiquement |
| `[plugins].paths` (config) | Répertoires personnalisés que vous ajoutez | Dépend de l'emplacement |

Le champ `_meta.pluginDirs` des requêtes `session/new` et `session/load` charge des plugins pour une seule session ; comme l'appelant fournit le répertoire, ces plugins sont approuvés automatiquement et ne persistent pas après la session. `--plugin-dir` est l'équivalent à l'échelle du processus pour un processus `crok agent … stdio` dédié, répétable (`crok agent --no-leader --plugin-dir A --plugin-dir B stdio`), et ignoré en mode leader, où le leader partagé découvre ses propres plugins.

### Variables d'environnement dans les hooks de plugin

Les hooks de plugin reçoivent deux variables en plus de l'environnement standard des hooks :

| Variable | Description |
|----------|-------------|
| `GROK_PLUGIN_ROOT` | Chemin absolu du répertoire installé du plugin. |
| `GROK_PLUGIN_DATA` | Chemin absolu du répertoire de données inscriptible du plugin, pour l'état, les caches et les journaux. |

Crok les définit et remplace toute valeur de même nom dans la table `env` du hook (les alias `CLAUDE_PLUGIN_ROOT` et `CLAUDE_PLUGIN_DATA` sont également définis). Voir le [guide des hooks](10-hooks.md) pour toutes les variables transmises aux hooks.

### Raccourcis clavier

Ces touches fonctionnent dans tous les onglets de la fenêtre des plugins :

| Touche | Action |
|-----|--------|
| `Tab` / `Shift+Tab` | Onglet suivant / précédent |
| `j` / `k` ou touches fléchées | Déplacer la sélection |
| `Enter` | Développer ou réduire l'élément sélectionné |
| `/` | Rechercher par nom dans l'onglet actuel |
| `Esc` | Effacer la recherche, ou fermer la fenêtre |
