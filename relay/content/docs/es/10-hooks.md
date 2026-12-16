# Hooks

Los hooks te permiten ejecutar un script o enviar una petición HTTP en momentos clave de una sesión de Crok. Úsalos para automatizar tareas, aplicar comprobaciones de seguridad, registrar la actividad, enviar notificaciones e integrar tus propias herramientas.

---

## ¿Qué son los hooks?

Un hook es un comando de shell o un endpoint HTTP al que Crok llama cuando ocurre un evento concreto del ciclo de vida. Los hooks pueden:

- **Bloquear acciones**: un hook `PreToolUse` puede denegar un comando peligroso antes de que se ejecute.
- **Mantener al agente trabajando**: un hook `Stop` puede impedir que el agente termine su turno hasta que se cumpla una condición (p. ej., que pase la batería de tests) y devolver el motivo al modelo.
- **Reaccionar a eventos**: un hook `PostToolUse` puede registrar en un archivo cada ejecución de una herramienta.
- **Corregir una llamada después de que se ejecutó**: un hook `PostToolUse` puede decirle al modelo qué significa el resultado de una herramienta, o reemplazar la salida que lee el modelo (ocultar un secreto, recortar un muro de líneas de log) mientras el resultado real queda en el registro.
- **Preparar el contexto**: un hook `SessionStart` puede exportar variables de entorno o ejecutar scripts de configuración.

---

## Casos de uso habituales

- **Protecciones de seguridad**: bloquea comandos como `rm -rf /` antes de que se ejecuten.
- **Registro de auditoría**: registra el uso de herramientas y las sesiones en un archivo o en un servicio externo.
- **Notificaciones**: envía un mensaje cuando termina una tarea.
- **Formato automático**: ejecuta `cargo fmt` o `prettier` después de las ediciones.
- **Preparación del entorno**: exporta variables al inicio de la sesión.
- **Flujos de trabajo personalizados**: lanza compilaciones, tests o despliegues en eventos concretos.

---

## Inicio rápido

1. Crea el directorio de hooks:

   ```sh
   mkdir -p ~/.crok/hooks
   ```

2. Crea un archivo de hook, p. ej. `~/.crok/hooks/session-start.json`:

   ```json
   {
     "hooks": {
       "SessionStart": [
         {
           "hooks": [
             { "type": "command", "command": "echo 'Crok session started in '$(pwd)" }
           ]
         }
       ]
     }
   }
   ```

3. Inicia (o reinicia) una sesión de Crok. El hook se ejecuta automáticamente en `SessionStart`.

4. Pulsa `Ctrl+L` en terminales que no son de la familia de VS Code (o ejecuta `/hooks` en cualquier sitio; es lo preferible en la familia de VS Code) y revisa la pestaña Hooks para confirmar que se cargó.

---

## Ubicaciones de los hooks

Los hooks se descubren en varios lugares (todos se combinan):

