# Referencia de configuración

Este archivo se distribuye con la CLI y se extrae a `~/.crok/docs/user-guide/26-config-reference.md` al iniciar. Es la lista completa de campos de `config.toml`, `managed_config.toml` y `requirements.toml`. Para una guía conceptual, consulta [05-configuration.md](05-configuration.md).

## Cómo configurar

Tres archivos configuran Crok Build, y los escriben personas distintas.

| Archivo | Quién lo escribe | Dónde vive | Úsalo para |
| --- | --- | --- | --- |
| `config.toml` | El desarrollador | `~/.crok/config.toml`, y `.grok/config.toml` en un proyecto | Definir valores personales por defecto. Cualquier cosa aquí puede cambiarla la persona que usa la máquina. |
| `managed_config.toml` | Tú, mediante la consola o una herramienta de despliegue | `/etc/grok/managed_config.toml`, o `$CROK_HOME/managed_config.toml` | Distribuir un punto de partida a una flota. El archivo propio de un desarrollador lo anula. |
| `requirements.toml` | Tú, con firma | `/etc/grok/requirements.toml`, la gestión de dispositivos de macOS, o `$CROK_HOME/requirements.toml` | Definir valores que un desarrollador no puede cambiar. Las claves marcadas `pin` más abajo se mantienen frente a cualquier otro archivo, el entorno y la línea de comandos. |

Elige `managed_config.toml` para los valores por defecto que quieres que la gente pueda ajustar, y `requirements.toml` para los que no.

Crok Build también lee estas capas; las filas posteriores ganan, salvo donde un pin de requirements o la columna Gestionado indique otra cosa.

1. Valores por defecto compilados.
2. `/etc/grok/managed_config.toml`, luego `$CROK_HOME/managed_config.toml` (valores por defecto de la flota; sincronizados desde la consola).
3. `$CROK_HOME/config.toml` (tus ajustes; `/settings` escribe aquí). El `$CROK_HOME` por defecto es `~/.crok`.
4. `.grok/config.toml` del proyecto: solo `[mcp_servers]`, `[plugins]`, `[permission]` y `[mcp] max_output_bytes`.
5. `CROK_CONFIG` (JSON en línea) o `CROK_CONFIG_PATH` (archivo JSON o TOML). Solo claves de la lista permitida.
6. `$CROK_HOME/requirements.toml`, luego `/etc/grok/requirements.toml`, luego el MDM de macOS `ai.x.grok`. Capa de administración. Las claves marcadas `pin` en la tabla no se pueden anular; las claves marcadas `yes` también son válidas en este archivo.
7. Variables de entorno `CROK_*` (también se lee `GROK_*`; `CROK_*` gana).
8. Opciones de la CLI como `--model`, `--sandbox`, `--yolo`.

Ejecuta `crok inspect` o `crok inspect --json` para ver qué archivos y valores ganaron.

## config.toml

La configuración a nivel de usuario vive en `$CROK_HOME/config.toml` (por defecto `~/.crok/config.toml`; en Windows `%USERPROFILE%\.grok\config.toml`). Las anulaciones con ámbito de proyecto viven en `.grok/config.toml` y solo aportan `[mcp_servers]`, `[plugins]`, `[permission]` y `[mcp] max_output_bytes`.

**Requisitos** indica si la misma clave se puede definir en `requirements.toml`: `pin` no se puede anular (incluidos el entorno y la CLI donde el resolvedor respeta el pin); `yes` se acepta en ese archivo; `—` no se lee de `requirements.toml`. **Gestionado** indica si prevalece un valor de `managed_config.toml` de la flota (`fleet`) o gana el archivo del usuario (`user`).

### `agent`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `agent.definition` | `string (path)` | `yes` | `user` | Ruta a un archivo markdown de definición de agente con frontmatter YAML. |
| `agent.name` | `string` | `yes` | `user` | Nombre de una definición de agente integrada o descubierta. También CROK_AGENT y `--agent-profile`. |
| `agent.system_prompt_label` | `string` | `yes` | `user` | Identidad global del prompt del sistema; la anulación por modelo gana. |

### `announcements`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `announcements` | `array of tables` | `—` | `user` | Cargas de anuncios remotos consumidas al cargar. No es una tabla escrita por el usuario. |

### `auth`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `auth` | `table` | `yes` | `user` | Alias de `[grok_com_config]`; cada clave `grok_com_config.*` también funciona como `auth.*`. |
| `auth.auth_provider_command` | `string` | `yes` | `user` | Binario de autenticación externo; su stdout es el token. Con `endpoints.models_base_url` o `models_list_url` definidos, la lista de ese endpoint decide qué modelos se ofrecen. También CROK_AUTH_PROVIDER_COMMAND; también válido como `grok_com_config.auth_provider_command`. |
| `auth.auth_provider_label` | `string` | `yes` | `user` | Etiqueta del botón de inicio de sesión de un proveedor de autenticación externo. También CROK_AUTH_PROVIDER_LABEL; también válido como `grok_com_config.auth_provider_label`. |
| `auth.auth_token_ttl` | `number` | `yes` | `user` | TTL del token en segundos para los proveedores que devuelven un token simple. También CROK_AUTH_TOKEN_TTL; también válido como `grok_com_config.auth_token_ttl`. |
| `auth.disable_api_key_auth` | `boolean` | `pin` | `user` | Rechaza la autenticación con clave de API para que solo pueda iniciar sesión el IdP del despliegue. También CROK_DISABLE_API_KEY_AUTH; también válido como `grok_com_config.disable_api_key_auth`. |
| `auth.force_login_team_uuid` | `string / string[]` | `pin` | `user` | Exige iniciar sesión en este UUID de equipo, o en cualquiera de un array; un array vacío falla de forma cerrada. También CROK_FORCE_LOGIN_TEAM_ID; también válido como `grok_com_config.force_login_team_uuid`. |
| `auth.grok_ws_origin` | `string` | `yes` | `user` | Origen del websocket de grok.com. También CROK_WS_ORIGIN; también válido como `grok_com_config.grok_ws_origin`. |
| `auth.grok_ws_url` | `string` | `yes` | `user` | URL del websocket del relay. También CROK_WS_URL; también válido como `grok_com_config.grok_ws_url`. |
| `auth.oauth2` | `table` | `yes` | `user` | Proveedor OAuth2 usado cuando el OIDC empresarial no está definido; también válido como `grok_com_config.oauth2`. |
| `auth.oauth2.client_id` | `string` | `yes` | `user` | ID de cliente OAuth2. También CROK_OAUTH2_CLIENT_ID; también válido como `grok_com_config.oauth2.client_id`. |
| `auth.oauth2.issuer` | `string` | `yes` | `user` | URL del emisor OAuth2. También CROK_OAUTH2_ISSUER; también válido como `grok_com_config.oauth2.issuer`. |
| `auth.oauth2.principal_id` | `string` | `yes` | `user` | ID de principal obligatorio cuando `principal_type` está definido. También CROK_OAUTH2_PRINCIPAL_ID; también válido como `grok_com_config.oauth2.principal_id`. |
| `auth.oauth2.principal_type` | `string` | `yes` | `user` | Tipo de principal del token, como Team. También CROK_OAUTH2_PRINCIPAL_TYPE; también válido como `grok_com_config.oauth2.principal_type`. |
| `auth.oauth2.referrer` | `string` | `yes` | `user` | Referrer para la atribución de uso de OAuth. También CROK_OAUTH2_REFERRER; también válido como `grok_com_config.oauth2.referrer`. |
| `auth.oauth2.scopes` | `string[]` | `yes` | `user` | Scopes de OAuth2. También CROK_OAUTH2_SCOPES; también válido como `grok_com_config.oauth2.scopes`. |
| `auth.oidc` | `table` | `yes` | `user` | Ajustes del proveedor de identidad OIDC del cliente; también válido como `grok_com_config.oidc`. |
| `auth.oidc.audience` | `string` | `yes` | `user` | Audiencia OIDC opcional. También CROK_OIDC_AUDIENCE; también válido como `grok_com_config.oidc.audience`. |
| `auth.oidc.client_id` | `string` | `yes` | `user` | ID de cliente OIDC. También CROK_OIDC_CLIENT_ID; también válido como `grok_com_config.oidc.client_id`. |
| `auth.oidc.issuer` | `string` | `yes` | `user` | URL del emisor OIDC. También CROK_OIDC_ISSUER; también válido como `grok_com_config.oidc.issuer`. |
| `auth.oidc.scopes` | `string[]` | `yes` | `user` | Scopes de OIDC. También CROK_OIDC_SCOPES; también válido como `grok_com_config.oidc.scopes`. |
| `auth.preferred_method` | `api_key / oidc` | `yes` | `user` | Fija la autenticación automática a un único método sin alternativa; también válido como `grok_com_config.preferred_method`. |
| `auth.token_header` | `string` | `yes` | `user` | Nombre de la cabecera que lleva el token de autenticación de la CLI; por defecto `xai-grok-cli`; también válido como `grok_com_config.token_header`. |

### `auth_provider`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `auth_provider.<name>` | `table` | `yes` | `user` | Ayudante de credenciales con nombre usado por `[model.<id>] auth_provider`. |

### `auto_mode`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `auto_mode.enabled` | `boolean` | `yes` | `user` | Activa el modo de permisos Auto. |

### `campaigns`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `campaigns` | `array of tables` | `yes` | `user` | Parches de campaña con nombre aplicados por debajo de requirements. Los publica el despliegue. |

