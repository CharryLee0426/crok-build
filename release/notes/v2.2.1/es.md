Crok Desktop 2.2.1 es la app nativa de macOS de este fork. Incluye crok, el entorno de ejecución del agente y la interfaz de terminal `crok`, así que no hay que instalar nada más. Sigue a la 2.2.0, centrada en rendimiento de trazas, fiabilidad y pulido. La 2.2.1 añade equipos de agentes Google A2A y renderizado nativo de superficies interactivas A2UI v1.0 en el backend y en todos los clientes, un nuevo panel lateral Resumen e iconos de proveedores de modelos en Crok Desktop, comprobación e instalación integrada de actualizaciones de GitHub Releases en Android, y versión propia de Crok, guías completas y corrección del parpadeo de imágenes en `/btw` en el terminal.

Esta versión la compila y publica GitHub Actions, nada más fusionarse su pull request, como la 2.2.0.

### Instalación

1. Descarga la imagen de disco que corresponda a tu versión de macOS y ábrela. La tabla de **Qué imagen de disco descargar** dice cuál.
2. Arrastra **Crok Desktop** a **Aplicaciones**.
3. Abre Crok Desktop desde Aplicaciones. Esta compilación no está notarizada, así que la primera vez macOS dirá que no puede verificar la app: cierra el aviso, abre **Ajustes del Sistema › Privacidad y seguridad**, haz clic en **Abrir igualmente** junto al mensaje de Crok Desktop y confirma. Solo hay que hacerlo una vez.
4. Inicia sesión en **Ajustes › Cuentas** con OpenRouter, OpenAI Codex, una clave de API de Anthropic, una clave de API de DeepSeek, una clave de Meta Model API o una clave de GLM Coding Plan.

Requiere macOS 14 Sonoma o posterior en Apple silicon (M1 o posterior).

### Qué imagen de disco descargar

Ambas imágenes son Crok Desktop 2.2.1 y contienen las mismas funciones. Solo cambia el SDK de macOS con el que se compilaron, que decide si el marco de la ventana usa el Liquid Glass de Apple:

