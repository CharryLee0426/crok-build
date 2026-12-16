# Sous-agents et personas

Les sous-agents sont des sessions enfants indépendantes qui traitent des tâches en parallèle. Chaque sous-agent a sa propre fenêtre de contexte ; l'agent principal peut donc déléguer du travail (recherche, implémentation, tests et revue de code) sans consommer son propre contexte. Un sous-agent renvoie un résumé au parent lorsqu'il a terminé.

Les sous-agents sont activés par défaut.

---

## Agents et personas

Les agents et les personas personnalisent tous deux le comportement, mais à des niveaux différents :

| | **Agents** | **Personas** |
|---|---|---|
| **Ce qu'ils configurent** | Toute la session : modèle, outils, mode de prompt, prompt système | Une couche comportementale ajoutée au prompt d'un sous-agent |
| **Portée** | Session principale ou sous-agent | Sous-agents uniquement |
| **Comment les définir** | Au démarrage, ou avec des définitions d'agents (fichiers `.md` dans `.grok/agents/` ou `~/.crok/agents/`) | Dans `config.toml` (`[subagents.personas]`) ou dans des fichiers `.toml` sous `.grok/personas/` ; appliquées pendant la résolution du sous-agent |
| **Ce qu'ils contrôlent** | Modèle, disponibilité des outils, corps du prompt, skills | Ton, format de sortie, centre d'attention de la tâche et contrats d'entrée/sortie |
| **Qui les modifie** | Vous -- créez, supprimez ou basculez-les dans la modale des agents ou en modifiant des fichiers | Vous -- définissez des personas personnalisées dans la configuration ou des fichiers ; les personas intégrées sont en lecture seule |
| **Exemples** | `crok-build`, `explore`, `plan` | `researcher`, `concise` |

Un agent définit la session elle-même. Une persona façonne le comportement d'un sous-agent au sein d'une session. Un sous-agent s'exécute toujours comme un type d'agent (par exemple `general-purpose`), et la résolution peut y superposer une persona.

Gérez les deux dans la modale des agents. Ouvrez-la avec `/config-agents` (alias `/agents`), ou ouvrez directement l'onglet Personas avec `/personas`. La modale comporte deux onglets : **Agents** et **Personas**.

---

## Désactiver les sous-agents

Désactivez les sous-agents avec une option de CLI, une variable d'environnement ou le fichier de configuration (priorité la plus haute en premier). Les mêmes règles s'appliquent à la TUI interactive `crok`, à `crok agent stdio` et aux exécutions headless.

```bash
crok --no-subagents                  # This session only
export CROK_SUBAGENTS=0              # Environment variable
```

```toml
# ~/.crok/config.toml
[subagents]
enabled = false
```

Seul un `enabled = false` explicite désactive les sous-agents. Une table `[subagents]` qui définit `max_depth`, `[subagents.models]` ou `[subagents.toggle]` sans clé `enabled` les laisse activés.

---

## Comment fonctionnent les sous-agents

Lorsque l'agent principal identifie du travail à déléguer, il appelle l'outil `spawn_subagent` pour démarrer une session enfant. L'enfant s'exécute avec :

- Sa propre fenêtre de contexte, indépendante de celle du parent
- Un ensemble d'outils déterminé par son type d'agent et un mode de capacité facultatif
- Des instructions de persona facultatives appliquées pendant la résolution

Le parent reçoit la sortie de l'enfant -- généralement un résumé -- lorsque l'enfant a terminé.

---

## Types d'agents intégrés

Les types intégrés existent toujours comme types d'hôte. Le modèle ne peut pas les choisir par leur nom. Un `subagent_type` omis vaut `general-purpose`.

| Type              | Description                                          |
| ----------------- | ---------------------------------------------------- |
| `general-purpose` | Type par défaut. Agent à capacités complètes pour toute tâche.    |
| `explore`         | Agent de recherche. Cherche, lit, utilise grep et exécute des commandes shell, mais ne modifie pas de fichiers. Utilisez-le pour l'investigation de la base de code. |
| `plan`            | Agent de planification. Explore la base de code et produit un plan d'implémentation structuré ; ne modifie pas de fichiers. |

