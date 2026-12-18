# Permisos y seguridad

Controla a qué puede acceder Crok y qué puede hacer: modos de permisos, reglas de permitir/preguntar/denegar, hooks y el sandbox opcional a nivel de sistema operativo.

- Los **modos** definen con qué frecuencia Crok pide aprobación (aprobación permanente, auto, preguntar y relacionados).
- Las **reglas** definen qué herramientas se permiten, se preguntan o se bloquean dentro de esa base.

---

## Modos de permisos

Cuando Crok edita un archivo, ejecuta un comando o llama a una herramienta externa, puede detenerse a pedir aprobación. Los modos de permisos controlan la frecuencia con que ocurre.

Los modos fijan una base. Las [reglas](#configuring-permissions) de permitir, preguntar y denegar se siguen aplicando por encima de cualquier modo.

### Puntos de partida

| Situación | Modo |
| --------- | ---- |
| TUI interactiva | Por defecto (preguntar), o auto para menos prompts con comprobaciones en segundo plano |
| Scripts, SDKs, CI, servidores de agentes | Aprobación permanente; añade [reglas de denegación](#configuring-permissions) o hooks para límites estrictos |

```bash
crok -p "Run the tests" --always-approve
crok agent --always-approve stdio
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

Los clientes ACP pueden definir `"_meta": { "yoloMode": true }` en `session/new`. Consulta [Modo agente](15-agent-mode.md#automation-and-sdks).

### Modos disponibles

| Modo | Qué se ejecuta sin preguntar | Ideal para |
| ---- | ------------------------ | -------- |
| `default` (**ask**) | Herramientas de solo lectura y comandos de shell de solo lectura integrados | Uso interactivo del día a día |
| `acceptEdits` | Ediciones de archivos sin prompt | Programación local mientras revisas los diffs más tarde |
| `plan` | Se acepta por compatibilidad; usa el [modo plan](19-plan-mode.md) para una planificación con puertas | Ajustes compatibles con Claude |
| `auto` | El trabajo que permite la comprobación de seguridad; las demás llamadas se bloquean o se escalan | Sesiones interactivas que quieren menos prompts |
| `dontAsk` | Solo herramientas preaprobadas y el tratamiento integrado de solo lectura | Listas de permitidos estrictas en CI |
| `bypassPermissions` (**always-approve**) | Las llamadas a herramientas en general (las reglas `deny`, los hooks y algunas reglas `ask` de shell se siguen aplicando) | Automatización de confianza y servidores de agentes |

**Always-approve** (aprobación permanente) es el nombre del producto; la configuración y los ajustes compatibles con Claude pueden usar `bypassPermissions` para el mismo modo. Always-approve y auto son mutuamente excluyentes (always-approve tiene prioridad cuando se solicitan ambos).

### Cómo definir el modo

**TUI interactiva:** `Shift+Tab` / `Ctrl+O`, `/always-approve` o `/auto`, o `/settings` ([atajos](03-keyboard-shortcuts.md), [comandos](04-slash-commands.md)).

**CLI:**

```bash
crok --always-approve -p "Run the test suite"
crok --permission-mode auto
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

**Configuración:**

```toml
[ui]
permission_mode = "always-approve"   # or "auto", "ask", …
```

También se admite el `defaultMode` compatible con Claude en `.claude/settings.json` (consulta [Ajustes compatibles con Claude](#3-claude-code-compatibility-claudesettingsjson)). La CLI prevalece sobre la configuración para ese proceso.

### Always-approve

Omite los prompts de permiso ordinarios para que las herramientas se ejecuten sin esperar un clic. Las reglas `deny`, los hooks y algunas reglas `ask` de shell se siguen aplicando. Los administradores pueden bloquear el modo en desactivado (abajo).

| Mecanismo | Ejemplo |
| --------- | ------- |
| CLI | `--always-approve` (alias `--yolo`), o `--permission-mode bypassPermissions` |
| Configuración | `[ui] permission_mode = "always-approve"` |
| Interactivo | `/always-approve`, `Ctrl+O` |
| ACP | `_meta.yoloMode: true` en `session/new` |

#### Always-approve con límites estrictos

Mantén always-approve para la automatización y añade reglas de denegación para las rutas o comandos que nunca quieres que se ejecuten:

```toml
# project .grok/config.toml
[ui]
permission_mode = "always-approve"

[permission]
deny = [
  "Bash(rm -rf *)",
  "MCPTool(sales__delete_*)",
]
```

```bash
crok -p "Deploy the service" --always-approve --deny 'Bash(rm -rf *)'
```

Deny siempre prevalece sobre allow y sobre el paso libre normal de always-approve. Consulta [Configurar permisos](#configuring-permissions).

### Modo Auto-review

`permission_mode = "auto"`, `/auto` o `Shift+Tab`. Reduce los prompts interactivos comprobando muchas llamadas a herramientas antes de que se ejecuten. El trabajo local rutinario suele continuar. Una llamada que el clasificador no permita automáticamente muestra un prompt de permiso para que la permitas o la rechaces. En sesiones no interactivas (`crok -p`, stdio sin identificar), esa misma llamada falla y se informa al modelo (por ejemplo `Auto mode blocked this action …`).

Para la automatización que debe ejecutar herramientas sin aprobación interactiva, usa always-approve (y reglas de denegación si necesitas bloqueos estrictos) en lugar de solo Auto-review.

### Desactivar always-approve (administradores)

Las organizaciones pueden impedir que always-approve se active mediante la CLI, la TUI o `/always-approve`. Defínelo en `requirements.toml` (a nivel de usuario bajo `~/.crok/`, o a nivel de sistema bajo `/etc/grok/` para una imposición que los usuarios no puedan eliminar):

```toml
[ui]
disable_bypass_permissions_mode = true
```

No uses `permission_mode` para este bloqueo; esa clave es un valor por defecto que se puede cambiar. La clave heredada `[ui] yolo = false` en `requirements.toml` también desactiva always-approve por compatibilidad.

Crok aún puede cargar **reglas** de permisos al estilo de Claude desde los ajustes gestionados; always-approve se bloquea con `requirements.toml` como se muestra arriba.

---

## Cómo se autoriza una llamada a una herramienta

Cuando el modelo solicita una herramienta, las siguientes comprobaciones ocurren en orden:

1. **Hooks `PreToolUse`**. Un hook puede denegar una llamada a una herramienta antes de cualquier otra comprobación. Un hook que permite una llamada no se salta las comprobaciones siguientes; solo se abstiene de denegar. Consulta [10-hooks.md](10-hooks.md).

2. **Reglas de permisos** (de archivos de configuración o de las opciones `--allow`/`--deny`)
   - Una regla `deny` que coincida rechaza la llamada. `deny` prevalece sobre cualquier otra regla.
   - Una regla `ask` que coincida te pregunta, incluso para lecturas de archivos, búsquedas y comandos de shell que de otro modo se aprobarían automáticamente.
   - Una regla `allow` que coincida aprueba la llamada.

3. **Concesiones recordadas**. Aquí se aplican las aprobaciones por comando que guardaste en prompts anteriores, acotadas al proyecto actual. Una concesión existente puede satisfacer una regla `ask` en lugar de volver a preguntar. Los comandos de la [lista de peligrosos](#dangerous-commands) vuelven a preguntar en lugar de usar un prefijo recordado. Consulta [Aprobaciones interactivas](#interactive-approvals-and-where-they-persist).

4. **Aprobaciones automáticas integradas**. Las herramientas de solo lectura y un conjunto fijo de comandos de shell de solo lectura se ejecutan sin preguntar (ver abajo).

5. **Política de prompts** (definida por el [modo de permisos](#permission-modes)): te pregunta, aprueba automáticamente o deniega automáticamente la llamada.

[Always-approve](#always-approve) corta este flujo tras el paso 2: las reglas `deny`, los hooks y las reglas `ask` que coinciden con los segmentos de un comando de shell se siguen aplicando, pero no se consultan las concesiones recordadas (incluidas las entradas recordadas de «nunca permitir»), y las reglas `ask` sobre herramientas que no son de shell no preguntan.

---

## Operaciones que nunca preguntan por defecto

Las operaciones siguientes se tratan como de solo lectura y se ejecutan sin preguntar, en todos los modos incluido `dontAsk`, salvo que una regla `deny` que coincida o un hook las bloquee. Una regla `ask` fuerza un prompt para lecturas de archivos, búsquedas y comandos de shell (consulta [Cómo se autoriza una llamada a una herramienta](#how-a-tool-call-is-authorized)).

### Herramientas de solo lectura

- `read_file`
- `list_dir`
- `grep` (búsqueda de contenido)
- `web_search`
- `todo_write`
- `get_command_or_subagent_output` / `kill_command_or_subagent` (control de subagentes)
- Invocar skills

### Comandos de shell de solo lectura

Tras dividir los comandos encadenados (en `&&`, `||`, `;` y tuberías), los comandos siguientes se reconocen como de solo lectura cuando aparecen como comando principal. Esta lista se compara por límite de palabra, así que `ls` no coincide con `lsof` ni `less`. (Tus propias reglas `Bash(...)` coinciden de otra manera; consulta [Referencia de coincidencia de reglas](#rule-matching-reference).)

**Sistema de archivos (visualización de solo lectura):**
- `ls`, `cat`, `pwd`, `date`, `whoami`, `hostname`, `uptime`, `ps`
- `head`, `tail`, `wc`, `sort`, `uniq`, `tr`, `cut`

**Git (solo lectura):**
- `git status`, `git branch`, `git log`, `git diff`, `git ls-files`, `git show`, `git rev-parse`
- `git blame`, `git describe`, `git merge-base`, `git shortlog`
- `git check-ignore`, `git check-attr`, `git cat-file`, `git ls-tree`, `git show-ref`, `git for-each-ref`, `git rev-list`, `git name-rev`, `git count-objects`

**Búsqueda e inspección:**
- `grep`, `rg` (no `rg --pre` / `rg --pre=…`, que lanzan un preprocesador por archivo)

**Kubernetes (solo lectura):**
- `kubectl get`, `kubectl logs`, `kubectl describe`

> **Nota:** `tee` no está en esta lista porque puede escribir su entrada en archivos arbitrarios. `cargo check` no está en esta lista porque compila y ejecuta `build.rs`, proc-macros y cualquier `build.rustc-wrapper` del repo (en el modo Ask, por tanto, pregunta; el modo Auto aún puede permitir `cargo` por heurística como ejecutor de código del proyecto). `sort --compress-program=…` (incluidas las abreviaturas únicas de opciones largas), las anulaciones `git -c` / `--config-env` y un comando git cuya configuración local/de worktree instala un hook ejecutable (`core.fsmonitor`, un controlador `diff.*.command`/`textconv`/`external`, o un `alias.<safe-subcommand> = !…` de shell) elevan un umbral a nivel de solicitud y preguntan en lugar de aprobar automáticamente, salvo que el usuario concediera ese script completo exacto o que always-approve esté activado.

Estas comprobaciones se aplican por segmento. En un comando como `ls && rm -rf /`, el segmento `ls` se reconoce como de solo lectura, pero el segmento `rm` no está en la lista. En el modo `default`, el segmento `rm` pregunta; bajo `dontAsk` se deniega.

---

---

## Configurar permisos

Crok lee las reglas de permisos de tres fuentes compatibles. Las reglas de todas las fuentes se combinan en un único conjunto; el efecto de una regla depende de su acción (`deny` > `ask` > `allow`), no del archivo del que procede.

### Dónde viven las reglas de permisos (ámbitos)

Las reglas de permisos pueden ser globales (todos los proyectos), de ámbito de proyecto (un repositorio) o personales tuyas dentro de un proyecto:

| Ámbito | Archivo | Compartido con el equipo |
|-------|------|-----------------------|
| Global (todos los proyectos) | `~/.crok/config.toml` | No |
| Proyecto (commiteado) | `<project>/.grok/config.toml` | Sí (haz commit) |
| Proyecto (personal) | `<project>/.claude/settings.local.json` | No (ponlo en gitignore) |
| Concesiones interactivas | Las guarda Crok internamente, por proyecto | No |

Notas sobre los ámbitos:

- Crok descubre un `.grok/config.toml` en cada nivel de directorio desde la raíz del repositorio hasta tu directorio de trabajo, así que un subdirectorio puede añadir reglas sobre las de la raíz del repo.
- Las reglas de todos los ámbitos se combinan en un único conjunto de reglas; `deny` > `ask` > `allow` se aplica entre ámbitos, de modo que un `deny` global no puede ser anulado por un `allow` de proyecto.
- Crok no tiene un `config.local.toml` nativo. Para reglas personales y sin commitear en un proyecto, usa `.claude/settings.local.json`; Crok lo lee directamente (consulta [Compatibilidad con Claude Code](#3-claude-code-compatibility-claudesettingsjson)).
- Las decisiones interactivas de «Permitir siempre» se guardan fuera del repositorio, acotadas al proyecto (consulta [Aprobaciones interactivas](#interactive-approvals-and-where-they-persist)).

Para detener los prompts de un comando concreto en un proyecto, añade una regla allow estrecha al `.grok/config.toml` de ese proyecto (o a `.claude/settings.json`):

```toml
[permission]
allow = ["Bash(cargo test *)", "Bash(npm run build)"]
```

Esto aprueba solo los comandos listados. El modo always-approve, en cambio, aprueba todas las llamadas a herramientas.

### 1. Opciones de la CLI

```bash
crok -p "Review the API changes" \
  --allow 'Bash(git *)' \
  --allow 'Bash(gh *)' \
  --allow 'Read' \
  --allow 'Grep' \
  --deny 'Bash(rm -rf *)'
```

`--allow RULE` y `--deny RULE` se pueden repetir y siempre se aplican.

Ejemplos de sintaxis de reglas:
- `Bash(git *)` — cualquier comando que empiece por `git `
- `Bash(npm run build)` — comando exacto (o prefijo)
- `Bash(git commit:*)` — la forma con sufijo `cmd:*`, equivalente a la coincidencia por prefijo con `git commit`
- `Read(src/**)` — acceso de lectura bajo `src/`
- `Edit(**/*.rs)` — editar cualquier archivo de Rust
- `Grep` — todas las operaciones de grep
- `MCPTool(my-server__*)` — herramientas MCP de un servidor concreto

Consulta [Referencia de coincidencia de reglas](#rule-matching-reference) para la semántica exacta de coincidencia, incluida cómo se evalúan los comandos encadenados y los comodines.

### 2. Configuración nativa (`~/.crok/config.toml` y `.grok/config.toml`)

```toml
[permission]
rules = [
  { action = "allow", tool = "bash", pattern = "git *" },
  { action = "allow", tool = "bash", pattern = "gh *" },
  { action = "allow", tool = "read" },
  { action = "allow", tool = "grep" },
  { action = "deny",  tool = "bash", pattern = "rm -rf *" },  # block a dangerous pattern
  { action = "ask",   tool = "edit" },
]
```

El campo estructurado `tool` acepta los nombres en minúsculas `bash`, `read`, `edit`, `grep`, `mcp`, `webfetch` y `websearch`, que corresponden a las clases de herramientas de [Nombres de herramientas](#tool-names).

Como `deny` siempre prevalece, no puedes combinar estas reglas `allow` con un `deny` general sobre `bash` para decir «permite solo git/gh»; una regla `deny tool = "bash"` bloquearía también `git` y `gh`. Para denegar por defecto, usa `defaultMode: "dontAsk"` en `.claude/settings.json` o un hook `PreToolUse` (abajo).

Las reglas del `~/.crok/config.toml` global y de todos los `.grok/config.toml` de proyecto (desde la raíz del repo hasta tu directorio de trabajo) se combinan en un único conjunto de reglas, junto con cualquier regla de `.claude/settings.json`.

La configuración gestionada que despliega tu organización también aporta reglas `[permission]`: el `/etc/grok/managed_config.toml` del sistema, y una copia a nivel de usuario que Crok mantiene automáticamente en `~/.crok/managed_config.toml`. Las reglas gestionadas se combinan como las reglas de cualquier otra fuente, con dos propiedades específicas de las reglas `allow` gestionadas: tus propias reglas `deny` y `ask` prevalecen sobre un `allow` gestionado (orden de severidad), y un `allow` gestionado general se ignora cuando always-approve está bloqueado en desactivado. Para reglas que los usuarios no puedan eliminar, usa el `/etc/grok/requirements.toml` del sistema, propiedad de root.

Las reglas de permisos de todas las fuentes se leen una sola vez, cuando empieza una sesión. Los cambios se aplican a la sesión siguiente.

La sección nativa `[permission]` también acepta la forma compacta de arrays de cadenas `allow` / `deny` / `ask`, que usa las mismas cadenas de reglas que las opciones `--allow` / `--deny` y `.claude/settings.json`:

```toml
[permission]
deny = [
  "Read(/Users/you/private/**)",
  "Edit(/Users/you/private/**)",
  "Bash(rm -rf *)",
]
allow = [
  "Bash(git *)",
  "Bash(gh *)",
]
```

`deny` siempre prevalece sobre `allow` (la evaluación es `deny` > `ask` > `allow`), con independencia del orden o la fuente. Para bloquear también a nivel de sistema operativo las lecturas de rutas fuera de tu proyecto, combina reglas de denegación con el perfil de sandbox `strict` (consulta [18-sandbox.md](18-sandbox.md)).

### 3. Compatibilidad con Claude Code (`.claude/settings.json`)

Crok lee `~/.claude/settings.json` y `~/.claude/settings.local.json`, además del `<project>/.claude/settings.json` y `settings.local.json` a nivel de proyecto (subiendo hasta la raíz del repo). La fuente `.grok` nativa de las reglas de permisos es `config.toml`, descrita en la sección anterior.

Ejemplo:

```json
{
  "permissions": {
    "defaultMode": "dontAsk",
    "allow": [
      "Read",
      "Grep",
      "Bash(git *)",
      "Bash(gh *)"
    ],
    "deny": [
      "Bash(rm -rf *)"
    ]
  }
}
```

Los valores admitidos de `defaultMode` incluyen `default`, `auto`, `acceptEdits`, `bypassPermissions`, `dontAsk` y `plan`. Crok lee `defaultMode` desde su ubicación canónica bajo `permissions`; también se acepta un `defaultMode` de nivel superior cuando falta la clave anidada.

Las entradas `permissions.allow`, `permissions.deny` y `permissions.ask` se traducen a reglas nativas y luego se comparan con la semántica de la [Referencia de coincidencia de reglas](#rule-matching-reference). Notas de la traducción:

- Las reglas para herramientas MCP pueden usar tanto la forma `mcp__server__tool` que se encuentra en los archivos `.claude/settings.json` como la forma nativa `MCPTool(server__tool)` (consulta [Reglas de MCP](#mcp-rules)).
- Las reglas que nombran una herramienta no reconocida, y las reglas de parámetros como `Agent(model:opus)`, se omiten con una advertencia en lugar de hacer fallar la carga.
- `permissions.additionalDirectories` se analiza pero no se admite.

Puedes importar interactivamente los ajustes de Claude existentes con **Ctrl+I** («Importar configuración de Claude»).

---

## Referencia de coincidencia de reglas

Esta sección define exactamente cómo se comparan las reglas.

### Reglas de Bash

Un patrón `Bash(...)` coincide con un comando (cada segmento encadenado, en las reglas `allow`; ver «Comandos encadenados» más abajo) de una de estas dos maneras:

- **Prefijo**: el comando empieza con el texto del patrón, comparado carácter a carácter. No se exige límite de palabra, así que `Bash(git)` coincide con `gitleaks` además de con `git status`. Incluye un espacio final y un comodín (`Bash(git *)`) para exigir que el prefijo sea una palabra completa.
- **Glob**: el patrón coincide con el comando completo (o con el segmento completo) como un glob. `*` puede aparecer en cualquier posición y coincide con cualquier carácter, incluidos espacios y barras, así que `Bash(git * main)` coincide con `git checkout main`. También se admiten `?` y `[...]`.

La coincidencia distingue mayúsculas de minúsculas. Los espacios iniciales del comando se recortan antes de comparar. En las reglas `deny` y `ask`, la cadena cruda del comando no se normaliza de otro modo; las comprobaciones a nivel de segmento, además, comparan formas normalizadas (ver más abajo).

Un sufijo `:*` final en una regla de Bash se convierte en un prefijo simple: `Bash(git commit:*)` pasa a ser el prefijo `git commit`. Como los prefijos no tienen límite de palabra, un `deny` escrito como `Bash(sed:*)` también bloquea comandos como `sed-custom`.

**Comandos encadenados.** Crok analiza cada comando como lo haría un shell y lo divide en `&&`, `||`, `;`, `|` y saltos de línea. Las acciones de las reglas tratan los segmentos de forma distinta:

- Las reglas `deny` y `ask` se comprueban contra cada segmento y contra la cadena completa. Un solo segmento denegado rechaza el comando entero.
- Las reglas `allow` son conjuntivas: el comando se aprueba automáticamente por regla solo cuando **todos** los segmentos coinciden de forma independiente con una regla allow. `Bash(git *)` aprueba `git status && git diff`, pero no `git status && rm -rf /`: el segmento `rm` no coincide con ninguna regla allow, así que el comando pasa al tratamiento normal del modo (un prompt en el modo `default`; el clasificador en el modo `auto`, que aún puede aprobarlo o bloquearlo; una denegación bajo `dontAsk`). Por tanto, una sola regla allow nunca puede aprobar una cadena que cuele un comando no relacionado.

> **Las reglas allow no son una lista de permitidos cerrada.** Un comando que no coincide con ninguna regla allow no queda denegado por ello: pasa al modo. En el modo `auto`, el clasificador puede aprobar comandos que tus reglas nunca mencionan. Para políticas de denegar por defecto, usa `dontAsk` (o always-approve más reglas `deny` para bloqueos estrictos), como se describe en [Configurar permisos](#configuring-permissions).

Los comandos que no se pueden dividir en segmentos simples (subshells, sustitución de comandos `$(...)`, comillas invertidas, `&` en segundo plano, control de flujo) preguntan como una sola unidad cuando hay restricciones de Bash configuradas.

Cada segmento se normaliza antes de comparar las reglas. Las asignaciones de entorno iniciales como `RUST_LOG=debug` se eliminan, y un conjunto fijo de envoltorios (`timeout`, `nice`, `ionice`, `chrt`, `stdbuf`, `env`) se retira, de modo que las reglas coinciden con el comando interior: `Bash(npm test *)` aprueba `RUST_LOG=debug timeout 30 npm test --workers=4`. Esto se aplica a las reglas `deny`, `ask` y `allow`, a las concesiones recordadas y a la lista de comandos de solo lectura.

Algunos detalles más de la coincidencia:

- Las reglas también se aplican dentro de un script literal pasado a `bash -c`. Para `allow`, cada comando dentro de ese script debe estar permitido por sí mismo.
- Los envoltorios que no están en la lista (`sudo`, `xargs`, `nohup`, …) no se retiran. Escribe reglas que los nombren explícitamente.
- Cuando el analizador no puede retirar una forma de manera segura (por ejemplo `env -S`), el comando pregunta en lugar de coincidir con una regla `allow`.
- La coincidencia ve las palabras literales analizadas unidas por espacios simples, sin comillas de shell. Las variables de nombre de archivo recuperadas conservan su grafía escrita; los valores nunca se expanden para la coincidencia de reglas.
- Una regla `allow` puede cubrir una variable de nombre de archivo entrecomillada cuando es un operando de archivo de `ls` o `rg` que sigue a `--`, lleva un prefijo literal `/` o `./`, o se le asignó una ruta literal antes en el mismo script; `echo`, `head` y `tail` pueden aparecer a su lado solo con argumentos literales, y las opciones dinámicas, las escrituras, otros programas y las restricciones de Read/Edit siguen preguntando. La variable conserva su grafía escrita, comillas incluidas (`rg -n ERROR "$LOG"`), así que haz la coincidencia con `*`. Ask y Auto respetan ambos ese `allow` que cubre (y una concesión recordada exacta para todo el script) sin pasar por el clasificador; otros scripts con argumentos variables van al clasificador en Auto.

### Comandos peligrosos

Una lista integrada (`rm`, `chmod`, `chown`, `chgrp`, `chattr`, `pkill`, `kill`, `killall`, `git push`) pregunta incluso cuando un segmento está cubierto por un prefijo de comando recordado o por la lista de comandos de solo lectura. Una regla `allow` explícita en la configuración sí los aprueba, y el modo always-approve los aprueba automáticamente como cualquier otro comando; usa reglas `deny` para bloquearlos incondicionalmente. Revisa con cuidado reglas como `Bash(rm *)` antes de añadirlas como reglas allow.

### Reglas de Read, Edit y Grep

Los patrones de ruta son globs que se comparan con la ruta de la herramienta tras la normalización léxica (`.`/`..` colapsados; las rutas relativas se unen con el directorio de trabajo de la sesión). Una ruta de herramienta con prefijo `~` se compara literalmente, sin unirla nunca con el directorio de trabajo, porque las herramientas expanden `~` al directorio personal solo después de la comprobación de permisos:

- `*` y `?` no cruzan `/`; `**` sí. `Read(src/*)` coincide con `src/main.rs` pero no con `src/nested/mod.rs`; usa `Read(src/**)` para todo el árbol.
- Un nombre de archivo suelto coincide solo con esa cadena exacta. Usa `**/.env` para coincidir con `.env` a cualquier profundidad.
- No hay prefijos de anclaje: un `//` o `~/` inicial en un patrón se trata como texto literal del glob. Escribe patrones de ruta absoluta o patrones `**/` en su lugar.
- Como `.`/`..` se colapsan antes de comparar, los patrones con raíz no se pueden eludir mediante recorrido: `Read(./**)` se acota al directorio de trabajo (las rutas relativas simples como `src/main.rs` coinciden; `./../../etc/passwd` no), y `Read(src/**)` se mantiene bajo `src/`. Los patrones sin raíz (`*`, o un `**` inicial como en `**/*.rs`) coinciden intencionadamente a cualquier profundidad y en cualquier lugar.
- Las reglas `Read` también gobiernan las búsquedas con `grep`; las reglas `Grep(...)` coinciden solo con grep.
- Las comprobaciones nativas de Read/Edit/Grep siguen los enlaces simbólicos dentro de la ruta para deny y ask sobre el destino resuelto. Un allow que coincide solo con el destino resuelto no concede allow para el argumento de la herramienta.
- Un enlace simbólico dentro de la ruta que no se puede resolver pregunta cuando se aplica a esa herramienta cualquier regla de archivo deny o ask.

Las reglas deny de `Read` y `Edit` también se aplican a las rutas de archivo que tocan los comandos de shell (por ejemplo `cat` o `sed` sobre una ruta denegada), incluidos los scripts literales en línea pasados a `bash`, `sh`, `dash`, `zsh` o `ksh` con `-c`. La comprobación a nivel de shell usa la misma normalización consciente del directorio de trabajo y el mismo seguimiento de enlaces simbólicos para deny/ask que las herramientas directas Read/Edit/Grep descritas arriba (un operando absoluto bajo el directorio de trabajo también coincide con reglas con raíz como `Read(src/**)`). Para una aplicación a nivel de sistema operativo que cubra todos los procesos, combina reglas de denegación con el sandbox ([18-sandbox.md](18-sandbox.md)).

### Reglas de MCP

Los patrones `MCPTool(...)` coinciden con el nombre completo de la herramienta de Crok en la forma `server__tool`, con compatibilidad con globs: `MCPTool(linear__*)` coincide con todas las herramientas del servidor `linear`. Los nombres de herramientas de Crok no llevan el prefijo `mcp__`.

La grafía de regla `mcp__` que se usa en los archivos `.claude/settings.json` también se acepta y se reescribe sobre el mismo comparador: `mcp__linear` (todas las herramientas del servidor `linear`), `mcp__linear__get_issue` (una herramienta), `mcp__linear__*` (todas las herramientas del servidor) y `mcp__*` (todas las herramientas MCP).

### Reglas de WebFetch

- `WebFetch(domain:example.com)` coincide con ese host y todos sus subdominios (`api.example.com`), sin distinguir mayúsculas de minúsculas e ignorando un `www.` inicial. No se admiten comodines dentro de los patrones `domain:`.
- Un patrón sin el prefijo `domain:` se compara como glob contra la URL entera: `WebFetch(https://api.example.com/*)`.
- El `navigate` de la herramienta de navegador se autoriza como un web fetch de la dirección que abre, así que se le aplican las mismas reglas y los mismos dominios recordados.

### Nombres de herramientas

Nombres de herramientas reconocidos: `Bash`, `Read`, `Edit` (y `Write`), `Grep` (y `Glob`), `MCPTool`, `WebFetch`, `WebSearch`. Una regla `*` a secas coincide con todas las herramientas. No se admiten globs en la posición del nombre de la herramienta.

Las reglas que nombran una herramienta no reconocida (por ejemplo `Agent(model:opus)`) se omiten con una advertencia en lugar de hacer fallar la carga.

### Orden de evaluación

Las reglas de todas las fuentes se combinan en un único conjunto y se evalúan por severidad, no por orden: cualquier `deny` que coincida rechaza; si no, cualquier `ask` que coincida pregunta; si no, cualquier `allow` que coincida aprueba. Cuando ninguna regla coincide, la solicitud pasa a las aprobaciones automáticas integradas y luego a la política de prompts, como se describe en [Cómo se autoriza una llamada a una herramienta](#how-a-tool-call-is-authorized).

---

## Aprobaciones interactivas y dónde se conservan

Cuando una llamada a una herramienta requiere aprobación, el prompt de permiso ofrece estas opciones:

- **Permitir una vez**: aprueba esta única invocación.
- **Rechazar una vez**: la rechaza, opcionalmente con un mensaje de vuelta al modelo.
- **Activar el modo de aprobación permanente**: aprueba todas las llamadas futuras a herramientas, no solo la que se está preguntando.
- **Permitir todas las ediciones en esta sesión**: se muestra para las ediciones de archivos. Esta concesión se mantiene solo en memoria y no sobrevive a un reinicio.
- **Permitir acciones del navegador / uso del ordenador en esta sesión**: se muestra para las [herramientas de navegador y de ordenador](28-browser-and-computer-use.md). Cubre hacer clic, escribir y las demás acciones que cambian una página o la pantalla; los scripts (`javascript_exec`) y las subidas de archivos se siguen preguntando uno a uno. Se mantiene solo en memoria, como la concesión de ediciones.
- **Permitir acciones del teléfono en esta sesión**: se muestra para la [herramienta de teléfono](29-phone-use.md). Cubre tocar, escribir, deslizar y las demás acciones que cambian algo en el teléfono; mirar la pantalla nunca se pregunta. Se mantiene solo en memoria, como la concesión de ediciones.

### «Permitir siempre» por comando

Un conjunto de opciones más estrecho recuerda solo el comando, la herramienta MCP o el dominio de web fetch concretos por los que se pregunta, por ejemplo «Permitir siempre `cargo test`». Estas filas están activadas por defecto. Desactívalas con:

```toml
# ~/.crok/config.toml
[ui]
remember_tool_approvals = false
```

Las organizaciones pueden desactivarlas mediante la misma clave en `requirements.toml` o en la configuración gestionada. Con la puerta activada (el valor por defecto), los prompts ganan:

- **`Permitir siempre: <command>`**, que conserva un allow para el prefijo del comando.
- Una fila equivalente de «nunca permitir», que conserva un deny del mismo modo.
- Filas equivalentes de «permitir siempre» y «nunca permitir» para las herramientas MCP y los dominios de web fetch. La fila de «nunca permitir» siempre recuerda la herramienta exacta (nunca un servidor completo) o el dominio exacto por el que se pregunta; un deny recordado prevalece sobre cualquier concesión, y un dominio denegado también cubre sus subdominios.

El prefijo recordado se limita a una forma corta del comando: los comandos de solo lectura conservan solo su prefijo listado (por ejemplo `git status`, no la lista completa de argumentos), y los demás comandos conservan un prefijo inicial corto. El prompt muestra exactamente qué se recordará antes de que confirmes.

Los comandos de la [lista de peligrosos](#dangerous-commands) (por ejemplo `git push` y `rm`) nunca respetan un *prefijo* recordado: solo cuenta una concesión exacta para el comando completo, así que su fila «Permitir siempre» usa por defecto el comando completo. Aprobarla detiene los prompts solo para esa invocación exacta; cualquier argumento distinto vuelve a preguntar. Cuando ninguna concesión recordable podría impedir que un script vuelva a preguntar (un comando peligroso tras un prefijo `env`, o una cadena cuyos otros pasos seguirían necesitando aprobación), la fila «Permitir siempre» no se ofrece en absoluto en lugar de guardar una regla que no funcionaría.

### La persistencia es por proyecto

Las concesiones interactivas se guardan en el propio directorio de estado de Crok, bajo tu directorio personal, acotadas al repositorio git en el que lanzaste Crok (su raíz de repositorio), de modo que una concesión aceptada en la raíz del repo también se aplica en las sesiones iniciadas desde un subdirectorio del mismo repositorio. Fuera de un repositorio git, las concesiones se acotan al directorio de lanzamiento, y cada git worktree conserva sus propias concesiones. Una concesión hecha en un proyecto nunca se aplica en otro, las concesiones no se escriben en el repositorio y no están pensadas para editarse a mano.

Para inspeccionar o restablecer las concesiones de un proyecto, abre el subdirectorio `sessions` de tu directorio de Crok (el directorio `.grok` bajo tu directorio personal, o `$CROK_HOME`): cada directorio de proyecto de allí (raíz de ámbito codificada como URL) contiene un `permission.toml` (además de variantes `permission_<client>.toml` por cliente) que lista los prefijos de comando recordados, los globs, las herramientas/servidores MCP, los dominios de web fetch y las entradas de «nunca permitir». Eliminar el archivo restablece las concesiones de ese proyecto; la siguiente llamada a una herramienta que coincida vuelve a preguntar. Trátalo como un estado de solo lectura: para *añadir* reglas, usa en su lugar la configuración declarativa `[permission]`.

Las concesiones interactivas son un estado personal, por máquina. Para una lista de permitidos que puedas revisar en una code review y compartir con tus compañeros, usa en su lugar reglas declarativas en el `.grok/config.toml` del proyecto.

---

## Restringir Bash a comandos concretos con un hook

Un hook `PreToolUse` puede imponer una lista de permitidos sobre la herramienta `Bash` que se aplica en todos los modos de permisos. Los hooks se evalúan antes que el sistema de permisos; un deny de un hook detiene la llamada, y un allow de un hook pasa a las comprobaciones de permisos normales (así que tus reglas `deny` se siguen aplicando).

> **Nota:** los hooks fallan en abierto. Si el script de un hook se cuelga, agota el tiempo o falta, la llamada a la herramienta continúa como si el hook la hubiera permitido, y el fallo se informa en la interfaz. Un hook usado como frontera de seguridad debe gestionar sus propios errores y debe tener en cuenta los comandos encadenados, como hace el ejemplo de abajo. Consulta [10-hooks.md](10-hooks.md).

### Ejemplo: permitir solo `git` y `gh`

**`~/.crok/hooks/git-gh-only.json`**

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "git-gh-only.sh",
            "timeout": 5
          }
        ]
      }
    ]
  }
}
```

**`~/.crok/hooks/git-gh-only.sh`**

```bash
#!/bin/sh
# Allow only git and gh commands, including within chained commands.

set -eu

deny() {
  echo '{"decision": "deny", "reason": "'"$1"'"}'
  exit 2
}

INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.toolInput.command // empty')

[ -n "$CMD" ] || deny "Empty command is not allowed"

# Normalize '&&' and '||' to ';' so chains can be checked segment by
# segment, then reject constructs this script cannot inspect.
CMD=$(echo "$CMD" | sed 's/&&/;/g; s/||/;/g')
case "$CMD" in
  *'$('*|*'`'*|*'&'*|*'>'*|*'<'*) deny "Substitution, background, and redirection are not permitted" ;;
esac

# Split on the separators and require every segment to start with git or gh.
echo "$CMD" | tr ';|' '\n\n' | while IFS= read -r SEGMENT; do
  SEGMENT=$(echo "$SEGMENT" | sed 's/^[[:space:]]*//')
  [ -n "$SEGMENT" ] || continue
  case "$SEGMENT" in
    git\ *|git|gh\ *|gh) ;;
    *) deny "Only git and gh commands are permitted. Blocked segment: $SEGMENT" ;;
  esac
done
```

```bash
chmod +x ~/.crok/hooks/git-gh-only.sh
```

Este hook deniega todo comando `Bash` salvo que cada segmento encadenado empiece por `git` o `gh`, y rechaza de plano la sustitución de comandos, la ejecución en segundo plano y la redirección porque no puede verificar lo que ejecutan. Funciona en todos los modos de permisos.

Para la instalación de hooks, el formato JSON, el modelo de confianza de los hooks de proyecto y otros eventos, consulta [10-hooks.md](10-hooks.md), que también contiene un ejemplo complementario de «bloquear patrones peligrosos».

---

## Configuraciones de ejemplo

### Solo git y gh sin interfaz (CI y automatización)

```bash
crok -p "Implement the feature using only git and GitHub CLI" \
  --allow 'Read' \
  --allow 'Grep' \
  --allow 'Bash(git *)' \
  --allow 'Bash(gh *)'
```

Instala el hook `git-gh-only` de arriba para denegar todos los demás comandos `Bash`. Para denegar por defecto en todas las herramientas, define también `{"permissions": {"defaultMode": "dontAsk"}}` en `.claude/settings.json`.

### Revisor de código de solo lectura

```toml
# .grok/config.toml
[permission]
rules = [
  { action = "allow", tool = "read" },
  { action = "allow", tool = "grep" },
  { action = "deny",  tool = "edit" },
  { action = "deny",  tool = "bash" },
]
```

### Desarrollo interactivo

Usa el modo `default` más reglas allow `Bash(...)` estrechas para los comandos que ejecutas con más frecuencia (`git`, `cargo test`, `rg` y similares).

---

## Combinar con el sandbox

Los permisos controlan lo que se le permite solicitar al modelo. El sandbox a nivel de sistema operativo (consulta [18-sandbox.md](18-sandbox.md)) controla lo que puede hacer el proceso incluso después de aprobar un comando.

Combinación recomendada para código no confiable:

1. `dontAsk` más reglas allow estrechas, o un hook restrictivo
2. `--sandbox strict` o un perfil personalizado
3. Confianza del proyecto más revisión de cualquier hook `SessionStart`

---

## Gestionar permisos en la TUI

- Las decisiones de permisos aparecen en la transcripción.
- El comando `/always-approve` alterna el modo always-approve; los demás modos se definen mediante `defaultMode` (consulta [Cómo definir el modo](#how-to-set-the-mode)).
- Los prompts de permisos incluyen opciones de «Permitir siempre» por comando que se conservan solo para el proyecto actual (activadas por defecto; desactívalas con `[ui] remember_tool_approvals = false`). Consulta [Aprobaciones interactivas](#interactive-approvals-and-where-they-persist).
- Para gestionar hooks y plugins, ejecuta `/hooks` o `/plugins` (en la mayoría de las terminales, **Ctrl+L** también abre el modal de Extensiones; en VS Code, Cursor, Windsurf y Zed, `Ctrl+L` es en su lugar la interjección a mitad de turno). Consulta [10-hooks.md](10-hooks.md).

---

## Buenas prácticas

1. **Prefiere patrones estrechos.** `Bash(git *)` concede menos acceso que una regla allow `Bash` a secas.
2. **Combina capas.** `dontAsk`, reglas allow estrechas, un hook restrictivo y el sandbox restringen cada uno de forma independiente.
3. **Revisa la configuración de proyecto de fuentes desconocidas.** La confianza de carpeta controla las reglas de permisos de proyecto en `.grok/config.toml` y `.claude/settings.json`, además de la carga al inicio de las instrucciones y los skills del proyecto. El inicio sin interfaz con estas fuentes requiere `--trust` o una concesión previa. Revísalas, y revisa cualquier hook de proyecto, antes de confiar en un checkout desconocido (consulta [10-hooks.md](10-hooks.md)).
4. **Prueba tu política.** Con `defaultMode: "dontAsk"` definido (o tu hook `PreToolUse` instalado), ejecuta comandos representativos y confirma qué se bloquea.
5. **Trata la lista de comandos de solo lectura como una comodidad, no como una frontera de seguridad.**

---

## Véase también

- [Hooks](10-hooks.md) — PreToolUse y otros scripts del ciclo de vida
- [Modo sin interfaz](14-headless-mode.md) — CLI de una sola ejecución y opciones de automatización
- [Modo agente](15-agent-mode.md) — ACP, stdio y servidores de agentes
- [Sandbox](18-sandbox.md) — Perfiles de aislamiento a nivel de sistema operativo
- [Configuración](05-configuration.md) — Estructura nativa de `config.toml`
- [Navegador y uso del ordenador](28-browser-and-computer-use.md) — Qué preguntan las herramientas de navegador y de ordenador antes de actuar
- [Uso del teléfono](29-phone-use.md) — Qué pregunta la herramienta de teléfono antes de actuar
