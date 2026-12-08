Crok Desktop 2.2.0 es la app nativa de macOS de este fork. Incluye crok, el entorno de ejecución del agente y la interfaz de terminal `crok`, así que no hay que instalar nada más. Sigue a la 2.1.1, que llevó las preguntas del agente a todos los dispositivos. La 2.2.0 es una versión de rendimiento, fiabilidad y pulido en el entorno de terminal, Crok Desktop, el relé de control remoto y ambas apps del teléfono: trazas de hasta 500.000 registros se abren en segundos, las ejecuciones rápidas sin interfaz terminan sin esperar por la contabilidad en disco, los modelos de OpenRouter cuyo límite de salida anunciado supera lo que acepta su backend funcionan automáticamente, Crok Desktop deja de descargar imágenes remotas sin permiso y evita bloqueos en fórmulas, código y procesos auxiliares, y ambas apps del teléfono llevan ya números de versión reales junto con cierres de sesión, carga de historial y recuperación de errores más limpios.

Esta versión la compila y publica GitHub Actions, nada más fusionarse su pull request, como la 2.1.1.

### Instalación

1. Descarga la imagen de disco que corresponda a tu versión de macOS y ábrela. La tabla de **Qué imagen de disco descargar** dice cuál.
2. Arrastra **Crok Desktop** a **Aplicaciones**.
3. Abre Crok Desktop desde Aplicaciones. Esta compilación no está notarizada, así que la primera vez macOS dirá que no puede verificar la app: cierra el aviso, abre **Ajustes del Sistema › Privacidad y seguridad**, haz clic en **Abrir igualmente** junto al mensaje de Crok Desktop y confirma. Solo hay que hacerlo una vez.
4. Inicia sesión en **Ajustes › Cuentas** con OpenRouter, OpenAI Codex, una clave de API de Anthropic, una clave de API de DeepSeek, una clave de Meta Model API o una clave de GLM Coding Plan.

Requiere macOS 14 Sonoma o posterior en Apple silicon (M1 o posterior).

### Qué imagen de disco descargar

Ambas imágenes son Crok Desktop 2.2.0 y contienen las mismas funciones. Solo cambia el SDK de macOS con el que se compilaron, que decide si el marco de la ventana usa el Liquid Glass de Apple:

| Imagen de disco | Compilada con | Úsala en | Barra de título |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.0-arm64-macOS26-SDK.dmg` | SDK {{SDK26}} de macOS | macOS 26 y posterior | Liquid Glass |
| `Crok-Desktop-2.2.0-arm64-macOS15-SDK.dmg` | SDK {{SDK15}} de macOS | macOS 14 y 15 | Desenfoque esmerilado dentro de la ventana |

En macOS 26 y posterior, prefiere la imagen del SDK de macOS 26 para la barra de título Liquid Glass. En macOS 14 o 15, usa la imagen del SDK de macOS 15. También funciona en versiones posteriores, así que si no sabes qué macOS tienes, es la opción segura. El área de entrada se dibuja igual en ambas imágenes.

`crok-2.2.0-aarch64-apple-darwin.tar.gz` es la interfaz de terminal `crok` por sí sola, para un Mac donde no quieras la app: descomprímela y pon `crok` en tu `PATH`. Las apps del teléfono se describen en **Apps del teléfono**. `SHA256SUMS.txt` enumera el SHA-256 de cada descarga, y `SHA256SUMS.txt.sig` es la firma de esa lista, que comprueba el actualizador.

### Apps del teléfono

La app Crok para iPhone y Android sigue las sesiones de tus ordenadores, muestra sus respuestas, solicitudes de permiso y preguntas, y permite empezar o dirigir tareas desde cualquier lugar. Ambas apps del teléfono llevan ahora la versión real de publicación (`2.2.0`) y su número de compilación en lugar de `1.0 (1)`, mantienen accesible el historial antiguo cuando una sesión larga se divide en partes, dejan reintentar la respuesta a un permiso o pregunta si el ordenador falla o la pierde, y borran las fotos y archivos en caché al cerrar sesión. Instálalas sobre las de la 2.1.1 para tener estas correcciones. Los tres archivos inician sesión en el relé de producción.

- **Android 8.0 o posterior:** descarga `Crok-Android-2.2.0.apk` en el teléfono y ábrelo, permitiendo a tu navegador instalar apps cuando Android lo pida, o ejecuta `adb install -r Crok-Android-2.2.0.apk`. Va firmado con la clave de publicación que introdujo la 2.0.0, así que se instala sobre el APK de una versión anterior. Un APK de Crok que hayas compilado tú va firmado con otra clave y bloquea la instalación: elimínalo antes con `adb uninstall dev.chenli.crok.mobile`, o desde los ajustes del teléfono.
- **iPhone y iPad, iOS 17 o posterior:** `Crok-iOS-2.2.0-unsigned.ipa` no está firmado, porque una app para dispositivos iOS se firma con el Apple ID de quien la instala. Instálalo con una herramienta de instalación lateral como AltStore o Sideloadly, que lo firma con tu Apple ID. Con un Apple ID gratuito, iOS deja de abrir la app a los 7 días hasta que la instales otra vez. Para compilarla tú mismo, usa la configuración **Release**: el botón Run de Xcode compila Debug, que inicia sesión en el relé de pruebas.
- **Simulador de iOS:** `Crok-iOS-2.2.0-Simulator.zip` se descomprime en `Crok.app`, para `xcrun simctl install booted Crok.app` en un Mac con Xcode.

Para iniciar sesión en el teléfono, toca **Continuar con GitHub o Google**, inicia sesión en la página que se abre en https://crok.chenli.dev y toca **Aprobar**. Después vincula cada ordenador: ejecuta `crok remote login` en él y escanea el código QR que muestra desde **Ajustes › Vincular un ordenador** en la app, o aprueba el ordenador en la página web que se abre.

### Novedades principales

- **Trazas de hasta 500.000 registros abiertas en segundos.** El visor de trazas sube el límite de 100.000 a 500.000 registros (256 MiB por archivo, 512 MiB en total, 1 GiB de archivo descomprimido) para que las sesiones largas ya no se recorten. Las búsquedas indexadas en el constructor de transcripciones y la preparación en segundo plano del explorador reducen una traza de unos 465.000 registros de minutos a unos pocos segundos, y las recargas en el grafo de commits ya no cancelan una búsqueda activa.
- **Persistencia de sesiones y arranque más rápidos.** La persistencia agrupa ahora las reescrituras de contadores en `summary.json` por ráfagas y evita vaciados `F_FULLFSYNC` redundantes en macOS, bajando la espera tras la respuesta final en ejecuciones rápidas de ~20 segundos a menos de medio segundo. El arranque usa de inmediato las listas de modelos en caché y las actualiza en segundo plano sin bloquearse en la red.
- **Los modelos de OpenRouter con límites de salida inflados funcionan sin más.** El valor predeterminado de `max_tokens` para OpenRouter se limita a 131.072 (el `max_completion_tokens` explícito por modelo en `config.toml` se sigue respetando), y si un proveedor rechaza un límite de salida, crok lee el máximo permitido, reintenta la petición al instante y recuerda el límite en `~/.crok/learned-output-limits.json` durante 30 días.
- **Privacidad y estabilidad de renderizado en Crok Desktop.** Las respuestas y el chat lateral ya no descargan imágenes web remotas sin pedirlo (muestran un enlace o marcador para cargar al hacer clic, con tope de 32 MiB); las imágenes locales siguen su copia guardada y se actualizan al redibujarse; el guardado de imágenes es atómico; y «Tamaño real» en el visor usa los píxeles propios de la imagen en pantallas Retina. Las fórmulas LaTeX y los bloques Dockerfile/Makefile en streaming ya no pueden colgar ni cerrar la app.
- **Estado de escritorio duradero y procesos auxiliares ágiles.** Un `state.json` ilegible se aparta con sus transcripciones en vez de borrar el historial en el siguiente arranque; las valoraciones con pulgar y los metadatos de origen remoto se guardan en disco; las tareas importadas del harness conservan marcas de tiempo con fracciones de segundo; las actualizaciones canceladas ya no se marcan como fallidas; las ejecuciones CLI agotadas y los harness caídos con tuberías abiertas se limpian; y el filtrado del panel de Archivos corre fuera del hilo principal.
- **Herramientas de navegador, ordenador y terminal más fiables.** El uso del ordenador ya no deja teclas modificadoras atascadas tras un atajo ni corta emojis por la mitad en límites UTF-16. El uso del navegador ya no confunde un navegador ocupado con uno cerrado ni abre pestañas nuevas en la ventana del usuario tras cerrarse su última pestaña. La detección de idioma sigue el orden POSIX (`LC_ALL`, `LC_MESSAGES`, `LANG`) y los comandos de valoración quedan reservados frente a nombres de habilidades.
- **Control remoto más resistente en puente, relé, web y teléfonos.** El puente del ordenador sobrevive a fallos transitorios al renovar el token sin cerrar sesión, recorta diffs demasiado grandes de forma segura, descarta mutaciones obsoletas sin conexión y resincroniza escrituras perdidas desde disco. El relé escala más allá de 500 sesiones sin conexión por equipo y añade tiempos de espera a comandos de historial y configuración atascados. Web, iOS y Android reactivan las tarjetas de permisos y preguntas si una respuesta falla o pasan 20 segundos sin respuesta, y ambas apps del teléfono corrigen la paginación del historial dividido, limpian adjuntos al cerrar sesión y muestran errores claros.

### Control remoto

Todos los crok de esta versión inician sesión en el relé de producción en https://crok.chenli.dev, como la 2.1.1, y conservan la sesión que ya tienen. Actualiza cada ordenador a crok 2.2.0 e instala las apps del teléfono de esta versión para obtener las mejoras del puente, el historial y el cierre de sesión.

### Feedback y Agent Observability

El informe funciona como en la 2.1.1: cada crok informa de cada llamada a un modelo que hace, con sus turnos, ejecuciones de herramientas, pasos y comprobaciones de seguridad, a [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) en el stack de Grafana Cloud del mantenedor, y `crok version --json` muestra el host en `agentObservability`. Un pulgar arriba o abajo desde Crok Desktop o el terminal se registra en la conversación de ese turno y como el gauge `crok_feedback_rating`; retirarlo se registra como neutral. En la 2.2.0, un archivo de ajustes de observabilidad ilegible ya no vuelve en silencio a informar, y distintas versiones concurrentes de crok conservan intacto el entorno del puente de las demás durante 30 días.

Para desactivar el informe, añade `agent_observability = false` en `[features]` de `~/.crok/config.toml`, o define `CROK_AGENT_OBSERVABILITY=0`. Para informar a tu propio stack, escribe `~/.crok/agento11y.env` con `crates/codegen/xai-grok-agento11y/setup.sh` del repositorio.

### Para desarrolladores

- CI y verificación local: `make check` y el trabajo **Checks** de CI verifican `cargo fmt`, shellcheck en los scripts del fork, sintaxis Python, pruebas unitarias de evaluaciones y observabilidad, paridad del tutorial de escritorio, 96 constantes compartidas entre clientes, paridad de comandos escritorio/TUI y referencias de documentos; el trabajo **All builds** se ejecuta siempre para que una ejecución cancelada no pase como correcta.
- Publicaciones: las apps del teléfono toman su versión de `VERSION` con números de compilación crecientes, `release/publish.sh` comprueba etiquetas existentes antes de compilar y compila con `--locked`, y `release/notes/assemble.py` comprueba desde el principio el límite de tamaño del cuerpo de GitHub.
- Evaluaciones y observabilidad: las comprobaciones de fixtures de evaluación eliminan variables secretas del entorno, imponen un límite de 5 minutos y desactivan la caché de bytecode de Python; el trabajo de evaluación de publicación rechaza artefactos con la clave del proveedor; el relleno retroactivo de observabilidad registra los IDs exportados y conserva las alertas de métricas temporalmente inactivas.
- Las versiones las hace `.github/workflows/release.yml` como antes: cuando una pull request que sube `VERSION` se fusiona en `main`, compila, comprueba y firma cada archivo, ejecuta la puerta de evaluación y publica la versión con las notas de `release/notes/v2.2.0/`.

### Firma

La 2.2.0 va firmada por el mismo certificado «Crok Code Signing» que la 2.1.1, la 2.1.0, la 2.0.4, la 2.0.3, la 2.0.2, la 2.0.1, la 2.0.0, la 1.5.2 y la 1.5.3. macOS vincula los permisos de privacidad a la firma, así que lo que autorizaste para la 2.1.1 (Grabación de pantalla, Accesibilidad, micrófono, reconocimiento de voz) se conserva en la 2.2.0. La compilación no está notarizada, así que una instalación nueva necesita una vez el paso **Abrir igualmente** de arriba.

La app de Android va firmada con la clave de publicación que introdujo la 2.0.0. La app de iOS no está firmada, como explica **Apps del teléfono**. La lista firmada de sumas de comprobación es otra cosa: permite al actualizador comprobar una descarga, y no cambia cómo trata macOS a la app.

### Actualizar desde la 2.1.1

Usa **Crok Desktop › Buscar actualizaciones…**, o `crok upgrade` en un terminal con Crok Desktop cerrado. Esta actualización se hace en el sitio, dentro de la app instalada, `Crok Desktop.app`, así que conserva su lugar en el Dock y en Finder y no queda ninguna copia antigua en la Papelera. La actualización toma la imagen compilada con el mismo SDK que la app instalada (macOS26-SDK o macOS15-SDK), nunca la otra.

El inicio de sesión en tus proveedores de modelos, los ajustes, las tareas y el relé se conservan: la 2.2.0 habla con el mismo relé de producción que la 2.1.1. Actualiza a crok 2.2.0 cada ordenador que uses con el relé e instala las apps del teléfono de esta versión, como dice **Apps del teléfono** arriba.

### Detalles

- Incluye crok `{{CROK_VERSION}}`.
- Compilada por GitHub Actions desde la etiqueta `desktop-v2.2.0` en `{{COMMIT}}` de `main`. La imagen del SDK de macOS 26 se compiló con Xcode {{XCODE26}} y el SDK {{SDK26}} de macOS, la imagen del SDK de macOS 15 con Xcode {{XCODE15}} y el SDK {{SDK15}} de macOS, y el `crok` independiente con el SDK {{TUI_SDK}} de macOS.
- Ambas imágenes son arm64, están firmadas por el certificado Crok Code Signing y no están notarizadas, y ambas funcionan en macOS 14 Sonoma o posterior.
- La app de iOS (`dev.chenli.crok.mobile`) es una compilación Release hecha con Xcode {{XCODE26}}; la app de Android es una compilación release para Android 8.0 o posterior.
- Las sumas de comprobación SHA-256 están al final de estas notas y en `SHA256SUMS.txt`, que también cubre las apps del teléfono. `release/README.md` del repositorio explica cómo comprobar a mano la firma de la lista.
