Crok 2.3.0 es la primera versión para Windows y Linux, además de para Mac. Crok Desktop llega también como app de Windows con las funciones de la app de macOS, la interfaz de terminal `crok` funciona en Linux y en Windows con PowerShell, y `crok upgrade` los actualiza todos. En el Mac, la respuesta de un subagente se muestra en Markdown y se abre al instante, el coste de la sesión avanza mientras trabajan los subagentes, y una imagen web de una tarjeta A2UI espera a un clic antes de cargarse. La app web tiene documentación en línea en seis idiomas, y todos los clientes muestran el agente predeterminado como `crok-build`.

GitHub Actions compila y publica esta versión en cuanto se fusiona su pull request, como hizo con 2.2.2.

### Instalación en Mac

1. Descarga la imagen de disco que corresponda a tu versión de macOS y ábrela. La tabla de **Qué imagen de disco descargar** indica cuál.
2. Arrastra **Crok Desktop** a **Aplicaciones**.
3. Abre Crok Desktop desde Aplicaciones. Esta compilación no está notarizada, así que la primera vez macOS dice que no puede verificar la app: haz clic en **OK**, abre **Ajustes del Sistema › Privacidad y seguridad**, haz clic en **Abrir igualmente** junto al mensaje de Crok Desktop y confirma. Solo hay que hacerlo una vez.
4. Inicia sesión en **Ajustes › Cuentas** con OpenRouter, OpenAI Codex, una clave de API de Anthropic, una clave de API de DeepSeek, una clave de API de Meta Model o una clave de GLM Coding Plan.

Requiere macOS 14 Sonoma o posterior en Apple silicon (M1 o posterior).

### Qué imagen de disco descargar

Las dos imágenes son Crok Desktop 2.3.0 y tienen las mismas funciones. Solo difieren en el SDK de macOS con el que se compilaron, que decide si la ventana usa el Liquid Glass de Apple:

| Imagen de disco | Compilada con | Úsala en | Barra de título |
| --- | --- | --- | --- |
| `Crok-Desktop-2.3.0-arm64-macOS26-SDK.dmg` | SDK de macOS {{SDK26}} | macOS 26 y posteriores | Liquid Glass |
| `Crok-Desktop-2.3.0-arm64-macOS15-SDK.dmg` | SDK de macOS {{SDK15}} | macOS 14 y 15 | Desenfoque esmerilado dentro de la ventana |

En macOS 26 y posteriores, elige la imagen del SDK de macOS 26 para tener la barra de título Liquid Glass. En macOS 14 o 15, toma la imagen del SDK de macOS 15. También funciona en versiones posteriores, así que si no sabes qué macOS tienes, es la opción segura.

`crok-2.3.0-aarch64-apple-darwin.tar.gz` es la interfaz de terminal `crok` por separado, para un Mac donde no quieras la app: descomprímela y pon `crok` en tu `PATH`. `SHA256SUMS.txt` lista el SHA-256 de cada descarga, y `SHA256SUMS.txt.sig` es la firma de esa lista, que el actualizador comprueba.

### Instalación en Windows

Crok Desktop para Windows funciona en Windows 10 y 11 de 64 bits y viene en dos formas:

- `Crok-Desktop-2.3.0-x64-Windows-Setup.exe` instala la app para el usuario actual, sin permisos de administrador, añade accesos directos al menú Inicio y al escritorio, y abre la app al terminar.
- `Crok-Desktop-2.3.0-x64-Windows.zip` es la misma app sin instalador: descomprímela donde quieras y ejecuta `Crok Desktop.exe`.

La app incluye `crok.exe`, así que no hace falta instalar nada más. Inicia sesión en **Ajustes › Cuentas**, como en el Mac. La app no tiene firma de código, así que Microsoft Defender SmartScreen puede detener el primer arranque con **Windows protegió su PC**: haz clic en **Más información** y luego en **Ejecutar de todas formas**.

Tiene la conversación, las tarjetas, los comandos de barra, las hojas, la tarjeta de Resumen, los ajustes y el control remoto de la app de macOS, en los seis idiomas de la interfaz. El terminal del panel lateral usa PowerShell 7 (`pwsh`) si está instalado y, si no, Windows PowerShell; **Ajustes › Crok › Shell del terminal** o `CROK_SHELL` eligen otro shell. Para usar crok también en un terminal, haz clic en **Instalar** junto a **Ajustes › Crok › Herramienta de línea de comandos**, que añade el `crok.exe` de la app a tu `PATH` de usuario. Algunos mensajes de comandos de barra y algunas filas del diagnóstico y del uso siguen en inglés.

