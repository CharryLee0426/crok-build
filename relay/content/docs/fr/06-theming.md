# Thèmes et personnalisation de l'apparence

Crok Build tire toutes les couleurs du TUI d'un thème central. Vous pouvez changer de thème pendant l'exécution de Crok, partager un même réglage de thème avec Crok Desktop, et ajuster la disposition de l'historique de défilement, les animations et le style des blocs via les fichiers de configuration.

---

## Thèmes disponibles

Crok inclut six thèmes intégrés, plus une option `auto` qui est sombre dans le terminal et suit l'apparence de votre système dans Crok Desktop :

| Thème | Noms de configuration | Description | Truecolor requis |
|-------|-------------|-------------|--------------------|
| **GrokNight** | `groknight`, `grok-night`, `dark` | Base sombre neutre avec un accent magenta. Thème par défaut. Se quantifie proprement sur les terminaux 256 couleurs et 16 couleurs. | Non |
| **GrokDay** | `grokday`, `grok-day`, `light`, `day` | Thème clair pour les fonds de terminal lumineux. | Non |
| **TokyoNight** | `tokyonight`, `tokyo-night`, `tokyo` | Fonds sombres aux reflets bleutés issus de la palette Tokyo Night. Perd son caractère une fois quantifié. | Oui |
| **RosePineMoon** | `rosepine`, `rose-pine`, `rosepine-moon`, `rose-pine-moon` | Palette sombre sourdine avec des accents mauve, de la famille Rosé Pine. | Oui |
| **OscuraMidnight** | `oscura`, `oscura-midnight` | Base sombre profonde avec des accents violets. | Oui |
| **Terminal** | `terminal`, `terminal-default`, `transparent`, `native` | Les couleurs propres à votre terminal : aucun fond à lui, de sorte que le canevas du terminal (translucidité, images de fond) reste visible. | Non |

Les noms de thèmes ne sont pas sensibles à la casse. L'option `auto` (alias `system`) est décrite sous [Thème automatique](#auto-theme).

### Thème Terminal

`terminal` ne peint aucun fond de surface et ne définit presque aucune couleur en propre — tout vient de votre profil de terminal. L'historique de défilement, le champ de saisie, les fenêtres modales et la ligne d'état laissent le canevas du terminal visible (une fenêtre translucide ou avec image de fond transparaît à travers Crok comme à travers votre shell), le texte courant utilise le premier plan par défaut du terminal, et les accents (erreurs, diffs, liens, syntaxe) viennent de la palette ANSI de 16 couleurs de votre profil. Comme il emprunte les couleurs de votre profil au lieu de supposer un fond clair ou sombre, il reste lisible sur n'importe quel profil sans détection de l'apparence, et il s'affiche de façon identique à toutes les profondeurs de couleur.

Le thème ne peint aucun fond : vos messages s'affichent en gras plutôt que sur une bande, les menus et les panneaux d'invite reposent directement sur le canevas du terminal, et la ligne sélectionnée ou survolée dans un menu utilise la vidéo inverse (l'échange premier plan/arrière-plan propre à votre terminal), de sorte que chaque combinaison reste lisible sur n'importe quel profil. Les éléments décoratifs — bordures au repos, séparateurs, curseur de la barre de défilement — utilisent le *noir brillant* ANSI comme premier plan, l'emplacement de palette que votre profil règle comme sa propre teinte atténuée. Le chrome ayant le focus, comme la bordure active du champ de saisie, garde le premier plan par défaut complet pour que le focus ressorte. Crok laisse aussi la couleur de votre curseur intacte avec ce thème (les autres thèmes la recolorent avec leur accent).

```toml
[ui]
theme = "terminal"
```

Le contraste ne vaut que ce que vaut votre profil de terminal : un profil dont l'emplacement noir brillant est très sombre affichera des séparateurs ternes, car Crok dérive tout de votre palette au lieu de coder des couleurs en dur.

Le thème est déployé progressivement. Tant que le déploiement n'a pas atteint votre compte, il est masqué dans `/theme` et `/settings`, ses noms ne sont pas reconnus, et un `theme = "terminal"` configuré se rabat sur le thème par défaut. Définissez `CROK_TERMINAL_THEME=1` (ou `[features] terminal_theme = true` dans `config.toml`) pour l'activer localement avant le déploiement.

### Le mode minimal n'a pas de thème

Le **mode minimal** (`--minimal`) s'affiche toujours avec une seule palette fixe native au terminal et ignore entièrement les réglages `theme` (ils s'appliquent toujours au TUI complet). Le mode minimal dessine directement sur le fond de votre terminal ; il utilise donc le premier plan et l'arrière-plan par défaut de votre terminal ainsi que sa palette ANSI de 16 couleurs — les mêmes couleurs que `git` ou `ls` — ce qui reste lisible sur n'importe quel profil de terminal clair ou sombre sans détection ni configuration. `/theme` et les lignes de thème dans `/settings` ne sont pas disponibles en mode minimal.

