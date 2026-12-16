# Themes und Anpassung des Erscheinungsbilds

Crok Build bezieht alle TUI-Farben aus einem zentralen Theme. Sie können Themes wechseln, während Crok läuft, eine Theme-Einstellung mit Crok Desktop teilen und Scrollback-Layout, Animationen und Block-Stile über Konfigurationsdateien anpassen.

---

## Verfügbare Themes

Crok enthält sechs eingebaute Themes sowie eine Option `auto`, die im Terminal dunkel ist und in Crok Desktop dem Erscheinungsbild Ihres Systems folgt:

| Theme | Konfigurationsnamen | Beschreibung | Truecolor erforderlich |
|-------|-------------|-------------|--------------------|
| **GrokNight** | `groknight`, `grok-night`, `dark` | Neutrale dunkle Basis mit magentafarbenem Akzent. Standard-Theme. Übersteht die Quantisierung auf Terminals mit 256 und 16 Farben sauber. | Nein |
| **GrokDay** | `grokday`, `grok-day`, `light`, `day` | Helles Theme für helle Terminal-Hintergründe. | Nein |
| **TokyoNight** | `tokyonight`, `tokyo-night`, `tokyo` | Dunkle, bläulich getönte Hintergründe aus der Tokyo-Night-Palette. Verliert bei der Quantisierung seinen Charakter. | Ja |
| **RosePineMoon** | `rosepine`, `rose-pine`, `rosepine-moon`, `rose-pine-moon` | Gedämpfte dunkle Palette mit Malvenakzenten aus der Rosé-Pine-Familie. | Ja |
| **OscuraMidnight** | `oscura`, `oscura-midnight` | Tiefdunkle Basis mit violetten Akzenten. | Ja |
| **Terminal** | `terminal`, `terminal-default`, `transparent`, `native` | Die eigenen Farben Ihres Terminals: kein eigener Hintergrund, sodass die Terminal-Fläche (Transluzenz, Hintergrundbilder) durchscheint. | Nein |

