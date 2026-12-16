# Tâches d'arrière-plan et surveillance

Crok exécute des processus de longue durée sans bloquer la conversation. Ce document couvre les commandes d'arrière-plan, la commande `/loop`, l'outil `monitor` et le planificateur.

---

## Commandes d'arrière-plan

Définissez `background: true` sur l'outil `run_terminal_command` pour exécuter une commande en arrière-plan. Il renvoie aussitôt un ID de tâche ; récupérez la sortie avec `get_command_or_subagent_output`.

### Fonctionnement

1. L'agent appelle `run_terminal_command` avec `background: true`.
2. La commande démarre en arrière-plan.
3. L'agent reçoit un `task_id` pour s'y référer plus tard.
4. Quand la commande se termine, une notification apparaît dans la conversation.

### Obtenir la sortie

Utilisez `get_command_or_subagent_output` pour consulter une commande d'arrière-plan ou un sous-agent. Passez `task_ids` sous forme de liste (un seul ID est un tableau d'un élément ; maximum 20) :

- Omettez `timeout_ms`, ou passez `0`, pour un instantané non bloquant.
- Un `timeout_ms` positif attend la fin. Avec plusieurs ID, l'attente dure jusqu'à ce que **tous** soient terminés.

Un `timeout_ms` positif est plafonné à **1 heure** (`3600000` ms). Les hôtes dont le délai de transport est plus court définissent `CROK_MAX_WAIT_BLOCK_MS` (en millisecondes brutes ; les valeurs inanalysables conservent la valeur par défaut).

Si l'attente se termine alors que l'enfant tourne encore, laissez-le tranquille : ne le tuez pas et ne lui dites pas de s'arrêter. La fin réveille automatiquement le parent. N'interrogez de nouveau que si vous avez besoin d'un autre instantané.

### Arrêter des tâches d'arrière-plan

Utilisez `kill_command_or_subagent(task_id)` pour terminer une tâche d'arrière-plan ou un sous-agent en cours d'exécution. L'outil envoie SIGTERM, puis SIGKILL, aux processus shell, et envoie Cancel et Shutdown aux sous-agents. Il signale un succès si la tâche a été tuée ou s'était déjà terminée.

### Cas d'usage courants

- **Serveurs de développement** : démarrez un serveur de développement et continuez à coder
- **Suites de tests** : exécutez les tests en arrière-plan pendant que vous travaillez sur des correctifs
- **Processus de compilation** : lancez une compilation et vérifiez les résultats plus tard
- **Longues compilations** : lancez une compilation et poursuivez avec d'autres tâches

---

## Envoyer une tâche en cours en arrière-plan

Dans la TUI interactive, appuyez sur `Ctrl+B` pour envoyer en arrière-plan la commande au premier plan en cours d'exécution. C'est le seul raccourci de mise en arrière-plan, bien qu'envoyer un nouveau message pendant une commande la mette aussi en arrière-plan au lieu de la tuer. Faites-le quand :

- Une commande prend plus de temps que prévu.
- Vous voulez demander autre chose à l'agent pendant qu'une commande s'exécute.
- Vous vous rendez compte qu'un processus est de longue durée après son démarrage.

La tâche continue de s'exécuter, et vous recevez une notification quand elle se termine.

---

## La commande /loop

`/loop` exécute une invite à intervalle récurrent. Elle est utile pour les tâches d'interrogation, les vérifications périodiques et la surveillance continue.

### Syntaxe

```
/loop [interval] <prompt>
```

Le format d'intervalle prend en charge :

| Format | Exemple | Description        |
| ------ | ------- | ------------------ |
| `Ns`   | `60s`   | Toutes les N secondes (minimum 60) |
| `Nm`   | `5m`    | Toutes les N minutes    |
| `Nh`   | `2h`    | Toutes les N heures      |
| `Nd`   | `1d`    | Tous les N jours       |

### Exemples

```
/loop 5m Check if the test suite passes and report any failures
/loop 2h Summarize new commits since the last check
/loop 60s Check if the dev server at localhost:3000 is responding
```

### Comportement

- L'invite se déclenche immédiatement à la création, puis se répète à l'intervalle indiqué
- Chaque déclenchement s'exécute dans un sous-agent d'arrière-plan détaché, et non comme un tour de votre conversation. Le déclenchement ne peut pas voir la conversation ; l'invite enregistrée doit donc se suffire à elle-même ; seul son résultat revient
- Les tâches récurrentes expirent automatiquement au bout de 7 jours
- Au maximum 50 tâches planifiées peuvent être actives en même temps

