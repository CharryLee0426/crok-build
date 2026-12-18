# Explorador de trazas de agentes

Usa `/trace` en una sesión, o `crok trace view` desde un shell, para inspeccionar cómo se
ejecutó un agente: sus prompts y el razonamiento registrado, las llamadas a herramientas y sus resultados, los
límites de los turnos, los fallos, el uso y la configuración guardada. Las vistas de terminal y HTML
leen la misma instantánea local.

`/trace` abre el explorador sobre la conversación actual (solo en el modo de pantalla completa).
`r` toma una instantánea nueva de una sesión que sigue en ejecución; `Esc` o `q` vuelve
a la conversación.

```sh
# Open a saved session in the terminal explorer.
crok trace view <session-id>

# Inspect a session directory or an exported trace bundle.
crok trace view ~/.crok/sessions/<encoded-cwd>/<session-id>
crok trace view ./session.tar.gz

# Generate a portable HTML report and open it in a browser.
crok trace view <session-id> --html --open
crok trace view ./session.tar.gz --format html -o trace.html

# Export the normalized data for your own analysis.
crok trace view ./updates.jsonl --format json -o trace.json
crok trace view <session-id> --format json -o -
```

`--format` acepta `tui` (por defecto), `html` y `json`. `--html` es una abreviatura
de `--format html`. Sin `-o`, los archivos HTML y JSON se guardan en
`$CROK_HOME/trace-exports/` (normalmente `~/.crok/trace-exports/`). `--open` está
disponible para los archivos HTML. La inspección en terminal requiere un terminal interactivo;
usa HTML o JSON en CI y en shells con la salida redirigida.

## Leer una traza

Ambas vistas se abren sobre la transcripción registrada: el prompt del sistema, los prompts del usuario y
el contexto inyectado, el razonamiento, las respuestas del asistente y las llamadas a herramientas con sus resultados.
Los fragmentos de streaming, los cambios de fase y otros registros del ciclo de vida se dejan fuera de esta
lista. Pulsa `v` (o elige **All records** en HTML) para explorar todos los registros sin procesar,
incluidos esos. Al seleccionar una entrada de la transcripción se muestra su contenido, la entrada y
salida de la herramienta en las llamadas a herramientas, y los registros sin procesar a partir de los que se construyó.

Sobre la lista, la línea de tiempo tiene un carril para cada uno de **System**, **User**,
**Reasoning**, **Assistant** y **Tools**, y cada tipo tiene su propio color. Una barra
empieza cuando empezó la entrada y es tan ancha como su tiempo de ejecución registrado:

- Una barra de razonamiento o de asistente abarca la llamada al modelo que la produjo. Su parte inicial
  más clara es la espera del primer token.
- Una barra de herramienta abarca el tiempo de ejecución registrado de la herramienta, sin contar ninguna espera
  de permiso.
- Los prompts y el contexto son instantes, dibujados como marcadores finos.
- Las llamadas a herramientas en paralelo se apilan en filas adicionales del carril Tools.
- Los límites de los turnos están marcados. Por defecto, el tiempo inactivo de más de dos segundos
  entre actividades registradas (por ejemplo, mientras lees una respuesta) se elimina y
  se muestra como una línea discontinua. Cambia a **Wall clock** (`w` en el terminal) para dibujar
  el tiempo real transcurrido.

Haz zoom con la rueda del ratón, arrastra para desplazarte y haz doble clic para restablecer en HTML. En el
terminal, usa `+`, `-` y `0`; la línea de tiempo ampliada sigue a la entrada seleccionada.
Haz clic en una barra para seleccionar su entrada.

La vista de artefactos conserva el contexto disponible, como el prompt del sistema,
las definiciones de herramientas, el contexto del prompt, los metadatos de la sesión, el uso y los metadatos de subagentes.
Inspeccionar este contexto ayuda a explicar qué instrucciones y herramientas tenía
disponibles el modelo. Los metadatos de subagentes describen las relaciones registradas; las sesiones hijas
separadas se pueden abrir por su propio ID de sesión.

En HTML, selecciona una entrada para abrir su inspector: las entradas de herramientas tienen las pestañas Input, Output y
Raw, y las demás entradas tienen Content y Raw. **Session details** contiene
el uso, los resúmenes de turnos, las notas de grabación y todos los archivos guardados. Las trazas grandes se
paginan sin descartar registros de la búsqueda ni de la exportación.

