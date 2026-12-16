# Agent Dashboard

L'Agent Dashboard liste chaque session de premier niveau de ce processus pager —
sessions locales et forks — regroupées par état. Depuis un seul écran, vous pouvez jeter un œil,
répondre, vous rattacher, épingler, renommer, arrêter ou envoyer une tâche à un nouvel agent. Les sous-agents ne sont pas
listés ; ils s'exécutent sous leur parent, qui indique déjà quand un travail est
en cours.

À ne pas confondre avec la fenêtre modale des agents (`/config-agents` / `/agents` — définitions et
personas), le sélecteur de sessions (`/resume` / `Ctrl+R`, conversations passées
sur le disque) ni l'interface des exécutions de workflows (`/workflow runs`).

---

## Ouvrir le tableau de bord

- **`crok dashboard`** — lance la TUI directement dans le tableau de bord.
- **`/dashboard`** (alias **`/agents-dashboard`**, **`/sessions`**) — l'ouvre
  depuis l'intérieur d'une session.
- **`Ctrl+\`** — même vue que la commande slash.

Masqué en mode minimal. Définissez `CROK_AGENT_DASHBOARD=0` ou
`[dashboard].enabled = false` pour le désactiver.

---

## Ce que vous voyez

```
  main ~/xai [Choose Ctrl+l]                    ◆ 2 awaiting │ ⋮ 1 working │ ◇ 1 idle

  + New Agent                                Open Previous /resume │ Worktree Ctrl+w

▌● reviewer · audit token flow    Awaiting your input            2m
 ● implementer · fix login bug    Running: cargo test           12m
 ⋅ refactor · feat/login          Responding…                   24m
 ○ housekeeping                   idle                           1h
 ● implementer · add login tests  8 tools · 1.2k tok            14m
╭─────────────────────────────────────────────────────────────────╮
│ ❯ Dispatch a new agent                                          │
╰─ dispatch ──────────────────────────────────────────────────────╯
 ↑/↓ select (peek) · Enter open · Ctrl+R rename · Ctrl+T pin · Ctrl+X stop · ? help · Esc new
