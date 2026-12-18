# Subagentes y personas

Los subagentes son sesiones hijas independientes que gestionan tareas en paralelo. Cada subagente tiene su propia ventana de contexto, así que el agente principal puede delegar trabajo (investigación, implementación, pruebas y revisión de código) sin consumir su propio contexto. Un subagente devuelve un resumen al padre cuando termina.

Los subagentes están activados por defecto.

---

## Agentes frente a personas

Los agentes y las personas personalizan el comportamiento, pero operan a niveles distintos:

| | **Agentes** | **Personas** |
|---|---|---|
| **Qué configuran** | La sesión completa: modelo, herramientas, modo de prompt, prompt del sistema | Una capa de comportamiento que se añade al prompt de un subagente |
| **Ámbito** | Sesión principal o subagente | Solo subagentes |
| **Cómo los defines** | Al iniciar, o con definiciones de agentes (archivos `.md` en `.grok/agents/` o `~/.crok/agents/`) | En `config.toml` (`[subagents.personas]`) o en archivos `.toml` bajo `.grok/personas/`; se aplican durante la resolución del subagente |
| **Qué controlan** | Modelo, disponibilidad de herramientas, cuerpo del prompt, skills | Tono, formato de salida, enfoque de la tarea y contratos de entrada/salida |
| **Quién los edita** | Tú: créalos, elimínalos o actívalos en el modal de agentes o editando archivos | Tú: define personas personalizadas en la configuración o en archivos; las personas incluidas son de solo lectura |
| **Ejemplos** | `crok-build`, `explore`, `plan` | `researcher`, `concise` |

Un agente define la propia sesión. Una persona da forma a cómo se comporta un subagente dentro de una sesión. Un subagente siempre se ejecuta como un tipo de agente (por ejemplo, `general-purpose`), y la resolución puede añadir una persona por encima.

Gestiona ambos en el modal de agentes. Ábrelo con `/config-agents` (alias `/agents`), o abre directamente la pestaña Personas con `/personas`. El modal tiene dos pestañas: **Agentes** y **Personas**.

---

## Desactivar los subagentes

Desactiva los subagentes con una opción de la CLI, una variable de entorno o el archivo de configuración (de mayor a menor prioridad). Las mismas reglas se aplican a la TUI interactiva `crok`, a `crok agent stdio` y a las ejecuciones sin interfaz.

```bash
crok --no-subagents                  # This session only
export CROK_SUBAGENTS=0              # Environment variable
```

```toml
# ~/.crok/config.toml
[subagents]
enabled = false
```

Solo un `enabled = false` explícito desactiva los subagentes. Una tabla `[subagents]` que defina `max_depth`, `[subagents.models]` o `[subagents.toggle]` sin una clave `enabled` los mantiene activados.

---

## Cómo funcionan los subagentes

Cuando el agente principal identifica trabajo que delegar, llama a la herramienta `spawn_subagent` para iniciar una sesión hija. La hija se ejecuta con:

- Su propia ventana de contexto, independiente de la del padre
- Un conjunto de herramientas determinado por su tipo de agente y un modo de capacidad opcional
- Instrucciones de persona opcionales aplicadas durante la resolución

El padre recibe la salida de la hija (normalmente un resumen) cuando esta termina.

---

## Tipos de agente integrados

Los tipos integrados siguen existiendo como tipos del host. El modelo no puede elegirlos por nombre. Un `subagent_type` omitido es `general-purpose`.

| Tipo              | Descripción                                          |
| ----------------- | ---------------------------------------------------- |
| `general-purpose` | Tipo por defecto. Agente con todas las capacidades para cualquier tarea.    |
| `explore`         | Agente de investigación. Busca, lee, hace grep y ejecuta comandos de shell, pero no edita archivos. Úsalo para investigar el código. |
| `plan`            | Agente de planificación. Explora el código y produce un plan de implementación estructurado; no edita archivos. |

Los agentes definidos por el proyecto o por el usuario pueden añadir tipos nuevos o ensombrecer estos integrados por nombre.

`spawn_subagent` tiene un enum opcional `subagent_type` cuando existen agentes de plugins, de proyecto o de usuario. Sus valores son esos agentes, por ejemplo `my-plugin:reviewer`. Los nombres integrados y los agentes incluidos de xAI no se listan. Si la lista `tools` de un padre restringe la creación con `Agent(...)`, el enum muestra solo los tipos permitidos. Un tipo desconocido hace fallar la llamada con la lista de tipos válidos.

