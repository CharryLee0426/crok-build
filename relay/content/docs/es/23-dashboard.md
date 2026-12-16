# Tablero de agentes

El tablero de agentes (Agent Dashboard) lista todas las sesiones de nivel superior de este proceso del pager,
tanto sesiones locales como bifurcaciones, agrupadas por estado. Desde una sola pantalla puedes ver de reojo,
responder, adjuntar, fijar, renombrar, detener o despachar un agente nuevo. Los subagentes no
aparecen en la lista; se ejecutan bajo su padre, que ya muestra cuándo hay trabajo
en curso.

No es el modal de agentes (`/config-agents` / `/agents`: definiciones y
personas), ni el selector de sesiones (`/resume` / `Ctrl+R`, conversaciones pasadas
en el disco), ni la interfaz de ejecuciones de workflows (`/workflow runs`).

---

## Abrir el tablero

- **`crok dashboard`**: lanza la TUI directamente en el tablero.
- **`/dashboard`** (alias **`/agents-dashboard`**, **`/sessions`**): ábrelo
  desde dentro de una sesión.
- **`Ctrl+\`**: la misma vista que el comando de barra.

Está oculto en el modo minimal. Define `CROK_AGENT_DASHBOARD=0` o
`[dashboard].enabled = false` para desactivarlo.

---

## Qué ves

```
  main ~/xai [Choose Ctrl+l]                    ◆ 2 awaiting │ ⋮ 1 working │ ◇ 1 idle

  + New Agent                                Open Previous /resume │ Worktree Ctrl+w

▌● reviewer · audit token flow    Awaiting your input            2m
 ● implementer · fix login bug    Running: cargo test           12m
 ⋅ refactor · feat/login          Responding…                   24m
 ○ housekeeping                   idle                           1h
 ● implementer · add login tests  8 tools · 1.2k tok            14m
╭─────────────────────────────────────────────────────────────────╮
│ ❯ Dispatch a new agent                                          │
╰─ dispatch ──────────────────────────────────────────────────────╯
 ↑/↓ select (peek) · Enter open · Ctrl+R rename · Ctrl+T pin · Ctrl+X stop · ? help · Esc new
