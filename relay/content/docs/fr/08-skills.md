# Skills

Les skills sont des paquets de prompts réutilisables qui étendent Crok avec des instructions propres à une tâche. Ils vous permettent de capturer une fois pour toutes une procédure répétable, au lieu de la réexpliquer à chaque session. La découverte au démarrage ignore les skills et commandes de projet situés dans des dossiers non fiables.

---

## Qu'est-ce qu'un skill ?

Un skill est un répertoire qui contient un fichier `SKILL.md`. Son corps en Markdown explique à Crok comment traiter un type de tâche précis : instructions pas à pas, conventions et schémas d'utilisation des outils.

Utilisez un skill pour une procédure répétable trop spécifique pour AGENTS.md mais trop longue à retaper. Crok n'active un skill que lorsqu'il s'applique à votre tâche en cours.

---

## Emplacements des skills

Crok découvre les skills dans ces répertoires, par ordre de priorité :

| Emplacement | Portée | Priorité | Remarques |
|----------|-------|----------|-------|
| `./.grok/skills/`, `./.grok/commands/` | Local (CWD) | La plus haute | Skills du répertoire courant / fichiers Markdown de commandes historiques |
| `<repo_root>/.grok/skills/`, `…/commands/` | Dépôt | Moyenne | Partagés dans tout le dépôt |
| `~/.crok/skills/`, `~/.crok/commands/` | Utilisateur | La plus basse | Skills personnels pour tous les projets |
| `~/.claude/skills/`, `~/.claude/commands/` | Utilisateur | La plus basse | Compatibilité avec Claude Code (configurable) |
| `./.claude/skills/`, `./.claude/commands/` | Local / Dépôt | Haute | Skills Claude du projet et commandes slash personnalisées historiques |
| `~/.cursor/skills/` | Utilisateur | La plus basse | Compatibilité avec Cursor (configurable) |
| `./.cursor/skills/` | Local / Dépôt | Haute | Skills Cursor du projet (lorsque les skills de compatibilité Cursor sont activés) |

Crok dédoublonne les skills par nom -- un emplacement de priorité plus haute remplace un emplacement de priorité plus basse. Crok analyse aussi `.agents/skills/` (et `commands/`) à chaque niveau (en plus de `.grok/`) et parcourt tous les répertoires entre votre répertoire de travail et la racine du dépôt.

Les fichiers `*.md` à plat sous un répertoire `commands/` deviennent des commandes slash invocables par l'utilisateur (nom du fichier sans extension = nom de la commande), conformément à la disposition historique des commandes personnalisées de Claude Code.

La découverte des skills et des commandes n'utilise **pas** `.gitignore`. Les chemins sous les racines de skills connues (`.grok/`, `.agents/`, `.claude/`, `.cursor/`) se chargent toujours lorsqu'ils sont présents sur le disque — les équipes ignorent souvent `.claude/**` comme configuration locale tout en s'attendant à ce que les commandes de projet de type `/frontend` fonctionnent. Pour masquer un skill, utilisez `[skills] ignore` dans la configuration (et non les règles d'ignorance du dépôt).

