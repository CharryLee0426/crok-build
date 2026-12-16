# Ligne d'état

Une ligne facultative en bas du pager — au-dessus de la barre de raccourcis en plein écran, sous la ligne d'infos du prompt en mode minimal — et désactivée par défaut. Elle affiche le contexte de session en direct, comme le modèle, l'utilisation de la fenêtre de contexte, le coût, le répertoire et le worktree git, ou la sortie de n'importe quel script que vous configurez. Activez-la avec `[ui.status_line]` dans `~/.crok/config.toml`.

## Configuration

### Intégrée

```toml
[ui.status_line]
type = "builtin"
items = ["cwd", "model", "context"]   # default when omitted
```

Cela affiche, par exemple, `grok-shell-status-line │ Grok 4.5 │ 12% ctx`. Les éléments apparaissent dans l'ordre où vous les listez, et les longs sont abrégés avec `…` : le répertoire et le nom de session à 40 colonnes, le modèle à 30.

| Élément | Affiche |
| --- | --- |
| `cwd` | Répertoire courant (nom de base) |
| `model` | Nom d'affichage du modèle |
| `context` | Pourcentage de la fenêtre de contexte, en ambre au seuil de compactage automatique ou à 80 % lorsque l'agent n'en signale aucun |
| `cost` | Coût de la session, masqué sous 0,005 $ pour ne jamais afficher un trompeur `$0.00` |
| `turn-timer` | Temps écoulé du tour en cours, à partir d'une seconde |
| `session-name` | Nom de la session, lorsqu'il est défini |

### Commande

