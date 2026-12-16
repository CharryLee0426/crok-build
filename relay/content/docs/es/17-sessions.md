# Gestión de sesiones

Crok guarda automáticamente cada conversación en el disco. Ya trabajes en la TUI, en modo sin interfaz o por stdio de agente, Crok registra el intercambio como una sesión. Puedes reanudarla, rebobinarla o compactarla. Este documento describe cómo gestionar las sesiones.

---

## Qué son las sesiones

Una sesión es una conversación persistente con su historial completo. Incluye:

- Todos los prompts del usuario y las respuestas del agente
- Las llamadas a herramientas y sus resultados
- El estado de la lista de TODO/tareas
- Puntos de rebobinado para deshacer turnos posteriores
- El uso de tokens y el número de turnos
- Las sesiones de subagentes (cuando están activadas)

Las sesiones se identifican con un ID de sesión único (un UUIDv7 cuando lo genera Crok; un cliente puede aportar su propio ID con `-s`) y se almacenan en el disco bajo `~/.crok/sessions/`. Define `CROK_HOME` para cambiar el directorio base; si no está definida, Crok usa `~/.crok`.

---

## Estructura del almacenamiento

Para una vista con búsqueda de los eventos guardados, las entradas y resultados de herramientas, el uso y el contexto,
ejecuta `/trace` en una sesión o `crok trace view <session-id>` desde un shell. Añade
`--html --open` para un informe sin conexión en el navegador. Consulta
[Agent Trace Explorer](27-agent-traces.md).

Crok guarda cada sesión en su propio directorio, agrupado por directorio de trabajo. Codifica el directorio de trabajo como URL para nombrar el grupo. Cuando el nombre codificado supera los 255 bytes, usa en su lugar un slug más un hash y registra la ruta original en un archivo `.cwd` dentro del grupo.

```
~/.crok/sessions/<encoded-cwd>/<session-id>/
  summary.json            # metadata: summary/title, timestamps, model ID, message counts
  updates.jsonl           # ACP session update stream (conversation + tool calls)
  chat_history.jsonl      # raw chat messages sent to the model
  system_prompt.txt       # the rendered system prompt, as sent to the model
  prompt_context.json     # the inputs the system prompt was rendered from
  tool_definitions.json   # function tools sent on the latest model call (no MCP server__tool entries)
  plan.json               # TODO/task list state
  rewind_points.jsonl     # rewind points for /rewind undo
  signals.json            # session signals (token usage, tool/turn counters)
  feedback.jsonl          # user feedback and ratings
  compaction_checkpoints/ # saved state from compaction (manual or auto)
  subagents/              # per-subagent metadata (meta.json); the child sessions live in the normal sessions tree
```

`summary.json` es la entrada del índice. Registra el resumen de la sesión y el título generado, el ID del modelo, las marcas de tiempo de creación y actualización, los recuentos de mensajes y una referencia a la sesión padre en las sesiones bifurcadas o restauradas. También registra el último resumen del último turno y el recap de la sesión para que las superficies de listado puedan mostrarlos. `updates.jsonl` es el registro de conversación autoritativo que impulsa `/resume` y la restauración de sesiones. `tool_definitions.json` omite las entradas MCP `server__tool` porque el modelo accede a ellas mediante `search_tool` y `use_tool`, que sí figuran. Los totales de tokens y de coste por turno están disponibles mediante `crok usage`.

### Títulos de sesión

El título de sesión que se muestra en el dashboard y en `/resume` se genera automáticamente a partir de la conversación. El borde del prompt muestra un título solo tras un `/rename` manual, junto con el rótulo `Stashed` cuando hay un borrador guardado aparte. La generación del título empieza justo después de tu primer prompt para que una sesión siempre tenga título, y luego el título se regenera a partir de toda la conversación en un par de turnos tempranos y se congela. Esto permite que el título supere un primer prompt vago y refleje de qué trata realmente la sesión, y que después se mantenga estable para que no pierdas la pista de tus sesiones. Un `/rename` manual siempre gana: una vez que renombras una sesión, la generación automática nunca la anula. Usa `/rename --auto` para devolver el título a la generación automática.

---

## Iniciar y terminar sesiones

### Sesión nueva

La TUI crea una sesión nueva cada vez que la inicias. Para empezar de cero explícitamente a mitad de una sesión:

```
/new
```