Bei Theme-Namen wird die Groß-/Kleinschreibung nicht beachtet. Die Option `auto` (Alias `system`) ist unter [Auto-Theme](#auto-theme) beschrieben.

### Terminal-Theme

`terminal` malt keine Flächenhintergründe und definiert kaum eigene Farben — alles stammt aus Ihrem Terminalprofil. Scrollback, Eingabezeile, Modals und Statuszeile lassen die Fläche des Terminals sichtbar (ein transluzentes oder bildhinterlegtes Fenster scheint durch Crok hindurch, so wie es durch Ihre Shell scheint), der Fließtext verwendet den Standard-Vordergrund des Terminals, und Akzente (Fehler, Diffs, Links, Syntax) stammen aus der 16-Farben-ANSI-Palette Ihres Profils. Weil es sich die Farben Ihres Profils borgt, statt einen hellen oder dunklen Hintergrund anzunehmen, bleibt es auf jedem Profil ohne Erkennung des Erscheinungsbilds lesbar und wird bei jeder Farbtiefe identisch dargestellt.

Das Theme malt überhaupt keine Hintergründe: Ihre Nachrichten erscheinen fett statt auf einem Band, Menüs und Prompt-Panels liegen direkt auf der Terminal-Fläche, und die ausgewählte oder überfahrene Zeile in jedem Menü verwendet inverse Darstellung (der Vordergrund/Hintergrund-Tausch Ihres Terminals), sodass jede Kombination auf jedem Profil lesbar bleibt. Dekoration — ruhende Rahmen, Trennlinien, der Scrollbar-Daumen — verwendet ANSI-*Hellschwarz* als Vordergrund, den Palettenplatz, den Ihr Profil als eigenen gedämpften Ton abstimmt. Fokussierte Elemente, etwa der aktive Rahmen der Eingabezeile, bleiben im vollen Standard-Vordergrund, damit der Fokus hervorsticht. Crok lässt bei diesem Theme außerdem Ihre Cursorfarbe in Ruhe (andere Themes färben ihn in ihren Akzent um).

```toml
[ui]
theme = "terminal"
```

Der Kontrast ist nur so gut wie Ihr Terminalprofil: Ein Profil mit einem sehr dunklen Hellschwarz-Platz zeigt blasse Trennlinien, da Crok alles aus Ihrer Palette ableitet, statt Farben fest zu codieren.

Das Theme wird schrittweise ausgerollt. Bis der Rollout Ihr Konto erreicht, ist es in `/theme` und `/settings` ausgeblendet, seine Namen werden nicht geparst, und ein konfiguriertes `theme = "terminal"` fällt auf das Standard-Theme zurück. Setzen Sie `CROK_TERMINAL_THEME=1` (oder `[features] terminal_theme = true` in `config.toml`), um es lokal vor dem Rollout zu aktivieren.

### Der Minimalmodus kennt keine Themes

Der **Minimalmodus** (`--minimal`) rendert immer mit einer einzigen festen, terminalnativen Palette und ignoriert die `theme`-Einstellungen vollständig (sie gelten weiterhin für die vollständige TUI). Minimal zeichnet direkt auf den eigenen Hintergrund Ihres Terminals und verwendet daher den Standard-Vorder-/Hintergrund Ihres Terminals plus dessen 16-Farben-ANSI-Palette — dieselben Farben, die `git` oder `ls` verwenden —, die auf jedem hellen oder dunklen Terminalprofil ohne Erkennung oder Konfiguration lesbar bleibt. `/theme` und die Theme-Zeilen in `/settings` sind im Minimalmodus nicht verfügbar.

Die Syntaxhervorhebung im Minimalmodus wechselt **nicht** zwischen hellen und dunklen Theme-Dateien (eine Polaritätserkennung wird bewusst vermieden). Fast graue Tokens erben den Standard-Vordergrund des Terminals; chromatische Tokens verwenden ANSI-Basisakzente (Rot/Grün/Gelb/Blau/Magenta/Cyan), damit die Ausgabe gelesener Dateien und umzäunter Code auf hellen wie dunklen Profilen lesbar bleiben.

---

## Themes wechseln

### In der TUI

Führen Sie den Slash-Befehl `/theme` (Alias `/t`) aus, um die Theme-Auswahl zu öffnen. Während Sie mit den Pfeiltasten durch die Liste gehen, zeigt Crok jedes Theme in Echtzeit als Vorschau. Drücken Sie Enter, um Ihre Wahl anzuwenden und zu speichern, oder Escape, um sie zu verwerfen. Beim Tippen wird die Liste nach allen Konfigurationsnamen eines Themes gefiltert, sodass `/theme transparent` sie auf die Zeile Terminal eingrenzt.

Um ohne die Auswahl zu wechseln, übergeben Sie direkt einen Namen:

```
/theme tokyonight
```

Wenn Sie `/theme` allein absenden -- ohne in der Auswahl zu wählen --, wechselt es zum nächsten Theme.

### Über die Konfigurationsdatei

Legen Sie das Theme in `~/.crok/config.toml` fest:

```toml
[ui]
theme = "tokyonight"
```

---

## Auto-Theme

`[ui].theme` wird vom Terminal und von Crok Desktop gemeinsam genutzt. Setzen Sie es auf `auto`, und jedes folgt seiner eigenen Regel:

```toml
[ui]
theme = "auto"
```

| Client | Mit `theme = "auto"` |
|--------|-----------------------|
| **Terminal** | Immer dunkel, egal wie das Erscheinungsbild Ihres Betriebssystems ist. |
| **Crok Desktop** | Folgt dem hellen/dunklen Erscheinungsbild Ihres Betriebssystems und wechselt mit ihm. |

Im Terminal zeigt `auto` **GrokNight**. Wählen Sie mit `auto_dark_theme` ein anderes dunkles Theme:

```toml
[ui]
theme = "auto"
auto_dark_theme = "tokyonight"
```

`auto_light_theme` wird weiterhin akzeptiert, aber das Terminal verwendet es nie. Wählen Sie für ein helles Terminal ein helles Theme beim Namen, etwa `theme = "grokday"`.

`theme = "system"` ist ein Alias für `theme = "auto"`.

Sie können auch `CROK_THEME` (oder `LC_GROK_THEME`) setzen, um ein Theme oder `auto` zu erzwingen, ohne `config.toml` zu bearbeiten. Es gilt nur für das Terminal, sodass `CROK_THEME=grokday crok` ein helles Terminal ergibt, während Crok Desktop weiter dem System folgt.

### Über den Einstellungsbereich

Führen Sie `/settings` (Alias `/config`) aus und öffnen Sie die Kategorie **Erscheinungsbild**, um die Einstellung **Automatisches Dunkeldesign** interaktiv festzulegen. Wenn Sie in der `/theme`-Auswahl `auto` wählen, wechselt das Terminal darauf.

---

## Erkennung der Farbunterstützung

Beim Start erkennt Crok die Farbfähigkeit Ihres Terminals:

| Stufe | Beschreibung | Erkennung |
|-------|-------------|-----------|
| **Truecolor** (24 Bit) | Volle RGB-Farbe. Alle Themes werden wie entworfen dargestellt. | `COLORTERM=truecolor` oder eine gleichwertige Terminalfähigkeit |
| **256 Farben** | Indizierte Palette. RGB-Werte werden dem nächsten Paletteneintrag zugeordnet. | Standard-xterm-256color |
| **16 Farben** | Nur ANSI-Namen. Farben werden der nächstliegenden ANSI-Farbe zugeordnet. | Grundlegende Terminalunterstützung |

Wenn Sie `NO_COLOR` setzen, gibt Crok keine Farbe aus und rendert einfarbig.

Führen Sie `/doctor` aus, um die erkannte Farbstufe und die auf diesem Terminal verfügbaren Themes zu sehen. Ist Truecolor nicht verfügbar, zeigt Doctor die passenden Einrichtungsschritte oder erklärt die Einschränkung des Terminals.

### Automatische Quantisierung

Jedes Theme ist mit vollen RGB-Werten definiert. Beim Start quantisiert Crok alle Farben passend zur erkannten Fähigkeitsstufe. Das bedeutet:

- Auf **Truecolor**-Terminals werden Farben unverändert durchgereicht.
- Auf Terminals mit **256 Farben** wird jeder RGB-Wert dem nächsten indizierten Paletteneintrag zugeordnet.
- Auf Terminals mit **16 Farben** werden Farben ANSI-Namen zugeordnet.

GrokNight und GrokDay verwenden neutrale Grautöne, die sich sauber quantisieren lassen. TokyoNight, RosePineMoon und OscuraMidnight verwenden markante getönte Hintergründe, die bei der Quantisierung ihren Charakter verlieren; deshalb blendet die Theme-Auswahl sie auf Terminals ohne Truecolor aus.

### Zur Laufzeit erzeugte Farben

Zur Laufzeit erzeugte Farben (Syntaxhervorhebung, Hintergrundmischung) werden ebenfalls durch dieselbe Pipeline quantisiert, was ein einheitliches Erscheinungsbild auf allen Terminaltypen sicherstellt.

---

## Cursorfarbe

Crok setzt den Cursor Ihres Terminals mit der Escape-Sequenz OSC 12 auf die Farbe `accent_user` des aktuellen Themes, um eine aktive Crok-Sitzung anzuzeigen. Die Cursorfarbe wird:

- beim Start und beim Theme-Wechsel angewendet.
- beim Beenden über OSC 112 auf den Standard des Terminals zurückgesetzt.

Das funktioniert in Terminals, die OSC 12 unterstützen (die meisten modernen Terminals).

---

## Kompaktmodus

Schalten Sie den Kompaktmodus mit dem Slash-Befehl `/compact-mode` um. Der Kompaktmodus:

- Entfernt den äußeren vertikalen Abstand (obere/untere Ränder werden 0).
- Reduziert den horizontalen Abstand auf das Minimum (1 Spalte).
- Reduziert den oberen Abstand im Prompt-Bereich und in Info-Blöcken.

Die Einstellung wird in `~/.crok/config.toml` unter `[ui].compact_mode` gespeichert und übersteht Neustarts.

Nutzen Sie den Kompaktmodus auf kleinen Bildschirmen, um die Inhaltsfläche zu maximieren.

---

## Syntaxhervorhebung

Crok bündelt drei `.tmTheme`-Dateien für die Syntaxhervorhebung in Codeblöcken und wählt anhand des aktiven Themes eine aus:

- `grok-night.tmTheme` -- GrokNight, RosePineMoon und OscuraMidnight
- `grok-day.tmTheme` -- GrokDay
- `tokyo-night.tmTheme` -- TokyoNight

Crok wählt die passende Datei automatisch, wenn Sie das Theme wechseln. Die `.tmTheme`-Dateien sind in die Binärdatei eingebaut, daher können Sie sie nicht durch eigene ersetzen.

---

## Tiefgehende Anpassung mit pager.toml

Für eine feinkörnige Steuerung des TUI-Erscheinungsbilds erstellen Sie `~/.crok/pager.toml`. Diese Datei steuert Scrollback-Layout, Block-Stile, Animationen und mehr. Alle Einstellungen haben Standardwerte; geben Sie nur die Werte an, die Sie überschreiben. (Dev-Builds erzeugen diese Datei als Vorlage, in der jeder Standardwert auskommentiert ist — entkommentieren Sie eine Zeile, um ihn zu überschreiben; auskommentierte Werte folgen weiterhin künftigen Standards.)

### Layout

Steuern Sie Viewport-Abstände und Blockabstände:

```toml
[scrollback.layout]
outer_vpad = 1          # Vertical padding (top/bottom) for the viewport
outer_hpad_left = 2     # Left margin (minimum: 1)
outer_hpad_right = 2    # Right margin (minimum: 1)
block_pad_left = 2      # Padding between accent line and content
block_pad_right = 2     # Padding after content at right edge
```

### Scrollbar

```toml
[scrollback.scrollbar]
enabled = true          # Show/hide the scrollbar
gap_left = 0            # Gap between content and scrollbar (0 = adjacent)
gap_right = 0           # Gap between scrollbar and screen edge (0 = at edge)
# scrollbar_bg = "none" # Override background color (or "none" for theme default)
# scrollbar_fg = "none" # Override thumb color (or "none" for theme default)
```

### Scrollverhalten

```toml
[scrollback.scroll]
margin = 0                  # Context lines above/below selected entry (0 = edge)
min_page_fraction = 0       # Minimum scroll as % of viewport (0-100)
follow_indicator = "center" # "center" = show the ▼/▲ scroll arrows, "none" = hidden
follow_auto_select = true   # Auto-select latest entry when following
follow_by_overscroll = true # Scrolling past bottom engages follow mode
anchor_on_fold = true       # Keep block header at same screen position when folding
```

### Anzeigeoptionen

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

### Block-Stil: Edit-Diffs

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

### Block-Stil: Denken/Reasoning

```toml
[scrollback.blocks.thinking]
accent_enabled = true       # Show accent line for thinking blocks
animate = true              # Animate accent line while thinking
truncated_lines = 3         # Lines to show in truncated mode
bg_blend = 70               # Markdown-color blend with background (0-100)
header = true               # Show "Thinking..." header
header_bright = false       # Bright header style (vs dim/muted)
```

### Block-Stil: Tool-Aufrufe

```toml
[scrollback.blocks.tool]
muted_collapsed = true     # Gray out collapsed tool calls
dim_details = true          # Dim parenthetical details (line counts, match counts)
bullet = "diamond"          # Bullet style before tool headers
```

Verfügbare Aufzählungszeichen-Stile:

| Konfigurationswert | Zeichen | Beschreibung |
|-------------|-----------|-------------|
| `none` | (none) | Kein Aufzählungszeichen |
| `dot` | `·` | Mittelpunkt (kleinste Variante) |
| `small-circle` | `•` | Aufzählungspunkt |
| `circle` | `●` | Gefüllter Kreis |
| `small-triangle` | `▸` | Kleines nach rechts zeigendes Dreieck |
| `triangle` | `▶` | Nach rechts zeigendes Dreieck |
| `diamond` | `◆` | Gefüllte Raute (Standard) |

### Block-Stil: Execute (Shell-Befehle)

```toml
[scrollback.blocks.execute]
first_lines = 2                   # Output lines shown at start in truncated mode
last_lines = 3                    # Output lines shown at end in truncated mode
accent_enabled = true             # Show accent line (animated while running)
header_style = "label"            # "shell" ($ prefix) or "label" (Run prefix)
muted_command_collapsed = true    # Mute command text when collapsed
```

### Block-Stil: Benutzer-Prompts (Scrollback)

```toml
[scrollback.blocks.prompt]
vpad = true            # Vertical padding
bg = "light"           # Background ("none", "light", "dark")
show_prefix = true     # Show the prompt prefix character
min_lines = 2          # Minimum content lines in truncated/sticky mode
```

### Prompt-Eingabe-Widget

```toml
[prompt]
collapse_unfocused = true    # Collapse when scrollback is focused
mouse_hover = true           # Show hover highlight on mouse over
show_prefix = true           # Show the prompt prefix character
```

### Terminalverhalten

```toml
[terminal]
alt_screen = "auto"    # "auto", "always", or "never"
```

Richtlinien für den alternativen Bildschirm:
- `auto` -- Vollbild in einfachen Terminals und normalem tmux; inline im tmux-Steuermodus und in Zellij.
- `always` -- immer in den Vollbildmodus wechseln.
- `never` -- nie in den Vollbildmodus wechseln; inline im Haupt-Scrollback laufen.

### Plugin-Oberfläche

```toml
disable_plugins = false   # Set to true to hide /hooks, /plugins commands and annotations
```

---

## Theme-Farbslots

Jedes Theme definiert die folgenden Farbslots, die in der gesamten TUI verwendet werden:

**Hintergründe:** `bg_base`, `bg_light`, `bg_dark`, `bg_highlight`, `bg_hover`, `bg_terminal`, `bg_visual`

**Akzente:** `accent_user`, `accent_assistant`, `accent_thinking`, `accent_tool`, `accent_system`, `accent_error`, `accent_success`, `accent_running`, `accent_skill`, `accent_plan`, `accent_verify`, `accent_remember`, `accent_model`

**Text:** `text_primary`, `text_secondary`

**Grautöne:** `gray_dim`, `gray`, `gray_bright`

**Semantisch:** `command`, `path`, `running`, `warning`, `fuzzy_accent`

**Rahmen und Scrollbar:** `selection_border`, `hover_border`, `prompt_border`, `prompt_border_active`, `scrollbar_bg`, `scrollbar_fg`

**Einfügen:** `paste_bg`, `paste_fg`, `paste_dim`

**Diff:** `diff_delete_bg`, `diff_delete_fg`, `diff_insert_bg`, `diff_insert_fg`, `diff_equal_fg`, `diff_gutter_fg`

**Markdown:** Überschriftenfarben (`md_heading_h1`-`md_heading_h6`), `md_code`, `md_code_bg`, `md_text`, `md_muted`, `md_task_checked`, `md_task_unchecked`, `link_fg`

Das Theme-System verwaltet diese Slots intern und quantisiert sie automatisch für Ihr Terminal.
