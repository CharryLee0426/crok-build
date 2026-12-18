# Commandes slash

Tapez `/` dans l'invite pour ouvrir le menu des commandes. Il fait une recherche approximative au fil de la frappe, et choisir une commande l'exécute immédiatement.

Les commandes viennent de deux sources : les **commandes intégrées du shell**, gérées par le backend de l'agent (xai-grok-shell), et les **commandes intégrées du pager**, gérées par le frontend du pager (xai-grok-pager). Les deux apparaissent dans le même menu, et tout skill activé avec `user-invocable: true` y figure aussi. Si un skill reprend le nom d'une commande intégrée comme `help`, la commande intégrée garde `/help` et le skill reste disponible sous `/plugin-name:help` — le menu affiche un badge sur les deux pour que la collision soit visible.

Chaque commande ci-dessous indique ses alias quand elle en a. Quelques commandes n'apparaissent que lorsqu'une fonctionnalité ou un état de session les active ; ces cas sont signalés dans le texte. Le menu est aussi filtré selon le mode d'affichage — voir [`/minimal` et `/fullscreen`](#minimal-and-fullscreen).

---

## Gestion des sessions

### `/new`

Démarre une nouvelle session et efface la conversation en cours. Alias : `/clear`.

### `/resume`

Ouvre le sélecteur de sessions pour recharger une session précédente depuis le disque.

### `/dashboard`

Ouvre l'[Agent Dashboard](23-dashboard.md) : la liste en direct des sessions de premier niveau de ce pager (aperçu, réponse, envoi de tâches, épinglage, renommage, arrêt, rattachement). Alias : `/agents-dashboard`, `/sessions`.

À ne pas confondre avec `/config-agents` (alias `/agents`), qui gère les *définitions* d'agents et les personas. Masquée en mode minimal ; désactivez-la avec `CROK_AGENT_DASHBOARD=0` ou `[dashboard].enabled = false`.

### `/compact`

Compresse l'historique de la conversation pour récupérer de la place dans la fenêtre de contexte.

Crok compacte aussi automatiquement dès que la fenêtre de contexte atteint 85 % (réglez-le avec `[session] auto_compact_threshold_percent`).

### `/context`

Affiche la fenêtre de contexte répartie entre Prompt système, Messages, Raisonnement/surcoût et Libre.
Les lignes Définitions d'outils, Skills et Serveurs MCP sont déjà comptées dans ces totaux.

### `/session-info`

Affiche les détails de la session — méthode d'authentification, modèle, nombre de tours, utilisation du contexte et vitesse de sortie moyenne de la session. Alias : `/status`, `/info`. Cliquez sur une valeur ou faites glisser pour sélectionner et copier ; `c` copie l'ID de session et `y` copie tout le bloc.

### `/fork`

Crée une branche de la session en cours dans un nouvel agent, en conservant l'historique jusqu'à ce point.

### `/rewind` (alias : `/undo`)

Ramène la conversation à un tour antérieur et supprime tout ce qui suit. `/undo` est la même commande.

### `/copy`

Copie le Markdown source de la réponse la plus récente dans le presse-papiers. Passez un nombre pour copier plutôt la Nᵉ réponse la plus récente, ou un chemin de fichier pour écrire le texte dans un fichier plutôt que dans le presse-papiers (pratique en SSH, où le presse-papiers local est souvent inaccessible).

```
/copy
/copy 2
/copy out.txt
/copy 2 ~/exports/last-reply.md
```

Chaque copie est aussi écrite dans un fichier de sauvegarde — `~/.crok/last-copy.txt` par défaut, ou `CROK_COPY_FILE` s'il est défini. Les copies confirmées s'affichent brièvement dans une notification (par ex. `Copied!`). Les envois OSC 52 non vérifiés et les solutions de repli quand le presse-papiers est inaccessible indiquent le chemin de la sauvegarde pour que vous puissiez récupérer le texte.

### `/export`

Exporte la conversation dans un fichier ou dans le presse-papiers.

### `/trace`

Ouvre l'explorateur de traces de la session en cours sans quitter la TUI. Il affiche la transcription enregistrée sur une frise chronologique avec une voie pour chacune des entrées système, utilisateur, raisonnement, assistant et outil ; chaque barre couvre le temps d'exécution enregistré de l'entrée. Sélectionnez une entrée pour lire son contenu, l'entrée et la sortie de l'outil, et les enregistrements bruts. Appuyez sur `v` pour tous les enregistrements bruts (y compris les changements de phase et les fragments diffusés), sur `r` pour prendre un nouvel instantané d'une session en cours, et sur `Esc` ou `q` pour revenir à la conversation. Plein écran uniquement. Voir [Agent Trace Explorer](27-agent-traces.md).

### `/git-graph`

