# Línea de estado

Una fila opcional en la parte inferior del pager (encima de la barra de atajos en pantalla completa, y bajo la fila de información del prompt en el modo minimal), desactivada por defecto. Muestra el contexto de la sesión en vivo, como el modelo, el uso de la ventana de contexto, el coste, el directorio y el git worktree, o la salida de cualquier script que configures. Actívala con `[ui.status_line]` en `~/.crok/config.toml`.

## Configuración

### Integrada

```toml
[ui.status_line]
type = "builtin"
items = ["cwd", "model", "context"]   # default when omitted
```

Esto muestra, por ejemplo, `grok-shell-status-line │ Grok 4.5 │ 12% ctx`. Los elementos aparecen en el orden en que los listas, y los largos se abrevian con `…`: el directorio y el nombre de la sesión a 40 columnas, el modelo a 30.

| Elemento | Muestra |
| --- | --- |
| `cwd` | Directorio actual (nombre base) |
| `model` | Nombre visible del modelo |
| `context` | Porcentaje de la ventana de contexto, en ámbar en el umbral de compactación automática o al 80 % cuando el agente no informa de ninguno |
| `cost` | Coste de la sesión, oculto por debajo de 0,005 $ para que nunca muestre un `$0.00` engañoso |
| `turn-timer` | Tiempo transcurrido del turno en curso, a partir del primer segundo |
| `session-name` | Nombre de la sesión, cuando está definido |

### Comando