La página incluye sus datos y recursos, funciona sin conexión y se adapta a pantallas estrechas.
Su línea de tiempo y su libro de registro siguen el
[visor de trayectorias de DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness/tree/master/packages/client/ui-trajectory).
Pulsa `/` para buscar, `j` / `k` o las flechas para inspeccionar entradas adyacentes, `v` para
alternar entre la transcripción y todos los registros, `e` para buscar el siguiente error y
`Esc` para cerrar el inspector o borrar los filtros. Las pistas de teclado están disponibles en ambas
vistas.

Controles del terminal:

| Tecla | Acción |
| --- | --- |
| `↑` / `↓`, `j` / `k` | Moverse en el panel con el foco |
| `Tab` / `Enter` | Alternar entre la lista y los detalles |
| `1`–`5` | Resumen, detalle, E/S de herramientas, JSON sin procesar, artefactos |
| `v` | Alternar entre la transcripción y todos los registros sin procesar |
| `+` / `-` / `0` | Ampliar / reducir / restablecer el zoom de la línea de tiempo |
| `w` | Alternar la línea de tiempo entre tiempo activo y reloj de pared |
| `/` | Buscar en el texto de las entradas, la E/S de herramientas y los campos sin procesar |
| `f` | Recorrer los tipos de entrada |
| `t` | Filtrar por el turno seleccionado |
| `[` / `]` | Turno anterior / siguiente |
| `e` | Saltar al siguiente error |
| `J` / `K`, `PgUp` / `PgDn` | Desplazar los detalles / avanzar por páginas en el panel con el foco |
| `Esc` | Borrar la búsqueda y los filtros; cerrar cuando no hay ninguno definido |
| `r` | Tomar una instantánea nueva (solo `/trace`) |
| `?` | Mostrar la ayuda |
| `q` / `Ctrl-C` | Salir (`Ctrl-C` solo en `crok trace view`) |

En terminales estrechos, `Tab` alterna entre los dos paneles a todo el ancho. Los terminales
de menos de 24 filas ocultan los carriles de la línea de tiempo.

## Qué te puede decir la información

El visor presenta información registrada. No recupera el razonamiento del modelo que no se registró,
ni deduce un paso de ejecución oculto, ni trata un recuento de tokens ausente como cero.
El archivo de transcripción (`chat_history.jsonl`) no tiene marcas de tiempo, así que las entradas se sitúan
usando el registro de eventos (`events.jsonl`) y las actualizaciones del cliente (`updates.jsonl`): por número
de turno, orden de llamadas al modelo e ID de llamada a herramienta. Una entrada que no se puede emparejar se queda
en la lista y no se dibuja en la línea de tiempo. Cuando la compactación ha reemplazado la
transcripción por un resumen, la transcripción se reconstruye a partir de las actualizaciones del cliente, que
omiten el contexto que el harness inyectó antes de la compactación.
Distintos flujos pueden tener distinta cobertura de marcas de tiempo. El informe señala
los tiempos ausentes, los registros malformados, los datos incompletos y el orden incierto entre flujos.
Se conserva el orden del flujo cuando no hay marcas de tiempo. Las mediciones de duración
proceden de las marcas de tiempo o los campos de duración registrados, no de la
posición de una fila en la línea de tiempo.

Esto es una instantánea, no un seguimiento en vivo. Vuelve a abrir o a generar el informe para incluir
eventos nuevos de una sesión en ejecución. Los registros originales siguen disponibles para
su inspección aunque el visor no conozca un tipo de evento.

El lector acepta hasta 256 MiB por archivo de texto, 512 MiB de contenido seleccionado,
1 GiB de datos de archivo descomprimidos y 500 000 eventos. Los archivos demasiado grandes se
indican en las notas de grabación; los archivos comprimidos o colecciones de eventos demasiado grandes producen
un error. Los enlaces simbólicos se omiten, los archivos comprimidos se leen sin extraerlos y los adjuntos
binarios siguen siendo referencias en los registros sin procesar. Los puntos de control de la compactación aparecen
como artefactos históricos, no como eventos en vivo adicionales.

## Exportar y compartir

Ver una traza no autentica, no contacta con el proveedor del modelo ni sube
el contenido de la sesión. Las exportaciones de trazas existentes siguen funcionando:

```sh
crok trace <session-id> --local -o session.tar.gz
crok trace <session-id> --local --json
```

HTML y JSON contienen los prompts registrados, el código fuente, los argumentos de herramientas, las salidas
y otros datos de la sesión. Revisa el contenido antes de compartirlo. Los archivos de informe nuevos se
crean con permisos solo para el propietario en Unix. El visor nunca ejecuta las llamadas a herramientas registradas
ni trata el texto de la traza como HTML.