Parcourez le graphe des commits du dépôt dans lequel vous travaillez sans quitter la TUI. Chaque branche suit sa propre voie colorée, les fusions et les bifurcations étant reliées par des lignes arrondies ; `●` est un commit, `○` une fusion, `◉` le commit vers lequel pointe HEAD, et `◌` vos modifications non validées. Chaque ligne affiche ses étiquettes de branche et de tag, l'objet, l'auteur, l'ancienneté et le hash court ; le message complet du commit sélectionné, ses parents et les fichiers modifiés (avec le nombre de lignes ajoutées et supprimées) apparaissent à côté de la liste, ou à sa place sur les terminaux étroits (`Tab`). Appuyez sur `/` pour chercher dans les objets, les auteurs, les hashs et les noms de branche (`n`/`N` pour la correspondance suivante et la précédente), sur `a` pour basculer entre toutes les branches et la branche courante, sur `m` pour lire plus d'historique, sur `r` pour recharger, et sur `Esc` ou `q` pour revenir à la conversation. Alias : `/graph`, `/gitgraph`. Plein écran uniquement.

### `/quit`

Quitte l'application. Alias : `/exit`.

### `/home`

Quitte la session en cours et revient à l'écran d'accueil. Alias : `/welcome`.

### `/delete`

Supprime l'historique de la session en cours. Demande d'abord confirmation. Arrête tout tour en cours, les tâches d'arrière-plan et les sous-agents avant d'effacer l'historique. Revient à l'écran d'accueil, ou au tableau de bord si vous avez ouvert la session depuis le tableau de bord.

Pour supprimer une session dans laquelle vous n'êtes pas, ouvrez `/resume` ou la liste des sessions de l'écran d'accueil et appuyez sur `d` puis `y`. Sur le tableau de bord, appuyez deux fois sur `Ctrl+X` ou cliquez sur `[✗]`.

### `/rename`

Renomme la session en cours. Alias : `/title`.

```
/rename new session title
/rename --auto
```

`--auto` désépingle un titre manuel et laisse le titrage automatique reprendre. Elle ne s'applique qu'aux sessions Build — les conversations de chat n'ont pas de titrage automatique local. Elle doit être le seul argument (`/rename --auto Something` est une erreur). Une session ne peut pas être nommée `--auto` avec cette commande ; utilisez pour ce cas pathologique l'éditeur de renommage du tableau de bord (`Ctrl+R`).

### `/recap`

Résume la session jusqu'ici (« où en étais-je ») sous la forme d'une courte ligne dans l'historique, sans rien ajouter à la conversation avec le modèle. Alias : `/summarize`. Affichée quand le shell active le résumé de session.

### `/transcript`

Génère la transcription complète de la session en cours dans un fichier Markdown temporaire et l'ouvre dans `$PAGER` (par défaut `less`). Alias : `/log`. Fonctionne en mode plein écran comme en mode minimal.

### `/tasks`

Liste les commandes d'arrière-plan en cours, les sous-agents et les tâches planifiées sous forme de résumé en lecture seule dans l'historique. Fonctionne en mode plein écran comme en mode minimal.

### `/queue`

Liste les invites en file d'attente derrière le tour en cours sous forme de résumé en lecture seule dans l'historique. Fonctionne en mode plein écran comme en mode minimal.

### `/find`

Cherche du texte dans l'historique de la conversation et passe d'une correspondance à l'autre (`n`/`N` ou les flèches, `Enter` pour y aller, `Esc` pour fermer). Plein écran uniquement ; en mode Vim, appuyer sur `/` quand l'historique a le focus ouvre la même recherche.

### `/jump`

Ouvre un sélecteur qui liste vos invites de la session en cours pour aller directement à n'importe quel tour. Plein écran uniquement.

### `/cd [path]`

Change le répertoire de travail dans lequel les nouvelles sessions lancées depuis l'[Agent Dashboard](23-dashboard.md) démarrent. Sans argument, ouvre le sélecteur d'emplacement du tableau de bord. Tableau de bord uniquement.

### `/share`

Partage la session en cours via une URL publique (temporairement désactivé dans cette version).

---

## Modèle et mode

### `/model <name>`

Change de modèle. Accepte un ID de modèle ou un nom d'affichage (insensible à la casse). Quand le modèle offre plus d'une fenêtre de contexte, vous pouvez ajouter ensuite une taille de fenêtre. Pour les modèles de raisonnement, vous pouvez ajouter un niveau d'effort en dernier. Le sélecteur pose les questions dans le même ordre : modèle, puis fenêtre, puis effort. Alias : `/m`.

```
/model grok-4.6
/model Grok 4.6
/model Reasoning X high
/model Reasoning X 500k high
```

### `/effort <level>`

Règle l'effort de raisonnement du modèle **actuel** sans avoir à le resélectionner. Les niveaux sont `low`, `medium`, `high` et `xhigh`, et la commande ne s'applique que si le modèle actif prend en charge l'effort de raisonnement.

```
/effort high
```

### `/context-window <size>`

Règle la fenêtre de contexte du modèle actuel. La commande n'est listée que si le modèle prend en charge plusieurs tailles. Elle accepte l'étiquette courte ou le nombre brut de jetons. Le choix dure le temps de la session. Il se reporte sur un nouveau modèle qui prend en charge la même taille. Une taille inférieure à l'utilisation actuelle déclenche un compactage automatique.

```
/context-window 500k
/context-window 256000
```

### `/always-approve` et `/auto`

