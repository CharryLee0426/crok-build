# Raccourcis clavier

Référence des raccourcis clavier de la TUI de Crok Build. Les raccourcis sont intégrés et ne peuvent pas être remappés pour le moment.

---

## Modes de saisie

Crok propose deux modes de saisie qui déterminent comment vous naviguez dans le scrollback :

- **Mode simple** (par défaut) : les touches fléchées pour naviguer, `Shift+Arrow` pour naviguer de tour en tour, `Space` pour donner le focus au prompt, et toute touche de lettre donne automatiquement le focus au prompt.
- **Mode Vim** (optionnel) : `j`/`k` pour naviguer, `H`/`L` pour naviguer de tour sélectionné en tour sélectionné, `J`/`K` pour sauter aux tours en haut de la zone visible (comme les flèches de la timeline), `h`/`l` pour replier, `e`/`E` pour déplier/replier, et `i`/`Tab`/`Space` pour donner le focus au prompt.

Le mode simple est actif par défaut. Pour passer en mode Vim, définissez `vim_mode = true` sous `[ui]` dans `~/.crok/config.toml`, ou basculez à l'exécution avec `/vim-mode`. Voir [Configuration](05-configuration.md) pour plus de détails.

Les tableaux ci-dessous documentent les raccourcis des deux modes. La colonne « Touche » indique le raccourci du mode Vim, et la colonne « Touche alt. » l'équivalent en mode simple (touches fléchées, etc.).

