# Temas y personalización de la apariencia

Crok Build toma todos los colores de la TUI de un tema central. Puedes cambiar de tema mientras Crok se está ejecutando, compartir un mismo ajuste de tema con Crok Desktop y modificar el diseño del historial de desplazamiento, las animaciones y el estilo de los bloques mediante archivos de configuración.

---

## Temas disponibles

Crok incluye seis temas integrados, además de una opción `auto` que es oscura en la terminal y sigue la apariencia de tu sistema en Crok Desktop:

| Tema | Nombres de configuración | Descripción | Requiere truecolor |
|------|--------------------------|-------------|--------------------|
| **GrokNight** | `groknight`, `grok-night`, `dark` | Base oscura neutra con un acento magenta. Tema por defecto. Se cuantiza bien en terminales de 256 y 16 colores. | No |
| **GrokDay** | `grokday`, `grok-day`, `light`, `day` | Tema claro para fondos de terminal brillantes. | No |
| **TokyoNight** | `tokyonight`, `tokyo-night`, `tokyo` | Fondos oscuros con tono azulado de la paleta Tokyo Night. Pierde su carácter al cuantizarse. | Sí |
| **RosePineMoon** | `rosepine`, `rose-pine`, `rosepine-moon`, `rose-pine-moon` | Paleta oscura apagada con acentos malva, de la familia Rosé Pine. | Sí |
| **OscuraMidnight** | `oscura`, `oscura-midnight` | Base oscura profunda con acentos morados. | Sí |
| **Terminal** | `terminal`, `terminal-default`, `transparent`, `native` | Los colores propios de tu terminal: sin fondo propio, de modo que el lienzo de la terminal (translucidez, imágenes de fondo) se transparenta. | No |