Esto borra el contexto actual y empieza una conversación nueva. Alias: `/clear`.

### Salir

Termina la sesión y cierra Crok:

```
/quit
```

Alias: `/exit`. Para salir de la sesión actual pero seguir en Crok, usa `/home` para volver a la pantalla de bienvenida.

### Eliminar la sesión actual

```
/delete
```

Pide confirmación y luego elimina de forma permanente el historial de la sesión. Vuelve a la pantalla de bienvenida, o al dashboard cuando abriste la sesión desde el dashboard. Desde `/resume` o la lista de sesiones de la pantalla de bienvenida, pulsa `d` y luego `y`. En el [Agent Dashboard](23-dashboard.md), `Ctrl+X` dos veces (o pasar el ratón por `[✗]`) elimina de forma permanente.

---

## Reanudar sesiones

### Desde la TUI

Usa el comando `/resume` para explorar y reanudar sesiones anteriores:

```
/resume
```

Esto abre un selector de sesiones que lista las sesiones recientes del workspace actual. Selecciona una sesión para reanudarla. El comando no admite argumentos.

Escribir en el selector filtra la lista por título y también busca en el contenido de tus conversaciones mientras escribes; las coincidencias de contenido aparecen bajo el encabezado «Extended search results». Pulsa `Ctrl+/` para buscar de inmediato sin la breve pausa.

Para las sesiones de nivel superior en vivo de este pager (padre y bifurcaciones), ya sea para cambiar, renombrar, ver de reojo, despachar o cerrar, usa el [Agent Dashboard](23-dashboard.md): `/dashboard` (alias `/sessions`, `/agents-dashboard`) o `Ctrl+\`.

### Desde la línea de comandos

Reanuda una sesión concreta por ID o por título:

```bash
crok --resume <session-id-or-title>
```

Un valor que no sea un ID de sesión se compara con los títulos de sesión del directorio actual, sin distinguir mayúsculas (una comparación simple en minúsculas), lo que resulta útil tras `/rename`. Si varias sesiones comparten el título, una única sesión renombrada manualmente gana frente a los duplicados generados automáticamente; si no, el comando da error y lista los ID coincidentes. Los valores con forma de UUID siempre se tratan como ID de sesión, nunca como títulos. Los scripts deberían preferir los ID.

Ejecuta `crok --resume` sin valor para reanudar la sesión más reciente del directorio actual.

### Desde la pantalla de bienvenida

Cuando inicias `crok`, la pantalla de bienvenida lista las sesiones recientes del directorio actual. Selecciona una para reanudarla.

---

## Bifurcar y renombrar sesiones

### Bifurcar

Bifurca la sesión actual en un agente par que empieza desde una copia de la conversación:

```
/fork [--worktree|--no-worktree] [directive]
```

Pasa una `directive` opcional para definir el primer prompt de la sesión nueva. Usa `--worktree` o `--no-worktree` para elegir si la bifurcación se ejecuta en un nuevo worktree de git; omite ambas para que se te pregunte cada vez. La opción `--at <turn>` no se admite en esta versión.

### Renombrar

Renombra el título de la sesión actual:

```
/rename <title>
/rename --auto
```

Alias: `/title`. `/rename --auto` borra un título manual y vuelve a activar el titulado automático.

---

## El comando /rewind

`/rewind` (alias `/undo`) rebobina la conversación a un turno anterior y descarta los turnos posteriores. Los cambios de archivos hechos después de ese turno se dejan tal cual en el disco.

```
/rewind
/undo
```

Cuando ejecutas `/rewind` o `/undo` (o pulsas **Esc Esc** en menos de 800 ms estando inactivo, con el prompt vacío y mensajes en la conversación), Crok:

1. Muestra una lista de puntos de rebobinado (uno por cada prompt del usuario)
2. Te deja elegir a qué punto rebobinar
3. Trunca el historial de la conversación hasta ese punto

Cuando **Confirmar antes de rebobinar** está activado (por defecto en `/settings`), cada elección pide confirmación (Sí / Sí, y no volver a preguntar / No). **Sí, y no volver a preguntar** desactiva ese ajuste. Con el ajuste desactivado, las elecciones se ejecutan de inmediato.

**Importante:** `/rewind` no restaura los archivos del disco. Solo se trunca el historial de la conversación.

---

## El comando /compact

`/compact` comprime el historial de la conversación para ahorrar espacio en la ventana de contexto. Úsalo en sesiones largas donde los primeros mensajes ya no son relevantes.

```
/compact
```

### Compactación automática

Crok compacta automáticamente la conversación cuando la ventana de contexto se acerca a su límite. Verás una notificación cuando se dispare la compactación automática. El ajuste `context_window` de la configuración de tu modelo controla cuándo se alcanza ese umbral.

---

## El comando /session-info

Consulta los detalles de la sesión actual:

```
/session-info
```

Esto muestra:

- El título de la sesión (cuando está definido)
- La versión del shell
- El método de autenticación
- El ID de la sesión
- El directorio de trabajo
- El modelo (con un hash del modelo para los modelos de programación)
- El backend de la API y el perfil del sandbox (cuando están definidos)
- El uso de la ventana de contexto (tokens usados y totales, con el porcentaje usado)
- La velocidad de salida: la media de la sesión, tokens de salida por segundo de tiempo de generación sobre todas las respuestas cronometradas desde que empezó la sesión, reanudaciones incluidas (una vez que se ha cronometrado una respuesta)

En la pestaña de información de la sesión, haz clic en un valor para copiarlo, o arrastra para seleccionar un rango (el mismo resaltado que en el visor de herramientas). `c` copia el ID de la sesión e `y` copia el bloque completo. La copia usa la misma vía de portapapeles que el resto de Crok, incluido `crok wrap`.

---

## Gestión de sesiones sin interfaz

En el modo sin interfaz, gestionas las sesiones mediante opciones de línea de comandos:

```bash
# New session each time (default)
crok -p "Hello"