Les agents définis par un projet ou un utilisateur peuvent ajouter de nouveaux types ou masquer ces types intégrés par leur nom.

`spawn_subagent` a une énumération facultative `subagent_type` lorsque des agents de plugin, de projet ou d'utilisateur existent. Ses valeurs sont ces agents, par exemple `my-plugin:reviewer`. Les noms intégrés et les agents fournis par xAI ne sont pas listés. Si la liste `tools` d'un parent restreint le lancement avec `Agent(...)`, l'énumération n'affiche que les types autorisés. Un type inconnu fait échouer l'appel en indiquant la liste des types valides.

---

## Personas

Une persona est une couche comportementale nommée. Ses instructions sont injectées dans la conversation du sous-agent sous forme de `<system-reminder>`, ce qui façonne le ton, le format de sortie et le centre d'attention de la tâche sans changer le type d'agent, le modèle ou les outils du sous-agent.

Définissez des personas dans `config.toml` ou dans des fichiers `.toml` :

```toml
[subagents.personas.researcher]
instructions = "You are a thorough researcher. Always cite specific file paths."
description = "Deep investigator."
```

Crok Build découvre les personas basées sur des fichiers à ces emplacements, par ordre de priorité :

- `.grok/personas/*.toml` (projet)
- `~/.crok/personas/*.toml` (utilisateur)
- Le répertoire des personas intégrées (priorité la plus basse)

