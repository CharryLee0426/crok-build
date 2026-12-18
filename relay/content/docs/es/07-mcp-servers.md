# Servidores MCP

Los servidores MCP (Model Context Protocol) amplían Crok con integraciones de herramientas externas. Permiten que Crok interactúe con cualquier servicio que implemente el estándar MCP.

---

## ¿Qué son los servidores MCP?

Un servidor MCP es un proceso que expone herramientas a Crok mediante un protocolo estandarizado. Cuando configuras un servidor MCP, sus herramientas quedan disponibles para el modelo junto a las herramientas integradas de Crok. El modelo puede descubrir y llamar a esas herramientas durante una sesión.

Por ejemplo, un servidor MCP de GitHub podría exponer herramientas como `create_issue`, `list_pull_requests` y `search_code`. Un servidor de base de datos podría exponer `query`, `list_tables` y `describe_schema`.

Consulta la [especificación de MCP](https://modelcontextprotocol.io) para los detalles del protocolo.

---

## Configuración

Los servidores MCP se configuran en `~/.crok/config.toml`, en secciones `[mcp_servers.<name>]`.

Para distribuir servidores MCP a un equipo, o para restringir qué servidores pueden ejecutar los usuarios (`allowedMcpServers` / `deniedMcpServers` en `requirements.toml` / `managed_config.toml`, con el `managed-settings.json` de Claude como orientativo para los servidores definidos por terceros), consulta [Distribuir en una organización](09-plugins.md#distribute-across-an-organization) en la guía de plugins.

### Transporte stdio (proceso local)

Crok lanza un proceso local y se comunica por stdin/stdout:

```toml
[mcp_servers.my-server]
command = "/path/to/server"           # Server executable
args = ["--flag", "value"]            # Command arguments
env = { API_KEY = "sk-..." }          # Environment variables
enabled = true                        # Enable or disable the server (default: true)
startup_timeout_sec = 30              # Server startup timeout, seconds (default: 30)
tool_timeout_sec = 6000               # Per-tool-call timeout fallback, seconds (default: 6000)
tool_timeouts = { slow_op = 120 }     # Per-tool timeout overrides, seconds
```

> **Anulación global del tiempo de espera de arranque:** en lugar de definir `startup_timeout_sec`
> en cada servidor, puedes cambiar el valor por defecto de todos los servidores mediante la variable de entorno
> `MCP_TIMEOUT` (milisegundos, compatible con Claude Code) o
> `CROK_MCP_STARTUP_TIMEOUT_SECS` (segundos). Un `startup_timeout_sec`
> por servidor sigue teniendo prioridad sobre ambas. Los servidores `npx`/`uvx` en arranque en frío que descargan
> paquetes en el primer lanzamiento suelen necesitarlo; el valor por defecto es 30 s.
>
> **Límite de tamaño del resultado de herramientas MCP:** los resultados grandes de MCP / `use_tool` se truncan
> en línea (la carga completa se vuelca en la carpeta `mcp/` de la sesión). El valor por defecto es
> **20_000 bytes**. Anúlalo mediante:
>
> - la variable de entorno `CROK_MAX_MCP_OUTPUT_BYTES` o `MAX_MCP_OUTPUT_BYTES` (bytes; el nombre nativo de Crok
>   gana si ambos están definidos; nombre al estilo de Claude, pero acotamos por **bytes**, no por tokens)
> - `config.toml`, a nivel de usuario (`~/.crok/config.toml`) **o a nivel de repositorio**
>   (`.grok/config.toml` en cualquier punto de la cadena desde el cwd hasta la raíz de git; gana el archivo
>   más profundo, y el valor del repositorio solo se aplica una vez que la carpeta es de confianza):
>
> ```toml
> [mcp]
> max_output_bytes = 40000
> ```
>
> Precedencia: requirements.toml > entorno > `.grok/config.toml` del repositorio >
> configuración de usuario/gestionada > valor por defecto. Las ediciones del repositorio se aplican a las sesiones en ejecución en ese
> directorio mediante la recarga en caliente de la configuración.

### Transporte HTTP/SSE (servidor remoto)

Para servidores MCP remotos accesibles por HTTP:

```toml
[mcp_servers.remote-api]
url = "https://mcp.example.com/api"
headers = { "Authorization" = "Bearer token" }
```

Las solicitudes del plano de datos de MCP (JSON-RPC y SSE) y la sonda de acceso anónimo llevan por
defecto una cabecera `User-Agent: grok-cli/<version>`, donde `<version>` es la versión del binario de Crok.
El descubrimiento OAuth, el registro de clientes y las solicitudes de token los emite el cliente OAuth
de rmcp y conservan su propio comportamiento (sin `User-Agent` por defecto). Una entrada `User-Agent`
válida en los `headers` del servidor anula el valor por defecto; un valor `User-Agent` configurado e inválido
se descarta al analizar las cabeceras (con una advertencia), así que ese servidor sigue recibiendo el valor por defecto.
Excepción: los servidores MCP de Figma (nombre de servidor `figma`, el nombre gestionado heredado
`grok_com_figma` o un host `figma.com`, sin distinguir mayúsculas) envían el token simple `grok-cli`
sin versión, a menos que la configuración aporte su propio `User-Agent`.

### HTTP transmisible con ID de sesión

```toml
[mcp_servers.my-streamable-server]
url = "https://mcp.example.com/api/mcp"
headers = { "x-mcp-session-id" = "{{session_id}}" }
```

---

## Gestión desde la CLI

Gestiona los servidores MCP desde la línea de comandos sin editar archivos de configuración:

```bash
# List configured MCP servers
crok mcp list
crok mcp list --json          # Machine-readable output

# Add a stdio server. Everything after -- is the server command, so flags
# like -y reach the server instead of being parsed by crok.
crok mcp add filesystem -- npx -y @modelcontextprotocol/server-filesystem /path/to/dir

# Add a stdio server with environment variables (-e is repeatable)
crok mcp add postgres -e DATABASE_URL=postgres://localhost/mydb -- npx -y @modelcontextprotocol/server-postgres

# Add a remote HTTP server
crok mcp add --transport http sentry https://mcp.sentry.dev/mcp

# Add a remote server with an authentication header (--header is repeatable)
crok mcp add --transport http api https://mcp.example.com/mcp --header "Authorization: Bearer YOUR_TOKEN"

# Add a remote SSE server
crok mcp add --transport sse linear https://mcp.linear.app/sse

# Remove a server
crok mcp remove github

# Enable or disable a local/TOML (or compat-sourced) server
crok mcp enable github
crok mcp disable github

# Diagnose a server's configuration and connectivity
crok mcp doctor               # Check every configured server
crok mcp doctor github        # Check one server
crok mcp doctor --json        # Machine-readable output
```

El transporte es `stdio` por defecto; pasa `--transport http` o `--transport sse` para servidores remotos.

Por defecto, `crok mcp add` escribe en `~/.crok/config.toml` (`--scope user`). Usa `--scope project` para escribir en su lugar en `.grok/config.toml` del directorio actual, que se puede confirmar en el repositorio y compartir con tu equipo (consulta [Servidores MCP con ámbito de proyecto](#project-scoped-mcp-servers)). Los valores de cabeceras y variables de entorno se guardan tal cual, así que referencia los secretos como `${VAR}` en lugar de pegarlos en una configuración de proyecto que se confirma (consulta [Configuraciones de ejemplo](#example-configurations)). `crok mcp list` muestra los servidores de ambos ámbitos, marcando los de proyecto con `(project)` y los desactivados con `(disabled)`.

`crok mcp remove` busca en ambos ámbitos y termina con código 0 tras eliminar el servidor. Termina con 1 cuando no se encuentra el nombre, o cuando el nombre está definido tanto en el ámbito de usuario como en el de proyecto: pasa `--scope` para indicar cuál eliminar.

`crok mcp enable` / `disable` guardan el estado personal de activado/desactivado en el `~/.crok/config.toml` de usuario (`disabled_mcp_servers`, y `[mcp_servers.<name>].enabled` cuando esa entrada existe). Ámbito:

- **Nombres conocidos:** el TOML de Crok de usuario/proyecto, los nombres que ya están en la lista de desactivados, las fuentes de compatibilidad (`.mcp.json`, Claude, Cursor) y los servidores MCP de **plugins** (el mismo descubrimiento que doctor/`/mcps`).
- **Solo al activar:** si la definición de proyecto más cercana al cwd tiene un `enabled = false` fijo, se borra esa única clave (conservando los comentarios); desactivar nunca reescribe las configuraciones de proyecto.
- **Sin paridad total con `/mcps`:** los conectores de gateway (`managed_gateway:…`, guardados bajo `disabled_mcp_tools.__managed_gateway_connectors`) siguen siendo exclusivos de Space en la TUI. Es idempotente; los nombres desconocidos terminan con 1.

Cambios incompatibles respecto a versiones anteriores: `--env` ahora admite un `KEY=value` por opción (usa `-e A=1 -e B=2`, no `--env A=1 B=2`), y los nombres de servidor solo pueden contener letras, números, guiones y guiones bajos.

---

## Servidores MCP con ámbito de proyecto

Los servidores MCP pueden configurarse por proyecto colocando un `.grok/config.toml` en tu repositorio:

```
my-project/
  .grok/
    config.toml
  src/
  ...
```

```toml
# .grok/config.toml
[mcp_servers.linear]
url = "https://mcp.linear.app/mcp"
enabled = true
```

Cuando un servidor expone un endpoint HTTP/SSE nativo, prefiere la forma `url` a envolverlo en un proxy stdio como `npx mcp-remote <url>`. Crok gestiona HTTP/SSE y OAuth directamente, así que la forma nativa evita un subproceso extra por sesión. También registra el propio cliente OAuth de Crok ante el proveedor.

Crok recorre desde el directorio actual hasta la raíz del repositorio git, cargando `.grok/config.toml` en cada nivel:

| Ubicación | Ámbito | Prioridad |
|----------|-------|----------|
| `~/.crok/config.toml` | Todos los proyectos | La más baja |
| `<repo-root>/.grok/config.toml` | Este repositorio | Media |
| `<cwd>/.grok/config.toml` | Directorio actual | La más alta |

Si un proyecto define un servidor con el mismo nombre que uno global, la versión del proyecto lo reemplaza por completo (los campos no se combinan).

Los archivos con ámbito de proyecto aportan entradas de `[mcp_servers]`, `[plugins]` y `[permission]`. Crok lee la mayoría de las demás secciones de configuración solo desde `~/.crok/config.toml`.

---

## Nombres de herramientas

Las herramientas MCP llevan como espacio de nombres el nombre del servidor para evitar colisiones. La clave del catálogo es `server__tool` (dos guiones bajos):

- El servidor `filesystem` con la herramienta `read_file` pasa a ser `filesystem__read_file`
- El servidor `github` con la herramienta `create_issue` pasa a ser `github__create_issue`
- Un segmento de herramienta puede empezar por un dígito: el servidor `auth` con la herramienta `2fa_enable` pasa a ser `auth__2fa_enable`

### Qué admite Crok

Crok admite una herramienta listada en el catálogo de la sesión cuando se cumple todo lo siguiente (`xai-grok-mcp` `qualify_mcp_tool_name`):

| Parte | Regla |
| --- | --- |
| Nombre del servidor | Empieza por una letra o un guion bajo. Después, solo letras ASCII, dígitos, guiones bajos y guiones. |
| Nombre de la herramienta | No vacío. Solo letras ASCII, dígitos, guiones bajos y guiones. Puede empezar por un dígito. |
| Delimitador | Exactamente un `__`. Los nombres con un segundo `__`, o con `___`, se omiten. |
| Clave del catálogo | `server` + `__` + `tool` tiene como máximo **256** caracteres. |

Una herramienta rechazada se omite. La línea del registro es `Skipping MCP tool` con el motivo. El resto de las herramientas de ese servidor se siguen cargando.

El límite de **64 caracteres** es un presupuesto de **nombre de función** del proveedor. Se aplica a las propias metaherramientas `search_tool` y `use_tool`. **No** se aplica a las claves del catálogo. Un nombre `server__tool` de más de 64 caracteres se queda en el catálogo. El modelo sigue llamándolo mediante `use_tool` con ese nombre completo. Crok solía descartar esas herramientas a los 64 caracteres. Ya no lo hace.

El nombre del servidor en `[mcp_servers.<name>]` / `crok mcp add` es el prefijo del catálogo. Un nombre que empieza por un dígito es una clave TOML válida. La admisión en el catálogo aun así lo rechaza (`InvalidServerName`). Renombra el servidor para que empiece por una letra o un guion bajo.

Un nombre de servidor que termina en `_` hace que `server__tool` contenga `___`. La admisión omite esa clave (`InvalidOrAmbiguousQualifiedName`).

`search_tool` / `use_tool` toman la clave cualificada del catálogo, no el nombre sin procesar de la herramienta MCP. Ejemplo: `github__create_issue`, no `create_issue`.

---

## Activar o desactivar servidores en tiempo de ejecución

Puedes activar o desactivar servidores MCP sin reiniciar Crok (`/mcps` en la TUI o la CLI; consulta [Gestión desde la CLI](#cli-management)).

### El modal /mcps

Abre el modal de servidores MCP en la TUI:

- Ejecuta `/mcps` como comando de barra
- O pulsa `Ctrl+L` (fuera de la familia de VS Code) y ve a la pestaña Servidores MCP; en la familia de VS Code usa `/plugins` o `/mcp` y abre la pestaña Servidores MCP

Desde el modal puedes:

- Ver el origen, el estado de activación y el número de herramientas de cada servidor
- Activar o desactivar un servidor con `Space`
- Expandir un servidor para ver las herramientas que ofrece
- Actualizar la lista con `r` después de editar `config.toml`
- Autenticar un servidor OAuth con `i`
- Añadir un servidor con `a`, o eliminar un servidor local con `x` (el modal pide confirmación; pulsa `y` en minúscula para eliminar, o cualquier otra tecla para cancelar)

### Descubrimiento de herramientas

El modelo tiene acceso a dos herramientas integradas para trabajar con servidores MCP:

- `search_tool`: descubre las herramientas de integración disponibles en todos los servidores MCP activados. Úsala para encontrar herramientas por nombre o descripción.
- `use_tool`: llama a una herramienta de integración descubierta mediante `search_tool`. Indica el nombre de herramienta completamente cualificado (p. ej., `github__create_issue`).

---

## Argumentos de MCP respaldados por archivos

En el sistema de archivos local del shell de Rust (Linux, macOS y Windows), `use_tool` acepta exactamente una forma:

| Forma | Llamada | Contenido del archivo |
|------|------|---------------|
| En línea | `{"tool_name":"example__update_page","tool_input":{"body":"Hello"}}` | Ninguno |
| Archivo de argumentos | `{"tool_name":"example__update_page","tool_input_file":"/tmp/mcp-arguments.json"}` | El objeto remoto completo, como `{"body":"Hello"}`; no puede anular el destino. |
| Archivo de invocación | `{"file":"/tmp/mcp-call.json"}` | El canónico `{"tool_name":"example__update_page","tool_input":{"body":"Hello"}}`. |

Usa un serializador para documentos grandes o para servidores que requieren JSON dentro de una cadena:

```python
import json
from pathlib import Path

body = Path("/tmp/page.html").read_text(encoding="utf-8")
arguments = {"input": json.dumps({"page_id": "123", "body": body})}
Path("/tmp/mcp-arguments.json").write_text(json.dumps(arguments), encoding="utf-8")
Path("/tmp/mcp-call.json").write_text(
    json.dumps({"tool_name": "example__update_page", "tool_input": arguments}),
    encoding="utf-8",
)
```

Las cadenas JSON anidadas no se decodifican de nuevo; las claves remotas `file` y `tool_input_file` siguen siendo datos del servidor. No mezcles formas, no delegues en otro archivo ni nombres una herramienta nativa. Las claves de invocación en disco siguen siendo canónicas aunque se renombren los parámetros del envoltorio.

Las fuentes deben ser objetos JSON UTF-8 regulares y completos, de como máximo **8 MiB**. Se rechaza el JSON malformado o con contenido sobrante, las claves duplicadas del sobre, los campos ausentes, las rutas nulas y los argumentos de invocación que no sean objetos. Cada lote preparado permite **16 MiB** de entrada de origen y **32 MiB** de invocaciones efectivas serializadas, incluidas las reescrituras de hooks. Las operaciones de archivo tienen un plazo de **10 segundos**, sin contar las esperas de permiso. Estos límites no cambian las ventanas de lectura ordinarias, no garantizan la aceptación remota ni interrumpen la E/S del kernel.

La autorización de lectura y las restricciones de ruta, memoria, enlaces simbólicos y archivos ignorados con opt-in se aplican antes de cargar; las lecturas de transporte no satisfacen el requisito de leer antes de editar. Los hooks del destino ven entonces los argumentos cargados, y la aprobación MCP aparte muestra el destino y el origen resueltos. Los hooks pueden reescribir argumentos, no cambiar el destino ni cargar otro archivo. Los reintentos de autenticación reutilizan la instantánea aprobada aunque el archivo cambie. El historial conserva la referencia escrita; los hooks y aprobaciones acotados ven los argumentos efectivos. Los ecos del servidor y el contexto añadido por hooks no cambian.

Los sistemas de archivos de clientes ACP aún no admiten la adquisición acotada y rechazan el modo de archivo sin un recurso alternativo local del agente. La invocación respaldada por archivos solo se admite mediante `use_tool` del shell de Rust; otros hosts integradores rechazan las entradas de archivo sin resolver, y las API directas de MCP no cambian.

---

## Compatibilidad

Crok carga las configuraciones de servidores MCP desde varias fuentes por compatibilidad:

| Fuente | Formato | Ubicación | Configurable |
|--------|--------|----------|-------------|
| `config.toml` | Configuración nativa de Crok | `~/.crok/config.toml`, `.grok/config.toml` | Siempre activa |
| `.claude.json` | Formato de Claude Code | `~/.claude.json` | `[compat.claude] mcps` |
| `.cursor/mcp.json` | Formato de Cursor | `~/.cursor/mcp.json`, `<project>/.cursor/mcp.json` | `[compat.cursor] mcps` |
| `.mcp.json` | Formato estándar de MCP | Raíz del proyecto (del cwd a la raíz de git) | Se carga salvo que hayas importado o descartado el aviso de importación de Claude (la marca de importación está puesta) |

Todas las fuentes se combinan por orden de prioridad: config.toml > Claude > Cursor > `.mcp.json`. Los servidores de las fuentes de mayor prioridad tienen preferencia cuando los nombres entran en conflicto.

Las fuentes MCP de Claude y Cursor se analizan por defecto. Para desactivar el análisis de un proveedor concreto, define `[compat.<vendor>] mcps = false` en `~/.crok/config.toml` o la variable de entorno correspondiente (`CROK_CURSOR_MCPS_ENABLED`, `CROK_CLAUDE_MCPS_ENABLED`). Consulta [Configuración](05-configuration.md#harness-compatibility) para más detalles. Usa `crok inspect` para ver qué servidores MCP se cargaron y su origen de proveedor (`[cursor]`, `[claude]`).

---

## OAuth de MCP

Para los servidores MCP que requieren autenticación OAuth, Crok gestiona el flujo de credenciales automáticamente. Cuando un servidor MCP solicita credenciales OAuth, Crok abre un flujo de autorización en el navegador y guarda los tokens resultantes para usos futuros.

---

## Configuraciones de ejemplo

Usa la forma `url` para servidores MCP alojados y la forma `command` / `args` para herramientas stdio locales.

### HTTP nativo (servicios alojados)

Debes autenticar los servidores MCP basados en OAuth antes de poder usarlos. Crok guarda los tokens resultantes en `~/.crok/mcp_credentials.json` como texto plano local con permisos de archivo solo para el propietario (`0600` en Unix). Se recomienda el cifrado de disco completo en el host. Tras editar `config.toml`, pulsa `r` en el modal `/mcps` para actualizar la lista de servidores.

```toml
[mcp_servers.linear]
url = "https://mcp.linear.app/mcp"
enabled = true

[mcp_servers.sentry]
url = "https://mcp.sentry.dev/mcp"
enabled = true

[mcp_servers.mixpanel]
url = "https://mcp.mixpanel.com/mcp"
enabled = true
```

Para servidores internos o autoalojados que se autentican con un bearer token estático en lugar de OAuth, define la cabecera `Authorization` de forma explícita:

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
enabled = true

[mcp_servers.internal-tools.headers]
Authorization = "Bearer <token>"
```

Para evitar poner secretos en el archivo de configuración, referencia una variable de entorno con `${VAR}` (o `${VAR:-default}`). Crok expande los campos de cadena de `[mcp_servers.*]` (`url`, `command`, `args` y los valores de `env` y `headers`) al cargar:

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
enabled = true
headers = { "Authorization" = "Bearer ${INTERNAL_MCP_TOKEN}" }
```

Cuando otro proceso mantiene un token de corta duración en un archivo (un ayudante de credenciales, un sidecar o una tarea cron), apunta `bearer_token_file` a él. Crok lee el archivo en cada solicitud al servidor y envía `Authorization: Bearer <contents>`, recortando los espacios en blanco de alrededor, de modo que un token rotado surte efecto en la siguiente solicitud sin reiniciar Crok ni reconectar el servidor:

```toml
[mcp_servers.internal-tools]
url = "https://mcp.internal.example.com/mcp"
bearer_token_file = "~/.config/internal-tools/token"
```

La ruta debe ser absoluta o empezar por `~/`, y puede referenciar `${VAR}`; cualquier otra ruta hace fallar el servidor con un error. `bearer_token_file` funciona con servidores HTTP y SSE y reemplaza una cabecera `Authorization` o `bearer_token_env_var`. Los servidores con un archivo de token omiten el descubrimiento OAuth. Una solicitud falla con un error que nombra la ruta cuando el archivo falta, está vacío, supera los 16 KiB, no es UTF-8 o contiene caracteres no permitidos en una cabecera HTTP.

Reemplaza el archivo de token de forma atómica: escribe el token nuevo en un archivo temporal del mismo directorio y luego renómbralo sobre el anterior. Un escritor que trunca y reescribe el archivo en el sitio puede competir con una solicitud, que entonces falla o envía un token parcial.

### stdio local

Usa stdio para herramientas que deben ejecutarse en local (acceso al sistema de archivos, bases de datos locales, servidores internos).

```toml
# Filesystem access scoped to a directory
[mcp_servers.filesystem]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-filesystem", "/path/to/allowed/directory"]

# Local Postgres
[mcp_servers.postgres]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-postgres", "postgresql://user:pass@localhost/db"]

# Custom server with a longer startup timeout and tuned per-tool timeouts
[mcp_servers.my-tools]
command = "/usr/local/bin/my-mcp-server"
args = ["--config", "/etc/my-mcp.json"]
startup_timeout_sec = 30
tool_timeout_sec = 120
tool_timeouts = { slow_analysis = 300, quick_lookup = 10 }
```

En Windows, npm instala lanzadores como `npx`, `npm`, `pnpm` y `yarn` como shims por lotes `.cmd` (no existe `npx.exe`). Crok resuelve un `command` simple como `npx` a la ruta real de su lanzador en `PATH` (respetando `PATHEXT`) antes de lanzarlo, así que funcionan sin envolverlos manualmente en `cmd /c`. Un `command` dado como ruta absoluta o que contiene un separador de ruta se usa tal cual.

---

## Servidores MCP disponibles

Una lista parcial de servidores MCP que puedes configurar con las formas `url` o `command` mostradas arriba. Confirma con cada proveedor el endpoint o el nombre del paquete vigente antes de usarlos:

| Servidor | Transporte | Endpoint / Paquete |
|--------|-----------|--------------------|
| Linear | HTTP (OAuth) | `https://mcp.linear.app/mcp` |
| Sentry | HTTP (OAuth) | `https://mcp.sentry.dev/mcp` |
| Mixpanel | HTTP (OAuth) | `https://mcp.mixpanel.com/mcp` |
| Filesystem | stdio | `@modelcontextprotocol/server-filesystem` |
| Git | stdio | `@modelcontextprotocol/server-git` |
| GitHub | stdio | `@modelcontextprotocol/server-github` |
| GitLab | stdio | `@modelcontextprotocol/server-gitlab` |
| PostgreSQL | stdio | `@modelcontextprotocol/server-postgres` |
| SQLite | stdio | `@modelcontextprotocol/server-sqlite` |
| Puppeteer | stdio | `@modelcontextprotocol/server-puppeteer` |

Consulta el [registro de servidores MCP](https://github.com/modelcontextprotocol/servers) para la lista completa de servidores de la comunidad y la [especificación de MCP](https://modelcontextprotocol.io) para los detalles del protocolo.

---

## Subagentes y MCP

Cuando el mismo nombre de servidor aparece tanto en `config.toml` / `.mcp.json` como en el frontmatter `mcpServers` del agente activo, **gana agent.md** (incluidas las cabeceras HTTP). La superposición se vuelve a aplicar en la recarga en caliente de la configuración, la recarga de plugins y el cambio de agente, de modo que una rematerialización desde el disco no pueda restaurar las cabeceras del toml. Cambiar de agente reemplaza la superposición solo con la del nuevo agente: los servidores que el nuevo agente omite se descartan, y un agente sin `mcpServers` borra la superposición anterior.

Los subagentes heredan por defecto los servidores MCP conectados de la sesión padre, incluidos los agentes procedentes de plugins. Usa `mcpInheritance` en el frontmatter del agente para restringir ese conjunto (`all`, `none`, `named` o `except`). Los detalles están en [Subagentes: herencia de MCP](16-subagents.md#mcp-inheritance).

Si un hijo lista `search_tool` / `use_tool` pero devuelve un catálogo vacío, comprueba que:

1. La sesión padre conectó realmente el servidor (consulta Extensions / `crok inspect`)
2. El `mcpInheritance` del agente no es `none` ni un filtro que excluya el servidor
3. Los agentes de plugins no pueden declarar sus propios `mcpServers` en el frontmatter: solo ven los servidores conectados por el padre

---

## Solución de problemas

### El servidor no arranca

```bash
# Test the server command manually
npx -y @modelcontextprotocol/server-filesystem /path

# Increase startup timeout
# In config.toml:
[mcp_servers.filesystem]
startup_timeout_sec = 30
```

Para los servidores stdio, Crok captura el error estándar del proceso en `~/.crok/logs/mcp/<server>.stderr.log`, truncado en cada lanzamiento. Revisa este archivo cuando un servidor arranca pero falla en el handshake:

```bash
tail -f ~/.crok/logs/mcp/filesystem.stderr.log
```

### Bloqueado por la política de la organización

Si la política TOML nativa o el `managed-settings.json` de Claude define `deniedMcpServers`, un `allowedMcpServers` no vacío o `allowManagedMcpServersOnly`, Crok descarta los servidores que no coinciden al combinar la configuración y registra `MCP server blocked by managed settings policy`. Las capas nativas de crok se aplican a todos los servidores; el archivo de Claude se aplica solo a los servidores definidos por terceros. `crok inspect` muestra las listas, el ámbito del bloqueo y cada servidor restante. Detalles y ejemplos: [Restringir qué servidores MCP pueden ejecutarse](09-plugins.md#restrict-which-mcp-servers-can-run).

### Una herramienta listada nunca aparece

El servidor arranca y `tools/list` devuelve la herramienta, pero `/mcps` y `search_tool` la omiten.

1. Busca `Skipping MCP tool` en `CROK_LOG_FILE` / `--debug`. El motivo nombra la regla que falló (nombre de servidor inválido, nombre de herramienta inválido, `__` ambiguo o clave de catálogo de más de 256 caracteres).
2. Confirma que la clave de configuración del servidor empieza por una letra o un guion bajo. Una clave que empieza por un dígito nunca entra en el catálogo. Una clave que termina en `_` se omite como nombre `___` ambiguo.
3. Confirma que el nombre de la herramienta usa solo `[A-Za-z0-9_-]`. Los puntos y los dos puntos en el nombre MCP sin procesar se omiten.
4. No acortes una clave `server__tool` a 64 caracteres. Las claves del catálogo pueden tener hasta 256. El límite de 64 caracteres es solo para `search_tool` / `use_tool` como nombres de función. Consulta [Nombres de herramientas](#tool-naming).

Esto es distinto de una herramienta que falta en el **primer** prompt porque el handshake aún se está ejecutando. Envía un segundo prompt cuando el servidor esté activo, o ejecuta `crok mcp doctor`.

### Ver el estado de los servidores

Usa `crok inspect` para ver todos los servidores MCP cargados y sus orígenes:

```bash
crok inspect          # Human-readable
crok inspect --json   # Machine-readable
```

### Registro de depuración

```bash
RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok
tail -f /tmp/crok.log
```

Busca entradas del registro que contengan `mcp` para seguir el arranque de los servidores, el descubrimiento de herramientas y la ejecución de llamadas a herramientas.