Apunta `command` a un script. Crok le envía por tubería el [JSON](#available-data) por stdin y muestra su stdout. Un prefijo `~/` se expande a tu directorio personal.

```toml
[ui.status_line]
type = "command"
command = "~/.crok/statusline.sh"
```

Los nombres de los campos y su anidamiento siguen la convención habitual de las líneas de estado, así que un script portado suele necesitar una pequeña edición en lugar de una reescritura. No se envía nada que la tabla de abajo no liste.

### Desactivada

`type = "disabled"`, el valor por defecto, no muestra nada; `off`, `none` y `hidden` se aceptan como grafías de `disabled`.

### Opciones

| Clave | Tipo | Por defecto | Descripción |
| --- | --- | --- | --- |
| `type` | string | `disabled` | `builtin`, `command` o `disabled`. |
| `items` | array | `["cwd", "model", "context"]` | Segmentos integrados, en orden. |
| `command` | string | ninguno | Script para `type = "command"`. |
| `padding` | integer | `0` | Espaciado horizontal, en caracteres por lado, con un máximo de 16. Un padding tan ancho que no deje columnas reserva la fila pero no pinta nada en ella. |
| `refresh_interval` | integer | sin definir | Solo para filas `command`, en segundos, de 1 a 86.400. Vuelve a ejecutar el script con esta frecuencia aunque no haya cambiado nada, de modo que una sesión inactiva aún pueda mostrar un cambio (una página de incidencias, un estado de CI). Sin definir, la fila se mantiene dirigida por eventos. La ejecución que programa lleva `"trigger": "refresh_interval"`, y sus fallos conservan la última salida en lugar de pintar un error (consulta [Ejecuciones de actualización](#refresh-runs)). Un script que llama a la red debería preferir un intervalo más largo y leer una caché en las ejecuciones de `state`. |

## Cómo funciona

- **Actualización.** La fila se actualiza cuando cambia el estado de la sesión (inicio de sesión, fin de turno, un cambio de modelo o de esfuerzo, un movimiento de HEAD, una compactación, la conexión de un cliente) y de forma continua mientras se ejecuta un turno, no con un temporizador. Una sesión inactiva no vuelve a ejecutar tu script, así que un reloj en él no avanzará por sí solo, a menos que definas `refresh_interval`, que añade un temporizador además de todo lo anterior. Estas actualizaciones se agrupan con un retardo fijo de 300 ms, de modo que un turno muy ocupado no pueda ejecutar tu script en cada fotograma; un cambio que debe verse al instante (un redimensionado, una instantánea nueva, un cambio de agente) espera solo 100 ms. Una ejecución en curso nunca se cancela: el cambio siguiente espera a que termine. Crok lee `[ui.status_line]` al iniciar, así que los cambios en ella surten efecto en el siguiente arranque.
- **Salida.** Cada línea que imprimes se convierte en una línea de la fila, hasta cinco, y cada una se corta a 1024 caracteres, contando los propios escapes ANSI, de modo que una fila con muchos colores tiene menos espacio para el texto. Una terminal baja admite menos, descartando el sobrante por la parte inferior. Los colores ANSI se respetan; todos los demás escapes (movimiento del cursor, borrado de línea, sobrescritura con retorno de carro) se descartan. Los hipervínculos OSC 8 se respetan para destinos `http`, `https` y `mailto`, y cualquier otro destino se muestra como texto plano. El stdout que pase de 64 KiB se trunca y el script se detiene. Un script que termina con éxito y no imprime nada quita la fila en lugar de recurrir a los segmentos integrados, así que un script que imprime solo a veces desplaza la transcripción una línea cada vez que aparece y desaparece.
- **Tamaño.** Crok define `COLUMNS` y `LINES` con la fila que ocupa tu salida, no con la ventana: el padding del panel y tu `padding` ya están descontados. `tput` también informa de estos valores, ya que los lee cuando stdout no es una terminal. `LINES` es lo que la fila ocupa actualmente y no hasta dónde puede crecer, así que vale `1` hasta que imprimas más; el máximo es cinco digan lo que digan. Antes de que la fila se haya pintado una vez, y en un fotograma sin espacio para ella, el tamaño es el último con el que la fila se pintó, o 80x1 si nunca lo ha hecho.
- **Shell.** `command` es una línea de comandos de shell, así que `jq -r '…'` y las tuberías funcionan tal como se escriben; una ruta se ejecuta directamente cuando nombra un ejecutable, y mediante `sh -c` en caso contrario, que es lo que ejecuta un script cuya línea `#!` falta o es incorrecta. Entrecomilla una ruta que contenga espacios como harías en un prompt. Cada ejecución es un proceso nuevo, así que una edición del archivo del script se aplica en la ejecución siguiente.
- **El trabajo en segundo plano no sobrevive.** Todo lo que un script deje en ejecución se mata cuando termina la ejecución, por cualquier vía: una salida limpia, un timeout o demasiada salida. La ejecución termina cuando sale tu script, así que se pierde todo lo que imprima un trabajo en segundo plano después de eso.
- **Entorno.** Los scripts se ejecutan en el directorio de trabajo de la sesión, luego en la raíz del repositorio y luego en el propio del pager, el primero que sea una ruta local, con un timeout de 10 segundos, pasado el cual la fila muestra `[status line: timed out]`. `COLUMNS` y `LINES` describen la fila que ocupa el script, no la ventana. No se ejecuta ningún archivo rc del shell (`BASH_ENV` y `ENV` se vacían), y `GIT_OPTIONAL_LOCKS=0`. Los paginadores y editores se neutralizan igual que el resto de Crok los neutraliza, de modo que una llamada a `git` o `gh` dentro de tu script no se bloqueará esperando a uno.
- **Entrada.** La carga útil JSON se escribe en stdin con un salto de línea final, así que funcionan tanto `read -r line` como `input=$(cat)`.

## Ejecuciones de actualización

Define `refresh_interval` en una fila `command` y el script también se vuelve a ejecutar con un temporizador, de modo que una página de incidencias o un estado de CI pueda llegar a la fila mientras la sesión está inactiva:

```toml
[ui.status_line]
type = "command"
command = "~/.crok/statusline.sh"
refresh_interval = 300   # seconds
```

- **La carga útil dice por qué se ejecutó el script.** Una ejecución que responde al temporizador lleva `"trigger": "refresh_interval"` (un cambio de estado que llega mientras se debe un disparo del temporizador viaja en esa ejecución), y una ejecución sin disparo pendiente lleva `"trigger": "state"`. Accede a la red en `refresh_interval` y lee una caché en `state`, o un turno ocupado, que vuelve a ejecutar el script continuamente, se convierte en una avalancha de peticiones contra aquello a lo que llame el script.
- **La carga útil es la última que envió Crok.** Una ejecución del temporizador vuelve a ejecutar tu script con la carga útil del último cambio de estado, así que sus números de sesión (coste, contexto, tokens) son los de ese cambio, no los del disparo. Solo es reciente lo que tu script obtiene por sí mismo.
- **Los fallos de actualización conservan la última salida.** Una vez que tu script ha respondido (ha impreso una fila, o deliberadamente nada), una ejecución del temporizador que falla o agota el tiempo deja la fila exactamente como estaba, ya sea la última salida o un fallo que una ejecución de estado ya había pintado, y escribe el fallo en `~/.crok/logs/unified.jsonl`, de modo que un endpoint inestable no pinte un error sobre una noche tranquila. Tres fallos de actualización consecutivos significan que el propio script está roto, y entonces el error sí se muestra; un fallo de actualización antes de que el script haya respondido nada (una sesión nueva, o justo después de cambiar de agente) también se pinta de inmediato, ya que no hay nada que conservar. Una ejecución provocada por el estado de la sesión sigue informando de su fallo de inmediato, como siempre.
- **Los disparos perdidos se fusionan.** Mientras la fila está oculta (una vista de subagente a pantalla completa, la pantalla de bienvenida) o una ejecución ya ocupa la plaza, el disparo espera y a la fila se le debe una ejecución para cuando pueda tenerla; nunca una ráfaga por los disparos que se saltó una suspensión o un turno largo. El temporizador mantiene su cadencia sea cual sea el tiempo de ejecución de tu script: un disparo que vence mientras una ejecución sigue en marcha pasa a la ejecución siguiente en lugar de apilarse detrás de ella.
- **El temporizador pertenece al modo que ejecuta un script.** `refresh_interval` bajo `builtin` no programa nada y se informa mediante `crok inspect`; bajo `disabled` queda desactivado junto con todo lo demás.

## Datos disponibles

Si portas un script, lee esto con atención. `workspace.repo_root` es la raíz del repositorio, y no existe `project_dir`, un nombre que se usa en otros lugares para un directorio de lanzamiento. `context_window.session_usage` y los recuentos de tokens `session_*` son acumulativos para la sesión, no los de una llamada, mientras que la ventana en vivo es `context_window.context_tokens`. No hay una lista de directorios de sesión adicionales, porque Crok no los tiene. `transcript_path` nombra el propio flujo de actualizaciones de Crok y no una transcripción en el formato de otra herramienta, y `prompt_id` solo está presente mientras se ejecuta un turno. En cada caso, un script portado no lee nada en lugar de una respuesta equivocada, así que protege los que uses.

No se envía nada fuera de la tabla de abajo. Un script portado que lea recuentos de líneas que cambió el agente, un resumen de límites de tasa, un modo de editor, un indicador de razonamiento o de modo rápido, un estilo de salida, una pull request, directorios de sesión adicionales o el directorio desde el que se creó un worktree los encontrará ausentes: cada uno es una función que Crok no tiene o un número que no puede obtener con honestidad.

| Campo | Descripción |
| --- | --- |
| `cwd`, `session_id` | Directorio de trabajo e id único de la sesión |
| `session_name` | El nombre de la pestaña de la sesión, rellenado por el cliente. Presente en el stdin de `command`, ausente de la notificación `SessionStatus` |
| `prompt_id` | UUID del prompt que se está procesando. Presente solo durante un turno |
| `transcript_path` | Ruta al `updates.jsonl` de la sesión. El archivo es el propio flujo de actualizaciones de Crok, así que un script que analice el formato de transcripción de otra herramienta no lo leerá |
| `model.id`, `model.display_name` | Identificador del modelo y nombre visible. Se omite cuando el agente no puede leer el modelo de la sesión |
| `workspace.current_dir` | Directorio actual |
| `workspace.repo_root` | La raíz del repositorio, ausente fuera de uno. No es `project_dir`, un nombre que se usa en otros lugares para un directorio de lanzamiento |
| `workspace.branch` | Rama con checkout, en cualquier repo. Ausente con un HEAD desacoplado |
| `workspace.git_worktree` | Nombre del worktree, dentro de un worktree enlazado |
| `workspace.repo.{host,owner,name}` | Se obtiene del remoto `origin`, dentro de un repo git. `owner` se omite en un remoto sin segmento de propietario |
| `schema_version` | Revisión de la forma de la carga útil. Añadir un campo nunca la incrementa; eliminar uno o cambiarle el tipo sí. Compárala con `>=`, y bifurca según ella y no según `version` |
| `version` | Versión de Crok, para mostrar |
| `cost.total_duration_ms` | Milisegundos desde que este proceso se conectó a la sesión. Una sesión reanudada cuenta desde la reanudación, igual que su coste |
| `cost.total_cost_usd`, `cost.total_api_duration_ms` | Coste de la sesión y milisegundos de espera de la API. El coste está ausente hasta que algo en la sesión lleva un precio, y también cuando el libro de uso es ilegible, así que trata un coste ausente como desconocido y no como cero |
| `context_window.context_window_size` | Tamaño máximo del contexto, en tokens. Se omite hasta que se conoce la ventana del modelo |
| `context_window.context_tokens` | Tokens que ocupa la conversación ahora mismo, contando solo la entrada, así que baja tras una compactación. Se omite cuando el agente no puede leer el recuento, de modo que `0` siempre significa un contexto vacío |
| `context_window.session_input_tokens`, `.session_output_tokens` | Facturados en toda la sesión, así que solo crecen. Se nombran por la sesión porque eso es lo que cuentan: `total_*` se usa en otros lugares para lo que hay en la ventana ahora mismo, que aquí es `context_tokens`. Dividirlos por `context_window_size` pasa del 100 % y sigue subiendo. Se omiten cuando el libro de uso es ilegible |
| `context_window.used_percentage`, `.remaining_percentage` | Cuán llena está la ventana ahora mismo, en números enteros de 0 a 100. Se omiten junto con `context_window_size` o `context_tokens`, ya que un porcentaje de una ventana desconocida no es un número |
| `context_window.session_usage.{input_tokens,output_tokens,cache_creation_input_tokens,cache_read_input_tokens}` | `input_tokens`, `cache_creation_input_tokens` y `cache_read_input_tokens`, que suman `session_input_tokens`, además de `output_tokens`. Acumulativo para la sesión, no el de un turno. Ausente antes de la primera llamada |
| `context_window.auto_compact_threshold_percent` | Dónde se compacta automáticamente la sesión. Se omite cuando el agente no informó de ninguno |
| `effort.level` | Esfuerzo de razonamiento, cuando el modelo lo admite |
| `turn.started_at_ms` | Milisegundos Unix en que empezó el turno en curso, ausente entre turnos. Réstalo de tu propio reloj para obtener un tiempo transcurrido |
| `worktree.{name,path,branch,main_worktree_root}` | Worktree activo, dentro de un worktree enlazado. `name` se omite en un worktree situado en una raíz del sistema de archivos, y `main_worktree_root` es de donde se ramificó el worktree |
| `trigger` | Por qué se invocó esta ejecución: `refresh_interval` para una ejecución que pidió el temporizador, `state` en caso contrario. Presente en el stdin de una fila de comando, ausente de la notificación `SessionStatus`, que describe la sesión y no una ejecución |

Los campos que Crok no puede obtener se omiten en lugar de enviarse como marcadores de posición, de modo que la fila nunca muestra un valor inventado. Protégelos siempre: `jq -r` imprime el texto literal `null` para una clave ausente, así que escribe `// 0` o `// "?"` en jq, y `?.` en JavaScript.

## Ejemplo

Guarda un script (por ejemplo `~/.crok/statusline.sh`), hazlo ejecutable con `chmod +x` y defínelo como `command`. Este usa [`jq`](https://jqlang.org/); Python y Node.js analizan JSON de forma nativa. La carga útil no lleva un recuento de archivos modificados, así que el script llama a `git` para eso.

```bash
#!/bin/bash
input=$(cat)
DIR=$(echo "$input" | jq -r '.workspace.current_dir')
MODEL=$(echo "$input" | jq -r '.model.display_name // "?"')
PCT=$(echo "$input" | jq -r '.context_window.used_percentage // 0')
BRANCH=$(echo "$input" | jq -r '.workspace.branch // "detached"')
DIRTY=$(git diff --numstat 2>/dev/null | wc -l | tr -d ' ')
printf '%b\n' "${DIR##*/} │ $MODEL │ ${PCT}% ctx │ \033[32m$BRANCH\033[0m ~$DIRTY"
```

## Consejos

- Prueba con una entrada simulada: `echo '{"session_id":"t","workspace":{"current_dir":"/tmp/demo"},"model":{"display_name":"Grok 4.5"},"context_window":{"used_percentage":25}}' | ./statusline.sh`
- Guarda en caché los comandos lentos como `git status` en un archivo temporal con clave `session_id`, actualizado cada pocos segundos. `session_id` es estable por sesión y único entre sesiones.
- Usa `printf '%b'` en lugar de `echo -e` para obtener escapes fiables.

## Solución de problemas

- **No se muestra nada.** Crok lee `[ui.status_line]` al iniciar, así que reinícialo tras editar `config.toml`. Basta con reiniciar: cuando se conecta el cliente nuevo, el agente activa la fila para una sesión que sigue en ejecución. La fila solo se renderiza cuando la vista del agente está activa, así que no en la pantalla de bienvenida ni mientras hay una vista de subagente abierta a pantalla completa. Comprueba que `type` no sea `disabled` y que un script de comando sea ejecutable y escriba en stdout.
- **Un mensaje en la fila.** Una fila que empieza por `[ui.status_line]` significa que Crok no pudo usar esa sección tal como está escrita: o bien nombra la clave que no pudo leer, o bien nombra lo que el modo que elegiste todavía necesita. `crok inspect` lista los mismos problemas, incluidas las claves que esta versión no conoce, y es donde conviene mirar cuando la fila está desactivada. Todo lo que pudo leer se sigue aplicando, y Crok deja la sección como la escribiste en lugar de reescribir una que no puede leer. Definir `type = "disabled"` elimina la fila y el mensaje.
- **Una fila en blanco que nunca se llena.** El agente no está enviando actualizaciones de estado, lo que normalmente significa un proceso `crok` o líder más antiguo que este cliente. Reinicia el líder o actualiza Crok.
- **Solo tu propia configuración puede definir esto.** Una fila `command` ejecuta un programa, así que se lee de tu `~/.crok/config.toml` y de la configuración que gestiona tu administrador. Un repositorio no puede definir una: un `.grok/config.toml` local del repo se lee solo para los servidores MCP, y `[ui.status_line]` no está entre las claves que puede aportar ninguna capa de ámbito de proyecto, así que clonar un repo no puede hacer que Crok ejecute su script.
- **Una configuración enviada no tuvo efecto.** `[ui.status_line]` se elimina de los parches de campaña y de anulación de versión, porque una línea de estado puede nombrar un comando que tu máquina ejecutaría. Defínela en tu propio `config.toml`.
- **Errores.** Todo lo que imprime tu script se muestra, incluso cuando sale con un código distinto de cero, así que `printf …; [[ -n $dirty ]]` se comporta como esperarías. Un script que no imprime nada y falla muestra `[status line: exit N]`, y eso se queda hasta que la siguiente ejecución tenga éxito (para una ejecución provocada por el estado de la sesión, que informa de su fallo de inmediato; el fallo de una ejecución del temporizador conserva en su lugar la última salida, consulta [Ejecuciones de actualización](#refresh-runs)). El stderr de tu script nunca se pinta, así que un `echo` de depuración no perturbará la fila; ejecuta Crok con `--debug` para leerlo. Un script que Crok no pudo iniciar en absoluto muestra `[status line: could not start the script: …]`, que es lo que produce un archivo sin el bit de ejecución, y uno que mata el sistema muestra `[status line: killed by signal]`. Una línea `#!` que nombra un intérprete inexistente se reintenta bajo `sh`, así que muestra un código de salida.