Chaque fichier définit une persona, et le nom du fichier (sans l'extension) devient le nom de la persona. Les personas en ligne de `config.toml` ont priorité sur les fichiers. Seuls les fichiers `.toml` sont découverts.

Gérez les personas dans l'onglet Personas de la modale des agents (`/personas`). Les personas intégrées sont en lecture seule ; celles que vous définissez sont modifiables.

> **Remarque :** Crok Build applique les personas via la résolution des sous-agents et les rôles, pas via un paramètre de `spawn_subagent`. L'agent principal ne transmet pas de nom de persona lorsqu'il lance un enfant.

### Champs d'une persona

| Champ               | Description                                                          |
| ------------------- | ------------------------------------------------------------------- |
| `instructions`      | Texte d'instructions en ligne appliqué comme couche de persona.               |
| `instructions_file` | Chemin d'un fichier d'instructions, chargé au lancement et fusionné après `instructions`. |
| `description`       | Bref résumé affiché dans le catalogue des personas. Retombe sur le premier paragraphe de `instructions`. |
| `inputs` / `outputs`| Contrat d'entrée et de sortie déclaré (voir ci-dessous).                     |
| `model`             | Modèle de remplacement appliqué lorsque la persona est utilisée.                    |
| `reasoning_effort`  | Effort de raisonnement appliqué lorsque la persona est utilisée.                  |
| `default_isolation` | Mode d'isolation par défaut (`none` ou `worktree`).                      |

### Contrats d'entrée/sortie

Une persona peut déclarer les entrées qu'elle attend et les sorties qu'elle produit. L'agent parent les lit pour savoir quel contexte fournir et quels artefacts attendre. Cela vous permet d'enchaîner des personas, de sorte que le fichier de sortie d'une persona devienne l'entrée de la suivante :

```toml
[[subagents.personas.reviewer.inputs]]
name = "review_file"
io_type = "file"
required = true
description = "Path to the code under review"

[[subagents.personas.reviewer.outputs]]
name = "summary_file"
io_type = "file"
required = false
description = "Path to write review notes"
```

Chaque champ a un `name`, un `io_type` (par défaut `file`), un indicateur `required` et une `description`.

### Résolution d'une persona

Lorsqu'une persona s'applique, Crok Build résout le modèle effectif et l'effort de raisonnement dans cet ordre, priorité la plus haute en premier :

1. Remplacement explicite au lancement
2. Valeur par défaut du rôle
3. Valeur par défaut de la persona
4. Session parente

L'isolation suit le même ordre pour les trois premières étapes mais vaut par défaut `none` (pas de worktree) plutôt que d'hériter de la session parente.

Si une persona est demandée mais ne peut pas être résolue -- introuvable, sans instructions, ou son `instructions_file` est illisible -- le lancement échoue.

---

## Lancer des sous-agents

L'agent principal appelle l'outil `spawn_subagent`. Ses paramètres :

| Paramètre           | Description                                                       |
| ------------------- | ---------------------------------------------------------------- |
| `prompt`            | Le prompt complet de la tâche pour le sous-agent.                           |
| `description`       | Une courte étiquette pour la tâche (3 à 5 mots).                          |
| `run_in_background` | Exécuter en arrière-plan et renvoyer un identifiant de sous-agent. Vaut `true` par défaut. |
| `isolation`         | `none` (espace de travail partagé, par défaut) ou `worktree` (worktree git isolé). |
| `resume_from`       | Poursuivre la conversation d'un sous-agent terminé. Passez son identifiant de sous-agent. |
| `cwd`               | Répertoire de travail du sous-agent. Mutuellement exclusif avec `isolation: worktree` ; ignoré lorsque `resume_from` est défini (l'enfant repris hérite du répertoire de sa source). |

Lorsque vous exécutez un sous-agent en arrière-plan, récupérez son résultat plus tard avec `get_command_or_subagent_output`.

### Envoyer des messages aux sous-agents

L'outil `send_subagent_message` est désactivé par défaut. Activez-le avec `CROK_ACTIVE_AGENT_MESSAGES` ou `[features] active_agent_messages`.

La session racine peut envoyer un suivi à un sous-agent dont elle est propriétaire. Lorsque l'indicateur est activé, un enfant autorisé reçoit aussi l'outil :

- `subagent_id: "parent"` cible le sous-agent parent actif de cet enfant.
- Un identifiant d'agent durable cible un autre sous-agent local. Un sous-agent terminé éligible reprend avec la même identité.

Un enfant dont le parent est la session racine ne peut pas envoyer de message à la racine. Les ensembles d'outils de harnais sélectionnés ne reçoivent jamais l'outil. Un mode de capacité qui exclut ce type le retire aussi.

Les expéditeurs enfants sont bornés : 4 messages en transit par paire expéditeur-cible, et 32 messages sortants par tentative d'expéditeur. Un envoi au-delà de la limite renvoie `QuotaExceeded`.

Un sous-agent inactif se réveille toujours avec le message comme tour suivant. Pour un sous-agent actif, le paramètre facultatif `delivery` contrôle la façon dont le message arrive :

- `steer` (par défaut) rejoint le tour en cours à son prochain point sûr.
- `queue` attend comme un tour ultérieur protégé au lieu d'entrer dans le tour actif.
- `interject` est urgent : il est livré avant les `steer` en attente au premier point sûr, et il interrompt un sous-agent bloqué en attente de travail d'arrière-plan afin qu'il lise le message immédiatement. Seul l'appel d'attente se termine plus tôt. Le travail d'arrière-plan continue de s'exécuter.

Si le sous-agent est actif mais entre deux tours, `steer` et `interject` deviennent chacun un tour en file protégé et le sous-agent démarre dessus. L'ancien indicateur `queue: true` est toujours accepté et signifie `delivery: "queue"`. `delivery` l'emporte lorsque les deux sont présents.

La transcription affiche chaque envoi comme une ligne `Message` d'une seule ligne : un verbe pour le résultat, puis l'étiquette du sous-agent (sa persona, son rôle, son tag, ou Subagent par défaut) et sa description entre guillemets courbes, telle que sa ligne de scrollback `Subagent …: “…”` la cite, tronquée à la première ligne et à 40 caractères. Le verbe porte le mode de livraison, si bien qu'un steer reste sans marque :

- `Message sent to Subagent “find callers”` (steer)
- `Message queued for Subagent “find callers”` / `Message interjected to Subagent “find callers”`
- `Message sending to …` avec une puce animée pendant que l'envoi est en cours
- `Message rejected · Subagent “find callers”` pour un envoi refusé, `Message unconfirmed · Subagent “find callers”` pour un envoi que le shell n'a pas pu confirmer
- `Message sent to parent` lorsqu'un enfant envoie un message à son parent

La ligne repliée n'affiche jamais le message ni la raison. **Right** (ou `l`/`e` en mode vim) déplie la ligne pour montrer la livraison demandée, le texte complet du message et la raison d'un envoi rejeté ou non confirmé ; **Left** (ou `h`) la replie à nouveau. **Enter**, **Ctrl+F** ou un double-clic sur la ligne ouvre la vue de ce sous-agent, exactement comme sur sa ligne `Subagent` (Right/Left continuent de la plier). Si le sous-agent n'a jamais été lancé dans cette session (un `crok export` headless, ou un identifiant d'une autre session), la ligne le nomme `subagent …xxxxxxxx` d'après les 8 derniers caractères de son identifiant, affiche le `Subagent ID:` brut une fois dépliée, et ne peut pas l'ouvrir.

---

## Modes de capacité

Le mode de capacité n'est pas un argument de lancement. Les outils d'un enfant viennent de son **type d'agent** et de toute **valeur par défaut de rôle / définition**. `general-purpose` est sans restriction (`all`). Les types intégrés `explore` et `plan` lisent, cherchent et exécutent des commandes shell mais ne peuvent pas modifier de fichiers.

| Mode         | Lecture | Écriture | Exécution | Description                                  |
| ------------ | ---- | ----- | ------- | -------------------------------------------- |
| `read-only`  | Oui  | Non   | Non     | Lire, chercher et inspecter (aussi la recherche web et LSP) ; aucune modification de fichier ni shell. |
| `read-write` | Oui  | Oui   | Non     | Lecture, plus création, modification, suppression et déplacement de fichiers. Pas de shell. |
| `execute`    | Oui  | Non   | Oui     | Lecture, plus exécution de commandes shell et de tâches d'arrière-plan. Aucune modification de fichier. |
| `all`        | Oui  | Oui   | Oui     | Accès aux outils sans restriction. Valeur par défaut de `general-purpose`. |

---

## Héritage du contexte

### resume_from

Le paramètre `resume_from` permet à un nouveau sous-agent de reprendre là où un sous-agent terminé s'est arrêté, ce qui est utile pour les workflows en plusieurs étapes :

1. Lancez un sous-agent de recherche pour étudier un problème.
2. Lancez un second sous-agent avec `resume_from` défini sur l'identifiant du premier sous-agent, afin qu'il reprenne avec tout le contexte de recherche.

Le nouveau sous-agent hérite de la transcription, de l'état des outils et du modèle de la source ; son prompt système et ses outils sont re-rendus à partir de la définition d'agent actuelle. La source doit être terminée (pas en cours d'exécution), appartenir à la session courante et utiliser le même type d'agent.

### Héritage MCP

La session principale superpose le frontmatter `mcpServers` de l'agent actif à la fusion disque/client par nom (les en-têtes de agent.md l'emportent sur `config.toml`). Changer l'agent principal remplace cette superposition par celle du nouveau siège uniquement. Les `mcpServers` en ligne d'un enfant deviennent toujours des clients dont il est propriétaire et l'emportent sur les clients partagés hérités. Les agents de plugin ne peuvent pas déclarer `mcpServers`.

Les sous-agents héritent par défaut des serveurs MCP **déjà connectés** de la session parente. Cela inclut les serveurs locaux stdio/HTTP et les agents issus de plugins (par exemple `my-plugin:reviewer`). L'enfant découvre et appelle ces outils avec `search_tool` / `use_tool` de la même façon que le parent.

Contrôlez l'héritage avec le frontmatter d'agent `mcpInheritance` :

| Valeur | Effet |
| ----- | ------ |
| `all` (par défaut si omis) | Hérite de tous les serveurs MCP connectés du parent |
| `none` | N'hérite d'aucun serveur MCP du parent |
| `named: [server, …]` | N'hérite que des noms de serveurs listés |
| `except: [server, …]` | Hérite de tous les serveurs du parent sauf les noms listés |

Exemple :

```yaml
---
name: research-only
description: Read MCP tools but not internal connectors
tools: search_tool, use_tool, Read
mcpInheritance:
  except:
    - internal-tools
---
```

Les **agents de plugin** héritent du MCP du parent de la même façon. Pour des raisons de sécurité, ils ne peuvent toujours pas :

- Déclarer leurs propres `mcpServers` dans le frontmatter d'agent (ignoré avec un avertissement)
- Déclarer des hooks dans le frontmatter d'agent
- Définir `permissionMode: bypassPermissions`

Les serveurs MCP fournis avec un plugin (`.mcp.json` du plugin) s'attachent toujours au **parent/à la session** une fois le plugin approuvé — ce n'est pas une déclaration de frontmatter réservée à l'enfant. Voir [Plugins](09-plugins.md) et [Serveurs MCP](07-mcp-servers.md).

---

## Isolation : mode worktree

Pour les tâches qui modifient des fichiers, exécutez un sous-agent dans un worktree git isolé avec `isolation: worktree`. Cela évite que les modifications de l'enfant n'entrent en conflit avec celles du parent :

- Le sous-agent travaille dans sa propre copie de l'arbre de travail.
- Ses changements restent isolés du parent jusqu'à ce que vous les fusionniez.
- Le résultat du sous-agent inclut le chemin du worktree.

Crok Build gère les worktrees via les méthodes d'extension `x.ai/git/worktree/*`, y compris une opération d'application qui fusionne les changements dans le répertoire de travail principal.

---

## Configuration

### Bascules par type et remplacements de modèle

Désactivez des types d'agents précis, ou dirigez-les vers un autre modèle :

```toml
[subagents.toggle]
explore = true                       # default -- omit to keep enabled
plan = false                         # disable the plan subagent

[subagents.models]
explore = "grok-4.6"                 # route explore to a specific model
```

Les remplacements de modèle par type s'appliquent pour n'importe quel parent. Sans remplacement, un sous-agent hérite du modèle du parent.

### Choix du modèle par l'agent

L'outil `spawn_subagent` propose à l'agent un argument `model`, et sa description liste les modèles que vous pouvez choisir, pour le cas où vous demandez explicitement un sous-agent sur un autre modèle. Avec `[features] subagent_model_inheritance = true` (ou `CROK_SUBAGENT_MODEL_INHERITANCE=1`), les deux sont masqués dès que tous les modèles de votre sélecteur sont des modèles xAI : les sous-agents héritent alors toujours du modèle du parent, et un lancement qui en nomme encore un échoue avec un message demandant à l'agent de réessayer sans lui. Les catalogues avec un modèle tiers, un modèle sans famille déclarée, ou un catalogue encore en cours de chargement conservent l'argument. Les épinglages de `[subagents.models]`, les rôles et les personas ne sont pas affectés. Lu au démarrage d'une session ; le modifier exige un redémarrage. Priorité : un épinglage `requirements.toml`/MDM, puis la variable d'environnement, puis `config.toml`, puis les réglages distants, puis la valeur par défaut (désactivé).

Vous pouvez aussi le basculer depuis `/settings` → Models → **Subagent model inheritance** :

- Activé : Crok ne peut pas définir de modèles pour les sous-agents
- Désactivé : Crok peut choisir un autre modèle pour un sous-agent. Prend effet après un redémarrage.
- NOTE : ce réglage ne s'applique que lorsque tous les modèles ont la « model_family » xAI. Vous n'avez probablement pas besoin de configurer ce réglage.

La ligne affiche la valeur qui s'applique après un redémarrage. Basculer écrit `[features] subagent_model_inheritance = true` ou `= false` (un `false` explicite l'emporte sur un `true` distant) ; `d` (réinitialiser) supprime la clé afin que `managed_config.toml`, les réglages distants ou la valeur par défaut s'appliquent de nouveau. Les agents déjà en cours gardent le mode avec lequel ils ont démarré. Lorsqu'une couche que votre `config.toml` ne peut pas remplacer décide de la valeur — un épinglage `requirements.toml`/MDM, la variable d'environnement, la superposition `CROK_CONFIG` ou une campagne active — la bascule comme la réinitialisation sont refusées avec un toast qui nomme cette couche.