# Resume an existing session by ID or title (errors if it does not exist)
crok -p "Continue where we left off" -r <session-id-or-title>

# Continue the most recent session in the current directory
crok -p "What were we doing?" -c
```

En el modo sin interfaz, reanuda una sesión existente con `-r`/`--resume`, que da error si la sesión no existe, o continúa la sesión más reciente del directorio actual con `-c`/`--continue`. Un valor que no sea un ID se compara con los títulos de sesión del directorio actual, sin distinguir mayúsculas (una única coincidencia renombrada manualmente gana entre duplicados; los duplicados restantes dan error con sus ID; los valores con forma de UUID siempre siguen la vía del ID); los scripts deberían pasar a `-r` el ID de sesión de la salida JSON (ver abajo).

Usa `-s`/`--session-id` solo para **crear** una sesión nueva con un **UUID** (da error si el valor no es un UUID, o si ese ID ya tiene una sesión bajo el directorio de sesiones de destino). **No** reanuda una sesión existente: ese era el antiguo comportamiento oculto de upsert; usa `-r`/`-c` en su lugar. Combina `-s` con `-r`/`-c` solo cuando también pases `--fork-session` (bifurca el historial a un ID nuevo; el `-s` opcional da nombre al UUID del hijo). Esto coincide con el modelo anti-sobrescritura de Claude Code (comprobación previa del cliente bajo el cwd de escritura; el uso secuencial es fiable, el uso concurrente del mismo ID es de mejor esfuerzo).

Para recuperar el ID de sesión, solicita salida JSON:

```bash
crok -p "Hello" --output-format json | jq -r '.sessionId'
```

---

## Gestión de sesiones por stdio de agente

Al construir con ACP, las sesiones se gestionan mediante métodos del protocolo:

```typescript
// Create new session
const { sessionId } = await connection.request("session/new", {
  cwd: "/path/to/project",
  mcpServers: [],
});

// Load existing session
await connection.request("session/load", {
  sessionId: "existing-session-id",
  cwd: "/path/to/project",
  mcpServers: [],
});

// Change a live option (model or reasoning_effort).
// session/new and session/load already return the typed configOptions list.
await connection.request("session/set_config_option", {
  sessionId,
  configId: "model",
  value: { value: "grok-4.6" },
});
```

El agente persiste automáticamente todas las actualizaciones de la sesión. Los clientes pueden reconectarse y cargar sesiones anteriores por ID. Consulta el [modo agente](15-agent-mode.md#session-config-options) para los ID de opciones, la forma de los valores y el snoop del modo líder.

---

## El subcomando crok sessions

Lista o busca sesiones desde la línea de comandos. `crok sessions` requiere un subcomando:

```bash
# List recent sessions for the current directory
crok sessions list

