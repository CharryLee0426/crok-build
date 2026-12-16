# Atajos de teclado

Referencia de los atajos de teclado de la TUI de Crok Build. Los atajos vienen integrados y por ahora no se pueden reasignar.

---

## Modos de entrada

Crok tiene dos modos de entrada que controlan cómo te mueves por el scrollback:

- **Modo simple** (por defecto): las flechas para navegar, `Shift+Arrow` para navegar entre turnos, `Space` para enfocar el prompt, y cualquier tecla de letra enfoca el prompt automáticamente.
- **Modo Vim** (opcional): `j`/`k` para navegar, `H`/`L` para navegar entre los turnos seleccionados, `J`/`K` para saltar entre turnos en la parte superior de la vista (igual que las flechas de la línea de tiempo), `h`/`l` para plegar, `e`/`E` para expandir/contraer, e `i`/`Tab`/`Space` para enfocar el prompt.

El modo simple está activo por defecto. Para cambiar al modo Vim, define `vim_mode = true` en `[ui]` dentro de `~/.crok/config.toml`, o actívalo en tiempo de ejecución con `/vim-mode`. Consulta [Configuración](05-configuration.md) para más detalles.

Las tablas siguientes documentan los atajos de ambos modos. La columna «Tecla» muestra el atajo del modo Vim, y la columna «Tecla alternativa» muestra el equivalente en el modo simple (flechas, etc.).

> **Requiere modo Vim**: los atajos de una sola letra y de `Shift+letra` en el
> contexto **Scrollback** (`j/k`, `h/l`, `g/G`, `L/H`, `y/Y`, `o/O`, `r`,
> `x`, `e/E` y la alternativa `i` del modo de inserción) requieren `[ui].vim_mode = true`
> en `~/.crok/config.toml` (o `/vim-mode` para activarlo). Las flechas, `Tab`,
> `Esc`, `Space`, `PageUp/Down` y todos los atajos `Ctrl+letra` funcionan en
> ambos modos.

---

## Navegación (con el foco en el scrollback)

Muévete por las entradas de la conversación en el panel de scrollback.

| Tecla | Tecla alternativa | Acción |
|-----|---------|--------|
| `j` | `Down` | Seleccionar la entrada siguiente |
| `k` | `Up` | Seleccionar la entrada anterior |
| `⇧L` | `Shift+Right` | Saltar al turno siguiente (prompt del usuario) |
| `⇧H` | `Shift+Left` | Saltar al turno anterior (prompt del usuario) |
| `⇧J` | | Saltar al turno siguiente en la parte superior de la vista |
| `⇧K` | | Saltar al turno anterior en la parte superior de la vista |
| `g` | | Ir al inicio del scrollback |
| `⇧G` | | Ir al final del scrollback |
| `Ctrl+K` | | Desplazar una línea hacia arriba (sin cambiar la selección) |
| `Ctrl+J` | | Desplazar una línea hacia abajo (sin cambiar la selección) |
| `PageUp` | | Desplazar una página hacia arriba (la selección pasa a la parte superior de la vista) |
| `PageDown` | | Desplazar una página hacia abajo (la selección pasa a la parte inferior de la vista) |
| `Ctrl+U` | | Desplazar media página hacia arriba |
| `Ctrl+D` (`Shift+D` en VSCode) | | Desplazar media página hacia abajo |

`PageUp` y `PageDown` también desplazan la conversación mientras el prompt
normal tiene el foco, sin mover el foco ni cambiar el borrador. Si hay un
historial de prompts, una búsqueda de archivos con `@`, un menú de barra o un
desplegable de autocompletado activos, las teclas se reservan para su propia
navegación.

---

## Vista (con el foco en el scrollback)

Controla cómo se muestran las entradas en el scrollback.

| Tecla | Tecla alternativa | Acción |
|-----|---------|--------|
| `h` | `Left` | Contraer la entrada seleccionada |
| `l` | `Right` | Expandir la entrada seleccionada |
| `e` | | Alternar el pliegue de la entrada seleccionada |
| `⇧E` | | Expandir todas / contraer todas las entradas |
| `Ctrl+E` | | Expandir/contraer todos los bloques de razonamiento |
| `r` | | Alternar el markdown sin procesar en la entrada seleccionada |

Si defines `respect_manual_folds = true` en `[scrollback.scroll]` dentro de
`pager.toml` (opcional, desactivado por defecto; consulta
[Configuración](05-configuration.md)), un bloque plegado a mano queda fijado:
las actualizaciones en streaming y los eventos de finalización (por ejemplo, el
fin de un bloque de razonamiento) lo dejan como está en lugar de restablecerlo,
y expandir un bloque mientras el desplazamiento automático sigue el final deja
de seguirlo para que puedas leer; para reanudarlo, usa `⇧G`, `j` en la última
entrada, desplázate más allá del final o envía un prompt nuevo. `⇧E` borra todas
las fijaciones, y `Ctrl+E` borra las de los bloques de razonamiento.

### Contenido del bloque

