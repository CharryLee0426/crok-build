# Permissions et sécurité

Contrôlez ce que Crok peut atteindre et faire : modes de permission, règles allow/ask/deny, hooks et sandbox optionnel au niveau de l'OS.

- Les **modes** définissent la fréquence à laquelle Crok demande une approbation (always-approve, auto, ask et assimilés).
- Les **règles** définissent quels outils sont autorisés, soumis à une demande ou bloqués dans cette base.

---

## Modes de permission

Lorsque Crok modifie un fichier, exécute une commande ou appelle un outil externe, il peut s'interrompre pour demander une approbation. Les modes de permission contrôlent la fréquence de ces interruptions.

Les modes définissent une base. Les [règles](#configuring-permissions) allow, ask et deny s'appliquent toujours par-dessus n'importe quel mode.

### Points de départ

| Situation | Mode |
| --------- | ---- |
| TUI interactive | Default (ask), ou auto pour moins de demandes avec des vérifications en arrière-plan |
| Scripts, SDK, CI, serveurs d'agents | Always-approve ; ajoutez des [règles deny](#configuring-permissions) ou des hooks pour des limites strictes |

```bash
crok -p "Run the tests" --always-approve
crok agent --always-approve stdio
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

Les clients ACP peuvent définir `"_meta": { "yoloMode": true }` sur `session/new`. Voir [Mode agent](15-agent-mode.md#automation-and-sdks).

### Modes disponibles

| Mode | Ce qui s'exécute sans demander | Idéal pour |
| ---- | ------------------------ | -------- |
| `default` (**ask**) | Outils en lecture seule et commandes shell intégrées en lecture seule | Usage interactif au quotidien |
| `acceptEdits` | Modifications de fichiers sans demande | Codage local avec relecture des diffs plus tard |
| `plan` | Accepté pour la compatibilité ; utilisez le [mode plan](19-plan-mode.md) pour une planification encadrée | Réglages compatibles avec Claude |
| `auto` | Le travail que le contrôle de sécurité autorise ; les autres appels sont bloqués ou escaladés | Sessions interactives qui veulent moins de demandes |
| `dontAsk` | Uniquement les outils pré-approuvés et la gestion intégrée en lecture seule | Listes d'autorisation strictes en CI |
| `bypassPermissions` (**always-approve**) | Les appels d'outils en général (les règles `deny`, les hooks et certaines règles shell `ask` s'appliquent toujours) | Automatisation de confiance et serveurs d'agents |

**Always-approve** est le nom du produit ; la configuration et les réglages compatibles avec Claude peuvent utiliser `bypassPermissions` pour le même mode. Always-approve et auto s'excluent mutuellement (always-approve l'emporte lorsque les deux sont demandés).

### Comment définir le mode

**TUI interactive :** `Shift+Tab` / `Ctrl+O`, `/always-approve` ou `/auto`, ou `/settings` ([raccourcis](03-keyboard-shortcuts.md), [commandes](04-slash-commands.md)).

**CLI :**

```bash
crok --always-approve -p "Run the test suite"
crok --permission-mode auto
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

**Configuration :**

```toml
[ui]
permission_mode = "always-approve"   # or "auto", "ask", …
```

Le `defaultMode` compatible avec Claude dans `.claude/settings.json` est aussi pris en charge (voir [réglages compatibles avec Claude](#3-claude-code-compatibility-claudesettingsjson)). La CLI l'emporte sur la configuration pour ce processus.

### Always-approve

Saute les demandes de permission ordinaires pour que les outils s'exécutent sans attendre un clic. Les règles `deny`, les hooks et certaines règles shell `ask` s'appliquent toujours. Les administrateurs peuvent verrouiller le mode en désactivé (ci-dessous).

| Mécanisme | Exemple |
| --------- | ------- |
| CLI | `--always-approve` (alias `--yolo`), ou `--permission-mode bypassPermissions` |
| Configuration | `[ui] permission_mode = "always-approve"` |
| Interactif | `/always-approve`, `Ctrl+O` |
| ACP | `_meta.yoloMode: true` sur `session/new` |

#### Always-approve avec des limites strictes

Gardez always-approve pour l'automatisation, et ajoutez des règles deny pour les chemins ou commandes que vous ne voulez jamais voir exécutés :

```toml
# project .grok/config.toml
[ui]
permission_mode = "always-approve"

[permission]
deny = [
  "Bash(rm -rf *)",
  "MCPTool(sales__delete_*)",
]
```

```bash
crok -p "Deploy the service" --always-approve --deny 'Bash(rm -rf *)'
```

Deny l'emporte toujours sur allow et sur le passage normal d'always-approve. Voir [Configurer les permissions](#configuring-permissions).

### Mode Auto-review

`permission_mode = "auto"`, `/auto` ou `Shift+Tab`. Réduit les demandes interactives en vérifiant de nombreux appels d'outils avant leur exécution. Le travail local courant se poursuit souvent. Un appel que le classifieur n'autorisera pas automatiquement fait apparaître une demande de permission pour que vous l'autorisiez ou le rejetiez. Dans les sessions non interactives (`crok -p`, stdio non identifié), ce même appel échoue et est signalé au modèle (par exemple `Auto mode blocked this action …`).

Pour l'automatisation qui doit exécuter des outils sans approbation interactive, utilisez always-approve (et des règles deny si vous avez besoin de blocages stricts) plutôt qu'Auto-review seul.

### Désactiver always-approve (administrateurs)

Les organisations peuvent empêcher always-approve d'être activé via la CLI, la TUI ou `/always-approve`. Définissez-le dans `requirements.toml` (au niveau utilisateur sous `~/.crok/`, ou à l'échelle du système sous `/etc/grok/` pour une application que les utilisateurs ne peuvent pas retirer) :

```toml
[ui]
disable_bypass_permissions_mode = true
```

N'utilisez pas `permission_mode` pour ce verrou ; cette clé est une valeur par défaut modifiable. L'ancienne clé `[ui] yolo = false` dans `requirements.toml` désactive aussi always-approve par compatibilité.

Crok peut toujours charger des **règles** de permission de style Claude depuis les réglages gérés ; always-approve est verrouillé avec `requirements.toml` comme indiqué ci-dessus.

---

## Comment un appel d'outil est autorisé

Lorsque le modèle demande un outil, les vérifications suivantes ont lieu dans l'ordre :

1. **Hooks `PreToolUse`**. Un hook peut refuser un appel d'outil avant toute autre vérification. Un hook qui autorise un appel ne saute pas les vérifications ci-dessous ; il renonce seulement à refuser. Voir [10-hooks.md](10-hooks.md).

2. **Règles de permission** (issues des fichiers de configuration ou des options `--allow`/`--deny`)
   - Une règle `deny` correspondante rejette l'appel. `deny` l'emporte sur toute autre règle.
   - Une règle `ask` correspondante vous sollicite, y compris pour les lectures de fichiers, les recherches et les commandes shell qui seraient sinon approuvées automatiquement.
   - Une règle `allow` correspondante approuve l'appel.

3. **Autorisations mémorisées**. Les approbations par commande que vous avez enregistrées lors de demandes antérieures s'appliquent ici, limitées au projet courant. Une autorisation existante peut satisfaire une règle `ask` au lieu de redemander. Les commandes de la [liste dangereuse](#dangerous-commands) redemandent plutôt que d'utiliser un préfixe mémorisé. Voir [Approbations interactives](#interactive-approvals-and-where-they-persist).

4. **Approbations automatiques intégrées**. Les outils en lecture seule et un ensemble fixe de commandes shell en lecture seule s'exécutent sans demander (voir ci-dessous).

5. **Politique de demande** (définie par le [mode de permission](#permission-modes)) : vous solliciter, approuver automatiquement ou refuser automatiquement l'appel.

[Always-approve](#always-approve) court-circuite ce pipeline après l'étape 2 : les règles `deny`, les hooks et les règles `ask` qui correspondent aux segments d'une commande shell s'appliquent toujours, mais les autorisations mémorisées (y compris les entrées « never allow » mémorisées) ne sont pas consultées, et les règles `ask` sur les outils non shell ne demandent pas.

---

## Opérations qui ne demandent jamais par défaut

Les opérations ci-dessous sont traitées comme étant en lecture seule et s'exécutent sans demander, dans tous les modes y compris `dontAsk`, sauf si une règle `deny` correspondante ou un hook les bloque. Une règle `ask` force une demande pour les lectures de fichiers, les recherches et les commandes shell (voir [Comment un appel d'outil est autorisé](#how-a-tool-call-is-authorized)).

### Outils en lecture seule

- `read_file`
- `list_dir`
- `grep` (recherche de contenu)
- `web_search`
- `todo_write`
- `get_command_or_subagent_output` / `kill_command_or_subagent` (contrôle des sous-agents)
- Invocation de skills

### Commandes shell en lecture seule

Après avoir découpé les commandes chaînées (sur `&&`, `||`, `;` et les pipes), les commandes suivantes sont reconnues comme étant en lecture seule lorsqu'elles apparaissent comme commande principale. Cette liste est comparée aux limites de mots, de sorte que `ls` ne correspond pas à `lsof` ni à `less`. (Vos propres règles `Bash(...)` correspondent différemment ; voir [Référence de correspondance des règles](#rule-matching-reference).)

**Système de fichiers (affichage en lecture seule) :**
- `ls`, `cat`, `pwd`, `date`, `whoami`, `hostname`, `uptime`, `ps`
- `head`, `tail`, `wc`, `sort`, `uniq`, `tr`, `cut`

**Git (lecture seule) :**
- `git status`, `git branch`, `git log`, `git diff`, `git ls-files`, `git show`, `git rev-parse`
- `git blame`, `git describe`, `git merge-base`, `git shortlog`
- `git check-ignore`, `git check-attr`, `git cat-file`, `git ls-tree`, `git show-ref`, `git for-each-ref`, `git rev-list`, `git name-rev`, `git count-objects`

**Recherche et inspection :**
- `grep`, `rg` (pas `rg --pre` / `rg --pre=…`, qui lancent un préprocesseur par fichier)

**Kubernetes (lecture seule) :**
- `kubectl get`, `kubectl logs`, `kubectl describe`

> **Remarque :** `tee` n'est pas dans cette liste car il peut écrire son entrée dans des fichiers arbitraires. `cargo check` n'est pas dans cette liste car il compile et exécute `build.rs`, les proc-macros et tout `build.rustc-wrapper` du dépôt (en mode Ask, il demande donc ; le mode Auto peut quand même autoriser `cargo` par heuristique comme exécuteur de code du projet). `sort --compress-program=…` (y compris les abréviations uniques d'options longues), les remplacements `git -c` / `--config-env`, et une commande git dont la configuration locale/worktree installe un hook exécutable (`core.fsmonitor`, un pilote `diff.*.command`/`textconv`/`external`, ou un `alias.<safe-subcommand> = !…` shell) relèvent un plancher au niveau de la requête et demandent plutôt que d'approuver automatiquement, sauf si l'utilisateur a accordé ce script complet exact ou si always-approve est activé.

Ces vérifications s'appliquent par segment. Dans une commande comme `ls && rm -rf /`, le segment `ls` est reconnu comme étant en lecture seule, mais le segment `rm` n'est pas dans la liste. En mode `default`, le segment `rm` demande ; sous `dontAsk`, il est refusé.

---

---

## Configurer les permissions

Crok lit les règles de permission depuis trois sources compatibles. Les règles de toutes les sources sont fusionnées en un seul ensemble ; l'effet d'une règle dépend de son action (`deny` > `ask` > `allow`), pas du fichier dont elle vient.

### Où vivent les règles de permission (portées)

Les règles de permission peuvent être globales (tous les projets), limitées à un projet (un dépôt) ou personnelles à vous au sein d'un projet :

| Portée | Fichier | Partagé avec les coéquipiers |
|-------|------|-----------------------|
| Global (tous les projets) | `~/.crok/config.toml` | Non |
| Projet (commité) | `<project>/.grok/config.toml` | Oui (commitez-le) |
| Projet (personnel) | `<project>/.claude/settings.local.json` | Non (ajoutez-le à gitignore) |
| Autorisations interactives | Stockées en interne par Crok, par projet | Non |

Remarques sur les portées :

- Crok découvre un `.grok/config.toml` à chaque niveau de répertoire depuis la racine du dépôt jusqu'à votre répertoire de travail, de sorte qu'un sous-répertoire peut ajouter des règles par-dessus celles de la racine du dépôt.
- Les règles de toutes les portées sont fusionnées en un seul ensemble ; `deny` > `ask` > `allow` s'applique entre les portées, si bien qu'un `deny` global ne peut pas être outrepassé par un `allow` de projet.
- Crok n'a pas de `config.local.toml` natif. Pour des règles personnelles non commitées dans un projet, utilisez `.claude/settings.local.json` ; Crok le lit directement (voir [Compatibilité avec Claude Code](#3-claude-code-compatibility-claudesettingsjson)).
- Les décisions interactives « Always allow » sont stockées en dehors du dépôt, limitées au projet (voir [Approbations interactives](#interactive-approvals-and-where-they-persist)).

Pour arrêter les demandes pour une commande précise dans un projet, ajoutez une règle allow étroite au `.grok/config.toml` de ce projet (ou à `.claude/settings.json`) :

```toml
[permission]
allow = ["Bash(cargo test *)", "Bash(npm run build)"]
```

Cela n'approuve que les commandes listées. Le mode always-approve, en revanche, approuve tous les appels d'outils.

### 1. Options de la CLI

```bash
crok -p "Review the API changes" \
  --allow 'Bash(git *)' \
  --allow 'Bash(gh *)' \
  --allow 'Read' \
  --allow 'Grep' \
  --deny 'Bash(rm -rf *)'
```

`--allow RULE` et `--deny RULE` peuvent être répétés et sont toujours appliqués.

Exemples de syntaxe de règle :
- `Bash(git *)` — toute commande commençant par `git `
- `Bash(npm run build)` — commande exacte (ou préfixe)
- `Bash(git commit:*)` — la forme à suffixe `cmd:*`, équivalente à une correspondance de préfixe sur `git commit`
- `Read(src/**)` — accès en lecture sous `src/`
- `Edit(**/*.rs)` — modifier n'importe quel fichier Rust
- `Grep` — toutes les opérations grep
- `MCPTool(my-server__*)` — outils MCP d'un serveur précis

Voir [Référence de correspondance des règles](#rule-matching-reference) pour la sémantique exacte de correspondance, y compris la façon dont les commandes chaînées et les jokers sont évalués.

### 2. Configuration native (`~/.crok/config.toml` et `.grok/config.toml`)

```toml
[permission]
rules = [
  { action = "allow", tool = "bash", pattern = "git *" },
  { action = "allow", tool = "bash", pattern = "gh *" },
  { action = "allow", tool = "read" },
  { action = "allow", tool = "grep" },
  { action = "deny",  tool = "bash", pattern = "rm -rf *" },  # block a dangerous pattern
  { action = "ask",   tool = "edit" },
]
```

Le champ structuré `tool` accepte les noms en minuscules `bash`, `read`, `edit`, `grep`, `mcp`, `webfetch` et `websearch`, correspondant aux classes d'outils de [Noms d'outils](#tool-names).

Comme `deny` l'emporte toujours, vous ne pouvez pas combiner ces règles `allow` avec un `deny` fourre-tout sur `bash` pour signifier « n'autoriser que git/gh » ; une règle `deny tool = "bash"` bloquerait aussi `git` et `gh`. Pour un refus par défaut, utilisez `defaultMode: "dontAsk"` dans `.claude/settings.json` ou un hook `PreToolUse` (ci-dessous).

Les règles du `~/.crok/config.toml` global et de chaque `.grok/config.toml` de projet (de la racine du dépôt jusqu'à votre répertoire de travail) sont fusionnées en un seul ensemble, avec les éventuelles règles de `.claude/settings.json`.

La configuration gérée déployée par votre organisation apporte aussi des règles `[permission]` : le `/etc/grok/managed_config.toml` du système, et une copie au niveau utilisateur que Crok maintient automatiquement dans `~/.crok/managed_config.toml`. Les règles gérées fusionnent comme celles de toute autre source, avec deux propriétés propres aux règles `allow` gérées : vos propres règles `deny` et `ask` l'emportent sur un `allow` géré (ordre de sévérité), et un `allow` géré fourre-tout est ignoré lorsque always-approve est verrouillé en désactivé. Pour des règles que les utilisateurs ne peuvent pas retirer, utilisez le `/etc/grok/requirements.toml` du système, propriété de root.

Les règles de permission de toutes les sources sont lues une seule fois, au démarrage d'une session. Les changements s'appliquent à la session suivante.

La section native `[permission]` accepte aussi la forme compacte en tableaux de chaînes `allow` / `deny` / `ask`, avec les mêmes chaînes de règle que les options `--allow` / `--deny` et `.claude/settings.json` :

```toml
[permission]
deny = [
  "Read(/Users/you/private/**)",
  "Edit(/Users/you/private/**)",
  "Bash(rm -rf *)",
]
allow = [
  "Bash(git *)",
  "Bash(gh *)",
]
```

`deny` l'emporte toujours sur `allow` (l'évaluation est `deny` > `ask` > `allow`), quels que soient l'ordre ou la source. Pour bloquer aussi, au niveau de l'OS, la lecture de chemins hors de votre projet, combinez des règles deny avec le profil de sandbox `strict` (voir [18-sandbox.md](18-sandbox.md)).

### 3. Compatibilité avec Claude Code (`.claude/settings.json`)

Crok lit `~/.claude/settings.json` et `~/.claude/settings.local.json`, ainsi que les `<project>/.claude/settings.json` et `settings.local.json` au niveau du projet (en remontant jusqu'à la racine du dépôt). La source `.grok` native pour les règles de permission est `config.toml`, décrite dans la section ci-dessus.

Exemple :

```json
{
  "permissions": {
    "defaultMode": "dontAsk",
    "allow": [
      "Read",
      "Grep",
      "Bash(git *)",
      "Bash(gh *)"
    ],
    "deny": [
      "Bash(rm -rf *)"
    ]
  }
}
```

Les valeurs `defaultMode` prises en charge incluent `default`, `auto`, `acceptEdits`, `bypassPermissions`, `dontAsk` et `plan`. Crok lit `defaultMode` à son emplacement canonique sous `permissions` ; un `defaultMode` de premier niveau est aussi accepté lorsque la clé imbriquée est absente.

Les entrées `permissions.allow`, `permissions.deny` et `permissions.ask` sont traduites en règles natives puis mises en correspondance avec la sémantique de la [Référence de correspondance des règles](#rule-matching-reference). Remarques sur la traduction :

- Les règles pour les outils MCP peuvent utiliser soit la forme `mcp__server__tool` que l'on trouve dans les fichiers `.claude/settings.json`, soit la forme native `MCPTool(server__tool)` (voir [Règles MCP](#mcp-rules)).
- Les règles qui nomment un outil non reconnu, et les règles de paramètres comme `Agent(model:opus)`, sont ignorées avec un avertissement au lieu de faire échouer le chargement.
- `permissions.additionalDirectories` est analysé mais non pris en charge.

Vous pouvez importer interactivement des réglages Claude existants avec **Ctrl+I** (« Import Claude settings »).

---

## Référence de correspondance des règles

Cette section définit exactement comment les règles sont mises en correspondance.

### Règles Bash

Un motif `Bash(...)` correspond à une commande (chaque segment chaîné, pour les règles `allow` — voir « Commandes chaînées » ci-dessous) de l'une de ces deux façons :

- **Préfixe** : la commande commence par le texte du motif, comparé caractère par caractère. Il n'y a pas d'exigence de limite de mot ; `Bash(git)` correspond donc à `gitleaks` autant qu'à `git status`. Incluez une espace finale et un joker (`Bash(git *)`) pour exiger que le préfixe soit un mot entier.
- **Glob** : le motif correspond à la commande entière (ou au segment entier) comme glob. `*` peut apparaître à n'importe quelle position et correspond à tous les caractères, y compris les espaces et les barres obliques, de sorte que `Bash(git * main)` correspond à `git checkout main`. `?` et `[...]` sont aussi pris en charge.

La correspondance est sensible à la casse. Les espaces initiaux de la commande sont rognés avant la correspondance. Pour les règles `deny` et `ask`, la chaîne de commande brute n'est par ailleurs pas normalisée ; les vérifications au niveau du segment comparent en plus des formes normalisées (voir ci-dessous).

Un suffixe `:*` final sur une règle Bash est ramené à un simple préfixe : `Bash(git commit:*)` devient le préfixe `git commit`. Comme les préfixes n'ont pas de limite de mot, un `deny` écrit `Bash(sed:*)` bloque aussi des commandes comme `sed-custom`.

**Commandes chaînées.** Crok analyse chaque commande comme un shell et la découpe sur `&&`, `||`, `;`, `|` et les sauts de ligne. Les actions des règles traitent les segments différemment :

- Les règles `deny` et `ask` sont vérifiées sur chaque segment, et sur la chaîne entière. Un seul segment refusé rejette toute la commande.
- Les règles `allow` sont conjonctives : la commande n'est approuvée automatiquement par règle que lorsque **chaque** segment correspond indépendamment à une règle allow. `Bash(git *)` approuve `git status && git diff`, mais pas `git status && rm -rf /` — le segment `rm` ne correspond à aucune règle allow, de sorte que la commande retombe sur le traitement normal du mode (une demande en mode `default` ; le classifieur en mode `auto`, qui peut encore l'approuver ou la bloquer ; un refus sous `dontAsk`). Une seule règle allow ne peut donc jamais approuver une chaîne qui glisse une commande sans rapport.

> **Les règles allow ne forment pas une liste d'autorisation fermée.** Une commande qui ne correspond à aucune règle allow n'est pas pour autant refusée — elle retombe sur le mode. En mode `auto`, le classifieur peut approuver des commandes que vos règles ne mentionnent jamais. Pour des politiques de refus par défaut, utilisez `dontAsk` (ou always-approve plus des règles `deny` pour des blocages stricts), comme décrit dans [Configurer les permissions](#configuring-permissions).

Les commandes qui ne peuvent pas être découpées en segments simples (sous-shells, substitution de commande `$(...)`, backticks, `&` en arrière-plan, structures de contrôle) demandent comme une seule unité lorsque des restrictions Bash sont configurées.

Chaque segment est normalisé avant la mise en correspondance des règles. Les affectations d'environnement initiales comme `RUST_LOG=debug` sont retirées, et un ensemble fixe d'enveloppes (`timeout`, `nice`, `ionice`, `chrt`, `stdbuf`, `env`) est écarté, de sorte que les règles correspondent à la commande interne : `Bash(npm test *)` approuve `RUST_LOG=debug timeout 30 npm test --workers=4`. Cela s'applique aux règles `deny`, `ask` et `allow`, aux autorisations mémorisées et à la liste des commandes en lecture seule.

Quelques détails de correspondance supplémentaires :

- Les règles s'appliquent aussi à l'intérieur d'un script littéral passé à `bash -c`. Pour `allow`, chaque commande à l'intérieur de ce script doit elle-même être autorisée.
- Les enveloppes absentes de la liste (`sudo`, `xargs`, `nohup`, …) ne sont pas écartées. Écrivez des règles qui les nomment explicitement.
- Lorsque l'analyseur ne peut pas écarter une forme en toute sécurité (par exemple `env -S`), la commande demande plutôt que de correspondre à une règle `allow`.
- La correspondance voit les mots littéraux analysés joints par des espaces simples, sans guillemets shell. Les variables de nom de fichier récupérées conservent leur graphie écrite ; les valeurs ne sont jamais développées pour la mise en correspondance des règles.
- Une règle `allow` peut couvrir une variable de nom de fichier entre guillemets lorsqu'elle est un opérande de fichier de `ls` ou `rg` qui suit `--`, porte un préfixe littéral `/` ou `./`, ou s'est vu affecter un chemin littéral plus tôt dans le même script ; `echo`, `head` et `tail` peuvent apparaître à côté avec des arguments littéraux uniquement, et les options dynamiques, les écritures, les autres programmes et les restrictions Read/Edit demandent toujours. La variable garde sa graphie écrite, guillemets compris (`rg -n ERROR "$LOG"`) ; faites-la donc correspondre avec `*`. Ask et Auto respectent tous deux un tel `allow` couvrant (et une autorisation mémorisée exacte pour le script entier) sans le classifieur ; les autres scripts avec des arguments variables vont au classifieur en Auto.

### Commandes dangereuses

Une liste intégrée (`rm`, `chmod`, `chown`, `chgrp`, `chattr`, `pkill`, `kill`, `killall`, `git push`) demande même lorsqu'un segment est couvert par un préfixe de commande mémorisé ou par la liste des commandes en lecture seule. Une règle `allow` explicite dans la configuration les approuve bien, et le mode always-approve les approuve automatiquement comme toute autre commande ; utilisez des règles `deny` pour les bloquer inconditionnellement. Examinez soigneusement des règles comme `Bash(rm *)` avant de les ajouter comme règles allow.

### Règles Read, Edit et Grep

Les motifs de chemin sont des globs mis en correspondance avec le chemin de l'outil après normalisation lexicale (`.`/`..` réduits ; chemins relatifs joints au répertoire de travail de la session). Un chemin d'outil préfixé par `~` est mis en correspondance littéralement — jamais joint au répertoire de travail — car les outils ne développent `~` vers le répertoire personnel qu'après la vérification des permissions :

- `*` et `?` ne traversent pas `/` ; `**` le fait. `Read(src/*)` correspond à `src/main.rs` mais pas à `src/nested/mod.rs` ; utilisez `Read(src/**)` pour tout l'arbre.
- Un nom de fichier nu ne correspond qu'à cette chaîne exacte. Utilisez `**/.env` pour faire correspondre `.env` à n'importe quelle profondeur.
- Il n'y a pas de préfixes d'ancrage : un `//` ou `~/` initial dans un motif est traité comme du texte glob littéral. Écrivez plutôt des motifs de chemin absolu ou des motifs `**/`.
- Comme `.`/`..` sont réduits avant la mise en correspondance, les motifs enracinés ne peuvent pas être contournés par traversée : `Read(./**)` se limite au répertoire de travail (les relatifs nus comme `src/main.rs` correspondent ; `./../../etc/passwd` non), et `Read(src/**)` reste sous `src/`. Les motifs non enracinés (`*`, ou un `**` initial comme dans `**/*.rs`) correspondent intentionnellement à n'importe quelle profondeur, n'importe où.
- Les règles `Read` régissent aussi les recherches `grep` ; les règles `Grep(...)` ne correspondent qu'à grep.
- Les vérifications natives Read/Edit/Grep suivent les liens symboliques du chemin pour deny et ask sur la cible résolue. Un allow qui ne correspond qu'à la cible résolue n'accorde pas allow pour l'argument de l'outil.
- Un lien symbolique du chemin qui ne peut pas être résolu demande lorsqu'une règle de fichier deny ou ask s'applique à cet outil.

Les règles deny `Read` et `Edit` s'appliquent en plus aux chemins de fichiers que touchent les commandes shell (par exemple `cat` ou `sed` sur un chemin refusé), y compris les scripts littéraux en ligne passés à `bash`, `sh`, `dash`, `zsh` ou `ksh` avec `-c`. La vérification au niveau du shell utilise la même normalisation tenant compte du répertoire de travail et le même suivi des liens symboliques pour deny/ask que les outils directs Read/Edit/Grep décrits ci-dessus (un opérande absolu sous le répertoire de travail correspond aussi à des règles enracinées comme `Read(src/**)`). Pour une application au niveau de l'OS qui couvre chaque processus, combinez des règles deny avec le sandbox ([18-sandbox.md](18-sandbox.md)).

### Règles MCP

Les motifs `MCPTool(...)` correspondent au nom complet de l'outil Crok sous la forme `server__tool`, avec prise en charge des globs : `MCPTool(linear__*)` correspond à tous les outils du serveur `linear`. Les noms d'outils Crok ne portent pas de préfixe `mcp__`.

La graphie de règle `mcp__` utilisée dans les fichiers `.claude/settings.json` est aussi acceptée et réécrite vers le même comparateur : `mcp__linear` (tous les outils du serveur `linear`), `mcp__linear__get_issue` (un outil), `mcp__linear__*` (tous les outils du serveur) et `mcp__*` (tous les outils MCP).

### Règles WebFetch

- `WebFetch(domain:example.com)` correspond à cet hôte et à chaque sous-domaine (`api.example.com`), sans tenir compte de la casse, en ignorant un `www.` initial. Les jokers ne sont pas pris en charge dans les motifs `domain:`.
- Un motif sans le préfixe `domain:` s'applique en glob à l'URL entière : `WebFetch(https://api.example.com/*)`.
- Le `navigate` de l'outil de navigateur est autorisé comme un web fetch de l'adresse qu'il ouvre ; les mêmes règles et domaines mémorisés s'y appliquent donc.

### Noms d'outils

Noms d'outils reconnus : `Bash`, `Read`, `Edit` (et `Write`), `Grep` (et `Glob`), `MCPTool`, `WebFetch`, `WebSearch`. Une règle `*` nue correspond à tous les outils. Les globs ne sont pas pris en charge à la position du nom d'outil.

Les règles qui nomment un outil non reconnu (par exemple `Agent(model:opus)`) sont ignorées avec un avertissement au lieu de faire échouer le chargement.

### Ordre d'évaluation

Les règles de toutes les sources sont fusionnées en un seul ensemble et évaluées par sévérité, pas par ordre : tout `deny` correspondant rejette, sinon tout `ask` correspondant demande, sinon tout `allow` correspondant approuve. Lorsqu'aucune règle ne correspond, la requête retombe sur les approbations automatiques intégrées puis sur la politique de demande, comme décrit dans [Comment un appel d'outil est autorisé](#how-a-tool-call-is-authorized).

---

## Approbations interactives et où elles persistent

Lorsqu'un appel d'outil exige une approbation, la demande de permission propose ces choix :

- **Allow once** (autoriser une fois) : approuver cette seule invocation.
- **Reject once** (rejeter une fois) : la rejeter, éventuellement avec un message au modèle.
- **Enable always-approve mode** (activer le mode always-approve) : approuve tous les futurs appels d'outils, pas seulement celui qui est soumis à la demande.
- **Allow all edits this session** (autoriser toutes les modifications pour cette session) : affiché pour les modifications de fichiers. Cette autorisation n'est conservée qu'en mémoire et ne survit pas à un redémarrage.
- **Allow browser actions / computer use for this session** (autoriser les actions du navigateur / l'usage de l'ordinateur pour cette session) : affiché pour les [outils de navigateur et d'ordinateur](28-browser-and-computer-use.md). Il couvre le clic, la saisie et les autres actions qui modifient une page ou l'écran ; les scripts (`javascript_exec`) et les envois de fichiers restent soumis à une demande au cas par cas. Conservé en mémoire uniquement, comme l'autorisation des modifications.
- **Allow phone actions for this session** (autoriser les actions sur le téléphone pour cette session) : affiché pour l'[outil téléphone](29-phone-use.md). Il couvre les appuis, la saisie, les glissements et les autres actions qui modifient quelque chose sur le téléphone ; regarder l'écran ne fait jamais l'objet d'une demande. Conservé en mémoire uniquement, comme l'autorisation des modifications.

### « Always allow » par commande

Un ensemble d'options plus étroit mémorise uniquement la commande, l'outil MCP ou le domaine de web fetch précis soumis à la demande, par exemple « Always allow `cargo test` ». Ces lignes sont activées par défaut. Désactivez-les avec :

```toml
# ~/.crok/config.toml
[ui]
remember_tool_approvals = false
```

Les organisations peuvent les désactiver via la même clé dans `requirements.toml` ou la configuration gérée. Avec cette barrière activée (le cas par défaut), les demandes gagnent :

- **`Always allow: <command>`**, qui conserve un allow pour le préfixe de la commande.
- Une ligne « never allow » correspondante, qui conserve un deny de la même façon.
- Des lignes « always allow » et « never allow » équivalentes pour les outils MCP et les domaines de web fetch. La ligne « never allow » mémorise toujours l'outil exact (jamais un serveur entier) ou le domaine exact soumis à la demande ; un deny mémorisé l'emporte sur toute autorisation, et un domaine refusé couvre aussi ses sous-domaines.

Le préfixe mémorisé est limité à une forme courte de la commande : les commandes en lecture seule ne conservent que leur préfixe listé (par exemple `git status`, pas la liste complète des arguments), et les autres commandes conservent un court préfixe initial. La demande montre exactement ce qui sera mémorisé avant que vous ne confirmiez.

Les commandes de la [liste dangereuse](#dangerous-commands) (par exemple `git push` et `rm`) ne respectent jamais un *préfixe* mémorisé : seule une autorisation exacte pour la commande entière compte ; leur ligne « Always allow » prend donc par défaut la commande complète. L'approuver ne fait cesser les demandes que pour cette invocation exacte ; tout argument différent redemande. Lorsqu'aucune autorisation mémorisable ne pourrait empêcher un script de redemander — une commande dangereuse derrière un préfixe `env`, ou une chaîne dont les autres étapes exigeraient encore une approbation — la ligne « Always allow » n'est pas proposée du tout, plutôt que d'enregistrer une règle qui ne fonctionnerait pas.

### La persistance est par projet

Les autorisations interactives sont stockées dans le propre répertoire d'état de Crok sous votre répertoire personnel, limitées au dépôt git dans lequel vous avez lancé Crok (sa racine de dépôt), de sorte qu'une autorisation accordée à la racine du dépôt s'applique aussi aux sessions démarrées depuis un sous-répertoire du même dépôt. En dehors d'un dépôt git, les autorisations sont limitées au répertoire de lancement, et chaque worktree git garde ses propres autorisations. Une autorisation accordée dans un projet ne s'applique jamais dans un autre, les autorisations ne sont pas écrites dans le dépôt, et elles ne sont pas faites pour être modifiées à la main.

Pour inspecter ou réinitialiser les autorisations d'un projet, ouvrez le sous-répertoire `sessions` de votre répertoire Crok (le répertoire `.grok` sous votre répertoire personnel, ou `$CROK_HOME`) : chaque répertoire de projet qui s'y trouve (racine de portée encodée en URL) contient un `permission.toml` (plus des variantes `permission_<client>.toml` par client) listant les préfixes de commandes, globs, outils/serveurs MCP, domaines de web fetch et entrées « never allow » mémorisés. Supprimer le fichier réinitialise les autorisations de ce projet ; le prochain appel d'outil correspondant redemande. Traitez-le comme un état en lecture seule — pour *ajouter* des règles, utilisez plutôt la configuration déclarative `[permission]`.

Les autorisations interactives sont un état personnel, propre à la machine. Pour une liste d'autorisation que vous pouvez relire en revue de code et partager avec vos coéquipiers, utilisez plutôt des règles déclaratives dans le `.grok/config.toml` du projet.

---

## Restreindre Bash à des commandes précises avec un hook

Un hook `PreToolUse` peut imposer une liste d'autorisation sur l'outil `Bash` qui s'applique dans tous les modes de permission. Les hooks sont évalués avant le système de permissions ; un deny de hook arrête l'appel, et un allow de hook retombe sur les vérifications de permissions normales (si bien que vos règles `deny` s'appliquent toujours).

> **Remarque :** les hooks échouent en mode ouvert. Si un script de hook plante, expire ou est absent, l'appel d'outil se poursuit comme si le hook avait autorisé, et l'échec est signalé dans l'interface. Un hook utilisé comme frontière de sécurité doit gérer ses propres erreurs, et doit tenir compte des commandes chaînées, comme le fait l'exemple ci-dessous. Voir [10-hooks.md](10-hooks.md).

### Exemple : autoriser uniquement `git` et `gh`

**`~/.crok/hooks/git-gh-only.json`**

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "git-gh-only.sh",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

**`~/.crok/hooks/git-gh-only.sh`**

```bash
#!/bin/sh
# Allow only git and gh commands, including within chained commands.

set -eu

deny() {
  echo '{"decision": "deny", "reason": "'"$1"'"}'
  exit 2
}

INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.toolInput.command // empty')

[ -n "$CMD" ] || deny "Empty command is not allowed"

# Normalize '&&' and '||' to ';' so chains can be checked segment by
# segment, then reject constructs this script cannot inspect.
CMD=$(echo "$CMD" | sed 's/&&/;/g; s/||/;/g')
case "$CMD" in
  *'$('*|*'`'*|*'&'*|*'>'*|*'<'*) deny "Substitution, background, and redirection are not permitted" ;;
esac

# Split on the separators and require every segment to start with git or gh.
echo "$CMD" | tr ';|' '\n\n' | while IFS= read -r SEGMENT; do
  SEGMENT=$(echo "$SEGMENT" | sed 's/^[[:space:]]*//')
  [ -n "$SEGMENT" ] || continue
  case "$SEGMENT" in
    git\ *|git|gh\ *|gh) ;;
    *) deny "Only git and gh commands are permitted. Blocked segment: $SEGMENT" ;;
  esac
done
```

```bash
chmod +x ~/.crok/hooks/git-gh-only.sh
```

Ce hook refuse toute commande `Bash` sauf si chaque segment chaîné commence par `git` ou `gh`, et rejette d'emblée la substitution de commande, la mise en arrière-plan et la redirection, car il ne peut pas vérifier ce qu'elles exécutent. Il fonctionne dans tous les modes de permission.

Pour l'installation des hooks, le format JSON, le modèle de confiance des hooks de projet et les autres événements, voir [10-hooks.md](10-hooks.md), qui contient aussi un exemple complémentaire « bloquer les motifs dangereux ».

---

## Exemples de configurations

### git et gh uniquement en headless (CI et automatisation)

```bash
crok -p "Implement the feature using only git and GitHub CLI" \
  --allow 'Read' \
  --allow 'Grep' \
  --allow 'Bash(git *)' \
  --allow 'Bash(gh *)'
```

Installez le hook `git-gh-only` ci-dessus pour refuser toute autre commande `Bash`. Pour un refus par défaut sur tous les outils, définissez aussi `{"permissions": {"defaultMode": "dontAsk"}}` dans `.claude/settings.json`.

### Relecteur de code en lecture seule

```toml
# .grok/config.toml
[permission]
rules = [
  { action = "allow", tool = "read" },
  { action = "allow", tool = "grep" },
  { action = "deny",  tool = "edit" },
  { action = "deny",  tool = "bash" },
]
```

### Développement interactif

Utilisez le mode `default` plus des règles allow `Bash(...)` étroites pour les commandes que vous exécutez le plus (`git`, `cargo test`, `rg` et similaires).

---

## Combiner avec le sandbox

Les permissions contrôlent ce que le modèle a le droit de demander. Le sandbox au niveau de l'OS (voir [18-sandbox.md](18-sandbox.md)) contrôle ce que le processus peut faire, même une fois une commande approuvée.

Combinaison recommandée pour du code non fiable :

1. `dontAsk` plus des règles allow étroites, ou un hook restrictif
2. `--sandbox strict` ou un profil personnalisé
3. Confiance du projet plus revue des éventuels hooks `SessionStart`

---

## Gérer les permissions dans la TUI

- Les décisions de permission apparaissent dans la transcription.
- La commande `/always-approve` bascule le mode always-approve ; les autres modes se définissent via `defaultMode` (voir [Comment définir le mode](#how-to-set-the-mode)).
- Les demandes de permission incluent des options « Always allow » par commande qui ne persistent que pour le projet courant (activées par défaut ; désactivez avec `[ui] remember_tool_approvals = false`). Voir [Approbations interactives](#interactive-approvals-and-where-they-persist).
- Pour gérer les hooks et les plugins, exécutez `/hooks` ou `/plugins` (sur la plupart des terminaux, **Ctrl+L** ouvre aussi la modale Extensions ; dans VS Code, Cursor, Windsurf et Zed, `Ctrl+L` sert plutôt à interjecter en cours de tour). Voir [10-hooks.md](10-hooks.md).

---

## Bonnes pratiques

1. **Préférez des motifs étroits.** `Bash(git *)` accorde moins d'accès qu'une règle allow `Bash` nue.
2. **Combinez les couches.** `dontAsk`, des règles allow étroites, un hook restrictif et le sandbox restreignent chacun de façon indépendante.
3. **Examinez la configuration de projet issue de sources inconnues.** La confiance des dossiers conditionne les règles de permission de projet dans `.grok/config.toml` et `.claude/settings.json`, ainsi que le chargement au démarrage des instructions et des skills de projet. Un démarrage headless avec ces sources exige `--trust` ou une autorisation préalable. Examinez-les, ainsi que tout hook de projet, avant de faire confiance à un checkout inconnu (voir [10-hooks.md](10-hooks.md)).
4. **Testez votre politique.** Avec `defaultMode: "dontAsk"` défini (ou votre hook `PreToolUse` installé), exécutez des commandes représentatives et confirmez ce qui est bloqué.
5. **Considérez la liste des commandes en lecture seule comme une commodité, pas comme une frontière de sécurité.**

---

## Voir aussi

- [Hooks](10-hooks.md) — PreToolUse et autres scripts de cycle de vie
- [Mode headless](14-headless-mode.md) — CLI en une passe et options d'automatisation
- [Mode agent](15-agent-mode.md) — ACP, stdio et serveurs d'agents
- [Sandbox](18-sandbox.md) — Profils d'isolation au niveau de l'OS
- [Configuration](05-configuration.md) — Structure du `config.toml` natif
- [Navigateur et usage de l'ordinateur](28-browser-and-computer-use.md) — Ce que demandent les outils de navigateur et d'ordinateur avant d'agir
- [Usage du téléphone](29-phone-use.md) — Ce que demande l'outil téléphone avant d'agir
