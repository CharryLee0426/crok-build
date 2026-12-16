# Tareas en segundo plano y monitorización

Crok ejecuta procesos de larga duración sin bloquear la conversación. Este documento cubre los comandos en segundo plano, el comando `/loop`, la herramienta `monitor` y el planificador.

---

## Comandos en segundo plano

Define `background: true` en la herramienta `run_terminal_command` para ejecutar un comando en segundo plano. Devuelve de inmediato un ID de tarea; recupera la salida con `get_command_or_subagent_output`.

### Cómo funciona

1. El agente llama a `run_terminal_command` con `background: true`.
2. El comando se inicia en segundo plano.
3. El agente recibe un `task_id` para consultarlo después.
4. Cuando el comando termina, aparece una notificación en la conversación.

### Obtener la salida

Usa `get_command_or_subagent_output` para consultar un comando o subagente en segundo plano. Pasa `task_ids` como una lista (un ID es un array de un elemento; máximo 20):

- Omite `timeout_ms`, o pasa `0`, para una instantánea sin bloqueo.
- Un `timeout_ms` positivo espera a que termine. Con varios ID, espera hasta que **todos** terminen.

Un `timeout_ms` positivo se limita a **1 hora** (`3600000` ms). Los hosts con un plazo de transporte más corto definen `CROK_MAX_WAIT_BLOCK_MS` (milisegundos simples; los valores que no se pueden interpretar mantienen el valor por defecto).

Si la espera termina mientras el hijo sigue en ejecución, déjalo en paz: no lo mates ni le digas que pare. Al terminar, despierta al padre automáticamente. Vuelve a consultar solo si necesitas otra instantánea.

### Matar tareas en segundo plano

Usa `kill_command_or_subagent(task_id)` para terminar una tarea o subagente en segundo plano en ejecución. La herramienta envía SIGTERM y luego SIGKILL a los procesos de shell, y envía Cancel y Shutdown a los subagentes. Informa de éxito si la tarea se mató o ya había terminado.

### Casos de uso habituales

- **Servidores de desarrollo**: inicia un servidor de desarrollo y sigue programando
- **Suites de pruebas**: ejecuta las pruebas en segundo plano mientras trabajas en las correcciones
- **Procesos de compilación**: inicia una compilación y consulta los resultados más tarde
- **Compilaciones largas**: inicia una compilación y continúa con otras tareas

---

## Enviar una tarea en ejecución a segundo plano

En la TUI interactiva, pulsa `Ctrl+B` para enviar a segundo plano el comando en primer plano que se está ejecutando. Es el único atajo para pasar a segundo plano, aunque enviar un mensaje nuevo a mitad de un comando también lo pasa a segundo plano en lugar de matarlo. Hazlo cuando:

- Un comando tarda más de lo esperado.
- Quieres preguntarle al agente otra cosa mientras un comando se ejecuta.
- Te das cuenta de que un proceso es de larga duración una vez iniciado.

La tarea sigue ejecutándose y recibes una notificación cuando termina.

---

## El comando /loop

`/loop` ejecuta un prompt a intervalos recurrentes. Es útil para tareas de sondeo, comprobaciones periódicas y monitorización continua.

### Sintaxis

```
/loop [interval] <prompt>
```

El formato del intervalo admite:

| Formato | Ejemplo | Descripción        |
| ------ | ------- | ------------------ |
| `Ns`   | `60s`   | Cada N segundos (mínimo 60) |
| `Nm`   | `5m`    | Cada N minutos    |
| `Nh`   | `2h`    | Cada N horas      |
| `Nd`   | `1d`    | Cada N días       |

### Ejemplos

```
/loop 5m Check if the test suite passes and report any failures
/loop 2h Summarize new commits since the last check
/loop 60s Check if the dev server at localhost:3000 is responding
```

### Comportamiento

- El prompt se dispara de inmediato al crearse y luego se repite en el intervalo indicado
- Cada disparo se ejecuta en un subagente desacoplado en segundo plano, no como un turno de tu conversación. El disparo no puede ver la conversación, así que el prompt guardado debe valerse por sí solo; solo vuelve su resultado
- Las tareas recurrentes caducan automáticamente a los 7 días
- Puede haber como máximo 50 tareas programadas activas a la vez

