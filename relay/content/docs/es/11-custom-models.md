# Modelos personalizados

Crok se conecta a endpoints de modelos personalizados para proveedores alternativos, modelos autoalojados y para sobrescribir los ajustes integrados. Esta guía explica cómo seleccionar modelos, configurar endpoints e integrar proveedores de terceros.

## Descubrimiento de modelos de OpenRouter

Tras `crok login openrouter`, o cuando `OPENROUTER_API_KEY` está definida, Crok descarga el catálogo público de modelos de OpenRouter al arrancar si su caché tiene más de una hora. Los agentes en ejecución lo comprueban cada hora y actualizan el selector de `/model` automáticamente. Los modelos recién publicados aparecen sin actualizar el software. El último catálogo correcto se conserva ante fallos de red en `~/.crok/openrouter-models.json`; en esta caché nunca se guardan los valores de las credenciales. `[features] remote_fetch = false` desactiva la actualización automática por red.

```bash
crok models             # list available models
crok models --refresh   # request a refresh immediately
crok --model openrouter/<provider>/<model>
```

Los ID de modelos de OpenRouter en el selector llevan el prefijo `openrouter/`; las solicitudes usan el slug original de proveedor/modelo. Se incluyen todos los modelos de chat con salida de texto, incluidos los que no admiten herramientas. Los modelos sin herramientas pueden responder a prompts, pero no pueden ejecutar acciones de programación. Los modelos solo de imagen, solo de audio, de embeddings y otros que no son de chat quedan fuera de la interfaz de conversación de texto de este agente de programación.

Los metadatos del catálogo aportan los límites de contexto, los límites de salida y las capacidades. Las sobrescrituras `[model.*]` del usuario tienen prioridad sobre el descubrimiento. Para elegir un modelo por defecto:

```toml
[models]
default = "openrouter/anthropic/claude-sonnet-4.6"
```

Los ID de proveedor integrados `openrouter`, `openai-codex`, `anthropic`, `deepseek`, `meta`, `glm` y `glm-cn` también funcionan con alias personalizados, incluidos los slugs de modelos nuevos:

```toml
[model.my-router-model]
model_provider = "openrouter"
model = "anthropic/claude-sonnet-4.6"
context_window = 1000000

[model.my-codex]
model_provider = "openai-codex"
model = "gpt-6-astra"
context_window = 272000
```

Estos heredan el endpoint, el protocolo y las credenciales guardadas del proveedor. Los ajustes opcionales de `[model_providers.openrouter]` se aplican tanto a los modelos descubiertos como a los alias. Las claves de API explícitas del modelo o las claves de entorno conservan la prioridad. Cambiar el endpoint de un proveedor integrado requiere credenciales explícitas para ese endpoint; las credenciales guardadas del proveedor están restringidas a la URL canónica del proveedor.

### Límites de salida en OpenRouter

El catálogo de OpenRouter indica cuánta salida admite cada modelo, y Crok pide esa cantidad, hasta 131 072 tokens por respuesta. La cifra indicada no siempre es la que acepta el proveedor del modelo. Cuando un proveedor rechaza una solicitud por pedir demasiada salida, Crok lee el límite del rechazo, vuelve a enviar la solicitud con él y lo recuerda en `~/.crok/learned-output-limits.json` durante 30 días, de modo que un modelo recién listado sigue funcionando aunque su listado sea incorrecto. Borra ese archivo para que Crok olvide lo aprendido.

Para elegir tú mismo el límite, defínelo en el modelo. Un valor definido así se envía tal cual, también por encima de 131 072, aunque nunca por encima de un límite que el proveedor haya rechazado:

```toml
[model."openrouter/minimax/minimax-m4"]
max_completion_tokens = 262144
```