```

La **cabecera** muestra dónde se ejecutará un agente nuevo (la rama de git y el
directorio de trabajo), con fichas de recuento por estado a la derecha (el mismo glifo
y color que las filas, más una etiqueta). Haz clic en la ubicación
(o pulsa `Ctrl+L`) para **elegir** otro directorio; `/cd <path>` hace lo
mismo desde el cuadro de despacho.

La **fila de acciones** de debajo contiene `+ Nuevo agente` (el destino por defecto del cursor
cuando no hay ninguna fila seleccionada) y, a la derecha, `Abrir anterior` (el selector de
sesiones; solo en el tablero del workspace) y el **interruptor de worktree**. `→` / `←`
mueven el cursor a lo largo de la fila en ese orden, deteniéndose en cada extremo. Como
todas las flechas del tablero, navegan mientras la lista tiene el foco (`Tab`)
o mientras el cuadro de despacho está vacío, y editan el borrador en cuanto has escrito
algo; en el modo de búsqueda, el cuadro vacío sigue siendo la consulta, así que editan. En
el modo vim, `l` / `h` hacen lo mismo pero necesitan la lista enfocada, y quedan inertes en
el modo de búsqueda. `Enter` actúa como un clic en el elemento enfocado (crear, abrir el
selector o alternar el modo worktree) y `Esc` vuelve a `+ Nuevo agente`. Las
mismas acciones siempre están a un clic, o a un `/resume` / `Ctrl+W`. Con el modo worktree activado dentro de un repositorio git, la fila
dice `+ Nuevo agente en worktree` / `Deshabilitar worktree`, y el siguiente despacho
crea el agente en un worktree de git nuevo.

Cada fila es un agente de nivel superior. Ordénalas por estado (Necesita respuesta → Trabajando → En reposo →
Inactivo → Completado → Fallido) para que las filas del mismo estado queden juntas, o por directorio
de trabajo (`Ctrl+G` alterna). **Inactivo** son las sesiones que solo figuran en la lista y pertenecen a
otros procesos del pager que este proceso no ha cargado; es ruido de fondo, así que
la sección **empieza contraída** (expándela con `→` / clic).

Las filas fijadas conservan su orden manual en ambos modos de agrupación. La actividad del agente
y las actualizaciones recientes no las mueven; `Shift+↑` / `Shift+↓` cambia su orden.

Para mantener **En reposo** legible, solo se mantienen visibles los agentes en reposo más recientes:
los 8 más frescos, más cualquiera activo durante la última hora. El resto se pliega en una
fila **«N más»** al final del grupo; selecciónala y pulsa `Enter` /
`→` (o haz clic) para expandir, `←` para volver a plegar. La cabecera de En reposo siempre muestra
el total real. El plegado se suspende mientras haya un filtro o una búsqueda activos.

Los iconos de estado coinciden con otras listas de sesiones de Crok Build:

- `⋅`/`:`/`⸬`/`⁙`: indicador animado para **Trabajando**
- `●`: círculo relleno para **Necesita respuesta**, **Completado**, **Fallido**,
  **Bloqueado** (color: amarillo / verde / rojo / ámbar)
- `○`: círculo hueco para **En reposo** e **Inactivo**

Una fila sigue en **Trabajando** mientras tenga trabajo en segundo plano activo aunque su turno
haya terminado: una tarea en segundo plano, un `monitor` o un
`/loop` programado activo. La línea de actividad dice qué sigue en ejecución (por ejemplo,
`1 monitor · 2 loops still running`).

No hay encabezados de grupo en línea; el orden mantiene adyacentes las filas del mismo estado,
y el punto y el color de cada fila indican el grupo.

La **vista previa del tablero** está en **Apariencia** dentro de `/settings` (busca «preview»).
La lista gana espacio cuando desactivas la vista previa y el panel de respuesta.
Con la vista previa desactivada, debes abrir una sesión para responder o contestar permisos.
El prompt de agente nuevo sigue disponible.
El ajuste persiste entre reinicios.
Puedes volver a activarlo en el mismo lugar.
`[ui] dashboard_preview = true` en `config.toml` también lo activa.

La entrada de despacho usa el mismo marco de prompt que la vista del agente. Pulsa
`Ctrl+/` para pasarla al **modo de búsqueda**: el prefijo `❯` se convierte en un `Search:`
amarillo y al escribir se filtra la lista en vivo en lugar de despachar.

---

## Atajos de teclado

| Tecla | Acción |
| --- | --- |
| `↑` / `↓`, `j` / `k` | Navegar por las filas y los títulos de sección (al seleccionar una fila se abre la vista previa) |
| `→` / `←` (sobre un título de sección) | Expandir / contraer la sección (`l` / `h` en el modo vim) |
| `Enter` (sobre un título de sección) | Alternar la sección entre contraída y expandida |
| `Enter` (respuesta vacía) | Abrir el agente seleccionado a pantalla completa (vista de detalle) |
| `Ctrl+S` | Enviar la respuesta de la vista previa y abrir el agente (o despachar y adjuntar una sesión nueva) |
| `Shift+Enter` / `Alt+Enter` | Salto de línea en la entrada de respuesta / despacho |
| `1`–`9` | Responder un permiso pendiente / una pregunta cuando la vista previa muestra opciones |
| `Enter` (respuesta escrita) | Enviar / poner en cola la respuesta al agente seleccionado |
| `/` | Un `/` literal en el prompt |
| `Ctrl+/` | Alternar el modo de búsqueda (filtra las filas en vivo) |
| `Ctrl+R` | Renombrar la fila seleccionada |
| `Ctrl+T` | Fijar / desfijar |
| `Ctrl+G` | Alternar la agrupación (estado ↔ directorio) |
| `Ctrl+X` | Cancelar un turno en ejecución, o pulsar dos veces en 2 s para eliminar de forma permanente |
| Pasar el ratón + clic en `[✗]` | Eliminar de forma permanente una fila inactiva/terminada (haz clic otra vez para confirmar) |
| `Shift+↑` / `Shift+↓` | Reordenar las filas fijadas |
| `Esc` | Retroceder un paso: cancelar la búsqueda → cerrar la vista previa → borrar el filtro → quitar el foco del despacho → deseleccionar la fila → salir. Nunca borra un borrador de despacho escrito (para eso, `Ctrl+U` / `Ctrl+C`) |
| `Ctrl+\` | Volver de la vista de detalle, o salir del tablero |
| `Ctrl+.` (alt: `?`) | Hoja de referencia de atajos de teclado. El pie muestra `?` cuando `Ctrl+.` no se puede entregar. Un `?` solo abre la ayuda cuando la lista tiene el foco o el borrador está vacío |

Al agrupar por estado, cada grupo tiene un **título de sección** (por ejemplo
`Trabajando`, `En reposo`) con un marcador `▸`/`▾`. Selecciona un título y pulsa `→` /
`←` para expandir o contraer (`l` / `h` en el modo vim). El clic alterna; el paso del ratón
lo ilumina. El estado de contracción se recuerda mientras el tablero siga abierto.
**Inactivo** empieza contraído cada vez que se inicia el pager; si lo expandes, se mantiene
hasta que salgas.

Al abrir una fila se muestra la conversación del agente en la **vista de detalle**. La
propia fila de cabecera de la sesión hace el trabajo, sin banda de título adicional: el nombre
del agente va primero (`name │ main ~/xai`; se omite en una sesión sin nombre), y a la derecha,
tras las fichas habituales, aparecen `‹ 2/5 ›` (tu posición entre los agentes del
tablero; oculto cuando solo hay uno) y `[Dashboard]`. Las teclas
van al agente adjunto; `Esc` / `Ctrl+\` (o `[Dashboard]`) vuelven al
tablero; `‹` / `›` recorren los agentes. La barra de atajos muestra
`Ctrl+\: back to dashboard`. Ojo: `Esc` solo vuelve; `/exit` dentro del
agente cierra la sesión (aviso del tablero: «Sesión cerrada»).

Toda sesión con el tablero activado muestra `[Dashboard]` en su cabecera,
no solo las abiertas desde el tablero; hacer clic equivale a `Ctrl+\`.
Desactivar el tablero (consulta el principio de esta página) también quita el botón.

`Ctrl+X` en la vista de detalle depende del estado. Mientras **un turno está en ejecución**
lo cancela (igual que `Ctrl+C`, incluido el aviso de conservar subagentes)
y nunca cierra la sesión. En caso contrario (**en reposo**, con un comando de barra
en curso o con una cancelación aún pendiente), `Ctrl+X` arma una confirmación: púlsalo de nuevo
en 2 segundos para cerrar la sesión y volver al tablero. Cualquier otra
tecla cancela la confirmación; un turno que empieza dentro de ese plazo convierte
la pulsación confirmada en una cancelación. (Si `Ctrl+X` es también el atajo de la
hoja de referencia en tu terminal, usa `Ctrl+.` dentro de la vista de detalle.)

Consulta [Atajos de teclado](03-keyboard-shortcuts.md#agent-dashboard).

---

## Completar o cerrar una sesión

**No** hay ningún comando de «marcar como completada». El estado de la fila se deriva del agente:

- **Completado** / **Fallido** cuando el trabajo termina por sí solo (el turno terminó y ninguna
  tarea en segundo plano / monitor / `/loop` sigue en ejecución).
- **`Ctrl+X` una vez** mientras un turno está en ejecución cancela el turno.
- **`Ctrl+X` dos veces** (en 2 s) **elimina de forma permanente** la sesión
  (igual que `/delete`). Pasa el ratón por una fila inactiva/terminada para cambiar la antigüedad por `[✗]` y
  haz clic dos veces para confirmar.
- En la vista de detalle, `/exit` también cierra la sesión (Esc solo vuelve).
  `/delete` dentro de un agente adjunto borra esa sesión y vuelve al
  tablero.

No hay ningún indicador manual de completado. Usa `/exit` para salir de una sesión sin
eliminar el historial.

---

## Entrada de despacho

El área de texto inferior **siempre crea una sesión nueva**. Una fila seleccionada es el
cursor de navegación, no un destino de respuesta: abre un agente para hablar con él.

- Texto libre → sesión nueva de nivel superior iniciada con el prompt. El texto nunca se
  trata como un filtro (aunque empiece por `/`, `s:`, `a:` o `#`);
  filtrar es el modo de búsqueda `Ctrl+/`. Un `/` inicial ejecuta un comando de barra
  global del pager.
