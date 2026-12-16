# Modo sandbox

El modo sandbox restringe a qué puede acceder el proceso del agente y los comandos que lanza en tu sistema de archivos y en la red, mediante primitivas del kernel a nivel de sistema operativo (Landlock en Linux, Seatbelt en macOS). El kernel aplica estos límites durante toda la vida del proceso.

El modo sandbox está desactivado por defecto.

---

## Inicio rápido

```bash
# Run with workspace sandbox (read everywhere, write to CWD + temp dirs + ~/.crok/)
crok --sandbox workspace

# Read-only mode (read everywhere, write only to ~/.crok/ + temp dirs)
crok --sandbox read-only

# Most restrictive profile (read CWD + system paths + ~/.crok, write CWD + ~/.crok/sessions + temp dirs, no child network)
crok --sandbox strict
```

---

## Perfiles integrados

| Perfil                | Lectura FS                     | Escritura FS                                   | Red de procesos hijos | Caso de uso                       |
| --------------------- | ------------------------------ | ---------------------------------------------- | ------------- | --------------------------------- |
| `off` (por defecto)   | Sin restricciones              | Sin restricciones                              | Sin restricciones | Sin sandbox                   |
| `workspace`           | En todas partes                | CWD + `~/.crok/` + `/tmp` + `/var/tmp`         | Permitida     | Desarrollo normal                 |
| `devbox`              | En todas partes                | Todos los directorios de primer nivel excepto `/data` | Permitida | VMs de desarrollo desechables |
| `read-only`           | En todas partes                | `~/.crok/` + `/tmp` + `/var/tmp`               | Bloqueada¹    | Exploración, revisión de código   |
| `strict`              | CWD + rutas del sistema + `~/.crok` | CWD + `~/.crok/sessions` + `/tmp` + `/var/tmp` | Bloqueada¹ | Código no confiable             |

¹ El bloqueo de la red de los procesos hijos se aplica **solo en Linux** (mediante seccomp). En macOS no hace nada: estos perfiles no restringen allí la red de los procesos hijos.