### Rôles et personas personnalisés

Définissez des rôles personnalisés avec leurs propres valeurs par défaut de capacité et de modèle :

```toml
[subagents.roles.researcher]
description = "Deep research agent"
default_capability_mode = "read-only"
model = "grok-4.6"
prompt_file = ".grok/prompts/researcher.md"
```

Définissez des personas personnalisées avec des instructions comportementales :

```toml
[subagents.personas.concise]
instructions = "Be concise. No filler words."
# instructions_file = ".grok/personas/concise.md"  # or load from a file
```

Crok Build découvre aussi les rôles depuis `.grok/roles/*.toml` et les personas depuis `.grok/personas/*.toml`. Les définitions en ligne de `config.toml` ont priorité sur les fichiers.

---

## Le volet des tâches (TUI)

Crok Build affiche le travail en cours et terminé dans des volets latéraux de l'écran de l'agent :

- Appuyez sur `Ctrl+G` pour basculer le volet des tâches, qui liste les sous-agents et commandes d'arrière-plan actifs et terminés avec leur statut.
- Appuyez sur `Ctrl+T` pour basculer le volet distinct des todos.

Pour voir les types d'agents et les personas disponibles, ouvrez la palette de commandes avec `Ctrl+P` et choisissez **Manage Agents** (`/config-agents`).