---

## Personas

Una persona es una capa de comportamiento con nombre. Sus instrucciones se inyectan en la conversación del subagente como un `<system-reminder>`, que da forma al tono, al formato de salida y al enfoque de la tarea sin cambiar el tipo de agente, el modelo ni las herramientas del subagente.

Define las personas en `config.toml` o en archivos `.toml`:

```toml
[subagents.personas.researcher]
instructions = "You are a thorough researcher. Always cite specific file paths."
description = "Deep investigator."
```

Crok Build descubre las personas basadas en archivos en estas ubicaciones, por orden de prioridad:

- `.grok/personas/*.toml` (proyecto)
- `~/.crok/personas/*.toml` (usuario)
- El directorio de personas incluidas (la prioridad más baja)

Cada archivo define una persona, y el nombre del archivo (sin la extensión) se convierte en el nombre de la persona. Las personas en línea de `config.toml` tienen prioridad sobre los archivos. Solo se descubren archivos `.toml`.

Gestiona las personas en la pestaña Personas del modal de agentes (`/personas`). Las personas incluidas son de solo lectura; las que defines tú son editables.

> **Nota:** Crok Build aplica las personas mediante la resolución de subagentes y los roles, no mediante un parámetro de `spawn_subagent`. El agente principal no pasa un nombre de persona cuando crea una hija.

### Campos de una persona

| Campo               | Descripción                                                          |
| ------------------- | ------------------------------------------------------------------- |
| `instructions`      | Texto de instrucciones en línea aplicado como capa de persona.               |
| `instructions_file` | Ruta a un archivo de instrucciones, cargado al crear el subagente y combinado después de `instructions`. |
| `description`       | Resumen corto que se muestra en el catálogo de personas. Si falta, usa el primer párrafo de `instructions`. |
| `inputs` / `outputs`| Contrato de entrada y salida declarado (ver abajo).                     |
| `model`             | Modelo alternativo aplicado cuando se usa la persona.                    |
| `reasoning_effort`  | Esfuerzo de razonamiento aplicado cuando se usa la persona.                  |
| `default_isolation` | Modo de aislamiento por defecto (`none` o `worktree`).                      |

### Contratos de entrada/salida

Una persona puede declarar las entradas que espera y las salidas que produce. El agente padre las lee para saber qué contexto aportar y qué artefactos esperar. Esto te permite encadenar personas, de modo que el archivo de salida de una persona se convierta en la entrada de la siguiente:

```toml
[[subagents.personas.reviewer.inputs]]
name = "review_file"
io_type = "file"
required = true
description = "Path to the code under review"

[[subagents.personas.reviewer.outputs]]
name = "summary_file"
io_type = "file"
required = false
description = "Path to write review notes"
```

Cada campo tiene un `name`, un `io_type` (por defecto `file`), un indicador `required` y una `description`.

### Resolución de personas

Cuando se aplica una persona, Crok Build resuelve el modelo y el esfuerzo de razonamiento efectivos en este orden, de mayor a menor prioridad:

1. Anulación explícita al crear el subagente
2. Valor por defecto del rol
3. Valor por defecto de la persona
4. Sesión padre

El aislamiento sigue el mismo orden en los tres primeros pasos, pero por defecto es `none` (sin worktree) en lugar de heredarlo de la sesión padre.

Si se solicita una persona pero no se puede resolver (no se encuentra, no tiene instrucciones o su `instructions_file` es ilegible), la creación falla.

---

## Crear subagentes

El agente principal llama a la herramienta `spawn_subagent`. Sus parámetros:

| Parámetro           | Descripción                                                       |
| ------------------- | ---------------------------------------------------------------- |
| `prompt`            | El prompt completo de la tarea para el subagente.                           |
| `description`       | Una etiqueta corta para la tarea (3-5 palabras).                          |
| `run_in_background` | Ejecutar en segundo plano y devolver un ID de subagente. Por defecto es `true`. |
| `isolation`         | `none` (espacio de trabajo compartido, el valor por defecto) o `worktree` (git worktree aislado). |
| `resume_from`       | Continuar la conversación de un subagente completado. Pasa su ID de subagente. |
| `cwd`               | Directorio de trabajo del subagente. Mutuamente excluyente con `isolation: worktree`; se ignora cuando se define `resume_from` (el hijo reanudado hereda el directorio de su origen). |