> **Mode Vim requis** : les raccourcis à une seule lettre et `Shift+lettre` dans le
> contexte **Scrollback** (`j/k`, `h/l`, `g/G`, `L/H`, `y/Y`, `o/O`, `r`,
> `x`, `e/E`, et l'alternative `i` du mode insertion) nécessitent `[ui].vim_mode = true`
> dans `~/.crok/config.toml` (ou `/vim-mode` pour basculer). Les touches fléchées, `Tab`,
> `Esc`, `Space`, `PageUp/Down` et tous les raccourcis `Ctrl+lettre` fonctionnent
> dans les deux modes.

---

## Navigation (focus sur le scrollback)

Déplacez-vous dans les entrées de conversation du volet scrollback.

| Touche | Touche alt. | Action |
|-----|---------|--------|
| `j` | `Down` | Sélectionner l'entrée suivante |
| `k` | `Up` | Sélectionner l'entrée précédente |
| `⇧L` | `Shift+Right` | Aller au tour suivant (prompt de l'utilisateur) |
| `⇧H` | `Shift+Left` | Aller au tour précédent (prompt de l'utilisateur) |
| `⇧J` | | Aller au tour suivant en haut de la zone visible |
| `⇧K` | | Aller au tour précédent en haut de la zone visible |
| `g` | | Aller en haut du scrollback |
| `⇧G` | | Aller en bas du scrollback |
| `Ctrl+K` | | Défiler d'une ligne vers le haut (sans changer la sélection) |
| `Ctrl+J` | | Défiler d'une ligne vers le bas (sans changer la sélection) |
| `PageUp` | | Défiler d'une page vers le haut (la sélection passe en haut de la zone visible) |
| `PageDown` | | Défiler d'une page vers le bas (la sélection passe en bas de la zone visible) |
| `Ctrl+U` | | Défiler d'une demi-page vers le haut |
| `Ctrl+D` (`Shift+D` dans VSCode) | | Défiler d'une demi-page vers le bas |

`PageUp` et `PageDown` font aussi défiler la conversation lorsque le prompt ordinaire
a le focus, sans déplacer le focus ni modifier le brouillon. Un historique de prompts actif, une recherche de fichier `@`, un menu slash ou une liste de complétion
garde ces touches pour sa propre navigation.

---

## Affichage (focus sur le scrollback)

Contrôlez la façon dont les entrées s'affichent dans le scrollback.

| Touche | Touche alt. | Action |
|-----|---------|--------|
| `h` | `Left` | Replier l'entrée sélectionnée |
| `l` | `Right` | Déplier l'entrée sélectionnée |
| `e` | | Basculer le repli de l'entrée sélectionnée |
| `⇧E` | | Tout déplier / tout replier |
| `Ctrl+E` | | Déplier/replier tous les blocs de réflexion |
| `r` | | Basculer l'affichage Markdown brut de l'entrée sélectionnée |

Définir `respect_manual_folds = true` sous `[scrollback.scroll]` dans
`pager.toml` (optionnel, désactivé par défaut — voir
[Configuration](05-configuration.md)) épingle un bloc replié à la main :
les mises à jour en streaming et les événements de fin (par exemple la fin d'un bloc de réflexion)
le laissent tel quel au lieu de le réinitialiser, et déplier un bloc pendant que
le défilement automatique suit la fin arrête ce suivi pour que vous puissiez lire ; reprenez
avec `⇧G`, `j` sur la dernière entrée, en défilant au-delà du bas, ou en envoyant un nouveau
prompt. `⇧E` supprime toutes les épingles, et `Ctrl+E` supprime celles des blocs de réflexion.

### Contenu d'un bloc

| Touche | Action |
|-----|--------|
| `y` | Copier le contenu du bloc dans le presse-papiers |
| `⇧Y` | Copier les métadonnées du bloc (par ex. la commande shell) dans le presse-papiers |
| `Enter` | Ouvrir le contenu du bloc dans la visionneuse plein écran |
| `Ctrl+F` | Ouvrir le contenu du bloc dans la visionneuse plein écran (raccourci alternatif) |

---

## Focus

Basculez entre la saisie du prompt et le volet scrollback.

| Touche | Touche alt. | Contexte | Action |
|-----|---------|---------|--------|
| `Tab` | `Space` (et `i` en mode Vim) | Focus sur le scrollback | Donner le focus à la saisie du prompt |
| `Tab` | | Focus sur le prompt | Donner le focus au scrollback (modes de scrollback simple et Vim) |
| `Tab` | `Shift+Tab` (vers l'arrière) | Une carte bloquante a le focus (question, demande de permission, panneau d'annulation du tour) | Parcourir les lignes de cette carte, en bouclant aux extrémités. Le focus reste dans la carte |
| `Tab` | `Space` (et `i` en mode Vim) | Focus sur le scrollback avec une carte mise de côté | Rendre le clavier à la carte (l'indication de focus de la barre la nomme) |
| `Enter` | | Focus sur le prompt | Envoyer le prompt en cours |

**Esc n'est pas une touche de focus.** Il suit la sémantique d'effacement / de retour en arrière ci-dessous, et il n'annule jamais un tour en cours (`Ctrl+C` le fait). Rien dans le comportement d'Esc ne dépend de `[ui].vim_mode` (navigation du scrollback) ni de `[ui].simple_mode` (éditeur de prompt). Les superpositions, les modales, les listes déroulantes slash/fichiers, la voix, la recherche et la sélection captent Esc en premier.

## Cartes bloquantes

Quatre éléments bloquent l'agent en attendant votre réponse et prennent le contrôle du clavier
tant qu'ils sont ouverts : la **carte de question** (`ask_user_question`), la **carte
d'élicitation MCP** (`x.ai/mcp/elicit`), la **demande de permission** et le
**panneau d'annulation du tour**. Quand plusieurs sont ouverts, la demande de permission a
le clavier en premier, puis le panneau d'annulation du tour, puis la question, puis l'élicitation —
et la barre de raccourcis affiche toujours les touches de celle qui les reçoit.

Elles partagent un même contrat :

- `Tab` / `Shift+Tab` parcourent les lignes de la carte et bouclent aux deux extrémités. Ils ne
  sortent jamais le focus de la carte, si bien que le curseur est toujours à un endroit visible.
- `Esc` recule d'un cran à la fois : il efface d'abord tout ce que la carte a
  en attente, et ne la quitte que lorsqu'il n'y a plus rien à effacer.
  La destination de la sortie est la seule chose qui diffère d'une carte à l'autre — la carte de question
  et la demande de permission déposent le clavier dans le scrollback pour que vous puissiez
  remonter lire le contexte (la carte reste affichée), tandis que
  « continuer l'exécution » du panneau d'annulation ferme le panneau et laisse le
  tour (et les sous-agents éventuels) en cours d'exécution. Enter ou `1`–`4` choisissent toujours une
  option d'annulation avec sous-agents.
- Quand le clavier est déposé, la barre de raccourcis affiche les touches propres au scrollback,
  et son indication de focus nomme la carte plutôt que le prompt : `Tab/Space:
  question`. Cette indication est épinglée, si bien qu'une barre étroite ne peut jamais supprimer l'unique
  chemin de retour.
- Dans la superposition de session du dashboard, il y a un cran de plus : une fois le
  clavier déposé, le `Esc` suivant revient au dashboard en laissant la carte
  en attente. (`Ctrl+\` quitte toujours depuis n'importe quel état.)

### Carte d'élicitation MCP (`x.ai/mcp/elicit`)

Affichée lorsqu'un serveur MCP demande une saisie à l'utilisateur (champs de formulaire ou consentement par URL).
Le titre inclut toujours le nom du serveur MCP.

| Touche | Action |
|-----|--------|
| `↑` / `↓`, `j` / `k`, `Tab` | Passer d'un champ / d'une action à l'autre |
| `Space` / `Enter` sur un champ | Modifier le texte, ou basculer un booléen / une énumération |
| `←` / `→` sur les actions | Accepter ou refuser |
| `Enter` sur Accepter | Envoyer (le formulaire est d'abord validé ; une URL ouvre le navigateur) |
| `d` / Refuser | Refuser la demande |
| `Esc` | Reculer : quitte d'abord l'édition de texte, puis dépose le focus dans le scrollback (`Tab` le rend). Il ne ferme la carte que pendant l'attente d'une URL acceptée |
| `Ctrl+C` | Annuler la demande |
| `o` | Rouvrir l'URL en attendant la fin |

### Carte de question (`ask_user_question`)

| Touche | Action |
|-----|--------|
| `↑` / `↓`, `j` / `k` | Passer d'une réponse à l'autre (bloqué aux extrémités) |
| `Tab` / `Shift+Tab` | Parcourir en boucle les réponses de cette question — après la dernière réponse, retour à la première. Cela ne vous emmène jamais dans une autre question |
| `←` / `→`, `h` / `l`, `[` / `]` | Question précédente / suivante |
| `1`–`9`, `a`–`f` | Choisir directement cette réponse |
| `z` | Aller à la ligne de texte libre et commencer à saisir |
| `Space` | Basculer la réponse ciblée (sélection multiple), ou commencer à saisir sur la ligne de texte libre |
| `Enter` | Sélectionner et avancer, envoyer à la dernière question, ou modifier la ligne de texte libre |
| `Esc` | Désélectionner la réponse de cette question ; sans rien de sélectionné, déposer le focus dans le scrollback (`Tab` le rend). Sur la *première* question dans la superposition de session du dashboard, il revient au dashboard — depuis une question suivante, `←` reste le moyen de revenir en arrière, donc le dépôt passe en premier et le `Esc` suivant quitte. La barre de raccourcis nomme le cran actif |
| `y` | Copier la réponse ciblée |
| `Shift+X` | Ignorer la question (l'agent continue sans réponse) |
| `Ctrl+F` | Afficher la carte en plein écran |

Le formulaire `/feedback` est la seule exception à ce tableau : sa zone de rapport n'a
aucune réponse à parcourir, il a donc ses propres touches (ci-dessous).

Pendant la saisie d'une réponse en texte libre, `Enter` envoie et `Esc` revient aux
lignes de réponse ; toutes les autres touches vont au champ de texte.

### Formulaire `/feedback`

| Touche | Action |
|-----|--------|
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Basculer entre les onglets Écrire et Brouillons |
| `Esc` | Fermer le formulaire (une ligne d'étiquette ciblée ou une confirmation ouverte est fermée d'abord) |

Onglet Écrire :

| Touche | Action |
|-----|--------|
| `Enter` | Envoyer le rapport |
| `Tab` | Donner le focus aux lignes d'étiquettes type/tâche/échec (affichées lorsqu'un brouillon les fournit) ; `Tab` à nouveau revient à la zone de rapport |
| `←` / `→` | Choisir une valeur sur la ligne d'étiquette ciblée |

Onglet Brouillons :

| Touche | Action |
|-----|--------|
| `↑` / `↓`, `j` / `k` | Sélectionner un brouillon enregistré |
| `Enter` | Charger le brouillon sélectionné dans Écrire |
| `d` | Supprimer le brouillon sélectionné (confirmer avec `y`) |
| `/` | Rechercher dans les brouillons |

Lorsqu'un envoi de trace peut être proposé, `Enter` sur le rapport affiche d'abord une question
d'envoi (`↑`/`↓` pour choisir, `Enter` envoie avec votre choix, `Esc` ignore
l'envoi et envoie quand même le rapport).

### Demande de permission

| Touche | Action |
|-----|--------|
| `↑` / `↓`, `j` / `k` | Passer d'une option à l'autre (bloqué aux extrémités) |
| `Tab` / `Shift+Tab` | Parcourir les options en boucle |
| `1`–`9` | Choisir directement cette option |
| `Enter` | Choisir l'option ciblée |
| `←` / `→` | Élargir / restreindre la portée que mémoriserait une réponse « toujours » |
| `e` | Modifier à la main le motif d'autorisation permanente (demandes bash) |
| `Ctrl+F` | Développer / réduire les arguments complets |
| `Ctrl+O` | Activer le mode d'approbation permanente |
| `Esc` | Déposer le focus dans le scrollback (`Tab` le rend). Il ne répond jamais à la demande et ne la ferme jamais |
| `Ctrl+C` | Annuler la demande |

Saisir du texte sur la ligne « Non » commence plutôt un message pour l'agent ; `Enter`
l'envoie et `Esc` revient aux options.

### Panneau d'annulation du tour

| Touche | Action |
|-----|--------|
| `↑` / `↓`, `j` / `k`, `Tab` / `Shift+Tab` | Passer d'un choix à l'autre |
| `1`–`4`, `Enter` | Confirmer ce choix |
| `Esc` | Laisser tout continuer à s'exécuter. Cela résout le panneau, donc ce n'est jamais une impasse et il n'y a jamais besoin de déposer le focus |

## Escape

| État | Geste | Effet |
|--------|---------|--------|
| Tour en cours (tous modes et volets) | `Esc` | N'annule **pas**. Affiche un toast « Press Ctrl+c to cancel the turn » ; le brouillon reste intact. Utilisez `Ctrl+C` (ou la palette / d'autres points d'annulation). |
| Tour en cours d'annulation | `Esc` | Sans effet (ignoré). `Ctrl+C` dans cet état escalade vers la fermeture de l'app. |
| Au repos + prompt non vide (texte ou pastilles d'image), **focus sur le prompt** | **2× `Esc` en moins de 800 ms** | Efface le prompt ; le brouillon effacé est mis de côté (`Ctrl+S`, `Alt+S` ou `Ctrl+Z` pressé juste après l'effacement le restaure, images comprises). Le premier appui affiche « press again to clear ». |
| Au repos + prompt vide + messages de conversation, **focus sur le prompt ou le scrollback** | **2× `Esc` en moins de 800 ms** | Ouvre le sélecteur de retour en arrière (comme `/rewind`). Le premier appui est silencieux (pas de toast). |
| Au repos + vide + aucun message, **ou focus sur le scrollback avec un brouillon / un composer en mode (`!` `#`) / une superposition en attente de saisie / une recherche d'historique ouverte** | `Esc` | Sans effet (ignoré ; ne donne pas le focus au scrollback). L'effacement ne concerne que le volet du prompt ; le retour en arrière exige un composer vide en mode Normal, aucune superposition en attente et aucune recherche d'historique ouverte. Lire le scrollback ne modifie jamais votre brouillon, le mode de votre composer, une question en attente de réponse ni une recherche en cours. |

**Délai de grâce d'Esc en cours de tour :** pendant environ une seconde après un Esc en cours de tour, l'armement du retour en arrière au repos reste supprimé — marteler Esc sur un tour qui se termine ne peut donc pas ouvrir silencieusement le sélecteur de retour en arrière. Seul l'armement du retour en arrière est retenu ; tous les autres comportements d'Esc restent inchangés.

**Steal-Esc (s'exécute avant l'indication en cours de tour et l'effacement / le retour en arrière) :** superpositions, modales, listes déroulantes slash/fichiers/complétion, recherche d'historique, recherche dans le scrollback, sélection de texte, surbrillance de lien, voix, et **sortie du mode Bash / Remember** lorsque le prompt est vide (Esc quitte le mode `!` / `#` et revient au prompt normal, même pendant l'exécution d'un tour). Un `/feedback` seul ouvre le formulaire de commentaires ; Esc le ferme.

**Ctrl+C contre Esc :** avec un brouillon non vide pendant l'exécution d'un tour, Ctrl+C efface le brouillon et garde le tour ; un second Ctrl+C sur un prompt vide annule. Esc n'annule jamais : en cours de tour, il vous renvoie seulement vers Ctrl+C et laisse le brouillon tranquille. Au repos, avec un prompt non vide, Ctrl+C efface en un appui ; Esc en demande deux en moins de 800 ms. Les deux effacements ne laissent pas la même chose derrière eux : `Esc Esc` met le brouillon de côté, donc `Ctrl+S` (ou `Ctrl+Z` pressé juste après) le ramène, tandis que `Ctrl+C` le jette (`Ctrl+Z` annule quand même cet effacement, texte uniquement).

---

## Niveau agent

Actions qui affectent la session de l'agent, disponibles depuis l'écran de l'agent.

| Touche | Contexte | Action |
|-----|---------|--------|
| `Ctrl+P` | Écran de l'agent | Ouvrir la palette de commandes |
| `?` (Shift+/) | Écran de l'agent | Ouvrir la palette de commandes (raccourci alternatif) |
| `Ctrl+M` | Écran de l'agent | Ouvrir le sélecteur de modèle / changer de modèle |
| `Ctrl+M` | Focus sur le prompt | Basculer le mode de saisie multiligne |
| `Ctrl+C` | Écran de l'agent | Annuler le tour en cours (ou d'abord effacer un brouillon non vide ; voir le tableau Escape) |
| `Ctrl+O` | Écran de l'agent | Basculer le mode d'approbation permanente (YOLO) |
| `Ctrl+R` | Écran de l'agent | Ouvrir le sélecteur de session (reprendre une session précédente, comme `/resume`) |
| `Ctrl+;` (alt : `Ctrl+'`) | Écran de l'agent | Basculer le volet de la file de prompts (lorsqu'elle n'est pas vide). Famille VS Code sur **macOS local** uniquement : principal **`Ctrl+4`** (`;` / `'` restent des alternatives). SSH et non-Mac gardent **`Ctrl+;`** / **`Ctrl+'`**. |
| `Shift+Tab` | Focus sur le prompt | Parcourir les modes (Normal → Plan → Auto-review (si activé) → Always-approve) |
| `Ctrl+B` | Écran de l'agent | Envoyer la commande au premier plan en cours d'exécution en arrière-plan |
| `Ctrl+T` | Écran de l'agent | Basculer le volet des todos |
| `Ctrl+G` | Écran de l'agent (TUI complète) | Basculer le volet des tâches |
| `Ctrl+G` | Composer ordinaire (mode minimal) | Modifier le brouillon actuel dans un éditeur externe sans l'envoyer. Si le terminal réserve ce raccourci, choisissez **Edit Prompt in External Editor** dans la palette de commandes. |
| `Ctrl+L` | Écran de l'agent | Ouvrir la modale des extensions (**hors famille VS Code uniquement** ; dans VS Code / Cursor / Windsurf / Zed, `Ctrl+L` sert à **interjecter** en cours de tour et les extensions s'ouvrent via `/plugins` / `/hooks`) |
| `↑` | Focus sur le prompt (prompt vide, mode de saisie normal) | Avec des prompts en file d'attente, déplace le focus dans le volet de la file avec la dernière ligne en surbrillance (`e` la modifie, `Enter` l'envoie tout de suite). Sinon, ouvre le panneau d'historique avec votre dernier prompt rempli ; `↑`/`↓` parcourent les entrées (chacune arrive dans la saisie), `↓` sur la plus récente ferme le panneau, et saisir du texte modifie le prompt rappelé sur place. Les commandes shell `!` rappelées retournent en mode shell. `↓` n'ouvre jamais l'historique. |
| `Ctrl+S` (alt : `Alt+S`) | Focus sur le prompt | Mettre de côté / reprendre le brouillon, à la manière de `git stash`. Avec du texte ou des images dans le composer : le met de côté et repart de zéro. Sur un composer vide : restaure la mise de côté la plus récente (images et mode shell `!` compris). Après la restauration, le curseur est à la fin du brouillon restauré. `Ctrl+Z` pressé juste après la mise de côté la restaure aussi (toute autre touche saisie dans le prompt désarme cela). Un brouillon mis de côté par ce raccourci est aussi **restauré automatiquement après l'envoi de votre prompt suivant** (un brouillon effacé par un double Esc reste de côté, puisque ce geste est un abandon). Un seul brouillon à la fois : une nouvelle mise de côté remplace l'ancienne. |
| `!` | Focus sur le prompt | Entrer en mode shell (tapez `!` sur un prompt vide) |
| `Ctrl+.` (alt : `Ctrl+X`) | Écran de l'agent | Ouvrir l'aide des raccourcis clavier |
| `F2` (alt : `Ctrl+,` / `Cmd+,`) | Écran de l'agent | Ouvrir la modale des réglages |

**Remarque :** tant qu'une **vue plein écran de sous-agent** est ouverte, le composer est masqué. Les raccourcis réservés à la racine (`Ctrl+P`, `Ctrl+M`, `Ctrl+R`, `Ctrl+O`, `Ctrl+B`, réglages, extensions, Shift+Tab) ne font rien. `Ctrl+C` annule le tour **de l'enfant**. `q` / `Esc` ferme la vue. `Ctrl+Q` quitte toujours (`Ctrl+D` dans la famille VS Code). Voir [Afficher les sous-agents dans la TUI](16-subagents.md#fullscreen-framed-view-the-child-transcript).

**Remarque :** `Ctrl+M` dépend du contexte. Lorsque le prompt a le focus, il bascule le mode de saisie multiligne. Sinon, il ouvre le sélecteur de modèle.

**Remarque :** tant qu'un brouillon est mis de côté, la bordure supérieure du prompt affiche `Stashed` (à côté du titre `/rename`, si vous en avez défini un). Le mode minimal ne dessine pas de bordure ; il affiche donc une ligne dans le scrollback à chaque mise de côté ou restauration. La mise de côté vit uniquement en mémoire : elle disparaît quand vous quittez, et elle ne suit pas une session reprise. Une nouvelle mise de côté remplace l'ancienne ; le brouillon remplacé est abandonné.

**Remarque :** l'édition externe fonctionne dans tous les modes de rendu : le mode minimal lie `Ctrl+G`, et la TUI complète utilise `/edit-prompt` ou la palette de commandes. Crok résout `$VISUAL`, puis `$EDITOR`, puis `vi`. Les valeurs peuvent inclure des arguments entre guillemets. L'enregistrement ne remplace que le brouillon (le saut de ligne final que les éditeurs ajoutent à l'enregistrement est retiré) ; un fichier vide l'efface. Les brouillons avec des pastilles collées/fichier/image doivent être modifiés dans le composer afin que les pièces jointes ne soient pas aplaties.

**Remarque :** `Ctrl+'` est une alternative Windows à `Ctrl+;` — certaines consoles Windows perdent le modificateur `Ctrl` sur les touches de ponctuation.

**Remarque :** `Ctrl+.` nécessite le protocole clavier Kitty (ou `extended-keys on` dans tmux pour que ce protocole puisse passer). Dans les terminaux intégrés de VS Code / Cursor / Windsurf / Zed, VTE, Apple Terminal, Windows Terminal, JetBrains, tmux avec `extended-keys off`, screen et les configurations similaires sans KKP, Crok annonce plutôt **`Ctrl+X`** comme touche principale de l'aide-mémoire des raccourcis. **`Ctrl+X` fonctionne toujours** comme caractère de contrôle classique, même quand `Ctrl+.` ne fonctionne pas. Exécutez `/doctor` si les touches modifiées se comportent mal dans tmux.

---

## Collage d'images et glisser-déposer

| Action | macOS | Linux | Windows |
|---|---|---|---|
| Glisser une image du gestionnaire de fichiers dans le prompt | Finder ✓ | Files / Dolphin ✓ | Explorer ✓ |
| Copier un fichier dans le gestionnaire de fichiers, puis coller | `Cmd+V` | `Ctrl+V` | `Ctrl+V` |
| Capture d'écran ou « Copier l'image » dans le presse-papiers, puis coller | `Cmd+V` | `Ctrl+V` | **`Alt+V`** |

Les fichiers qui ne sont pas des images insèrent leur chemin absolu sous forme de texte au lieu d'une pastille.

> **`Alt+V` sous Windows** est propre à crok. Le `Ctrl+V` par défaut de Windows Terminal ne colle que du texte brut et ignore silencieusement les images du presse-papiers ; `Alt+V` contourne cet intercepteur. Pour utiliser aussi `Ctrl+V` pour les images, ajoutez `{ "command": null, "keys": "ctrl+v" }` à `actions` dans le `settings.json` de votre Windows Terminal.

### PRIMARY et CLIPBOARD sous Linux

Linux X11 a deux sélections de texte indépendantes :

- `Ctrl+V` lit **CLIPBOARD**, la sélection explicite de copie/coupe. Il ne se rabat jamais sur PRIMARY. Pour y placer du texte avec `xclip`, utilisez `printf %s "text" | xclip -selection clipboard`.
- Un clic du milieu sans modificateur dans Crok lit **PRIMARY**, la sélection actuelle à la souris, uniquement lorsque `DISPLAY` n'est pas vide. X11 pur peut utiliser son lecteur natif de repli ; XWayland exige `xclip` ou `xsel` dans le `PATH` pour que Crok lise la sélection X11 plutôt que PRIMARY de Wayland. L'appui est traité une seule fois ; le relâchement ne colle pas de nouveau.
- `Shift+Insert` est la méthode native du terminal pour coller le texte sélectionné. Beaucoup de terminaux utilisent aussi `Shift+clic du milieu` pour contourner le rapport de souris de l'application.

Via SSH, le processus Crok distant ne peut généralement pas accéder à la sélection X11 locale du terminal. Utilisez `Shift+Insert` ou `Shift+clic du milieu`, natifs du terminal, pour que le terminal local envoie le texte sélectionné via le PTY.

---

## Pendant un tour actif (agent en cours d'exécution)

Pendant que l'agent génère :

- **`Enter` seul** (avec du texte dans le composer) **met en file d'attente** un suivi pour plus tard. Par défaut (`[ui].follow_up_behavior = "queue"`), ces suivis s'exécutent après la fin du tour en cours — et ils sont volontairement **retenus** tant que l'agent est bloqué en attente de tâches d'arrière-plan ou d'un sous-agent (une indication explique la retenue et comment en envoyer un tout de suite). Avec `"steer"`, le même Enter affiche toujours la ligne dans la file, puis le shell l'injecte en cours de tour au prochain intervalle sûr entre outils ou modèle (voir [Configuration](05-configuration.md)).
- **`Enter` à nouveau sur le composer vidé** (double Enter) envoie tout de suite le suivi en file **du haut**.
- Le raccourci **envoyer maintenant** est un **annuler-et-envoyer** : il arrête le tour en cours (les tâches d'arrière-plan, les sous-agents et le reste de la file continuent de s'exécuter) et envoie votre message comme tour suivant, de sorte qu'il apparaît toujours en bas de la transcription :
  - **Composer non vide** → annuler et envoyer ce texte tout de suite.
  - **Composer vide** + un suivi en file → envoyer tout de suite le suivi **du haut** (inutile de donner le focus au volet de la file). Dans le volet de la file, le même raccourci (ou le bouton **[Send now]**) envoie la ligne **sélectionnée**.
  - **Au repos**, ou **composer vide sans rien en file** → sans effet pour cette touche.
- Tant que l'agent est **bloqué en attente** (de la sortie d'une tâche ou d'un sous-agent), `Enter` seul avec du texte livre aussi immédiatement — le shell annule le tour bloqué et exécute votre message ensuite.

| Terminal | Principal | Alternatives | Action |
|----------|---------|------------|--------|
| Par défaut | `Ctrl+Enter` | `Ctrl+I` | Envoyer maintenant (annule le tour en cours, exécute votre message ensuite) |
| Apple Terminal | `Ctrl+O` | `Ctrl+Enter`, `Ctrl+I` | Envoyer maintenant |
| Famille VS Code (VS Code, Cursor, Windsurf, Zed) | **`Ctrl+L`** | *(aucune)* | Envoyer maintenant (`Ctrl+I` n'est pas utilisé — Tab / chat de l'hôte ; plugins via `/plugins`) |

En mode `/multiline`, `Shift+Enter` (ou `Alt+Enter`) envoie tandis que `Enter` seul insère un saut de ligne — sauf sur un composer **vide** en cours de tour avec un suivi en file, où `Enter` seul **envoie maintenant** quand même la ligne du haut (comme en mode normal). (`Ctrl+Enter` est « envoyer maintenant » en cours de tour lorsqu'il est lié hors famille VS Code ; il ne soumet pas un nouveau tour au repos.)

« Envoyer maintenant » est volontairement interruptif — cela se lit comme « arrête ce que tu fais et prends ça ». Pour transmettre une note à l'agent **sans** l'arrêter, mettez-la en file avec `Enter` seul ; l'agent la prend en compte à la prochaine frontière de tour.

> **WezTerm** : ces touches Enter modifiées nécessitent `enable_kitty_keyboard = true` dans votre configuration WezTerm. Les étapes complètes et une solution de contournement en une ligne figurent dans le [guide de prise en charge des terminaux](21-terminal-support.md#ctrlenter-does-not-interject-in-wezterm).

> **Windows (hors famille VS Code)** : certaines consoles perdent le modificateur `Ctrl` sur `Ctrl+Enter` (il peut se réduire à `Enter` seul ou à `Ctrl+J`). Utilisez `Ctrl+I` comme alternative — les raccourcis Ctrl avec une lettre sont stables partout. Dans la famille VS Code, utilisez **`Ctrl+L`**.

> **`Ctrl+L` dans la famille VS Code** : Crok l'utilise pour interjecter et laisse le raccourci des extensions non lié (ouvrez les plugins avec `/plugins` ou la palette de commandes). Si votre profil de terminal associe encore **Clear** (ou une autre commande) à `Ctrl+L`, cette liaison de l'hôte peut voler le raccourci — modifiez-la ou supprimez-la pour que le PTY reçoive le form feed (`\x0c`).

---

## Global

Actions disponibles depuis n'importe quel écran.

| Touche | Touche alt. | Action | Confirmation |
|-----|---------|--------|-------------|
| `Ctrl+N` | | Créer une nouvelle session (éventuellement dans un worktree git) | Oui (double appui en moins de 1000 ms) |
| `Ctrl+\` | | Ouvrir ou basculer le [Dashboard des agents](23-dashboard.md) | Non |
| `Ctrl+Q` | `Ctrl+D` | Quitter l'application | Oui (double appui en moins de 1000 ms) |

**Terminal de la famille VS Code** (terminaux intégrés de VS Code, Cursor, Windsurf, Zed) : `Ctrl+Q` est capturé par l'hôte ; Crok fait donc de **`Ctrl+D` l'unique touche pour quitter** (`Ctrl+Q` n'est pas lié). Défiler d'une demi-page vers le bas est remappé sur **`Shift+D`** seul. L'interjection en cours de tour utilise **`Ctrl+L`** (sans alternatives) car `Ctrl+Enter` / `Ctrl+I` n'atteignent pas le PTY de façon fiable ; les extensions s'ouvrent via `/plugins` plutôt que `Ctrl+L`.

> **Revenir à l'écran d'accueil n'a pas de raccourci clavier** — utilisez la commande slash `/home` (alias `/welcome`) depuis une session. Voir [Commandes slash](04-slash-commands.md).

### Confirmation des actions destructrices

Les actions marquées « Oui » dans la colonne de confirmation exigent un double appui en moins de 1000 ms. Appuyez une fois sur la touche pour voir une demande de confirmation, puis appuyez à nouveau pour confirmer. Cela évite de perdre une session par accident.

---

## Écran d'accueil

Raccourcis qui ne se déclenchent que sur l'écran d'accueil (avant l'ouverture de toute session d'agent).

| Touche | Action |
|-----|--------|
| `Ctrl+P` | Ouvrir la palette de commandes et quitter l'accueil |
| `?` | Taper `?` lorsque le prompt d'accueil a le focus |
| `Ctrl+R` | Reprendre une session (ouvrir le sélecteur de session) |
| `Ctrl+W` | Ouvrir la boîte de dialogue Nouveau worktree (uniquement dans un dépôt git) |
| `Ctrl+I` | Importer les réglages de Claude (lorsque disponible) |
| `Ctrl+Shift+I` | Ignorer la ligne d'import de Claude (lorsque disponible) |

`Ctrl+W`, `Ctrl+I` et `Ctrl+Shift+I` ne sont actifs que sur l'écran d'accueil. `Ctrl+R` ouvre le sélecteur de session à la fois sur l'écran d'accueil et dans une session d'agent (où il s'ouvre comme une superposition modale, comme la commande `/resume`). Avec `ui.mouse_reporting_toggle` activé, `Ctrl+R` bascule la capture de la souris tant que le volet scrollback a le focus ; le sélecteur reste sur `Ctrl+R` depuis le prompt. `Ctrl+S` est la mise de côté du prompt dans une session (il ne fait rien sur l'écran d'accueil, qui n'a pas de brouillon à mettre de côté). `Ctrl+Q` est le même raccourci global Quitter documenté plus haut, et non un gestionnaire propre à l'accueil.

---

## Dashboard des agents

Raccourcis lorsque le [Dashboard des agents](23-dashboard.md) a le focus (`Ctrl+\` ou `/dashboard`).

| Touche | Action |
|-----|--------|
| `↑` / `↓`, `j` / `k` | Naviguer dans les lignes d'agents (sélectionner une ligne ouvre l'aperçu) |
| `Enter` | Ouvrir l'agent sélectionné, ou envoyer une réponse d'aperçu / un prompt de dispatch saisi |
| `Ctrl+S` | Répondre ou dispatcher **et** se rattacher à cet agent |
| `Ctrl+/` | Basculer le mode recherche / filtre |
| `Ctrl+R` | Renommer l'agent sélectionné |
| `Ctrl+T` | Épingler / désépingler |
| `Ctrl+G` | Basculer le regroupement (état ↔ répertoire de travail) |
| `Ctrl+X` | Annuler un tour en cours, ou appuyer deux fois en moins de 2 s pour supprimer définitivement |
| `Ctrl+O` | Basculer l'approbation permanente sur l'agent sélectionné |
| `Tab` | Basculer le focus entre la liste et la saisie de dispatch / d'aperçu |
| `Esc` | Reculer (annuler la recherche → fermer l'aperçu → effacer le filtre → retirer le focus → désélectionner → quitter) |
| `Ctrl+\` | Quitter le dashboard (ou revenir d'un agent rattaché) |
| `Ctrl+.` (alt : `?`) | Aide-mémoire des raccourcis |

Détails (aperçu et dispatch, préfixes de recherche, persistance) : [Dashboard des agents](23-dashboard.md).

---

## Palette de commandes

Appuyez sur `Ctrl+P` ou `?` pour ouvrir la palette de commandes -- une liste d'actions courantes, filtrable par recherche, qui affiche pour chacune son raccourci clavier ou sa commande slash. Elle inclut les actions de session, les onglets de la modale des extensions (Hooks, Plugins, Marketplace, Skills, Workflows, MCP Servers), et plus encore.

Tapez pour filtrer, puis appuyez sur `Enter` pour exécuter l'action sélectionnée.

---

## Barre de raccourcis

Le bas de la TUI affiche une barre de raccourcis contextuelle qui présente les raccourcis les plus pertinents pour l'état actuel. Les indications changent selon :

- Le volet qui a le focus (scrollback ou prompt)
- Le fait que l'agent soit en cours d'exécution ou non
- Le type d'entrée sélectionnée

---

## Prise en charge de la souris

La TUI prend en charge l'interaction à la souris :

- **Cliquez** sur une entrée du scrollback pour la sélectionner
- **Molette** pour faire défiler le scrollback
- **Cliquez** sur la zone du prompt pour lui donner le focus
- **Survolez** le prompt pour voir une surbrillance (configurable via `pager.toml`)
- **Clic du milieu** sous Linux X11/XWayland pour coller la sélection PRIMARY

---

## Aide-mémoire

### Lorsque le scrollback a le focus (mode simple — par défaut)

```
Navigation:       Up/Down (prev/next entry)  Shift+Left/Right (prev/next turn)
Scrolling:        Ctrl+J/K (line)  PgUp/PgDn (page)  Ctrl+U/D (half page)
Focus prompt:     Space or any letter key (auto-focuses and types)
```

### Lorsque le scrollback a le focus (mode Vim)

```
Navigation:       j/k (up/down)  H/L (prev/next turn)  K/J (viewport-top turn)  g/G (top/bottom)
Scrolling:        Ctrl+J/K (line)  Ctrl+U/D (half page; D=Shift+D in VSCode)  PgUp/PgDn (page)
Folding:          h/l (collapse/expand)  e (toggle)  E (all)
Content:          y (copy)  Y (copy cmd)  Enter (fullscreen)
View:             r (raw markdown)  Ctrl+E (thinking)
Focus prompt:     i, Tab, or Space
```

### Lorsque le prompt a le focus

```
Send:             Enter
Newline:          Shift+Enter or Alt+Enter
Multiline:        Ctrl+M (toggle)
Paste:            Ctrl+V (text, files, screenshots on macOS/Linux)
Selected text:    Middle click or Shift+Insert (Linux X11/XWayland PRIMARY)
Paste image:      Alt+V (Windows only — for screenshots / "Copy Image")
Select all:       Cmd+A (macOS, Ghostty only — see note below)
Select text:      Shift+←/→ (char) · Alt+Shift+←/→ (word) ·
                  Cmd+Shift+←/→ (visual row) · Shift+Home/End (logical line) ·
                  Shift+↑/↓ (row)
Copy / Cut:       Cmd+C / Cmd+X (with a selection; Kitty-protocol terminals)
Leave:            Tab (back to scrollback)
Cancel (running): Ctrl+C (empty prompt; non-empty draft clears first)
Clear (idle):     Esc Esc within 800ms (non-empty prompt)
Rewind (idle):    Esc Esc within 800ms (empty prompt + messages)
```

Le pied du composer affiche le raccourci de saut de ligne à côté de `Enter:send` (ou
`Enter:queue` pendant qu'un tour s'exécute) dès que le brouillon n'est pas vide
(y compris pour `/btw` et les autres commandes slash qui exigent un argument). Via SSH, avec un
vieux tmux, ou dans des terminaux qui ne distinguent pas Shift+Enter de Enter, le pied
préfère `Alt+Enter`.

`Cmd+Enter` n'est pas un raccourci annoncé d'envoi ni de saut de ligne. De nombreux terminaux
le lient au plein écran ; `SUPER` est donc exclu de la détection Shift/Alt du saut de ligne
et de la liaison d'envoi par Enter seul de l'agent. Lorsqu'un terminal
qui parle le protocole clavier Kitty délivre `SUPER+Enter`, le
composer insère quand même un saut de ligne : la touche manque l'envoi et arrive dans la
zone de texte, qui traite tout Enter comme un saut de ligne. Apple Terminal est un
chemin local distinct : le secours CoreGraphics traite Cmd maintenu comme un
Enter modifié et insère un saut de ligne sur ce qui arrive comme un Enter seul. Via SSH, le
modificateur Cmd/`SUPER` n'arrive jamais (iTerm2 + tmux compris), si bien que le
raccourci ressemble à un Enter seul et envoie. À distance, utilisez `Alt+Enter`, un
`\` final puis Enter, ou `/ml`.

Avec une sélection active, saisir du texte / `Enter` / coller la remplace, les raccourcis de suppression
et de suppression de mot ne suppriment que la sélection, les flèches la réduisent au
bord correspondant (les déplacements par mot/ligne continuent depuis ce bord), et `Esc` ou `Tab`
retirent la surbrillance tout en effectuant leur action normale. Notez que
`Shift+←/→` ne sélectionne que lorsque le **prompt** a le focus ; avec le scrollback au
focus, les mêmes raccourcis sautent d'un tour à l'autre (voir Navigation plus haut).

> **Cmd+A est réservé à Ghostty.** Le gestionnaire `Cmd+A` intégré de Crok n'est
> branché que lorsque le terminal détecté est Ghostty. Les autres terminaux
> soit avalent `Cmd+A` au niveau du terminal (Apple Terminal, iTerm2 par défaut),
> soit appliquent leur propre comportement « Tout sélectionner » (Kitty,
> WezTerm). Sur un terminal autre que Ghostty, ce raccourci ne fait rien et la
> touche retombe sur le comportement natif du terminal.
>
> Sur Ghostty, ajoutez la ligne de déliaison à `~/.config/ghostty/config` pour que
> la frappe atteigne la TUI en cours d'exécution :
>
> ```ini
> keybind = cmd+a=unbind
> ```
>
> Une fois Ghostty rechargé (il surveille le fichier de configuration), `Cmd+A` dans le
> prompt sélectionne tous les caractères du tampon du prompt, y compris les pastilles
> d'image collées. Les pastilles d'image n'affichent jamais de chemin (`[Image #N]`) ; le
> chemin du fichier (lorsqu'il est connu) n'apparaît que dans la superposition d'aperçu de l'image,
> au survol ou lorsque le curseur est sur la pastille ou juste après. Le texte `[Image #N]`
> qui revient en texte brut (Ctrl+K puis Ctrl+Y, annuler, un collage de texte
> brut) se rattache de nouveau comme pastille tant que le composer détient encore l'image ;
> un espace réservé pour une image qu'il ne détient plus est envoyé comme texte avec un
> toast qui l'indique.

### Toujours disponible

```
Command palette:  Ctrl+P or ?
Model picker:     Ctrl+M (from scrollback)
Cancel:           Ctrl+C (see Escape table)
Always-approve:   Ctrl+O (toggle YOLO)
New session:      Ctrl+N (press again, then choose normal/worktree)
Quit:             Ctrl+Q (or Ctrl+D in VSCode)
```
