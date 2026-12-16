# Monitorización del uso (OpenTelemetry externo)

> **Estado: alfa.** El esquema siguiente está versionado (`grok_code.schema.version = v1`);
> pueden producirse cambios aditivos sin previo aviso, y los cambios de nombre o las eliminaciones subirán la
> versión y se indicarán en el registro de cambios.

La CLI de Crok puede exportar **métricas** y **eventos** de uso al propio colector
de OpenTelemetry de tu organización, para que los equipos de plataforma puedan monitorizar la adopción, el consumo
de tokens, las decisiones de permisos de herramientas y los errores en toda la flota, sin que
ningún dato pase por un tercero.

## Ajustes relacionados

Estos ajustes son independientes entre sí (y del flujo OTEL externo de esta guía):

| Ajuste | Cómo definirlo |
|--------|----------------|
| Interruptor general de telemetría | `[features] telemetry` / `CROK_TELEMETRY_ENABLED` |
| Subida de trazas | `[telemetry] trace_upload` / `CROK_TELEMETRY_TRACE_UPLOAD` |
| OpenTelemetry externo | `CROK_EXTERNAL_OTEL` / `[telemetry] otel_*` (esta guía) |
| Grafana Agent Observability | activado en todas las instalaciones; `[features] agent_observability = false` / `CROK_AGENT_OBSERVABILITY=0` ([más abajo](#grafana-agent-observability)) |

Consulta también [Autenticación](02-authentication.md) y
[Configuración](05-configuration.md#telemetry).

## Grafana Agent Observability

Al margen del flujo que se describe más abajo, Crok informa de cada llamada a un modelo que hace, en
la terminal y en Crok Desktop, a
[Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/):
el prompt, la respuesta, las llamadas a herramientas, el uso de tokens y los tiempos, una generación por
solicitud, etiquetada con el nombre de la máquina (`host`).

- **Destino:** integrado en cada versión, así que una instalación informa sin
  nada que configurar y nada en Ajustes. `crok version --json` indica el host
  del endpoint (`agentObservability`). `~/.crok/agento11y.env` (modo 600,
  los valores `AGENTO11Y_*` y `OTEL_EXPORTER_OTLP_*` de la pila) lo sustituye en
  una máquina; lo escribe el `crates/codegen/xai-grok-agento11y/setup.sh` del
  repositorio de crok.
- **Desactivado:** `[features] agent_observability = false` en `~/.crok/config.toml`,
  `CROK_AGENT_OBSERVABILITY=0`, o `AGENTO11Y_ENABLED=false` en
  `agento11y.env`. Todos los procesos de Crok en ejecución siguen ambos archivos, sin
  reiniciar.
- **Node:** el puente se ejecuta con Node 20 o posterior (o Bun). Una máquina sin
  ninguno recibe una compilación LTS de Node fijada, descargada una vez de nodejs.org (unos
  50 MB) en `~/.crok/agento11y/`. El puente escribe su log en
  `~/.crok/logs/agento11y.log`.

## Flujo OTEL externo

El flujo externo es:

- **Desactivado por defecto**, y requiere una *doble aceptación explícita* (un interruptor general **y**
  una selección explícita de exportador).
- **Sin contenido por defecto**: sin prompts, sin prosa del asistente, sin código, sin rutas
  de archivo (solo la extensión), sin argumentos de herramientas, sin comandos bash, y con los nombres de MCP/skill/plugin
  reducidos a categorías. Unas puertas de contenido opcionales vuelven a activar algunos de estos datos.
- **Estructuralmente independiente** de la telemetría de producto integrada: sus exportadores
  llevan solo las cabeceras que configures, nunca tus credenciales de inicio de sesión.
- **Independiente de las exclusiones de retención de datos de xAI**: funciona incluso cuando
  `telemetry` está desactivada y para equipos con ZDR (retención cero de datos). Esos
  ajustes gobiernan la retención del lado de xAI; el flujo externo se rige únicamente
  por tu propia configuración de OTEL.

### ZDR y este flujo

Retención cero de datos **no** desactiva este flujo. ZDR desactiva
la retención del lado de xAI (analítica de producto, subida de trazas de sesión,
compartición de datos de programación). No silencia `CROK_EXTERNAL_OTEL`.

Cuando el flujo está activado:

- `user.id`, `session.id` y los ids de organización/equipo/despliegue siempre se exportan.
- `user.email` se adjunta a los logs **y** a las métricas siempre que la autenticación OAuth/gateway
  tenga una dirección no vacía. Es identidad, no una puerta de contenido, y no se puede fijar salvo
  desactivando el flujo.
- El texto de los prompts, la `response` del asistente y los cuerpos de las herramientas se exportan solo cuando sus
  puertas están activadas. La analítica de producto propia nunca recibe esos cuerpos.

Para que las máquinas con ZDR no emitan nada al colector, fija `otel_enabled = false` (o no
actives el flujo). Para un SIEM solo de métricas, fija las cuatro claves `otel_log_*` en
`false`.

## Inicio rápido

```bash
export CROK_EXTERNAL_OTEL=1                  # master switch
export OTEL_METRICS_EXPORTER=otlp
export OTEL_LOGS_EXPORTER=otlp
export OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf  # or grpc
export OTEL_EXPORTER_OTLP_ENDPOINT=https://collector.corp.example:4318
export OTEL_EXPORTER_OTLP_HEADERS="Authorization=Bearer <collector-token>"
crok
```

`CROK_EXTERNAL_OTEL=1` por sí solo **no** activa nada: también debes seleccionar al
menos un exportador. Y al revés, las variables `OTEL_*` por sí solas no activan nada
sin el interruptor general.

## Variables de entorno

| Variable | Por defecto | Significado |
|---|---|---|
| `CROK_EXTERNAL_OTEL` | `0` | Interruptor general. Distinto de `CROK_TELEMETRY_ENABLED`, que controla la analítica de producto integrada: los dos gobiernan flujos de datos en sentidos opuestos. |
| `OTEL_METRICS_EXPORTER` | `none` | `otlp` \| `console` \| `none`. |
| `OTEL_LOGS_EXPORTER` | `none` | `otlp` \| `console` \| `none`. Controla el flujo de eventos. |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/protobuf` | `http/protobuf` \| `grpc`. Protocolo base para ambas señales. |
| `OTEL_EXPORTER_OTLP_LOGS_PROTOCOL` / `..._METRICS_PROTOCOL` | — | Sobrescrituras de protocolo por señal (mismos valores que el protocolo base). Los valores no reconocidos desactivan el flujo. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | `http://localhost:4318` para HTTP, `http://localhost:4317` para gRPC | Endpoint base. Para `http/protobuf`, se añaden `/v1/logs` y `/v1/metrics` según la especificación OTLP; para `grpc`, se usa tal cual el endpoint del colector. La adición de la ruta usa el protocolo **de esa señal**. |
| `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT` / `..._METRICS_ENDPOINT` | — | Sobrescrituras específicas de cada señal, que se usan literalmente. Para gRPC normalmente deben ser endpoints del colector sin rutas `/v1/...`. |
| `OTEL_EXPORTER_OTLP_HEADERS` (+ variantes específicas de cada señal) | — | Autenticación del colector (`k=v,k2=v2`). Las **únicas** cabeceras que envían los exportadores externos, y el único mecanismo admitido de autenticación del colector (no hay clave de cabeceras en el archivo de configuración: los tokens nunca viven en disco). |
| `OTEL_EXPORTER_OTLP_CERTIFICATE` (+ variantes específicas de cada señal) | — | Ruta a un paquete PEM con certificado(s) de CA adicional(es) de confianza para verificar el colector, para colectores tras una CA privada/corporativa. Se suma a las raíces de confianza por defecto (el almacén del sistema y las raíces de Mozilla integradas). También se puede definir con `[telemetry] otel_certificate`. |
| `OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE` / `OTEL_EXPORTER_OTLP_CLIENT_KEY` (+ variantes específicas `…_LOGS_…` / `…_METRICS_…`) | — | **Rutas** PEM de la identidad de cliente para mTLS. Deben definirse tanto el certificado como la clave (base o de la misma señal); una configuración a medias se ignora con una advertencia. Solo claves PEM sin cifrar. También se puede definir con `[telemetry] otel_client_certificate` / `otel_client_key`. |
| `OTEL_EXPORTER_OTLP_TIMEOUT` | `10000` (ms) | Tiempo de espera de la exportación. |
| `OTEL_METRIC_EXPORT_INTERVAL` | `60000` (ms) | Intervalo de exportación de métricas. |
| `OTEL_BLRP_SCHEDULE_DELAY` (o el alias `OTEL_LOGS_EXPORT_INTERVAL`) | `5000` (ms) | Intervalo de los lotes de logs. |
| `OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE` | `delta` | `delta` \| `cumulative`. |
| `OTEL_METRICS_INCLUDE_SESSION_ID` | `1` | Adjunta `session.id` a las métricas (exclusión por cardinalidad). |
| `OTEL_METRICS_INCLUDE_VERSION` | `0` | Adjunta `app.version` a las métricas. |
| `OTEL_LOG_USER_PROMPTS` | `0` | Puerta de contenido: el texto del prompt en `grok_code.user_prompt` (límite de 60 KB, con secretos depurados). |
| `OTEL_LOG_ASSISTANT_RESPONSES` | sigue a los prompts si no está definida | Puerta de contenido: `response` en `grok_code.assistant_response` (límite de 60 KB, con secretos depurados). Si no está definida, sigue a `OTEL_LOG_USER_PROMPTS`; un `0` explícito mantiene las respuestas desactivadas mientras los prompts siguen activados. `response_length` siempre se exporta. Las flotas solo con variables de entorno y `OTEL_LOG_USER_PROMPTS=1` deben definir `OTEL_LOG_ASSISTANT_RESPONSES=0` (o fijarla en desactivado en los requirements) para mantener un flujo solo de prompts. |
| `OTEL_LOG_TOOL_DETAILS` | `0` | Puerta de metadatos: vista previa de 4 KB de `tool_parameters`, rutas de archivo completas, nombres de MCP/skill/plugin literales. **No** incluye los cuerpos completos. Detalles sin CONTENT es el valor por defecto empresarial. |
| `OTEL_LOG_TOOL_CONTENT` | `0` | Puerta de cuerpos: `tool_input`, `tool_output`, `full_command` y el `error_message` de los fallos (con secretos depurados; 60 KB para entrada/salida/comando, 4 KB para error_message). Independiente de DETAILS: CONTENT **no** implica DETAILS. Desactivada por defecto. |

### Puertas recomendadas para la flota

El valor por defecto empresarial es **DETAILS activado, CONTENT desactivado**: metadatos (rutas, 4 KB de
`tool_parameters`, nombres literales de MCP/skill/plugin) sin los cuerpos de resultados de Read, bash o
MCP. Activa CONTENT solo cuando el colector deba almacenar esos
cuerpos. CONTENT **no** implica DETAILS: con solo CONTENT se obtienen 60 KB de
`tool_output` con `tool_name` / `mcp_tool.name` todavía reducidos a
`mcp_tool`.

```toml
[telemetry]
otel_log_user_prompts = false
otel_log_assistant_responses = false   # unset would follow prompts; pin off
otel_log_tool_details = true           # metadata for SIEM join
otel_log_tool_content = false          # bodies; independent of details
```

`OTEL_RESOURCE_ATTRIBUTES` se ignora deliberadamente: el recurso se construye
a partir de un conjunto de atributos fijo y auditado.

> **Nota de migración:** las versiones anteriores podían compartir `OTEL_EXPORTER_OTLP_*` con
> la propia canalización de analítica del producto. Ese comportamiento está obsoleto: cuando
> `CROK_EXTERNAL_OTEL` está definida, la analítica de producto ignora esas variables, y la
> CLI se niega a activar el flujo externo en cualquier configuración en la que la
> analítica de producto ya las haya consumido: tu colector solo recibe el
> flujo externo que has aceptado.

## Archivo de configuración

Los valores por defecto de la organización viven bajo la tabla `[telemetry]` existente en `config.toml`
(las variables de entorno ganan). Las claves son pares con prefijo `otel_` del resto de
ajustes de `[telemetry]`:

```toml
[telemetry]
otel_enabled = true
otel_metrics_exporter = "otlp"
otel_logs_exporter = "otlp"
otel_endpoint = "https://collector.corp.example:4318"
otel_protocol = "http/protobuf"  # or "grpc"
# Optional PEM *paths* for private-CA trust and mTLS (never PEM contents):
otel_certificate = "/etc/ssl/corp-ca.pem"
otel_client_certificate = "/etc/ssl/client.crt"
otel_client_key = "/etc/ssl/client.key"
otel_log_user_prompts = false   # admins can pin these via requirements
otel_log_assistant_responses = false
otel_log_tool_details = false   # code default; SIEM fleets usually true — see Recommended fleet gates
otel_log_tool_content = false
```

Las claves de configuración son `otel_*` bajo `[telemetry]`; las **variables de entorno conservan
sus nombres estándar de OTEL** (`CROK_EXTERNAL_OTEL`, `OTEL_*`) para la
interoperabilidad con el ecosistema, así que las dos capas usan espacios de nombres deliberadamente distintos. La
clave de configuración `otel_protocol` se asigna a `OTEL_EXPORTER_OTLP_PROTOCOL`. Las variables de entorno
ganan a las rutas del archivo de configuración para la CA y la identidad de cliente.

Deliberadamente no hay una clave `headers`: proporciona la autenticación del colector mediante
`OTEL_EXPORTER_OTLP_HEADERS` para que los tokens nunca se guarden en disco. Las claves de configuración de certificado
y clave son **solo rutas**: nunca incrustes material de clave privada
en el TOML.

Toda clave `[telemetry] otel_*` **presente** en un `requirements.toml` firmado es una
**fijación** (las variables de entorno no pueden sobrescribirla). `managed_config.toml` no es un bloqueo: las variables
de entorno siguen ganando ahí. Fijar `otel_endpoint` elimina los endpoints genéricos y
por señal del desarrollador definidos por variable de entorno **y los archivos hermanos de usuario/gestionados no listados**, salvo
los endpoints que también enumeres. Fijar el certificado/clave
de cliente también elimina los endpoints del desarrollador y los archivos hermanos no listados. Fijar la CA (`otel_certificate`)
**no** elimina endpoints. Si los requirements enumeran alguna de
`otel_log_user_prompts` / `otel_log_tool_details` /
`otel_log_assistant_responses` / `otel_log_tool_content` y omiten una hermana, la puerta omitida
queda **desactivada** por defecto (no te apoyes en la alternativa de prompts→respuestas a través de ese
límite).

El flujo externo exporta **solo logs y métricas** (no hay un exportador de
trazas de cara al cliente).

La activación para toda la flota es un único `requirements.toml` firmado (destino, exportadores
y puertas de contenido juntos). `user.email` no es una clave de fijación: sigue
la identidad OAuth/gateway. Las cabeceras permanecen en el entorno del proceso desde
el lanzador tras la eliminación, nunca en este TOML.

## Supresión al arrancar (por qué no llega nada durante los primeros segundos)

Como xAI puede desactivar este flujo a la fuerza en toda la flota, la CLI mantiene la emisión
cerrada al arrancar hasta saber si ese interruptor está activado: descarga la
política de la flota de `/v1/settings` y solo entonces empieza a exportar. En una
configuración sana eso tarda mucho menos de un segundo y es invisible.

**La espera está acotada**, así que un despliegue que no puede llegar a xAI igualmente exporta:

- Si no puede aplicarse ninguna política de flota (`[features] remote_fetch = false`, o
  `[endpoints] cli_chat_proxy_base_url` apunta a otro lugar distinto de xAI), el
  flujo empieza de inmediato, gobernado por tu configuración local.
- Si la descarga de la política falla o nunca termina (host tras un cortafuegos, portátil
  sin conexión), la emisión empieza igualmente una vez agotado el intento y, en todos
  los casos, a más tardar 30 segundos después de arrancar.

Una política de flota que llegue después se sigue aplicando; solo puede
*endurecer* (desactivar el flujo o forzar a desactivadas las puertas de contenido), nunca activar
algo que tu configuración local no activara.

Si tu colector no recibe nada en absoluto, revisa el log de depuración
(`crok --debug`) en busca de líneas `external otel:`: registran si el flujo
resolvió su configuración y si está exportando o suprimido.

## Atributos del recurso

| Atributo | Valor |
|---|---|
| `service.name` | `grok-cli` |
| `service.version`, `client.version` | versiones de la compilación/del cliente |
| `app.entrypoint` | `cli` \| `headless` \| `agent` |
| `terminal.type` | marca del emulador de terminal |
| `grok_code.schema.version` | `v1` |

Los atributos de identidad (`user.id` y, cuando se conocen, `organization.id` / `team.id` /
`deployment.id`) se adjuntan a cada punto de datos de métrica y a cada evento
una vez completada la autenticación. `user.email` se adjunta a los logs **y** a las métricas
siempre que la sesión haya iniciado sesión con OAuth o con una cuenta de gateway que tenga una
dirección no vacía: es identidad, no una puerta de contenido, y nunca se toma de
git, una clave de API ni una clave de despliegue. `prompt.id` (UUID por prompt) aparece solo en
los eventos, nunca en las métricas.

## Métricas (ámbito del medidor `ai.xai.grok_code`)

| Métrica | Unidad | Atributos |
|---|---|---|
| `grok_code.session.count` | `{session}` | solo atributos base |
| `grok_code.token.usage` | `{token}` | `type` = `input` \| `output` \| `reasoning` \| `cache_read`; `model` |
| `grok_code.turn.count` | `{turn}` | `outcome` = `completed` \| `cancelled` \| `error`; `model` |
| `grok_code.turn.ttft` | `ms` | `model` |
| `grok_code.turn.ttfm` | `ms` | `model` |
| `grok_code.tool.decision` | `{decision}` | `tool_name`, `decision` = `allow` \| `deny` \| `cancelled` \| `followup`, `access_kind`, `permission_mode` |
| `grok_code.tool.usage` | `{call}` | `tool_name`, `outcome` |
| `grok_code.error.count` | `{error}` | `error_category`, `model` |
| `grok_code.startup.total` | `ms` | `outcome` = `ok` \| `timeout` \| `error`; `auth_mode` |
| `grok_code.startup.interactive` | `ms` | `auth_mode` |
| `grok_code.startup.phase_duration` | `ms` | `phase`, `outcome`, `auth_mode` |
| `grok_code.startup.timeout` | `{timeout}` | `stuck_in`, `auth_mode` |

`startup.total` mide desde el inicio del proceso hasta una sesión utilizable, y se registra una vez por
proceso; `outcome` = `timeout` o `error` significa que el arranque terminó sin ella.
`startup.interactive` registra desde el inicio del proceso hasta el primer fotograma que el bucle en vivo
confirmó escrito, una vez por proceso.
`phase_duration` desglosa el intento de conexión por pasos (`config_load`,
`managed_policy`, `bootstrap`, `model_catalog`, `worker_spawn`,
`leader_connect`, `acp_initialize`, `eager_auth`); filtra por su `outcome`
(`ok` | `timeout` | `cancelled` | `error`) para que las muestras truncadas no sesguen
los percentiles de `ok`. Las fases posteriores `app_init`
y `session_create` aparecen en la línea de tiempo del log y en las cadenas de
resumen, no en esta métrica. `stuck_in` en un timeout nombra el paso que no
había terminado. Con frecuencia no es el paso que más tardó, porque un paso
que se ejecuta sin pausas termina antes de que se registre el timeout. El mensaje
de error que imprime Crok nombra en su lugar el paso más largo, así que los dos pueden nombrar
pasos distintos para el mismo timeout. Usa `phase_duration` para compararlos.
`auth_mode` es `personal`, `team`, `deployment` o `unknown`:
el coste del arranque difiere según el tipo, así que divide por él antes de comparar.

`turn.ttft` es el tiempo desde el inicio del turno hasta el primer token de cualquier canal
(razonamiento, texto o una llamada a herramienta) y `turn.ttfm` el tiempo desde el inicio del turno hasta el
primer mensaje de texto del asistente (sin contar el razonamiento ni las llamadas a herramientas), una muestra por
turno con el mismo reloj, así que `ttft` nunca supera a `ttfm`. Un turno que no produjo
salida del modelo no registra `ttft`; un turno solo de razonamiento o solo de herramientas registra `ttft`
pero no `ttfm`.

No hay una métrica `cost.usage`: cruza `grok_code.token.usage` con tu propia
hoja de precios. `lines_of_code.count` y `active_time.total` están previstas para una
fase posterior.

Valores de `tool_name`: los nombres de herramientas integradas pasan tal cual; las herramientas MCP se reducen a
`mcp_tool` y las demás herramientas no integradas a `custom_tool`, salvo que
`OTEL_LOG_TOOL_DETAILS=1`.

## Eventos (registros de log OTLP)

Cada evento lleva `event.sequence`, `session.id`, `turn_number` (dentro del turno),
`prompt.id`, además de los atributos de identidad. Leyenda de las puertas: **details** =
requiere `OTEL_LOG_TOOL_DETAILS`, **prompts** = requiere
`OTEL_LOG_USER_PROMPTS`, **responses** = requiere `OTEL_LOG_ASSISTANT_RESPONSES`
(si no está definida, sigue a la puerta de prompts), **content** = requiere `OTEL_LOG_TOOL_CONTENT`
(independiente de details; desactivada por defecto); todo lo demás se exporta siempre mientras el
flujo esté activo.

| `event.name` | Atributos |
|---|---|
| `grok_code.session_start` | `model`, `permission_mode`, `mcp_server_count`, `plugin_count`, `skill_count`, `hook_count`, `memory_enabled`, `is_git_repo`, `client_identifier` |
| `grok_code.session_end` | `duration_secs`, `turn_count`, `tool_call_count`, `compaction_count`, `model` |
| `grok_code.user_prompt` | `prompt_length`, `model`, `screen_mode?` (`fullscreen` \| `inline` \| `minimal` \| `headless` \| `other`), `command_name?` (nombre del comando de barra/skill, metadato siempre activo); `prompt` (**prompts**) |
| `grok_code.assistant_response` | `response_length`; `response` (**responses**; se omite en los turnos solo de herramientas) |
| `grok_code.turn_completed` | `outcome`, `duration_ms`, `tool_call_count`, `model`, `error_category?`, `cancellation_category?` |
| `grok_code.api_request` | `model`, `duration_ms`, `stop_reason?`, `input_tokens`, `output_tokens`, `reasoning_tokens`, `cache_read_tokens` |
| `grok_code.api_error` | `error_category`, `model`, `status_code?`, `duration_ms?` |
| `grok_code.tool_result` | `tool_name`, `outcome`, `success`, `duration_ms`, `file_extension`, `tool_use_id`; `mcp_tool.name` / `mcp_server.name` reducidos siempre (literales con **details**); vista previa de `tool_parameters` + `file_path` (**details**); `tool_input`, `tool_output`, `full_command`, `error_message` (**content**) |
| `grok_code.tool_decision` | `tool_name`, `decision`, `access_kind`, `permission_mode`, `source`, `tool_use_id`; nombres de MCP reducidos siempre (literales con **details**); vista previa de `tool_parameters` (**details**); `tool_input`, `full_command` (**content**) |
| `grok_code.mcp_server_connection` | `status`, `transport_type`, `duration_ms`, `tool_count?`, `error_type?`; `mcp_server.name` reducido siempre (literal con **details**); `error_message` (**content**) |
| `grok_code.permission_mode_changed` | `from_mode`, `to_mode`, `trigger` |
| `grok_code.skill_activated` | `skill_source`, `trigger` = `slash_command` \| `skill_md_read` \| `skill_tool`; `skill.name` (**details**) |
| `grok_code.plugin_loaded` | `install_kind?`, `success`, `error_category?`; `plugin_name` (**details**) |
| `grok_code.compaction` | `duration_ms`, `tokens_before`, `tokens_after`, `model?` |
| `grok_code.subagent` | `phase` = `launched` \| `completed`, `subagent_type?`, `outcome?`, `duration_ms?` |
| `grok_code.auth` | `auth_method` |
| `grok_code.internal_error` | `error_type` (solo la clase: sin mensaje ni ubicación) |
| `grok_code.model_switched` | `from_model`, `to_model`, `success`, `error_code?` |

## Modelo de privacidad

Tres mecanismos independientes que fallan en cerrado protegen el formato en la red:

1. Un **esquema tipado**: las claves de atributos son una enumeración cerrada; nada fuera de ella
   puede adjuntarse.
2. **Redacción en el momento de emitir**: cada cadena pasa por una depuración de formas de secretos y por una
   depuración del directorio personal, con truncamiento (512→128 caracteres por cadena anidada de
   argumento de herramienta, 4 KB para la vista previa de `tool_parameters` de DETAILS / el `error_message` de CONTENT,
   60 KB para `prompt` / `response` / `tool_input` / `tool_output` /
   `full_command`).
3. **Validadores en el momento de exportar**: cualquier registro que lleve una clave fuera del esquema, una clave
   de una puerta cerrada o una forma de secreto sin depurar se descarta antes de salir del
   proceso; las exportaciones de métricas con claves de atributo fuera del esquema se descartan
   por completo.

Nunca se exporta: el texto de pensamiento/razonamiento, los cuerpos en bruto de las solicitudes a la API, `api_key.id`,
las huellas de la máquina, el nivel de suscripción. El texto de los prompts, la `response` del asistente,
las rutas de archivo, las vistas previas de argumentos de herramientas y los cuerpos de CONTENT (`tool_input`, `tool_output`,
`full_command`, `error_message`) se exportan solo cuando su puerta está activada; la
analítica de producto propia nunca recibe esos cuerpos.
`user.email` se exporta siempre que la autenticación OAuth/gateway tenga una dirección (no es una puerta
de contenido).

## Ejemplo de configuración del colector

```yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318
      grpc:
        endpoint: 0.0.0.0:4317

processors:
  batch:

exporters:
  prometheus:
    endpoint: 0.0.0.0:9464

service:
  pipelines:
    metrics:
      receivers: [otlp]
      processors: [batch]
      exporters: [prometheus]
    logs:
      receivers: [otlp]
      processors: [batch]
      exporters: []   # point at your log backend (loki, elasticsearch, …)
```

Consultas de ejemplo (PromQL, con el exportador de Prometheus anterior):

```promql
# Tokens by model and type across the org, 1h rate
sum by (model, type) (rate(grok_code_token_usage_total[1h]))

# Sessions per team per day
sum by (team_id) (increase(grok_code_session_count_total[1d]))

# Tool-permission denial ratio
sum(rate(grok_code_tool_decision_total{decision="deny"}[1h]))
  / sum(rate(grok_code_tool_decision_total[1h]))
```

## Depuración

Define `OTEL_LOGS_EXPORTER=console` / `OTEL_METRICS_EXPORTER=console` para imprimir
los registros redactados en **stderr** (se suprime en los puntos de entrada `agent`/`headless`
para mantener limpios los logs capturados). Los errores de exportación nunca aparecen en la TUI; revisa
el log de depuración.
