# Mémoire inter-sessions

La mémoire permet à Crok de se rappeler des faits, des décisions et des schémas issus de sessions précédentes. Crok indexe les informations que vous enregistrez et les recherche automatiquement, de sorte qu'une nouvelle session puisse réutiliser le contexte pertinent.

---

## Qu'est-ce que la mémoire ?

Sans mémoire, chaque session Crok repart de zéro : le modèle ne sait rien des sessions précédentes. Quand vous activez la mémoire, Crok peut :

- Se rappeler les conventions du projet que vous avez expliquées auparavant.
- Réutiliser des étapes de débogage qui ont fonctionné.
- Reporter les décisions d'architecture d'une session à l'autre.
- Éviter de reposer des questions dont il a déjà les réponses.

La mémoire est expérimentale et désactivée par défaut.

### Comment la mémoire est organisée

La mémoire a deux portées. La mémoire globale contient les faits qui s'appliquent à tous vos
projets ; la mémoire d'espace de travail contient les faits sur un seul dépôt. Les clones et
les worktrees d'un même dépôt partagent une seule portée d'espace de travail.

Chaque portée conserve ses connaissances sous forme de fichiers Markdown ordinaires. `topics/` contient
des notes organisées, un fichier par sujet, et c'est ce que Crok lit au début d'une
session. Les nouveaux faits capturés après chaque tour, y compris un tour que vous arrêtez avant sa
fin, arrivent sous forme de petites observations qu'une passe de consolidation ultérieure (`/dream`)
intègre aux sujets. Un index généré et
borné des deux portées est injecté une fois par session dans le contexte du modèle pour
qu'il puisse décider quels sujets ouvrir.

Les notes que vous avez enregistrées avec des versions antérieures de Crok Build sont reprises
automatiquement la première fois qu'un espace de travail est ouvert après la mise à jour : chaque section
des anciennes notes devient un sujet, et les sections dont le nom correspond déjà à un
sujet sont ajoutées à celui-ci sous un titre « From earlier sessions ». Les anciens
fichiers sont laissés en place, inchangés.

La télémétrie produit de la mémoire ne contient que des énumérations fixes, des booléens, des compteurs et des
durées. Elle n'inclut jamais d'invites, d'énoncés, de noms de sujets, de mots-clés,
de chemins, de sorties du modèle ni d'erreurs en texte libre.

---

## Activer la mémoire

### Configuration (persistante)

```toml
# ~/.crok/config.toml
[memory]
enabled = true
```

### Variable d'environnement

```bash
export CROK_MEMORY=1
crok
```

### Désactivation forcée

Pour désactiver la mémoire pour le processus même quand le TOML ou les paramètres distants l'activent :

```bash
export CROK_MEMORY=0
```

### Bascule en cours de session

Activez ou désactivez la mémoire pendant une session sans redémarrer : ouvrez `/memory`
et appuyez sur `t`.

La bascule porte sur la session -- elle n'est pas conservée dans `config.toml`, et elle fonctionne dans les deux sens : une session démarrée avec `[memory] enabled = true` peut désactiver la mémoire, et une session démarrée avec `[memory] enabled = false` peut l'activer. Les nouvelles sessions suivent de nouveau `config.toml`. La désactivation retire l'accès aux outils de mémoire et aux instructions de mémoire du prompt système, mais conserve les fichiers existants sur le disque. L'activation réinitialise le stockage de la mémoire, enregistre les outils de mémoire, rétablit les instructions de mémoire et injecte l'index de la mémoire au tour suivant. Activer la mémoire attend la fin de tout tour en cours.

La bascule ne peut pas passer outre la désactivation forcée à l'échelle du processus (`--no-memory` ou `CROK_MEMORY=0`) ; celles-ci masquent `/memory` pour toute la session.

### Ordre de priorité

1. Une désactivation forcée à l'échelle du processus (option de compatibilité `--no-memory` ou
   `CROK_MEMORY=0`) désactive la mémoire.
2. Un `[memory] enabled = false` explicite dans le TOML effectif désactive la mémoire,
   y compris ce qu'activent les paramètres distants gérés. La bascule `t` de `/memory`
   peut quand même l'activer pour la session en cours.
3. Sinon, la mémoire est activée par `CROK_MEMORY=1`, `[memory] enabled = true`
   ou un paramètre distant géré.

Les contrôles de déploiement progressif et d'arrêt d'urgence destinés aux opérateurs sont documentés dans les
notes internes de durcissement, pas ici.

---

## Comment la mémoire est stockée