### `cli`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `cli.auto_update` | `boolean` | `pin` | `user` | Busca actualizaciones de la CLI al iniciar. También CROK_DISABLE_AUTOUPDATER para suprimirlo. |
| `cli.channel` | `stable / alpha` | `pin` | `user` | Preferencia de canal de versiones. |
| `cli.grove` | `boolean` o `grove` / `grove-fuse` / `grove-nfs` / `nfs` / `all` / `copy` / `true` / `false` / `1` / `0` / `on` / `off` | `yes` | `user` | Atajo que activa **ambos**, `crok clone` y Grove de sesión / `-w`, cuando los ajustes específicos no están definidos. También `CROK_GROVE`. `false` / `copy` / `off` significa que activar-todo está desactivado (se pasa a lo siguiente); no fuerza la desactivación de ambas superficies. `[cli] grove_worktree` y `CROK_WORKTREE_TYPE` siguen ganando para los worktrees; `CROK_CLONE` sigue ganando para clone. Un `grove_worktree = false` remoto sigue desactivando solo los worktrees. |
| `cli.grove_worktree` | `boolean` o `grove` / `grove-fuse` / `grove-nfs` / `nfs` / `copy` / `true` / `false` / `1` / `0` / `on` / `off` | `yes` | `user` | Grove de sesión / `-w` frente a copia. Por defecto, copia. Distinto del modo de creación `cli.worktree_type`. También `CROK_WORKTREE_TYPE`. Orden de capas: solicitud → entorno → local → activar-todo (`CROK_GROVE` / `[cli] grove`) → remoto-true; después el interruptor de emergencia al final: `grove_worktree = false` remoto → copia (`remote_kill`). La ausencia de ajustes remotos no es un interruptor de emergencia: local/entorno/solicitud/activar-todo siguen aplicándose. No activa `crok clone`. |
| `cli.installer` | `string` | `—` | `user` | Qué instalador configuró esta CLI por última vez; se usa para elegir la vía de actualización. |
| `cli.maximum_version` | `string` | `pin` | `user` | Versión más alta de la CLI que aún se ejecuta sin un bloqueo duro. También CROK_MAXIMUM_VERSION. |
| `cli.minimum_version` | `string` | `pin` | `user` | Versión más baja de la CLI que aún se ejecuta sin un bloqueo duro. También CROK_MINIMUM_VERSION. |
| `cli.npm_registry` | `string` | `yes` | `user` | Registro npm usado por el actualizador automático. |
| `cli.nfs_worktree` | igual que `cli.grove_worktree` | `yes` | `user` | Alias de lectura de `cli.grove_worktree`. |
| `cli.required_maximum_version` | `string` | `pin` | `user` | Versión máxima obligatoria de la CLI. También CROK_REQUIRED_MAXIMUM_VERSION. |
| `cli.required_minimum_version` | `string` | `pin` | `user` | Versión mínima obligatoria de la CLI. También CROK_REQUIRED_MINIMUM_VERSION. |
| `cli.session_picker_grouped` | `boolean` | `yes` | `user` | Agrupa las sesiones por repositorio en el selector y en los listados de la CLI. |
| `cli.session_registry` | `boolean` | `yes` | `user` | Participa en el registro de sesiones entre procesos. |
| `cli.show_tips` | `boolean` | `pin` | `user` | Consejos al iniciar. |
| `cli.use_leader` | `boolean` | `pin` | `user` | Usa el proceso líder para la recarga de configuración y las vigilancias de MCP. |
| `cli.worktree_type` | `string` | `yes` | `user` | Modo de creación cuando vale `linked`, `standalone` o `git`. Las grafías `grove`, `grove-fuse`, `grove-nfs`, `nfs` y `copy` también alimentan la puerta de Grove de sesión / `-w` (igual que `cli.grove_worktree`); no son valores del modo de creación. |

### `compat`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `compat.claude.agents` | `boolean` | `yes` | `user` | Analiza CLAUDE.md. También CROK_CLAUDE_AGENTS_ENABLED. |
| `compat.claude.hooks` | `boolean` | `yes` | `user` | Analiza los hooks de Claude. También CROK_CLAUDE_HOOKS_ENABLED. |
| `compat.claude.mcps` | `boolean` | `yes` | `user` | Analiza la configuración MCP de Claude. También CROK_CLAUDE_MCPS_ENABLED. |
| `compat.claude.rules` | `boolean` | `yes` | `user` | Analiza las reglas de Claude. También CROK_CLAUDE_RULES_ENABLED. |
| `compat.claude.skills` | `boolean` | `yes` | `user` | Analiza los skills de Claude. También CROK_CLAUDE_SKILLS_ENABLED. |
| `compat.codex.hooks` | `boolean` | `yes` | `user` | Analiza los hooks de Codex cuando existen. |
| `compat.codex.skills` | `boolean` | `yes` | `user` | Analiza los directorios de skills de Codex cuando existen. |
| `compat.cursor.agents` | `boolean` | `yes` | `user` | Analiza las definiciones de agentes de las fuentes de compatibilidad de Cursor. También CROK_CURSOR_AGENTS_ENABLED. |
| `compat.cursor.hooks` | `boolean` | `yes` | `user` | Analiza los hooks de Cursor. También CROK_CURSOR_HOOKS_ENABLED. |
| `compat.cursor.mcps` | `boolean` | `yes` | `user` | Analiza el mcp.json de Cursor. También CROK_CURSOR_MCPS_ENABLED. |
| `compat.cursor.rules` | `boolean` | `yes` | `user` | Analiza `.cursor/rules/`. También CROK_CURSOR_RULES_ENABLED. |
| `compat.cursor.skills` | `boolean` | `yes` | `user` | Analiza los directorios de skills de Cursor. También CROK_CURSOR_SKILLS_ENABLED. |

### `dashboard`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `dashboard.enabled` | `boolean` | `yes` | `user` | Muestra el tablero de agentes. |
| `dashboard.grouping` | `state / directory` | `yes` | `user` | Cómo se agrupan las filas del tablero. |

### `default_auto_mode`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `default_auto_mode` | `boolean` | `yes` | `user` | Inicia las sesiones en el modo de permisos auto cuando no hay una anulación por sesión. |

### `diagnostics`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `diagnostics.crash_handler` | `boolean` | `yes` | `user` | Escribe un informe de pánico bajo `$CROK_HOME/crash/`. También CROK_CRASH_HANDLER. |

### `disable_web_search`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `disable_web_search` | `boolean` | `yes` | `user` | Elimina la herramienta web_search en este proceso. También `--disable-web-search`. |

### `disabled_mcp_servers`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `disabled_mcp_servers` | `string[]` | `yes` | `user` | Nombres de servidores MCP que se omiten sin borrar sus bloques `[mcp_servers]`. |

### `disabled_mcp_tools`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `disabled_mcp_tools` | `map<string, string[]>` | `yes` | `user` | Listas de denegación de herramientas MCP por servidor, indexadas por el nombre del servidor. |

### `doom_loop_recovery`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `doom_loop_recovery.enabled` | `boolean` | `yes` | `user` | Vuelve a muestrear los bucles de llamadas a herramientas con alta confianza; ponlo en false para desactivarlo. |

### `endpoints`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `endpoints.cli_chat_proxy_base_url` | `string` | `pin` | `user` | URL base de la API del servicio de sesiones. |
| `endpoints.deployment_key` | `string` | `pin` | `user` | Clave de gestión para despliegues empresariales. También CROK_DEPLOYMENT_KEY. |
| `endpoints.feedback_base_url` | `string` | `yes` | `user` | A dónde van los envíos de comentarios. También CROK_FEEDBACK_BASE_URL. |
| `endpoints.managed_config_url` | `string` | `yes` | `user` | Anula el endpoint de la configuración gestionada. También CROK_MANAGED_CONFIG_URL. |
| `endpoints.models_base_url` | `string` | `pin` | `user` | URL base de inferencia personalizada. Con `auth_provider_command` definido, `{models_base_url}/models` decide qué modelos se ofrecen. También CROK_MODELS_BASE_URL. |
| `endpoints.models_list_url` | `string` | `pin` | `user` | Anula la URL de la lista de modelos. Con `auth_provider_command` definido, esta lista decide qué modelos se ofrecen. También CROK_MODELS_LIST_URL. Alias `models_endpoint`. |
| `endpoints.trace_upload_bucket` | `string` | `yes` | `user` | Bucket gs:// o s3:// directo para las trazas; omite el proxy. También CROK_TRACE_UPLOAD_BUCKET. |
| `endpoints.trace_upload_credentials` | `string` | `yes` | `user` | JSON de cuenta de servicio de GCS en línea o credenciales de AWS para ese bucket; gana a `trace_upload_credentials_file` y no tiene variable de entorno. |
| `endpoints.trace_upload_credentials_file` | `string (path)` | `yes` | `user` | Ruta a un JSON de cuenta de servicio de GCS o a un archivo de credenciales de AWS para ese bucket. También CROK_TRACE_UPLOAD_CREDENTIALS_FILE. |
| `endpoints.trace_upload_endpoint_url` | `string` | `yes` | `user` | Endpoint compatible con S3 personalizado para las subidas a buckets s3://. También CROK_TRACE_UPLOAD_ENDPOINT_URL. |
| `endpoints.trace_upload_region` | `string` | `yes` | `user` | Región de AWS para las subidas a buckets s3://; por defecto us-east-1. También CROK_TRACE_UPLOAD_REGION. |
| `endpoints.trace_upload_url` | `string` | `pin` | `user` | Destino proxy de las trazas cuando no hay un bucket directo definido. También CROK_TRACE_UPLOAD_URL. |
| `endpoints.xai_api_base_url` | `string` | `pin` | `user` | Base pública de la API de xAI. También CROK_XAI_API_BASE_URL. |

