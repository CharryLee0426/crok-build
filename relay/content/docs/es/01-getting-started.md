# Primeros pasos

Crok Build es un asistente de programación con IA para la terminal, construido a partir de un fork personal de Grok Build. Se ejecuta como una TUI (interfaz de usuario de terminal) que entiende tu código, ejecuta comandos de shell, edita archivos, busca en la web y gestiona tareas.

Puedes usarlo de forma interactiva como una TUI a pantalla completa, ejecutarlo sin interfaz para scripts y CI/CD, o integrarlo en editores mediante el Agent Client Protocol (ACP).

---

## Instalación

Instala Crok desde una release firmada de GitHub (el `.dmg` de Crok Desktop en macOS, o el tarball del binario independiente `crok`), o compílalo desde un checkout del repositorio (consulta el README del repositorio para ver los requisitos de la toolchain de Rust):

```bash
make deploy          # builds the release TUI and installs ~/.local/bin/crok
```

Añade `~/.local/bin` a tu `PATH` y verifica la instalación:

```bash
crok --version
```

`crok upgrade` instala la última release de este fork desde GitHub sobre lo que ya tienes instalado: un `crok` independiente en su propia ruta, o Crok Desktop dentro de su propio bundle cuando es la copia incluida en la app (el **Check for Updates…** de la app hace lo mismo). Una release debe cumplir el requisito de firma del código instalado, que es lo que usa macOS para conservar los permisos de Accesibilidad, Grabación de pantalla y demás, de modo que una actualización los mantiene; una que no lo cumpla se rechaza a menos que añadas `--allow-new-signature`. Una compilación desde código fuente dentro de un checkout no se reemplaza; haz pull y ejecuta `make deploy` de nuevo allí. El `crok update` propio de grok permanece desactivado, porque instalaría el grok oficial. En macOS, Crok Desktop incluye su propia copia de `crok` y puede enlazarla en `/usr/local/bin`.

Crok se instala junto a un `grok` oficial y guarda su estado en `~/.crok`. Para empezar con los ajustes y las sesiones de un grok existente, ejecuta `make import-grok-config` una vez desde el checkout.

Para obtener un repositorio a través de Grove (NFS en macOS, FUSE en Linux), activa
`crok clone` con `[clone] enabled = true` en la configuración de Grove, `CROK_CLONE=1`,
o el atajo que activa ambos `CROK_GROVE=1` / `[cli] grove = true` en
`~/.crok/config.toml`:

```bash
crok clone <url> [dir]
```

Por defecto hace un checkout de profundidad 1 de la rama seleccionada. Pasa `--full-history`
para un clon completo. Activar el clon es independiente de los worktrees de Grove de sesión / `-w` (el atajo anterior activa ambos; los ajustes específicos tienen prioridad).
Consulta [crok clone](27-grok-clone.md) y la
[referencia de configuración](26-config-reference.md).

---

## Primer inicio

Inicia Crok ejecutando:

```bash
crok
```

En el primer inicio sin credenciales de proveedor, Crok te pregunta en qué proveedor quieres iniciar sesión: OpenAI Codex (una suscripción de ChatGPT), OpenRouter, DeepSeek, un GLM Coding Plan, la API de Claude o la Meta Model API. También puedes iniciar sesión de antemano:

```bash
crok login openai-codex
crok login openrouter
crok login deepseek      # asks for an API key
crok login anthropic     # Claude API; asks for an API key
crok login meta          # Meta Model API; asks for an API key
crok login glm           # GLM Coding Plan from z.ai; glm-cn for bigmodel.cn
```

Las credenciales de los proveedores se guardan en `~/.crok/provider-auth/` y persisten entre sesiones; los tokens de Codex se renuevan automáticamente. Para CI/CD o entornos sin navegador, define `OPENROUTER_API_KEY` en su lugar:

```bash
export OPENROUTER_API_KEY="sk-or-..."
crok
```

Las cuentas de xAI no son compatibles; usa los modelos Grok a través de OpenRouter (por ejemplo `openrouter/x-ai/grok-4`). Consulta [Autenticación](02-authentication.md) para más detalles.