Cuando ejecutas un subagente en segundo plano, recupera su resultado más tarde con `get_command_or_subagent_output`.

### Enviar mensajes a subagentes

La herramienta `send_subagent_message` está desactivada por defecto. Actívala con `CROK_ACTIVE_AGENT_MESSAGES` o `[features] active_agent_messages`.

La sesión raíz puede enviar un seguimiento a un subagente que le pertenece. Cuando el indicador está activado, un hijo con permiso también recibe la herramienta:

- `subagent_id: "parent"` apunta al subagente padre activo de ese hijo.
- Un id de agente duradero apunta a otro subagente local. Un subagente completado que cumpla los requisitos se reanuda con la misma identidad.

Un hijo cuyo padre es la sesión raíz no puede enviar mensajes a la raíz. Los conjuntos de herramientas curados del harness nunca reciben la herramienta. Un modo de capacidad que excluye este tipo también la elimina.

Los remitentes hijos están acotados: 4 mensajes en curso por cada par remitente-destino, y 32 mensajes salientes por intento del remitente. Un envío que supere el límite devuelve `QuotaExceeded`.

Un subagente inactivo siempre se despierta con el mensaje como su siguiente turno. Para un subagente activo, el parámetro opcional `delivery` controla cómo llega el mensaje:

- `steer` (el valor por defecto) se une al turno actual en su siguiente punto seguro.
- `queue` espera como un turno posterior protegido en lugar de entrar en el turno activo.
- `interject` es urgente: se entrega por delante de los steers pendientes en el primer punto seguro, e interrumpe a un subagente que está bloqueado esperando trabajo en segundo plano para que el subagente lea el mensaje de inmediato. Solo termina antes la llamada de espera. El trabajo en segundo plano sigue ejecutándose.

Si el subagente está activo pero entre turnos, `steer` e `interject` se convierten cada uno en un turno en cola protegido y el subagente empieza con él. El indicador heredado `queue: true` se sigue aceptando y significa `delivery: "queue"`. `delivery` prevalece cuando están presentes ambos.

La transcripción muestra cada envío como una fila `Message` de una línea: un verbo para el resultado, luego la etiqueta del subagente (su persona, rol, etiqueta o el valor de respaldo Subagent) y su descripción entre comillas tipográficas, tal como la cita su fila `Subagent …: “…”` del scrollback, recortada a la primera línea y a 40 caracteres. El verbo lleva la entrega, así que un steer queda sin marcar:

- `Message sent to Subagent “find callers”` (steer)
- `Message queued for Subagent “find callers”` / `Message interjected to Subagent “find callers”`
- `Message sending to …` con una viñeta animada mientras el envío está en curso
- `Message rejected · Subagent “find callers”` para un envío rechazado, `Message unconfirmed · Subagent “find callers”` para uno que el shell no pudo confirmar
- `Message sent to parent` cuando un hijo envía un mensaje a su padre

La fila contraída nunca muestra el mensaje ni el motivo. **Right** (o `l`/`e` en modo vim) expande la fila para mostrar la entrega solicitada, el texto completo del mensaje y el motivo de un envío rechazado o sin confirmar; **Left** (o `h`) la contrae de nuevo. **Enter**, **Ctrl+F** o un doble clic en la fila abre la vista de ese subagente, exactamente como en su fila `Subagent` (Right/Left siguen plegándola). Si el subagente nunca se creó en esta sesión (un `crok export` sin interfaz, o un id de otra sesión), la fila lo nombra `subagent …xxxxxxxx` a partir de los últimos 8 caracteres de su id, muestra el `Subagent ID:` en bruto al expandirse y no se puede abrir.

---

## Modos de capacidad

El modo de capacidad no es un argumento de creación. Las herramientas de un hijo provienen de su **tipo de agente** y de cualquier **valor por defecto de rol / definición**. `general-purpose` no tiene restricciones (`all`). Los tipos integrados `explore` y `plan` leen, buscan y ejecutan comandos de shell, pero no pueden editar archivos.

