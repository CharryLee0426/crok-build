# Modo de planificación

El modo de planificación es una fase de planificación estructurada: el agente explora el código base y diseña un enfoque de implementación antes de escribir código. Úsalo en tareas con una ambigüedad real sobre el enfoque correcto, donde recibir tu opinión antes de programar evita mucho trabajo repetido.

---

## Qué hace el modo de planificación

Cuando el modo de planificación está activo, el agente:

1. Lee y busca en el código base para entender los patrones y la arquitectura existentes
2. Diseña un enfoque de implementación y lo escribe en el archivo del plan
3. Puede usar `ask_user_question` para aclarar preguntas concretas
4. Llama a `exit_plan_mode` para presentarte el plan y que lo apruebes

El modo de planificación es de solo lectura salvo por el archivo del plan: las ediciones del archivo del plan (`plan.md` en el directorio de la sesión) se aprueban automáticamente, y las ediciones de cualquier otro archivo se rechazan de plano: la llamada a la herramienta falla con un mensaje corto que nombra el archivo del plan como la única ruta editable. Esto se cumple en todos los modos de permisos, incluido aprobar siempre. Separar la planificación de la implementación te permite revisar y corregir el enfoque antes de que se escriba código.

---

## Cómo entrar en el modo de planificación

### Entrada iniciada por el agente

El agente entra en el modo de planificación cuando determina que una tarea tiene una ambigüedad real. Llama a la herramienta `enter_plan_mode`, que requiere tu aprobación antes de que el modo de planificación se active. Si la rechazas, el agente se queda en el modo normal.

**Buenos motivos para usar el modo de planificación:**

- "Añade autenticación de usuarios a la app" -- realmente ambiguo (sesión vs JWT, almacenamiento del token, estructura del middleware)
- "Rediseña el pipeline de datos" -- reestructuración importante en la que un enfoque equivocado desperdicia mucho esfuerzo
- "Añade caché a la API" -- varios enfoques razonables (Redis vs en memoria vs basada en archivos)
- "Añade actualizaciones en tiempo real" -- decisión de arquitectura (WebSockets vs SSE vs polling)

**No es apropiado para el modo de planificación:**

- "Añade un botón de eliminar al perfil de usuario" -- el camino de implementación es claro
- "Corrige la errata del README" -- directo
- "Actualiza el manejo de errores de la API" -- empieza a trabajar y haz preguntas concretas si hace falta
- "¿Podemos trabajar en la función de búsqueda?" -- el usuario quiere empezar, no planificar

### Entrada iniciada por el usuario

Tú mismo puedes entrar en el modo de planificación de dos maneras:

- **`/plan`** -- Entra en el modo de planificación. Se activa cuando envías tu siguiente prompt. Ejecuta `/plan <description>` para entrar en el modo de planificación e iniciar un turno con esa descripción en un solo paso.
- **Shift+Tab** -- Recorre los modos de la sesión: Normal, luego Plan, luego Aprobar siempre y vuelta a Normal. Desde Normal, una sola pulsación te lleva a Plan.

Cuando ya existe un plan, ejecuta **`/view-plan`** (alias `/show-plan`, `/plan-view`) para reabrir su vista previa guardada.

---

## El archivo del plan

El plan se escribe en `plan.md` dentro del directorio de la sesión (`~/.crok/sessions/<cwd>/<session-id>/plan.md`, donde `<cwd>` es un nombre de directorio codificado, no la ruta literal).

El archivo del plan contiene:

- Una sección de **Contexto** que explica por qué se hace el cambio
- El enfoque recomendado (no todas las alternativas)
- Las rutas de los archivos críticos que hay que modificar
- Las funciones y utilidades existentes que se pueden reutilizar, con sus rutas de archivo
- Una sección de verificación que describe cómo probar los cambios de extremo a extremo

---

## Aprobación del plan

Cuando el agente termina de planificar, llama a la herramienta `exit_plan_mode`. La herramienta lee el archivo del plan del disco y la TUI abre una vista previa desplazable del plan con una barra de acciones en la parte inferior.

Si el agente sale sin escribir un plan (`plan.md` vacío o inexistente), se abre igualmente la misma superficie de aprobación con un mensaje claro de estado vacío para que puedas aprobar y empezar a implementar, solicitar cambios (devolver al agente a la planificación) o salir. En el modo mínimo, el aviso de vacío se confirma en el historial de desplazamiento y la cabecera de la franja de controles dice **Aún no hay un plan escrito**.

### Revisar el plan

Desplázate por el plan con las teclas de flecha o `j`/`k`. La barra de acciones muestra estos atajos:

| Atajo | Acción                                                                                               |
| -------- | ---------------------------------------------------------------------------------------------------- |
| `a`      | Aprueba el plan y empieza a construir. Con comentarios pendientes, se lee `approve w/ comments` y los envía junto con la aprobación. |
| `s`      | Solicita cambios. El foco pasa al prompt para que escribas notas de revisión; pulsa `Enter` para enviarlas. |
| `c`      | Comenta la línea o el rango de líneas seleccionado.                                                  |
| `y`      | Copia el plan completo al portapapeles.                                                              |
| `q`      | Sal del plan -- abandona el plan sin aprobarlo y desactiva el modo de planificación.                 |

