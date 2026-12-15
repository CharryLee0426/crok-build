Crok Desktop 2.2.2 es la app nativa de macOS de este fork. Incluye crok, el entorno de ejecución del agente y la interfaz de terminal `crok`, así que no hay que instalar nada más. Sigue a la 2.2.1, que añadió equipos de agentes Google A2A y superficies interactivas A2UI v1.0. La 2.2.2 hace que esas tarjetas interactivas aparezcan en la conversación sin configurar nada en todos los clientes, lleva el Resumen a una tarjeta sobre la conversación que también muestra lo que ha costado la sesión, hace que `--permission-mode` se aplique a toda la sesión y corrige los errores que encontró una nueva batería de pruebas sin conexión.

Esta versión la compila y publica GitHub Actions, nada más fusionarse su pull request, como la 2.2.1.

### Instalación

1. Descarga la imagen de disco que corresponda a tu versión de macOS y ábrela. La tabla de **Qué imagen de disco descargar** dice cuál.
2. Arrastra **Crok Desktop** a **Aplicaciones**.
3. Abre Crok Desktop desde Aplicaciones. Esta compilación no está notarizada, así que la primera vez macOS dirá que no puede verificar la app: cierra el aviso, abre **Ajustes del Sistema › Privacidad y seguridad**, haz clic en **Abrir igualmente** junto al mensaje de Crok Desktop y confirma. Solo hay que hacerlo una vez.
4. Inicia sesión en **Ajustes › Cuentas** con OpenRouter, OpenAI Codex, una clave de API de Anthropic, una clave de API de DeepSeek, una clave de Meta Model API o una clave de GLM Coding Plan.

Requiere macOS 14 Sonoma o posterior en Apple silicon (M1 o posterior).

### Qué imagen de disco descargar

Ambas imágenes son Crok Desktop 2.2.2 y contienen las mismas funciones. Solo cambia el SDK de macOS con el que se compilaron, que decide si el marco de la ventana usa el Liquid Glass de Apple:

| Imagen de disco | Compilada con | Úsala en | Barra de título |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.2-arm64-macOS26-SDK.dmg` | SDK {{SDK26}} de macOS | macOS 26 y posterior | Liquid Glass |
| `Crok-Desktop-2.2.2-arm64-macOS15-SDK.dmg` | SDK {{SDK15}} de macOS | macOS 14 y 15 | Desenfoque esmerilado dentro de la ventana |

En macOS 26 y posterior, prefiere la imagen del SDK de macOS 26 para la barra de título Liquid Glass. En macOS 14 o 15, usa la imagen del SDK de macOS 15. También funciona en versiones posteriores, así que si no sabes qué macOS tienes, es la opción segura. El área de entrada se dibuja igual en ambas imágenes.

`crok-2.2.2-aarch64-apple-darwin.tar.gz` es la interfaz de terminal `crok` por sí sola, para un Mac donde no quieras la app: descomprímela y pon `crok` en tu `PATH`. Las apps del teléfono se describen en **Apps del teléfono**. `SHA256SUMS.txt` enumera el SHA-256 de cada descarga, y `SHA256SUMS.txt.sig` es la firma de esa lista, que comprueba el actualizador.

### Apps del teléfono

La app Crok para iPhone y Android sigue las sesiones de tus ordenadores, muestra sus respuestas, solicitudes de permiso, preguntas y superficies interactivas A2UI, y permite empezar o dirigir tareas desde cualquier lugar. Ambas apps llevan la versión de publicación `2.2.2`. Sus tarjetas A2UI ahora funcionan como las de Crok Desktop: aceptan tarjetas en los formatos anteriores A2UI v0.8 y v0.9 además de v1.0, muestran Markdown en el texto de una tarjeta, abren los enlaces de una tarjeta y dibujan los botones secundarios como lo hace la plataforma. En Android, un selector de opción única conserva lo elegido, la acción de una tarjeta solo se envía cuando la tarjeta supera sus comprobaciones, y una tarjeta que el agente cerró deja un breve aviso en lugar de desaparecer. Instálalas sobre las de la 2.2.1 para obtener estos cambios; en Android, **Perfil** también puede buscar e instalar la actualización, como añadió la 2.2.1. Los tres archivos inician sesión en el relé de producción.

- **Android 8.0 o posterior:** descarga `Crok-Android-2.2.2.apk` en el teléfono y ábrelo, permitiendo a tu navegador instalar apps cuando Android lo pida, o ejecuta `adb install -r Crok-Android-2.2.2.apk`. Va firmado con la clave de publicación que introdujo la 2.0.0, así que se instala sobre el APK de una versión anterior. Un APK de Crok que hayas compilado tú va firmado con otra clave y bloquea la instalación: elimínalo antes con `adb uninstall dev.chenli.crok.mobile`, o desde los ajustes del teléfono.
- **iPhone y iPad, iOS 17 o posterior:** `Crok-iOS-2.2.2-unsigned.ipa` no está firmado, porque una app para dispositivos iOS se firma con el Apple ID de quien la instala. Instálalo con una herramienta de instalación lateral como AltStore o Sideloadly, que lo firma con tu Apple ID. Con un Apple ID gratuito, iOS deja de abrir la app a los 7 días hasta que la instales otra vez. Para compilarla tú mismo, usa la configuración **Release**: el botón Run de Xcode compila Debug, que inicia sesión en el relé de pruebas.
- **Simulador de iOS:** `Crok-iOS-2.2.2-Simulator.zip` se descomprime en `Crok.app`, para `xcrun simctl install booted Crok.app` en un Mac con Xcode.

Para iniciar sesión en el teléfono, toca **Continuar con GitHub o Google**, inicia sesión en la página que se abre en https://crok.chenli.dev y toca **Aprobar**. Después vincula cada ordenador: ejecuta `crok remote login` en él y escanea el código QR que muestra desde **Ajustes › Vincular un ordenador** en la app, o aprueba el ordenador en la página web que se abre.

### Novedades principales

- **Tarjetas A2UI interactivas en la conversación, sin configuración.** Cuando un agente crea una tarjeta interactiva, ahora aparece en la conversación en Crok Desktop, la app web, iOS y Android sin configurar nada; en la 2.2.1 la herramienta de tarjetas faltaba en los conjuntos de herramientas predeterminados y sus actualizaciones en vivo nunca llegaban a la app. La herramienta de tarjetas está en todos los conjuntos de herramientas predeterminados, mostrar una tarjeta nunca pide permiso ni frena el modo plan o el modo auto, y lo que escribes o eliges en una tarjeta se conserva cuando el agente la actualiza. En Crok Desktop una tarjeta es una fila de la transcripción: mantiene toda su altura, vuelve a estar ahí cuando reabres la conversación, la búsqueda la encuentra y se incluye en la exportación a Markdown. Las tarjetas en los formatos anteriores A2UI v0.8 y v0.9 funcionan junto a las de v1.0.
- **El Resumen es una tarjeta sobre la conversación, con el coste de la sesión.** El Resumen deja el panel lateral y pasa a una tarjeta en la esquina superior derecha de la conversación. Muéstrala u ocúltala con su botón de la barra de herramientas o con ⌥⌘O, o pliégala en un resumen de una línea; Crok Desktop recuerda la elección. La tarjeta conserva Revisión, Pull requests y Subagentes, y añade lo que ha costado la sesión hasta ahora, según el propio registro de crok. Un coste que crok no ha comunicado aparece como desconocido, nunca como $0.00, y uno estimado o parcial se marca como tal. Mientras la tarjeta está abierta, la transcripción se desplaza a la izquierda para que tus mensajes nunca queden debajo de ella; en una ventana demasiado estrecha para eso, la tarjeta se pliega. Los enlaces a Archivos, Terminal, Chat lateral, Navegador y Plugins siguen en el panel lateral.
- **`--permission-mode` se aplica a toda la sesión.** `crok -p … --permission-mode acceptEdits` ahora aprueba las ediciones por sí solo, tanto en ejecuciones sin interfaz como en la interfaz de terminal. Antes, la opción solo llegaba a los subagentes. El `defaultMode` gestionado de tu organización sigue prevaleciendo sobre la opción, y la opción prevalece sobre el `defaultMode` de tus propios ajustes de usuario, de proyecto y locales.
- **Correcciones halladas por una nueva batería de pruebas.** Cada parte que añade este fork tiene ahora pruebas sin conexión, y encontraron estos errores, todos corregidos:
  - A2A: una delegación fallida ya no se queda en «working»; una tarea que espera una respuesta tuya o un inicio de sesión ya no se marca como completada, y cierra su stream; una tarea cancelada sigue cancelada cuando llega una actualización tardía; una petición mal formada recibe un error JSON-RPC como es debido; y a un agente del equipo se le puede nombrar por su nombre visible además de por su id.
  - A2UI: un enlace que esconde un script tras un tabulador o un carácter de control se rechaza por inseguro, y una actualización dentro de una lista de una tarjeta ya no se pierde.
  - App web: una fila arrastrada se puede soltar en el último lugar, y el zoom con pellizco en el visor de fotos ya no se deshace al soltar.
  - `crok upgrade` en Linux ya no falla con «text file busy».

### Control remoto

Todos los crok de esta versión, como los de la 2.2.1, inician sesión en el relé de producción en https://crok.chenli.dev y conservan la sesión que ya tienen. La app web del relé ahora muestra Markdown en los encabezados y las leyendas de las tarjetas y acepta los formatos de tarjeta anteriores A2UI v0.8 y v0.9, y el relé ya no vuelve a escribir los comandos, las preguntas pendientes y los adjuntos de un ordenador cuando no han cambiado. Actualiza cada ordenador a crok 2.2.2 e instala las apps del teléfono de esta versión para tener las correcciones de A2UI en todas partes.

### Feedback y Agent Observability

El informe no cambia respecto a la 2.2.1: cada crok informa de cada llamada a un modelo que hace, con sus turnos, ejecuciones de herramientas, pasos y comprobaciones de seguridad, a [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) en el stack de Grafana Cloud del mantenedor, y `crok version --json` muestra el host en `agentObservability`. Un pulgar arriba o abajo desde Crok Desktop o el terminal se registra en la conversación de ese turno y como el gauge `crok_feedback_rating`; retirarlo se registra como neutral.

Para desactivar el informe, añade `agent_observability = false` en `[features]` de `~/.crok/config.toml`, o define `CROK_AGENT_OBSERVABILITY=0`. Para informar a tu propio stack, escribe `~/.crok/agento11y.env` con `crates/codegen/xai-grok-agento11y/setup.sh` del repositorio.

### Para desarrolladores

- Pruebas: todas las baterías se ejecutan sin conexión, sin modelo, sin red y sin un `~/.crok` con sesión iniciada. `make test` ejecuta las rápidas y `make test-e2e` las que compilan el binario completo o manejan un navegador; la sección **Testing** de `README.md` las enumera. Cubren los crates del fork, el binario `crok` de extremo a extremo frente a un modelo simulado con guion (CLI, ejecuciones sin interfaz, ACP, la TUI en un pseudoterminal), las unidades, los componentes de React y las funciones de Convex del relé, el puente de telemetría y los scripts.
- CI: `.github/workflows/a2ui-e2e.yml` renderiza tarjetas A2UI en macOS, el Simulador de iOS y Android y guarda las capturas de pantalla, `.github/workflows/overview-e2e.yml` hace lo mismo con la tarjeta del Resumen, y el trabajo Checks ahora ejecuta las baterías de vitest del relé.
- Permisos: `--permission-mode` es ahora un nivel de la resolución de permisos, entre el `defaultMode` gestionado y el `defaultMode` de los ajustes de usuario, de proyecto y locales, y queda registrado como procedente de la línea de comandos. `bypassPermissions` y `auto` siguen saliendo de las opciones de arranque, y el modo líder avisa de que los demás modos no tienen efecto en él.
- A2UI: `render_a2ui` está en los conjuntos de herramientas predeterminado y principal y cuenta como de solo lectura para los permisos, y en `x.ai/a2ui/action` el modelo de datos editado de la tarjeta se sincroniza de vuelta antes de pasarle el prompt al agente.
- Las versiones las hace `.github/workflows/release.yml` como antes: cuando una pull request que sube `VERSION` se fusiona en `main`, compila, comprueba y firma cada archivo, ejecuta la puerta de evaluación y publica la versión con las notas de `release/notes/v2.2.2/`.

### Firma

La 2.2.2 va firmada por el mismo certificado «Crok Code Signing» que la 2.2.1, la 2.2.0, la 2.1.1, la 2.1.0, la 2.0.4, la 2.0.3, la 2.0.2, la 2.0.1, la 2.0.0, la 1.5.2 y la 1.5.3. macOS vincula los permisos de privacidad a la firma, así que lo que autorizaste para la 2.2.1 (Grabación de pantalla, Accesibilidad, micrófono, reconocimiento de voz) se conserva en la 2.2.2. La compilación no está notarizada, así que una instalación nueva necesita una vez el paso **Abrir igualmente** de arriba.

La app de Android va firmada con la clave de publicación que introdujo la 2.0.0. La app de iOS no está firmada, como explica **Apps del teléfono**. La lista firmada de sumas de comprobación es otra cosa: permite al actualizador comprobar una descarga, y no cambia cómo trata macOS a la app.

### Actualizar desde la 2.2.1

Usa **Crok Desktop › Buscar actualizaciones…**, o `crok upgrade` en un terminal con Crok Desktop cerrado. Esta actualización se hace en el sitio, dentro de la app instalada, `Crok Desktop.app`, así que conserva su lugar en el Dock y en Finder y no queda ninguna copia antigua en la Papelera. La actualización toma la imagen compilada con el mismo SDK que la app instalada (macOS26-SDK o macOS15-SDK), nunca la otra.

El inicio de sesión en tus proveedores de modelos, los ajustes, las tareas y el relé se conservan: la 2.2.2 habla con el mismo relé de producción que la 2.2.1. Actualiza a crok 2.2.2 cada ordenador que uses con el relé e instala las apps del teléfono de esta versión, como dice **Apps del teléfono** arriba.

### Detalles

- Incluye crok `{{CROK_VERSION}}`.
- Compilada por GitHub Actions desde la etiqueta `desktop-v2.2.2` en `{{COMMIT}}` de `main`. La imagen del SDK de macOS 26 se compiló con Xcode {{XCODE26}} y el SDK {{SDK26}} de macOS, la imagen del SDK de macOS 15 con Xcode {{XCODE15}} y el SDK {{SDK15}} de macOS, y el `crok` independiente con el SDK {{TUI_SDK}} de macOS.
- Ambas imágenes son arm64, están firmadas por el certificado Crok Code Signing y no están notarizadas, y ambas funcionan en macOS 14 Sonoma o posterior.
- La app de iOS (`dev.chenli.crok.mobile`) es una compilación Release hecha con Xcode {{XCODE26}}; la app de Android es una compilación release para Android 8.0 o posterior.
- Las sumas de comprobación SHA-256 están al final de estas notas y en `SHA256SUMS.txt`, que también cubre las apps del teléfono. `release/README.md` del repositorio explica cómo comprobar a mano la firma de la lista.