| Modo         | Leer | Escribir | Ejecutar | Descripción                                  |
| ------------ | ---- | ----- | ------- | -------------------------------------------- |
| `read-only`  | Sí  | No    | No      | Leer, buscar e inspeccionar (también búsqueda web y LSP); sin ediciones de archivos ni shell. |
| `read-write` | Sí  | Sí   | No      | Leer, además de crear, editar, eliminar y mover archivos. Sin shell. |
| `execute`    | Sí  | No    | Sí     | Leer, además de ejecutar comandos de shell y tareas en segundo plano. Sin ediciones de archivos. |
| `all`        | Sí  | Sí   | Sí     | Acceso sin restricciones a las herramientas. Valor por defecto de `general-purpose`. |

---

## Herencia de contexto

### resume_from

El parámetro `resume_from` permite que un subagente nuevo continúe donde lo dejó un subagente completado, lo que resulta útil en flujos de trabajo de varias etapas:

1. Crea un subagente de investigación para investigar un problema.
2. Crea un segundo subagente con `resume_from` definido con el ID del primero, de modo que retome con todo el contexto de la investigación.

El subagente nuevo hereda la transcripción, el estado de las herramientas y el modelo del origen; su prompt del sistema y sus herramientas se vuelven a renderizar a partir de la definición de agente actual. El origen debe estar completado (no en ejecución), pertenecer a la sesión actual y usar el mismo tipo de agente.

### Herencia de MCP

La sesión principal superpone el frontmatter `mcpServers` del agente activo sobre la combinación de disco/cliente por nombre (las cabeceras de agent.md prevalecen sobre `config.toml`). Cambiar el agente principal reemplaza esa superposición solo por el nuevo puesto. Los `mcpServers` en línea del hijo siguen convirtiéndose en clientes propios y prevalecen sobre los clientes compartidos heredados. Los agentes de plugins no pueden declarar `mcpServers`.

Los subagentes heredan por defecto los servidores MCP **ya conectados** de la sesión padre. Eso incluye los servidores locales stdio/HTTP y los agentes procedentes de plugins (por ejemplo `my-plugin:reviewer`). El hijo descubre y llama a esas herramientas con `search_tool` / `use_tool` del mismo modo que el padre.

Controla la herencia con el frontmatter del agente `mcpInheritance`:

| Valor | Efecto |
| ----- | ------ |
| `all` (por defecto si se omite) | Hereda todos los servidores MCP conectados del padre |
| `none` | No hereda ningún servidor MCP del padre |
| `named: [server, …]` | Hereda solo los nombres de servidor listados |
| `except: [server, …]` | Hereda todos los servidores del padre excepto los nombres listados |

Ejemplo:

```yaml
---
name: research-only
description: Read MCP tools but not internal connectors
tools: search_tool, use_tool, Read
mcpInheritance:
  except:
    - internal-tools
---
```

Los **agentes de plugins** heredan el MCP del padre del mismo modo. Por seguridad, siguen sin poder:

- Declarar sus propios `mcpServers` en el frontmatter del agente (se ignoran con una advertencia)
- Declarar hooks en el frontmatter del agente
- Definir `permissionMode: bypassPermissions`

Los servidores MCP incluidos en un plugin (el `.mcp.json` del plugin) se siguen conectando a la **sesión/padre** una vez que el plugin es de confianza: no son una declaración de frontmatter exclusiva del hijo. Consulta [Plugins](09-plugins.md) y [Servidores MCP](07-mcp-servers.md).

---

## Aislamiento: modo worktree

Para tareas que modifican archivos, ejecuta un subagente en un git worktree aislado con `isolation: worktree`. Así las ediciones del hijo no entran en conflicto con las del padre:

- El subagente trabaja en su propia copia del árbol de trabajo.
- Sus cambios permanecen aislados del padre hasta que los combinas.
- El resultado del subagente incluye la ruta del worktree.

Crok Build gestiona los worktrees mediante los métodos de extensión `x.ai/git/worktree/*`, incluida una operación de aplicar que combina los cambios de vuelta en el directorio de trabajo principal.

---

## Configuración

### Interruptores por tipo y anulaciones de modelo

Desactiva tipos de agente concretos, o encamínalos a un modelo distinto:

```toml
[subagents.toggle]
explore = true                       # default -- omit to keep enabled
plan = false                         # disable the plan subagent

[subagents.models]
explore = "grok-4.6"                 # route explore to a specific model
```

Las anulaciones de modelo por tipo se aplican para cualquier padre. Sin una anulación, un subagente hereda el modelo del padre.

### Selección de modelo por parte del agente

