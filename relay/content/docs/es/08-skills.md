# Skills

Los skills son paquetes de prompts reutilizables que amplían Crok con instrucciones específicas para una tarea. Te permiten capturar un procedimiento repetible una sola vez, en lugar de volver a explicarlo en cada sesión. El descubrimiento al inicio omite los skills y comandos de proyecto en carpetas que no son de confianza.

---

## ¿Qué son los skills?

Un skill es un directorio que contiene un archivo `SKILL.md`. Su cuerpo en markdown le dice a Crok cómo abordar un tipo concreto de tarea: instrucciones paso a paso, convenciones y patrones de uso de herramientas.

Usa un skill para un procedimiento repetible que es demasiado específico para AGENTS.md pero demasiado largo para volver a escribirlo. Crok activa un skill solo cuando se aplica a tu tarea actual.

---

## Ubicaciones de los skills

Crok descubre los skills en estos directorios, por orden de prioridad:

| Ubicación | Ámbito | Prioridad | Notas |
|----------|-------|----------|-------|
| `./.grok/skills/`, `./.grok/commands/` | Local (CWD) | La más alta | Skills del directorio actual / markdown de comandos heredados |
| `<repo_root>/.grok/skills/`, `…/commands/` | Repo | Media | Compartidos en todo el repo |
| `~/.crok/skills/`, `~/.crok/commands/` | Usuario | La más baja | Skills personales para todos los proyectos |
| `~/.claude/skills/`, `~/.claude/commands/` | Usuario | La más baja | Compatibilidad con Claude Code (configurable) |
| `./.claude/skills/`, `./.claude/commands/` | Local / Repo | Alta | Skills de Claude del proyecto y comandos de barra personalizados heredados |
| `~/.cursor/skills/` | Usuario | La más baja | Compatibilidad con Cursor (configurable) |
| `./.cursor/skills/` | Local / Repo | Alta | Skills de Cursor del proyecto (cuando la compatibilidad de skills de Cursor está activada) |

Crok elimina los skills duplicados por nombre: una ubicación de mayor prioridad prevalece sobre una de menor prioridad. Crok también analiza `.agents/skills/` (y `commands/`) en cada nivel (junto a `.grok/`) y recorre todos los directorios entre tu directorio de trabajo y la raíz del repo.

Los archivos `*.md` planos dentro de un directorio `commands/` se convierten en comandos de barra invocables por el usuario (el nombre del archivo sin extensión = el nombre del comando), igual que el formato heredado de comandos personalizados de Claude Code.

El descubrimiento de skills y comandos **no** usa `.gitignore`. Las rutas bajo las raíces de skills conocidas (`.grok/`, `.agents/`, `.claude/`, `.cursor/`) siempre se cargan cuando existen en disco: los equipos suelen ignorar `.claude/**` como configuración solo local y aun así esperan que funcionen los comandos de proyecto del estilo `/frontend`. Para ocultar un skill, usa `[skills] ignore` en la configuración (no las reglas de ignorado del repo).

