# Reglas de proyecto (AGENTS.md)

Las reglas de proyecto te permiten configurar Crok por proyecto o por directorio. Al colocar un archivo AGENTS.md en tu repositorio, puedes definir convenciones de código, instrucciones de compilación, guías de estilo y cualquier otra instrucción que Crok deba seguir al trabajar en ese código. La carga al inicio requiere la confianza de la carpeta (`--trust` o una concesión interactiva).

---

## ¿Qué son las reglas de proyecto?

Las reglas de proyecto son archivos Markdown que Crok lee y añade a su contexto. Crok sigue su contenido en cada interacción dentro de ese árbol.

Es el mecanismo principal para enseñarle a Crok las convenciones de tu proyecto, de modo que no tengas que repetirlas en cada sesión.

---

## Nombres de archivo admitidos

Crok busca estos nombres de archivo (en este orden) en cada directorio:

- `Agents.md`
- `Claude.md`
- `CLAUDE.md`
- `CLAUDE.local.md`
- `AGENT.md`
- `AGENTS.md`

Crok carga todos los archivos coincidentes de un directorio, así que una carpeta que contiene tanto `AGENTS.md` como `CLAUDE.md` aporta ambos. En sistemas de archivos que no distinguen mayúsculas, los nombres que se resuelven al mismo archivo (como `Agents.md` y `AGENTS.md`) se deduplican y se cuentan una sola vez. `Claude.md`, `CLAUDE.md` y `CLAUDE.local.md` se admiten por compatibilidad con los flujos de trabajo de Claude Code. Cuando la compatibilidad con Claude está activada (el valor por defecto), Crok también analiza tu directorio personal `~/.claude/` en busca de estos nombres de archivo y, en cada nivel de directorio, comprueba `.claude/CLAUDE.md` y `.claude/CLAUDE.local.md`, las ubicaciones que Claude Code usa para la memoria del proyecto. Con la compatibilidad con Cursor activada, el directorio personal `~/.cursor/` se analiza de la misma forma.

### Directorios de reglas

Además de los archivos AGENTS.md, Crok analiza los archivos `*.md` de los directorios de reglas en cada nivel (`<dir>`) desde la raíz del repositorio hasta el directorio de trabajo actual:

| Ubicación | Notas |
|----------|-------|
| `<dir>/.grok/rules/` | Siempre se analiza |
| `<dir>/.claude/rules/` | Compatibilidad con Claude (configurable) |
| `<dir>/.cursor/rules/` | Compatibilidad con Cursor (configurable) |

Crok también analiza las reglas del directorio personal, sin importar desde dónde se inicie. Estas raíces ya son específicas de cada proveedor, así que las reglas viven directamente bajo `rules/`:

| Ubicación | Notas |
|----------|-------|
| `$CROK_HOME/rules/` (por defecto `~/.crok/rules/`) | Siempre se analiza; se aplica a todos los proyectos |
| `~/.claude/rules/` | Controlado por `compat.claude.rules` |
| `~/.cursor/rules/` | Controlado por `compat.cursor.rules` |
| Cada entrada de `[paths] extra_rule_dirs` | Cualquier directorio absoluto que indiques en `config.toml`; se expande `~` |

Las reglas personales se cargan primero, en el orden de la tabla, seguidas de los archivos del proyecto desde la raíz del repositorio hasta el directorio actual. Dentro de cada directorio de reglas, los archivos van en orden alfabético. Para cargar reglas desde un directorio que no sea una de las ubicaciones integradas, indícalo bajo `[paths]`:

```toml
[paths]
extra_rule_dirs = ["~/team-rules", "/opt/company/grok-rules"]
```

