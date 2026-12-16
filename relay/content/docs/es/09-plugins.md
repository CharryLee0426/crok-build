# Plugins

Un plugin agrupa skills, comandos de barra, agentes, hooks y servidores MCP en una unidad instalable. Obtienes plugins de un marketplace, instalas los que quieras y Crok carga lo que aportan. Para crear y compartir los tuyos, consulta [Crea tu propio marketplace](#create-your-own-marketplace).

---

## Cómo funcionan los marketplaces

Un marketplace es un catálogo de plugins que alguien ha publicado y compartido. Usar uno requiere dos pasos, como añadir una tienda de apps: añadir el marketplace te permite explorar sus plugins y luego eliges cuáles instalar.

1. **Añade el marketplace** para que Crok pueda mostrar lo que ofrece. Todavía no se instala nada.
2. **Instala los plugins que quieras**, uno a uno.

Los plugins permanecen desactivados hasta que los instalas y los activas, y los hooks y servidores MCP de un plugin permanecen inactivos hasta que le [concedes confianza](#trust-and-security).

---

## Añadir un marketplace

La fuente de un marketplace es un repositorio de GitHub, una URL de git en cualquier host o una carpeta local. Añade una desde la línea de comandos:

```bash
crok plugin marketplace add my-org/team-plugins                  # GitHub shorthand (owner/repo)
crok plugin marketplace add https://gitlab.com/acme/plugins.git  # any git host, include https:// and .git
crok plugin marketplace add ./my-marketplace                     # a local folder
```

Lista, actualiza y elimina fuentes con `crok plugin marketplace list`, `crok plugin marketplace update [<name>]` y `crok plugin marketplace remove <url>`.

También puedes declarar fuentes en la configuración para que siempre estén presentes.

### En config.toml

Cada fuente necesita un `name` y una URL `git` (con un `branch` opcional) o un `path` local:

```toml
[[marketplace.sources]]
name = "My Team Plugins"
git = "https://github.com/my-org/plugins.git"

[[marketplace.sources]]
name = "Local Dev"
path = "~/dev/my-plugins"
```

### En settings.json

Añade las fuentes bajo `extraKnownMarketplaces`, con el nombre como clave. El `source` de cada entrada es uno de `git` (con `url`), `github` (con `repo`) o `local` (con `path`):

```json
{
  "extraKnownMarketplaces": {
    "my-marketplace": {
      "source": { "source": "git", "url": "git@github.com:my-org/plugins.git" }
    }
  }
}
```

Coloca este archivo en `~/.crok/settings.json` o `~/.claude/settings.json`.

---

## Instalar y usar un plugin

Una vez añadido un marketplace, instala un plugin por su nombre. También puedes instalar directamente desde un repositorio o una ruta local:

```bash
crok plugin install deploy-tools --trust
```

La fuente que instalas admite varias formas:

- `owner/repo` (abreviatura de GitHub), `owner/repo@v1.0` (una ref), `owner/repo@<commit-sha>` (un commit exacto, verificado tras la descarga) o `owner/repo#subdir`
- una URL de git completa (`https://github.com/user/repo.git`) o SSH (`git@github.com:user/repo.git`)
- una ruta local (`./local-dir` o `/absolute/path`)

Ejecuta `crok plugin install <source>` sin `--trust` y Crok muestra la fuente, advierte de que instalar activa los hooks, los servidores MCP y las skills del plugin, y se detiene. Añade `--trust` para continuar. Instala solo plugins de fuentes en las que confíes (consulta [Confianza y seguridad](#trust-and-security)).

Las skills de un plugin aparecen en el menú de barra. Cuando el nombre de una skill es ambiguo, Crok muestra la forma cualificada con el nombre del plugin como prefijo, por ejemplo `/deploy-tools:release`. Para que se detecte un plugin recién instalado, pulsa `r` en la pestaña Plugins o inicia una sesión nueva.

---

## Gestionar plugins

### Desde la línea de comandos

```bash
crok plugin list [--json] [--available]   # installed plugins (--available requires --json)
crok plugin uninstall <name> [--confirm] [--keep-data]   # aliases: rm, remove
crok plugin update [<name>]               # omit the name to update every plugin
crok plugin enable <name>
crok plugin disable <name>
crok plugin details <name>                # show the plugin's component inventory
```

### En la interfaz de terminal

Abre el modal de plugins con `Ctrl+L` (fuera de la familia de VS Code) o `/plugins` (cualquier terminal, y obligatorio en la familia de VS Code). Tiene seis pestañas, **Hooks**, **Plugins**, **Marketplace**, **Skills**, **Workflows** y **MCP Servers**; cambia con `Tab` / `Shift+Tab`. Los comandos `/hooks`, `/marketplace`, `/skills`, `/workflows` y `/mcps` abren el modal en la pestaña correspondiente.

En la pestaña **Plugins**, pulsa `Enter` para expandir un plugin y ver su nombre, versión, ámbito (`cli`, `project`, `user`, `custom path` o el nombre de la fuente del marketplace), skills, agentes, hooks, servidores MCP (se muestran como `blocked` cuando el plugin no es de confianza), descripción y ruta. Después:

| Tecla | Acción |
|-----|--------|
| `r` | Recargar todos los plugins |
| `a` | Añadir un plugin desde `owner/repo`, una URL o una ruta local |
| `Space` | Activar o desactivar el plugin seleccionado |
| `x` | Desinstalar el plugin seleccionado |
| `f` | Filtrar por estado (todos, activados o desactivados) |
| `/` | Buscar por nombre |

En la pestaña **Marketplace**, explora e instala desde tus fuentes:

| Tecla | Acción |
|-----|--------|
| `i` | Instalar el plugin seleccionado |
| `d` | Desinstalar el plugin seleccionado |
| `a` | Añadir una fuente de marketplace |
| `x` | Eliminar la fuente seleccionada y sus plugins |
| `r` | Actualizar las fuentes |
| `u` | Actualizar el plugin seleccionado |

Los resúmenes de componentes en la pestaña Marketplace aparecen solo para los marketplaces que publican un catálogo [`plugin-index.json`](#add-a-catalog-optional). Las acciones destructivas piden confirmación: pulsa `y` en minúscula para confirmar, cualquier otra tecla (incluida `Esc`) para cancelar.

En la pestaña **Workflows** (ábrela directamente con `/workflows`, o con `Tab` desde los comandos anteriores), explora los workflows guardados que Crok descubrió: los integrados, los del proyecto en `.grok/workflows/` y los del usuario en `~/.crok/workflows/`. Cada fila muestra el nombre, el origen y la descripción del workflow; pulsa `Enter` para expandir su ruta y las notas de cuándo usarlo, `r` para recargar la lista y `/` para buscar. Las filas son solo de consulta: ejecuta una con `/workflow <name>` o con su propio comando de barra.

### Activar o desactivar plugins en la configuración

Defínelos en `~/.crok/config.toml`:

```toml
[plugins]
paths = ["~/my-plugins/custom-tools"]        # extra plugin directories
disabled = ["user/a1b2c3d4/noisy-plugin"]    # names or IDs to skip
enabled = ["project/9f8e7d6c/team-tools"]    # names or IDs to force on
```

Los plugins están desactivados por defecto, así que enumera uno en `enabled` para activarlo, o en `disabled` para descubrirlo pero omitir su carga. Cada entrada es un nombre de plugin simple (de `crok plugin list`) o un ID completo (`<scope>/<hash>/<name>`).

Para ocultar por completo la interfaz de plugins y hooks, define `disable_plugins = true` en `~/.crok/pager.toml`.

---

## Confianza y seguridad

Los plugins se ejecutan con tus privilegios, así que trátalos como cualquier software que instales: añade marketplaces e instala plugins solo de fuentes en las que confíes.

Los plugins activados requieren confianza para cargar skills, comandos, hooks, servidores MCP y servidores LSP. Los agentes de plugins sin confianza permanecen en la lista solo con su frontmatter. Crok confía automáticamente en los plugins de `~/.crok/plugins/`; los plugins de proyecto en `.grok/plugins/` requieren confianza. Instala con `--trust` para concederla:

```bash
crok plugin install <source> --trust
```

Los servidores `.mcp.json` de un plugin de confianza se conectan a la sesión como el resto de la configuración MCP, y los agentes hijos los heredan. Los agentes de plugins (`plugin-name:agent-name`) usan por defecto los servidores MCP de la sesión padre, igual que los agentes de usuario en `~/.crok/agents/`; restringe esto con el frontmatter `mcpInheritance` (consulta [Subagentes](16-subagents.md#mcp-inheritance)). Por seguridad, el frontmatter de un agente de plugin no puede declarar `mcpServers` ni hooks, ni definir `permissionMode: bypassPermissions`.

---

## Crea tu propio marketplace

Un marketplace es un repositorio git (o una carpeta local) que enumera un conjunto de plugins. Añadir uno funciona como añadir una tienda de apps: permite a la gente explorar tus plugins, y ellos eligen cuáles instalar. Publicar el tuyo es la forma en que un equipo o una organización comparte sus skills, comandos, agentes, hooks y servidores MCP desde un solo lugar.

Necesitas tres cosas: un repositorio git, una carpeta por plugin y un único archivo de índice que los enumere.

### Configurar el repositorio

1. **Crea un repositorio git.** Un repositorio privado sirve; el acceso usa las credenciales de git de cada persona.
2. **Añade cada plugin como una carpeta.** Una carpeta de plugin contiene cualquiera de `skills/`, `commands/`, `agents/`, `hooks/hooks.json`, `.mcp.json` y un manifiesto `plugin.json` opcional (consulta [Qué contiene un plugin](#what-a-plugin-contains)).
3. **Enumera los plugins en `.grok-plugin/marketplace.json`.** Este es el índice que lee Crok.
4. **Sube el repositorio con push.**

Una estructura típica:

```
my-org-plugins/
  .grok-plugin/
    marketplace.json      # the index Crok reads (required)
    plugin-index.json     # optional catalog for richer browsing
  plugins/
    gdrive/
      plugin.json         # optional manifest
      skills/gdrive/SKILL.md
      .mcp.json           # MCP servers this plugin adds
```

Crok lee el índice de `.grok-plugin/marketplace.json`. También acepta `.grok-plugin/plugin.json` y los equivalentes de `.claude-plugin/`.

### Escribir el índice

`marketplace.json` da nombre al marketplace y enumera cada plugin:

```json
{
  "name": "My Org Plugins",
  "description": "Internal skills and tools",
  "owner": { "name": "Platform Team", "email": "platform@example.com" },
  "plugins": [
    {
      "name": "gdrive",
      "description": "Search and edit Google Drive, Docs, Sheets, and Slides",
      "category": "productivity",
      "source": { "type": "local", "path": "./plugins/gdrive" }
    }
  ]
}
```

El `source` de cada plugin apunta a sus archivos, de una de dos maneras:

- **En este repositorio**: `{ "type": "local", "path": "./plugins/gdrive" }`. La cadena simple `"./plugins/gdrive"` también funciona.
- **En un repositorio aparte**: `{ "source": "url", "url": "https://github.com/my-org/gdrive.git", "sha": "<full commit sha>" }`. Fija un `sha` para que las instalaciones sean reproducibles (obligatorio cuando [exiges versiones fijadas](#require-pinned-versions)).

Campos opcionales por plugin: `version`, `author`, `homepage`, `tags` y `keywords`.

### Añadir un catálogo (opcional)

Un catálogo `plugin-index.json` permite que el explorador del marketplace muestre las skills, los comandos, los hooks y los agentes de cada plugin antes de que nadie lo instale. Es solo para mostrar: las instalaciones funcionan sin él, y los equipos suelen generarlo en CI:

```json
{
  "version": 1,
  "plugins": {
    "gdrive": {
      "components": {
        "skills": [{ "name": "gdrive", "description": "Google Drive access" }]
      }
    }
  }
}
```

### Comprobarlo y compartirlo

Valida un plugin antes de publicarlo con `crok plugin validate [<path>]`, y etiqueta una versión a partir de la versión del manifiesto con `crok plugin tag [<path>] [--push]`. Luego indica a la gente el repositorio. Lo añaden una vez e instalan los plugins que quieran:

```bash
crok plugin marketplace add my-org/my-org-plugins   # GitHub shorthand, a git URL, or a local path
crok plugin install gdrive --trust
```

Para instalarlo automáticamente para todos en lugar de persona por persona, consulta [Distribuir en una organización](#distribute-across-an-organization).

---

## Distribuir en una organización

Los administradores controlan los plugins, los marketplaces y los servidores MCP mediante las capas TOML de crok más un archivo de política de Claude opcional:

- **`managed_config.toml` / `requirements.toml`** (y MDM de macOS) son política **nativa**. Pon aquí las listas de permitidos, las listas de denegados y las fijaciones cuando crok deba aplicarlas a todos los servidores y marketplaces, incluidos los definidos en la propia configuración del usuario o por plugins. `requirements.toml` / MDM es el nivel a prueba de manipulaciones; las copias de `~/.crok` en las que el usuario puede escribir son solo autoimpuestas.
- **El `managed-settings.json` de Claude** es **orientativo**. Sus restricciones de MCP y de marketplaces vinculan solo a sujetos **ajenos**: archivos de proyecto (`.grok/config.toml`, `.mcp.json`), configuraciones de Claude importadas, sobrescrituras de la CLI y servidores inyectados por el cliente. Nunca vinculan a sujetos nativos de grok (`config.toml` de usuario/sistema, definiciones aportadas por plugins, fijaciones de administrador). **Añadir** un marketplace o instalar una fuente nueva siempre se trata como ajeno, así que una lista estricta orientativa sigue rechazando las fuentes no incluidas en `marketplace add` / `plugin install`.

Las capas se combinan con **prevalece la más estricta**: cualquier denegación prevalece, toda fuente restringida debe permitir, y las fijaciones booleanas solo se endurecen (`false` se mantiene; un `true` posterior no puede desfijarlo). Tanto las claves de Claude en CamelCase como las de crok en snake_case se aceptan en TOML.

`crok inspect` (y `crok inspect --json`) muestra las listas cargadas de MCP y marketplaces, si `allowManagedMcpServersOnly` está en `off` / `advisory` / `enforced`, las fijaciones adicionales de marketplaces y las fijaciones que solo endurecen bajo **Enforced by policy**.

### Desplegar un marketplace para todos

Añade la fuente, y activa los plugins que quieras, en `managed_config.toml`:

```toml
[[marketplace.sources]]
name = "My Org Plugins"
git = "https://github.com/my-org/my-org-plugins.git"

# Plugins stay off until enabled. List plugin names (from `crok plugin list`)
# or full IDs (`<scope>/<hash>/<name>`).
[plugins]
enabled = ["gdrive"]
```

Para una instalación desatendida, sin ningún paso por persona, coloca también los archivos del plugin donde Crok los descubre y confía en ellos automáticamente: `~/.crok/plugins/`, o un directorio que gestione tu herramienta de gestión de dispositivos y al que apuntes con `[plugins].paths`. Después actívalos con `[plugins].enabled`.

Un espacio de trabajo gestionado también puede sincronizar skills con los usuarios directamente, sin un plugin. Las skills sincronizadas aparecen con el ámbito `server` y las administra el espacio de trabajo; una skill propia del usuario con el mismo nombre oculta la sincronizada. Consulta [Skills](08-skills.md).

### Restringir qué marketplaces se pueden añadir

Enumera las únicas fuentes git que la gente puede añadir. Cualquier otra URL de git se rechaza. Las entradas admitidas son `{ "source": "git", "url": "…" }` y `{ "source": "github", "repo": "owner/repo" }` (canonicalizada a `https://github.com/owner/repo.git`). Un `ref` / `branch` opcional se guarda en las fijaciones adicionales; no forma parte de la identidad de la lista de permitidos. Las entradas `local` de la lista estricta se descartan con una advertencia; nunca permiten nada.

Lo que restringe es que la clave esté **presente**: una lista vacía (`strict_known_marketplaces = []`), una lista cuyas entradas no se admiten todas, o una clave con el tipo incorrecto es un bloqueo total que rechaza todo añadido e instalación hasta que se corrija. Omite la clave para dejar los marketplaces sin restricciones.

Añadir una **ruta local** mientras hay una lista estricta vinculante se rechaza (las rutas nunca coinciden con una lista de permitidos de URL git; se falla en cerrado), a menos que una fijación `extraKnownMarketplaces` de **administrador** nombre esa ruta exacta. Una fijación de una capa `~/.crok` en la que el usuario puede escribir no puede crear esa excepción. Las fuentes git existentes que no cumplen la lista se descartan al cargar (`Marketplace source blocked by allowlist`).

```toml
# /etc/grok/requirements.toml  (native: binds every marketplace)
[[strict_known_marketplaces]]
source = "git"
url = "git@github.enterprise.example:ACME/my-org-plugins.git"

[[strict_known_marketplaces]]
source = "github"
repo = "ACME/more-plugins"
```

Las mismas listas funcionan en el `managed-settings.json` de Claude (orientativas para fuentes nativas de crok ya configuradas). La comparación de URL normaliza mayúsculas **solo en el esquema y el host**, y quita exactamente un `.git` final (`repo.git.git` es un repositorio distinto). Usa `crok inspect` para ver la lista de permitidos cargada.

Aprovisiona fuentes adicionales desde la política con `extraKnownMarketplaces` / `extra_known_marketplaces`. La primera capa que fija un nombre se lo queda; una fuente configurada que ya tenga ese nombre con una URL distinta no se sobrescribe (se registra en el log). `autoUpdate = false` en una fijación adicional desactiva la actualización automática **global** de plugins al iniciar la sesión (no hay un equivalente por marketplace en crok).

```toml
[extra_known_marketplaces.acme]
source = { source = "git", url = "https://github.com/ACME/my-org-plugins.git", ref = "main" }
```

### Restringir qué servidores MCP pueden ejecutarse

Crok aplica listas de permitidos y denegados de MCP desde cada capa de política TOML nativa y desde el `managed-settings.json` de Claude (orientativo; consulta más arriba). `crok inspect` imprime las listas combinadas.

Cada entrada de permitidos o denegados es una de estas:

| Campo | Coincide con |
| --- | --- |
| `serverUrl` / `server_url` | URL de un servidor HTTP/SSE. El host y la ruta siguen las reglas `serverUrl` de Claude en ambas listas: los comodines `*` coinciden con el host y la ruta por separado (`https://*.example.com/*` no puede coincidir con una ruta parecida en otro host); un patrón sin ruta (`https://mcp.example.com`, o con una `/` final sola) coincide con todas las rutas de ese host; un patrón con ruta coincide solo con esa ruta, así que usa `/mcp/*` para acotar una concesión. Las **entradas de permitidos** son más estrictas que Claude en esquema y puerto. El esquema es literal o un `*` solo (`*` coincide con los esquemas remotos admitidos, http y https, y nada más); un `*.example.com/*` sin esquema o un comodín de esquema parcial como el `http*://` de Claude nunca coincide y registra una advertencia al arrancar. Los puertos siguen siendo literales (un `:443` explícito en https y no indicar puerto son el mismo destino); un puerto con comodín como el `http://localhost:*/*` de Claude nunca coincide y registra una advertencia al arrancar: enumera cada puerto. Las **entradas de denegados** coinciden por host y ruta en todos los esquemas y puertos: `mcp.untrusted.example/*` y `http://mcp.untrusted.example:*/*` bloquean ambos ese host en cualquier esquema y puerto, sin advertencia. |
| `command` | Nombre del ejecutable stdio, coincidencia exacta con el comando configurado (no con el resto de argv). |
| `serverCommand` / `server_command` | argv de stdio, coincidencia exacta con `[command, args…]`. Un array parcial (no cadena o vacío) coincidiría con el comando equivocado: en una lista de permitidos no concede nada; en una lista de denegados bloquea la fuente (consulta más abajo). |
| `serverName` / `server_name` | Nombre de configuración en cualquier transporte. La comparación no distingue mayúsculas tras convertir los espacios en `_`; se quita un prefijo `grok_com_` del nombre en tiempo de ejecución. |

**Prevalece la denegación.** Un servidor que coincide con `deniedMcpServers` se bloquea aunque también coincida con `allowedMcpServers`. Si `allowedMcpServers` está presente, se bloquea todo servidor no incluido; una lista presente pero vacía (`allowed_mcp_servers = []`) bloquea todos los servidores que el archivo vincula, así que no la distribuyas como andamiaje. Un archivo solo con denegados bloquea los servidores indicados y deja en paz al resto (una lista de denegados vacía es inofensiva). Entre capas, un servidor debe superar **todas** las fuentes restringidas.

**Una configuración errónea bloquea en lugar de fallar en abierto.** Una clave de política con el tipo incorrecto (una tabla o una cadena donde va una lista), una clave escrita en ambas grafías con valores distintos, una lista de permitidos cuyas entradas no se admiten todas, o una entrada de denegados que no puede aplicarse (campos desconocidos, un `serverCommand` parcial, un `serverUrl` que nunca puede coincidir) bloquea la política MCP de ese archivo: todos los servidores que vincula quedan bloqueados con el motivo `locked down by policy (<file>)` hasta que se corrija el archivo. Los logs de arranque nombran el archivo y la clave problemática. Una entrada de **permitidos** inutilizable solo no concede nada.

`allowManagedMcpServersOnly = true` (o `allow_managed_mcp_servers_only`) es un bloqueo total: se requiere una coincidencia positiva con una entrada de permitidos incluso cuando la lista de permitidos está vacía. El TOML nativo aparece como `enforced` en inspect; lo que solo viene de Claude aparece como `advisory` (los servidores nativos de grok quedan exentos).

`enableAllProjectMcpServers = false` descarta el MCP de ámbito de proyecto a menos que el servidor también coincida con una entrada de permitidos.

```toml
# /etc/grok/requirements.toml
allow_managed_mcp_servers_only = true
enable_all_project_mcp_servers = false

[[allowed_mcp_servers]]
server_url = "https://*.example.com/*"

[[allowed_mcp_servers]]
command = "npx"

[[allowed_mcp_servers]]
server_command = ["npx", "@corp/mcp"]

[[allowed_mcp_servers]]
server_name = "linear"

[[denied_mcp_servers]]
command = "node"

[[denied_mcp_servers]]
server_url = "https://mcp.untrusted.example/*"
```

Las listas se aplican después de que Crok combine la configuración MCP de usuario, proyecto, plugins e importada. Un servidor bloqueado se descarta de la sesión (se registra como `MCP server blocked by managed settings policy`) con un motivo de coincidir con `deniedMcpServers`, no estar en `allowedMcpServers`, bloqueado por la política o la fijación de MCP de proyecto, junto con la ruta del archivo de política (inspect/JSON/logs conservan la ruta completa; los rechazos de cara al usuario muestran el nombre del archivo).

El despliegue también puede enviar servidores MCP a los usuarios directamente. Las listas de permitidos nativas siguen acotando lo que cualquier configuración, gestionada o personal, puede ejecutar.

### Desactivar la actualización automática de plugins al iniciar la sesión

`plugin_auto_update = false` / `pluginAutoUpdate = false` solo endurece. Esta fijación global es una clave propia de Crok, sin equivalente en Claude. Cuando está fijada, el inicio de sesión no analiza los marketplaces ni lanza actualizaciones por plugin (sin aviso). `crok plugin update` manual sigue funcionando. El `extraKnownMarketplaces.<name>.autoUpdate: false` por marketplace de Claude fija el mismo interruptor global.

### Exigir versiones fijadas

Rechaza cualquier instalación o actualización remota de un plugin que no esté fijada a un sha de commit completo:

```toml
[marketplace]
require_sha = true
```

También puedes definir `CROK_MARKETPLACE_REQUIRE_SHA=1`. Ambos solo endurecen la política; ninguno la vuelve a desactivar. Publica valores `sha` en el `plugin-index.json` de tu marketplace para que las instalaciones desde él cumplan la regla. Los plugins incluidos directamente dentro de un repositorio de marketplace se copian de la copia de trabajo de ese repositorio, así que fíjalos del mismo modo, con valores `sha` en `plugin-index.json`.

### Desactivar la interfaz de plugins

Para ocultar la interfaz de plugins y hooks, define esto en `pager.toml`:

```toml
disable_plugins = true
```

### Lo que esto no cubre

Los marketplaces distribuyen contenido de Crok: skills, comandos, agentes, hooks y configuraciones de servidores MCP. No instalan un programa en una máquina. Una skill o un servidor MCP que ejecuta un binario auxiliar (por ejemplo una herramienta de inicio de sesión personalizada) sigue necesitando que ese binario se entregue por separado, incluido en tu despliegue o enviado mediante tu herramienta de gestión de dispositivos.

---

## Solución de problemas

**Un plugin que instalaste no aparece.** Los plugins están desactivados hasta que se activan. Revisa `crok plugin list`, luego añade el nombre o el ID del plugin a `[plugins].enabled`, o pulsa `Space` sobre él en la pestaña Plugins. Recarga con `r` en la pestaña Plugins o inicia una sesión nueva.

**Las skills, los hooks o los servidores MCP de un plugin no se cargan.** Permanecen inactivos hasta que el plugin es de confianza. Reinstala con `--trust`, o coloca el plugin en `~/.crok/plugins/` (confianza automática). Consulta [Confianza y seguridad](#trust-and-security).

**Falta una skill o un servidor MCP de un marketplace.** Actualiza la fuente con `crok plugin marketplace update`, confirma que el plugin está instalado y activado y, si tu organización restringe las fuentes, comprueba que el marketplace sigue permitido (consulta [Distribuir en una organización](#distribute-across-an-organization)). Algunos servidores MCP requieren iniciar sesión y no aparecerán hasta que te autentiques.

**Un servidor MCP está configurado pero nunca arranca.** Puede que la política de la organización lo haya bloqueado. `crok inspect` enumera `allowedMcpServers` / `deniedMcpServers`, `mcpManagedServersOnly`, los archivos de política bloqueados y la fuente de cada servidor. Una coincidencia de denegación, una lista de permitidos / bloqueo que no concede el servidor, un archivo de política bloqueado o `enableAllProjectMcpServers = false` en un servidor de ámbito de proyecto lo descartan antes de lanzarlo. Consulta [Restringir qué servidores MCP pueden ejecutarse](#restrict-which-mcp-servers-can-run).

**Se rechaza añadir un marketplace.** Hay una lista `strictKnownMarketplaces` en vigor. Solo se pueden añadir las URL de git / GitHub indicadas; los añadidos con ruta local se rechazan a menos que una fijación `extraKnownMarketplaces` de administrador nombre esa ruta exacta. Si `crok inspect` muestra la lista como bloqueada, la clave está presente pero vacía, mal formada o solo nombra fuentes no admitidas, y no se puede añadir nada hasta que se corrija.

**Se rechaza una instalación por no estar fijada.** Tu despliegue exige commits fijados. Instala un commit exacto (`owner/repo@<sha>`), o usa un marketplace cuyo `plugin-index.json` publique valores `sha`. Consulta [Exigir versiones fijadas](#require-pinned-versions).

**Ver exactamente qué se cargó.** Ejecuta `crok inspect` (añade `--json` para una salida legible por máquinas) para enumerar cada plugin descubierto y las skills, los agentes, los hooks y los servidores MCP que aporta, cada uno etiquetado con su fuente `plugin: <name>`.

---

## Referencia

### Qué contiene un plugin

Un plugin es un directorio con cualquier combinación de:

- **Skills**: un directorio `skills/` con archivos SKILL.md
- **Comandos de barra**: un directorio `commands/`
- **Agentes**: un directorio `agents/`
- **Hooks**: un archivo `hooks/hooks.json`
- **Servidores MCP**: un archivo `.mcp.json`
- **Servidores LSP**: un archivo `.lsp.json`

Un manifiesto `plugin.json` opcional puede sobrescribir rutas o añadir metadatos; sin él, Crok descubre los componentes a partir de estos directorios estándar. Por ejemplo, un plugin `team-tools` podría incluir una skill de despliegue, un agente de revisión de código, hooks de pre-commit y un servidor MCP de Linear, instalados juntos en un solo paso.

Una skill o un comando puede incluir un **script auxiliar** junto a su SKILL.md (por ejemplo un archivo de Python al que llama). Pon el script en el plugin y haz que la skill lo ejecute por ruta relativa; se copia a la máquina junto con el plugin. El entorno de ejecución del script y los paquetes que importe deben estar ya presentes: los plugins entregan archivos, no entornos de ejecución ni binarios nativos (consulta [Lo que esto no cubre](#what-this-does-not-cover)).

### Dónde busca Crok los plugins

Crok descubre plugins en estas ubicaciones, por orden de prioridad. Los equivalentes de `.claude/plugins/` también funcionan, y cuando dos plugins comparten nombre gana el de mayor prioridad:

| Ubicación | Ámbito | Confianza |
|----------|-------|-------|
| `_meta.pluginDirs` (`session/new` / `session/load`) | Sesión, solo esa sesión | Confianza automática |
| `--plugin-dir` (el flag de `crok agent … stdio`) | Proceso, solo ese proceso de agente | Confianza automática |
| `.grok/plugins/` | Proyecto, compartido mediante control de versiones | Requiere confianza |
| `~/.crok/plugins/` | Usuario, todos los proyectos | Confianza automática |
| `[plugins].paths` (config) | Directorios personalizados que añades | Depende de la ubicación |

El campo `_meta.pluginDirs` de las solicitudes `session/new` y `session/load` carga plugins para una sola sesión; como el llamador proporciona el directorio, esos plugins son de confianza automáticamente y no persisten después de la sesión. `--plugin-dir` es el equivalente para todo el proceso en un proceso dedicado `crok agent … stdio`, repetible (`crok agent --no-leader --plugin-dir A --plugin-dir B stdio`), e ignorado en el modo líder, donde el líder compartido descubre sus propios plugins.

### Variables de entorno en los hooks de plugins

Los hooks de plugins reciben dos variables además del entorno estándar de los hooks:

| Variable | Descripción |
|----------|-------------|
| `GROK_PLUGIN_ROOT` | Ruta absoluta al directorio instalado del plugin. |
| `GROK_PLUGIN_DATA` | Ruta absoluta al directorio de datos escribible del plugin, para estado, cachés y logs. |

Crok las define y sobrescribe cualquier valor del mismo nombre en el mapa `env` del hook (también se definen los alias `CLAUDE_PLUGIN_ROOT` y `CLAUDE_PLUGIN_DATA`). Consulta la [guía de Hooks](10-hooks.md) para ver todas las variables que se pasan a los hooks.

### Atajos de teclado

Estas teclas funcionan en todas las pestañas del modal de plugins:

| Tecla | Acción |
|-----|--------|
| `Tab` / `Shift+Tab` | Pestaña siguiente / anterior |
| `j` / `k` o las flechas | Mover la selección |
| `Enter` | Expandir o contraer el elemento seleccionado |
| `/` | Buscar por nombre en la pestaña actual |
| `Esc` | Borrar la búsqueda, o cerrar el modal |
