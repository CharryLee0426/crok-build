# Agent mode (ACP) et intégration IDE

L'agent mode exécute Crok comme un serveur de longue durée avec lequel les clients dialoguent via [ACP](https://agentclientprotocol.com) (JSON-RPC). Utilisez-le depuis des IDE, des SDK, des harnais d'évaluation et des applications personnalisées. Pour une invite ponctuelle qui affiche son résultat puis se termine, utilisez plutôt `crok -p` ([mode headless](14-headless-mode.md)).

---

## Automatisation et SDK

Pour les scripts, la CI, les évaluations et les serveurs d'agent, démarrez avec always-approve afin que les outils s'exécutent sans demande d'autorisation interactive. Les règles de refus et les hooks continuent de s'appliquer.

```bash
# stdio (local process / many SDKs)
crok agent --always-approve stdio

# WebSocket server
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

Vous pouvez aussi activer always-approve par session dans `session/new` :

```json
{
  "cwd": "/path/to/project",
  "mcpServers": [],
  "_meta": { "yoloMode": true }
}
```

Les utilisateurs interactifs du TUI laissent généralement le mode ask par défaut (ou utilisent auto). Voir [Autorisations et sécurité](22-permissions-and-safety.md).

---

## Qu'est-ce que l'ACP ?

L'[Agent Client Protocol (ACP)](https://agentclientprotocol.com) définit la façon dont les clients dialoguent avec les agents de code via JSON-RPC. Avec Crok, il couvre :

- Les sessions (création, chargement, reprise)
- Les invites et les réponses en streaming
- Les mises à jour des appels d'outils
- Les flux de raisonnement / de pensée
- Les demandes d'autorisation quand la session n'est pas en always-approve

---

## Transport stdio

stdio est le chemin d'intégration locale le plus courant. L'agent parle JSON-RPC sur stdin et stdout :

```bash
crok agent --always-approve stdio
```

Clients typiques : extensions d'IDE (Zed, Neovim, Emacs), outils personnalisés et SDK ACP.

### Options

Les options de l'agent s'appliquent à tous les transports (`stdio`, `serve`, `headless`, `leader`). Elles se placent après `agent` et avant le nom du mode. Les options propres à un mode se placent après le mode (par exemple `serve --bind`).

```bash
crok agent --always-approve --model grok-4.6 stdio
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

| Option | Description |
| ---- | ----------- |
| `-m, --model <MODEL>` | ID du modèle (par exemple `grok-4.6`). |
| `--always-approve` | Exécuter sans demande interactive d'autorisation des outils. Alias : `--yolo`. |
| `--reauth` | S'authentifier avant le démarrage de l'agent. |
| `--agent-profile <PATH>` | Charger un profil d'agent depuis un fichier. |
| `--leader` / `--no-leader` | Se connecter à un processus leader partagé, ou forcer un agent local. Quand un profil de sandbox autre que `off` est demandé, le mode leader est refusé afin que les outils restent dans le processus (voir [Sandbox Mode](18-sandbox.md)). |

---

## Mode serveur

```bash
crok agent --always-approve serve --bind 127.0.0.1:2419 --secret <token>
```

Les clients se connectent par WebSocket et s'authentifient avec le jeton secret. Si vous omettez `--secret`, l'agent affiche un jeton généré au démarrage, ou définissez `CROK_AGENT_SECRET`. Le processus conserve son état d'une reconnexion de client à l'autre. Les autorisations sont les mêmes que pour les autres points d'entrée ; voir [Autorisations et sécurité](22-permissions-and-safety.md).

C'est un serveur que vous exécutez vous-même — les sandboxes cloud hébergées de Crok n'exécutent pas `crok agent serve`.

---

## Relais WebSocket

Pour joindre l'agent via Internet, connectez l'agent à un relais et dirigez les navigateurs vers le même relais :

```bash
crok agent --always-approve headless --grok-ws-url wss://your-relay.example.com/ws
```

---

## Notions de base du protocole ACP

La communication suit le format JSON-RPC 2.0. Cycle de vie typique d'une session :

1. **Initialiser** -- le client envoie `initialize` avec ses capacités
2. **Créer la session** -- le client envoie `session/new` avec le répertoire de travail
3. **Envoyer des invites** -- le client envoie `session/prompt` avec les messages de l'utilisateur
4. **Recevoir les mises à jour** -- l'agent envoie des notifications `session/update` avec le contenu en streaming
5. **Gérer les autorisations** -- l'agent peut demander l'approbation d'exécuter un outil (ou autoriser ou refuser selon le mode d'autorisation)

### Architecture

