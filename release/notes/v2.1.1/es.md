Crok Desktop 2.1.1 es la app nativa de macOS de este fork. Incluye crok, el entorno de ejecución del agente y la interfaz de terminal `crok`, así que no hay que instalar nada más. Sigue a la 2.1.0, que añadió Meta Model API y un cristal más ligero. La 2.1.1 trata de las preguntas del agente: la tarjeta de preguntas de Crok Desktop vuelve a mostrar todas las preguntas y opciones, así que ya no tienes que omitirla, y la web y las apps del teléfono pueden responder ahora a una pregunta que el agente haga en cualquiera de tus ordenadores. El texto pegado en el terminal del panel lateral vuelve a leerse en modo claro.

Esta versión la compila y publica GitHub Actions, nada más fusionarse su pull request, como la 2.1.0.

### Instalación

1. Descarga la imagen de disco que corresponda a tu versión de macOS y ábrela. La tabla de **Qué imagen de disco descargar** dice cuál.
2. Arrastra **Crok Desktop** a **Aplicaciones**.
3. Abre Crok Desktop desde Aplicaciones. Esta compilación no está notarizada, así que la primera vez macOS dirá que no puede verificar la app: cierra el aviso, abre **Ajustes del Sistema › Privacidad y seguridad**, haz clic en **Abrir igualmente** junto al mensaje de Crok Desktop y confirma. Solo hay que hacerlo una vez.
4. Inicia sesión en **Ajustes › Cuentas** con OpenRouter, OpenAI Codex, una clave de API de Anthropic, una clave de API de DeepSeek, una clave de Meta Model API o una clave de GLM Coding Plan.

Requiere macOS 14 Sonoma o posterior en Apple silicon (M1 o posterior).

### Qué imagen de disco descargar

Ambas imágenes son Crok Desktop 2.1.1 y contienen las mismas funciones. Solo cambia el SDK de macOS con el que se compilaron, que decide si el marco de la ventana usa el Liquid Glass de Apple:

| Imagen de disco | Compilada con | Úsala en | Barra de título |
| --- | --- | --- | --- |
| `Crok-Desktop-2.1.1-arm64-macOS26-SDK.dmg` | SDK {{SDK26}} de macOS | macOS 26 y posterior | Liquid Glass |
| `Crok-Desktop-2.1.1-arm64-macOS15-SDK.dmg` | SDK {{SDK15}} de macOS | macOS 14 y 15 | Desenfoque esmerilado dentro de la ventana |

En macOS 26 y posterior, prefiere la imagen del SDK de macOS 26 para la barra de título Liquid Glass. En macOS 14 o 15, usa la imagen del SDK de macOS 15. También funciona en versiones posteriores, así que si no sabes qué macOS tienes, es la opción segura. El área de entrada se dibuja igual en ambas imágenes.

`crok-2.1.1-aarch64-apple-darwin.tar.gz` es la interfaz de terminal `crok` por sí sola, para un Mac donde no quieras la app: descomprímela y pon `crok` en tu `PATH`. Las apps del teléfono se describen en **Apps del teléfono**. `SHA256SUMS.txt` enumera el SHA-256 de cada descarga, y `SHA256SUMS.txt.sig` es la firma de esa lista, que comprueba el actualizador.

### Apps del teléfono

La app Crok para iPhone y Android sigue las sesiones de tus ordenadores, muestra sus respuestas y solicitudes de permiso, y permite empezar o dirigir tareas desde cualquier lugar. Las apps del teléfono de esta versión son nuevas: cuando el agente hace una pregunta, una tarjeta de preguntas sobre el área de entrada te deja elegir sus respuestas o escribir la tuya, y después enviarlas u omitir la pregunta. Instálalas sobre las de la 2.1.0 para tenerlo. Las apps del teléfono de la 2.1.0 y anteriores siguen funcionando: muestran la pregunta como texto con un botón **Skip**. Los tres archivos inician sesión en el relé de producción.

- **Android 8.0 o posterior:** descarga `Crok-Android-2.1.1.apk` en el teléfono y ábrelo, permitiendo a tu navegador instalar apps cuando Android lo pida, o ejecuta `adb install -r Crok-Android-2.1.1.apk`. Va firmado con la clave de publicación que introdujo la 2.0.0, así que se instala sobre el APK de una versión anterior. Un APK de Crok que hayas compilado tú va firmado con otra clave y bloquea la instalación: elimínalo antes con `adb uninstall dev.chenli.crok.mobile`, o desde los ajustes del teléfono.
- **iPhone y iPad, iOS 17 o posterior:** `Crok-iOS-2.1.1-unsigned.ipa` no está firmado, porque una app para dispositivos iOS se firma con el Apple ID de quien la instala. Instálalo con una herramienta de instalación lateral como AltStore o Sideloadly, que lo firma con tu Apple ID. Con un Apple ID gratuito, iOS deja de abrir la app a los 7 días hasta que la instales otra vez. Para compilarla tú mismo, usa la configuración **Release**: el botón Run de Xcode compila Debug, que inicia sesión en el relé de pruebas.
- **Simulador de iOS:** `Crok-iOS-2.1.1-Simulator.zip` se descomprime en `Crok.app`, para `xcrun simctl install booted Crok.app` en un Mac con Xcode.

