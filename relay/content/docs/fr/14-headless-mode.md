# Mode headless et scripts

Le mode headless exécute Crok de façon non interactive depuis la ligne de commande. Il accepte une seule invite, l'exécute avec un accès complet aux outils et renvoie le résultat. Utilisez-le pour automatiser des tâches, scripter des workflows, construire des intégrations et analyser la sortie par programme.

---

## Utilisation de base

Passer une invite de façon non interactive déclenche le mode headless. La manière la plus courante est l'option `-p` (abréviation de `--single`) ; `--prompt-json` et `--prompt-file` le déclenchent aussi :

```bash
crok -p "Your prompt here"
```

Crok traite l'invite, exécute les outils nécessaires et affiche le résultat sur stdout. Le processus se termine quand la réponse est complète.

---

## Options de ligne de commande

| Option                  | Description                                           |
| ----------------------- | ----------------------------------------------------- |
| `-p, --single <PROMPT>` | L'invite à envoyer (ou utilisez `--prompt-json` / `--prompt-file`) |
| `-m, --model <MODEL>`   | Modèle à utiliser (par ex. `grok-4.6`)       |
| `-s, --session-id <ID>` | Crée une **nouvelle** session avec cet **UUID** (erreur si l'UUID est invalide ou déjà utilisé dans le répertoire de sessions cible ; ne reprend pas, utilisez `-r`/`-c`) |
| `--fork-session`        | Avec `-r`/`-c`, bifurque vers un nouvel ID de session au lieu d'ajouter à l'original |
| `-r, --resume <ID_OR_TITLE>` | Reprend une session existante par ID, ou par titre pour le répertoire courant, sans tenir compte de la casse (une seule correspondance renommée manuellement l'emporte parmi les doublons ; les doublons restants provoquent une erreur avec leurs ID ; les valeurs en forme d'UUID suivent toujours le chemin de l'ID ; les scripts devraient préférer les ID) |
| `-c, --continue`        | Continue la session la plus récente du répertoire courant |
| `--cwd <PATH>`          | Définit le répertoire de travail                      |
| `--output-format <FMT>` | Format de sortie : `plain`, `json`, `streaming-json`, `streaming-messages-json` |
| `--include-partial-messages` | Émet les deltas bruts `stream_event`. N'affecte que `--output-format streaming-messages-json` ; ignoré (avec un avertissement) sinon. |
| `--yolo`                | Approuve automatiquement toutes les exécutions d'outils |
| `--rules <TEXT>`        | Règles personnalisées pour l'invite système           |
| `--tools <TOOLS>`       | Liste d'autorisation des outils intégrés (séparés par des virgules). Les méta-outils MCP restent disponibles sauf s'ils sont refusés. Headless uniquement. |
| `--disallowed-tools <TOOLS>` | Liste de refus des outils intégrés à retirer (séparés par des virgules). Prend en charge les entrées `Agent`. Headless uniquement. |
| `--max-turns <N>`       | Nombre maximal de tours agentiques avant l'arrêt. Headless uniquement. |
| `--reasoning-effort` / `--effort <LEVEL>` | Effort de raisonnement pour les modèles à raisonnement. Niveaux canoniques : `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max` (chacun est un palier distinct ; un modèle n'accepte que les niveaux annoncés par son menu). Accepte aussi les identifiants d'options du menu propres à chaque modèle (par ex. `deep` → valeur transmise correspondante), comme `/effort`. Fonctionne dans le TUI et en headless. |
| `--permission-mode <MODE>` | Mode d'autorisation. `bypassPermissions` active always-approve (voir [Autorisations et sécurité](22-permissions-and-safety.md#permission-modes)) ; pour un refus par défaut, utilisez `defaultMode` dans `.claude/settings.json`. |
| `--allow <RULE>`        | Règle d'autorisation avec motifs glob (répétable). Fonctionne dans le TUI et en headless. |
| `--deny <RULE>`         | Règle de refus avec motifs glob (répétable). Fonctionne dans le TUI et en headless. |
| `--prompt-json <JSON>`  | Invite sous forme de blocs de contenu JSON            |
| `--prompt-file <PATH>`  | Invite lue depuis un fichier                          |
| `--verbatim`            | Envoie l'invite exactement telle quelle               |
| `--no-auto-update`      | Désactive les vérifications de mise à jour pour cette session |
| `--sandbox <PROFILE>`   | Profil de sandbox pour l'accès au système de fichiers et au réseau |

> **Remarque :** `--tools`, `--disallowed-tools`, `--max-turns` et `--agents` sont des options réservées au mode headless. Utilisées dans le TUI interactif, un avertissement s'affiche et l'option est ignorée. `--reasoning-effort`/`--effort`, `--permission-mode`, `--allow` et `--deny` fonctionnent dans les deux modes. Pour d'autres options (agents et worktrees), voir [Options headless supplémentaires](#additional-headless-flags).

### Filtrage des outils

Utilisez `--tools` pour restreindre l'agent à un ensemble explicite d'outils (liste d'autorisation), ou `--disallowed-tools` pour retirer des outils précis de l'ensemble par défaut (liste de refus). Les deux acceptent des noms d'outils séparés par des virgules.

Les noms d'outils sont des ID d'outils internes (par ex. l'outil shell est `run_terminal_cmd`, et non `bash`).

```bash
# Only allow read-only tools
crok -p "Explain this codebase" --tools "read_file,grep,list_dir"

# Remove web access and file editing
crok -p "Review this code" --disallowed-tools "web_search,web_fetch,search_replace"

# Remove shell access
crok -p "Review this code" --disallowed-tools "run_terminal_cmd"
```

`--disallowed-tools` prend aussi en charge des entrées spéciales `Agent` pour contrôler la création de sous-agents :

| Entrée                 | Effet                                   |
| ---------------------- | --------------------------------------- |
| `Agent`                | Bloque toute création de sous-agent     |
| `Agent(explore)`       | Bloque uniquement le type de sous-agent `explore` |
| `Agent(explore, plan)` | Bloque plusieurs types précis           |

```bash
# Prevent the agent from spawning any subagents
crok -p "Fix this bug" --disallowed-tools "Agent"

# Block only the explore subagent
crok -p "Refactor this module" --disallowed-tools "Agent(explore)"
```

`--tools` préserve la politique d'injection du profil d'agent sélectionné : les profils standard injectent les outils facultatifs activés avant d'appliquer la liste d'autorisation, tandis que les profils organisés restent stricts. L'ensemble d'outils final conserve les outils demandés ainsi que les méta-outils MCP toujours actifs. Quand les deux options sont présentes, `--disallowed-tools` l'emporte.

### Règles d'autorisation (`--allow` / `--deny`)

Les règles d'autorisation contrôlent si des invocations d'outils précises sont approuvées automatiquement, refusées ou soumises à confirmation de l'utilisateur. Contrairement à `--disallowed-tools` (qui retire entièrement des outils), les règles d'autorisation laissent les outils disponibles mais encadrent leur exécution.

Les règles utilisent la syntaxe `ToolPrefix(glob_pattern)` :

| Préfixe       | Ce qu'il contrôle                  |
| ------------- | ---------------------------------- |
| `Bash(...)`   | Exécution de commandes shell       |
| `Edit(...)`   | Modification de fichiers (glob de chemin) |
| `Write(...)`  | Écriture de fichiers (glob de chemin) |
| `Read(...)`   | Lecture de fichiers (glob de chemin) |
| `Grep(...)`   | Opérations de recherche (glob de chemin) |
| `WebFetch(...)` | Récupération d'URL (glob ou `domain:host`) |
| `MCPTool(...)` | Invocations d'outils MCP          |

Pour les règles de chemin (`Read`, `Edit`, `Write`, `Grep`), `*` est un joker à un seul niveau et `**` est récursif. Pour les règles `Bash`, `*` correspond à n'importe quels caractères, espaces compris. Un préfixe seul sans parenthèses correspond à toutes les invocations de ce type, et `Bash(cmd:*)` équivaut à une correspondance de préfixe sur `cmd`. Voir [22-permissions-and-safety.md](22-permissions-and-safety.md#rule-matching-reference) pour la sémantique complète de correspondance.

```bash
# Deny shell commands matching "rm*"
crok -p "Clean up this project" --deny "Bash(rm*)"

# Allow npm commands, deny sudo
crok -p "Set up the project" --allow "Bash(npm*)" --deny "Bash(sudo*)"

# Allow all bash commands (auto-approve without prompting)
crok -p "Build the project" --allow "Bash"
```

`--allow` et `--deny` peuvent être répétés. Les règles de refus l'emportent sur les règles d'autorisation.

---

## Formats de sortie

Le mode headless prend en charge quatre formats de sortie, sélectionnés avec `--output-format`.

### plain (par défaut)

Texte lisible par un humain, adapté à un affichage direct ou à un tube :

```
Here's a summary of the codebase...
```

### json

Un seul objet JSON émis une fois la réponse terminée : texte de la réponse,
raison d'arrêt, ID de session, ID de requête (plus `thought` quand du raisonnement est présent).
Quand l'invite a atteint le modèle, le même objet porte aussi les champs de consommation
(`usage`, `num_turns`, `modelUsage`, coût). `stopReason` est le jeton ACP/Messages
en snake_case (`end_turn`, `max_tokens`, …).

```json
{
  "text": "Here's a summary of the codebase...",
  "stopReason": "end_turn",
  "sessionId": "abc123",
  "requestId": "xyz789",
  "num_turns": 7,
  "usage": {
    "input_tokens": 7210,
    "cache_read_input_tokens": 41000,
    "cache_creation_input_tokens": 0,
    "output_tokens": 1893,
    "reasoning_tokens": 412,
    "total_tokens": 50103
  },
  "modelUsage": {
    "grok-4.6": {
      "inputTokens": 7210,
      "outputTokens": 1893,
      "cacheReadInputTokens": 41000,
      "modelCalls": 7,
      "costUSD": 0.01268905
    }
  },
  "total_cost_usd": 0.01268905,
  "total_cost_usd_ticks": 126890500
}
```

Notes d'utilisation :

- `usage` additionne les tokens de l'invite, y compris les sous-agents terminés
  avant la fin du tour (également sous leurs propres clés `modelUsage`). Le compactage et
  les autres appels de modèles annexes sont exclus.
- **Politique des champs de tokens (résultat headless / `end` / consommation en cas d'erreur) :**
  - `usage.input_tokens` et `modelUsage.*.inputTokens` ne comptent **que les tokens non mis en cache**.
  - `cache_read_input_tokens` / `cacheReadInputTokens` sont les succès de cache.
  - `total_tokens` est l'entrée complète + la sortie (inclut les deux catégories de cache) :
    `total_tokens = input_tokens + cache_read_input_tokens + cache_creation_input_tokens + output_tokens`.
  - `_meta.usage.inputTokens` d'ACP (PromptUsage) reste la somme **complète** de
    l'invite ; seul le projecteur headless soustrait le cache. Préférez les champs
    headless pour l'automatisation des dépenses.
- `num_turns` compte les tours de modèle de l'agent principal enregistrés dans le registre de l'invite
  (tours de la boucle d'outils qui ont signalé une consommation). Les appels d'échantillonnage des sous-agents
  ne l'augmentent pas. Les nombres d'appels par modèle (sous-agents compris) restent dans
  `modelUsage.*.modelCalls`. C'est la même famille de compteurs que `--max-turns`,
  sans garantie d'égalité exacte quand des tours n'ont pas de consommation ou atteignent des verrous.
- `total_cost_usd` n'apparaît que lorsque le serveur a signalé un coût **complet**.
  Son absence signifie non signalé ou incomplet, jamais gratuit. Le coût est estampillé pour
  le trafic par clé d'API aujourd'hui ; les chemins pool/OAuth l'omettent souvent tant que le serveur
  n'estampille pas le coût. Quand certains appels n'avaient pas de coût, `cost_is_partial` vaut true et
  **tous** les flottants de coût sont omis (`total_cost_usd` et chaque
  `modelUsage.*.costUSD`) afin que les consommateurs ne puissent pas additionner les lignes de modèles pour obtenir une fausse
  facture complète.
- Un fournisseur qui ne signale aucun coût (tous sauf xAI et OpenRouter, abonnements
  compris) est tarifé au prix d'API standard du modèle, et le résultat
  porte alors `cost_is_estimated: true` à côté de `total_cost_usd`. Un appel à un
  modèle sans prix d'API connu compte comme un appel sans coût.
- `total_cost_usd_ticks` est la même valeur en ticks entiers exacts
  (1 USD = 10^10 ticks) et apparaît dans les mêmes conditions. Utilisez-le pour le
  rapprochement de facturation : la somme des ticks par invocation correspond exactement à l'export
  de consommation du serveur, ce que les dollars en virgule flottante ne peuvent garantir.
- Quand la consommation des sous-agents n'a pas pu être appliquée, que la consommation imbriquée des sous-agents était incomplète,
  ou que le drainage du chemin de succès a expiré (jusqu'à 120 s sur la tâche du tour),
  `usage_is_incomplete` vaut true et les flottants de coût sont omis de la même façon
  (les totaux de tokens peuvent sous-compter les sous-agents). Les instantanés d'annulation n'ont pas ce long
  drainage et marquent incomplet tant que des sous-agents sont encore actifs. Un résultat incomplet sans
  tokens enregistrés n'émet que `usage_is_incomplete` (pas d'objet `usage` à zéro).
- Une invite qui n'a jamais atteint le modèle omet les champs de consommation.

Le champ `sessionId` est utile pour reprendre la conversation plus tard.

En cas d'échec, Crok émet un objet d'erreur (le processus se termine avec un code non nul). Les échecs
au niveau de l'invite peuvent aussi inclure des champs de consommation figés quand de la consommation a été enregistrée :

```json
{"type":"error","message":"Couldn't start session: ..."}
```

### streaming-json

JSON délimité par des sauts de ligne, un objet étiqueté par `type` par ligne, dérivé des mises à jour de session ACP de l'agent. Les noms des champs feuilles (`toolCallId`, `kind`, `rawInput`, `rawOutput`) suivent l'ACP ; `toolName` et la ligne `usage` sont des ajouts de xAI. Consommez-le en aiguillant sur `type`.

```json
{"type":"thought","data":"Analyzing the directory structure..."}
{"type":"tool_call","toolCallId":"call_1","title":"Read","kind":"read","status":"in_progress","toolName":"read_file","rawInput":{"path":"src/main.rs"},"content":[],"locations":[]}
{"type":"tool_call_update","toolCallId":"call_1","status":"completed","content":[],"rawOutput":{"lines":42},"locations":[]}
{"type":"text","data":"Here's a summary"}
{"type":"usage","messageId":"resp_1","stopReason":"end_turn","usage":{"input_tokens":812,"output_tokens":45,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"reasoning_tokens":0},"signature":"..."}
{"type":"end","stopReason":"end_turn","sessionId":"abc123","requestId":"xyz789","usage":{...},"num_turns":7,"modelUsage":{...}}
```

Types d'événements :

| Type               | Description                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------- |
| `text`             | Un fragment du texte de réponse de l'agent                                                    |
| `thought`          | Raisonnement interne (tokens de réflexion)                                                    |
| `tool_call`        | Un appel d'outil que l'agent a lancé (`toolCallId`, `toolName`, `kind`, `status`, `rawInput`, `content`, `locations`) |
| `tool_call_update` | Progression ou résultat d'un appel d'outil (`status`, `rawOutput`, `content`, `locations`)    |
| `usage`            | Frontière par réponse (`messageId`, `stopReason`, `usage`, `signature`), une par réponse du modèle |
| `plan`             | Le plan actuel de l'agent (`entries`)                                                         |
| `available_commands` | Listes des outils et des commandes slash (`tools`, `commands`)                              |
| `end`              | Événement final avec les métadonnées et les champs de consommation quand ils sont disponibles |
| `error`            | Une erreur s'est produite (porte `message`, et les champs de consommation le cas échéant)    |

`end` est toujours le dernier événement. Les champs de consommation de `end` suivent la forme de
l'objet json (`input_tokens` non mis en cache en snake_case, flottants de coût sûrs). `end.stopReason`
est la raison d'arrêt du tour en snake_case (`end_turn`, `max_tokens`,
`max_turn_requests`, `refusal`, `cancelled`) ; la raison littérale du fournisseur par réponse
(par ex. `tool_use`, `pause_turn`) se trouve dans le `stopReason` de la ligne `usage`.
`message_id`/`stopReason`/`signature` par réponse sont renseignés sur le backend de l'API
Messages ; les autres backends indiquent ce qu'ils portent.

Crok peut aussi émettre des événements `max_turns_reached` et `auto_compact_*` ; considérez la liste comme non exhaustive et aiguillez sur `type`.

### streaming-messages-json

JSON délimité par des sauts de ligne au format de transmission `stream-json` de l'API Messages. La surface porteuse de données correspond exactement à la forme Messages. Cela inclut les corps de messages `assistant`/`user`, `usage`, `tool_use`/`tool_result`, la recherche web en ligne, `stop_reason` et l'encadrement des événements de `--include-partial-messages`. Un consommateur qui reconstruit des messages, lit la consommation ou détecte des erreurs fonctionne sans modification.

Les lignes `system`/`init` et `result` terminal portent des métadonnées. Crok émet les champs pour lesquels il a de vraies données et omet les champs purement fictifs qu'il ne peut pas remplir, au lieu de les remplir de zéros. Par conséquent, ces deux lignes peuvent ne pas passer une validation stricte du schéma `init`/`result`. Les champs individuels sont listés ci-dessous. Lisez les notes de fidélité avant de considérer un champ comme faisant autorité. Pour un flux xAI natif propre, sans forme fictive, utilisez `streaming-json`.

Le flux s'ouvre avec une ligne `system`/`init`, puis des messages `assistant` dont `message.content[]` contient des blocs `text`, `thinking` et `tool_use`, des messages `user` portant des blocs `tool_result`, et un `result` terminal :

```json
{"type":"system","subtype":"init","session_id":"abc123","apiKeySource":"user","model":"grok-4.6","cwd":"/repo","permissionMode":"default","tools":["read_file","bash"],"slash_commands":["review"],"mcp_servers":[{"name":"linear","status":"connected"}],"skills":[],"uuid":"..."}
{"type":"assistant","message":{"id":"msg_0","type":"message","role":"assistant","model":"grok-4.6","content":[{"type":"text","text":"Let me read the file."},{"type":"tool_use","id":"call_1","name":"read_file","input":{"path":"src/main.rs"}}],"stop_reason":"tool_use","stop_sequence":null,"usage":{...}},"parent_tool_use_id":null,"session_id":"abc123","uuid":"..."}
{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"call_1","content":"fn main() {}","is_error":false}]},"parent_tool_use_id":null,"session_id":"abc123","uuid":"..."}
{"type":"result","subtype":"success","is_error":false,"duration_ms":0,"duration_api_ms":0,"num_turns":7,"result":"Here's a summary...","stop_reason":"end_turn","total_cost_usd":0.0127,"usage":{"input_tokens":812,"output_tokens":210,"cache_read_input_tokens":0,"cache_creation_input_tokens":0,"server_tool_use":{"web_search_requests":0}},"modelUsage":{},"session_id":"abc123","uuid":"..."}
```

Types de messages :

| Type        | Description                                                              |
| ----------- | ---------------------------------------------------------------------- |
| `system`    | Préambule de session (`subtype: "init"`) avec le modèle, le cwd, le mode d'autorisation, les outils, les commandes slash et les serveurs MCP. `subtype: "compact_boundary"` marque un compactage automatique |
| `assistant` | Un message du modèle ; `message.content[]` contient `text`/`thinking`/`tool_use`, plus `server_tool_use`/`web_search_tool_result` pour la recherche web backend en ligne |
| `user`      | Résultats d'outils, sous forme de blocs `tool_result` dans `message.content[]` |
| `result`    | Message terminal avec le texte final, la raison d'arrêt et les champs de consommation |

Les messages `assistant` et `user` portent `session_id`, `uuid` et `parent_tool_use_id` (`null` pour la conversation principale). Les lignes `system`/`init` et `result` terminal portent `session_id` et `uuid` mais pas `parent_tool_use_id`.

Le `uuid` de chaque ligne est généré à neuf pour chaque ligne émise. Ce n'est ni un identifiant de fournisseur, ni de message, ni d'événement, ni une clé de corrélation. Il ne correspond pas au `message.id` du fournisseur (cette valeur circule dans `assistant.message.id`). Il est unique par ligne, même pour des lignes qui décrivent le même message, et ne porte aucune identité d'une ligne ou d'une exécution à l'autre. Ne l'utilisez pas pour corréler ou dédupliquer.

Les fragments de texte et de raisonnement sont regroupés en un seul message assistant par réponse du modèle. Les blocs `tool_result` parallèles d'une réponse sont regroupés dans un seul message `user`. `result.result` est le texte du dernier message de l'assistant. Une réponse du modèle qui ne produit aucun bloc de contenu n'émet aucune ligne `assistant` dans le mode par défaut. Seul `--include-partial-messages` fait apparaître une telle réponse, sous la forme de son enveloppe vide `message_start` … `message_stop`.

Dans `init`, `skills` est actif. Il liste les noms de skills invocables par l'utilisateur de la session, un sous-ensemble de `slash_commands` issu des commandes annoncées par la session, ou `[]` quand la session n'expose aucun skill. La ligne `init` est émise une fois, différée jusqu'à la première ligne de sortie afin de capturer les `tools`, `slash_commands` et `skills` annoncés par la session. Le schéma Messages ne définit pas de second `init` : une liste de commandes qui change après le début du streaming n'est donc pas réannoncée.

Les autres champs de `init` portent de vraies données :

- `apiKeySource` vaut `user` pour une authentification par clé d'API et `oauth` sinon. Crok ne distingue pas les sources `project`, `org` et `temporary` du schéma.
- `permissionMode` est le mode headless effectif converti vers l'énumération Messages : la valeur de `--permission-mode`, ou `bypassPermissions` avec `--yolo`, sinon `default`. Les modes propres à Crok comme `auto` se ramènent à `default`.
- `mcp_servers[].status` est un instantané de `x.ai/mcp/list`, émis uniquement pour `streaming-messages-json` : `connected`, `failed`, `needs-auth`, `pending` ou `disabled`. Les serveurs encore en cours de négociation sont `pending`. `disabled` n'est estampillé qu'après que la session a signalé `sessionMcpResolved` ; une ligne de liste non résolue est `pending` même quand `enabled` est encore faux. L'instantané n'attend pas le délai de grâce de démarrage Blocking ; ce délai s'applique toujours à l'ensemble d'outils de l'invite. Les autres formats de sortie omettent le tableau et n'appellent pas `x.ai/mcp/list`.

Crok omet les champs `init` purement fictifs du schéma pour lesquels il n'a pas de données, au lieu d'émettre des valeurs factices : `claude_code_version`, `output_style` et `plugins`.

`result` inclut `duration_ms`, `duration_api_ms`, `num_turns`, `stop_reason`, `total_cost_usd`, `usage` (forme `message.usage` de l'API Messages) et `modelUsage`. Il inclut aussi `errors[]` sur les sous-types d'erreur. Crok omet le champ `permission_denials` du schéma, toujours vide, car il ne collecte pas les refus d'autorisation. `structured_output` (avec `--json-schema`) est en snake_case, conformément au schéma.

`model` apparaît dans `init` et dans chaque trame `assistant`. C'est l'ID réel du modèle quand il est connu, et le littéral `"unknown"` uniquement quand aucun modèle n'est connu au moment de l'émission.

Le `stop_sequence` de la trame assistant est câblé de bout en bout. Il porte la séquence d'arrêt du fournisseur qui a correspondu quand le modèle s'est arrêté sur une séquence configurée (`stop_reason: "stop_sequence"`), et vaut `null` pour toute autre raison d'arrêt et sur tous les autres backends. Dans l'encadrement `--include-partial-messages`, la séquence correspondante circule à la fois dans la trame `assistant` vidée et dans le `message_delta.stop_sequence` partiel, de sorte qu'une reconstruction partielle correspond à la trame. Seul le `message_start.stop_sequence` partiel reste `null`, car la séquence correspondante n'est pas connue à l'ouverture du message.

Les sous-types d'erreur émis sont `error_max_turns`, `error_during_execution` et `error_max_structured_output_retries`. Le sous-type `error_max_budget_usd` du schéma n'est jamais émis, car crok n'a pas de fonction de budget.

`result.usage` indique la forme `message.usage` de Messages avec les trois catégories de tokens disjointes : `input_tokens` (non mis en cache), `cache_read_input_tokens` et `cache_creation_input_tokens`. Crok les dérive du registre agrégé du tour, remodelé dans ces catégories. La création de cache des sous-agents est incluse dans `cache_creation_input_tokens`. Le registre agrégé la suit comme sa propre catégorie : elle n'est donc plus fondue dans `input_tokens`.

`result.usage` émet toujours des catégories numériques, même quand des données manquent. Cela se produit quand le registre de consommation du tour est incomplet (la même condition qui fait apparaître `usage_is_incomplete` dans le format `json`), ou quand aucun registre agrégé n'est parvenu au réducteur. Toute catégorie que crok ne peut pas comptabiliser retombe à `0`, car le schéma de l'API Messages n'a pas de marqueur de consommation incomplète ou absente. Le réducteur écrit un avertissement sur stderr dans les deux cas. Lisez ici un `usage` entièrement à zéro comme « inconnu », pas comme « gratuit ».

Le compteur imbriqué `server_tool_use` est renseigné. `web_search_requests` est le nombre de recherches web backend *réussies* émises pendant cette exécution. Les recherches échouées et les actions `WebSearch` qui ne sont pas des recherches, comme open_page, sont exclues, comme dans l'API Messages, qui ne facture pas les recherches en erreur. Une recherche backend échouée émet quand même un `web_search_tool_result` sous la forme d'erreur (`content.type: "web_search_tool_result_error"`), mais n'est pas comptée. Son `error_code` est un texte fixe `"unavailable"`, pas un code transmis par le backend. Il n'y a pas de clé `web_fetch_requests`, car crok n'a pas de `web_fetch` côté serveur : l'élément fictif est donc omis.

La recherche web backend est en ligne. Elle se fond dans la même trame `assistant` que le texte environnant. La trame porte un bloc `server_tool_use` (`name: "web_search"`, `input.query`) immédiatement suivi d'un bloc `web_search_tool_result`. Le `tool_use_id` de ce bloc de résultat correspond au `server_tool_use.id`, et son `content` est un tableau de résultats `web_search_result` de la forme `{type, url, title}`. Cela correspond à la forme d'outil serveur en ligne de l'API Messages, au lieu de répartir la réponse sur plusieurs trames.

La recherche X et l'interpréteur de code constituent une divergence documentée. Ils restent génériques, présentés comme un bloc client `tool_use` plus un `tool_result` de type `user`, car l'API Messages ne définit pas de type de bloc en ligne pour eux. De même, tout autre outil client conserve la séparation `tool_use`/`tool_result`.

`--include-partial-messages` émet l'encadrement brut des événements afin qu'un consommateur puisse reconstruire chaque message avec l'accumulateur de streaming de Messages. L'encadrement comprend `message_start`, `content_block_start`/`content_block_delta`/`content_block_stop`, `message_delta` et `message_stop`. Il porte les événements structurels dont un accumulateur a besoin. Les deltas sont plus grossiers que le streaming au niveau des tokens de l'API Messages : l'entrée d'un outil arrive sous forme d'un seul `input_json_delta`, et `citations_delta` n'est jamais produit (voir ci-dessous). Le résultat est une reconstruction fidèle de chaque message plutôt qu'une relecture token par token.

Sur le backend de l'API Messages, l'encadrement est fidèle. `message_start` porte le vrai `message.id` du fournisseur et le `usage` côté entrée. Un bloc de réflexion émet son `signature_delta` dans l'ordre, avant le `content_block_stop` du bloc. Le côté entrée de `message_start.usage` indique les trois catégories côté invite connues à l'ouverture du message : `input_tokens` (la part non mise en cache), `cache_read_input_tokens` et `cache_creation_input_tokens`. Un succès de cache est donc visible dès `message_start`, au lieu de n'apparaître que plus tard dans `message_delta`/`result`. `output_tokens` y est initialisé à `0` et finalisé dans `message_delta`. Une réponse qui démarre mais ne produit aucun contenu émet quand même l'enveloppe `message_start` … `message_stop` sans blocs de contenu.

Certains backends ne fournissent les métadonnées par réponse qu'en fin de tour. Ces backends se rabattent sur un `message_start.id` synthétisé et un `usage` d'entrée initialisé à zéro. Ils reportent la `signature` du raisonnement à la dernière ligne `assistant`, qui fait alors foi.

L'entrée d'un appel d'outil est émise sous forme d'un seul `input_json_delta` portant le JSON complet des arguments, suivi de `content_block_stop`. Ce n'est pas une suite de fragments au niveau des tokens. C'est une divergence volontaire par rapport au streaming incrémental `partial_json` de l'API Messages. Le chemin d'appel d'outil ACP de Crok livre chaque appel d'outil comme un seul objet JSON validé une fois les arguments entièrement analysés ; un seul delta en est donc la représentation exacte. Un consommateur qui concatène `partial_json` reconstitue le même objet dans les deux cas. L'`input.query` du bloc `server_tool_use` de recherche web backend est émis de la même façon, sous forme d'un seul `input_json_delta`.

Le `citations_delta` de l'API Messages porte des citations en ligne pour des portions de texte citées, comme celles issues de la recherche web. Ce flux ne le produit pas. Les deltas de contenu Messages de Crok se limitent au texte, à la réflexion, à la signature et au JSON d'entrée des outils : il n'y a donc aucune donnée de citation à exposer comme `citations_delta`. Les URL des sources de recherche web backend sont indiquées en ligne sur le bloc `web_search_tool_result` terminé (voir ci-dessus), et non comme citations de texte par portion.

Des réserves de fidélité s'appliquent à quelques champs.

`duration_ms` est la durée réelle d'exécution de l'invite. `duration_api_ms` est la somme du temps de modèle *signalé* par appel. Un appel de modèle qui ne signale pas sa propre durée contribue pour `0`, de sorte que `duration_api_ms` peut sous-compter le vrai temps d'API.

`num_turns` et `total_cost_usd` font foi quand ils sont connus. Sinon, `num_turns` se rabat sur le nombre de réponses du modèle terminées pendant ce tour, et `total_cost_usd` se rabat sur `0`. Une réponse terminée mais sans contenu n'émet aucune ligne `assistant`, mais compte quand même comme un tour. La consommation n'est jamais surévaluée.

`modelUsage` porte les champs de tokens et de coût par modèle que crok suit, plus `webSearchRequests` attribué au modèle actif. Le réducteur suit un seul compteur global de recherches web plutôt qu'un compteur par modèle : le total entier atterrit donc sur le modèle courant ou le dernier, et les autres lignes restent à `0`. Un `modelUsage.*.costUSD` par modèle vaut `0` quand le coût de ce modèle est inconnu ou retenu. C'est le même comportement d'échec fermé vers zéro que pour le `total_cost_usd` de premier niveau. Le format `json` omet entièrement les flottants de coût quand ils sont partiels, mais ce flux garde le champ présent et à `0`. `contextWindow` est la vraie fenêtre de contexte totale du modèle courant (la même valeur que crok utilise pour le compactage automatique), et n'apparaît que sur la ligne du modèle courant. Les autres lignes l'omettent, tout comme la ligne courante quand la fenêtre est inconnue. `maxOutputTokens` n'a pas de catalogue côté crok : cette clé est donc entièrement omise. `modelUsage` vaut `{}` quand aucune ventilation par modèle n'est disponible.

Comme `streaming-json`, ce flux est en lecture seule. Les approbations d'outils et les autres flux bidirectionnels utilisent l'interface ACP (`crok agent`).

---

## Gestion des sessions en mode headless

Par défaut, chaque invocation de `crok -p` crée une session neuve. Pour conserver le contexte d'un appel à l'autre, utilisez les options de session.

### Sessions nommées (`-s`)

Pour conserver le contexte entre des appels headless, utilisez `-r/--resume` ou `-c/--continue`. N'utilisez `-s/--session-id` que pour une **nouvelle** session avec un **UUID** (erreur si ce n'est pas un UUID ou s'il est déjà utilisé dans le répertoire cible). L'ancien comportement caché d'upsert/reprise de `-s` a disparu. Utilisez `-r`/`-c` pour continuer. Avec `-r`/`-c`, `-s` exige `--fork-session` :

```bash
# Start a headless session and capture its ID
crok -p "Review the changes in this PR" --output-format json | jq -r '.sessionId'

# Continue in the same session
crok -p "Now check for security issues" --resume "<id>"

# Optional: create with a client-chosen UUID (must not already exist)
crok -p "hello" --session-id "$(uuidgen | tr '[:upper:]' '[:lower:]')" --output-format json
```

> **Remarque :** `-s/--session-id` crée uniquement une nouvelle session (UUID valide ; erreur s'il est déjà utilisé). Utilisez `-r` pour reprendre.

### Reprendre (`-r`)

L'option `-r/--resume` reprend une session précise par ID, ou par titre pour le répertoire courant quand la valeur n'est pas un ID, sans tenir compte de la casse (une seule correspondance renommée manuellement l'emporte parmi les doublons ; les doublons restants provoquent une erreur avec leurs ID ; les valeurs en forme d'UUID suivent toujours le chemin de l'ID, les scripts devraient donc préférer les ID). Elle échoue si la session n'existe pas :

```bash
# Get the session ID from a previous JSON response
crok -p "Remember: the secret number is 42" --output-format json
# Output includes "sessionId": "abc123"

# Resume that exact session
crok -p "What's the secret number?" --resume abc123
```

### Continuer (`-c`)

L'option `-c/--continue` continue la session la plus récente du répertoire de travail courant :

```bash
crok -p "Continue where we left off" -c
```

### Extraire les ID de session

Utilisez `--output-format json` et analysez le champ `sessionId` :

```bash
crok -p "Hello" --output-format json | jq -r '.sessionId'
```

---

## Entrée et sortie par tubes

Le mode headless fonctionne naturellement avec les tubes et les redirections Unix.

### Sortie standard

```bash
# Pipe output to a file
crok -p "Generate a README" > README.md

# Parse JSON output with jq
crok -p "List files" --output-format json | jq -r '.text'
```

### Entrée standard

Le mode headless ne lit pas l'entrée standard redirigée dans l'invite. Transmettez du contenu externe par substitution de commande ou avec `--prompt-file` :

```bash
# Include git diff as context via command substitution
crok -p "Write a concise commit message for these changes:

$(git diff --staged)"

# Or read the prompt from a file
crok --prompt-file ./prompt.txt
```

---

## Exemples d'intégration CI/CD

### Revue de code automatisée

```bash
crok -p "Review changes for bugs and security issues." \
  --output-format json --yolo | jq -r '.text' > review.md
```

### Hook de pré-commit

```bash
crok -p "Review staged changes for obvious bugs. Reply OK if fine, or list issues." \
  --yolo --output-format json | jq -r '.text' | grep -q "^OK" || exit 1
```

### Traitement par lots

```bash
for file in src/*.js; do
  crok -p "Migrate $file from CommonJS to ES modules." --yolo
done
```

---

## Modèles de scripts

### Enveloppe Python

Le mode headless de Crok peut être enveloppé comme une API de chat completion compatible OpenAI :

```python
import asyncio
import json
import os

class CrokChat:
    """Simple OpenAI-compatible wrapper using headless mode."""

    def __init__(self, cwd="."):
        self.cwd = cwd
        self.env = {**os.environ}

    def _build_cmd(self, prompt, model, stream):
        return ["crok", "-p", prompt, "-m", model, "--cwd", self.cwd,
                "--output-format", "streaming-json" if stream else "json",
                "--yolo"]

    async def create(self, messages, model="grok-4.6", stream=False):
        prompt = messages[-1]["content"] if len(messages) == 1 else "\n".join(
            f"{m['role']}: {m['content']}" for m in messages
        )
        cmd = self._build_cmd(prompt, model, stream)

        if stream:
            return self._stream(cmd)

        proc = await asyncio.create_subprocess_exec(
            *cmd, env=self.env, stdout=asyncio.subprocess.PIPE
        )
        stdout, _ = await proc.communicate()
        data = json.loads(stdout.decode()) if stdout else {"text": ""}
        return {
            "choices": [{
                "message": {"role": "assistant", "content": data.get("text", "")},
                "finish_reason": "stop"
            }]
        }

    async def _stream(self, cmd):
        proc = await asyncio.create_subprocess_exec(
            *cmd, env=self.env, stdout=asyncio.subprocess.PIPE
        )
        async for line in proc.stdout:
            if not line.strip():
                continue
            event = json.loads(line)
            if event.get("type") == "text":
                yield {"choices": [{"delta": {"content": event["data"]}}]}
            elif event.get("type") == "end":
                yield {"choices": [{"delta": {}, "finish_reason": "stop"}]}


async def main():
    client = CrokChat(cwd=".")
    response = await client.create(
        [{"role": "user", "content": "What files are here?"}]
    )
    print(response["choices"][0]["message"]["content"])

asyncio.run(main())
```

### Script shell

```bash
#!/bin/bash
# Run a code review and exit with failure if issues are found

RESULT=$(crok -p "Review this PR for bugs. Output JSON with 'issues' array." \
  --output-format json --yolo | jq -r '.text')

ISSUE_COUNT=$(echo "$RESULT" | jq '.issues | length' 2>/dev/null || echo "0")

if [ "$ISSUE_COUNT" -gt 0 ]; then
  echo "Found $ISSUE_COUNT issues"
  echo "$RESULT" | jq '.issues[]'
  exit 1
fi

echo "No issues found"
```

---

## Always-approve pour l'automatisation

`--always-approve` (alias `--yolo`, identique à `--permission-mode bypassPermissions`) exécute les appels d'outils sans demande d'autorisation interactive. Les règles de refus, les hooks et les verrous d'administrateur s'appliquent toujours (voir [Autorisations et sécurité](22-permissions-and-safety.md#permission-modes)).

```bash
crok -p "Format all files" --always-approve
crok -p "Run the tests and fix any failures" --cwd ~/projects/my-app --always-approve
```

Pour les serveurs d'agents et les SDK, voir [Agent mode](15-agent-mode.md#automation-and-sdks).

---

## Variables d'environnement pour le mode headless

Principales variables d'environnement qui affectent le mode headless :

| Variable                        | Description                                                   |
| ------------------------------- | ------------------------------------------------------------- |
| `OPENROUTER_API_KEY`            | Clé d'API OpenRouter (l'identifiant le plus simple pour la CI) |
| `ANTHROPIC_API_KEY`             | Clé d'API Claude (modèles `anthropic/...`)                    |
| `CROK_ANTHROPIC_CACHE_TTL`      | `5m` ou `1h` (par défaut) : durée pendant laquelle Anthropic conserve le cache de prompts entre les requêtes. `5m` est moins coûteux quand les requêtes s'enchaînent sans pause |
| `CROK_ANTHROPIC_CACHE_DIAGNOSTICS` | `off` empêche les requêtes de demander à Anthropic en quoi elles diffèrent de la précédente (voir [Diagnostics du cache](02-authentication.md#cache-diagnostics)) |
| `DEEPSEEK_API_KEY`              | Clé d'API DeepSeek                                            |
| `META_API_KEY`                  | Clé d'API Meta Model API (modèles `meta/...`) ; `MODEL_API_KEY` fonctionne aussi |
| `ZAI_API_KEY`                   | Clé GLM Coding Plan de z.ai (modèles `glm/...`)               |
| `ZHIPU_API_KEY`                 | Clé GLM Coding Plan de bigmodel.cn (modèles `glm-cn/...`)     |
| `XAI_API_KEY`                   | Clé d'API xAI simple pour les modèles servis par l'API propre de xAI (facultatif) |
| `CROK_HOME`                    | Remplace le répertoire de configuration (par défaut : `~/.crok`) |
| `CROK_LOG_FILE`                | Chemin d'un fichier de journal (utilisé tel quel comme chemin ; fonctionne en headless et dans le TUI, respecte `RUST_LOG`) |
| `RUST_LOG`                     | Filtre de niveau de journalisation (par ex. `debug`). Le mode headless journalise sur stderr. |

Pour les environnements de CI sans accès à un navigateur, définissez `OPENROUTER_API_KEY` :

```bash
export OPENROUTER_API_KEY="sk-or-..."
crok -p "Run the test suite" --yolo -m openrouter/x-ai/grok-4
```

---

## Codes de sortie

| Code | Signification                        |
| ---- | ------------------------------------ |
| `0`  | Succès. L'invite s'est terminée normalement |
| `1`  | Erreur. Échec d'authentification, erreur réseau ou erreur d'exécution |
| `130` | Interrompu par SIGINT (Ctrl+C)                                   |
| `143` | Terminé par SIGTERM                                              |

---

## Authentification pour les environnements headless

Pour une utilisation headless, authentifiez-vous avec l'une de ces méthodes :

- **`OPENROUTER_API_KEY`** : la plus simple pour la CI. Voir [Variables d'environnement](#environment-variables-for-headless) ci-dessus.
- **`crok login openrouter --with-api-key`** : enregistre une clé lue sur l'entrée standard, sans navigateur.
- **`crok login openai-codex`** : connexion par navigateur à un abonnement ChatGPT. Exécutez-la sur une machine dotée d'un navigateur et copiez `~/.crok/provider-auth/` vers la cible si nécessaire.

Les identifiants de fournisseur enregistrés sont utilisés automatiquement. Voir [Authentification](02-authentication.md#headless-and-ci).

---

## Conseils

- Le mode headless démarre une **session neuve par défaut**. Utilisez `-r/--resume` ou `-c/--continue` pour conserver le contexte d'un appel à l'autre.
- La réponse `--output-format json` inclut toujours un `sessionId` que vous pouvez utiliser avec `--resume` pour les appels suivants.
- Combinez `--yolo` avec `--rules` pour poser des garde-fous : `crok -p "..." --yolo --rules "Never delete files"`.
- Pour le débogage, augmentez le niveau de journalisation et capturez stderr : `RUST_LOG=debug crok -p "..." 2> debug.log`.

---

## Découverte de la racine du projet

Au démarrage, Crok découvre la racine du projet en remontant depuis `--cwd`
(ou le répertoire courant) jusqu'à trouver un répertoire `.git`.

Remarque : si `--cwd` est imbriqué dans un grand dépôt (comme un monorepo),
Crok découvre ce dépôt comme racine du projet et y limite sa découverte (AGENTS.md, skills, historique git), ce qui peut ralentir
le démarrage. Pointez `--cwd` vers le sous-projet précis dans lequel vous voulez travailler pour garder
le périmètre réduit.

---

## Emplacements des fichiers

Crok stocke ses données dans `~/.crok` (remplaçable avec `CROK_HOME` ; voir [Variables d'environnement pour le mode headless](#environment-variables-for-headless)) :

| Chemin                   | Contenu                               |
| ------------------------ | ------------------------------------- |
| `config.toml`            | Configuration de l'utilisateur        |
| `provider-auth/`         | Identifiants de fournisseurs enregistrés (OpenRouter, Codex, Anthropic, DeepSeek, GLM) |
| `sessions/`              | Transcriptions de sessions (SQLite)   |
| `memory/`                | Stockage de la mémoire entre sessions |
| `logs/`                  | Fichiers de journaux internes (par exemple `unified.jsonl`) |
| `logs/mcp/`              | Journaux des serveurs MCP             |
| `skills/`                | Définitions de skills de l'utilisateur |
| `personas/`              | Personas d'agents à portée utilisateur |
| `crash/`                 | Rapports de plantage                  |
| `trace-exports/`         | Exports de traces de session          |
| `worktrees/`             | Métadonnées des worktrees git         |

### `~/.crok` en lecture seule

Pour les conteneurs ou la CI, montez `~/.crok` en lecture seule :

- Préremplissez `provider-auth/` ou utilisez `OPENROUTER_API_KEY`
- La persistance des sessions échoue silencieusement (éphémère)

```bash
export OPENROUTER_API_KEY="sk-or-..."
export CROK_DISABLE_AUTOUPDATER=1
crok -p "..." --no-auto-update
```

---

## Suppression de la vérification des mises à jour

Crok compilé à partir de ce fork ne vérifie jamais les mises à jour et ne se met jamais à jour lui-même : les réglages ci-dessous ne changent donc rien pour lui. Ils sont conservés pour la compatibilité avec les scripts écrits pour grok.

| Méthode                         | Portée    |
| ------------------------------- | --------- |
| `--no-auto-update`              | Session   |
| `CROK_DISABLE_AUTOUPDATER=1`    | Processus |
| stderr non TTY (détecté automatiquement) | Automatique |
| `[cli] auto_update = false`     | Persistant |

`CROK_DISABLE_AUTOUPDATER` défini sur une valeur fausse (`0`, `false`, `off`, `no` ou vide, quelle que soit
la casse) compte comme non défini. Les SDK d'agents
injectent `CROK_DISABLE_AUTOUPDATER=1` pour les agents hors leader qu'ils lancent (une valeur fausse dans
l'environnement d'isolation du SDK laisse les mises à jour actives), et l'agent stdio saute sa mise à jour en arrière-plan
sauf s'il s'exécute depuis l'installation gérée (`$CROK_HOME/bin/grok`).

Les messages de mise à jour vont sur **stderr**. La sortie standard reste propre pour `--output-format json`. Voir aussi [Variables d'environnement pour le mode headless](#environment-variables-for-headless).

---

## Options headless supplémentaires

Ces options complètent le tableau des [Options de ligne de commande](#command-line-options) ci-dessus. Les options qui y figurent déjà (`--prompt-json`, `--prompt-file`, `--verbatim`, `--sandbox`, `--no-auto-update`) ne sont pas répétées ici.

| Option                        | Description                                       |
| ----------------------------- | ------------------------------------------------- |
| `--agent <NAME>`              | Nom d'agent ou chemin d'un fichier de définition  |
| `--agents <JSON>`             | Définitions de sous-agents en ligne au format JSON |
| `--system-prompt-override`    | Remplace l'invite système de l'agent              |
| `--no-plan`                   | Désactive le plan mode                            |
| `--no-subagents`              | Désactive la création de sous-agents              |
| `CROK_MEMORY=0`                | Désactive la mémoire entre sessions pour le processus |
| `--disable-web-search`        | Désactive les outils de recherche et de récupération web |
| `--no-alt-screen`             | S'exécute en ligne (sans écran alternatif)        |
| `--worktree [NAME]`           | Crée un worktree git à partir de l'extraction courante (modifications non validées incluses) et y exécute la session. Un lancement depuis un sous-répertoire atterrit dans le même sous-répertoire du worktree. Avec `-r`, la session est reprise dans le nouveau worktree. Non combinable avec `--fork-session`. |
| `--ref <REF>` / `--worktree-ref <REF>` | Branche/tag/commit sur lequel baser le worktree (avec `--worktree`) ; une extraction propre, sans superposition des modifications non validées |

---

## Exécutions headless interrompues

Sur SIGINT/SIGTERM :

- L'état de la session est enregistré jusqu'au dernier appel d'outil terminé
- Les modifications de fichiers faites par les outils ne sont **pas annulées**
- Le code de sortie est **130** pour SIGINT (`128 + 2`) et **143** pour SIGTERM (`128 + 15`) ; les pipelines de CI peuvent les distinguer d'une erreur ordinaire (code de sortie `1`)
- Reprise : `crok -p "continue" --resume "<id>"` ou `crok -p "continue" --continue`

Voir [Gestion des sessions en mode headless](#session-management-in-headless-mode) pour les détails sur les sessions nommées et les options `-s`/`-r`/`-c`.