Les sous-agents apparaissent en haut du volet des tâches dans leur propre groupe repliable « Subagents ».

---

## Afficher les sous-agents dans la TUI

Les sous-agents apparaissent à plusieurs endroits de la TUI interactive :

### Scrollback (historique de la conversation parente)

Lorsqu'un sous-agent est lancé, un bloc de cycle de vie compact est ajouté au scrollback du *parent* :

- `Subagent running: "do the thing" (Implementer · grok-4.6) · Thinking`
- Ou, pour les sous-agents en arrière-plan : `Subagent started: "..."`

Pendant l'exécution, le bloc affiche un suffixe d'activité en direct (par ex. « Running: cargo test », « Compacting », « Retrying (2/3) ») tiré du suivi de tour de l'enfant. La puce s'anime (ou change de couleur) selon l'état.

Appuyez sur **Enter** (ou Ctrl-F) sur le bloc pour ouvrir la transcription complète du sous-agent.

Pour les sous-agents bloquants, l'entrée unique change la couleur de sa puce lorsque l'enfant termine. Pour ceux en arrière-plan, un bloc de suivi `Subagent completed/failed/cancelled in Xs: "..."` est ajouté.

### Volet des tâches (Ctrl+G)

Comme indiqué plus haut — groupé sous « Subagents », avec des indicateurs d'activité, les temps écoulés et un accès rapide pour tuer ou inspecter. Appuyez sur `h` pour basculer entre masquer les terminés / tout afficher.