Para bloquear archivos concretos (p. ej. `.env` o rutas de credenciales) además de un perfil, define un [perfil personalizado](#custom-profiles) con una lista `deny`: la aplica el kernel (lectura + escritura/renombrado) y admite patrones glob como `**/*.pem`.

### Detalles de los perfiles

**workspace** -- El perfil recomendado para el desarrollo diario. El agente puede leer cualquier archivo del sistema (para entender dependencias, bibliotecas del sistema, etc.) pero solo puede escribir en el directorio de trabajo actual, en `~/.crok/` y en los directorios temporales (`/tmp`, `/var/tmp`, además de los directorios temporales de macOS). El acceso a la red está permitido para herramientas como `web_search` y para los servidores MCP.

**devbox** -- Un perfil integrado reservado para VMs de desarrollo desechables. El agente puede leer en todas partes y escribir en todos los directorios de primer nivel excepto `/data` y los sistemas de archivos virtuales (`/proc`, `/sys`, `/dev`), incluido el directorio personal. El acceso a la red está permitido. `--sandbox devbox` ejecuta el perfil integrado, que ensombrece cualquier `[profiles.devbox]` que definas en `sandbox.toml`.

**read-only** -- Úsalo cuando quieras que el agente analice código sin modificar los archivos de tu proyecto. El agente puede leerlo todo pero solo puede escribir en `~/.crok/` (necesario para la persistencia de la sesión) y en los directorios temporales. El acceso a la red de los procesos hijos se bloquea en Linux (no hace nada en macOS).

**strict** -- El perfil más restrictivo, para revisar código no confiable. El agente puede leer el directorio de trabajo actual, las rutas esenciales del sistema y `~/.crok`. Las escrituras se limitan a CWD, `~/.crok/sessions` y los directorios temporales, no a todo el árbol `~/.crok`. El acceso a la red de los procesos hijos se bloquea en Linux (no hace nada en macOS).

### Protección de escritura global directa

Bajo `workspace`, `read-only` y `strict` (y los perfiles personalizados que extienden esas bases), el kernel **deniega la escritura** en las rutas directas de disco propiedad de Crok que se usan como orígenes de hooks globales del usuario, además de sus archivos de configuración y de confianza (siguen siendo legibles cuando se conceden). El perfil integrado `strict` puede leer `~/.crok` (siguen siendo legibles); las escrituras son CWD + `~/.crok/sessions` + temp, no todo el árbol. La denegación de escritura se sigue aplicando donde el perfil concede escritura:

- `~/.crok/hooks/` (directorio de hooks)
- `~/.crok/hooks-paths` (archivo de registro; no se carga como JSON de hooks, solo sus destinos absolutos)
- Los destinos absolutos listados en `hooks-paths` (las líneas relativas se ignoran; los destinos que faltan impiden iniciar el sandbox)
- `~/.crok/config.toml`, `~/.crok/trusted_folders.toml`, `~/.crok/managed_config.toml`, `~/.crok/requirements.toml`, `~/.crok/sandbox.toml` (ajustes, confianza de carpetas, política gestionada, requisitos y perfiles de sandbox)

Como estos archivos son de solo lectura bajo estos perfiles, un cambio que se guardaría en ellos se aplica solo a la sesión actual. Aceptar un prompt de confianza de carpeta, cambiar el modelo con `/model` y cambiar el modo de permisos (`/auto` o Shift+Tab) surten efecto en la sesión pero no se guardan. Para guardar la confianza de una carpeta, ejecuta `crok --trust` en el directorio antes de iniciar el sandbox. Para cambiar el modelo o el modo de permisos por defecto, edita `~/.crok/config.toml` directamente.

En el primer inicio bajo estos perfiles, Crok crea un directorio `hooks/` vacío real y un archivo `hooks-paths` vacío cuando faltan (nunca enlaces simbólicos ni tipos incorrectos). Los ajustes globales de Claude/Cursor **no** quedan cubiertos por esta denegación de escritura; el descubrimiento de esos proveedores sigue controlado por separado mediante los ajustes de compatibilidad.

Un `$CROK_HOME` que sea un enlace simbólico o una entrada de `hooks-paths` con un componente de enlace simbólico se rechaza al iniciar el sandbox (evita la redirección). Los directorios padre existentes de las rutas protegidas se fijan para que no se puedan renombrar de debajo de la denegación (los hermanos siguen siendo escribibles). En Linux, los espacios de nombres de usuario anidados se desactivan dentro de bubblewrap para que no se puedan reorganizar los bind mounts. Los hooks de proyecto siguen controlados por la confianza de carpeta. El perfil `devbox` no aplica esta protección (VMs desechables). Los perfiles que la requieren se niegan a iniciar si no se puede aplicar la política del kernel (incluido Linux sin montajes de solo lectura verificados).

---

## Perfiles personalizados

Crea perfiles de sandbox personalizados en `~/.crok/sandbox.toml` (global) o `.grok/sandbox.toml` (por proyecto):

```toml
[profiles.project]
# Start from a built-in profile, then add overrides
extends = "workspace"
restrict_network = true

# Paths the agent can read but NOT write/delete
read_only = ["/data"]

# Additional writable paths
read_write = ["/tmp/scratch"]

# Paths or globs to kernel-deny (read + write/rename, enforced; see notes below)
deny = ["/data/shared-secrets", "**/.env", "**/*.pem"]
```

Usa el perfil personalizado:

```bash
crok --sandbox project
```

Un perfil personalizado no puede reutilizar el nombre de un perfil integrado. `--sandbox devbox` siempre ejecuta el perfil integrado `devbox`, ensombreciendo cualquier `[profiles.devbox]` que definas.

Si los archivos de usuario y de proyecto definen el mismo perfil personalizado de forma distinta, Crok usa el perfil de usuario y muestra una advertencia al iniciar. Ejecuta `/doctor` para ver las ubicaciones de ambos archivos y cómo resolver el conflicto. Las definiciones idénticas no producen advertencia.

### Campos de un perfil personalizado

| Campo              | Tipo     | Descripción                                          |
| ------------------ | -------- | ---------------------------------------------------- |
| `extends`          | String   | Perfil integrado base del que heredar (`workspace`, `devbox`, `read-only`, `strict`). Por defecto es `workspace` cuando se omite |
| `restrict_network` | Boolean  | Bloquear el acceso a la red de los procesos hijos             |
| `read_only`        | String[] | Rutas adicionales de solo lectura                           |
| `read_write`       | String[] | Rutas adicionales de lectura y escritura                          |
| `deny`             | String[] | Rutas o globs que el kernel deniega (lectura + escritura/renombrado; ver notas). Una entrada con `*`, `?` o `[` es un glob |

> **Nota sobre `read_only` / `read_write`:** son **concesiones literales de
> directorios**, no globs. Un `/**` (o `/*`) final se trata como el directorio
> padre, así que `…/cache/**` concede `…/cache` (y un `/**` a secas concede `/`).
> Cualquier entrada que aún contenga `*`, `?` o `[` después de eso (p. ej.
> `/home/**/cache`, o un directorio que se llame literalmente `dir[1]`) se omite
> con una advertencia: lista los directorios concretos que necesites, o pon los
> globs en `deny`. Las entradas con espacios al principio o al final también se
> omiten con una advertencia: los espacios son significativos en las rutas
> literales, así que corrige la entrada en lugar de confiar en que se recorten.

> **Nota sobre `deny`:** una lista `deny` no vacía la **aplica el kernel**. Las
> rutas denegadas tienen **denegada la lectura y la escritura/renombrado** mediante
> Seatbelt en macOS y un bind-over de bwrap en Linux, de modo que una ruta denegada
> no se puede leer (mediante `bash`, `grep` o subagentes) ni reubicar fuera del
> conjunto denegado para leerla en otro sitio (el bypass `mv secret x && cat x`
> queda cerrado). En **Linux**, denegar la lectura requiere `bubblewrap`: si falta
> (o si no se puede enlazar alguna de las rutas denegadas), Crok se niega a
> iniciar en lugar de ejecutarse con las rutas denegadas expuestas (`devbox`, que
> solo deniega la escritura en `/data`, sigue recurriendo a Landlock). Las
> escrituras en rutas que **no** están en `deny` las controla lo que concedas en
> `read_write`.

> **Globs en `deny`:** una entrada es un **glob** si contiene `*`, `?` o `[`.
> Esos caracteres **siempre** significan glob: para denegar un archivo literal
> cuyo nombre los contenga, nombra un directorio padre en su lugar. El
> subconjunto admitido, al estilo de gitignore, es:
>
> - `*` — cualquier secuencia de caracteres dentro de un segmento de ruta (se detiene en `/`)
> - `?` — exactamente un carácter dentro de un segmento
> - `**` — abarca directorios (como segmento completo de ruta, p. ej. `**/`, `a/**`); `**/`
>   también coincide con cero directorios, así que `**/.env` coincide con `.env` y `sub/.env`
> - `[abc]` / `[a-z]` — clases de caracteres; un `!` **o** `^` inicial niega
>   (`[!a]` y `[^a]` significan ambos «no `a`»)
>
> La alternancia con llaves (`{a,b}`), los escapes con barra invertida, los
> segmentos de ruta vacíos (un `//` duplicado o un `/` final), los segmentos `.`
> o `..`, y las formas de clase poco habituales `[]…]` (un `]` literal primero) y
> POSIX `[[:…:]]` **no** se admiten, para que las dos plataformas
> nunca puedan interpretar un glob de forma distinta. Un glob que use un
> metacarácter no admitido, o que esté mal formado, hace que Crok **se niegue a
> iniciar** (falla en cerrado) en **ambas** plataformas: escribe `*.pem` y `*.key`
> como entradas separadas en lugar de `*.{pem,key}`.
>
> Los globs relativos se anclan al espacio de trabajo; los globs absolutos (p. ej.
> `/home/**/.ssh`) a su prefijo literal. Las entradas que no son globs mantienen la
> coincidencia por ruta exacta. Un glob relativo coincide **solo dentro del espacio
> de trabajo**. Para denegar archivos en otro lugar, escribe la entrada como una
> ruta absoluta. Por lo demás, la aplicación difiere según la plataforma:
>
> - **macOS es hermético:** cada glob se convierte en una regex de Seatbelt que se
>   aplica en tiempo de ejecución, así que los archivos que coinciden se deniegan
>   **incluso si se crean después de que Crok arranque**.
> - **Linux es de mejor esfuerzo:** un espacio de nombres de montaje no puede
>   resolver globs en tiempo de ejecución, así que cada glob se expande a los
>   archivos que **existen al iniciar** y se hace bind-over de esos. Los archivos
>   creados **más tarde** que coincidan con un glob **no** quedan cubiertos: nombra
>   rutas exactas para todo lo que deba ser hermético en Linux. Un enlace
>   simbólico coincidente se enmascara junto con su destino resuelto. Un glob que
>   coincide con demasiados archivos, o cuyo árbol es demasiado profundo o amplio
>   para analizarlo, hace que Crok **se niegue a iniciar** en lugar de aplicar
>   menos de lo debido; el error nombra los globs y el directorio donde se detuvo
>   el análisis. El análisis de inicio comienza en el prefijo literal de cada glob
>   e incluye los archivos ignorados por git y los ocultos, así que en espacios de
>   trabajo muy grandes prefiere globs anclados (`certs/**/*.pem` analiza solo
>   `certs/`) frente a patrones `**` sueltos.

---

## Cómo funciona

El sandbox se aplica a **todo el proceso de crok** al iniciar mediante primitivas del kernel, no envolviendo cada comando. Esto significa que todas las operaciones de las herramientas quedan cubiertas:

- `read_file`, `search_replace`, `list_dir` -- restringidas por Landlock/Seatbelt dentro del proceso
- Comandos `bash`, `grep` (rg) -- los procesos hijos heredan automáticamente las restricciones del sistema de archivos
- Red -- en Linux, los procesos hijos se pueden bloquear mediante seccomp; en macOS esto no hace nada

Cuando se **solicita** un perfil de sandbox distinto de `off` (CLI, `CROK_SANDBOX`, configuración o un requisito gestionado):

- El agente se ejecuta **dentro del proceso**, no a través del líder compartido, de modo que las llamadas a herramientas se quedan en este proceso cuando se aplica el perfil. Si el modo líder habría estado activado de otro modo, una nota de una línea al iniciar lo indica
- Si un perfil integrado no se puede aplicar, Crok avisa y continúa sin aplicación (consulta [Compatibilidad de plataformas](#platform-support)), pero aun así rechaza al líder para que las herramientas no se deleguen en otro sitio
- `crok workspace start`, `restart` y `resume` no están disponibles; `pause`, `stop` y `status` siguen funcionando

Desactiva el perfil en el origen que lo seleccionó para usar los comandos rechazados.

El sandbox es **irreversible** una vez aplicado. El agente no puede relajar las restricciones en tiempo de ejecución.

---

## Reanudar sesiones

El perfil con el que se inició una sesión se guarda con la sesión y queda **fijo
durante toda la vida de la sesión**. Cuando la reanudas (`crok --resume <id>`,
`crok --continue` o `crok -r`), Crok restaura automáticamente ese mismo perfil,
de modo que una sesión iniciada con `--sandbox workspace` no vuelva en silencio
bajo un valor por defecto más estricto y rompa comandos que antes funcionaban.

Reanudar **no** cambiará el sandbox de una sesión:

- Omitir `--sandbox` al reanudar usa el perfil guardado de la sesión.
- Pasar `--sandbox <profile>` que **coincide** con el perfil guardado está permitido.
- Pasar `--sandbox <profile>` que **difiere** del perfil guardado se
  **rechaza con un error**: cambiar el sandbox de una sesión reanudada es una
  trampa de seguridad (podría ampliar el acceso al que la sesión debía estar
  confinada, o romper una sesión que dependía de un acceso más amplio). Inicia
  una sesión nueva para usar un perfil distinto.

Orden de resolución del perfil para una sesión **nueva**:

1. Una opción explícita `--sandbox <profile>` o la variable de entorno `CROK_SANDBOX`
2. El `[sandbox] profile` de tu configuración
3. `off` (sin sandbox)

---

## Compatibilidad de plataformas

| Plataforma | Mecanismo | Versión mínima        |
| -------- | --------- | ---------------------- |
| Linux    | Landlock  | Kernel 5.13 o posterior   |
| macOS    | Seatbelt  | macOS (todas las versiones)   |

Si el sandbox no se puede aplicar (p. ej., kernel no compatible, entitlements ausentes), Crok registra una advertencia y continúa sin aplicación. La excepción es un **perfil personalizado** solicitado explícitamente: tanto en **macOS como en Linux**, si no se puede aplicar (perfil desconocido, `sandbox.toml` mal formado o, en Linux, `bubblewrap` no disponible para un `deny` no vacío), Crok se niega a iniciar en lugar de ejecutarse con sus rutas denegadas expuestas.

---

## Restricciones de red

En Linux, los perfiles con `restrict_network` bloquean el acceso a la red en los **procesos hijos** (comandos bash, scripts) mediante seccomp. En macOS, el bloqueo de red no hace nada. Las herramientas integradas que hacen peticiones HTTP dentro del proceso (búsqueda web, llamadas a la API del LLM) nunca se ven afectadas: el agente necesita acceso a la red para funcionar.

En la práctica, en Linux esto significa:

- `web_search`, `web_fetch` y la API del LLM siempre tienen acceso a la red
- Los comandos `bash` como `curl`, `wget` y `npm install` se bloquean cuando `restrict_network` está activado

---

## Política del entorno del shell

El sandbox controla a qué archivos y a qué red puede llegar un subproceso. La tabla de nivel superior `[shell_environment_policy]` controla qué variables de entorno hereda, de modo que un comando de herramienta que ejecute el modelo no pueda leer un secreto que casualmente esté en el entorno de tu shell.

```toml
[shell_environment_policy]
inherit = "core"                 # all (default) | core | none
ignore_default_excludes = false  # also drop *KEY* / *SECRET* / *TOKEN*
exclude = ["ACME_*", "CI_*"]     # drop these names
include_only = ["PATH", "HOME"]  # if set, keep only these names
set = { MY_FLAG = "1" }          # force these values
```

Crok construye el entorno hijo en orden: parte de `inherit` (`all` conserva todo, `core` conserva un pequeño conjunto de la plataforma como `PATH` y `HOME`, `none` empieza vacío); elimina los patrones de secretos integrados `*KEY*`, `*SECRET*` y `*TOKEN*` salvo que `ignore_default_excludes = true`; elimina las coincidencias de `exclude`; aplica `set`; y, cuando `include_only` no está vacío, conserva solo los nombres que coinciden. Los patrones son globs sin distinguir mayúsculas de minúsculas (`*`, `?`).

El valor por defecto (`inherit = "all"`, `ignore_default_excludes = true`) deja el entorno intacto, así que nada cambia hasta que configures una política. En el backend no persistente, la política también filtra las variables capturadas de tu shell de inicio de sesión, de modo que una exportación de un archivo `.rc` no pueda colar un secreto por delante de `exclude` o `include_only`. El shell persistente es una excepción: aplica la política a su entorno base, pero las variables que un archivo `.rc` exporta durante el inicio de sesión se reproducen desde una instantánea y no se vuelven a filtrar, así que mantén los secretos fuera de los archivos de arranque del shell allí. La aplicación cubre la herramienta bash y las terminales en macOS, Linux y Windows.

---

## Registro de eventos

Los eventos del sandbox se registran en `~/.crok/sessions` para depuración. Los eventos incluyen:

- Perfil aplicado (qué perfil, marca de tiempo)
- Violaciones (intentos de acceso a rutas denegadas)

---

## Cuándo usar el modo sandbox

**Usa `workspace` cuando:**

- Trabajes en tus propios proyectos y quieras una protección básica de escritura
- Ejecutes en entornos compartidos donde quieras limitar el alcance de los cambios

**Define un perfil personalizado con una lista `deny` cuando:**

- Necesites bloquear archivos concretos (p. ej. `.env` o rutas de credenciales) además de un perfil base
- Necesites una aplicación por el kernel que cubra `bash`, `grep` y los subagentes, no solo la herramienta `read_file`

**Usa `read-only` cuando:**

- Revises código en el que no confías
- Explores un código sin riesgo de modificarlo accidentalmente
- Ejecutes análisis o auditorías de código

**Usa `strict` cuando:**

- Analices código no confiable o de terceros
- Ejecutes en entornos sensibles desde el punto de vista de la seguridad
- Quieras el máximo aislamiento

**Prescinde del sandbox cuando:**

- El agente necesite instalar dependencias (`npm install`, `pip install`)
- El agente necesite modificar archivos fuera del directorio de trabajo
- Trabajes en un entorno de confianza y quieras la máxima flexibilidad

---

## Compromisos

| Aspecto     | Sin sandbox                | Con sandbox                     |
| ----------- | -------------------------- | ------------------------------- |
| Seguridad   | El agente tiene acceso total al sistema | El agente queda restringido a las reglas del perfil |
| Capacidad   | Puede hacer cualquier cosa | Limitada por el perfil          |
| Rendimiento | Sin sobrecarga             | Sobrecarga insignificante       |
| Recuperación | Hay que confiar en el agente | El kernel aplica los límites  |

El sandbox aplica los límites a nivel de sistema operativo (mediante Landlock o un espacio de nombres de montaje en Linux, y Seatbelt en macOS), no con una VM aparte.