Ce sont de véritables bascules du mode d'autorisation : elles restent dans le menu, et exécuter le mode dans lequel vous êtes déjà le désactive.

| Commande | Désactivé | Déjà activé |
|---|---|---|
| `/always-approve` | Ignore toutes les demandes d'autorisation | Retour à la demande |
| `/auto` | Examen automatique : un classifieur approuve les outils sûrs (les outils dangereux peuvent quand même demander) | Retour à la demande |

Exécuter l'une alors que l'autre est active change de mode — par exemple, `/auto` quand always-approve est activé passe en Examen automatique. `/auto` n'apparaît que lorsque la fonctionnalité de mode d'autorisation Examen automatique est activée. Vous pouvez aussi changer de mode avec `Shift+Tab` (fait défiler Normal / Plan / Examen automatique (si activé) / Toujours approuver), `Ctrl+O` ou `/settings`.

### `/browser-use` et `/computer-use`

Active ou désactive les [outils de navigateur et d'ordinateur](28-browser-and-computer-use.md) : passez `on` ou `off`, ou rien pour basculer. Le choix est enregistré sous `[features]` dans `config.toml` et lu au démarrage d'une session ; redémarrez donc Crok pour qu'il s'applique (dans Crok Desktop, les nouvelles tâches en bénéficient). `/computer-use` ne fonctionne que sous macOS. Les deux interrupteurs sont aussi dans `/settings`.

### `/phone-use`

Active ou désactive l'[outil de téléphone](29-phone-use.md) : passez `on` ou `off`, ou rien pour basculer. L'usage du téléphone est activé par défaut ; le choix est enregistré sous la forme `phone_use` sous `[features]` dans `config.toml` et lu au démarrage d'une session ; redémarrez donc Crok pour qu'il s'applique (dans Crok Desktop, les nouvelles tâches en bénéficient). L'interrupteur est aussi dans `/settings`.

### `/remote`

[Contrôle à distance](30-remote-control.md) : suivez et pilotez les sessions de cet ordinateur depuis votre téléphone ou le web. Sans argument, elle indique si cet ordinateur est connecté, sous quel compte, et si la liaison est établie. `/remote login` connecte cet ordinateur (un code à approuver sur le web ou depuis l'application Crok), `/remote logout` le déconnecte, et `/remote on` / `/remote off` démarrent ou arrêtent le partage sans déconnexion (`[remote] enabled`). Le pied de page affiche **● remote** tant que des téléphones peuvent atteindre cette session. En dehors de la TUI : `crok remote login | logout | status`.

### `/multiline`

Active ou désactive la saisie multiligne. Quand elle est activée, `Enter` insère un saut de ligne et `Shift+Enter` (ou `Alt+Enter`) envoie le message. En plein tour, un simple `Enter` sur un composeur vide force quand même l'envoi du premier suivi en file d'attente. Alias : `/ml`. Avec la saisie multiligne désactivée, le pied de page du composeur affiche le raccourci du saut de ligne dès que le brouillon n'est plus vide.

### `/history`

Ouvre la recherche dans l'historique des invites : recherche approximative dans les invites de cette session, de la plus récente à la plus ancienne ; appuyez ensuite sur `Enter` ou `Tab` pour replacer une correspondance dans l'invite.

Pour un rappel rapide, appuyez plutôt sur `↑` sur une invite vide. Si des invites sont en file d'attente, le focus passe dans le volet de la file en mettant en évidence la dernière ligne ; sinon le panneau s'ouvre avec votre invite la plus récente déjà remplie, et `↑`/`↓` parcourent les entrées (chacune se place dans la saisie), `↓` au-delà de l'entrée la plus récente ferme le panneau, et la frappe modifie l'invite rappelée sur place.

### `/compact-mode`

Active ou désactive l'affichage compact — moins de marges et un espacement plus serré pour une sortie plus dense.

### `/vim-mode`

Active ou désactive les touches de défilement façon vim dans l'historique (`j`/`k`, `h`/`l`, `g`/`G`, `y`/`Y`, etc.). Désactivé (par défaut), une simple lettre ou `Shift+lettre` dans l'historique met simplement le focus sur l'invite et saisit le caractère. Le réglage est conservé dans `[ui] vim_mode`.

### `/edit-prompt`

Ouvre un éditeur externe pour l'invite, dans l'un ou l'autre mode d'affichage. Crok résout `$VISUAL`, puis `$EDITOR`, puis `vi` ; les valeurs de commande peuvent inclure des arguments entre guillemets. Enregistrer remplace le brouillon sans l'envoyer, et enregistrer un fichier vide l'efface. Taper `/edit-prompt` remplace nécessairement le contenu du composeur ; l'éditeur part donc d'un brouillon vide ; pour modifier un brouillon **existant**, choisissez **Modifier l'invite dans un éditeur externe** dans la palette de commandes (ou appuyez sur `Ctrl+G` en mode minimal), ce qui conserve le texte et refuse les pastilles de collage, de référence de fichier ou d'image sans les aplatir.

```
/edit-prompt
```

### `/minimal` et `/fullscreen`

Fait passer la session en cours à l'autre mode d'affichage, sur place. `/minimal` (proposée en plein écran) passe au mode expérimental natif de l'historique du terminal ; `/fullscreen` (proposée en mode minimal ; alias `/full`) revient au mode plein écran standard. Le changement se fait dans le processus en cours — rien ne redémarre ; un tour en cours continue donc d'être diffusé, et votre brouillon dans le composeur, les invites en file d'attente et le mode d'autorisation sont conservés ; un repère (ligne validée en mode minimal, notification en plein écran) vous rappelle comment revenir. Les deux commandes portent sur la session — elles ne touchent pas à `config.toml` — et les options CLI `--minimal` / `--fullscreen` portent de la même façon sur la session. Pour que `crok` seul s'ouvre par défaut dans un mode donné, utilisez `/settings` → **Mode d'écran par défaut** ou définissez `[ui] screen_mode`. (Si la transition sur place se comporte mal dans un terminal exotique, `CROK_SCREEN_MODE_SWITCH=exec` rétablit l'ancien comportement qui relance le pager sur la même session.)

Une poignée de commandes ne fonctionnent que dans l'un des deux modes, car la surface qu'elles pilotent n'existe pas dans l'autre : `/find`, `/jump`, `/timeline`, `/theme`, `/tutorial` et `/dashboard` sont réservées au plein écran, tandis que `/expand` est réservée au mode minimal. (`/workflow runs` est différente : elle ouvre le volet des exécutions en plein écran et se rabat sur un aperçu textuel en mode minimal au lieu de refuser.) Elles sont masquées dans le menu des commandes et la palette dans le mode où elles ne peuvent pas s'exécuter. Si vous en tapez une quand même, Crok explique pourquoi — et vous oriente vers ce qui est réellement utile. Quand l'autre mode est le seul moyen de l'obtenir, c'est le changement de mode : `/theme isn't available in minimal mode (minimal renders with your terminal's own palette). Run /fullscreen to switch this session.` Quand ce mode fait déjà le travail autrement, il le nomme à la place : `/expand isn't available in fullscreen mode: press Tab to focus the scrollback, then → on the block.` Tout le reste fonctionne dans les deux. Notez que `--no-alt-screen` compte toujours comme plein écran ici, il conserve donc les commandes réservées au plein écran.

### `/plan`

Passe en mode plan.

```
/plan [description]
```

### `/view-plan`

Ouvre un aperçu du plan enregistré actuel. Alias : `/show-plan`, `/plan-view`.

---

## Mémoire

`/flush` et `/dream` nécessitent que la mémoire soit activée via `CROK_MEMORY=1`, `[memory] enabled = true` ou les paramètres distants gérés. `/memory` est disponible dès qu'un magasin de mémoire est configuré pour la session, y compris quand `[memory] enabled = false` a désactivé la mémoire, de sorte que vous pouvez parcourir les notes enregistrées et activer la mémoire pour la session depuis la fenêtre modale. Elle n'est masquée que si aucun magasin de mémoire n'est configuré, ou si `--no-memory` / `CROK_MEMORY=0` a désactivé la mémoire pour tout le processus. `/remember` est toujours disponible.

### `/memory`

Parcourt, affiche et gère les mémoires enregistrées. Alias : `/mem`. Dans la fenêtre modale, `t`
active ou désactive la mémoire pour la session, `x` supprime la note sélectionnée, et `s`
affiche des diagnostics, sans contenu, de la file, des baux, de la rétention et des exécutions épinglées.
La bascule `t` porte sur la session : elle ne modifie pas `config.toml`, et les nouvelles
sessions suivent de nouveau la configuration. Elle ne peut pas passer outre `--no-memory` ni
`CROK_MEMORY=0`.

```
/memory
```

### `/flush`

Enregistre tout de suite dans la mémoire les connaissances de la session en cours, en déclenchant un résumé par LLM du contenu le plus important. Utilisez-la avant un compactage, ou à tout moment où vous voulez figer le contexte. La ligne d'état affiche « Sauvegarde de la mémoire… » pendant l'exécution, et une ligne de l'historique indique le résultat (par exemple « Mémoire sauvegardée jusqu'au tour 12 »).

### `/dream`

Lance la consolidation de la mémoire — fusionne les journaux de session en sujets organisés. La ligne d'état affiche « Consolidation de la mémoire… » pendant l'exécution, et une ligne de l'historique indique ce qui s'est passé : combien d'observations ont été fusionnées en combien de sujets, qu'il n'y avait rien à consolider, ou qu'une autre session consolide déjà.

### `/remember`

Enregistre immédiatement une note dans la mémoire, sans attendre un résumé automatique.

```
/remember the staging deploy uses the eu-west cluster
```

---

## Hooks et plugins

`/hooks`, `/plugins`, `/marketplace`, `/skills` et `/workflows` ouvrent toutes la même fenêtre modale des extensions, chacune sur son propre onglet.

### `/hooks`

Ouvre la fenêtre modale des extensions sur l'onglet Hooks, où vous pouvez voir les hooks chargés, ajouter ou supprimer des hooks personnalisés et les activer individuellement. La fenêtre modale n'accorde pas la confiance au projet — voir [10-hooks.md](10-hooks.md) pour le modèle de confiance.

Le shell annonce aussi des commandes individuelles `/hooks-list`, `/hooks-trust`, `/hooks-add`, `/hooks-remove` et `/hooks-untrust` ; dans le pager, elles sont regroupées dans la fenêtre modale `/hooks`.

### `/plugins`

Ouvre la fenêtre modale des extensions sur l'onglet Plugins pour voir les plugins installés, en installer de nouveaux depuis le marketplace et gérer la confiance.

Le shell prend en plus en charge des sous-commandes (`/plugins list`, `/plugins install <source>`, `/plugins uninstall <name>`, `/plugins update`, `/plugins reload`). Dans le pager, la fenêtre modale fait le même travail visuellement.

### `/marketplace`

Ouvre la fenêtre modale des extensions sur l'onglet Marketplace pour parcourir et installer des plugins.

### `/skills`

Ouvre la fenêtre modale des extensions sur l'onglet Skills pour voir les skills installés.

---

## Génération de médias

### `/imagine <description>`

Génère une image à partir d'une description textuelle.

```
/imagine a golden sunset over a calm ocean with silhouetted palm trees
```

### `/imagine-video <description>`

Génère une vidéo à partir d'une description textuelle (ou d'image). Elle planifie des plans, génère des images sources et les anime avec `image_to_video`.

```
/imagine-video a cat playing piano in a jazz club
```

---

## Planification

### `/loop [interval] <prompt>`

Exécute une invite à intervalle récurrent. Donnez l'intervalle sous la forme `30m`, `1 hour` ou `every 2 days` ; si vous l'omettez, Crok vous le demandera.

```
/loop 30m check deploy status
/loop check deploy status every hour
```

Les intervalles sont `Ns` (secondes, minimum 60), `Nm` (minutes), `Nh` (heures) ou `Nd` (jours) ; tout ce qui est inférieur à 60 secondes est relevé au minimum. Les tâches récurrentes expirent après 7 jours, et vous pouvez en annuler une avec `scheduler_delete` en utilisant l'ID de tâche indiqué à la création de la boucle.

---

## Workflows et objectifs

### `/goal`

Définit, gère ou consulte un objectif autonome. Crok travaille sur plusieurs tours et ne marque l'objectif comme atteint qu'après qu'une revue indépendante des preuves a confirmé l'affirmation ; si cette revue ne peut pas reproduire le résultat ou n'a aucune preuve exploitable, l'objectif reste actif ou est mis en pause avec des lacunes concrètes.

```
/goal Migrate the auth module to the new API
/goal status
/goal pause
/goal resume
/goal clear
```

Les arguments sont `<objective> [--budget <tokens>]`, ou l'un de `status`, `pause`, `resume`, `clear`. Le `--budget` est ici un budget en **jetons** pour l'exécution de l'objectif, distinct des budgets en nombre d'agents que les workflows utilisent. `/goal` apparaît quand le mode objectif est activé pour la session. Le pilote qui l'exécute dépend des workflows d'arrière-plan : lorsqu'ils sont activés, l'hôte évalue chaque tour du modèle et lance une vérification contradictoire sur les candidats à l'achèvement ; lorsqu'ils sont désactivés, l'ancien chemin `update_goal` exposé au modèle rapporte la progression et déclenche la vérification.

### `/deep-research <query>`

Lance un workflow de recherche en arrière-plan. Il planifie un ensemble borné de questions, rassemble des affirmations structurées avec leurs sources, recoupe chaque affirmation sur un fragment de vérification indépendant, et ne restitue que les affirmations qui survivent, avec leurs localisateurs de sources vérifiés. Les fragments en échec, les affirmations écartées et les incertitudes des chercheurs sont signalés comme limites de couverture, et le rapport est marqué **Partiel** dès qu'il en reste.

```
/deep-research Compare the migration risks of PostgreSQL 17 and MySQL 9
```

La commande rend la main aussitôt — suivez la progression dans `/workflow runs`, et le rapport final apparaît de lui-même dans la conversation.

Les workflows utilisent un plafond cumulatif absolu `agent_budget` sur les appels logiques d'agents enfants : chaque appel `agent()` et chaque élément d'un panneau `parallel()` consomme un emplacement, alors que les nouvelles tentatives de correction de schéma n'en consomment pas. La valeur par défaut est 128, les valeurs explicites vont de 1 à 1 024, et un panneau qui dépasserait le budget restant est rejeté avant qu'aucun de ses enfants ne démarre. Les workflows lancés par le modèle définissent `agent_budget` sur l'outil `workflow` ; les lancements nommés par slash acceptent `--agent-budget N` ou un champ `agent_budget` dans leurs arguments JSON. Les lancements nommés peuvent aussi fixer l'effort de raisonnement des enfants avec `--effort LEVEL` ou `effort` en JSON, sans changer le `/effort` de la session en cours ; l'option `effort` propre au script d'un enfant est prioritaire. Par ailleurs, un plafond configuré par l'hôte (32 par défaut) borne le nombre d'enfants exécutés en même temps par exécution ; les panneaux plus grands sont mis en file d'attente et font toujours office de barrière. `budget()` rapporte le plafond sous `total`, les appels admis sous `spent`, `reserved` (toujours zéro) et `remaining`.

### `/workflow`

Lance un workflow enregistré, ou gère un workflow en cours grâce à son nom d'affichage unique dans la session. Si vous lancez deux fois le même workflow, les noms d'affichage sont numérotés (`review-changes`, `review-changes-2`) ; vous n'avez jamais besoin des ID d'exécution internes. `/workflow` seul affiche un aperçu textuel des exécutions de cette session.

Tapez `/workflow` et une espace pour compléter automatiquement les noms de workflows enregistrés (intégrés, de projet et d'utilisateur) ainsi que les verbes de gestion `runs`, `pause`, `resume`, `stop` et `save`. Choisir un nom le remplit et propose les options de lancement avant que vous n'ajoutiez des arguments ; il ne se lance pas tant que vous n'appuyez pas sur Enter. `pause` / `resume` / `stop` / `save` listent ensuite les identifiants d'exécution de cette session — un `/workflow stop` seul ne choisit aucune exécution.

```
/workflow review-changes --agent-budget 256 --effort high {"target":"origin/main...HEAD"}
/workflow review-changes {"target":"origin/main...HEAD","agent_budget":256,"effort":"high"}
/workflow runs
/workflow pause review-changes
/workflow resume review-changes
/workflow stop review-changes-2
/workflow save review-changes
```

`/workflow runs` ouvre le tableau de bord en direct **Exécutions de workflows** dans la TUI plein écran — les exécutions actives et conservées, et non un catalogue de définitions enregistrées. Chaque ligne affiche le nom d'affichage de l'exécution, sa phase, la liste de ses agents, sa progression et son résultat. Dans la vue détaillée d'une exécution, `p` met en pause, `r` reprend une pause ordinaire et `x` arrête. Les exécutions limitées par le budget ne peuvent pas être reprises sans argument : `r` renvoie le rejet du shell (relevez le plafond avec une reprise par le modèle ou l'outil qui passe un `agent_budget` plus élevé), tandis que `x` arrête toujours. `s` enregistre le script de l'exécution, mais il est masqué pour les workflows intégrés connus et les identifiants en doublon numérotés — pour ceux-là, choisissez un nouveau `meta.name` unique et enregistrez explicitement le script modifié. En mode minimal et dans les clients non TUI, `/workflow runs` affiche le même aperçu textuel que `/workflow` seul.

Les workflows de projet se trouvent dans `.grok/workflows/*.rhai` ; les workflows d'utilisateur se trouvent dans `~/.crok/workflows/*.rhai`. Une pause/reprise dans le même processus poursuit le script, les arguments et le plafond `agent_budget` d'origine, immuables, à partir des résultats d'appels à l'hôte déjà validés — pour itérer, modifiez la copie du script renvoyée et lancez-la comme une nouvelle exécution.

Une exécution limitée par le budget est différente : elle ne reprend que par une demande de reprise du modèle ou de l'outil qui fournit un `agent_budget` supérieur au nombre d'agents admis. Un `/workflow resume <name>` seul ne peut pas relever le plafond, il rejette donc les exécutions limitées par le budget. Les exécutions interrompues par un redémarrage du processus ne sont pas reprises du tout, car les effets externes n'ont pas d'identité stable d'un processus à l'autre. Et la reprise n'est pas exactement-une-fois : un effet externe dont le résultat n'avait pas été validé avant une pause dans le même processus peut s'exécuter de nouveau.

### `/workflows`

Ouvre la fenêtre modale des extensions sur l'onglet **Workflows** — un catalogue en simple consultation des workflows enregistrés que Crok a découverts (intégrés, de projet dans `.grok/workflows/` et d'utilisateur dans `~/.crok/workflows/`), avec la source, la description et le chemin de chaque entrée. Le même catalogue est présenté au modèle sous la liste des skills dans le préambule de la session. Lancez-en un avec `/workflow <name>` (ou sa propre commande slash), puis suivez-le dans `/workflow runs`.