---

## L'outil monitor

L'outil `monitor` diffuse les événements d'un script de longue durée. Chaque ligne de sortie devient une notification dans la conversation. L'outil `monitor` est le pendant en flux de `/loop` : utilisez `/loop` pour les vérifications périodiques, et `monitor` pour les flux d'événements en temps réel.

### Fonctionnement

1. Vous fournissez une commande shell (`command`) et une courte `description` qui apparaît dans chaque notification.
2. Crok fusionne la sortie standard et l'erreur standard de la commande dans un seul fichier de sortie.
3. Chaque nouvelle ligne de ce fichier devient une notification remise à la conversation.
4. Le moniteur s'exécute jusqu'à ce que la commande se termine ou que vous l'arrêtiez.

### Consignes pour les scripts

- **Utilisez toujours `grep --line-buffered` dans les tubes.** Sans cela, la mise en tampon du tube retarde les événements de plusieurs minutes.
- **Gérez les échecs transitoires dans les boucles d'interrogation** (`curl ... || true`). Une requête échouée ne doit pas arrêter le moniteur.
- **Utilisez des filtres sélectifs.** Chaque ligne devient un message : ne redirigez donc jamais des journaux bruts.
- **Réglez les intervalles d'interrogation selon la source.** Utilisez 30 secondes ou plus pour les API distantes afin de respecter les limites de débit, et de 0,5 à 1 seconde pour les vérifications locales.
- **La sortie standard et l'erreur standard génèrent toutes deux des événements.** Redirigez la sortie dont vous ne voulez pas comme événements — par exemple, ajoutez `2>/dev/null` — ou filtrez-la.

### Exemples

```bash
# Watch for errors in a log file
tail -f /var/log/app.log | grep --line-buffered "ERROR"

# Monitor file changes in a directory
inotifywait -m --format '%e %f' /watched/dir

# Poll GitHub for new PR comments
last=$(date -u +%Y-%m-%dT%H:%M:%SZ)
while true; do
  now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  gh api "repos/owner/repo/issues/123/comments?since=$last" \
    --jq '.[] | "\(.user.login): \(.body)"'
  last=$now; sleep 30
done
```

### Moniteurs persistants

Définissez `persistent: true` pour les moniteurs qui doivent s'exécuter pendant toute la durée de la session :

- Surveillance de PR
- Suivi de journaux
- Surveillance de l'état de la CI

Arrêtez les moniteurs persistants avec `kill_command_or_subagent(task_id)`.

### Contrôle du volume

Si un moniteur produit trop d'événements, Crok l'arrête automatiquement. Quand cela arrive, relancez le moniteur avec un filtre plus strict. Préférez `grep --line-buffered`, `awk` ou un script d'enrobage qui n'émet que les événements qui vous intéressent.

---

## Le planificateur

Le planificateur fournit une API de plus bas niveau pour créer des tâches récurrentes. `/loop` est une enveloppe pratique autour du planificateur.

### scheduler_create

Crée une tâche planifiée :

| Paramètre        | Description                                              |
| ---------------- | -------------------------------------------------------- |
| `interval`       | Fréquence d'exécution : `"5m"`, `"2h"`, `"1d"`, `"60s"`       |
| `prompt`         | Le texte de l'invite à exécuter à chaque déclenchement                  |
| `fire_immediately`| Se déclenche à la création en plus de l'intervalle (par défaut : `false`) |
| `recurring`      | Répète (par défaut : `true`) ou se déclenche une seule fois (`false`)          |
| `durable`        | Persiste d'une session à l'autre (par défaut : `false`)               |

Chaque déclenchement s'exécute dans un sous-agent d'arrière-plan détaché ; il n'existe aucune option pour en exécuter un comme tour de la conversation.

### scheduler_list

Liste toutes les tâches planifiées actives avec leurs ID, leurs invites, leurs intervalles et leurs prochaines heures de déclenchement.

### scheduler_delete

Annule une tâche planifiée par ID. Renvoie un succès si la tâche a été trouvée et supprimée.

---

## Le volet des tâches

Dans la TUI interactive, appuyez sur `Ctrl+G` pour afficher ou masquer le volet des tâches. Ce volet liste, dans une seule vue :

