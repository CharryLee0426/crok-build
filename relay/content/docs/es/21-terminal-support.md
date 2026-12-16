# Compatibilidad con terminales y solución de problemas

Crok Build se ejecuta como una TUI a pantalla completa. Depende de que la terminal admita color,
portapapeles, entrada de teclado, entrada de ratón y visualización a pantalla completa. Las terminales,
los multiplexores, los contenedores y las sesiones SSH pueden gestionar estas funciones de forma distinta.

## Diagnostica y corrige problemas de la terminal

Ejecuta `/doctor` en Crok para comprobar la sesión actual y ver las correcciones disponibles. Si
Crok no puede arrancar, ejecuta `crok doctor` en tu shell. Usa `crok doctor --json`
para obtener un informe legible por máquinas.

Doctor comprueba la terminal, el multiplexor, la compatibilidad de color, el comportamiento del teclado y de los
saltos de línea, las rutas del portapapeles y la disponibilidad del micrófono cuando se incluye la captura de audio. El comando
dentro de la app también puede comprobar detalles de la sesión en vivo, como el seguimiento del foco para las
notificaciones y los conflictos de perfiles de sandbox.

Un informe puede contener problemas o recomendaciones y aun así terminar con éxito.
`crok doctor --json` informa de la misma capacidad de color cuando se canaliza. Las comprobaciones del
micrófono no inician la grabación, así que Doctor no puede detectar los fallos de permisos de macOS
que solo aparecen como silencio durante la captura.

`/terminal-setup`, `/terminal-check` y `/terminal-info` siguen siendo alias de
`/doctor`.

Cuando Doctor encuentra un ajuste de tmux explícitamente defectuoso, `/doctor fix` enumera las
correcciones automáticas disponibles. Aplica una corrección con nombre cada vez, por ejemplo
`/doctor fix tmux-clipboard` o `crok doctor fix dcs-passthrough --yes`.
Doctor puede guardar de forma persistente estas cuatro opciones de tmux:

- `terminal.tmux-clipboard` — `set -g set-clipboard on`
- `terminal.dcs-passthrough` — `set -wg allow-passthrough on`
- `terminal.tmux-extended-keys` — `set -g extended-keys on`
- `terminal.tmux-truecolor` — `set -as terminal-features ",*:RGB"`

Una corrección de tmux edita solo la configuración persistente del ordenador que aloja el servidor
tmux afectado, incluidas las sesiones remotas. tmux normal usa el
`$HOME/.tmux.conf` real; Byobu-tmux usa su `BYOBU_CONFIG_DIR` efectivo y se niega
a adivinar si ese directorio no está disponible o no es seguro. Crok conserva los finales de línea
y el modo del archivo, hace una copia de seguridad al cambiar un archivo existente y
rechaza las asignaciones directas conflictivas o ambiguas.

Crok deliberadamente **no** ejecuta `tmux source-file` ni cambia el servidor tmux
en vivo. Recarga con el comando exacto que se muestra tras aplicar, o desconéctate y vuelve a conectarte,
y luego ejecuta `/doctor` otra vez. Hasta recargar, es normal que el hallazgo en vivo siga apareciendo.
El análisis conservador de la configuración comprueba solo las asignaciones globales directas; revisa tú mismo
los archivos incluidos con source, los condicionales, los plugins y la configuración de tmux generada.

---

## Terminales detectadas

Crok detecta estos emuladores de terminal a partir de variables de entorno:

- **Apple Terminal**
- **Ghostty**
- **iTerm2**
- **Warp**
- **WezTerm**
- **Kitty**
- **Alacritty**
- **Rio**
- **foot** (nativo de Wayland, Linux)
- Terminales integradas de **VS Code**, **Cursor**, **Windsurf** y **Zed**
- Terminales de los IDE de **JetBrains**
- **Crok Desktop**
- Terminales basadas en **VTE**, como GNOME Terminal, GNOME Console y Tilix
- **Windows Terminal**

La detección tiene estas limitaciones:

- Dentro de tmux, es posible que las variables que identifican la terminal exterior no lleguen a Crok.
- Por SSH, muchas variables de la terminal no se reenvían.
- El entorno global de tmux refleja el primer cliente conectado al servidor,
  no necesariamente la terminal actual.

---

## Problemas comunes y soluciones