Los nombres de los temas no distinguen mayúsculas de minúsculas. La opción `auto` (alias `system`) se documenta en [Tema automático](#auto-theme).

### Tema Terminal

`terminal` no pinta fondos de ninguna superficie y define casi ningún color propio: todo viene del perfil de tu terminal. El historial de desplazamiento, el compositor, los modales y la línea de estado dejan visible el lienzo de la terminal (una ventana translúcida o con imagen de fondo se transparenta a través de Crok igual que a través de tu shell), el texto del cuerpo usa el primer plano por defecto de la terminal, y los acentos (errores, diffs, enlaces, sintaxis) vienen de la paleta ANSI de 16 colores de tu perfil. Como toma prestados los colores de tu perfil en lugar de suponer un fondo claro u oscuro, se mantiene legible en cualquier perfil sin detectar la apariencia, y se muestra igual con cualquier profundidad de color.

El tema no pinta ningún fondo: tus mensajes se muestran en negrita en lugar de sobre una banda, los menús y los paneles de prompt se apoyan directamente en el lienzo de la terminal, y la fila seleccionada o bajo el cursor en cualquier menú usa vídeo inverso (el intercambio de primer plano y fondo de tu propia terminal), así que todas las combinaciones siguen siendo legibles en cualquier perfil. La decoración (bordes en reposo, divisores, el pulgar de la barra de desplazamiento) usa el *negro brillante* ANSI como primer plano, la ranura de la paleta que tu perfil ajusta como su propio tono atenuado. Los elementos con foco, como el borde activo del compositor, se quedan en el primer plano por defecto completo para que el foco siga destacando. Crok también deja en paz el color de tu cursor con este tema (los demás temas lo recolorean con su acento).

```toml
[ui]
theme = "terminal"
```

El contraste es tan bueno como tu perfil de terminal: un perfil con una ranura de negro brillante muy oscura mostrará divisores tenues, ya que Crok deriva todo de tu paleta en lugar de fijar los colores.

El tema se está desplegando de forma gradual. Hasta que el despliegue llegue a tu cuenta, está oculto en `/theme` y `/settings`, sus nombres no se reconocen y un `theme = "terminal"` configurado recurre al tema por defecto. Define `CROK_TERMINAL_THEME=1` (o `[features] terminal_theme = true` en `config.toml`) para activarlo localmente antes del despliegue.

### El modo mínimo no tiene temas

El **modo mínimo** (`--minimal`) siempre se muestra con una única paleta fija nativa de la terminal e ignora por completo los ajustes de `theme` (siguen aplicándose a la TUI completa). El modo mínimo dibuja directamente sobre el fondo propio de tu terminal, así que usa el primer plano y el fondo por defecto de tu terminal más su paleta ANSI de 16 colores (los mismos colores que usan `git` o `ls`), que se mantiene legible en cualquier perfil de terminal claro u oscuro sin detección ni configuración. `/theme` y las filas de tema en `/settings` no están disponibles en el modo mínimo.

El resaltado de sintaxis en el modo mínimo **no** alterna entre archivos de tema claros y oscuros (se evita a propósito la detección de polaridad). Los tokens casi grises heredan el primer plano por defecto de la terminal; los tokens cromáticos usan acentos ANSI básicos (rojo/verde/amarillo/azul/magenta/cian) para que la salida de lectura de archivos y el código delimitado sigan siendo legibles tanto en perfiles claros como oscuros.

---

## Cambiar de tema

### En la TUI

Ejecuta el comando de barra `/theme` (alias `/t`) para abrir el selector de temas. Mientras te mueves por la lista con las flechas, Crok muestra una vista previa de cada tema en tiempo real. Pulsa Enter para aplicar y guardar tu elección, o pulsa Escape para revertir. Al escribir se filtra la lista por cualquiera de los nombres de configuración de un tema, así que `/theme transparent` la reduce a la fila Terminal.

Para cambiar sin el selector, pasa un nombre directamente:

```
/theme tokyonight
```

Si envías `/theme` solo -- sin elegir en el selector -- pasa al siguiente tema.

### Mediante el archivo de configuración

Define el tema en `~/.crok/config.toml`:

```toml
[ui]
theme = "tokyonight"
```

---

## Tema automático

`[ui].theme` lo comparten la terminal y Crok Desktop. Defínelo como `auto` y cada uno sigue su propia regla:

```toml
[ui]
theme = "auto"
```

| Cliente | Con `theme = "auto"` |
|---------|----------------------|
| **Terminal** | Siempre oscuro, sea cual sea la apariencia de tu sistema operativo. |
| **Crok Desktop** | Sigue la apariencia clara/oscura de tu sistema operativo y cambia con ella. |

En la terminal `auto` muestra **GrokNight**. Elige otro tema oscuro con `auto_dark_theme`:

```toml
[ui]
theme = "auto"
auto_dark_theme = "tokyonight"
```

`auto_light_theme` todavía se acepta, pero la terminal nunca lo usa. Para una terminal clara, elige un tema claro por su nombre, como `theme = "grokday"`.

`theme = "system"` es un alias de `theme = "auto"`.

También puedes definir `CROK_THEME` (o `LC_GROK_THEME`) para forzar un tema o `auto` sin editar `config.toml`. Se aplica solo a la terminal, así que `CROK_THEME=grokday crok` da una terminal clara mientras Crok Desktop sigue al sistema.

### Mediante el panel de ajustes

Ejecuta `/settings` (alias `/config`) y abre la categoría **Appearance** para definir el **Auto dark theme** de forma interactiva. Al seleccionar `auto` en el selector de `/theme`, la terminal cambia a él.

---

## Detección de la compatibilidad de color

Al arrancar, Crok detecta el nivel de capacidad de color de tu terminal:

| Nivel | Descripción | Detección |
|-------|-------------|-----------|
| **Truecolor** (24 bits) | Color RGB completo. Todos los temas se muestran como fueron diseñados. | `COLORTERM=truecolor` o una capacidad equivalente de la terminal |
| **256 colores** | Paleta indexada. Los valores RGB se asignan a la entrada de paleta más cercana. | xterm-256color estándar |
| **16 colores** | Solo nombres ANSI. Los colores se asignan al color ANSI más cercano. | Compatibilidad básica de la terminal |

Cuando defines `NO_COLOR`, Crok no emite color y se muestra en monocromo.

Ejecuta `/doctor` para ver el nivel de color detectado y los temas disponibles en esta terminal. Si truecolor no está disponible, Doctor muestra los pasos de configuración pertinentes o explica la limitación de la terminal.

### Cuantización automática

Todos los temas se definen con valores RGB completos. Al arrancar, Crok cuantiza todos los colores para ajustarse al nivel de capacidad detectado. Esto significa que:

- En terminales **truecolor**, los colores pasan sin cambios.
- En terminales de **256 colores**, cada valor RGB se asigna a la entrada indexada más cercana de la paleta.
- En terminales de **16 colores**, los colores se asignan a nombres ANSI.

GrokNight y GrokDay usan grises neutros que se cuantizan bien. TokyoNight, RosePineMoon y OscuraMidnight usan fondos con un tono distintivo que pierden su carácter al cuantizarse, por eso el selector de temas los oculta en terminales que no son truecolor.

### Colores generados en tiempo de ejecución

Los colores generados en tiempo de ejecución (resaltado de sintaxis, mezcla de fondos) también se cuantizan por la misma canalización, lo que garantiza una apariencia coherente en todos los tipos de terminal.

---

## Color del cursor

Crok establece el cursor de tu terminal en el color `accent_user` del tema actual mediante la secuencia de escape OSC 12, para indicar una sesión activa de Crok. El color del cursor:

- Se aplica al arrancar y al cambiar de tema.
- Se restablece al valor por defecto de la terminal al salir mediante OSC 112.

Esto funciona en terminales compatibles con OSC 12 (la mayoría de las terminales modernas).

---

## Modo compacto

Activa o desactiva el modo compacto con el comando de barra `/compact-mode`. El modo compacto:

- Quita el relleno vertical exterior (los márgenes superior e inferior pasan a 0).
- Reduce el relleno horizontal al mínimo (1 columna).
- Reduce el relleno superior en el área del prompt y en los bloques de información.

El ajuste se guarda en `~/.crok/config.toml` bajo `[ui].compact_mode` y se conserva al reiniciar.

Usa el modo compacto en pantallas pequeñas para maximizar el área de contenido.

---

## Resaltado de sintaxis

Crok incluye tres archivos `.tmTheme` para el resaltado de sintaxis de los bloques de código y elige uno según el tema activo:

- `grok-night.tmTheme` -- GrokNight, RosePineMoon y OscuraMidnight
- `grok-day.tmTheme` -- GrokDay
- `tokyo-night.tmTheme` -- TokyoNight

Crok elige el archivo correspondiente automáticamente cuando cambias de tema. Los archivos `.tmTheme` están integrados en el binario, así que no puedes sustituirlos por los tuyos.

---

## Personalización profunda con pager.toml

Para un control detallado de la apariencia de la TUI, crea `~/.crok/pager.toml`. Este archivo controla el diseño del historial de desplazamiento, el estilo de los bloques, las animaciones y más. Todos los ajustes tienen valores por defecto; especifica solo los valores que sobrescribas. (Las compilaciones de desarrollo generan este archivo como una plantilla con todos los valores por defecto comentados: quita el comentario de una línea para sobrescribirla; los valores comentados siguen los futuros valores por defecto.)

### Diseño

Controla el relleno del viewport y el espaciado de los bloques:

```toml
[scrollback.layout]
outer_vpad = 1          # Vertical padding (top/bottom) for the viewport
outer_hpad_left = 2     # Left margin (minimum: 1)
outer_hpad_right = 2    # Right margin (minimum: 1)
block_pad_left = 2      # Padding between accent line and content
block_pad_right = 2     # Padding after content at right edge
```

### Barra de desplazamiento

```toml
[scrollback.scrollbar]
enabled = true          # Show/hide the scrollbar
gap_left = 0            # Gap between content and scrollbar (0 = adjacent)
gap_right = 0           # Gap between scrollbar and screen edge (0 = at edge)
# scrollbar_bg = "none" # Override background color (or "none" for theme default)
# scrollbar_fg = "none" # Override thumb color (or "none" for theme default)
```

### Comportamiento del desplazamiento

```toml
[scrollback.scroll]
margin = 0                  # Context lines above/below selected entry (0 = edge)
min_page_fraction = 0       # Minimum scroll as % of viewport (0-100)
follow_indicator = "center" # "center" = show the ▼/▲ scroll arrows, "none" = hidden
follow_auto_select = true   # Auto-select latest entry when following
follow_by_overscroll = true # Scrolling past bottom engages follow mode
anchor_on_fold = true       # Keep block header at same screen position when folding
```

### Opciones de visualización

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

### Animación

```toml
[animation]
fps = 30           # Frame rate (1-60). Higher = smoother, more CPU
wave_rows = 32     # Rows per wave cycle for accent animation
```

### Estilo de bloques: diffs de edición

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

### Estilo de bloques: pensamiento/razonamiento

```toml
[scrollback.blocks.thinking]
accent_enabled = true       # Show accent line for thinking blocks
animate = true              # Animate accent line while thinking
truncated_lines = 3         # Lines to show in truncated mode
bg_blend = 70               # Markdown-color blend with background (0-100)
header = true               # Show "Thinking..." header
header_bright = false       # Bright header style (vs dim/muted)
```

### Estilo de bloques: llamadas a herramientas

```toml
[scrollback.blocks.tool]
muted_collapsed = true     # Gray out collapsed tool calls
dim_details = true          # Dim parenthetical details (line counts, match counts)
bullet = "diamond"          # Bullet style before tool headers
```

Estilos de viñeta disponibles:

| Valor de configuración | Carácter | Descripción |
|------------------------|----------|-------------|
| `none` | (ninguno) | Sin viñeta |
| `dot` | `·` | Punto medio (el más pequeño) |
| `small-circle` | `•` | Viñeta |
| `circle` | `●` | Círculo relleno |
| `small-triangle` | `▸` | Triángulo pequeño que apunta a la derecha |
| `triangle` | `▶` | Triángulo que apunta a la derecha |
| `diamond` | `◆` | Rombo relleno (por defecto) |

### Estilo de bloques: ejecución (comandos de shell)

```toml
[scrollback.blocks.execute]
first_lines = 2                   # Output lines shown at start in truncated mode
last_lines = 3                    # Output lines shown at end in truncated mode
accent_enabled = true             # Show accent line (animated while running)
header_style = "label"            # "shell" ($ prefix) or "label" (Run prefix)
muted_command_collapsed = true    # Mute command text when collapsed
```

### Estilo de bloques: prompts del usuario (historial de desplazamiento)

```toml
[scrollback.blocks.prompt]
vpad = true            # Vertical padding
bg = "light"           # Background ("none", "light", "dark")
show_prefix = true     # Show the prompt prefix character
min_lines = 2          # Minimum content lines in truncated/sticky mode
```

### Widget de entrada del prompt

```toml
[prompt]
collapse_unfocused = true    # Collapse when scrollback is focused
mouse_hover = true           # Show hover highlight on mouse over
show_prefix = true           # Show the prompt prefix character
```

### Comportamiento de la terminal

```toml
[terminal]
alt_screen = "auto"    # "auto", "always", or "never"
```

Políticas de pantalla alternativa:
- `auto` -- pantalla completa en terminales normales y en tmux normal; en línea en el modo de control de tmux y en Zellij.
- `always` -- entra siempre en pantalla completa.
- `never` -- nunca entra en pantalla completa; se ejecuta en línea en el historial de desplazamiento principal.

### Interfaz de plugins

```toml
disable_plugins = false   # Set to true to hide /hooks, /plugins commands and annotations
```

---

## Ranuras de color del tema

Cada tema define las siguientes ranuras de color que se usan en toda la TUI:

**Fondos:** `bg_base`, `bg_light`, `bg_dark`, `bg_highlight`, `bg_hover`, `bg_terminal`, `bg_visual`

**Acentos:** `accent_user`, `accent_assistant`, `accent_thinking`, `accent_tool`, `accent_system`, `accent_error`, `accent_success`, `accent_running`, `accent_skill`, `accent_plan`, `accent_verify`, `accent_remember`, `accent_model`

**Texto:** `text_primary`, `text_secondary`

**Grises:** `gray_dim`, `gray`, `gray_bright`

**Semánticos:** `command`, `path`, `running`, `warning`, `fuzzy_accent`

**Bordes y barra de desplazamiento:** `selection_border`, `hover_border`, `prompt_border`, `prompt_border_active`, `scrollbar_bg`, `scrollbar_fg`

**Pegado:** `paste_bg`, `paste_fg`, `paste_dim`

**Diff:** `diff_delete_bg`, `diff_delete_fg`, `diff_insert_bg`, `diff_insert_fg`, `diff_equal_fg`, `diff_gutter_fg`

**Markdown:** colores de encabezados (`md_heading_h1`-`md_heading_h6`), `md_code`, `md_code_bg`, `md_text`, `md_muted`, `md_task_checked`, `md_task_unchecked`, `link_fg`

El sistema de temas gestiona estas ranuras internamente y las cuantiza automáticamente para tu terminal.