La herramienta `spawn_subagent` ofrece al agente un argumento `model`, y su descripción lista los modelos que puedes elegir, para cuando pides explícitamente un subagente con un modelo distinto. Con `[features] subagent_model_inheritance = true` (o `CROK_SUBAGENT_MODEL_INHERITANCE=1`), ambos se ocultan siempre que todos los modelos de tu selector sean modelos de xAI: los subagentes heredan entonces siempre el modelo del padre, y una creación que aun así nombre uno falla con un mensaje que pide al agente reintentar sin él. Los catálogos con un modelo de terceros, un modelo sin familia declarada o un catálogo que aún se está cargando conservan el argumento. Las fijaciones de `[subagents.models]`, los roles y las personas no se ven afectados. Se lee al iniciar una sesión; cambiarlo requiere reiniciar. Precedencia: una fijación de `requirements.toml`/MDM, luego la variable de entorno, luego `config.toml`, luego los ajustes remotos y luego el valor por defecto (desactivado).

También puedes alternarlo desde `/settings` → Models → **Herencia de modelo de subagente**:

- Activado: Crok no puede definir modelos para los subagentes
- Desactivado: Crok puede elegir un modelo distinto para un subagente. Surte efecto tras reiniciar.
- NOTA: este ajuste solo se aplica cuando todos los modelos son de la "model_family" de xAI. Probablemente no necesites configurarlo.

La fila muestra el valor que se aplica tras reiniciar. Alternarlo escribe `[features] subagent_model_inheritance = true` o `= false` (un `false` explícito anula un `true` remoto); `d` (restablecer) elimina la clave para que vuelvan a aplicarse `managed_config.toml`, los ajustes remotos o el valor por defecto. Los agentes que ya se están ejecutando conservan el modo con el que empezaron. Cuando decide el valor una capa que tu `config.toml` no puede anular (una fijación de `requirements.toml`/MDM, la variable de entorno, la superposición `CROK_CONFIG` o una campaña activa), tanto el interruptor como el restablecimiento se rechazan con un aviso que nombra esa capa.

### Roles y personas personalizados

Define roles personalizados con sus propios valores por defecto de capacidad y modelo:

```toml
[subagents.roles.researcher]
description = "Deep research agent"
default_capability_mode = "read-only"
model = "grok-4.6"
prompt_file = ".grok/prompts/researcher.md"
```

Define personas personalizadas con instrucciones de comportamiento:

```toml
[subagents.personas.concise]
instructions = "Be concise. No filler words."
# instructions_file = ".grok/personas/concise.md"  # or load from a file
```

Crok Build también descubre roles en `.grok/roles/*.toml` y personas en `.grok/personas/*.toml`. Las definiciones en línea de `config.toml` tienen prioridad sobre los archivos.

---

## El panel de tareas (TUI)

Crok Build muestra el trabajo en curso y terminado en paneles laterales de la pantalla del agente:

- Pulsa `Ctrl+G` para alternar el panel de tareas, que lista los subagentes y comandos en segundo plano activos y completados con su estado.
- Pulsa `Ctrl+T` para alternar el panel de todos, que es aparte.

Para ver los tipos de agente y las personas disponibles, abre la paleta de comandos con `Ctrl+P` y elige **Gestionar agentes** (`/config-agents`).

Los subagentes aparecen en la parte superior del panel de tareas, en su propio grupo plegable «Subagentes».

---

## Ver subagentes en la TUI

Los subagentes aparecen en varios lugares de la TUI interactiva:

### Scrollback (historial de la conversación del padre)

Cuando se crea un subagente, se añade un bloque compacto de ciclo de vida al scrollback del *padre*:

- `Subagent running: "do the thing" (Implementer · grok-4.6) · Thinking`
- O, para subagentes en segundo plano: `Subagent started: "..."`

Mientras se ejecuta, el bloque muestra un sufijo de actividad en vivo (p. ej. «Running: cargo test», «Compacting», «Retrying (2/3)») tomado del seguimiento de turnos del hijo. La viñeta se anima (o se colorea) según el estado.

Pulsa **Enter** (o Ctrl-F) en el bloque para abrir la transcripción completa del subagente.

Para los subagentes bloqueantes, la única entrada actualiza el color de su viñeta cuando el hijo termina. Para los de segundo plano, se añade a continuación un bloque `Subagent completed/failed/cancelled in Xs: "..."`.

