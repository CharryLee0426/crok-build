# Navegador y uso del ordenador

Dos herramientas opcionales permiten a Crok trabajar fuera de la terminal:

- **`browser`** trabaja en tu propio navegador web, con tus cuentas iniciadas, o en uno propio de Crok: abre páginas, las lee, hace clic, escribe, rellena formularios y gestiona pestañas.
- **`computer`** ve tu pantalla y usa el ratón y el teclado, en cualquier app (solo macOS).

Ambas están desactivadas hasta que las actives. Son herramientas propias de Crok, así que funcionan con todos los proveedores de modelos en los que puedes iniciar sesión (OpenRouter, OpenAI Codex, la API de Claude, DeepSeek, la Meta Model API y el GLM Coding Plan), no solo con la API de Anthropic. Sus acciones siguen los conjuntos de herramientas de navegador y de ordenador de Anthropic (`browser_toolset_20260801` y `computer_toolset_20260801`), de modo que un modelo que los conozca encuentra los mismos nombres, entradas y respuestas.

---

## Activarlas

| Dónde | Cómo |
|---|---|
| Terminal | `/browser-use` y `/computer-use` (`on`, `off`, o nada para alternar), o `/settings` → **Uso del navegador** / **Uso del ordenador** |
| Crok Desktop | **Ajustes** → **Uso del navegador y del ordenador**, o los mismos dos comandos |
| `config.toml` | `browser_use` y `computer_use` bajo `[features]` |
| Entorno | `CROK_BROWSER_USE=1`, `CROK_COMPUTER_USE=1` |

```toml
[features]
browser_use = true
computer_use = true     # macOS only
```

Los interruptores se leen cuando empieza una sesión. En la terminal, reinicia Crok después de cambiar uno; en Crok Desktop, cada tarea nueva recibe el cambio.

---

## El navegador

Por defecto, Crok trabaja en **tu propio navegador**: abre una ventana propia en el Chrome que ya usas, con el perfil que usaste por última vez, de modo que todos los sitios en los que tienes la sesión iniciada la mantienen y nunca tienes que iniciar sesión de nuevo para Crok. Usa el primer navegador basado en Chromium que encuentre (Google Chrome, Chromium, Microsoft Edge o Brave), o el que nombre `[toolset.browser] executable`. Crok ve y controla solo las pestañas que abre; tus propias pestañas y ventanas nunca se muestran al modelo. Cada sesión trabaja en pestañas propias y las cierra cuando termina.

### Dejar entrar a Crok

Chrome deja que otra app entre en tu navegador solo cuando tú lo dices, en dos pasos:

1. **Una vez:** en Chrome, abre `chrome://inspect/#remote-debugging` y activa **Allow remote debugging for this browser instance** (Chrome 144 o posterior). Se mantiene activado, también tras reiniciar, hasta que lo desactives ahí.
2. **En cada sesión:** la primera vez que una sesión de Crok usa el navegador, Chrome pregunta **Allow remote debugging?** Haz clic en **Allow**. Eso es una vez por tarea de Crok Desktop, o una vez por cada ejecución de `crok` en una terminal; Crok espera dos minutos tu respuesta.

Mientras Crok está conectado, Chrome muestra «Chrome is being controlled by automated test software» en todas sus ventanas. Si Chrome no se está ejecutando, Crok lo inicia como lo harías tú; cuando termina una sesión, Chrome sigue en ejecución. Las descargas van donde indiquen los ajustes de tu navegador.

