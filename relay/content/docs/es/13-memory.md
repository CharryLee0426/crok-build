# Memoria entre sesiones

La memoria permite a Crok recordar hechos, decisiones y patrones de sesiones anteriores. Crok indexa la información que guardas y la busca automáticamente, de modo que una sesión nueva puede reutilizar el contexto relevante.

---

## ¿Qué es la memoria?

Sin memoria, cada sesión de Crok empieza de cero: el modelo no sabe nada de las sesiones anteriores. Cuando activas la memoria, Crok puede:

- Recordar las convenciones del proyecto que explicaste antes.
- Reutilizar los pasos de depuración que funcionaron.
- Llevar las decisiones de arquitectura de una sesión a otra.
- Evitar volver a preguntar lo que ya tiene respondido.

La memoria es experimental y está desactivada por defecto.

### Cómo se organiza la memoria

La memoria tiene dos ámbitos. La memoria global guarda hechos que se aplican a todos
tus proyectos; la memoria del workspace guarda hechos sobre un repositorio. Los clones y
los worktrees del mismo repositorio comparten un único ámbito de workspace.

Cada ámbito guarda su conocimiento como archivos Markdown normales. `topics/` contiene
notas curadas, un archivo por tema, y es lo que Crok lee al inicio de una
sesión. Los hechos nuevos capturados después de cada turno, incluido un turno que detienes antes de que
termine, quedan como pequeñas observaciones que una pasada de consolidación posterior (`/dream`)
integra en los temas. Un índice generado y acotado
de ambos ámbitos se inyecta en el contexto del modelo una vez por sesión para que
pueda decidir qué temas abrir.

Las notas que registraste con versiones anteriores de Crok Build se trasladan
automáticamente la primera vez que se abre un workspace tras actualizar: cada sección
de las notas anteriores se convierte en un tema, y las secciones cuyo nombre ya coincide con un
tema se añaden a él bajo un encabezado «From earlier sessions». Los archivos anteriores
se dejan en su sitio sin cambios.

La telemetría de producto de la memoria contiene solo enumeraciones fijas, booleanos, recuentos y
duraciones. Nunca incluye prompts, afirmaciones, nombres de temas, palabras clave,
rutas, salidas del modelo ni errores de texto libre.

---

## Activar la memoria

### Configuración (persistente)

```toml
# ~/.crok/config.toml
[memory]
enabled = true
```

### Variable de entorno

```bash
export CROK_MEMORY=1
crok
```

### Desactivación forzada

Para desactivar la memoria en el proceso aunque el TOML o los ajustes remotos la activen:

```bash
export CROK_MEMORY=0
```

### Interruptor a mitad de sesión

Activa o desactiva la memoria durante una sesión sin reiniciar: abre `/memory`
y pulsa `t`.

El interruptor es de ámbito de sesión: no se guarda en `config.toml`, y funciona en ambos sentidos: una sesión que empezó con `[memory] enabled = true` puede desactivar la memoria, y una sesión que empezó con `[memory] enabled = false` puede activarla. Las sesiones nuevas vuelven a seguir `config.toml`. Al desactivarla se pierde el acceso a las herramientas de memoria y a las instrucciones de memoria del prompt del sistema, pero los archivos existentes se conservan en el disco. Al activarla se reinicializa el almacenamiento de memoria, se registran las herramientas de memoria, se restauran las instrucciones de memoria y se inyecta el índice de memoria en el siguiente turno. Activar la memoria espera a que termine cualquier turno en curso.

El interruptor no puede anular la desactivación forzada de todo el proceso (`--no-memory` o `CROK_MEMORY=0`); estas ocultan `/memory` durante toda la sesión.

### Orden de prioridad

1. Una desactivación forzada de todo el proceso (la opción de compatibilidad `--no-memory` o
   `CROK_MEMORY=0`) apaga la memoria.
2. Un `[memory] enabled = false` explícito en el TOML efectivo apaga la memoria,
   incluso lo que activaran los ajustes remotos gestionados. El interruptor `t` de `/memory`
   aún puede activarla en la sesión actual.
3. En cualquier otro caso, la memoria se activa con `CROK_MEMORY=1`, `[memory] enabled = true`
   o un ajuste remoto gestionado.

Los controles de despliegue escalonado y de interruptor de emergencia para operadores están documentados en las
notas internas de refuerzo, no aquí.

---

## Cómo se almacena la memoria

