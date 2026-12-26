Crok 2.4.0 reúne preguntas, solicitudes de aprobación y trabajos terminados en una bandeja de entrada. También permite controlar el Mac en tiempo real y facilita el cambio de modelo y de rama en Windows.

### Novedades

- Escribe `/inbox` en el terminal a pantalla completa o abre la bandeja de entrada en Crok Desktop. Primero aparecen las solicitudes pendientes, luego los fallos y los resultados sin leer. Las sesiones en curso no suman al contador. Abre la sesión original para responder o aprobar.
- Si la sesión admite subagentes, escribe `/coordinate` seguido de un objetivo para repartir tareas independientes. Con `/coordinate status` puedes consultar el progreso guardado de las sesiones hijas sin llamar al modelo.
- En macOS, prueba `/computer-use mode guide` para ver indicaciones en pantalla. La app de escritorio empieza en segundo plano y el terminal en modo de simulación. El control directo del ratón y el teclado requiere tu permiso. Puedes limitar la captura a una sola aplicación.
- Con Gemini Live u OpenAI Realtime, habla en Crok Desktop o escribe en el terminal. La pantalla sigue compartida al cambiar de sesión. Ejecuta `/computer-use stop` para dejar de compartirla. Las acciones habituales como desplazarte por una página pueden ejecutarse localmente.
- En Windows puedes buscar modelos, cambiar de rama de Git y abrir el gráfico de Git desde el cuadro de entrada. Usa `/trace` para ver la ejecución de una tarea. El resumen actualiza el coste de la tarea y sus subagentes mientras trabajan. En ambas apps de escritorio puedes instalar una actualización aunque otro equipo siga trabajando.

### Instalación en Mac

1. Descarga la imagen de disco que corresponda a tu versión de macOS y ábrela. La tabla de **Qué imagen de disco descargar** indica cuál.
2. Arrastra **Crok Desktop** a **Aplicaciones**.
3. Abre Crok Desktop desde Aplicaciones. Esta compilación no está notarizada, así que la primera vez macOS dice que no puede verificar la app: haz clic en **OK**, abre **Ajustes del Sistema › Privacidad y seguridad**, haz clic en **Abrir igualmente** junto al mensaje de Crok Desktop y confirma. Solo hay que hacerlo una vez.
4. Inicia sesión en **Ajustes › Cuentas** con OpenRouter, OpenAI Codex, una clave de API de Anthropic, una clave de API de DeepSeek, una clave de API de Meta Model o una clave de GLM Coding Plan.

Requiere macOS 14 Sonoma o posterior en Apple silicon (M1 o posterior).

### Qué imagen de disco descargar

Las dos imágenes son Crok Desktop 2.4.0 y tienen las mismas funciones. Solo difieren en el SDK de macOS con el que se compilaron, que decide si la ventana usa el Liquid Glass de Apple:

| Imagen de disco | Compilada con | Úsala en | Barra de título |
| --- | --- | --- | --- |
| `Crok-Desktop-2.4.0-arm64-macOS26-SDK.dmg` | SDK de macOS {{SDK26}} | macOS 26 y posteriores | Liquid Glass |
| `Crok-Desktop-2.4.0-arm64-macOS15-SDK.dmg` | SDK de macOS {{SDK15}} | macOS 14 y 15 | Desenfoque esmerilado dentro de la ventana |

En macOS 26 y posteriores, elige la imagen del SDK de macOS 26 para tener la barra de título Liquid Glass. En macOS 14 o 15, toma la imagen del SDK de macOS 15. También funciona en versiones posteriores, así que si no sabes qué macOS tienes, es la opción segura.

`crok-2.4.0-aarch64-apple-darwin.tar.gz` es la interfaz de terminal `crok` por separado, para un Mac donde no quieras la app: descomprímela y pon `crok` en tu `PATH`. `SHA256SUMS.txt` lista el SHA-256 de cada descarga, y `SHA256SUMS.txt.sig` es la firma de esa lista, que el actualizador comprueba.

### Instalación en Windows

Crok Desktop para Windows funciona en Windows 10 y 11 de 64 bits y viene en dos formas:

- `Crok-Desktop-2.4.0-x64-Windows-Setup.exe` instala la app para el usuario actual, sin permisos de administrador, añade accesos directos al menú Inicio y al escritorio, y abre la app al terminar.
- `Crok-Desktop-2.4.0-x64-Windows.zip` es la misma app sin instalador: descomprímela donde quieras y ejecuta `Crok Desktop.exe`.

La app incluye `crok.exe`, así que no hace falta instalar nada más. Inicia sesión en **Ajustes › Cuentas**, como en el Mac. La app no tiene firma de código, así que Microsoft Defender SmartScreen puede detener el primer arranque con **Windows protegió su PC**: haz clic en **Más información** y luego en **Ejecutar de todas formas**.

Tiene la conversación, las tarjetas, los comandos de barra, las hojas, la tarjeta de Resumen, los ajustes y el control remoto de la app de macOS, en los seis idiomas de la interfaz. El terminal del panel lateral usa PowerShell 7 (`pwsh`) si está instalado y, si no, Windows PowerShell; **Ajustes › Crok › Shell del terminal** o `CROK_SHELL` eligen otro shell. Para usar crok también en un terminal, haz clic en **Instalar** junto a **Ajustes › Crok › Herramienta de línea de comandos**, que añade el `crok.exe` de la app a tu `PATH` de usuario. Algunos mensajes de comandos de barra y algunas filas del diagnóstico y del uso siguen en inglés.

