# Configuración

Crok lee los ajustes de archivos de configuración, variables de entorno y flags de la CLI. Esta página cubre las opciones habituales. La lista de campos de `config.toml`, `managed_config.toml` y `requirements.toml` está en [26-config-reference.md](26-config-reference.md) (se extrae a `~/.crok/docs/user-guide/` al iniciar).

---

## Precedencia

Los ajustes se resuelven de mayor a menor prioridad:

1. **Flags de la CLI** (p. ej. `--yolo`, `--model`, `--sandbox`)
2. **Variables de entorno** (p. ej. `XAI_API_KEY`, `CROK_MEMORY`)
3. **`requirements.toml` / MDM** (impuesto por la organización; limita todas las capas de configuración inferiores, incluida la superposición)
4. **Superposición `CROK_CONFIG` / `CROK_CONFIG_PATH`** (por encima de `config.toml` y de la gestionada, por debajo de `requirements.toml` / MDM)
5. **config.toml** (`~/.crok/config.toml`)
6. **`managed_config.toml`** (valores por defecto desplegados por la organización; por debajo de `config.toml`)
7. **Valores por defecto integrados**

Dentro del nivel de los archivos de configuración, las capas se combinan de la más baja a la más alta: `managed_config.toml` → `config.toml` → superposición `CROK_CONFIG` → `requirements.toml` / MDM. Así, `requirements.toml` y MDM limitan **tanto** tu `config.toml` como la superposición.

`CROK_CONFIG` / `CROK_CONFIG_PATH` (nivel 4) son **superposiciones** de configuración: una capa de configuración combinada, no variables de entorno de ajuste directo como `XAI_API_KEY` (nivel 2). Definen claves de configuración (sujetas a la lista de permitidos de más abajo), así que léelas como parte del nivel de los archivos de configuración y no del de las variables de entorno.

### Inyectar configuración con `CROK_CONFIG`

Un arnés o un cliente ACP que lance `crok agent stdio` puede inyectar ajustes sin escribir un `config.toml` ni reubicar `$CROK_HOME`:

- **`CROK_CONFIG`**: una superposición con un objeto JSON en línea.
- **`CROK_CONFIG_PATH`**: una superposición *adicional* en forma de archivo (no sustituye a `config.toml`), un archivo JSON o TOML que se lee según su extensión (`.json` → JSON, si no TOML). `CROK_CONFIG` gana si ambas están definidas. Un `CROK_CONFIG` vacío se trata como no definido, y uno mal formado registra una advertencia y recurre a `CROK_CONFIG_PATH`.

La superposición se **combina en profundidad** sobre tu `config.toml` (solo sobrescribe las claves que define), se coloca por encima de las capas de usuario/gestionada pero **por debajo** de `requirements.toml` / MDM, de modo que una fijación empresarial siga ganando. Un blob mal formado se ignora con una advertencia. Esto replica `CODEX_CONFIG` del adaptador `codex-acp` (un objeto JSON combinado en la configuración de la sesión); Crok es nativo de ACP, así que la superposición vive en el propio agente. Solo afecta a los ajustes leídos de la configuración combinada, y **no** es una vía de escalada de permisos. La superposición está confinada, con fallo en cerrado, a una **lista de permitidos** de ajustes blandos (`models`, un `toolset` acotado y un `shell_environment_policy` limitado a sus campos de filtro, que seleccionan entre nombres de entorno que el lanzador ya controla y no pueden inyectar un valor de entorno en los subprocesos de las herramientas); cualquier otra tabla se descarta en el punto de estrangulamiento, así que la superposición no puede lanzar comandos, definir la política de autenticación, redirigir el tráfico de red, elevar la confianza ni añadir una fuente de descubrimiento. Incluso en los ajustes permitidos, un conjunto concreto de puertas de seguridad leen las capas de disco en bruto y no la superposición. El rustdoc de `ConfigLayers::env_overlay` es la lista canónica de lo que la superposición puede y no puede alcanzar y de qué puertas la leen sin superposición. Usa `CROK_DEFAULT_SELECTED_PERMISSION` para el control de permisos en headless. Por ejemplo, para definir el esfuerzo de razonamiento por defecto:

```bash
CROK_CONFIG='{"models": {"default_reasoning_effort": "high"}}' crok agent stdio
```

---

## config.toml (configuración principal)

Ubicación: `~/.crok/config.toml`. Si el archivo no existe, Crok usa sus valores por defecto integrados, así que solo necesitas definir los valores que quieras sobrescribir.

### Ajustes generales

```toml
[cli]
auto_update = true                     # check for updates on launch

[agent]
# name = "crok-build"                  # default agent on interactive `crok` (no --plan / --agent-profile)
# definition = "/path/to/agent.md"     # path wins over name if both are set

[models]
default = "grok-4.5"                   # model used for new sessions
web_search = "grok-4.5"                # model used by the web_search tool
# Optional picker allowlist (globs on catalog key or model id). Empty = unrestricted.
# A signed policy pin replaces this list (model id only) and cannot be widened from here.
# allowed_models = ["grok-4.5", "grok-4*"]

# Defaults applied to every model; a per-model [model.<id>] value always wins.
# See "Custom Models" for the per-model overrides and full details.
extra_headers = { "X-Request-Tags" = "team=example,env=prod" }
temperature = 0.7
top_p = 0.95
max_completion_tokens = 8192
max_retries = 8
inference_idle_timeout_secs = 600
subagent_rate_limit_max_attempts = 8
stream_tool_calls = true

[ui]
simple_mode = true                     # readline-style prompt editing (default); false = vim editing in the prompt
vim_mode = false                       # vim-style scrollback navigation keys (default: false)
max_thoughts_width = 120               # max column width for reasoning display
default_selected_permission = "always_allow_all_sessions" # preselected row on the FIRST approval prompt
remember_tool_approvals = true         # show per-command "Always allow" options on permission prompts;
                                       # grants are remembered per project (default: true); see 22-permissions-and-safety.md
show_thinking_blocks = true            # show agent thinking blocks in the TUI (default: true)
group_tool_verbs = true                # fold runs of read/search/list tool calls and subagent rows
                                       # — and finished thoughts among them — into one row (default: true)
collapsed_edit_blocks = false          # show edits as one-line +N/-M diffstat summaries and merge
                                       # back-to-back same-file edits into one row, expand for the
                                       # diffs (default: false)
page_flip_on_send = true               # pin a just-sent prompt at the top of the viewport so the
                                       # response starts on a fresh page (default: true); set false
                                       # so sending never moves the scroll position
follow_up_behavior = "queue"           # mid-turn follow-ups: "queue" (wait for turn end; default) or
                                       # "steer" (plain Enter still queues visibly, then injects at the
                                       # next tool/model safe gap). See Keyboard Shortcuts → Mid-turn.
screen_mode = "fullscreen"             # default render mode: "fullscreen" | "minimal"
                                       # (unset → fullscreen); set via /settings → Default screen mode
ui_language = "auto"                   # interface language: "auto" | "en" | "zh-Hans" | "ja" |
                                       # "es" | "fr" | "de" (unset/auto follows the process locale);
                                       # shared with Crok Desktop via /settings → Interface language;
                                       # a running terminal or desktop app follows a change made in
                                       # the other within a few seconds

[features]
telemetry = false                      # anonymous usage telemetry
feedback = true                        # feedback system (default: true)
feedback_prompt = true                 # ask /good, /not-so-well or /dont-show-again after a turn (default: true)
lsp_tools = false                      # expose the lsp tool
codebase_indexing = true               # code graph indexing (default: true)
two_pass_compaction = true             # prefire two-pass compaction (default: true)
remote_fetch = true                    # allow optional online model-catalog fetches (default: true;
                                       # set false for firewalled/air-gapped deployments; background
                                       # managed-config sync has its own switch: managed_config)
browser_use = false                    # the browser tool (default: false; see Browser and Computer Use)
computer_use = false                   # the computer tool, macOS only (default: false)
phone_use = true                       # the phone tool: iPhone via iPhone Mirroring, Android via adb
                                       # (default: true; see Phone Use)
agent_observability = true             # report model calls to Grafana Agent Observability (the built-in
                                       # destination, or ~/.crok/agento11y.env); applies while running (default: true)

[session]
auto_compact_threshold_percent = 85    # auto-compact at this % of context window (default: 85)
load_envrc = true                      # load .envrc environment variables

[tools]
respect_gitignore = false              # default: false; set true to make every tool skip gitignored files

# Optional caps on parallel media generation in a single model step.
# Per tool name. First 2×-or-more burst: discard that step and retry once.
# Any other over-cap (including a second 2× burst) keeps the first K.
# Defaults: image 8, video 4.
# Env vars CROK_MAX_PARALLEL_IMAGE_GEN_CALLS / CROK_MAX_PARALLEL_VIDEO_GEN_CALLS
# override these values (see environment-variables doc).
# [tools.media_gen]
# max_parallel_image_gen_calls = 8
# max_parallel_video_gen_calls = 4
```

