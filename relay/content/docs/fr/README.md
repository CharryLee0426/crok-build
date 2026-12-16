# Guide de l'utilisateur de Crok Build

Apprenez à installer, configurer et étendre Crok Build, un assistant de codage IA en terminal.

---

## Niveau 1 : documents essentiels pour l'utilisateur

Commencez ici. Ces guides couvrent ce dont vous avez besoin dès le premier jour.

| # | Document | Description |
|---|----------|-------------|
| 1 | [Premiers pas](01-getting-started.md) | Installation, premier lancement, authentification, interaction de base et concepts clés |
| 2 | [Authentification](02-authentication.md) | OpenAI Codex, OpenRouter, API Claude, DeepSeek, API Meta Model et GLM Coding Plan |
| 3 | [Raccourcis clavier](03-keyboard-shortcuts.md) | Référence de chaque raccourci clavier et action de souris dans la TUI |
| 4 | [Commandes slash](04-slash-commands.md) | Chaque commande `/`, y compris les objectifs, la recherche approfondie et la gestion des exécutions de workflows |
| 5 | [Configuration](05-configuration.md) | `config.toml`, `pager.toml`, variables d'environnement et emplacements des fichiers |

---

## Niveau 2 : documents sur les fonctionnalités de base

Personnalisez et étendez Crok Build.

| # | Document | Description |
|---|----------|-------------|
| 6 | [Thèmes et apparence](06-theming.md) | Thèmes, la commande `/theme`, `pager.toml` et la détection de la prise en charge des couleurs |
| 7 | [Serveurs MCP](07-mcp-servers.md) | Intégrations d'outils externes via le Model Context Protocol |
| 8 | [Skills](08-skills.md) | Paquets de prompts réutilisables au format SKILL.md |
| 9 | [Plugins](09-plugins.md) | Regroupez et partagez des skills, commandes, agents, hooks et serveurs MCP ; installez depuis des marketplaces, créez-en et gouvernez-en (contrôles de l'organisation) |
| 10 | [Hooks](10-hooks.md) | Scripts de cycle de vie et rappels HTTP pour les événements avant et après l'utilisation d'un outil |
| 11 | [Modèles personnalisés](11-custom-models.md) | Apportez votre propre clé, Ollama et endpoints compatibles OpenAI |
| 12 | [Règles de projet (AGENTS.md)](12-project-rules.md) | Instructions AGENTS.md par répertoire et leur priorité |
| 13 | [Mémoire](13-memory.md) | Persistance des connaissances entre sessions avec `/flush`, `/dream` et la recherche hybride |

---

## Niveau 3 : documents sur l'usage avancé

Automatisez, scriptez et intégrez Crok Build à d'autres systèmes.

| # | Document | Description |
|---|----------|-------------|
| 14 | [Mode headless et scripting](14-headless-mode.md) | `crok -p`, formats de sortie, intégration CI/CD et pipes |
| 15 | [Mode agent et intégration IDE](15-agent-mode.md) | Transport stdio ACP, relais WebSocket et intégration SDK |
| 16 | [Sous-agents et personas](16-subagents.md) | Sessions enfants en parallèle, types d'agents, personas et modes de capacité |
| 17 | [Gestion des sessions](17-sessions.md) | Enregistrer, charger, reprendre, revenir en arrière, compacter, et le format de persistance des sessions |
| 18 | [Mode sandbox](18-sandbox.md) | Profils d'isolation du système de fichiers et du réseau au niveau de l'OS |
| 19 | [Mode plan](19-plan-mode.md) | Planification structurée, modifications du fichier de plan et approbation avant le codage |
| 20 | [Tâches d'arrière-plan et surveillance](20-background-tasks.md) | `background: true`, `/loop`, `monitor` et `Ctrl+B` pour rétrograder |
| 21 | [Prise en charge des terminaux et dépannage](21-terminal-support.md) | tmux, SSH, truecolor, presse-papiers et OSC 52 |
| 22 | [Permissions et sécurité](22-permissions-and-safety.md) | Modes (always-approve, auto, ask), règles, correspondance, hooks et exemples |
| 23 | [Dashboard des agents](23-dashboard.md) | Vue d'ensemble centrale des sessions locales et des forks |
| 24 | [Surveiller l'utilisation (OpenTelemetry externe)](24-monitoring-usage.md) | Export OTEL client |
| 25 | [Ligne d'état](25-status-line.md) | La ligne d'état du bas : segments intégrés, scripts de commande et contrat JSON sur stdin |
| 26 | [Référence de configuration](26-config-reference.md) | Liste des champs de `config.toml`, `managed_config.toml` et `requirements.toml` |
| 27 | [Explorateur de traces d'agent](27-agent-traces.md) | Inspecter les événements, outils, l'utilisation et le contexte de l'agent dans le terminal ou dans un rapport HTML hors ligne |
| 27b | [crok clone](27-grok-clone.md) | Clone Grove de profondeur 1, `--full-history` et commandes sûres d'approfondissement et de changement |
| 28 | [Utilisation du navigateur et de l'ordinateur](28-browser-and-computer-use.md) | Laissez Crok travailler dans des pages web et utiliser la souris et le clavier, avec n'importe quel fournisseur de modèles |
| 29 | [Utilisation du téléphone](29-phone-use.md) | Laissez Crok utiliser votre iPhone (via la Recopie de l'iPhone) ou votre téléphone Android (via adb), avec n'importe quel fournisseur de modèles |
| 30 | [Contrôle à distance](30-remote-control.md) | Suivez et pilotez les sessions de cet ordinateur depuis l'app téléphone Crok ou le web |