La coloration syntaxique en mode minimal ne bascule **pas** entre des fichiers de thème clair et sombre (la détection de polarité est volontairement évitée). Les jetons proches du gris héritent du premier plan par défaut du terminal ; les jetons chromatiques utilisent les accents ANSI de base (rouge/vert/jaune/bleu/magenta/cyan) afin que la sortie de lecture de fichiers et le code délimité restent lisibles sur les profils clairs comme sombres.

---

## Changer de thème

### Dans le TUI

Exécutez la commande slash `/theme` (alias `/t`) pour ouvrir le sélecteur de thème. Pendant que vous parcourez la liste avec les touches fléchées, Crok prévisualise chaque thème en temps réel. Appuyez sur Enter pour appliquer et enregistrer votre choix, ou sur Escape pour revenir en arrière. Saisir du texte filtre la liste selon n'importe quel nom de configuration d'un thème : `/theme transparent` la réduit donc à la ligne Terminal.

Pour changer sans passer par le sélecteur, indiquez directement un nom :

```
/theme tokyonight
```

Valider `/theme` seul -- sans choisir dans le sélecteur -- passe au thème suivant.

### Via le fichier de configuration

Définissez le thème dans `~/.crok/config.toml` :

```toml
[ui]
theme = "tokyonight"
```

---

## Thème automatique

`[ui].theme` est partagé par le terminal et Crok Desktop. Définissez-le sur `auto` et chacun applique sa propre règle :

```toml
[ui]
theme = "auto"
```

| Client | Avec `theme = "auto"` |
|--------|-----------------------|
| **Terminal** | Toujours sombre, quelle que soit l'apparence de votre système d'exploitation. |
| **Crok Desktop** | Suit l'apparence claire/sombre de votre système d'exploitation et change avec elle. |

Dans le terminal, `auto` affiche **GrokNight**. Choisissez un autre thème sombre avec `auto_dark_theme` :

```toml
[ui]
theme = "auto"
auto_dark_theme = "tokyonight"
```

`auto_light_theme` est toujours accepté, mais le terminal ne l'utilise jamais. Pour un terminal clair, choisissez un thème clair par son nom, par exemple `theme = "grokday"`.

`theme = "system"` est un alias de `theme = "auto"`.

Vous pouvez aussi définir `CROK_THEME` (ou `LC_GROK_THEME`) pour forcer un thème ou `auto` sans modifier `config.toml`. Cela ne s'applique qu'au terminal : `CROK_THEME=grokday crok` donne donc un terminal clair tandis que Crok Desktop continue de suivre le système.

### Via le panneau Réglages

Exécutez `/settings` (alias `/config`) et ouvrez la catégorie **Apparence** pour définir interactivement le **Thème sombre automatique**. Sélectionner `auto` dans le sélecteur `/theme` y fait passer le terminal.

---

## Détection de la prise en charge des couleurs

Au démarrage, Crok détecte le niveau de capacité de couleur de votre terminal :

| Niveau | Description | Détection |
|-------|-------------|-----------|
| **Truecolor** (24 bits) | Couleur RVB complète. Tous les thèmes s'affichent comme prévu. | `COLORTERM=truecolor` ou capacité de terminal équivalente |
| **256 couleurs** | Palette indexée. Les valeurs RVB sont associées à l'entrée de palette la plus proche. | xterm-256color standard |
| **16 couleurs** | Noms ANSI uniquement. Les couleurs sont associées à la couleur ANSI la plus proche. | Prise en charge de base du terminal |

Quand vous définissez `NO_COLOR`, Crok n'émet aucune couleur et s'affiche en monochrome.

Exécutez `/doctor` pour voir le niveau de couleur détecté et les thèmes disponibles sur ce terminal. Si le truecolor est indisponible, Doctor affiche les étapes de configuration correspondantes ou explique la limitation du terminal.

### Quantification automatique

Chaque thème est défini avec des valeurs RVB complètes. Au démarrage, Crok quantifie toutes les couleurs pour correspondre au niveau de capacité détecté. Cela signifie que :

- Sur les terminaux **truecolor**, les couleurs passent sans changement.
- Sur les terminaux **256 couleurs**, chaque valeur RVB est associée à l'entrée de palette indexée la plus proche.
- Sur les terminaux **16 couleurs**, les couleurs correspondent à des noms ANSI.

GrokNight et GrokDay utilisent des gris neutres qui se quantifient proprement. TokyoNight, RosePineMoon et OscuraMidnight utilisent des fonds teintés distinctifs qui perdent leur caractère une fois quantifiés, ce qui explique pourquoi le sélecteur de thème les masque sur les terminaux non truecolor.