- Entrada vacía → abre la fila seleccionada, o crea un agente nuevo cuando
  `+ Nuevo agente` tiene el foco.

`/usage` abre el modal de uso sobre el tablero. El tablero no tiene
sesión, así que la pestaña **Límite de uso** muestra la asignación de tu cuenta mientras las
dos pestañas de sesión dicen «Sin sesión activa»; abre un agente para ver su contexto y
los totales de tokens (`/context` y `/session-info` solo funcionan dentro de una sesión).
`Esc` o `[✗]` lo cierran.

`Ctrl+S` tras escribir despacha **y** adjunta; un `Enter` simple se queda en el
tablero para que puedas despachar varias sesiones. `Shift+Enter` / `Alt+Enter`
insertan un salto de línea; el cuadro crece con el borrador (hasta un límite, luego se desplaza).

Los prompts vacíos o solo con espacios se ignoran. Los prompts de más de 64 KiB se
rechazan con un aviso.

### Foco: barra de entrada ↔ lista general (`Tab`)

Dos áreas de foco: la **entrada de despacho** y la **lista general**. `Tab`
alterna entre ellas; la entrada inactiva atenúa su borde y oculta su cursor.

Al abrirse, el foco va por defecto a la **lista general** cuando existe al menos un agente
(así `↑`/`↓` / vim `j`/`k` navegan de inmediato). Con **ningún** agente,
el foco se queda en la **entrada de despacho**. En ambos casos, el cursor empieza en
`+ Nuevo agente` (sin ninguna fila de agente preseleccionada).

