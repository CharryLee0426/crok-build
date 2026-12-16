# Modo agente (ACP) e integración con IDE

El modo agente ejecuta Crok como un servidor de larga duración con el que los clientes hablan mediante [ACP](https://agentclientprotocol.com) (JSON-RPC). Úsalo desde IDEs, SDKs, arneses de evaluación y apps personalizadas. Para un prompt único que imprime el resultado y termina, usa `crok -p` en su lugar ([modo headless](14-headless-mode.md)).

---

## Automatización y SDKs

Para scripts, CI, evaluaciones y servidores de agentes, empieza con aprobar siempre para que las herramientas se ejecuten sin solicitudes de permiso interactivas. Las reglas de denegación y los hooks siguen aplicándose.

```bash
# stdio (local process / many SDKs)
crok agent --always-approve stdio

# WebSocket server
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

También puedes activar aprobar siempre por sesión en `session/new`:

```json
{
  "cwd": "/path/to/project",
  "mcpServers": [],
  "_meta": { "yoloMode": true }
}
```

Los usuarios de la TUI interactiva suelen dejar el modo de preguntar por defecto (o usar auto). Consulta [Permisos y seguridad](22-permissions-and-safety.md).

---

## ¿Qué es ACP?

El [Agent Client Protocol (ACP)](https://agentclientprotocol.com) define cómo los clientes hablan con los agentes de programación mediante JSON-RPC. Con Crok cubre:

- Sesiones (crear, cargar, retomar)
- Prompts y respuestas en streaming
- Actualizaciones de llamadas a herramientas
- Flujos de razonamiento / pensamiento
- Solicitudes de permiso cuando la sesión no está en aprobar siempre

---

## Transporte stdio

stdio es la vía de integración local más habitual. El agente habla JSON-RPC por stdin y stdout:

```bash
crok agent --always-approve stdio
```

Clientes típicos: extensiones de IDE (Zed, Neovim, Emacs), herramientas personalizadas y SDKs de ACP.

### Opciones

Las opciones del agente se aplican a todos los transportes (`stdio`, `serve`, `headless`, `leader`). Van después de `agent` y antes del nombre del modo. Las opciones específicas de cada modo van después del modo (por ejemplo `serve --bind`).

```bash
crok agent --always-approve --model grok-4.6 stdio
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

| Opción | Descripción |
| ---- | ----------- |
| `-m, --model <MODEL>` | ID del modelo (por ejemplo `grok-4.6`). |
| `--always-approve` | Se ejecuta sin solicitudes interactivas de permiso de herramientas. Alias: `--yolo`. |
| `--reauth` | Autentica antes de que arranque el agente. |
| `--agent-profile <PATH>` | Carga un perfil de agente desde un archivo. |
| `--leader` / `--no-leader` | Se conecta a un proceso líder compartido, o fuerza un agente local. Cuando se solicita un perfil de sandbox distinto de `off`, el modo líder se rechaza para que las herramientas se queden en el proceso (consulta [Modo sandbox](18-sandbox.md)). |

---

## Modo servidor

```bash
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

Los clientes se conectan por WebSocket y se autentican con el token secreto. Si omites `--secret`, el agente imprime un token generado al arrancar, o define `CROK_AGENT_SECRET`. El proceso conserva el estado entre reconexiones de clientes. Los permisos son los mismos que en otros puntos de entrada; consulta [Permisos y seguridad](22-permissions-and-safety.md).

Es un servidor que ejecutas tú mismo: los sandboxes en la nube alojados de Crok no ejecutan `crok agent serve`.

---

## Relé WebSocket

Para llegar al agente por internet, conecta el agente a un relé y apunta los navegadores al mismo relé:

```bash
crok agent --always-approve headless --grok-ws-url wss://your-relay.example.com/ws
```

---

## Conceptos básicos del protocolo ACP

La comunicación sigue el formato JSON-RPC 2.0. Un ciclo de vida típico de una sesión:

1. **Inicializar** -- el cliente envía `initialize` con sus capacidades
2. **Crear sesión** -- el cliente envía `session/new` con el directorio de trabajo
3. **Enviar prompts** -- el cliente envía `session/prompt` con los mensajes del usuario
4. **Recibir actualizaciones** -- el agente envía notificaciones `session/update` con el contenido en streaming
5. **Gestionar permisos** -- el agente puede solicitar aprobación para ejecutar una herramienta (o permitir o denegar según el modo de permisos)

### Arquitectura

```
+------------------------------------------+
|           ACP Client                     |
|  (IDE, Editor, Custom Application)       |
+-------------------+----------------------+
                    | JSON-RPC over stdio
+-------------------v----------------------+
|           crok agent stdio               |
|                                          |
|  +---------+  +---------+  +---------+   |
|  | Session |  |  Tools  |  |   MCP   |   |
|  | Manager |  | Registry|  | Servers |   |
|  +---------+  +---------+  +---------+   |
+------------------------------------------+
```

---

## Actualizaciones en streaming

ACP transmite eventos estructurados. Cada notificación `session/update` lleva un campo `sessionUpdate` que identifica el tipo de actualización:

| Valor de `sessionUpdate` | Descripción                                            |
| --------------------- | ----------------------------------------------------- |
| `agent_message_chunk` | Un fragmento del texto de la respuesta del agente.    |
| `agent_thought_chunk` | Un fragmento del razonamiento interno del agente.     |
| `tool_call`           | Una nueva invocación de herramienta (título, tipo, estado, entrada). |
| `tool_call_update`    | Una actualización de estado o resultado de una llamada a herramienta en curso. |
| `plan`                | El plan de ejecución del agente.                      |

Cada actualización indica su tipo, de modo que un cliente puede mostrar paneles distintos para el razonamiento, las llamadas a herramientas y el texto de la respuesta.

---

## Métodos de extensión

Además del protocolo ACP base, Crok define métodos de extensión bajo el prefijo `x.ai/` para funciones que el protocolo base no tiene. Cubren:

| Categoría                  | Prefijo              | Ejemplos                                         |
| -------------------------- | -------------------- | ------------------------------------------------ |
| **Sistema de archivos**    | `x.ai/fs/*`          | `list`, `exists`, `read_file`, `write_file`      |
| **Git**                    | `x.ai/git/*`         | `status`, `stage`, `commit`, `diffs`, `discard`  |
| **Git Worktree**           | `x.ai/git/worktree/*`| `create`, `remove`, `apply`, `list`, `gc`        |
| **Búsqueda**               | `x.ai/search/*`      | `fuzzy/open`, `fuzzy/change`, `content`          |
| **Terminal**               | `x.ai/terminal/*`    | `create`, `kill`, `output`, `wait_for_exit`      |
| **Gestión de sesiones**    | `x.ai/session/*`     | `fork`, `resolve_local_for_worktree_resume`      |
| **Conversación e historial** | `x.ai/*`           | `prompt_history`, `rewind/*`, `compact_conversation` |
| **Autenticación**          | `x.ai/auth/*`        | `get_url`, `submit_code`                         |
| **Feedback y telemetría**  | `x.ai/*`             | `feedback`, `telemetry/*`                        |

Las tablas muestran métodos representativos de cada categoría. El conjunto `x.ai/*` es específico de este arnés y puede ampliarse entre versiones, así que no lo consideres exhaustivo y descubre los métodos disponibles en la respuesta `initialize` del agente.

### Notificaciones (del agente al cliente)

El agente envía notificaciones push a los clientes para actualizaciones en tiempo real:

| Notificación               | Descripción                          |
| -------------------------- | ------------------------------------ |
| `x.ai/search/fuzzy/status` | Actualización de los resultados de la búsqueda difusa |
| `x.ai/git/worktree/status` | Progreso de la creación del worktree |
| `x.ai/fs_notify`           | Notificación de cambios en el sistema de archivos |
| `x.ai/fs/index`            | Actualización completa del índice de archivos |
| `x.ai/fs/index/delta`      | Actualización incremental del índice de archivos |
| `x.ai/session_notification`| Actualizaciones específicas de la sesión (revisión de diffs, estado de reintentos, autocompactación) |
| `x.ai/session/update`      | Actualización de la sesión (llamadas a herramientas, contenido) |

---

## Opciones de configuración de la sesión

Las respuestas de `session/new` y `session/load` incluyen una lista tipada `configOptions` (ACP estándar, no una extensión `x.ai/`). Cambia una opción en vivo con `session/set_config_option`.

| `configId` | Categoría | Efecto |
|------------|----------|--------|
| `model` | `model` | Cambia el modelo de la sesión (`allowed_models`, enrutamiento del gateway de chat). El valor debe ser un id de tipo cadena. |
| `reasoning_effort` | `thought_level` | Aplica el esfuerzo al modelo actual sin cambiar de modelo (sin reescribir el prompt, sin la puerta de `allowed_models`). El valor debe ser un id de tipo cadena (`minimal`, `low`, `medium`, `high`, `xhigh`). Se descarta con una advertencia cuando el modelo no anuncia `supportsReasoningEffort`. |

```json
{
  "sessionId": "…",
  "configId": "reasoning_effort",
  "value": { "value": "high" }
}
```

La respuesta es la lista de opciones **completa y actualizada**. Una notificación de sesión `config_option_update` la refleja a todos los clientes suscritos. En el modo líder, el proxy intercepta `configId: model` para que el `default_model` de cada cliente se mantenga sincronizado. Los valores booleanos se rechazan; exponer opciones booleanas todavía no está implementado.

---

## Opciones `_meta` de la sesión

Campos opcionales de `session/new`:

| Campo | Descripción |
| ----- | ----------- |
| `rules` | Reglas adicionales que se añaden al prompt del sistema. |
| `systemPromptOverride` | Prompt del sistema de reemplazo. |
| `agentProfile` | Nombre del perfil de agente u objeto JSON. |
| `yoloMode` | Cuando es `true`, aprobar siempre para esta sesión. |
| `autoMode` | Cuando es `true`, modo de permisos automático para esta sesión. Queda anulado cuando aprobar siempre ya está activo. |

```json
{
  "cwd": "/path/to/project",
  "mcpServers": [],
  "_meta": { "yoloMode": true }
}
```

---

## SDKs de ACP

Hay bibliotecas SDK oficiales para varios lenguajes:

| Lenguaje   | Paquete                                                                                  |
| ---------- | ---------------------------------------------------------------------------------------- |
| TypeScript | [`@agentclientprotocol/sdk`](https://www.npmjs.com/package/@agentclientprotocol/sdk)     |
| Rust       | [`agent-client-protocol`](https://crates.io/crates/agent-client-protocol)                |
| Python     | [`agent-client-protocol-python`](https://github.com/PsiACE/agent-client-protocol-python) |
| Go         | [`acp-go-sdk`](https://github.com/coder/acp-go-sdk)                                     |
| Kotlin     | [`acp`](https://github.com/agentclientprotocol/kotlin-sdk)                               |

---

## Clientes compatibles

| Cliente                                                  | Estado      |
| -------------------------------------------------------- | ----------- |
| [Zed](https://zed.dev/docs/ai/external-agents)           | Compatible  |
| [Neovim](https://neovim.io) (CodeCompanion, avante.nvim) | Compatible  |
| [Emacs](https://github.com/xenodium/agent-shell)         | Compatible  |
| [marimo notebook](https://github.com/marimo-team/marimo) | Compatible  |
| JetBrains                                                | Próximamente |

---

## Ejemplo de integración: un cliente ACP en TypeScript

```typescript
import { spawn, ChildProcess } from "child_process";
import * as readline from "readline";

class CrokACPChat {
  private proc!: ChildProcess;
  private sessionId!: string;
  private rl!: readline.Interface;

  constructor(private cwd = ".") {}

  async init() {
    this.proc = spawn("crok", ["agent", "--always-approve", "stdio"]);
    this.rl = readline.createInterface({ input: this.proc.stdout! });

    await this.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: true, writeTextFile: true },
        terminal: true,
      },
    });

    const { sessionId } = await this.request("session/new", {
      cwd: this.cwd,
      mcpServers: [],
      _meta: { yoloMode: true },
    });
    this.sessionId = sessionId;
    return this;
  }

  private async request(method: string, params: any): Promise<any> {
    return new Promise((resolve) => {
      const msg = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
      this.proc.stdin!.write(msg + "\n");

      this.rl.once("line", (line) => {
        resolve(JSON.parse(line).result || {});
      });
    });
  }

  async *streamPrompt(text: string) {
    const msg = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "session/prompt",
      params: {
        sessionId: this.sessionId,
        prompt: [{ type: "text", text }],
      },
    });
    this.proc.stdin!.write(msg + "\n");

    for await (const line of this.rl) {
      const data = JSON.parse(line);

      if (data.method === "session/update") {
        const update = data.params.update;
        yield update; // { sessionUpdate, content, title, ... }
      } else if (data.result) {
        break; // Final response
      }
    }
  }
}

// Usage
const client = await new CrokACPChat(".").init();

for await (const update of client.streamPrompt("List the files in this project")) {
  switch (update.sessionUpdate) {
    case "agent_message_chunk":
      process.stdout.write(update.content?.text || "");
      break;
    case "agent_thought_chunk":
      console.log(`\n[Thinking: ${update.content?.text}]`);
      break;
    case "tool_call":
      console.log(`\n[Tool: ${update.title}]`);
      break;
  }
}
```

---

## Recursos

- [Especificación de ACP](https://agentclientprotocol.com/protocol/prompt-turn)
- [Introducción al protocolo](https://agentclientprotocol.com/overview/introduction)
