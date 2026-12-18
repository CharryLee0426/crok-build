# Serveurs MCP

Les serveurs MCP (Model Context Protocol) étendent Crok avec des intégrations d'outils externes. Ils permettent à Crok d'interagir avec tout service qui implémente la norme MCP.

---

## Que sont les serveurs MCP ?

Un serveur MCP est un processus qui expose des outils à Crok via un protocole standardisé. Quand vous configurez un serveur MCP, ses outils deviennent disponibles pour le modèle à côté des outils intégrés de Crok. Le modèle peut découvrir et appeler ces outils pendant une session.

Par exemple, un serveur MCP GitHub peut exposer des outils comme `create_issue`, `list_pull_requests` et `search_code`. Un serveur de base de données peut exposer `query`, `list_tables` et `describe_schema`.

Consultez la [spécification MCP](https://modelcontextprotocol.io) pour les détails du protocole.

---

## Configuration

Les serveurs MCP se configurent dans `~/.crok/config.toml`, dans des sections `[mcp_servers.<name>]`.

Pour distribuer des serveurs MCP à une équipe, ou pour restreindre les serveurs que les utilisateurs peuvent exécuter (`allowedMcpServers` / `deniedMcpServers` dans `requirements.toml` / `managed_config.toml`, le `managed-settings.json` de Claude ne faisant qu'office de recommandation pour les serveurs définis ailleurs), voir [Distribuer dans une organisation](09-plugins.md#distribute-across-an-organization) dans le guide des plugins.

### Transport stdio (processus local)

Crok lance un processus local et communique via stdin/stdout :

```toml
[mcp_servers.my-server]
command = "/path/to/server"           # Server executable
args = ["--flag", "value"]            # Command arguments
env = { API_KEY = "sk-..." }          # Environment variables
enabled = true                        # Enable or disable the server (default: true)
startup_timeout_sec = 30              # Server startup timeout, seconds (default: 30)
tool_timeout_sec = 6000               # Per-tool-call timeout fallback, seconds (default: 6000)
tool_timeouts = { slow_op = 120 }     # Per-tool timeout overrides, seconds
```

> **Remplacement global du délai de démarrage :** au lieu de définir `startup_timeout_sec`
> pour chaque serveur, vous pouvez changer la valeur par défaut de tous les serveurs via la variable
> d'environnement `MCP_TIMEOUT` (en millisecondes, compatible avec Claude Code) ou
> `CROK_MCP_STARTUP_TIMEOUT_SECS` (en secondes). Un `startup_timeout_sec` propre à un serveur
> reste prioritaire sur les deux. Les serveurs `npx`/`uvx` en démarrage à froid qui téléchargent
> des paquets au premier lancement en ont souvent besoin ; la valeur par défaut est de 30 s.
>
> **Plafond de taille des résultats d'outils MCP :** les gros résultats MCP / `use_tool` sont tronqués
> dans la conversation (la charge complète est déversée dans le dossier `mcp/` de la session). La valeur par défaut est de
> **20_000 octets**. Remplacez-la via :
>
> - la variable d'environnement `CROK_MAX_MCP_OUTPUT_BYTES` ou `MAX_MCP_OUTPUT_BYTES` (en octets ; celle propre à Crok
>   l'emporte si les deux sont définies ; nom à la manière de Claude, mais nous bornons en **octets** et non en jetons)
> - `config.toml` — au niveau utilisateur (`~/.crok/config.toml`) **ou au niveau du dépôt**
>   (`.grok/config.toml` n'importe où sur la chaîne du répertoire courant jusqu'à la racine git ; le fichier
>   le plus profond l'emporte, et la valeur du dépôt ne s'applique qu'une fois le dossier approuvé) :
>
> ```toml
> [mcp]
> max_output_bytes = 40000
> ```
>
> Priorité : requirements.toml > variable d'environnement > `.grok/config.toml` du dépôt >
> configuration utilisateur/gérée > valeur par défaut. Les modifications du dépôt s'appliquent aux sessions en cours dans ce
> répertoire grâce au rechargement à chaud de la configuration.

### Transport HTTP/SSE (serveur distant)

Pour les serveurs MCP distants accessibles via HTTP :

```toml
[mcp_servers.remote-api]
url = "https://mcp.example.com/api"
headers = { "Authorization" = "Bearer token" }
```

Les requêtes du plan de données MCP (JSON-RPC et SSE) et la sonde d'accès anonyme portent un
en-tête `User-Agent: grok-cli/<version>` par défaut, où `<version>` est la version du binaire Crok. La découverte OAuth, l'enregistrement du client et les requêtes de jeton sont émis par le
client OAuth rmcp et gardent son propre comportement (pas de `User-Agent` par défaut). Une entrée
`User-Agent` valide dans les `headers` du serveur remplace la valeur par défaut ; une valeur
`User-Agent` configurée mais invalide est écartée par l'analyse des en-têtes (avec un avertissement), de sorte qu'un tel
serveur reçoit quand même la valeur par défaut. Exception : les serveurs MCP Figma (nom de serveur `figma`,
ancien nom géré `grok_com_figma`, ou hôte `figma.com` — tous insensibles à la casse)
envoient le simple jeton `grok-cli` sans version, sauf si la configuration fournit son propre
`User-Agent`.

### HTTP en flux continu avec ID de session

```toml
[mcp_servers.my-streamable-server]
url = "https://mcp.example.com/api/mcp"
headers = { "x-mcp-session-id" = "{{session_id}}" }
```

---

## Gestion en ligne de commande

Gérez les serveurs MCP depuis la ligne de commande sans modifier les fichiers de configuration :

```bash
# List configured MCP servers
crok mcp list
crok mcp list --json          # Machine-readable output

# Add a stdio server. Everything after -- is the server command, so flags
# like -y reach the server instead of being parsed by crok.
crok mcp add filesystem -- npx -y @modelcontextprotocol/server-filesystem /path/to/dir

# Add a stdio server with environment variables (-e is repeatable)
crok mcp add postgres -e DATABASE_URL=postgres://localhost/mydb -- npx -y @modelcontextprotocol/server-postgres

# Add a remote HTTP server
crok mcp add --transport http sentry https://mcp.sentry.dev/mcp

# Add a remote server with an authentication header (--header is repeatable)
crok mcp add --transport http api https://mcp.example.com/mcp --header "Authorization: Bearer YOUR_TOKEN"

# Add a remote SSE server
crok mcp add --transport sse linear https://mcp.linear.app/sse

# Remove a server
crok mcp remove github

# Enable or disable a local/TOML (or compat-sourced) server
crok mcp enable github
crok mcp disable github

# Diagnose a server's configuration and connectivity
crok mcp doctor               # Check every configured server
crok mcp doctor github        # Check one server
crok mcp doctor --json        # Machine-readable output
```

Le transport est `stdio` par défaut ; passez `--transport http` ou `--transport sse` pour les serveurs distants.

Par défaut, `crok mcp add` écrit dans `~/.crok/config.toml` (`--scope user`). Utilisez `--scope project` pour écrire plutôt dans `.grok/config.toml` du répertoire courant, qui peut être validé et partagé avec votre équipe (voir [Serveurs MCP à portée de projet](#project-scoped-mcp-servers)). Les valeurs des en-têtes et des variables d'environnement sont enregistrées telles quelles ; référencez donc les secrets sous la forme `${VAR}` au lieu de les coller dans une configuration de projet validée (voir [Exemples de configuration](#example-configurations)). `crok mcp list` affiche les serveurs des deux portées, en marquant ceux du projet avec `(project)` et les désactivés avec `(disabled)`.

`crok mcp remove` cherche dans les deux portées et se termine avec le code 0 après avoir supprimé le serveur. Il se termine avec le code 1 quand le nom est introuvable, ou quand le nom est défini à la fois dans la portée utilisateur et dans celle du projet — passez `--scope` pour dire lequel supprimer.

`crok mcp enable` / `disable` conservent l'état personnel activé/désactivé dans le `~/.crok/config.toml` de l'utilisateur (`disabled_mcp_servers`, et `[mcp_servers.<name>].enabled` quand cette entrée existe). Portée :

- **Noms connus :** TOML Crok utilisateur/projet, noms déjà dans la liste des désactivés, sources de compatibilité (`.mcp.json`, Claude, Cursor) et serveurs MCP de **plugins** (même découverte que doctor/`/mcps`).
- **Activation uniquement :** si la définition de projet la plus proche du répertoire courant a un `enabled = false` persistant, cette seule clé est effacée (commentaires conservés) ; la désactivation ne réécrit jamais les configurations de projet.
- **Pas de parité complète avec `/mcps` :** les connecteurs de passerelle (`managed_gateway:…`, stockés sous `disabled_mcp_tools.__managed_gateway_connectors`) restent réservés à Space dans la TUI. Idempotent ; les noms inconnus se terminent avec le code 1.

Changements incompatibles par rapport aux versions précédentes : `--env` prend désormais un seul `KEY=value` par option (utilisez `-e A=1 -e B=2`, et non `--env A=1 B=2`), et les noms de serveurs ne peuvent contenir que des lettres, des chiffres, des traits d'union et des tirets bas.

---

## Serveurs MCP à portée de projet

Les serveurs MCP peuvent être configurés par projet en plaçant un `.grok/config.toml` dans votre dépôt :

```
my-project/
  .grok/
    config.toml
  src/
  ...
```

```toml
# .grok/config.toml
[mcp_servers.linear]
url = "https://mcp.linear.app/mcp"
enabled = true
```

Quand un serveur expose un point d'accès HTTP/SSE natif, préférez la forme `url` à son encapsulation dans un proxy stdio comme `npx mcp-remote <url>`. Crok gère directement HTTP/SSE et OAuth ; la forme native évite donc un sous-processus supplémentaire par session. Elle enregistre aussi le propre client OAuth de Crok auprès du fournisseur.

Crok remonte du répertoire courant jusqu'à la racine du dépôt git, en chargeant `.grok/config.toml` à chaque niveau :

| Emplacement | Portée | Priorité |
|----------|-------|----------|
| `~/.crok/config.toml` | Tous les projets | La plus basse |
| `<repo-root>/.grok/config.toml` | Ce dépôt | Moyenne |
| `<cwd>/.grok/config.toml` | Répertoire courant | La plus haute |

Si un projet définit un serveur du même nom qu'un serveur global, la version du projet le remplace entièrement (les champs ne sont pas fusionnés).

Les fichiers à portée de projet apportent des entrées `[mcp_servers]`, `[plugins]` et `[permission]`. Crok ne lit la plupart des autres sections de configuration que dans `~/.crok/config.toml`.

---

## Nommage des outils

Les outils MCP sont préfixés par le nom du serveur pour éviter les collisions. La clé du catalogue est `server__tool` (deux tirets bas) :

- Le serveur `filesystem` avec l'outil `read_file` devient `filesystem__read_file`
- Le serveur `github` avec l'outil `create_issue` devient `github__create_issue`
- Un segment d'outil peut commencer par un chiffre : le serveur `auth` avec l'outil `2fa_enable` devient `auth__2fa_enable`

### Ce que Crok admet

Crok admet un outil listé dans le catalogue de la session quand toutes ces conditions sont réunies (`xai-grok-mcp` `qualify_mcp_tool_name`) :

| Élément | Règle |
| --- | --- |
| Nom du serveur | Commence par une lettre ou un tiret bas. Ensuite, uniquement des lettres ASCII, des chiffres, des tirets bas et des traits d'union. |
| Nom de l'outil | Non vide. Uniquement des lettres ASCII, des chiffres, des tirets bas et des traits d'union. Peut commencer par un chiffre. |
| Délimiteur | Exactement un `__`. Les noms avec un second `__`, ou avec `___`, sont ignorés. |
| Clé du catalogue | `server` + `__` + `tool` fait au plus **256** caractères. |

Un outil rejeté est ignoré. La ligne du journal est `Skipping MCP tool` avec la raison. Les autres outils de ce serveur se chargent quand même.

Le plafond de **64 caractères** est un budget de **nom de fonction** du fournisseur. Il s'applique aux méta-outils `search_tool` et `use_tool` eux-mêmes. Il ne s'applique **pas** aux clés du catalogue. Un nom `server__tool` de plus de 64 caractères reste dans le catalogue. Le modèle l'appelle quand même via `use_tool` avec ce nom complet. Crok abandonnait auparavant ces outils à 64 caractères. Ce n'est plus le cas.

Le nom du serveur dans `[mcp_servers.<name>]` / `crok mcp add` est le préfixe du catalogue. Un nom qui commence par un chiffre est une clé TOML valide. L'admission au catalogue le rejette quand même (`InvalidServerName`). Renommez le serveur pour qu'il commence par une lettre ou un tiret bas.

Un nom de serveur qui se termine par `_` fait que `server__tool` contient `___`. L'admission ignore cette clé (`InvalidOrAmbiguousQualifiedName`).

`search_tool` / `use_tool` prennent la clé qualifiée du catalogue, pas le nom brut de l'outil MCP. Exemple : `github__create_issue`, et non `create_issue`.

---

## Activer ou désactiver des serveurs à l'exécution

Vous pouvez activer ou désactiver des serveurs MCP sans redémarrer Crok (`/mcps` dans la TUI ou la CLI — voir [Gestion en ligne de commande](#cli-management)).

### La fenêtre modale /mcps

Ouvrez la fenêtre modale des serveurs MCP dans la TUI :

- Exécutez `/mcps` comme commande slash
- Ou appuyez sur `Ctrl+L` (hors famille VS Code) et allez à l'onglet Serveurs MCP ; dans la famille VS Code, utilisez `/plugins` ou `/mcp` et ouvrez l'onglet Serveurs MCP

Depuis la fenêtre modale, vous pouvez :

- Voir la source, l'état d'activation et le nombre d'outils de chaque serveur
- Activer ou désactiver un serveur avec `Space`
- Développer un serveur pour voir les outils qu'il fournit
- Actualiser la liste avec `r` après avoir modifié `config.toml`
- Authentifier un serveur OAuth avec `i`
- Ajouter un serveur avec `a`, ou supprimer un serveur local avec `x` (la fenêtre demande une confirmation ; appuyez sur `y` minuscule pour supprimer, ou sur toute autre touche pour annuler)

### Découverte des outils

Le modèle a accès à deux outils intégrés pour travailler avec les serveurs MCP :

- `search_tool` — Découvre les outils d'intégration disponibles sur tous les serveurs MCP activés. Utilisez-le pour trouver des outils par nom ou par description.
- `use_tool` — Appelle un outil d'intégration découvert via `search_tool`. Indiquez le nom d'outil pleinement qualifié (par ex. `github__create_issue`).

---

## Arguments MCP stockés dans des fichiers

Sur le système de fichiers local du shell Rust (Linux, macOS et Windows), `use_tool` accepte exactement une forme :

| Forme | Appel | Contenu du fichier |
|------|------|---------------|
| En ligne | `{"tool_name":"example__update_page","tool_input":{"body":"Hello"}}` | Aucun |
| Fichier d'arguments | `{"tool_name":"example__update_page","tool_input_file":"/tmp/mcp-arguments.json"}` | L'objet distant complet, comme `{"body":"Hello"}` ; il ne peut pas remplacer la cible. |
| Fichier d'invocation | `{"file":"/tmp/mcp-call.json"}` | Forme canonique `{"tool_name":"example__update_page","tool_input":{"body":"Hello"}}`. |

Utilisez un sérialiseur pour les gros documents ou les serveurs qui exigent du JSON dans une chaîne :

```python
import json
from pathlib import Path

body = Path("/tmp/page.html").read_text(encoding="utf-8")
arguments = {"input": json.dumps({"page_id": "123", "body": body})}
Path("/tmp/mcp-arguments.json").write_text(json.dumps(arguments), encoding="utf-8")
Path("/tmp/mcp-call.json").write_text(
    json.dumps({"tool_name": "example__update_page", "tool_input": arguments}),
    encoding="utf-8",
)
```

Les chaînes JSON imbriquées ne sont pas décodées une seconde fois ; les clés distantes `file` et `tool_input_file` restent des données du serveur. Ne mélangez pas les formes, ne déléguez pas à un autre fichier et ne nommez pas un outil natif. Les clés d'invocation sur disque restent canoniques même quand les paramètres de l'enveloppe sont renommés.

Les sources doivent être des objets JSON UTF-8 complets dans des fichiers ordinaires, de **8 MiB** au plus. Les JSON mal formés ou avec des données en trop, les clés d'enveloppe en double, les champs manquants, les chemins nuls et les arguments d'invocation qui ne sont pas des objets sont rejetés. Chaque lot préparé autorise **16 MiB** de sources en entrée et **32 MiB** d'invocations effectives sérialisées, réécritures des hooks comprises. Les opérations sur fichiers ont un délai de **10 secondes**, hors attentes d'autorisation. Ces limites ne changent pas les fenêtres de lecture ordinaires, ne garantissent pas l'acceptation par le serveur distant et n'interrompent pas les E/S du noyau.

L'autorisation de lecture et les restrictions de chemin, de mémoire, de lien symbolique et de fichier ignoré explicitement accepté s'appliquent avant le chargement ; les lectures de transport ne satisfont pas l'exigence de lecture avant modification. Les hooks de la cible voient ensuite les arguments chargés, et une approbation MCP distincte montre la cible et la source résolues. Les hooks peuvent réécrire des arguments, pas changer de cible ni charger un autre fichier. Les nouvelles tentatives d'authentification réutilisent l'instantané approuvé même si le fichier change. L'historique conserve la référence telle qu'écrite ; les hooks et approbations plafonnés voient les arguments effectifs. Les échos du serveur et le contexte ajouté par les hooks restent inchangés.

Les systèmes de fichiers des clients ACP ne prennent pas encore en charge l'acquisition bornée et rejettent le mode fichier sans repli local à l'agent. L'invocation par fichier n'est prise en charge que via le `use_tool` du shell Rust ; les autres hôtes d'intégration rejettent les entrées de fichier non résolues, et les API MCP directes restent inchangées.

---

## Compatibilité

Crok charge les configurations de serveurs MCP depuis plusieurs sources par souci de compatibilité :

| Source | Format | Emplacement | Configurable |
|--------|--------|----------|-------------|
| `config.toml` | Configuration Crok native | `~/.crok/config.toml`, `.grok/config.toml` | Toujours actif |
| `.claude.json` | Format Claude Code | `~/.claude.json` | `[compat.claude] mcps` |
| `.cursor/mcp.json` | Format Cursor | `~/.cursor/mcp.json`, `<project>/.cursor/mcp.json` | `[compat.cursor] mcps` |
| `.mcp.json` | Format standard MCP | Racine du projet (du répertoire courant à la racine git) | Chargé sauf si vous avez importé ou ignoré l'invite d'import Claude (le marqueur d'import est posé) |

Toutes les sources sont fusionnées par ordre de priorité : config.toml > Claude > Cursor > `.mcp.json`. Les serveurs des sources de priorité supérieure l'emportent en cas de conflit de noms.

Les sources MCP de Claude et de Cursor sont analysées par défaut. Pour désactiver l'analyse d'un éditeur précis, définissez `[compat.<vendor>] mcps = false` dans `~/.crok/config.toml` ou la variable d'environnement correspondante (`CROK_CURSOR_MCPS_ENABLED`, `CROK_CLAUDE_MCPS_ENABLED`). Voir [Configuration](05-configuration.md#harness-compatibility) pour les détails. Utilisez `crok inspect` pour voir quels serveurs MCP ont été chargés et leur éditeur d'origine (`[cursor]`, `[claude]`).

---

## OAuth MCP

Pour les serveurs MCP qui exigent une authentification OAuth, Crok gère le flux d'identifiants automatiquement. Quand un serveur MCP demande des identifiants OAuth, Crok ouvre un flux d'autorisation dans le navigateur et conserve les jetons obtenus pour les utilisations futures.

---

## Exemples de configuration

Utilisez la forme `url` pour les serveurs MCP hébergés et la forme `command` / `args` pour les outils stdio locaux.

### HTTP natif (services hébergés)

Vous devez authentifier les serveurs MCP basés sur OAuth avant de pouvoir les utiliser. Crok conserve les jetons obtenus dans `~/.crok/mcp_credentials.json` en texte clair local, avec des permissions de fichier réservées au propriétaire (`0600` sous Unix). Privilégiez le chiffrement intégral du disque sur l'hôte. Après avoir modifié `config.toml`, appuyez sur `r` dans la fenêtre modale `/mcps` pour actualiser la liste des serveurs.

```toml
[mcp_servers.linear]
url = "https://mcp.linear.app/mcp"
enabled = true

[mcp_servers.sentry]
url = "https://mcp.sentry.dev/mcp"
enabled = true

[mcp_servers.mixpanel]
url = "https://mcp.mixpanel.com/mcp"
enabled = true
```

Pour les serveurs internes ou auto-hébergés qui s'authentifient avec un jeton bearer statique plutôt qu'avec OAuth, définissez explicitement l'en-tête `Authorization` :

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
enabled = true

[mcp_servers.internal-tools.headers]
Authorization = "Bearer <token>"
```

Pour éviter de mettre des secrets dans le fichier de configuration, référencez une variable d'environnement avec `${VAR}` (ou `${VAR:-default}`). Crok développe les champs de type chaîne de `[mcp_servers.*]` — `url`, `command`, `args` et les valeurs de `env` et `headers` — au chargement :

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
enabled = true
headers = { "Authorization" = "Bearer ${INTERNAL_MCP_TOKEN}" }
```

Quand un autre processus conserve un jeton de courte durée dans un fichier (un assistant d'identifiants, un sidecar ou une tâche cron), pointez `bearer_token_file` dessus. Crok lit le fichier à chaque requête vers le serveur et envoie `Authorization: Bearer <contents>`, espaces environnants supprimés ; un jeton renouvelé prend donc effet à la requête suivante sans redémarrer Crok ni reconnecter le serveur :

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
bearer_token_file = "~/.config/internal-tools/token"
```

Le chemin doit être absolu ou commencer par `~/`, et il peut référencer `${VAR}` ; tout autre chemin fait échouer le serveur avec une erreur. `bearer_token_file` fonctionne pour les serveurs HTTP et SSE et remplace un en-tête `Authorization` ou `bearer_token_env_var`. Les serveurs avec un fichier de jeton sautent la découverte OAuth. Une requête échoue avec une erreur nommant le chemin quand le fichier est absent, vide, de plus de 16 KiB, pas en UTF-8, ou contient des caractères non autorisés dans un en-tête HTTP.

Remplacez le fichier de jeton de façon atomique : écrivez le nouveau jeton dans un fichier temporaire du même répertoire, puis renommez-le par-dessus l'ancien. Un processus qui tronque et réécrit le fichier sur place peut entrer en concurrence avec une requête, qui échoue alors ou envoie un jeton partiel.

### stdio local

Utilisez stdio pour les outils qui doivent s'exécuter localement (accès au système de fichiers, bases de données locales, serveurs internes).

```toml
# Filesystem access scoped to a directory
[mcp_servers.filesystem]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-filesystem", "/path/to/allowed/directory"]

# Local Postgres
[mcp_servers.postgres]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-postgres", "postgresql://user:pass@localhost/db"]

# Custom server with a longer startup timeout and tuned per-tool timeouts
[mcp_servers.my-tools]
command = "/usr/local/bin/my-mcp-server"
args = ["--config", "/etc/my-mcp.json"]
startup_timeout_sec = 30
tool_timeout_sec = 120
tool_timeouts = { slow_analysis = 300, quick_lookup = 10 }
```

Sous Windows, npm installe des lanceurs comme `npx`, `npm`, `pnpm` et `yarn` sous forme de scripts batch `.cmd` (il n'y a pas de `npx.exe`). Crok résout une `command` nue comme `npx` vers son véritable chemin de lanceur dans `PATH` (en respectant `PATHEXT`) avant de lancer le processus ; cela fonctionne donc sans les encapsuler manuellement dans `cmd /c`. Une `command` donnée sous forme de chemin absolu, ou contenant un séparateur de chemin, est utilisée telle quelle.

---

## Serveurs MCP disponibles

Une liste partielle de serveurs MCP que vous pouvez configurer avec les formes `url` ou `command` présentées ci-dessus. Vérifiez auprès de chaque fournisseur le point d'accès ou le nom de paquet actuel avant de les utiliser :

| Serveur | Transport | Point d'accès / Paquet |
|--------|-----------|--------------------|
| Linear | HTTP (OAuth) | `https://mcp.linear.app/mcp` |
| Sentry | HTTP (OAuth) | `https://mcp.sentry.dev/mcp` |
| Mixpanel | HTTP (OAuth) | `https://mcp.mixpanel.com/mcp` |
| Filesystem | stdio | `@modelcontextprotocol/server-filesystem` |
| Git | stdio | `@modelcontextprotocol/server-git` |
| GitHub | stdio | `@modelcontextprotocol/server-github` |
| GitLab | stdio | `@modelcontextprotocol/server-gitlab` |
| PostgreSQL | stdio | `@modelcontextprotocol/server-postgres` |
| SQLite | stdio | `@modelcontextprotocol/server-sqlite` |
| Puppeteer | stdio | `@modelcontextprotocol/server-puppeteer` |

Consultez le [registre des serveurs MCP](https://github.com/modelcontextprotocol/servers) pour la liste complète des serveurs de la communauté et la [spécification MCP](https://modelcontextprotocol.io) pour les détails du protocole.

---

## Sous-agents et MCP

Quand le même nom de serveur apparaît à la fois dans `config.toml` / `.mcp.json` et dans le frontmatter `mcpServers` de l'agent actif, **agent.md l'emporte** (en-têtes HTTP compris). La superposition est réappliquée lors du rechargement à chaud de la configuration, du rechargement des plugins et du changement d'agent, afin qu'une rematérialisation sur disque ne puisse pas restaurer les en-têtes du toml. Changer d'agent remplace la superposition par celle du nouvel agent uniquement : les serveurs que le nouvel agent omet sont retirés, et un agent sans `mcpServers` efface la superposition précédente.

Les sous-agents héritent par défaut des serveurs MCP connectés de la session parente, y compris pour les agents issus de plugins. Utilisez `mcpInheritance` dans le frontmatter de l'agent pour restreindre cet ensemble (`all`, `none`, `named` ou `except`). Les détails sont dans [Sous-agents — héritage MCP](16-subagents.md#mcp-inheritance).

Si un enfant liste `search_tool` / `use_tool` mais renvoie un catalogue vide, vérifiez que :

1. La session parente a bien connecté le serveur (voir Extensions / `crok inspect`)
2. Le `mcpInheritance` de l'agent n'est pas `none` ni un filtre qui exclut le serveur
3. Les agents de plugins ne peuvent pas déclarer leurs propres `mcpServers` dans le frontmatter — ils ne voient que les serveurs connectés par le parent

---

## Dépannage

### Le serveur ne démarre pas

```bash
# Test the server command manually
npx -y @modelcontextprotocol/server-filesystem /path

# Increase startup timeout
# In config.toml:
[mcp_servers.filesystem]
startup_timeout_sec = 30
```

Pour les serveurs stdio, Crok capture l'erreur standard du processus dans `~/.crok/logs/mcp/<server>.stderr.log`, tronqué à chaque lancement. Consultez ce fichier quand un serveur démarre mais échoue à la poignée de main :

```bash
tail -f ~/.crok/logs/mcp/filesystem.stderr.log
```

### Bloqué par la politique de l'organisation

Si la politique TOML native ou le `managed-settings.json` de Claude définit `deniedMcpServers`, un `allowedMcpServers` non vide ou `allowManagedMcpServersOnly`, Crok écarte les serveurs non correspondants lors de la fusion et journalise `MCP server blocked by managed settings policy`. Les couches crok natives s'appliquent à tous les serveurs ; le fichier de Claude ne s'applique qu'aux serveurs définis ailleurs. `crok inspect` montre les listes, la portée du verrouillage et chaque serveur restant. Détails et exemples : [Restreindre les serveurs MCP autorisés à s'exécuter](09-plugins.md#restrict-which-mcp-servers-can-run).

### Un outil listé n'apparaît jamais

Le serveur démarre et `tools/list` renvoie l'outil, mais `/mcps` et `search_tool` l'omettent.

1. Cherchez `Skipping MCP tool` dans `CROK_LOG_FILE` / `--debug`. La raison nomme la règle qui a échoué (nom de serveur invalide, nom d'outil invalide, `__` ambigu, ou clé du catalogue de plus de 256 caractères).
2. Vérifiez que la clé de configuration du serveur commence par une lettre ou un tiret bas. Une clé commençant par un chiffre n'entre jamais dans le catalogue. Une clé qui se termine par `_` est ignorée comme nom ambigu `___`.
3. Vérifiez que le nom de l'outil n'utilise que `[A-Za-z0-9_-]`. Les points et les deux-points dans le nom MCP brut sont ignorés.
4. Ne raccourcissez pas une clé `server__tool` à 64 caractères. Les clés du catalogue peuvent aller jusqu'à 256. Le plafond de 64 caractères ne concerne que `search_tool` / `use_tool` en tant que noms de fonctions. Voir [Nommage des outils](#tool-naming).

C'est distinct d'un outil absent à la **première** invite parce que la poignée de main est encore en cours. Envoyez une seconde invite une fois le serveur démarré, ou exécutez `crok mcp doctor`.

### Voir l'état des serveurs

Utilisez `crok inspect` pour voir tous les serveurs MCP chargés et leurs sources :

```bash
crok inspect          # Human-readable
crok inspect --json   # Machine-readable
```

### Journalisation de débogage

```bash
RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok
tail -f /tmp/crok.log
```

Cherchez les entrées de journal contenant `mcp` pour suivre le démarrage des serveurs, la découverte des outils et l'exécution des appels d'outils.