```
+------------------------------------------+
|           ACP Client                     |
|  (IDE, Editor, Custom Application)       |
+-------------------+----------------------+
                    | JSON-RPC over stdio
+-------------------v----------------------+
|           crok agent stdio               |
|                                          |
|  +---------+  +---------+  +---------+   |
|  | Session |  |  Tools  |  |   MCP   |   |
|  | Manager |  | Registry|  | Servers |   |
|  +---------+  +---------+  +---------+   |
+------------------------------------------+
```

---

## Mises à jour en streaming

L'ACP diffuse des événements structurés. Chaque notification `session/update` porte un champ `sessionUpdate` qui identifie le type de mise à jour :

| Valeur de `sessionUpdate` | Description                                            |
| --------------------- | ----------------------------------------------------- |
| `agent_message_chunk` | Un fragment du texte de réponse de l'agent.           |
| `agent_thought_chunk` | Un fragment du raisonnement interne de l'agent.       |
| `tool_call`           | Un nouvel appel d'outil (titre, nature, statut, entrée). |
| `tool_call_update`    | Une mise à jour de statut ou de résultat pour un appel d'outil en cours. |
| `plan`                | Le plan d'exécution de l'agent.                       |

Chaque mise à jour nomme son type, de sorte qu'un client peut afficher des panneaux distincts pour le raisonnement, les appels d'outils et le texte de réponse.

---

## Méthodes d'extension

Au-delà du protocole ACP de base, Crok définit des méthodes d'extension sous le préfixe `x.ai/` pour des fonctionnalités que le protocole de base n'offre pas. Elles couvrent :

| Catégorie                  | Préfixe              | Exemples                                         |
| -------------------------- | -------------------- | ------------------------------------------------ |
| **Système de fichiers**    | `x.ai/fs/*`          | `list`, `exists`, `read_file`, `write_file`      |
| **Git**                    | `x.ai/git/*`         | `status`, `stage`, `commit`, `diffs`, `discard`  |
| **Git Worktree**           | `x.ai/git/worktree/*`| `create`, `remove`, `apply`, `list`, `gc`        |
| **Recherche**              | `x.ai/search/*`      | `fuzzy/open`, `fuzzy/change`, `content`          |
| **Terminal**               | `x.ai/terminal/*`    | `create`, `kill`, `output`, `wait_for_exit`      |
| **Gestion des sessions**   | `x.ai/session/*`     | `fork`, `resolve_local_for_worktree_resume`      |
| **Conversation et historique** | `x.ai/*`         | `prompt_history`, `rewind/*`, `compact_conversation` |
| **Authentification**       | `x.ai/auth/*`        | `get_url`, `submit_code`                         |
| **Feedback et télémétrie** | `x.ai/*`             | `feedback`, `telemetry/*`                        |

Les tableaux ci-dessus présentent des méthodes représentatives de chaque catégorie. L'ensemble `x.ai/*` est propre à ce harnais et peut s'étendre au fil des versions : considérez-le comme non exhaustif et découvrez les méthodes disponibles à partir de la réponse `initialize` de l'agent.

### Notifications (de l'agent vers le client)

L'agent envoie des notifications push aux clients pour les mises à jour en temps réel :

| Notification               | Description                          |
| -------------------------- | ------------------------------------ |
| `x.ai/search/fuzzy/status` | Mise à jour des résultats de la recherche floue |
| `x.ai/git/worktree/status` | Progression de la création du worktree |
| `x.ai/fs_notify`           | Notification de modification du système de fichiers |
| `x.ai/fs/index`            | Mise à jour complète de l'index des fichiers |
| `x.ai/fs/index/delta`      | Mise à jour incrémentale de l'index des fichiers |
| `x.ai/session_notification`| Mises à jour propres à la session (revue de diff, état des nouvelles tentatives, compactage automatique) |
| `x.ai/session/update`      | Mise à jour de la session (appels d'outils, contenu) |

---

## Options de configuration de session

Les réponses de `session/new` et `session/load` incluent une liste typée `configOptions` (ACP standard, et non une extension `x.ai/`). Modifiez une option active avec `session/set_config_option`.

| `configId` | Catégorie | Effet |
|------------|----------|--------|
| `model` | `model` | Change le modèle de la session (`allowed_models`, routage de la passerelle de chat). La valeur doit être un identifiant de type chaîne. |
| `reasoning_effort` | `thought_level` | Applique l'effort au modèle actuel sans changer de modèle (sans réécriture de l'invite, sans contrôle `allowed_models`). La valeur doit être un identifiant de type chaîne (`minimal`, `low`, `medium`, `high`, `xhigh`). Ignorée avec un avertissement quand le modèle n'annonce pas `supportsReasoningEffort`. |