### Panel de tareas (Ctrl+G)

Como se indicó arriba: agrupado bajo «Subagentes», con spinners, tiempos transcurridos y acceso rápido para matar o inspeccionar. Pulsa `h` para alternar entre ocultar los completados / mostrar todos.

### Dock (cuando está activado)

El dock sobre el prompt lista los subagentes. Con el foco en el dock, `h` alterna entre ocultar los completados / mostrar todos (el mismo filtro que el panel de tareas). Left / Right contraen y expanden la cabecera de una sección.

### Vista enmarcada a pantalla completa (la transcripción del hijo)

Cuando abres un subagente (desde un bloque del scrollback o desde el panel de tareas), un marco con borde sustituye a la vista del padre y muestra la transcripción completa del hijo:

- Barra de título dentro del marco: icono de estado (spinner / ✓ / ✗), etiqueta + descripción en negrita + modelo, insignia opcional «resumed»/«forked», actividad en vivo · tiempo transcurrido y botón de cierre [✗].
- El propio scrollback, el razonamiento y las llamadas a herramientas del hijo se renderizan dentro del marco.
- El panel de tareas, el panel de todos y el dock del padre se ocultan mientras dura la vista.

Esta vista es solo de observación. El compositor está oculto (cero filas). No puedes enfocarlo, escribir un prompt, guardar un borrador ni enviar un seguimiento desde aquí. La sesión padre sigue siendo la dueña de los prompts. Para dirigir a un hijo en ejecución, cierra la vista y usa `send_subagent_message` desde el padre (consulta [Enviar mensajes a subagentes](#sending-messages-to-subagents)).

**Qué sigue funcionando**

- Desplazarte, plegar, copiar, abrir enlaces y abrir el visor de bloques sobre la transcripción del hijo.
- `Ctrl+C` cancela el turno **de este hijo**. No cancela el del padre.
- `Ctrl+.` / `Ctrl+X` abre la chuleta de atajos con las teclas del hijo.
- La vista del hijo no pinta ningún botón `[Dashboard]`. Dentro de la superposición del panel de control, el botón es la vía de vuelta.
- `Enter` en reposo en el **visor de bloques** cita la línea seleccionada en el compositor del padre y cierra la vista.

**Qué no hace nada (falla en cerrado)**

Los atajos solo de la raíz nunca se activan en esta superficie. No abren un modal en el hijo y no se filtran al padre:

- Paleta de comandos (`Ctrl+P`), selector de modelo (`Ctrl+M`), selector de sesiones (`Ctrl+R`)
- Ajustes, extensiones, aprobación permanente (`Ctrl+O`), enviar a segundo plano (`Ctrl+B`)
- Editor externo del prompt, ciclo de modos con Shift+Tab

Una acción denegada es un redibujado silencioso. No hay ningún aviso.

Si aparece una superposición de la cola de prompts, es un **espejo de solo lectura**. No puedes editar, enviar ahora ni quitar filas. Las RPC de la cola siempre apuntan a la sesión padre.

**Cómo salir**

- `q` o `Esc` desde el scrollback a secas, o haz clic en [✗].
- Si la búsqueda en el scrollback está abierta, `q` / `Esc` cierra primero la búsqueda. Una pulsación posterior cierra la vista.
- `Ctrl+Q` siempre sale de Crok. Aquí nunca se descarta.

El scrollback del padre sigue mostrando el estado del subagente después de cerrar.

---

## Límites de profundidad

Solo la sesión de nivel superior crea subagentes. Un subagente no puede crear sus propios subagentes: la profundidad máxima de anidamiento es uno. Si un subagente llama a `spawn_subagent`, la llamada falla con un error de límite de profundidad. Esto mantiene plano el árbol de agentes y evita una creación descontrolada.

---

## Cuándo usar subagentes

**Buenos casos de uso:**

- Investigar un código mientras el padre continúa con otro trabajo
- Ejecutar tests en paralelo mientras el padre implementa cambios
- Revisar los cambios generados antes de hacer commit
- Delegar tareas independientes que no dependen unas de otras

**Cuándo no usarlos:**

- Tareas sencillas que el padre puede gestionar directamente
- Tareas que requieren un ir y venir continuo con el usuario, ya que un subagente se ejecuta de forma autónoma y no es adecuado para intercambios interactivos
- Tareas en las que el coste de preparar el contexto supera el beneficio del paralelismo