---

## Autres

### `/theme`

Change le thème de couleurs. Alias : `/t`.

### `/feedback [message]`

Signale un problème ou envoie un commentaire. `/feedback` seul ouvre le formulaire de commentaires dans tous les modes, y compris `--minimal`. Son onglet **Rédiger** est une zone de rapport : `Enter` envoie, `Esc` ferme. Son onglet **Brouillons** (`Ctrl+Tab` pour changer) contient les rapports enregistrés pour plus tard — envois échoués et commentaires que l'agent a rédigés pour vous — et `Enter` en charge un dans Rédiger afin que vous puissiez le relire, choisir un type et l'envoyer. `/feedback <message>` envoie le message immédiatement, dans n'importe quel mode ; si l'envoi échoue, le message est enregistré dans Brouillons.

```
/feedback
/feedback Something isn't working correctly
```

### `/good`, `/not-so-well`, `/dont-show-again`

Répondent à la question de commentaire d'une ligne qui apparaît sous un tour terminé :

```
How was this response?  [ /good ]  [ /not-so-well ]  [ /dont-show-again ]
```

`/good` enregistre un pouce levé pour ce tour, `/not-so-well` (alias `/bad`, `/not_so_well`) un pouce
baissé, et `/dont-show-again` arrête la question et écrit `[features] feedback_prompt = false` dans
`config.toml`. Remettez-le à `true` pour faire revenir la question. La question est ignorée en mode
minimal, sur les terminaux très courts, et quand le tour a été annulé ou a échoué.

