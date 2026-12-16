# Règles de projet (AGENTS.md)

Les règles de projet vous permettent de configurer Crok par projet ou par répertoire. En plaçant un fichier AGENTS.md dans votre dépôt, vous pouvez définir des conventions de code, des instructions de compilation, des guides de style et toute autre instruction que Crok doit suivre quand il travaille dans cette base de code. Le chargement au démarrage exige la confiance accordée au dossier (`--trust` ou une autorisation interactive).

---

## Que sont les règles de projet ?

Les règles de projet sont des fichiers Markdown que Crok lit et ajoute à son contexte. Crok suit leur contenu pour chaque interaction dans cette arborescence.

C'est le mécanisme principal pour apprendre à Crok les conventions de votre projet, afin de ne pas avoir à les répéter à chaque session.

---

## Noms de fichiers pris en charge

Crok recherche ces noms de fichiers (dans cet ordre) dans chaque répertoire :

- `Agents.md`
- `Claude.md`
- `CLAUDE.md`
- `CLAUDE.local.md`
- `AGENT.md`
- `AGENTS.md`

Crok charge chaque fichier correspondant d'un répertoire ; un dossier qui contient à la fois `AGENTS.md` et `CLAUDE.md` apporte donc les deux. Sur les systèmes de fichiers insensibles à la casse, les noms qui désignent le même fichier (comme `Agents.md` et `AGENTS.md`) sont dédoublonnés et comptés une seule fois. `Claude.md`, `CLAUDE.md` et `CLAUDE.local.md` sont pris en charge pour la compatibilité avec les workflows de Claude Code. Quand la compatibilité Claude est activée (par défaut), Crok analyse aussi votre répertoire personnel `~/.claude/` à la recherche de ces noms de fichiers et, à chaque niveau de répertoire, examine `.claude/CLAUDE.md` et `.claude/CLAUDE.local.md` -- les emplacements que Claude Code utilise pour la mémoire de projet. Avec la compatibilité Cursor activée, le répertoire personnel `~/.cursor/` est analysé de la même façon.

### Répertoires de règles

En plus des fichiers AGENTS.md, Crok recherche des fichiers `*.md` dans des répertoires de règles à chaque niveau (`<dir>`), de la racine du dépôt au répertoire de travail courant :

| Emplacement | Remarques |
|----------|-------|
| `<dir>/.grok/rules/` | Toujours analysé |
| `<dir>/.claude/rules/` | Compatibilité Claude (configurable) |
| `<dir>/.cursor/rules/` | Compatibilité Cursor (configurable) |

Crok analyse aussi les règles du répertoire personnel, quel que soit son point de départ. Ces racines sont déjà propres à chaque éditeur ; les règles se trouvent donc directement sous `rules/` :

| Emplacement | Remarques |
|----------|-------|
| `$CROK_HOME/rules/` (par défaut `~/.crok/rules/`) | Toujours analysé ; s'applique à tous les projets |
| `~/.claude/rules/` | Contrôlé par `compat.claude.rules` |
| `~/.cursor/rules/` | Contrôlé par `compat.cursor.rules` |
| Chaque entrée de `[paths] extra_rule_dirs` | Tout répertoire absolu que vous listez dans `config.toml` ; `~` est développé |

Les règles du répertoire personnel se chargent d'abord, dans l'ordre du tableau, suivies des fichiers du projet, de la racine du dépôt au répertoire courant. Les fichiers sont classés par ordre alphabétique dans chaque répertoire de règles. Pour charger des règles depuis un répertoire qui ne fait pas partie des emplacements intégrés, listez-le sous `[paths]` :

```toml
[paths]
extra_rule_dirs = ["~/team-rules", "/opt/company/grok-rules"]
```