```json
{
  "sessionId": "…",
  "configId": "reasoning_effort",
  "value": { "value": "high" }
}
```

La réponse est la liste d'options **complète et mise à jour**. Une notification de session `config_option_update` la reflète vers chaque client abonné. En mode leader, le proxy surveille `configId: model` pour que le `default_model` de chaque client reste synchronisé. Les valeurs booléennes sont rejetées ; l'exposition d'options booléennes n'est pas encore implémentée.

---

## Options `_meta` de session

Champs facultatifs de `session/new` :

| Champ | Description |
| ----- | ----------- |
| `rules` | Règles supplémentaires ajoutées à la fin de l'invite système. |
| `systemPromptOverride` | Invite système de remplacement. |
| `agentProfile` | Nom de profil d'agent ou objet JSON. |
| `yoloMode` | Si `true`, always-approve pour cette session. |
| `autoMode` | Si `true`, mode d'autorisation auto pour cette session. Supplanté quand always-approve est déjà activé. |

```json
{
  "cwd": "/path/to/project",
  "mcpServers": [],
  "_meta": { "yoloMode": true }
}
```

---

## SDK ACP

Des bibliothèques SDK officielles sont disponibles pour plusieurs langages :

| Langage    | Paquet                                                                                   |
| ---------- | ---------------------------------------------------------------------------------------- |
| TypeScript | [`@agentclientprotocol/sdk`](https://www.npmjs.com/package/@agentclientprotocol/sdk)     |
| Rust       | [`agent-client-protocol`](https://crates.io/crates/agent-client-protocol)                |
| Python     | [`agent-client-protocol-python`](https://github.com/PsiACE/agent-client-protocol-python) |
| Go         | [`acp-go-sdk`](https://github.com/coder/acp-go-sdk)                                     |
| Kotlin     | [`acp`](https://github.com/agentclientprotocol/kotlin-sdk)                               |

---

## Clients compatibles

| Client                                                   | Statut      |
| -------------------------------------------------------- | ----------- |
| [Zed](https://zed.dev/docs/ai/external-agents)           | Pris en charge |
| [Neovim](https://neovim.io) (CodeCompanion, avante.nvim) | Pris en charge |
| [Emacs](https://github.com/xenodium/agent-shell)         | Pris en charge |
| [marimo notebook](https://github.com/marimo-team/marimo) | Pris en charge |
| JetBrains                                                | Bientôt disponible |

---

## Exemple d'intégration : un client ACP en TypeScript

```typescript
import { spawn, ChildProcess } from "child_process";
import * as readline from "readline";

class CrokACPChat {
  private proc!: ChildProcess;
  private sessionId!: string;
  private rl!: readline.Interface;

  constructor(private cwd = ".") {}

  async init() {
    this.proc = spawn("crok", ["agent", "--always-approve", "stdio"]);
    this.rl = readline.createInterface({ input: this.proc.stdout! });

    await this.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: true, writeTextFile: true },
        terminal: true,
      },
    });

    const { sessionId } = await this.request("session/new", {
      cwd: this.cwd,
      mcpServers: [],
      _meta: { yoloMode: true },
    });
    this.sessionId = sessionId;
    return this;
  }

  private async request(method: string, params: any): Promise<any> {
    return new Promise((resolve) => {
      const msg = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
      this.proc.stdin!.write(msg + "\n");

      this.rl.once("line", (line) => {
        resolve(JSON.parse(line).result || {});
      });
    });
  }

  async *streamPrompt(text: string) {
    const msg = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "session/prompt",
      params: {
        sessionId: this.sessionId,
        prompt: [{ type: "text", text }],
      },
    });
    this.proc.stdin!.write(msg + "\n");

    for await (const line of this.rl) {
      const data = JSON.parse(line);

      if (data.method === "session/update") {
        const update = data.params.update;
        yield update; // { sessionUpdate, content, title, ... }
      } else if (data.result) {
        break; // Final response
      }
    }
  }
}

// Usage
const client = await new CrokACPChat(".").init();

for await (const update of client.streamPrompt("List the files in this project")) {
  switch (update.sessionUpdate) {
    case "agent_message_chunk":
      process.stdout.write(update.content?.text || "");
      break;
    case "agent_thought_chunk":
      console.log(`\n[Thinking: ${update.content?.text}]`);
      break;
    case "tool_call":
      console.log(`\n[Tool: ${update.title}]`);
      break;
  }
}
```

---

## Ressources

- [Spécification ACP](https://agentclientprotocol.com/protocol/prompt-turn)
- [Introduction au protocole](https://agentclientprotocol.com/overview/introduction)