---

## Interacción básica

Una vez autenticado, Crok presenta una TUI a pantalla completa con dos áreas principales:

- **Scrollback** -- el historial de la conversación, con tus prompts, las respuestas de Crok, las llamadas a herramientas, las ediciones de archivos y más.
- **Prompt** -- el área de entrada en la parte inferior donde escribes los mensajes.

Escribe un mensaje y pulsa `Enter` para enviarlo. Crok lee archivos, ejecuta comandos y edita código según haga falta. Cada ejecución de una herramienta se muestra en el scrollback en tiempo real.

Pulsa `Tab` para mover el foco entre el prompt y el scrollback. Mientras se ejecuta un turno, `Ctrl+C` lo cancela una vez que el compositor está vacío; con un borrador, la primera pulsación solo lo borra. `Esc` nunca cancela un turno; durante un turno muestra un recordatorio para usar `Ctrl+C`. En reposo, pulsa `Esc` dos veces en menos de 800 ms para borrar un prompt no vacío o (con el prompt vacío y mensajes en la conversación) para abrir el rebobinado; consulta [Atajos de teclado](03-keyboard-shortcuts.md#escape). Con el foco en el scrollback, usa las teclas de flecha para seleccionar entradas y para contraerlas o expandirlas. Para navegar con `j`/`k` y plegar con `h`/`l`, activa el modo Vim.

### Referencias a archivos

Usa `@` en tu prompt para adjuntar archivos:

```
@src/main.rs              # Attach a file
@src/main.rs:10-50        # Attach lines 10-50
@src/                     # Browse a directory
```

El operador `@` abre un selector de archivos difuso. Por defecto respeta `.gitignore` y oculta los dotfiles. Añade el prefijo `!` para buscar archivos ocultos:

```
@!.github                 # Search hidden files
@!.env                    # Attach a .env file
```

### Permisos

Por defecto, Crok pide permiso antes de ejecutar comandos de shell o editar archivos. Puedes aprobar uno a uno o activar el modo de aprobación permanente:

- Pulsa `Ctrl+O` para activar o desactivar el modo de aprobación permanente
- Usa la opción `--yolo` al iniciar: `crok --yolo`
- Escribe `/always-approve` en el prompt para activar o desactivar el modo

---

## Conceptos clave

### Sesiones

Cada conversación es una **sesión**. Las sesiones se guardan automáticamente en `~/.crok/sessions/` y se pueden reanudar más tarde. Cada sesión registra el historial completo de la conversación, las llamadas a herramientas, las ediciones de archivos y el estado de las tareas.

- Iniciar una sesión nueva: `Ctrl+N` o `/new`
- Reanudar una sesión anterior: `/resume` en la TUI, o `--resume <ID>` desde la CLI
- Continuar la sesión más reciente: `crok -c`

### Scrollback

El scrollback es el área principal de visualización. Muestra:

- **Prompts del usuario** -- tus mensajes, mostrados como encabezados fijos
- **Mensajes del agente** -- las respuestas de Crok con renderizado completo de markdown y resaltado de sintaxis
- **Bloques de razonamiento** -- el proceso de razonamiento de Crok (plegables)
- **Llamadas a herramientas** -- ediciones de archivos (con diffs en línea), ejecuciones de comandos, resultados de búsqueda y más
- **Listas de tareas** -- elementos TODO que siguen el progreso

Contrae o expande la entrada seleccionada con las flechas `Left`/`Right` (o `h`/`l` y `e` en modo Vim). En modo Vim, pulsa `y` para copiar su contenido e `Y` para copiar sus metadatos (por ejemplo, el comando que se ejecutó). Pulsa `Enter` para abrirla en el visor de pantalla completa (en cualquier modo).

### Herramientas

Crok tiene herramientas integradas para:

| Herramienta | Descripción |
|------|-------------|
| `read_file` / `search_replace` | Leer y editar archivos con cambios precisos por línea |
| `grep` | Búsqueda con regex en todo tu código (con tecnología de ripgrep) |
| `list_dir` | Listar el contenido de un directorio |
| `run_terminal_command` | Ejecutar comandos de shell |
| `web_search` / `web_fetch` | Buscar en la web y obtener URLs |
| `todo_write` | Crear y gestionar listas de tareas |
| `spawn_subagent` | Lanzar sesiones de subagentes en paralelo |
| `memory_search` | Buscar en la memoria entre sesiones |

Las herramientas se pueden ampliar con [servidores MCP](05-configuration.md#mcp-servers) para integraciones como GitHub, bases de datos y más.

### Comandos de barra

Escribe `/` en el prompt para acceder a los comandos. Ofrecen acciones rápidas sin escribir un prompt completo:

```
/model openrouter/x-ai/grok-4     # Switch model
/compact                          # Compress conversation history
/always-approve                   # Toggle always-approve mode
/new                              # Start a new session
```

Consulta [Comandos de barra](04-slash-commands.md) para la referencia completa.

---

## Opciones de inicio habituales

```bash
# Launch the interactive TUI and submit an initial prompt as the first turn
crok "fix the failing auth test and run it"

# Initial prompt in a new git worktree. Use --worktree=<name> (with `=`) so the
# prompt isn't swallowed as the worktree name — `crok -w "refactor module X"`
# would treat "refactor module X" as the worktree label, not the prompt.
crok --worktree=feat "refactor module X"

# Base the worktree on a specific branch (e.g. main) instead of the current HEAD:
crok -w --ref main "implement feature from main"


# Start in a specific project directory
crok --cwd ~/projects/my-app

# Add project-specific rules
crok --rules "Always use TypeScript. Prefer functional components."

# Auto-approve all tool executions
crok --yolo

# Use a specific model
crok -m openrouter/x-ai/grok-4

# Resume a previous session
crok --resume <session-id>

# Continue the most recent session
crok -c

# Experimental scrollback-native render mode. Sticky: plain `crok` reopens in
# the mode last chosen via --minimal/--fullscreen (or /minimal//fullscreen).
crok --minimal

# Back to the standard fullscreen TUI (and make it sticky again)
crok --fullscreen

# Headless mode (for scripts)
crok -p "Explain this codebase"
```

---

## Modo sin interfaz

Ejecuta Crok de forma no interactiva para scripts, CI/CD y automatización:

```bash
crok -p "Your prompt here"
```

Formatos de salida:

| Formato | Opción | Descripción |
|--------|------|-------------|
| `plain` | (por defecto) | Texto legible para personas |
| `json` | `--output-format json` | Un único objeto JSON con `text`, `stopReason`, `sessionId` y `requestId` |
| `streaming-json` | `--output-format streaming-json` | Flujo de eventos NDJSON para procesamiento en tiempo real |

Ejemplo de uso en CI/CD:

```bash
crok -p "Review changes for bugs" --output-format json --yolo | jq -r '.text'
```

---

## Reglas del proyecto (AGENTS.md)

Añade instrucciones por proyecto creando un archivo `AGENTS.md` en tu repositorio. Crok lee estos archivos e inyecta su contenido como un mensaje de instrucciones del proyecto al comienzo de la conversación:

```
~/.crok/AGENTS.md           # Global rules (apply to all projects)
<repo-root>/AGENTS.md       # Repository-level rules
<cwd>/AGENTS.md             # Directory-level rules (highest priority)
```

Los archivos más profundos tienen prioridad. Crok también lee los archivos `CLAUDE.md` por compatibilidad.

---

## Adónde ir después

| Documento | Qué aprenderás |
|----------|-------------------|
| [Autenticación](02-authentication.md) | Inicio de sesión con OpenRouter y OpenAI Codex, y claves de la API de Claude, DeepSeek, la Meta Model API y el GLM Coding Plan |
| [Atajos de teclado](03-keyboard-shortcuts.md) | Referencia completa de todos los atajos de teclado |
| [Comandos de barra](04-slash-commands.md) | Todos los comandos `/` disponibles |
| [Configuración](05-configuration.md) | config.toml, pager.toml, variables de entorno |