### Couleurs générées à l'exécution

Les couleurs générées à l'exécution (coloration syntaxique, mélange d'arrière-plan) sont aussi quantifiées par le même pipeline, ce qui garantit une apparence cohérente sur tous les types de terminaux.

---

## Couleur du curseur

Crok définit le curseur de votre terminal sur la couleur `accent_user` du thème actuel à l'aide de la séquence d'échappement OSC 12, pour indiquer une session Crok active. La couleur du curseur est :

- Appliquée au démarrage et au changement de thème.
- Réinitialisée à celle par défaut du terminal à la sortie via OSC 112.

Cela fonctionne dans les terminaux qui prennent en charge OSC 12 (la plupart des terminaux modernes).

---

## Mode compact

Activez ou désactivez le mode compact avec la commande slash `/compact-mode`. Le mode compact :

- Supprime le remplissage vertical extérieur (les marges haut/bas passent à 0).
- Réduit le remplissage horizontal au minimum (1 colonne).
- Réduit le remplissage supérieur dans la zone d'invite et les blocs d'information.

Le réglage est persisté dans `~/.crok/config.toml` sous `[ui].compact_mode` et survit aux redémarrages.

Utilisez le mode compact sur les petits écrans pour maximiser la zone de contenu.

---

## Coloration syntaxique

Crok embarque trois fichiers `.tmTheme` pour la coloration syntaxique des blocs de code et en sélectionne un selon le thème actif :

- `grok-night.tmTheme` -- GrokNight, RosePineMoon et OscuraMidnight
- `grok-day.tmTheme` -- GrokDay
- `tokyo-night.tmTheme` -- TokyoNight

Crok sélectionne automatiquement le fichier correspondant quand vous changez de thème. Les fichiers `.tmTheme` sont intégrés au binaire : vous ne pouvez donc pas les remplacer par les vôtres.

---

## Personnalisation avancée avec pager.toml

Pour un contrôle fin de l'apparence du TUI, créez `~/.crok/pager.toml`. Ce fichier contrôle la disposition de l'historique de défilement, le style des blocs, les animations, et plus encore. Tous les réglages ont des valeurs par défaut ; ne précisez que celles que vous remplacez. (Les builds de développement génèrent ce fichier comme un modèle dont chaque valeur par défaut est commentée — décommentez une ligne pour la remplacer ; les valeurs commentées continuent de suivre les futures valeurs par défaut.)

### Disposition

Contrôlez le remplissage de la zone d'affichage et l'espacement des blocs :

```toml
[scrollback.layout]
outer_vpad = 1          # Vertical padding (top/bottom) for the viewport
outer_hpad_left = 2     # Left margin (minimum: 1)
outer_hpad_right = 2    # Right margin (minimum: 1)
block_pad_left = 2      # Padding between accent line and content
block_pad_right = 2     # Padding after content at right edge
```

### Barre de défilement

```toml
[scrollback.scrollbar]
enabled = true          # Show/hide the scrollbar
gap_left = 0            # Gap between content and scrollbar (0 = adjacent)
gap_right = 0           # Gap between scrollbar and screen edge (0 = at edge)
# scrollbar_bg = "none" # Override background color (or "none" for theme default)
# scrollbar_fg = "none" # Override thumb color (or "none" for theme default)
```

### Comportement du défilement

```toml
[scrollback.scroll]
margin = 0                  # Context lines above/below selected entry (0 = edge)
min_page_fraction = 0       # Minimum scroll as % of viewport (0-100)
follow_indicator = "center" # "center" = show the ▼/▲ scroll arrows, "none" = hidden
follow_auto_select = true   # Auto-select latest entry when following
follow_by_overscroll = true # Scrolling past bottom engages follow mode
anchor_on_fold = true       # Keep block header at same screen position when folding
```

### Options d'affichage

```toml
[scrollback.display]
sticky_headers = true              # Pin user prompts as headers when scrolled past
tab_width = 4                      # Spaces per tab character (0 = pass through)
expandable_indicator = true        # Show "›" on foldable collapsed entries
expandable_indicator_char = "›"    # Character to use (default: "›")
collapsed_accent_char = "❙"        # Accent for collapsed groupable blocks (falls back to "|" on the legacy Windows console)
dim_accent = 0.5                   # Blend factor for dimmed accents (0.0-1.0)
line_under_last_entry = false      # Horizontal line below last entry
selection_buttons = false          # Show copy/view buttons on selection box
```

### Animation

```toml
[animation]
fps = 30           # Frame rate (1-60). Higher = smoother, more CPU
wave_rows = 32     # Rows per wave cycle for accent animation
```

### Style des blocs : diffs d'édition

