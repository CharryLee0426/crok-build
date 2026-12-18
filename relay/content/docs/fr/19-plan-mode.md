# Plan Mode

Le plan mode est une phase de planification structurée : l'agent explore la base de code et conçoit une approche d'implémentation avant d'écrire le moindre code. Utilisez-le pour les tâches où l'approche à adopter est réellement ambiguë et où recueillir votre avis avant de coder évite un travail de reprise important.

---

## Ce que fait le plan mode

Quand le plan mode est actif, l'agent :

1. Lit et parcourt la base de code pour comprendre les schémas et l'architecture existants
2. Conçoit une approche d'implémentation et l'écrit dans le fichier de plan
3. Peut utiliser `ask_user_question` pour clarifier des questions précises
4. Appelle `exit_plan_mode` pour présenter le plan à votre approbation

Le plan mode est en lecture seule, à l'exception du fichier de plan : les modifications du fichier de plan (`plan.md` dans le répertoire de la session) sont approuvées automatiquement, et les modifications de tout autre fichier sont rejetées d'emblée — l'appel d'outil échoue avec un court message qui désigne le fichier de plan comme seul chemin modifiable. C'est vrai dans tous les modes d'autorisation, y compris always-approve. Séparer la planification de l'implémentation vous permet de relire et de corriger l'approche avant que le moindre code soit écrit.

---

## Comment entrer en plan mode

### Entrée initiée par l'agent

L'agent entre en plan mode lorsqu'il juge qu'une tâche est réellement ambiguë. Il appelle l'outil `enter_plan_mode`, qui requiert votre approbation avant l'activation du plan mode. Si vous refusez, l'agent reste en mode normal.

**Bons déclencheurs pour le plan mode :**

- « Ajoute l'authentification des utilisateurs à l'app » -- réellement ambigu (session ou JWT, stockage des jetons, structure des middlewares)
- « Repense le pipeline de données » -- restructuration majeure où une mauvaise approche gaspille beaucoup d'efforts
- « Ajoute du cache à l'API » -- plusieurs approches raisonnables (Redis, en mémoire ou sur fichier)
- « Ajoute des mises à jour en temps réel » -- décision d'architecture (WebSockets, SSE ou polling)

**Cas où le plan mode ne convient pas :**

- « Ajoute un bouton de suppression au profil utilisateur » -- chemin d'implémentation clair
- « Corrige la faute de frappe dans le README » -- trivial
- « Mets à jour la gestion des erreurs de l'API » -- commencez à travailler, posez des questions précises si nécessaire
- « On peut travailler sur la fonction de recherche ? » -- l'utilisateur veut se lancer, pas planifier

### Entrée initiée par l'utilisateur

Vous pouvez entrer vous-même en plan mode de deux façons :

- **`/plan`** -- Entrer en plan mode. Le plan mode s'active quand vous envoyez votre prochaine invite. Exécutez `/plan <description>` pour entrer en plan mode et lancer un tour avec cette description en une seule étape.
- **Shift+Tab** -- Fait défiler les modes de la session : Normal, puis Plan, puis Always-approve, puis retour à Normal. Depuis Normal, une seule pression mène à Plan.

Une fois qu'un plan existe, exécutez **`/view-plan`** (alias `/show-plan`, `/plan-view`) pour rouvrir son aperçu enregistré.

---

## Le fichier de plan

Le plan est écrit dans `plan.md` à l'intérieur du répertoire de la session (`~/.crok/sessions/<cwd>/<session-id>/plan.md`, où `<cwd>` est un nom de répertoire encodé, et non le chemin littéral).

Le fichier de plan contient :

- Une section **Context** qui explique pourquoi la modification est faite
- L'approche recommandée (pas toutes les alternatives)
- Les chemins des fichiers critiques à modifier
- Les fonctions et utilitaires existants à réutiliser, avec leurs chemins de fichier
- Une section de vérification décrivant comment tester les modifications de bout en bout

---

## Approbation du plan

Quand l'agent a fini de planifier, il appelle l'outil `exit_plan_mode`. L'outil lit le fichier de plan sur le disque, et le TUI ouvre un aperçu défilant du plan avec une barre d'actions en bas.

Si l'agent sort sans avoir écrit de plan (`plan.md` vide ou absent), la même surface d'approbation s'ouvre quand même avec un message clair d'état vide, pour que vous puissiez approuver et lancer l'implémentation, demander des modifications (renvoyer l'agent à la planification) ou quitter. En mode minimal, l'avis de plan vide est inscrit dans l'historique du terminal et l'en-tête de la bande de commandes indique **Aucun plan rédigé pour l'instant**.

### Relire le plan

Faites défiler le plan avec les touches fléchées ou `j`/`k`. La barre d'actions affiche ces raccourcis :

| Raccourci | Action                                                                                               |
| -------- | ---------------------------------------------------------------------------------------------------- |
| `a`      | Approuver le plan et commencer à construire. Avec des commentaires en attente, cela s'affiche `approuver avec commentaires` et les envoie avec l'approbation. |
| `s`      | Demander des modifications. Le focus passe à l'invite pour que vous puissiez saisir des notes de révision ; appuyez sur `Enter` pour les envoyer. |
| `c`      | Commenter la ligne ou la plage de lignes sélectionnée.                                               |
| `y`      | Copier le plan complet dans le presse-papiers.                                                       |
| `q`      | Quitter le plan -- abandonner le plan sans l'approuver et désactiver le plan mode.                   |