- Les sous-agents en cours d'exécution et leur progression
- Les tâches d'arrière-plan actives et leur état
- Les tâches `monitor` et `/loop`, chacune avec un badge de nombre de lignes en direct
- L'ID de tâche de chaque entrée

Pour afficher plutôt la file des invites, appuyez sur `Ctrl+;`.

---

## La ligne d'état « toujours en cours »

Chaque fois qu'un travail d'arrière-plan tourne encore alors que l'agent semble inactif — entre deux tours, ou pendant qu'un tour est bloqué sur une attente interruptible par l'utilisateur — une ligne d'état persistante apparaît au-dessus de l'invite :

```
◎ 1 command · 2 monitors · 1 loop · 1 subagent still running
```

Elle compte les commandes d'arrière-plan en cours, les moniteurs, les tâches `/loop` planifiées et les sous-agents d'arrière-plan, et se met à jour en direct à mesure que chacun se termine. N'importe lequel peut réveiller l'agent pour un nouveau tour (les commandes et sous-agents à leur fin, les moniteurs sur événements, les boucles sur leur minuteur) ; l'indication reste donc affichée tant qu'il reste quelque chose. Les compteurs en cours n'existent que sur cette ligne d'état : les fins de tâche arrivent dans la transcription sous la forme d'une seule pastille « Tâche terminée », et les repères « A travaillé pendant » restent simples — la transcription ne répète ni ne reformule jamais les compteurs en cours.

Pendant qu'un tour attend un travail d'arrière-plan (bloqué dans `get_command_or_subagent_output`), la ligne d'état ajoute une indication précisant que taper reprend la main immédiatement :

```
◎ 1 command still running · send a message to interrupt
```

La même indication apparaît sous la forme `◎ waiting · send a message to interrupt` quand l'agent attend quelque chose sans compteur en direct (une pause, ou un travail déjà terminé). Envoyer un message interrompt l'attente et exécute votre message aussitôt. La transcription garde sa forme habituelle du début à la fin : un seul repère « A travaillé pendant » quand le tour se termine. Quand une fin de tâche réveille l'agent et qu'il répond, cette réponse reçoit son propre repère « A travaillé pendant » ; un réveil auquel l'agent répond en silence ne laisse aucune trace dans la transcription — sauf en cas d'échec : une ligne « Échec du tour » apparaît alors même pour un réveil silencieux, de sorte qu'une consigne permanente ne cesse jamais de s'exécuter de façon invisible.

---

## Cas d'usage et schémas

### Serveur de développement + codage

Démarrez un serveur de développement en arrière-plan et continuez à coder :

```
Start the dev server with `npm run dev` in the background, then implement the login form.
```

L'agent exécute le serveur de développement avec `background: true` et continue d'écrire du code. Quand le serveur démarre, vous voyez une notification.

### Surveillance continue des tests

```
/loop 5m Run the test suite and report any new failures since the last run
```

Toutes les 5 minutes, l'agent exécute les tests et ne signale que les nouveaux échecs.

### Surveillance des journaux

Utilisez `monitor` pour guetter des événements précis :

```
Monitor the application log for ERROR and WARN entries. Use:
tail -f /var/log/app.log | grep --line-buffered -E "ERROR|WARN"
```

Chaque erreur ou avertissement apparaît comme une notification dans la conversation.

### Surveillance d'un pipeline de CI

```
/loop 2m Check the status of the GitHub Actions run for this PR. Report when it completes.
```

---

## Bonnes pratiques

- **Utilisez `background` pour les longues commandes ponctuelles** (compilations, suites de tests, démarrages de serveurs)
- **Utilisez `/loop` pour les vérifications périodiques** (état de la CI, exécutions de tests, contrôles de santé)
- **Utilisez `monitor` pour les flux d'événements en temps réel** (suivi de journaux, surveillance de fichiers)
- **Utilisez `scheduler_create` avec `recurring: false`** pour les tâches ponctuelles différées
- **Gardez des filtres de moniteur stricts** — préférez `grep --line-buffered` aux flux de journaux bruts
- **N'utilisez pas de boucles de pause** dans les commandes normales pour interroger — utilisez plutôt `get_command_or_subagent_output` avec `timeout_ms`
- **Réglez des intervalles d'interrogation raisonnables** — 30 s ou plus pour les API distantes afin d'éviter les limites de débit, plus courts pour les vérifications locales