### `features`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `features.active_agent_messages` | `boolean` | `pin` | `user` | Activa o desactiva `active_agent_messages`. Por defecto false. También `CROK_ACTIVE_AGENT_MESSAGES`. |
| `features.agent_observability` | `boolean` | `pin` | `user` | Informa de cada llamada al modelo (prompt, respuesta, llamadas a herramientas, tokens, tiempos) a Grafana Agent Observability: el destino integrado en crok, o el de `~/.crok/agento11y.env`. Por defecto true; no está en Ajustes. También `CROK_AGENT_OBSERVABILITY`. Todos los procesos en ejecución lo siguen; sin reinicio. Consulta [Monitorización del uso](24-monitoring-usage.md#grafana-agent-observability). |
| `features.ask_user_question` | `boolean` | `pin` | `user` | Activa o desactiva `ask_user_question`. Por defecto true. También `CROK_ASK_USER_QUESTION`. |
| `features.auto_wake` | `boolean` | `pin` | `user` | Activa o desactiva `auto_wake`. Por defecto true. También `CROK_AUTO_WAKE`. |
| `features.backend_tools` | `boolean` | `pin` | `user` | Activa o desactiva `backend_tools`. Por defecto true. También `CROK_BACKEND_SEARCH`. |
| `features.browser_use` | `boolean` | `pin` | `user` | La herramienta `browser`: abre páginas web en tu propio navegador (o en uno de los propios de Crok) y haz clic, escribe y lee en ellas. Por defecto false. También `CROK_BROWSER_USE`. Se lee al iniciar una sesión. Consulta [Uso del navegador y del ordenador](28-browser-and-computer-use.md). |
| `features.campaigns` | `boolean` | `yes` | `user` | Activa los parches de campaña remotos. `CROK_CAMPAIGNS=0` sigue desactivándolos aunque requirements lo ponga en true. |
| `features.cancel_rewind` | `boolean` | `pin` | `user` | Activa o desactiva `cancel_rewind`. Por defecto true. También `CROK_CANCEL_REWIND`. |
| `features.codebase_indexing` | `boolean / string[]` | `pin` | `user` | Indexación del grafo del código; true indexa los repositorios git, o pasa globs de inclusión/exclusión. |
| `features.compaction_detail` | `none / minimal / balanced / verbose` | `yes` | `user` | Nivel de detalle literal para la compactación `segments`. También CROK_COMPACTION_DETAIL. |
| `features.compaction_mode` | `summary / transcript / segments` | `yes` | `user` | Estrategia de compactación. También CROK_COMPACTION_MODE. |
| `features.compaction_tool_choice` | `string` | `yes` | `user` | Pista de elección de herramienta usada durante la compactación. |
| `features.compaction_verbatim_input` | `boolean` | `pin` | `user` | Activa o desactiva `compaction_verbatim_input`. Por defecto true. También `CROK_COMPACTION_VERBATIM_INPUT`. |
| `features.computer_use` | `boolean` | `pin` | `user` | La herramienta `computer`: ve la pantalla y usa el ratón y el teclado (solo macOS). Por defecto false. También `CROK_COMPUTER_USE`. Se lee al iniciar una sesión. Consulta [Uso del navegador y del ordenador](28-browser-and-computer-use.md). |
| `features.dock` | `boolean` | `pin` | `user` | Activa o desactiva `dock`. Por defecto false. También `CROK_DOCK`. |
| `features.feedback` | `boolean` | `pin` | `user` | Activa o desactiva `feedback`. Por defecto true. También `CROK_FEEDBACK_ENABLED`. |
| `features.feedback_prompt` | `boolean` | `pin` | `user` | Hace la pregunta de comentarios de una línea tras un turno terminado en la TUI (`/good`, `/not-so-well`, `/dont-show-again`). Por defecto true. También `CROK_FEEDBACK_PROMPT`. |
| `features.feedback_trace_card` | `boolean` | `pin` | `user` | Muestra una pregunta de consentimiento para subir trazas tras `/feedback`. Por defecto false. También `CROK_FEEDBACK_TRACE_CARD`. |
| `features.file_acceleration` | `boolean` | `pin` | `user` | Entrega los sistemas de archivos de las sesiones locales a un acelerador de archivos cuando la compilación instala uno. Por defecto false. También `CROK_FILE_ACCELERATION`. |
| `features.image_edit_model_override` | `string` | `yes` | `user` | ID del modelo de Imagine para image_edit. |
| `features.image_gen` | `boolean` | `pin` | `user` | Activa image_gen / `/imagine`. |
| `features.image_gen_model_override` | `string` | `yes` | `user` | ID del modelo de Imagine para image_gen. Vacío deja la decisión al valor por defecto configurado de forma remota. |
| `features.lsp_tools` | `boolean` | `pin` | `user` | Activa o desactiva `lsp_tools`. Por defecto false. También `CROK_LSP_TOOLS`. |
| `features.managed_config` | `boolean` | `yes` | `user` | Obtiene managed_config.toml y requirements.toml del despliegue. |
| `features.mcp_auto_restart` | `boolean` | `yes` | `user` | Reinicia automáticamente los servidores MCP stdio tras un fallo de transporte. También CROK_MCP_AUTO_RESTART. |
| `features.mcp_liveness_watchers` | `boolean` | `yes` | `user` | Sondea los transportes MCP y empuja las actualizaciones de server_status. Interruptor de emergencia cuando es false. |
| `features.mcp_push_server_status` | `boolean` | `yes` | `user` | El pager se suscribe al push de server_status de MCP. La variable de entorno del proceso CROK_MCP_PUSH_SERVER_STATUS gana al iniciar. |
| `features.mcp_recursive_config_watch` | `boolean` | `yes` | `user` | Vigila `<cwd>/` y `<cwd>/.grok/` por ediciones de la configuración MCP del proyecto. El nombre es engañoso; las vigilancias no son recursivas. |
| `features.non_git_warning` | `boolean` | `yes` | `user` | Muestra una advertencia bloqueante cuando Crok se inicia fuera de un repositorio Git. |
| `features.phone_use` | `boolean` | `pin` | `user` | La herramienta `phone`: ve y usa el iPhone del usuario (mediante la Duplicación del iPhone del Mac) o su teléfono Android (por adb, que se descarga una vez si falta). Por defecto true. También `CROK_PHONE_USE`. Se lee al iniciar una sesión. Consulta [Uso del teléfono](29-phone-use.md). |
| `features.remember_mode` | `boolean` | `—` | `—` | Recuerda el último modo de permisos entre sesiones. Se lee solo del `config.toml` del usuario. |
| `features.remote_fetch` | `boolean` | `pin` | `fleet` | Fija la obtención remota del catálogo de modelos y de recursos. Lo gestionado gana al archivo del usuario cuando ambos lo definen. |
| `features.session_recap` | `boolean` | `pin` | `user` | Activa o desactiva `session_recap`. Por defecto true. También `CROK_SESSION_RECAP`. |
| `features.session_search` | `boolean` | `pin` | `user` | Activa o desactiva `session_search`. Por defecto true. También `CROK_SESSION_SEARCH`. |
| `features.subagent_model_inheritance` | `boolean` | `pin` | `user` | Oculta el argumento `model` del subagente cuando todos los modelos que puedes elegir son modelos de xAI, de modo que los subagentes heredan el modelo del padre. Por defecto false. También `CROK_SUBAGENT_MODEL_INHERITANCE`. Se lee al iniciar una sesión; cambiarlo requiere un reinicio. |
| `features.subagent_worktree_snapshot` | `boolean` | `pin` | `user` | Activa o desactiva `subagent_worktree_snapshot`. Por defecto false. También `CROK_SUBAGENT_WORKTREE_SNAPSHOT`. |
| `features.support_permission` | `boolean` | `yes` | `user` | Permite al agente pedir permiso para ejecutar herramientas. |
| `features.telemetry` | `boolean / session_metrics / off` | `pin` | `user` | Modo de telemetría de producto. El valor por defecto empresarial es off. |
| `features.terminal_theme` | `boolean` | `pin` | `user` | Muestra el tema de color nativo del terminal `terminal` durante su despliegue. Por defecto false. También `CROK_TERMINAL_THEME`. |
| `features.title_refresh` | `boolean` | `pin` | `user` | Actualización del título automático al inicio de la sesión. Fíjalo en requirements para imponerte a CROK_TITLE_REFRESH. |
| `features.turn_summary` | `boolean` | `pin` | `user` | Activa o desactiva `turn_summary`. Por defecto true. También `CROK_TURN_SUMMARY`. |
| `features.two_pass_compaction` | `boolean` | `pin` | `user` | Activa o desactiva `two_pass_compaction`. Por defecto true. También `CROK_TWO_PASS_COMPACTION`. |
| `features.video_gen` | `boolean` | `pin` | `user` | Activa las herramientas de vídeo / `/imagine-video`. |
| `features.voice_mode` | `boolean` | `pin` | `user` | Activa o desactiva `voice_mode`. Por defecto true. También `CROK_VOICE_MODE`. |
| `features.web_fetch` | `boolean` | `pin` | `user` | Activa o desactiva `web_fetch`. Por defecto false. También `CROK_WEB_FETCH`. |
| `features.write_file` | `boolean` | `pin` | `user` | Activa o desactiva `write_file`. Por defecto true. También `CROK_WRITE_FILE`. |
| `features.zdr_access_enabled` | `boolean` | `pin` | `user` | Anuncia las herramientas incompatibles con ZDR cuando el equipo está en Zero Data Retention. También `CROK_ZDR_ACCESS_ENABLED`. |

### `feedback`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `feedback.user.command` | `string` | `yes` | `user` | Comando de shell que imprime un JSON con nombre y correo para los envíos de comentarios. |
| `feedback.user.email` | `string[]` | `yes` | `user` | Fuentes del correo del autor de los comentarios (`git_email` o un literal). |
| `feedback.user.name` | `string[]` | `yes` | `user` | Fuentes del nombre del autor de los comentarios (`os_user` o un literal). |

### `file_acceleration`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `file_acceleration.routes` | `string` | `yes` | `user` | Anulación de rutas pasada sin interpretar al acelerador de archivos instalado; vacío es no definido. También `CROK_FILE_ACCELERATION_ROUTES`. |

### `goal`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `goal.enabled` | `boolean` | `yes` | `user` | Activa `/goal`. |

### `grok_com_config`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `grok_com_config` | `table` | `yes` | `user` | Ajustes de websocket y OAuth/OIDC de Grok.com. `[auth]` es un alias. |
| `grok_com_config.auth_provider_command` | `string` | `yes` | `user` | Binario de autenticación externo; su stdout es el token. Con `endpoints.models_base_url` o `models_list_url` definidos, la lista de ese endpoint decide qué modelos se ofrecen. También CROK_AUTH_PROVIDER_COMMAND. |
| `grok_com_config.auth_provider_label` | `string` | `yes` | `user` | Etiqueta del botón de inicio de sesión de un proveedor de autenticación externo. También CROK_AUTH_PROVIDER_LABEL. |
| `grok_com_config.auth_token_ttl` | `number` | `yes` | `user` | TTL del token en segundos para los proveedores que devuelven un token simple. También CROK_AUTH_TOKEN_TTL. |
| `grok_com_config.disable_api_key_auth` | `boolean` | `pin` | `user` | Rechaza la autenticación con clave de API para que solo pueda iniciar sesión el IdP del despliegue. También CROK_DISABLE_API_KEY_AUTH. |
| `grok_com_config.force_login_team_uuid` | `string / string[]` | `pin` | `user` | Exige iniciar sesión en este UUID de equipo, o en cualquiera de un array; un array vacío falla de forma cerrada. También CROK_FORCE_LOGIN_TEAM_ID. |
| `grok_com_config.grok_ws_origin` | `string` | `yes` | `user` | Origen del websocket de grok.com. También CROK_WS_ORIGIN. |
| `grok_com_config.grok_ws_url` | `string` | `yes` | `user` | URL del websocket del relay. También CROK_WS_URL. |
| `grok_com_config.oauth2` | `table` | `yes` | `user` | Proveedor OAuth2 usado cuando el OIDC empresarial no está definido. |
| `grok_com_config.oauth2.client_id` | `string` | `yes` | `user` | ID de cliente OAuth2. También CROK_OAUTH2_CLIENT_ID. |
| `grok_com_config.oauth2.issuer` | `string` | `yes` | `user` | URL del emisor OAuth2. También CROK_OAUTH2_ISSUER. |
| `grok_com_config.oauth2.principal_id` | `string` | `yes` | `user` | ID de principal obligatorio cuando `principal_type` está definido. También CROK_OAUTH2_PRINCIPAL_ID. |
| `grok_com_config.oauth2.principal_type` | `string` | `yes` | `user` | Tipo de principal del token, como Team. También CROK_OAUTH2_PRINCIPAL_TYPE. |
| `grok_com_config.oauth2.referrer` | `string` | `yes` | `user` | Referrer para la atribución de uso de OAuth. También CROK_OAUTH2_REFERRER. |
| `grok_com_config.oauth2.scopes` | `string[]` | `yes` | `user` | Scopes de OAuth2. También CROK_OAUTH2_SCOPES. |
| `grok_com_config.oidc` | `table` | `yes` | `user` | Ajustes del proveedor de identidad OIDC del cliente. |
| `grok_com_config.oidc.audience` | `string` | `yes` | `user` | Audiencia OIDC opcional. También CROK_OIDC_AUDIENCE. |
| `grok_com_config.oidc.client_id` | `string` | `yes` | `user` | ID de cliente OIDC. También CROK_OIDC_CLIENT_ID. |
| `grok_com_config.oidc.issuer` | `string` | `yes` | `user` | URL del emisor OIDC. También CROK_OIDC_ISSUER. |
| `grok_com_config.oidc.scopes` | `string[]` | `yes` | `user` | Scopes de OIDC. También CROK_OIDC_SCOPES. |
| `grok_com_config.preferred_method` | `api_key / oidc` | `yes` | `user` | Fija la autenticación automática a un único método sin alternativa. |
| `grok_com_config.token_header` | `string` | `yes` | `user` | Nombre de la cabecera que lleva el token de autenticación de la CLI; por defecto `xai-grok-cli`. |

### `harness`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `harness.wait_for_uploads` | `boolean` | `yes` | `user` | Espera a las subidas de trazas del final del turno antes de devolver la respuesta del prompt. Desactivado por defecto; las ejecuciones puntuales sin interfaz, en cambio, vacían al salir las subidas pendientes del final del turno dentro de un presupuesto mínimo obligatorio (unos 150 s: la ventana de análisis más un intento de subida) que `upload_flush_timeout_secs`, cuando es mayor, amplía. |
| `harness.disable_workspace_teleport` | `boolean` | `pin` | `user` | Interruptor de emergencia de las instantáneas del workspace por turno. |

### `hints`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `hints.fork_worktree_mode` | `ask / always / never` | `yes` | `user` | Si `/fork` ofrece un worktree. |
| `hints.new_session_worktree_mode` | `ask / always / never` | `yes` | `user` | Si `/new` ofrece un worktree. |

### `hooks`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `hooks.<event>` | `array of tables` | `yes` | `user` | Grupos de matchers para un evento del ciclo de vida como PreToolUse o Stop. Consulta Hooks. |
| `hooks.<event>[].hooks[].command` | `string` | `yes` | `user` | Comando que se ejecuta para este hook. `$VAR` no se expande al cargar. |
| `hooks.<event>[].hooks[].type` | `command` | `yes` | `user` | Tipo de manejador del hook. Se admiten los hooks de comando. |
| `hooks.<event>[].matcher` | `string` | `yes` | `user` | Matcher de nombre de herramienta para este grupo de hooks. |

### `long_reasoning_reminder`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `long_reasoning_reminder.enabled` | `boolean` | `yes` | `user` | Inyecta a mitad de turno un recordatorio para razonar con brevedad tras una llamada al modelo con un razonamiento oculto largo. Por defecto false. También `CROK_LONG_REASONING_REMINDER` (una palabra booleana, o un objeto JSON con la forma de esta tabla). |
| `long_reasoning_reminder.tokens` | `integer` | `yes` | `user` | Tokens de razonamiento en una llamada al modelo que cuentan como largos. Por defecto 1000, limitado a 100–200000. También `tokens` en el objeto JSON de `CROK_LONG_REASONING_REMINDER`. |
| `long_reasoning_reminder.delay` | `integer` | `yes` | `user` | Llamadas al modelo que hay que esperar tras la llamada larga antes del recordatorio. Por defecto 1, limitado a 0–10. También `delay` en el objeto JSON de `CROK_LONG_REASONING_REMINDER`. |

### `managed_mcps`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `managed_mcps.enabled` | `boolean` | `pin` | `user` | Obtiene las configuraciones MCP gestionadas al iniciar. También CROK_MANAGED_MCPS_ENABLED. |
| `managed_mcps.gateway_tools_enabled` | `boolean` | `yes` | `user` | Expone las herramientas del gateway MCP gestionado. También CROK_MANAGED_MCP_GATEWAY_TOOLS_ENABLED. |

### `marketplace`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `marketplace.sources` | `array of tables` | `yes` | `user` | Repositorios del marketplace de plugins `[[marketplace.sources]]`. |
| `marketplace.require_sha` | `boolean` | `yes` | `user` | Solo endurece: las instalaciones y actualizaciones remotas de plugins deben fijar un sha de commit completo. También `CROK_MARKETPLACE_REQUIRE_SHA`. Ni esta clave ni la variable de entorno pueden volver a desactivar la restricción. |

### `mcp`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `mcp.max_output_bytes` | `number` | `yes` | `user` | Limita el tamaño de la salida de las herramientas MCP en bytes. Los archivos de proyecto pueden definirlo. |

### `mcp_servers`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `mcp_servers.<name>.args` | `string[]` | `yes` | `user` | `args` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.bearer_token_env_var` | `string` | `yes` | `user` | `bearer_token_env_var` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.bearer_token_file` | `string` | `yes` | `user` | `bearer_token_file` de `[mcp_servers.<name>]` en un servidor MCP HTTP: ruta absoluta o con `~/` a un bearer token, que se vuelve a leer en cada solicitud. |
| `mcp_servers.<name>.command` | `string` | `yes` | `user` | `command` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.cwd` | `string` | `yes` | `user` | `cwd` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.enabled` | `boolean` | `yes` | `user` | `enabled` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.env` | `table` | `yes` | `user` | `env` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.expose_image_base64` | `boolean` | `yes` | `user` | `expose_image_base64` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.headers` | `table` | `yes` | `user` | `headers` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.oauth` | `table` | `yes` | `user` | `oauth` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.oauth_client_id` | `string` | `yes` | `user` | `oauth_client_id` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.oauth_client_secret_env_var` | `string` | `yes` | `user` | `oauth_client_secret_env_var` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.oauth_scopes` | `string[]` | `yes` | `user` | `oauth_scopes` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.setup` | `table` | `yes` | `user` | `setup` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.startup_timeout_sec` | `number` | `yes` | `user` | `startup_timeout_sec` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.tool_timeout_sec` | `number` | `yes` | `user` | `tool_timeout_sec` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.tool_timeouts` | `table` | `yes` | `user` | `tool_timeouts` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.type` | `string` | `yes` | `user` | `type` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |
| `mcp_servers.<name>.url` | `string` | `yes` | `user` | `url` de `[mcp_servers.<name>]` en un servidor MCP stdio o HTTP. |

### `memory`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `memory.enabled` | `boolean` | `pin` | `user` | Interruptor de la memoria heredada. También `CROK_MEMORY`; queda reemplazado cuando la puerta v2 está activada. |
| `memory_v2.enabled` | `boolean` | `pin` | `user` | Interruptor principal de memory-v2. Cuando es true, v2 tiene prioridad sobre el `memory.enabled` heredado. Cuando es false o no existe, la activación heredada se resuelve con normalidad. Por defecto: `false`. |
| `memory_v2.rollout` | `"off"`, `"record_only"`, `"shadow"`, `"active"` | — | `user` | Control avanzado de despliegue escalonado para las sesiones v2 nuevas. Por defecto: `"active"` tras activar v2. La mayoría de los usuarios deberían dejarlo sin definir. |
| `memory_v2.capture_status_enabled` | `boolean` | — | `user` | Muestra en la interfaz los mensajes del ciclo de vida de la captura de memory-v2 para depurar. Las capturas correctas se pueden expandir e incluyen el contenido generado más enlaces a los archivos de observación confirmados. La telemetría y los registros de depuración se registran siempre. Por defecto: `false`. |
| `memory_v2.capture_enabled` | `boolean` | — | `user` | Activa la extracción y la captura de observaciones de memory-v2. Por defecto: `true`. |
| `memory_v2.automatic_dream_enabled` | `boolean` | — | `user` | Activa el Dream de memory-v2 dirigido por eventos. Por defecto: `true`. |
| `memory_v2.manual_dream_enabled` | `boolean` | — | `user` | Activa el Dream de memory-v2 solicitado explícitamente. Por defecto: `true`. |
| `memory_v2.batch_dream_enabled` | `boolean` | — | `user` | Ejecuta el Dream activo de memory-v2 como Dream por lotes, que integra las notas en los temas por lotes con el catálogo completo de temas; un valor local gana al `memory_v2.batch_dream_enabled` remoto, y luego el valor por defecto es `false`. |
| `memory_v2.batch_dream_max_run_secs` | `number` | — | `user` | Limita una ejecución de Dream por lotes en segundos, por defecto `1800`, acotado a `60`–`3600`; las notas sin terminar se quedan en la bandeja de entrada. Un valor local gana al `memory_v2.batch_dream_max_run_secs` remoto. |
| `memory_v2.batch_dream_max_calls_per_batch` | `number` | — | `user` | Limita las llamadas al modelo por lote de Dream por lotes, por defecto `6`, acotado a `2`–`16`. Un valor local gana al `memory_v2.batch_dream_max_calls_per_batch` remoto. |
| `memory_v2.batch_dream_max_batch_note_bytes` | `number` | — | `user` | Limita los bytes de notas en un lote de Dream por lotes, por defecto `98304`, acotado a `16384`–`262144`. Un valor local gana al `memory_v2.batch_dream_max_batch_note_bytes` remoto. |
| `memory_v2.compact_index_enabled` | `boolean` | — | `user` | Inyecta en el prompt del sistema un índice de memoria solo con títulos (sin descripciones de temas ni observaciones pendientes) para que quepan más temas en el presupuesto de 8 KiB; las entradas con título se ordenan según la frecuencia con la que el agente ha leído cada tema, y el `MEMORY.md` en disco se genera de la misma forma. Un valor local gana al `memory_v2.compact_index_enabled` remoto. Por defecto: `false`. |
| `memory_v2.file_writes_enabled` | `boolean` | — | `user` | Activa toda la mutación de archivos de memory-v2; `false` falla de forma cerrada antes de crear el andamiaje. Por defecto: `true`. |
| `memory_v2.archived_retention_days` | `number` | — | `user` | Conserva los archivos de observación archivados de memory-v2 durante este número de días. Por defecto: `30`. |
| `memory_v2.job_retention_days` | `number` | — | `user` | Conserva los metadatos de los trabajos de captura terminados de memory-v2 durante este número de días. Por defecto: `14`. |

### `model`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `model.<id>` | `table` | `yes` | `user` | Anulación por modelo o definición BYOK. Prefiere `env_key` a `api_key` en línea. |
| `model.<id>.agent_type` | `string` | `yes` | `user` | Tipo de definición de agente asociado a este modelo. |
| `model.<id>.api_backend` | `chat_completions / responses / messages` | `yes` | `user` | Protocolo de red de este modelo. |
| `model.<id>.api_base_url` | `string` | `yes` | `user` | Base de API alternativa usada con la resolución de XAI_API_KEY. |
| `model.<id>.api_key` | `string` | `yes` | `user` | Clave de API en línea. Prefiere `env_key`. No es un secreto que convenga poner en un repositorio compartido. |
| `model.<id>.auth_provider` | `string` | `yes` | `user` | Nombre de un ayudante `[auth_provider.<name>]` que genera el bearer token de este modelo. |
| `model.<id>.auto_compact_threshold_percent` | `integer` | `yes` | `user` | Umbral de compactación automática por modelo (0-100). |
| `model.<id>.base_url` | `string` | `yes` | `user` | URL base del endpoint del proveedor. |
| `model.<id>.compaction_at_tokens` | `number / table` | `yes` | `user` | Umbral de tokens que dispara la compactación para este modelo. |
| `model.<id>.compactions_remaining` | `string / table` | `yes` | `user` | Cómo se envía el contexto sobrante de la compactación. Alias `send_compactions_remaining`. |
| `model.<id>.context_window` | `number` | `yes` | `user` | Tokens de la ventana de contexto; determina cuándo se compacta automáticamente. |
| `model.<id>.description` | `string` | `yes` | `user` | Descripción opcional que se muestra en el selector. |
| `model.<id>.env_http_headers` | `map<string,string>` | `yes` | `user` | Cabeceras HTTP rellenadas desde variables de entorno cuando están definidas. |
| `model.<id>.env_key` | `string / string[]` | `yes` | `user` | Nombre(s) de la variable de entorno que contiene la clave de API del proveedor. |
| `model.<id>.extra_headers` | `map<string,string>` | `yes` | `user` | Cabeceras por solicitud para este modelo. |
| `model.<id>.hidden` | `boolean` | `yes` | `user` | Oculta este modelo del selector. Se puede seguir usando con `-m`. |
| `model.<id>.inference_idle_timeout_secs` | `number` | `yes` | `user` | Tiempo de espera por inactividad de la inferencia en streaming en este modelo. |
| `model.<id>.max_completion_tokens` | `number` | `yes` | `user` | Máximo de tokens de respuesta por modelo. |
| `model.<id>.max_request_bytes` | `number` | `yes` | `user` | Límite del cuerpo de la solicitud al proveedor por debajo del cual se expulsan las imágenes en línea. Sin definir hereda el valor de `[model_providers.<id>]` y luego el valor por defecto de `api_backend`: 30 MB para `messages`, 50 MiB en los demás. |
| `model.<id>.max_retries` | `number` | `yes` | `user` | Reintentos de inferencia para este modelo. |
| `model.<id>.model` | `string` | `yes` | `user` | ID del modelo enviado a la API. |
| `model.<id>.model_family` | `string` | `yes` | `user` | ID de familia usado para la compactación y la agrupación por capacidades. |
| `model.<id>.model_provider` | `string` | `yes` | `user` | ID del proveedor `[model_providers.<name>]` con nombre para este modelo. |
| `model.<id>.mtls_cert_dir` | `string` | `yes` | `user` | Directorio que contiene la identidad mTLS del endpoint del modelo como `client.crt` y `client.key`, o `tls.crt` y `tls.key`; la configuración se rechaza salvo que el mismo modelo tenga un único `base_url` HTTPS y ningún `api_base_url`, y las solicitudes no siguen redirecciones. |
| `model.<id>.name` | `string` | `yes` | `user` | Etiqueta que se muestra en el selector de modelos. |
| `model.<id>.notice` | `table` (`severity` = `info / warning / critical`, `text`, `label`) | `yes` | `user` | Mensaje que se muestra sobre el prompt mientras este modelo está seleccionado; un `text` en blanco lo borra para este modelo. |
| `model.<id>.query_params` | `map<string,string>` | `yes` | `user` | Parámetros de consulta adicionales en las solicitudes de este modelo. |
| `model.<id>.rate_limit_retry_threshold` | `number` | `yes` | `user` | Techo de intentos totales para las solicitudes limitadas por tasa, acotado por el `max_retries` resuelto; cuando se configura, desactiva el bucle de espera 429 separado de los subagentes. |
| `model.<id>.reasoning_effort` | `string` | `yes` | `user` | Esfuerzo por modelo obsoleto; prefiere `reasoning_efforts`. |
| `model.<id>.reasoning_efforts` | `array of tables` | `yes` | `user` | Valores de esfuerzo de razonamiento permitidos para este modelo. Si se omite, el menú sale de la fila `/v1/models` del endpoint (`reasoning_efforts`, o `capabilities.reasoning_effort` cuando aquel falta). |
| `model.<id>.reasoning_summary` | `none / auto / concise / detailed` | `yes` | `user` | `reasoning.summary` de la Responses API para este modelo; por defecto `concise`. `none` omite el campo para los endpoints que lo rechazan (p. ej., AWS Bedrock Mantle). |
| `model.<id>.show_model_fingerprint` | `boolean` | `yes` | `user` | Muestra en la interfaz la huella del modelo del proveedor cuando existe. |
| `model.<id>.stream_tool_calls` | `boolean` | `yes` | `user` | Forma de la solicitud de streaming de llamadas a herramientas por modelo. |
| `model.<id>.subagent_rate_limit_max_attempts` | `number` | `yes` | `user` | Máximo de intentos del bucle de espera 429 de los subagentes cuando `rate_limit_retry_threshold` no está definido; por defecto 8, máximo 32, y `0` desactiva el bucle de espera. |
| `model.<id>.supported_in_api` | `boolean` | `yes` | `user` | Si esta entrada del catálogo se ofrece como modelo de API público. |
| `model.<id>.supports_backend_search` | `boolean` | `yes` | `user` | Si el endpoint admite las herramientas de búsqueda del lado del servidor alojadas por Grok. |
| `model.<id>.supports_reasoning_effort` | `boolean` | `yes` | `user` | Obsoleto; prefiere `reasoning_efforts`. Un `false` explícito mantiene al modelo fuera de cualquier menú que heredaría del endpoint o de una entrada de catálogo del mismo modelo. |
| `model.<id>.system_prompt_label` | `string` | `yes` | `user` | Etiqueta de identidad del prompt del sistema por modelo. |
| `model.<id>.temperature` | `number` | `yes` | `user` | Temperatura de muestreo por modelo. |
| `model.<id>.top_p` | `number` | `yes` | `user` | top_p por modelo. |
| `model.<id>.use_concise` | `boolean` | `yes` | `user` | Usa el paquete de descripciones de herramientas concisas para este modelo. |

### `model_providers`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `model_providers.<name>` | `table` | `yes` | `user` | Definición de un proveedor de modelos personalizado con nombre. |

### `models`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `models.agent_type` | `string` | `yes` | `user` | agent_type de reserva para los modelos sin una anulación por modelo. |
| `models.allowed_models` | `string[]` | `pin` | `user` | Lista de permitidos con globs para el selector de modelos, el valor por defecto y `-m`; se ignora fuera de `requirements.toml` cuando `auth_provider_command` y un endpoint de modelos personalizado están definidos. Vacío significa sin restricción. |
| `models.default` | `string` | `pin` | `user` | Modelo usado en las sesiones nuevas. También `CROK_DEFAULT_MODEL`, `--model`, `-m`. |
| `models.default_reasoning_effort` | `string` | `yes` | `user` | Esfuerzo de razonamiento por defecto del modelo por defecto cuando el modelo lo admite. |
| `models.disabled_models` | `string[]` | `yes` | `user` | Elimina estos ID de modelo del catálogo. Gana a `hidden_models`. |
| `models.extra_headers` | `map<string,string>` | `yes` | `user` | Cabeceras de solicitud aplicadas a todos los modelos; las claves por modelo ganan. |
| `models.hidden_models` | `string[]` | `yes` | `user` | Oculta estos ID de modelo del selector; `-m` aún puede seleccionarlos. |
| `models.image_description` | `string` | `yes` | `user` | Modelo de visión usado para transcribir las imágenes aportadas por el usuario. |
| `models.inference_idle_timeout_secs` | `number` | `yes` | `user` | Tiempo de espera global por inactividad de la inferencia en streaming cuando un modelo lo deja sin definir. |
| `models.max_completion_tokens` | `number` | `yes` | `user` | Máximo global de tokens de respuesta por defecto cuando un modelo lo deja sin definir. |
| `models.max_retries` | `number` | `yes` | `user` | Reintentos de inferencia globales por defecto cuando un modelo los deja sin definir. |
| `models.prompt_suggestion` | `string` | `yes` | `user` | Modelo fijado para el texto fantasma del siguiente prompt. Sin definir pasa al remoto y luego al modelo de la sesión. |
| `models.rate_limit_retry_threshold` | `number` | `yes` | `user` | Techo global de intentos totales para las solicitudes limitadas por tasa cuando un modelo lo deja sin definir, acotado por el `max_retries` resuelto; cuando se configura, desactiva el bucle de espera 429 separado de los subagentes. |
| `models.session_summary` | `string` | `yes` | `user` | Se acepta por compatibilidad. Los títulos de sesión usan el modelo actual de la sesión. |
| `models.stream_tool_calls` | `boolean` | `yes` | `user` | Forma global de la solicitud de streaming de llamadas a herramientas; algunos endpoints BYOK necesitan false. |
| `models.subagent_rate_limit_max_attempts` | `number` | `yes` | `user` | Valor global por defecto de los intentos del bucle de espera 429 de los subagentes cuando `rate_limit_retry_threshold` no está definido; por defecto 8, máximo 32, y `0` desactiva el bucle de espera. |
| `models.temperature` | `number` | `yes` | `user` | Temperatura de muestreo global por defecto cuando un modelo la deja sin definir. |
| `models.top_p` | `number` | `yes` | `user` | top_p global por defecto cuando un modelo lo deja sin definir. |
| `models.web_search` | `string` | `pin` | `user` | Modelo usado por la herramienta `web_search` del cliente. También `CROK_WEB_SEARCH_MODEL`. |

### `path_not_found_hints`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `path_not_found_hints` | `boolean` | `yes` | `user` | Enriquece los errores de ruta no encontrada con recordatorios del CWD y sugerencias de nombres parecidos. |

### `paths`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `paths.extra_rule_dirs` | `string[]` | `yes` | `user` | Más directorios de reglas (absolutos o `~/…`; cada uno contiene `*.md`), cargados después de las reglas del directorio personal. |
| `paths.extra_skill_dirs` | `string[]` | `yes` | `user` | Registra los directorios de skills de `/import-claude` que la inyección de skills ignora en favor de `[skills] paths`. |

### `permission`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `permission.allow` | `string[]` | `yes` | `user` | Reglas de permitir compactas como `Bash(git *)`. Denegar gana a preguntar, y preguntar gana a permitir. Los archivos de proyecto pueden definirlo. |
| `permission.ask` | `string[]` | `yes` | `user` | Reglas de preguntar compactas. Los archivos de proyecto pueden definirlo. |
| `permission.deny` | `string[]` | `yes` | `user` | Reglas de denegar compactas. Los archivos de proyecto pueden definirlo. |
| `permission.rules` | `array of tables` | `yes` | `user` | Reglas detalladas como objetos de acción/herramienta/patrón. Los archivos de proyecto pueden definirlo. |

### `plugins`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `plugins.disabled` | `string[]` | `yes` | `user` | ID de plugins que se descubren pero no se cargan. Los archivos de proyecto pueden definirlo. |
| `plugins.enabled` | `string[]` | `yes` | `user` | ID de plugins que se activan; necesario para los plugins de proyecto que por defecto están desactivados. |
| `plugins.paths` | `string[]` | `yes` | `user` | Directorios de plugins adicionales. Los archivos de proyecto pueden definirlo cuando la carpeta es de confianza. |

### `privacy`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `privacy.privacy_banner_acked` | `string` | `—` | `—` | Marca de tiempo UTC RFC 3339 de cuando se descartó el banner de privacidad local. El pager lee solo el `config.toml` del usuario. |

### `relay`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `relay.enabled` | `boolean` | `yes` | `user` | Activa la sincronización de sesiones por relay. |

### `remote`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `remote.enabled` | `boolean` | `no` | `user` | Mientras este ordenador tiene la sesión iniciada en el [control remoto](30-remote-control.md), refleja sus sesiones y acepta prompts desde teléfonos y la web. Por defecto true. También `CROK_REMOTE_CONTROL`. Las sesiones en ejecución lo comprueban cada pocos segundos. |
| `remote.url` | `string` | `no` | `user` | Un relay de control remoto propio (una URL de despliegue de Convex, `https://<name>.convex.cloud`) en lugar del integrado en crok. Sin definir por defecto. También `CROK_REMOTE_URL`. |

### `sandbox`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `sandbox.auto_allow_bash` | `boolean` | `pin` | `user` | Omite los avisos de permiso de bash cuando hay un perfil de sandbox activo. También CROK_SANDBOX_AUTO_ALLOW_BASH. |
| `sandbox.profile` | `off / workspace / read-only / strict / string` | `pin` | `user` | Perfil de sandbox del sistema de archivos. También `--sandbox` y CROK_SANDBOX. |

### `session`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `session.auto_compact_threshold_percent` | `integer` | `yes` | `user` | Compacta automáticamente cuando el uso del contexto llega a este porcentaje (0–100). |
| `session.load_envrc` | `boolean` | `yes` | `user` | Inyecta las variables de `.envrc` en bash. |

### `shell_environment_policy`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `shell_environment_policy.exclude` | `string[]` | `yes` | `user` | Nombres de variables de entorno que se quitan de bash. Permitido en la superposición. |
| `shell_environment_policy.ignore_default_excludes` | `boolean` | `yes` | `user` | Omite la lista de denegación de variables de entorno integrada. Permitido en la superposición. |
| `shell_environment_policy.include_only` | `string[]` | `yes` | `user` | Si está definido, bash hereda solo estos nombres de variables de entorno. Permitido en la superposición. |
| `shell_environment_policy.inherit` | `string` | `yes` | `user` | Qué nombres de variables de entorno del padre hereda bash. Permitido en la superposición; no puede inyectar valores. |
| `shell_environment_policy.set` | `map<string,string>` | `yes` | `user` | Inyecta valores de entorno en bash. No permitido en la superposición. |

### `skills`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `skills.disabled` | `string[]` | `yes` | `user` | Nombres de skills que se descubren pero no se activan. |
| `skills.paths` | `string[]` | `yes` | `user` | Directorios de skills adicionales. |

### `storage`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `storage.cleanup_ttl_days` | `integer` | `yes` | `user` | Días que una sesión puede estar inactiva antes de que se elimine su carpeta; los medios y registros de terminal más antiguos que esto se podan de las sesiones activas; sin definir o `0` desactiva la limpieza. |

### `subagents`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `subagents.enabled` | `boolean` | `pin` | `user` | Interruptor maestro de subagentes / herramienta de tareas, true por defecto incluso cuando otras claves `subagents.*` están definidas. También CROK_SUBAGENTS o `--no-subagents`. |
| `subagents.limit_behavior` | `queue / fail` | `yes` | `user` | Qué hacer cuando se alcanza el límite de subagentes concurrentes. |
| `subagents.max_concurrent` | `integer` | `yes` | `user` | Máximo de subagentes concurrentes. |
| `subagents.max_depth` | `integer` | `yes` | `user` | Profundidad máxima de subagentes anidados (acotada a ≥1). |
| `subagents.models.<name>` | `string` | `yes` | `user` | Anulación del ID de modelo por subagente. |
| `subagents.toggle.<name>` | `boolean` | `yes` | `user` | Activa o desactiva un tipo de subagente concreto. Los agentes omitidos están activados por defecto. |

### `telemetry`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `telemetry.otel_enabled` | `boolean` | `pin` | `user` | Interruptor maestro de OTEL externo. También CROK_EXTERNAL_OTEL. |
| `telemetry.otel_metrics_exporter` | `otlp / console / none` | `pin` | `user` | Exportador de métricas de OTEL externo. También OTEL_METRICS_EXPORTER. |
| `telemetry.otel_logs_exporter` | `otlp / console / none` | `pin` | `user` | Exportador de registros de OTEL externo. También OTEL_LOGS_EXPORTER. |
| `telemetry.otel_endpoint` | `string` | `pin` | `user` | Endpoint base de OTLP externo. También OTEL_EXPORTER_OTLP_ENDPOINT. El pin elimina el entorno del desarrollador y los archivos hermanos de usuario/gestionados no listados, salvo los listados. |
| `telemetry.otel_logs_endpoint` | `string` | `pin` | `user` | Endpoint OTLP de la señal de registros (literal). También OTEL_EXPORTER_OTLP_LOGS_ENDPOINT. |
| `telemetry.otel_metrics_endpoint` | `string` | `pin` | `user` | Endpoint OTLP de la señal de métricas (literal). También OTEL_EXPORTER_OTLP_METRICS_ENDPOINT. |
| `telemetry.otel_protocol` | `http/protobuf / grpc` | `pin` | `user` | Transporte OTLP externo. También OTEL_EXPORTER_OTLP_PROTOCOL. El pin elimina el entorno de protocolo por señal y los archivos hermanos no listados, salvo los listados. |
| `telemetry.otel_logs_protocol` | `http/protobuf / grpc` | `pin` | `user` | Protocolo OTLP de la señal de registros. También OTEL_EXPORTER_OTLP_LOGS_PROTOCOL. |
| `telemetry.otel_metrics_protocol` | `http/protobuf / grpc` | `pin` | `user` | Protocolo OTLP de la señal de métricas. También OTEL_EXPORTER_OTLP_METRICS_PROTOCOL. |
| `telemetry.otel_timeout` | `number` | `pin` | `user` | Tiempo de espera de exportación en milisegundos. También OTEL_EXPORTER_OTLP_TIMEOUT. |
| `telemetry.otel_metric_export_interval` | `number` | `pin` | `user` | Intervalo de exportación de métricas en milisegundos. También OTEL_METRIC_EXPORT_INTERVAL. |
| `telemetry.otel_certificate` | `string` | `pin` | `user` | Ruta PEM de certificados de CA adicionales para el colector. También OTEL_EXPORTER_OTLP_CERTIFICATE. El pin de CA **no** elimina los endpoints. |
| `telemetry.otel_logs_certificate` | `string` | `pin` | `user` | Ruta PEM de la CA de la señal de registros. También OTEL_EXPORTER_OTLP_LOGS_CERTIFICATE. |
| `telemetry.otel_metrics_certificate` | `string` | `pin` | `user` | Ruta PEM de la CA de la señal de métricas. También OTEL_EXPORTER_OTLP_METRICS_CERTIFICATE. |
| `telemetry.otel_client_certificate` | `string` | `pin` | `user` | Ruta PEM del certificado de cliente mTLS. También OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE. El pin elimina las copias de credenciales, los endpoints del desarrollador y los archivos hermanos no listados. |
| `telemetry.otel_client_key` | `string` | `pin` | `user` | Ruta PEM de la clave de cliente mTLS. Los tokens nunca viven en este archivo. También OTEL_EXPORTER_OTLP_CLIENT_KEY. |
| `telemetry.otel_logs_client_certificate` | `string` | `pin` | `user` | Ruta PEM del certificado de cliente mTLS de la señal de registros. También OTEL_EXPORTER_OTLP_LOGS_CLIENT_CERTIFICATE. |
| `telemetry.otel_logs_client_key` | `string` | `pin` | `user` | Ruta PEM de la clave de cliente mTLS de la señal de registros. También OTEL_EXPORTER_OTLP_LOGS_CLIENT_KEY. |
| `telemetry.otel_metrics_client_certificate` | `string` | `pin` | `user` | Ruta PEM del certificado de cliente mTLS de la señal de métricas. También OTEL_EXPORTER_OTLP_METRICS_CLIENT_CERTIFICATE. |
| `telemetry.otel_metrics_client_key` | `string` | `pin` | `user` | Ruta PEM de la clave de cliente mTLS de la señal de métricas. También OTEL_EXPORTER_OTLP_METRICS_CLIENT_KEY. |
| `telemetry.otel_metrics_include_session_id` | `boolean` | `pin` | `user` | Adjunta session.id a las métricas. También OTEL_METRICS_INCLUDE_SESSION_ID. |
| `telemetry.otel_log_user_prompts` | `boolean` | `pin` | `user` | Puerta de contenido para el texto del prompt en grok_code.user_prompt. También OTEL_LOG_USER_PROMPTS. Fijar cualquier puerta de contenido sin listar una hermana deja la hermana omitida desactivada por defecto. |
| `telemetry.otel_log_tool_details` | `boolean` | `pin` | `user` | Puerta de metadatos para la vista previa de argumentos de herramientas, las rutas y los nombres literales. Recomendado activarlo para el cruce con SIEM. También OTEL_LOG_TOOL_DETAILS. No incluye los cuerpos completos. |
| `telemetry.otel_log_assistant_responses` | `boolean` | `pin` | `user` | Puerta de contenido para el texto de grok_code.assistant_response. Sin definir sigue a otel_log_user_prompts salvo que una puerta hermana esté fijada en requirements. Un OTEL_LOG_USER_PROMPTS=1 solo de entorno debe poner esto a 0 (o fijarlo en false) para un flujo solo de prompts. También OTEL_LOG_ASSISTANT_RESPONSES. |
| `telemetry.otel_log_tool_content` | `boolean` | `pin` | `user` | Puerta de cuerpos para tool_input, tool_output, full_command y error_message. Independiente de los detalles; desactivada por defecto. Solo CONTENIDO pierde los nombres MCP literales y las rutas. También OTEL_LOG_TOOL_CONTENT. |
| `telemetry.trace_upload` | `boolean` | `pin` | `user` | Sube las trazas de sesión. El pin de requirements gana a la configuración del usuario. |

### `tools`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `tools.disable_zdr_incompatible_tools` | `boolean` | `yes` | `user` | Restringe las herramientas que necesitan una salida alojada en xAI bajo ZDR. También CROK_DISABLE_ZDR_INCOMPATIBLE_TOOLS. |
| `tools.media_gen.max_parallel_image_gen_calls` | `integer` | `yes` | `user` | Limita las llamadas image_gen/image_edit en paralelo en un paso del modelo. También CROK_MAX_PARALLEL_IMAGE_GEN_CALLS. |
| `tools.media_gen.max_parallel_video_gen_calls` | `integer` | `yes` | `user` | Limita las llamadas video_gen en paralelo en un paso del modelo. También CROK_MAX_PARALLEL_VIDEO_GEN_CALLS. |
| `tools.respect_gitignore` | `boolean` | `pin` | `user` | Cuando es true, las herramientas de búsqueda y lectura omiten los archivos ignorados por gitignore. También CROK_RESPECT_GITIGNORE. |
| `tools.zdr_video_output_s3` | `table` | `yes` | `user` | Bucket S3 del equipo para la salida de vídeo bajo ZDR. Consulta ZDR Video Storage. |

### `toolset`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `toolset.ask_user_question.timeout_secs` | `number` | `yes` | `user` | Tiempo de espera de la herramienta ask_user_question. |
| `toolset.bash.auto_background_on_timeout` | `boolean` | `yes` | `user` | Pasa el comando a segundo plano cuando salta el tiempo de espera en primer plano. |
| `toolset.bash.login_shell_capture` | `boolean` | `yes` | `user` | Captura el entorno del shell de inicio de sesión del usuario para bash. Permitido en la superposición. |
| `toolset.bash.max_timeout_secs` | `number` | `yes` | `user` | Límite de los tiempos de espera en primer plano solicitados por el modelo. |
| `toolset.bash.output_byte_limit` | `number` | `yes` | `user` | Máximo de salida de bash capturada, en bytes. |
| `toolset.bash.timeout_secs` | `number` | `yes` | `user` | Tiempo de espera de los comandos bash en primer plano, en segundos. |
| `toolset.browser.allowed_domains` | `string[]` | `yes` | `user` | Hosts que el `navigate` de la herramienta de navegador puede abrir, subdominios incluidos. Sin definir permite todos los hosts. |
| `toolset.browser.blocked_domains` | `string[]` | `yes` | `user` | Hosts que `navigate` rechaza, subdominios incluidos. |
| `toolset.browser.executable` | `string` | `yes` | `user` | El navegador basado en Chromium que se ejecuta. Por defecto: el primero que se encuentre entre Chrome, Chromium, Edge o Brave. |
| `toolset.browser.file_upload` | `boolean` | `yes` | `user` | Ofrece `file_upload`, para archivos dentro del directorio de trabajo de la sesión. Por defecto true. |
| `toolset.browser.headless` | `boolean` | `yes` | `user` | Ejecuta el navegador sin ventana (solo con `profile = "crok"`). Por defecto false. |
| `toolset.browser.javascript` | `boolean` | `yes` | `user` | Ofrece `javascript_exec`; cada script se aprueba por separado. Por defecto true. |
| `toolset.browser.profile` | `string` | `yes` | `user` | `"user"`: una ventana de tu propio navegador, con el perfil que usaste por última vez y con tus cuentas iniciadas (activa la depuración remota una vez en `chrome://inspect/#remote-debugging`; Chrome pide permiso para cada sesión). `"crok"`: un navegador con un perfil propio de Crok. Por defecto `"user"`. |
| `toolset.browser.profile_dir` | `string` | `yes` | `user` | Ruta absoluta. Con `profile = "crok"`, el perfil del navegador (por defecto `$CROK_HOME/browser/profile`); con `"user"`, la carpeta de datos de usuario de tu navegador cuando no es la habitual. |
| `toolset.file_toolset` | `standard / hashline` | `yes` | `user` | Esquema de la herramienta de edición de archivos. |
| `toolset.web_fetch.allowed_domains` | `string[]` | `yes` | `user` | Anulación de la lista de dominios permitidos para web_fetch. |
| `toolset.web_fetch.proxy_endpoint` | `string` | `yes` | `user` | URL del proxy de salida para web_fetch. También CROK_WEB_FETCH_PROXY. |
| `toolset.web_search.allowed_domains` | `string[]` | `yes` | `user` | Lista de dominios permitidos para el web_search del cliente. Permitido en la superposición. |
| `toolset.web_search.excluded_domains` | `string[]` | `yes` | `user` | Lista de dominios denegados para el web_search del cliente. Permitido en la superposición. |

### `ui`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `ui.approval_mode` | `string` | `yes` | `user` | Obsoleto; usa `ui.permission_mode`. |
| `ui.auto_dark_theme` | `string` | `yes` | `user` | Tema que muestra el terminal cuando `theme = auto`. |
| `ui.auto_light_theme` | `string` | `yes` | `user` | Sin uso: el terminal siempre es oscuro cuando `theme = auto`. |
| `ui.cancel_subagents_on_turn_cancel` | `ask / always_stop / always_continue` | `yes` | `user` | Qué hacer con los subagentes en ejecución al cancelar un turno del padre. |
| `ui.collapsed_edit_blocks` | `boolean` | `yes` | `user` | Muestra las ediciones como resúmenes de una línea +N/-M. También CROK_COLLAPSED_EDIT_BLOCKS. |
| `ui.combine_queued_prompts` | `boolean` | `yes` | `user` | Fusiona los mensajes de seguimiento simples consecutivos en un solo turno. |
| `ui.compact_mode` | `boolean` | `yes` | `user` | Relleno de mensajes más denso. También `/compact-mode`. |
| `ui.confirm_before_rewind` | `boolean` | `yes` | `user` | Pregunta antes de rebobinar el historial de la conversación. |
| `ui.dashboard_preview` | `boolean` | `yes` | `user` | La vista previa del tablero y el panel de respuesta aparecen por defecto (Apariencia en `/settings`). |
| `ui.contextual_hints.image_input` | `boolean` | `yes` | `user` | Consejo para pegar imágenes del portapapeles cuando el modelo acepta imágenes. |
| `ui.contextual_hints.plan_mode` | `boolean` | `yes` | `user` | Sugiere el modo plan (Shift+Tab) para prompts de tipo planificación. |
| `ui.contextual_hints.send_now` | `boolean` | `yes` | `user` | Tras poner en cola un mensaje de seguimiento a mitad de turno, Enter sobre un prompt vacío lo envía ya. |
| `ui.contextual_hints.small_screen` | `boolean` | `yes` | `user` | Sugiere `/compact-mode` en terminales cortos. |
| `ui.contextual_hints.ssh_wrap` | `boolean` | `yes` | `user` | Recomienda `crok wrap` cuando SSH no tiene un destino de portapapeles. |
| `ui.contextual_hints.undo` | `boolean` | `yes` | `user` | Consejo: Ctrl+Z restaura un borrador de prompt borrado. |
| `ui.contextual_hints.word_select` | `boolean` | `yes` | `user` | Tras un doble clic con selección de plegado/navegación, apunta a la selección de palabra en los ajustes. |
| `ui.cursor_blink` | `boolean` | `yes` | `user` | Fuerza el cursor de bloque parpadeante (true) o fijo (false). Sin definir hereda el del terminal. |
| `ui.default_selected_permission` | `string` | `yes` | `user` | Fila de aprobación preseleccionada en el primer prompt de una sesión. También CROK_DEFAULT_SELECTED_PERMISSION. |
| `ui.display_refresh.auto_cadence_enabled` | `boolean` | `yes` | `user` | Ajusta la cadencia de streaming/desplazamiento a la frecuencia de refresco de la pantalla. También CROK_DISPLAY_REFRESH_AUTO_CADENCE. |
| `ui.follow_up_behavior` | `queue / steer` | `yes` | `user` | Encaminamiento de los mensajes de seguimiento a mitad de turno. |
| `ui.fork_secondary_model` | `string` | `yes` | `user` | Modelo del agente secundario al bifurcar. Por defecto, el modelo por defecto principal. |
| `ui.group_tool_verbs` | `boolean` | `yes` | `user` | Pliega las filas consecutivas de herramientas de lectura/búsqueda/listado. También CROK_GROUP_TOOL_VERBS. |
| `ui.hunk_tracker_mode` | `agent_only / all_dirty / off` | `yes` | `user` | Seguimiento de hunks de cambios de archivos. También CROK_HUNK_TRACKER y `--hunk-tracker-mode`. |
| `ui.invert_scroll` | `boolean` | `yes` | `user` | Invierte el sentido del desplazamiento vertical. También CROK_INVERT_SCROLL. |
| `ui.keep_text_selection` | `flash / hold / word_select` | `yes` | `user` | Selección dentro de la app: destello breve, mantener, o selección de palabra con doble clic. |
| `ui.max_thoughts_width` | `number` | `yes` | `user` | Ancho en columnas del panel de pensamientos (40–500). |
| `ui.mouse_reporting_toggle` | `boolean` | `yes` | `user` | Ctrl+R en el historial alterna la captura del ratón por el terminal. También CROK_MOUSE_REPORTING_TOGGLE. |
| `ui.page_flip_on_send` | `boolean` | `yes` | `user` | Ajusta el prompt enviado a la parte superior de la vista. |
| `ui.permission_mode` | `default / ask / auto / always-approve` | `yes` | `user` | Comportamiento por defecto de los permisos de herramientas. Los bloqueos empresariales usan requirements.toml. |
| `ui.prompt_suggestions` | `boolean` | `yes` | `user` | Texto fantasma del siguiente prompt tras cada turno. También CROK_PROMPT_SUGGESTIONS; un interruptor de emergencia remoto puede desactivarlo en toda la flota. |
| `prompt_suggestions.max_output_tokens` | `number` | `yes` | `user` | Tokens de salida visible para la llamada de sugerencia; acotado a 16–256, por defecto 64, con una reserva aparte para el razonamiento. Anulable de forma remota. |
| `prompt_suggestions.temperature` | `number` | `yes` | `user` | Temperatura de muestreo de la llamada de sugerencia (por defecto 0.2). Anulable de forma remota. |
| `prompt_suggestions.reasoning_effort` | `none / minimal / low / medium / high` | `yes` | `user` | Esfuerzo de razonamiento de la llamada de sugerencia; el valor por defecto y `none` desactivan el razonamiento, mientras que los demás valores usan un esfuerzo compatible con el modelo. Anulable de forma remota. |
| `ui.remember_tool_approvals` | `boolean` | `yes` | `user` | Muestra las opciones Permitir siempre por herramienta. También CROK_REMEMBER_TOOL_APPROVALS. |
| `ui.render_mermaid` | `auto / on / off` | `yes` | `user` | Cómo se muestran los bloques mermaid: fila clicable para abrir o código fuente sin procesar. |
| `ui.screen_mode` | `fullscreen / minimal` | `yes` | `user` | Modo de renderizado por defecto de `crok` a secas. Requiere reinicio. |
| `ui.scroll_lines` | `integer` | `yes` | `user` | Líneas por paso de desplazamiento (1–10). También CROK_SCROLL_LINES. |
| `ui.scroll_mode` | `auto / wheel / trackpad` | `yes` | `user` | Clasificación de la entrada de desplazamiento. También CROK_SCROLL_MODE. |
| `ui.scroll_speed` | `integer` | `yes` | `user` | Multiplicador de velocidad de desplazamiento del ratón/trackpad (1–100). También CROK_SCROLL_SPEED. |
| `ui.show_thinking_blocks` | `boolean` | `yes` | `user` | Muestra los bloques de pensamiento/razonamiento mientras se transmiten. También CROK_SHOW_THINKING_BLOCKS. |
| `ui.show_timeline` | `boolean` | `yes` | `user` | Carril de marcas por turno en lugar de la barra de desplazamiento. |
| `ui.show_timestamps` | `boolean` | `yes` | `user` | Hora del reloj junto a los mensajes. También `/timestamps`. |
| `ui.simple_mode` | `boolean` | `yes` | `user` | Edición del prompt estilo readline cuando es true; teclas vim experimentales en el prompt cuando es false. |
| `ui.status_line.command` | `string` | `yes` | `user` | Script para una línea de estado de tipo `command`. Las campañas eliminan esta ruta; una capa de requirements aún la combina. |
| `ui.status_line.type` | `disabled / command` | `yes` | `user` | Fila de línea de estado opcional sobre la barra de atajos. Desactivada por defecto. Consulta la guía de usuario de la línea de estado. |
| `ui.theme` | `string` | `yes` | `user` | Nombre del tema de color, o `auto`/`system`: oscuro en el terminal, sigue al sistema operativo en Crok Desktop. También `/theme` y CROK_THEME. |
| `ui.ui_theme` | `string` | `yes` | `user` | Alias heredado de `ui.theme`. |
| `ui.vim_mode` | `boolean` | `yes` | `user` | Teclas vim en el historial, no en el prompt. También `/vim-mode`. |
| `ui.voice_capture_mode` | `hold / toggle` | `yes` | `user` | Captura de voz manteniendo pulsado para hablar o pulsando para alternar. |
| `ui.voice_keybind_enabled` | `boolean` | `yes` | `user` | Activa Ctrl+Space / F8 para el dictado por voz. `/voice` sigue funcionando cuando es false. |
| `ui.voice_stt_language` | `string` | `yes` | `user` | Código de idioma de voz a texto o `auto`. Anula `[voice].language` durante la sesión. |
| `ui.yolo` | `boolean` | `pin` | `user` | Aprueba siempre las llamadas a herramientas. Requirements puede fijarlo en false y bloquear `--yolo`. |

### `version_overrides`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `version_overrides` | `array of tables` | `yes` | `user` | Parches de configuración por versión de la CLI aplicados antes de la combinación. Consulta `[[version_overrides]]`. |

### `voice`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `voice.api_base` | `string` | `yes` | `user` | Raíz HTTPS de la API de voz a texto. Sin definir hereda `[endpoints].xai_api_base_url`. |
| `voice.language` | `string` | `yes` | `user` | Código del catálogo de idioma de STT preferido o `auto`. |
| `voice.sample_rate` | `number` | `yes` | `user` | Frecuencia de captura de STT en Hz. |

### `workflows`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `workflows.enabled` | `boolean` | `yes` | `user` | Activa los workflows. |

### `worktree`

| Clave | Tipo / Valores | Requisitos | Gestionado | Detalles |
| --- | --- | --- | --- | --- |
| `worktree.auto_gc` | `table` | `yes` | `user` | Política de recolección automática de basura de worktrees. |

## managed_config.toml

`managed_config.toml` acepta todas las claves de las tablas anteriores. Define valores por defecto de la flota, así que el `config.toml` propio de un desarrollador lo anula. Úsalo para los valores que quieres que la gente pueda ajustar, y `requirements.toml` para los valores que no.

Una excepción a esa regla:

| Clave | Comportamiento |
| --- | --- |
| `features.remote_fetch` | El valor gestionado gana al del desarrollador. |

Crok Build lee primero `/etc/grok/managed_config.toml` y luego `$CROK_HOME/managed_config.toml`, que la consola mantiene sincronizado. Los valores del segundo reemplazan a los del primero.

La columna **Gestionado** de las tablas anteriores es la respuesta por clave: `fleet` significa que prevalece el valor de la flota, `user` significa que gana el archivo del usuario, `—` significa que este archivo se ignora.

## requirements.toml

`requirements.toml` es un archivo impuesto por el administrador. Ubicaciones: `$CROK_HOME/requirements.toml` (caché firmada), luego `/etc/grok/requirements.toml`, luego el MDM de macOS `ai.x.grok`. La columna **Requisitos** de las tablas de `config.toml` lista todas las claves de `config.toml` que acepta este archivo (`pin` o `yes`). Las claves omitidas quedan sin restricción.

Estas claves existen solo en `requirements.toml`:

| Clave | Tipo / Valores | Por defecto | Detalles |
| --- | --- | --- | --- |
| `fail_closed` | `boolean` | `false` | Se niega a iniciar cuando no se pueden aplicar los requirements firmados o version_overrides; por defecto false. |
| `features.image_edit` | `boolean` | — | Fija la disponibilidad de image_edit. Solo en requirements; una entrada en el archivo del usuario no se reconoce y, sin definir, se deja el valor por defecto configurado de forma remota. |
| `ui.disable_bypass_permissions_mode` | `boolean` | — | Bloquea desactivado el modo de aprobar siempre. El bloqueo solo se aplica desde una capa de requirements; true en los archivos de usuario o gestionados se ignora. |

Los pins de política como `allow_managed_hooks_only` (consulta [Hooks](10-hooks.md#allow-only-managed-hooks)) y las listas de MCP y de marketplace (consulta [Plugins](09-plugins.md#restrict-which-mcp-servers-can-run)) se aceptan tanto en `requirements.toml` como en `managed_config.toml` y solo endurecen.

Las tablas `[[hooks.<Event>]]` se aceptan en todos los archivos de configuración. Los hooks de la caché de requirements firmada y de los archivos de `/etc/grok` propiedad de root se imponen; consulta [Hooks](10-hooks.md#enforced-hooks).

## Qué ocurre cuando se rechaza un ajuste

| Situación | Qué hace Crok Build |
| --- | --- |
| Un desarrollador define una clave que fijaste | Se aplica el valor fijado. `crok inspect` lista el archivo de requirements que contribuyó. |
| Un desarrollador define una clave que distribuiste en `managed_config.toml` | Se aplica su valor, salvo `features.remote_fetch`. Fija la clave en su lugar si debe mantenerse. |
| Falta `requirements.toml` o su firma no se verifica | Los pins no se aplican y Crok Build se inicia sin ellos. Define `fail_closed = true` para que se niegue a iniciar. |
| Una clave fijada nombra un valor que esta versión no reconoce | La clave se ignora y el resto del archivo se sigue aplicando. |

## Comprobar qué está en vigor

Ejecuta `crok inspect` en la máquina del desarrollador. Lista todos los archivos de configuración que contribuyeron, incluidas las capas de requirements y gestionadas, de modo que una política que no se aplica se ve con un solo comando.