```

L'**en-tête** indique où s'exécutera un nouvel agent — la branche git et le
répertoire de travail — avec, à droite, des pastilles de nombre par état (le même pictogramme
et la même couleur que les lignes, plus une étiquette). Cliquez sur l'emplacement
(ou appuyez sur `Ctrl+L`) pour **choisir** un autre répertoire ; `/cd <path>` fait
la même chose depuis la zone d'envoi.

La **ligne d'actions** en dessous contient `+ Nouvel agent` (la cible par défaut du curseur
quand aucune ligne n'est sélectionnée) et, à droite, `Sessions précédentes` (le sélecteur de
sessions ; tableau de bord d'espace de travail uniquement) et la **bascule de worktree**. `→` / `←`
déplacent le curseur le long de la ligne dans cet ordre, en s'arrêtant à chaque extrémité. Comme
toutes les flèches du tableau de bord, elles naviguent tant que la liste a le focus (`Tab`)
ou tant que la zone d'envoi est vide, et modifient le brouillon dès que vous avez saisi
quelque chose ; en mode recherche, la zone vide est encore la requête, elles modifient donc. En
mode vim, `l` / `h` font la même chose mais nécessitent que la liste ait le focus, et restent inertes en
mode recherche. `Enter` agit comme un clic sur l'élément ayant le focus — créer, ouvrir le
sélecteur ou basculer le mode worktree — et `Esc` revient à `+ Nouvel agent`. Les
mêmes actions sont toujours à un clic, à `/resume` ou à `Ctrl+W`. Avec le mode worktree activé dans un dépôt git, la ligne
affiche `+ Nouvel agent dans un worktree` / `Désactiver le worktree`, et le prochain envoi
crée l'agent dans un nouveau worktree git.

Chaque ligne est un agent de premier niveau. Triez par état (Attend une saisie → Au travail → Au repos →
Inactif → Terminé → Échec) pour que les lignes de même état restent ensemble, ou par répertoire de
travail (`Ctrl+G` bascule). **Inactif** désigne les sessions présentes uniquement dans la liste, appartenant
à d'autres processus pager que ce processus n'a pas chargées — du bruit de fond, donc
la section **démarre repliée** (dépliez avec `→` / clic).

Les lignes épinglées gardent leur ordre manuel dans les deux modes de regroupement. L'activité des agents
et les mises à jour récentes ne les déplacent pas ; `Shift+↑` / `Shift+↓` change leur ordre.

Pour que **Au repos** reste lisible, seuls les agents au repos les plus récents restent visibles —
les 8 plus frais, plus tout agent actif durant la dernière heure. Le reste se replie dans une
ligne **« N de plus »** au bas du groupe ; sélectionnez-la et appuyez sur `Enter` /
`→` (ou cliquez) pour déplier, `←` pour replier à nouveau. L'en-tête Au repos affiche toujours le
vrai total. Le repliage est suspendu tant qu'un filtre ou une recherche est actif.

Les icônes d'état correspondent à celles des autres listes de sessions de Crok Build :

- `⋅`/`:`/`⸬`/`⁙` — indicateur animé pour **Au travail**
- `●` — cercle plein pour **Attend une saisie**, **Terminé**, **Échec**,
  **Bloqué** (couleur : jaune / vert / rouge / ambre)
- `○` — cercle creux pour **Au repos** et **Inactif**

Une ligne reste **Au travail** tant qu'elle a un travail d'arrière-plan actif, même si son tour
est terminé — une tâche d'arrière-plan, un `monitor` ou un `/loop`
planifié actif. La ligne d'activité indique ce qui tourne encore (par exemple
`1 monitor · 2 loops still running`).

Il n'y a pas d'en-têtes de groupe en ligne ; l'ordre de tri garde les lignes de même état adjacentes,
et le point + la couleur de chaque ligne indiquent le groupe.

**Aperçu du tableau de bord** se trouve sous **Apparence** dans `/settings` (cherchez « aperçu »).
La liste gagne de la place quand vous désactivez l'aperçu et le panneau de réponse.
Avec l'aperçu désactivé, vous devez ouvrir une session pour répondre ou répondre aux demandes d'autorisation.
L'invite de nouvel agent reste disponible.
Le réglage est conservé d'un redémarrage à l'autre.
Vous pouvez le réactiver au même endroit.
`[ui] dashboard_preview = true` dans `config.toml` l'active aussi.

La zone d'envoi utilise le même habillage d'invite que la vue de l'agent. Appuyez sur
`Ctrl+/` pour la basculer en **mode recherche** : le préfixe `❯` devient un
`Search:` jaune et la frappe filtre la liste en direct au lieu d'envoyer une tâche.

---

## Raccourcis clavier

| Touche | Action |
| --- | --- |
| `↑` / `↓`, `j` / `k` | Naviguer entre les lignes et les titres de section (sélectionner une ligne ouvre l'aperçu) |
| `→` / `←` (sur un titre de section) | Déplier / replier la section (`l` / `h` en mode vim) |
| `Enter` (sur un titre de section) | Basculer la section repliée / dépliée |
| `Enter` (réponse vide) | Ouvrir l'agent sélectionné en plein écran (vue détaillée) |
| `Ctrl+S` | Envoyer la réponse de l'aperçu et ouvrir l'agent (ou envoyer une tâche et rattacher une nouvelle session) |
| `Shift+Enter` / `Alt+Enter` | Saut de ligne dans la zone de réponse / d'envoi |
| `1`–`9` | Répondre à une autorisation en attente / une question quand l'aperçu affiche des options |
| `Enter` (réponse saisie) | Envoyer / mettre en file la réponse à l'agent sélectionné |
| `/` | Un `/` littéral dans l'invite |
| `Ctrl+/` | Basculer le mode recherche (filtrage en direct des lignes) |
| `Ctrl+R` | Renommer la ligne sélectionnée |
| `Ctrl+T` | Épingler / désépingler |
| `Ctrl+G` | Basculer le regroupement (état ↔ répertoire) |
| `Ctrl+X` | Annuler un tour en cours, ou appuyer deux fois en 2 s pour supprimer définitivement |
| Survol + clic sur `[✗]` | Supprimer définitivement une ligne au repos/terminée (cliquer de nouveau pour confirmer) |
| `Shift+↑` / `Shift+↓` | Réordonner les lignes épinglées |
| `Esc` | Revenir en arrière : annuler la recherche → fermer l'aperçu → effacer le filtre → retirer le focus de la zone d'envoi → désélectionner la ligne → quitter. N'efface jamais un brouillon d'envoi saisi (`Ctrl+U` / `Ctrl+C` pour cela) |
| `Ctrl+\` | Revenir de la vue détaillée, ou quitter le tableau de bord |
| `Ctrl+.` (autre : `?`) | Aide-mémoire des raccourcis clavier. Le pied de page affiche `?` quand `Ctrl+.` ne peut pas être transmis. Un `?` seul ouvre l'aide quand la liste a le focus ou que le brouillon est vide |

Lors d'un regroupement par état, chaque groupe a un **titre de section** (par exemple
`Au travail`, `Au repos`) avec un marqueur `▸`/`▾`. Sélectionnez un titre et appuyez sur `→` /
`←` pour déplier ou replier (`l` / `h` en mode vim). Un clic bascule ; le survol
éclaircit. L'état replié est mémorisé tant que le tableau de bord reste ouvert.
**Inactif** démarre replié à chaque démarrage du pager ; le déplier reste valable
jusqu'à ce que vous quittiez.

Ouvrir une ligne affiche la conversation de l'agent dans la **vue détaillée**. La propre
ligne d'en-tête de la session fait le travail — pas de bandeau de titre supplémentaire : le nom de
l'agent la précède (`name │ main ~/xai` ; omis pour une session sans nom), et à
droite, après les pastilles habituelles, se trouvent `‹ 2/5 ›` (votre position parmi les
agents du tableau de bord ; masqué quand il n'y en a qu'un) et `[Dashboard]`. Les touches
vont à l'agent rattaché ; `Esc` / `Ctrl+\` (ou `[Dashboard]`) reviennent au
tableau de bord ; `‹` / `›` font défiler les agents. La barre des raccourcis affiche
`Ctrl+\: back to dashboard`. Piège : `Esc` ne fait que revenir ; `/exit` dans
l'agent ferme la session (notification du tableau de bord : « Session fermée »).

Toute session pour laquelle le tableau de bord est activé affiche `[Dashboard]` dans son en-tête,
pas seulement celles ouvertes depuis le tableau de bord ; cliquer dessus équivaut à `Ctrl+\`.
Désactiver le tableau de bord (voir le haut de cette page) supprime aussi le bouton.

`Ctrl+X` dans la vue détaillée dépend de l'état. Tant qu'un **tour est en cours**,
il annule le tour (comme `Ctrl+C`, y compris l'invite de conservation des sous-agents)
et ne ferme jamais la session. Sinon — **au repos**, une commande slash en
cours ou une annulation encore en attente — `Ctrl+X` arme une confirmation : appuyez de nouveau
dans les 2 secondes pour fermer la session et revenir au tableau de bord. Toute autre
touche annule la confirmation ; un tour qui démarre dans cet intervalle transforme
l'appui confirmé en annulation. (Si `Ctrl+X` est aussi le raccourci de l'aide-mémoire
sur votre terminal, utilisez `Ctrl+.` dans la vue détaillée.)

Voir [Raccourcis clavier](03-keyboard-shortcuts.md#agent-dashboard).

---

## Terminer ou fermer une session

Il n'existe **aucune** commande « marquer comme terminée ». L'état d'une ligne est déduit de l'agent :

- **Terminé** / **Échec** quand le travail se termine de lui-même (tour fini et aucune
  tâche d'arrière-plan / aucun monitor / aucun `/loop` encore en cours).
- **`Ctrl+X` une fois** pendant qu'un tour s'exécute annule le tour.
- **`Ctrl+X` deux fois** (en 2 s) **supprime définitivement** la session
  (comme `/delete`). Survolez une ligne au repos/terminée pour remplacer l'ancienneté par `[✗]` et
  cliquez deux fois pour confirmer.
- Dans la vue détaillée, `/exit` ferme aussi la session (Esc ne fait que revenir).
  `/delete` dans un agent rattaché efface cette session et revient au
  tableau de bord.

Il n'y a pas d'indicateur manuel de fin. Utilisez `/exit` pour quitter une session sans
supprimer l'historique.

---

## Zone d'envoi

La zone de texte du bas **crée toujours une nouvelle session**. Une ligne sélectionnée est le
curseur de navigation, pas une cible de réponse — ouvrez un agent pour lui parler.

- Texte libre → nouvelle session de premier niveau initialisée avec l'invite. Le texte n'est jamais
  traité comme un filtre (même s'il commence par `/`, `s:`, `a:` ou `#`) ;
  le filtrage se fait dans le mode recherche `Ctrl+/`. Un `/` en tête exécute une commande
  slash globale du pager.