### Agente por defecto

`crok` interactivo usa `[agent]` en `config.toml` cuando no pasas `--plan`, `--ask-user` ni `--agent-profile`:

```toml
[agent]
name = "my-custom-agent"
# definition = "/path/to/agent.md"   # path wins over name
```

`definition` es un archivo markdown con frontmatter YAML. `name` es un agente integrado o descubierto (`~/.crok/agents/`, `.grok/agents/`). Si falta el agente indicado por nombre, Crok usa `CROK_AGENT` y después el valor por defecto integrado. `--agent-profile`, `--plan` y `--ask-user` siguen sobrescribiendo esa sesión. Lista de campos: [26-config-reference.md](26-config-reference.md).

#### Modo de entrada

`[ui] simple_mode` controla cómo editas el texto en el **prompt**, el editor de entrada. No tiene nada que ver con cómo te mueves por el historial de desplazamiento; eso es [`vim_mode`](#vim-mode).

| Valor | Comportamiento |
|-------|----------------|
| `true` (por defecto) | **Edición Readline.** Entrada de texto simple al estilo readline. |
| `false` | **Edición Vim (experimental).** Edición modal al estilo Vim (modos normal e inserción). Cuando el prompt está vacío, empieza en modo normal con el foco en el historial de desplazamiento. |

Para cambiar el prompt a la edición al estilo Vim:

```toml
[ui]
simple_mode = false
```

También puedes cambiarlo desde el panel de ajustes (`/settings` → **Deshabilitar modo de entrada Vim**); Crok escribe tu elección en `[ui] simple_mode`. `simple_mode` y `vim_mode` son independientes: uno gobierna el editor del prompt y el otro la navegación por el historial de desplazamiento. Consulta [Atajos de teclado](03-keyboard-shortcuts.md) para ver la referencia completa de combinaciones.

#### Permiso seleccionado por defecto

Cuando el agente pide ejecutar un comando (o realizar otra acción con una herramienta), el menú de aprobación resalta una fila por defecto. `[ui] default_selected_permission` define cuál es esa fila en el **primer** aviso de una sesión.

| Valor | Fila preseleccionada |
|-------|----------------------|
| `always_allow_all_sessions` (por defecto) | La fila «Permitir siempre en todas las sesiones». |
| `allow_command_always` | La fila «Permitir siempre este comando». |
| `allow_once` | La fila «Sí» / permitir una vez. |
| `reject` | La fila de rechazar. |

```toml
[ui]
default_selected_permission = "allow_once"
```

Después de responder al primer aviso, el cursor se vuelve **persistente**: cada aviso posterior preselecciona lo que confirmaste por última vez (elige «No» una vez y los avisos siguientes empezarán en su fila de rechazar), y se mantiene entre avisos de edición / bash / MCP hasta que reinicies. Por eso este ajuste solo elige el punto de partida.

Los valores no distinguen mayúsculas; un valor no definido o no reconocido recurre a `always_allow_all_sessions`. La fila `allow_command_always` siempre está acotada a la acción concreta que se aprueba (comando / herramienta / dominio / sesión de edición), nunca es un permitir-todo global: para eso está `always_allow_all_sessions`. Ten en cuenta que las filas «Permitir siempre» por comando aparecen mientras `[ui] remember_tool_approvals` esté activado (el valor por defecto; defínelo en `false` para ocultarlas). Consulta [22-permissions-and-safety.md](22-permissions-and-safety.md).

También puedes sobrescribirlo con `CROK_DEFAULT_SELECTED_PERMISSION`, útil para ejecuciones headless o de prueba de agentes que no deben modificar `config.toml`. Precedencia: variable de entorno → `config.toml` → `always_allow_all_sessions`.

#### Modo Vim

`[ui] vim_mode` controla si las combinaciones al estilo Vim están activas en el panel del **historial de desplazamiento**. No afecta al prompt.

| Valor | Comportamiento |
|-------|----------------|
| `false` (por defecto) | Las teclas de letra sola y `Shift+letra` (`j`/`k`, `h`/`l`, `g`/`G`, `y`/`Y`, `o`/`O`, `r`, `x`, `e`/`E`, `H`/`L`, más `i`) se suprimen en el historial de desplazamiento: al pulsar una, el foco pasa al prompt y se escribe el carácter. Las flechas, `Tab`, `Space`, `PageUp`/`PageDown` y todos los atajos `Ctrl+letra` siguen navegando. `Esc` **no** es una tecla del historial de desplazamiento: nunca cancela un turno en curso (`Ctrl+C` sí), y en reposo sigue la política de limpiar / rebobinar (consulta [Atajos de teclado](03-keyboard-shortcuts.md#escape)). |
| `true` | Todas las combinaciones de desplazamiento al estilo Vim están activas, exactamente como se enumeran en [Atajos de teclado](03-keyboard-shortcuts.md). El comportamiento de Esc es el mismo con ambos valores. |

Actívalo o desactívalo en tiempo de ejecución con `/vim-mode`, o desde `/settings` → **Navegación de retroceso Vim**. Crok escribe el cambio en `[ui] vim_mode` de inmediato y lo aplica a todas las sesiones futuras del paginador, incluidos los agentes y subagentes nuevos del mismo proceso. No hay una sobrescritura por sesión: `config.toml` es la fuente de verdad en el próximo arranque. `vim_mode` es independiente de `simple_mode`.

#### Modo de pantalla

`[ui] screen_mode` es el **modo de renderizado por defecto** para los arranques normales de `crok`. Defínelo desde `/settings` → **Modo de pantalla predeterminado** (requiere reiniciar) o edita `config.toml` a mano: ambos escriben el archivo. Los flags de la CLI (`--minimal` / `--fullscreen`) y los comandos de barra (`/minimal` / `/fullscreen`) son de ámbito de sesión y **no** escriben esta clave; tras un cambio con un comando de barra, el comando inverso te devuelve solo para esa sesión.

| Valor | Comportamiento |
|-------|----------------|
| sin definir | Ajustes muestra **Pantalla completa**. No hay una preferencia persistente al arrancar: el `[terminal] minimal` heredado de `pager.toml` todavía puede forzar el modo mínimo, y las terminales que filtran informes del ratón (JediTerm/Windows) pueden abrir automáticamente el modo mínimo hasta que definas un valor explícito. Si no, la política de pantalla alternativa elige entre pantalla completa y en línea. |
| `"fullscreen"` | No mínimo persistente. Pantalla completa frente a en línea sigue dependiendo de la política de pantalla alternativa (`--no-alt-screen`, `[terminal] alt_screen`, autodetección de la terminal). |
| `"minimal"` | Modo mínimo persistente (nativo del historial de desplazamiento). |

Un flag de la CLI siempre gana al valor de la configuración en esa invocación.

#### Ajustar el prompt al inicio al enviar

Por defecto, al enviar un prompt este se desplaza al inicio del viewport para que la respuesta empiece en una página nueva. Define `[ui] page_flip_on_send = false` (o cambia **Ajustar prompt al inicio al enviar** en `/settings` → Apariencia) para no tocar la posición de desplazamiento al enviar. Surte efecto en el siguiente envío, sin reiniciar.

#### Desplazamiento

Cuatro ajustes de `[ui]` afinan el desplazamiento con la rueda del ratón y el trackpad. Todos se aplican de inmediato y se pueden editar desde el panel de ajustes (`/settings` → **Velocidad de desplazamiento** / **Dispositivo de desplazamiento** / **Líneas de desplazamiento** / **Invertir desplazamiento**).

| Clave | Valores (por defecto) | Comportamiento |
|-------|-----------------------|----------------|
| `scroll_speed` | `1`–`100` (`50`) | Multiplicador de velocidad para la rueda y el trackpad. `50` = 1.0x, `1` = 0.1x, `100` = 6.0x. |
| `scroll_mode` | `auto` \| `wheel` \| `trackpad` (`auto`) | La detección de rueda frente a trackpad es heurística (los eventos de desplazamiento de la terminal no llevan magnitud); fuerza uno cuando la autodetección interprete mal tu dispositivo, p. ej., un clic de la rueda que salta demasiado, o un trackpad que se siente a saltos. |
| `scroll_lines` | `1`–`10` (sin definir) | Líneas por paso de desplazamiento, aplicadas **tanto** a la rueda como al trackpad. Mientras no está definido, se aplica el perfil propio de cada terminal (p. ej., un conservador 1 línea/evento bajo tmux). Confirmar cualquier valor, incluso `3`, el número que muestra el panel de ajustes, pasa de forma permanente a esa sobrescritura explícita. |
| `invert_scroll` | `false` \| `true` (`false`) | Invierte la dirección del desplazamiento vertical (desplazamiento «natural»). |

```toml
[ui]
scroll_speed = 50
scroll_mode = "auto"     # auto | wheel | trackpad
invert_scroll = false
# scroll_lines is unset by default: the per-terminal profile stays in charge.
# scroll_lines = 3
```

Cada ajuste también tiene una sobrescritura mediante variable de entorno, que se aplica solo en la primera carga (de nuevo, útil para ejecuciones headless / de prueba): `CROK_SCROLL_SPEED`, `CROK_SCROLL_MODE`, `CROK_INVERT_SCROLL` (`1`/`true`/`0`/`false`) y `CROK_SCROLL_LINES`. Precedencia: variable de entorno → `config.toml` → valor por defecto. Los valores no reconocidos recurren al valor por defecto, y los números fuera de rango se ajustan al límite.

### Configuración de herramientas

```toml
[toolset.bash]
timeout_secs = 120.0                   # foreground command timeout in seconds (default: 120)
output_byte_limit = 20000              # max captured output in bytes (default: 20000)

[toolset.ask_user_question]
timeout_enabled = true                 # false = wait forever for answers (default: true)
timeout_secs = 1800                    # seconds to wait when enabled (default: 1800 / 30 min)

[toolset.web_fetch]
proxy_endpoint = "https://proxy.example.com"   # egress proxy URL
allowed_domains = ["docs.rs", "x.ai"]          # override the built-in allowlist
allow_local = false                            # true = allow localhost / 127.0.0.0/8 / ::1 only

[toolset.web_search]
# Restrict web_search to these domains (max 5). Mutually exclusive with excluded_domains.
allowed_domains = ["docs.x.ai", "arxiv.org"]
# ...or block these domains instead (leave allowed_domains unset):
# excluded_domains = ["reddit.com", "pinterest.com"]

[toolset.browser]                      # the browser tool, on with [features] browser_use
profile = "user"                       # "user": your own browser, signed in as you (default)
                                       # "crok": a browser with a profile of Crok's own
# executable = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
                                       # default: the first Chromium-based browser found
headless = false                       # true = no window (profile = "crok" only)
# profile_dir = "/Users/me/crok-browser"   # absolute path; "crok": its profile (default: $CROK_HOME/browser/profile)
                                       # "user": the browser's user data folder, when it is not the usual one
# allowed_domains = ["example.com"]    # hosts navigate may open, subdomains included (default: any)
blocked_domains = []                   # hosts navigate refuses, subdomains included
javascript = true                      # offer javascript_exec (asked about every time)
file_upload = true                     # offer file_upload, for files inside the working directory
```

`[toolset.browser]` se lee cuando empieza una sesión. Consulta [Navegador y Computer Use](28-browser-and-computer-use.md) para saber qué hacen las herramientas del navegador y del ordenador y cómo piden permiso.

`allow_local` está desactivado por defecto (SSRF con fallo en cerrado). Actívalo (o define `CROK_WEB_FETCH_ALLOW_LOCAL=1`) y `web_fetch` podrá llegar solo a hosts de loopback **explícitos**: los rangos privados, de enlace local y de metadatos de la nube siguen bloqueados. Resolución: TOML > entorno > desactivado por defecto.

`[toolset.web_search]` restringe los dominios de la herramienta `web_search`: la lista de permitidos/bloqueados bajo la que se ejecuta la propia búsqueda (no un posfiltro). `allowed_domains` y `excluded_domains` son **mutuamente excluyentes**; si defines ambos, gana la lista de permitidos y la de bloqueados se descarta con una advertencia. Una lista vacía o ausente no tiene límite. Esto se aplica tanto a la búsqueda alojada en el backend (modelos con búsqueda del lado del servidor) como a la alternativa del lado del cliente. Una política configurada es **autoritativa**: el modelo no puede eludirla; el `allowed_domains` por llamada del propio modelo se ignora siempre que hayas definido aquí `allowed_domains` o `excluded_domains` (así que una lista de bloqueados es un bloqueo real). La lista de permitidos por llamada del modelo solo se aplica cuando no has configurado nada. Resolución: requirements → `config.toml` del usuario → gestionada → valor por defecto (sin definir). La configuración se lee al iniciar la sesión, así que edítala antes de iniciar una sesión: los cambios no se aplican a mitad de sesión.

`[toolset.ask_user_question]` se respeta en **requirements.toml**, la **configuración gestionada** y tu **`config.toml`** de usuario. Precedencia: requirements → entorno (`CROK_ASK_USER_QUESTION_TIMEOUT_ENABLED` / `CROK_ASK_USER_QUESTION_TIMEOUT_SECS`) → configuración del usuario → gestionada → valores por defecto. Define `timeout_enabled = false` en tu configuración de usuario para desactivar para ti el tiempo de espera automático del cuestionario; `timeout_secs` debe ser un entero positivo. También puedes alternar `timeout_enabled` desde `/settings` → **Tiempo de espera de Ask-Question** (en Agente y aprobación); los cambios se aplican a las sesiones recién iniciadas.

### Autenticación

Consulta [Autenticación](02-authentication.md) para ver toda la información.

```toml
[auth]
auth_provider_command = "/usr/local/bin/my-auth-provider"
auth_provider_label = "Acme Corp"
auth_token_ttl = 3600

[grok_com_config.oidc]
issuer = "https://acme.okta.com"
client_id = "0oa1b2c3d4e5f6g7h8i9"
# scopes = ["openid", "profile", "email", "offline_access", "api:access"]
# audience = "https://api.acme.com"
```

### Modelos personalizados

Añade endpoints de modelos personalizados para usar proveedores alternativos o modelos autoalojados.

```toml
[model.my-model]
model = "model-id"                    # model identifier sent to API
base_url = "https://api.example.com/v1"  # OpenAI-compatible endpoint
name = "Display Name"                 # shown in model picker
description = "Model description"      # optional
api_key = "sk-..."                    # API key for this provider
env_key = "XAI_API_KEY"               # env var(s) holding the API key; string or array (first set, non-empty wins)
temperature = 0.7                     # sampling temperature (0.0-2.0)
top_p = 0.95                          # nucleus sampling parameter
max_completion_tokens = 8192          # max tokens per response
context_window = 128000               # context window size (for auto-compact)
query_params = { api-version = "2026-07-22" } # query params appended to every request URL
env_http_headers = { "X-Tenant" = "TENANT_TOKEN" }    # request headers from env vars, resolved at client build
```

Resolución de credenciales: `api_key` > `env_key` > token de la sesión iniciada > `XAI_API_KEY`. Consulta [Modelos personalizados](11-custom-models.md#request-query-parameters) para `query_params` y `env_http_headers`, y [Modo sandbox](18-sandbox.md#shell-environment-policy) para `[shell_environment_policy]`, que restringe las variables de entorno que heredan los subprocesos de las herramientas.

Para sobrescribir un modelo integrado, usa su nombre como clave de la sección y define solo los campos que necesites:

```toml
[model.grok-4.6]
api_key = "my-api-key"
```

### Servidores MCP

Configura integraciones de herramientas externas mediante el Model Context Protocol.

```toml
[mcp_servers.github]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-github"]
env = { GITHUB_PERSONAL_ACCESS_TOKEN = "ghp_xxx" }
enabled = true                        # enable/disable (default: true)
startup_timeout_sec = 30              # init timeout in seconds (default: 30)
tool_timeout_sec = 6000              # tool call timeout in seconds (default: 6000)
tool_timeouts = { create_issue = 120 }  # per-tool timeout overrides

[mcp_servers.postgres]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-postgres", "postgresql://user:pass@localhost/db"]

[mcp_servers.my-streamable-server]
url = "https://mcp.example.com/api/mcp"  # HTTP/SSE transport
headers = { "x-mcp-session-id" = "{{session_id}}" }
```

Los servidores remotos (HTTP/SSE) reciben por defecto una cabecera `User-Agent: grok-cli/<version>`; una
entrada `User-Agent` válida en `headers` la sobrescribe (los servidores de Figma reciben el
`grok-cli` a secas). Consulta [Servidores MCP](07-mcp-servers.md) para ver los detalles.

Los servidores MCP también se pueden definir por proyecto en `.grok/config.toml`. La configuración de ámbito de proyecto aporta `[mcp_servers]`, `[plugins]` y reglas de `[permission]`; todas las demás secciones se cargan solo desde `~/.crok/config.toml`.

Prioridad de `[mcp_servers]` y `[plugins]`: `.grok/config.toml` (directorio actual) > `<repo-root>/.grok/config.toml` > `~/.crok/config.toml`. Las reglas de `[permission]` no se sobrescriben por prioridad: se combinan entre todos los archivos con `deny` > `ask` > `allow` (consulta [22-permissions-and-safety.md](22-permissions-and-safety.md)).

### Memoria

Conserva el conocimiento entre sesiones. Actívala con `[memory] enabled = true` o
`CROK_MEMORY=1`; un `[memory] enabled = false` explícito la desactiva incluso cuando un
ajuste remoto gestionado la activa. Las notas registradas por versiones anteriores se
trasladan automáticamente. Consulta [13-memory.md](13-memory.md).

```toml
[memory]
enabled = true

[memory.session]
save_on_end = true                    # write metadata summary on session end

[memory.watcher]
enabled = true                        # watch memory files for external edits

[memory.search]
max_results = 6                       # default number of results
min_score = 0.7                       # minimum relevance score

[memory.initial_injection]
enabled = true                        # auto-inject memory on first turn
min_score = 0.9                       # score threshold for first-turn injection

[memory.embedding]
# model is unset by default, so retrieval uses full-text search only
dimensions = 1024                     # vector dimensions
```

### Subagentes

```toml
[subagents]
enabled = true
sampling_limit = 12                   # concurrent in-flight subagent sampling calls per process; defaults to max_concurrent (32) when unset (CROK_SUBAGENT_SAMPLING_LIMIT)

[subagents.toggle]
explore = true                        # enable/disable specific types
plan = false

[subagents.models]
explore = "grok-4.6"               # route to different models
```

Para fijar el modelo que usa un subagente, define su entrada en `[subagents.models]`.

### Modo goal y workflows en segundo plano

`/goal` tiene dos controladores, elegidos por el ajuste de workflows en segundo plano. Con los workflows activados, el motor de workflows propiedad del host evalúa las rondas y dirige la verificación de la finalización; con ellos desactivados, `/goal` recurre a la antigua herramienta `update_goal` orientada al modelo. Que `/goal` esté disponible o no es un interruptor aparte (el ajuste de la función goal).

Los workflows en segundo plano (la herramienta `workflow`, los scripts `.grok/workflows/*.rhai` con nombre, `/deep-research` y los lanzamientos de `/workflow`) están **activados por defecto**. Desactívalos con la configuración, el entorno o los ajustes remotos.

```toml
[workflows]
enabled = false                       # disable background workflows (or CROK_WORKFLOWS=0)
```

Los workflows de proyecto se descubren en `<repo-root>/.grok/workflows/`; los del usuario en `~/.crok/workflows/`. El descubrimiento y la invocación se basan en el `meta.name` del script, así que mantén cada nombre de archivo alineado con su `meta.name`. Los integrados ganan a los nombres de proyecto, y los nombres de proyecto ganan a los del usuario, así que mantén los nombres únicos entre ámbitos.

Cada lanzamiento recibe un identificador visible único por sesión, como `deep-research-2`. Ese identificador es lo que ves en el panel de `/workflow runs` y lo que pasas a `/workflow pause`, `resume` o `stop`: los ID internos de ejecución nunca aparecen en los comandos. Un identificador numerado no es un nombre de definición reutilizable, así que el panel desactiva **save** hasta que elijas un nuevo `meta.name` único y guardes tú mismo el script editado. Consulta [Comandos de barra](04-slash-commands.md) para ver ejemplos.

### Skills

```toml
[skills]
paths = ["~/my-team-skills"]          # additional directories to scan
ignore = ["~/my-team-skills/wip"]     # paths to exclude
disabled = ["wip-skill"]              # skill names to keep listed but inactive
```

### Compatibilidad con arneses

Controla la compatibilidad con proveedores para Cursor, Claude y Codex. Cada celda es `true` por defecto. Las celdas de sesión se quedan preparadas e inertes hasta que un escáner de sesiones ajenas las consuma, y cada herramienta necesita tanto su celda `sessions` como la skill `resume-claude`, `resume-codex` o `resume-cursor` correspondiente: si falta la skill, no hay ninguna E/S del sistema de archivos de sesiones ajenas.

```toml
[compat.cursor]
skills = true     # scan ~/.cursor/skills/ and <cwd>/.cursor/skills/
rules = true      # scan ~/.cursor/rules/ and <dir>/.cursor/rules/
agents = true     # scan ~/.cursor/ for named instruction files
mcps = true       # scan ~/.cursor/mcp.json and <cwd>/.cursor/mcp.json
hooks = true      # scan ~/.cursor/hooks.json and <cwd>/.cursor/hooks.json
sessions = true   # staged; no scanner consumer yet

[compat.claude]
skills = true     # scan ~/.claude/skills/ and <cwd>/.claude/skills/
rules = true      # scan ~/.claude/rules/ and <dir>/.claude/rules/
agents = true     # scan ~/.claude/ and <dir>/.claude/CLAUDE*.md
mcps = true       # scan ~/.claude.json for MCP servers
hooks = true      # scan ~/.claude/settings.json for hooks
sessions = true   # staged; no scanner consumer yet

[compat.codex]
sessions = true   # staged; no scanner consumer yet
```

Las celdas `skills`, `rules`, `agents`, `mcps` y `hooks` de Codex están reservadas y actualmente inertes: no activan el descubrimiento de `.codex`.

Para Claude y Cursor, `rules` y `agents` son independientes: desactivar los archivos de instrucciones con nombre no desactiva el directorio de reglas del usuario ni del proyecto, y desactivar las reglas no desactiva los archivos con nombre. La celda `agents` de Claude controla los archivos con nombre de nivel de usuario `~/.claude/` y los `<dir>/.claude/CLAUDE*.md` del proyecto; los genéricos de nivel superior `Claude.md`, `CLAUDE.md` y `CLAUDE.local.md` se siguen reconociendo. Las rutas de reglas del proyecto se escanean en cada directorio desde la raíz del repositorio hasta el actual.

Cada celda se puede definir mediante una variable de entorno o `config.toml`; consulta la referencia de variables de entorno para ver los nombres. Resolución: variable de entorno > config.toml > valor por defecto (activado).

`crok inspect` informa de las celdas que aún necesitan resolución al iniciar la sesión como `?` hasta que haya un valor disponible; las celdas con un valor explícito de entorno o TOML usan ese valor. Las entradas de descubrimiento afectadas informan `compatibilityStatus: "unresolved"` en el JSON y `[compat unresolved]` en la salida legible.

### Plugins

```toml
[plugins]
paths = ["~/my-plugins/custom-tools"]
disabled = ["user/a1b2c3d4/noisy-plugin"]
```

### Sugerencias

`[hints]` contiene pequeñas preferencias persistentes de la interfaz: respuestas recordadas y disposición de los modales. Crok las escribe por ti mientras usas la TUI, pero puedes editarlas o borrarlas a mano; quitar una clave restaura el valor por defecto.

`[hints]` se lee de la **combinación efectiva de configuración**, con la precedencia habitual: gestionada del sistema → `managed_config.toml` del usuario → `config.toml` del usuario → `requirements.toml` del usuario → `requirements.toml` del sistema, ganando las capas superiores. La TUI solo **escribe** estas claves en tu `~/.crok/config.toml` de usuario.

```toml
[hints]
memory_modal_fullscreen = false        # remember the memory modal fullscreen state
new_session_worktree_mode = "never"    # /new worktree prompt: "ask" | "always" | "never"
fork_worktree_mode = "ask"             # /fork worktree prompt: "ask" | "always" | "never"
```

| Clave | Tipo | Por defecto | Descripción |
|-------|------|-------------|-------------|
| `memory_modal_fullscreen` | bool | `false` | Recuerda si el modal de memoria se abrió por última vez a pantalla completa. |
| `new_session_worktree_mode` | string | `"never"` | Aviso de worktree para `/new`: `ask` muestra la ventana emergente, `always` crea un worktree, `never` lo omite. |
| `fork_worktree_mode` | string | `"ask"` | Aviso de worktree para `/fork`: `ask`, `always` o `never`. |

### Notificaciones

Lanza notificaciones de la terminal cuando el agente termina un turno o necesita aprobación. Usan protocolos nativos de la terminal (OSC 9, OSC 99, OSC 777 o BEL) y por defecto dependen del foco, así que solo se lanzan cuando no estás mirando la terminal.

```toml
[ui.notifications]
method = "auto"           # auto|osc9|osc99|osc777|bel|none
condition = "unfocused"   # unfocused|always|never
idle_threshold_secs = 3   # seconds unfocused before a notification fires
events = ["turn_complete", "approval_required"]
sleep_prevention = true   # prevent display sleep during agent turns
progress_bar = true       # show tab progress bar (OSC 9;4)

[ui.notifications.title]
enabled = true
items = ["action-required", "spinner", "activity", "session-name", "crok"]
```

| Opción | Tipo | Por defecto | Descripción |
|--------|------|-------------|-------------|
| `method` | string | `"auto"` | Protocolo de notificación. `auto` elige el mejor para tu terminal. |
| `condition` | string | `"unfocused"` | Cuándo notificar: `unfocused` (solo cuando la terminal perdió el foco), `always` o `never`. |
| `idle_threshold_secs` | integer | `3` | Segundos mínimos sin foco antes de que se lance una notificación. |
| `events` | array | `["turn_complete", "approval_required"]` | Eventos que activan notificaciones. Opciones: `turn_complete`, `approval_required`, `session_ready`, `task_complete`, `agent_error`. |
| `sleep_prevention` | bool | `true` | Mantiene la pantalla activa mientras el agente trabaja (macOS/Linux). |
| `progress_bar` | bool | `true` | Muestra un indicador de progreso en la pestaña de la terminal (OSC 9;4). |
| `title.enabled` | bool | `true` | Define el título de la terminal para que refleje el estado del agente. |
| `title.items` | array | (consulta arriba) | Elementos que se muestran en la barra de título. Opciones: `action-required`, `spinner`, `activity`, `session-name`, `cwd`, `model`, `turn-timer`, `crok`. |

#### Matriz de compatibilidad de terminales

| Terminal | Protocolo automático | Seguimiento del foco | Barra de progreso |
|----------|----------------------|----------------------|-------------------|
| iTerm2 | OSC 9 | Sí | Sí |
| Kitty | OSC 99 | Sí | No |
| Ghostty | OSC 777 | Sí | Sí |
| WezTerm | OSC 9 | Sí | Sí |
| Warp | OSC 9 | Sí | No |
| Alacritty | BEL | Sí | No |
| VS Code | BEL | Sí | No |
| Apple Terminal | BEL | No | No |
| VTE (GNOME Terminal) | OSC 777 | Sí | No |
| Crok Desktop | Ninguno (nativo) | N/D | N/D |
| Desconocida | BEL | No | No |

Con `method = "auto"`, Crok detecta la marca de la terminal y elige el mejor protocolo. Define `method` explícitamente para sobrescribirlo.

#### Hooks de notificación

Ejecuta tus propios comandos cuando se lancen eventos. Los hooks reciben `$GROK_EVENT`, `$GROK_MESSAGE` y `$GROK_SESSION_ID` en el entorno.

```toml
# macOS native notification
[[ui.notifications.hooks]]
command = "terminal-notifier -title 'Crok' -message '$GROK_MESSAGE'"
events = ["turn_complete", "approval_required"]
only_unfocused = true
timeout_secs = 10

# Push to ntfy server
[[ui.notifications.hooks]]
command = "curl -s -d '$GROK_MESSAGE' ntfy.sh/my-crok-alerts"
events = ["turn_complete"]
only_unfocused = true
timeout_secs = 10

# Play a sound
[[ui.notifications.hooks]]
command = "afplay /System/Library/Sounds/Glass.aiff"
events = ["turn_complete"]
only_unfocused = true
timeout_secs = 5
```

| Opción del hook | Tipo | Por defecto | Descripción |
|-----------------|------|-------------|-------------|
| `command` | string | (obligatorio) | Comando de shell que se ejecuta. |
| `events` | array | `[]` | Eventos que activan este hook (vacío = todos los eventos). |
| `only_unfocused` | bool | `true` | Se lanza solo cuando la terminal ha perdido el foco. |
| `timeout_secs` | integer | `10` | Mata el proceso del hook tras esta cantidad de segundos. |

#### Solución de problemas

Ejecuta `/doctor` en la sesión afectada. Muestra los problemas de notificaciones y de foco detectados, el archivo de configuración pertinente y los pasos para resolverlos. Un `method = "bel"` explícito se trata como intencionado. `method = "none"` desactiva los hallazgos de notificaciones y de foco.

**La prevención de suspensión no surte efecto:** en macOS, la prevención de suspensión usa `IOPMAssertionCreateWithName` mediante CoreFoundation; en Linux, `systemd-inhibit` (que debe estar en `$PATH`). Asegúrate de que la herramienta correspondiente esté disponible. La prevención solo está activa durante los turnos del agente y se libera automáticamente cuando el turno termina.

### Línea de estado

Una fila opcional en la parte inferior del paginador a pantalla completa, desactivada por defecto. Actívala con `[ui.status_line]`:

```toml
[ui.status_line]
type = "builtin"                # builtin | command | disabled
items = ["cwd", "model", "context"]
```

Las otras claves son `items` (qué segmentos integrados se muestran, en orden), `command`, `padding` y `refresh_interval` (en segundos; vuelve a ejecutar una fila `command` con un temporizador, de modo que una página de incidentes o un estado de CI llegue a una sesión inactiva). La [guía de la línea de estado](25-status-line.md) documenta todas ellas, junto con el contrato JSON que lee por stdin un script `command` y un script de ejemplo.

El modo mínimo no tiene fila de línea de estado; usa en su lugar el título de la pestaña de la terminal (consulta `title.items` en [Notificaciones](#notifications)).

### Atajos de teclado

Los atajos de teclado **no** son configurables: todas las combinaciones están integradas. Consulta [Atajos de teclado](03-keyboard-shortcuts.md) para ver la referencia completa.

### Telemetría

Son ajustes independientes (consulta [Monitorización del uso](24-monitoring-usage.md#related-settings)):

- **`[features] telemetry`** / `CROK_TELEMETRY_ENABLED`: el interruptor general de analítica de producto.
- **`[telemetry] trace_upload`** / `CROK_TELEMETRY_TRACE_UPLOAD`: trazas de sesión; sigue a la telemetría cuando no está definido.
- **`[telemetry] otel_*`** / `CROK_EXTERNAL_OTEL`: OTEL externo hacia tu propio colector (más abajo).

Cuando la telemetría está activada, las empresas que ejecutan su propio colector pueden redirigirla o desactivar partes en `[telemetry]`:

```toml
[telemetry]
events_url = "https://telemetry.your-company.com/events"  # send events to your own collector
events_api_key = "your-collector-token"                   # auth for your collector, if required
mixpanel_enabled = false                                  # disable Mixpanel product analytics
trace_upload = false                                      # disable session/trace uploads (inherits the telemetry toggle when unset)
```

Define esto solo para apuntar la telemetría a tu propia infraestructura o para desactivar partes. El endpoint y las credenciales integrados los gestiona Crok: déjalos sin definir para usar los valores por defecto.

La misma tabla `[telemetry]` también configura el **flujo externo de OpenTelemetry**, una aceptación explícita independiente (no requiere el interruptor de telemetría anterior) que envía un esquema de uso seleccionado y sin contenido a tu *propio* colector OTLP. La autenticación del colector viene de `OTEL_EXPORTER_OTLP_HEADERS` y nunca se guarda en disco. Consulta [Monitorización y uso](24-monitoring-usage.md) para ver el esquema completo, las variables de entorno y el modelo de privacidad.

```toml
[telemetry]
otel_enabled = true                                       # external OTEL master switch (= CROK_EXTERNAL_OTEL)
otel_metrics_exporter = "otlp"                            # otlp | console | none
otel_logs_exporter = "otlp"                               # otlp | console | none
otel_endpoint = "https://collector.corp.example:4318"     # OTLP base endpoint
otel_protocol = "http/protobuf"                           # http/protobuf | grpc
otel_certificate = "/etc/ssl/corp-ca.pem"                 # optional: trust private CA (path only)
otel_client_certificate = "/etc/ssl/client.crt"           # optional: mTLS client cert (path only)
otel_client_key = "/etc/ssl/client.key"                   # optional: mTLS client key (path only)
otel_log_user_prompts = false                             # content gate (admins pin via requirements)
otel_log_assistant_responses = false                      # unset follows prompts; pin false for prompts-only
otel_log_tool_details = true                              # metadata/preview; enterprise default on for SIEM join
otel_log_tool_content = false                             # full-body gate; independent of details — does not imply names/paths
```

Las claves `[telemetry] otel_*` enumeradas en un `requirements.toml` firmado **fijan** el valor sobre el
entorno del proceso (bloqueo del destino). `managed_config.toml` no lo hace. No hay una clave
`headers`: los tokens del colector permanecen en `OTEL_EXPORTER_OTLP_HEADERS`. Consulta
[Monitorización y uso](24-monitoring-usage.md).

### Fijación de versiones

Controla a qué versiones puede actualizarse automáticamente la CLI y qué versiones pueden ejecutarse. Defínelo
en `[cli]`, o en una capa gestionada para una política de toda la flota. Cada uno tiene una
sobrescritura por variable de entorno que solo puede endurecer el límite, para CI y pruebas.

> **Cambiado:** `minimum_version` ya no bloquea el arranque. Ahora es un suelo
> blando contra la degradación para el actualizador. Para un suelo estricto que impida que
> las versiones antiguas arranquen, usa `required_minimum_version`.

```toml
[cli]
minimum_version = "0.2.109"          # updater won't downgrade below this
maximum_version = "0.2.180"          # updater won't install above this
required_minimum_version = "0.2.100" # refuse to start below this
required_maximum_version = "0.2.200" # refuse to start above this
```

- `minimum_version` (`CROK_MINIMUM_VERSION`) es un suelo blando contra la degradación. El
  actualizador omite un destino por debajo de él y conserva la versión actual. Nunca bloquea el
  arranque.
- `maximum_version` (`CROK_MAXIMUM_VERSION`) es un techo blando. El actualizador limita
  su destino a él y nunca instala por encima.
- `required_minimum_version` (`CROK_REQUIRED_MINIMUM_VERSION`) y
  `required_maximum_version` (`CROK_REQUIRED_MAXIMUM_VERSION`) son límites estrictos. Si
  la versión en ejecución está fuera del rango, la CLI sale al arrancar e indica
  al usuario que instale una versión aprobada. `crok update` y `crok --version` siguen
  funcionando para que una instalación fuera de rango pueda recuperarse.
- Los límites se resuelven entre capas de configuración solo endureciendo: un suelo toma el
  valor más alto y un techo el más bajo, así que un límite gestionado no puede relajarse,
  y un límite de usuario o de entorno no puede cancelar un límite estricto gestionado. Un valor
  no válido se ignora para que una política errónea no pueda bloquear el arranque.
- Un `crok update --version X` explícito se permite por encima del techo, para recuperarse
  de una instalación demasiado nueva, y se rechaza por debajo del suelo estricto.

### Despliegue empresarial

Una configuración completa para uso empresarial:

```toml
[cli]
auto_update = false

[auth]
auth_provider_command = "/usr/local/bin/my-company-auth-provider"
auth_provider_label = "Acme Corp"
auth_token_ttl = 3600

[models]
default = "company-grok"

[model.company-grok]
model = "grok-4.6"
base_url = "https://grok-proxy.acme.com/"
name = "Grok 4.6 (Proxy)"
context_window = 128000

[features]
telemetry = false
```

---

## pager.toml (configuración de la apariencia)

Ubicación: `~/.crok/pager.toml`. Controla el aspecto y el comportamiento de la TUI. Los cambios se aplican al reiniciar.

### Terminal

```toml
[terminal]
alt_screen = "auto"                   # fullscreen mode: "auto", "always", "never"
```

- `auto` (por defecto): usa la pantalla alternativa cuando la terminal la admite.
- `always`: usa siempre la pantalla alternativa.
- `never`: se ejecuta en línea en el búfer de historial principal de la terminal.

### Animación

```toml
[animation]
fps = 30                              # animation frame rate (ticks per second)
wave_rows = 32                        # rows per wave cycle for accent animation
```

### Prompt

```toml
[prompt]
collapse_unfocused = true             # collapse prompt when scrollback is focused
mouse_hover = true                    # show hover highlight on the prompt widget
show_prefix = true                    # show the prompt prefix character
```

El modo compacto no se persiste aquí: contrólalo en tiempo de ejecución con `[ui] compact_mode` o con el comando `/compact-mode`.

### Historial de desplazamiento

```toml
[scrollback.layout]
outer_vpad = 1                        # vertical padding
outer_hpad_left = 2                   # left horizontal padding
outer_hpad_right = 2                  # right horizontal padding
block_pad_left = 2                    # padding inside block, left of content
block_pad_right = 2                   # padding inside block, right of content

[scrollback.scrollbar]
enabled = true                        # show scrollbar
gap_left = 0                          # gap between content and scrollbar
gap_right = 0                         # gap between scrollbar and screen edge

[scrollback.scroll]
margin = 0                            # minimum context lines above/below selection
min_page_fraction = 0                 # minimum scroll as % of viewport (0-100)
follow_indicator = "center"           # ▼/▲ scroll indicators: "center" or "none"
follow_auto_select = true             # auto-select latest entry in follow mode
follow_by_overscroll = true           # scrolling past bottom engages follow mode
anchor_on_fold = true                 # keep block position when folding
respect_manual_folds = true           # opt-in (default: false): keep manually folded blocks as-is during streaming/finish; expanding while following stops auto-scroll

[scrollback.display]
sticky_headers = true                 # pin user prompts as sticky headers
tab_width = 4                         # spaces per tab character
expandable_indicator = true           # show expand indicator on foldable entries
expandable_indicator_running = true   # show indicator on running entries
expandable_indicator_char = "›"       # character for the expand indicator (default: "›")
selection_buttons = false             # show copy/view buttons on selection
line_under_last_entry = false         # horizontal line below last entry
group_selection_split = true          # split selection box for expanded blocks
highlight_overlays_border = false     # highlight extends over selection box border
dim_accent = 0.5                      # dimming factor for collapsed accents (0.0-1.0)
```

`respect_manual_folds` está desactivado por defecto. Actívalo y un bloque que plegaste a mano queda fijado: las actualizaciones en streaming y los eventos de finalización (por ejemplo, que termine un bloque de pensamiento) no tocan su estado de plegado, y expandir un bloque mientras el modo de seguimiento sigue el contenido nuevo detiene el desplazamiento automático para que la vista se quede quieta. El seguimiento se reanuda con `Shift+G`, `j` en la última entrada, desplazándose más allá del final o enviando un prompt nuevo. `Shift+E` borra todas las fijaciones; `Ctrl+E` borra las fijaciones de los bloques de pensamiento.

### Configuración de bloques

```toml
[scrollback.blocks.edit]
indent = true                         # indent diff content
vpad = false                          # vertical padding
# expanded_by_default = true          # Unset follows Collapsed edit blocks. When that setting is on,
                                      # edits start collapsed even if this line is true.
dual_line_numbers = false             # two-column line numbers (old + new)
# line_summary = false                # show +N/-M in the collapsed header; unset follows the same flag
hunk_separator = "…"                  # separator between diff hunks (default: "…")

[scrollback.blocks.prompt]
vpad = true                           # vertical padding
show_prefix = true                    # show prompt prefix character
min_lines = 2                         # minimum content lines in sticky mode

[scrollback.blocks.thinking]
animate = true                        # animated accent while thinking
truncated_lines = 3                   # lines in truncated mode
```

### Plugins

```toml
disable_plugins = false               # hide hooks/plugins UI entirely
```

---

## Variables de entorno

Las principales. Consulta el README para ver la lista completa.

### Autenticación

| Variable | Descripción |
|----------|-------------|
| `XAI_API_KEY` | Clave de API de console.x.ai |
| `CROK_AUTH_PROVIDER_COMMAND` | Ruta del binario de autenticación externo |
| `CROK_AUTH_PROVIDER_LABEL` | Nombre que se muestra en la pantalla de inicio de sesión de la TUI |
| `CROK_AUTH_TOKEN_TTL` | Duración del token en segundos |
| `CROK_AUTH_EARLY_INVALIDATION_SECS` | Segundos antes de la caducidad para renovar (por defecto: 300) |
| `CROK_OIDC_ISSUER` | URL del emisor OIDC |
| `CROK_OIDC_CLIENT_ID` | ID de cliente OIDC |

### Endpoints

| Variable | Descripción |
|----------|-------------|
| `CROK_CLI_CHAT_PROXY_BASE_URL` | Sobrescribe la URL base del proxy de la API |

### Funciones

| Variable | Descripción |
|----------|-------------|
| `CROK_MEMORY` | Activa (`1`) o desactiva (`0`) la memoria entre sesiones |
| `CROK_SUBAGENTS` | Activa (`1`) o desactiva (`0`) los subagentes |
| `CROK_WORKFLOWS` | Activa (`1`) o desactiva (`0`) los workflows en segundo plano y selecciona el controlador de `/goal` (activado por defecto: controlador de workflows propiedad del host; desactivado: el antiguo `update_goal`) |
| `CROK_WEB_FETCH` | Activa (`1`) o desactiva (`0`) la herramienta web_fetch |
| `CROK_WEB_FETCH_ALLOW_LOCAL` | Permite que `web_fetch` llegue solo a hosts de loopback explícitos (`localhost` / `127.0.0.0/8` / `::1`). Igual que `[toolset.web_fetch] allow_local`. Desactivado por defecto; los privados/de metadatos siguen bloqueados. |
| `CROK_AGENT` | Ruta o nombre de la definición de agente personalizada |
| `CROK_SANDBOX` | Perfil de sandbox (off, workspace, devbox, read-only, strict; o el nombre de un perfil personalizado) |
| `CROK_EXIT_TIMEOUT_SECS` | Segundos tras solicitar salir antes de forzar la salida del proceso si el cierre se cuelga (por defecto: 20, `0` lo desactiva; una salida forzada sigue 5 s después) |

### Registro

| Variable | Descripción |
|----------|-------------|
| `CROK_LOG_FILE` | Escribe los logs en esta ruta de archivo (se usa literalmente como la ruta) |
| `RUST_LOG` | Filtro de nivel de log (p. ej. `debug`); controla el log de `CROK_LOG_FILE` y la salida stderr de headless |

### Rutas

| Variable | Descripción |
|----------|-------------|
| `CROK_HOME` | Sobrescribe el directorio de configuración (por defecto: `~/.crok`) |
| `CROK_RESPECT_GITIGNORE` | Fuerza el filtrado de gitignore activado (`1`) o desactivado (`0`); sobrescribe `[tools] respect_gitignore` |

### Telemetría

| Variable | Descripción |
|----------|-------------|
| `CROK_TELEMETRY_ENABLED` | Activa/desactiva la telemetría |
| `CROK_TELEMETRY_TRACE_UPLOAD` | Activa/desactiva la subida de trazas de sesión |
| `CROK_TELEMETRY_MIXPANEL_ENABLED` | Activa/desactiva Mixpanel específicamente |
| `CROK_EXTERNAL_OTEL` | OTEL externo hacia tu colector (consulta [24-monitoring-usage.md](24-monitoring-usage.md)) |
| `CROK_FEEDBACK_ENABLED` | Activa/desactiva el sistema de feedback |
| `CROK_DEPLOYMENT_KEY` | Clave de la API de gestión para empresas |

---

## Ubicaciones de archivos

| Ruta | Descripción |
|------|-------------|
| `~/.crok/config.toml` | Archivo de configuración principal |
| `~/.crok/pager.toml` | Configuración de la apariencia de la TUI |
| `~/.crok/auth.json` | Credenciales de autenticación (gestionadas automáticamente) |
| `~/.crok/sessions/` | Sesiones persistidas (organizadas por directorio de trabajo) |
| `~/.crok/memory/` | Archivos e índice de la memoria entre sesiones |
| `~/.crok/skills/` | Definiciones de skills de ámbito de usuario |
| `~/.crok/plugins/` | Plugins de ámbito de usuario |
| `~/.crok/agents/` | Definiciones de agentes de ámbito de usuario |
| `~/.crok/lsp.json` | Configuración de servidores LSP (ámbito de usuario) |
| `~/.crok/logs/` | Archivos de log: `unified.jsonl` (léelo con `crok logs`) y los logs de los servidores MCP |
| `.grok/config.toml` | Servidores MCP, plugins y reglas de permisos de ámbito de proyecto |
| `.grok/skills/` | Definiciones de skills de ámbito de proyecto |
| `.grok/plugins/` | Plugins de ámbito de proyecto |
| `.grok/agents/` | Definiciones de agentes de ámbito de proyecto |
| `.grok/hooks/` | Hooks de ámbito de proyecto |
| `.grok/lsp.json` | Configuración de servidores LSP |

### Leer el log

El agente, la interfaz de terminal y Crok Desktop añaden entradas a un único archivo, `~/.crok/logs/unified.jsonl`: un objeto JSON por línea, que se mantiene por debajo de 5 MB descartando la mitad más antigua. `crok logs` lo imprime como una línea de tiempo:

```bash
crok logs --errors                  # warnings and errors, newest last
crok logs -f                        # follow the log while you reproduce a problem
crok logs --session 01a0e1a1 -n 0   # everything logged for one session
crok logs --since 10m --src agent --grep acp.request_failed
crok logs --json | jq .ctx          # the stored lines, for your own tooling
```

`--level` fija el nivel menos grave que se muestra (`error`, `warn`, `info`, `debug`), `--src` elige quién escribe (`agent`, `tui`, `desktop`) y `--path` imprime dónde está el archivo.

Cada solicitud que el agente hace fallar se registra como `acp.request_failed` con el método, el código de error y el `data` del error, que contiene la causa cuando el mensaje es solo «Internal error». Las advertencias y los errores del agente se registran con la ubicación del código fuente que los lanzó, en `ctx.target` y `ctx.at`. Una fuente que se repite está limitada a diez entradas por minuto; la siguiente entrada informa de cuántas se descartaron en `ctx.suppressed`.

### Cómo guarda Crok `config.toml`

Las escrituras en **`~/.crok/config.toml`** (`/settings`, `/vim-mode` y otros guardados de la configuración de usuario) siguen un enlace simbólico de hoja. El renombrado atómico escribe el referente (un archivo de tu repositorio de dotfiles). El enlace sigue siendo un enlace. Si el enlace está colgando, la escritura crea el referente como un archivo normal.

Las escrituras en el `.grok/config.toml` de un **proyecto** (ediciones de MCP / plugins / permisos) **sustituyen** un enlace simbólico de hoja por un archivo normal. Así se evita que un guardado posterior siga el enlace fuera del repositorio.

Un `config.toml` de usuario que no se puede analizar no se sobrescribe. Corrige la sintaxis (o restaura una copia de seguridad) y vuelve a guardar.

---

## Configuración de ámbito de proyecto

Algunos ajustes se pueden definir por proyecto colocando archivos en `.grok/` dentro de tu repositorio:

| Archivo | Qué configura |
|---------|---------------|
| `.grok/config.toml` | Servidores MCP, plugins, reglas de permisos y el límite de resultados de herramientas `[mcp] max_output_bytes` (las demás secciones se cargan solo desde `~/.crok/config.toml`) |
| `.grok/skills/` | Skills específicas del proyecto |
| `.grok/hooks/` | Hooks de ciclo de vida específicos del proyecto |
| `.grok/agents/` | Definiciones de agentes específicas del proyecto |
| `.grok/lsp.json` | Configuración de servidores LSP |
| `.grok/sandbox.toml` | Perfiles de sandbox personalizados |
| `AGENTS.md` | Instrucciones del proyecto (prompt del sistema) |

Los servidores MCP de ámbito de proyecto sobrescriben los globales con el mismo nombre (sustitución completa, no una combinación).

---

## Servidores LSP

Los servidores de lenguaje impulsan los diagnósticos pasivos y la herramienta opcional `lsp` (consulta el flag de función [`lsp_tools`](#general-settings)). Las definiciones proceden de tres fuentes y se combinan por nombre de servidor:

| Fuente | Ubicación | Ámbito |
|--------|-----------|--------|
| Usuario | `~/.crok/lsp.json` | Todos los proyectos |
| Proyecto | `.grok/lsp.json` | Repositorio actual |
| Plugin | El archivo `.lsp.json` de un plugin de confianza, o un bloque `lspServers` en línea en su `plugin.json` | Donde el plugin esté activado |

Cuando el mismo nombre de servidor procede de más de una fuente, se resuelve de mayor a menor prioridad:

1. **Proyecto**: `.grok/lsp.json`
2. **Usuario**: `~/.crok/lsp.json`
3. **Plugins**: `.lsp.json` basado en archivo y después `lspServers` en línea, en el orden de carga de los plugins

Las entradas de proyecto y de usuario sustituyen a las de menor prioridad con el mismo nombre. Las entradas de plugins solo añaden servidores cuyos nombres no estén ya definidos por un archivo local, así que un `lsp.json` local siempre gana a un plugin. Los servidores LSP de plugins se cargan solo después de que el plugin sea de confianza (consulta [Plugins](09-plugins.md)).