```toml
[scrollback.blocks.edit]
indent = true                   # Indent diff content
vpad = false                    # Vertical padding around diffs
# expanded_by_default = true    # Unset follows Collapsed edit blocks. When that setting is on,
                                # edits start collapsed even if this line is true.
hunk_separator = "…"            # Separator between hunks ("…", "───", "⋯", or "" for none)
dual_line_numbers = false       # Two-column line numbers (old + new, like GitHub)
# line_summary = false          # Show +N/-M in the collapsed header; unset follows the same flag
# bg = "none"                   # Block background ("none", "light", "dark")
```

### Style des blocs : réflexion/raisonnement

```toml
[scrollback.blocks.thinking]
accent_enabled = true       # Show accent line for thinking blocks
animate = true              # Animate accent line while thinking
truncated_lines = 3         # Lines to show in truncated mode
bg_blend = 70               # Markdown-color blend with background (0-100)
header = true               # Show "Thinking..." header
header_bright = false       # Bright header style (vs dim/muted)
```

### Style des blocs : appels d'outils

```toml
[scrollback.blocks.tool]
muted_collapsed = true     # Gray out collapsed tool calls
dim_details = true          # Dim parenthetical details (line counts, match counts)
bullet = "diamond"          # Bullet style before tool headers
```

Styles de puce disponibles :

| Valeur de configuration | Caractère | Description |
|-------------|-----------|-------------|
| `none` | (aucun) | Aucune puce |
| `dot` | `·` | Point médian (le plus petit) |
| `small-circle` | `•` | Puce |
| `circle` | `●` | Disque plein |
| `small-triangle` | `▸` | Petit triangle pointant vers la droite |
| `triangle` | `▶` | Triangle pointant vers la droite |
| `diamond` | `◆` | Losange plein (par défaut) |

### Style des blocs : exécution (commandes shell)

```toml
[scrollback.blocks.execute]
first_lines = 2                   # Output lines shown at start in truncated mode
last_lines = 3                    # Output lines shown at end in truncated mode
accent_enabled = true             # Show accent line (animated while running)
header_style = "label"            # "shell" ($ prefix) or "label" (Run prefix)
muted_command_collapsed = true    # Mute command text when collapsed
```

### Style des blocs : invites de l'utilisateur (historique de défilement)

```toml
[scrollback.blocks.prompt]
vpad = true            # Vertical padding
bg = "light"           # Background ("none", "light", "dark")
show_prefix = true     # Show the prompt prefix character
min_lines = 2          # Minimum content lines in truncated/sticky mode
```

### Widget de saisie de l'invite

```toml
[prompt]
collapse_unfocused = true    # Collapse when scrollback is focused
mouse_hover = true           # Show hover highlight on mouse over
show_prefix = true           # Show the prompt prefix character
```

### Comportement du terminal

```toml
[terminal]
alt_screen = "auto"    # "auto", "always", or "never"
```

Politiques d'écran alternatif :
- `auto` -- plein écran dans les terminaux simples et dans tmux normal ; en ligne dans le mode contrôle de tmux et dans Zellij.
- `always` -- entrer toujours en plein écran.
- `never` -- ne jamais entrer en plein écran ; s'exécuter en ligne dans l'historique de défilement principal.

### Interface des plugins

```toml
disable_plugins = false   # Set to true to hide /hooks, /plugins commands and annotations
```

---

## Emplacements de couleur du thème

Chaque thème définit les emplacements de couleur suivants, utilisés dans tout le TUI :

**Arrière-plans :** `bg_base`, `bg_light`, `bg_dark`, `bg_highlight`, `bg_hover`, `bg_terminal`, `bg_visual`

**Accents :** `accent_user`, `accent_assistant`, `accent_thinking`, `accent_tool`, `accent_system`, `accent_error`, `accent_success`, `accent_running`, `accent_skill`, `accent_plan`, `accent_verify`, `accent_remember`, `accent_model`

**Texte :** `text_primary`, `text_secondary`

**Gris :** `gray_dim`, `gray`, `gray_bright`

**Sémantique :** `command`, `path`, `running`, `warning`, `fuzzy_accent`

**Bordures et barre de défilement :** `selection_border`, `hover_border`, `prompt_border`, `prompt_border_active`, `scrollbar_bg`, `scrollbar_fg`

**Collage :** `paste_bg`, `paste_fg`, `paste_dim`

**Diff :** `diff_delete_bg`, `diff_delete_fg`, `diff_insert_bg`, `diff_insert_fg`, `diff_equal_fg`, `diff_gutter_fg`

**Markdown :** couleurs de titres (`md_heading_h1`-`md_heading_h6`), `md_code`, `md_code_bg`, `md_text`, `md_muted`, `md_task_checked`, `md_task_unchecked`, `link_fg`

Le système de thèmes gère ces emplacements en interne et les quantifie automatiquement pour votre terminal.