Le verdict est envoyé à Grafana Agent Observability et à la jauge `crok_feedback_rating` derrière
l'évaluation des commentaires.

### `/btw`

Envoie une remarque en aparté à l'agent sans interrompre la tâche en cours. En mode plein écran, la réponse s'ouvre dans un panneau ancré au-dessus de l'invite (`Up`/`Down`/`PageUp`/`PageDown` font défiler quand il a le focus, `Esc` le ferme et l'enregistre dans l'historique sous forme de bloc replié) ; en mode minimal (`--minimal`), `Esc` le ferme, une réponse terminée est enregistrée dans l'historique natif du terminal, et une réponse tardive à un panneau déjà fermé est abandonnée. La question annexe et sa réponse ne font pas partie du tour principal.

`/btw` peut aussi répondre aux questions sur Crok Build lui-même — commandes slash, raccourcis clavier, fournisseurs, configuration, contrôle à distance, usage d'appareils et guides pratiques — à l'aide de la référence d'aide intégrée de Crok et des guides extraits, sans appels d'outils.

`/btw` peut aussi apparaître en milieu de message : tout le message (sans le jeton) devient la question annexe et rien n'est envoyé au tour principal. Seule `/btw` fonctionne ainsi ; les autres commandes doivent commencer le message. Pour une question annexe sur plusieurs lignes, utilisez `Alt+Enter` (en SSH) ou `Shift+Enter`, un `\` final, ou `/ml`. Ne comptez pas sur `Cmd+Enter` : Apple Terminal insère un saut de ligne en local via CoreGraphics ; un `SUPER+Enter` reçu (Kitty) insère aussi un saut de ligne au lieu d'envoyer ; en SSH, Cmd n'arrive jamais et le raccourci envoie.