Pointez `command` vers un script. Crok lui envoie du [JSON](#available-data) sur stdin et affiche sa sortie standard. Un préfixe `~/` est développé vers votre répertoire personnel.

```toml
[ui.status_line]
type = "command"
command = "~/.crok/statusline.sh"
```

Les noms de champs et l'imbrication suivent la convention courante des lignes d'état ; un script porté demande donc généralement une petite modification plutôt qu'une réécriture. Tout ce que le tableau ci-dessous ne liste pas n'est pas envoyé.

### Désactivée

`type = "disabled"`, la valeur par défaut, n'affiche rien ; `off`, `none` et `hidden` sont acceptés comme graphies de `disabled`.

### Options

| Clé | Type | Par défaut | Description |
| --- | --- | --- | --- |
| `type` | string | `disabled` | `builtin`, `command` ou `disabled`. |
| `items` | array | `["cwd", "model", "context"]` | Segments intégrés, dans l'ordre. |
| `command` | string | aucune | Script pour `type = "command"`. |
| `padding` | integer | `0` | Espacement horizontal, en caractères par côté, plafonné à 16. Un padding assez large pour ne laisser aucune colonne réserve la ligne mais n'y peint rien. |
| `refresh_interval` | integer | non défini | Lignes `command` uniquement, en secondes, de 1 à 86 400. Relance le script à cette fréquence même si rien n'a changé, afin qu'une session inactive puisse quand même faire apparaître un changement — une page d'incident, un statut de CI. Non défini, la ligne reste pilotée par les événements. L'exécution qu'il planifie porte `"trigger": "refresh_interval"`, et ses échecs conservent la dernière sortie au lieu d'afficher une erreur (voir [Exécutions de rafraîchissement](#refresh-runs)). Un script qui appelle le réseau devrait préférer un intervalle plus long et lire un cache lors des exécutions `state`. |

## Comment ça fonctionne

- **Rafraîchissement.** La ligne se met à jour lorsque l'état de la session change (démarrage de session, fin de tour, changement de modèle ou d'effort, déplacement de HEAD, compactage, rattachement d'un client) et en continu pendant l'exécution d'un tour, pas sur un minuteur. Une session inactive ne relance pas votre script ; une horloge dans celui-ci n'avancera donc pas d'elle-même — sauf si vous définissez `refresh_interval`, qui ajoute un minuteur en plus de tout ce qui précède. Ces mises à jour sont différées (debounce) d'un délai fixe de 300 ms, afin qu'un tour chargé ne puisse pas exécuter votre script à chaque image ; un changement qui doit apparaître immédiatement (redimensionnement, nouvel instantané, changement d'agent) n'attend que 100 ms. Une exécution déjà en cours n'est jamais annulée : le changement suivant attend qu'elle se termine. Crok lit `[ui.status_line]` au démarrage ; les changements qui y sont faits prennent donc effet au lancement suivant.
- **Sortie.** Chaque ligne que vous affichez devient une ligne de la rangée, jusqu'à cinq, et chacune est coupée à 1024 caractères, en comptant les séquences d'échappement ANSI elles-mêmes ; une ligne très colorée a donc moins de place pour le texte. Un terminal court en prend moins, en retirant le surplus par le bas. Les couleurs ANSI sont respectées ; toute autre séquence d'échappement (déplacement du curseur, effacement de ligne, écrasement par retour chariot) est ignorée. Les hyperliens OSC 8 sont respectés pour les cibles `http`, `https` et `mailto`, et toute autre cible s'affiche en texte brut. Une sortie standard au-delà de 64 KiB est tronquée et le script est arrêté. Un script qui réussit et n'affiche rien retire la ligne au lieu de retomber sur les segments intégrés ; un script qui n'affiche que par moments fait donc bouger la transcription d'une ligne à mesure qu'il apparaît et disparaît.
- **Dimensionnement.** Crok définit `COLUMNS` et `LINES` sur la rangée que remplit votre sortie, pas sur la fenêtre : le padding du volet et votre `padding` sont déjà déduits. `tput` les rapporte aussi, puisqu'il les lit lorsque la sortie standard n'est pas un terminal. `LINES` est ce que la rangée remplit actuellement plutôt que ce à quoi elle peut grandir, il vaut donc `1` jusqu'à ce que vous affichiez davantage ; le plafond est de cinq quoi qu'il indique. Avant que la rangée ait été peinte une fois, et sur une image qui n'a pas de place pour elle, la taille est la dernière à laquelle la rangée a été peinte, ou 80x1 si elle ne l'a jamais été.
- **Shell.** `command` est une ligne de commande shell, de sorte que `jq -r '…'` et les pipes fonctionnent tels qu'écrits ; un chemin est exécuté directement lorsqu'il désigne un exécutable, et via `sh -c` sinon, ce qui exécute un script dont la ligne `#!` est absente ou erronée. Mettez entre guillemets un chemin contenant des espaces comme vous le feriez à une invite. Chaque exécution est un nouveau processus ; une modification du fichier de script s'applique donc à l'exécution suivante.
- **Le travail en arrière-plan ne survit pas.** Tout ce qu'un script laisse en cours d'exécution est tué à la fin de l'exécution, quel que soit le chemin : sortie propre, expiration ou trop de sortie. L'exécution se termine quand votre script se termine ; tout ce qu'un travail d'arrière-plan affiche ensuite est perdu.
- **Environnement.** Les scripts s'exécutent dans le répertoire de travail de la session, puis dans la racine du dépôt, puis dans celui du pager lui-même, le premier qui est un chemin local, avec un délai de 10 secondes, après quoi la ligne affiche `[status line: timed out]`. `COLUMNS` et `LINES` décrivent la rangée que le script remplit, pas la fenêtre. Aucun fichier rc du shell n'est exécuté (`BASH_ENV` et `ENV` sont vidés), et `GIT_OPTIONAL_LOCKS=0`. Les pagers et les éditeurs sont neutralisés de la même façon que le reste de Crok les neutralise ; un appel à `git` ou `gh` dans votre script ne restera donc pas bloqué à en attendre un.
- **Entrée.** La charge utile JSON est écrite sur stdin avec un saut de ligne final, de sorte que `read -r line` et `input=$(cat)` fonctionnent tous deux.

## Exécutions de rafraîchissement

Définissez `refresh_interval` sur une ligne `command` et le script se relance aussi sur un minuteur, afin qu'une page d'incident ou un statut de CI puisse atteindre la ligne pendant que la session reste inactive :

```toml
[ui.status_line]
type = "command"
command = "~/.crok/statusline.sh"
refresh_interval = 300   # seconds
```

- **La charge utile indique pourquoi le script s'est exécuté.** Une exécution qui répond au minuteur porte `"trigger": "refresh_interval"` — un changement d'état qui arrive alors qu'un déclenchement du minuteur est dû se greffe sur cette exécution — et une exécution sans déclenchement dû porte `"trigger": "state"`. Appelez le réseau sur `refresh_interval` et lisez un cache sur `state`, faute de quoi un tour chargé — qui relance le script en continu — devient une tempête de requêtes contre tout ce que le script appelle.
- **La charge utile est la dernière que Crok a envoyée.** Une exécution du minuteur relance votre script avec la charge utile du dernier changement d'état ; ses chiffres de session — coût, contexte, tokens — datent donc de ce changement, pas du déclenchement. Seul ce que votre script récupère lui-même est frais.
- **Les échecs de rafraîchissement conservent la dernière sortie.** Une fois que votre script a répondu — affiché une ligne, ou délibérément rien — une exécution du minuteur qui échoue ou expire laisse la ligne exactement comme elle était, qu'il s'agisse de la dernière sortie ou d'un échec qu'une exécution d'état avait déjà peint, et écrit l'échec dans `~/.crok/logs/unified.jsonl` ; un point d'accès instable ne peint donc pas une erreur sur une nuit calme. Trois échecs de rafraîchissement consécutifs signifient que le script lui-même est cassé, et l'erreur s'affiche alors quand même ; un échec de rafraîchissement avant que le script ait répondu quoi que ce soit — une session neuve, ou juste après un changement d'agent — se peint aussi immédiatement, puisqu'il n'y a rien à conserver. Une exécution déclenchée par l'état de la session signale toujours son échec immédiatement, comme d'habitude.
- **Les déclenchements manqués fusionnent.** Tant que la ligne est masquée (vue plein écran d'un sous-agent, écran d'accueil) ou qu'une exécution occupe déjà l'emplacement, le déclenchement attend et la ligne se voit due une exécution dès qu'elle peut l'avoir — jamais une rafale pour les déclenchements qu'une mise en veille ou un long tour ont sautés. Le minuteur garde sa cadence quelle que soit la durée d'exécution de votre script : un déclenchement qui arrive à échéance pendant qu'une exécution est encore en cours est reporté à l'exécution suivante plutôt qu'empilé derrière elle.
- **Le minuteur appartient au mode qui exécute un script.** `refresh_interval` sous `builtin` ne planifie rien et est signalé par `crok inspect` ; sous `disabled`, il est désactivé comme tout le reste.

## Données disponibles

Si vous portez un script, lisez ceci de près. `workspace.repo_root` est la racine du dépôt, et il n'y a pas de `project_dir`, un nom utilisé ailleurs pour un répertoire de lancement. `context_window.session_usage` et les compteurs de tokens `session_*` sont cumulatifs pour la session, pas ceux d'un seul appel, tandis que la fenêtre en direct est `context_window.context_tokens`. Il n'y a pas de liste de répertoires de session supplémentaires, car Crok n'en a pas. `transcript_path` nomme le propre flux de mises à jour de Crok plutôt qu'une transcription au format d'un autre outil, et `prompt_id` n'est présent que pendant l'exécution d'un tour. Dans chaque cas, un script porté ne lit rien plutôt qu'une mauvaise réponse ; protégez donc ceux que vous utilisez.

Rien en dehors du tableau ci-dessous n'est envoyé. Un script porté qui lit des comptes de lignes modifiées par l'agent, un résumé de limites de débit, un mode d'éditeur, un indicateur de réflexion ou de mode rapide, un style de sortie, une pull request, des répertoires de session supplémentaires ou le répertoire d'où un worktree a été créé les trouvera absents : chacun est soit une fonctionnalité que Crok n'a pas, soit un nombre qu'il ne peut pas obtenir honnêtement.

| Champ | Description |
| --- | --- |
| `cwd`, `session_id` | Répertoire de travail et identifiant unique de la session |
| `session_name` | Le nom d'onglet de la session, renseigné par le client. Présent dans le stdin de `command`, absent de la notification `SessionStatus` |
| `prompt_id` | UUID du prompt en cours de traitement. Présent uniquement pendant un tour |
| `transcript_path` | Chemin du `updates.jsonl` de la session. Le fichier est le propre flux de mises à jour de Crok, si bien qu'un script qui analyse le format de transcription d'un autre outil ne le lira pas |
| `model.id`, `model.display_name` | Identifiant et nom d'affichage du modèle. Omis lorsque l'agent ne peut pas lire le modèle de la session |
| `workspace.current_dir` | Répertoire courant |
| `workspace.repo_root` | La racine du dépôt, absente en dehors d'un dépôt. Pas `project_dir`, un nom utilisé ailleurs pour un répertoire de lancement |
| `workspace.branch` | Branche extraite, dans n'importe quel dépôt. Absente sur un HEAD détaché |
| `workspace.git_worktree` | Nom du worktree, dans un worktree lié |
| `workspace.repo.{host,owner,name}` | Analysés depuis le remote `origin`, dans un dépôt git. `owner` est omis pour un remote sans segment de propriétaire |
| `schema_version` | Révision de la forme de la charge utile. Ajouter un champ ne l'incrémente jamais ; en retirer un ou en changer le type, si. Testez-la avec `>=`, et branchez sur elle plutôt que sur `version` |
| `version` | Version de Crok, pour l'affichage |
| `cost.total_duration_ms` | Millisecondes depuis que ce processus s'est rattaché à la session. Une session reprise compte à partir de la reprise, comme son coût |
| `cost.total_cost_usd`, `cost.total_api_duration_ms` | Coût de la session et millisecondes d'attente de l'API. Le coût est absent tant que rien dans la session ne porte de prix, et aussi lorsque le registre d'utilisation est illisible ; traitez donc un coût absent comme inconnu et non comme zéro |
| `context_window.context_window_size` | Taille maximale du contexte, en tokens. Omise tant que la fenêtre du modèle n'est pas connue |
| `context_window.context_tokens` | Tokens qu'occupe la conversation en ce moment, en comptant uniquement l'entrée, si bien qu'ils diminuent après un compactage. Omis lorsque l'agent ne peut pas lire le compte, de sorte que `0` signifie toujours un contexte vide |
| `context_window.session_input_tokens`, `.session_output_tokens` | Facturés sur toute la session, ils ne font donc que croître. Nommés d'après la session parce que c'est ce qu'ils comptent : `total_*` est utilisé ailleurs pour ce qui se trouve dans la fenêtre en ce moment, ici `context_tokens`. Les diviser par `context_window_size` dépasse 100 % et continue. Omis lorsque le registre d'utilisation est illisible |
| `context_window.used_percentage`, `.remaining_percentage` | Le remplissage actuel de la fenêtre, en nombres entiers de 0 à 100. Omis avec `context_window_size` ou `context_tokens`, puisqu'un pourcentage d'une fenêtre inconnue n'est pas un nombre |
| `context_window.session_usage.{input_tokens,output_tokens,cache_creation_input_tokens,cache_read_input_tokens}` | `input_tokens`, `cache_creation_input_tokens` et `cache_read_input_tokens`, dont la somme redonne `session_input_tokens`, plus `output_tokens`. Cumulatifs pour la session, pas pour un seul tour. Absents avant le premier appel |
| `context_window.auto_compact_threshold_percent` | Le seuil où la session se compacte automatiquement. Omis lorsque l'agent n'en a signalé aucun |
| `effort.level` | Effort de raisonnement, lorsque le modèle le prend en charge |
| `turn.started_at_ms` | Millisecondes Unix auxquelles le tour en cours a commencé, absent entre les tours. Soustrayez-le de votre propre horloge pour obtenir un temps écoulé |
| `worktree.{name,path,branch,main_worktree_root}` | Worktree actif, dans un worktree lié. `name` est omis pour un worktree à la racine d'un système de fichiers, et `main_worktree_root` est l'endroit d'où le worktree a bifurqué |
| `trigger` | Pourquoi cette exécution a été invoquée : `refresh_interval` pour une exécution demandée par le minuteur, `state` sinon. Présent sur le stdin d'une ligne de commande, absent de la notification `SessionStatus`, qui décrit la session plutôt qu'une exécution |

Les champs que Crok ne peut pas obtenir sont omis plutôt qu'envoyés comme valeurs de remplissage, si bien que la ligne n'affiche jamais une valeur fabriquée. Protégez-les toujours : `jq -r` affiche le texte littéral `null` pour une clé manquante ; écrivez donc `// 0` ou `// "?"` en jq, et `?.` en JavaScript.

## Exemple

Enregistrez un script (par exemple `~/.crok/statusline.sh`), rendez-le exécutable avec `chmod +x` et définissez-le comme `command`. Celui-ci utilise [`jq`](https://jqlang.org/) ; Python et Node.js analysent le JSON nativement. La charge utile ne porte pas de compte de fichiers modifiés, le script appelle donc `git` pour cela.

```bash
#!/bin/bash
input=$(cat)
DIR=$(echo "$input" | jq -r '.workspace.current_dir')
MODEL=$(echo "$input" | jq -r '.model.display_name // "?"')
PCT=$(echo "$input" | jq -r '.context_window.used_percentage // 0')
BRANCH=$(echo "$input" | jq -r '.workspace.branch // "detached"')
DIRTY=$(git diff --numstat 2>/dev/null | wc -l | tr -d ' ')
printf '%b\n' "${DIR##*/} │ $MODEL │ ${PCT}% ctx │ \033[32m$BRANCH\033[0m ~$DIRTY"
```

## Astuces

- Testez avec une entrée factice : `echo '{"session_id":"t","workspace":{"current_dir":"/tmp/demo"},"model":{"display_name":"Grok 4.5"},"context_window":{"used_percentage":25}}' | ./statusline.sh`
- Mettez en cache les commandes lentes comme `git status` dans un fichier temporaire indexé sur `session_id`, rafraîchi toutes les quelques secondes. `session_id` est stable par session et unique entre les sessions.
- Utilisez `printf '%b'` plutôt que `echo -e` pour des échappements fiables.

## Dépannage

- **Rien ne s'affiche.** Crok lit `[ui.status_line]` au démarrage ; redémarrez-le donc après avoir modifié `config.toml`. Redémarrer suffit : lorsque le nouveau client se rattache, l'agent active la ligne pour une session encore en cours d'exécution. La ligne ne s'affiche qu'une fois la vue de l'agent active, donc pas sur l'écran d'accueil ni pendant qu'une vue de sous-agent est ouverte en plein écran. Vérifiez que `type` n'est pas `disabled`, et qu'un script de commande est exécutable et écrit sur la sortie standard.
- **Un message dans la ligne.** Une ligne commençant par `[ui.status_line]` signifie que Crok n'a pas pu utiliser cette section telle qu'elle est écrite : elle nomme soit la clé qu'il n'a pas pu lire, soit ce dont le mode que vous avez choisi a encore besoin. `crok inspect` liste les mêmes problèmes, y compris les clés que cette version ne connaît pas, et c'est là qu'il faut regarder lorsque la ligne est désactivée. Tout ce qu'il a pu lire s'applique toujours, et Crok laisse la section telle que vous l'avez écrite plutôt que d'en réécrire une qu'il ne peut pas lire. Définir `type = "disabled"` retire la ligne et le message.
- **Une ligne vide qui ne se remplit jamais.** L'agent n'envoie pas de mises à jour d'état, ce qui signifie généralement un processus `crok` ou leader plus ancien que ce client. Redémarrez le leader ou mettez Crok à jour.
- **Seule votre propre configuration peut la définir.** Une ligne `command` exécute un programme ; elle est donc lue depuis votre `~/.crok/config.toml` et depuis la configuration que gère votre administrateur. Un dépôt ne peut pas en définir une : un `.grok/config.toml` local au dépôt n'est lu que pour les serveurs MCP, et `[ui.status_line]` ne fait pas partie des clés qu'une couche limitée au projet peut fournir ; cloner un dépôt ne peut donc pas faire exécuter son script par Crok.
- **Une configuration poussée n'a eu aucun effet.** `[ui.status_line]` est retiré des correctifs de campagne et de remplacement de version, parce qu'une ligne d'état peut nommer une commande que votre machine exécuterait. Définissez-la dans votre propre `config.toml`.
- **Erreurs.** Tout ce que votre script affiche est montré, même lorsqu'il sort avec un code non nul, de sorte que `printf …; [[ -n $dirty ]]` se comporte comme vous l'attendez. Un script qui n'affiche rien et échoue affiche `[status line: exit N]`, et cela reste jusqu'à ce que l'exécution suivante réussisse — pour une exécution déclenchée par l'état de la session, qui signale son échec immédiatement ; l'échec d'une exécution du minuteur conserve plutôt la dernière sortie (voir [Exécutions de rafraîchissement](#refresh-runs)). Le stderr de votre script n'est jamais peint, si bien qu'un `echo` de débogage ne perturbera pas la ligne ; lancez Crok avec `--debug` pour le lire. Un script que Crok n'a pas pu démarrer du tout affiche `[status line: could not start the script: …]`, ce que produit un fichier sans le bit d'exécution, et un script que le système tue affiche `[status line: killed by signal]`. Une ligne `#!` nommant un interpréteur manquant est retentée sous `sh` à la place ; elle affiche donc un code de sortie.