Cuando v2 está activada (`[memory_v2] enabled`), cada ámbito guarda Markdown bajo `~/.crok/memory-v2/`: `topics/` para las notas curadas y `observations/_inbox/` para los hechos nuevos. Cuando v2 está desactivada y la memoria heredada está activada, los archivos viven bajo `~/.crok/memory/` (`MEMORY.md` más directorios de workspace con hash). `[memory] enabled` y `[memory_v2] enabled` están ambos desactivados por defecto.

---

## Guardados automáticos

Cuando termina una sesión, Crok guarda un resumen estructurado de metadatos en el registro diario de esa sesión. El resumen contiene:

- Recuentos de mensajes (del usuario, del asistente y resultados de herramientas).
- Temas: los primeros prompts sustanciales del usuario en la sesión, hasta cinco.
- La fecha y la hora de la sesión (UTC).

Crok genera el resumen a partir de los metadatos de la conversación, sin llamar a un LLM y sin latencia añadida. Crok omite el guardado en sesiones triviales: las de menos de tres prompts sustanciales o menos de 50 bytes de texto del usuario.

El resumen no registra el uso de herramientas, las rutas de archivos ni los comandos de shell. El ID de la sesión forma parte del nombre del archivo de registro. Para desactivar los guardados automáticos, define `session.save_on_end = false`. Para una captura más rica de decisiones, patrones y razonamientos, usa `/flush`.

---

## Guardar conocimiento rico con /flush

Para una captura más rica (decisiones, patrones, flujos de depuración, descubrimientos de API), usa `/flush` en la TUI:

```
/flush
```

Esto dispara un resumen generado por un LLM del contenido más importante de la sesión actual y lo escribe en un registro de sesión con fecha. El resumen se indexa y se puede buscar en sesiones futuras.

Usa `/flush` cuando quieras conservar contexto importante:
- Antes de la compactación (que descarta los turnos antiguos de la conversación)
- Al final de una sesión de depuración productiva
- Después de descubrir patrones o convenciones importantes

---

## Trabajar con la memoria

### Recordar

Pídele a Crok que recuerde algo y añadirá la nota a un archivo `MEMORY.md`: el archivo del workspace para los elementos específicos del proyecto, o el global `~/.crok/memory/MEMORY.md` para las preferencias entre proyectos:

```
> remember to always open PR links after pushing
```

Crok registra las entradas como afirmaciones duraderas bajo encabezados organizados, como `## Preferences`, `## Project Context` o `## Debugging`. El observador de archivos reindexa el cambio en la siguiente búsqueda en la memoria, así que la entrada nueva se puede buscar dentro de la sesión actual.

También puedes guardar una nota directamente con el comando `/remember`:

```
/remember always open PR links after pushing
```

Ejecuta `/remember` sin texto para entrar en el modo de recordar, donde la siguiente línea que escribas se convierte en la nota. En ambos casos, Crok abre un panel de revisión que muestra la nota (con una versión reescrita opcional que puedes alternar con `Tab`); la nota solo se escribe después de que confirmes. Al guardar, Crok muestra `Memory saved to ~/.crok/memory/MEMORY.md`.

### Olvidar

Pídele a Crok que olvide algo y buscará y eliminará la entrada correspondiente:

```
> forget the snake_case convention
```

Olvidar es de mejor esfuerzo: el modelo busca en la memoria y elimina las entradas que coinciden. Para una eliminación garantizada, edita directamente los archivos bajo `~/.crok/memory/` y borra tú mismo la entrada. Para localizar un archivo, abre el explorador de `/memory` y pulsa `y` para copiar su ruta.

### Consultar

Pregunta qué recuerda Crok:

```
> what do you remember?
```

Crok busca en todos los archivos de memoria y resume lo que sabe, agrupado por origen: preferencias globales, conocimiento específico del proyecto e historial de sesiones. Usa `/memory` para explorar los archivos sin procesar.

### Edición directa

Puedes editar los archivos de memoria directamente bajo `~/.crok/memory/`. El observador de archivos reindexa tus cambios en la siguiente búsqueda en la memoria. Usa `/flush` para guardar ahora la sesión actual y `/dream` para consolidar los registros de sesión en temas organizados.

---

## Explorar la memoria con /memory

El comando `/memory` abre un modal que muestra todos los archivos de memoria:

```
/memory
```

Los archivos se agrupan por ámbito:
- **Global**: memoria entre proyectos (`MEMORY.md`).
- **Workspace**: memoria específica del proyecto (`MEMORY.md`).
- **Sesiones**: resúmenes por sesión, en orden cronológico inverso.