### Dock (lorsqu'il est activé)

Le dock au-dessus du prompt liste les sous-agents. Avec le focus sur le dock, `h` bascule entre masquer les terminés / tout afficher (le même filtre que le volet des tâches). Left / Right replient et déplient un en-tête de section.

### Vue plein écran encadrée (la transcription de l'enfant)

Lorsque vous ouvrez un sous-agent (depuis un bloc du scrollback ou le volet des tâches), un cadre bordé remplace la vue du parent et affiche la transcription complète de l'enfant :

- Barre de titre dans le cadre : icône d'état (spinner / ✓ / ✗), étiquette + description en gras + modèle, badge facultatif « resumed »/« forked », activité en direct · temps écoulé, et bouton de fermeture [✗].
- Le scrollback, la réflexion et les appels d'outils propres à l'enfant s'affichent dans le cadre.
- Le volet des tâches du parent, le volet des todos et le dock sont masqués pendant la durée de la vue.

Cette vue est d'observation. Le composer est masqué (zéro ligne). Vous ne pouvez pas lui donner le focus, saisir un prompt, mettre un brouillon de côté ni envoyer de suivi d'ici. La session parente reste propriétaire des prompts. Pour piloter un enfant en cours d'exécution, fermez la vue et utilisez `send_subagent_message` depuis le parent (voir [Envoyer des messages aux sous-agents](#sending-messages-to-subagents)).