Se aplica la advertencia del propio Chrome: una app a la que lo permites obtiene el mismo control del navegador que tienes tú, incluidos tus sitios con sesión iniciada. Crok sigue preguntando antes de actuar en una página y antes de abrir cada sitio nuevo (consulta [Permisos](#permissions)), y el interruptor solo permite que las apps *pidan*: nada entra sin tu **Allow**. Otros navegadores basados en Chromium funcionan igual cuando su página de inspección tiene el mismo interruptor.

### Un perfil propio de Crok

Para mantener a Crok separado de tu propia navegación, dale un perfil de navegador propio:

```toml
[toolset.browser]
profile = "crok"
```

Crok entonces ejecuta un navegador con el perfil `$CROK_HOME/browser/profile` (o `profile_dir`): en los sitios en los que Crok deba tener la sesión iniciada, inicias sesión una vez en esa ventana. No hace falta permitir nada, el navegador puede ejecutarse sin ventana (`headless = true`) y las descargas van a `$CROK_HOME/browser/downloads`. El navegador se inicia con la primera acción del navegador, o Crok se conecta al que ya se esté ejecutando con ese perfil, y Crok lo cierra cuando la última sesión lo deja sin pestañas. En Crok Desktop, elígelo en **Ajustes** → **Uso del navegador y del ordenador** → **Perfil del navegador**.

### Qué puede hacer el modelo

| Tipo | Acciones |
|---|---|
| Mirar | `screenshot`, `zoom`, `read_page` (los elementos de la página, cada uno con una referencia como `ref_12`), `find`, `get_page_text` |
| Actuar | `navigate` (una dirección, `back`, `forward` o `reload`), `left_click`, `right_click`, `middle_click`, `double_click`, `triple_click`, `hover`, `left_click_drag`, `left_mouse_down`, `left_mouse_up`, `mouse_move`, `scroll`, `scroll_to`, `type`, `key`, `hold_key`, `form_input`, `file_upload`, `wait` |
| Pestañas | `new_tab`, `list_tabs`, `switch_tab`, `close_tab` |
| Depuración | `read_console`, `read_network`, `javascript_exec` |

Los clics y las demás acciones del puntero toman una referencia de elemento de `read_page` o `find`, o un punto de la última captura de pantalla. Cada respuesta termina con las pestañas de la sesión y cuál está activa. Varias llamadas al navegador en una misma respuesta del modelo se ejecutan en orden; cuando una falla, el resto de las llamadas de esa respuesta no se ejecutan, de modo que el modelo vuelve a mirar antes de continuar.

Las páginas no pueden detener el trabajo con un diálogo: las alertas se aceptan, las confirmaciones y los prompts se descartan, y la respuesta indica qué diálogos aparecieron. Las descargas también se informan.

---

## El ordenador (macOS)

En macOS, `computer` ofrece automatización y un compañero de escritorio al estilo Skydive / Freefall en **Crok Desktop** y en la **TUI del terminal**. Lee la pantalla en directo y los elementos `#N` de Accesibilidad, ejecuta comandos locales sin llamar al modelo y muestra un cursor flotante a 60 Hz con indicaciones. Puedes detenerlo desde cualquier app con **Esc × 2**.

### Cuatro modos de ejecución

| Modo | Función |
|---|---|
| `background` | **Predeterminado en Crok Desktop.** Envía eventos a la app de destino en segundo plano mediante Accesibilidad (`press_element`, `type_element`, `focus_element`). Tu puntero no se mueve y puedes trabajar en otras apps. |
| `dry-run` | **Predeterminado en el terminal.** Planifica y muestra dónde actuaría el compañero sin enviar entradas al sistema. |
| `drive` | Usa tu ratón y teclado reales (`CGEventPost`) con tu autorización expresa (`drive_consent = true`). El agente se pausa en cuanto los usas. |
| `guide` | Guía de solo lectura con puntos, círculos, flechas, resaltado y tarjetas de respuesta en Markdown. Tanto el filtro de seguridad como el ejecutor rechazan clics, escritura y pulsaciones. |

### Compañero, Live y Fast Stream

En la TUI, la conexión Live pertenece a la sesión que la inició. Abre `/inbox` para revisar otras sesiones mientras sigue activa. Vuelve a la sesión original para enviar una petición o consultar las respuestas. Usa `/computer-use stop` desde cualquier sesión de esa TUI para cancelar Live, incluso durante la conexión inicial. **Al cambiar de sesión se sigue compartiendo la pantalla.**

Al activar el uso del ordenador en Crok Desktop o el terminal, dispones de estas funciones.

- **Barra de menús y cuadro flotante.** Haz clic en el cursor de la barra de menús de macOS, pulsa **`⇧⌘Space`** o elige **Tarea → Compañero de uso del ordenador**. Al abrir el cuadro de comandos o mantener pulsado **`⌃Space`**, se preparan ScreenCaptureKit y la tabla `#N` de Accesibilidad para que el primer turno no tenga que esperar la inicialización de la captura.
- Pulsa **Live** en el cuadro o ejecuta `/computer-use live start` en la TUI para mantener una conexión WebSocket con Gemini Live u OpenAI Realtime. Ambos reciben imágenes de pantalla y pueden llamar a herramientas (`act`, `find`, `draw`, `say`, `stop`). En el terminal, las peticiones y respuestas son de texto. Crok Desktop admite voz.
- **SSE línea a línea con todos los proveedores.** Incluso sin clave de Gemini Live u OpenAI Realtime y **sin proyecto abierto** en Crok Desktop, Fast Stream (`live_backend = "fast"` o como alternativa automática) recibe comandos Freefall de texto por SSE desde OpenRouter, Anthropic, OpenAI o Gemini. Ejecuta la primera línea al recibir `\n` mientras se genera la segunda.
- **Comandos locales en menos de 10 ms.** Se ejecutan sin llamar al modelo `scroll down`, `scroll up`, `page down`, `page up`, `again`, `undo`, `redo`, `copy`, `paste`, `next tab`, `zoom in`, `open Safari`, `open github.com`, `stop`. Con un navegador en primer plano también están disponibles `reload`, `back`, `forward`, `new tab`, `find`.
- **Identificación semántica `@"target"` y elementos `#N`.** Los modelos y las herramientas Live pueden señalar controles con `click @"Send button"`, `scroll @"second tab" 0 -5` o `action: "find"` (devuelve `@t1`). La búsqueda local en el árbol de Accesibilidad tarda `< 2 ms`, da prioridad a menús y diálogos abiertos y admite funciones, ordinales y coincidencias en chino, japonés y coreano.
- **Prompt de sistema `<computer_use>`.** Con `[features].computer_use = true` en macOS, el agente principal recibe un bloque dinámico `<computer_use>` para el modo actual (`background` / `guide` / `drive` / `dry-run`), el ámbito privado de una app, referencias `#N` / `@"target"`, lotes `command_lines` de hasta seis pasos, observación automática, protección ante texto de pantalla no fiable y notas delimitadas por app.
- **Menos latencia.** El puente local mantiene una conexión `TCP_NODELAY` y `wait_change` reanuda la ejecución al estabilizarse la pantalla. La observación tras actuar (`auto_observe_after_act = true`) reduce a la mitad los intercambios con el modelo. Cada `CGEvent` envía hasta 20 unidades UTF-16. Los intervalos entre clics, arrastres y combinaciones son más cortos y el compañero se mueve deprisa (`companion_speed = "fast"`).
- **Compañero a 60 Hz y guía.** El cursor en forma de gota sigue curvas de Bézier y muestra ondas de clic, la señal del micrófono, la latencia y el estado. Las confirmaciones se pausan al pasar el puntero y descartan entradas inyectadas durante 0,5 s para evitar clics accidentales. La guía dibuja 15 formas, entre ellas `circle`, `box`, `arrow`, `highlight`, `step`, `card`, `answer`.
- **Puente entre terminal y escritorio.** Con Crok Desktop abierto, `crok` se conecta automáticamente por un puente local autenticado persistente (`127.0.0.1`, puerto efímero y token aleatorio de 32 bytes en `$CROK_HOME/computer-bridge.json`, permisos `0600`). Las sesiones comparten la captura de ScreenCaptureKit, `wait_change`, los elementos de Accesibilidad y el compañero flotante.

### Privacidad y seguridad

- **Captura de una sola app.** Selecciona **Privado (una app)** (`capture_mode = "app"`, `target_app = "Safari"`) para limitar la captura, los elementos de Accesibilidad y los clics a una sola instancia (`pid + launch time`). Si se cierra o no tiene ventanas, no se comparte ninguna imagen.
- **Protección de contraseñas.** Con `hide_password_managers = true` (valor predeterminado), las ventanas de gestores conocidos como 1Password, Bitwarden, Acceso a Llaveros, KeePassXC y Dashlane se ocultan antes de enviar imágenes desde el Mac. La transmisión se pausa al enfocar un campo de contraseña.
- **Acciones protegidas.** Se bloquean comandos de shell peligrosos u ofuscados y combinaciones para bloquear, cerrar sesión o forzar la salida. En segundo plano y en modo privado también se bloquean los atajos globales. Salir de una app (`⌘Q`), cerrar ventanas o pestañas (`⌘W`) e introducir credenciales o contraseñas requieren confirmación incluso con `confirmations = false` o autorización de sesión.
- **Detener y tomar el control.** En cualquier modo, pulsa **Esc dos veces** en un segundo para detener el turno y soltar teclas y botones. En `drive` y `dry-run`, mover el ratón o escribir pausa el agente inmediatamente. Elige `sensitive`, `standard` o `assistive` para punteros de cabeza o mandos.
- **Notas por app y seis tiempos de ejecución.** Guarda consejos breves en `$CROK_HOME/computer-app-notes.json`. Se envían solo cuando la app está activa, sin marcadores de estructura del prompt y delimitados como datos no fiables. Consulta los tiempos con `/computer-use replay`.

### Permisos de macOS

macOS pide estos permisos para Crok Desktop o la app de terminal en la que se ejecuta Crok.

- **Grabación de pantalla** para capturar imágenes en directo.
- **Accesibilidad** para leer elementos `#N`, hacer clic en segundo plano y enviar entradas.
- **Monitorización de entrada** para detectar Esc × 2 y devolverte el control en cuanto uses el ratón o el teclado.
- **Micrófono** (opcional) para pulsar y hablar o mantener una conversación de voz en Live en Crok Desktop.

Concédelos en **Ajustes del Sistema → Privacidad y seguridad**. Crok Desktop muestra los cuatro en **Ajustes → Uso del navegador y del ordenador** con un botón **Permitir…** por cada permiso pendiente.

Todas las versiones de Crok Desktop se firman con el mismo certificado, así que estos permisos se conservan cuando se actualiza. En una terminal, pertenecen a la app de terminal, que una actualización de Crok no toca.

### Comandos de barra de `/computer-use`

| Comando | Función |
|---|---|
| `/computer-use [on\|off]` | Alterna o establece `[features].computer_use` |
| `/computer-use mode <dry-run\|background\|drive\|guide>` | Cambia el modo de ejecución |
| `/computer-use live [start\|stop\|status\|backend <auto\|gemini\|openai\|fast>]` | Controla la conexión WebSocket de Live o la transmisión rápida por SSE línea a línea |
| `/computer-use speed <slow\|normal\|fast>` | Ajusta la velocidad del cursor (por defecto `fast`) |
| `/computer-use auto-observe <on\|off>` | Activa o desactiva la observación tras actuar (por defecto `on`) |
| `/computer-use capture <screen\|app> [AppName]` | Alterna entre pantalla completa y captura privada de una app |
| `/computer-use target <AppName\|clear>` | Fija o borra la app de destino |
| `/computer-use drive-consent <on\|off>` | Autoriza o revoca el control del ratón y el teclado en `drive` |
| `/computer-use tolerance <sensitive\|standard\|assistive>` | Ajusta la sensibilidad para recuperar el control del puntero |
| `/computer-use confirm <on\|off>` | Cambia las confirmaciones generales (salir, cerrar e introducir credenciales siempre requieren confirmación) |
| `/computer-use privacy <on\|off>` | Activa o desactiva la ocultación de gestores de contraseñas y campos seguros |
| `/computer-use notes [list\|add <App> <note>\|rm <App> [idx]]` | Gestiona las notas por app de `$CROK_HOME/computer-app-notes.json` |
| `/computer-use do <request>` | Ejecuta una acción local sin modelo, la envía a Live o la ejecuta por SSE línea a línea |
| `/computer-use prompt` | Imprime el bloque `<computer_use>` del prompt de sistema actual |
| `/computer-use status` / `doctor` | Comprueba el modo, los permisos, la conexión del puente y la telemetría reciente |
| `/computer-use replay` | Muestra la tabla de seis tiempos de la última ejecución (`$CROK_HOME/computer-runs/`) |
| `/computer-use stop` | Activa la parada de emergencia, termina Live y suelta teclas y botones |

Algunas cosas lo mantienen predecible:

- Las capturas se reducen a 1568 píxeles de lado largo (unos 1,15 megapíxeles). Una comparación de luminancia a 256 × 160 descarta las imágenes sin cambios. Antes del clic se rechazan acciones sobre imágenes de más de 1,5 s con cambios locales de píxeles o elementos desplazados más de 1 punto.
- Solo una sesión a la vez controla el ratón y el teclado. A otra sesión que lo intente se le dice que el ordenador está en uso, hasta que la primera lleve dos minutos inactiva o haya salido.
- Solo el agente principal recibe la herramienta `computer`; los subagentes no.
- Las teclas y los botones se sueltan al completar, fallar o detener la acción. `hold_key` y `wait` duran como máximo 60 segundos. Cada `scroll` avanza hasta 30 pasos.

Para detener una acción, pulsa **Esc dos veces**, usa el ratón o teclado en `drive`, pulsa `Ctrl+C` en el terminal o haz clic en el botón de parada del compañero.

---

## Permisos

Ambas herramientas pasan por las mismas aprobaciones que cualquier otra herramienta (consulta [Permisos y seguridad](22-permissions-and-safety.md)):

- **Mirar no requiere confirmación.** Las capturas, `observe`, `find`, leer páginas, buscar texto, abrir y cambiar pestañas, desplazarse en el navegador, mover el puntero, usar `point`/`draw`/`clear_drawings`/`say` en la guía y consultar la consola o las peticiones de red equivalen a leer un archivo.
- **Abrir una dirección es un web fetch**: `navigate` se pregunta por sitio, y se le aplican las reglas `WebFetch(domain:…)` y los dominios recordados. Ir atrás, adelante o recargar no pregunta.
- **Actuar pregunta primero**: hacer clic, pulsar elementos `#N`, escribir y las demás acciones que cambian una página o la pantalla. Responde **Sí, permitir acciones del navegador durante esta sesión** (o **Sí, permitir el uso del ordenador durante esta sesión**) para dejar de recibir la pregunta hasta que termine la sesión.
- **Las acciones sensibles siempre piden permiso.** `javascript_exec`, `file_upload`, salir de una app (`⌘Q`), cerrar ventanas o pestañas (`⌘W`), los atajos destructivos y los campos de contraseña o credenciales quedan fuera de la autorización de sesión. Desactiva los scripts o las subidas con `[toolset.browser] javascript = false` o `file_upload = false`.

Always-approve y Auto-review se aplican igual que a las demás herramientas. Para mantener el navegador en ciertos sitios, define `allowed_domains` o `blocked_domains` bajo `[toolset.browser]`; `navigate` rechaza los demás.

---

## Elegir un modelo

Cualquier modelo que llame a herramientas puede usar ambas. Las capturas requieren un modelo con visión. Los modelos de texto pueden usar `read_page`, `find` y `get_page_text` en el navegador y consultar la tabla `#N` de Accesibilidad del ordenador con `observe`.

---

## Configuración

```toml
[toolset.browser]
profile = "user"                       # "user": your own browser, signed in as you; "crok": a profile of Crok's own
# executable = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
headless = false                       # true = no window (profile = "crok" only)
# profile_dir = "/Users/me/crok-browser"   # absolute path; "crok": its profile (default: $CROK_HOME/browser/profile)
                                       # "user": the browser's user data folder, when it is not the usual one
# allowed_domains = ["example.com"]    # hosts navigate may open, subdomains included (default: any)
blocked_domains = []                   # hosts navigate refuses, subdomains included
javascript = true                      # offer javascript_exec
file_upload = true                     # offer file_upload

[toolset.computer]
mode = "dry-run"                       # "dry-run" | "background" (Desktop default) | "drive" | "guide"
drive_consent = false                  # required before "drive" mode can move the real mouse/keyboard
capture_mode = "screen"                # "screen" (whole display) | "app" (Private: single app only)
# target_app = "Safari"                # app name or bundle ID (required when capture_mode = "app")
confirmations = true                   # ask before send/delete/pay/credentials (quit & close always ask)
hide_password_managers = true          # black out password managers and pause on focused secure fields
pointer_tolerance = "standard"         # "sensitive" | "standard" | "assistive"
auto_observe_after_act = true          # reactively wait for screen settle and attach fresh frame after acting
companion_speed = "fast"               # "slow" | "normal" | "fast" (companion cursor flight speed)
live_backend = "auto"                  # "auto" | "gemini" | "openai" | "fast" (Live WebSocket or SSE Fast Stream)
# live_model = "gemini-2.5-flash-native-audio-preview-12-2025"  # optional override for Live WebSocket model
# fast_stream_model = "google/gemini-2.5-flash"                 # optional override for Fast SSE Stream model
live_audio_out = true                  # play native voice replies during Live WebSocket sessions with barge-in
speak_replies = false                  # opt-in macOS on-device speech for companion replies
drawings_visible = true                # let the model see its own guide drawings in full-screen frames
stale_ms = 1500                        # drop actions on frames older than this when local pixels changed
app_notes = true                       # include per-app hints from $CROK_HOME/computer-app-notes.json
show_companion = true                  # floating Skydive teardrop companion overlay (Crok Desktop)
follow_cursor = true                   # companion rests near pointer when idle (Crok Desktop)
menu_bar_companion = true              # menu bar icon and quick command popover (Crok Desktop)
```

Todas las claves están listadas en la [Referencia de configuración](26-config-reference.md).

---

## Solución de problemas

| Qué ves | Qué hacer |
|---|---|
| «No Chromium-based browser was found» | Instala Chrome, Chromium, Edge o Brave, o define `[toolset.browser] executable`. |
| «Google Chrome is running, but it does not let Crok connect» | Activa **Allow remote debugging for this browser instance** en `chrome://inspect/#remote-debugging` (Chrome 144 o posterior). Si tu navegador no tiene ese interruptor, define `[toolset.browser] profile = "crok"`. |
| «Google Chrome refused the connection» | Haz clic en **Allow** cuando Chrome pregunte. **Cancel**, cerrar el diálogo y **Turn off in settings** lo rechazan todos; la siguiente acción del navegador vuelve a preguntar. |
| «refused the connection without asking» | Chrome pregunta en una de sus ventanas y no había ninguna abierta. Abre una ventana de Chrome e inténtalo de nuevo. |
| «No one answered … within 120 s» | Puede que el diálogo esté detrás de otras ventanas o en otro escritorio. Inténtalo de nuevo y búscalo en Chrome. |
| El navegador te pide iniciar sesión de nuevo | Con `profile = "crok"`, el navegador de Crok tiene su propio perfil: inicia sesión una vez en su ventana, o usa `profile = "user"` para trabajar en tu propio navegador. |
| Las capturas del ordenador fallan o solo muestran el escritorio | Concede Grabación de pantalla a la app en la que se ejecuta Crok, y luego cierra y vuelve a abrir esa app. |
| Los clics y la escritura no funcionan | Concede Accesibilidad a la app que ejecuta Crok y comprueba si `[toolset.computer] mode` está en `dry-run` o `guide`. |
| «drive_consent_required» en modo Drive | Activa **Permitir modo Drive** en los ajustes de Crok Desktop o ejecuta `/computer-use drive-consent on`. |
| Esc × 2 o mover el ratón no interrumpe la acción | Concede **Monitorización de entrada** a Crok Desktop o al terminal en **Ajustes del Sistema → Privacidad y seguridad**. |
| «Screen paused: a password field is focused» | La protección de privacidad está activa. Sal del campo de contraseña o completa el inicio de sesión para reanudar la transmisión. |
| Ajustes del Sistema muestra Crok Desktop activado, pero Crok dice que no está permitido | El permiso se concedió a una copia firmada de otra manera (una versión con firma ad hoc anterior a la actualización). Quita Crok Desktop de esa lista con **−** y vuelve a permitirlo. |
| «Computer use is in use by another Crok session» | Otra sesión está usando el ordenador; se libera dos minutos después de la última acción de esa sesión, o cuando sale. |
| Las herramientas faltan tras activarlas | Se leen cuando empieza una sesión: reinicia Crok, o inicia una tarea nueva en Crok Desktop. |