`crok-2.3.0-x86_64-pc-windows-msvc.zip` es la interfaz de terminal por separado: descomprímela y pon `crok.exe` en tu `PATH`. En Windows, su herramienta de shell y sus terminales usan PowerShell.

### Instalación en Linux

`crok-2.3.0-x86_64-unknown-linux-gnu.tar.gz` (compilado con glibc {{LINUX_GLIBC_X86_64}}) y `crok-2.3.0-aarch64-unknown-linux-gnu.tar.gz` (glibc {{LINUX_GLIBC_AARCH64}}) contienen la interfaz de terminal `crok` para Linux con esa glibc o posterior. Descomprime el de tu máquina y pon `crok` en tu `PATH`.

### Apps para el teléfono

La app Crok para iPhone y Android no trae novedades en esta versión; las dos llevan la versión `2.3.0`, así coinciden con tus ordenadores. Instálalas sobre las de 2.2.2 si quieres; en Android, **Perfil** también puede encontrar e instalar la actualización. Los tres archivos inician sesión en el relay de producción.

- **Android 8.0 o posterior:** descarga `Crok-Android-2.3.0.apk` en el teléfono y ábrelo, o ejecuta `adb install -r Crok-Android-2.3.0.apk`. Está firmado con la clave de versiones que introdujo 2.0.0, así que se instala sobre el APK de una versión anterior. Un APK de Crok que hayas compilado tú impide la instalación: quítalo antes con `adb uninstall dev.chenli.crok.mobile`.
- **iPhone y iPad, iOS 17 o posterior:** `Crok-iOS-2.3.0-unsigned.ipa` no está firmado, porque una app para dispositivos iOS se firma con el Apple ID de quien la instala. Instálalo con una herramienta de sideloading como AltStore o Sideloadly.
- **Simulador de iOS:** `Crok-iOS-2.3.0-Simulator.zip` se descomprime en `Crok.app`, para `xcrun simctl install booted Crok.app` en un Mac con Xcode.

Para iniciar sesión en el teléfono, toca **Continuar con GitHub o Google**, inicia sesión en la página que se abre en https://crok.chenli.dev y toca **Aprobar**. Después vincula cada ordenador: ejecuta `crok remote login` en él y escanea el código QR que muestra desde **Ajustes › Vincular un ordenador** en la app.

### Novedades

- **Crok Desktop para Windows.** Un port de la app de macOS, descrito en **Instalación en Windows**. Desde la última vista previa también muestra las respuestas de los subagentes en Markdown, suma su gasto al coste, carga las imágenes web de A2UI con un clic, te saluda con letra manuscrita como el Mac, y tiene traducidos sus paneles, hojas, ajustes y menús.
- **La interfaz de terminal en Linux y Windows.** En Windows, la herramienta de shell y los terminales de crok ejecutan PowerShell 7 o Windows PowerShell, y `CROK_SHELL` elige cualquier shell en cualquier sistema. `crok upgrade` conoce los archivos de Linux, el zip de Windows y la carpeta de instalación de la app de Windows.
- **Respuestas de subagentes en Markdown, abiertas al instante.** La respuesta de un subagente terminado se dibuja como una respuesta normal (títulos, listas, tablas, fórmulas, código con Copiar) en la tarjeta de Resumen y en el panel de Subagentes, y una hoja nueva la muestra completa, también desde la hoja de Tareas. Abrir la fila de un subagente terminado muestra su respuesta de inmediato, sin consultar a crok. Un error o un motivo de parada sigue siendo texto plano.
- **El gasto de los subagentes cuenta mientras trabajan.** Un subagente en marcha informa a su padre de lo que ha gastado cada dos segundos, así que el uso de la sesión, la línea de estado y el coste de la tarjeta de Resumen avanzan mientras trabajan los subagentes en lugar de saltar al final. Cuando la factura puede estar incompleta, el coste muestra como mínimo lo que se sabe que se ha gastado. El uso de la sesión indica cuántos subagentes incluyen sus totales.
- **Las imágenes web de A2UI esperan a un clic.** Una imagen en una dirección web de una tarjeta A2UI ya no se carga en cuanto se muestra la tarjeta, lo que le decía a ese servidor cuándo y desde dónde se leía. Muestra un marcador con el nombre del host y se carga con un clic, como ya hacen las imágenes de las respuestas. Las imágenes incluidas en la tarjeta o que están en tu ordenador se muestran al instante, y una dirección que no se puede leer dice **Imagen no disponible**.
- **Documentación en línea.** Todas las guías de Crok Build están en https://crok.chenli.dev/docs en inglés, 简体中文, 日本語, español, francés y alemán, con búsqueda, capturas de cada cliente y selector de idioma. **Documentación en línea** en la ventana de guías, `/docs web` en la TUI y las dos apps de escritorio la abren en el idioma de tu interfaz, en la guía que tienes en pantalla.
- **El agente predeterminado se muestra como `crok-build`.** Los agentes Build conservan sus ids (`grok-build`, `grok-build-plan`, etc.) en `config.toml`, las sesiones y el protocolo, y se muestran como `crok-build` en la TUI, las dos apps de escritorio, el tablero de Tareas y las respuestas. Se aceptan ambos nombres al escribir.

