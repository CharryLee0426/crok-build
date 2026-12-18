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

La herramienta `computer` hace capturas de la pantalla principal y mueve el puntero, hace clic, se desplaza y escribe con el ratón y el teclado reales. macOS pide dos permisos, para la app en la que se ejecuta Crok (tu app de terminal, o Crok Desktop):

- **Grabación de pantalla**, para hacer capturas.
- **Accesibilidad**, para mover el puntero, hacer clic y escribir.

Concédelos en **Ajustes del Sistema → Privacidad y seguridad**. Crok Desktop muestra ambos en **Ajustes → Uso del navegador y del ordenador**, con un botón que le pide a macOS el que falte.

Todas las versiones de Crok Desktop se firman con el mismo certificado, así que estos permisos se conservan cuando se actualiza. En una terminal, pertenecen a la app de terminal, que una actualización de Crok no toca.

Algunas cosas lo mantienen predecible:

- Las capturas se escalan para ajustarse a 1568 píxeles en el lado largo (unos 1,15 megapíxeles). El modelo señala en píxeles de la captura, y Crok los traslada de vuelta a la pantalla.
- Solo una sesión a la vez controla el ratón y el teclado. A otra sesión que lo intente se le dice que el ordenador está en uso, hasta que la primera lleve dos minutos inactiva o haya salido.
- Solo el agente principal recibe la herramienta `computer`; los subagentes no.
- Las teclas y los botones del ratón que el modelo mantiene pulsados se sueltan cuando la acción termina o falla. `hold_key` y `wait` duran 60 segundos como máximo, y un `scroll` mueve 30 pasos como máximo.

Para detener a Crok a mitad de una acción, detén el turno: `Ctrl+C` en la terminal, o el botón de detener en Crok Desktop.

---

## Permisos

Ambas herramientas pasan por las mismas aprobaciones que cualquier otra herramienta (consulta [Permisos y seguridad](22-permissions-and-safety.md)):

- **Mirar se ejecuta sin preguntar**: las capturas de pantalla, leer una página, buscar texto, abrir y cambiar de pestaña, desplazarse en el navegador, mover el puntero y leer la consola o las solicitudes de red se tratan como leer un archivo.
- **Abrir una dirección es un web fetch**: `navigate` se pregunta por sitio, y se le aplican las reglas `WebFetch(domain:…)` y los dominios recordados. Ir atrás, adelante o recargar no pregunta.
- **Actuar pregunta primero**: hacer clic, escribir y las demás acciones que cambian una página o la pantalla. Responde **Sí, permitir acciones del navegador durante esta sesión** (o **Sí, permitir el uso del ordenador durante esta sesión**) para dejar de recibir la pregunta hasta que termine la sesión.
- **Los scripts y las subidas preguntan siempre**: `javascript_exec` ejecuta código en la página, y `file_upload` envía archivos del directorio de trabajo de la sesión (nunca de fuera de él). Desactiva cualquiera de los dos con `[toolset.browser] javascript = false` o `file_upload = false`.

Always-approve y Auto-review se aplican igual que a las demás herramientas. Para mantener el navegador en ciertos sitios, define `allowed_domains` o `blocked_domains` bajo `[toolset.browser]`; `navigate` rechaza los demás.

---

## Elegir un modelo

Cualquier modelo que llame a herramientas puede usar ambas. Las capturas de pantalla necesitan un modelo que lea imágenes: el uso del ordenador depende de ellas. Con un modelo de solo texto, el navegador sigue funcionando mediante `read_page`, `find` y `get_page_text`.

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
| Los clics y la escritura no hacen nada | Concede Accesibilidad a la app en la que se ejecuta Crok. |
| Ajustes del Sistema muestra Crok Desktop activado, pero Crok dice que no está permitido | El permiso se concedió a una copia firmada de otra manera (una versión con firma ad hoc anterior a la actualización). Quita Crok Desktop de esa lista con **−** y vuelve a permitirlo. |
| «Computer use is in use by another Crok session» | Otra sesión está usando el ordenador; se libera dos minutos después de la última acción de esa sesión, o cuando sale. |
| Las herramientas faltan tras activarlas | Se leen cuando empieza una sesión: reinicia Crok, o inicia una tarea nueva en Crok Desktop. |
