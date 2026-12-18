# Hooks

Les hooks vous permettent d'exécuter un script ou d'envoyer une requête HTTP à des moments clés d'une session Crok. Utilisez-les pour automatiser des tâches, imposer des contrôles de sécurité, journaliser l'activité, envoyer des notifications et intégrer vos propres outils.

---

## Qu'est-ce qu'un hook ?

Un hook est une commande shell ou un endpoint HTTP que Crok appelle lorsqu'un événement précis du cycle de vie se produit. Les hooks peuvent :

- **Bloquer des actions** : un hook `PreToolUse` peut refuser une commande dangereuse avant qu'elle ne s'exécute.
- **Garder l'agent au travail** : un hook `Stop` peut empêcher l'agent de terminer son tour tant qu'une condition n'est pas remplie (par ex. la suite de tests passe) et renvoyer la raison au modèle.
- **Réagir aux événements** : un hook `PostToolUse` peut journaliser chaque exécution d'outil dans un fichier.
- **Corriger un appel après son exécution** : un hook `PostToolUse` peut indiquer au modèle ce que signifie un résultat d'outil, ou remplacer la sortie que le modèle lit — masquer un secret, élaguer un mur de lignes de log — tandis que le résultat réel reste consigné.
- **Préparer le contexte** : un hook `SessionStart` peut exporter des variables d'environnement ou exécuter des scripts de configuration.

---

## Cas d'usage courants

- **Garde-fous de sécurité** : bloquer des commandes comme `rm -rf /` avant qu'elles ne s'exécutent.
- **Journalisation d'audit** : enregistrer l'utilisation des outils et les sessions dans un fichier ou un service externe.
- **Notifications** : envoyer un message à la fin d'une tâche.
- **Formatage automatique** : exécuter `cargo fmt` ou `prettier` après les modifications.
- **Préparation de l'environnement** : exporter des variables au démarrage de la session.
- **Workflows personnalisés** : déclencher des builds, des tests ou des déploiements sur des événements précis.

---

## Démarrage rapide

1. Créez le répertoire des hooks :

   ```sh
   mkdir -p ~/.crok/hooks
   ```

2. Créez un fichier de hook, par ex. `~/.crok/hooks/session-start.json` :

   ```json
   {
     "hooks": {
       "SessionStart": [
         {
           "hooks": [
             { "type": "command", "command": "echo 'Crok session started in '$(pwd)" }
           ]
         }
       ]
     }
   }
   ```

3. Démarrez (ou redémarrez) une session Crok. Le hook s'exécute automatiquement sur `SessionStart`.

4. Appuyez sur `Ctrl+L` dans les terminaux hors famille VS Code (ou exécutez `/hooks` n'importe où — à préférer dans la famille VS Code) et consultez l'onglet Hooks pour confirmer qu'il est chargé.

---

## Emplacements des hooks

Les hooks sont découverts à plusieurs endroits (tous sont fusionnés) :

| Portée | Chemin | De confiance ? | Remarques |
|-------|------|----------|-------|
| Global | `~/.crok/hooks/*.json` | Toujours | Hooks personnels |
| Global | `~/.claude/settings.json` (et `settings.local.json`) | Toujours | Compatibilité avec Claude Code (configurable) |
| Global | `~/.cursor/hooks.json` | Toujours | Compatibilité avec Cursor (configurable) |
| Projet | `<project>/.grok/hooks/*.json` | Confiance requise | Automatisation par dépôt |
| Projet | `<project>/.claude/settings.json` (et `settings.local.json`) | Confiance requise | Compatibilité avec Claude (configurable) |
| Projet | `<project>/.cursor/hooks.json` | Confiance requise | Compatibilité avec Cursor (configurable) |
| Config | `~/.crok/config.toml` | Toujours | Vos hooks avec le reste de votre configuration |
| Config | `managed_config.toml` (`$CROK_HOME` et `/etc/grok`) | Toujours | Hooks distribués par l'organisation (synchronisés par le serveur et sur l'appareil) |
| Config | `requirements.toml` (cache signé, et `/etc/grok`) | Toujours | Hooks imposés par l'organisation ; voir [Hooks imposés](#enforced-hooks) |
| Plugin | Inclus dans les plugins installés | Par plugin | Hooks d'équipe partagés |

Les hooks de fichier de configuration vivent dans le même TOML que celui que votre organisation contrôle déjà ; voir [Hooks dans les fichiers de configuration](#hooks-in-config-files) pour le format. Les sources de hooks d'éditeurs compatibles sont analysées par défaut. Pour désactiver l'analyse d'un éditeur précis, définissez `[compat.<vendor>] hooks = false` dans `~/.crok/config.toml` ou la variable d'environnement correspondante. Voir [Configuration](05-configuration.md#harness-compatibility) pour plus de détails.

**Faire confiance à un projet** : la première fois que vous ouvrez un projet avec des hooks, vous devez lui faire confiance avant que ses hooks de projet ne s'exécutent ; d'ici là, ils sont ignorés silencieusement. Accordez la confiance en exécutant `/hooks-trust` (ou en lançant avec `--trust`) ; la décision est enregistrée dans le magasin unifié de confiance des dossiers (`~/.crok/trusted_folders.toml`), la même barrière qui régit les serveurs MCP/LSP locaux au dépôt. Les hooks globaux de `~/.crok/hooks/` sont toujours de confiance et n'exigent aucune entrée. Cela empêche des dépôts non fiables d'exécuter du code arbitraire.

Comme les hooks sont unifiés sous la confiance des dossiers, un octroi `--trust` / `/hooks-trust` fait confiance à tout le dossier pour **MCP, LSP, hooks, instructions de projet et skills de projet** ensemble, et couvre les sous-répertoires du même dépôt. Un checkout git imbriqué sous ce dossier est un espace de travail distinct et n'est pas couvert. À l'inverse, désactiver la confiance des dossiers (`CROK_FOLDER_TRUST=0` ou `[folder_trust] enabled = false`) lève ensemble la barrière sur ces surfaces.

---

## Événements de hook

Les événements se déclenchent selon trois cadences : une fois par session (`SessionStart`, `SessionEnd`), une fois par tour (`UserPromptSubmit`, `Stop`, `StopFailure`), et à chaque appel d'outil dans le tour (`PreToolUse`, `PostToolUse`, `PostToolUseFailure`).

| Événement | Quand il se déclenche | Bloquant ? |
|-------|---------------|-----------|
| `SessionStart` | Une session démarre. Ne se déclenche pas pour la session propre d'un sous-agent. | Non |
| `UserPromptSubmit` | Vous envoyez un prompt. | Oui : peut bloquer le prompt |
| `PreToolUse` | Un outil est sur le point de s'exécuter. | Oui : peut refuser |
| `PostToolUse` | Un outil a fini de s'exécuter (y compris une erreur logique intégrée comme une sortie non nulle de `run_terminal_command` ; un échec de dispatch ou un résultat d'erreur MCP déclenche plutôt `PostToolUseFailure`). | Non, mais il peut renvoyer un retour au modèle et remplacer la sortie que le modèle voit |
| `PostToolUseFailure` | Un outil échoue au dispatch, ou un outil MCP renvoie un résultat d'erreur. | Non, mais il peut fournir `additionalContext` au modèle |
| `PermissionDenied` | Le système de permissions refuse un appel d'outil. | Non |
| `Stop` | Un tour d'agent se termine sur un achèvement réel (une interruption déclenche plutôt `StopCancelled`). | Oui : peut bloquer l'arrêt |
| `StopFailure` | Un tour se termine à cause d'une erreur d'API. | Non |
| `StopCancelled` | S'exécute à la place de `Stop` lorsqu'un tour se termine sans s'achever : interruption de l'utilisateur (Ctrl+C / arrêt par un client), demande de permission refusée, limite `--max-turns`, ou abandon faute de progression. | Non |
| `Notification` | Événements d'attention de l'utilisateur (`idle_prompt`, `permission_prompt`, `task_complete`, …). | Non |
| `SubagentStart` | Un sous-agent démarre. | Non |
| `SubagentStop` | Le tour d'un sous-agent se termine (se déclenche une fois, dans le sous-agent, avec contrôle de la décision d'arrêt). | Oui : peut bloquer l'arrêt |
| `PreCompact` | Le compactage de la conversation est sur le point de s'exécuter. | Non |
| `PostCompact` | Le compactage de la conversation se termine. | Non |
| `SessionEnd` | La session se termine. Porte `subagentType` pour une session enfant, afin qu'un hôte distingue la fin d'un enfant de la sienne. | Non |