```
/btw also check the error handling
/btw what shortcut switches focus between scrollback and prompt?
fix the retry loop first. /btw what does WBC stand for?
```

### `/help`

Ouvre la palette de commandes avec recherche (le même navigateur que `Ctrl+P`, ou `?` depuis l'historique). Filtrez par nom de commande, alias, étiquette ou description pour exécuter des commandes slash, ouvrir l'aide-mémoire complet des **Raccourcis clavier** (`Ctrl+.` / `Ctrl+X`), parcourir les **Guides pratiques** (`/docs`) ou lancer le **Tutoriel** (`/tutorial`).

### `/mcps`

Ouvre la fenêtre modale de gestion des serveurs MCP.

### `/doctor`

Vérifie la session en cours à la recherche de problèmes de terminal, de presse-papiers, de couleur, de saisie, de notification et de sandbox. Doctor montre ce qu'il a trouvé et comment résoudre chaque problème. Exécutez `/doctor fix` pour lister les correctifs automatiques disponibles ; les autres constats incluent des étapes manuelles. `/terminal-setup`, `/terminal-check` et `/terminal-info` restent des alias.

### `/release-notes`

Affiche les notes de version de la version actuelle. Alias : `/changelog`.

### `/announcements hide | show`

Masque ou affiche la bannière d'annonce de la session. N'apparaît dans le menu que lorsque les annonces de session sont actives.

### `/docs`

Parcourt les Guides pratiques intégrés, ouvre la documentation Build en ligne, ou va directement à un guide par son titre. Alias : `/howto`, `/guides`.

```
/docs
/docs web
/docs Getting Started
```

- `/docs` seule (ou `/docs how-to`) ouvre le sélecteur des Guides pratiques.
- `/docs web` ouvre la documentation en ligne à l'adresse https://crok.chenli.dev/docs dans votre navigateur, dans la langue de l'interface : ces guides, traduits en English, 简体中文, 日本語, Español, Français et Deutsch, avec des captures d'écran.
- `/docs <title>` ouvre un guide précis par correspondance de titre insensible à la casse.

### `/tutorial`

Ouvre le tutoriel d'accueil : une courte liste de sujets (votre première invite, joindre du contexte, navigation, commandes slash, worktrees, mode plan, personnalisation, passer d'un autre outil d'agent) — chacun se lit en environ 30 secondes, `→` menant directement au sujet suivant. Rien ne s'affiche automatiquement — cette commande (ou la palette de commandes) est la porte d'entrée.

```
/tutorial
```

Alias : `/tour`, `/onboarding`

### `/import-claude`

Ouvre la fenêtre modale d'import Claude pour reprendre les paramètres de `~/.claude` : autorisations, variables d'environnement, serveurs MCP, hooks et chemins.

---

## Agents et personas

### `/config-agents`

Ouvre la fenêtre modale des agents pour voir et gérer les définitions d'agents, définir celle par défaut et changer l'agent actif. Alias : `/agents`.

À ne pas confondre avec l'[Agent Dashboard](23-dashboard.md) multi-sessions en direct (`/dashboard` / `Ctrl+\`).

### `/personas`

Crée, modifie et supprime des personas. Un sous-agent peut appliquer un persona pour façonner son comportement.

---

## Utilisation

### `/usage`

Affiche l'utilisation de la session. Alias : `/cost`.

```
/usage
```

Dans une session, cela ouvre la fenêtre modale d'utilisation avec les totaux de contexte et de jetons de cette session. Les totaux couvrent la session depuis son début : les tours antérieurs à un `/resume`, ou venant d'un autre client comme Crok Desktop, sont inclus.

Sa ligne de coût est celle que le fournisseur a rapportée quand il en rapporte une (xAI, OpenRouter). Tout autre fournisseur, abonnements compris, est tarifé au prix standard de l'API à l'usage du modèle, et la ligne indique `(estimated at standard API prices)`. Un modèle sans prix d'API connu laisse le coût à `not available`.

La barre d'état affiche les mêmes totaux au fil de leur évolution, à côté de l'indicateur de contexte : `↑1.2M ↓45K │ 83% cached │ 61 tok/s`. `↑` est chaque jeton d'invite envoyé pendant cette session et `↓` chaque jeton généré ; `cached` est la part de l'invite servie depuis le cache du fournisseur ; `tok/s` est la vitesse de sortie de la dernière réponse. Pendant qu'une réponse est diffusée, le nombre de jetons de sortie et une vitesse marquée `~` sont estimés à partir du texte reçu, et les chiffres du fournisseur les remplacent quand la réponse se termine. Un terminal étroit supprime d'abord la vitesse, puis le taux de cache. Le mode minimal affiche les mêmes chiffres dans la ligne sous l'invite, après l'utilisation du contexte.

Pour obtenir les totaux persistants de jetons et de coût par tour de n'importe quelle session locale, utilisez `crok usage <session-id> [turn]` depuis le shell. Voir [Gestion des sessions](17-sessions.md#the-crok-usage-subcommand).

Les commandes de compte xAI (`/login`, `/logout`, `/privacy` et la facturation `/usage manage`) ne sont pas disponibles ; connectez-vous à un fournisseur avec `crok login <provider>` (`openai-codex`, `openrouter`, `anthropic`, `deepseek`, `meta`, `glm` ou `glm-cn`) depuis le shell. Voir [Authentification](02-authentication.md).

---

## Configuration et interface

### `/settings`

Ouvre la fenêtre modale des paramètres pour voir et modifier la configuration de façon interactive. Alias : `/config`, `/preferences`, `/prefs`.

### `/timestamps`

Active ou désactive l'horodatage des messages.

### `/timeline`

Active ou désactive le rail de la chronologie des tours le long de l'historique. Plein écran uniquement.

### `/expand`

Développe ou réduit les blocs verbeux d'outils et de réflexion en mode minimal (mode minimal uniquement ; en plein écran, donnez le focus à l'historique avec `Tab` et appuyez sur `→`/`←`).