Quand la v2 est activée (`[memory_v2] enabled`), chaque portée stocke du Markdown sous `~/.crok/memory-v2/` : `topics/` pour les notes organisées et `observations/_inbox/` pour les nouveaux faits. Quand la v2 est désactivée et que l'ancienne mémoire est activée, les fichiers se trouvent sous `~/.crok/memory/` (`MEMORY.md` plus des répertoires d'espace de travail hachés). `[memory] enabled` et `[memory_v2] enabled` sont tous deux désactivés par défaut.

---

## Enregistrements automatiques

Quand une session se termine, Crok enregistre un résumé structuré de métadonnées dans le journal quotidien de cette session. Le résumé contient :

- Le nombre de messages (utilisateur, assistant et résultats d'outils).
- Les sujets : les premières invites utilisateur substantielles de la session, jusqu'à cinq.
- La date et l'heure de la session (UTC).

Crok construit le résumé à partir des métadonnées de la conversation, sans appel à un LLM et sans latence ajoutée. Crok ignore l'enregistrement pour les sessions triviales -- celles qui comptent moins de trois invites substantielles, ou moins de 50 octets de texte utilisateur.

Le résumé n'enregistre ni l'usage des outils, ni les chemins de fichiers, ni les commandes shell. L'ID de session fait partie du nom du fichier journal. Pour désactiver les enregistrements automatiques, définissez `session.save_on_end = false`. Pour une capture plus riche des décisions, des schémas et du raisonnement, utilisez `/flush`.

---

## Enregistrer des connaissances riches avec /flush

Pour une capture plus riche -- décisions, schémas, workflows de débogage, découvertes d'API -- utilisez `/flush` dans la TUI :

```
/flush
```

Cela déclenche un résumé généré par un LLM du contenu le plus important de la session en cours et l'écrit dans un journal de session daté. Le résumé est indexé et consultable dans les sessions futures.

Utilisez `/flush` quand vous voulez conserver un contexte important :
- Avant le compactage (qui supprime les anciens tours de conversation)
- À la fin d'une session de débogage productive
- Après avoir découvert des schémas ou des conventions importants

---

## Travailler avec la mémoire

### Mémoriser

Demandez à Crok de retenir quelque chose, et il ajoute la note à un fichier `MEMORY.md` -- le fichier de l'espace de travail pour les éléments propres au projet, ou le `~/.crok/memory/MEMORY.md` global pour les préférences valables pour tous les projets :

```
> remember to always open PR links after pushing
```

Crok enregistre les entrées sous forme d'énoncés durables sous des titres organisés, tels que `## Preferences`, `## Project Context` ou `## Debugging`. L'observateur de fichiers réindexe la modification à la prochaine recherche dans la mémoire ; la nouvelle entrée est donc consultable dans la session en cours.

Vous pouvez aussi enregistrer une note directement avec la commande `/remember` :

```
/remember always open PR links after pushing
```

Exécutez `/remember` sans texte pour passer en mode mémorisation, où la prochaine ligne que vous saisissez devient la note. Dans les deux cas, Crok ouvre un panneau de relecture montrant la note (avec une version réécrite facultative que vous pouvez afficher ou masquer avec `Tab`) ; la note n'est écrite qu'après votre confirmation. À l'enregistrement, Crok affiche `Memory saved to ~/.crok/memory/MEMORY.md`.

### Oublier

Demandez à Crok d'oublier quelque chose, et il trouve et supprime l'entrée correspondante :

```
> forget the snake_case convention
```

L'oubli est au mieux : le modèle cherche dans la mémoire et supprime les entrées qui correspondent. Pour une suppression garantie, modifiez directement les fichiers sous `~/.crok/memory/` et supprimez l'entrée vous-même. Pour localiser un fichier, ouvrez le navigateur `/memory` et appuyez sur `y` pour copier son chemin.

### Se rappeler

Demandez ce dont Crok se souvient :

```
> what do you remember?
```

Crok cherche dans tous les fichiers de mémoire et résume ce qu'il sait, regroupé par source : préférences globales, connaissances propres au projet et historique des sessions. Utilisez `/memory` pour parcourir les fichiers bruts.

### Modification directe

Vous pouvez modifier directement les fichiers de mémoire sous `~/.crok/memory/`. L'observateur de fichiers réindexe vos modifications à la prochaine recherche dans la mémoire. Utilisez `/flush` pour enregistrer la session en cours maintenant, et `/dream` pour consolider les journaux de session en sujets organisés.

---

## Parcourir la mémoire avec /memory

La commande `/memory` ouvre une fenêtre modale montrant tous les fichiers de mémoire :

```
/memory
```

Les fichiers sont regroupés par portée :
- **Global** -- mémoire valable pour tous les projets (`MEMORY.md`).
- **Espace de travail** -- mémoire propre au projet (`MEMORY.md`).
- **Sessions** -- résumés par session, par ordre chronologique inverse.

La fenêtre modale utilise une disposition en deux volets : la liste des fichiers à gauche, un aperçu du contenu en lecture seule à droite. L'aperçu se met à jour quand vous parcourez la liste.

### Raccourcis clavier

| Touche | Action |
|-----|--------|
| `↑`/`↓` ou `j`/`k` | Parcourir la liste des fichiers |
| `PgUp`/`PgDn` | Sauter de 10 entrées |
| `/` | Filtrer la liste des fichiers |
| `Enter` | Lire la note sélectionnée : l'aperçu prend le focus clavier (les flèches, `PgUp`/`PgDn`, `Home`/`End` le font défiler) |
| `y` | Copier le chemin du fichier sélectionné dans le presse-papiers |
| `x` | Supprimer la note sélectionnée (appuyez de nouveau sur `x` pour confirmer) |
| `t` | Activer ou désactiver la mémoire |
| `Ctrl+F` | Activer ou désactiver le plein écran |
| `Esc` | Fermer la fenêtre modale, ou quitter le focus du filtre ou de l'aperçu |

Le filtre porte sur les noms et le contenu des notes ; tous les mots séparés doivent correspondre. Quand vous filtrez, l'aperçu défile jusqu'à la première correspondance. Si rien ne correspond, la liste l'indique ; `Backspace` efface le filtre.

Le volet d'aperçu est en lecture seule. Faites-le défiler avec la molette de la souris, en faisant glisser sa barre de défilement, ou au clavier après `Enter`. Faites glisser sur le texte de l'aperçu pour copier ce texte dans le presse-papiers ; un bref message sous la liste des fichiers confirme chaque copie. Les index `MEMORY.md` générés ne peuvent pas être supprimés.

Quand la zone de contenu de la fenêtre modale de mémoire fait moins de 64 colonnes, la fenêtre n'affiche que la liste des fichiers et masque la colonne de taille ; appuyez sur `Enter` pour lire la note sélectionnée en pleine largeur et sur `Esc` pour revenir à la liste.

Vous pouvez aussi ouvrir `/memory` depuis la palette de commandes.

---

## Notifications de la mémoire

Quand vous enregistrez une note avec `/remember`, Crok le confirme dans l'historique :

```
Memory saved to ~/.crok/memory/MEMORY.md
```

Les enregistrements en arrière-plan — flush automatique, Dream automatique et fin de session — s'exécutent silencieusement et n'affichent aucun message dans l'historique. `/flush` et `/dream` indiquent leur résultat dans l'historique quand vous les lancez vous-même. Utilisez `/memory` à tout moment pour parcourir ce que Crok a stocké.

---

## Consolidation Dream avec /dream

La commande `/dream` consolide des fragments de mémoire dispersés en sujets organisés :

```
/dream
```

Dream réorganise les journaux de session individuels et les entrées de mémoire en une base de connaissances cohérente et dédoublonnée, ce qui réduit le bruit et améliore la qualité de la recherche au fil du temps. `/dream` exige que la mémoire soit activée.

### Auto-Dream

Dream s'exécute aussi automatiquement. Par défaut, Crok vérifie les seuils de consolidation au lancement et périodiquement pendant une session, et exécute Dream dès qu'assez de temps s'est écoulé et qu'assez de sessions se sont accumulées :

```toml
[memory.dream]
enabled = true     # Run automatic consolidation (default: true)
min_hours = 24     # Minimum hours between consolidations
min_sessions = 5   # Minimum sessions since the last consolidation
check_interval_secs = 3600 # Also check the gates hourly
```

---

## Comment la mémoire influence les invites

### Injection au premier tour

Au premier tour de chaque session, Crok recherche automatiquement dans la mémoire le contenu pertinent pour le projet en cours et l'injecte comme contexte. Crok démarre ainsi avec les connaissances des sessions précédentes sans qu'il soit nécessaire de les lui rappeler.

L'injection au premier tour est configurable :

```toml
[memory.initial_injection]
enabled = true     # Enable or disable first-turn injection
min_score = 0.9    # Score threshold for first-turn injection
```

### Après le compactage

La mémoire est aussi interrogée après un compactage automatique pour retrouver le contexte pertinent qui aurait pu être supprimé.

---

## Recherche dans la mémoire

Crok recherche automatiquement dans la mémoire, mais vous pouvez aussi lancer des recherches manuellement dans le chat :

```
Search memory for "auth middleware patterns"
Read my workspace MEMORY.md
```

Le modèle a accès à deux outils de mémoire :
- `memory_search` -- Recherche dans toute la mémoire
- `memory_get` -- Lit un fichier de mémoire précis à partir de son chemin

### Score de recherche

Le modèle d'embedding par défaut n'est pas défini ; la mémoire démarre donc en mode recherche plein texte uniquement. Si vous configurez un modèle d'embedding, la recherche combine la similarité vectorielle (poids `0.7`) et la similarité textuelle BM25 (poids `0.3`). Les résultats sont filtrés par un seuil de score minimal (par défaut : `0.7`).

### Poids des sources

Chaque source de mémoire a un multiplicateur de poids appliqué à son score. Toutes les sources valent `1.0` par défaut, et vous pouvez ajuster chacune d'elles sous `[memory.search.source_weights]` :

| Source | Poids | Description |
|--------|--------|-------------|
| `workspace` | 1.0 | Mémoire propre au projet |
| `session` | 1.0 | Journaux de session |
| `global` | 1.0 | Mémoire valable pour tous les projets |

### Décroissance temporelle

Les mémoires de session décroissent avec le temps afin que les sessions récentes soient prioritaires :

```toml
[memory.search.temporal_decay]
enabled = true           # Enable time-based decay
half_life_days = 30.0    # Score halves after this many days
```

Seuls les fragments de session décroissent. Les mémoires globales et d'espace de travail en sont exemptées, car elles contiennent des connaissances organisées à long terme.

### MMR (Maximal Marginal Relevance)

Le reclassement MMR pénalise les résultats redondants pour améliorer la diversité :

```toml
[memory.search.mmr]
enabled = true           # Enable diversity re-ranking
lambda = 0.7             # 0.0 = max diversity, 1.0 = pure relevance
```

---

## Commandes CLI

La commande `crok memory` gère la mémoire depuis le shell. Elle a une seule sous-commande, `clear` :

```bash
# Clear workspace memory (MEMORY.md, sessions/, and index.sqlite). This is the default scope.
crok memory clear

# The same scope, stated explicitly
crok memory clear --workspace

# Clear the global MEMORY.md
crok memory clear --global

# Clear both workspace and global memory
crok memory clear --all

# Skip the confirmation prompt (-y is the short form)
crok memory clear --yes
```

Pour modifier la mémoire depuis le shell, ouvrez directement les fichiers dans votre éditeur -- par exemple, `$EDITOR ~/.crok/memory/MEMORY.md`.

---

## Référence de configuration

### Paramètres principaux (`[memory]`)

| Clé | Valeur par défaut | Description |
|-----|---------|-------------|
| `enabled` | `false` | Active la mémoire |
| `session.save_on_end` | `true` | Écrit un résumé de métadonnées à la fin de la session |
| `watcher.enabled` | `true` | Surveille `~/.crok/memory/` pour détecter les modifications externes et réindexer |

### Paramètres d'index (`[memory.index]`)

| Clé | Valeur par défaut | Description |
|-----|---------|-------------|
| `max_chunk_chars` | `1600` | Taille maximale d'un fragment, en caractères |
| `chunk_overlap_chars` | `320` | Chevauchement de caractères entre les fragments |

### Paramètres d'embedding (`[memory.embedding]`)

| Clé | Valeur par défaut | Description |
|-----|---------|-------------|
| `provider` | `"api"` | Fournisseur d'embedding (actuellement `"api"`) |
| `model` | non défini | Nom du modèle d'embedding. Non défini ou `""` utilise une recherche plein texte uniquement. |
| `dimensions` | `1024` | Dimensions du vecteur d'embedding |

### Paramètres de recherche (`[memory.search]`)

| Clé | Valeur par défaut | Description |
|-----|---------|-------------|
| `max_results` | `6` | Nombre maximal de résultats de recherche |
| `min_score` | `0.7` | Score de pertinence minimal |
| `vector_weight` | `0.7` | Poids de la similarité vectorielle |
| `text_weight` | `0.3` | Poids de la similarité textuelle BM25 |

### Paramètres d'injection initiale (`[memory.initial_injection]`)

| Clé | Valeur par défaut | Description |
|-----|---------|-------------|
| `enabled` | `true` | Active l'injection de mémoire au premier tour |
| `min_score` | `0.9` | Seuil de score pour les résultats du premier tour |

### Paramètres de Dream (`[memory.dream]`)

| Clé | Valeur par défaut | Description |
|-----|---------|-------------|
| `enabled` | `true` | Active la consolidation Dream automatique |
| `min_hours` | `24` | Nombre minimal d'heures entre deux consolidations |
| `min_sessions` | `5` | Nombre minimal de sessions depuis la dernière consolidation |
| `stale_lock_secs` | `3600` | Secondes avant qu'un verrou de consolidation périmé soit récupéré |
| `check_interval_secs` | `3600` | Intervalle de vérification périodique du seuil Dream, en secondes. Définissez `0` pour désactiver les vérifications périodiques. |

### Paramètres de flush (`[compaction.memory_flush]`)

Vous configurez le flush sous `[compaction]`, et non sous `[memory]`, car c'est un comportement du compactage.

| Clé | Valeur par défaut | Description |
|-----|---------|-------------|
| `enabled` | `true` | Active le flush de la mémoire avant compactage |
| `soft_threshold_tokens` | `4000` | Marge de jetons avant le seuil de compactage qui déclenche un flush |
| `max_flush_write_chars` | `8000` | Nombre maximal de caractères que le flush peut écrire dans la mémoire |
| `flush_model` | non défini | Modèle du tour de flush. Non défini ou `""`, Crok utilise le modèle principal de la session. |
| `idle_timeout_secs` | `300` | Secondes d'inactivité avant un flush en arrière-plan. Définissez `0` pour désactiver les flushes sur inactivité. |
| `semantic_dedup_threshold` | non défini | Seuil de similarité cosinus pour dédoublonner le contenu enregistré par le flush. Non défini, il vaut `0.92`. |

### Paramètres d'élagage (`[compaction.pruning]`)

Vous configurez l'élagage sous `[compaction]`, et non sous `[memory]`, car c'est un comportement du compactage.

| Clé | Valeur par défaut | Description |
|-----|---------|-------------|
| `enabled` | `true` | Active l'élagage des résultats d'outils |
| `keep_last_n_turns` | `3` | Nombre de tours récents dont les résultats d'outils ne sont jamais élagués |
| `soft_trim_threshold` | `4000` | Seuil de caractères au-delà duquel les anciens résultats d'outils sont rognés en douceur |
| `soft_trim_head` | `1500` | Caractères conservés au début d'un résultat rogné en douceur |
| `soft_trim_tail` | `1500` | Caractères conservés à la fin d'un résultat rogné en douceur |
| `hard_clear_age_turns` | `10` | Âge, en tours, au-delà duquel les résultats d'outils sont remplacés par un texte de substitution |
| `prune_every_n_turns` | `5` | N'élague qu'à chaque Nᵉ invite. L'élagage réécrit d'anciens résultats d'outils, et le cache de prompts du fournisseur ne conserve alors plus rien après le premier résultat réécrit ; la conversation à partir de là est donc facturée une fois comme nouvelle entrée. `1` élague à chaque invite |

---

## Péremption de la mémoire

Quand une mémoire de session est ancienne, Crok lui attache une note de péremption dans les résultats de recherche. Les résultats plus anciens reçoivent un rappel plus appuyé de vérifier l'état actuel avant de s'y fier. Ces notes vous aident à repérer les faits stockés qui pourraient ne plus être exacts. Les mémoires globales et d'espace de travail ne reçoivent jamais de notes de péremption, car elles contiennent des connaissances organisées à long terme.

---

## Observateur de fichiers

Par défaut, Crok surveille `~/.crok/memory/` pour détecter les modifications externes de fichiers. Si vous modifiez directement des fichiers de mémoire (par ex. dans votre éditeur), les changements sont pris en compte automatiquement à la prochaine recherche dans la mémoire :

- Les fichiers créés ou modifiés sont réindexés.
- Pour les fichiers supprimés, leurs fragments périmés sont retirés de l'index.

```toml
[memory.watcher]
enabled = true    # default
```

---

## Dépannage

### La mémoire ne fonctionne pas

1. Vérifiez que la mémoire est activée : consultez la sortie de `crok inspect`.
2. Vérifiez `CROK_MEMORY` ou `[memory] enabled` dans le TOML effectif.
3. Vérifiez qu'un `CROK_MEMORY=0` ou une option de compatibilité obsolète ne remplace pas la configuration.

### La mémoire n'apparaît pas dans les sessions

La mémoire est injectée au premier tour. Si vous avez démarré une session avant d'activer la mémoire, démarrez-en une nouvelle avec `/new`.

### Consulter les fichiers de mémoire

Utilisez `/memory` dans la TUI pour parcourir tous les fichiers de mémoire avec un aperçu. Vous pouvez aussi y accéder directement :

```bash
ls ~/.crok/memory/
cat ~/.crok/memory/MEMORY.md
$EDITOR ~/.crok/memory/MEMORY.md
```

### Journalisation de débogage

```bash
RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok
grep "memory" /tmp/crok.log
```
