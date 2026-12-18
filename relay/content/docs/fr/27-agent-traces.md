# Explorateur de traces d'agent

Utilisez `/trace` dans une session, ou `crok trace view` depuis un shell, pour inspecter le
déroulement d'un agent : ses invites et son raisonnement enregistré, ses appels d'outils et leurs résultats, les limites
des tours, les échecs, l'utilisation et la configuration enregistrée. Les vues terminal et HTML
lisent le même instantané local.

`/trace` ouvre l'explorateur sur la conversation en cours (mode plein écran uniquement).
`r` prend un nouvel instantané d'une session encore en cours d'exécution ; `Esc` ou `q` revient
à la conversation.

```sh
# Open a saved session in the terminal explorer.
crok trace view <session-id>

# Inspect a session directory or an exported trace bundle.
crok trace view ~/.crok/sessions/<encoded-cwd>/<session-id>
crok trace view ./session.tar.gz

# Generate a portable HTML report and open it in a browser.
crok trace view <session-id> --html --open
crok trace view ./session.tar.gz --format html -o trace.html

# Export the normalized data for your own analysis.
crok trace view ./updates.jsonl --format json -o trace.json
crok trace view <session-id> --format json -o -
```

`--format` accepte `tui` (par défaut), `html` et `json`. `--html` est un raccourci
pour `--format html`. Sans `-o`, les fichiers HTML et JSON sont enregistrés dans
`$CROK_HOME/trace-exports/` (normalement `~/.crok/trace-exports/`). `--open` est
disponible pour les fichiers HTML. L'inspection dans le terminal exige un terminal interactif ;
utilisez HTML ou JSON en CI et dans les shells redirigés.

## Lire une trace

Les deux vues s'ouvrent sur la transcription enregistrée : le prompt système, les invites de l'utilisateur et
le contexte injecté, le raisonnement, les réponses de l'assistant, et les appels d'outils avec leurs résultats.
Les fragments diffusés, les changements de phase et les autres enregistrements du cycle de vie sont exclus de cette
liste. Appuyez sur `v` (ou choisissez **Tous les enregistrements** en HTML) pour parcourir tous les enregistrements bruts,
y compris ceux-là. Sélectionner une entrée de la transcription affiche son contenu, l'entrée et la
sortie de l'outil pour les appels d'outils, et les enregistrements bruts à partir desquels elle a été construite.

Au-dessus de la liste, la frise chronologique a une voie pour chacun de **Système**, **Utilisateur**,
**Raisonnement**, **Assistant** et **Outils**, et chaque type a sa propre couleur. Une barre
commence quand l'entrée a commencé et est aussi large que son temps d'exécution enregistré :

- Une barre de raisonnement ou d'assistant couvre l'appel de modèle qui l'a produite. Sa partie initiale
  plus claire est l'attente du premier jeton.
- Une barre d'outil couvre le temps d'exécution enregistré de l'outil, sans l'attente éventuelle
  d'une autorisation.
- Les invites et le contexte sont des instants, dessinés sous forme de fins repères.
- Les appels d'outils parallèles s'empilent sur des lignes supplémentaires de la voie Outils.
- Les limites des tours sont marquées. Par défaut, le temps d'inactivité de plus de deux secondes
  entre deux activités enregistrées (par exemple, pendant que vous lisez une réponse) est supprimé et
  représenté par une ligne en pointillés. Passez à **Horloge murale** (`w` dans le terminal) pour tracer
  le temps réel écoulé.

Zoomez avec la molette, faites glisser pour déplacer, et double-cliquez pour réinitialiser en HTML. Dans le
terminal, utilisez `+`, `-` et `0` ; la frise zoomée suit l'entrée sélectionnée.
Cliquez sur une barre pour sélectionner son entrée.

La vue des artefacts conserve le contexte disponible, comme le prompt système,
les définitions d'outils, le contexte de l'invite, les métadonnées de session, l'utilisation et les métadonnées des sous-agents.
Inspecter ce contexte aide à comprendre quelles instructions et quels outils le modèle avait
à disposition. Les métadonnées des sous-agents décrivent les relations enregistrées ; les sessions
enfants distinctes peuvent être ouvertes grâce à leur propre ID de session.

En HTML, sélectionnez une entrée pour ouvrir son inspecteur : les entrées d'outils ont les onglets Entrée, Sortie et
Brut, et les autres entrées ont Contenu et Brut. **Détails de la session** contient
l'utilisation, les résumés des tours, les notes d'enregistrement et tous les fichiers enregistrés. Les grosses traces sont paginées
sans retirer d'enregistrements de la recherche ni de l'export.