Cada `*.md` directamente dentro de un directorio indicado se carga como una regla (los subdirectorios no se analizan), en todos los proyectos y sin depender de la confianza de la carpeta, del `.gitignore` del repositorio ni de las celdas de compatibilidad; el modelo las recibe como reglas de usuario y `crok inspect` las lista como `global`. Las entradas deben ser absolutas o empezar por `~/`; una entrada relativa o inexistente no carga nada. `/import-claude` escribe aquí tus `~/.claude/rules/` existentes para que sigan cargándose después de desactivar el análisis de compatibilidad con Claude. Las celdas `rules` de cada proveedor controlan tanto las reglas personales como las de proyecto, con independencia de las celdas `agents` correspondientes. La celda `agents` de Claude controla los archivos con nombre bajo `~/.claude/` y los `<dir>/.claude/CLAUDE*.md` del proyecto; los nombres genéricos de nivel superior como `Claude.md`, `CLAUDE.md` y `CLAUDE.local.md` siguen reconociéndose. Consulta [Configuración](05-configuration.md#harness-compatibility).

---

## Cómo funciona el descubrimiento

Crok busca las reglas de proyecto en este orden:

1. **Reglas personales**: `$CROK_HOME`, luego las fuentes `~/.claude/` y `~/.cursor/` activadas, luego `[paths] extra_rule_dirs`
2. **Reglas del repositorio**: si estás dentro de un repositorio git, cada directorio desde la raíz del repositorio hasta el directorio de trabajo actual (inclusive)
3. **Solo el cwd**: si no estás dentro de un repositorio git, solo el directorio de trabajo actual

### Ejemplo

Dada esta estructura de proyecto:

```
~/projects/my-app/
  AGENTS.md              # "Use TypeScript. Follow ESLint rules."
  src/
    AGENTS.md            # "Prefer functional components."
    components/
      AGENTS.md          # "Use CSS modules for styling."
```

Cuando Crok se ejecuta en `~/projects/my-app/src/components/`, carga los tres archivos. Las instrucciones se acumulan, así que Crok ve todas.

### Los archivos más profundos tienen prioridad

Crok ordena los archivos desde la raíz del repositorio hasta el directorio de trabajo actual, de modo que los archivos de directorios más profundos aparecen después en su contexto y tienen prioridad cuando las instrucciones entran en conflicto. En el ejemplo anterior, si la raíz dice «Use styled-components» pero `components/AGENTS.md` dice «Use CSS modules», gana la instrucción de CSS modules porque aparece después.

### Comportamiento de carga automática

- Crok carga automáticamente los archivos desde la raíz del repositorio hasta el directorio de trabajo actual al iniciar la sesión.
- Cuando Crok lee, lista o edita archivos en directorios fuera de ese conjunto inicial, detecta los archivos de instrucciones de proyecto que haya allí, anota sus rutas y los lee cuando se aplican a la tarea.

---

## Qué poner en las reglas de proyecto

### Convenciones de código

```markdown
# Coding Standards

- Use TypeScript for all new code
- Prefer functional components with hooks over class components
- Use `const` by default; only use `let` when reassignment is needed
- Maximum line length: 100 characters
```

### Instrucciones de compilación y pruebas

```markdown
# Build & Test

- Run `npm test` before committing
- Use `npm run lint` to check code style
- Build with `npm run build` -- ensure no TypeScript errors
- Integration tests: `npm run test:e2e` (requires Docker)
```

### Guías de estilo

```markdown
# Style Guide

- Follow the Airbnb JavaScript Style Guide
- Use 2-space indentation
- Always use trailing commas in multi-line arrays/objects
- Prefer template literals over string concatenation
```

### Requisitos de PR y de commits

```markdown
# Version Control

- Write commit messages in conventional commits format
- Prefix branch names with `feature/`, `fix/`, or `chore/`
- All PRs require at least one approval before merge
- Squash-merge feature branches
```

### Notas de arquitectura

```markdown
# Architecture

- API routes go in `src/routes/` with one file per resource
- Business logic goes in `src/services/`
- Database queries go in `src/repositories/`
- Never import from `src/routes/` in `src/services/`
```

---

## Limitar reglas a subdirectorios

Los archivos AGENTS.md se aplican a todo el árbol de directorios cuya raíz es su carpeta. Úsalo para dar instrucciones distintas a diferentes partes de tu código:

```
my-monorepo/
  AGENTS.md                    # Monorepo-wide rules
  packages/
    frontend/
      AGENTS.md                # "Use React. Prefer CSS modules."
    backend/
      AGENTS.md                # "Use Express. Follow REST conventions."
    shared/
      AGENTS.md                # "No framework-specific code in this package."
```

---

## Opciones de reglas de sesión

Para añadir reglas a una sola sesión sin editar archivos, pasa `--rules` (alias `--append-system-prompt`):

```bash
crok --rules "Always use TypeScript. Prefer functional components."
```

Crok añade este texto al final del prompt del sistema de la sesión. Úsalo para personalizaciones específicas de una sesión.

Para reemplazar por completo el prompt del sistema, pasa `--system-prompt-override` (alias `--system-prompt`). Crok usa el texto tal cual y omite tanto el prompt del sistema por defecto como `--rules`. (En cambio, el texto pasado con `--rules` se envuelve en un bloque `<human_rules>` y se añade al prompt por defecto.)

---

## Tamaño de los archivos

Crok carga cada archivo de instrucciones de proyecto completo; no hay límite de caracteres ni truncado. Aun así, mantén las instrucciones concisas y centradas. Las reglas más cortas y específicas son más fáciles de seguir para Crok que las largas, y cada archivo que cargas consume contexto.

---

## Filtrado por gitignore

Los archivos ignorados por `.gitignore` se omiten durante el descubrimiento. Para mantener los ajustes personales fuera del repositorio compartido, añade a gitignore un nombre de archivo reconocido como `CLAUDE.local.md`:

```gitignore
# .gitignore
CLAUDE.local.md
```

Como archivos de instrucciones de nivel superior, Crok descubre solo los nombres de archivo reconocidos que figuran en [Nombres de archivo admitidos](#supported-file-names), no nombres personalizados como `AGENTS.local.md` o `notes.md`. (Dentro de un directorio de reglas como `.grok/rules/`, se carga cada archivo `*.md` sin importar su nombre.)

---

## El directorio de proyecto .grok/

Además de los archivos AGENTS.md, el directorio `.grok/` en la raíz de tu proyecto puede contener configuración adicional a nivel de proyecto:

| Ruta | Propósito |
|------|---------|
| `.grok/config.toml` | Servidores MCP, plugins y reglas de permisos con ámbito de proyecto (los demás ajustes se cargan solo desde `~/.crok/config.toml`) |
| `.grok/skills/` | Definiciones de skills con ámbito de proyecto |
| `.grok/plugins/` | Plugins con ámbito de proyecto |
| `.grok/agents/` | Definiciones de agentes con ámbito de proyecto |
| `.grok/hooks/` | Hooks de ciclo de vida con ámbito de proyecto |
| `.grok/lsp.json` | Configuración del servidor LSP |

Todo esto es opcional. Consulta las guías respectivas para los detalles de cada uno.

---

## Inspeccionar las reglas cargadas

Usa `crok inspect` para ver todas las instrucciones de proyecto cargadas:

```bash
crok inspect
```

Muestra cada archivo de instrucciones de proyecto que encuentra, con su ruta y su número aproximado de tokens. Úsalo para confirmar que Crok recoge tus reglas.

---

## Buenas prácticas

1. **Empieza por la raíz.** Pon las reglas más importantes, válidas para todo el proyecto, en el AGENTS.md de la raíz del repositorio.

2. **Sé específico.** «Use TypeScript» es mejor que «Use modern JavaScript». «Run `cargo fmt` before committing» es mejor que «Format your code».

3. **Hazlo breve.** Las instrucciones concisas tienen más probabilidades de seguirse que las largas.

4. **Usa el ámbito por subdirectorio en repositorios grandes.** Distintas partes de un monorepo pueden tener convenciones diferentes. Usa un AGENTS.md por directorio para acotar las reglas como corresponde.

5. **Pon tus reglas bajo control de versiones.** Confirma AGENTS.md en el repositorio para que todo el equipo se beneficie. Los ajustes específicos de cada usuario van en `~/.crok/` (reglas globales).

6. **No dupliques la documentación.** AGENTS.md debe contener instrucciones accionables, no una copia del README de tu proyecto. Enlaza a documentación externa si hace falta.

7. **Revisa periódicamente.** A medida que tu proyecto evoluciona, actualiza tus reglas para que reflejen las convenciones actuales.
