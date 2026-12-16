# crok clone

`crok clone` descarga un repositorio Git en un almacén de contenido de Grove y monta un
árbol de trabajo proyectado (NFS en macOS, FUSE en Linux). Cada invocación lee
`CROK_CLONE` / `GROVE_CLONE` en este proceso, luego crok enable-all
(`CROK_GROVE` o `[cli] grove` en `~/.crok/config.toml`), y después `[clone] enabled`
autorizan el IPC de Clone.

Esto **no** activa Grove para los worktrees de sesión / `-w`. Esos usan una
puerta distinta (`CROK_WORKTREE_TYPE` y `[cli] grove_worktree` en
`~/.crok/config.toml`; consulta la [Referencia de configuración](26-config-reference.md)).
`CROK_WORKTREE_TYPE` y `[cli] grove_worktree` **no** activan `crok clone`.
`CROK_CLONE` / `GROVE_CLONE` / `[clone] enabled` **no** activan Grove para sesión /
`-w`.

Para activar **ambas** superficies sin tocar los ajustes específicos:

```bash
export CROK_GROVE=1
# or in ~/.crok/config.toml:
# [cli]
# grove = true
```

Los ajustes específicos siguen teniendo prioridad: `CROK_WORKTREE_TYPE=copy` mantiene los worktrees de sesión en
copia mientras clone puede seguir activado; `CROK_CLONE=0` mantiene `crok clone` desactivado mientras
los worktrees pueden seguir activados.

```bash
crok clone <url> [dir] [--branch NAME] [--full-history]
```

## Historial

**Por defecto es un arranque de profundidad 1** de la rama seleccionada (`blob:none` +
`--depth=1`). Solo esa rama se anuncia como ref de seguimiento remoto.

Usa `--full-history` cuando necesites el historial completo de commits, las etiquetas o todas las
ramas remotas en el momento del clon (el comportamiento por defecto anterior).

Tras un clon de profundidad 1, estos comandos profundizan **solo la rama seleccionada**:

```bash
git fetch --deepen=N origin
git fetch --unshallow origin
```

Descargar otra rama requiere un refspec explícito con profundidad limitada. Un
`git fetch origin` o `git fetch origin other` normal no traerá el historial
completo de esa rama a través del refspec por defecto:

```bash
git fetch --depth=1 origin refs/heads/NAME:refs/remotes/origin/NAME
```

RPC `clone_shallow`. Si el cliente lo rechaza, reinicia o actualiza el daemon (o
pasa `--full-history`):

```bash
```

En macOS también puedes instalar un agente KeepAlive:

```bash
```

## Autenticación

Los dos son mundos separados:

| Mundo | Qué cubre | Comandos | Almacén |
|-------|-----------|----------|---------|
| Crok | el modelo y la API | `crok login`, `crok logout` | `~/.crok/provider-auth/` |

`crok clone` nunca lee las credenciales de modelo de Crok para Git. Iniciar sesión en Crok no
da al daemon una credencial para el remoto, y `[clone] enabled = true` tampoco:
ese indicador es una **puerta de producto** que decide si `crok clone` se ejecuta
o no, no una autorización para GitHub.

Cuando Grove clasifica un fallo como un problema de credenciales, el clon imprime la
clase y los comandos que se encargan de ella, sin la URL del remoto:

```
Grove Git credentials rejected (unavailable).
Check `grove status` then `grove reload-credentials`.
```

| Clase | Significado | Siguiente paso |
|-------|-------------|----------------|
| `unavailable` | el daemon no tenía ninguna credencial utilizable, o el remoto la rechazó | `grove status` indica el proveedor activo; corrige esa fuente y luego `grove reload-credentials` |
| `expired-static` | el token caducó y este despliegue no renueva tokens | inicia una sesión nueva, o activa `GROVE_TOKEN_ROTATION=expected` |
| `carrier-stale` | el daemon esperó una reescritura del portador y sigue teniendo el token rechazado | espera a la reescritura, o `grove reload-credentials` |
| `other` | el proveedor de credenciales falló por otro motivo | `grove status`, y luego `grove reload-credentials` |

Solo `expired-static` y `carrier-stale` añaden su propia línea al mensaje. El
consejo para `unavailable` depende de qué proveedor tenga el daemon, y el

Un rechazo de credenciales sigue sin clasificarse: cuando un token no puede ver un repositorio
privado, GitHub responde como si el repositorio no existiera. Eso es
indistinguible de un error tipográfico en una URL pública, así que el clon lo informa como un
repositorio inexistente en lugar de adivinar sobre las credenciales.

`grove status` imprime un bloque de autenticación a nivel de daemon incluso sin montajes:

```
  auth: mode=auto live=git-delegate health=ok last=- reload=supported
        hint=credentials look healthy
```

`mode` es el `auth_mode` configurado; `live` es el proveedor que el daemon realmente
tiene. `mode` y `live` pueden diferir: ese es el caso que
`grove reload-credentials` sirve para arreglar. Por ejemplo, con `auth_mode = auto`,
un daemon que arrancó antes de que se escribiera un archivo de token se queda en `git-delegate`
hasta que se reconstruye la celda.

```bash
grove reload-credentials
# grove: credentials reloaded → token-file
```

La recarga reconstruye la celda a partir del entorno y del disco e imprime el proveedor en el que terminó;
no imprime secretos. No puede crear un inicio de sesión: con `auto` o `git` y sin
token del portador, configura primero `git credential` o `gh auth` y luego recarga.

`auth.degraded`, `auth.unavailable`, `auth.daemon-down` o `auth.old-daemon`.

## Daemon

`crok` no baja el daemon ni sus montajes) y espera al socket.

El binario `grove` se resuelve desde `PATH` y, después, desde el directorio del
ejecutable `crok` (por ejemplo `~/.crok/bin/grove` junto a `crok`). No hay
una ubicación de instalación aparte. macOS no tiene un paquete en PATH para grove; compílalo
desde el monorepo:

```bash
cargo build -p grove --release
```

En Linux, clone necesita un FUSE utilizable antes de iniciar un daemon: `/dev/fuse` debe
existir, y o bien este usuario puede abrirlo o hay un `fusermount3` / `fusermount` con setuid
error con comandos de instalación, no un bloqueo. Cuando ya hay un daemon en ejecución, la
comprobación se omite, ya que ese daemon puede tener privilegios que este proceso no tiene.

En Windows, clone monta mediante ProjFS (Windows Projected File System),
si está activado. Los directorios de salida de compilación como `target` y
`node_modules` se redirigen fuera del árbol proyectado como uniones NTFS
(`[redirects] windows_junction`, activado por defecto).