| Imagen de disco | Compilada con | Úsala en | Barra de título |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.1-arm64-macOS26-SDK.dmg` | SDK {{SDK26}} de macOS | macOS 26 y posterior | Liquid Glass |
| `Crok-Desktop-2.2.1-arm64-macOS15-SDK.dmg` | SDK {{SDK15}} de macOS | macOS 14 y 15 | Desenfoque esmerilado dentro de la ventana |

En macOS 26 y posterior, prefiere la imagen del SDK de macOS 26 para la barra de título Liquid Glass. En macOS 14 o 15, usa la imagen del SDK de macOS 15. También funciona en versiones posteriores, así que si no sabes qué macOS tienes, es la opción segura. El área de entrada se dibuja igual en ambas imágenes.

`crok-2.2.1-aarch64-apple-darwin.tar.gz` es la interfaz de terminal `crok` por sí sola, para un Mac donde no quieras la app: descomprímela y pon `crok` en tu `PATH`. Las apps del teléfono se describen en **Apps del teléfono**. `SHA256SUMS.txt` enumera el SHA-256 de cada descarga, y `SHA256SUMS.txt.sig` es la firma de esa lista, que comprueba el actualizador.

### Apps del teléfono

La app Crok para iPhone y Android sigue las sesiones de tus ordenadores, muestra sus respuestas, solicitudes de permiso, preguntas y superficies interactivas A2UI, y permite empezar o dirigir tareas desde cualquier lugar. Ambas apps llevan la versión de publicación `2.2.1` y renderizan superficies A2UI v1.0 de forma nativa (SwiftUI en iOS, Jetpack Compose Material 3 en Android). La app de Android también puede comprobar GitHub Releases desde **Perfil**, verificar las sumas firmadas (`SHA256SUMS.txt` y `SHA256SUMS.txt.sig`), mostrar las notas en tu idioma e instalar actualizaciones directamente. Instálalas sobre las de la 2.2.0 para obtener estas novedades. Los tres archivos inician sesión en el relé de producción.

- **Android 8.0 o posterior:** descarga `Crok-Android-2.2.1.apk` en el teléfono y ábrelo, permitiendo a tu navegador instalar apps cuando Android lo pida, o ejecuta `adb install -r Crok-Android-2.2.1.apk`. Va firmado con la clave de publicación que introdujo la 2.0.0, así que se instala sobre el APK de una versión anterior. Un APK de Crok que hayas compilado tú va firmado con otra clave y bloquea la instalación: elimínalo antes con `adb uninstall dev.chenli.crok.mobile`, o desde los ajustes del teléfono.
- **iPhone y iPad, iOS 17 o posterior:** `Crok-iOS-2.2.1-unsigned.ipa` no está firmado, porque una app para dispositivos iOS se firma con el Apple ID de quien la instala. Instálalo con una herramienta de instalación lateral como AltStore o Sideloadly, que lo firma con tu Apple ID. Con un Apple ID gratuito, iOS deja de abrir la app a los 7 días hasta que la instales otra vez. Para compilarla tú mismo, usa la configuración **Release**: el botón Run de Xcode compila Debug, que inicia sesión en el relé de pruebas.
- **Simulador de iOS:** `Crok-iOS-2.2.1-Simulator.zip` se descomprime en `Crok.app`, para `xcrun simctl install booted Crok.app` en un Mac con Xcode.

Para iniciar sesión en el teléfono, toca **Continuar con GitHub o Google**, inicia sesión en la página que se abre en https://crok.chenli.dev y toca **Aprobar**. Después vincula cada ordenador: ejecuta `crok remote login` en él y escanea el código QR que muestra desde **Ajustes › Vincular un ordenador** en la app, o aprueba el ordenador en la página web que se abre.

### Novedades principales

- **Equipos de agentes Google A2A y A2UI v1.0 en backend y todos los clientes.** Crok ahora implementa Google A2A v0.3.0 (descubrimiento por AgentCard, cliente/servidor JSON-RPC y HTTP+JSON, streaming SSE y gestor híbrido de equipos remotos y locales) y superficies interactivas Google A2UI v1.0. Los agentes pueden coordinar pares remotos y locales con `a2a_team` y renderizar interfaces interactivas con `render_a2ui`; la CLI añade `crok a2a serve` y `crok a2a discover`. Crok Desktop (con un inspector de equipos A2A), la web, iOS y Android incluyen renderizadores nativos del Basic Catalog de A2UI v1.0 y envío de acciones interactivas.
- **Panel lateral Resumen en Crok Desktop.** El panel lateral derecho se abre ahora en la pestaña **Resumen** con accesos directos del espacio de trabajo, estado de pull requests de GitHub (comprobaciones de CI, decisiones de revisión y estadísticas de cambios mediante la CLI `gh` con respaldo de la API REST pública de GitHub) y subagentes activos o finalizados con controles directos para inspeccionar, detener y enviar mensajes, además de un punto indicador de actividad.
- **Iconos de proveedores en Crok Desktop.** Los selectores de modelos, la fila compacta de ajustes, el menú desplegable y el panel de Modelos muestran marcas vectoriales monocromas para OpenAI, Anthropic, xAI, Google, DeepSeek, Meta, Z.ai, OpenRouter, Mistral, Qwen, Moonshot y MiniMax (mostrando el creador real en modelos de OpenRouter cuando se conoce), y el selector de nivel de pensamiento quita el icono del cerebro.
- **Actualizaciones integradas en Android.** Desde **Perfil**, Crok para Android busca nuevas versiones en GitHub Releases, verifica la firma Ed25519 de `SHA256SUMS.txt` y el resumen SHA-256 del APK, muestra las notas en tu idioma y abre el instalador del sistema.
- **Versión de Crok en la TUI, corrección de parpadeo en `/btw` y guías completas.** La interfaz de terminal muestra la versión propia de Crok (`2.2.1`) en la bienvenida, `/session-info`, la barra de estado y la salida de versión de la CLI (conservando `upstreamVersion` en `crok version --json`). Abrir `/btw` durante una tarea en curso ya no hace parpadear las imágenes del historial. `/help` cubre todo el catálogo de comandos con búsqueda por alias o descripción y selectores de argumentos, todas las guías de usuario van integradas y las consultas con `/btw` sobre el uso de Crok TUI adjuntan extractos compactos de las guías locales.

### Control remoto

Todos los crok de esta versión inician sesión en el relé de producción en https://crok.chenli.dev, como la 2.2.0, y conservan la sesión que ya tienen. El relé añade soporte para eventos de superficies A2UI (`a2ui`) y acciones interactivas (`a2ui_action` mediante `commands:sendA2uiAction`). Actualiza cada ordenador a crok 2.2.1 e instala las apps del teléfono de esta versión para usar superficies A2UI en remoto y el nuevo actualizador de Android.

### Feedback y Agent Observability

El informe no cambia respecto a la 2.2.0: cada crok informa de cada llamada a un modelo que hace, con sus turnos, ejecuciones de herramientas, pasos y comprobaciones de seguridad, a [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) en el stack de Grafana Cloud del mantenedor, y `crok version --json` muestra el host en `agentObservability`. Un pulgar arriba o abajo desde Crok Desktop o el terminal se registra en la conversación de ese turno y como el gauge `crok_feedback_rating`; retirarlo se registra como neutral.

Para desactivar el informe, añade `agent_observability = false` en `[features]` de `~/.crok/config.toml`, o define `CROK_AGENT_OBSERVABILITY=0`. Para informar a tu propio stack, escribe `~/.crok/agento11y.env` con `crates/codegen/xai-grok-agento11y/setup.sh` del repositorio.

### Para desarrolladores

- A2A y A2UI: el nuevo crate `xai-grok-a2a` implementa A2A v0.3.0 y A2UI v1.0 (registro de superficies, RFC 6901 JSON Pointer, validación del Basic Catalog y puente DataPart de A2A); se configuran con `[a2a]` y `[a2ui]` en `~/.crok/config.toml`, junto con las extensiones ACP `x.ai/a2ui/action` y `x.ai/a2a/status`.
- Esquema del relé: `relay/convex/schema.ts` añade el tipo de evento `a2ui` y el tipo de comando `a2ui_action` (`commands:sendA2uiAction`); ambas adiciones son retrocompatibles con los registros existentes.
- Las versiones las hace `.github/workflows/release.yml` como antes: cuando una pull request que sube `VERSION` se fusiona en `main`, compila, comprueba y firma cada archivo, ejecuta la puerta de evaluación y publica la versión con las notas de `release/notes/v2.2.1/`.

### Firma

La 2.2.1 va firmada por el mismo certificado «Crok Code Signing» que la 2.2.0, la 2.1.1, la 2.1.0, la 2.0.4, la 2.0.3, la 2.0.2, la 2.0.1, la 2.0.0, la 1.5.2 y la 1.5.3. macOS vincula los permisos de privacidad a la firma, así que lo que autorizaste para la 2.2.0 (Grabación de pantalla, Accesibilidad, micrófono, reconocimiento de voz) se conserva en la 2.2.1. La compilación no está notarizada, así que una instalación nueva necesita una vez el paso **Abrir igualmente** de arriba.

La app de Android va firmada con la clave de publicación que introdujo la 2.0.0. La app de iOS no está firmada, como explica **Apps del teléfono**. La lista firmada de sumas de comprobación es otra cosa: permite al actualizador comprobar una descarga, y no cambia cómo trata macOS a la app.

### Actualizar desde la 2.2.0

Usa **Crok Desktop › Buscar actualizaciones…**, o `crok upgrade` en un terminal con Crok Desktop cerrado. Esta actualización se hace en el sitio, dentro de la app instalada, `Crok Desktop.app`, así que conserva su lugar en el Dock y en Finder y no queda ninguna copia antigua en la Papelera. La actualización toma la imagen compilada con el mismo SDK que la app instalada (macOS26-SDK o macOS15-SDK), nunca la otra.

El inicio de sesión en tus proveedores de modelos, los ajustes, las tareas y el relé se conservan: la 2.2.1 habla con el mismo relé de producción que la 2.2.0. Actualiza a crok 2.2.1 cada ordenador que uses con el relé e instala las apps del teléfono de esta versión, como dice **Apps del teléfono** arriba.

### Detalles

- Incluye crok `{{CROK_VERSION}}`.
- Compilada por GitHub Actions desde la etiqueta `desktop-v2.2.1` en `{{COMMIT}}` de `main`. La imagen del SDK de macOS 26 se compiló con Xcode {{XCODE26}} y el SDK {{SDK26}} de macOS, la imagen del SDK de macOS 15 con Xcode {{XCODE15}} y el SDK {{SDK15}} de macOS, y el `crok` independiente con el SDK {{TUI_SDK}} de macOS.
- Ambas imágenes son arm64, están firmadas por el certificado Crok Code Signing y no están notarizadas, y ambas funcionan en macOS 14 Sonoma o posterior.
- La app de iOS (`dev.chenli.crok.mobile`) es una compilación Release hecha con Xcode {{XCODE26}}; la app de Android es una compilación release para Android 8.0 o posterior.
- Las sumas de comprobación SHA-256 están al final de estas notas y en `SHA256SUMS.txt`, que también cubre las apps del teléfono. `release/README.md` del repositorio explica cómo comprobar a mano la firma de la lista.