El modal usa un diseño de panel dividido: la lista de archivos a la izquierda y una vista previa del contenido, de solo lectura, a la derecha. La vista previa se actualiza mientras te mueves por la lista.

### Atajos de teclado

| Tecla | Acción |
|-----|--------|
| `↑`/`↓` o `j`/`k` | Moverse por la lista de archivos |
| `PgUp`/`PgDn` | Saltar 10 entradas |
| `/` | Filtrar la lista de archivos |
| `Enter` | Leer la nota seleccionada: la vista previa recibe el foco del teclado (las flechas, `PgUp`/`PgDn` y `Home`/`End` la desplazan) |
| `y` | Copiar al portapapeles la ruta del archivo seleccionado |
| `x` | Eliminar la nota seleccionada (pulsa `x` otra vez para confirmar) |
| `t` | Activar o desactivar la memoria |
| `Ctrl+F` | Alternar pantalla completa |
| `Esc` | Cerrar el modal, o salir del foco del filtro o de la vista previa |

El filtro coincide con los nombres y los contenidos de las notas; si escribes varias palabras, todas deben coincidir. Al filtrar, la vista previa se desplaza a la primera coincidencia. Si nada coincide, la lista lo indica; `Backspace` borra el filtro.

El panel de vista previa es de solo lectura. Desplázalo con la rueda del ratón, arrastrando su barra de desplazamiento o con el teclado tras `Enter`. Arrastra sobre el texto de la vista previa para copiarlo al portapapeles; un breve mensaje bajo la lista de archivos confirma cada copia. Los índices `MEMORY.md` generados no se pueden eliminar.

Cuando el área de contenido del modal de memoria mide menos de 64 columnas, el modal muestra solo la lista de archivos y oculta la columna de tamaño; pulsa `Enter` para leer la nota seleccionada a todo el ancho y `Esc` para volver a la lista.

También puedes abrir `/memory` desde la paleta de comandos.

---

## Notificaciones de memoria

Cuando guardas una nota con `/remember`, Crok lo confirma en el historial:

```
Memory saved to ~/.crok/memory/MEMORY.md
```

Los guardados en segundo plano (volcado automático, Dream automático y fin de sesión) se ejecutan en silencio y no publican ningún mensaje en el historial. `/flush` y `/dream` informan de su resultado en el historial cuando los ejecutas tú mismo. Usa `/memory` en cualquier momento para explorar lo que Crok ha almacenado.

---

## Consolidación Dream con /dream

El comando `/dream` consolida los fragmentos de memoria dispersos en temas organizados:

```
/dream
```

Dream reorganiza los registros de sesión individuales y las entradas de memoria en una base de conocimiento coherente y sin duplicados, lo que reduce el ruido y mejora la calidad de la búsqueda con el tiempo. `/dream` requiere que la memoria esté activada.

### Auto-Dream

Dream también se ejecuta automáticamente. Por defecto, Crok comprueba las condiciones de consolidación al iniciar y periódicamente durante una sesión, y ejecuta Dream cuando ha pasado suficiente tiempo y se han acumulado suficientes sesiones:

```toml
[memory.dream]
enabled = true     # Run automatic consolidation (default: true)
min_hours = 24     # Minimum hours between consolidations
min_sessions = 5   # Minimum sessions since the last consolidation
check_interval_secs = 3600 # Also check the gates hourly
```

---

## Cómo afecta la memoria a los prompts

### Inyección en el primer turno

En el primer turno de cada sesión, Crok busca automáticamente en la memoria contenido relevante para el proyecto actual y lo inyecta como contexto. Así, Crok empieza con el conocimiento de sesiones anteriores sin necesidad de un recordatorio.

La inyección del primer turno se puede configurar:

```toml
[memory.initial_injection]
enabled = true     # Enable or disable first-turn injection
min_score = 0.9    # Score threshold for first-turn injection
```

### Tras la compactación

También se busca en la memoria después de la compactación automática para recuperar el contexto relevante que pudo haberse descartado.

---

## Búsqueda en la memoria

Crok busca en la memoria automáticamente, pero también puedes lanzar búsquedas manualmente en el chat:

```
Search memory for "auth middleware patterns"
Read my workspace MEMORY.md
```

El modelo tiene acceso a dos herramientas de memoria:
- `memory_search`: busca en toda la memoria
- `memory_get`: lee un archivo de memoria concreto por su ruta