La page inclut ses données et ses ressources, fonctionne hors ligne et s'adapte aux écrans étroits.
Sa frise chronologique et son registre s'inspirent de
[la visionneuse de trajectoires de DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness/tree/master/packages/client/ui-trajectory).
Appuyez sur `/` pour rechercher, sur `j` / `k` ou les flèches pour inspecter les entrées adjacentes, sur `v` pour
basculer entre la transcription et tous les enregistrements, sur `e` pour trouver l'erreur suivante, et sur
`Esc` pour fermer l'inspecteur ou effacer les filtres. Des aide-mémoire de raccourcis clavier sont disponibles dans les deux
vues.

Commandes du terminal :

| Touche | Action |
| --- | --- |
| `↑` / `↓`, `j` / `k` | Se déplacer dans le volet ayant le focus |
| `Tab` / `Enter` | Basculer entre la liste et les détails |
| `1`–`5` | Aperçu, détail, E/S de l'outil, JSON brut, artefacts |
| `v` | Basculer entre la transcription et tous les enregistrements bruts |
| `+` / `-` / `0` | Zoomer / dézoomer / réinitialiser la frise chronologique |
| `w` | Basculer la frise chronologique entre temps actif et horloge murale |
| `/` | Rechercher dans le texte des entrées, les E/S des outils et les champs bruts |
| `f` | Faire défiler les types d'entrées |
| `t` | Filtrer sur le tour sélectionné |
| `[` / `]` | Tour précédent / suivant |
| `e` | Aller à l'erreur suivante |
| `J` / `K`, `PgUp` / `PgDn` | Faire défiler les détails / parcourir page par page le volet ayant le focus |
| `Esc` | Effacer la recherche et les filtres ; fermer quand il n'y en a aucun |
| `r` | Prendre un nouvel instantané (`/trace` uniquement) |
| `?` | Afficher l'aide |
| `q` / `Ctrl-C` | Quitter (`Ctrl-C` dans `crok trace view` uniquement) |

Sur les terminaux étroits, `Tab` bascule entre les deux volets pleine largeur. Les terminaux
de moins de 24 lignes masquent les voies de la frise chronologique.

## Ce que les données peuvent vous apprendre

La visionneuse présente les informations enregistrées. Elle ne reconstitue pas un raisonnement du modèle
non enregistré, ne déduit pas d'étape d'exécution cachée et ne traite pas un nombre de jetons manquant comme zéro.
Le fichier de transcription (`chat_history.jsonl`) n'a pas d'horodatages ; les entrées sont donc placées
à l'aide du journal d'événements (`events.jsonl`) et des mises à jour du client (`updates.jsonl`) : par numéro
de tour, ordre des appels de modèle et ID d'appel d'outil. Une entrée qui ne peut pas être associée reste
dans la liste et n'est pas dessinée sur la frise chronologique. Quand le compactage a remplacé la
transcription par un résumé, la transcription est reconstruite à partir des mises à jour du client, qui
omettent le contexte que le harnais a injecté avant le compactage.
Des flux différents peuvent avoir une couverture d'horodatage différente. Le rapport signale
les informations de temps manquantes, les enregistrements mal formés, les données incomplètes et l'ordre
incertain entre flux. L'ordre du flux est conservé là où les horodatages sont indisponibles. Les
mesures de durée proviennent des horodatages ou des champs de durée enregistrés, et non de la
position d'une ligne dans la frise chronologique.

C'est un instantané, pas un suivi en direct. Rouvrez ou régénérez le rapport pour inclure les
nouveaux événements d'une session en cours d'exécution. Les enregistrements d'origine restent disponibles pour
l'inspection même lorsqu'un type d'événement est inconnu de la visionneuse.

Le lecteur accepte jusqu'à 256 MiB par fichier texte, 512 MiB de contenu sélectionné,
1 GiB de données d'archive décompressées et 500 000 événements. Les fichiers trop volumineux sont
signalés dans les notes d'enregistrement ; les archives ou collections d'événements trop volumineuses produisent
une erreur. Les liens symboliques sont ignorés, les archives sont lues sans extraction, et les
pièces jointes binaires restent des références dans les enregistrements bruts. Les points de contrôle de compactage apparaissent
comme des artefacts historiques plutôt que comme des événements en direct supplémentaires.

## Exporter et partager

Consulter une trace n'authentifie pas, ne contacte pas le fournisseur de modèles et n'envoie pas
le contenu de la session. Les exports de traces existants continuent de fonctionner :

```sh
crok trace <session-id> --local -o session.tar.gz
crok trace <session-id> --local --json
```

Le HTML et le JSON contiennent les invites enregistrées, le code source, les arguments des outils, les sorties
et d'autres données de la session. Relisez le contenu avant de le partager. Les nouveaux fichiers de rapport sont
créés avec des permissions réservées au propriétaire sous Unix. La visionneuse n'exécute jamais les appels d'outils
enregistrés et ne traite jamais le texte de la trace comme du HTML.