# Limit the number of results (default 20)
crok sessions list --limit 50

# Search sessions by keyword (matches titles and prompts)
crok sessions search "rate limit"
```

`crok sessions list` muestra las sesiones del directorio de trabajo actual, agrupadas por etiqueta de worktree. Cada fila indica el ID de la sesión, las fechas de creación y actualización, el estado de origen y el resumen. `crok sessions search` combina un índice SQLite local con resultados remotos.

---

## El subcomando crok usage

Imprime el uso persistido de tokens y de coste de una sesión. Úsalo en lugar de leer los archivos de sesión:

```bash
# Session totals plus every recorded turn
crok usage <session-id>

# One turn
crok usage <session-id> 3
```

La salida es JSON con `sessionId`, `updatedAt`, `session` y `turns`. Un turno concreto usa el mismo sobre con un elemento en `turns`. Los totales de la sesión abarcan toda la conversación, incluido el historial heredado por reanudación o bifurcación. `costUsdTicks` equivale a 10¹⁰ ticks por USD (divide por `1e10` para obtener dólares). Un número de turno inexistente es un error. El crédito interactivo y la facturación siguen en `/usage` en la TUI.

---

## Sesiones con worktree

Al trabajar con subagentes o bifurcaciones de sesión, Crok puede crear worktrees de git aislados por sesión. Cada worktree tiene su propia copia del directorio de trabajo, así que los cambios de archivos en una sesión no afectan a otra.

Las sesiones con worktree se gestionan internamente mediante los métodos de extensión `x.ai/git/worktree/*`. Operaciones clave:

- **Crear**: crea un worktree nuevo para una sesión aislada
- **Aplicar**: fusiona los cambios del worktree de vuelta en el directorio de trabajo principal
- **Eliminar**: limpia un worktree cuando la sesión termina

Reanuda una sesión en un worktree nuevo con `crok -w -r <session-id>`.

`crok worktree create [NAME]` crea el mismo worktree que crearía `crok -w [NAME]`, sin iniciar una sesión. Imprime el directorio en el que se habría abierto la sesión. Esa ruta es la única salida por stdout, así que `cd "$(crok worktree create my-fix)"` funciona. Por defecto, el worktree parte de HEAD con tus cambios sin confirmar copiados. Pasa `--ref <ref>` para partir de una copia limpia de una rama, un tag o un commit. Si el worktree nuevo no tiene el directorio desde el que ejecutaste, como una copia con `--ref` anterior a él o un directorio ignorado, el comando imprime la raíz del worktree.

### Gestionar las redirecciones de Grove

Un worktree de Grove puede redirigir directorios de artefactos ignorados, como `target` y `node_modules`, a un almacenamiento fuera del árbol proyectado. Los comandos de redirección toman como primer argumento la ruta del montaje.

```bash
crok worktree redirect list /path/to/worktree
crok worktree redirect list /path/to/worktree --json
crok worktree redirect add /path/to/worktree target bind
crok worktree redirect del /path/to/worktree target
crok worktree redirect fixup /path/to/worktree
crok worktree redirect unmount /path/to/worktree target
```

`list` imprime `repo_path`, `type`, `mechanism`, `target`, `source` y `state`. Ejecuta `unmount` sin una ruta relativa al repositorio para retirar todas las redirecciones del montaje. Usa `fixup --force` para reemplazar los residuos propiedad de Grove. Usa `fixup --strict` para rechazar un directorio simple con contenido.


```bash
crok clone https://example.com/org/repo.git --redirect-ignored
crok clone https://example.com/org/repo.git \
  --redirect-ignored --redirect-dir build --redirect-dir '**/node_modules'
crok clone https://example.com/org/repo.git --no-redirects
```

`GROVE_REDIRECTS=0` sigue siendo un interruptor de emergencia en tiempo de ejecución. Crok no guarda ese interruptor como la elección de redirección del clon.

### Comprobar el uso del disco

`crok du` (alias: `crok disk-usage`) informa de lo que usa en disco el home de crok (`~/.crok`). Lista cada directorio de primer nivel, del mayor al menor, y luego cada worktree con su tamaño, tipo, antigüedad, etiqueta y ruta. Los worktrees que el registro no rastrea aparecen como `untracked`. Pasa `--json` para obtener el mismo informe en formato legible por máquina.

```text
Disk usage for ~/.crok
    412.3 GB  worktrees
      1.2 GB  sessions
    412.0 MB  (top-level files)
    413.9 GB  total
  Worktree clones share storage with their source, so the total can exceed real disk use.