### Puntuación de la búsqueda

El modelo de embeddings por defecto no está definido, así que la memoria empieza en modo de solo búsqueda de texto completo. Si configuras un modelo de embeddings, la búsqueda combina la similitud vectorial (peso `0.7`) con la similitud de texto BM25 (peso `0.3`). Los resultados se filtran por un umbral mínimo de puntuación (por defecto: `0.7`).

### Pesos por origen

Cada origen de memoria tiene un multiplicador de peso aplicado a su puntuación. Todos los orígenes valen `1.0` por defecto, y puedes ajustar cualquiera de ellos en `[memory.search.source_weights]`:

| Origen | Peso | Descripción |
|--------|--------|-------------|
| `workspace` | 1.0 | Memoria específica del proyecto |
| `session` | 1.0 | Registros de sesión |
| `global` | 1.0 | Memoria entre proyectos |

### Decaimiento temporal

Las memorias de sesión decaen con el tiempo, de modo que se priorizan las sesiones recientes:

```toml
[memory.search.temporal_decay]
enabled = true           # Enable time-based decay
half_life_days = 30.0    # Score halves after this many days
```

Solo decaen los fragmentos de sesión. Las memorias globales y de workspace están exentas, ya que contienen conocimiento curado a largo plazo.

### MMR (Maximal Marginal Relevance)

El reordenamiento MMR penaliza los resultados redundantes para mejorar la diversidad:

```toml
[memory.search.mmr]
enabled = true           # Enable diversity re-ranking
lambda = 0.7             # 0.0 = max diversity, 1.0 = pure relevance
```

---

## Comandos de la CLI

El comando `crok memory` gestiona la memoria desde el shell. Tiene un solo subcomando, `clear`:

```bash
# Clear workspace memory (MEMORY.md, sessions/, and index.sqlite). This is the default scope.
crok memory clear

# The same scope, stated explicitly
crok memory clear --workspace

# Clear the global MEMORY.md
crok memory clear --global

# Clear both workspace and global memory
crok memory clear --all

# Skip the confirmation prompt (-y is the short form)
crok memory clear --yes
```

Para editar la memoria desde el shell, abre los archivos directamente en tu editor; por ejemplo, `$EDITOR ~/.crok/memory/MEMORY.md`.

---

## Referencia de configuración

### Ajustes principales (`[memory]`)

| Clave | Por defecto | Descripción |
|-----|---------|-------------|
| `enabled` | `false` | Activa la memoria |
| `session.save_on_end` | `true` | Escribe un resumen de metadatos al terminar la sesión |
| `watcher.enabled` | `true` | Vigila `~/.crok/memory/` en busca de ediciones externas y reindexa |

### Ajustes del índice (`[memory.index]`)

| Clave | Por defecto | Descripción |
|-----|---------|-------------|
| `max_chunk_chars` | `1600` | Tamaño máximo de fragmento en caracteres |
| `chunk_overlap_chars` | `320` | Solapamiento de caracteres entre fragmentos |

### Ajustes de embeddings (`[memory.embedding]`)

| Clave | Por defecto | Descripción |
|-----|---------|-------------|
| `provider` | `"api"` | Proveedor de embeddings (actualmente `"api"`) |
| `model` | sin definir | Nombre del modelo de embeddings. Sin definir o `""` usa solo recuperación de texto completo. |
| `dimensions` | `1024` | Dimensiones del vector de embeddings |

### Ajustes de búsqueda (`[memory.search]`)

| Clave | Por defecto | Descripción |
|-----|---------|-------------|
| `max_results` | `6` | Máximo de resultados de búsqueda |
| `min_score` | `0.7` | Puntuación mínima de relevancia |
| `vector_weight` | `0.7` | Peso de la similitud vectorial |
| `text_weight` | `0.3` | Peso de la similitud de texto BM25 |

### Ajustes de la inyección inicial (`[memory.initial_injection]`)

| Clave | Por defecto | Descripción |
|-----|---------|-------------|
| `enabled` | `true` | Activa la inyección de memoria del primer turno |
| `min_score` | `0.9` | Umbral de puntuación para los resultados del primer turno |

### Ajustes de Dream (`[memory.dream]`)

