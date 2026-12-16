# Premiers pas

Crok Build est un assistant de codage IA en terminal, issu d'un fork personnel de Grok Build. Il s'exécute sous forme de TUI (Terminal User Interface, interface utilisateur en terminal) qui comprend votre base de code, exécute des commandes shell, modifie des fichiers, effectue des recherches sur le web et gère des tâches.

Vous pouvez l'utiliser de manière interactive en TUI plein écran, l'exécuter en mode headless pour le scripting et le CI/CD, ou l'intégrer à vos éditeurs via l'Agent Client Protocol (ACP).

---

## Installation

Installez Crok à partir d'une release GitHub signée (le `.dmg` de Crok Desktop sur macOS, ou l'archive tar du binaire `crok` autonome), ou compilez-le depuis un checkout du dépôt (voir le README du dépôt pour la chaîne d'outils Rust requise) :

```bash
make deploy          # builds the release TUI and installs ~/.local/bin/crok
```

Ajoutez `~/.local/bin` à votre `PATH`, puis vérifiez l'installation :

```bash
crok --version
```

`crok upgrade` installe la dernière release de ce fork depuis GitHub à l'emplacement de ce qui est installé : un `crok` autonome à son propre chemin, ou Crok Desktop dans son propre bundle lorsqu'il s'agit de la copie intégrée à l'app (**Rechercher des mises à jour…** dans l'app fait la même chose). Une release doit satisfaire l'exigence de signature du code installé, c'est ce à quoi macOS rattache l'Accessibilité, l'Enregistrement de l'écran et ses autres autorisations ; une mise à jour conserve donc ces autorisations, et celle qui ne les conserverait pas est refusée, sauf si vous ajoutez `--allow-new-signature`. Un build depuis les sources dans un checkout n'est pas remplacé ; faites un pull et relancez `make deploy` à cet endroit. La commande `crok update` de grok reste désactivée, car elle installerait le grok officiel. Sur macOS, Crok Desktop embarque sa propre copie de `crok` et peut la lier dans `/usr/local/bin`.

Crok s'installe à côté d'un `grok` officiel et conserve son état dans `~/.crok`. Pour démarrer avec les réglages et les sessions d'un grok existant, exécutez une fois `make import-grok-config` depuis le checkout.

Pour récupérer un dépôt via Grove (NFS sur macOS, FUSE sur Linux), activez
`crok clone` avec `[clone] enabled = true` dans la configuration de Grove, `CROK_CLONE=1`,
ou le raccourci qui active les deux, `CROK_GROVE=1` / `[cli] grove = true` dans
`~/.crok/config.toml` :

```bash
crok clone <url> [dir]
```

Par défaut, il s'agit d'un checkout de profondeur 1 de la branche sélectionnée. Passez `--full-history`
pour un clone complet. L'activation du clone est indépendante des worktrees Grove de session / `-w` (le raccourci ci-dessus active les deux ; les réglages spécifiques restent prioritaires).
Voir [crok clone](27-grok-clone.md) et la
[référence de configuration](26-config-reference.md).

---

## Premier lancement

Démarrez Crok en exécutant :

```bash
crok
```

Au premier lancement, sans identifiant de fournisseur, Crok demande à quel fournisseur se connecter : OpenAI Codex (un abonnement ChatGPT), OpenRouter, DeepSeek, un GLM Coding Plan, l'API Claude ou l'API Meta Model. Vous pouvez aussi vous connecter à l'avance :

```bash
crok login openai-codex
crok login openrouter
crok login deepseek      # asks for an API key
crok login anthropic     # Claude API; asks for an API key
crok login meta          # Meta Model API; asks for an API key
crok login glm           # GLM Coding Plan from z.ai; glm-cn for bigmodel.cn
```

Les identifiants des fournisseurs sont stockés dans `~/.crok/provider-auth/` et persistent d'une session à l'autre ; les jetons Codex sont renouvelés automatiquement. Pour le CI/CD ou les environnements sans navigateur, définissez plutôt `OPENROUTER_API_KEY` :

```bash
export OPENROUTER_API_KEY="sk-or-..."
crok
```

Les comptes xAI ne sont pas pris en charge ; utilisez les modèles Grok via OpenRouter (par exemple `openrouter/x-ai/grok-4`). Voir [Authentification](02-authentication.md) pour plus de détails.

---

## Interaction de base

Une fois authentifié, Crok affiche une TUI plein écran avec deux zones principales :

- **Scrollback** -- l'historique de la conversation, avec vos prompts, les réponses de Crok, les appels d'outils, les modifications de fichiers, etc.
- **Prompt** -- la zone de saisie en bas, où vous tapez vos messages.

Tapez un message et appuyez sur `Enter` pour l'envoyer. Crok lit des fichiers, exécute des commandes et modifie du code selon les besoins. Chaque exécution d'outil s'affiche en continu dans le scrollback, en temps réel.

Appuyez sur `Tab` pour déplacer le focus entre le prompt et le scrollback. Pendant qu'un tour s'exécute, `Ctrl+C` l'annule une fois le composer vide — avec un brouillon, le premier appui ne fait que l'effacer. `Esc` n'annule jamais un tour ; en cours de tour, il affiche un rappel d'utiliser `Ctrl+C`. Au repos, appuyez deux fois sur `Esc` en moins de 800 ms pour effacer un prompt non vide, ou (avec un prompt vide et des messages dans la conversation) pour ouvrir le retour en arrière — voir [Raccourcis clavier](03-keyboard-shortcuts.md#escape). Avec le scrollback au focus, utilisez les touches fléchées pour sélectionner des entrées et les replier ou les déplier. Pour naviguer avec `j`/`k` et replier avec `h`/`l` à la place, activez le mode Vim.

### Références de fichiers

Utilisez `@` dans votre prompt pour joindre des fichiers :

```
@src/main.rs              # Attach a file
@src/main.rs:10-50        # Attach lines 10-50
@src/                     # Browse a directory
```

L'opérateur `@` ouvre un sélecteur de fichiers flou. Par défaut, il respecte `.gitignore` et masque les dotfiles. Faites-le précéder de `!` pour chercher dans les fichiers cachés :

```
@!.github                 # Search hidden files
@!.env                    # Attach a .env file
```

### Permissions

Par défaut, Crok demande l'autorisation avant d'exécuter des commandes shell ou de modifier des fichiers. Vous pouvez approuver au cas par cas ou activer le mode d'approbation permanente :

- Appuyez sur `Ctrl+O` pour activer ou désactiver le mode d'approbation permanente
- Utilisez l'option `--yolo` au lancement : `crok --yolo`
- Tapez `/always-approve` dans le prompt pour basculer le mode

---

## Concepts clés

### Sessions

Chaque conversation est une **session**. Les sessions sont enregistrées automatiquement dans `~/.crok/sessions/` et peuvent être reprises plus tard. Chaque session conserve tout l'historique de la conversation, les appels d'outils, les modifications de fichiers et l'état des tâches.

- Démarrer une nouvelle session : `Ctrl+N` ou `/new`
- Reprendre une session précédente : `/resume` dans la TUI, ou `--resume <ID>` depuis la CLI
- Poursuivre la session la plus récente : `crok -c`

### Scrollback

Le scrollback est la zone d'affichage principale. Il affiche :

- **Prompts de l'utilisateur** -- vos messages, affichés sous forme d'en-têtes épinglés
- **Messages de l'agent** -- les réponses de Crok, avec rendu Markdown complet et coloration syntaxique
- **Blocs de réflexion** -- le raisonnement de Crok (repliables)
- **Appels d'outils** -- modifications de fichiers (avec diffs en ligne), exécutions de commandes, résultats de recherche, etc.
- **Listes de tâches** -- éléments TODO qui suivent l'avancement

Repliez ou dépliez l'entrée sélectionnée avec les flèches `Left`/`Right` (ou `h`/`l` et `e` en mode Vim). En mode Vim, appuyez sur `y` pour copier son contenu et sur `Y` pour copier ses métadonnées (par exemple, la commande exécutée). Appuyez sur `Enter` pour l'ouvrir dans la visionneuse plein écran (dans tous les modes).

### Outils

Crok dispose d'outils intégrés pour :

| Outil | Description |
|------|-------------|
| `read_file` / `search_replace` | Lire et modifier des fichiers avec des changements précis à la ligne |
| `grep` | Recherche par regex dans votre base de code (propulsée par ripgrep) |
| `list_dir` | Lister le contenu d'un répertoire |
| `run_terminal_command` | Exécuter des commandes shell |
| `web_search` / `web_fetch` | Rechercher sur le web et récupérer des URL |
| `todo_write` | Créer et gérer des listes de tâches |
| `spawn_subagent` | Lancer des sessions de sous-agents en parallèle |
| `memory_search` | Rechercher dans la mémoire inter-sessions |

Les outils peuvent être étendus avec des [serveurs MCP](05-configuration.md#mcp-servers) pour des intégrations comme GitHub, des bases de données, etc.

### Commandes slash

Tapez `/` dans le prompt pour accéder aux commandes. Elles offrent des actions rapides sans avoir à écrire un prompt complet :

```
/model openrouter/x-ai/grok-4     # Switch model
/compact                          # Compress conversation history
/always-approve                   # Toggle always-approve mode
/new                              # Start a new session
```

Voir [Commandes slash](04-slash-commands.md) pour la référence complète.

---

## Options de lancement courantes

```bash
# Launch the interactive TUI and submit an initial prompt as the first turn
crok "fix the failing auth test and run it"

# Initial prompt in a new git worktree. Use --worktree=<name> (with `=`) so the
# prompt isn't swallowed as the worktree name — `crok -w "refactor module X"`
# would treat "refactor module X" as the worktree label, not the prompt.
crok --worktree=feat "refactor module X"

# Base the worktree on a specific branch (e.g. main) instead of the current HEAD:
crok -w --ref main "implement feature from main"


# Start in a specific project directory
crok --cwd ~/projects/my-app

# Add project-specific rules
crok --rules "Always use TypeScript. Prefer functional components."

# Auto-approve all tool executions
crok --yolo

# Use a specific model
crok -m openrouter/x-ai/grok-4

# Resume a previous session
crok --resume <session-id>

# Continue the most recent session
crok -c

# Experimental scrollback-native render mode. Sticky: plain `crok` reopens in
# the mode last chosen via --minimal/--fullscreen (or /minimal//fullscreen).
crok --minimal

# Back to the standard fullscreen TUI (and make it sticky again)
crok --fullscreen

# Headless mode (for scripts)
crok -p "Explain this codebase"
```

---

## Mode headless

Exécutez Crok de façon non interactive pour le scripting, le CI/CD et l'automatisation :

```bash
crok -p "Your prompt here"
```

Formats de sortie :

| Format | Option | Description |
|--------|------|-------------|
| `plain` | (par défaut) | Texte lisible par un humain |
| `json` | `--output-format json` | Un seul objet JSON avec `text`, `stopReason`, `sessionId` et `requestId` |
| `streaming-json` | `--output-format streaming-json` | Flux d'événements NDJSON pour un traitement en temps réel |

Exemple d'utilisation en CI/CD :

```bash
crok -p "Review changes for bugs" --output-format json --yolo | jq -r '.text'
```

---

## Règles de projet (AGENTS.md)

Ajoutez des instructions propres à un projet en créant un fichier `AGENTS.md` dans votre dépôt. Crok lit ces fichiers et injecte leur contenu sous forme de message d'instructions de projet au début de la conversation :

```
~/.crok/AGENTS.md           # Global rules (apply to all projects)
<repo-root>/AGENTS.md       # Repository-level rules
<cwd>/AGENTS.md             # Directory-level rules (highest priority)
```

Les fichiers les plus profonds ont la priorité. Crok lit aussi les fichiers `CLAUDE.md` par souci de compatibilité.

---

## Pour aller plus loin

| Document | Ce que vous allez apprendre |
|----------|-------------------|
| [Authentification](02-authentication.md) | Connexion à OpenRouter et OpenAI Codex, clés pour l'API Claude, DeepSeek, l'API Meta Model et GLM Coding Plan |
| [Raccourcis clavier](03-keyboard-shortcuts.md) | Référence complète de tous les raccourcis |
| [Commandes slash](04-slash-commands.md) | Toutes les commandes `/` disponibles |
| [Configuration](05-configuration.md) | config.toml, pager.toml, variables d'environnement |