`SubagentEnd` est accepté comme alias de `SubagentStop`. `PreToolUse` peut bloquer un appel d'outil, `UserPromptSubmit` peut bloquer un prompt (voir ci-dessous), et `Stop`/`SubagentStop` peuvent empêcher l'agent de s'arrêter (voir [Contrôle de la décision d'arrêt](#stop-decision-control)). `PostToolUse` s'exécute trop tard pour bloquer quoi que ce soit, mais sa sortie standard est lue : il peut renvoyer un retour au modèle et remplacer la sortie d'outil que le modèle voit (voir [Sortie de PostToolUse](#posttooluse-output)). Tous les autres événements sont passifs.

### Contrôle de la décision de UserPromptSubmit

Un hook `UserPromptSubmit` peut rejeter un prompt : exit 2 bloque (stderr devient le message), tout comme le JSON `{"decision": "block", "reason": "..."}` sur la sortie standard, quel que soit le code de sortie. La raison vous est montrée et n'est jamais ajoutée au contexte du modèle. Seul un prompt que vous avez tapé peut être bloqué : les tours de réveil automatique (fins de tâches et de sous-agents, déclenchements du planificateur) et les sessions de sous-agents exécutent le hook en observation seule. Le délai d'attente par défaut pour cet événement est de 30 secondes ; un hook expiré ou planté échoue en mode ouvert et le prompt se poursuit.

Après un blocage, les prompts déjà en file d'attente derrière celui qui est bloqué ne s'exécutent pas automatiquement : la file attend que vous agissiez (envoyer un prompt, ou modifier / supprimer / réordonner / forcer l'exécution d'une ligne en file). Un prompt bloqué n'est pas enregistré : il n'entre jamais dans l'historique de conversation que le modèle voit aux tours suivants, ni dans l'enregistrement de session sur disque, ni dans le résumé de session. Il reste visible dans le scrollback en direct et est retenu en tête de file pour que vous le modifiiez, le renvoyiez ou l'abandonniez — mais après un redémarrage de session, la bulle bloquée a disparu du scrollback, précisément parce que rien n'a été stocké. Une exception délibérée : l'historique local de prompts de votre client (le rappel par flèche haut) conserve le texte, enregistré à l'envoi avant l'exécution du hook, si bien qu'un prompt abandonné reste récupérable. Une limite actuelle : la sortie standard d'un hook qui autorise est ignorée (pas de `additionalContext`).

### Compatibilité avec les hooks de Cursor

Crok accepte les noms d'événements de hook en camelCase de Cursor, si bien que `~/.cursor/hooks.json` se charge sans modification :

| Événement Cursor | Correspond à |
|---|---|
| `sessionStart`, `sessionEnd` | `SessionStart`, `SessionEnd` |
| `preToolUse`, `postToolUse`, `postToolUseFailure` | `PreToolUse`, `PostToolUse`, `PostToolUseFailure` |
| `beforeShellExecution`, `beforeMCPExecution`, `beforeReadFile` | `PreToolUse` |
| `afterShellExecution`, `afterMCPExecution`, `afterFileEdit` | `PostToolUse` |
| `afterAgentResponse`, `afterAgentThought` | `PostToolUse` |
| `beforeSubmitPrompt` | `UserPromptSubmit` |
| `subagentStart`, `subagentStop` | `SubagentStart`, `SubagentStop` |
| `preCompact`, `stop` | `PreCompact`, `Stop` |

Les hooks par opération de Cursor (`beforeShellExecution`, `afterFileEdit`, etc.) correspondent aux événements génériques `PreToolUse`/`PostToolUse`. Le script du hook reçoit le nom de l'outil dans l'entrée JSON et peut filtrer en conséquence, ou utiliser le champ `matcher`.

---

## Le format JSON des hooks

Chaque fichier `.json` peut définir des hooks pour plusieurs événements :

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "bin/safety-check.sh", "timeout": 10 }
        ]
      }
    ],
    "PostToolUse": [
      {
        "hooks": [
          { "type": "command", "command": "bin/log-activity.sh" }
        ]
      }
    ]
  }
}
```

### Champs clés

- **Nom d'événement** (clé de premier niveau) : n'importe quel événement listé dans [Événements de hook](#hook-events). Crok ignore les noms d'événements non reconnus afin qu'un fichier de réglages Claude ou Cursor partagé se charge quand même.
- **matcher** (optionnel) : une expression régulière qui sélectionne les invocations qui déclenchent le hook. Ce qu'elle teste dépend de l'événement : le nom de l'outil pour les événements d'outil (`PreToolUse`, `PostToolUse`, `PostToolUseFailure`, `PermissionDenied`), le type de notification pour `Notification`, le type de sous-agent pour `SubagentStart`/`SubagentStop` (par ex. `explore`), la source de démarrage pour `SessionStart` (`startup`, `resume`, …), la raison de fin pour `SessionEnd`, le déclencheur de compactage pour `PreCompact`/`PostCompact` (`manual` ou `auto`), le type d'erreur pour `StopFailure` (`rate_limit`, `authentication_failed`, `invalid_request`, `server_error`, `max_output_tokens` ou `unknown`), et la raison pour `StopCancelled` (`user_interrupt`, `permission_rejected`, `permission_cancelled`, `max_turns`, `no_progress` ou `unknown`). Un matcher sur `Stop` ou `UserPromptSubmit` est ignoré avec un avertissement (ces événements se déclenchent toujours). Un matcher vide ou omis correspond à tout. Un carillon de fin de réflexion devrait définir `matcher` sur `idle_prompt` pour `Notification` (toute fin de tour, puis inactivité prolongée) ; `permission_prompt` ne se déclenche que lorsqu'une interface de permission attend réellement. Le matcher teste le vrai nom de l'outil ; les appels MCP routés par le dispatcher interne `use_tool` apparaissent sous le nom qualifié `server__tool` (par ex. `linear__save_issue`), donc faites la correspondance sur celui-ci, pas sur le nom du dispatcher.
- **type** : `"command"` (exécuter un script ou une commande shell d'une ligne) ou `"http"` (envoyer l'événement en POST à une URL).
- **command** : chemin d'un exécutable (relatif au fichier JSON) ou commande shell en ligne.
- **timeout** : secondes avant de tuer le hook (par défaut : 5, ou 600 pour les barrières `Stop`/`SubagentStop`/`PostToolUse`). Tous les échecs de hook (expirations, plantages, sortie mal formée, variables d'environnement requises manquantes) échouent en mode ouvert : l'échec est enregistré pour le scrollback de l'interface mais l'appel d'outil n'est pas bloqué. Seule une décision `deny` explicite renvoyée par le hook bloque un appel d'outil.

### Alias de noms d'outils

Dans un `matcher`, Crok fait correspondre les noms d'outils de style Claude aux siens afin que les hooks migrés depuis Claude se déclenchent correctement. Les alias courants incluent :

- `Bash` → `run_terminal_command`
- `Read` → `read_file`
- `Edit`, `Write` et `MultiEdit` → `search_replace`
- `Grep` → `grep`
- `Glob` et `ListDir` → `list_dir`
- `WebSearch` → `web_search`
- `Task` → `spawn_subagent`

Un matcher conserve aussi son nom d'origine, de sorte que `Bash` correspond à la fois à `Bash` et à `run_terminal_command`.

---

## Comment un hook est résolu

Lorsqu'un événement se déclenche, Crok le résout en quatre étapes :

1. **Sélectionner les groupes correspondants.** Pour cet événement, chaque groupe de matcher dont le `matcher` correspond au champ de l'événement s'exécute. Le matcher teste le nom de l'outil pour les événements d'outil, le type de notification pour `Notification`, etc. (voir [Champs clés](#key-fields)). Un matcher vide ou omis correspond à tout.
2. **Exécuter les gestionnaires dans l'ordre.** Les gestionnaires des groupes sélectionnés s'exécutent dans l'ordre de la configuration, chacun recevant l'événement en JSON sur stdin, jusqu'à ce que l'un renvoie `deny` (ce qui interrompt la chaîne). Les gestionnaires de sources différentes (global, projet, plugin, config) sont fusionnés, et les gestionnaires identiques sont dédoublonnés. Chaque gestionnaire voit l'entrée d'outil d'origine du modèle ; un `updatedInput` de `PreToolUse` n'est appliqué qu'une fois tous les gestionnaires terminés, de sorte qu'un gestionnaire ne peut pas voir la réécriture d'un autre (la dernière réécriture l'emporte).
3. **Appliquer la décision.** Pour une barrière `PreToolUse`, le premier `deny` bloque l'appel et sa raison est montrée au modèle, un `updatedInput` réécrit l'entrée de l'outil, et sinon l'appel se poursuit. Pour `Stop` et `SubagentStop`, un `block` garde l'agent au travail. Pour `PostToolUse`, l'outil s'est déjà exécuté ; rien n'est donc bloqué et tous les hooks s'exécutent : une raison de `block` et tout `additionalContext` sont livrés au modèle avec le résultat de l'outil, et un remplacement de sortie réécrit la copie du modèle de ce résultat. Tous les autres événements sont passifs : leur sortie est enregistrée mais ne change pas le flux de contrôle.
4. **Échouer en mode ouvert.** Un gestionnaire qui expire, plante ou émet une sortie mal formée est enregistré dans le scrollback mais ne bloque jamais l'action. La seule exception est un `updatedInput` de `PreToolUse` qui échoue au schéma de l'outil : la réécriture ne peut pas s'exécuter en sécurité, l'appel est donc bloqué et signalé comme une erreur d'entrée invalide. Sinon, seul un `deny` explicite bloque un appel d'outil.

---

## Hooks dans les fichiers de configuration

Les hooks peuvent aussi vivre directement dans votre configuration Crok, afin qu'une équipe les distribue avec le reste de sa configuration au lieu d'expédier des fichiers JSON séparés. Le même objet `hooks` est lu dans trois fichiers TOML :

| Fichier | Niveau | Qui le définit |
|------|------|-------------|
| `~/.crok/config.toml` | Utilisateur | Vous |
| `managed_config.toml` (`$CROK_HOME`, `/etc/grok`) | Géré / système | Votre organisation |
| `requirements.toml` (cache signé de `$CROK_HOME`, `/etc/grok`) | Exigences | Votre organisation |

Le TOML est structurellement identique à l'objet de hooks JSON, si bien qu'un hook existant se translittère directement :

```toml
[[hooks.PreToolUse]]
matcher = "Bash|Write|Edit"
hooks = [
  { type = "command", command = "/opt/guard/pretooluse.sh", timeout = 10 },
]
```

Chaque groupe de matcher est une entrée `[[hooks.<Event>]]` avec un `matcher` optionnel et un tableau interne `hooks` de gestionnaires. Les champs des gestionnaires (`type`, `command`, `url`, `timeout`, `env`) et les noms d'événements sont exactement les mêmes que dans le [format JSON](#the-hook-json-format).

Le TOML offre deux notations équivalentes pour les gestionnaires internes, et les deux s'analysent en une structure identique. Le tableau de tables en ligne montré ci-dessus est recommandé : il se lit le mieux dans le cas courant d'un seul gestionnaire. La forme de tableau de tables imbriqué est également acceptée :

```toml
[[hooks.PreToolUse]]
matcher = "Bash|Write|Edit"
[[hooks.PreToolUse.hooks]]
type = "command"
command = "/opt/guard/pretooluse.sh"
timeout = 10
```

Préférez la forme en ligne pour éviter de répéter l'en-tête `[[hooks.<Event>.hooks]]` pour chaque gestionnaire.

- **Cumulatif entre les couches.** Les hooks de chaque couche s'exécutent ; une couche de priorité plus basse ajoute des hooks mais ne remplace jamais le bloc d'une autre couche. Un hook défini à l'identique dans plusieurs couches est dédoublonné, en gardant la copie de plus haute autorité.
- **Étiquettes de provenance.** Les hooks de configuration apparaissent dans `/hooks` étiquetés par origine (`managed:`, `requirements/signed:`, `requirements/user:`, `user:`, etc.) afin que vous voyiez quelle couche a apporté chacun.
- **Pas d'expansion à la lecture.** Un `${VAR}` littéral dans un `command` ou un `url` parvient inchangé à l'exécuteur de hooks, comme dans la sémantique des fichiers de hooks JSON ; c'est l'exécuteur qui effectue l'unique expansion.

### Hooks imposés

Les hooks des couches de configuration que contrôle votre organisation sont imposés : ils portent un badge `[policy]` dans `/hooks`, `Space` refuse de les désactiver, une entrée dans `~/.crok/disabled-hooks` ne les ignore pas, et leur source ne peut pas être supprimée. Deux couches sont concernées :

- Les fichiers système appartenant à root `/etc/grok/requirements.toml` et `/etc/grok/managed_config.toml` (noms `requirements/system:` et `system_managed:`).
- Le `~/.crok/requirements.toml` que la synchronisation du déploiement écrit, tant que ses octets correspondent à la politique signée envoyée par le serveur (noms `requirements/signed:`). Si le fichier est modifié ou si son fichier de signature est absent ou illisible, ses hooks se chargent comme les vôtres (noms `requirements/user:`) et peuvent être de nouveau désactivés ; un `requirements.toml` illisible n'apporte aucun hook. Les organisations qui ont besoin que le fichier reste intact définissent `fail_closed = true` dans les mêmes exigences, ce qui refuse de démarrer sur une copie modifiée ou sans signature (un fichier illisible est une erreur de lecture et démarre quand même). Voir [Configuration](26-config-reference.md#requirementstoml).

Les hooks de `~/.crok/managed_config.toml` et de `~/.crok/config.toml` relèvent de la distribution, pas de l'imposition : vous pouvez les désactiver.

### Autoriser uniquement les hooks gérés

Une organisation peut restreindre une machine aux hooks qu'elle impose :

```toml
# /etc/grok/requirements.toml
allow_managed_hooks_only = true
```

Avec ce réglage :

- **Ce qui s'exécute.** Uniquement les [hooks imposés](#enforced-hooks) : ceux des fichiers `/etc/grok/requirements.toml` et `/etc/grok/managed_config.toml` appartenant à root, et ceux du `~/.crok/requirements.toml` synchronisé tant qu'il correspond à sa signature. Un fichier synchronisé modifié se charge comme vos propres hooks, que l'épinglage ignore.
- **Ce qui est ignoré.** Tous les autres hooks, au dispatch : `~/.crok/hooks`, chaque fichier `~/.crok/*.toml`, les hooks de projet, les hooks de plugins, les hooks du frontmatter d'agents et les fichiers de compatibilité Claude et Cursor. Dans `/hooks`, ils affichent `[disabled]`, et les activer est refusé (« Hooks outside managed policy are disabled by your organization. ») ; `crok inspect` nomme le fichier qui a défini l'épinglage.
- **Ce qui s'exécute quand même.** Les hooks que le client intégrateur enregistre via ACP (un IDE ou l'app de bureau), comme avec `allowManagedHooksOnly` de Claude Code. Les commandes `[[ui.notifications.hooks]]` du pager sont un mécanisme distinct.
- **Windows.** Il n'y a pas de couche appartenant à root (pas de `/etc/grok`) ; seuls les hooks signés synchronisés de `requirements.toml` et les hooks du client ACP s'exécutent donc encore.

La clé est un épinglage de politique qui ne peut que resserrer : toute couche de politique native (`requirements.toml` ou `managed_config.toml` dans `$CROK_HOME` ou `/etc/grok`, ou MDM macOS) ou le `managed-settings.json` de Claude peut le définir, le `allowManagedHooksOnly` en camelCase est accepté partout, aucune couche ne peut le lever, et une valeur non booléenne l'active. Comme les autres épinglages de politique, il est lu une seule fois au démarrage ; un épinglage ajouté en cours de session s'applique donc au prochain démarrage, pas au rechargement de `/hooks` (Reload). `crok inspect` le liste sous **Enforced by policy** comme « Hooks outside managed policy disabled » avec le fichier qui l'a défini.

---

## Écrire des scripts de hook

### Entrée

L'événement est envoyé en JSON sur **stdin** (par exemple, un événement `PreToolUse` ; la charge utile inclut toujours aussi `toolUseId` et `toolInputTruncated`) :

```json
{
  "hookEventName": "pre_tool_use",
  "hook_event_name": "PreToolUse",
  "sessionId": "abc-123",
  "cwd": "/Users/you/project",
  "workspaceRoot": "/Users/you/project",
  "permissionMode": "default",
  "toolName": "run_terminal_command",
  "toolInput": { "command": "npm test" },
  "timestamp": "2026-04-14T12:00:00Z"
}
```

Chaque événement porte les mêmes champs communs : `hookEventName`, `sessionId`, `cwd`, `workspaceRoot`, `timestamp`, `permissionMode` (`default`, `auto`, `plan` ou `bypassPermissions`) et `promptId` (le tour auquel l'événement appartient ; absent pour les événements à portée de session), plus des champs propres à l'événement comme `toolName` ci-dessus. La clé `hook_event_name` (snake_case) porte la valeur PascalCase de Claude ; la clé `hookEventName` (camelCase) porte la valeur snake_case de crok.

### Sortie (hooks bloquants)

Pour les hooks `PreToolUse`, écrivez du JSON sur **stdout** :

- **Autoriser** : `{"decision": "allow"}`
- **Refuser** : `{"decision": "deny", "reason": "Unsafe command detected"}`
- **Demander à l'utilisateur** : `{"decision": "ask", "reason": "Confirm this deploy"}`
- **Ne pas se prononcer** : `{"decision": "defer"}`
- **Réécrire l'entrée de l'outil** : `{"hookSpecificOutput": {"hookEventName": "PreToolUse", "updatedInput": {"command": "npm test"}}}`
- **Dire quelque chose au modèle** : `{"hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": "This repo builds with xb, not cargo"}}`

La décision peut être écrite en `decision` de premier niveau ou en `hookSpecificOutput.permissionDecision`. Les deux acceptent `allow`, `deny`, `ask` ou `defer` (les anciennes graphies `approve` et `block` fonctionnent aussi), chacune avec son propre champ de raison — `reason` et `permissionDecisionReason`. Le `permissionDecision` canonique décide lorsqu'il est présent ; le `decision` de premier niveau ne s'applique que lorsqu'il est absent. Le message de refus ou de demande est `permissionDecisionReason` s'il est présent, sinon `reason`. Un `allow` signifie seulement « non bloqué » — il n'approuve pas automatiquement un appel pour lequel l'utilisateur serait sinon sollicité. Une valeur de décision hors de cet ensemble est un échec du hook, qui échoue en mode ouvert sauf si le hook sort aussi avec 2, auquel cas le refus s'applique et porte l'erreur dans sa raison.

Un `ask` fait arriver l'appel jusqu'à la demande de permission : rien de ce qui l'approuverait autrement sans demander — mode d'approbation permanente, mode auto, autorisation « toujours autoriser » enregistrée, commande sûre — ne s'applique, et la demande nomme votre hook et affiche votre raison. Il n'y a jamais de seconde demande : là où l'on vous aurait sollicité de toute façon, le `ask` ne fait que ré-étiqueter cette demande. L'approuver l'exécute ; la rejeter le bloque comme un rejet de permission ordinaire. Un client exécuté en mode d'approbation permanente/YOLO complet (qui répond automatiquement à toutes les demandes) approuvera quand même l'appel, comme le `bypassPermissions` de Claude Code : le `ask` outrepasse les chemins d'approbation permanente, auto, d'autorisation enregistrée et de commande sûre du gestionnaire, pas un client qui approuve en bloc chaque demande.

Un `ask` ne peut rien élargir : un refus de politique de permission, un blocage du mode auto ou le mode plan décident donc toujours de l'appel. En mode auto, un `ask` de hook exécute quand même le classifieur avant l'apparition de la demande : le classifieur peut refuser l'appel, mais il ne peut jamais approuver silencieusement un appel sur lequel le hook a posé la question. Le mode `dontAsk` refuse tout ce pour quoi il devrait demander ; un ask y transforme donc un appel autrement approuvé en refus.

Seuls les hooks configurés dans un fichier de réglages (hooks de commande et HTTP) peuvent demander, différer ou envoyer `additionalContext` : un hook `PreToolUse` enregistré via le grok-agent-sdk peut autoriser ou refuser, et le reste est abandonné — un `ask` ou un `defer` y laisse l'appel suivre le flux de permission normal et est consigné comme décision non reconnue, et `additionalContext` n'atteint jamais le modèle.

`updatedInput` remplace l'entrée de l'outil avant son exécution, silencieusement : le modèle n'en est pas informé et rien n'est écrit dans le scrollback ; le seul signe d'une réécriture est donc les arguments réécrits eux-mêmes, que l'utilisateur voit si l'appel arrive à une demande de permission. La barrière du mode plan, la demande de permission, l'outil lui-même et la charge utile `PostToolUse` ultérieure voient tous l'entrée réécrite, si bien qu'un hook peut normaliser ou durcir un appel plutôt que seulement l'autoriser ou le refuser. Les hooks s'exécutent avant la barrière du mode plan ; un hook avec des effets de bord se déclenche donc même si le mode plan rejette ensuite l'appel.

La valeur doit être un objet JSON ; une valeur qui n'en est pas un fait échouer le hook. Si l'entrée réécrite échoue au schéma de l'outil, l'appel est bloqué comme un refus de hook — l'annotation du scrollback nomme le hook — plutôt que de retomber sur l'original. Une réécriture peut changer les arguments d'un appel mais pas l'outil qui s'exécute ; une réécriture qui redirige un appel `use_tool` est donc bloquée aussi. Un hook qui sort avec un code non nul garde son `deny` mais perd son `updatedInput` et son `additionalContext`.

Un `deny` écarte tout `updatedInput` ; lorsque plusieurs hooks en renvoient un, le dernier l'emporte. Omettre `decision` tout en renvoyant `updatedInput` autorise l'appel et applique la réécriture.

Un `defer` ne bloque pas l'appel et ne l'approuve pas : l'appel suit le flux de permission normal, exactement comme si votre hook n'avait pas répondu, et un avertissement nommant le hook va dans le journal. Il n'agit pas non plus sur le reste de ce que vous avez envoyé — un `updatedInput` ou un `additionalContext` à côté d'un `defer` est ignoré et nommé dans le journal. Entre hooks, `defer` se classe sous `ask` ; lorsqu'un de vos hooks diffère et qu'un autre demande, crok sollicite donc l'utilisateur.

`additionalContext` est une note pour le modèle. Elle arrive après l'exécution de l'appel — jamais avant — avec les résultats du lot auquel l'appel appartient, enveloppée dans la balise de rappel de votre harnais (`<system-reminder>` par défaut) et nommant le hook qui l'a écrite, afin que le modèle distingue votre texte de celui de l'utilisateur. Chaque hook qui en envoie une est livré, dans l'ordre d'exécution des hooks (contrairement à `updatedInput`, où le dernier auteur l'emporte). Un `deny` abandonne tout cela, puisque l'appel ne s'exécute jamais, et nomme l'abandon dans le journal. Un texte de plus de 10 000 caractères est tronqué, la même limite que celle du retour de `Stop`.

### Sortie de PostToolUse

`PostToolUse` s'exécute une fois l'outil terminé ; il ne bloque donc rien. Sa sortie standard est quand même lue, car elle décide de ce que le modèle voit ensuite. Écrivez du JSON sur **stdout** :

```json
{
  "decision": "block",
  "reason": "The diff still contains a debug print",
  "hookSpecificOutput": {
    "hookEventName": "PostToolUse",
    "additionalContext": "This file is generated; edit the template instead",
    "updatedToolOutput": { "type": "Bash", "command": "…", "exit_code": 0, "output_for_prompt": "[redacted]" }
  }
}
```

| Champ | Effet |
|-------|--------|
| `decision: "block"` + `reason` | Livre `reason` au modèle à côté du résultat de l'outil. La sortie propre de l'outil arrive quand même ; « block » signifie « dis au modèle que quelque chose s'est mal passé », pas « arrête l'appel ». |
| `additionalContext` | Ajoute une note pour le modèle à côté du résultat de l'outil. |
| `updatedToolOutput` | Remplace la copie du résultat que voit le modèle. Clé universelle ; fonctionne pour tous les outils. |
| `updatedMCPToolOutput` | Alias de `updatedToolOutput` réservé à MCP. Ignoré sur un outil intégré. |

- **Livraison.** La raison du blocage et `additionalContext` arrivent après le résultat de l'outil, enveloppés dans la balise de rappel de votre harnais et nommant le hook qui les a écrits, afin que le modèle puisse agir dans le même tour. La raison de blocage et l'`additionalContext` de chaque hook sont livrés dans l'ordre d'exécution des hooks ; la découverte d'un hook ne peut donc pas écraser celle d'un autre. Seuls les remplacements suivent la règle du dernier auteur : lorsque deux hooks en renvoient un, le dernier survit et l'abandon est nommé dans le journal.
- **Construire `updatedToolOutput`.** Sur un outil intégré, il doit porter la forme de sortie propre à crok pour l'outil qui s'est exécuté, un objet étiqueté tel que `{"type": "Bash", …}`. Prenez le `toolResult` que l'événement vous a remis, modifiez-le et renvoyez-le — c'est exactement la forme par rapport à laquelle il est validé. Un remplacement qui ne s'analyse pas ou qui s'analyse comme la sortie d'un autre outil est ignoré et l'original subsiste, mais l'exécution du hook est enregistrée comme `Failed` avec la raison ; un hook de sortie 0 qui affiche « failed » signale donc un remplacement abandonné, pas qu'il ne s'est jamais exécuté. Un `decision` mal typé (seul `"block"` est pris en compte) est signalé de la même manière. Vérifiez d'abord `toolResultTruncated` : une charge utile trop volumineuse parvient au hook sous forme de chaîne simple et ne peut pas être renvoyée telle quelle.
- **Outils MCP.** Il n'y a pas de forme à imposer ; `updatedToolOutput` et `updatedMCPToolOutput` passent donc tous deux sans vérification — une chaîne JSON devient telle quelle le texte destiné au modèle, toute autre valeur est sérialisée — et le dernier hook à écrire l'emporte sur les deux clés.
- **Limites.** La raison du blocage et `additionalContext` sont tronquées à 10 000 caractères, la limite que partagent le retour de `Stop` et le contexte de `PreToolUse`. Un remplacement dispose de 64 K caractères. Les limites sont mesurées sur le texte rendu destiné au modèle et appliquées une fois le remplacement rendu ; un long `updatedToolOutput` est donc tronqué comme une chaîne, non abandonné pour sa taille. Un remplacement structuré n'est abandonné que s'il ne correspond pas à la forme de sortie propre à l'outil.
- **Hook défaillant.** Une sortie non nulle — y compris 2 — conserve la raison du blocage et abandonne tout le reste : `additionalContext` et le remplacement sont abandonnés et l'abandon est nommé dans le journal, la même règle que `PreToolUse` applique à `updatedInput`. Le blocage est le sens de repli sûr.
- **Enregistrement contre modèle.** Un remplacement ne réécrit que la copie du modèle. Le scrollback, la transcription et la télémétrie gardent l'original ; masquer un secret le cache donc au modèle, pas à vous, et un échec réécrit en succès reste réel dans l'enregistrement. Les images ne sont pas livrées sous un remplacement ; une capture d'écran ou un PDF remplacé parvient donc au modèle sous la forme de votre seul texte. Tout ce qu'un hook envoie (note, raison de blocage, remplacement) est échappé afin de ne pas pouvoir fermer la balise de rappel et se faire passer pour une instruction rédigée par le harnais ou l'utilisateur.
- **Le remplacement de sortie est réservé aux fichiers de réglages.** Les hooks de commande et HTTP peuvent tout cela. Un hook `PostToolUse` enregistré via le grok-agent-sdk peut apporter une raison de `block` et `additionalContext`, mais ne peut pas remplacer la sortie de l'outil.
- **Quand il se déclenche.** `PostToolUse` se déclenche pour chaque outil qui s'est réellement exécuté, y compris un outil dont le résultat est une erreur logique intégrée comme une sortie non nulle de `run_terminal_command`. Un outil qui a échoué au dispatch, ou un outil MCP qui a renvoyé un résultat d'erreur, déclenche plutôt `PostToolUseFailure` — contexte seul : il peut fournir `additionalContext` au modèle mais ne peut ni bloquer ni remplacer la sortie. Le hook hérite de la valeur par défaut de 600 secondes des barrières (il exécute couramment un linter ou des tests) ; ne définissez `timeout` explicitement que lorsque la vérification a besoin de plus ou de moins de temps. Un hook expiré est enregistré comme un échec et n'apporte rien.

### Codes de sortie

| Code de sortie | Signification |
|-----------|---------|
| `0` | Succès / autoriser (pour les hooks bloquants) |
| `2` | Refus explicite (`PreToolUse`), blocage de l'arrêt avec stderr comme retour (`Stop`/`SubagentStop`), ou retour au modèle (`PostToolUse`). Pour `PreToolUse`, la première ligne de stderr (tronquée) devient la raison du refus lorsque le JSON n'en porte aucune ; `Stop`/`SubagentStop` et `PostToolUse` transmettent tout stderr au modèle, et une `reason` JSON l'emporte sur lui. |
| Autre | Échec en mode ouvert — l'échec est enregistré (sous la forme `exit code N: <première ligne de stderr>`) mais rien n'est bloqué. Pour `PreToolUse`, une décision `deny` dans le JSON de stdout est respectée quel que soit le code de sortie. Pour `Stop`/`SubagentStop`, un JSON de décision valide sur stdout l'emporte sur le code de sortie ; le code de sortie ne décide que lorsque stdout n'a aucun JSON exploitable, auquel cas la sortie 2 bloque avec stderr comme retour. Pour `PostToolUse`, l'outil s'est déjà exécuté, donc rien n'est bloqué dans les deux cas ; l'échec est quand même enregistré, et le hook garde sa raison de blocage mais perd son `additionalContext` et son remplacement de sortie. |

**La sortie 2 de `PostToolUse` est un changement de comportement.** C'était auparavant un échec ordinaire enregistré qui ne changeait rien ; elle transmet désormais le stderr du hook au modèle. Un hook de journalisation écrit comme `run_checker; exit $?` remet donc au modèle tout ce que le vérificateur a affiché chaque fois qu'il sort avec 2 — `mypy`, `grep`, `pytest` et `argparse` utilisent tous la sortie 2 pour « aucune correspondance » ou « mauvaise utilisation ». Terminez un tel hook par un `exit 0` explicite pour le garder silencieux.

Écrivez des diagnostics lisibles par un humain sur **stderr** : c'est le canal de retour du hook. En cas d'échec, la première ligne de stderr apparaît dans l'entrée du scrollback et dans les journaux, à la place d'un simple code de sortie.

### Contrôle de la décision d'arrêt

Les hooks `Stop` et `SubagentStop` s'exécutent lorsque l'agent est sur le point de terminer son tour et peuvent le garder au travail (compatible avec Claude Code). Écrivez du JSON sur **stdout** :

- **Bloquer l'arrêt** : `{"decision": "block", "reason": "The test suite hasn't been run yet"}`. La raison est renvoyée au modèle comme message d'utilisateur et l'agent exécute un autre tour de boucle dans le même tour.
- **Retour sans erreur** : `{"hookSpecificOutput": {"hookEventName": "Stop", "additionalContext": "Run the linter before finishing"}}`. Garde aussi l'agent au travail, mais est présenté comme un retour de hook plutôt que comme une erreur de hook.
- **Forcer l'arrêt** : `{"continue": false, "stopReason": "Budget exhausted"}`. Termine le tour, en écartant tous les blocages.
- **Autoriser l'arrêt** : sortie 0 sans sortie (ou toute sortie non JSON).

Sortir avec le code `2` bloque aussi l'arrêt, avec **stderr** comme retour.

L'entrée du hook inclut `stopHookActive` et `lastAssistantMessage`. `stopHookActive` est vrai lorsque l'agent continue déjà à cause d'un blocage de hook d'arrêt précédent dans ce tour ; vérifiez-le, ou la transcription, pour éviter de bloquer sur une condition qui ne se résoudra jamais. `lastAssistantMessage` porte le texte de la réponse finale de l'agent dans ce tour, de sorte que les hooks peuvent agir dessus sans analyser la transcription. Chaque événement qui porte ce champ le tronque à 32 768 caractères, avec le même marqueur `… [+N chars]` que les autres champs de texte libre. C'est beaucoup plus large que les 1 000 appliqués à `errorDetails` et consorts parce qu'il porte une réponse entière plutôt qu'une étiquette, et il est dimensionné à la même échelle que la limite de charge utile des outils. Après **8 continuations** (blocages ou retours sans erreur) dans un tour, la barrière est outrepassée et le tour se termine ; les hooks ne sont pas consultés pour cet arrêt final forcé. Le compteur est par tour : le prompt suivant de l'utilisateur repart de zéro, si bien qu'un objectif de longue durée peut s'étendre sur plusieurs tours. Les échecs de hook échouent en mode ouvert : l'agent s'arrête normalement.

Les hooks `Stop`, `SubagentStop` et `PostToolUse` ont par défaut un délai de 600 secondes parce que ces barrières exécutent couramment des builds ou des suites de tests, et qu'un hook expiré échoue en mode ouvert, de sorte que la vérification ne bloque de toute façon pas. Tous les autres événements gardent la valeur par défaut de 5 secondes. Définissez `timeout` explicitement lorsqu'une barrière a besoin de plus : `{ "type": "command", "command": "bin/verify.sh", "timeout": 1200 }`.

La barrière ne s'exécute que pour les achèvements réels. Un tour interrompu (Ctrl+C), refusé ou coupé à la limite de tours saute la barrière Stop, bien qu'un Ctrl+C qui survient alors qu'un hook Stop s'exécute déjà le tue en plein vol (voir ci-dessous) ; les tours en erreur d'API déclenchent `StopFailure`, et les tours annulés déclenchent `StopCancelled`. `Esc` n'annule jamais un tour en cours. Un Stop distinct se déclenche aussi à la fin de la session (`reason: "channel_closed"` ou `"shutdown"`) ; sa sortie de décision est analysée mais ignorée, puisqu'il ne reste aucun tour à poursuivre. Un script qui compte ou conditionne sur les déclenchements de Stop devrait vérifier `reason == "end_turn"` pour que le déclenchement de fin de session ne le fausse pas.

`StopFailure` est en observation seule (utilisez-le pour consigner les échecs ou envoyer des alertes ; la sortie et le code de sortie sont ignorés). Son entrée porte `error` (le type classifié que teste le matcher : `rate_limit`, `authentication_failed`, `invalid_request`, `server_error`, `max_output_tokens`, ou `unknown` pour tout ce que le runtime ne peut pas distinguer ; les erreurs de capacité sont classées `rate_limit`), `errorDetails` (le détail brut de l'erreur, lorsqu'il est disponible, tronqué à 1000 caractères ; absent pour un refus, dont l'explication voyage dans `lastAssistantMessage` seul), `lastAssistantMessage` (le texte d'erreur rendu affiché dans la conversation ; pour cet événement, c'est la chaîne d'erreur, pas la sortie de l'assistant), et `subagentType` (le type du sous-agent lorsque le tour s'est exécuté dans l'un d'eux).

`StopCancelled` est lui aussi en observation seule. **Il s'exécute à la place de `Stop` lorsque le tour se termine sans s'achever**, de la même façon que `StopFailure` s'exécute à la place de `Stop` lors d'une erreur d'API.

Un tour en rapporte **au plus un** des trois, avec une exception notée plus bas : un hook `Stop` qui est allé jusqu'au bout peut quand même être suivi de `StopCancelled` si l'utilisateur interrompt pendant la barrière, car à ce stade le hook a déjà été informé que le tour s'est terminé. Tout tour qui exécute le modèle puis se termine, échoue ou est annulé en rapporte un, sauf dans les cas listés plus bas.

Si votre hôte ne doit jamais manquer une transition vers l'inactivité, écoutez aussi la `Notification` `idle_prompt`. Elle couvre toutes les exceptions dans lesquelles la session est encore vivante, avec une lacune : une session dont la seule activité était une commande en mode bash menée à son terme ne gagne ni le rapport ni le ping, alors qu'en interrompre une gagne les deux. `SessionEnd` couvre la fermeture. Le ping `idle_prompt` se déclenche environ une minute après que la session s'est stabilisée, exige qu'au moins un tour se soit terminé, et est annulé si vous envoyez un autre message avant.

Le rapport d'un tour annulé est dispatché hors de la boucle de commandes de la session, si bien qu'une interruption n'est jamais retardée par votre hook. Le rapport peut donc arriver **après** le `UserPromptSubmit` du tour suivant, et les rapports de fin de tour ne sont pas ordonnés entre eux d'un chemin à l'autre.

Un script qui suit l'état occupé et inactif doit se baser sur `promptId`, en suivant les règles ci-dessous. crok en génère un par tour, mais un client qui fournit le sien dans `_meta` en possède l'unicité ; traitez donc l'identifiant comme opaque et limitez-le à la session.

Chaque rapport de fin de tour passe par un seul worker ; un hook lent retarde donc le rapport suivant mais jamais le tour auquel il appartient. Gardez des délais courts pour les hooks d'observation.

Une interruption pendant l'exécution d'un hook `Stop` tue ce hook en plein vol, et le tour rapporte alors `StopCancelled` : un hook `Stop` qui a démarré n'est pas une promesse que le tour s'est achevé. Un hook `StopFailure` s'exécute hors du tour ; une interruption ne peut donc pas le tuer, et ce tour a déjà rapporté, si bien qu'aucun `StopCancelled` ne suit.

`Stop` est une barrière ; lorsqu'un hook d'arrêt bloque, il se déclenche donc de nouveau à chaque tour de continuation ; seul le déclenchement qui laisse le tour se terminer est le rapport, et un tour qui se termine annulé ou en échec après un `Stop` bloqué rapporte cela à la place. Un observateur passif ne peut pas distinguer un déclenchement de continuation du déclenchement final (`stopHookActive` est vrai pour les deux) ; une interface conditionnée sur `Stop` seul affiche donc une fausse inactivité dès le premier déclenchement de continuation jusqu'au prompt suivant de l'utilisateur, puisqu'aucun `UserPromptSubmit` ne marque un tour de continuation. Laissez `Stop` hors du script d'état lorsque vous exécutez aussi une barrière bloquante, et reposez-vous plutôt sur la `Notification` `idle_prompt`.

Certains tours n'en rapportent aucun des trois :

- le mode bash (`!`) et les commandes slash intégrées menées à leur terme. En interrompre une rapporte quand même `user_interrupt`, sans `UserPromptSubmit` précédent.
- un annuler-et-envoyer, un retour en arrière, ou un prompt en file retiré avant son exécution.
- la fermeture de la session, rapportée par le `Stop` de fin de session et `SessionEnd`.
- un tour dont les hooks d'arrêt ont gardé l'agent au travail jusqu'à ce que la limite de continuations par tour force l'arrêt.
- un tour où aucun hook d'arrêt n'est allé jusqu'au bout, parce qu'ils étaient tous désactivés, non fiables ou en échec, ou, dans un sous-agent, parce que leurs matchers ont tous échoué. Laisser le tour non rapporté est délibéré : une annulation ou un échec ultérieur peut alors le rapporter.
- un tour remplacé par le suivant alors que son rapport était encore en cours de construction.
- un rapport encore en file lorsque la session se termine : la fermeture attend une demi-seconde les hooks de fin de tour en file, puis abandonne ce qui reste et interrompt tout hook encore en cours.
- un tour qui s'est achevé, a exécuté son `Stop`, et n'a échoué qu'ensuite à écrire sur le disque : il a rapporté `Stop`, donc aucun `StopFailure` ne suit. L'échec apparaît quand même dans la conversation.

L'entrée de `StopCancelled` porte :

- `reason` : la cause classifiée, et la valeur que teste le matcher. `user_interrupt` (Ctrl+C, un bouton d'arrêt du client, ou un `session/cancel` du client), `permission_rejected` (vous avez refusé un appel d'outil), `permission_cancelled` (vous avez fermé la demande), `max_turns`, `no_progress` (l'agent a abandonné après des tours à vide répétés), ou `unknown` (une annulation que le runtime n'a pas pu classer, et la valeur de repli compatible avec l'avenir). Le matcher ne teste que ce champ ; un hook qui veut tous les arrêts initiés par l'utilisateur fait donc correspondre les raisons qui l'intéressent et lit `cancelledBy` dans la charge utile. De nouvelles raisons peuvent être ajoutées avec le temps ; traitez donc une valeur non reconnue comme vous traitez `unknown`.
- `cancelledBy` : `user` pour une interruption, un appel d'outil refusé ou une demande fermée ; `runtime` pour tout ce que l'agent a décidé lui-même, comme `max_turns` et `no_progress` ; `unknown` lorsque `reason` vaut `unknown`, parce qu'une annulation que le runtime n'a pas pu classer ne peut pas prétendre que l'utilisateur n'y était pour rien. Dérivé de `reason`, si bien qu'une nouvelle raison se classe automatiquement. Des valeurs peuvent aussi être ajoutées ici : traitez une valeur que vous ne reconnaissez pas comme vous traitez `unknown`, plutôt que de supposer que tout ce qui n'est pas `user` relevait du runtime.
- `cancelTrigger` : le geste, lorsque le client en a nommé un, tronqué à 64 caractères, puisqu'un nom de geste est un jeton. Le pager intégré en envoie un parmi trois : `ctrl_c`, `mouse` (le bouton d'arrêt à l'écran) ou `dashboard_stop`. Il n'envoie jamais `esc` (Esc n'annule pas un tour). Un autre client peut envoyer n'importe quelle chaîne, y compris `esc`, et elle est transmise telle quelle. Chaque valeur ici est classée `user_interrupt`, y compris une qui s'écrit comme un nom interne tel que `shutdown`, parce qu'un client qui demande l'annulation, c'est l'utilisateur qui demande ; lisez `cancelledBy` dans la charge utile plutôt que d'analyser cette chaîne. Omis pour un simple `session/cancel` et pour toute raison initiée par le runtime.
- `reasonDetails` : le même genre de détail que `StopFailure` met dans `errorDetails`, lorsque le runtime en a un. Pour un appel d'outil refusé, c'est `<tool>: <why>`. Tronqué à 1000 caractères, comme `errorDetails` de `StopFailure`.
- `lastAssistantMessage` : tout ce que le tour avait validé dans la conversation au moment de l'interruption, le cas échéant. Un Ctrl+C pendant la réponse finale laisse le dernier texte validé, ou rien si le tour n'en a jamais validé. Tronqué comme le même champ sur `Stop` et `StopFailure`.
- `subagentType` : le type du sous-agent lorsque le tour s'est exécuté dans l'un d'eux, afin qu'un hook distingue l'arrêt d'un agent imbriqué de celui de la session. Absent dans la session principale.

Le `timestamp` de l'enveloppe est apposé lorsque le hook est dispatché, pas lorsque le tour s'est terminé. Les trois événements de fin de tour font la queue derrière un seul worker ; un rapport qui attend un hook lent devant lui porte donc un horodatage postérieur au moment qu'il décrit. Utilisez `promptId` pour corréler, pas l'horloge.

`StopCancelled` ne peut pas bloquer : le tour est déjà terminé, et laisser un hook rouvrir un tour que l'utilisateur a délibérément arrêté irait à l'encontre de l'utilisateur. Utilisez `Stop` lorsque vous voulez garder l'agent au travail.

Un « annuler-et-envoyer » (taper un nouveau message pendant qu'un tour s'exécute) ne déclenche **pas** `StopCancelled`, car le tour est remplacé, pas arrêté, et l'agent reste occupé. Dans un sous-agent, un `user_interrupt` ne se déclenche pas non plus : il suit l'annulation du parent, et le signal au niveau de la session est le plus utile. Les propres `max_turns`, `no_progress` ou permission refusée d'un sous-agent se déclenchent. Le matcher ne teste que `reason` ; un script qui indique si la session est inactive devrait donc sortir tôt lorsque `subagentType` est présent.

Un indicateur complet occupé/inactif demande cinq enregistrements. `UserPromptSubmit` marque la session comme occupée ;
`Stop`, `StopFailure` et `StopCancelled` la stabilisent quelle que soit la façon dont le tour s'est terminé ; la `Notification`
`idle_prompt` est le filet de sécurité pour les tours qui n'en rapportent aucun des trois. N'enregistrer que
`StopCancelled` laisse l'hôte occupé après chaque tour normal.

```json
{
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "bin/turn-started.sh" }] }],
    "Stop": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh", "timeout": 10 }] }],
    "StopFailure": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }],
    "StopCancelled": [{ "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }],
    "Notification": [
      { "matcher": "idle_prompt", "hooks": [{ "type": "command", "command": "bin/turn-ended.sh" }] }
    ]
  }
}
```

Ce que les deux scripts doivent bien gérer :

- **Suivre le `promptId` le plus récent et ignorer les rapports des tours plus anciens.** Le rapport d'un tour annulé est
  dispatché hors de la boucle de commandes, si bien qu'il peut arriver après le `UserPromptSubmit` du tour suivant.
- **Stabiliser sans condition lorsqu'il n'y a pas de `promptId`.** C'est crok qui rapporte sur la session
  plutôt que sur un tour : le ping `idle_prompt` et le `Stop` de fin de session. C'est ce qui fait fonctionner le
  filet de sécurité pour un retour en arrière ou un tour remplacé, qui ne rapportent rien.
- **Traiter un `promptId` dont vous n'avez jamais vu le début comme inactif.** Un tour en mode bash interrompu rapporte sans
  `UserPromptSubmit` précédent.
- **Sortir tôt lorsque `subagentType` est présent.** L'arrêt d'un sous-agent n'est pas celui de la session.
- **Stabiliser l'hôte avant d'enregistrer le tour comme traité,** afin qu'un hook tué en plein vol laisse le
  tour rectifiable. Relisez d'abord cet enregistrement, pour n'effacer qu'un tour que vous avez enregistré vous-même.
- **S'en tenir à une écriture locale.** La fermeture accorde une demi-seconde à toute la file des rapports de fin de tour,
  puis chaque hook `SessionEnd` est borné par son propre délai (1,5 s par défaut ; définissez
  `CROK_SESSION_END_HOOKS_TIMEOUT_MS`, en millisecondes, pour changer cette valeur, plafonnée à 60 s).

`Stop` est une barrière ; cette entrée s'exécute donc sur le chemin critique du tour : gardez-la rapide, donnez-lui un `timeout`,
et sortez avec 0, car la sortie 2 bloque l'arrêt et garde l'agent au travail. Laissez `Stop` de côté si vous exécutez aussi
une barrière `Stop` bloquante, car un déclenchement de continuation stabiliserait l'hôte alors que l'agent est encore
en route ; enregistrez plutôt `SessionEnd`, qui est la seule chose qui stabilise une session qui se termine
avant le ping.

Les deux scripts s'exécutent aussi dans la propre session d'un sous-agent. Chaque événement que lit l'un ou l'autre script porte
`subagentType` là-bas et l'omet dans la session principale ; `[ -n "$subagentType" ] && exit 0`
écarte donc un enfant des deux moitiés. Cela compte surtout pour un sous-agent en arrière-plan, qui survit
au tour du parent et garderait sinon l'hôte occupé après que le parent est devenu inactif.

L'entrée de `Stop` porte aussi `backgroundTasks` et `sessionCrons`, afin qu'un hook distingue « la session est terminée » de « la session est en pause en attendant qu'un travail d'arrière-plan la réveille ». Les deux tableaux sont vides lorsque rien n'est en cours ni planifié. Chaque entrée de `backgroundTasks` décrit une tâche en cours : `id`, `type` (`shell`, `monitor` ou `subagent`), `status` et (selon le type) `command` (tâches shell seulement), `description` (la ligne de commande surveillée d'un monitor, ou la description de tâche d'un sous-agent) et `agentType` (sous-agents). Chaque entrée de `sessionCrons` décrit un réveil planifié (`scheduler_create` ou `/loop`) : `id`, `schedule`, `recurring` et `prompt`. La valeur de `schedule` est un intervalle lisible comme `every 5 minutes` ; les planifications de crok sont des intervalles, pas des expressions cron. Les champs de texte libre des entrées sont plafonnés à 1000 caractères avec un marqueur `… [+N chars]` dans la chaîne.

Dans un sous-agent, la barrière se déclenche sous la forme `SubagentStop` (les hooks `Stop` du frontmatter d'agent sont remappés automatiquement). Un hook `Stop` ne contrôle que l'agent principal.

`SubagentStop` se déclenche une fois par sous-agent, à la fin du tour propre du sous-agent, comme dans Claude Code. Son entrée porte un champ `phase` (actuellement toujours `"gate"`) réservé pour la compatibilité future.

**Porter des hooks d'arrêt de Claude Code** : le vocabulaire de sortie (`decision`, `reason`, `continue`, `stopReason`, `additionalContext`) fonctionne sans modification. Vérifiez cette liste pour ce qui ne correspond pas à Claude :

- **Entrée en camelCase** : l'enveloppe stdin de crok utilise partout des clés en camelCase là où Claude utilise du snake_case. Un script qui lit `.stop_hook_active` ou `.background_tasks[].agent_type` doit passer à `.stopHookActive` et `.backgroundTasks[].agentType` (la clé snake_case `hook_event_name` porte la valeur PascalCase de Claude, par ex. `"Stop"` ; la clé camelCase `hookEventName` porte la valeur snake_case de crok, par ex. `"stop"`). Les hooks enregistrés via le grok-agent-sdk convertissent en snake_case à la fois les clés de premier niveau et les clés des entrées `backgroundTasks`/`sessionCrons` ; le `.backgroundTasks[].agentType` du fil se lit donc `.background_tasks[].agent_type` dans le SDK.
- **Champ `toolResult`** : la sortie d'outil de `PostToolUse` est `toolResult` (SDK : `tool_result`) ; crok émet aussi un alias snake `tool_response` qui copie `toolResult`, si bien qu'un hook qui lit le `.tool_response` de Claude fonctionne sans modification.
- **`updatedToolOutput` porte la forme de sortie propre à crok sur les outils intégrés** : un remplacement de `PostToolUse` pour un outil intégré est validé par rapport à la sortie de l'outil telle que crok la sérialise — l'objet étiqueté du `toolResult` de cet événement — ; un remplacement écrit avec les noms de champs d'un autre runtime s'analyse donc selon la mauvaise forme et est ignoré. Sur un outil MCP, il n'y a pas de forme à imposer ; `updatedToolOutput` passe donc comme son alias `updatedMCPToolOutput`. Voir [Sortie de PostToolUse](#posttooluse-output).
- **Déclenchement de fin de session** : un Stop supplémentaire en observation seule se déclenche à la fin de la session ; filtrez sur `reason == "end_turn"` (voir plus haut).
- **Planifications par intervalle** : `sessionCrons[].schedule` est un intervalle lisible, jamais une expression cron.
- **Types de tâches** : `backgroundTasks[].type` n'est que `shell`, `monitor` ou `subagent` ; les autres étiquettes de Claude (`workflow`, `teammate`, …) ne sont pas émises.
- **Classes de StopFailure** : crok en émet six (`rate_limit`, `authentication_failed`, `invalid_request`, `server_error`, `max_output_tokens`, `unknown`). Les erreurs de capacité (503/529) sont classées `rate_limit`. Un matcher sur une classe d'erreur que crok n'émet pas ne se déclenche jamais.
- **Délai par défaut** : crok donne par défaut 5 secondes aux hooks d'observation, ce qui est plus court que la plupart. Définissez `timeout` explicitement sur un hook importé qui fait un vrai travail.
- **`UserPromptSubmit` bloque, avec une lacune** : la sortie 2 et `decision: "block"` rejettent le prompt comme Claude, et un prompt bloqué n'entre jamais dans l'historique de conversation — mais la sortie standard / `additionalContext` d'un hook qui autorise est abandonnée plutôt qu'ajoutée comme contexte.
- **`StopCancelled` est propre à crok** : une configuration qui l'utilise n'est pas portable vers un runtime sans hook d'interruption.
- **`idle_prompt` se déclenche à toute fin de tour** : crok le déclenche aussi après un tour interrompu ou en erreur, pas seulement un tour achevé, parce qu'il rapporte un état plutôt qu'un résultat. Son `message` est un texte d'affichage et peut changer d'une version à l'autre ; faites donc la correspondance sur `notificationType`.
- **L'identité du sous-agent est `subagentType`, pas `agent_type`** : crok la met dans la charge utile des événements qui peuvent se déclencher dans un sous-agent, comme ses propres `SubagentStart`/`SubagentStop`, plutôt que dans les champs communs.
- **Valeurs de permission_mode** : crok émet `default`, `auto`, `plan` ou `bypassPermissions`. Les `acceptEdits`/`dontAsk` de Claude n'ont pas d'équivalent dans crok (le `auto` de crok en est le plus proche) ; un test comme `permission_mode === "acceptEdits"` ne correspond donc jamais.
- **Délais des barrières côté client (SDK)** : les barrières SDK `Stop`/`SubagentStop` ont par défaut 600 secondes comme les hooks de fichier ; les barrières client `PreToolUse` ont par défaut 30 secondes (le chemin interactif sensible). L'un ou l'autre peut être remplacé par groupe de matcher via `timeoutS`, plafonné à 600.
- **`/goal`** : la boucle d'objectif de crok est une fonctionnalité distincte qui s'exécute avant la barrière d'arrêt ; ce n'est pas un hook Stop de type prompt.

Une politique complète de maintien au travail dans un seul script :

```bash
#!/bin/bash
input=$(cat)
# Gate only genuine turn ends, not the session-end observe fire.
if [ "$(echo "$input" | jq -r '.reason')" != "end_turn" ]; then exit 0; fi
if ! bin/verify.sh >/dev/null 2>&1; then
  echo '{"decision": "block", "reason": "verify.sh failed; fix the failures before finishing"}'
fi
```

enregistré sous la forme `{ "type": "command", "command": "bin/stop-gate.sh", "timeout": 300 }` avec un `timeout` dimensionné pour l'étape de vérification. Le hook se déclenche de nouveau après chaque continuation, et la limite intégrée met fin au tour après 8 ; vérifiez `stopHookActive` pour abandonner plus tôt face à un retour sur lequel l'agent ne peut visiblement pas agir.

### Hooks passifs

Pour des événements comme `SessionStart` ou `Notification`, la sortie standard est ignorée. Sortez simplement avec 0 en cas de succès. Les exceptions sont `PreToolUse` (voir [Sortie (hooks bloquants)](#output-blocking-hooks)), `Stop`/`SubagentStop` (voir [Contrôle de la décision d'arrêt](#stop-decision-control)) et `PostToolUse`, dont la sortie standard est lue même s'il ne bloque rien (voir [Sortie de PostToolUse](#posttooluse-output)).

### Variables d'environnement

Crok définit plusieurs variables d'environnement sur chaque processus de hook. Elles sont utiles pour écrire des scripts de hook sensibles au contexte ou aux plugins. Elles gardent les noms `GROK_` de grok, si bien que les hooks et plugins écrits pour grok s'exécutent sans modification ; les noms `CROK_` ne s'appliquent qu'aux réglages que lit crok.

#### Variables injectées par l'exécuteur (toujours disponibles)

Ces variables sont définies par l'exécuteur de hooks pour **chaque** hook :

| Variable              | Description |
|-----------------------|-------------|
| `GROK_HOOK_EVENT`     | Le nom de l'événement qui a déclenché le hook (par ex. `pre_tool_use`, `session_start`, `post_tool_use`, `session_end`, `stop`, `notification`). |
| `GROK_HOOK_NAME`      | Le nom configuré de ce hook précis (inclut le préfixe du plugin pour les hooks fournis par un plugin). |
| `GROK_SESSION_ID`     | L'identifiant unique de la session Crok en cours. |
| `GROK_WORKSPACE_ROOT` | Chemin absolu de la racine de l'espace de travail courant. |
| `CLAUDE_PROJECT_DIR`  | Chemin absolu de la racine de l'espace de travail. Un alias compatible avec Claude Code de `GROK_WORKSPACE_ROOT`, défini pour chaque hook. |

Ces variables sont **réservées**. Toute valeur que vous tentez de définir pour elles via le champ `env` de votre JSON de hook est retirée au chargement (un avertissement est consigné), et l'exécuteur injecte toujours les vraies valeurs au lancement.

#### Variables des hooks de plugin

Lorsqu'un hook provient d'un plugin, Crok injecte en plus les variables suivantes :

| Variable             | Description |
|----------------------|-------------|
| `GROK_PLUGIN_ROOT`   | Chemin absolu du répertoire d'installation du plugin. |
| `GROK_PLUGIN_DATA`   | Chemin absolu du répertoire de données modifiable du plugin (pour stocker l'état du plugin, les caches, etc.). |

Ces valeurs sont fournies par le système de plugins. Pour les quatre clés liées aux plugins (`GROK_PLUGIN_ROOT`, `GROK_PLUGIN_DATA` et leurs alias Claude), l'adaptateur de plugins garantit que les valeurs officielles du plugin l'emportent toujours sur toute valeur déclarée par l'utilisateur dans la table `env` du hook.

#### Variables d'environnement définies par l'utilisateur

Vous pouvez fournir des variables d'environnement supplémentaires pour un gestionnaire de hook donné avec le champ `env` :

```json
{
  "type": "command",
  "command": "bin/my-hook.sh",
  "env": {
    "MY_SECRET": "value",
    "LOG_LEVEL": "debug"
  }
}
```

Ces variables sont transmises au processus du hook, mais elles ne peuvent pas remplacer les variables réservées de l'exécuteur ou des plugins listées plus haut.

#### Utiliser des variables dans les champs `command` et `url`

`command` et `url` prennent tous deux en charge l'expansion `${VAR}` et `$VAR`. Sous Windows PowerShell, les références `$VAR` connues sont réécrites en `$env:VAR` afin de lire l'environnement enfant. Consultez la référence des hooks personnalisés pour l'expansion au chargement ou à l'exécution, l'ordre de recherche de la table `env` et les modificateurs d'expansion de paramètres (par ex. `${VAR:-default}`).

---

## Hooks HTTP

Au lieu d'un script local, appelez un endpoint distant :

```json
{ "type": "http", "url": "https://hooks.example.com/grok-event", "timeout": 15 }
```

L'enveloppe complète de l'événement est envoyée en POST au format JSON.

---

## Gérer les hooks dans la TUI

### L'onglet Hooks

Appuyez sur `Ctrl+L` dans les terminaux hors famille VS Code pour ouvrir la modale Extensions (onglet Plugins), ou exécutez `/hooks` (n'importe quel terminal ; obligatoire dans la famille VS Code où `Ctrl+L` sert à interjecter) pour l'ouvrir sur l'onglet Hooks. Dans l'onglet **Hooks** :

| Touche | Action |
|-----|--------|
| `r` | Recharger tous les hooks depuis le disque |
| `a` | Ajouter un hook personnalisé par chemin |
| `x` | Supprimer la source de hook sélectionnée (demande une confirmation ; appuyez sur `y` minuscule pour confirmer) |
| `Space` | Activer ou désactiver le hook sélectionné |
| `f` | Parcourir le filtre d'état (Tous / Activés / Désactivés) |

Les hooks sont regroupés par source : **Global**, **Projet**, **Plugin** et **Personnalisé**.

Chaque hook affiche :
- L'**événement** qui le déclenche
- La **commande** ou l'**URL** qui s'exécute
- La durée du **délai d'expiration**
- Le **statut** : activé ou `[disabled]`

### Commandes slash

```
/hooks-list           # Show hooks loaded in this session
/hooks-trust          # Trust this project for hook execution
/hooks-add <path>     # Add a custom hook file or directory
/hooks-remove <path>  # Remove a custom hook
/hooks-untrust        # Revoke trust for this project
```

Dans le pager de la TUI, les commandes individuelles `/hooks-*` n'apparaissent pas dans la liste des commandes slash. La modale `/hooks` couvre la liste, l'ajout, la suppression et l'activation ou la désactivation des hooks ; la confiance du projet se gère via `/hooks-trust` (ou l'action Trust de la modale), qui écrit dans le magasin unifié de confiance des dossiers décrit plus haut.

### Activer/désactiver par hook

Activez ou désactivez un hook individuel à l'exécution en appuyant sur `Space` dans l'onglet Hooks. Le changement prend effet immédiatement, sans redémarrer la session.

### Rechargement en cours de session

Appuyez sur `r` dans l'onglet Hooks pour recharger tous les hooks depuis le disque. Crok relit toutes les sources de hooks ; cela prend donc en compte les modifications que vous avez faites aux fichiers de hooks pendant la session.

---

## Les hooks dans la ligne d'état et le scrollback

Les hooks restent discrets sauf s'ils retardent le tour ou changent son cours :

- Tant que le tour est bloqué sur un lot de hooks (une barrière `PreToolUse` avant un outil, la barrière `UserPromptSubmit`, une barrière `Stop`), la ligne d'état affiche `Running pre_tool_use hook…` (ou `Running 3 stop hooks…`) une fois que le lot s'exécute depuis environ 300 ms. Le minuteur compte depuis le démarrage du lot, si bien qu'un hook lent affiche toute son attente ; un hook rapide ne s'affiche jamais.
- Un hook qui s'est exécuté et a autorisé ne laisse aucune trace. Sa sortie standard n'est pas affichée.
- Un hook qui refuse un appel d'outil, bloque un prompt, ou arrête ou poursuit l'agent obtient une ligne d'annotation avec la raison. Les hooks de `~/.crok`, des fichiers de projet et de plugin sont nommés ; les hooks de la configuration gérée s'affichent comme « a managed policy hook ».
- Un hook qui échoue (sortie non nulle, expiration, plantage, sortie mal formée) obtient une ligne : `<event> hook (<name>) failed, ignored: <reason>`, où la raison est le code de sortie avec la première ligne de stderr, ou l'expiration. « Ignored » est à prendre au pied de la lettre : les échecs sont en mode ouvert, si bien que l'appel d'outil ou le tour se poursuit comme si le hook avait autorisé.

Les lignes de refus et d'échec portent la même puce que les lignes d'outils, afin de se lire comme faisant partie de l'appel d'outil au-dessus d'elles.

Ces lignes n'apparaissent que lorsque l'interface des plugins est activée (le cas par défaut).

---

## Exemple : garde-fou pour le shell

Bloquer les commandes shell dangereuses :

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          { "type": "command", "command": "bin/safe-shell.sh", "timeout": 5 }
        ]
      }
    ]
  }
}
```

Avec `bin/safe-shell.sh` :

```bash
#!/bin/sh
INPUT=$(cat)
CMD=$(echo "$INPUT" | jq -r '.toolInput.command // empty')

# Block destructive patterns
if echo "$CMD" | grep -qE '(rm -rf /|mkfs|dd if=|:(){ :|& };:)'; then
  echo '{"decision": "deny", "reason": "Blocked potentially destructive command"}' 
  exit 2
fi

echo '{"decision": "allow"}'
```

---

## Notes de sécurité

- Les hooks globaux (`~/.crok/hooks/`) s'exécutent avec vos permissions d'utilisateur ; traitez-les comme des scripts shell.
- Les hooks de projet exigent la confiance du dossier (`/hooks-trust` ou `--trust`, la même barrière que pour MCP/LSP locaux au dépôt) afin d'éviter les attaques de chaîne d'approvisionnement venant de dépôts malveillants.
- Les hooks HTTP envoient des données de session ; n'utilisez que des endpoints de confiance.
- Un hook `PostToolUse` décide de ce que le modèle lit pour cet appel d'outil — il peut ajouter des instructions ou remplacer carrément la sortie — faites donc confiance à un tel hook comme vous faites confiance à une barrière `PreToolUse`. Le scrollback et la transcription conservent la vraie sortie, si bien qu'un remplacement vous est toujours visible.

---

## Bonnes pratiques

1. **Gardez les hooks rapides** : les hooks de longue durée bloquent l'interface. Utilisez des processus d'arrière-plan (`&`) ou de l'asynchrone lorsque c'est possible.
2. **Utilisez un `deny` explicite pour bloquer** : les hooks échouent en mode ouvert à la moindre erreur, si bien qu'un hook qui plante ne bloquera pas l'outil. Pour imposer une politique, votre hook doit aller jusqu'au bout et émettre `{"decision":"deny","reason":"..."}` sur stdout. Gérez toujours les erreurs dans votre script pour qu'il puisse renvoyer une décision explicite.
3. **Utilisez des chemins absolus ou relatifs au fichier du hook** : des scripts dans `bin/` à côté du fichier JSON sont portables.
4. **Testez avec la modale** : appuyez sur `Ctrl+L` (hors famille VS Code) ou exécutez `/hooks` pour vérifier que les hooks sont chargés et correspondent avant de vous y fier.
5. **Versionnez les hooks de projet** : commitez `.grok/hooks/` (mais jamais de secrets).

---

## Dépannage

- **Le hook ne s'exécute pas ?** Appuyez sur `Ctrl+L` hors famille VS Code (ou exécutez `/hooks` n'importe où) pour voir s'il est chargé et s'il correspond.
- **Hooks de projet ignorés ?** Le dossier n'est peut-être pas de confiance. Exécutez `/hooks-trust` (ou relancez avec `--trust`).
- **Script introuvable ?** Vérifiez que le chemin est relatif au fichier `.json` et exécutable (`chmod +x`).
- **Voir les erreurs ?** Capturez les logs en lançant avec `RUST_LOG=debug CROK_LOG_FILE=/tmp/crok.log crok`, puis consultez `/tmp/crok.log`.