- Saisie vide → ouvre la ligne sélectionnée, ou crée un nouvel agent quand
  `+ Nouvel agent` a le focus.

`/usage` ouvre la fenêtre modale d'utilisation par-dessus le tableau de bord. Le tableau de bord n'a pas de
session ; l'onglet **Limite d'utilisation** affiche donc l'allocation de votre compte tandis que les
deux onglets de session indiquent « Aucune session active » ; ouvrez un agent pour obtenir son contexte et
ses totaux de jetons (`/context` et `/session-info` ne fonctionnent que dans une session).
`Esc` ou `[✗]` la ferme.

`Ctrl+S` après la saisie envoie la tâche **et** rattache ; un simple `Enter` reste sur le
tableau de bord pour que vous puissiez envoyer plusieurs sessions. `Shift+Enter` / `Alt+Enter`
insèrent un saut de ligne ; la zone grandit avec le brouillon (jusqu'à une limite, puis défile).

Les invites vides ou ne contenant que des espaces sont ignorées. Les invites de plus de 64 KiB sont
rejetées avec une notification.

### Focus : barre de saisie ↔ liste de vue d'ensemble (`Tab`)

Deux zones de focus : la **zone d'envoi** et la **liste de vue d'ensemble**. `Tab`
bascule de l'une à l'autre ; la saisie inactive atténue sa bordure et masque son curseur.

À l'ouverture, le focus va par défaut à la **liste de vue d'ensemble** quand au moins un agent
existe (de sorte que `↑`/`↓` / `j`/`k` en vim naviguent aussitôt). Avec **aucun** agent,
le focus reste sur la **zone d'envoi**. Dans les deux cas, le curseur démarre sur
`+ Nouvel agent` (aucune ligne d'agent présélectionnée).

- **Saisie ayant le focus** : tapez une invite de nouvelle session. Invite vide : `↑`/`↓`
  naviguent entre les lignes ; non vide : elles déplacent le curseur de saisie. `Esc` retire le focus
  vers la liste (brouillon conservé).
- **Vue d'ensemble ayant le focus** : `↑`/`↓` (et `j`/`k` en vim) se déplacent entre les lignes. `Enter`
  ouvre l'agent en surbrillance (sur `+ Nouvel agent`, envoie un brouillon saisi ou
  crée une nouvelle session). `Esc` reste sur la liste et revient en arrière — efface le
  filtre, puis désélectionne (→ `+ Nouvel agent`), puis quitte. `Tab`, `i` (vim) ou
  toute touche imprimable rend le focus à la saisie.

---

## Panneau d'aperçu

Sélectionner une ligne d'agent affiche le **panneau d'aperçu** à la place de la zone d'envoi.
Sans ligne sélectionnée (`+ Nouvel agent`, ou après `Esc`), la zone d'envoi
revient. Sélectionnez une ligne pour parler à un agent existant ; désélectionnez pour en démarrer
un nouveau.

De haut en bas : l'en-tête (**type de la dernière réponse** — `Réflexion` / `A réfléchi` /
`Réponse` / `Modifier` / `Lire` / `Bash` / … — et **heure**), la réponse la plus récente
(retour à la ligne automatique, jusqu'à ~3 lignes ; `…` quand elle est tronquée), et une
zone `❯ reply` en direct.

Le **modèle** de l'agent sélectionné et, en mode toujours approuver (yolo), un
indicateur **`always-approve`** se trouvent sur la bordure inférieure du panneau (même emplacement de badge que
la zone d'envoi), y compris pendant la réponse à des questions. Les lignes de la liste ne
répètent plus les badges de modèle ou d'always-approve.

**`Shift+Tab` fait défiler le mode de l'agent en aperçu** (Normal → Plan → Examen automatique
(si activé) → Toujours approuver → Normal) sur l'agent **en direct**. Dans la zone d'envoi,
Shift+Tab ne prépare le mode que pour le *prochain* agent.

Contrairement à l'envoi (nouvelles sessions uniquement), la réponse de l'aperçu **parle à l'agent
sélectionné** :

- **Tapez dans `❯ reply`, puis `Enter`** pour envoyer. Les agents au repos démarrent aussitôt ;
  les agents occupés **mettent le message en file** (comme l'invite de la vue de l'agent). `Ctrl+S`
  répond et ouvre la vue détaillée ; `Shift+Enter` / `Alt+Enter` insèrent un
  saut de ligne (la réponse grandit avec le brouillon).
- Réponse vide + `Enter` ouvre l'agent.
- **`↑`/`↓` déplacent le curseur de saisie** dès que la réponse a du contenu. Tant qu'elle est vide (ou
  sans focus via `Tab`), `↑`/`↓` **changent l'agent sélectionné** — le panneau
  suit, et un brouillon à moitié saisi est effacé pour qu'il ne puisse pas atterrir chez le mauvais
  agent. (`Tab` vers la liste pour naviguer pendant qu'un brouillon est dans la réponse.)
- **`Esc` désélectionne** : efface d'abord une réponse saisie, puis désélectionne et donne le focus à
  `+ Nouvel agent`.
- **`Tab`** bascule le focus entre la réponse et la liste des lignes ; une touche imprimable
  redonne le focus à la réponse.
- Éditeur d'invite complet (le même que pour l'envoi / l'invite de l'agent) : pastilles de collage
  multiligne, sélection à la souris, navigation par mot, `Ctrl+A`/`Ctrl+E`, `Alt+Backspace`,
  `Ctrl+W`/`Ctrl+U`/`Ctrl+K`, annuler, sélection par Shift+flèche, collage en ligne
  `Ctrl+Shift+V`. **`@`** ouvre le sélecteur de fichiers ancré dans le répertoire de travail de **l'agent
  en aperçu** ; la liste déroulante flotte au-dessus du panneau. Les raccourcis du tableau de bord
  (`Ctrl+X` arrêter, `Ctrl+T` épingler, `Shift+↑/↓` réordonner, …) restent prioritaires tant que le
  panneau est ouvert.