Worktrees
        SIZE  TYPE                AGE        LABEL  PATH
    380.0 GB  session             12d ago    my-fix ~/.crok/worktrees/xai/worktree-abc
     32.3 GB  untracked (session) 40d ago           ~/.crok/worktrees/xai/worktree-old

To reclaim space, run `crok worktree gc --max-age 7d --dry-run`, then the same command without `--dry-run`. Without `--max-age`, gc expires nothing, and it keeps a worktree whose work it cannot find elsewhere, naming each one.
Untracked rows are not in the registry, so gc never visits them. Remove one with `crok worktree rm --dry-run <path>`, then without `--dry-run`.
```

Tras la tabla del home de crok, `crok du` puede imprimir **Redirections**, **Orphaned redirections** y **Unattributed redirect directories**. Esos bytes viven en las jaulas de escape de Grove, no en el total del home de crok. Un análisis vacío no imprime nada. Recupera el espacio de una jaula activa con `crok worktree clean-artifacts`. Purga las jaulas activas más los huérfanos comprobados con `crok du --clean --yes`. Elimina solo los huérfanos comprobados con `crok du --clean-orphaned --yes`.

`AGE` es el valor que mide `crok worktree gc`: el tiempo desde el último acceso al worktree, o desde que se creó si eso es más reciente. La actividad de sesiones y agentes lo actualiza; un shell o editor abierto en el directorio no. Un worktree sin rastrear no tiene entrada en el registro, así que su antigüedad sale del archivo más reciente que hay debajo.

Los tamaños son recuentos de bloques físicos en Unix y tamaños lógicos de archivo en el resto, igual que lo que informa `crok worktree show`. Un clon de worktree comparte almacenamiento con su origen y cada copia se cuenta completa, así que el total puede superar tanto a `du -sh` como al espacio realmente en uso. Cuando el total supera el espacio usado del volumen, el informe lo indica. `--json` incluye las mismas cifras como `volume_capacity_bytes` y `volume_available_bytes`.

El informe mide un único sistema de archivos, el que contiene el home de crok. Un directorio en cualquier otro sistema de archivos queda fuera del total y se cuenta en `other_filesystem_dirs`, y sus filas de worktree muestran `-` como tamaño (`null` en `--json`). Un enlace simbólico de primer nivel a un directorio, como un `worktrees` reubicado, se cuenta en `unfollowed_dir_symlinks`; su destino queda fuera del total, aunque las filas de debajo sí se miden. Los directorios y entradas que el informe no pudo leer se cuentan en `unreadable_dirs` y `unstatable_entries`. Ejecuta `RUST_LOG=debug crok du` para nombrar cada uno.

Cada fila de worktree en `--json` también incluye `created_at`, `last_accessed_at` y `last_modified_at` en segundos unix, además de `repo_name` y `git_ref`. Los campos del registro son `null` en las filas sin rastrear. `git_ref` es la rama registrada cuando se registró el worktree, no la rama que está activa ahora.

Cuando el registro no está disponible, todas las filas aparecen como `untracked` y el informe indica el motivo. El campo `registry` de `--json` lleva el mismo valor: `read`, `absent`, `busy`, `unopenable` o `corrupt`. Un registro `busy` lo tiene otro proceso, así que reintenta. Uno `unopenable` tiene un problema de permisos o de E/S, así que revisa el archivo. Uno `corrupt` es el único caso que exige borrarlo: elimina el archivo que nombra el informe y luego ejecuta `crok worktree db rebuild`.

Para recuperar espacio, ejecuta `crok worktree gc --max-age 7d`, que elimina los worktrees rastreados más antiguos que la edad indicada. Sin `--max-age`, gc no caduca nada, y solo visita los worktrees que el registro rastrea. Elimina un worktree sin rastrear con `crok worktree rm <path>`. Ambos comandos aceptan `--dry-run` e informan de lo que harían: gc cuenta los worktrees que eliminaría y `rm` nombra la ruta.

Cada ejecución juzga tantos worktrees como puede en aproximadamente un minuto, porque la misma pasada se ejecuta con un temporizador junto a tu sesión y leer un árbol de trabajo completo no es gratis. Todo lo que no alcanzó se cuenta como `Not judged this pass` y espera a la siguiente ejecución, así que en una máquina con mucho que recuperar, ejecuta gc de nuevo hasta que ese número sea cero.

Antes de eliminar un worktree caducado, gc comprueba si la eliminación destruiría trabajo: archivos sin confirmar, sin rastrear o ignorados, un commit que ninguna referencia superviviente contiene, o un estado guardado solo en el directorio git de ese worktree. Un worktree que no puede comprobar también se conserva. El informe cuenta los worktrees conservados y nombra el motivo, por separado de los que retuvo un proceso vivo. `--force` no omite la comprobación, y `crok worktree rm` no la aplica: elimina la ruta que nombras.

Los archivos ignorados cuentan como trabajo, con una excepción: un directorio que las propias reglas de ignorado del repositorio excluyen y que lleva la etiqueta de caché de una herramienta o se llama como uno de sus directorios de salida (`target`, `node_modules`, `.venv` y similares). Un nombre por sí solo nunca basta, así que un `build/` escrito a mano que nadie excluyó sigue conservando el worktree.

Un commit que solo nombra el reflog propio de un worktree, que es lo que dejan un `reset --hard` o un amend, recibe un nombre duradero bajo `refs/grok/reclaimed/<worktree>/<commit>` en el repositorio de origen del worktree. Git cuenta un reflog como alcanzabilidad al podar, así que sin ese nombre eliminar el worktree sería lo que dejaría el commit inalcanzable. Recupera uno con `git log refs/grok/reclaimed/` y `git branch <name> <commit>`.

Esos nombres no se acumulan. Cada pasada de gc descarta los que ya no contienen nada: el commit ya es alcanzable desde una referencia real, o tiene más de 30 días. El informe los cuenta como `names_collected`.

---

## Detalles del almacenamiento de sesiones

### Formato de persistencia

Crok guarda la conversación como JSON delimitado por saltos de línea (JSONL). Cada línea de `updates.jsonl` es un evento de actualización de sesión ACP autocontenido. Este formato admite:

- Escrituras incrementales (solo anexar durante una sesión)
- Lecturas en streaming eficientes (para restaurar la sesión)
- Depuración sencilla (cada línea es JSON válido)

Los archivos de estado más pequeños (`summary.json`, `plan.json` y `signals.json`) son JSON simple en lugar de JSONL. JSONL es la fuente de verdad del contenido de la sesión; `crok sessions search` mantiene además un índice SQLite FTS5 local sobre los títulos y los prompts de las sesiones para una búsqueda rápida por palabras clave.

### Metadatos de la sesión

`summary.json` registra, entre otros campos:

- `info`: el ID de la sesión y el directorio de trabajo
- `session_summary` y `generated_title`: el resumen de la sesión y su título generado por el modelo
- `title_is_manual`: verdadero cuando el título lo definió un `/rename` manual (de modo que la generación automática lo deja en paz)
- `created_at` y `updated_at`: marcas de tiempo de creación y de última actualización
- `num_messages` y `num_chat_messages`: recuentos de actualizaciones y de mensajes de chat
- `current_model_id`: el modelo en uso
- `parent_session_id`: la sesión de origen de una bifurcación o restauración
- `agent_name`: los agentes con nombre persisten solo esto; una sesión con `--agent-profile` en línea también persiste el JSON `agent_profile`
- `last_turn_summary`: un resumen ultracorto del turno más reciente
- `last_recap`: una vista previa acotada del recap más reciente de la sesión

### Uso del disco

El historial de sesión (`updates.jsonl`, `chat_history.jsonl`) domina el uso del disco en sesiones largas. Usa `/compact` para reducir el tamaño del historial.

---

## Consejos

- Usa `/new` para empezar de cero cuando tu contexto actual ya no sea relevante.
- Usa `/compact` de forma proactiva en sesiones largas para mantener eficaz la ventana de contexto.
- Usa `/rewind` para deshacer errores; rebobina la conversación a un turno anterior (los cambios de archivos de los turnos eliminados se dejan tal cual).
- En el modo sin interfaz, captura el `sessionId` de la salida JSON y pásalo a `-r` para construir automatizaciones de varios pasos que mantengan el contexto.
- Consulta `/session-info` para ver cuánta de tu ventana de contexto se ha usado.