- **Con la entrada enfocada**: escribe un prompt de sesión nueva. Con el prompt vacío, `↑`/`↓`
  navegan por las filas; con texto, mueven el cursor de texto. `Esc` quita el foco hacia la lista
  (el borrador se conserva).
- **Con la lista general enfocada**: `↑`/`↓` (y vim `j`/`k`) se mueven entre filas. `Enter`
  abre el agente resaltado (sobre `+ Nuevo agente`, envía un borrador escrito o
  crea una sesión nueva). `Esc` se queda en la lista y retrocede un paso: borra el
  filtro, luego deselecciona (→ `+ Nuevo agente`), luego sale. `Tab`, `i` (vim) o
  cualquier tecla imprimible vuelve a la entrada.

---

## Panel de vista previa

Al seleccionar una fila de agente se muestra el **panel de vista previa** en lugar del cuadro de despacho.
Sin ninguna fila seleccionada (`+ Nuevo agente`, o tras `Esc`), el cuadro de despacho
vuelve. Selecciona una fila para hablar con un agente existente; deselecciona para empezar uno
nuevo.

De arriba abajo: la cabecera (el **tipo de la última respuesta**: `Pensando` / `Pensó` /
`Respuesta` / `Edit` / `Read` / `Bash` / …, y la **hora**), la respuesta más reciente
(con saltos de línea por palabras, hasta unas ~3 filas; `…` cuando se trunca) y una entrada
`❯ reply` en vivo.

El **modelo** del agente seleccionado y, en el modo de aprobar siempre (yolo), un
indicador **`always-approve`** van en el borde inferior del panel (la misma ranura de insignia que
el cuadro de despacho), incluso mientras se responden preguntas. Las filas de la lista ya no
repiten las insignias de modelo ni de aprobar siempre.

**`Shift+Tab` alterna el modo del agente que se está viendo** (Normal → Plan → Revisión automática
(cuando está activada) → Aprobar siempre → Normal) en el agente **en vivo**. En el cuadro de despacho,
Shift+Tab solo prepara el modo para el *siguiente* agente.