### Los colores se ven mal o falta truecolor

Ejecuta `/doctor`. Una configuración totalmente compatible muestra `color truecolor` y `themes all`.
Si no es así, Doctor muestra la limitación detectada y la corrección pertinente.

Dentro de tmux hay dos preguntas distintas: qué color emite Crok y qué
color sobrevive al multiplexor. La línea `color` responde a la primera. Para la
segunda, cuando el cliente conectado no está marcado como `RGB`, tmux reescribe cada color
de 24 bits al color más cercano que anuncia el terminfo de la terminal exterior,
que pueden ser tan pocos como ocho. Entonces los temas se ven apagados aunque `color`
diga `truecolor`. Doctor lo informa como `terminal.tmux-truecolor`. Recarga
tu configuración de tmux y luego desconéctate y vuelve a conectarte: el servidor lee la nueva opción
solo al recargar, y un cliente fija su profundidad de color solo al conectarse, así que ninguno de los dos
pasos por sí solo cambia nada.

### Problemas con el portapapeles

Crok escribe por hasta tres rutas, que se muestran en `/doctor` bajo **Portapapeles**:

- **native** — el portapapeles local del sistema operativo.
- **tmux** — el búfer de pegado de tmux cuando Crok se ejecuta dentro de tmux.
- **OSC 52** — una secuencia de escape que puede atravesar tmux, contenedores o SSH.

#### Wayland

Los compositores Wayland modernos pueden actualizar el portapapeles sin mantener el foco en la
terminal. Los compositores más antiguos pueden requerir que Crok mantenga el foco hasta que
aparezca el mensaje de copia. Crok muestra una advertencia al arrancar cuando esto se aplica; ejecuta
`/doctor` para ver el estado detectado y los pasos.

`CROK_CLIPBOARD_NO_DATA_CONTROL=1` es una alternativa avanzada que desactiva la
ruta data-control. Las copias usan entonces herramientas de portapapeles de línea de comandos.

#### Interruptor de apagado de OSC 52

Crok emite OSC 52 en Linux y a través de tmux, SSH o contenedores sin pantalla cuando
esa ruta está activada. Una terminal que no implemente OSC 52 puede mostrar la
carga codificada como texto. Define `CROK_CLIPBOARD_NO_OSC52=1` antes de iniciar Crok para
desactivar esa ruta. `/doctor` mostrará entonces `osc 52 off`; las rutas native y tmux
no cambian.

#### Selecciones de Linux X11

**PRIMARY** y **CLIPBOARD** de X11 son distintos:

- Un clic central sin modificadores lee PRIMARY solo cuando `DISPLAY` está definido. Bajo
  XWayland, `xclip` o `xsel` deben estar en `PATH`.
- `Ctrl+V` lee CLIPBOARD y nunca recurre a PRIMARY.
- `Shift+Insert` sigue siendo el pegado del texto seleccionado de la terminal.

#### SSH y texto seleccionado

Un proceso remoto de Crok normalmente no puede leer la selección de la terminal local. Usa
`Shift+Insert` nativo de la terminal, o mantén pulsado `Shift` mientras haces clic central cuando la
terminal use ese gesto para saltarse el reporte del ratón.

Cuando Crok no puede identificar la terminal exterior por SSH, prevé que se enviará OSC 52
pero marca la ruta como no verificada. El aviso de copia nombra entonces el archivo de
copia de seguridad para que puedas recuperar el texto. Ejecuta `/doctor` para ver otras opciones de copia.

#### Apple Terminal por SSH

Apple Terminal no admite OSC 52, así que una copia remota no puede llegar al portapapeles
local. Aun así, cada copia se guarda en un archivo de copia de seguridad (`~/.crok/last-copy.txt` por
defecto; se cambia con `CROK_COPY_FILE`); el aviso nombra esa ruta cuando la entrega
no está verificada o el portapapeles es inaccesible. También puedes usar `/copy <file>` o
`/minimal`.

Para el reenvío directo del portapapeles, ejecuta el comando SSH desde el ordenador local
mediante `crok wrap`, por ejemplo `crok wrap ssh user@host`. El mismo comando puede
envolver shells de contenedores y pods. También restaura los modos de la terminal tras una conexión
interrumpida.