| Clave | Por defecto | Descripción |
|-----|---------|-------------|
| `enabled` | `true` | Activa la consolidación automática de Dream |
| `min_hours` | `24` | Horas mínimas entre consolidaciones |
| `min_sessions` | `5` | Sesiones mínimas desde la última consolidación |
| `stale_lock_secs` | `3600` | Segundos antes de recuperar un bloqueo de consolidación obsoleto |
| `check_interval_secs` | `3600` | Intervalo en segundos de la comprobación periódica de las condiciones de Dream. Pon `0` para desactivar las comprobaciones periódicas. |

### Ajustes del volcado (`[compaction.memory_flush]`)

Configuras el volcado bajo `[compaction]`, no bajo `[memory]`, porque es un comportamiento de la compactación.

| Clave | Por defecto | Descripción |
|-----|---------|-------------|
| `enabled` | `true` | Activa el volcado de memoria previo a la compactación |
| `soft_threshold_tokens` | `4000` | Margen de tokens antes del umbral de compactación que dispara un volcado |
| `max_flush_write_chars` | `8000` | Máximo de caracteres que el volcado puede escribir en la memoria |
| `flush_model` | sin definir | Modelo para el turno de volcado. Si no está definido o es `""`, Crok usa el modelo principal de la sesión. |
| `idle_timeout_secs` | `300` | Segundos de inactividad antes de un volcado en segundo plano. Pon `0` para desactivar los volcados por inactividad. |
| `semantic_dedup_threshold` | sin definir | Umbral de similitud del coseno para deduplicar el contenido volcado. Si no está definido, vale `0.92`. |

### Ajustes de poda (`[compaction.pruning]`)

Configuras la poda bajo `[compaction]`, no bajo `[memory]`, porque es un comportamiento de la compactación.

| Clave | Por defecto | Descripción |
|-----|---------|-------------|
| `enabled` | `true` | Activa la poda de resultados de herramientas |
| `keep_last_n_turns` | `3` | Número de turnos recientes cuyos resultados de herramientas nunca se podan |
| `soft_trim_threshold` | `4000` | Umbral de caracteres por encima del cual los resultados antiguos de herramientas se recortan suavemente |
| `soft_trim_head` | `1500` | Caracteres que se conservan del inicio de un resultado recortado suavemente |
| `soft_trim_tail` | `1500` | Caracteres que se conservan del final de un resultado recortado suavemente |
| `hard_clear_age_turns` | `10` | Antigüedad en turnos a partir de la cual los resultados de herramientas se sustituyen por un marcador |
| `prune_every_n_turns` | `5` | Poda solo cada N-ésimo prompt. La poda reescribe los resultados antiguos de herramientas, y la caché de prompts del proveedor ya no conserva nada después del primero reescrito, así que la conversación a partir de ahí se factura una vez como entrada nueva. `1` poda en cada prompt |

---

## Antigüedad de la memoria

Cuando una memoria de sesión es antigua, Crok le adjunta una nota de antigüedad en los resultados de búsqueda. Los resultados más antiguos reciben un recordatorio más fuerte para verificar el estado actual antes de fiarte de ellos. Estas notas te ayudan a detectar hechos almacenados que ya podrían no ser exactos. Las memorias globales y de workspace nunca reciben notas de antigüedad, porque contienen conocimiento curado a largo plazo.

---

## Observador de archivos

Por defecto, Crok vigila `~/.crok/memory/` en busca de cambios externos en los archivos. Si editas los archivos de memoria directamente (p. ej., en tu editor), los cambios se recogen automáticamente en la siguiente búsqueda en la memoria:

- Los archivos creados o modificados se reindexan.
- A los archivos eliminados se les quitan del índice sus fragmentos obsoletos.

```toml
[memory.watcher]
enabled = true    # default
```

---

## Solución de problemas

### La memoria no funciona

1. Comprueba que la memoria está activada: revisa la salida de `crok inspect`.
2. Revisa `CROK_MEMORY` o `[memory] enabled` en el TOML efectivo.
3. Comprueba que no haya un `CROK_MEMORY=0` o una opción de compatibilidad obsoleta que anule la configuración.

### La memoria no aparece en las sesiones

La memoria se inyecta en el primer turno. Si iniciaste una sesión antes de activar la memoria, empieza una sesión nueva con `/new`.

### Ver los archivos de memoria

Usa `/memory` en la TUI para explorar todos los archivos de memoria con una vista previa. También puedes acceder a ellos directamente:

```bash
ls ~/.crok/memory/
cat ~/.crok/memory/MEMORY.md
$EDITOR ~/.crok/memory/MEMORY.md
```

### Registro de depuración

```bash
RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok
grep "memory" /tmp/crok.log
```