- Question d'**autorisation / d'outil ask** en attente : `❯ reply` se masque ; la liste d'options
  s'affiche à la place. **`↑`/`↓` mettent en surbrillance**, **`Enter` répond**, **`1`–`9`** répondent
  directement. Les options de texte libre **Non / rejeter** et **Autre** de l'outil ask acceptent une
  réponse saisie sur la ligne de texte libre. Les formulaires Ask à plusieurs questions se parcourent une à une
  (`(i/N)`) ; les formulaires à choix multiples nécessitent la vue propre de l'agent.

Sur des terminaux très courts, le panneau peut ne pas tenir ; la zone d'envoi reste même
avec une ligne sélectionnée.

---

## Recherche / filtre (`Ctrl+/`)

`Ctrl+/` bascule le mode recherche, de sorte que la frappe normale envoie toujours une tâche. Le préfixe
passe de `❯` à un `Search:` jaune ; chaque frappe filtre la liste en direct.

- `Enter` — confirmer : conserve le filtre et revient à l'invite d'envoi.
- `Esc` ou `Ctrl+/` — annuler : efface le filtre et quitte la recherche.
- `↑` / `↓` — naviguer dans les lignes filtrées.

Préfixes (uniquement dans le mode recherche) :

- `a:<name>` — étiquette d'agent (sous-chaîne insensible à la casse ; persona / rôle).
- `s:<state>` — état de la ligne : `working`, `idle`, `completed`, `failed`,
  `needs-input`, `blocked` et synonymes (`busy`/`running`/`done`/etc.).
- `#<text>` — correspondance de sous-chaîne sur `#<text>` (`#` littéral dans les étiquettes).
- tout le reste — sous-chaîne sur l'étiquette + le répertoire de travail.

---

## Persistance

Préférences par utilisateur sous `[dashboard]` dans `~/.crok/config.toml` :

```toml
[dashboard]
enabled = true
grouping = "state"   # or "directory"
pinned   = ["top:<session_id>"]
reorder  = ["top:<session_id>"]
```

Les entrées pinned/reorder utilisent l'**ID de session** (et non un emplacement d'agent propre à un processus), de sorte
qu'elles survivent aux redémarrages.