Cuando una sesión SSH no usa `crok wrap`, Crok muestra el consejo de una sola vez
“Ejecuta `/doctor` para ver detalles y correcciones.” El consejo deja de aparecer cuando la sesión
se inicia a través de wrap. Desactívalo con `/settings` → **Mostrar sugerencias contextuales** →
**SSH wrap**, o define `ssh_wrap = false` en
`[ui.contextual_hints]` de `$CROK_HOME/config.toml`. Este ajuste no oculta
la recomendación de Doctor.

Para un uso repetido de SSH, Doctor ofrece `crok doctor fix ssh-wrap`. También muestra
el comando puntual, el archivo que cambiaría y los casos en que el alias
debería omitirse. El ID `terminal.ssh-wrap` se sigue aceptando y aparece en
el JSON.

> **Advertencia**: `crok wrap` es experimental y puede no funcionar en todas las configuraciones.

#### iTerm2

iTerm2 puede requerir permiso para el acceso al portapapeles mediante OSC 52. Ejecuta `/doctor`; la
recomendación `terminal.iterm2-clipboard-permission` muestra el ajuste que
hay que comprobar.

### La pantalla completa o la pantalla alternativa no se activa

Zellij y el modo de control de tmux pueden limitar la pantalla alternativa. Crok normalmente usa
el modo en línea en esos entornos. Ejecuta `/doctor` para ver la condición detectada.
Puedes configurar `[terminal] alt_screen` en `~/.crok/pager.toml`, o ejecutar
`crok --no-alt-screen` para confirmar que el modo en línea funciona.

### Los atajos de Zellij interfieren con Crok

Zellij puede interceptar las teclas Ctrl/Alt antes de que lleguen a Crok. En Zellij 0.41 o
posterior, usa el preset **Unlock-First (non-colliding)**:

1. Pulsa `Ctrl+o` y luego `c`.
2. Abre **Change Mode Behavior**.
3. Selecciona **Unlock-First (non-colliding)**.
4. Pulsa `Enter` para aplicarlo.

Pulsa `Ctrl+g` cuando necesites los controles propios de Zellij para paneles o sesiones. En el
modo mínimo, si `Ctrl+G` sigue sin llegar a Crok, abre la paleta de comandos y selecciona
**Editar prompt en un editor externo**. Esto conserva el borrador actual; escribir
`/edit-prompt` inicia un borrador vacío en el editor porque el propio comando ocupa
el compositor.

### Ctrl+Enter no interviene en WezTerm

WezTerm se distribuye con el protocolo de teclado de Kitty desactivado. Ejecuta `/doctor` en Crok.
El hallazgo `terminal.wezterm-kitty` muestra el ajuste y el paso de reinicio. Por
SSH, Doctor muestra solo la solución alternativa que puede funcionar en la sesión actual.
Apple Terminal usa `Ctrl+O` para intervenir porque no puede distinguir la
combinación de Enter con modificador.

### Shift+Enter no inserta un salto de línea en VS Code

Las terminales de VS Code, Cursor, Windsurf y Zed usan xterm.js, que solo implementa
parcialmente el protocolo de teclado de Kitty y codifica mal algunas teclas imprimibles con Shift.
Por eso Crok no negocia el protocolo allí, y Shift+Enter puede
llegar como el mismo `CR` que Enter. Esto también afecta a VS Code al que se llega por SSH cuando
`TERM_PROGRAM` no se reenvía. Usa `Alt+Enter` para insertar un salto de línea; `/doctor`
informa de `terminal.newline-fallback` con la explicación detectada y la solución alternativa.

### Cmd+Enter no es una combinación anunciada de envío o salto de línea

`Cmd+Enter` no es una combinación anunciada de envío o salto de línea. Crok anuncia
solo `Shift+Enter` y `Alt+Enter` como salto de línea. Muchas terminales asignan
Cmd+Enter a la pantalla completa, así que `SUPER` se excluye del comparador de saltos de línea,
y un `SUPER+Enter` entregado no coincide con el atajo de envío de Enter simple del agente. Cuando Kitty (u otro protocolo que pueda entregar `SUPER`)
sí entrega `SUPER+Enter`, el compositor aun así inserta un salto de línea: la tecla
no coincide con el envío y llega al área de texto, que trata cualquier Enter como un salto
de línea. Apple Terminal es una vía local aparte: el rescate de CoreGraphics
trata Cmd mantenido como Enter con modificador e inserta un salto de línea con lo que llega
como Enter simple. Por SSH el modificador Cmd nunca llega, así que la combinación
parece un Enter simple y envía.

