# Crok Build Benutzerhandbuch

Erfahren Sie, wie Sie Crok Build, einen terminalbasierten KI-Coding-Assistenten, installieren, konfigurieren und erweitern.

---

## Stufe 1: Grundlegende Benutzerdokumentation

Beginnen Sie hier. Diese Anleitungen decken ab, was Sie am ersten Tag brauchen.

| # | Dokument | Beschreibung |
|---|----------|-------------|
| 1 | [Erste Schritte](01-getting-started.md) | Installation, erster Start, Authentifizierung, grundlegende Bedienung und zentrale Konzepte |
| 2 | [Authentifizierung](02-authentication.md) | OpenAI Codex, OpenRouter, Claude API, DeepSeek, Meta Model API und GLM Coding Plan |
| 3 | [Tastenkürzel](03-keyboard-shortcuts.md) | Referenz für jede Tastenbelegung und Mausaktion in der TUI |
| 4 | [Slash-Befehle](04-slash-commands.md) | Jeder `/`-Befehl, einschließlich Ziele, Deep Research und Verwaltung von Workflow-Läufen |
| 5 | [Konfiguration](05-configuration.md) | `config.toml`, `pager.toml`, Umgebungsvariablen und Dateispeicherorte |

---

## Stufe 2: Dokumentation der Kernfunktionen

Passen Sie Crok Build an und erweitern Sie es.

| # | Dokument | Beschreibung |
|---|----------|-------------|
| 6 | [Themes und Erscheinungsbild](06-theming.md) | Themes, der Befehl `/theme`, `pager.toml` und die Erkennung der Farbunterstützung |
| 7 | [MCP-Server](07-mcp-servers.md) | Anbindung externer Tools über das Model Context Protocol |
| 8 | [Skills](08-skills.md) | Wiederverwendbare Prompt-Pakete im SKILL.md-Format |
| 9 | [Plugins](09-plugins.md) | Skills, Befehle, Agents, Hooks und MCP-Server bündeln und teilen; Marketplaces installieren, erstellen und verwalten (Organisationssteuerung) |
| 10 | [Hooks](10-hooks.md) | Lebenszyklus-Skripte und HTTP-Callbacks für Ereignisse vor und nach der Tool-Nutzung |
| 11 | [Eigene Modelle](11-custom-models.md) | Bring-your-own-key, Ollama und OpenAI-kompatible Endpunkte |
| 12 | [Projektregeln (AGENTS.md)](12-project-rules.md) | AGENTS.md-Anweisungen pro Verzeichnis und ihre Rangfolge |
| 13 | [Memory](13-memory.md) | Sitzungsübergreifende Wissensspeicherung mit `/flush`, `/dream` und hybrider Suche |

---

## Stufe 3: Dokumentation für fortgeschrittene Nutzung

Automatisieren, skripten und integrieren Sie Crok Build mit anderen Systemen.

| # | Dokument | Beschreibung |
|---|----------|-------------|
| 14 | [Headless-Modus und Skripting](14-headless-mode.md) | `crok -p`, Ausgabeformate, CI/CD-Integration und Piping |
| 15 | [Agent-Modus und IDE-Integration](15-agent-mode.md) | ACP-stdio-Transport, WebSocket-Relay und SDK-Integration |
| 16 | [Subagents und Personas](16-subagents.md) | Parallele untergeordnete Sitzungen, Agent-Typen, Personas und Fähigkeitsmodi |
| 17 | [Sitzungsverwaltung](17-sessions.md) | Speichern, Laden, Fortsetzen, Zurückspulen, Verdichten und das Format der Sitzungspersistenz |
| 18 | [Sandbox-Modus](18-sandbox.md) | Isolationsprofile für Dateisystem und Netzwerk auf Betriebssystemebene |
| 19 | [Plan-Modus](19-plan-mode.md) | Strukturierte Planung, Änderungen an der Plandatei und Freigabe vor dem Programmieren |
| 20 | [Hintergrundaufgaben und Überwachung](20-background-tasks.md) | `background: true`, `/loop`, `monitor` und `Ctrl+B` zum Zurückstufen |
| 21 | [Terminal-Unterstützung und Fehlerbehebung](21-terminal-support.md) | tmux, SSH, Truecolor, Zwischenablage und OSC 52 |
| 22 | [Berechtigungen und Sicherheit](22-permissions-and-safety.md) | Modi (always-approve, auto, ask), Regeln, Abgleich, Hooks und Beispiele |
| 23 | [Agent-Dashboard](23-dashboard.md) | Zentrale Übersicht über lokale Sitzungen und Forks |
| 24 | [Nutzungsüberwachung (externes OpenTelemetry)](24-monitoring-usage.md) | OTEL-Export für Kunden |
| 25 | [Statuszeile](25-status-line.md) | Die untere Statuszeile: eingebaute Segmente, Befehlsskripte und der stdin-JSON-Vertrag |
| 26 | [Konfigurationsreferenz](26-config-reference.md) | Feldliste für `config.toml`, `managed_config.toml` und `requirements.toml` |
| 27 | [Agent-Trace-Explorer](27-agent-traces.md) | Agent-Ereignisse, Tools, Nutzung und Kontext im Terminal oder in einem Offline-HTML-Bericht untersuchen |
| 27b | [crok clone](27-grok-clone.md) | Grove-Clone mit Tiefe 1, `--full-history` und sichere Befehle zum Vertiefen und Wechseln |
| 28 | [Browser und Computernutzung](28-browser-and-computer-use.md) | Crok in Webseiten arbeiten und Maus und Tastatur bedienen lassen, mit jedem Modellanbieter |
| 29 | [Telefonnutzung](29-phone-use.md) | Crok Ihr iPhone (über iPhone-Synchronisierung) oder Android-Telefon (über adb) bedienen lassen, mit jedem Modellanbieter |
| 30 | [Fernsteuerung](30-remote-control.md) | Die Sitzungen dieses Computers über die Crok-Telefon-App oder das Web verfolgen und steuern |