| Tecla | Acción |
|-----|--------|
| `y` | Copiar el contenido del bloque al portapapeles |
| `⇧Y` | Copiar los metadatos del bloque (p. ej., el comando de shell) al portapapeles |
| `Enter` | Abrir el contenido del bloque en el visor de pantalla completa |
| `Ctrl+F` | Abrir el contenido del bloque en el visor de pantalla completa (atajo alternativo) |

---

## Foco

Cambia entre el campo de entrada del prompt y el panel de scrollback.

| Tecla | Tecla alternativa | Contexto | Acción |
|-----|---------|---------|--------|
| `Tab` | `Space` (e `i` en modo vim) | Foco en el scrollback | Enfocar el campo de entrada del prompt |
| `Tab` | | Foco en el prompt | Enfocar el scrollback (tanto en el modo simple como en el modo vim del scrollback) |
| `Tab` | `Shift+Tab` (hacia atrás) | Hay una tarjeta bloqueante enfocada (pregunta, solicitud de permiso, panel de cancelar turno) | Recorrer las filas de esa tarjeta, volviendo al principio al llegar a los extremos. El foco se queda en la tarjeta |
| `Tab` | `Space` (e `i` en modo vim) | Foco en el scrollback con una tarjeta aparcada | Devolver el teclado a la tarjeta (la sugerencia de foco de la barra la nombra) |
| `Enter` | | Foco en el prompt | Enviar el prompt actual |

**Esc no es una tecla de foco.** Sigue la semántica de borrar / rebobinar que se describe más abajo, y nunca cancela un turno en ejecución (eso lo hace `Ctrl+C`). Nada de lo que hace Esc depende de `[ui].vim_mode` (navegación del scrollback) ni de `[ui].simple_mode` (editor del prompt). Las superposiciones, los modales, los desplegables de barra/archivos, la voz, la búsqueda y la selección siguen quedándose con Esc primero.

## Tarjetas bloqueantes

Cuatro superficies bloquean al agente a la espera de tu respuesta y toman el
control del teclado mientras están abiertas: la **tarjeta de pregunta**
(`ask_user_question`), la **tarjeta de elicitación MCP** (`x.ai/mcp/elicit`), la
**solicitud de permiso** y el **panel de cancelar turno**. Cuando hay más de una
abierta, el teclado lo tiene primero la solicitud de permiso, luego el panel de
cancelar turno, luego la pregunta y después la elicitación; y la barra de
atajos siempre muestra las teclas de la que las esté recibiendo.

Comparten un mismo contrato:

- `Tab` / `Shift+Tab` recorren las filas de esa tarjeta y vuelven al principio
  en ambos extremos. Nunca sacan el foco de la tarjeta, así que el cursor
  siempre está en algún lugar que puedes ver.
- `Esc` retrocede, un peldaño cada vez: primero borra lo que la tarjeta tenga
  pendiente y solo cuando ya no queda nada que borrar, sale. Adónde sale es lo
  único que cambia según la tarjeta: la tarjeta de pregunta y la solicitud de
  permiso aparcan el teclado en el scrollback para que puedas desplazarte hacia
  arriba y leer el contexto que hay detrás (la tarjeta sigue en pantalla),
  mientras que «seguir ejecutando» del panel de cancelar turno cierra el panel y
  deja el turno (y los subagentes) en ejecución. Enter o `1`–`4` siguen
  eligiendo una opción de cancelar y subagente.
- Con el teclado aparcado, la barra de atajos muestra las teclas propias del
  scrollback, y su sugerencia de foco nombra la tarjeta en lugar del prompt:
  `Tab/Space: question`. Esa sugerencia está fijada, así que una barra estrecha
  nunca puede recortar la única vía de vuelta.
