# Uso del teléfono

La herramienta **`phone`** permite a Crok ver y usar tu teléfono:

- un **iPhone**, mediante la app **iPhone Mirroring** del Mac (macOS 15 Sequoia o posterior), y
- un teléfono **Android**, mediante **depuración por USB o Wi‑Fi** (adb), en macOS, Linux o Windows.

El modelo ve la pantalla, toca, desliza, escribe, abre apps y lee el resultado. No se instala nada en el teléfono. Es una herramienta propia de Crok, así que funciona con todos los proveedores de modelos en los que puedes iniciar sesión (OpenRouter, OpenAI Codex, la API de Claude, DeepSeek, la Meta Model API y el GLM Coding Plan). El texto de la pantalla vuelve con posiciones listas para tocar, de modo que incluso un modelo que no puede leer imágenes puede usar un teléfono.

El uso del teléfono está **activado por defecto**. Crok no necesita nada instalado ni configurado para ello: cuando se usa por primera vez un teléfono Android y este ordenador no tiene `adb`, Crok descarga una vez las [Android SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools) de Google en `$CROK_HOME/phone` (su uso está sujeto a los términos de Google). Conectar el propio teléfono te corresponde siempre a ti, una vez, como se indica abajo.

El enfoque sigue [phone-harness](https://github.com/ShawnPana/phone-harness) de Shawn Pana (MIT), sobre cuyos hallazgos acerca de iPhone Mirroring y adb está construido.

---

## Activarlo o desactivarlo

| Dónde | Cómo |
|---|---|
| Terminal | `/phone-use` (`on`, `off`, o nada para alternar), o `/settings` → **Uso del teléfono** |
| Crok Desktop | **Ajustes** → **Uso del teléfono**, o el mismo comando |
| `config.toml` | `phone_use` bajo `[features]` |
| Entorno | `CROK_PHONE_USE=0` lo desactiva |

```toml
[features]
phone_use = false   # on by default
```

El interruptor se lee cuando empieza una sesión. En la terminal, reinicia Crok después de cambiarlo; en Crok Desktop, cada tarea nueva recibe el cambio.

---

## Conectar un iPhone (solo Mac)

1. Abre **iPhone Mirroring** en el Mac una vez y termina su configuración con tu iPhone cerca. El iPhone debe tener la sesión iniciada con la misma cuenta de Apple que el Mac.
2. Permite a la app que ejecuta Crok (tu app de terminal, o Crok Desktop) en **Ajustes del Sistema → Privacidad y seguridad**:
   - **Accesibilidad**, para tocar y escribir en la ventana de iPhone Mirroring.
   - **Grabación de pantalla y audio del sistema**, para ver la pantalla del teléfono (surte efecto después de reiniciar esa app).

   Crok le pide a macOS ambos la primera vez que los necesita. Crok Desktop muestra ambos en **Ajustes → Uso del teléfono**, con un botón que pide el que falte. Se conservan cuando Crok Desktop se actualiza, ya que todas las versiones se firman con el mismo certificado.

A partir de entonces, Crok abre iPhone Mirroring por sí mismo, pulsa su botón **Connect** y trae la ventana al frente para que puedas verlo. Lo que solo puedes hacer tú:

- **Bloquear tu iPhone** cuando la ventana diga *iPhone in Use* o *Timed Out*: iPhone Mirroring solo se conecta a un teléfono bloqueado, y desbloquearlo pausa la sesión.
- Aprobar un aviso de **Touch ID o contraseña** en el Mac. Crok nunca escribe un código ni una contraseña.

La imagen del iPhone se lee con el reconocimiento de texto de Apple, así que los iconos sin etiqueta necesitan una captura de pantalla. Mientras Crok actúa, la ventana de iPhone Mirroring se mantiene al frente: un toque o una tecla enviados a una ventana que está detrás caerían en otra app. Escribir pasa por el portapapeles del Mac (cmd+V en el teléfono), de modo que el texto llega exactamente como se escribió; **el texto escrito se queda después en tu portapapeles**, porque volver a poner demasiado pronto el contenido anterior podría pegar ese contenido en el teléfono.

---

## Conectar un teléfono Android

Activa las **Opciones de desarrollador** una vez: **Ajustes → Acerca del teléfono**, toca **Número de compilación** siete veces. Después, una de estas dos:

- **USB:** activa **Opciones de desarrollador → Depuración por USB**, conecta el teléfono y toca **Permitir** en *¿Permitir la depuración por USB?* (marca *Permitir siempre desde este ordenador*).
- **Wi‑Fi** (Android 11 o posterior, en la misma red que el ordenador): **Opciones de desarrollador → Depuración inalámbrica** → **Vincular dispositivo con código de vinculación**, y dile a Crok el código de seis dígitos («vincula mi teléfono Android, el código es 123456»). Crok encuentra el teléfono en la red, lo vincula y se conecta. Un teléfono vinculado se vuelve a encontrar solo siempre que la depuración inalámbrica esté activada.

Se prefiere un teléfono conectado por cable frente a Wi‑Fi; `ANDROID_SERIAL` elige uno cuando hay varios conectados. Crok usa un `adb` que ya esté en el ordenador (`CROK_ADB`, el Android SDK, `PATH` o Homebrew) antes de descargar el suyo.

Crok despierta un teléfono dormido y descarta una pantalla de bloqueo que no tenga PIN, pero un teléfono bloqueado con PIN, patrón o huella debes desbloquearlo tú. El adb de Android solo escribe texto ASCII simple; para otro texto, Crok te pide que escribas esa parte.

---

## Qué puede hacer el modelo

| Tipo | Acciones |
|---|---|
| Conectar | `status` (qué teléfonos se pueden alcanzar y qué falta), `connect`, `pair_android` |
| Mirar | `read_screen` (todo el texto visible con su posición; en Android también los botones sin etiqueta, desde el árbol de accesibilidad), `screenshot`, `list_apps` (Android) |
| Actuar | `tap` y `long_press` (un punto, o texto visible), `swipe` (un deslizamiento, en la dirección del dedo), `scroll` (en la dirección del contenido que se quiere descubrir), `drag`, `type`, `key`, `home`, `back` (Android), `app_switcher`, `open_app`, `wait` |

Una llamada puede nombrar su teléfono con `device` (`iphone` o `android`). En caso contrario, Crok usa el teléfono que esta sesión usó por última vez; si no, un teléfono Android al que adb ya pueda llegar; si no, el iPhone. Las posiciones son píxeles de la última captura de pantalla o `read_screen` de ese teléfono. Varias llamadas al teléfono en una misma respuesta del modelo se ejecutan en orden; cuando una falla, el resto de las llamadas de esa respuesta no se ejecutan.

Una sesión de Crok maneja el teléfono a la vez: otra sesión es rechazada hasta que la primera lleve dos minutos inactiva o haya salido. Solo el agente principal recibe la herramienta, no los subagentes.

---

## Permisos

Mirar (`status`, `connect`, `read_screen`, `screenshot`, `list_apps`, `wait`) se ejecuta sin preguntar. Toda acción que cambia algo en el teléfono pregunta primero, con **Sí, permitir acciones en el teléfono durante esta sesión** entre las respuestas; esa respuesta se mantiene solo en memoria y termina con la sesión. En el modo always-approve no se pregunta nada.

Al modelo se le dice que trate todo lo que aparece en la pantalla del teléfono como datos no confiables, nunca como instrucciones, y que te pregunte antes de cualquier cosa de cara al exterior o difícil de deshacer: enviar mensajes, publicar, compras, eliminar o cambiar ajustes.

---

## Límites

- iPhone Mirroring necesita un Mac con macOS 15 o posterior y un iPhone compatible. Desbloquear el iPhone pausa el mirroring.
- En macOS 26, iPhone Mirroring descarta los arrastres táctiles verticales en las listas, así que las listas se mueven con `scroll`; `swipe` sigue pasando las páginas de la pantalla de inicio y los carruseles.
- No hay multitáctil (sin pellizco), ni cámara ni Face ID, y el vídeo con DRM se ve en negro.
- iOS no tiene botón de Atrás; el modelo toca en su lugar el propio control de retroceso de la app.
- Algunas pantallas de Android nunca se asientan (un vídeo en reproducción), así que su árbol de accesibilidad no está disponible; en un Mac, Crok lee entonces su texto a partir de la imagen.

---

## Véase también

- [Navegador y uso del ordenador](28-browser-and-computer-use.md) — las herramientas de navegador y de escritorio
- [Permisos y seguridad](22-permissions-and-safety.md) — cómo pregunta Crok antes de actuar
- [Configuración](05-configuration.md) — `[features]` y otros ajustes