| Ámbito | Ruta | ¿De confianza? | Notas |
|-------|------|----------|-------|
| Global | `~/.crok/hooks/*.json` | Siempre | Hooks personales |
| Global | `~/.claude/settings.json` (y `settings.local.json`) | Siempre | Compatibilidad con Claude Code (configurable) |
| Global | `~/.cursor/hooks.json` | Siempre | Compatibilidad con Cursor (configurable) |
| Proyecto | `<project>/.grok/hooks/*.json` | Requiere confianza | Automatización por repo |
| Proyecto | `<project>/.claude/settings.json` (y `settings.local.json`) | Requiere confianza | Compatibilidad con Claude (configurable) |
| Proyecto | `<project>/.cursor/hooks.json` | Requiere confianza | Compatibilidad con Cursor (configurable) |
| Config | `~/.crok/config.toml` | Siempre | Tus hooks junto con el resto de tu configuración |
| Config | `managed_config.toml` (`$CROK_HOME` y `/etc/grok`) | Siempre | Hooks distribuidos por la organización (sincronizados desde el servidor y en el dispositivo) |
| Config | `requirements.toml` (caché firmada, y `/etc/grok`) | Siempre | Hooks impuestos por la organización; consulta [Hooks impuestos](#enforced-hooks) |
| Plugin | Incluidos dentro de los plugins instalados | Por plugin | Hooks compartidos del equipo |

Los hooks de los archivos de configuración viven en el mismo TOML que tu organización ya controla; consulta [Hooks en archivos de configuración](#hooks-in-config-files) para ver el formato. Las fuentes de hooks de proveedores compatibles se analizan por defecto. Para desactivar el análisis de un proveedor concreto, define `[compat.<vendor>] hooks = false` en `~/.crok/config.toml` o la variable de entorno correspondiente. Consulta [Configuración](05-configuration.md#harness-compatibility) para más detalles.

**Confiar en un proyecto**: la primera vez que abres un proyecto con hooks, debes confiar en él antes de que se ejecuten sus hooks de proyecto; hasta entonces se omiten en silencio. Concede la confianza ejecutando `/hooks-trust` (o iniciando con `--trust`); la decisión se registra en el almacén unificado de confianza de carpetas (`~/.crok/trusted_folders.toml`), la misma puerta que gobierna los servidores MCP/LSP locales del repo. Los hooks globales de `~/.crok/hooks/` siempre son de confianza y no necesitan ninguna entrada. Esto evita que repos que no son de confianza ejecuten código arbitrario.

Como los hooks están unificados bajo la confianza de carpetas, una concesión con `--trust` / `/hooks-trust` da confianza a toda la carpeta para **MCP, LSP, hooks, instrucciones de proyecto y skills de proyecto** a la vez, y cubre los subdirectorios del mismo repositorio. Un checkout de git anidado bajo esa carpeta es un espacio de trabajo aparte y no queda cubierto. A la inversa, desactivar la confianza de carpetas (`CROK_FOLDER_TRUST=0` o `[folder_trust] enabled = false`) libera esas superficies a la vez.

---

## Eventos de hooks

Los eventos se disparan con tres cadencias: una vez por sesión (`SessionStart`, `SessionEnd`), una vez por turno (`UserPromptSubmit`, `Stop`, `StopFailure`) y en cada llamada a una herramienta dentro del turno (`PreToolUse`, `PostToolUse`, `PostToolUseFailure`).

| Evento | Cuándo se dispara | ¿Bloqueante? |
|-------|---------------|-----------|
| `SessionStart` | Empieza una sesión. No se dispara para la propia sesión de un subagente. | No |
| `UserPromptSubmit` | Envías un prompt. | Sí: puede bloquear el prompt |
| `PreToolUse` | Una herramienta está a punto de ejecutarse. | Sí: puede denegar |
| `PostToolUse` | Una herramienta termina de ejecutarse (incluido un error lógico integrado, como una salida distinta de cero de `run_terminal_command`; un fallo de despacho o un resultado de error de MCP dispara `PostToolUseFailure` en su lugar). | No, pero puede dar feedback al modelo y reemplazar la salida que ve el modelo |
| `PostToolUseFailure` | Una herramienta falla al despacharse, o una herramienta MCP devuelve un resultado de error. | No, pero puede dar `additionalContext` al modelo |
| `PermissionDenied` | El sistema de permisos deniega una llamada a una herramienta. | No |
| `Stop` | Un turno del agente termina con una finalización genuina (una interrupción dispara `StopCancelled` en su lugar). | Sí: puede bloquear la parada |
| `StopFailure` | Un turno termina por un error de la API. | No |
| `StopCancelled` | Se ejecuta en lugar de `Stop` cuando un turno termina sin completarse: una interrupción del usuario (Ctrl+C / una parada del cliente), un prompt de permiso rechazado, el límite `--max-turns` o una salida por falta de progreso. | No |
| `Notification` | Eventos de atención al usuario (`idle_prompt`, `permission_prompt`, `task_complete`, …). | No |
| `SubagentStart` | Empieza un subagente. | No |
| `SubagentStop` | Termina el turno de un subagente (se dispara una vez, en el subagente, con control de la decisión de parada). | Sí: puede bloquear la parada |
| `PreCompact` | La compactación de la conversación está a punto de ejecutarse. | No |
| `PostCompact` | La compactación de la conversación se completa. | No |
| `SessionEnd` | Termina la sesión. Lleva `subagentType` para una sesión hija, de modo que un host pueda distinguir el cierre de una hija del suyo propio. | No |

`SubagentEnd` se acepta como alias de `SubagentStop`. `PreToolUse` puede bloquear una llamada a una herramienta, `UserPromptSubmit` puede bloquear un prompt (ver más abajo), y `Stop`/`SubagentStop` pueden impedir que el agente se detenga (consulta [Control de la decisión de parada](#stop-decision-control)). `PostToolUse` se ejecuta demasiado tarde para bloquear nada, pero se lee su stdout: puede dar feedback al modelo y reemplazar la salida de la herramienta que ve el modelo (consulta [Salida de PostToolUse](#posttooluse-output)). Todos los demás eventos son pasivos.

### Control de la decisión de UserPromptSubmit

Un hook `UserPromptSubmit` puede rechazar un prompt: la salida 2 lo bloquea (stderr se convierte en el mensaje), y también lo hace el JSON `{"decision": "block", "reason": "..."}` en stdout, con cualquier código de salida. El motivo se te muestra a ti y nunca se añade al contexto del modelo. Solo se puede bloquear un prompt que hayas escrito tú: los turnos de despertar automático (finalizaciones de tareas y de subagentes, disparos del planificador) y las sesiones de subagentes ejecutan el hook en modo solo observación. El timeout por defecto de este evento es de 30 segundos; un hook que agota el tiempo o se cuelga falla en abierto y el prompt continúa.

Tras un bloqueo, los prompts que ya estaban en cola detrás del bloqueado no se ejecutan automáticamente: la cola espera hasta que actúes (envíes un prompt, o edites / quites / reordenes / fuerces la ejecución de una fila en cola). Un prompt bloqueado no se registra: nunca entra en el historial de la conversación que ve el modelo en turnos posteriores, ni en el registro de sesión en disco, ni en el resumen de la sesión. Sigue visible en el scrollback en vivo y se mantiene al frente de la cola para que lo edites, reenvíes o descartes; pero tras reiniciar la sesión, la burbuja bloqueada desaparece del scrollback, precisamente porque no se guardó nada. Una excepción deliberada: el historial local de prompts de tu cliente (la recuperación con la flecha arriba) conserva el texto, registrado al enviar y antes de que se ejecute el hook, de modo que un prompt descartado sigue siendo recuperable. Un límite actual: el stdout de un hook que permite se descarta (no hay `additionalContext`).

### Compatibilidad con los hooks de Cursor

Crok acepta los nombres de eventos de hooks en camelCase de Cursor, de modo que `~/.cursor/hooks.json` se carga sin cambios:

| Evento de Cursor | Se asigna a |
|---|---|
| `sessionStart`, `sessionEnd` | `SessionStart`, `SessionEnd` |
| `preToolUse`, `postToolUse`, `postToolUseFailure` | `PreToolUse`, `PostToolUse`, `PostToolUseFailure` |
| `beforeShellExecution`, `beforeMCPExecution`, `beforeReadFile` | `PreToolUse` |
| `afterShellExecution`, `afterMCPExecution`, `afterFileEdit` | `PostToolUse` |
| `afterAgentResponse`, `afterAgentThought` | `PostToolUse` |
| `beforeSubmitPrompt` | `UserPromptSubmit` |
| `subagentStart`, `subagentStop` | `SubagentStart`, `SubagentStop` |
| `preCompact`, `stop` | `PreCompact`, `Stop` |

Los hooks por operación de Cursor (`beforeShellExecution`, `afterFileEdit`, etc.) se asignan a los eventos genéricos `PreToolUse`/`PostToolUse`. El script del hook recibe el nombre de la herramienta en el JSON de entrada y puede filtrar en consecuencia, o usar el campo `matcher`.

---

## El formato JSON de los hooks

Cada archivo `.json` puede definir hooks para varios eventos:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "bin/safety-check.sh", "timeout": 10 }
        ]
      }
    ],
    "PostToolUse": [
      {
        "hooks": [
          { "type": "command", "command": "bin/log-activity.sh" }
        ]
      }
    ]
  }
}
```

### Campos clave

- **Nombre del evento** (clave de nivel superior): cualquier evento de la lista de [Eventos de hooks](#hook-events). Crok omite los nombres de eventos que no reconoce para que un archivo de ajustes compartido de Claude o Cursor se cargue igualmente.
- **matcher** (opcional): una expresión regular que selecciona qué invocaciones disparan el hook. Lo que comprueba depende del evento: el nombre de la herramienta en los eventos de herramientas (`PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionDenied`), el tipo de notificación en `Notification`, el tipo de subagente en `SubagentStart`/`SubagentStop` (p. ej. `explore`), el origen del inicio en `SessionStart` (`startup`, `resume`, …), el motivo del fin en `SessionEnd`, el desencadenante de la compactación en `PreCompact`/`PostCompact` (`manual` o `auto`), el tipo de error en `StopFailure` (`rate_limit`, `authentication_failed`, `invalid_request`, `server_error`, `max_output_tokens` o `unknown`) y el motivo en `StopCancelled` (`user_interrupt`, `permission_rejected`, `permission_cancelled`, `max_turns`, `no_progress` o `unknown`). Un matcher en `Stop` o `UserPromptSubmit` se ignora con una advertencia (esos eventos siempre se disparan). Un matcher vacío u omitido coincide con todo. Un sonido de fin de razonamiento debería poner `matcher` en `idle_prompt` en `Notification` (cualquier fin de turno, y luego inactividad sostenida); `permission_prompt` se dispara solo cuando de verdad hay una interfaz de permisos esperando. El matcher comprueba el nombre real de la herramienta; las llamadas MCP enrutadas a través del despachador interno `use_tool` aparecen con el nombre cualificado `server__tool` (p. ej. `linear__save_issue`), así que haz la coincidencia con ese, no con el nombre del despachador.
- **type**: `"command"` (ejecutar un script o una línea de shell) o `"http"` (enviar el evento por POST a una URL).
- **command**: ruta a un ejecutable (relativa al archivo JSON) o comando de shell en línea.
- **timeout**: segundos antes de matar el hook (por defecto: 5, o 600 para las puertas `Stop`/`SubagentStop`/`PostToolUse`). Todos los fallos de los hooks (timeouts, cuelgues, salida mal formada, variables de entorno obligatorias ausentes) fallan en abierto: el fallo se registra para el scrollback de la interfaz, pero no se bloquea la llamada a la herramienta. Solo una decisión `deny` explícita devuelta por el hook bloquea una llamada a una herramienta.

### Alias de nombres de herramientas

En un `matcher`, Crok asigna los nombres de herramientas al estilo de Claude a los suyos para que los hooks migrados desde Claude se disparen correctamente. Entre los alias habituales están:

- `Bash` → `run_terminal_command`
- `Read` → `read_file`
- `Edit`, `Write` y `MultiEdit` → `search_replace`
- `Grep` → `grep`
- `Glob` y `ListDir` → `list_dir`
- `WebSearch` → `web_search`
- `Task` → `spawn_subagent`

Un matcher también conserva su nombre original, así que `Bash` coincide tanto con `Bash` como con `run_terminal_command`.

---

## Cómo se resuelve un hook

Cuando se dispara un evento, Crok lo resuelve en cuatro pasos:

1. **Seleccionar los grupos que coinciden.** Para ese evento, se ejecuta cada grupo de matcher cuyo `matcher` coincide con el campo del evento. El matcher comprueba el nombre de la herramienta en los eventos de herramientas, el tipo de notificación en `Notification`, etcétera (consulta [Campos clave](#key-fields)). Un matcher vacío u omitido coincide con todo.
2. **Ejecutar los handlers en orden.** Los handlers de los grupos seleccionados se ejecutan en el orden de la configuración, y cada uno recibe el evento como JSON por stdin, hasta que uno devuelve `deny` (lo que detiene la cadena). Los handlers de distintas fuentes (global, proyecto, plugin, config) se combinan, y los handlers idénticos se deduplican. Cada handler ve la entrada original de la herramienta del modelo; un `updatedInput` de `PreToolUse` solo se aplica cuando todos los handlers han terminado, de modo que un handler no puede ver la reescritura de otro (gana la última reescritura).
3. **Aplicar la decisión.** En una puerta `PreToolUse`, el primer `deny` bloquea la llamada y su motivo se muestra al modelo, un `updatedInput` reescribe la entrada de la herramienta y, en caso contrario, la llamada continúa. En `Stop` y `SubagentStop`, un `block` mantiene al agente trabajando. En `PostToolUse` la herramienta ya se ejecutó, así que no se bloquea nada y se ejecutan todos los hooks: un motivo de `block` y cualquier `additionalContext` se entregan al modelo con el resultado de la herramienta, y un reemplazo de salida reescribe la copia del resultado que ve el modelo. Todos los demás eventos son pasivos: su salida se registra pero no cambia el flujo de control.
4. **Fallar en abierto.** Un handler que agota el tiempo, se cuelga o emite una salida mal formada se registra en el scrollback pero nunca bloquea la acción. La única excepción es un `updatedInput` de `PreToolUse` que no cumple el esquema de la herramienta: la reescritura no se puede ejecutar de forma segura, así que la llamada se bloquea y se informa como un error de entrada no válida. Por lo demás, solo un `deny` explícito bloquea una llamada a una herramienta.

---

## Hooks en archivos de configuración

Los hooks también pueden vivir directamente en tu configuración de Crok, de modo que un equipo pueda distribuirlos junto con el resto de su configuración en lugar de enviar archivos JSON aparte. El mismo objeto `hooks` se lee de tres archivos TOML:

| Archivo | Nivel | Quién lo define |
|------|------|-------------|
| `~/.crok/config.toml` | Usuario | Tú |
| `managed_config.toml` (`$CROK_HOME`, `/etc/grok`) | Gestionado / sistema | Tu organización |
| `requirements.toml` (caché firmada de `$CROK_HOME`, `/etc/grok`) | Requisitos | Tu organización |

El TOML es estructuralmente idéntico al objeto JSON de hooks, así que un hook existente se transcribe directamente:

```toml
[[hooks.PreToolUse]]
matcher = "Bash|Write|Edit"
hooks = [
  { type = "command", command = "/opt/guard/pretooluse.sh", timeout = 10 },
]
```

Cada grupo de matcher es una entrada `[[hooks.<Event>]]` con un `matcher` opcional y un array interno `hooks` de handlers. Los campos de los handlers (`type`, `command`, `url`, `timeout`, `env`) y los nombres de los eventos son exactamente los mismos que en el [formato JSON](#the-hook-json-format).

TOML ofrece dos notaciones equivalentes para los handlers internos, y ambas producen exactamente la misma estructura. Se recomienda el array de tablas en línea que se muestra arriba: es el que se lee mejor en el caso habitual de un solo handler. También se acepta la forma de array de tablas anidado:

```toml
[[hooks.PreToolUse]]
matcher = "Bash|Write|Edit"
[[hooks.PreToolUse.hooks]]
type = "command"
command = "/opt/guard/pretooluse.sh"
timeout = 10
```

Prefiere la forma en línea para evitar repetir la cabecera `[[hooks.<Event>.hooks]]` en cada handler.

- **Aditivo entre capas.** Se ejecutan los hooks de todas las capas; una capa de menor prioridad añade hooks pero nunca reemplaza el bloque de otra capa. Un hook definido de forma idéntica en más de una capa se deduplica, conservando la copia de mayor autoridad.
- **Etiquetas de procedencia.** Los hooks de configuración aparecen en `/hooks` etiquetados por su origen (`managed:`, `requirements/signed:`, `requirements/user:`, `user:`, etcétera) para que veas qué capa aportó cada uno.
- **Sin expansión en la lectura.** Un `${VAR}` literal en un `command` o `url` llega al ejecutor del hook sin cambios, igual que en la semántica de los archivos de hooks JSON; el ejecutor realiza la única expansión.

### Hooks impuestos

Los hooks de las capas de configuración que controla tu organización son impuestos: llevan una etiqueta `[policy]` en `/hooks`, `Space` se niega a desactivarlos, una entrada en `~/.crok/disabled-hooks` no los omite, y su origen no se puede eliminar. Dos capas cumplen los requisitos:

- Los archivos de sistema propiedad de root `/etc/grok/requirements.toml` y `/etc/grok/managed_config.toml` (nombres `requirements/system:` y `system_managed:`).
- El `~/.crok/requirements.toml` que escribe la sincronización del despliegue, mientras sus bytes coincidan con la política firmada que envió el servidor (nombres `requirements/signed:`). Si el archivo se edita o su archivo de firma falta o es ilegible, sus hooks se cargan como tuyos (nombres `requirements/user:`) y se pueden volver a desactivar; un `requirements.toml` ilegible no aporta hooks. Las organizaciones que necesitan que el archivo se mantenga intacto definen `fail_closed = true` en los mismos requisitos, lo que se niega a arrancar con una copia editada o sin firma (un archivo ilegible es un error de lectura y sí arranca). Consulta [Configuración](26-config-reference.md#requirementstoml).

Los hooks de `~/.crok/managed_config.toml` y `~/.crok/config.toml` son distribución, no imposición: puedes desactivarlos.

### Permitir solo hooks gestionados

Una organización puede restringir una máquina a los hooks que impone:

```toml
# /etc/grok/requirements.toml
allow_managed_hooks_only = true
```

Con esto definido:

- **Qué se ejecuta.** Solo los [hooks impuestos](#enforced-hooks): los del `/etc/grok/requirements.toml` y `/etc/grok/managed_config.toml` propiedad de root, y los del `~/.crok/requirements.toml` sincronizado mientras coincida con su firma. Un archivo sincronizado editado se carga como hooks tuyos, que la fijación omite.
- **Qué se omite.** Todos los demás hooks, al despachar: `~/.crok/hooks`, todos los archivos `~/.crok/*.toml`, los hooks de proyecto, los hooks de plugins, los hooks del frontmatter de agentes y los archivos de compatibilidad de Claude y Cursor. En `/hooks` aparecen como `[disabled]`, y activarlos se rechaza («Hooks outside managed policy are disabled by your organization.»); `crok inspect` nombra el archivo que definió la fijación.
- **Qué sigue ejecutándose.** Los hooks que el cliente integrador registra por ACP (un IDE o la app de escritorio), igual que bajo `allowManagedHooksOnly` de Claude Code. Los comandos `[[ui.notifications.hooks]]` del pager son un mecanismo aparte.
- **Windows.** No existe una capa propiedad de root (no hay `/etc/grok`), así que solo se siguen ejecutando los hooks del `requirements.toml` sincronizado y firmado y los hooks del cliente ACP.

La clave es una fijación de política que solo endurece: cualquier capa de política nativa (`requirements.toml` o `managed_config.toml` en `$CROK_HOME` o `/etc/grok`, o MDM de macOS) o el `managed-settings.json` de Claude puede definirla, la forma camelCase `allowManagedHooksOnly` se acepta en todas partes, ninguna capa puede liberarla y un valor que no sea booleano la activa. Como las demás fijaciones de política, se lee una sola vez al inicio, así que una fijación añadida a mitad de sesión se aplica en el siguiente arranque, no al recargar con `/hooks`. `crok inspect` la lista bajo **Enforced by policy** como «Hooks outside managed policy disabled» con el archivo que la definió.

---

## Escribir scripts de hooks

### Entrada

El evento se envía como JSON por **stdin** (por ejemplo, un evento `PreToolUse`; la carga útil también incluye siempre `toolUseId` y `toolInputTruncated`):

```json
{
  "hookEventName": "pre_tool_use",
  "hook_event_name": "PreToolUse",
  "sessionId": "abc-123",
  "cwd": "/Users/you/project",
  "workspaceRoot": "/Users/you/project",
  "permissionMode": "default",
  "toolName": "run_terminal_command",
  "toolInput": { "command": "npm test" },
  "timestamp": "2026-04-14T12:00:00Z"
}
```

Todos los eventos llevan los mismos campos comunes: `hookEventName`, `sessionId`, `cwd`, `workspaceRoot`, `timestamp`, `permissionMode` (`default`, `auto`, `plan` o `bypassPermissions`) y `promptId` (el turno al que pertenece el evento; ausente en los eventos de ámbito de sesión), además de campos específicos del evento como `toolName` arriba. `hook_event_name` (clave en snake_case) lleva el valor en PascalCase de Claude; `hookEventName` (clave en camelCase) lleva el valor en snake_case de crok.

### Salida (hooks bloqueantes)

Para los hooks `PreToolUse`, escribe JSON en **stdout**:

- **Permitir**: `{"decision": "allow"}`
- **Denegar**: `{"decision": "deny", "reason": "Unsafe command detected"}`
- **Preguntar al usuario**: `{"decision": "ask", "reason": "Confirm this deploy"}`
- **No opinar**: `{"decision": "defer"}`
- **Reescribir la entrada de la herramienta**: `{"hookSpecificOutput": {"hookEventName": "PreToolUse", "updatedInput": {"command": "npm test"}}}`
- **Decirle algo al modelo**: `{"hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": "This repo builds with xb, not cargo"}}`

La decisión se puede escribir como `decision` de nivel superior o como `hookSpecificOutput.permissionDecision`. Ambas aceptan `allow`, `deny`, `ask` o `defer` (las grafías heredadas `approve` y `block` también funcionan), cada una con su propio campo de motivo: `reason` y `permissionDecisionReason`. El `permissionDecision` canónico decide cuando está presente; el `decision` de nivel superior solo se aplica cuando falta. El mensaje de deny o ask es `permissionDecisionReason` si está presente y, si no, `reason`. Un `allow` significa solo «no bloqueado»: no aprueba automáticamente una llamada por la que de otro modo se le preguntaría al usuario. Un valor de decisión fuera de ese conjunto es un fallo del hook, que falla en abierto a menos que el hook también salga con 2, en cuyo caso el deny se mantiene y lleva el error en su motivo.

Un `ask` hace que la llamada llegue al prompt de permisos: nada que de otro modo la aprobaría sin preguntar (el modo de aprobación permanente, el modo auto, una concesión guardada de «permitir siempre», un comando seguro) se aplica, y el prompt nombra tu hook y muestra tu motivo. Nunca hay un segundo prompt: donde de todos modos se te habría preguntado, el ask solo vuelve a etiquetar ese. Aprobar la ejecuta; rechazar la bloquea como un rechazo de permiso ordinario. Un cliente que se ejecuta en modo de aprobación permanente/YOLO completo (que responde automáticamente a todos los prompts) aun así aprobará automáticamente la llamada, igual que `bypassPermissions` de Claude Code: el ask anula las vías de aprobación permanente, auto, concesión guardada y comando seguro del gestor, no a un cliente que aprueba en bloque todos los prompts.

Un `ask` no puede ampliar nada, así que una denegación de la política de permisos, un bloqueo del modo auto o el modo plan siguen decidiendo la llamada. En modo auto, un `ask` de un hook sigue ejecutando el clasificador antes de que aparezca el prompt: el clasificador puede denegar la llamada, pero nunca puede aprobar en silencio una por la que el hook preguntó. El modo `dontAsk` deniega todo aquello por lo que tendría que preguntar, así que ahí un ask convierte una llamada que de otro modo se aprobaría en una denegación.

Solo los hooks configurados en un archivo de ajustes (hooks de comando y HTTP) pueden hacer ask, defer o enviar `additionalContext`: un hook `PreToolUse` registrado mediante grok-agent-sdk puede permitir o denegar, y lo demás se descarta: un `ask` o un `defer` ahí deja la llamada al flujo de permisos normal y se registra como una decisión no reconocida, y `additionalContext` nunca llega al modelo.

`updatedInput` reemplaza la entrada de la herramienta antes de que se ejecute, en silencio: no se le dice al modelo y no se escribe nada en el scrollback, así que el único indicio de una reescritura son los propios argumentos reescritos, que el usuario ve si la llamada llega a un prompt de permisos. La puerta del modo plan, el prompt de permisos, la propia herramienta y la carga útil posterior de `PostToolUse` ven todos la entrada reescrita, de modo que un hook puede normalizar o endurecer una llamada en lugar de solo permitirla o denegarla. Los hooks se ejecutan antes de la puerta del modo plan, así que un hook con efectos secundarios se dispara incluso cuando el modo plan rechaza la llamada más tarde.

El valor debe ser un objeto JSON; un valor que no sea un objeto hace fallar el hook. Si la entrada reescrita no cumple el esquema de la herramienta, la llamada se bloquea como una denegación del hook (la anotación del scrollback nombra el hook) en lugar de recurrir a la original. Una reescritura puede cambiar los argumentos de una llamada pero no qué herramienta se ejecuta, así que una que reoriente una llamada a `use_tool` también se bloquea. Un hook que sale con un código distinto de cero conserva su `deny` pero pierde su `updatedInput` y su `additionalContext`.

Un `deny` descarta cualquier `updatedInput`; cuando varios hooks devuelven uno, gana el último. Omitir `decision` mientras se devuelve `updatedInput` permite la llamada y aplica la reescritura.

Un `defer` ni bloquea la llamada ni la aprueba: la llamada sigue el flujo de permisos normal, exactamente como si tu hook no hubiera respondido, y se registra una advertencia que nombra el hook. Tampoco actúa sobre nada más de lo que enviaste: un `updatedInput` o un `additionalContext` junto a un `defer` se ignora y se nombra en el log. Entre hooks, `defer` tiene menos rango que `ask`, así que cuando uno de tus hooks hace defer y otro hace ask, crok pregunta.

`additionalContext` es una nota para el modelo. Llega después de que la llamada se haya ejecutado, nunca antes, con los resultados del lote al que pertenece la llamada, envuelta en la etiqueta de recordatorio de tu harness (`<system-reminder>` por defecto) y nombrando el hook que la escribió, para que el modelo pueda distinguir tu texto del del usuario. Se entrega todo `additionalContext` que envíe cada hook, en el orden en que se ejecutaron los hooks (a diferencia de `updatedInput`, donde gana el último que escribe). Un `deny` descarta todo, ya que la llamada nunca se ejecuta, y nombra el descarte en el log. El texto de más de 10.000 caracteres se recorta, el mismo límite que lleva el feedback de `Stop`.

### Salida de PostToolUse

`PostToolUse` se ejecuta después de que la herramienta terminó, así que no bloquea nada. Su stdout se sigue leyendo, porque decide lo que ve el modelo a continuación. Escribe JSON en **stdout**:

```json
{
  "decision": "block",
  "reason": "The diff still contains a debug print",
  "hookSpecificOutput": {
    "hookEventName": "PostToolUse",
    "additionalContext": "This file is generated; edit the template instead",
    "updatedToolOutput": { "type": "Bash", "command": "…", "exit_code": 0, "output_for_prompt": "[redacted]" }
  }
}
```

| Campo | Efecto |
|-------|--------|
| `decision: "block"` + `reason` | Entrega `reason` al modelo junto al resultado de la herramienta. La salida propia de la herramienta sigue llegando; «block» significa «dile al modelo que algo fue mal», no «detén la llamada». |
| `additionalContext` | Añade una nota para el modelo junto al resultado de la herramienta. |
| `updatedToolOutput` | Reemplaza la copia del resultado del modelo. Clave universal; funciona con todas las herramientas. |
| `updatedMCPToolOutput` | Alias solo de MCP de `updatedToolOutput`. Se ignora en una herramienta integrada. |

- **Entrega.** El motivo del bloqueo y `additionalContext` llegan después del resultado de la herramienta, envueltos en la etiqueta de recordatorio de tu harness y nombrando el hook que los escribió, para que el modelo pueda actuar en el mismo turno. El motivo del bloqueo y el `additionalContext` de cada hook se entregan en el orden en que se ejecutaron los hooks, de modo que el hallazgo de un hook no pueda descartar el de otro. Solo los reemplazos son de «gana el último»: cuando dos hooks devuelven uno, sobrevive el último y el descarte se nombra en el log.
- **Construir `updatedToolOutput`.** En una herramienta integrada debe llevar la forma de salida propia de crok para la herramienta que se ejecutó, un objeto etiquetado como `{"type": "Bash", …}`. Toma el `toolResult` que te entregó el evento, edítalo y devuélvelo: esa es exactamente la forma contra la que se valida. Un reemplazo que no se puede analizar o que se analiza como la salida de otra herramienta se ignora y prevalece el original, pero la ejecución del hook se registra como `Failed` con el motivo, de modo que un hook con salida 0 que muestra «failed» está informando de un reemplazo descartado, no de que nunca se ejecutó. Un `decision` mal escrito (solo se respeta `"block"`) se informa del mismo modo. Comprueba primero `toolResultTruncated`: una carga útil demasiado grande llega al hook como una cadena simple y no se puede devolver tal cual.
- **Herramientas MCP.** No hay una forma que imponer, así que tanto `updatedToolOutput` como `updatedMCPToolOutput` pasan sin comprobar (una cadena JSON se convierte tal cual en el texto que ve el modelo, cualquier otro valor se serializa), y gana el último hook que escribe entre ambas claves.
- **Límites.** El motivo del bloqueo y `additionalContext` se recortan a 10.000 caracteres, el límite que comparten el feedback de `Stop` y el contexto de `PreToolUse`. Un reemplazo recibe 64 K caracteres. Los límites se miden sobre el texto renderizado que ve el modelo y se aplican una vez que el reemplazo se ha renderizado, así que un `updatedToolOutput` largo se recorta como una cadena, no se descarta por su tamaño. Un reemplazo estructurado solo se descarta cuando no coincide con la forma de salida propia de la herramienta.
- **Hook roto.** Una salida distinta de cero, la 2 incluida, conserva el motivo del bloqueo y descarta todo lo demás: `additionalContext` y el reemplazo se descartan y el descarte se nombra en el log, la misma regla que `PreToolUse` aplica a `updatedInput`. El bloqueo es la dirección a prueba de fallos.
- **Registro frente a modelo.** Un reemplazo reescribe solo la copia del modelo. El scrollback, la transcripción y la telemetría conservan el original, así que ocultar un secreto lo oculta al modelo, no a ti, y un fallo reescrito como éxito sigue siendo real en el registro. Las imágenes no se entregan bajo un reemplazo, así que la captura de pantalla o la lectura de un PDF reemplazadas llegan al modelo solo como tu texto. Todo lo que envía un hook (nota, motivo de bloqueo, reemplazo) se escapa para que no pueda cerrar la etiqueta de recordatorio y hacerse pasar por una instrucción del harness o del usuario.
- **El reemplazo de la salida es solo para archivos de ajustes.** Los hooks de comando y HTTP pueden hacer todo esto. Un hook `PostToolUse` registrado mediante grok-agent-sdk puede aportar un motivo de `block` y `additionalContext`, pero no puede reemplazar la salida de la herramienta.
- **Cuándo se dispara.** `PostToolUse` se dispara para toda herramienta que realmente se ejecutó, incluida una cuyo resultado es un error lógico integrado, como una salida distinta de cero de `run_terminal_command`. Una herramienta que falló al despacharse, o una herramienta MCP que devolvió un resultado de error, dispara `PostToolUseFailure` en su lugar: solo de contexto, puede dar `additionalContext` al modelo pero no puede bloquear ni reemplazar la salida. El hook hereda el valor por defecto de 600 segundos de las puertas (suele ejecutar un linter o tests); define `timeout` explícitamente solo cuando la comprobación necesite más o menos tiempo. Un hook que agota el tiempo se registra como un fallo y no aporta nada.

### Códigos de salida

| Código de salida | Significado |
|-----------|---------|
| `0` | Éxito / permitir (para hooks bloqueantes) |
| `2` | Denegación explícita (`PreToolUse`), bloqueo de la parada con stderr como feedback (`Stop`/`SubagentStop`), o feedback al modelo (`PostToolUse`). En `PreToolUse`, la primera línea de stderr (limitada) se convierte en el motivo de la denegación cuando el JSON no lleva ninguno; `Stop`/`SubagentStop` y `PostToolUse` pasan todo stderr al modelo, y un `reason` en el JSON prevalece sobre él. |
| Otro | Fallo en abierto: el fallo se registra (como `exit code N: <first stderr line>`) pero no se bloquea nada. En `PreToolUse`, una decisión `deny` en el JSON de stdout se respeta con independencia del código de salida. En `Stop`/`SubagentStop`, un JSON de decisión válido en stdout prevalece sobre el código de salida; el código de salida solo decide cuando stdout no tiene JSON utilizable, en cuyo caso la salida 2 bloquea con stderr como feedback. En `PostToolUse`, la herramienta ya se ejecutó, así que de cualquier modo no se bloquea nada; el fallo se sigue registrando, y el hook conserva su motivo de bloqueo pero pierde su `additionalContext` y su reemplazo de salida. |

**La salida 2 de `PostToolUse` es un cambio de comportamiento.** Antes era un fallo registrado ordinario que no cambiaba nada; ahora pasa el stderr del hook al modelo. Por tanto, un hook de registro escrito como `run_checker; exit $?` le entrega al modelo lo que haya impreso el verificador siempre que este salga con 2: `mypy`, `grep`, `pytest` y `argparse` usan todos la salida 2 para «sin coincidencias» o «uso incorrecto». Termina un hook así con un `exit 0` explícito para mantenerlo en silencio.

Escribe los diagnósticos legibles por personas en **stderr**: es el canal de feedback del hook. En los fallos, la primera línea de stderr aparece en la entrada del scrollback y en los logs en lugar de un simple código de salida.

### Control de la decisión de parada

Los hooks `Stop` y `SubagentStop` se ejecutan cuando el agente está a punto de terminar su turno y pueden mantenerlo trabajando (compatible con Claude Code). Escribe JSON en **stdout**:

- **Bloquear la parada**: `{"decision": "block", "reason": "The test suite hasn't been run yet"}`. El motivo se devuelve al modelo como un mensaje de usuario y el agente ejecuta otra ronda en el mismo turno.
- **Feedback que no es un error**: `{"hookSpecificOutput": {"hookEventName": "Stop", "additionalContext": "Run the linter before finishing"}}`. También mantiene al agente trabajando, pero se presenta como feedback del hook en lugar de como un error del hook.
- **Forzar la parada**: `{"continue": false, "stopReason": "Budget exhausted"}`. Termina el turno, anulando cualquier bloqueo.
- **Permitir la parada**: sal con 0 y sin salida (o con cualquier salida que no sea JSON).

Salir con el código `2` también bloquea la parada, con **stderr** como feedback.

La entrada del hook incluye `stopHookActive` y `lastAssistantMessage`. `stopHookActive` es verdadero cuando el agente ya está continuando por un bloqueo previo de un hook de parada en este turno; compruébalo, o revisa la transcripción, para evitar bloquear por una condición que nunca se resolverá. `lastAssistantMessage` lleva el texto de la respuesta final del agente en este turno, de modo que los hooks pueden actuar sobre ella sin analizar la transcripción. Todo evento que lleva este campo lo recorta a 32.768 caracteres, con el mismo marcador `… [+N chars]` que los demás campos de texto libre. Es mucho más holgado que los 1.000 que se aplican a `errorDetails` y similares porque lleva una respuesta entera en lugar de una etiqueta, y su tamaño está a la misma escala que el límite de la carga útil de las herramientas. Tras **8 continuaciones** (bloqueos o feedback que no es un error) en un turno, la puerta se anula y el turno termina; no se consulta a los hooks para esa parada final forzada. El contador es por turno: el siguiente prompt del usuario empieza de cero, de modo que un objetivo de larga duración puede abarcar varios turnos. Los fallos de los hooks fallan en abierto: el agente se detiene con normalidad.

Los hooks `Stop`, `SubagentStop` y `PostToolUse` tienen por defecto un timeout de 600 segundos porque estas puertas suelen ejecutar compilaciones o baterías de tests, y un hook que agota el tiempo falla en abierto, así que la comprobación no bloquea de todos modos. Todos los demás eventos mantienen el valor por defecto de 5 segundos. Define `timeout` explícitamente cuando una puerta necesite más: `{ "type": "command", "command": "bin/verify.sh", "timeout": 1200 }`.

La puerta se ejecuta solo para finalizaciones genuinas. Un turno que fue interrumpido (Ctrl+C), rechazado o cortado en el límite de turnos omite la puerta de Stop, aunque un Ctrl+C que llegue mientras un hook de Stop ya se está ejecutando lo mata en pleno vuelo (ver más abajo); los turnos con error de API disparan `StopFailure`, y los turnos cancelados disparan `StopCancelled`. `Esc` nunca cancela un turno en ejecución. Un Stop aparte también se dispara al terminar la sesión (`reason: "channel_closed"` o `"shutdown"`); su salida de decisión se analiza pero se ignora, ya que no queda ningún turno que continuar. Un script que cuente o filtre los disparos de Stop debería comprobar `reason == "end_turn"` para que el disparo del fin de sesión no lo desvíe.

`StopFailure` es solo de observación (úsalo para registrar fallos o enviar alertas; la salida y el código de salida se ignoran). Su entrada lleva `error` (el tipo clasificado que comprueba el matcher: `rate_limit`, `authentication_failed`, `invalid_request`, `server_error`, `max_output_tokens`, o `unknown` para todo lo que el runtime no puede distinguir; los errores de capacidad se clasifican como `rate_limit`), `errorDetails` (el detalle crudo del error, cuando está disponible, recortado a 1000 caracteres; ausente en un rechazo, cuya explicación viaja solo en `lastAssistantMessage`), `lastAssistantMessage` (el texto de error renderizado que se muestra en la conversación; para este evento es la cadena del error, no la salida del asistente) y `subagentType` (el tipo del subagente cuando el turno se ejecutó dentro de uno).

`StopCancelled` también es solo de observación. **Se ejecuta en lugar de `Stop` cuando el turno termina sin completarse**, del mismo modo que `StopFailure` se ejecuta en lugar de `Stop` ante un error de la API.

Un turno informa de **como máximo uno** de los tres, con una excepción que se indica más abajo: un hook `Stop` que se ejecutó hasta completarse todavía puede ir seguido de `StopCancelled` si el usuario interrumpe durante la puerta, porque para entonces al hook ya se le dijo que el turno terminó. Todo turno que ejecuta el modelo y luego termina, da error o se cancela informa de uno, salvo en los casos que se enumeran más abajo.

Si tu host no debe perderse nunca una transición a inactivo, escucha también la `Notification` `idle_prompt`. Cubre todas las excepciones en las que la sesión sigue viva, con un solo hueco: una sesión cuya única actividad fue un comando en modo bash que se ejecutó hasta completarse no genera ni el informe ni el ping, aunque interrumpir uno genera ambos. `SessionEnd` cubre el cierre. El ping de `idle_prompt` se dispara aproximadamente un minuto después de que la sesión se asiente, necesita que haya terminado al menos un turno y se cancela si envías otro mensaje antes.

El informe de un turno cancelado se despacha fuera del bucle de comandos de la sesión, de modo que una interrupción nunca se retrasa por tu hook. Por tanto, el informe puede llegar **después** del `UserPromptSubmit` del turno siguiente, y los informes de fin de turno no tienen un orden entre sí a través de las distintas vías.

Un script que lleve el seguimiento de ocupado e inactivo debería basarse en `promptId`, siguiendo las reglas de abajo. crok genera uno por turno, pero un cliente que aporta el suyo en `_meta` es responsable de su unicidad, así que trata el id como opaco y acótalo a la sesión.

Todo informe de fin de turno pasa por un solo worker, así que un hook lento retrasa el siguiente informe pero nunca el turno al que pertenece. Mantén cortos los timeouts de los hooks de observación.

Una interrupción mientras se ejecuta un hook `Stop` mata ese hook en pleno vuelo, y el turno informa entonces `StopCancelled`: un hook `Stop` que empezó no es una promesa de que el turno se completó. Un hook `StopFailure` se ejecuta fuera del turno, así que una interrupción no puede matarlo, y ese turno ya informó, de modo que no sigue ningún `StopCancelled`.

`Stop` es una puerta, así que cuando un hook de parada bloquea, se dispara de nuevo en cada ronda de continuación; solo el disparo que deja terminar el turno es el informe, y un turno que termina cancelado o fallido tras un `Stop` bloqueado informa eso en su lugar. Un observador pasivo no puede distinguir un disparo de continuación del final (`stopHookActive` es verdadero en ambos), así que una interfaz que dependa solo de `Stop` muestra un falso estado inactivo desde el primer disparo de continuación hasta el siguiente prompt del usuario, ya que ningún `UserPromptSubmit` marca una ronda de continuación. Deja `Stop` fuera del script de estado cuando también ejecutes una puerta bloqueante, y apóyate en la `Notification` `idle_prompt` en su lugar.

Algunos turnos no informan de ninguno de los tres:

- el modo bash (`!`) y los comandos de barra integrados que se ejecutan hasta completarse. Interrumpir uno sigue informando `user_interrupt`, sin un `UserPromptSubmit` previo.
- un cancelar y enviar, un rebobinado, o un prompt en cola eliminado antes de que se ejecutara.
- el cierre de la sesión, que informan el `Stop` de fin de sesión y `SessionEnd`.
- un turno cuyos hooks de parada mantuvieron al agente trabajando hasta que el límite de continuaciones por turno forzó la parada.
- un turno en el que ningún hook de parada se ejecutó hasta completarse, porque todos estaban desactivados, no eran de confianza o fallaron, o, en un subagente, porque todos sus matchers fallaron. Dejar el turno sin informar es deliberado: así un cancelar o un fallo posteriores pueden informarlo.
- un turno reemplazado por el siguiente mientras se estaba construyendo su informe.
- un informe aún en cola cuando la sesión sale: el cierre espera medio segundo a los hooks de fin de turno en cola, luego descarta lo que queda y aborta cualquier hook que siga ejecutándose.
- un turno que se completó, ejecutó su `Stop` y solo después falló al escribir en disco: informó `Stop`, así que no sigue ningún `StopFailure`. El fallo sigue apareciendo en la conversación.

La entrada de `StopCancelled` lleva:

- `reason`: la causa clasificada, y el valor que comprueba el matcher. `user_interrupt` (Ctrl+C, un botón de parada del cliente o un `session/cancel` del cliente), `permission_rejected` (rechazaste una llamada a una herramienta), `permission_cancelled` (descartaste el prompt), `max_turns`, `no_progress` (el agente abandonó tras varias rondas sin efecto) o `unknown` (una cancelación que el runtime no pudo clasificar, y el valor de respaldo compatible hacia delante). El matcher comprueba solo este campo, así que un hook que quiera toda parada iniciada por el usuario coincide con los motivos que le interesan y lee `cancelledBy` de la carga útil. Con el tiempo pueden añadirse motivos nuevos, así que trata un valor no reconocido como tratas `unknown`.
- `cancelledBy`: `user` para una interrupción, una llamada a una herramienta rechazada o un prompt descartado; `runtime` para todo lo que decidió el propio agente, como `max_turns` y `no_progress`; `unknown` cuando `reason` es `unknown`, porque una cancelación que el runtime no pudo clasificar no puede afirmar que el usuario no estuvo implicado. Se deriva de `reason`, así que un motivo nuevo se clasifica automáticamente. Aquí también pueden añadirse valores: trata uno que no reconozcas como tratas `unknown`, en lugar de suponer que todo lo que no es `user` fue el runtime.
- `cancelTrigger`: el gesto, cuando el cliente nombró uno, recortado a 64 caracteres, ya que el nombre de un gesto es un token. El pager incluido envía uno de tres: `ctrl_c`, `mouse` (el botón de parada en pantalla) o `dashboard_stop`. Nunca envía `esc` (Esc no cancela un turno). Otro cliente puede enviar cualquier cadena, incluido `esc`, y se pasa tal cual. Todo valor aquí se clasifica como `user_interrupt`, incluido uno que casualmente coincida con un nombre interno como `shutdown`, porque un cliente que pide cancelar es el usuario pidiendo cancelar; lee `cancelledBy` de la carga útil en lugar de analizar esta cadena. Se omite en un `session/cancel` a secas y en todo motivo iniciado por el runtime.
- `reasonDetails`: el mismo tipo de detalle que `StopFailure` pone en `errorDetails`, cuando el runtime tiene uno. En una llamada a una herramienta rechazada es `<tool>: <why>`. Recortado a 1000 caracteres, como el `errorDetails` de `StopFailure`.
- `lastAssistantMessage`: lo que el turno hubiera confirmado en la conversación en el momento de la interrupción, si algo. Un Ctrl+C durante la respuesta final deja el último texto confirmado, o nada si el turno nunca confirmó ninguno. Recortado como el mismo campo en `Stop` y `StopFailure`.
- `subagentType`: el tipo del subagente cuando el turno se ejecutó dentro de uno, de modo que un hook pueda distinguir la parada de un agente anidado de la de la sesión. Ausente en la sesión principal.

El `timestamp` del envoltorio se estampa cuando el hook se despacha, no cuando terminó el turno. Los tres eventos de fin de turno hacen cola tras un solo worker, así que un informe que espera a un hook lento delante de él lleva una marca de tiempo posterior al momento que describe. Usa `promptId` para correlacionar, no el reloj.

`StopCancelled` no puede bloquear: el turno ya terminó, y dejar que un hook reabra un turno que el usuario detuvo deliberadamente iría contra el usuario. Usa `Stop` cuando quieras mantener al agente trabajando.

Un «cancelar y enviar» (escribir un mensaje nuevo mientras se ejecuta un turno) **no** dispara `StopCancelled`, porque el turno se está reemplazando, no deteniendo, y el agente sigue ocupado. Dentro de un subagente, un `user_interrupt` tampoco se dispara: sigue la cancelación del padre, y la señal útil es la del nivel de sesión. El propio `max_turns`, `no_progress` o permiso rechazado de un subagente sí se dispara. El matcher comprueba solo `reason`, así que un script que informe de si la sesión está inactiva debería salir pronto cuando `subagentType` esté presente.

Un indicador completo de ocupado e inactivo requiere cinco registros. `UserPromptSubmit` marca la sesión como ocupada;
`Stop`, `StopFailure` y `StopCancelled` la asientan como sea que terminara el turno; la `Notification`
`idle_prompt` es la red de seguridad para los turnos que no informan de ninguno de los tres. Registrar solo
`StopCancelled` deja al host ocupado tras cada turno normal.

```json
{
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "bin/turn-started.sh" }] }],
    "Stop": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh", "timeout": 10 }] }],
    "StopFailure": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }],
    "StopCancelled": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }],
    "Notification": [
      { "matcher": "idle_prompt", "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }
    ]
  }
}
```

Lo que los dos scripts tienen que hacer bien:

- **Sigue el `promptId` más reciente e ignora los informes de turnos más antiguos.** El informe de un turno cancelado
  se despacha fuera del bucle de comandos, así que puede llegar después del `UserPromptSubmit` del turno siguiente.
- **Asienta incondicionalmente cuando no hay `promptId`.** Eso es crok informando sobre la sesión
  y no sobre un turno: el ping de `idle_prompt` y el `Stop` de fin de sesión. Es lo que hace que
  la red de seguridad funcione para un rebobinado o un turno reemplazado, que no informan de nada.
- **Trata un `promptId` cuyo inicio nunca viste como inactivo.** Un turno interrumpido en modo bash informa sin
  un `UserPromptSubmit` previo.
- **Sal pronto cuando `subagentType` esté presente.** La parada de un subagente no es la de la sesión.
- **Asienta el host antes de registrar el turno como gestionado,** para que un hook matado en pleno vuelo deje el
  turno corregible. Vuelve a leer ese registro primero, de modo que solo limpies un turno que registraste tú.
- **Limítalo a una escritura local.** El cierre da a toda la cola de informes de fin de turno medio segundo,
  y cada hook `SessionEnd` queda entonces acotado por su propio timeout (por defecto 1,5 s; define
  `CROK_SESSION_END_HOOKS_TIMEOUT_MS`, en milisegundos, para cambiar ese valor por defecto, con un máximo de 60 s).

`Stop` es una puerta, así que esa entrada se ejecuta en la ruta crítica del turno: mantenla rápida, dale un `timeout`
y sal con 0, porque la salida 2 bloquea la parada y mantiene al agente trabajando. Deja `Stop` fuera si también
ejecutas una puerta `Stop` bloqueante, ya que un disparo de continuación asentaría el host mientras el agente sigue
en marcha; registra `SessionEnd` en su lugar, que es lo único que asienta una sesión que sale
antes del ping.

Ambos scripts también se ejecutan dentro de la propia sesión de un subagente. Todo evento que lee cualquiera de los scripts lleva
`subagentType` ahí y lo omite en la sesión principal, así que `[ -n "$subagentType" ] && exit 0`
filtra a un hijo de ambas mitades. Esto importa sobre todo para un subagente en segundo plano, que sobrevive
al turno del padre y de otro modo mantendría al host ocupado después de que el padre quedara inactivo.

La entrada de `Stop` también lleva `backgroundTasks` y `sessionCrons`, para que un hook pueda distinguir «la sesión terminó» de «la sesión está en pausa esperando que un trabajo en segundo plano la despierte». Ambos arrays están vacíos cuando no hay nada en curso ni programado. Cada entrada de `backgroundTasks` describe una tarea en curso: `id`, `type` (`shell`, `monitor` o `subagent`), `status` y (según el tipo) `command` (solo tareas de shell), `description` (la línea de comandos observada por un monitor, o la descripción de la tarea de un subagente) y `agentType` (subagentes). Cada entrada de `sessionCrons` describe un despertar programado (`scheduler_create` o `/loop`): `id`, `schedule`, `recurring` y `prompt`. El valor de `schedule` es un intervalo legible por personas, como `every 5 minutes`; las programaciones de crok son intervalos, no expresiones cron. Los campos de texto libre de las entradas se limitan a 1000 caracteres con un marcador `… [+N chars]` dentro de la cadena.

Dentro de un subagente, la puerta se dispara como `SubagentStop` (los hooks `Stop` del frontmatter de agentes se reasignan automáticamente). Un hook `Stop` solo controla al agente principal.

`SubagentStop` se dispara una vez por subagente, al final del turno del propio subagente, igual que en Claude Code. Su entrada lleva un campo `phase` (actualmente siempre `"gate"`) reservado para compatibilidad futura.

**Portar hooks de parada de Claude Code**: el vocabulario de salida (`decision`, `reason`, `continue`, `stopReason`, `additionalContext`) funciona sin cambios. Revisa esta lista para ver qué no coincide con Claude:

- **Entrada en camelCase**: el envoltorio de stdin de crok usa claves en camelCase en todas partes donde Claude usa snake_case. Un script que lea `.stop_hook_active` o `.background_tasks[].agent_type` debe cambiar a `.stopHookActive` y `.backgroundTasks[].agentType` (la clave en snake_case `hook_event_name` lleva el valor en PascalCase de Claude, p. ej. `"Stop"`; la clave en camelCase `hookEventName` lleva el valor en snake_case de crok, p. ej. `"stop"`). Los hooks registrados mediante grok-agent-sdk convierten a snake_case tanto las claves de nivel superior como las claves de las entradas de `backgroundTasks`/`sessionCrons`, así que el `.backgroundTasks[].agentType` del cable se lee como `.background_tasks[].agent_type` en el SDK.
- **Campo `toolResult`**: la salida de la herramienta en `PostToolUse` es `toolResult` (SDK: `tool_result`); crok también emite un alias snake `tool_response` que copia `toolResult`, así que un hook que lea el `.tool_response` de Claude funciona sin cambios.
- **`updatedToolOutput` lleva la forma de salida propia de crok en las herramientas integradas**: un reemplazo de `PostToolUse` para una herramienta integrada se valida contra la salida de la herramienta tal como la serializa crok (el objeto etiquetado en el `toolResult` de ese evento), así que uno escrito con los nombres de campos de otro runtime se analiza con la forma equivocada y se ignora. En una herramienta MCP no hay una forma que imponer, así que `updatedToolOutput` pasa igual que su alias `updatedMCPToolOutput`. Consulta [Salida de PostToolUse](#posttooluse-output).
- **Disparo de fin de sesión**: se dispara un Stop adicional solo de observación al terminar la sesión; filtra por `reason == "end_turn"` (ver arriba).
- **Programaciones por intervalo**: `sessionCrons[].schedule` es un intervalo legible por personas, nunca una expresión cron.
- **Tipos de tarea**: `backgroundTasks[].type` es solo `shell`, `monitor` o `subagent`; las demás etiquetas de Claude (`workflow`, `teammate`, …) no se emiten.
- **Clases de StopFailure**: crok emite seis (`rate_limit`, `authentication_failed`, `invalid_request`, `server_error`, `max_output_tokens`, `unknown`). Los errores de capacidad (503/529) se clasifican como `rate_limit`. Un matcher sobre una clase de error que crok no emite nunca se dispara.
- **Timeout por defecto**: crok pone por defecto 5 segundos a los hooks de observación, que es menos que la mayoría. Define `timeout` explícitamente en un hook importado que haga trabajo real.
- **`UserPromptSubmit` bloquea, con un hueco**: la salida 2 y `decision: "block"` rechazan el prompt como Claude, y un prompt bloqueado nunca entra en el historial de la conversación; pero el stdout / `additionalContext` de un hook que permite se descarta en lugar de añadirse como contexto.
- **`StopCancelled` es específico de crok**: una configuración que lo use no es portable a un runtime sin hook de interrupción.
- **`idle_prompt` se dispara en cualquier fin de turno**: crok lo dispara también tras un turno interrumpido o con error, no solo uno completado, porque informa de un estado y no de un resultado. Su `message` es texto para mostrar y puede cambiar entre versiones, así que haz la coincidencia con `notificationType` en su lugar.
- **La identidad del subagente es `subagentType`, no `agent_type`**: crok la pone en la carga útil de los eventos que pueden dispararse dentro de un subagente, igual que sus propios `SubagentStart`/`SubagentStop`, en lugar de en los campos comunes.
- **Valores de permission_mode**: crok emite `default`, `auto`, `plan` o `bypassPermissions`. Los `acceptEdits`/`dontAsk` de Claude no tienen equivalente en crok (el más cercano es el `auto` de crok), así que una comprobación como `permission_mode === "acceptEdits"` nunca coincide.
- **Timeouts de las puertas del cliente (SDK)**: las puertas `Stop`/`SubagentStop` del SDK tienen por defecto 600 segundos como los hooks de archivo; las puertas de cliente de `PreToolUse` tienen por defecto 30 segundos (la ruta interactiva crítica). Cualquiera de los dos se puede anular por grupo de matcher mediante `timeoutS`, con un máximo de 600.
- **`/goal`**: el bucle de objetivos de crok es una función aparte que se ejecuta antes de la puerta de parada; no es un hook Stop de tipo prompt.

Una política completa de mantener-trabajando en un script:

```bash
#!/bin/bash
input=$(cat)
# Gate only genuine turn ends, not the session-end observe fire.
if [ "$(echo "$input" | jq -r '.reason')" != "end_turn" ]; then exit 0; fi
if ! bin/verify.sh >/dev/null 2>&1; then
  echo '{"decision": "block", "reason": "verify.sh failed; fix the failures before finishing"}'
fi
```

registrado como `{ "type": "command", "command": "bin/stop-gate.sh", "timeout": 300 }` con un `timeout` dimensionado para el paso de verificación. El hook se dispara de nuevo tras cada continuación, y el límite integrado termina el turno tras 8; comprueba `stopHookActive` para rendirte antes ante un feedback que el agente evidentemente no puede atender.

### Hooks pasivos

Para eventos como `SessionStart` o `Notification`, stdout se ignora. Basta con salir con 0 si todo va bien. Las excepciones son `PreToolUse` (consulta [Salida (hooks bloqueantes)](#output-blocking-hooks)), `Stop`/`SubagentStop` (consulta [Control de la decisión de parada](#stop-decision-control)) y `PostToolUse`, cuyo stdout se lee aunque no bloquee nada (consulta [Salida de PostToolUse](#posttooluse-output)).

### Variables de entorno

Crok define varias variables de entorno en cada proceso de hook. Son útiles al escribir scripts de hooks conscientes del contexto o de los plugins. Conservan los nombres `GROK_` de grok, de modo que los hooks y plugins escritos para grok se ejecutan sin cambios; los nombres `CROK_` se aplican solo a los ajustes que lee crok.

#### Variables inyectadas por el ejecutor (siempre disponibles)

Estas variables las define el ejecutor de hooks para **todos** los hooks:

| Variable              | Descripción |
|-----------------------|-------------|
| `GROK_HOOK_EVENT`     | El nombre del evento que disparó el hook (p. ej. `pre_tool_use`, `session_start`, `post_tool_use`, `session_end`, `stop`, `notification`). |
| `GROK_HOOK_NAME`      | El nombre configurado de este hook concreto (incluye el prefijo del plugin para los hooks proporcionados por plugins). |
| `GROK_SESSION_ID`     | El identificador único de la sesión actual de Crok. |
| `GROK_WORKSPACE_ROOT` | Ruta absoluta a la raíz del espacio de trabajo actual. |
| `CLAUDE_PROJECT_DIR`  | Ruta absoluta a la raíz del espacio de trabajo. Un alias compatible con Claude Code de `GROK_WORKSPACE_ROOT`, definido para todos los hooks. |

Estas variables están **reservadas**. Cualquier valor que intentes definir para ellas mediante el campo `env` en el JSON de tu hook se elimina al cargar (se registra una advertencia), y el ejecutor siempre inyecta los valores reales al crear el proceso.

#### Variables de los hooks de plugins

Cuando un hook procede de un plugin, Crok inyecta además las siguientes variables:

| Variable             | Descripción |
|----------------------|-------------|
| `GROK_PLUGIN_ROOT`   | Ruta absoluta al directorio instalado del plugin. |
| `GROK_PLUGIN_DATA`   | Ruta absoluta al directorio de datos escribible del plugin (para guardar el estado del plugin, cachés, etc.). |

Estos valores los proporciona el sistema de plugins. Para las cuatro claves relacionadas con plugins (`GROK_PLUGIN_ROOT`, `GROK_PLUGIN_DATA` y sus alias de Claude), el adaptador de plugins garantiza que los valores oficiales del plugin siempre prevalezcan sobre cualquier valor declarado por el usuario en el mapa `env` del hook.

#### Variables de entorno definidas por el usuario

Puedes aportar variables de entorno adicionales a un handler de hook concreto mediante el campo `env`:

```json
{
  "type": "command",
  "command": "bin/my-hook.sh",
  "env": {
    "MY_SECRET": "value",
    "LOG_LEVEL": "debug"
  }
}
```

Estas variables se pasan al proceso del hook, pero no pueden anular las variables reservadas del ejecutor o del plugin indicadas arriba.

#### Usar variables en los campos `command` y `url`

Tanto `command` como `url` admiten la expansión `${VAR}` y `$VAR`. En Windows PowerShell, las referencias `$VAR` conocidas se reescriben a `$env:VAR` para que lean el entorno hijo. Consulta la referencia de hooks personalizados para ver la expansión en tiempo de carga frente a la de ejecución, el orden de búsqueda del mapa `env` y los modificadores de expansión de parámetros (p. ej. `${VAR:-default}`).

---

## Hooks HTTP

En lugar de un script local, llama a un endpoint remoto:

```json
{ "type": "http", "url": "https://hooks.example.com/grok-event", "timeout": 15 }
```

El envoltorio completo del evento se envía por POST como JSON.

---

## Gestionar los hooks en la TUI

### La pestaña Hooks

Pulsa `Ctrl+L` en terminales que no son de la familia de VS Code para abrir el modal de Extensiones (pestaña Plugins), o ejecuta `/hooks` (cualquier terminal; obligatorio en la familia de VS Code, donde `Ctrl+L` es interjectar) para abrirlo en la pestaña Hooks. En la pestaña **Hooks**:

| Tecla | Acción |
|-----|--------|
| `r` | Recargar todos los hooks desde el disco |
| `a` | Añadir un hook personalizado por ruta |
| `x` | Eliminar el origen de hooks seleccionado (pide confirmación; pulsa `y` en minúscula para confirmar) |
| `Space` | Activar o desactivar el hook seleccionado |
| `f` | Recorrer el filtro de estado (Todos / Activados / Desactivados) |

Los hooks se agrupan por origen: **Global**, **Proyecto**, **Plugin** y **Personalizado**.

Cada hook muestra:
- El **evento** que lo dispara
- El **comando** o la **URL** que se ejecuta
- La duración del **timeout**
- El **estado**: activado o `[disabled]`

### Comandos de barra

```
/hooks-list           # Show hooks loaded in this session
/hooks-trust          # Trust this project for hook execution
/hooks-add <path>     # Add a custom hook file or directory
/hooks-remove <path>  # Remove a custom hook
/hooks-untrust        # Revoke trust for this project
```

En el pager de la TUI, los comandos individuales `/hooks-*` no aparecen en la lista de comandos de barra. El modal `/hooks` cubre listar, añadir, eliminar y activar o desactivar hooks; la confianza del proyecto se gestiona mediante `/hooks-trust` (o la acción Trust del modal), que escribe en el almacén unificado de confianza de carpetas descrito arriba.

### Activar o desactivar cada hook

Activa o desactiva un hook individual en tiempo de ejecución pulsando `Space` en la pestaña Hooks. El cambio se aplica de inmediato, sin reiniciar la sesión.

### Recarga a mitad de sesión

Pulsa `r` en la pestaña Hooks para recargar todos los hooks desde el disco. Crok vuelve a leer todos los orígenes de hooks, así que esto recoge los cambios que hayas hecho en los archivos de hooks durante la sesión.

---

## Hooks en la fila de estado y en el scrollback

Los hooks son silenciosos salvo que retengan el turno o cambien su rumbo:

- Mientras el turno está bloqueado por un lote de hooks (una puerta `PreToolUse` antes de una herramienta, la puerta de `UserPromptSubmit`, una puerta de `Stop`), la fila de estado muestra `Running pre_tool_use hook…` (o `Running 3 stop hooks…`) una vez que el lote lleva ejecutándose unos 300 ms. El temporizador cuenta desde que empezó el lote, así que un hook lento muestra su espera completa; uno rápido nunca llega a mostrarse.
- Un hook que se ejecutó y permitió no deja rastro. Su stdout no se muestra.
- Un hook que deniega una llamada a una herramienta, bloquea un prompt, o detiene o continúa al agente genera una línea de anotación con el motivo. Los hooks de `~/.crok`, de proyecto y de archivos de plugins se nombran; los hooks de la configuración gestionada aparecen como «a managed policy hook».
- Un hook que falla (salida distinta de cero, timeout, cuelgue, salida mal formada) genera una línea: `<event> hook (<name>) failed, ignored: <reason>`, donde el motivo es el código de salida con la primera línea de stderr, o el timeout. «Ignored» es literal: los fallos son en abierto, así que la llamada a la herramienta o el turno continúa como si el hook hubiera permitido.

Las líneas de denegación y de fallo llevan la misma viñeta que las filas de herramientas, de modo que se leen como parte de la llamada a la herramienta que tienen encima.

Estas líneas aparecen solo cuando la interfaz de plugins está activada (el valor por defecto).

---

## Ejemplo: protección de shell segura

Bloquea los comandos de shell peligrosos:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "bin/safe-shell.sh", "timeout": 5 }
        ]
      }
    ]
  }
}
```

Donde `bin/safe-shell.sh` es:

```bash
#!/bin/sh
INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.toolInput.command // empty')

# Block destructive patterns
if echo "$CMD" | grep -qE '(rm -rf /|mkfs|dd if=|:(){ :|& };:)'; then
  echo '{"decision": "deny", "reason": "Blocked potentially destructive command"}' 
  exit 2
fi

echo '{"decision": "allow"}'
```

---

## Notas de seguridad

- Los hooks globales (`~/.crok/hooks/`) se ejecutan con los permisos de tu usuario; trátalos como scripts de shell.
- Los hooks de proyecto requieren confianza de carpeta (`/hooks-trust` o `--trust`, la misma puerta que los MCP/LSP locales del repo) para evitar ataques a la cadena de suministro desde repos maliciosos.
- Los hooks HTTP envían datos de la sesión; usa solo endpoints de confianza.
- Un hook `PostToolUse` decide lo que lee el modelo en esa llamada a la herramienta (puede añadir instrucciones o reemplazar la salida por completo), así que confía en uno como confías en una puerta `PreToolUse`. El scrollback y la transcripción conservan la salida real, de modo que un reemplazo siempre te resulta visible.

---

## Buenas prácticas

1. **Mantén los hooks rápidos**: los hooks de larga duración bloquean la interfaz. Usa procesos en segundo plano (`&`) o async siempre que sea posible.
2. **Usa un `deny` explícito para bloquear**: los hooks fallan en abierto ante cualquier error, así que un hook que se cuelgue no bloqueará la herramienta. Para imponer una política, tu hook debe ejecutarse hasta completarse y emitir `{"decision":"deny","reason":"..."}` por stdout. Gestiona siempre los errores dentro de tu script para que pueda devolver una decisión explícita.
3. **Usa rutas absolutas o relativas al archivo del hook**: los scripts en `bin/` junto al archivo JSON son portables.
4. **Pruébalo con el modal**: pulsa `Ctrl+L` (fuera de la familia de VS Code) o ejecuta `/hooks` para verificar que los hooks están cargados y coinciden antes de confiar en ellos.
5. **Pon bajo control de versiones los hooks del proyecto**: haz commit de `.grok/hooks/` (pero nunca de secretos).

---

## Solución de problemas

- **¿El hook no se ejecuta?** Pulsa `Ctrl+L` fuera de la familia de VS Code (o ejecuta `/hooks` en cualquier sitio) para ver si está cargado y coincide.
- **¿Se ignoran los hooks del proyecto?** Puede que la carpeta no sea de confianza. Ejecuta `/hooks-trust` (o vuelve a lanzar con `--trust`).
- **¿No se encuentra el script?** Comprueba que la ruta sea relativa al archivo `.json` y que sea ejecutable (`chmod +x`).
- **¿Quieres ver los errores?** Captura los logs iniciando con `RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok` y luego revisa `/tmp/crok.log`.