- Dentro de la superposición de sesión del panel de control hay un peldaño más:
  una vez aparcado el teclado, el siguiente `Esc` vuelve al panel de control y
  deja la tarjeta pendiente. (`Ctrl+\` sigue saliendo desde cualquier estado.)

### Tarjeta de elicitación MCP (`x.ai/mcp/elicit`)

Se muestra cuando un servidor MCP pide una entrada al usuario (campos de
formulario o consentimiento por URL). El título siempre incluye el nombre del
servidor MCP.

| Tecla | Acción |
|-----|--------|
| `↑` / `↓`, `j` / `k`, `Tab` | Moverse entre campos / acciones |
| `Space` / `Enter` en un campo | Editar el texto, o alternar un booleano / enum |
| `←` / `→` en las acciones | Aceptar o Rechazar |
| `Enter` en Aceptar | Enviar (el formulario se valida primero; una URL abre el navegador) |
| `d` / Rechazar | Rechazar la solicitud |
| `Esc` | Retroceder: primero sale de la edición de texto y luego aparca el foco en el scrollback (`Tab` lo devuelve). Solo descarta la tarjeta mientras se espera una URL aceptada |
| `Ctrl+C` | Cancelar la solicitud |
| `o` | Volver a abrir la URL mientras se espera a que se complete |

### Tarjeta de pregunta (`ask_user_question`)

| Tecla | Acción |
|-----|--------|
| `↑` / `↓`, `j` / `k` | Moverse entre respuestas (se detiene en los extremos) |
| `Tab` / `Shift+Tab` | Recorrer en bucle las respuestas de esta pregunta: tras la última vuelve a la primera. Nunca te lleva a otra pregunta |
| `←` / `→`, `h` / `l`, `[` / `]` | Pregunta anterior / siguiente |
| `1`–`9`, `a`–`f` | Elegir directamente esa respuesta |
| `z` | Saltar a la fila de texto libre y empezar a escribir |
| `Space` | Alternar la respuesta enfocada (selección múltiple), o empezar a escribir en la fila de texto libre |
| `Enter` | Seleccionar y avanzar, enviar en la última pregunta, o editar la fila de texto libre |
| `Esc` | Deseleccionar la respuesta de esta pregunta; sin nada seleccionado, aparcar el foco en el scrollback (`Tab` lo devuelve). En la *primera* pregunta dentro de la superposición de sesión del panel de control, vuelve al panel de control; desde una pregunta posterior, `←` sigue siendo la forma de volver, así que primero se aparca y el siguiente `Esc` sale. La barra de atajos nombra el peldaño que esté activo |
| `y` | Copiar la respuesta enfocada |
| `Shift+X` | Descartar la pregunta (el agente continúa sin respuesta) |
| `Ctrl+F` | Poner la tarjeta a pantalla completa |

El formulario de `/feedback` es la única excepción a esta tabla: su cuadro de
informe no tiene respuestas que recorrer, así que tiene sus propias teclas
(más abajo).

Mientras escribes una respuesta de texto libre, `Enter` la envía y `Esc` vuelve
a las filas de respuestas; el resto de las teclas van al campo de texto.

### Formulario de `/feedback`

| Tecla | Acción |
|-----|--------|
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Cambiar entre las pestañas Escribir y Borradores |
| `Esc` | Cerrar el formulario (primero se descarta una fila de etiqueta enfocada o una confirmación abierta) |

Pestaña Escribir:

| Tecla | Acción |
|-----|--------|
| `Enter` | Enviar el informe |
| `Tab` | Enfocar las filas de etiquetas de tipo/tarea/fallo (se muestran cuando un borrador las aportó); `Tab` de nuevo vuelve al cuadro del informe |
| `←` / `→` | Elegir un valor en la fila de etiqueta enfocada |

Pestaña Borradores:

| Tecla | Acción |
|-----|--------|
| `↑` / `↓`, `j` / `k` | Seleccionar un borrador guardado |
| `Enter` | Cargar el borrador seleccionado en Escribir |
| `d` | Eliminar el borrador seleccionado (confirma con `y`) |
| `/` | Buscar en los borradores |

Cuando se puede ofrecer subir una traza, `Enter` en el informe muestra primero
una pregunta de subida (`↑`/`↓` eligen, `Enter` envía con tu elección, `Esc`
omite la subida y envía el informe igualmente).

### Solicitud de permiso

| Tecla | Acción |
|-----|--------|
| `↑` / `↓`, `j` / `k` | Moverse entre opciones (se detiene en los extremos) |
| `Tab` / `Shift+Tab` | Recorrer las opciones en bucle |
| `1`–`9` | Elegir directamente esa opción |
| `Enter` | Elegir la opción enfocada |
| `←` / `→` | Ampliar / reducir el alcance que recordaría una respuesta «siempre» |
| `e` | Editar a mano el patrón de permitir siempre (solicitudes de bash) |
| `Ctrl+F` | Expandir / contraer los argumentos completos |
| `Ctrl+O` | Activar el modo de aprobación permanente |
| `Esc` | Aparcar el foco en el scrollback (`Tab` lo devuelve). Nunca responde ni descarta la solicitud |
| `Ctrl+C` | Cancelar la solicitud |

Escribir en la fila «No» inicia en su lugar un mensaje de vuelta al agente;
`Enter` lo envía y `Esc` vuelve a las opciones.

### Panel de cancelar turno

| Tecla | Acción |
|-----|--------|
| `↑` / `↓`, `j` / `k`, `Tab` / `Shift+Tab` | Moverse entre las opciones |
| `1`–`4`, `Enter` | Confirmar esa opción |
| `Esc` | Mantener todo en ejecución. Esto resuelve el panel, así que nunca es un callejón sin salida y nunca necesita aparcar |

## Escape

| Estado | Gesto | Efecto |
|--------|---------|--------|
| Turno en ejecución (todos los modos y paneles) | `Esc` | **No** cancela. Muestra un aviso «Press Ctrl+c to cancel the turn»; el borrador no se toca. Usa `Ctrl+C` (o la paleta / otros puntos de cancelación). |
| Turno cancelándose | `Esc` | No hace nada (se ignora). `Ctrl+C` en este estado escala hacia salir. |
| En reposo + prompt no vacío (texto o chips de imagen), **con el foco en el prompt** | **2× `Esc` en menos de 800 ms** | Borra el prompt; el borrador borrado se guarda en la reserva (`Ctrl+S`, `Alt+S` o `Ctrl+Z` pulsado justo después del borrado lo restaura, imágenes incluidas). La primera pulsación muestra «press again to clear». |
| En reposo + prompt vacío + mensajes en la conversación, **con el foco en el prompt o en el scrollback** | **2× `Esc` en menos de 800 ms** | Abre el selector de rebobinado (igual que `/rewind`). La primera pulsación es silenciosa (sin aviso). |
| En reposo + vacío + sin mensajes, **o con el foco en el scrollback con un borrador / compositor con modo (`!` `#`) / superposición pendiente que necesita entrada / búsqueda de historial abierta** | `Esc` | No hace nada (se ignora; no enfoca el scrollback). Borrar solo funciona en el panel del prompt; rebobinar requiere un compositor vacío en modo Normal, sin superposición pendiente y sin búsqueda de historial abierta. Leer el scrollback nunca modifica tu borrador, el modo de tu compositor, una pregunta que espera respuesta ni una búsqueda en curso. |

**Margen de gracia de Esc a mitad de turno:** durante aproximadamente un segundo después de un Esc a mitad de turno, el rebobinado en reposo queda suprimido: machacar Esc ante un turno que termina justo después no puede abrir en silencio el selector de rebobinado. Solo se retiene el rebobinado; el resto de los comportamientos de Esc no se ven afectados.

**Esc que se quita antes (se ejecuta antes del aviso a mitad de turno y de borrar / rebobinar):** superposiciones, modales, desplegables de barra/archivos/autocompletado, búsqueda de historial, búsqueda en el scrollback, selección de texto, resaltado de enlaces, voz, y **salir del modo Bash / Remember** cuando el prompt está vacío (Esc abandona el modo `!` / `#` y vuelve al prompt normal, incluso con un turno en ejecución). `/feedback` a secas abre el formulario de feedback; Esc lo cierra.

**Ctrl+C frente a Esc:** con un borrador no vacío mientras se ejecuta un turno, Ctrl+C borra el borrador y mantiene el turno; un segundo Ctrl+C con el prompt vacío lo cancela. Esc nunca cancela: a mitad de turno solo te remite a Ctrl+C y deja el borrador intacto. En reposo, Ctrl+C con un borrador no vacío lo borra de una pulsación; Esc requiere dos pulsaciones en menos de 800 ms. Los dos borrados difieren en lo que dejan atrás: `Esc Esc` guarda el borrador en la reserva, así que `Ctrl+S` (o `Ctrl+Z` pulsado justo después) lo recupera, mientras que `Ctrl+C` lo descarta (`Ctrl+Z` aún deshace ese borrado, solo el texto).

---

## Nivel de agente

Acciones que afectan a la sesión del agente, disponibles desde la pantalla del agente.

| Tecla | Contexto | Acción |
|-----|---------|--------|
| `Ctrl+P` | Pantalla del agente | Abrir la paleta de comandos |
| `?` (Shift+/) | Pantalla del agente | Abrir la paleta de comandos (atajo alternativo) |
| `Ctrl+M` | Pantalla del agente | Abrir el selector de modelo / cambiar de modelo |
| `Ctrl+M` | Foco en el prompt | Alternar el modo de entrada multilínea |
| `Ctrl+C` | Pantalla del agente | Cancelar el turno actual (o borrar primero un borrador no vacío; consulta la tabla de Escape) |
| `Ctrl+O` | Pantalla del agente | Alternar el modo de aprobación permanente (YOLO) |
| `Ctrl+R` | Pantalla del agente | Abrir el selector de sesiones (reanudar una sesión anterior, igual que `/resume`) |
| `Ctrl+;` (alt: `Ctrl+'`) | Pantalla del agente | Alternar el panel de la cola de prompts (cuando no está vacía). Solo en la familia de VS Code en **macOS local**: principal **`Ctrl+4`** (`;` / `'` siguen como alternativas). SSH y los sistemas que no son Mac mantienen **`Ctrl+;`** / **`Ctrl+'`**. |
| `Shift+Tab` | Foco en el prompt | Recorrer los modos (Normal → Plan → Auto-review (cuando está activado) → Always-approve) |
| `Ctrl+B` | Pantalla del agente | Enviar a segundo plano el comando en primer plano que se está ejecutando |
| `Ctrl+T` | Pantalla del agente | Alternar el panel de todos |
| `Ctrl+G` | Pantalla del agente (TUI completa) | Alternar el panel de tareas |
| `Ctrl+G` | Compositor normal (modo minimal) | Editar el borrador actual en un editor externo sin enviarlo. Si la terminal reserva este atajo, elige **Edit Prompt in External Editor** en la paleta de comandos. |
| `Ctrl+L` | Pantalla del agente | Abrir el modal de extensiones (**solo fuera de la familia de VS Code**; en VS Code / Cursor / Windsurf / Zed, `Ctrl+L` es la **interjección** a mitad de turno y las extensiones se abren con `/plugins` / `/hooks`) |
| `↑` | Foco en el prompt (prompt vacío, modo de entrada normal) | Con prompts en cola, mueve el foco al panel de la cola con la última fila resaltada (`e` la edita, `Enter` la envía ahora). En caso contrario, abre el panel de historial con tu último prompt rellenado; `↑`/`↓` recorren las entradas (cada una aterriza en el campo de entrada), `↓` en la más reciente cierra el panel, y escribir edita el prompt recuperado en el sitio. Los comandos de shell `!` recuperados vuelven a entrar en el modo shell. `↓` nunca abre el historial. |
| `Ctrl+S` (alt: `Alt+S`) | Foco en el prompt | Guardar / recuperar el borrador, al estilo de `git stash`. Con texto o imágenes en el compositor: lo guarda y empieza de cero. Con el compositor vacío: restaura la reserva más reciente (imágenes y modo shell `!` incluidos). Tras restaurar, el cursor queda al final del borrador restaurado. `Ctrl+Z` pulsado justo después de guardar también lo restaura (cualquier otra tecla que escribas en el prompt lo desarma). Un borrador guardado con este atajo también **se restaura automáticamente después de que envíes tu siguiente prompt** (un borrador borrado con doble Esc se queda guardado, porque ese gesto es un descarte). Un solo borrador a la vez: una reserva nueva reemplaza a la anterior. |
| `!` | Foco en el prompt | Entrar en el modo shell (escribe `!` en un prompt vacío) |
| `Ctrl+.` (alt: `Ctrl+X`) | Pantalla del agente | Abrir la ayuda de atajos de teclado |
| `F2` (alt: `Ctrl+,` / `Cmd+,`) | Pantalla del agente | Abrir el modal de ajustes |

**Nota:** Mientras hay abierta una **vista a pantalla completa de un subagente**, el compositor está oculto. Los atajos solo de la raíz (`Ctrl+P`, `Ctrl+M`, `Ctrl+R`, `Ctrl+O`, `Ctrl+B`, ajustes, extensiones, Shift+Tab) no hacen nada. `Ctrl+C` cancela el turno **del hijo**. `q` / `Esc` cierra la vista. `Ctrl+Q` sigue saliendo (`Ctrl+D` en la familia de VS Code). Consulta [Ver subagentes en la TUI](16-subagents.md#fullscreen-framed-view-the-child-transcript).

**Nota:** `Ctrl+M` depende del contexto. Con el foco en el prompt, alterna el modo de entrada multilínea. En caso contrario, abre el selector de modelo.

**Nota:** Mientras hay un borrador guardado, el borde superior del prompt muestra `Stashed` (junto al título de `/rename`, si lo definiste). El modo minimal no dibuja borde, así que imprime una línea en el scrollback cada vez que guardas o restauras. La reserva vive solo en memoria: desaparece al salir y no pasa a una sesión reanudada. Una reserva nueva reemplaza a la anterior; el borrador reemplazado se descarta.

**Nota:** La edición externa funciona en todos los modos de renderizado: el modo minimal asigna `Ctrl+G`, y la TUI completa usa `/edit-prompt` o la paleta de comandos. Crok resuelve `$VISUAL`, luego `$EDITOR` y luego `vi`. Los valores pueden incluir argumentos entre comillas. Al guardar solo se reemplaza el borrador (se elimina el salto de línea final que los editores añaden al guardar); un archivo vacío lo borra. Los borradores con chips de pegado/archivo/imagen deben editarse en el compositor para que los adjuntos no se aplanen.

**Nota:** `Ctrl+'` es una alternativa en Windows para `Ctrl+;`: algunas consolas de Windows pierden el modificador `Ctrl` en las teclas de puntuación.

**Nota:** `Ctrl+.` necesita el protocolo de teclado Kitty (o `extended-keys on` en tmux para que ese protocolo pueda pasar). En las terminales integradas de VS Code / Cursor / Windsurf / Zed, VTE, Apple Terminal, Windows Terminal, JetBrains, tmux con `extended-keys off`, screen y configuraciones similares sin KKP, Crok anuncia **`Ctrl+X`** como la tecla principal de la chuleta de atajos. **`Ctrl+X` siempre funciona** como carácter de control clásico incluso cuando `Ctrl+.` no lo hace. Ejecuta `/doctor` si las teclas con modificadores fallan en tmux.

---

## Pegar imágenes y arrastrar y soltar

| Acción | macOS | Linux | Windows |
|---|---|---|---|
| Arrastrar una imagen desde el gestor de archivos al prompt | Finder ✓ | Files / Dolphin ✓ | Explorer ✓ |
| Copiar un archivo en el gestor de archivos y pegarlo | `Cmd+V` | `Ctrl+V` | `Ctrl+V` |
| Captura de pantalla o «Copy Image» en el portapapeles, y pegarla | `Cmd+V` | `Ctrl+V` | **`Alt+V`** |

Los archivos que no son imágenes insertan su ruta absoluta como texto en lugar de un chip.

> **`Alt+V` en Windows** es específico de crok. El `Ctrl+V` predeterminado de Windows Terminal solo pega texto sin formato y descarta en silencio los portapapeles con imágenes; `Alt+V` evita ese interceptor. Para usar también `Ctrl+V` con imágenes, añade `{ "command": null, "keys": "ctrl+v" }` a `actions` en el `settings.json` de tu Windows Terminal.

### PRIMARY y CLIPBOARD en Linux

Linux X11 tiene dos selecciones de texto independientes:

- `Ctrl+V` lee **CLIPBOARD**, la selección explícita de copiar/cortar. Nunca recurre a PRIMARY. Para poner texto ahí con `xclip`, usa `printf %s "text" | xclip -selection clipboard`.
- Un clic central sin modificadores en Crok lee **PRIMARY**, la selección actual del ratón, solo cuando `DISPLAY` no está vacío. X11 puro puede usar su lector nativo de respaldo; XWayland requiere `xclip` o `xsel` en el `PATH` para que Crok lea la selección de X11 en lugar de PRIMARY de Wayland. La pulsación se gestiona una sola vez; al soltar no se vuelve a pegar.
- `Shift+Insert` es la forma nativa de la terminal de pegar el texto seleccionado. Muchas terminales también usan `Shift+clic central` para saltarse el reporte de ratón de la aplicación.

Por SSH, el proceso remoto de Crok normalmente no puede acceder a la selección X11 local de la terminal. Usa `Shift+Insert` o `Shift+clic central` nativos de la terminal para que la terminal local envíe el texto seleccionado a través del PTY.

---

## Durante un turno activo (el agente se está ejecutando)

Mientras el agente está generando:

- **`Enter` normal** (con texto en el compositor) **pone en cola** un seguimiento para más tarde. Por defecto (`[ui].follow_up_behavior = "queue"`) esos seguimientos se ejecutan cuando termina el turno actual, y deliberadamente **esperan** mientras el agente está bloqueado esperando tareas en segundo plano o un subagente (una sugerencia explica la espera y cómo enviar uno ya). Con `"steer"`, el mismo Enter sigue mostrando la fila en la cola, pero luego el shell lo inyecta a mitad de turno en la siguiente pausa segura de herramienta o de modelo (consulta [Configuración](05-configuration.md)).
- **`Enter` de nuevo con el compositor vacío** (doble Enter) envía ahora el seguimiento **superior** de la cola.
- El atajo de **enviar ahora** es **cancelar y enviar**: detiene el turno actual (las tareas en segundo plano, los subagentes y el resto de la cola siguen ejecutándose) y envía tu mensaje como el siguiente turno, de modo que siempre aparece al final de la transcripción:
  - **Compositor con texto** → cancela y envía ese texto ahora.
  - **Compositor vacío** + un seguimiento en cola → envía ahora el seguimiento **superior** de la cola (no hace falta enfocar el panel de la cola). En el panel de la cola, el mismo atajo (o el botón **[Send now]**) envía la fila **seleccionada**.
  - **En reposo**, o **compositor vacío sin nada en cola** → no hace nada para esa tecla.
- Mientras el agente está **bloqueado esperando** (la salida de una tarea o un subagente), `Enter` normal con texto también lo entrega de inmediato: el shell cancela el turno bloqueado y ejecuta tu mensaje a continuación.

| Terminal | Principal | Alternativas | Acción |
|----------|---------|------------|--------|
| Por defecto | `Ctrl+Enter` | `Ctrl+I` | Enviar ahora (cancela el turno actual y ejecuta tu mensaje a continuación) |
| Apple Terminal | `Ctrl+O` | `Ctrl+Enter`, `Ctrl+I` | Enviar ahora |
| Familia de VS Code (VS Code, Cursor, Windsurf, Zed) | **`Ctrl+L`** | *(ninguna)* | Enviar ahora (`Ctrl+I` no se usa: Tab / chat del host; los plugins, con `/plugins`) |

En el modo `/multiline`, `Shift+Enter` (o `Alt+Enter`) envía mientras que `Enter` normal inserta un salto de línea, excepto en un compositor **vacío** a mitad de turno con un seguimiento en cola, donde `Enter` normal sigue **enviando ahora** la fila superior (igual que en el modo normal). (`Ctrl+Enter` es enviar ahora a mitad de turno cuando está asignado fuera de la familia de VS Code; no envía un turno nuevo en reposo.)

Enviar ahora es interruptivo a propósito: se lee como «deja lo que estás haciendo y atiende esto». Para pasarle al agente una nota **sin** detenerlo, ponla en cola con `Enter` normal; el agente la recoge en el siguiente límite de turno.

> **WezTerm**: estas teclas Enter modificadas necesitan `enable_kitty_keyboard = true` en tu configuración de WezTerm. Los pasos completos y una solución alternativa de una línea están en la [guía de compatibilidad de terminales](21-terminal-support.md#ctrlenter-does-not-interject-in-wezterm).

> **Windows (fuera de la familia de VS Code)**: algunas consolas pierden el modificador `Ctrl` en `Ctrl+Enter` (puede reducirse a un `Enter` simple o a `Ctrl+J`). Usa `Ctrl+I` como alternativa: los atajos Ctrl con letras son estables en todas partes. En la familia de VS Code, usa **`Ctrl+L`**.

> **`Ctrl+L` en la familia de VS Code**: Crok lo usa para interjectar y deja sin asignar el atajo de extensiones (abre los plugins con `/plugins` o la paleta de comandos). Si tu perfil de terminal sigue asignando **Clear** (u otro comando) a `Ctrl+L`, esa asignación del host puede robar el atajo: reasígnala o elimínala para que el PTY reciba el salto de página (`\x0c`).

---

## Global

Acciones disponibles desde cualquier pantalla.

| Tecla | Tecla alternativa | Acción | Confirmación |
|-----|---------|--------|-------------|
| `Ctrl+N` | | Crear una sesión nueva (opcionalmente en un git worktree) | Sí (doble pulsación en menos de 1000 ms) |
| `Ctrl+\` | | Abrir o alternar el [panel de agentes](23-dashboard.md) | No |
| `Ctrl+Q` | `Ctrl+D` | Salir de la aplicación | Sí (doble pulsación en menos de 1000 ms) |

**Terminal de la familia de VS Code** (terminales integradas de VS Code, Cursor, Windsurf, Zed): `Ctrl+Q` lo captura el host, así que Crok convierte **`Ctrl+D` en la única tecla para salir** (`Ctrl+Q` no está asignado). Media página hacia abajo se reasigna a **`Shift+D`** a secas. La interjección a mitad de turno usa **`Ctrl+L`** (sin alternativas) porque `Ctrl+Enter` / `Ctrl+I` no llegan de forma fiable al PTY; las extensiones se abren con `/plugins` en lugar de `Ctrl+L`.

> **Volver a la pantalla de bienvenida no tiene atajo de teclado**: usa el comando de barra `/home` (alias `/welcome`) desde dentro de una sesión. Consulta [Comandos de barra](04-slash-commands.md).

### Confirmación de acciones destructivas

Las acciones marcadas con «Sí» en la columna de confirmación requieren una doble pulsación en menos de 1000 ms. Pulsa la tecla una vez para ver una solicitud de confirmación y luego púlsala de nuevo para confirmar. Así se evita perder una sesión por accidente.

---

## Pantalla de bienvenida

Atajos que solo se activan en la pantalla de bienvenida (antes de abrir cualquier sesión de agente).

| Tecla | Acción |
|-----|--------|
| `Ctrl+P` | Abrir la paleta de comandos y salir de la pantalla de inicio |
| `?` | Escribir `?` cuando el prompt de bienvenida tiene el foco |
| `Ctrl+R` | Reanudar sesión (abrir el selector de sesiones) |
| `Ctrl+W` | Abrir el diálogo de Nuevo worktree (solo dentro de un repositorio git) |
| `Ctrl+I` | Importar los ajustes de Claude (cuando estén disponibles) |
| `Ctrl+Shift+I` | Descartar la fila de importación de Claude (cuando esté disponible) |

`Ctrl+W`, `Ctrl+I` y `Ctrl+Shift+I` solo están activos en la pantalla de bienvenida. `Ctrl+R` abre el selector de sesiones tanto en la pantalla de bienvenida como dentro de una sesión de agente (donde se abre como una superposición modal, igual que el comando `/resume`). Con `ui.mouse_reporting_toggle` activado, `Ctrl+R` alterna la captura del ratón mientras el panel de scrollback tiene el foco; el selector sigue en `Ctrl+R` desde el prompt. `Ctrl+S` es la reserva del prompt dentro de una sesión (no hace nada en la pantalla de bienvenida, que no tiene ningún borrador que apartar). `Ctrl+Q` es el mismo atajo global de Salir documentado arriba, no un manejador específico de la bienvenida.

---

## Panel de agentes

Atajos mientras el [panel de agentes](23-dashboard.md) tiene el foco (`Ctrl+\` o `/dashboard`).

| Tecla | Acción |
|-----|--------|
| `↑` / `↓`, `j` / `k` | Navegar por las filas de agentes (seleccionar una fila abre la vista previa) |
| `Enter` | Abrir el agente seleccionado, o enviar una respuesta escrita en la vista previa / un prompt de despacho |
| `Ctrl+S` | Responder o despachar **y** conectarse a ese agente |
| `Ctrl+/` | Alternar el modo de búsqueda / filtro |
| `Ctrl+R` | Renombrar el agente seleccionado |
| `Ctrl+T` | Fijar / desfijar |
| `Ctrl+G` | Alternar la agrupación (estado ↔ directorio de trabajo) |
| `Ctrl+X` | Cancelar un turno en ejecución, o pulsar dos veces en menos de 2 s para eliminar de forma permanente |
| `Ctrl+O` | Alternar la aprobación permanente en el agente seleccionado |
| `Tab` | Alternar el foco entre la lista y el campo de despacho / vista previa |
| `Esc` | Retroceder (cancelar búsqueda → cerrar vista previa → borrar filtro → quitar el foco → deseleccionar → salir) |
| `Ctrl+\` | Salir del panel (o volver desde un agente conectado) |
| `Ctrl+.` (alt: `?`) | Chuleta de atajos |

Detalles (vista previa frente a despacho, prefijos de búsqueda, persistencia): [panel de agentes](23-dashboard.md).

---

## Paleta de comandos

Pulsa `Ctrl+P` o `?` para abrir la paleta de comandos: una lista con búsqueda de acciones habituales, cada una con su atajo de teclado o su comando de barra. Incluye acciones de sesión, las pestañas del modal de extensiones (Hooks, Plugins, Marketplace, Skills, Workflows, MCP Servers) y más.

Escribe para filtrar y luego pulsa `Enter` para ejecutar la acción seleccionada.

---

## Barra de atajos

La parte inferior de la TUI muestra una barra de atajos contextual con los atajos más relevantes para el estado actual. Las sugerencias cambian según:

- Qué panel tiene el foco (scrollback o prompt)
- Si el agente se está ejecutando en ese momento
- Qué tipo de entrada está seleccionada

---

## Compatibilidad con el ratón

La TUI admite la interacción con el ratón:

- **Clic** en una entrada del scrollback para seleccionarla
- **Rueda del ratón** para desplazarse por el scrollback
- **Clic** en el área del prompt para enfocarla
- **Pasar el cursor** sobre el prompt para ver un resaltado (configurable mediante `pager.toml`)
- **Clic central** en Linux X11/XWayland para pegar la selección PRIMARY

---

## Tarjeta de referencia rápida

### Con el foco en el scrollback (modo simple, por defecto)

```
Navigation:       Up/Down (prev/next entry)  Shift+Left/Right (prev/next turn)
Scrolling:        Ctrl+J/K (line)  PgUp/PgDn (page)  Ctrl+U/D (half page)
Focus prompt:     Space or any letter key (auto-focuses and types)
```

### Con el foco en el scrollback (modo Vim)

```
Navigation:       j/k (up/down)  H/L (prev/next turn)  K/J (viewport-top turn)  g/G (top/bottom)
Scrolling:        Ctrl+J/K (line)  Ctrl+U/D (half page; D=Shift+D in VSCode)  PgUp/PgDn (page)
Folding:          h/l (collapse/expand)  e (toggle)  E (all)
Content:          y (copy)  Y (copy cmd)  Enter (fullscreen)
View:             r (raw markdown)  Ctrl+E (thinking)
Focus prompt:     i, Tab, or Space
```

### Con el foco en el prompt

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

El pie del compositor muestra el atajo de salto de línea junto a `Enter:send` (o
`Enter:queue` mientras se ejecuta un turno) en cuanto el borrador no está vacío
(incluidos `/btw` y otros comandos de barra que requieren argumentos). Por SSH,
con tmux antiguo o en terminales que no distinguen Shift+Enter de Enter, el pie
prefiere `Alt+Enter`.

`Cmd+Enter` no se anuncia como atajo de envío ni de salto de línea. Muchas
terminales lo asignan a pantalla completa, así que `SUPER` queda excluido del
reconocimiento de salto de línea de Shift/Alt y del atajo de envío con Enter
simple del agente. Cuando una terminal que habla el protocolo de teclado Kitty
entrega `SUPER+Enter`, el compositor sigue insertando un salto de línea: la
tecla no coincide con el envío y llega al área de texto, que trata cualquier
Enter como un salto de línea. Apple Terminal es un camino local aparte: el
rescate de CoreGraphics trata Cmd mantenido como Enter modificado e inserta un
salto de línea con lo que llega como Enter simple. Por SSH el modificador
Cmd/`SUPER` nunca llega (iTerm2 + tmux incluidos), así que el atajo parece un
Enter simple y envía. En remoto, usa `Alt+Enter`, una `\` al final seguida de
Enter, o `/ml`.

Con una selección activa, escribir / `Enter` / pegar la reemplazan, los atajos
de borrar y de borrar palabras eliminan solo la selección, las flechas la
contraen hacia el borde correspondiente (los movimientos por palabra/línea
continúan desde ese borde), y `Esc` o `Tab` quitan el resaltado mientras
siguen realizando su acción normal. Ten en cuenta que `Shift+←/→` solo
selecciona mientras el **prompt** tiene el foco; con el foco en el scrollback,
los mismos atajos saltan entre turnos (consulta Navegación más arriba).

> **Cmd+A está restringido a Ghostty.** El manejador de `Cmd+A` de Crok solo se
> activa cuando la terminal detectada es Ghostty. Otras terminales o bien
> se tragan `Cmd+A` en la capa de la terminal (Apple Terminal, iTerm2 por
> defecto) o bien aplican su propio comportamiento de «Seleccionar todo» dentro
> de la terminal (Kitty, WezTerm). En una terminal que no sea Ghostty, el atajo
> no hace nada y la tecla pasa al comportamiento nativo de la terminal.
>
> En Ghostty, añade la desasignación de una línea a `~/.config/ghostty/config`
> para que la pulsación llegue a la TUI en ejecución:
>
> ```ini
> keybind = cmd+a=unbind
> ```
>
> Cuando Ghostty se recarga (vigila el archivo de configuración), `Cmd+A` en el
> prompt selecciona todos los caracteres del búfer del prompt, incluidos los
> chips de imágenes pegadas. Los chips de imagen nunca llevan ruta (`[Image #N]`);
> la ruta del archivo (cuando se conoce) aparece solo en la superposición de
> vista previa de la imagen al pasar el cursor o cuando el cursor está sobre el
> chip o justo después. El texto `[Image #N]` que vuelve como texto plano
> (Ctrl+K y luego Ctrl+Y, deshacer, un pegado de texto plano) se vuelve a unir
> como chip mientras el compositor aún conserve la imagen; un marcador de una
> imagen que ya no conserva se envía como texto con un aviso que lo indica.

### Siempre disponible

```
Command palette:  Ctrl+P or ?
Model picker:     Ctrl+M (from scrollback)
Cancel:           Ctrl+C (see Escape table)
Always-approve:   Ctrl+O (toggle YOLO)
New session:      Ctrl+N (press again, then choose normal/worktree)
Quit:             Ctrl+Q (or Ctrl+D in VSCode)
```