Para iniciar sesión en el teléfono, toca **Continuar con GitHub o Google**, inicia sesión en la página que se abre en https://crok.chenli.dev y toca **Aprobar**. Después vincula cada ordenador: ejecuta `crok remote login` en él y escanea el código QR que muestra desde **Ajustes › Vincular un ordenador** en la app, o aprueba el ordenador en la página web que se abre.

### Novedades principales

- **Todas las preguntas y opciones en la tarjeta de preguntas de Crok Desktop.** Cuando el agente hacía una pregunta, la tarjeta bajo la conversación quedaba aplastada a unos 40 puntos: solo se veían la primera pregunta y su primera opción, el campo para escribir con tus palabras quedaba oculto y **Continuar** seguía en gris, así que **Omitir** era la única forma de seguir. La tarjeta ocupa ahora la altura que necesita, hasta 320 puntos, y a partir de ahí se desplaza. Cada opción es una fila de ancho completo con su descripción bajo la etiqueta, las preguntas que admiten varias respuestas usan casillas y dicen **Elige todas las que correspondan**, y una opción elegida se puede desmarcar. **Continuar** funciona en cuanto se responde una pregunta y cuenta las preguntas respondidas hasta ahora (**Continuar (1 de 2)**); las preguntas que dejas sin responder se quedan fuera de la respuesta en vez de enviarse vacías. Los textos de la tarjeta están en los seis idiomas de la interfaz.
- **Responde a las preguntas del agente desde cualquier dispositivo.** Una pregunta que el agente hacía en una sesión que sigues en remoto solo se podía responder en el ordenador que la ejecutaba, así que la web y los teléfonos mostraban una sesión en espera sin nada que responder, y una sesión iniciada desde un teléfono veía rechazadas sus preguntas. Ahora la web, iOS y Android muestran una tarjeta de preguntas sobre el área de entrada: una opción, o varias cuando la pregunta lo permite, un campo **Otra respuesta…** para escribir con tus palabras, **Omitir** y **Enviar**, que cuenta las preguntas respondidas hasta el momento (**Enviar (1 de 2)**). La tarjeta se desplaza por dentro, así que el área de entrada sigue a la vista. El ordenador pregunta a la vez, y cuenta la primera respuesta desde cualquier dispositivo: la tarjeta desaparece en todos los demás dispositivos.
- **Preguntas de tus otros ordenadores.** Una sesión de otro ordenador que abras en el terminal o en Crok Desktop hace allí sus preguntas como una local y devuelve tu respuesta. El terminal y Crok Desktop cierran una tarjeta de preguntas que otro dispositivo ya respondió.
- **Texto pegado legible en el terminal del panel lateral.** zsh resalta el texto pegado en vídeo inverso. El terminal del panel lateral tiene un fondo transparente para que se vea el cristal, y en modo claro el texto pegado salía negro sobre un bloque casi negro. Siempre que el terminal tiene que pintar su fondo como un color (vídeo inverso, el carácter bajo un cursor de bloque, un programa que pide los colores del terminal), ahora usa negro o blanco, el que más destaque sobre lo que hay debajo. A un programa que pide el color de fondo en modo claro se le responde blanco en vez de negro.

### Control remoto

Todos los crok de esta versión inician sesión en el relé de producción en https://crok.chenli.dev, como la 2.1.0, y conservan la sesión que ya tienen. El relé de producción sirve los cambios de web de esta versión cuando se publique; lo que ocurre en un ordenador llega con crok 2.1.1 allí.

- **Preguntas en el relé.** crok 2.1.1 pone las preguntas del agente en el relé como un nuevo tipo de solicitud pendiente, junto a las solicitudes de permiso, con todas las preguntas y sus opciones. El relé comprueba cada respuesta con lo que se preguntó, y el agente la recibe como si se hubiera respondido en el ordenador: las opciones elegidas, con tus propias palabras como notas.
- **crok antiguo.** Un ordenador que ejecuta crok 2.1.0 o anterior se guarda sus preguntas, como antes: respóndelas en ese ordenador. Actualízalo a crok 2.1.1 para responder desde cualquier lugar.
- **Apps del teléfono antiguas.** La web muestra la nueva tarjeta en cuanto se publique esta versión. Las apps del teléfono de la 2.1.0 y anteriores muestran una pregunta como su texto con un botón **Skip**, para que el agente pueda seguir; instala las apps del teléfono de esta versión, como dice **Apps del teléfono** arriba, para responderla.

### Feedback y Agent Observability

El informe no cambia respecto a la 2.1.0: cada crok informa de cada llamada a un modelo que hace, con sus turnos, ejecuciones de herramientas, pasos y comprobaciones de seguridad, a [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) en el stack de Grafana Cloud del mantenedor, y `crok version --json` muestra el host en `agentObservability`. Un pulgar arriba o abajo desde Crok Desktop o el terminal se registra en la conversación de ese turno y como el gauge `crok_feedback_rating`; retirarlo se registra como neutral.