Appuyez sur `Tab` pour déplacer le focus entre l'aperçu du plan et l'invite.

Tant que la vue d'approbation du plan est ouverte, `Ctrl+P` (palette de commandes → modèle) fonctionne toujours pour changer de modèle avant d'appuyer sur `a` pour approuver.

### Donner un retour

La vue d'approbation a trois états de focus :

- **Aperçu** : faire défiler le plan et sélectionner les lignes à commenter.
- **Commentaire** : ajouter un commentaire en ligne à la plage de lignes sélectionnée (appuyez sur `c`, ou sur `Enter` sur une ligne).
- **Invite** : saisir des notes de révision libres.

Appuyez sur `Tab` pour basculer entre l'aperçu et l'invite. Quand vous envoyez un retour -- commentaires en ligne, notes libres, ou les deux -- l'agent le reçoit et révise le plan. Le plan mode reste actif pour que vous puissiez itérer. Une commande complète du pager saisie dans l'invite (par exemple `/feedback <text>` ou `/compact`) s'exécute comme commande au lieu d'être envoyée comme notes ; la relecture reste ouverte. Appuyer sur `a` pendant qu'une telle commande se trouve dans l'invite est refusé tant que vous ne l'avez pas exécutée avec Enter ou supprimée.

### Quitter la vue d'approbation

Appuyez sur `Esc` pour ramener le focus de l'invite à l'aperçu du plan. Pour fermer l'approbation sans approuver ni envoyer de retour, appuyez sur `q` pour quitter le plan. Quitter abandonne le plan proposé et désactive le plan mode.

---

## Cycle de vie du plan mode

La machine à états du plan mode compte quatre états :

| État           | Description                                                    |
| -------------- | -------------------------------------------------------------- |
| `Inactive`     | Mode de fonctionnement normal. Aucune contrainte du plan mode. |
| `Pending`      | Le client a activé le plan mode, mais aucune invite n'a encore été envoyée. |
| `Active`       | Le plan mode est actif. Les modifications du fichier de plan sont approuvées automatiquement ; celles des autres fichiers sont rejetées. |
| `ExitPending`  | L'utilisateur a désactivé le plan mode pendant qu'un tour est en cours. |

Transitions :

```
Inactive    --> Active   (enter_plan_mode tool called and approved -- skips Pending)
Inactive    --> Pending  (you toggle plan mode on with /plan or Shift+Tab)
Pending     --> Active   (your first prompt activates plan mode)
Active      --> Inactive (exit_plan_mode approved, or you toggle plan mode off when idle)
Active      --> ExitPending (you toggle plan mode off while a turn is in-flight)
ExitPending --> Inactive (after the turn completes)
```

L'état du plan mode est persisté sur le disque et survit aux redémarrages du processus. Les états transitoires (`Pending`, `ExitPending`) sont ramenés à `Inactive` au redémarrage, car ils dépendent d'interactions en cours.

---

## Modifications pendant le plan mode

Pendant que le plan mode est actif, les modifications du fichier de plan sont approuvées automatiquement sans demande, pour que l'agent puisse itérer librement sur le plan. Les modifications de **tout autre fichier sont rejetées** avant d'être exécutées — l'agent reçoit un court message qui désigne le fichier de plan comme seul chemin modifiable.

Cette application de la règle est indépendante du mode d'autorisation :

- **Always-approve (yolo) reste armé sous le plan mode.** Les outils qui ne modifient pas de fichiers (commandes bash, lectures, outils MCP) s'exécutent toujours automatiquement, mais les modifications de fichiers sont bloquées jusqu'à ce que vous approuviez la sortie du plan mode. Une fois le plan approuvé, always-approve reprend pour l'implémentation.
- Les commandes bash ne sont pas inspectées pour détecter des écritures de fichiers — le plan mode bloque les outils de modification, pas les redirections du shell.
- Les sous-agents ne sont pas couverts par le verrou de modification du plan mode de la session parente. Chaque sous-agent démarre avec un suivi de plan mode neuf (`Inactive`) : un sous-agent `general-purpose` (ou un autre capable d'écrire) peut donc modifier des fichiers tant que le parent est encore en plan mode — et il hérite du mode d'autorisation du parent (y compris always-approve). Les types en lecture seule comme `explore` restent limités par leur propre jeu d'outils.

L'indicateur d'état affiche `plan` tant que le plan mode est actif. Si always-approve est activé en dessous, son indicateur réapparaît à la sortie du plan mode.

---

## Plan mode et compactage

Quand `/compact` s'exécute pendant une session en plan mode actif, l'état du plan mode est préservé. Le contexte compacté inclut un rappel indiquant que le plan mode est actif, afin que l'agent continue de planifier après le compactage.

---

## Quand le plan mode est approprié

**Utilisez le plan mode pour :**

- Les tâches comportant une ambiguïté d'architecture importante (plusieurs approches raisonnables)
- Les exigences floues qui demandent une exploration avant l'implémentation
- Les restructurations à fort impact où une mauvaise approche gaspille beaucoup d'efforts

**Évitez le plan mode pour :**

- Les tâches dont le chemin d'implémentation est clair
- Les corrections de bugs dont la solution est évidente une fois le bug compris
- L'ajout de fonctionnalités qui suivent les conventions existantes
- Les modifications simples (renommer, formater, ajouter des tests)
- Les tâches de recherche et d'exploration (utilisez plutôt des sous-agents)