### `/voice`

Active ou désactive la dictée vocale dans l'invite (`Ctrl+Space` ou `F8` ; `Esc` ou `Enter` l'arrête, et `Enter` envoie aussi). Le comportement de capture (`toggle` ou `hold` sur les terminaux au protocole Kitty) suit `[ui] voice_capture_mode`. Affichée quand le mode vocal est activé.

### `/toggle-mouse-reporting`

Active ou désactive la capture de la souris par le terminal afin de pouvoir utiliser le copier-coller natif par glisser du terminal sans quitter la session. Nécessite `[ui] mouse_reporting_toggle = true` dans `~/.crok/config.toml`.

---

## Skills comme commandes slash

Tout skill activé avec `user-invocable: true` dans le frontmatter de son SKILL.md apparaît comme une commande slash. (Désactivez un skill via `/skills` et il cesse d'être annoncé.) Ainsi, un skill situé dans `~/.crok/skills/commit/SKILL.md` s'exécute comme suit :

```
/commit fix typo in README
```

Les skills des plugins fonctionnent de la même manière. Quand deux skills partagent un nom entre plusieurs portées, qualifiez-le :

```
/local:commit      # Project-scoped skill
/user:commit       # User-scoped skill
```

Les commandes intégrées gardent toujours le nom nu. Nommez un skill « compact » et `/compact` exécute toujours la commande intégrée — le skill reste disponible sous `/local:compact` (ou `/acme:compact` pour un plugin). Les deux apparaissent dans le menu slash : la commande intégrée porte l'étiquette `built-in` et le skill l'étiquette `skill · local` / `skill · acme`.

---

## Saisie semi-automatique

Le menu prend en charge la recherche approximative : commencez à taper après `/` pour filtrer. Chaque entrée affiche le nom de la commande, sa description, une indication d'argument quand elle en prend, et sa source (intégrée, portée du skill ou nom du plugin). Appuyez sur `Tab` ou `Enter` pour accepter la commande en surbrillance.