Referencias de implementación: [OpenRouter OAuth PKCE](https://openrouter.ai/docs/guides/overview/auth/oauth), [catálogo de modelos de OpenRouter](https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties), [Pi Codex OAuth](https://github.com/badlogic/pi-mono/blob/main/packages/ai/src/auth/oauth/openai-codex.ts) y [autenticación de Codex](https://developers.openai.com/codex/auth/).

---

## Modelos por defecto

Los modelos de Crok vienen del proveedor en el que inicias sesión: `crok login openai-codex` añade los modelos de la suscripción de Codex (`openai-codex/...`), `crok login openrouter` o `OPENROUTER_API_KEY` añade el catálogo de OpenRouter (`openrouter/...`, incluidos los modelos Grok bajo `openrouter/x-ai/...`), `crok login deepseek` o `DEEPSEEK_API_KEY` añade los modelos de tu cuenta de DeepSeek (`deepseek/...`, descargados al iniciar sesión y cada hora después; `crok models --refresh` los descarga ahora), `crok login glm` o `crok login glm-cn` añade los modelos del GLM Coding Plan (`glm/glm-5.3`, `glm/glm-5.3-flash`, o los mismos bajo `glm-cn/`), `crok login anthropic` o `ANTHROPIC_API_KEY` añade los modelos de tu cuenta de la API de Claude (`anthropic/...`, descargados al iniciar sesión y cada hora después), y `crok login meta` o `META_API_KEY` añade los modelos de la Meta Model API (`meta/...`, descargados al iniciar sesión y cada hora después). Un modelo que un proveedor publique más adelante puede usarse enseguida con su ID con prefijo, por ejemplo `crok --model glm/<new-model>`. Los modelos servidos mediante `XAI_API_KEY`, como `grok-4.5`, están ocultos a menos que esa clave esté definida. Define `[models] default` para elegir el modelo con el que empiezan las sesiones nuevas.

Lista todos los modelos disponibles:

```bash
crok models
```

---

## Seleccionar un modelo

### Flag de la CLI

```bash
crok -p "Hello" -m grok-4.6
```

### Comando de barra

En la TUI, cambia de modelo durante una sesión:

```
/model grok-4.6
```

O usa el alias:

```
/m grok-4.6
```

### Selector de modelos (Ctrl+M)

Pulsa `Ctrl+M` desde el panel del historial de desplazamiento para abrir el selector de modelos. Enumera todos los modelos disponibles, integrados y personalizados, y te permite cambiar con una sola pulsación. Con el prompt enfocado, `Ctrl+M` alterna la entrada multilínea; usa `/model` para cambiar sin salir del prompt.

### Lista de permitidos de la flota (`requirements.toml`)

Los hosts empresariales pueden fijar el conjunto **seleccionable**, no solo el predeterminado, en un `requirements.toml` firmado. Esa lista **sustituye** cualquier `allowed_models` del usuario (no es una unión), así que `/model`, `Ctrl+M` y `-m` no pueden ofrecer modelos fuera de ella.

```toml
[models]
default = "grok-4.5"
allowed_models = ["grok-4.5", "grok-4*"]
```

Una fijación de flota coincide con el **ID del modelo** (no con una clave de catálogo elegida por el usuario), así que una entrada local `[model.<name>]` no puede ampliar el conjunto. El `allowed_models` de la configuración del usuario sigue coincidiendo con la clave de catálogo o el ID del modelo. Omite la clave para dejar vigente la configuración del usuario. Un array vacío es sin restricciones. Una fijación presente pero ilegible falla en cerrado (no se puede seleccionar nada). Un valor por defecto o de `-m` fuera del conjunto fijado se rechaza una vez descargado el catálogo de modelos; contacta con tu administrador, ya que la lista no es editable por el usuario.

### Valor por defecto en la configuración

Define un valor por defecto persistente en `~/.crok/config.toml`:

```toml
[models]
default = "grok-4.5"
```

---

## Backends de API admitidos

Define `api_backend` en tu configuración `[model.*]` para elegir qué protocolo usa el modelo:

| Valor | API | Por defecto |
|-------|-----|-------------|
| `"chat_completions"` | OpenAI Chat Completions (`/v1/chat/completions`) | Sí |
| `"responses"` | OpenAI Responses (`/v1/responses`) | |
| `"messages"` | Anthropic Messages (`/v1/messages`) | |
| `"openrouter"` | OpenRouter Chat Completions con compatibilidad de razonamiento específica del proveedor | |
| `"openai_codex"` | Responses de la suscripción de ChatGPT Codex | |
| `"deepseek"` | DeepSeek Chat Completions: el razonamiento se activa por solicitud y el razonamiento anterior se reenvía a través de un bucle de herramientas | |
| `"glm"` | Zhipu GLM Chat Completions, tal como lo sirve el GLM Coding Plan: el razonamiento siempre está activado y las llamadas a herramientas se transmiten en streaming | |
| `"meta"` | Meta Model API Chat Completions: el razonamiento siempre está activado, se conservan los esquemas JSON nativos y una llamada a herramienta forzada pasa a `auto` | |

Cuando omites `api_backend`, Crok usa el backend del proveedor configurado, o `chat_completions` para un modelo personalizado independiente.

Para enviar cabeceras de autenticación o de versión específicas del proveedor (por ejemplo, el `x-api-key` de Anthropic), usa el campo `extra_headers` descrito más abajo. Crok envía esas cabeceras tal cual con cada solicitud al endpoint.

---

## Configurar modelos personalizados

Añade endpoints de modelos personalizados en `~/.crok/config.toml` bajo secciones `[model.<name>]`:

```toml
[model.my-model]
model = "model-id"                        # Model identifier sent to the API
base_url = "https://api.example.com/v1"   # OpenAI-compatible endpoint
name = "Display Name"                     # Shown in the model picker
description = "Model description"          # Optional description
api_key = "sk-..."                        # API key for this provider (optional)
env_key = "XAI_API_KEY"                   # Env var holding the API key (optional; string or array)
api_backend = "chat_completions"          # See the backend table above
reasoning_summary = "concise"             # Responses API only: "none", "auto", "concise", or "detailed"
temperature = 0.7                         # Sampling temperature
top_p = 0.95                              # Nucleus sampling parameter
max_completion_tokens = 8192              # Maximum tokens per response
context_window = 128000                   # Total context window in tokens
extra_headers = { "x-api-key" = "sk-..." } # Extra request headers, sent verbatim (optional)
query_params = { api-version = "2026-07-22" } # Query params appended to every request URL (optional)
env_http_headers = { "X-Tenant" = "TENANT_TOKEN" }    # Headers from env vars, resolved at client build (optional)
```

### Resolución de credenciales

Crok resuelve la clave de API en este orden:

1. El campo `api_key` de la configuración del modelo
2. La(s) variable(s) de entorno nombradas por `env_key`: una sola cadena o un array de nombres. Gana el primer valor definido y no vacío (por ejemplo `env_key = ["ANTHROPIC_AUTH_TOKEN", "LC_ANTHROPIC_AUTH_TOKEN"]` para el reenvío `LC_*` de SSH)
3. La credencial del proveedor con sesión iniciada (de `crok login <provider>`, o la clave de entorno del proveedor), para un modelo de proveedor sin `api_key`/`env_key` propios. Se envía solo al endpoint propio de ese proveedor: un modelo de proveedor cuyo `base_url` o `api_backend` se cambia no recibe ninguna credencial
4. La variable de entorno `XAI_API_KEY` (alternativa global; Crok también acepta `CROK_CODE_XAI_API_KEY` por compatibilidad con versiones anteriores)

### Ventana de contexto

El valor `context_window` le indica a Crok cuándo activar la autocompactación. Cuando sobrescribes un modelo conocido, Crok hereda la ventana de contexto de ese modelo. Cuando defines un modelo nuevo y omites `context_window`, Crok usa por defecto 200 000 tokens, así que defínelo explícitamente para que coincida con tu proveedor.

### Límite de tamaño de solicitud

`max_request_bytes` es el cuerpo de solicitud más grande que acepta tu endpoint. Crok expulsa de la conversación las imágenes en línea más antiguas para mantenerse por debajo de él, de modo que una sesión con muchas capturas de pantalla siga funcionando en lugar de ser rechazada. Cuando lo omites, Crok elige el valor por defecto del `api_backend`: 30 MB para `messages` y 50 MiB para `chat_completions` y `responses`. Defínelo solo cuando tu host imponga un límite distinto.

El límite es una propiedad del endpoint, así que también funciona en un bloque compartido `[model_providers.<id>]`, donde todos los modelos que apuntan a ese proveedor lo heredan; un `max_request_bytes` en el propio modelo sobrescribe el valor del proveedor.

```toml
[model_providers.messages-gateway]
base_url = "https://gateway.example/v1"
api_backend = "messages"
max_request_bytes = 25000000   # every model on this provider inherits it

[model.claude-sonnet]
model = "claude-sonnet"
model_provider = "messages-gateway"   # inherits 25 MB

[model.claude-opus]
model = "claude-opus"
model_provider = "messages-gateway"
max_request_bytes = 20000000   # per-model override
```

### Cabeceras por defecto globales

Para aplicar las mismas cabeceras a *todos* los modelos del catálogo (integrados, precargados desde `/v1/models` o personalizados), defínelas una vez en la sección global `[models]` en lugar de repetirlas por modelo:

```toml
[models]
extra_headers = { "X-Request-Tags" = "team=example,env=prod" }
```

Actúan como base para las solicitudes de inferencia de cada modelo. Una entrada `[model.<id>].extra_headers` por modelo sobrescribe el valor global por defecto **clave por clave** (sin distinguir mayúsculas): una clave definida en el modelo gana, mientras que las claves que solo existen en el global las sigue heredando ese modelo. Igual que el campo por modelo, viajan en las llamadas de inferencia de ese modelo, no en servicios aparte como la generación de imágenes o de vídeo, lo que las hace útiles para etiquetas de atribución (por ejemplo, seguimiento de costes) sin volver a declararlas cada vez que aparece un modelo nuevo.

### Valores por defecto globales

Unos pocos ajustes comunes por modelo también se pueden definir una vez en `[models]` como valor por defecto para *todos* los modelos. Un valor `[model.<id>]` por modelo siempre gana; el global solo rellena donde un modelo (o la lista de modelos del servidor) dejó el campo sin definir:

```toml
[models]
temperature                 = 0.7
top_p                       = 0.95
max_completion_tokens       = 8192
max_retries                 = 8
rate_limit_retry_threshold  = 4
inference_idle_timeout_secs = 600
subagent_rate_limit_max_attempts = 8
stream_tool_calls           = true
```

Es un conjunto pequeño y fijo de ajustes para todo el entorno. Los ajustes que identifican un modelo concreto (`model`, `base_url`, `api_key`, `context_window`, ...) no pueden tener un valor por defecto de esta manera, y unos pocos ajustes con su propia configuración dedicada (la autocompactación (`[session]`), la etiqueta del prompt del sistema (`[agent]`) y el esfuerzo de razonamiento (`[models].default_reasoning_effort`)) mantienen su ubicación actual.

`rate_limit_retry_threshold` y `subagent_rate_limit_max_attempts` seleccionan rutas de reintento 429 distintas para los subagentes. Configurar `rate_limit_retry_threshold` hace que el muestreador se encargue de esos reintentos y desactiva el bucle de espera aparte de los subagentes, incluido su presupuesto de espera acumulada de 150 segundos y la telemetría de espera. `subagent_rate_limit_max_attempts` se aplica solo cuando el umbral del muestreador no está definido.

> **Nota sobre `stream_tool_calls`:** este afecta a la *forma* de la solicitud, no solo al muestreo. Algunos endpoints (algunos proveedores BYOK) esperan que no esté definido; si un `stream_tool_calls = true` global causa problemas con uno de esos modelos, excluye ese modelo con `stream_tool_calls = false` en su bloque `[model.<id>]`.

### Parámetros de consulta de la solicitud

Algunos gateways enrutan o versionan según la cadena de consulta. `query_params` añade parámetros de consulta codificados con porcentaje a cada solicitud que Crok hace para un modelo. Por ejemplo, un gateway que selecciona una versión de la API de esta forma:

```toml
[model.my-gateway]
model = "my-model"
base_url = "https://gateway.example/v1"
api_backend = "responses"
env_key = "GATEWAY_API_KEY"
query_params = { api-version = "2026-07-22" }
```

Una clave que también aparece en la cadena de consulta de `base_url` se sobrescribe (gana el último valor) en lugar de duplicarse. Los parámetros de consulta se guardan en la sesión, así que no pongas secretos en ellos: usa `env_http_headers` para un secreto.

### Cabeceras desde variables de entorno

`env_http_headers` asigna una cabecera de solicitud al nombre de una variable de entorno que aporta su valor, de modo que un secreto por solicitud nunca tenga que escribirse en `config.toml`:

```toml
[model.gateway]
model = "my-model"
base_url = "https://gateway.example/v1"
env_http_headers = { "X-Tenant-Token" = "GATEWAY_TENANT_TOKEN" }
```

Crok lee cada variable cuando construye el cliente de una sesión y coloca el valor solo en las cabeceras de la solicitud, nunca en disco. Una cabecera se omite cuando su variable no está definida o está en blanco, y un valor resuelto sobrescribe una entrada `extra_headers` del mismo nombre. Usa `extra_headers` para un valor estático y `env_http_headers` para uno que venga del entorno.

Ambos campos también funcionan en un bloque compartido `[model_providers.<id>]`. Un modelo que apunta a un proveedor con `model_provider = "<id>"` hereda los `query_params` y `env_http_headers` del proveedor cuando no define los suyos, igual que se hereda `extra_headers`.

### Aviso del modelo

`notice` coloca un mensaje encima del prompt mientras el modelo esté seleccionado. El banner no se puede descartar. Desaparece cuando cambias a un modelo sin aviso.

```toml
[model.legacy]
model = "legacy-model"
base_url = "https://gateway.example/v1"
notice = { severity = "warning", text = "This model is deprecated on Oct 15. Switch to grok-4.6.", label = "deprecated" }
```

`severity` establece el color del banner y es `info`, `warning` o `critical`. Por defecto es `info`. `text` es obligatorio, y el texto largo se ajusta a varias líneas. `label` es una etiqueta corta opcional que se muestra antes del texto. Un endpoint de modelos personalizado puede enviar el mismo objeto como `notice` o `_meta.notice` en la entrada de un modelo. Para quitar un aviso que lleva un modelo integrado o remoto, define `notice = { text = "" }`.

---

## Sobrescribir modelos integrados

Puedes sobrescribir campos concretos de los modelos integrados sin redefinirlo todo. Especifica solo los campos que quieras cambiar:

```toml
# Override only the API key for a default model
[model.grok-4.6]
api_key = "my-api-key"

# Override temperature and add a custom API key
[model.grok-4.6]
temperature = 0.5
api_key = "sk-custom"
```

Cuando sobrescribes un modelo integrado, Crok parte de la configuración por defecto (incluido el `base_url` correcto) y luego aplica solo los campos que especificas. Los campos no especificados se heredan del valor por defecto.

### Orden de prioridad

1. Tu configuración (`[model.*]`) -- la prioridad más alta
2. Modelos precargados desde `/v1/models` remoto
3. Valores por defecto codificados -- la prioridad más baja

---

## Ejemplos de proveedores

### Anthropic (Claude)

Para la propia API de Claude, inicia sesión en lugar de escribir una entrada: `crok login anthropic` (o `ANTHROPIC_API_KEY`) añade todos los modelos de tu cuenta bajo `anthropic/...`, con la clave en la cabecera que espera Anthropic y las solicitudes preparadas para su caché de prompts. Consulta [Autenticación](02-authentication.md#anthropic-claude-api).

Una entrada `[model.*]` sirve para un gateway u otro servicio que habla el protocolo Anthropic Messages:

```toml
[model.claude-gateway]
model = "claude-opus-5-5"
base_url = "https://gateway.example.com/v1"
name = "Claude Opus 5.5 (gateway)"
api_backend = "messages"
context_window = 1000000
extra_headers = { "x-api-key" = "gateway-key", "anthropic-version" = "2023-06-01" }
```

El backend `messages` usa el protocolo Anthropic Messages. Un servicio que se autentica con una cabecera `x-api-key` en lugar de `Authorization: Bearer` recibe su clave mediante `extra_headers`, que Crok envía tal cual.

### OpenAI (Chat Completions)

```toml
[model.gpt-4o]
model = "gpt-4o"
base_url = "https://api.openai.com/v1"
name = "GPT-4o"
env_key = "OPENAI_API_KEY"
```

`api_backend` es `"chat_completions"` por defecto, así que no necesitas definirlo explícitamente para OpenAI.

### OpenAI (API Responses)

Si tu proveedor admite la API Responses, más reciente:

```toml
[model.gpt-4o-responses]
model = "gpt-4o"
base_url = "https://api.openai.com/v1"
name = "GPT-4o (Responses)"
api_backend = "responses"
env_key = "OPENAI_API_KEY"
```

En la API Responses, Crok pide por defecto un resumen de razonamiento `concise`; de ahí sale el texto de razonamiento que se muestra en la interfaz. `reasoning_summary` cambia la solicitud: `detailed` o `auto` para un resumen más completo, o `none` para omitir el campo en gateways que lo rechazan.

### AWS Bedrock (Mantle)

El gateway compatible con OpenAI de Bedrock rechaza `reasoning.summary`, así que define `reasoning_summary = "none"`. Se autentica con una clave de API de Bedrock como token bearer; el siguiente ejemplo genera una de corta duración mediante un proveedor de autenticación con nombre:

```toml
[auth_provider.bedrock]
command = "aws-bedrock-token"   # prints a Bedrock API key on stdout (e.g. via aws-bedrock-token-generator)
token_ttl_secs = 3600

[model."bedrock-grok-4.6"]
model = "xai.grok-4.6"
base_url = "https://bedrock-mantle.us-west-2.api.aws/openai/v1"
name = "Grok 4.6 (Bedrock)"
api_backend = "responses"
reasoning_summary = "none"
auth_provider = "bedrock"
context_window = 500000
```

### Ollama (modelos locales)

Ejecuta modelos en local con [Ollama](https://ollama.ai):

```toml
[model.ollama-codellama]
model = "codellama"
base_url = "http://localhost:11434/v1"
name = "CodeLlama (Ollama)"
```

Asegúrate de que Ollama se esté ejecutando (`ollama serve`) y de que el modelo esté descargado (`ollama pull codellama`).

### Together AI

```toml
[model.together-mixtral]
model = "mistralai/Mixtral-8x7B-Instruct-v0.1"
base_url = "https://api.together.xyz/v1"
name = "Mixtral 8x7B"
env_key = "TOGETHER_API_KEY"
```

### Servidor local compatible con OpenAI

Cualquier servidor que implemente la API Chat Completions o Responses de OpenAI:

```toml
[model.local-llama]
model = "llama-3.1-70b"
base_url = "http://localhost:8080/v1"
name = "Local Llama"
temperature = 0.8
```

---

## Endpoint de modelos personalizado

Apunta Crok a un endpoint `/v1/models` personalizado compatible con OpenAI en lugar del predeterminado. Úsalo cuando tus modelos estén detrás de un gateway corporativo o de un servicio de inferencia autoalojado.

### Variables de entorno

| Variable | Obligatoria | Descripción |
|----------|-------------|-------------|
| `CROK_MODELS_BASE_URL` | Sí | URL base para la inferencia. Crok descarga la lista de modelos de `{base_url}/models`. |
| `XAI_API_KEY` | Sí | Clave de API enviada como `Authorization: Bearer`. Crok también acepta `CROK_CODE_XAI_API_KEY`. |
| `CROK_MODELS_LIST_URL` | No | Sobrescribe la URL de la lista de modelos cuando difiere de `{base_url}/models`. |

### Configuración

```bash
export CROK_MODELS_BASE_URL="https://api.acme.com/v1"
export XAI_API_KEY="xai-..."
crok
```

### Alternativa con archivo de configuración

```toml
[endpoints]
models_base_url = "https://api.acme.com/v1"

# Override only the API key for a specific model
[model.grok-4.6]
api_key = "my-api-key"
```

Cuando usas `[endpoints]` con sobrescrituras parciales de modelos, Crok hereda el `base_url` de la configuración de endpoints. No necesitas especificarlo en cada sección `[model.*]`. `XAI_API_KEY` sigue siendo obligatoria. Un `api_key` o `env_key` por modelo autentica las solicitudes de inferencia de ese modelo. La descarga de la lista de modelos al arrancar siempre usa `XAI_API_KEY`.

### Comportamiento de la autenticación

Cuando defines `models_base_url`, Crok autentica la solicitud de la lista de modelos solo con `XAI_API_KEY` (`Authorization: Bearer`). Esa solicitud nunca usa una sesión de `crok login`. Con un proveedor de autenticación externo (`auth_provider_command`) y sin `XAI_API_KEY`, envía en su lugar el token del proveedor. En caso contrario, si `XAI_API_KEY` no está definida, la descarga falla con un error que te pide definirla. Las solicitudes de inferencia al host personalizado se autentican por separado. Un `api_key` o `env_key` en cada modelo hace que esas solicitudes también usen una clave de API.

---

## Modelo de búsqueda web

La herramienta `web_search` usa un modelo aparte. Configúralo con:

```toml
[models]
web_search = "grok-4.5"
```

O mediante una variable de entorno:

```bash
export CROK_WEB_SEARCH_MODEL="grok-4.5"
```

Si diriges la búsqueda web a un modelo personalizado, también necesitas una entrada `[model.*]` para que Crok pueda alcanzarlo. La búsqueda web del lado del servidor («backend») se ejecuta solo cuando el modelo define `supports_backend_search = true` (y la compilación activa la búsqueda backend); no depende de `api_backend`:

```toml
[models]
web_search = "my-custom-model"

[model.my-custom-model]
model = "my-custom-model"
supports_backend_search = true
```

---

## Usar modelos personalizados

```bash
# List available models (including custom)
crok models

# Use in the TUI via slash command
/model my-model

# Use in headless mode
crok -p "Hello" -m my-model

# Set as default in config.toml:
[models]
default = "my-model"
```

---

## Despliegue empresarial

Una configuración completa para un despliegue empresarial con modelos personalizados:

```toml
[cli]
auto_update = false

[auth]
auth_provider_command = "/usr/local/bin/my-company-auth-provider"
auth_provider_label = "Acme Corp"
auth_token_ttl = 3600

[models]
default = "company-grok"

[model.company-grok]
model = "grok-4.6"
base_url = "https://grok-proxy.acme.com/"
name = "Grok 4.6 (Proxy)"
context_window = 128000

[features]
telemetry = false
```

---

## Solución de problemas

### Modelo no encontrado

```bash
# List available models
crok models

# Check config.toml for typos in [model.*] sections
```

### Errores de conexión

Comprueba que el endpoint sea alcanzable:

```bash
curl -s https://api.example.com/v1/models \
  -H "Authorization: Bearer $XAI_API_KEY"
```

### Registro de depuración

```bash
RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok
tail -f /tmp/crok.log
```

Busca entradas del log que contengan `model` o `sampling` para rastrear la selección de modelos y las llamadas a la API.
