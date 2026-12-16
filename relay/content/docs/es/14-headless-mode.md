# Modo headless y scripting

El modo headless ejecuta Crok de forma no interactiva desde la línea de comandos. Acepta un único prompt, lo ejecuta con acceso completo a las herramientas y devuelve el resultado. Úsalo para automatizar tareas, crear scripts de flujos de trabajo, construir integraciones y analizar la salida mediante programación.

---

## Uso básico

Pasar un prompt de forma no interactiva activa el modo headless. La forma más habitual es el flag `-p` (abreviatura de `--single`); `--prompt-json` y `--prompt-file` también lo activan:

```bash
crok -p "Your prompt here"
```

Crok procesa el prompt, ejecuta las herramientas necesarias e imprime el resultado en stdout. El proceso termina cuando la respuesta está completa.

---

## Opciones de la línea de comandos

| Flag                    | Descripción                                           |
| ----------------------- | ----------------------------------------------------- |
| `-p, --single <PROMPT>` | El prompt que se envía (o usa `--prompt-json` / `--prompt-file`) |
| `-m, --model <MODEL>`   | Modelo que se usa (p. ej., `grok-4.6`)              |
| `-s, --session-id <ID>` | Crea una sesión **nueva** con este **UUID** (da error si el UUID no es válido o ya está en uso en el directorio de sesiones de destino; no retoma, usa `-r`/`-c`) |
| `--fork-session`        | Con `-r`/`-c`, bifurca a un nuevo ID de sesión en lugar de añadir a la original |
| `-r, --resume <ID_OR_TITLE>` | Retoma una sesión existente por ID, o por título para el directorio actual, sin distinguir mayúsculas (una única coincidencia renombrada manualmente gana entre duplicados; los duplicados restantes dan error con sus ID; los valores con forma de UUID siempre toman la vía del ID; los scripts deberían preferir los ID) |
| `-c, --continue`        | Continúa la sesión más reciente del directorio actual  |
| `--cwd <PATH>`          | Define el directorio de trabajo                                 |
| `--output-format <FMT>` | Formato de salida: `plain`, `json`, `streaming-json`, `streaming-messages-json` |
| `--include-partial-messages` | Emite los deltas `stream_event` en bruto. Solo afecta a `--output-format streaming-messages-json`; se ignora (con una advertencia) en los demás casos. |
| `--yolo`                | Aprueba automáticamente todas las ejecuciones de herramientas                      |
| `--rules <TEXT>`        | Reglas personalizadas para el prompt del sistema                    |
| `--tools <TOOLS>`       | Lista de permitidos de herramientas integradas (separadas por comas). Las metaherramientas de MCP siguen disponibles salvo que se denieguen. Solo headless. |
| `--disallowed-tools <TOOLS>` | Lista de denegados de herramientas integradas que se quitan (separadas por comas). Admite entradas `Agent`. Solo headless. |
| `--max-turns <N>`       | Número máximo de turnos del agente antes de detenerse. Solo headless. |
| `--reasoning-effort` / `--effort <LEVEL>` | Esfuerzo de razonamiento para modelos de razonamiento. Niveles canónicos: `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` (cada uno es un nivel distinto; un modelo solo acepta los niveles que anuncia su menú). También acepta los ID de opción del menú de cada modelo (p. ej. `deep` → valor de red asignado), igual que `/effort`. Funciona en la TUI y en headless. |
| `--permission-mode <MODE>` | Modo de permisos. `bypassPermissions` activa aprobar siempre (consulta [Permisos y seguridad](22-permissions-and-safety.md#permission-modes)); para denegar por defecto usa `defaultMode` en `.claude/settings.json`. |
| `--allow <RULE>`        | Regla de permiso con patrones glob (repetible). Funciona en la TUI y en headless. |
| `--deny <RULE>`         | Regla de denegación con patrones glob (repetible). Funciona en la TUI y en headless. |
| `--prompt-json <JSON>`  | Prompt como bloques de contenido JSON                         |
| `--prompt-file <PATH>`  | Prompt desde un archivo                                    |
| `--verbatim`            | Envía el prompt exactamente como se da                          |
| `--no-auto-update`      | Desactiva las comprobaciones de actualización en esta sesión                |
| `--sandbox <PROFILE>`   | Perfil de sandbox para el acceso al sistema de archivos y a la red         |

> **Nota:** `--tools`, `--disallowed-tools`, `--max-turns` y `--agents` son flags solo de headless. Si se usan en la TUI interactiva, se imprime una advertencia y el flag se ignora. `--reasoning-effort`/`--effort`, `--permission-mode`, `--allow` y `--deny` funcionan en ambos modos. Para ver más flags (agentes y worktrees), consulta [Flags adicionales de headless](#additional-headless-flags).

### Filtrado de herramientas

Usa `--tools` para restringir el agente a un conjunto explícito de herramientas (lista de permitidos), o `--disallowed-tools` para quitar herramientas concretas del conjunto por defecto (lista de denegados). Ambos aceptan nombres de herramientas separados por comas.

Los nombres de herramientas son ID internos de herramientas (p. ej., la herramienta de shell es `run_terminal_cmd`, no `bash`).

```bash
# Only allow read-only tools
crok -p "Explain this codebase" --tools "read_file,grep,list_dir"

# Remove web access and file editing
crok -p "Review this code" --disallowed-tools "web_search,web_fetch,search_replace"

# Remove shell access
crok -p "Review this code" --disallowed-tools "run_terminal_cmd"
```

`--disallowed-tools` también admite entradas especiales `Agent` para controlar la creación de subagentes:

| Entrada                | Efecto                                  |
| ---------------------- | --------------------------------------- |
| `Agent`                | Bloquea toda creación de subagentes     |
| `Agent(explore)`       | Bloquea solo el tipo de subagente `explore`  |
| `Agent(explore, plan)` | Bloquea varios tipos concretos          |

```bash
# Prevent the agent from spawning any subagents
crok -p "Fix this bug" --disallowed-tools "Agent"

# Block only the explore subagent
crok -p "Refactor this module" --disallowed-tools "Agent(explore)"
```

`--tools` conserva la política de inyección del perfil de agente seleccionado: los perfiles de serie inyectan las herramientas opcionales activadas antes de aplicar la lista de permitidos, mientras que los perfiles curados siguen siendo estrictos. El conjunto final de herramientas conserva las herramientas solicitadas más las metaherramientas de MCP siempre activas. Cuando ambos flags están presentes, gana `--disallowed-tools`.

### Reglas de permisos (`--allow` / `--deny`)

Las reglas de permisos controlan si determinadas invocaciones de herramientas se aprueban automáticamente, se deniegan o requieren confirmación del usuario. A diferencia de `--disallowed-tools` (que quita las herramientas por completo), las reglas de permisos dejan las herramientas disponibles pero controlan su ejecución.

Las reglas usan la sintaxis `ToolPrefix(glob_pattern)`:

| Prefijo       | Qué controla                       |
| ------------- | ---------------------------------- |
| `Bash(...)`   | Ejecución de comandos de shell     |
| `Edit(...)`   | Edición de archivos (glob de ruta) |
| `Write(...)`  | Escritura de archivos (glob de ruta) |
| `Read(...)`   | Lectura de archivos (glob de ruta) |
| `Grep(...)`   | Operaciones de búsqueda (glob de ruta) |
| `WebFetch(...)` | Descarga de URL (glob o `domain:host`) |
| `MCPTool(...)` | Invocaciones de herramientas MCP  |

En las reglas de ruta (`Read`, `Edit`, `Write`, `Grep`), `*` es un comodín de un solo nivel y `**` es recursivo. En las reglas de `Bash`, `*` coincide con cualquier carácter, incluidos los espacios. Un prefijo solo, sin paréntesis, coincide con todas las invocaciones de ese tipo, y `Bash(cmd:*)` equivale a una coincidencia por prefijo con `cmd`. Consulta [22-permissions-and-safety.md](22-permissions-and-safety.md#rule-matching-reference) para ver la semántica de coincidencia completa.

```bash
# Deny shell commands matching "rm*"
crok -p "Clean up this project" --deny "Bash(rm*)"

# Allow npm commands, deny sudo
crok -p "Set up the project" --allow "Bash(npm*)" --deny "Bash(sudo*)"

# Allow all bash commands (auto-approve without prompting)
crok -p "Build the project" --allow "Bash"
```

`--allow` y `--deny` pueden repetirse. Las reglas de denegación tienen prioridad sobre las de permiso.

---

## Formatos de salida

El modo headless admite cuatro formatos de salida, que se seleccionan con `--output-format`.

### plain (por defecto)

Texto legible por personas, adecuado para mostrarlo directamente o canalizarlo:

```
Here's a summary of the codebase...
```

### json

Un único objeto JSON que se emite cuando la respuesta se completa: texto de la respuesta,
motivo de parada, ID de sesión, ID de solicitud (más `thought` cuando hay razonamiento).
Cuando el prompt llegó al modelo, el mismo objeto también lleva los campos de gasto
(`usage`, `num_turns`, `modelUsage`, coste). `stopReason` es el token
ACP/Messages en snake_case (`end_turn`, `max_tokens`, …).

```json
{
  "text": "Here's a summary of the codebase...",
  "stopReason": "end_turn",
  "sessionId": "abc123",
  "requestId": "xyz789",
  "num_turns": 7,
  "usage": {
    "input_tokens": 7210,
    "cache_read_input_tokens": 41000,
    "cache_creation_input_tokens": 0,
    "output_tokens": 1893,
    "reasoning_tokens": 412,
    "total_tokens": 50103
  },
  "modelUsage": {
    "grok-4.6": {
      "inputTokens": 7210,
      "outputTokens": 1893,
      "cacheReadInputTokens": 41000,
      "modelCalls": 7,
      "costUSD": 0.01268905
    }
  },
  "total_cost_usd": 0.01268905,
  "total_cost_usd_ticks": 126890500
}
```

Notas de uso:

- `usage` suma los tokens del prompt, incluidos los subagentes que terminaron
  antes del final del turno (también bajo sus propias claves de `modelUsage`). La compactación y
  otras llamadas a modelos auxiliares se excluyen.
- **Política de campos de tokens (resultado headless / `end` / gasto en errores):**
  - `usage.input_tokens` y `modelUsage.*.inputTokens` son **solo los no cacheados**.
  - `cache_read_input_tokens` / `cacheReadInputTokens` son los aciertos de caché.
  - `total_tokens` es la entrada completa + la salida (incluye ambos grupos de caché):
    `total_tokens = input_tokens + cache_read_input_tokens + cache_creation_input_tokens + output_tokens`.
  - El `_meta.usage.inputTokens` de ACP (PromptUsage) sigue siendo la suma **completa**
    del prompt; solo el proyector headless resta la caché. Prefiere los campos
    de headless para la automatización del gasto.
- `num_turns` cuenta las rondas del modelo del agente principal registradas en el libro mayor del prompt
  (rondas del bucle de herramientas que informaron de uso). Las llamadas del muestreador de subagentes no
  lo aumentan. Los recuentos de llamadas por modelo (incluidos los subagentes) permanecen en
  `modelUsage.*.modelCalls`. Es la misma familia de contadores que `--max-turns`,
  sin garantía de igualdad exacta cuando a las rondas les falta el uso o llegan a las puertas.
- `total_cost_usd` aparece solo cuando el servidor informó de un coste **completo**.
  Su ausencia significa sin informar o incompleto, nunca gratis. Hoy el coste se estampa para
  el tráfico con clave de API; las rutas de pool/OAuth a menudo lo omiten hasta que el servidor
  estampa el coste. Cuando a algunas llamadas les faltó el coste, `cost_is_partial` es true y
  se omiten **todos** los valores flotantes de coste (`total_cost_usd` y cada
  `modelUsage.*.costUSD`) para que los consumidores no puedan sumar las filas de los modelos y obtener una factura
  completa falsa.
- Un proveedor que no informa de coste (cualquiera salvo xAI y OpenRouter, incluidos
  los planes de suscripción) se valora al precio estándar de la API del modelo, y el resultado
  lleva entonces `cost_is_estimated: true` junto a `total_cost_usd`. Una llamada a un
  modelo sin precio de API conocido cuenta como una llamada sin coste.
- `total_cost_usd_ticks` es el mismo valor en ticks enteros exactos
  (1 USD = 10^10 ticks) y aparece en las mismas condiciones. Úsalo para
  la conciliación de facturación: la suma de los ticks por invocación coincide exactamente con la
  exportación de uso del servidor, algo que los dólares en coma flotante no pueden garantizar.
- Cuando no se pudo aplicar el uso de los subagentes, el uso de subagentes anidados estaba incompleto
  o el vaciado de la ruta de éxito agotó el tiempo (hasta 120 s en la tarea del turno),
  `usage_is_incomplete` es true y los valores flotantes de coste se omiten de la misma forma
  (los totales de tokens pueden subestimar los subagentes). La cancelación toma instantáneas sin ese largo
  vaciado y marca como incompleto mientras los subagentes siguen activos. Un resultado incompleto sin
  tokens registrados emite solo `usage_is_incomplete` (sin un objeto `usage` a cero).
- Un prompt que nunca llegó al modelo omite los campos de gasto.

El campo `sessionId` es útil para retomar la conversación más adelante.

En caso de fallo, Crok emite un objeto de error (el proceso termina con un código distinto de cero). Los
fallos a nivel de prompt también pueden incluir campos de gasto congelados cuando se registró uso:

```json
{"type":"error","message":"Couldn't start session: ..."}
```

### streaming-json

JSON delimitado por saltos de línea, un objeto etiquetado con `type` por línea, derivado de las actualizaciones de sesión ACP del agente. Los nombres de campos de las hojas (`toolCallId`, `kind`, `rawInput`, `rawOutput`) siguen a ACP; `toolName` y la línea `usage` son adiciones de xAI. Consúmelo cambiando según `type`.

```json
{"type":"thought","data":"Analyzing the directory structure..."}
{"type":"tool_call","toolCallId":"call_1","title":"Read","kind":"read","status":"in_progress","toolName":"read_file","rawInput":{"path":"src/main.rs"},"content":[],"locations":[]}
{"type":"tool_call_update","toolCallId":"call_1","status":"completed","content":[],"rawOutput":{"lines":42},"locations":[]}
{"type":"text","data":"Here's a summary"}
{"type":"usage","messageId":"resp_1","stopReason":"end_turn","usage":{"input_tokens":812,"output_tokens":45,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"reasoning_tokens":0},"signature":"..."}
{"type":"end","stopReason":"end_turn","sessionId":"abc123","requestId":"xyz789","usage":{...},"num_turns":7,"modelUsage":{...}}
```

Tipos de evento:

| Tipo               | Descripción                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `text`             | Un fragmento del texto de la respuesta del agente                                                          |
| `thought`          | Razonamiento interno (tokens de pensamiento)                                                          |
| `tool_call`        | Una llamada a herramienta que el agente inició (`toolCallId`, `toolName`, `kind`, `status`, `rawInput`, `content`, `locations`) |
| `tool_call_update` | Progreso o resultado de una llamada a herramienta (`status`, `rawOutput`, `content`, `locations`)            |
| `usage`            | Límite por respuesta (`messageId`, `stopReason`, `usage`, `signature`), uno por respuesta del modelo |
| `plan`             | El plan actual del agente (`entries`)                                                          |
| `available_commands` | Listas de herramientas y comandos de barra (`tools`, `commands`)                                          |
| `end`              | Evento final con metadatos y campos de gasto cuando están disponibles                                    |
| `error`            | Ocurrió un error (lleva `message` y los campos de gasto, si los hay)                               |

`end` es siempre el último evento. Los campos de gasto de `end` coinciden con la forma
del objeto json (`input_tokens` no cacheados en snake_case, valores flotantes de coste seguros). `end.stopReason`
es el motivo de parada del turno en snake_case (`end_turn`, `max_tokens`,
`max_turn_requests`, `refusal`, `cancelled`); el motivo literal del proveedor por respuesta
(p. ej. `tool_use`, `pause_turn`) está en el `stopReason` de la línea `usage`.
`message_id`/`stopReason`/`signature` por respuesta se rellenan en el backend de la API
Messages; los demás backends informan de lo que llevan.

Crok también puede emitir eventos `max_turns_reached` y `auto_compact_*`; trata la lista como no exhaustiva y cambia según `type`.

### streaming-messages-json

JSON delimitado por saltos de línea en el formato de red `stream-json` de la API Messages. La superficie que lleva datos coincide exactamente con la forma de Messages. Esto incluye los cuerpos de los mensajes `assistant`/`user`, `usage`, `tool_use`/`tool_result`, la búsqueda web en línea, `stop_reason` y el encuadre de eventos de `--include-partial-messages`. Un consumidor que reconstruye mensajes, lee el gasto o detecta errores funciona sin cambios.

Las líneas `system`/`init` y `result` final llevan metadatos. Crok emite los campos para los que tiene datos reales y omite los campos puramente de relleno que no puede completar, en lugar de rellenarlos con ceros. Como resultado, esas dos líneas pueden no pasar la validación estricta del esquema `init`/`result`. Los campos individuales se enumeran más abajo. Lee las notas de fidelidad antes de tratar cualquier campo como autoritativo. Para un flujo nativo de xAI limpio, sin formas de relleno, usa `streaming-json`.

El flujo se abre con una línea `system`/`init`, luego mensajes `assistant` cuyo `message.content[]` contiene bloques `text`, `thinking` y `tool_use`, mensajes `user` que llevan bloques `tool_result` y un `result` final:

```json
{"type":"system","subtype":"init","session_id":"abc123","apiKeySource":"user","model":"grok-4.6","cwd":"/repo","permissionMode":"default","tools":["read_file","bash"],"slash_commands":["review"],"mcp_servers":[{"name":"linear","status":"connected"}],"skills":[],"uuid":"..."}
{"type":"assistant","message":{"id":"msg_0","type":"message","role":"assistant","model":"grok-4.6","content":[{"type":"text","text":"Let me read the file."},{"type":"tool_use","id":"call_1","name":"read_file","input":{"path":"src/main.rs"}}],"stop_reason":"tool_use","stop_sequence":null,"usage":{...}},"parent_tool_use_id":null,"session_id":"abc123","uuid":"..."}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_1","content":"fn main() {}","is_error":false}]},"parent_tool_use_id":null,"session_id":"abc123","uuid":"..."}
{"type":"result","subtype":"success","is_error":false,"duration_ms":0,"duration_api_ms":0,"num_turns":7,"result":"Here's a summary...","stop_reason":"end_turn","total_cost_usd":0.0127,"usage":{"input_tokens":812,"output_tokens":210,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"server_tool_use":{"web_search_requests":0}},"modelUsage":{},"session_id":"abc123","uuid":"..."}
```

Tipos de mensaje:

| Tipo        | Descripción                                                              |
| ----------- | ---------------------------------------------------------------------- |
| `system`    | Preámbulo de la sesión (`subtype: "init"`) con modelo, cwd, modo de permisos, herramientas, comandos de barra y servidores MCP. `subtype: "compact_boundary"` marca una compactación automática |
| `assistant` | Un mensaje del modelo; `message.content[]` contiene `text`/`thinking`/`tool_use`, además de `server_tool_use`/`web_search_tool_result` para la búsqueda web backend en línea |
| `user`      | Resultados de herramientas, como bloques `tool_result` dentro de `message.content[]`         |
| `result`    | Mensaje final con el texto final, el motivo de parada y los campos de gasto         |

Los mensajes `assistant` y `user` llevan `session_id`, `uuid` y `parent_tool_use_id` (`null` para la conversación principal). Las líneas `system`/`init` y `result` final llevan `session_id` y `uuid`, pero no `parent_tool_use_id`.

El `uuid` de cada línea se genera de nuevo por cada línea emitida. No es un id de proveedor, de mensaje ni de evento, y no es una clave de correlación. No coincide con el `message.id` del proveedor (ese valor viaja en `assistant.message.id`). Es único por línea, incluso para líneas que describen el mismo mensaje, y no lleva ninguna identidad entre líneas ni entre ejecuciones. No lo uses para correlacionar ni deduplicar.

Los fragmentos de texto y de razonamiento se agrupan en un mensaje `assistant` por respuesta del modelo. Los bloques `tool_result` paralelos de una respuesta se agrupan en un único mensaje `user`. `result.result` es el texto del mensaje final del asistente. Una respuesta del modelo que no produce bloques de contenido no emite ninguna línea `assistant` en el modo por defecto. Solo `--include-partial-messages` muestra esa respuesta, como su envoltorio vacío `message_start` … `message_stop`.

En `init`, `skills` está en vivo. Enumera los nombres de skills invocables por el usuario de la sesión, un subconjunto de `slash_commands` tomado de los comandos anunciados por la sesión, o `[]` cuando la sesión no muestra ninguna skill. La línea `init` se emite una vez, diferida a la primera línea de salida para que capture los `tools`, `slash_commands` y `skills` anunciados por la sesión. El esquema de Messages no define un segundo `init`, así que una lista de comandos que cambie después de que empiece el streaming no se vuelve a anunciar.

Los demás campos de `init` llevan datos reales:

- `apiKeySource` es `user` para la autenticación con clave de API y `oauth` en los demás casos. Crok no distingue las fuentes `project`, `org` y `temporary` del esquema.
- `permissionMode` es el modo headless efectivo asignado a la enumeración de Messages: el valor de `--permission-mode`, o `bypassPermissions` con `--yolo`, y `default` en los demás casos. Los modos exclusivos de Crok, como `auto`, se reducen a `default`.
- `mcp_servers[].status` es una instantánea de `x.ai/mcp/list`, emitida solo para `streaming-messages-json`: `connected`, `failed`, `needs-auth`, `pending` o `disabled`. Los servidores que aún están en el handshake son `pending`. `disabled` solo se estampa después de que la sesión informe `sessionMcpResolved`; una fila de lista sin resolver es `pending` aunque `enabled` siga en false. La instantánea no espera al margen de gracia de arranque Blocking; ese margen sigue aplicándose al conjunto de herramientas del prompt. Los demás formatos de salida omiten el array y no llaman a `x.ai/mcp/list`.

Crok omite los campos de `init` puramente de relleno del esquema para los que no tiene datos, en lugar de emitir valores ficticios: `claude_code_version`, `output_style` y `plugins`.

`result` incluye `duration_ms`, `duration_api_ms`, `num_turns`, `stop_reason`, `total_cost_usd`, `usage` (forma `message.usage` de la API Messages) y `modelUsage`. También incluye `errors[]` en los subtipos de error. Crok omite el `permission_denials` siempre vacío del esquema, porque no recopila las denegaciones de permisos. `structured_output` (con `--json-schema`) está en snake_case, igual que el esquema.

`model` aparece en `init` y en cada fotograma `assistant`. Es el id real del modelo cuando se conoce, y el literal `"unknown"` solo cuando no se conoce ningún modelo en el momento de emitir.

El `stop_sequence` del fotograma assistant está conectado de extremo a extremo. Lleva la secuencia de parada coincidente del proveedor cuando el modelo se detuvo en una configurada (`stop_reason: "stop_sequence"`), y es `null` en cualquier otro motivo de parada y backend. En el encuadre `--include-partial-messages`, la secuencia coincidente viaja tanto en el fotograma `assistant` vaciado como en el `message_delta.stop_sequence` parcial, de modo que una reconstrucción parcial coincide con el fotograma. Solo el `message_start.stop_sequence` parcial sigue siendo `null`, porque la secuencia coincidente no se conoce en la apertura del mensaje.

Los subtipos de error emitidos son `error_max_turns`, `error_during_execution` y `error_max_structured_output_retries`. El subtipo `error_max_budget_usd` del esquema nunca se emite, porque crok no tiene una función de presupuesto.

`result.usage` informa de la forma `message.usage` de Messages con los tres grupos de tokens disjuntos: `input_tokens` (no cacheados), `cache_read_input_tokens` y `cache_creation_input_tokens`. Crok los deriva del libro mayor agregado del turno, remodelado en esos grupos. La creación de caché de los subagentes se incluye en `cache_creation_input_tokens`. El libro mayor agregado la registra como su propio grupo, así que ya no se suma a `input_tokens`.

`result.usage` siempre emite grupos numéricos, incluso cuando faltan datos. Esto ocurre cuando el libro mayor de uso del turno está incompleto (la misma condición que hace aparecer `usage_is_incomplete` en el formato `json`), o cuando ningún libro mayor agregado llegó al reductor. Cualquier grupo que crok no pueda contabilizar recurre a `0`, porque el esquema de la API Messages no tiene ningún marcador para uso incompleto o ausente. El reductor registra una advertencia en stderr en ambos casos. Lee un `usage` todo a cero aquí como «desconocido», no como «gratis».

El contador anidado `server_tool_use` está rellenado. `web_search_requests` es el número de búsquedas web backend *correctas* emitidas en esta ejecución. Las búsquedas fallidas y las acciones `WebSearch` que no son búsquedas, como open_page, se excluyen, igual que en la API Messages, que no factura las búsquedas con error. Una búsqueda backend fallida sigue emitiendo un `web_search_tool_result` con la forma de error (`content.type: "web_search_tool_result_error"`), pero no se cuenta. Su `error_code` es un marcador fijo `"unavailable"`, no un código reenviado desde el backend. No hay una clave `web_fetch_requests`, porque crok no tiene un `web_fetch` del lado del servidor, así que se omite el marcador.

La búsqueda web backend es en línea. Se pliega en el mismo fotograma `assistant` que el texto circundante. El fotograma lleva un bloque `server_tool_use` (`name: "web_search"`, `input.query`) seguido inmediatamente de un bloque `web_search_tool_result`. El `tool_use_id` de ese bloque de resultado coincide con el `server_tool_use.id`, y su `content` es un array de aciertos `web_search_result` de `{type, url, title}`. Esto coincide con la forma de herramienta de servidor en línea de la API Messages, en lugar de repartir la respuesta entre varios fotogramas.

La búsqueda en X y el intérprete de código son una divergencia documentada. Se mantienen genéricos, expuestos como un bloque `tool_use` de cliente más un `tool_result` de `user`, porque la API Messages no define ningún tipo de bloque en línea para ellos. Del mismo modo, todas las demás herramientas de cliente mantienen la división `tool_use`/`tool_result`.

`--include-partial-messages` emite el encuadre de eventos en bruto para que un consumidor pueda reconstruir cada mensaje con el acumulador de streaming de Messages. El encuadre es `message_start`, `content_block_start`/`content_block_delta`/`content_block_stop`, `message_delta` y `message_stop`. Lleva los eventos estructurales que necesita un acumulador. Los deltas son más gruesos que el streaming a nivel de token de la API Messages: la entrada de la herramienta llega como un único `input_json_delta`, y `citations_delta` nunca se produce (consulta más abajo). El resultado es una reconstrucción fiel de cada mensaje y no una reproducción token a token.

En el backend de la API Messages, el encuadre es fiel. `message_start` lleva el `message.id` real del proveedor y el `usage` del lado de entrada. Un bloque de pensamiento emite su `signature_delta` en orden, antes del `content_block_stop` del bloque. El lado de entrada de `message_start.usage` informa de los tres grupos del lado del prompt conocidos en la apertura del mensaje: `input_tokens` (la parte no cacheada), `cache_read_input_tokens` y `cache_creation_input_tokens`. Un acierto de caché es, por tanto, visible en `message_start`, en lugar de aparecer solo más tarde en `message_delta`/`result`. `output_tokens` se inicializa a `0` ahí y se finaliza en `message_delta`. Una respuesta que empieza pero no produce contenido sigue emitiendo el envoltorio `message_start` … `message_stop` sin bloques de contenido.

Algunos backends exponen los metadatos por respuesta solo al final del turno. Esos backends recurren a un `message_start.id` sintetizado y a un `usage` de entrada inicializado a cero. Aplazan la `signature` del razonamiento a la línea `assistant` final, que en ese caso es la autoritativa.

La entrada de una llamada a herramienta se emite como un único `input_json_delta` que lleva el JSON de argumentos completo, seguido de `content_block_stop`. No es una secuencia de fragmentos a nivel de token. Es una divergencia deliberada respecto al streaming incremental `partial_json` de la API Messages. La ruta de llamadas a herramientas ACP de Crok entrega cada llamada a herramienta como un único objeto JSON validado una vez que los argumentos están totalmente analizados, así que un único delta es la representación exacta. Un consumidor que concatene `partial_json` reensambla el mismo objeto en ambos casos. El `input.query` del bloque `server_tool_use` de búsqueda web backend se emite del mismo modo, como un único `input_json_delta`.

El `citations_delta` de la API Messages lleva citas en línea para tramos de texto citados, como los de la búsqueda web. Este flujo no lo produce. Los deltas de contenido de Messages de Crok se limitan a texto, pensamiento, firma y JSON de entrada de herramientas, así que no hay datos de citas que mostrar como `citations_delta`. Las URL de origen de la búsqueda web backend se informan en su lugar en línea en el bloque `web_search_tool_result` completado (consulta más arriba), no como citas de texto por tramo.

Se aplican salvedades de fidelidad a unos pocos campos.

`duration_ms` es el tiempo de reloj de la ejecución del prompt. `duration_api_ms` es la suma del tiempo *informado* del modelo por llamada. Una llamada al modelo que no informa de su propia duración aporta `0`, así que `duration_api_ms` puede subestimar el tiempo real de la API.

`num_turns` y `total_cost_usd` son autoritativos cuando se conocen. Cuando no, `num_turns` recurre al recuento de respuestas del modelo completadas en este turno, y `total_cost_usd` recurre a `0`. Una respuesta completada pero sin contenido no emite ninguna línea `assistant`, aunque sigue contando como un turno. El gasto nunca se sobreestima.

`modelUsage` lleva los campos de tokens y coste por modelo que crok registra, más `webSearchRequests` atribuido al modelo activo. El reductor registra un único recuento global de búsquedas web en lugar de uno por modelo, así que todo el recuento cae en el modelo actual o último y las demás filas quedan en `0`. Un `modelUsage.*.costUSD` por modelo es `0` cuando el coste de ese modelo es desconocido o está retenido. Es el mismo comportamiento de fallo en cerrado a cero que el `total_cost_usd` de nivel superior. El formato `json` omite por completo los valores flotantes de coste cuando es parcial, pero este flujo mantiene el campo presente y a `0`. `contextWindow` es la ventana de contexto total real del modelo actual (el mismo valor que crok usa para la autocompactación), y aparece solo en la fila del modelo actual. Las demás filas lo omiten, y también la fila actual cuando se desconoce la ventana. `maxOutputTokens` no tiene catálogo en crok, así que esa clave se omite por completo. `modelUsage` es `{}` cuando no hay un desglose por modelo disponible.

Igual que `streaming-json`, este flujo es de solo lectura. Las aprobaciones de herramientas y otros flujos bidireccionales usan la interfaz ACP (`crok agent`).

---

## Gestión de sesiones en modo headless

Por defecto, cada invocación de `crok -p` crea una sesión nueva. Para mantener el contexto entre llamadas, usa los flags de sesión.

### Sesiones con nombre (`-s`)

Para llevar el contexto entre llamadas headless, usa `-r/--resume` o `-c/--continue`. Usa `-s/--session-id` solo para una sesión **nueva** con un **UUID** (da error si no es un UUID o ya está en uso en el directorio de destino). El antiguo comportamiento oculto de `-s` de insertar/retomar ya no existe. Usa `-r`/`-c` para continuar. Con `-r`/`-c`, `-s` requiere `--fork-session`:

```bash
# Start a headless session and capture its ID
crok -p "Review the changes in this PR" --output-format json | jq -r '.sessionId'

# Continue in the same session
crok -p "Now check for security issues" --resume "<id>"

# Optional: create with a client-chosen UUID (must not already exist)
crok -p "hello" --session-id "$(uuidgen | tr '[:upper:]' '[:lower:]')" --output-format json
```

> **Nota:** `-s/--session-id` solo crea una sesión nueva (UUID válido; da error si ya está en uso). Usa `-r` para retomar.

### Retomar (`-r`)

El flag `-r/--resume` retoma una sesión concreta por ID, o por título para el directorio actual cuando el valor no es un ID, sin distinguir mayúsculas (una única coincidencia renombrada manualmente gana entre duplicados; los duplicados restantes dan error con sus ID; los valores con forma de UUID siempre toman la vía del ID, así que los scripts deberían preferir los ID). Da error si la sesión no existe:

```bash
# Get the session ID from a previous JSON response
crok -p "Remember: the secret number is 42" --output-format json
# Output includes "sessionId": "abc123"

# Resume that exact session
crok -p "What's the secret number?" --resume abc123
```

### Continuar (`-c`)

El flag `-c/--continue` continúa la sesión más reciente del directorio de trabajo actual:

```bash
crok -p "Continue where we left off" -c
```

### Extraer los ID de sesión

Usa `--output-format json` y analiza el campo `sessionId`:

```bash
crok -p "Hello" --output-format json | jq -r '.sessionId'
```

---

## Canalizar la entrada y la salida

El modo headless funciona con naturalidad con las tuberías y redirecciones de Unix.

### Salida estándar

```bash
# Pipe output to a file
crok -p "Generate a README" > README.md

# Parse JSON output with jq
crok -p "List files" --output-format json | jq -r '.text'
```

### Entrada estándar

El modo headless no lee en el prompt la entrada estándar canalizada. Pasa el contenido externo mediante sustitución de comandos o `--prompt-file`:

```bash
# Include git diff as context via command substitution
crok -p "Write a concise commit message for these changes:

$(git diff --staged)"

# Or read the prompt from a file
crok --prompt-file ./prompt.txt
```

---

## Ejemplos de integración con CI/CD

### Revisión de código automatizada

```bash
crok -p "Review changes for bugs and security issues." \
  --output-format json --yolo | jq -r '.text' > review.md
```

### Hook de pre-commit

```bash
crok -p "Review staged changes for obvious bugs. Reply OK if fine, or list issues." \
  --yolo --output-format json | jq -r '.text' | grep -q "^OK" || exit 1
```

### Procesamiento por lotes

```bash
for file in src/*.js; do
  crok -p "Migrate $file from CommonJS to ES modules." --yolo
done
```

---

## Patrones de scripting

### Envoltorio en Python

El modo headless de Crok puede envolverse como una API de chat completions compatible con OpenAI:

```python
import asyncio
import json
import os

class CrokChat:
    """Simple OpenAI-compatible wrapper using headless mode."""

    def __init__(self, cwd="."):
        self.cwd = cwd
        self.env = {**os.environ}

    def _build_cmd(self, prompt, model, stream):
        return ["crok", "-p", prompt, "-m", model, "--cwd", self.cwd,
                "--output-format", "streaming-json" if stream else "json",
                "--yolo"]

    async def create(self, messages, model="grok-4.6", stream=False):
        prompt = messages[-1]["content"] if len(messages) == 1 else "\n".join(
            f"{m['role']}: {m['content']}" for m in messages
        )
        cmd = self._build_cmd(prompt, model, stream)

        if stream:
            return self._stream(cmd)

        proc = await asyncio.create_subprocess_exec(
            *cmd, env=self.env, stdout=asyncio.subprocess.PIPE
        )
        stdout, _ = await proc.communicate()
        data = json.loads(stdout.decode()) if stdout else {"text": ""}
        return {
            "choices": [{
                "message": {"role": "assistant", "content": data.get("text", "")},
                "finish_reason": "stop"
            }]
        }

    async def _stream(self, cmd):
        proc = await asyncio.create_subprocess_exec(
            *cmd, env=self.env, stdout=asyncio.subprocess.PIPE
        )
        async for line in proc.stdout:
            if not line.strip():
                continue
            event = json.loads(line)
            if event.get("type") == "text":
                yield {"choices": [{"delta": {"content": event["data"]}}]}
            elif event.get("type") == "end":
                yield {"choices": [{"delta": {}, "finish_reason": "stop"}]}


async def main():
    client = CrokChat(cwd=".")
    response = await client.create(
        [{"role": "user", "content": "What files are here?"}]
    )
    print(response["choices"][0]["message"]["content"])

asyncio.run(main())
```

### Script de shell

```bash
#!/bin/bash
# Run a code review and exit with failure if issues are found

RESULT=$(crok -p "Review this PR for bugs. Output JSON with 'issues' array." \
  --output-format json --yolo | jq -r '.text')

ISSUE_COUNT=$(echo "$RESULT" | jq '.issues | length' 2>/dev/null || echo "0")

if [ "$ISSUE_COUNT" -gt 0 ]; then
  echo "Found $ISSUE_COUNT issues"
  echo "$RESULT" | jq '.issues[]'
  exit 1
fi

echo "No issues found"
```

---

## Aprobar siempre para la automatización

`--always-approve` (alias `--yolo`, igual que `--permission-mode bypassPermissions`) ejecuta las llamadas a herramientas sin solicitudes de permiso interactivas. Las reglas de denegación, los hooks y los bloqueos de administrador siguen aplicándose (consulta [Permisos y seguridad](22-permissions-and-safety.md#permission-modes)).

```bash
crok -p "Format all files" --always-approve
crok -p "Run the tests and fix any failures" --cwd ~/projects/my-app --always-approve
```

Para servidores de agentes y SDKs, consulta el [modo agente](15-agent-mode.md#automation-and-sdks).

---

## Variables de entorno para headless

Variables de entorno clave que afectan al modo headless:

| Variable                        | Descripción                                                   |
| ------------------------------- | ------------------------------------------------------------- |
| `OPENROUTER_API_KEY`            | Clave de API de OpenRouter (la credencial más sencilla para CI)           |
| `ANTHROPIC_API_KEY`             | Clave de la API de Claude (modelos `anthropic/...`)                       |
| `CROK_ANTHROPIC_CACHE_TTL`      | `5m` o `1h` (por defecto): cuánto tiempo mantiene Anthropic la caché de prompts entre solicitudes. `5m` es más barato cuando las solicitudes se suceden sin pausa |
| `CROK_ANTHROPIC_CACHE_DIAGNOSTICS` | `off` hace que las solicitudes dejen de preguntar a Anthropic en qué se diferencian de la anterior (consulta [Diagnósticos de caché](02-authentication.md#cache-diagnostics)) |
| `DEEPSEEK_API_KEY`              | Clave de API de DeepSeek                                              |
| `META_API_KEY`                  | Clave de la Meta Model API (modelos `meta/...`); `MODEL_API_KEY` también sirve |
| `ZAI_API_KEY`                   | Clave del GLM Coding Plan de z.ai (modelos `glm/...`)              |
| `ZHIPU_API_KEY`                 | Clave del GLM Coding Plan de bigmodel.cn (modelos `glm-cn/...`)    |
| `XAI_API_KEY`                   | Clave de API simple de xAI para los modelos que sirve la propia API de xAI (opcional) |
| `CROK_HOME`                    | Sobrescribe el directorio de configuración (por defecto: `~/.crok`)                |
| `CROK_LOG_FILE`                | Ruta de un archivo de log (se usa literalmente como la ruta; funciona en headless y en la TUI, respeta `RUST_LOG`) |
| `RUST_LOG`                     | Filtro de nivel de log (p. ej. `debug`). Headless escribe el log en stderr.     |

Para entornos de CI sin acceso a un navegador, define `OPENROUTER_API_KEY`:

```bash
export OPENROUTER_API_KEY="sk-or-..."
crok -p "Run the test suite" --yolo -m openrouter/x-ai/grok-4
```

---

## Códigos de salida

| Código | Significado                          |
| ---- | ------------------------------------ |
| `0`  | Éxito. El prompt se completó con normalidad |
| `1`  | Error. Fallo de autenticación, error de red o error en tiempo de ejecución |
| `130` | Interrumpido por SIGINT (Ctrl+C)                                   |
| `143` | Terminado por SIGTERM                                            |

---

## Autenticación en entornos headless

Para el uso headless, autentícate con una de estas opciones:

- **`OPENROUTER_API_KEY`**: la más sencilla para CI. Consulta [Variables de entorno](#environment-variables-for-headless) más arriba.
- **`crok login openrouter --with-api-key`**: guarda una clave leída de stdin, sin navegador.
- **`crok login openai-codex`**: inicio de sesión en el navegador para una suscripción de ChatGPT. Ejecútalo en una máquina con navegador y copia `~/.crok/provider-auth/` al destino si hace falta.

Las credenciales de proveedor guardadas se usan automáticamente. Consulta [Autenticación](02-authentication.md#headless-and-ci).

---

## Consejos

- El modo headless inicia una **sesión nueva por defecto**. Usa `-r/--resume` o `-c/--continue` para mantener el contexto entre llamadas.
- La respuesta de `--output-format json` siempre incluye un `sessionId` que puedes usar con `--resume` en llamadas posteriores.
- Combina `--yolo` con `--rules` para establecer barreras de protección: `crok -p "..." --yolo --rules "Never delete files"`.
- Para depurar, sube el nivel de log y captura stderr: `RUST_LOG=debug crok -p "..." 2> debug.log`.

---

## Descubrimiento de la raíz del proyecto

Cuando Crok arranca, descubre la raíz del proyecto subiendo desde `--cwd`
(o el directorio actual) hasta encontrar un directorio `.git`.

Nota: si `--cwd` está anidado dentro de un repositorio grande (como un monorepo),
Crok descubre ese repositorio como la raíz del proyecto y acota a él su descubrimiento (AGENTS.md, skills, historial de git), lo que puede hacer que el
arranque sea lento. Apunta `--cwd` al subproyecto concreto en el que quieras trabajar para mantener
el alcance pequeño.

---

## Ubicaciones de archivos

Crok guarda los datos en `~/.crok` (se cambia con `CROK_HOME`; consulta [Variables de entorno para headless](#environment-variables-for-headless)):

| Ruta                     | Contenido                              |
| ------------------------ | ------------------------------------- |
| `config.toml`            | Configuración del usuario                    |
| `provider-auth/`         | Credenciales de proveedor guardadas (OpenRouter, Codex, Anthropic, DeepSeek, GLM) |
| `sessions/`              | Transcripciones de sesiones (SQLite)          |
| `memory/`                | Almacén de memoria entre sesiones            |
| `logs/`                  | Archivos de log internos (por ejemplo `unified.jsonl`) |
| `logs/mcp/`              | Logs de los servidores MCP                       |
| `skills/`                | Definiciones de skills del usuario                |
| `personas/`              | Personas de agente de ámbito de usuario            |
| `crash/`                 | Informes de fallos                         |
| `trace-exports/`         | Exportaciones de trazas de sesión                 |
| `worktrees/`             | Metadatos de worktrees de Git                 |

### `~/.crok` de solo lectura

Para contenedores o CI, monta `~/.crok` en solo lectura:

- Rellena de antemano `provider-auth/` o usa `OPENROUTER_API_KEY`
- La persistencia de sesiones falla en silencio (efímera)

```bash
export OPENROUTER_API_KEY="sk-or-..."
export CROK_DISABLE_AUTOUPDATER=1
crok -p "..." --no-auto-update
```

---

## Supresión de la comprobación de actualizaciones

El Crok compilado a partir de este fork nunca comprueba si hay actualizaciones ni se actualiza solo, así que los ajustes siguientes no cambian nada en él. Se conservan por compatibilidad con los scripts escritos para grok.

| Método                          | Ámbito     |
| ------------------------------- | --------- |
| `--no-auto-update`              | Sesión   |
| `CROK_DISABLE_AUTOUPDATER=1`    | Proceso   |
| stderr sin TTY (autodetectado)  | Automático |
| `[cli] auto_update = false`     | Persistente|

`CROK_DISABLE_AUTOUPDATER` definida con un valor falso (`0`, `false`, `off`, `no` o vacío, sin
distinguir mayúsculas) cuenta como no definida. Los SDKs de agentes
inyectan `CROK_DISABLE_AUTOUPDATER=1` en los agentes sin líder que lanzan (un valor falso en
el entorno de aislamiento del SDK mantiene las actualizaciones activadas), y el agente stdio omite su actualización
en segundo plano a menos que se ejecute desde la instalación gestionada (`$CROK_HOME/bin/grok`).

Los mensajes de actualización van a **stderr**. Stdout se mantiene limpio para `--output-format json`. Consulta también [Variables de entorno para headless](#environment-variables-for-headless).

---

## Flags adicionales de headless

Estos flags complementan la tabla de [Opciones de la línea de comandos](#command-line-options) de más arriba. Los flags que ya figuran allí (`--prompt-json`, `--prompt-file`, `--verbatim`, `--sandbox`, `--no-auto-update`) no se repiten aquí.

| Flag                          | Descripción                                       |
| ----------------------------- | ------------------------------------------------- |
| `--agent <NAME>`              | Nombre del agente o ruta del archivo de definición                |
| `--agents <JSON>`             | Definiciones de subagentes en línea como JSON               |
| `--system-prompt-override`    | Sobrescribe el prompt del sistema del agente                |
| `--no-plan`                   | Desactiva el modo de planificación                                 |
| `--no-subagents`              | Desactiva la creación de subagentes                         |
| `CROK_MEMORY=0`                | Desactiva la memoria entre sesiones para el proceso      |
| `--disable-web-search`        | Desactiva las herramientas de búsqueda y descarga web                |
| `--no-alt-screen`             | Se ejecuta en línea (sin pantalla alternativa)                  |
| `--worktree [NAME]`           | Crea un worktree de git a partir de la copia de trabajo actual (con los cambios sin confirmar incluidos) y ejecuta la sesión allí. Si se lanza desde un subdirectorio, se aterriza en el mismo subdirectorio del worktree. Con `-r`, la sesión se retoma en el nuevo worktree. No se puede combinar con `--fork-session`. |
| `--ref <REF>` / `--worktree-ref <REF>` | Rama/etiqueta/commit en el que basar el worktree (con `--worktree`); una copia de trabajo limpia, sin capa de cambios sin confirmar |

---

## Ejecuciones headless interrumpidas

Con SIGINT/SIGTERM:

- El estado de la sesión se guarda hasta la última llamada a herramienta completada
- Las modificaciones de archivos hechas por las herramientas **no se revierten**
- El código de salida es **130** para SIGINT (`128 + 2`) y **143** para SIGTERM (`128 + 15`); los pipelines de CI pueden distinguirlos de un error normal (código de salida `1`)
- Para retomar: `crok -p "continue" --resume "<id>"` o `crok -p "continue" --continue`

Consulta [Gestión de sesiones en modo headless](#session-management-in-headless-mode) para ver detalles sobre las sesiones con nombre y los flags `-s`/`-r`/`-c`.