**Ce qui fonctionne toujours**

- Faire défiler, plier, copier, ouvrir des liens et ouvrir la visionneuse de bloc sur la transcription de l'enfant.
- `Ctrl+C` annule le tour **de cet enfant**. Il n'annule pas le parent.
- `Ctrl+.` / `Ctrl+X` ouvre l'aide-mémoire des raccourcis pour les touches de l'enfant.
- La vue de l'enfant ne dessine pas de bouton `[Dashboard]`. Dans la superposition du dashboard, le bouton est le moyen de revenir en arrière.
- `Enter` au repos dans la **visionneuse de bloc** cite la ligne sélectionnée dans le composer du parent et ferme la vue.

**Ce qui ne fait rien (échec en mode fermé)**

Les raccourcis réservés à la racine ne démarrent jamais sur cette surface. Ils n'ouvrent pas de modale sur l'enfant, et ils ne fuient pas vers le parent :

- Palette de commandes (`Ctrl+P`), sélecteur de modèle (`Ctrl+M`), sélecteur de session (`Ctrl+R`)
- Réglages, extensions, approbation permanente (`Ctrl+O`), envoi en arrière-plan (`Ctrl+B`)
- Éditeur externe du prompt, cycle de mode avec Shift+Tab

Une action refusée est un simple redessin silencieux. Il n'y a pas de toast.

Si une superposition de file de prompts apparaît, c'est un **miroir en lecture seule**. Vous ne pouvez pas modifier, envoyer maintenant ni supprimer des lignes. Les RPC de file ciblent toujours la session parente.

**Comment quitter**

- `q` ou `Esc` depuis un scrollback nu, ou cliquez sur [✗].
- Si la recherche dans le scrollback est ouverte, `q` / `Esc` ferme d'abord la recherche. Un appui suivant ferme la vue.
- `Ctrl+Q` quitte toujours Crok. Il n'est jamais avalé ici.

Le scrollback du parent continue d'afficher le statut du sous-agent après la fermeture.

---

## Limites de profondeur

Seule la session de niveau supérieur lance des sous-agents. Un sous-agent ne peut pas lancer ses propres sous-agents : la profondeur maximale d'imbrication est de un. Si un sous-agent appelle `spawn_subagent`, l'appel échoue avec une erreur de limite de profondeur. Cela garde l'arbre d'agents plat et empêche les lancements incontrôlés.

---

## Quand utiliser des sous-agents

**Bons cas d'usage :**

- Explorer une base de code pendant que le parent poursuit un autre travail
- Exécuter des tests en parallèle pendant que le parent implémente des changements
- Relire les changements générés avant de les commiter
- Déléguer des tâches indépendantes qui ne dépendent pas les unes des autres

**Quand ne pas les utiliser :**

- Les tâches simples que le parent peut traiter directement
- Les tâches qui exigent des allers-retours serrés avec l'utilisateur, puisqu'un sous-agent s'exécute de façon autonome et ne se prête pas aux échanges interactifs
- Les tâches où le coût de mise en place du contexte dépasse le bénéfice du parallélisme
