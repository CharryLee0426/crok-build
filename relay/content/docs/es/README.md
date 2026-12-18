# Guía de usuario de Crok Build

Aprende a instalar, configurar y ampliar Crok Build, un asistente de programación con IA para la terminal.

---

## Nivel 1: documentación esencial

Empieza aquí. Estas guías cubren lo que necesitas el primer día.

| # | Documento | Descripción |
|---|----------|-------------|
| 1 | [Primeros pasos](01-getting-started.md) | Instalación, primer inicio, autenticación, interacción básica y conceptos clave |
| 2 | [Autenticación](02-authentication.md) | OpenAI Codex, OpenRouter, API de Claude, DeepSeek, Meta Model API y GLM Coding Plan |
| 3 | [Atajos de teclado](03-keyboard-shortcuts.md) | Referencia de todos los atajos de teclado y acciones del ratón en la TUI |
| 4 | [Comandos de barra](04-slash-commands.md) | Todos los comandos `/`, incluidos los objetivos, la investigación profunda y la gestión de ejecuciones de workflows |
| 5 | [Configuración](05-configuration.md) | `config.toml`, `pager.toml`, variables de entorno y ubicaciones de archivos |

---

## Nivel 2: documentación de funciones principales

Personaliza y amplía Crok Build.

| # | Documento | Descripción |
|---|----------|-------------|
| 6 | [Temas y apariencia](06-theming.md) | Temas, el comando `/theme`, `pager.toml` y la detección de compatibilidad de color |
| 7 | [Servidores MCP](07-mcp-servers.md) | Integraciones de herramientas externas mediante el Model Context Protocol |
| 8 | [Skills](08-skills.md) | Paquetes de prompts reutilizables en el formato SKILL.md |
| 9 | [Plugins](09-plugins.md) | Empaqueta y comparte skills, comandos, agentes, hooks y servidores MCP; instala desde marketplaces, crea los tuyos y gobiérnalos (controles de la organización) |
| 10 | [Hooks](10-hooks.md) | Scripts del ciclo de vida y callbacks HTTP para los eventos previos y posteriores al uso de herramientas |
| 11 | [Modelos personalizados](11-custom-models.md) | Trae tu propia clave, Ollama y endpoints compatibles con OpenAI |
| 12 | [Reglas del proyecto (AGENTS.md)](12-project-rules.md) | Instrucciones de AGENTS.md por directorio y su precedencia |
| 13 | [Memoria](13-memory.md) | Persistencia del conocimiento entre sesiones con `/flush`, `/dream` y búsqueda híbrida |

---

## Nivel 3: documentación de uso avanzado

Automatiza, crea scripts e integra Crok Build con otros sistemas.

| # | Documento | Descripción |
|---|----------|-------------|
| 14 | [Modo sin interfaz y scripts](14-headless-mode.md) | `crok -p`, formatos de salida, integración con CI/CD y tuberías |
| 15 | [Modo agente e integración con IDE](15-agent-mode.md) | Transporte stdio de ACP, relé WebSocket e integración con SDK |
| 16 | [Subagentes y personas](16-subagents.md) | Sesiones hijas en paralelo, tipos de agente, personas y modos de capacidad |
| 17 | [Gestión de sesiones](17-sessions.md) | Guardar, cargar, reanudar, rebobinar, compactar y el formato de persistencia de sesiones |
| 18 | [Modo sandbox](18-sandbox.md) | Perfiles de aislamiento de sistema de archivos y red a nivel de sistema operativo |
| 19 | [Modo plan](19-plan-mode.md) | Planificación estructurada, ediciones del archivo de plan y aprobación antes de programar |
| 20 | [Tareas en segundo plano y monitorización](20-background-tasks.md) | `background: true`, `/loop`, `monitor` y `Ctrl+B` para enviar a segundo plano |
| 21 | [Compatibilidad de terminales y solución de problemas](21-terminal-support.md) | tmux, SSH, truecolor, portapapeles y OSC 52 |
| 22 | [Permisos y seguridad](22-permissions-and-safety.md) | Modos (always-approve, auto, ask), reglas, coincidencia, hooks y ejemplos |
| 23 | [Panel de agentes](23-dashboard.md) | Vista general central de las sesiones locales y los forks |
| 24 | [Monitorización del uso (OpenTelemetry externo)](24-monitoring-usage.md) | Exportación OTEL del cliente |
| 25 | [Línea de estado](25-status-line.md) | La fila de estado inferior: segmentos integrados, scripts de comando y el contrato JSON de stdin |
| 26 | [Referencia de configuración](26-config-reference.md) | Lista de campos de `config.toml`, `managed_config.toml` y `requirements.toml` |
| 27 | [Explorador de trazas de agentes](27-agent-traces.md) | Inspecciona eventos, herramientas, uso y contexto del agente en la terminal o en un informe HTML sin conexión |
| 27b | [crok clone](27-grok-clone.md) | Clon de Grove de profundidad 1, `--full-history` y comandos seguros para profundizar o cambiar |
| 28 | [Navegador y uso del ordenador](28-browser-and-computer-use.md) | Deja que Crok trabaje en páginas web y use el ratón y el teclado, con cualquier proveedor de modelos |
| 29 | [Uso del teléfono](29-phone-use.md) | Deja que Crok use tu iPhone (mediante iPhone Mirroring) o tu teléfono Android (por adb), con cualquier proveedor de modelos |
| 30 | [Control remoto](30-remote-control.md) | Sigue y dirige las sesiones de este ordenador desde la app de teléfono de Crok o desde la web |