Crok analyse par défaut les répertoires de skills de Claude et de Cursor. Pour arrêter d'analyser un éditeur, définissez sa cellule `skills` sur `false` sous `[compat.cursor]` ou `[compat.claude]` dans `~/.crok/config.toml`, ou définissez la variable d'environnement `CROK_CURSOR_SKILLS_ENABLED` ou `CROK_CLAUDE_SKILLS_ENABLED` sur `false`. Voir [Configuration](05-configuration.md#harness-compatibility) pour plus de détails. Crok filtre toujours les skills par défaut fournis par les éditeurs (comme `shell`, `canvas` et `statusline` de Cursor), quels que soient ces réglages.

### Répertoires de skills supplémentaires

Ajoutez des répertoires, excluez des chemins ou désactivez des skills individuels via `[skills]` dans `~/.crok/config.toml` :

```toml
[skills]
paths = ["~/my-team-skills"]          # Additional directories to scan
ignore = ["~/my-team-skills/wip"]     # Paths to exclude (hidden entirely)
disabled = ["wip-skill"]              # Skill names to keep listed but inactive
```

Chaque entrée de `paths` est un fichier `SKILL.md` ou un répertoire que Crok parcourt récursivement. `ignore` masque complètement un skill ; `disabled` le garde dans la liste mais l'exclut du prompt système et de l'invocation. `paths` et `ignore` prennent des chemins du système de fichiers et prennent en charge l'expansion de `~` ; `disabled` prend des noms de skills.

`[paths] extra_skill_dirs` est écrit par `/import-claude`. Il n'injecte pas de skills. Placez les répertoires supplémentaires dans `[skills] paths`.

---

## Créer un skill

### Structure des répertoires

Chaque skill vit dans son propre répertoire avec un fichier `SKILL.md` :

```
~/.crok/skills/
  commit/
    SKILL.md
  review-pr/
    SKILL.md
  deploy/
    SKILL.md
```

### Format de SKILL.md

Un fichier de skill comporte un frontmatter YAML suivi d'instructions en Markdown :

```markdown
---
name: commit
description: Create well-formatted git commits following conventional commit standards. Use when the user wants to commit changes or asks for /commit.
---

# Git Commit Skill

Review staged changes and create a commit with a clear, conventional message.

## Steps

1. Run `git diff --staged` to see changes
2. Summarize what changed and why
3. Create commit message following conventional commits format
4. Run `git commit -m "..."` with the message
```

### Champs essentiels du frontmatter

| Champ | Description |
|-------|-------------|
| `name` | Identifiant du skill. Utilisez des lettres minuscules, des chiffres et des tirets, jusqu'à 64 caractères. Crok convertit les espaces et les tirets bas en tirets. Si vous omettez `name`, Crok utilise le nom du répertoire du skill. |
| `description` | Ce que fait le skill et quand l'utiliser. Crok la lit pour décider d'invoquer ou non le skill. Si vous l'omettez, Crok utilise le premier paragraphe du corps. |

Rédigez une `description` précise. Elle détermine quand Crok invoque le skill automatiquement. Nommez les formulations déclencheuses et les cas d'usage.

### Champs optionnels du frontmatter

Les clés de frontmatter de plusieurs mots utilisent le kebab-case (les clés d'un seul mot comme `model` s'écrivent telles quelles).

| Champ | Description |
|-------|-------------|
| `when-to-use` | Formulations déclencheuses pour l'invocation automatique, séparées de `description`. |
| `allowed-tools` | Outils que le skill utilise, sous forme de liste YAML ou de chaîne séparée par des virgules ou des espaces. |
| `argument-hint` | Texte d'indication affiché dans l'autocomplétion des commandes slash (par exemple, `commit message`). |
| `user-invocable` | Indique si vous pouvez exécuter le skill comme commande slash. Vaut `true` par défaut ; définissez `false` pour le masquer des commandes slash. (Pour empêcher le modèle d'invoquer un skill, définissez plutôt `disable-model-invocation`.) |
| `disable-model-invocation` | Lorsque `true`, seule votre commande slash exécute le skill -- le modèle ne peut pas l'invoquer automatiquement. Vaut `false` par défaut. |
| `model` | Modèle de remplacement pour exécuter le skill. |
| `effort` | Remplacement de l'effort de raisonnement. |
| `license` | Identifiant de licence (par exemple, `Apache-2.0`). |
| `compatibility` | Prérequis d'environnement (par exemple, `Requires git, docker, jq`). |
| `metadata` | Paires clé-valeur de chaînes arbitraires. Crok met en avant `metadata.author` et `metadata.short-description` pour l'affichage. |

---

## Créer des skills avec /create-skill

La commande `/create-skill` vous guide de façon interactive pour construire un nouveau skill. Crok demande ce que vous voulez, rédige les fichiers et les écrit sur le disque.

### Fonctionnement

Lorsque vous exécutez `/create-skill`, Crok :

1. **Recueille les besoins.** Crok demande le nom du skill, la portée dans laquelle l'enregistrer et une description du workflow que vous voulez capturer. Utilisez un nom avec des lettres minuscules, des chiffres et des tirets (2 à 64 caractères, commençant et finissant par une lettre ou un chiffre).

2. **Rédige la description.** Crok écrit une `description` qui indique ce que fait le skill, les formulations qui le déclenchent et le nom de la commande slash. Vous approuvez ou modifiez le brouillon avant de continuer.

3. **Crée le répertoire du skill.** Crok crée le répertoire `<scope>/.grok/skills/<name>/`, ainsi que des sous-répertoires `scripts/` ou `references/` lorsque le skill en a besoin.

4. **Écrit SKILL.md.** Crok écrit le frontmatter (`name` et `description`) et un corps d'instructions en Markdown, ainsi que les éventuels fichiers de support.

5. **Vérifie et confirme.** Crok relit le fichier, confirme qu'il s'est écrit correctement et vous indique comment exécuter le skill.

### Choisir une portée

Crok demande où enregistrer le skill :

- **Projet** (`<repo_root>/.grok/skills/<name>/`) -- disponible uniquement dans ce dépôt et partageable avec vos coéquipiers via le contrôle de version. Crok recommande cette portée à l'intérieur d'un dépôt git.
- **Utilisateur** (`~/.crok/skills/<name>/`) -- disponible dans tous vos projets.

Pour distribuer un skill à toute une équipe ou organisation, empaquetez-le dans un plugin et publiez-le via une marketplace. Voir [Créer votre propre marketplace](09-plugins.md#create-your-own-marketplace) et [Distribuer dans une organisation](09-plugins.md#distribute-across-an-organization).

Le nouveau skill apparaît dans le menu slash en quelques secondes, car Crok recharge les skills lorsque les fichiers changent sur le disque.

---

## Utiliser les skills

### Exécuter un skill par son nom

Chaque skill est une commande slash portant son nom. Exécutez-en un en tapant son nom :

```
/commit              # Runs the "commit" skill
/review-pr           # Runs the "review-pr" skill
```

Exécuter un skill charge ses instructions dans la conversation et demande au modèle de les suivre. Pour passer des arguments, tapez-les après le nom :

```
/commit fix the build
```

Pour parcourir vos skills, tapez `/` pour ouvrir le menu des commandes slash. Crok liste toutes les commandes intégrées et tous les skills et les filtre au fil de votre saisie. Pour lister les skills depuis la ligne de commande, exécutez plutôt `crok inspect` (voir [Afficher les détails d'un skill](#viewing-skill-details)).

### Noms qualifiés

Lorsque le nom d'un skill entre en collision avec un autre skill ou une commande intégrée, Crok garde **les deux** invocables. La commande intégrée garde le nom simple (`/compact`, `/model`, …). Le skill est proposé sous un nom qualifié préfixé par sa portée -- `local:`, `repo:`, `user:` ou le nom du plugin :

```
/local:commit        # The "commit" skill from ./.grok/skills/
/user:commit         # The "commit" skill from ~/.crok/skills/
/acme:login          # A plugin skill named "login" (built-in /login is unchanged)
```

Taper `/compact` dans le menu slash affiche les deux lignes, avec un badge **built-in** ou **skill · nom-du-plugin** aligné à droite pour les distinguer. Renommez le skill (ou son répertoire) si vous voulez le nom simple `/name` pour le skill.

`crok inspect` marque les skills en collision avec `[collides with /login → /acme:login]`.

### Invocation automatique

Crok peut invoquer un skill de lui-même lorsqu'il reconnaît une tâche pertinente. Crok compare votre prompt aux champs `description` et `when-to-use` du skill ; rédigez donc les deux pour décrire la situation déclenchante.

Par exemple, si la description d'un skill indique « Use when the user wants to commit changes », dire « commit my changes » peut déclencher ce skill automatiquement. Pour exiger une commande slash explicite et empêcher l'invocation automatique, définissez `disable-model-invocation: true` dans le frontmatter.

---

## Afficher les détails d'un skill

Exécutez `crok inspect` pour voir tous les skills que Crok découvre, ainsi que le reste de votre configuration :

```bash
crok inspect          # Human-readable summary
crok inspect --json   # Machine-readable report
```

Dans la sortie lisible, la section Skills liste le nom de chaque skill et sa source -- `project`, `user`, `bundled`, `config` (une entrée de `[skills].paths`), `server` (skills synchronisés depuis le magasin de skills dans les espaces de travail gérés) ou `plugin: <name>`. Crok marque `[disabled]` tout skill désactivé via `[skills].disabled` ou provenant d'une surface d'éditeur désactivée.

Le rapport respecte votre configuration `[skills]` de la même façon qu'une session en direct : les skills de `paths` sont listés, les skills sous un préfixe `ignore` sont masqués, et les skills nommés dans `disabled` restent listés mais marqués `[disabled]`.

Le rapport `--json` inclut le détail complet de chaque skill : son `name`, sa `description`, sa `source` (avec le chemin du fichier SKILL.md) et l'indicateur `userInvocable`. Les skills dont le nom slash simple est disputé — par une commande intégrée ou par un autre skill — incluent aussi `collidesWith` (le nom disputé) et `invocableAs` (la commande qualifiée à taper).

---

## Skills intégrés et skills de plugins

Crok distribue les skills de la plateforme séparément de vos skills personnels. Les skills intégrés sont mis en cache sous `~/.crok/bundled/skills/` ; Crok ne les écrit jamais dans `~/.crok/skills/`. Un skill local, de dépôt ou d'utilisateur de même nom remplace la copie intégrée. `crok inspect` étiquette chaque définition selon sa source réelle. (Un skill de plugin de même nom ne remplace pas un skill natif ; il reste disponible sous sa forme qualifiée `plugin:name`.)

Les skills peuvent aussi provenir de plugins. Lorsque vous installez un plugin qui inclut des skills, ils apparaissent à côté de vos skills d'utilisateur et de projet. `crok inspect` étiquette chaque skill fourni par un plugin avec sa source sous la forme `plugin: <name>`.

Voir le [guide des plugins](09-plugins.md) pour en savoir plus sur l'installation de plugins qui fournissent des skills.

---

## Bonnes pratiques

1. **Rédigez des descriptions précises.** La description pilote l'invocation automatique. « Create git commits » est trop vague ; « Create well-formatted git commits following conventional commit standards. Use when the user wants to commit changes or asks for /commit. » fonctionne mieux.

2. **Incluez des étapes concrètes.** Les skills fonctionnent mieux lorsqu'ils donnent à Crok une procédure claire et ordonnée à suivre.

3. **Citez les outils par leur nom.** Lorsqu'un skill s'appuie sur des outils précis (comme `run_terminal_cmd` ou `search_replace`), nommez-les pour que le modèle sache lesquels utiliser.

4. **Gardez des skills ciblés.** Écrivez un skill par workflow. Un skill « deploy » et un skill « rollback » fonctionnent mieux qu'un seul skill « deploy-and-rollback ».

5. **Versionnez les skills de projet.** Commitez `.grok/skills/` dans votre dépôt pour que toute l'équipe en profite. Les skills d'utilisateur dans `~/.crok/skills/` restent personnels et non partagés.

6. **Testez en l'exécutant.** Invoquez `/name` et vérifiez que le skill fonctionne avant de vous reposer sur l'invocation automatique.

7. **Gardez le corps sous la limite de lecture de fichier.** Crok insère en ligne au plus les 25 000 premiers tokens du corps d'un skill (la même limite que `read_file`). Placez les longs documents de référence dans des fichiers voisins et dites à Crok de les lire avec un décalage et une limite de lignes.