### Control remoto

Cada crok de esta versión inicia sesión en el relay de producción en https://crok.chenli.dev y conserva la sesión que ya tiene. Crok Desktop para Windows se vincula al relay como la app de Mac. La app web añade la documentación en línea y muestra su versión como 2.3.0.

### Comentarios y Agent Observability

Los informes no cambian respecto a 2.2.2: cada crok, en cada sistema, informa de cada llamada al modelo que hace a [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) en el stack de Grafana Cloud del mantenedor, y `crok version --json` muestra el host en `agentObservability`. Un pulgar arriba o abajo se registra como el indicador `crok_feedback_rating`.

Para desactivar los informes, añade `agent_observability = false` bajo `[features]` en `~/.crok/config.toml`, o define `CROK_AGENT_OBSERVABILITY=0`.

### Para desarrolladores

- CI añade trabajos de la TUI en Linux x86_64 y aarch64 y en Windows con PowerShell, y un trabajo de escritorio de Windows (pruebas de tipos, unitarias, de componentes, de extremo a extremo y de empaquetado); **All builds** los exige.
- Crok Desktop para Windows está en `desktop/windows` (Electron, React y TypeScript). Sus textos vienen del catálogo de la app de macOS, y `make test-desktop-windows` ejecuta sus suites.
- `x.ai/session/usage` suma los informes de los subagentes en marcha a los totales de la sesión y da `costUsdTicksAtLeast` cuando una factura puede quedarse corta.
- `VERSION` es el único número de versión: la app web, iOS y Android ahora también lo llevan, y `release/set-version.sh` escribe cada copia.
- Las versiones las crea `.github/workflows/release.yml` como antes, ahora con compilaciones para Linux y Windows, y con las notas en `release/notes/v2.3.0/`.

### Firma

Los archivos de Mac de 2.3.0 están firmados con el mismo certificado "Crok Code Signing" que 2.2.2 y todas las versiones hasta 1.5.2, así que lo que permitiste a 2.2.2 (grabación de pantalla, accesibilidad, micrófono, reconocimiento de voz) se mantiene. La compilación no está notarizada, así que una instalación nueva necesita una vez el paso **Abrir igualmente** de arriba.

Los archivos de Windows y Linux no tienen firma de código. Como todos los demás archivos, los cubren `SHA256SUMS.txt` y su firma, que es lo que comprueba `crok upgrade`. La app de Android está firmada con la clave de versiones que introdujo 2.0.0, y la de iOS no está firmada, como explica **Apps para el teléfono**.

### Actualizar desde 2.2.2

En Mac, usa **Crok Desktop › Buscar actualizaciones…**, o `crok upgrade` en un terminal con Crok Desktop cerrado. La actualización se hace en el sitio y toma la imagen compilada con el mismo SDK que la app instalada. El inicio de sesión con tus proveedores de modelos, los ajustes, las tareas y el relay se conservan.

En Windows y Linux no hay nada desde lo que actualizar: instala como se indica arriba. Las versiones siguientes se actualizan con **Ayuda › Buscar actualizaciones…** en la app de Windows, y con `crok upgrade` para un `crok` independiente.

### Detalles

- Incluye crok `{{CROK_VERSION}}`.
- Compilado por GitHub Actions a partir de la etiqueta `desktop-v2.3.0` en `{{COMMIT}}` de `main`. La imagen del SDK de macOS 26 se compiló con Xcode {{XCODE26}} y el SDK de macOS {{SDK26}}, la del SDK de macOS 15 con Xcode {{XCODE15}} y el SDK de macOS {{SDK15}}, y el `crok` independiente con el SDK de macOS {{TUI_SDK}}.
- Crok Desktop para Windows funciona sobre Electron {{WINDOWS_ELECTRON}} y está compilado para x64.
- La app de iOS (`dev.chenli.crok.mobile`) es una compilación Release hecha con Xcode {{XCODE26}}; la de Android es una compilación de versión para Android 8.0 o posterior.
- Las sumas SHA-256 están al final de estas notas y en `SHA256SUMS.txt`. `release/README.md` en el repositorio explica cómo comprobar a mano la firma de la lista.