Crok analiza por defecto los directorios de skills de Claude y de Cursor. Para dejar de analizar un proveedor, pon su celda `skills` en `false` en `[compat.cursor]` o `[compat.claude]` dentro de `~/.crok/config.toml`, o pon la variable de entorno `CROK_CURSOR_SKILLS_ENABLED` o `CROK_CLAUDE_SKILLS_ENABLED` en `false`. Consulta [Configuración](05-configuration.md#harness-compatibility) para más detalles. Crok siempre filtra los skills predeterminados conocidos que incluyen los proveedores (como `shell`, `canvas` y `statusline` de Cursor), independientemente de estos ajustes.

### Directorios de skills adicionales

Añade directorios, excluye rutas o desactiva skills concretos mediante `[skills]` en `~/.crok/config.toml`:

```toml
[skills]
paths = ["~/my-team-skills"]          # Additional directories to scan
ignore = ["~/my-team-skills/wip"]     # Paths to exclude (hidden entirely)
disabled = ["wip-skill"]              # Skill names to keep listed but inactive
```

Cada entrada de `paths` es un archivo `SKILL.md` o un directorio que Crok recorre de forma recursiva. `ignore` oculta un skill por completo; `disabled` lo mantiene en la lista pero lo excluye del prompt del sistema y de la invocación. `paths` y `ignore` aceptan rutas del sistema de archivos y admiten la expansión de `~`; `disabled` acepta nombres de skills.

`[paths] extra_skill_dirs` lo escribe `/import-claude`. No inyecta skills. Pon los directorios adicionales en `[skills] paths`.

---

## Crear un skill

### Estructura de directorios

Cada skill vive en su propio directorio con un archivo `SKILL.md`:

```
~/.crok/skills/
  commit/
    SKILL.md
  review-pr/
    SKILL.md
  deploy/
    SKILL.md
```

### Formato de SKILL.md

Un archivo de skill tiene un frontmatter YAML seguido de instrucciones en markdown:

```markdown
---
name: commit
description: Create well-formatted git commits following conventional commit standards. Use when the user wants to commit changes or asks for /commit.
---

# Git Commit Skill

Review staged changes and create a commit with a clear, conventional message.

## Steps

1. Run `git diff --staged` to see changes
2. Summarize what changed and why
3. Create commit message following conventional commits format
4. Run `git commit -m "..."` with the message
```

### Campos básicos del frontmatter

| Campo | Descripción |
|-------|-------------|
| `name` | Identificador del skill. Usa letras minúsculas, dígitos y guiones, hasta 64 caracteres. Crok normaliza los espacios y los guiones bajos a guiones. Si omites `name`, Crok usa el nombre del directorio del skill. |
| `description` | Qué hace el skill y cuándo usarlo. Crok lo lee para decidir si invoca el skill. Si lo omites, Crok usa el primer párrafo del cuerpo. |

Escribe una `description` específica. Determina cuándo Crok invoca el skill automáticamente. Nombra las frases que lo activan y los casos de uso.

### Campos opcionales del frontmatter

Las claves del frontmatter de varias palabras usan kebab-case (las de una sola palabra, como `model`, se escriben tal cual).

| Campo | Descripción |
|-------|-------------|
| `when-to-use` | Frases que activan la invocación automática, separadas de `description`. |
| `allowed-tools` | Herramientas que usa el skill, como una lista YAML o una cadena separada por comas o espacios. |
| `argument-hint` | Texto de ayuda que se muestra en el autocompletado de comandos de barra (por ejemplo, `commit message`). |
| `user-invocable` | Si puedes ejecutar el skill como comando de barra. Por defecto es `true`; ponlo en `false` para ocultarlo de los comandos de barra. (Para impedir que el modelo invoque un skill, usa `disable-model-invocation`.) |
| `disable-model-invocation` | Cuando es `true`, solo tu comando de barra ejecuta el skill: el modelo no puede invocarlo automáticamente. Por defecto es `false`. |
| `model` | Modelo alternativo para ejecutar el skill. |
| `effort` | Nivel de esfuerzo de razonamiento alternativo. |
| `license` | Identificador de la licencia (por ejemplo, `Apache-2.0`). |
| `compatibility` | Requisitos del entorno (por ejemplo, `Requires git, docker, jq`). |
| `metadata` | Pares clave-valor de cadenas arbitrarias. Crok promueve `metadata.author` y `metadata.short-description` para mostrarlos. |

---

## Crear skills con /create-skill

El comando `/create-skill` te guía de forma interactiva para crear un skill nuevo. Crok te pregunta qué quieres, redacta los archivos y los escribe en disco.

### Cómo funciona

Cuando ejecutas `/create-skill`, Crok:

1. **Recopila los requisitos.** Crok te pregunta el nombre del skill, el ámbito donde guardarlo y una descripción del flujo de trabajo que quieres capturar. Usa un nombre con letras minúsculas, dígitos y guiones (de 2 a 64 caracteres, que empiece y termine con una letra o un dígito).

2. **Redacta la descripción.** Crok escribe una `description` que indica qué hace el skill, las frases que lo activan y el nombre del comando de barra. Apruebas o editas el borrador antes de continuar.

3. **Crea el directorio del skill.** Crok crea el directorio `<scope>/.grok/skills/<name>/`, además de los subdirectorios `scripts/` o `references/` cuando el skill los necesita.

4. **Escribe SKILL.md.** Crok escribe el frontmatter (`name` y `description`) y un cuerpo en markdown con las instrucciones, junto con los archivos de apoyo que haga falta.

5. **Verifica y confirma.** Crok vuelve a leer el archivo, confirma que se escribió correctamente y te dice cómo ejecutar el skill.

### Elegir un ámbito

Crok pregunta dónde guardar el skill:

- **Proyecto** (`<repo_root>/.grok/skills/<name>/`): disponible solo en este repositorio y compartible con tus compañeros mediante el control de versiones. Crok recomienda este ámbito dentro de un repositorio git.
- **Usuario** (`~/.crok/skills/<name>/`): disponible en todos tus proyectos.

Para distribuir un skill a todo un equipo u organización, empaquétalo en un plugin y publícalo a través de un marketplace. Consulta [Crea tu propio marketplace](09-plugins.md#create-your-own-marketplace) y [Distribuir en una organización](09-plugins.md#distribute-across-an-organization).

El skill nuevo aparece en el menú de barra en unos segundos, porque Crok recarga los skills cuando cambian los archivos en disco.

---

## Usar skills

### Ejecutar un skill por su nombre

Cada skill es un comando de barra con el nombre del skill. Ejecútalo escribiendo su nombre:

```
/commit              # Runs the "commit" skill
/review-pr           # Runs the "review-pr" skill
```

Al ejecutar un skill, sus instrucciones se cargan en la conversación y se indica al modelo que las siga. Para pasar argumentos, escríbelos después del nombre:

```
/commit fix the build
```

Para explorar tus skills, escribe `/` para abrir el menú de comandos de barra. Crok lista todos los comandos integrados y los skills, y los filtra a medida que escribes. Para listar los skills desde la línea de comandos, ejecuta `crok inspect` (consulta [Ver los detalles de un skill](#viewing-skill-details)).

### Nombres cualificados

Cuando el nombre de un skill coincide con el de otro skill o el de un comando integrado, Crok mantiene **ambos** invocables. El comando integrado conserva el nombre simple (`/compact`, `/model`, …). El skill se anuncia con un nombre cualificado con el prefijo de su ámbito: `local:`, `repo:`, `user:` o el nombre del plugin:

```
/local:commit        # The "commit" skill from ./.grok/skills/
/user:commit         # The "commit" skill from ~/.crok/skills/
/acme:login          # A plugin skill named "login" (built-in /login is unchanged)
```

Al escribir `/compact` en el menú de barra se muestran ambas filas, con una etiqueta alineada a la derecha, **built-in** o **skill · plugin-name**, para que puedas distinguirlas. Renombra el skill (o su directorio) si prefieres que el `/name` simple sea el del skill.

`crok inspect` etiqueta los skills en conflicto con `[collides with /login → /acme:login]`.

### Invocación automática

Crok puede invocar un skill por su cuenta cuando reconoce una tarea relevante. Crok compara tu prompt con los campos `description` y `when-to-use` del skill, así que escribe ambos para describir la situación que lo activa.

Por ejemplo, si la descripción de un skill dice «Use when the user wants to commit changes», decir «commit my changes» puede activar ese skill automáticamente. Para exigir un comando de barra explícito e impedir la invocación automática, define `disable-model-invocation: true` en el frontmatter.

---

## Ver los detalles de un skill

Ejecuta `crok inspect` para ver todos los skills que Crok descubre, junto con el resto de tu configuración:

```bash
crok inspect          # Human-readable summary
crok inspect --json   # Machine-readable report
```

En la salida legible, la sección Skills lista el nombre de cada skill y su origen: `project`, `user`, `bundled`, `config` (una entrada de `[skills].paths`), `server` (skills sincronizados desde la tienda de skills en los espacios de trabajo gestionados) o `plugin: <name>`. Crok etiqueta con `[disabled]` cualquier skill desactivado mediante `[skills].disabled` o procedente de una superficie de proveedor desactivada.

El informe respeta tu configuración de `[skills]` igual que lo hace una sesión en vivo: se listan los skills de `paths`, se ocultan los skills bajo un prefijo de `ignore`, y los skills nombrados en `disabled` siguen listados pero etiquetados con `[disabled]`.

El informe `--json` incluye el detalle completo de cada skill: su `name`, `description`, `source` (con la ruta al archivo SKILL.md) y el indicador `userInvocable`. Los skills cuyo nombre simple de barra está en disputa, ya sea por un comando integrado o por otro skill, incluyen además `collidesWith` (el nombre en disputa) e `invocableAs` (el comando cualificado que debes escribir).

---

## Skills incluidos y de plugins

Crok distribuye los skills de la plataforma por separado de tus skills personales. Los skills incluidos se guardan en caché en `~/.crok/bundled/skills/`; Crok nunca los escribe en `~/.crok/skills/`. Un skill local, de repo o de usuario con el mismo nombre prevalece sobre la copia incluida. `crok inspect` etiqueta cada definición según su origen real. (Un skill de plugin con el mismo nombre no prevalece sobre un skill nativo; sigue disponible con su forma cualificada `plugin:name`.)

Los skills también pueden venir de plugins. Cuando instalas un plugin que incluye skills, aparecen junto a tus skills de usuario y de proyecto. `crok inspect` etiqueta cada skill proporcionado por un plugin con su origen como `plugin: <name>`.

Consulta la [guía de plugins](09-plugins.md) para saber más sobre la instalación de plugins que proporcionan skills.

---

## Buenas prácticas

1. **Escribe descripciones específicas.** La descripción impulsa la invocación automática. «Create git commits» es demasiado vago; «Create well-formatted git commits following conventional commit standards. Use when the user wants to commit changes or asks for /commit.» funciona mejor.

2. **Incluye pasos concretos.** Los skills funcionan mejor cuando le dan a Crok un procedimiento claro y ordenado que seguir.

3. **Haz referencia a las herramientas por su nombre.** Cuando un skill depende de herramientas concretas (como `run_terminal_cmd` o `search_replace`), nómbralas para que el modelo sepa cuáles usar.

4. **Mantén los skills enfocados.** Escribe un skill por flujo de trabajo. Un skill «deploy» y un skill «rollback» funcionan mejor que un único skill «deploy-and-rollback».

5. **Pon los skills del proyecto bajo control de versiones.** Haz commit de `.grok/skills/` en tu repositorio para que se beneficie todo el equipo. Los skills de usuario en `~/.crok/skills/` siguen siendo personales y no se comparten.

6. **Pruébalo ejecutándolo.** Invoca `/name` y confirma que el skill funciona antes de confiar en la invocación automática.

7. **Mantén el cuerpo por debajo del límite de lectura de archivos.** Crok incorpora como máximo los primeros 25.000 tokens del cuerpo de un skill (el mismo límite que `read_file`). Pon el material de referencia largo en archivos hermanos e indica a Crok que los lea con un desplazamiento y un límite de líneas.
