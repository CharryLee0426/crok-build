# Comandos de barra

Escribe `/` en el prompt para abrir el menú de comandos. Hace coincidencia aproximada mientras escribes, y al elegir un comando se ejecuta de inmediato.

Los comandos vienen de dos lugares: los **integrados del shell**, gestionados por el backend del agente (xai-grok-shell), y los **integrados del pager**, gestionados por el frontend del pager (xai-grok-pager). Ambos aparecen en el mismo menú, y cualquier skill activada con `user-invocable: true` también aparece ahí. Si un skill reutiliza el nombre de un comando integrado, como `help`, el integrado conserva `/help` y el skill sigue disponible como `/plugin-name:help`: el menú marca ambos con una insignia para que la colisión sea visible.

Cada comando de abajo indica sus alias cuando los tiene. Algunos comandos solo aparecen cuando una función o el estado de la sesión los habilita; esos casos se señalan en el propio texto. El menú también se filtra según el modo de renderizado: consulta [`/minimal` y `/fullscreen`](#minimal-and-fullscreen).

---

## Gestión de sesiones

### `/new`

Inicia una sesión nueva y borra la conversación actual. Alias: `/clear`.

### `/resume`

Abre el selector de sesiones para recargar una sesión anterior desde el disco.

### `/dashboard`

Abre el [Agent Dashboard](23-dashboard.md): lista en vivo de las sesiones de nivel superior de este pager (ver de reojo, responder, despachar, fijar, renombrar, detener, adjuntar). Alias: `/agents-dashboard`, `/sessions`.

No es `/config-agents` (alias `/agents`), que gestiona las *definiciones* de agentes y las personas. Está oculto en el modo minimal; se desactiva con `CROK_AGENT_DASHBOARD=0` o `[dashboard].enabled = false`.

### `/compact`

Comprime el historial de la conversación para recuperar espacio en la ventana de contexto.

Crok también compacta automáticamente cuando la ventana de contexto llega al 85 % (ajústalo con `[session] auto_compact_threshold_percent`).

### `/context`

Muestra la ventana de contexto dividida en Prompt del sistema, Mensajes, Razonamiento/sobrecarga y Libre.
Las filas de Definiciones de herramientas, Skills y Servidores MCP ya están contadas en esos totales.

### `/session-info`

Muestra los detalles de la sesión: método de autenticación, modelo, número de turnos, uso del contexto y la velocidad media de salida de la sesión. Alias: `/status`, `/info`. Haz clic en un valor o arrastra para seleccionar y copiar; `c` copia el ID de la sesión e `y` copia el bloque completo.

### `/fork`

Bifurca la sesión actual en un agente nuevo, conservando el historial hasta este punto.

### `/rewind` (alias: `/undo`)

Devuelve la conversación a un turno anterior y descarta todo lo posterior. `/undo` es el mismo comando.

### `/copy`

Copia al portapapeles el markdown fuente de la respuesta más reciente. Pasa un número para copiar en su lugar la N-ésima respuesta más reciente, o una ruta de archivo para escribir el texto en un archivo en vez de en el portapapeles (útil por SSH, donde el portapapeles local suele ser inalcanzable).

```
/copy
/copy 2
/copy out.txt
/copy 2 ~/exports/last-reply.md
```

Cada copia también se escribe en un archivo de respaldo: `~/.crok/last-copy.txt` por defecto, o `CROK_COPY_FILE` si está definido. Las copias confirmadas muestran brevemente un aviso (p. ej., `¡Copiado!`). Las entregas OSC 52 no verificadas y los recursos alternativos cuando el portapapeles es inalcanzable indican la ruta del respaldo para que puedas recuperar el texto.

### `/export`

Exporta la conversación a un archivo o al portapapeles.

### `/trace`

Abre el explorador de trazas de la sesión actual sin salir de la TUI. Muestra la transcripción registrada en una línea de tiempo con un carril para cada tipo de entrada: sistema, usuario, razonamiento, asistente y herramienta; cada barra abarca el tiempo de ejecución registrado de la entrada. Selecciona una entrada para leer su contenido, la entrada y salida de la herramienta y los registros sin procesar. Pulsa `v` para ver todos los registros sin procesar (incluidos los cambios de fase y los fragmentos transmitidos), `r` para tomar una instantánea nueva de una sesión en ejecución, y `Esc` o `q` para volver a la conversación. Solo en pantalla completa. Consulta [Agent Trace Explorer](27-agent-traces.md).

### `/git-graph`

Explora el grafo de commits del repositorio en el que trabajas sin salir de la TUI. Cada rama va en su propio carril de color, con las fusiones y bifurcaciones unidas por líneas redondeadas; `●` es un commit, `○` una fusión, `◉` el commit al que apunta HEAD y `◌` tus cambios sin confirmar. Cada fila muestra sus etiquetas de rama y de tag, el asunto, el autor, la antigüedad y el hash corto; el mensaje completo del commit seleccionado, sus padres y los archivos modificados (con el número de líneas añadidas y eliminadas) aparecen junto a la lista, o en su lugar en terminales estrechos (`Tab`). Pulsa `/` para buscar en asuntos, autores, hashes y nombres de rama (`n`/`N` para la coincidencia siguiente y la anterior), `a` para alternar entre todas las ramas y la rama actual, `m` para leer más historial, `r` para recargar, y `Esc` o `q` para volver a la conversación. Alias: `/graph`, `/gitgraph`. Solo en pantalla completa.

### `/quit`

Cierra la aplicación. Alias: `/exit`.

### `/home`

Sale de la sesión actual y vuelve a la pantalla de bienvenida. Alias: `/welcome`.

### `/delete`

Elimina el historial de la sesión actual. Pide confirmación primero. Detiene cualquier turno en ejecución, las tareas en segundo plano y los subagentes antes de borrar el historial. Vuelve a la pantalla de bienvenida, o al dashboard cuando abriste la sesión desde el dashboard.

Para eliminar una sesión en la que no estás, abre `/resume` o la lista de sesiones de la pantalla de bienvenida y pulsa `d` y luego `y`. En el dashboard, pulsa `Ctrl+X` dos veces o haz clic en `[✗]`.

### `/rename`

Renombra la sesión actual. Alias: `/title`.

```
/rename new session title
/rename --auto
```

`--auto` desfija un título manual y deja que el titulado automático se reanude. Se aplica solo a las sesiones de Build: las conversaciones de chat no tienen titulador automático local. Debe ser el único argumento (`/rename --auto Something` es un error). Con este comando no se puede poner a una sesión el nombre `--auto`; para ese caso patológico usa el editor de renombrado del dashboard (`Ctrl+R`).

### `/recap`

Resume la sesión hasta ahora («¿dónde estaba?») en una línea breve del historial, sin añadir nada a la conversación con el modelo. Alias: `/summarize`. Se muestra cuando el shell activa el resumen de sesión.

### `/transcript`

Genera la transcripción completa de la sesión actual en un archivo Markdown temporal y lo abre en `$PAGER` (por defecto `less`). Alias: `/log`. Funciona tanto en el modo de pantalla completa como en el minimal.

### `/tasks`

Lista los comandos en segundo plano, los subagentes y las tareas programadas en ejecución como un resumen de solo lectura en el historial. Funciona tanto en el modo de pantalla completa como en el minimal.

### `/queue`

Lista los prompts en cola tras el turno en ejecución como un resumen de solo lectura en el historial. Funciona tanto en el modo de pantalla completa como en el minimal.

### `/find`

Busca texto en el historial de la conversación y salta entre coincidencias (`n`/`N` o las flechas, `Enter` para saltar, `Esc` para descartar). Solo en pantalla completa; en el modo Vim, pulsar `/` con el historial enfocado abre la misma búsqueda.

### `/jump`

Abre un selector con tus prompts de la sesión actual para saltar directamente a cualquier turno. Solo en pantalla completa.

### `/cd [path]`

Cambia el directorio de trabajo en el que se crean las sesiones nuevas desde el [Agent Dashboard](23-dashboard.md). Sin argumento, abre el selector de ubicación del dashboard. Solo en el dashboard.

### `/share`

Comparte la sesión actual mediante una URL pública (desactivado temporalmente en esta compilación).

---

## Modelo y modo

### `/model <name>`

Cambia de modelo. Acepta un ID de modelo o un nombre visible (sin distinguir mayúsculas). Cuando el modelo ofrece más de una ventana de contexto, puedes añadir a continuación un tamaño de ventana. En los modelos de razonamiento puedes añadir al final un nivel de esfuerzo. El selector pregunta en el mismo orden: modelo, luego ventana, luego esfuerzo. Alias: `/m`.

```
/model grok-4.6
/model Grok 4.6
/model Reasoning X high
/model Reasoning X 500k high
```

### `/effort <level>`

Define el esfuerzo de razonamiento del modelo **actual** sin volver a seleccionarlo. Los niveles son `low`, `medium`, `high` y `xhigh`, y solo se aplica cuando el modelo activo admite esfuerzo de razonamiento.

```
/effort high
```

### `/context-window <size>`

Define la ventana de contexto del modelo actual. El comando solo aparece cuando el modelo admite más de un tamaño. Acepta la etiqueta corta o el número exacto de tokens. La elección dura toda la sesión. Se traslada a un modelo nuevo que admita el mismo tamaño. Un tamaño menor que el uso actual inicia una compactación automática.

```
/context-window 500k
/context-window 256000
```

### `/always-approve` y `/auto`

Ambos son interruptores reales del modo de permisos: siguen en el menú, y ejecutar el modo en el que ya estás lo vuelve a desactivar.

| Comando | Si está desactivado | Si ya está activado |
|---|---|---|
| `/always-approve` | Omite todos los avisos de permiso | Vuelve a preguntar |
| `/auto` | Revisión automática: un clasificador aprueba las herramientas seguras (las peligrosas aún pueden pedir confirmación) | Vuelve a preguntar |

Ejecutar uno mientras el otro está activo cambia de modo; por ejemplo, `/auto` con aprobar siempre activado cambia a Revisión automática. `/auto` solo aparece cuando la función del modo de permisos de Revisión automática está activada. También puedes cambiar de modo con `Shift+Tab` (alterna Normal / Plan / Revisión automática (cuando está activada) / Aprobar siempre), `Ctrl+O` o `/settings`.

### `/browser-use` y `/computer-use`

Activa o desactiva las [herramientas de navegador y de ordenador](28-browser-and-computer-use.md): pasa `on` u `off`, o nada para alternar. La elección se guarda bajo `[features]` en `config.toml` y se lee al iniciar una sesión, así que reinicia Crok para que se aplique (en Crok Desktop, las tareas nuevas la reciben). `/computer-use` solo funciona en macOS. Ambos interruptores también están en `/settings`.

### `/phone-use`

Activa o desactiva la [herramienta de teléfono](29-phone-use.md): pasa `on` u `off`, o nada para alternar. El uso del teléfono está activado por defecto; la elección se guarda como `phone_use` bajo `[features]` en `config.toml` y se lee al iniciar una sesión, así que reinicia Crok para que se aplique (en Crok Desktop, las tareas nuevas la reciben). El interruptor también está en `/settings`.

### `/remote`

[Control remoto](30-remote-control.md): sigue y dirige las sesiones de este ordenador desde tu teléfono o la web. Sin argumento muestra si este ordenador ha iniciado sesión, con qué cuenta y si el enlace está activo. `/remote login` inicia sesión en este ordenador (un código que se aprueba en la web o desde la app de Crok), `/remote logout` cierra la sesión, y `/remote on` / `/remote off` inician o detienen el uso compartido sin cerrar la sesión (`[remote] enabled`). El pie muestra **● remote** mientras los teléfonos pueden acceder a esta sesión. Fuera de la TUI: `crok remote login | logout | status`.

### `/multiline`

Alterna la entrada multilínea. Cuando está activada, `Enter` inserta un salto de línea y `Shift+Enter` (o `Alt+Enter`) envía el mensaje. A mitad de un turno, un `Enter` solo sobre un compositor vacío sigue forzando el envío del primer mensaje de seguimiento en cola. Alias: `/ml`. Con multilínea desactivada, el pie del compositor muestra el atajo del salto de línea cuando el borrador no está vacío.

### `/history`

Abre la búsqueda en el historial de prompts: busca de forma aproximada entre los prompts de esta sesión, del más reciente al más antiguo, y luego pulsa `Enter` o `Tab` para devolver una coincidencia al prompt.

Para recuperar algo rápido, pulsa `↑` en un prompt vacío. Con prompts en cola, eso mueve el foco al panel de la cola y resalta la última fila; si no, el panel se abre con tu prompt más reciente ya rellenado, y `↑`/`↓` recorren las entradas (cada una pasa a la entrada de texto), `↓` más allá de la entrada más reciente cierra el panel, y al escribir se edita en el sitio el prompt recuperado.

### `/compact-mode`

Alterna la visualización compacta: menos relleno y espaciado más ajustado para una salida más densa.

### `/vim-mode`

Alterna las teclas de historial al estilo vim (`j`/`k`, `h`/`l`, `g`/`G`, `y`/`Y`, etc.). Con el modo desactivado (el valor por defecto), una letra suelta o `Shift+letra` en el historial simplemente enfoca el prompt y escribe el carácter. El ajuste se guarda en `[ui] vim_mode`.

### `/edit-prompt`

Abre un editor externo para el prompt, en cualquiera de los dos modos de renderizado. Crok resuelve `$VISUAL`, luego `$EDITOR`, luego `vi`; los valores de comando pueden incluir argumentos entre comillas. Al guardar se reemplaza el borrador sin enviarlo, y guardar un archivo vacío lo borra. Escribir `/edit-prompt` reemplaza necesariamente el contenido del compositor, así que el editor empieza con un borrador vacío; para editar un borrador **existente**, elige **Editar prompt en un editor externo** en la paleta de comandos (o pulsa `Ctrl+G` en el modo minimal), que conserva el texto y rechaza los chips de texto pegado, de referencia a archivos o de imagen sin aplanarlos.

```
/edit-prompt
```

### `/minimal` y `/fullscreen`

Cambia la sesión actual al otro modo de renderizado, en el sitio. `/minimal` (se ofrece mientras estás en pantalla completa) cambia al modo experimental nativo del historial; `/fullscreen` (se ofrece mientras estás en minimal; alias `/full`) vuelve al modo estándar de pantalla completa. El cambio ocurre dentro del proceso en ejecución: no se reinicia nada, así que un turno en curso sigue transmitiendo y el borrador del compositor, los prompts en cola y el modo de permisos se conservan; una marca (una línea confirmada en minimal, un aviso en pantalla completa) te recuerda cómo volver. Ambos son de ámbito de sesión (no tocan `config.toml`), y las opciones de CLI `--minimal` / `--fullscreen` son de ámbito de sesión de la misma forma. Para que `crok` a secas se abra por defecto en un modo concreto, usa `/settings` → **Modo de pantalla por defecto** o define `[ui] screen_mode`. (Si la transición en el sitio falla en un terminal exótico, `CROK_SCREEN_MODE_SWITCH=exec` restaura el comportamiento anterior de relanzar el pager sobre la misma sesión.)

Unos pocos comandos solo funcionan en uno de los dos modos, porque la superficie que manejan no existe en el otro: `/find`, `/jump`, `/timeline`, `/theme`, `/tutorial` y `/dashboard` son solo de pantalla completa, mientras que `/expand` es solo de minimal. (`/workflow runs` es distinto: abre el panel de ejecuciones en pantalla completa y, en minimal, pasa a un resumen de texto en vez de rechazarse.) Esos se ocultan del menú de comandos y de la paleta en el modo en el que no pueden ejecutarse. Si aun así escribes uno, Crok dice por qué, y te señala lo que realmente te sirve. Cuando el otro modo es la única forma de conseguirlo, ese es el cambio de modo: `/theme isn't available in minimal mode (minimal renders with your terminal's own palette). Run /fullscreen to switch this session.` Cuando este modo ya cubre la necesidad de otra manera, nombra esa en su lugar: `/expand isn't available in fullscreen mode: press Tab to focus the scrollback, then → on the block.` Todo lo demás funciona en ambos. Ten en cuenta que `--no-alt-screen` sigue contando aquí como pantalla completa, así que conserva los comandos solo de pantalla completa.

### `/plan`

Entra en el modo plan.

```
/plan [description]
```

### `/view-plan`

Abre una vista previa del plan guardado actual. Alias: `/show-plan`, `/plan-view`.

---

## Memoria

`/flush` y `/dream` requieren la memoria activada mediante `CROK_MEMORY=1`, `[memory] enabled = true` o los ajustes remotos gestionados. `/memory` está disponible siempre que haya un almacén de memoria configurado para la sesión, incluso cuando `[memory] enabled = false` desactivó la memoria, para que puedas explorar las notas guardadas y activar la memoria en la sesión desde dentro del modal. Solo se oculta cuando no hay ningún almacén de memoria configurado, o cuando `--no-memory` / `CROK_MEMORY=0` desactivaron la memoria para todo el proceso. `/remember` siempre está disponible.

### `/memory`

Explora, consulta y gestiona las memorias guardadas. Alias: `/mem`. Dentro del modal, `t`
activa o desactiva la memoria en la sesión, `x` elimina la nota seleccionada y `s`
muestra diagnósticos sin contenido de la cola, el arrendamiento, la retención y los rollouts fijados.
El interruptor `t` es de ámbito de sesión: no edita `config.toml`, y las sesiones nuevas
vuelven a seguir la configuración. No puede anular `--no-memory` ni
`CROK_MEMORY=0`.

```
/memory
```

### `/flush`

Guarda ahora mismo en la memoria el conocimiento de la sesión actual, lo que dispara un resumen con un LLM del contenido más importante. Úsalo antes de la compactación, o en cualquier momento en que quieras fijar el contexto. La línea de estado muestra «Volcando memoria…» mientras se ejecuta, y una línea del historial informa del resultado (por ejemplo, «Memory flushed through turn 12»).

### `/dream`

Ejecuta la consolidación de la memoria: fusiona los registros de sesión en temas organizados. La línea de estado muestra «Consolidando memoria…» mientras se ejecuta, y una línea del historial informa de lo ocurrido: cuántas observaciones se fusionaron en cuántos temas, que no había nada que consolidar, o que otra sesión ya está consolidando.

### `/remember`

Guarda una nota en la memoria de inmediato, sin esperar a un resumen automático.

```
/remember the staging deploy uses the eu-west cluster
```

---

## Hooks y plugins

`/hooks`, `/plugins`, `/marketplace`, `/skills` y `/workflows` abren todos el mismo modal de extensiones, cada uno en su propia pestaña.

### `/hooks`

Abre el modal de extensiones en la pestaña Hooks, donde puedes ver los hooks cargados, añadir o eliminar los personalizados y activarlos o desactivarlos uno a uno. El modal no concede confianza al proyecto; consulta [10-hooks.md](10-hooks.md) para el modelo de confianza.

El shell también anuncia los comandos individuales `/hooks-list`, `/hooks-trust`, `/hooks-add`, `/hooks-remove` y `/hooks-untrust`; en el pager se integran en el modal de `/hooks`.

### `/plugins`

Abre el modal de extensiones en la pestaña Plugins para ver los plugins instalados, instalar otros nuevos desde el marketplace y gestionar la confianza.

El shell admite además subcomandos (`/plugins list`, `/plugins install <source>`, `/plugins uninstall <name>`, `/plugins update`, `/plugins reload`). En el pager, el modal hace el mismo trabajo de forma visual.

### `/marketplace`

Abre el modal de extensiones en la pestaña Marketplace para explorar e instalar plugins.

### `/skills`

Abre el modal de extensiones en la pestaña Skills para ver los skills instalados.

---

## Generación de medios

### `/imagine <description>`

Genera una imagen a partir de una descripción de texto.

```
/imagine a golden sunset over a calm ocean with silhouetted palm trees
```

### `/imagine-video <description>`

Genera un vídeo a partir de una descripción de texto (o de imagen). Planifica las tomas, genera las imágenes de origen y las anima con `image_to_video`.

```
/imagine-video a cat playing piano in a jazz club
```

---

## Programación

### `/loop [interval] <prompt>`

Ejecuta un prompt a intervalos recurrentes. Indica el intervalo como `30m`, `1 hour` o `every 2 days`; si lo omites, Crok te lo preguntará.

```
/loop 30m check deploy status
/loop check deploy status every hour
```

Los intervalos son `Ns` (segundos, mínimo 60), `Nm` (minutos), `Nh` (horas) o `Nd` (días); cualquier valor inferior a 60 segundos se sube al mínimo. Las tareas recurrentes caducan a los 7 días, y puedes cancelar una con `scheduler_delete` usando el ID de la tarea que se indica al crear el bucle.

---

## Workflows y objetivos

### `/goal`

Define, gestiona o consulta un objetivo autónomo. Crok trabaja a lo largo de varias rondas y solo marca el objetivo como completado después de que una revisión independiente de evidencias confirme la afirmación; si esa revisión no puede reproducir el resultado o no tiene evidencias utilizables, el objetivo sigue activo o se pausa con lagunas concretas.

```
/goal Migrate the auth module to the new API
/goal status
/goal pause
/goal resume
/goal clear
```

Los argumentos son `<objective> [--budget <tokens>]`, o uno de `status`, `pause`, `resume`, `clear`. El `--budget` aquí es un presupuesto de **tokens** para la ejecución del objetivo, distinto de los presupuestos en número de agentes que usan los workflows. `/goal` aparece cuando el modo de objetivos está activado para la sesión. Qué controlador lo ejecuta depende de los workflows en segundo plano: con ellos activados, el host evalúa cada ronda del modelo y ejecuta una verificación adversarial sobre los candidatos a finalización; con ellos desactivados, la vía heredada `update_goal`, orientada al modelo, informa del progreso y dispara la verificación.

### `/deep-research <query>`

Lanza un workflow de investigación en segundo plano. Planifica un conjunto acotado de preguntas, reúne afirmaciones estructuradas con evidencias de fuentes, contrasta cada afirmación en un fragmento verificador independiente y presenta solo las afirmaciones que sobreviven, con sus localizadores de fuente verificados. Los fragmentos fallidos, las afirmaciones descartadas y las incertidumbres de los investigadores se informan como limitaciones de cobertura, y el informe se marca como **Parcial** siempre que quede alguna.

```
/deep-research Compare the migration risks of PostgreSQL 17 and MySQL 9
```

El comando vuelve de inmediato: sigue el progreso en `/workflow runs`, y el informe final aparece por sí solo en la conversación.

Los workflows usan un límite acumulado absoluto `agent_budget` sobre las llamadas lógicas a agentes hijo: cada llamada a `agent()` y cada elemento de un panel de `parallel()` gasta una unidad, mientras que los reintentos de corrección de esquema no. El valor por defecto es 128, los valores explícitos van de 1 a 1.024, y un panel que superaría el presupuesto restante se rechaza antes de lanzar ninguno de sus hijos. Los workflows lanzados por el modelo definen `agent_budget` en la herramienta `workflow`; los lanzamientos con nombre mediante barra aceptan `--agent-budget N` o un campo `agent_budget` en sus argumentos JSON. Los lanzamientos con nombre también pueden definir el esfuerzo de razonamiento de los hijos con `--effort LEVEL` o `effort` en el JSON, sin cambiar el `/effort` de la sesión actual; la opción `effort` del propio script hijo tiene prioridad. Aparte, un límite configurado por el host (32 por defecto) acota cuántos hijos se ejecutan a la vez por ejecución; los paneles mayores se ponen en cola y siguen actuando como barrera. `budget()` informa del límite como `total`, las llamadas admitidas como `spent`, `reserved` (siempre cero) y `remaining`.

### `/workflow`

Lanza un workflow guardado, o gestiona uno en ejecución por su nombre visible, único dentro de la sesión. Si lanzas el mismo workflow dos veces, los nombres visibles se numeran (`review-changes`, `review-changes-2`); nunca necesitas los ID internos de ejecución. `/workflow` a secas imprime un resumen de texto de las ejecuciones de esta sesión.

Escribe `/workflow` y un espacio para autocompletar los nombres de workflows guardados (integrados, de proyecto y de usuario) más los verbos de gestión `runs`, `pause`, `resume`, `stop` y `save`. Al elegir un nombre se rellena y se ofrecen las opciones de lanzamiento antes de que añadas argumentos; no se lanza hasta que pulses Enter. `pause` / `resume` / `stop` / `save` listan entonces los identificadores de ejecución de esta sesión: un `/workflow stop` a secas no elige ninguna ejecución.

```
/workflow review-changes --agent-budget 256 --effort high {"target":"origin/main...HEAD"}
/workflow review-changes {"target":"origin/main...HEAD","agent_budget":256,"effort":"high"}
/workflow runs
/workflow pause review-changes
/workflow resume review-changes
/workflow stop review-changes-2
/workflow save review-changes
```

`/workflow runs` abre el dashboard en vivo de **Ejecuciones de flujos de trabajo** en la TUI de pantalla completa: ejecuciones activas y retenidas, no un catálogo de definiciones guardadas. Cada fila muestra el nombre visible de la ejecución, la fase, la lista de agentes, el progreso y el resultado. Dentro de la vista de detalle de una ejecución, `p` pausa, `r` reanuda una pausa normal y `x` detiene. Las ejecuciones limitadas por presupuesto no pueden reanudarse sin más: `r` devuelve el rechazo del shell (sube el límite con una reanudación del modelo o de la herramienta que pase un `agent_budget` mayor), mientras que `x` sigue deteniendo. `s` guarda el script de la ejecución, pero se oculta para los integrados conocidos y para los identificadores duplicados numerados: en esos casos, elige un `meta.name` único y nuevo y guarda el script editado de forma explícita. En el modo minimal y en los clientes sin TUI, `/workflow runs` imprime el mismo resumen de texto que `/workflow` a secas.

Los workflows de proyecto viven en `.grok/workflows/*.rhai`; los de usuario, en `~/.crok/workflows/*.rhai`. Una pausa/reanudación dentro del mismo proceso continúa el script original inmutable, los argumentos y el límite `agent_budget` a partir de los resultados de llamadas al host ya confirmados; para iterar, edita la copia del script devuelta y lánzala como una ejecución nueva.

Una ejecución limitada por presupuesto es distinta: solo se reanuda mediante una solicitud de reanudación del modelo o de la herramienta que aporte un `agent_budget` por encima del número de agentes admitidos. Un `/workflow resume <name>` a secas no puede subir el límite, así que rechaza las ejecuciones limitadas por presupuesto. Las ejecuciones interrumpidas por un reinicio del proceso no se reanudan en absoluto, porque los efectos externos no tienen una identidad estable entre procesos. Y la reanudación no es de exactamente una vez: un efecto externo cuyo resultado no se confirmó antes de una pausa dentro del mismo proceso puede ejecutarse de nuevo.

### `/workflows`

Abre el modal de extensiones en la pestaña **Flujos de trabajo**: un catálogo de solo consulta de los workflows guardados que Crok descubrió (integrados, de proyecto en `.grok/workflows/` y de usuario en `~/.crok/workflows/`), con el origen, la descripción y la ruta de cada entrada. El mismo catálogo se lista para el modelo bajo la lista de skills en el preámbulo de la sesión. Lanza uno con `/workflow <name>` (o su propio comando de barra) y síguelo en `/workflow runs`.

---

## Otros

### `/theme`

Cambia el tema de color. Alias: `/t`.

### `/feedback [message]`

Informa de un problema o envía comentarios. `/feedback` a secas abre el formulario de comentarios en todos los modos, incluido `--minimal`. Su pestaña **Escribir** es un cuadro de informe: `Enter` envía, `Esc` cierra. Su pestaña **Borradores** (`Ctrl+Tab` cambia) contiene los informes guardados para más tarde (envíos fallidos y comentarios que el agente redactó por ti), y `Enter` carga uno en Escribir para que lo revises, elijas un tipo y lo envíes. `/feedback <message>` envía el mensaje de inmediato, en cualquier modo; si el envío falla, el mensaje se guarda en Borradores.

```
/feedback
/feedback Something isn't working correctly
```

### `/good`, `/not-so-well`, `/dont-show-again`

Responde a la pregunta de comentarios de una línea que aparece bajo un turno terminado:

```
How was this response?  [ /good ]  [ /not-so-well ]  [ /dont-show-again ]
```

`/good` registra un pulgar arriba para ese turno, `/not-so-well` (alias `/bad`, `/not_so_well`) un pulgar
abajo, y `/dont-show-again` detiene la pregunta y escribe `[features] feedback_prompt = false` en
`config.toml`. Vuelve a ponerlo en `true` para recuperar la pregunta. La pregunta se omite en el modo
minimal, en terminales muy cortos y cuando el turno se canceló o falló.

El veredicto va a Grafana Agent Observability y al indicador `crok_feedback_rating` que hay detrás de la
evaluación de comentarios.

### `/btw`

Envía un comentario aparte al agente sin interrumpir la tarea actual. En el modo de pantalla completa, la respuesta se abre en un panel acoplado sobre el prompt (`Up`/`Down`/`PageUp`/`PageDown` desplazan cuando tiene el foco, `Esc` lo descarta y lo guarda en el historial como un bloque contraído); en el modo minimal (`--minimal`), `Esc` lo descarta, una respuesta terminada se guarda en el historial nativo, y una respuesta tardía a un panel ya descartado se ignora. La pregunta lateral y su respuesta no forman parte del turno principal.

`/btw` también puede responder preguntas sobre el propio Crok Build (comandos de barra, atajos de teclado, proveedores, configuración, control remoto, uso de dispositivos y guías prácticas) usando la referencia de ayuda integrada de Crok y las guías extraídas, sin necesidad de llamar a herramientas.

`/btw` también puede aparecer a mitad de un mensaje: todo el mensaje (menos el token) se convierte en la pregunta lateral y nada va al turno principal. Solo `/btw` funciona así; los demás comandos deben empezar el mensaje. Para una pregunta lateral de varias líneas, usa `Alt+Enter` (por SSH) o `Shift+Enter`, una `\` al final, o `/ml`. No cuentes con `Cmd+Enter`: Apple Terminal inserta un salto de línea localmente mediante CoreGraphics; un `SUPER+Enter` entregado (Kitty) también inserta un salto de línea en vez de enviar; por SSH, Cmd nunca llega y el atajo envía.

```
/btw also check the error handling
/btw what shortcut switches focus between scrollback and prompt?
fix the retry loop first. /btw what does WBC stand for?
```

### `/help`

Abre la paleta de comandos con búsqueda (el mismo explorador que `Ctrl+P`, o `?` desde el historial). Filtra por nombre de comando, alias, etiqueta o descripción para ejecutar comandos de barra, abrir la hoja de referencia completa de **Atajos de teclado** (`Ctrl+.` / `Ctrl+X`), explorar las **Guías prácticas** (`/docs`) o lanzar el **Tutorial** (`/tutorial`).

### `/mcps`

Abre el modal de gestión de servidores MCP.

### `/doctor`

Comprueba en la sesión actual problemas del terminal, el portapapeles, el color, la entrada, las notificaciones y el sandbox. Doctor muestra lo que encontró y cómo resolver cada problema. Ejecuta `/doctor fix` para listar las correcciones automáticas disponibles; los demás hallazgos incluyen pasos manuales. `/terminal-setup`, `/terminal-check` y `/terminal-info` siguen siendo alias.

### `/release-notes`

Consulta las notas de la versión actual. Alias: `/changelog`.

### `/announcements hide | show`

Oculta o muestra el banner de anuncios de la sesión. Solo aparece en el menú cuando hay anuncios de sesión activos.

### `/docs`

Explora las Guías prácticas integradas, abre la documentación en línea de Build o salta directamente a una guía por su título. Alias: `/howto`, `/guides`.

```
/docs
/docs web
/docs Getting Started
```

- `/docs` a secas (o `/docs how-to`) abre el selector de Guías prácticas.
- `/docs web` abre en tu navegador la documentación en línea en https://crok.chenli.dev/docs, en el idioma de la interfaz: estas guías, traducidas al inglés, 简体中文, 日本語, Español, Français y Deutsch, con capturas de pantalla.
- `/docs <title>` abre una guía concreta por coincidencia de título sin distinguir mayúsculas.

### `/tutorial`

Abre el tutorial de incorporación: una lista breve de temas (tu primer prompt, adjuntar contexto, navegación, comandos de barra, worktrees, modo plan, personalización, cambiar desde otra herramienta de agentes), cada uno de unos 30 segundos de lectura, con `→` para pasar directamente al siguiente tema. Nada se muestra automáticamente: este comando (o la paleta de comandos) es la vía de entrada.

```
/tutorial
```

Alias: `/tour`, `/onboarding`

### `/import-claude`

Abre el modal de importación de Claude para traer los ajustes de `~/.claude`: permisos, variables de entorno, servidores MCP, hooks y rutas.

---

## Agentes y personas

### `/config-agents`

Abre el modal de agentes para ver y gestionar las definiciones de agentes, definir el predeterminado y cambiar el activo. Alias: `/agents`.

No es el [Agent Dashboard](23-dashboard.md) multisesión en vivo (`/dashboard` / `Ctrl+\`).

### `/personas`

Crea, edita y elimina personas. Un subagente puede aplicar una persona para dar forma a su comportamiento.

---

## Uso

### `/usage`

Consulta el uso de la sesión. Alias: `/cost`.

```
/usage
```

Dentro de una sesión, esto abre el modal de uso con los totales de contexto y de tokens de esa sesión. Los totales abarcan la sesión desde que empezó: se incluyen los turnos anteriores a un `/resume` o de otro cliente, como Crok Desktop.

Su línea de coste es la que informó el proveedor cuando informa de una (xAI, OpenRouter). Todos los demás proveedores, planes de suscripción incluidos, se valoran al precio estándar de pago por uso de la API del modelo, y la línea dice `(estimated at standard API prices)`. Un modelo sin precio de API conocido deja el coste en `not available`.

La barra de estado muestra los mismos totales según cambian, junto al medidor de contexto: `↑1.2M ↓45K │ 83% cached │ 61 tok/s`. `↑` es cada token de prompt enviado en esta sesión y `↓` cada token generado; `cached` es la parte del prompt servida desde la caché del proveedor; `tok/s` es la velocidad de salida de la última respuesta. Mientras una respuesta se transmite, el recuento de salida y una velocidad marcada con `~` se estiman a partir del texto recibido, y las cifras del proveedor las sustituyen cuando termina la respuesta. Un terminal estrecho quita primero la velocidad y luego la tasa de caché. El modo minimal muestra las mismas cifras en la línea bajo el prompt, después del uso del contexto.

Para los totales persistidos de tokens y coste por turno de cualquier sesión local, usa `crok usage <session-id> [turn]` desde el shell. Consulta [Gestión de sesiones](17-sessions.md#the-crok-usage-subcommand).

Los comandos de cuenta de xAI (`/login`, `/logout`, `/privacy` y la facturación de `/usage manage`) no están disponibles; inicia sesión en un proveedor con `crok login <provider>` (`openai-codex`, `openrouter`, `anthropic`, `deepseek`, `meta`, `glm` o `glm-cn`) desde el shell. Consulta [Autenticación](02-authentication.md).

---

## Configuración e interfaz

### `/settings`

Abre el modal de ajustes para ver y cambiar la configuración de forma interactiva. Alias: `/config`, `/preferences`, `/prefs`.

### `/timestamps`

Activa o desactiva las marcas de tiempo de los mensajes.

### `/timeline`

Alterna el carril de línea de tiempo de turnos a un lado del historial. Solo en pantalla completa.

### `/expand`

Expande o contrae los bloques detallados de herramientas y de pensamiento en el modo minimal (solo en minimal; en pantalla completa, enfoca el historial con `Tab` y pulsa `→`/`←`).

### `/voice`

Alterna el dictado por voz en el prompt (`Ctrl+Space` o `F8`; `Esc` o `Enter` lo detienen, y `Enter` también envía). El comportamiento de captura (`toggle` o `hold` en terminales con protocolo Kitty) sigue `[ui] voice_capture_mode`. Se muestra cuando el modo de voz está activado.

### `/toggle-mouse-reporting`

Activa o desactiva la captura del ratón por el terminal para que puedas usar el copiar y pegar nativo del terminal con clic y arrastre sin salir de la sesión. Requiere `[ui] mouse_reporting_toggle = true` en `~/.crok/config.toml`.

---

## Skills como comandos de barra

Cualquier skill activado con `user-invocable: true` en el frontmatter de su SKILL.md aparece como un comando de barra. (Desactiva un skill con `/skills` y deja de anunciarse.) Así, un skill en `~/.crok/skills/commit/SKILL.md` se ejecuta como:

```
/commit fix typo in README
```

Los skills de los plugins funcionan igual. Cuando dos skills comparten nombre en distintos ámbitos, cualifícalo:

```
/local:commit      # Project-scoped skill
/user:commit       # User-scoped skill
```

Los comandos integrados siempre se quedan con el nombre sin cualificar. Llama «compact» a un skill y `/compact` sigue ejecutando el integrado; el skill sigue disponible como `/local:compact` (o `/acme:compact` para un plugin). Ambos aparecen en el menú de barra: el integrado lleva la etiqueta `built-in` y el skill la etiqueta `skill · local` / `skill · acme`.

---

## Autocompletado

El menú admite búsqueda aproximada: empieza a escribir tras `/` para filtrar. Cada entrada muestra el nombre del comando, su descripción, una pista de argumentos cuando los admite y su origen (integrado, ámbito del skill o nombre del plugin). Pulsa `Tab` o `Enter` para aceptar el comando resaltado.