Chaque `*.md` situé directement dans un répertoire listé est chargé comme règle (les sous-répertoires ne sont pas analysés), dans tous les projets et indépendamment de la confiance accordée au dossier, du `.gitignore` du dépôt ou des cellules de compatibilité ; le modèle les reçoit comme règles utilisateur et `crok inspect` les liste comme `global`. Les entrées doivent être absolues ou commencer par `~/` ; une entrée relative ou manquante ne charge rien. `/import-claude` écrit ici votre `~/.claude/rules/` existant afin qu'il continue de se charger après la désactivation de l'analyse de compatibilité Claude. Les cellules `rules` de chaque éditeur contrôlent les règles du répertoire personnel et celles du projet indépendamment des cellules `agents` correspondantes. La cellule `agents` de Claude contrôle les fichiers nommés sous `~/.claude/` et les `<dir>/.claude/CLAUDE*.md` du projet ; les noms génériques de premier niveau comme `Claude.md`, `CLAUDE.md` et `CLAUDE.local.md` restent reconnus. Voir [Configuration](05-configuration.md#harness-compatibility).

---

## Comment fonctionne la découverte

Crok recherche les règles de projet dans cet ordre :

1. **Règles du répertoire personnel** : `$CROK_HOME`, puis les sources `~/.claude/` et `~/.cursor/` activées, puis `[paths] extra_rule_dirs`
2. **Règles du dépôt** : si l'on est dans un dépôt git, chaque répertoire de la racine du dépôt jusqu'au répertoire de travail courant (inclus)
3. **Répertoire courant uniquement** : si l'on n'est pas dans un dépôt git, seulement le répertoire de travail courant

### Exemple

Soit cette structure de projet :

```
~/projects/my-app/
  AGENTS.md              # "Use TypeScript. Follow ESLint rules."
  src/
    AGENTS.md            # "Prefer functional components."
    components/
      AGENTS.md          # "Use CSS modules for styling."
```

Quand Crok s'exécute dans `~/projects/my-app/src/components/`, il charge les trois fichiers. Les instructions s'accumulent, et Crok les voit donc toutes.

### Les fichiers les plus profonds sont prioritaires

Crok ordonne les fichiers de la racine du dépôt au répertoire de travail courant ; les fichiers des répertoires plus profonds apparaissent donc plus tard dans son contexte et sont prioritaires en cas d'instructions contradictoires. Dans l'exemple ci-dessus, si la racine dit « Use styled-components » mais que `components/AGENTS.md` dit « Use CSS modules », l'instruction CSS modules l'emporte parce qu'elle apparaît plus tard.

### Comportement du chargement automatique

- Crok charge automatiquement les fichiers de la racine du dépôt au répertoire de travail courant au démarrage de la session.
- Quand Crok lit, liste ou modifie des fichiers dans des répertoires extérieurs à cet ensemble initial, il détecte les fichiers d'instructions de projet qui s'y trouvent, note leurs chemins et les lit lorsqu'ils s'appliquent à la tâche.

---

## Que mettre dans les règles de projet

### Conventions de code

```markdown
# Coding Standards

- Use TypeScript for all new code
- Prefer functional components with hooks over class components
- Use `const` by default; only use `let` when reassignment is needed
- Maximum line length: 100 characters
```

### Instructions de compilation et de test

```markdown
# Build & Test

- Run `npm test` before committing
- Use `npm run lint` to check code style
- Build with `npm run build` -- ensure no TypeScript errors
- Integration tests: `npm run test:e2e` (requires Docker)
```

### Guides de style

```markdown
# Style Guide

- Follow the Airbnb JavaScript Style Guide
- Use 2-space indentation
- Always use trailing commas in multi-line arrays/objects
- Prefer template literals over string concatenation
```

### Exigences pour les PR et les commits

```markdown
# Version Control

- Write commit messages in conventional commits format
- Prefix branch names with `feature/`, `fix/`, or `chore/`
- All PRs require at least one approval before merge
- Squash-merge feature branches
```

### Notes d'architecture

```markdown
# Architecture

- API routes go in `src/routes/` with one file per resource
- Business logic goes in `src/services/`
- Database queries go in `src/repositories/`
- Never import from `src/routes/` in `src/services/`
```

---

## Limiter la portée des règles à des sous-répertoires

Les fichiers AGENTS.md s'appliquent à toute l'arborescence dont leur dossier est la racine. Servez-vous-en pour fournir des instructions différentes selon les parties de votre base de code :

```
my-monorepo/
  AGENTS.md                    # Monorepo-wide rules
  packages/
    frontend/
      AGENTS.md                # "Use React. Prefer CSS modules."
    backend/
      AGENTS.md                # "Use Express. Follow REST conventions."
    shared/
      AGENTS.md                # "No framework-specific code in this package."
```

---

## Options de règles de session

Pour ajouter des règles à une seule session sans modifier de fichiers, passez `--rules` (alias `--append-system-prompt`) :

```bash
crok --rules "Always use TypeScript. Prefer functional components."
```

Crok ajoute ce texte à la fin du prompt système de la session. Utilisez-le pour une personnalisation propre à la session.

Pour remplacer entièrement le prompt système, passez `--system-prompt-override` (alias `--system-prompt`). Crok utilise le texte tel quel et ignore à la fois le prompt système par défaut et `--rules`. (Le texte passé avec `--rules`, en revanche, est enveloppé dans un bloc `<human_rules>` et ajouté au prompt par défaut.)

---

## Taille des fichiers

Crok charge chaque fichier d'instructions de projet en entier ; il n'y a ni plafond de caractères ni troncature. Malgré cela, gardez des instructions concises et ciblées. Des règles plus courtes et précises sont plus faciles à suivre pour Crok que des règles longues, et chaque fichier chargé consomme du contexte.

---

## Filtrage par gitignore

Les fichiers ignorés par `.gitignore` sont ignorés pendant la découverte. Pour garder des réglages personnels hors du dépôt partagé, ajoutez à gitignore un nom de fichier reconnu comme `CLAUDE.local.md` :

```gitignore
# .gitignore
CLAUDE.local.md
```

Comme fichiers d'instructions de premier niveau, Crok ne découvre que les noms de fichiers reconnus listés sous [Noms de fichiers pris en charge](#supported-file-names) — pas des noms personnalisés comme `AGENTS.local.md` ou `notes.md`. (Dans un répertoire de règles tel que `.grok/rules/`, tout fichier `*.md` est chargé quel que soit son nom.)

---

## Le répertoire de projet .grok/

Au-delà des fichiers AGENTS.md, le répertoire `.grok/` à la racine de votre projet peut contenir d'autres éléments de configuration au niveau du projet :

| Chemin | Rôle |
|------|---------|
| `.grok/config.toml` | Serveurs MCP, plugins et règles d'autorisation à portée de projet (les autres paramètres ne se chargent que depuis `~/.crok/config.toml`) |
| `.grok/skills/` | Définitions de skills à portée de projet |
| `.grok/plugins/` | Plugins à portée de projet |
| `.grok/agents/` | Définitions d'agents à portée de projet |
| `.grok/hooks/` | Hooks de cycle de vie à portée de projet |
| `.grok/lsp.json` | Configuration des serveurs LSP |

Tout ceci est facultatif. Consultez les guides respectifs pour les détails de chaque élément.

---

## Inspecter les règles chargées

Utilisez `crok inspect` pour voir toutes les instructions de projet chargées :

```bash
crok inspect
```

Cela montre chaque fichier d'instructions de projet trouvé, avec son chemin et son nombre approximatif de jetons. Utilisez-le pour vérifier que Crok prend bien en compte vos règles.

---

## Bonnes pratiques

1. **Commencez par la racine.** Mettez les règles les plus importantes, valables pour tout le projet, dans le AGENTS.md à la racine du dépôt.

2. **Soyez précis.** « Use TypeScript » vaut mieux que « Use modern JavaScript ». « Run `cargo fmt` before committing » vaut mieux que « Format your code ».

3. **Restez bref.** Des instructions concises ont plus de chances d'être suivies que des instructions longues.

4. **Utilisez la portée par sous-répertoire pour les gros dépôts.** Différentes parties d'un monorepo peuvent avoir des conventions différentes. Utilisez un AGENTS.md par répertoire pour limiter correctement la portée des règles.

5. **Placez vos règles sous gestion de versions.** Validez AGENTS.md dans le dépôt pour que toute l'équipe en profite. Les réglages propres à un utilisateur ont leur place dans `~/.crok/` (règles globales).

6. **Ne dupliquez pas la documentation.** AGENTS.md doit contenir des instructions exploitables, pas une copie du README de votre projet. Mettez des liens vers la documentation externe si nécessaire.

7. **Relisez régulièrement.** À mesure que votre projet évolue, mettez à jour vos règles pour qu'elles correspondent aux conventions actuelles.
