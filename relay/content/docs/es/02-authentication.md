# Autenticación

Crok inicia sesión en proveedores de modelos: OpenAI Codex (suscripción de ChatGPT), OpenRouter, la API de Claude, DeepSeek, la Meta Model API y el GLM Coding Plan. Las cuentas de xAI no son compatibles en esta compilación.

## OpenRouter y OpenAI Codex

Inicia sesión en OpenRouter desde tu navegador:

```bash
crok login openrouter
crok models
crok --model openrouter/anthropic/claude-sonnet-4.6
```

También puedes definir `OPENROUTER_API_KEY` o guardar una clave desde stdin:

```bash
printenv OPENROUTER_API_KEY | crok login openrouter --with-api-key
```

Una clave del entorno tiene prioridad sobre la credencial de OpenRouter guardada. El flujo OAuth PKCE de OpenRouter intercambia la autorización del navegador por una clave de API del proveedor; usa la misma vía de inferencia que una clave de API proporcionada directamente.

Para una suscripción de ChatGPT, inicia sesión en Codex:

```bash
crok login openai-codex
crok --model openai-codex/gpt-6-astra
```

La devolución de llamada del navegador se ejecuta en loopback (`localhost:1455` para Codex; un puerto local libre para OpenRouter). El comando también imprime la URL de inicio de sesión. Los tokens de acceso de Codex se renuevan automáticamente antes de usarse; el acceso a los modelos de la suscripción y sus límites dependen de tu cuenta. Esto usa el endpoint de suscripción de Codex, no la facturación de la API de OpenAI Platform.

## Anthropic (API de Claude)