---

## La herramienta monitor

La herramienta `monitor` transmite eventos de un script de larga duración. Cada línea de salida se convierte en una notificación en la conversación. La herramienta `monitor` es la contrapartida en streaming de `/loop`: usa `/loop` para comprobaciones periódicas y `monitor` para flujos de eventos en tiempo real.

### Cómo funciona

1. Proporcionas un comando de shell (`command`) y una `description` breve que aparece en cada notificación.
2. Crok combina la stdout y la stderr del comando en un único archivo de salida.
3. Cada línea nueva de ese archivo se convierte en una notificación entregada a la conversación.
4. El monitor se ejecuta hasta que el comando termina o tú lo detienes.

### Pautas para los scripts

- **Usa siempre `grep --line-buffered` en las tuberías.** Sin él, el almacenamiento en búfer de la tubería retrasa los eventos durante minutos.
- **Gestiona los fallos transitorios en los bucles de sondeo** (`curl ... || true`). Una solicitud fallida no debería detener el monitor.
- **Usa filtros selectivos.** Cada línea se convierte en un mensaje, así que nunca canalices registros sin filtrar.
- **Ajusta los intervalos de sondeo a la fuente.** Usa 30 segundos o más para las API remotas, para respetar los límites de tasa, y de 0,5 a 1 segundo para las comprobaciones locales.
- **Tanto stdout como stderr generan eventos.** Redirige la salida que no quieras como eventos (por ejemplo, añade `2>/dev/null`) o fíltrala.

### Ejemplos

```bash
# Watch for errors in a log file
tail -f /var/log/app.log | grep --line-buffered "ERROR"

# Monitor file changes in a directory
inotifywait -m --format '%e %f' /watched/dir

# Poll GitHub for new PR comments
last=$(date -u +%Y-%m-%dT%H:%M:%SZ)
while true; do
  now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  gh api "repos/owner/repo/issues/123/comments?since=$last" \
    --jq '.[] | "\(.user.login): \(.body)"'
  last=$now; sleep 30
done
```

### Monitores persistentes

Define `persistent: true` para los monitores que deben ejecutarse durante toda la vida de la sesión:

- Monitorización de PR
- Seguimiento de registros
- Vigilancia del estado de CI

Detén los monitores persistentes con `kill_command_or_subagent(task_id)`.

### Control de volumen

Si un monitor produce demasiados eventos, Crok lo detiene automáticamente. Cuando esto ocurre, reinicia el monitor con un filtro más estricto. Prefiere `grep --line-buffered`, `awk` o un script envoltorio que emita solo los eventos que te interesan.

---

## El planificador

El planificador ofrece una API de más bajo nivel para crear tareas recurrentes. `/loop` es un envoltorio de conveniencia sobre el planificador.

### scheduler_create

Crea una tarea programada:

| Parámetro        | Descripción                                              |
| ---------------- | -------------------------------------------------------- |
| `interval`       | Cada cuánto se ejecuta: `"5m"`, `"2h"`, `"1d"`, `"60s"`       |
| `prompt`         | El texto del prompt que se ejecuta en cada disparo                  |
| `fire_immediately`| Dispara al crearse además del intervalo (por defecto: `false`) |
| `recurring`      | Se repite (por defecto: `true`) o se dispara una vez (`false`)          |
| `durable`        | Persiste entre sesiones (por defecto: `false`)               |

Cada disparo se ejecuta en un subagente desacoplado en segundo plano; no hay ninguna opción para ejecutar uno como un turno de la conversación.

### scheduler_list

Lista todas las tareas programadas activas con sus ID, prompts, intervalos y próximos momentos de disparo.

### scheduler_delete

Cancela una tarea programada por ID. Devuelve éxito si la tarea se encontró y se eliminó.

---

## El panel de tareas

En la TUI interactiva, pulsa `Ctrl+G` para alternar el panel de tareas. Este panel lista, en una sola vista:

- Los subagentes en ejecución y su progreso
- Las tareas en segundo plano activas y su estado
- Las tareas de monitor y de `/loop`, cada una con una insignia de contador de líneas en vivo
- El ID de tarea de cada entrada

Para alternar en su lugar la cola de prompts, pulsa `Ctrl+;`.

---

## La línea de estado «sigue en ejecución»

Siempre que haya trabajo en segundo plano en ejecución mientras el agente parece inactivo (entre turnos, o mientras un turno está bloqueado en una espera que el usuario puede interrumpir), aparece una línea de estado persistente sobre el prompt:

```
◎ 1 command · 2 monitors · 1 loop · 1 subagent still running
```

Cuenta los comandos en segundo plano, los monitores, las tareas `/loop` programadas y los subagentes en segundo plano en ejecución, y se actualiza en vivo conforme cada uno termina. Cualquiera de ellos puede despertar al agente para un turno nuevo (los comandos y subagentes al terminar, los monitores con eventos, los bucles con su temporizador), así que el aviso permanece hasta que no queda nada. Los recuentos en ejecución viven solo en esta línea de estado: las finalizaciones llegan a la transcripción como una única etiqueta «Task completed», y los marcadores «Worked for» siguen siendo simples; la transcripción nunca repite ni reformula los recuentos en ejecución.

Mientras un turno espera trabajo en segundo plano (bloqueado en `get_command_or_subagent_output`), la línea de estado añade una pista de que escribir toma el control de inmediato:

```
◎ 1 command still running · send a message to interrupt
```

La misma pista aparece como `◎ waiting · send a message to interrupt` cuando el agente espera algo sin contador en vivo (una pausa con sleep, o trabajo que ya terminó). Enviar un mensaje interrumpe la espera y ejecuta tu mensaje de inmediato. La transcripción conserva su forma habitual en todo momento: un marcador «Worked for» cuando el turno termina. Cuando una finalización despierta al agente y este responde, esa respuesta recibe su propio marcador «Worked for»; un despertar que el agente atiende en silencio no deja rastro en la transcripción, salvo que falle, en cuyo caso aparece una línea «Turn failed» incluso para un despertar silencioso, de modo que una instrucción permanente nunca deja de ejecutarse de forma invisible.

---

## Casos de uso y patrones

### Servidor de desarrollo y programación

Inicia un servidor de desarrollo en segundo plano y sigue programando:

```
Start the dev server with `npm run dev` in the background, then implement the login form.
```

El agente ejecuta el servidor de desarrollo con `background: true` y sigue escribiendo código. Cuando el servidor arranca, ves una notificación.

### Monitorización continua de pruebas

```
/loop 5m Run the test suite and report any new failures since the last run
```

Cada 5 minutos, el agente ejecuta las pruebas e informa solo de los fallos nuevos.

### Monitorización de registros

Usa `monitor` para vigilar eventos concretos:

```
Monitor the application log for ERROR and WARN entries. Use:
tail -f /var/log/app.log | grep --line-buffered -E "ERROR|WARN"
```

Cada error o advertencia aparece como una notificación en la conversación.

### Vigilancia de un pipeline de CI

```
/loop 2m Check the status of the GitHub Actions run for this PR. Report when it completes.
```

---

## Buenas prácticas

- **Usa `background` para comandos largos de una sola vez** (compilaciones, suites de pruebas, arranques de servidores)
- **Usa `/loop` para comprobaciones periódicas** (estado de CI, ejecuciones de pruebas, comprobaciones de salud)
- **Usa `monitor` para flujos de eventos en tiempo real** (seguimiento de registros, vigilancia de archivos)
- **Usa `scheduler_create` con `recurring: false`** para tareas diferidas de una sola vez
- **Mantén estrictos los filtros del monitor**: prefiere `grep --line-buffered` a los flujos de registros sin filtrar
- **No uses bucles con sleep** en comandos normales para sondear: usa en su lugar `get_command_or_subagent_output` con `timeout_ms`
- **Define intervalos de sondeo razonables**: 30 s o más para las API remotas para evitar los límites de tasa, más cortos para las comprobaciones locales