A diferencia del despacho (solo sesiones nuevas), la respuesta de la vista previa **habla con el agente
seleccionado**:

- **Escribe en `❯ reply` y luego `Enter`** para enviar. Los agentes en reposo empiezan de inmediato;
  los agentes ocupados **ponen en cola** el mensaje (igual que el prompt de la vista del agente). `Ctrl+S`
  responde y abre la vista de detalle; `Shift+Enter` / `Alt+Enter` insertan un
  salto de línea (la respuesta crece con el borrador).
- Una respuesta vacía + `Enter` abre el agente.
- **`↑`/`↓` mueven el cursor de texto** una vez que la respuesta tiene contenido. Mientras está vacía (o
  sin foco por `Tab`), `↑`/`↓` **cambian el agente seleccionado**: el panel
  lo sigue, y un borrador a medio escribir se borra para que no acabe en el agente
  equivocado. (Pulsa `Tab` para ir a la lista y navegar mientras hay un borrador en la respuesta.)
- **`Esc` deselecciona**: primero borra una respuesta escrita, luego deselecciona y enfoca
  `+ Nuevo agente`.
- **`Tab`** alterna el foco entre la respuesta y la lista de filas; una tecla imprimible
  vuelve a enfocar la respuesta.
- Editor de prompts completo (el mismo que el del despacho / prompt del agente): chips de pegado
  multilínea, selección con el ratón, navegación por palabras, `Ctrl+A`/`Ctrl+E`, `Alt+Backspace`,
  `Ctrl+W`/`Ctrl+U`/`Ctrl+K`, deshacer, selección con Shift+flechas, pegado en línea con `Ctrl+Shift+V`.
  **`@`** abre el selector de archivos con raíz en el directorio de trabajo
  del **agente que se está viendo**; el desplegable flota sobre el panel. Los atajos del tablero
  (`Ctrl+X` detener, `Ctrl+T` fijar, `Shift+↑/↓` reordenar, …) siguen teniendo prioridad mientras el
  panel está abierto.
- Pregunta pendiente de **permiso / herramienta de preguntas**: `❯ reply` se oculta; en su lugar aparece la
  lista de opciones. **`↑`/`↓` resaltan**, **`Enter` responde**, **`1`–`9`** responden
  directamente. **No / rechazar** de texto libre y **Otra** de la herramienta de preguntas aceptan una respuesta escrita
  en la fila de texto libre. Los formularios de preguntas múltiples avanzan de uno en uno
  (`(i/N)`); los formularios de selección múltiple necesitan la vista propia del agente.

En terminales muy cortos, el panel puede no caber; el cuadro de despacho se queda incluso
con una fila seleccionada.

---

## Búsqueda / filtro (`Ctrl+/`)

`Ctrl+/` alterna el modo de búsqueda para que escribir normalmente siempre despache. El prefijo
pasa de `❯` a un `Search:` amarillo; cada pulsación filtra la lista en vivo.

- `Enter`: confirma; conserva el filtro y vuelve al prompt de despacho.
- `Esc` o `Ctrl+/`: cancela; borra el filtro y sale de la búsqueda.
- `↑` / `↓`: navegan por las filas filtradas.

Prefijos (solo dentro del modo de búsqueda):

- `a:<name>`: etiqueta del agente (subcadena sin distinguir mayúsculas; persona / rol).
- `s:<state>`: estado de la fila: `working`, `idle`, `completed`, `failed`,
  `needs-input`, `blocked` y sinónimos (`busy`/`running`/`done`/etc.).
- `#<text>`: coincidencia de subcadena con `#<text>` (`#` literal en las etiquetas).
- cualquier otra cosa: subcadena sobre la etiqueta + el directorio de trabajo.

---

## Persistencia

Preferencias por usuario bajo `[dashboard]` en `~/.crok/config.toml`:

```toml
[dashboard]
enabled = true
grouping = "state"   # or "directory"
pinned   = ["top:<session_id>"]
reorder  = ["top:<session_id>"]
```

Las entradas de fijado y reordenado usan el **ID de sesión** (no una ranura de agente por proceso), así que
sobreviven a los reinicios.