`crok-2.4.0-x86_64-pc-windows-msvc.zip` es la interfaz de terminal por separado: descomprímela y pon `crok.exe` en tu `PATH`. En Windows, su herramienta de shell y sus terminales usan PowerShell.

### Instalación en Linux

`crok-2.4.0-x86_64-unknown-linux-gnu.tar.gz` (compilado con glibc {{LINUX_GLIBC_X86_64}}) y `crok-2.4.0-aarch64-unknown-linux-gnu.tar.gz` (glibc {{LINUX_GLIBC_AARCH64}}) contienen la interfaz de terminal `crok` para Linux con esa glibc o posterior. Descomprime el de tu máquina y pon `crok` en tu `PATH`.

### Apps para el teléfono

En iOS, Android y la web, abre la bandeja de entrada desde Sesiones para revisar el trabajo de todos los equipos vinculados. La acción de revisar el siguiente elemento abre la sesión de mayor prioridad.

- **Android 8.0 o posterior:** descarga `Crok-Android-2.4.0.apk` en el teléfono y ábrelo, o ejecuta `adb install -r Crok-Android-2.4.0.apk`. Está firmado con la clave de versiones que introdujo 2.0.0, así que se instala sobre el APK de una versión anterior. Un APK de Crok que hayas compilado tú impide la instalación: quítalo antes con `adb uninstall dev.chenli.crok.mobile`.
- **iPhone y iPad, iOS 17 o posterior:** `Crok-iOS-2.4.0-unsigned.ipa` no está firmado, porque una app para dispositivos iOS se firma con el Apple ID de quien la instala. Instálalo con una herramienta de sideloading como AltStore o Sideloadly.
- **Simulador de iOS:** `Crok-iOS-2.4.0-Simulator.zip` se descomprime en `Crok.app`, para `xcrun simctl install booted Crok.app` en un Mac con Xcode.

Para iniciar sesión en el teléfono, toca **Continuar con GitHub o Google**, inicia sesión en la página que se abre en https://crok.chenli.dev y toca **Aprobar**. Después vincula cada ordenador: ejecuta `crok remote login` en él y escanea el código QR que muestra desde **Ajustes › Vincular un ordenador** en la app.

### Comentarios y Agent Observability

Windows ahora informa del uso de modelos al servicio [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) del responsable del proyecto aunque Node no esté en la ruta del sistema. Usa `crok version --json` para consultar el servidor en `agentObservability`. Las valoraciones se registran en `crok_feedback_rating`.

Para desactivar los informes, añade `agent_observability = false` bajo `[features]` en `~/.crok/config.toml`, o define `CROK_AGENT_OBSERVABILITY=0`.

### Firma

Los archivos de Mac de 2.4.0 están firmados con el mismo certificado "Crok Code Signing" que 2.3.0 y todas las versiones hasta 1.5.2, así que lo que permitiste a 2.3.0 (grabación de pantalla, accesibilidad, micrófono, reconocimiento de voz) se mantiene. La compilación no está notarizada, así que una instalación nueva necesita una vez el paso **Abrir igualmente** de arriba.

Los archivos de Windows y Linux no tienen firma de código. Como todos los demás archivos, los cubren `SHA256SUMS.txt` y su firma, que es lo que comprueba `crok upgrade`. La app de Android está firmada con la clave de versiones que introdujo 2.0.0, y la de iOS no está firmada, como explica **Apps para el teléfono**.

### Actualizar desde 2.3.0

En Mac, usa **Crok Desktop › Buscar actualizaciones…**, o `crok upgrade` en un terminal con Crok Desktop cerrado. La actualización se hace en el sitio y toma la imagen compilada con el mismo SDK que la app instalada. El inicio de sesión con tus proveedores de modelos, los ajustes, las tareas y el relay se conservan.

En Windows, elige **Ayuda › Buscar actualizaciones…**. Para actualizar el terminal instalado por separado en Windows o Linux, ejecuta `crok upgrade`.

### Detalles

- Incluye crok `{{CROK_VERSION}}`.
- Compilado por GitHub Actions a partir de la etiqueta `desktop-v2.4.0` en `{{COMMIT}}` de `main`. La imagen del SDK de macOS 26 se compiló con Xcode {{XCODE26}} y el SDK de macOS {{SDK26}}, la del SDK de macOS 15 con Xcode {{XCODE15}} y el SDK de macOS {{SDK15}}, y el `crok` independiente con el SDK de macOS {{TUI_SDK}}.
- Crok Desktop para Windows funciona sobre Electron {{WINDOWS_ELECTRON}} y está compilado para x64.
- La app de iOS (`dev.chenli.crok.mobile`) es una compilación Release hecha con Xcode {{XCODE26}}; la de Android es una compilación de versión para Android 8.0 o posterior.
- Las sumas SHA-256 están al final de estas notas y en `SHA256SUMS.txt`. `release/README.md` en el repositorio explica cómo comprobar a mano la firma de la lista.
