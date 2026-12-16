# Control remoto

El control remoto te permite seguir y dirigir las sesiones que se ejecutan en este ordenador desde la **app de Crok** en tu teléfono
(iOS y Android) o desde la **web**:

- ve todas las sesiones de todos los ordenadores con sesión iniciada, con su estado (trabajando, esperando aprobación, inactiva, sin conexión);
- lee la transcripción mientras se transmite: tus prompts, las respuestas, las llamadas a herramientas, el plan;
- envía un prompt a una sesión, como si lo escribieras aquí;
- detén el turno en curso;
- consulta la información de la sesión: modelo, nivel de razonamiento, carpeta, rama, tokens, coste y contexto.

Funciona a través de un **relé** que ejecutas tú mismo: un despliegue de Convex con una pequeña app web en Vercel (inicio de sesión con GitHub o
Google mediante Clerk). Su código está en [`relay/`](../../../../../relay) en el
repositorio.

Iniciar sesión aquí es **opcional** y **independiente del inicio de sesión del proveedor de modelos**: vincula este ordenador a tu cuenta de
control remoto y no tiene nada que ver con las claves de los modelos. Mientras no inicies sesión, nada sale de este ordenador.

---

## Iniciar sesión

| Dónde | Cómo |
|---|---|
| Terminal | `crok remote login` |
| TUI | `/remote login` |
| Crok Desktop | **Ajustes** → **Control remoto** → **Iniciar sesión…** |

Recibes un código corto (`BCDF-GHJK`), un enlace y, en la terminal, un código QR. Abre el enlace (Crok lo abre por ti cuando
puede), inicia sesión con GitHub o Google, comprueba que la página nombra este ordenador y apruébalo. Un teléfono que ya tenga sesión iniciada
en la app de Crok también puede aprobarlo: **Ajustes** → **Vincular un ordenador** y luego escanea el código QR.

Aprueba solo un inicio de sesión que acabas de iniciar tú. El código es válido durante diez minutos.

No hay que introducir ninguna dirección: crok incluye su relé integrado. El enlace se guarda en
`$CROK_HOME/remote/credentials.json`, legible solo por ti. Las compilaciones de prueba (crok-test, Crok Desktop Test) inician sesión en
un relé de prueba aparte y guardan su enlace en `credentials-dev.json`, así que nunca tocan tu inicio de sesión real.

## Qué se comparte

Mientras este ordenador tenga la sesión iniciada, cada proceso de crok en ejecución refleja sus sesiones en el relé: la TUI y cada tarea de
Crok Desktop. Una sesión aparece en tu teléfono en cuanto tiene un prompt (o de inmediato, cuando retomas una con historial), con
sus últimos turnos.

Tu teléfono y la web también muestran **todas las demás sesiones de este ordenador**, agrupadas por proyecto (la carpeta, o el repositorio
git en el que está; las sesiones de un worktree van con el repositorio del que procede). Un crok en ejecución envía esa lista cuando
inicia sesión y cada diez minutos, mientras haya uno en ejecución aquí; deja fuera los subagentes, las ejecuciones puntuales de `crok -p` y
las sesiones que están en la carpeta temporal del sistema. Al abrir una de esas sesiones en el teléfono, un crok en ejecución aquí lee sus últimos
turnos del disco. Las sesiones que ningún crok ejecuta son de solo lectura allí: retómala aquí para continuarla. Los proyectos y las sesiones pueden
ordenarse como quieras en el teléfono o en la web; ese orden se comparte entre ambos (la barra lateral de Crok Desktop mantiene el suyo).

Los teléfonos y la web pueden entonces enviarle prompts. Un prompt desde un teléfono se ejecuta aquí exactamente igual que uno que escribes tú: la TUI
lo muestra con un aviso **Prompt de <teléfono>**, y Crok Desktop con una pequeña leyenda **de <teléfono>**. Si ya hay un turno en curso,
el prompt del teléfono espera y se ejecuta cuando termine. Las solicitudes de permiso siguen apareciendo aquí, en este ordenador; el teléfono muestra
**Esperando aprobación en <ordenador>**.

El pie de página muestra **● remote** mientras el enlace está activo (**○ remote** mientras se conecta).

## Desactivarlo

| | |
|---|---|
| Dejar de compartir, mantener la sesión iniciada | `/remote off`, el interruptor **Compartir tareas con mi teléfono** en Crok Desktop, o `[remote] enabled = false` |
| Cerrar la sesión de este ordenador | `crok remote logout`, `/remote logout` o **Cerrar sesión** en Crok Desktop |
| Cerrar la sesión desde otro lugar | **Dispositivos** en la app de Crok o en la web |

```toml
[remote]
enabled = true                                  # mirror sessions while signed in (default)
```

`CROK_REMOTE_CONTROL=0` lo desactiva para una sola ejecución. Solo para ejecutar un relé propio (`relay/`): `[remote] url` o
`CROK_REMOTE_URL` sustituye al integrado.

## Comprobación

```sh
crok remote status          # signed in? as whom, which relay, is the link still valid
crok remote status --json
```

`/remote` en la TUI muestra lo mismo, además de si el enlace está activo ahora mismo.

## Límites

- Las sesiones que se ejecutan a través del líder (`[cli] use_leader = true`), `crok agent serve` y `crok -p` sin interfaz no se reflejan.
- El relé conserva el texto de cada elemento hasta 32 000 caracteres (este ordenador lo conserva entero) y elimina su copia de una
  sesión 30 días después de la última actividad de la sesión.
- Responder a las solicitudes de permiso desde el teléfono, las notificaciones push y iniciar sesiones nuevas desde el teléfono todavía
  no están disponibles.