Para desactivar el informe, añade `agent_observability = false` en `[features]` de `~/.crok/config.toml`, o define `CROK_AGENT_OBSERVABILITY=0`. Para informar a tu propio stack, escribe `~/.crok/agento11y.env` con `crates/codegen/xai-grok-agento11y/setup.sh` del repositorio.

### Para desarrolladores

- Relé: una solicitud pendiente puede ser `kind: "question"` con `questions: [{question, multiSelect, options: [{label, description?}]}]` (como máximo 8 preguntas de como máximo 12 opciones). `commands:answer` acepta `optionId: "answer"` con `answers: [{question, selected, text?}]`, u `optionId: "skip"`, y lanza `INVALID` ante una respuesta que no encaja con la solicitud. Para los clientes anteriores a las preguntas, `detail` enumera todas las preguntas y `options` es un único Skip. `relay/DESIGN.md` §2, «Questions from any device», y `mobile/DESIGN.md` describen el contrato.
- Puente: `x.ai/ask_user_question` en una sesión reflejada se ofrece en el relé mientras el front end también pregunta; gana la primera respuesta y la tarjeta del otro lado se retira con `x.ai/remote/permission_resolved`. Una sesión que solo ejecuta el puente pregunta en el relé en vez de rechazar la pregunta. Las solicitudes de permiso comparten la misma carrera (`first_answer`).
- `relay/scripts/questions-e2e.mjs` (28 comprobaciones) ejecuta todo el flujo contra un relé local, y `mock-llm.py` tiene un modo «ask me» para ello.
- Escritorio: la lista de preguntas de `ConversationView.swift` mide su propia altura, hasta 320 puntos, y las respuestas parciales dejan fuera las preguntas sin responder (`QuestionResponseTests`). El SwiftTerm incluido en el repositorio (`third_party/SwiftTerm`) usa negro o blanco en lugar de un fondo predeterminado totalmente transparente en el vídeo inverso, el modo de pantalla inversa, el cursor de bloque y los informes de color OSC 10/11 (`TerminalColorTests`).
- Las versiones las hace `.github/workflows/release.yml` como antes: cuando una pull request que sube `VERSION` se fusiona en `main`, compila, comprueba y firma cada archivo, ejecuta la puerta de evaluación y publica la versión con las notas de `release/notes/v2.1.1/`.

### Firma

La 2.1.1 va firmada por el mismo certificado «Crok Code Signing» que la 2.1.0, la 2.0.4, la 2.0.3, la 2.0.2, la 2.0.1, la 2.0.0, la 1.5.2 y la 1.5.3. macOS vincula los permisos de privacidad a la firma, así que lo que autorizaste para la 2.1.0 (Grabación de pantalla, Accesibilidad, micrófono, reconocimiento de voz) se conserva en la 2.1.1. La compilación no está notarizada, así que una instalación nueva necesita una vez el paso **Abrir igualmente** de arriba.

La app de Android va firmada con la clave de publicación que introdujo la 2.0.0. La app de iOS no está firmada, como explica **Apps del teléfono**. La lista firmada de sumas de comprobación es otra cosa: permite al actualizador comprobar una descarga, y no cambia cómo trata macOS a la app.

### Actualizar desde la 2.1.0

Usa **Crok Desktop › Buscar actualizaciones…**, o `crok upgrade` en un terminal con Crok Desktop cerrado. Esta actualización se hace en el sitio, dentro de la app instalada, `Crok Desktop.app`, así que conserva su lugar en el Dock y en Finder y no queda ninguna copia antigua en la Papelera. La actualización toma la imagen compilada con el mismo SDK que la app instalada (macOS26-SDK o macOS15-SDK), nunca la otra.

El inicio de sesión en tus proveedores de modelos, los ajustes, las tareas y el relé se conservan: la 2.1.1 habla con el mismo relé de producción que la 2.1.0. Actualiza a crok 2.1.1 cada ordenador que uses con el relé para que sus preguntas se puedan responder desde cualquier lugar, e instala las apps del teléfono de esta versión, como dice **Apps del teléfono** arriba.

### Detalles

- Incluye crok `{{CROK_VERSION}}`.
- Compilada por GitHub Actions desde la etiqueta `desktop-v2.1.1` en `{{COMMIT}}` de `main`. La imagen del SDK de macOS 26 se compiló con Xcode {{XCODE26}} y el SDK {{SDK26}} de macOS, la imagen del SDK de macOS 15 con Xcode {{XCODE15}} y el SDK {{SDK15}} de macOS, y el `crok` independiente con el SDK {{TUI_SDK}} de macOS.
- Ambas imágenes son arm64, están firmadas por el certificado Crok Code Signing y no están notarizadas, y ambas funcionan en macOS 14 Sonoma o posterior.
- La app de iOS (`dev.chenli.crok.mobile`) es una compilación Release hecha con Xcode {{XCODE26}}; la app de Android es una compilación release para Android 8.0 o posterior.
- Las sumas de comprobación SHA-256 están al final de estas notas y en `SHA256SUMS.txt`, que también cubre las apps del teléfono. `release/README.md` del repositorio explica cómo comprobar a mano la firma de la lista.