El pie del compositor muestra la combinación de salto de línea que funciona cuando el borrador
no está vacío. Por SSH prefiere `Alt+Enter`. También puedes escribir `\` y luego
Enter, o `/ml`. No esperes que Cmd+Enter inserte un salto de línea en una sesión remota.

### El desplazamiento con el ratón deja de funcionar

Si Crok deja de recibir la entrada del ratón, vuelve a activar el reporte del ratón en la terminal:

- **Apple Terminal**: **Visualización → Permitir informes del ratón** (`Cmd+R`).
- **iTerm2**: **Settings → Profiles → Terminal → Enable mouse reporting**.

### El dictado por voz no graba nada

Tras unos 10 segundos sin transcripción, Crok detiene la captura y muestra
**«No se detectó voz. La voz se detuvo.»** con los pasos para arreglar el micrófono. En macOS,
un permiso de micrófono denegado puede parecer silencio porque el permiso pertenece
a la terminal que aloja Crok. Abre **Ajustes del Sistema → Privacidad y seguridad →
Micrófono**, activa la terminal y reiníciala. Si el acceso ya está activado, comprueba
el dispositivo de entrada y el nivel en **Ajustes del Sistema → Sonido → Entrada** e inténtalo de nuevo.

Ejecuta `crok doctor`, o ejecuta `/doctor` mientras el modo de voz está activado. La sección **Voz**
muestra el micrófono que Crok usaría. Si no hay ningún dispositivo de entrada disponible, Doctor
muestra `voice.no-input-device` y los pasos siguientes. Doctor no puede detectar de forma pasiva
el acceso denegado al micrófono en macOS cuando macOS suministra silencio.

En macOS, cada dictado usa un proceso auxiliar de captura de corta duración para que la memoria de la pila
de audio se libere cuando termina la captura. Si el propio auxiliar puede ser el
problema, define `CROK_VOICE_CAPTURE=inprocess` para usar la alternativa en proceso y compararla.

### Byobu con GNU screen

Byobu sobre GNU screen tiene una compatibilidad limitada. `/doctor` informa de
`terminal.byobu-screen` y explica cómo cambiar al backend tmux de Byobu.

### Texto en árabe y persa (RTL)

Muchas terminales ya reordenan por sí mismas el texto de derecha a izquierda (terminales basadas en VTE,
Terminal.app, Konsole, mlterm y otras). Por eso Crok Build
**no** reordena RTL por defecto.

Si el árabe o el persa en el **historial de desplazamiento** (o en el contenido de listas) se lee al revés,
activa el reordenamiento por parte de la app en `~/.crok/pager.toml` (o en la configuración del proyecto):

```toml
[scrollback.display]
rtl_bidi = true
```

El ajuste se recarga junto con la configuración de apariencia (no hace falta reiniciar del todo). Si el texto
se ve bien con el valor por defecto y se estropea tras activar esto, vuelve a
desactivarlo: tu terminal ya está gestionando bidi.

Cuando está activado:

- Reordena las líneas completas de contenido en el historial de desplazamiento, el contenido de listas y el
  visor de bloques a pantalla completa (además de la vista previa del panel y la ventana emergente de hooks, que reflejan el
  historial de desplazamiento). La interfaz, los desplegables y los modales se mantienen en orden lógico para que su detección de clics
  siga siendo coherente.
- Deja sin cambios las columnas de las tablas markdown.
- Los resaltados de búsqueda, la selección/copia por arrastre, la selección de palabras/URL con doble clic y
  las zonas de clic de los enlaces se asignan entre las celdas pintadas (visuales) y el texto
  lógico de la misma fila, de modo que los resaltados en pantalla caen sobre los glifos correctos mientras
  el pegado desde el portapapeles se mantiene en orden lógico.
- La dirección base se resuelve por fila pintada. Una continuación con ajuste de línea que
  empieza en inglés puede tomar una base distinta de la de la primera fila del párrafo.

No es una interfaz RTL completamente reflejada.

---

## ¿Sigues atascado?

Ejecuta `/feedback` para informar del problema.