La API de Claude inicia sesión con una clave de API de la [Claude Console](https://platform.claude.com/settings/keys) y se factura por token contra el crédito de la Console. No hay inicio de sesión con navegador. Una suscripción de Claude (Pro o Max) es un producto distinto y no inicia sesión aquí.

```bash
crok login anthropic        # `crok login claude` is the same command
crok models
crok --model anthropic/claude-opus-5-5
```

`crok login anthropic` pide la clave en el terminal y no la muestra mientras la pegas. Crok comprueba la clave con Anthropic antes de guardarla. Otras dos credenciales parecen una clave de API y no pueden enviar mensajes: una clave de API de administrador (`sk-ant-admin...`) y un token de suscripción de Claude (`sk-ant-oat...`). Ambas se rechazan con un mensaje que indica de cuál se trata. También puedes definir `ANTHROPIC_API_KEY` o guardar una clave desde stdin:

```bash
printenv ANTHROPIC_API_KEY | crok login anthropic --with-api-key
```

`ANTHROPIC_API_KEY` es una variable que también definen otras herramientas. Si está en tu entorno, Crok ofrece los modelos de Anthropic y factura esa clave cuando eliges uno. Si no hay otro proveedor con la sesión iniciada, arranca con `anthropic/claude-opus-5-5`.

Al iniciar sesión se obtiene la lista de modelos de tu cuenta, que luego se actualiza cada hora. `/effort` ofrece los niveles que indica cada modelo (de `low` a `max` en los modelos actuales), con el nivel por defecto del propio modelo preseleccionado: `medium` en Opus 5.5 y Haiku 5.5, `high` en los demás. Los modelos que solo piensan con un presupuesto de tokens (Haiku 4.5 y la generación 4.5) funcionan sin pensar.

### Caché de prompts

Anthropic factura la entrada que tiene en caché a una décima parte del precio de entrada o menos, y solo la almacena hasta los puntos que marca una solicitud. Una solicitud puede marcar cuatro, y Crok usa los cuatro: la lista de herramientas, el prompt del sistema, el final de la solicitud anterior y el mensaje más reciente. Así, cada solicitud lee todo lo que envió la anterior y paga el precio completo solo por lo que se añadió.

Las entradas se conservan durante una hora. El valor por defecto de Anthropic es de cinco minutos, que es más barato de escribir (1,25 veces el precio de entrada, frente a 2 veces) y se pierde siempre que pasan más de cinco minutos entre dos solicitudes: mientras lees una respuesta, durante una compilación larga o mientras espera un aviso de permiso. La siguiente solicitud vuelve entonces a escribir toda la conversación. En ejecuciones desatendidas cuyas solicitudes se suceden sin pausa, la vida de cinco minutos cuesta menos:

```bash
CROK_ANTHROPIC_CACHE_TTL=5m crok agent ...
```

Algunas cosas reinician la caché porque cambian la conversación que lee el modelo: cambiar de modelo o de nivel de esfuerzo, la compactación, un rebobinado y la poda de resultados antiguos de herramientas, que por eso se ejecuta cada cinco prompts (consulta [`prune_every_n_turns`](13-memory.md#pruning-settings-compactionpruning)).

`crok usage <session-id>` imprime lo que usó una sesión, turno por turno. En una sesión sana, `cachedReadTokens` es cercano a `inputTokens` y `cacheCreationTokens` es pequeño.

### Diagnósticos de caché

Cuando una solicitud sí reinicia la caché, Crok te dice por qué. Cada solicitud de una conversación le indica a Anthropic qué respuesta la precedió, y Anthropic responde con el primer punto en que ambas solicitudes difieren ([diagnósticos de caché](https://platform.claude.com/docs/en/build-with-claude/cache-diagnostics)). Una solicitud que solo añadió contenido a la anterior no recibe respuesta y no se muestra nada. En caso contrario, aparece una línea en la conversación, en el terminal y en Crok Desktop:

```text
Prompt cache: the system prompt changed since the previous request. About 41,850 input tokens after the change were not read from the cache.
```

Nombra una de cuatro cosas: el modelo, el prompt del sistema, la lista de herramientas o los mensajes anteriores. La cifra de tokens es la estimación de Anthropic de cuánto de la solicitud venía después del cambio. Es un tamaño, no un importe facturado, y lo que venía antes del cambio sí se leyó de la caché. Tras un cambio de modelo, una compactación, un rebobinado o un turno de poda, la línea es esperable. En cualquier otro caso, apunta a algo que cambia el prompt entre dos solicitudes cuando no debería, como una lista de herramientas que llega en otro orden.

El mismo hallazgo se registra como `shell.turn.prompt_cache_miss` (`crok logs`). La actualización de un título y una pregunta lateral con `/btw` reproducen la conversación para leer su caché, así que también se comparan con ella, y una discrepancia ahí va solo al registro. Las solicitudes de un subagente se comparan dentro del subagente, también solo en el registro.

Para esto, Anthropic guarda durante poco tiempo hashes y estimaciones de tokens de cada una de esas solicitudes, y nada del texto del prompt. Solo se consulta su propio endpoint, nunca otro host que hable el protocolo Messages. Para desactivarlo:

```bash
CROK_ANTHROPIC_CACHE_DIAGNOSTICS=off crok
```

### Saldo de crédito y uso

Anthropic no tiene ninguna API que devuelva tu crédito restante. El saldo está en la [página de facturación](https://platform.claude.com/settings/billing) de la Console, donde también puedes activar la recarga automática.

Lo que sí tiene es el gasto. La Admin API informa de tokens y costes por día, modelo, workspace y clave de API. Necesita una clave de API de administrador (`sk-ant-admin01-...`), que solo puede crear una organización (Console, Settings, Organization); una cuenta individual no tiene Admin API. Los informes van unos cinco minutos por detrás de las solicitudes.

```bash
# Cost in USD cents per day for one month, by model
curl "https://api.anthropic.com/v1/organizations/cost_report?starting_at=2026-10-01T00:00:00Z&ending_at=2026-11-01T00:00:00Z&group_by[]=description" \
  -H "anthropic-version: 2023-06-01" -H "x-api-key: $ANTHROPIC_ADMIN_KEY"

# Tokens per day, with cache reads and writes separated
curl "https://api.anthropic.com/v1/organizations/usage_report/messages?starting_at=2026-10-01T00:00:00Z&ending_at=2026-11-01T00:00:00Z&bucket_width=1d&group_by[]=model" \
  -H "anthropic-version: 2023-06-01" -H "x-api-key: $ANTHROPIC_ADMIN_KEY"
```

El crédito restante es entonces el saldo que mostró la página de facturación en un día dado, menos el coste informado desde entonces. Las concesiones de crédito y su caducidad no aparecen en el informe.

## Meta Model API

La [Meta Model API](https://dev.meta.ai/docs/quickstart) inicia sesión con una clave de API del panel de la Model API. No hay inicio de sesión con navegador.

```bash
crok login meta
crok models
crok --model meta/muse-wonder-1.0
```

`crok login meta` (`crok login meta-code` y `crok login muse` son el mismo comando) pide la clave en el terminal sin mostrarla y la comprueba con Meta antes de guardarla. Las claves empiezan por `LLM_`. También puedes definir `META_API_KEY` (la variable que lee el propio CLI `muse` de Meta) o `MODEL_API_KEY` (la variable que usa la documentación de la Model API), o guardar una clave desde stdin:

```bash
printenv META_API_KEY | crok login meta --with-api-key
```

Una suscripción a Muse Code cubre únicamente el CLI `muse` de Meta. Las claves que creas para la Model API se facturan por uso a tu cuenta de Meta, y eso es lo que usa este inicio de sesión.

Al iniciar sesión se obtiene la lista de modelos de tu cuenta, que luego se actualiza cada hora. La lista integrada es Muse Wonder (`muse-wonder-1.0`), Muse Spark 1.3, 1.2 y 1.1 (`muse-spark-1.3`, `muse-spark-1.2`, `muse-spark-1.1`), sus variantes en modo Contributor (`muse-spark-1.3-contributor`, `muse-spark-1.2-contributor`) y Muse Ember (`muse-ember-1.0`). Un modelo que Meta publique más adelante puede usarse de inmediato con su ID con prefijo, por ejemplo `crok --model meta/<new-model>`.

Los modelos Muse siempre razonan. `/effort` ofrece `minimal`, `low`, `medium`, `high`, `xhigh` y `max`, con el valor por defecto del propio modelo preseleccionado: `max` en Muse Wonder y Muse Ember, `high` en Muse Spark. `none` no se ofrece porque Meta lo rechaza. Los modelos leen texto, imágenes, PDF, audio y vídeo; la salida es texto.

## DeepSeek

DeepSeek inicia sesión con una clave de API de [platform.deepseek.com](https://platform.deepseek.com/api_keys). No hay inicio de sesión con navegador.

```bash
crok login deepseek
crok models
crok --model deepseek/deepseek-v4-pro
```

`crok login deepseek` pide la clave en el terminal y no la muestra mientras la pegas. Crok comprueba la clave con DeepSeek antes de guardarla, así que una clave mal escrita se rechaza al instante. También puedes definir `DEEPSEEK_API_KEY` o guardar una clave desde stdin:

```bash
printenv DEEPSEEK_API_KEY | crok login deepseek --with-api-key
```

Al iniciar sesión se obtiene la lista de modelos de tu cuenta, que luego se actualiza cada hora, de modo que un modelo que DeepSeek publique más adelante aparece sin actualizar Crok. El uso se factura a tu saldo de DeepSeek.

El pensamiento está activado por defecto. `/effort` ofrece los niveles que DeepSeek indica para el modelo (`low`, `high`, `max`) y `none`, que desactiva el pensamiento. `deepseek-v4-pro` solo lee texto: una imagen en la conversación se sustituye por una nota breve en lugar de enviarse.

## GLM Coding Plan

Una suscripción a [GLM Coding Plan](https://docs.z.ai/devpack/overview) inicia sesión con la clave de API de la cuenta que la tiene. No hay inicio de sesión con navegador. El plan se vende en dos sitios que mantienen cuentas separadas, y una clave de uno la rechaza el otro, así que inicia sesión en aquel en el que te suscribiste:

| Suscrito en | Iniciar sesión | Crear la clave en | Clave de entorno |
|---|---|---|---|
| z.ai | `crok login glm` | [z.ai/manage-apikey/apikey-list](https://z.ai/manage-apikey/apikey-list) | `ZAI_API_KEY` |
| bigmodel.cn (China continental) | `crok login glm-cn` | [bigmodel.cn/coding-plan/personal/overview](https://bigmodel.cn/coding-plan/personal/overview) | `ZHIPU_API_KEY` |

```bash
crok login glm
crok --model glm/glm-5.3

# or, for a subscription from bigmodel.cn
crok login glm-cn
crok --model glm-cn/glm-5.3
```

Ambos comandos piden la clave en el terminal sin mostrarla y la comprueban con el sitio antes de guardarla. Una clave rechazada no se guarda, y el mensaje nombra el otro comando, ya que una clave del otro sitio es la causa habitual. Para guardar una clave desde stdin en su lugar:

```bash
printenv ZAI_API_KEY | crok login glm --with-api-key
```

Las solicitudes van al endpoint de programación propio del plan, que es el que consume la cuota de la suscripción. Todos los niveles del plan incluyen `glm-5.3` (solo texto) y `glm-5.3-flash` (también lee imágenes). Estos modelos siempre razonan: `/effort` ofrece `low`, `high` y `max`, y no hay forma de desactivar el razonamiento.

Los términos del plan lo limitan a las herramientas de programación que indica su proveedor ([z.ai](https://docs.z.ai/devpack/tool/others)), y Crok no está en esa lista. Usar tu suscripción aquí es decisión tuya; el proveedor puede restringir una suscripción usada fuera de sus herramientas indicadas.

## Credenciales

Las credenciales de los proveedores se guardan en `~/.crok/provider-auth/` (bajo `$CROK_HOME` cuando está definido), con escrituras atómicas y permisos de archivo solo para el propietario en Unix. Para eliminar las credenciales guardadas:

```bash
crok logout openrouter
crok logout openai-codex
crok logout anthropic
crok logout deepseek
crok logout meta
crok logout glm        # or glm-cn
```

Una clave en el entorno (`OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `META_API_KEY`, `MODEL_API_KEY`, `ZAI_API_KEY`, `ZHIPU_API_KEY`) tiene prioridad sobre la guardada, y `crok logout` no la elimina; quítala también si quieres dejar de usarla. `crok logout` a secas cierra la sesión de todos los proveedores. Consulta los [modelos personalizados](11-custom-models.md#openrouter-model-discovery) para la actualización del catálogo y la configuración de proveedores.

## Primer inicio

En el primer inicio interactivo sin una credencial de proveedor ni una elección explícita de modelo, Crok te pregunta en qué proveedor iniciar sesión: OpenAI Codex, OpenRouter, DeepSeek, un GLM Coding Plan de z.ai o bigmodel.cn, la API de Claude o la Meta Model API. Si lo omites, o inicias la TUI sin ninguna credencial utilizable, la pantalla de bienvenida te indica que salgas y ejecutes `crok login` con un proveedor.

## Sin interfaz y CI

Define la clave del proveedor en el entorno (`OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `META_API_KEY`, `ZAI_API_KEY` o `ZHIPU_API_KEY`), o canaliza una clave a `crok login <provider> --with-api-key` una sola vez. El inicio de sesión de Codex necesita un navegador, así que ejecuta `crok login openai-codex` en una máquina que lo tenga y copia `~/.crok/provider-auth/` si hace falta.

## Modelos personalizados

Una entrada `[model.<id>]` con su propio `api_key` o `env_key` se autentica por sí misma y no necesita inicio de sesión en ningún proveedor. Consulta los [modelos personalizados](11-custom-models.md).

## Cuentas de xAI

El soporte para cuentas de xAI se ha eliminado de esta compilación:

- `crok login` requiere un proveedor; `--oauth`, `--device-auth` y el inicio de sesión con navegador en grok.com han desaparecido, igual que el OIDC/SSO empresarial y los comandos de proveedor de autenticación externo.
- Las sesiones de xAI guardadas en `~/.crok/auth.json` se ignoran.
- Los comandos `/login`, `/logout` y `/privacy` han desaparecido, junto con la facturación de SuperGrok y el proveedor de voz de xAI.
- Los modelos servidos por la propia API de xAI se ocultan del selector de modelos a menos que `XAI_API_KEY` esté definida en el entorno (una clave de API simple, no un inicio de sesión de cuenta). Los modelos Grok también están disponibles a través de OpenRouter, por ejemplo `crok --model openrouter/x-ai/grok-4`.