Pulsa `Tab` para mover el foco entre la vista previa del plan y el prompt.

Mientras la vista de aprobación del plan está abierta, `Ctrl+P` (paleta de comandos → modelo) sigue funcionando para cambiar de modelo antes de pulsar `a` para aprobar.

### Dar comentarios

La vista de aprobación tiene tres estados de foco:

- **Vista previa**: desplázate por el plan y selecciona líneas para comentar.
- **Comentario**: añade un comentario en línea al rango de líneas seleccionado (pulsa `c`, o `Enter` en una línea).
- **Prompt**: escribe notas de revisión libres.

Pulsa `Tab` para cambiar entre la vista previa y el prompt. Cuando envías comentarios -- comentarios en línea, notas libres o ambos -- el agente los recibe y revisa el plan. El modo de planificación sigue activo para que puedas iterar. Un comando completo del paginador escrito en el prompt (por ejemplo `/feedback <text>` o `/compact`) se ejecuta como comando en lugar de enviarse como notas; la revisión sigue abierta. Pulsar `a` mientras un comando así está en el prompt se rechaza hasta que lo ejecutes con Enter o lo borres.

### Salir de la vista de aprobación

Pulsa `Esc` para devolver el foco del prompt a la vista previa del plan. Para descartar la aprobación sin aprobar ni enviar comentarios, pulsa `q` para salir del plan. Salir abandona el plan propuesto y desactiva el modo de planificación.

---

## Ciclo de vida del modo de planificación

La máquina de estados del modo de planificación tiene cuatro estados:

| Estado         | Descripción                                                    |
| -------------- | -------------------------------------------------------------- |
| `Inactive`     | Modo de funcionamiento normal. Sin restricciones del modo de planificación. |
| `Pending`      | El cliente activó el modo de planificación, pero aún no se ha enviado ningún prompt. |
| `Active`       | El modo de planificación está activo. Las ediciones del archivo del plan se aprueban automáticamente; las de otros archivos se rechazan. |
| `ExitPending`  | El usuario desactivó el modo de planificación mientras había un turno en curso. |

Transiciones:

```
Inactive    --> Active   (enter_plan_mode tool called and approved -- skips Pending)
Inactive    --> Pending  (you toggle plan mode on with /plan or Shift+Tab)
Pending     --> Active   (your first prompt activates plan mode)
Active      --> Inactive (exit_plan_mode approved, or you toggle plan mode off when idle)
Active      --> ExitPending (you toggle plan mode off while a turn is in-flight)
ExitPending --> Inactive (after the turn completes)
```

El estado del modo de planificación se guarda en disco y sobrevive a los reinicios del proceso. Los estados transitorios (`Pending`, `ExitPending`) se reducen a `Inactive` al reiniciar, ya que dependen de interacciones en curso.

---

## Ediciones durante el modo de planificación

Durante el modo de planificación activo, las ediciones del archivo del plan se aprueban automáticamente sin preguntar, para que el agente pueda iterar sobre el plan con libertad. Las ediciones de **cualquier otro archivo se rechazan** antes de ejecutarse: el agente recibe un mensaje corto que nombra el archivo del plan como la única ruta editable.

Esta restricción es independiente del modo de permisos:

- **Aprobar siempre (yolo) sigue armado por debajo del modo de planificación.** Las herramientas que no editan (comandos bash, lecturas, herramientas MCP) se siguen ejecutando automáticamente, pero las ediciones de archivos quedan bloqueadas hasta que apruebes la salida del modo de planificación. Una vez aprobado el plan, aprobar siempre se reanuda para la implementación.
- Los comandos bash no se inspeccionan en busca de escrituras de archivos: el modo de planificación bloquea las herramientas de edición, no la redirección de la shell.
- Los subagentes no están cubiertos por la puerta de ediciones del modo de planificación de la sesión padre. Cada subagente empieza con un rastreador del modo de planificación nuevo (`Inactive`), así que un subagente `general-purpose` (u otro con capacidad de escritura) puede editar archivos mientras el padre sigue en modo de planificación, y hereda el modo de permisos del padre (incluido aprobar siempre). Los tipos de solo lectura, como `explore`, siguen limitados por su propio conjunto de herramientas.

El indicador de estado muestra `plan` mientras el modo de planificación está activo. Si aprobar siempre está activado por debajo, su indicador reaparece cuando el modo de planificación termina.

---

## Modo de planificación y compactación

Cuando `/compact` se ejecuta durante una sesión con el modo de planificación activo, el estado del modo de planificación se conserva. El contexto compactado incluye un recordatorio de que el modo de planificación está activo, así que el agente sigue planificando después de la compactación.

---

## Cuándo es apropiado el modo de planificación

**Usa el modo de planificación para:**

- Tareas con una ambigüedad arquitectónica significativa (varios enfoques razonables)
- Requisitos poco claros que necesitan exploración antes de implementar
- Reestructuraciones de gran impacto en las que un enfoque equivocado desperdicia mucho esfuerzo

**Omite el modo de planificación para:**

- Tareas con un camino de implementación claro
- Correcciones de errores en las que la solución es obvia una vez que entiendes el error
- Añadir funciones que siguen las convenciones existentes
- Modificaciones directas (renombrar, dar formato, añadir pruebas)
- Tareas de investigación y exploración (usa subagentes en su lugar)
