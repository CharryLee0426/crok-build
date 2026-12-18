# Gestion des sessions

Crok enregistre automatiquement chaque conversation sur le disque. Que vous travailliez dans la TUI, en mode headless ou via stdio d'agent, Crok enregistre l'échange comme une session. Vous pouvez la reprendre, la rembobiner ou la compacter. Ce document décrit comment gérer les sessions.

---

## Ce que sont les sessions

Une session est une conversation persistante avec tout son historique. Elle comprend :

- Toutes les invites de l'utilisateur et les réponses de l'agent
- Les appels d'outils et leurs résultats
- L'état de la liste de TODO/tâches
- Des points de rembobinage pour annuler les tours suivants
- L'utilisation des jetons et le nombre de tours
- Les sessions de sous-agents (lorsqu'elles sont activées)

Les sessions sont identifiées par un ID de session unique (un UUIDv7 quand Crok le génère ; un client peut fournir son propre ID avec `-s`) et stockées sur le disque sous `~/.crok/sessions/`. Définissez `CROK_HOME` pour remplacer le répertoire de base ; quand il n'est pas défini, Crok utilise `~/.crok`.

---

## Organisation du stockage

Pour une vue consultable des événements enregistrés, des entrées et résultats d'outils, de l'utilisation et du contexte,
exécutez `/trace` dans une session ou `crok trace view <session-id>` depuis un shell. Ajoutez
`--html --open` pour un rapport hors ligne dans le navigateur. Voir
[Agent Trace Explorer](27-agent-traces.md).

Crok stocke chaque session dans son propre répertoire, regroupé par répertoire de travail. Il encode le répertoire de travail en URL pour nommer le groupe. Quand le nom encodé dépasse 255 octets, il utilise à la place un slug plus un hash et enregistre le chemin d'origine dans un fichier `.cwd` à l'intérieur du groupe.

```
~/.crok/sessions/<encoded-cwd>/<session-id>/
  summary.json            # metadata: summary/title, timestamps, model ID, message counts
  updates.jsonl           # ACP session update stream (conversation + tool calls)
  chat_history.jsonl      # raw chat messages sent to the model
  system_prompt.txt       # the rendered system prompt, as sent to the model
  prompt_context.json     # the inputs the system prompt was rendered from
  tool_definitions.json   # function tools sent on the latest model call (no MCP server__tool entries)
  plan.json               # TODO/task list state
  rewind_points.jsonl     # rewind points for /rewind undo
  signals.json            # session signals (token usage, tool/turn counters)
  feedback.jsonl          # user feedback and ratings
  compaction_checkpoints/ # saved state from compaction (manual or auto)
  subagents/              # per-subagent metadata (meta.json); the child sessions live in the normal sessions tree
```

`summary.json` est l'entrée d'index. Il enregistre le résumé et le titre généré de la session, l'ID du modèle, les horodatages de création et de mise à jour, le nombre de messages, et une référence à la session parente pour les sessions dérivées ou restaurées. Il enregistre aussi le dernier résumé de tour et le dernier récapitulatif de session afin que les surfaces de liste puissent les afficher. `updates.jsonl` est le journal de conversation faisant autorité, qui pilote `/resume` et la restauration de session. `tool_definitions.json` omet les entrées MCP `server__tool` parce que le modèle y accède via `search_tool` et `use_tool`, qui sont listés. Les totaux de jetons et de coût par tour sont disponibles via `crok usage`.

### Titres de session

Le titre de session affiché dans le tableau de bord et dans `/resume` est généré automatiquement à partir de la conversation. La bordure de l'invite n'affiche un titre qu'après un `/rename` manuel, à côté de la légende `En stash` quand un brouillon est mis de côté. La génération du titre démarre juste après votre première invite pour qu'une session ait toujours un titre ; le titre est ensuite régénéré à partir de toute la conversation à quelques tours précoces, puis figé. Cela permet au titre de dépasser une première invite vague pour refléter le vrai sujet de la session, tout en restant stable ensuite afin que vous ne perdiez pas le fil de vos sessions. Un `/rename` manuel l'emporte toujours : une fois que vous avez renommé une session, la génération automatique ne le remplace jamais. Utilisez `/rename --auto` pour rendre le titre à la génération automatique.

---

## Démarrer et terminer des sessions

### Nouvelle session

La TUI crée une nouvelle session à chaque lancement. Pour repartir explicitement de zéro en cours de session :

```
/new
```

Cela efface le contexte actuel et commence une nouvelle conversation. Alias : `/clear`.

### Quitter

Termine la session et quitte Crok :

```
/quit
```

Alias : `/exit`. Pour quitter la session en cours tout en restant dans Crok, utilisez `/home` afin de revenir à l'écran d'accueil.

### Supprimer la session en cours

```
/delete
```

Demande confirmation, puis supprime définitivement l'historique de la session. Revient à l'écran d'accueil, ou au tableau de bord si vous avez ouvert la session depuis le tableau de bord. Depuis `/resume` ou la liste des sessions de l'écran d'accueil, appuyez sur `d` puis `y`. Sur l'[Agent Dashboard](23-dashboard.md), `Ctrl+X` deux fois (ou survol de `[✗]`) supprime définitivement.

---

## Reprendre des sessions

### Depuis la TUI

Utilisez la commande `/resume` pour parcourir et reprendre des sessions précédentes :

```
/resume
```

Cela ouvre un sélecteur de sessions qui liste les sessions récentes de l'espace de travail actuel. Sélectionnez une session pour la reprendre. La commande ne prend aucun argument.

Taper dans le sélecteur filtre la liste par titre et cherche aussi dans le contenu de vos conversations au fil de la frappe ; les correspondances dans le contenu apparaissent sous un titre « Résultats de recherche étendue ». Appuyez sur `Ctrl+/` pour lancer la recherche immédiatement, sans la brève pause.

Pour les sessions de premier niveau en direct dans ce pager (parent et forks) — changer, renommer, jeter un œil, envoyer des tâches ou fermer — utilisez l'[Agent Dashboard](23-dashboard.md) : `/dashboard` (alias `/sessions`, `/agents-dashboard`) ou `Ctrl+\`.

### Depuis la ligne de commande

Reprenez une session précise par ID ou par titre :

```bash
crok --resume <session-id-or-title>
```

Une valeur qui n'est pas un ID de session est comparée aux titres des sessions du répertoire courant, sans tenir compte de la casse (une simple comparaison en minuscules) — pratique après `/rename`. Si plusieurs sessions ont le même titre, une unique session renommée manuellement l'emporte sur les doublons générés automatiquement ; sinon la commande échoue et liste les ID correspondants. Les valeurs au format UUID sont toujours traitées comme des ID de session, jamais comme des titres. Les scripts devraient préférer les ID.

Exécutez `crok --resume` sans valeur pour reprendre la session la plus récente du répertoire courant.

### Depuis l'écran d'accueil

Quand vous lancez `crok`, l'écran d'accueil liste les sessions récentes du répertoire courant. Sélectionnez-en une pour la reprendre.

---

## Dériver et renommer des sessions

### Fork

Crée une branche de la session en cours dans un agent pair qui démarre à partir d'une copie de la conversation :

```
/fork [--worktree|--no-worktree] [directive]
```

Passez une `directive` facultative pour définir la première invite de la nouvelle session. Utilisez `--worktree` ou `--no-worktree` pour choisir si le fork s'exécute dans un nouveau worktree git ; omettez les deux pour qu'on vous le demande à chaque fois. L'option `--at <turn>` n'est pas prise en charge dans cette version.

### Renommer

Renomme le titre de la session en cours :

```
/rename <title>
/rename --auto
```

Alias : `/title`. `/rename --auto` efface un titre manuel et réactive le titrage automatique.

---

## La commande /rewind

`/rewind` (alias `/undo`) rembobine la conversation jusqu'à un tour antérieur, en abandonnant les tours suivants. Les modifications de fichiers faites après ce tour sont laissées telles quelles sur le disque.

```
/rewind
/undo
```

Quand vous exécutez `/rewind` ou `/undo` (ou appuyez sur **Esc Esc** en moins de 800 ms au repos avec une invite vide et des messages de conversation), Crok :

1. Affiche une liste de points de rembobinage (un par invite de l'utilisateur)
2. Vous laisse choisir le point auquel rembobiner
3. Tronque l'historique de la conversation à ce point

Quand **Confirmer avant de rembobiner** est activé (par défaut dans `/settings`), chaque choix demande confirmation (Oui / Oui, et ne plus demander / Non). **Oui, et ne plus demander** désactive ce paramètre. Quand le paramètre est désactivé, les choix s'exécutent immédiatement.

**Important :** `/rewind` ne restaure pas les fichiers sur le disque. Seul l'historique de la conversation est tronqué.

---

## La commande /compact

`/compact` compresse l'historique de la conversation pour économiser de la place dans la fenêtre de contexte. Utilisez-la dans les longues sessions où les premiers messages ne sont plus pertinents.

```
/compact
```

### Compactage automatique

Crok compacte automatiquement la conversation quand la fenêtre de contexte approche de sa limite. Vous verrez une notification quand le compactage automatique se déclenche. Le paramètre `context_window` de la configuration de votre modèle contrôle le moment où ce seuil est atteint.

---

## La commande /session-info

Affiche les détails de la session en cours :

```
/session-info
```

Cela montre :

- Le titre de la session (quand il est défini)
- La version du shell
- La méthode d'authentification
- L'ID de session
- Le répertoire de travail
- Le modèle (avec un hash de modèle pour les modèles de code)
- Le backend d'API et le profil de sandbox (quand ils sont définis)
- L'utilisation de la fenêtre de contexte (jetons utilisés et total, avec le pourcentage utilisé)
- La vitesse de sortie : la moyenne de la session, en jetons de sortie par seconde de temps de génération sur toutes les réponses chronométrées depuis le début de la session, reprises comprises (une fois qu'une réponse a été chronométrée)

Dans l'onglet Infos de session, cliquez sur une valeur pour la copier, ou faites glisser pour sélectionner une plage (même surbrillance que la visionneuse d'outils). `c` copie l'ID de session et `y` copie tout le bloc. La copie utilise le même chemin de presse-papiers que le reste de Crok, y compris `crok wrap`.

---

## Gestion des sessions en mode headless

En mode headless, vous gérez les sessions via des options de ligne de commande :

```bash
# New session each time (default)
crok -p "Hello"

# Resume an existing session by ID or title (errors if it does not exist)
crok -p "Continue where we left off" -r <session-id-or-title>

# Continue the most recent session in the current directory
crok -p "What were we doing?" -c
```

En mode headless, reprenez une session existante avec `-r`/`--resume`, qui échoue si la session n'existe pas, ou poursuivez la session la plus récente du répertoire courant avec `-c`/`--continue`. Une valeur qui n'est pas un ID est comparée aux titres des sessions du répertoire courant, sans tenir compte de la casse (une unique correspondance renommée manuellement l'emporte parmi les doublons ; les doublons restants échouent en indiquant leurs ID ; les valeurs au format UUID suivent toujours le chemin de l'ID) — les scripts devraient passer à `-r` l'ID de session issu de la sortie JSON (voir ci-dessous).

Utilisez `-s`/`--session-id` uniquement pour **créer** une nouvelle session avec un **UUID** (échoue si la valeur n'est pas un UUID, ou si cet ID a déjà une session dans le répertoire de sessions cible). Cela ne **reprend pas** une session existante — c'était l'ancien comportement caché d'upsert ; utilisez plutôt `-r`/`-c`. Ne combinez `-s` avec `-r`/`-c` que si vous passez aussi `--fork-session` (dérive l'historique vers un nouvel ID ; un `-s` facultatif nomme l'UUID de l'enfant). Cela correspond au modèle anti-écrasement de Claude Code (contrôle préalable côté client sous le répertoire d'écriture ; l'usage séquentiel est fiable, l'usage concurrent du même ID se fait au mieux).

Pour récupérer l'ID de session, demandez une sortie JSON :

```bash
crok -p "Hello" --output-format json | jq -r '.sessionId'
```

---

## Gestion des sessions en stdio d'agent

Avec ACP, les sessions sont gérées via des méthodes du protocole :

```typescript
// Create new session
const { sessionId } = await connection.request("session/new", {
  cwd: "/path/to/project",
  mcpServers: [],
});

// Load existing session
await connection.request("session/load", {
  sessionId: "existing-session-id",
  cwd: "/path/to/project",
  mcpServers: [],
});

// Change a live option (model or reasoning_effort).
// session/new and session/load already return the typed configOptions list.
await connection.request("session/set_config_option", {
  sessionId,
  configId: "model",
  value: { value: "grok-4.6" },
});
```

L'agent conserve automatiquement toutes les mises à jour de session. Les clients peuvent se reconnecter et charger des sessions précédentes par ID. Voir [Mode agent](15-agent-mode.md#session-config-options) pour les ID d'options, la forme des valeurs et l'écoute en mode leader.

---

## La sous-commande crok sessions

Liste ou recherche des sessions depuis la ligne de commande. `crok sessions` exige une sous-commande :

```bash
# List recent sessions for the current directory
crok sessions list

# Limit the number of results (default 20)
crok sessions list --limit 50

# Search sessions by keyword (matches titles and prompts)
crok sessions search "rate limit"
```

`crok sessions list` affiche les sessions du répertoire de travail courant, regroupées par étiquette de worktree. Chaque ligne indique l'ID de session, les dates de création et de mise à jour, l'état de la source et le résumé. `crok sessions search` combine un index SQLite local avec des résultats distants.

---

## La sous-commande crok usage

Affiche l'utilisation persistante en jetons et en coût d'une session. Utilisez-la plutôt que de lire les fichiers de session :

```bash
# Session totals plus every recorded turn
crok usage <session-id>

# One turn
crok usage <session-id> 3
```

La sortie est du JSON avec `sessionId`, `updatedAt`, `session` et `turns`. Un tour précis utilise la même enveloppe avec un seul élément dans `turns`. Les totaux de session couvrent toute la conversation, y compris l'historique hérité par reprise ou fork. `costUsdTicks` vaut 10¹⁰ ticks par USD (divisez par `1e10` pour obtenir des dollars). Un numéro de tour manquant est une erreur. Le crédit interactif et la facturation restent sur `/usage` dans la TUI.

---

## Sessions en worktree

Quand vous travaillez avec des sous-agents ou des forks de session, Crok peut créer des worktrees git isolés par session. Chaque worktree obtient sa propre copie du répertoire de travail, de sorte que les modifications de fichiers dans une session n'affectent pas une autre.

Les sessions en worktree sont gérées en interne via les méthodes d'extension `x.ai/git/worktree/*`. Opérations clés :

- **Create** : crée un nouveau worktree pour une session isolée
- **Apply** : fusionne les modifications du worktree dans le répertoire de travail principal
- **Remove** : nettoie un worktree quand la session est terminée

Reprenez une session dans un worktree neuf avec `crok -w -r <session-id>`.

`crok worktree create [NAME]` crée le même worktree que `crok -w [NAME]`, sans démarrer de session. Elle affiche le répertoire dans lequel la session se serait ouverte. Ce chemin est la seule sortie sur stdout, de sorte que `cd "$(crok worktree create my-fix)"` fonctionne. Par défaut, le worktree démarre depuis HEAD avec vos modifications non validées copiées. Passez `--ref <ref>` pour partir d'une copie propre d'une branche, d'un tag ou d'un commit. Si le nouveau worktree n'a pas le répertoire depuis lequel vous avez exécuté la commande, par exemple une copie `--ref` qui lui est antérieure ou un répertoire ignoré, la commande affiche la racine du worktree.

### Gérer les redirections Grove

Un worktree Grove peut rediriger les répertoires d'artefacts ignorés comme `target` et `node_modules` vers un stockage extérieur à l'arborescence projetée. Les commandes de redirection prennent le chemin de montage comme premier argument.

```bash
crok worktree redirect list /path/to/worktree
crok worktree redirect list /path/to/worktree --json
crok worktree redirect add /path/to/worktree target bind
crok worktree redirect del /path/to/worktree target
crok worktree redirect fixup /path/to/worktree
crok worktree redirect unmount /path/to/worktree target
```

`list` affiche `repo_path`, `type`, `mechanism`, `target`, `source` et `state`. Exécutez `unmount` sans chemin relatif au dépôt pour démonter toutes les redirections du montage. Utilisez `fixup --force` pour remplacer les résidus appartenant à Grove. Utilisez `fixup --strict` pour refuser un répertoire ordinaire non vide.


```bash
crok clone https://example.com/org/repo.git --redirect-ignored
crok clone https://example.com/org/repo.git \
  --redirect-ignored --redirect-dir build --redirect-dir '**/node_modules'
crok clone https://example.com/org/repo.git --no-redirects
```

`GROVE_REDIRECTS=0` reste un interrupteur d'arrêt à l'exécution. Crok n'enregistre pas cet interrupteur comme choix de redirection du clone.

### Vérifier l'utilisation du disque

`crok du` (alias : `crok disk-usage`) indique ce que le répertoire personnel de crok (`~/.crok`) occupe sur le disque. Elle liste chaque répertoire de premier niveau, du plus grand au plus petit, puis chaque worktree avec sa taille, son type, son ancienneté, son étiquette et son chemin. Les worktrees que le registre ne suit pas apparaissent comme `untracked`. Passez `--json` pour obtenir le même rapport sous forme lisible par machine.

```text
Disk usage for ~/.crok
    412.3 GB  worktrees
      1.2 GB  sessions
    412.0 MB  (top-level files)
    413.9 GB  total
  Worktree clones share storage with their source, so the total can exceed real disk use.

Worktrees
        SIZE  TYPE                AGE        LABEL  PATH
    380.0 GB  session             12d ago    my-fix ~/.crok/worktrees/xai/worktree-abc
     32.3 GB  untracked (session) 40d ago           ~/.crok/worktrees/xai/worktree-old

To reclaim space, run `crok worktree gc --max-age 7d --dry-run`, then the same command without `--dry-run`. Without `--max-age`, gc expires nothing, and it keeps a worktree whose work it cannot find elsewhere, naming each one.
Untracked rows are not in the registry, so gc never visits them. Remove one with `crok worktree rm --dry-run <path>`, then without `--dry-run`.
```

Après le tableau du répertoire personnel de crok, `crok du` peut afficher **Redirections**, **Orphaned redirections** et **Unattributed redirect directories**. Ces octets se trouvent dans des cages d'évasion Grove, pas dans le total du répertoire personnel de crok. Une analyse vide n'affiche rien. Récupérez l'espace d'une cage active avec `crok worktree clean-artifacts`. Purgez les cages actives ainsi que les orphelines avérées avec `crok du --clean --yes`. Supprimez uniquement les orphelines avérées avec `crok du --clean-orphaned --yes`.

`AGE` est la valeur que mesure `crok worktree gc` : le temps écoulé depuis le dernier accès au worktree, ou depuis sa création quand celle-ci est plus récente. L'activité de session et d'agent la met à jour ; un shell ou un éditeur laissé ouvert dans le répertoire ne le fait pas. Un worktree non suivi n'a pas d'entrée dans le registre ; son ancienneté vient donc du fichier le plus récent qu'il contient.

Les tailles sont des nombres de blocs physiques sous Unix et des tailles logiques de fichiers ailleurs, comme ce que rapporte `crok worktree show`. Un clone de worktree partage son stockage avec sa source et chaque copie compte en entier ; le total peut donc dépasser à la fois `du -sh` et l'espace réellement utilisé. Quand le total dépasse l'espace utilisé sur le volume, le rapport le signale. `--json` porte les mêmes chiffres sous `volume_capacity_bytes` et `volume_available_bytes`.

Le rapport mesure un seul système de fichiers, celui qui contient le répertoire personnel de crok. Un répertoire situé sur un autre système de fichiers reste hors du total et est compté dans `other_filesystem_dirs`, et ses lignes de worktree affichent `-` comme taille (`null` en `--json`). Un lien symbolique de premier niveau vers un répertoire, comme un `worktrees` déplacé, est compté dans `unfollowed_dir_symlinks` ; sa cible reste hors du total, bien que les lignes situées en dessous soient quand même mesurées. Les répertoires et entrées que le rapport n'a pas pu lire sont comptés dans `unreadable_dirs` et `unstatable_entries`. Exécutez `RUST_LOG=debug crok du` pour nommer chacun d'eux.

Chaque ligne de worktree en `--json` porte aussi `created_at`, `last_accessed_at` et `last_modified_at` en secondes unix, ainsi que `repo_name` et `git_ref`. Les champs du registre valent `null` pour les lignes non suivies. `git_ref` est la branche enregistrée quand le worktree a été inscrit au registre, pas la branche actuellement extraite.

Quand le registre est indisponible, chaque ligne apparaît comme `untracked` et le rapport en donne la raison. Le champ `registry` de `--json` porte la même valeur : `read`, `absent`, `busy`, `unopenable` ou `corrupt`. Un registre `busy` est tenu par un autre processus ; réessayez donc. Un registre `unopenable` a un problème de permission ou d'E/S ; vérifiez donc le fichier. Un registre `corrupt` est le seul cas qui appelle une suppression : supprimez le fichier que nomme le rapport, puis exécutez `crok worktree db rebuild`.

Pour récupérer de l'espace, exécutez `crok worktree gc --max-age 7d`, qui supprime les worktrees suivis plus anciens que l'âge indiqué. Sans `--max-age`, gc n'expire rien, et il ne visite que les worktrees que le registre suit. Supprimez un worktree non suivi avec `crok worktree rm <path>`. Les deux commandes acceptent `--dry-run` et indiquent ce qu'elles feraient : gc compte les worktrees qu'il supprimerait, et `rm` nomme le chemin.

Chaque exécution juge autant de worktrees qu'elle le peut en une minute environ, car la même passe s'exécute sur un minuteur à côté de votre session et lire toute une arborescence de travail n'est pas gratuit. Tout ce qu'elle n'a pas atteint est compté comme `Not judged this pass` et attend l'exécution suivante ; sur une machine où il y a beaucoup à récupérer, relancez donc gc jusqu'à ce que ce nombre tombe à zéro.

Avant de supprimer un worktree expiré, gc vérifie si la suppression détruirait du travail : fichiers non validés, non suivis ou ignorés, un commit qu'aucune référence survivante ne retient, ou un état conservé uniquement dans le répertoire git de ce worktree. Un worktree qu'il ne peut pas vérifier est conservé lui aussi. Le rapport compte les worktrees conservés et en donne la raison, séparément de ceux qu'un processus actif a retenus. `--force` ne saute pas la vérification, et `crok worktree rm` ne l'applique pas : il supprime le chemin que vous nommez.

Les fichiers ignorés comptent comme du travail, avec une exception : un répertoire que les propres règles d'ignorance du dépôt excluent et qui porte soit une étiquette de cache d'outil, soit un nom du type de ses répertoires de sortie (`target`, `node_modules`, `.venv` et les autres). Un nom seul ne suffit jamais ; un `build/` écrit à la main et que personne n'a exclu fait donc toujours conserver le worktree.

Un commit que seul le reflog propre d'un worktree nomme, ce que laisse derrière lui un `reset --hard` ou un amend, reçoit un nom durable sous `refs/grok/reclaimed/<worktree>/<commit>` dans le dépôt d'où provient le worktree. Git compte un reflog comme accessibilité quand il élague ; sans ce nom, supprimer le worktree serait ce qui rendrait le commit inaccessible. Récupérez-en un avec `git log refs/grok/reclaimed/` et `git branch <name> <commit>`.

Ces noms ne s'accumulent pas. Chaque passe de gc abandonne ceux qui ne retiennent plus rien : le commit est désormais accessible depuis une vraie référence, ou il a plus de 30 jours. Le rapport les compte sous `names_collected`.

---

## Détails du stockage des sessions

### Format de persistance

Crok stocke la conversation en JSON délimité par des sauts de ligne (JSONL). Chaque ligne de `updates.jsonl` est un événement de mise à jour de session ACP autonome. Ce format permet :

- Des écritures incrémentales (en ajout seul pendant une session)
- Des lectures en flux efficaces (pour la restauration de session)
- Un débogage facile (chaque ligne est du JSON valide)

Les fichiers d'état plus petits -- `summary.json`, `plan.json` et `signals.json` -- sont du JSON simple plutôt que du JSONL. Le JSONL est la source de vérité pour le contenu de la session ; `crok sessions search` maintient en plus un index SQLite FTS5 local sur les titres et les invites des sessions pour une recherche rapide par mot-clé.

### Métadonnées de session

`summary.json` enregistre, entre autres champs :

- `info` -- l'ID de la session et le répertoire de travail
- `session_summary` et `generated_title` -- le résumé de la session et son titre généré par le modèle
- `title_is_manual` -- vrai quand le titre a été défini par un `/rename` manuel (la génération automatique n'y touche alors plus)
- `created_at` et `updated_at` -- les horodatages de création et de dernière mise à jour
- `num_messages` et `num_chat_messages` -- les nombres de mises à jour et de messages de chat
- `current_model_id` -- le modèle utilisé
- `parent_session_id` -- la session source d'un fork ou d'une restauration
- `agent_name` -- les agents nommés ne conservent que cela ; une session `--agent-profile` en ligne conserve aussi le JSON `agent_profile`
- `last_turn_summary` -- un résumé ultra-court du tour le plus récent
- `last_recap` -- un aperçu borné du dernier récapitulatif de session

### Utilisation du disque

L'historique de session (`updates.jsonl`, `chat_history.jsonl`) domine l'utilisation du disque dans les longues sessions. Utilisez `/compact` pour réduire la taille de l'historique.

---

## Conseils

- Utilisez `/new` pour repartir de zéro quand votre contexte actuel n'est plus pertinent.
- Utilisez `/compact` de façon proactive dans les longues sessions pour garder la fenêtre de contexte efficace.
- Utilisez `/rewind` pour annuler des erreurs ; il rembobine la conversation jusqu'à un tour antérieur (les modifications de fichiers des tours supprimés sont laissées telles quelles).
- En mode headless, récupérez le `sessionId` de la sortie JSON et passez-le à `-r` pour construire des automatisations en plusieurs étapes qui conservent le contexte.
- Consultez `/session-info` pour voir quelle part de votre fenêtre de contexte a été utilisée.
