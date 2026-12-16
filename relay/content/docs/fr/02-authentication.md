# Authentification

Crok se connecte aux fournisseurs de modèles : OpenAI Codex (abonnement ChatGPT), OpenRouter, l'API Claude, DeepSeek, la Meta Model API et le GLM Coding Plan. Les comptes xAI ne sont pas pris en charge dans cette version.

## OpenRouter et OpenAI Codex

Connectez-vous à OpenRouter dans votre navigateur :

```bash
crok login openrouter
crok models
crok --model openrouter/anthropic/claude-sonnet-4.6
```

Vous pouvez aussi définir `OPENROUTER_API_KEY`, ou enregistrer une clé depuis stdin :

```bash
printenv OPENROUTER_API_KEY | crok login openrouter --with-api-key
```

Une clé présente dans l'environnement est prioritaire sur l'identifiant OpenRouter enregistré. Le flux OAuth PKCE d'OpenRouter échange l'autorisation du navigateur contre une clé d'API du fournisseur ; il emprunte le même chemin d'inférence qu'une clé d'API fournie directement.

Pour un abonnement ChatGPT, connectez-vous à Codex :

```bash
crok login openai-codex
crok --model openai-codex/gpt-6-astra
```

Le rappel du navigateur s'exécute en boucle locale (`localhost:1455` pour Codex ; un port local libre pour OpenRouter). La commande affiche aussi l'URL de connexion. Les jetons d'accès Codex sont renouvelés automatiquement avant utilisation ; l'accès aux modèles et les limites de l'abonnement dépendent de votre compte. Cela utilise le point d'accès de l'abonnement Codex, et non la facturation de l'API OpenAI Platform.

## Anthropic (API Claude)

L'API Claude se connecte avec une clé d'API de la [Claude Console](https://platform.claude.com/settings/keys) et est facturée au jeton sur le crédit de la Console. Il n'y a pas de connexion par navigateur. Un abonnement Claude (Pro ou Max) est un autre produit et ne permet pas de se connecter ici.

```bash
crok login anthropic        # `crok login claude` is the same command
crok models
crok --model anthropic/claude-opus-5-5
```

`crok login anthropic` demande la clé dans le terminal et ne l'affiche pas quand vous la collez. Crok vérifie la clé auprès d'Anthropic avant de l'enregistrer. Deux autres identifiants ressemblent à une clé d'API mais ne peuvent pas envoyer de messages : une clé d'API Admin (`sk-ant-admin...`) et un jeton d'abonnement Claude (`sk-ant-oat...`). Les deux sont refusés avec un message qui indique de quel type il s'agit. Vous pouvez aussi définir `ANTHROPIC_API_KEY`, ou enregistrer une clé depuis stdin :

```bash
printenv ANTHROPIC_API_KEY | crok login anthropic --with-api-key
```

`ANTHROPIC_API_KEY` est une variable que d'autres outils définissent aussi. Si elle est dans votre environnement, Crok propose les modèles Anthropic et facture cette clé quand vous en choisissez un. Si aucun autre fournisseur n'est connecté, il démarre sur `anthropic/claude-opus-5-5`.

La connexion récupère la liste des modèles de votre compte, qui est ensuite actualisée toutes les heures. `/effort` propose les niveaux que chaque modèle déclare (de `low` à `max` sur les modèles actuels), avec la valeur par défaut du modèle présélectionnée : `medium` sur Opus 5.5 et Haiku 5.5, `high` sur les autres. Les modèles qui ne réfléchissent qu'avec un budget de jetons (Haiku 4.5 et la génération 4.5) fonctionnent sans réflexion.

### Mise en cache des prompts

Anthropic facture l'entrée qu'elle a mise en cache au dixième du prix d'entrée ou moins, et elle ne met en cache que jusqu'aux points qu'une requête marque. Une requête peut en marquer quatre, et Crok utilise les quatre : la liste des outils, le prompt système, la fin de la requête précédente et le message le plus récent. Chaque requête relit alors tout ce que la précédente a envoyé et ne paie le plein tarif que pour ce qui a été ajouté.

Les entrées sont conservées une heure. Par défaut, Anthropic les garde cinq minutes, ce qui coûte moins cher à écrire (1,25 fois le prix d'entrée, contre 2 fois) et se perd dès que plus de cinq minutes s'écoulent entre deux requêtes : pendant que vous lisez une réponse, pendant une longue compilation ou pendant qu'une demande d'autorisation attend. La requête suivante réécrit alors toute la conversation. Pour les exécutions sans surveillance dont les requêtes s'enchaînent sans pause, la durée de vie de cinq minutes coûte moins cher :

```bash
CROK_ANTHROPIC_CACHE_TTL=5m crok agent ...
```

Certaines actions repartent de zéro avec le cache, car elles modifient la conversation lue par le modèle : changer de modèle ou de niveau d'effort, le compactage, un retour en arrière et l'élagage des anciens résultats d'outils, qui s'exécute pour cette raison toutes les cinq invites (voir [`prune_every_n_turns`](13-memory.md#pruning-settings-compactionpruning)).

`crok usage <session-id>` affiche ce qu'une session a consommé, tour par tour. Dans une session saine, `cachedReadTokens` est proche de `inputTokens` et `cacheCreationTokens` est faible.

### Diagnostics du cache

Quand une requête fait repartir le cache de zéro, Crok en donne la raison. Chaque requête d'une conversation indique à Anthropic quelle réponse l'a précédée, et Anthropic répond par le premier endroit où les deux requêtes diffèrent ([diagnostics du cache](https://platform.claude.com/docs/en/build-with-claude/cache-diagnostics)). Une requête qui n'a fait qu'ajouter à la précédente ne reçoit aucune réponse et rien n'est affiché. Sinon, une ligne apparaît dans la conversation, dans le terminal et dans Crok Desktop :

```text
Prompt cache: the system prompt changed since the previous request. About 41,850 input tokens after the change were not read from the cache.
```

Elle désigne l'un de ces quatre éléments : le modèle, le prompt système, la liste des outils ou les messages précédents. Le nombre de jetons est l'estimation d'Anthropic de la part de la requête située après le changement. C'est une taille, pas un montant facturé, et ce qui précédait le changement a bien été lu depuis le cache. Après un changement de modèle, un compactage, un retour en arrière ou un tour d'élagage, la ligne est normale. Ailleurs, elle signale quelque chose qui modifie le prompt entre deux requêtes alors que ce ne devrait pas être le cas, par exemple une liste d'outils qui arrive dans un ordre différent.

Le même constat est journalisé sous le nom `shell.turn.prompt_cache_miss` (`crok logs`). Une actualisation du titre et une question latérale `/btw` rejouent la conversation pour lire son cache ; elles sont donc comparées elles aussi, et un écart à ce niveau va uniquement dans le journal. Les requêtes d'un sous-agent sont comparées au sein du sous-agent, également uniquement dans le journal.

Pour cela, Anthropic conserve brièvement des empreintes et des estimations de jetons de chacune de ces requêtes, et aucun texte du prompt. Seul son propre point d'accès est interrogé, jamais un autre hôte qui parle le protocole Messages. Pour le désactiver :

```bash
CROK_ANTHROPIC_CACHE_DIAGNOSTICS=off crok
```

### Solde de crédit et consommation

Anthropic n'a aucune API qui renvoie votre crédit restant. Le solde se trouve sur la [page Billing](https://platform.claude.com/settings/billing) de la Console, où vous pouvez aussi activer le rechargement automatique.

Ce qu'elle propose, en revanche, ce sont les dépenses. L'API Admin fournit les jetons et le coût par jour, modèle, espace de travail et clé d'API. Elle nécessite une clé d'API Admin (`sk-ant-admin01-...`), que seule une organisation peut créer (Console, Settings, Organization) ; un compte individuel n'a pas d'API Admin. Les rapports ont environ cinq minutes de retard sur les requêtes.

```bash
# Cost in USD cents per day for one month, by model
curl "https://api.anthropic.com/v1/organizations/cost_report?starting_at=2026-10-01T00:00:00Z&ending_at=2026-11-01T00:00:00Z&group_by[]=description" \
  -H "anthropic-version: 2023-06-01" -H "x-api-key: $ANTHROPIC_ADMIN_KEY"

# Tokens per day, with cache reads and writes separated
curl "https://api.anthropic.com/v1/organizations/usage_report/messages?starting_at=2026-10-01T00:00:00Z&ending_at=2026-11-01T00:00:00Z&bucket_width=1d&group_by[]=model" \
  -H "anthropic-version: 2023-06-01" -H "x-api-key: $ANTHROPIC_ADMIN_KEY"
```

Le crédit restant correspond alors au solde affiché par la page Billing un jour donné, moins le coût signalé depuis. Les crédits offerts et leur expiration ne figurent pas dans le rapport.

## Meta Model API

La [Meta Model API](https://dev.meta.ai/docs/quickstart) se connecte avec une clé d'API du tableau de bord de la Model API. Il n'y a pas de connexion par navigateur.

```bash
crok login meta
crok models
crok --model meta/muse-wonder-1.0
```

`crok login meta` (`crok login meta-code` et `crok login muse` sont la même commande) demande la clé dans le terminal sans l'afficher, et la vérifie auprès de Meta avant de l'enregistrer. Les clés commencent par `LLM_`. Vous pouvez aussi définir `META_API_KEY` (la variable que lit la CLI `muse` de Meta) ou `MODEL_API_KEY` (la variable utilisée par la documentation de la Model API), ou enregistrer une clé depuis stdin :

```bash
printenv META_API_KEY | crok login meta --with-api-key
```

Un abonnement Muse Code ne couvre que la CLI `muse` de Meta. Les clés que vous créez pour la Model API sont facturées à l'usage sur votre compte Meta, et c'est ce que cette connexion utilise.

La connexion récupère la liste des modèles de votre compte, qui est ensuite actualisée toutes les heures. La liste intégrée comprend Muse Wonder (`muse-wonder-1.0`), Muse Spark 1.3, 1.2 et 1.1 (`muse-spark-1.3`, `muse-spark-1.2`, `muse-spark-1.1`), leurs variantes en mode Contributor (`muse-spark-1.3-contributor`, `muse-spark-1.2-contributor`) et Muse Ember (`muse-ember-1.0`). Un modèle que Meta publie plus tard peut être utilisé aussitôt avec son ID préfixé, par exemple `crok --model meta/<new-model>`.

Les modèles Muse raisonnent toujours. `/effort` propose `minimal`, `low`, `medium`, `high`, `xhigh` et `max`, avec la valeur par défaut du modèle présélectionnée : `max` sur Muse Wonder et Muse Ember, `high` sur Muse Spark. `none` n'est pas proposé, car Meta le refuse. Les modèles lisent le texte, les images, les PDF, l'audio et la vidéo ; la sortie est du texte.

## DeepSeek

DeepSeek se connecte avec une clé d'API de [platform.deepseek.com](https://platform.deepseek.com/api_keys). Il n'y a pas de connexion par navigateur.

```bash
crok login deepseek
crok models
crok --model deepseek/deepseek-v4-pro
```

`crok login deepseek` demande la clé dans le terminal et ne l'affiche pas quand vous la collez. Crok vérifie la clé auprès de DeepSeek avant de l'enregistrer : une clé mal saisie est donc refusée sur-le-champ. Vous pouvez aussi définir `DEEPSEEK_API_KEY`, ou enregistrer une clé depuis stdin :

```bash
printenv DEEPSEEK_API_KEY | crok login deepseek --with-api-key
```

La connexion récupère la liste des modèles de votre compte, qui est ensuite actualisée toutes les heures : un modèle que DeepSeek publie plus tard apparaît donc sans mettre Crok à jour. L'utilisation est facturée sur votre solde DeepSeek.

La réflexion est activée par défaut. `/effort` propose les niveaux que DeepSeek déclare pour le modèle (`low`, `high`, `max`) et `none`, qui désactive la réflexion. `deepseek-v4-pro` ne lit que du texte : une image dans la conversation est remplacée par une courte note au lieu d'être envoyée.

## GLM Coding Plan

Un abonnement [GLM Coding Plan](https://docs.z.ai/devpack/overview) se connecte avec la clé d'API du compte qui le détient. Il n'y a pas de connexion par navigateur. Le plan est vendu sur deux sites qui tiennent des comptes séparés, et la clé de l'un est refusée par l'autre ; connectez-vous donc à celui sur lequel vous êtes abonné :

| Abonné sur | Connexion | Créer la clé sur | Clé d'environnement |
|---|---|---|---|
| z.ai | `crok login glm` | [z.ai/manage-apikey/apikey-list](https://z.ai/manage-apikey/apikey-list) | `ZAI_API_KEY` |
| bigmodel.cn (Chine continentale) | `crok login glm-cn` | [bigmodel.cn/coding-plan/personal/overview](https://bigmodel.cn/coding-plan/personal/overview) | `ZHIPU_API_KEY` |

```bash
crok login glm
crok --model glm/glm-5.3

# or, for a subscription from bigmodel.cn
crok login glm-cn
crok --model glm-cn/glm-5.3
```

Les deux commandes demandent la clé dans le terminal sans l'afficher, et la vérifient auprès du site avant de l'enregistrer. Une clé refusée n'est pas enregistrée, et le message nomme l'autre commande, car une clé provenant de l'autre site en est la cause habituelle. Pour enregistrer plutôt une clé depuis stdin :

```bash
printenv ZAI_API_KEY | crok login glm --with-api-key
```

Les requêtes vont au point d'accès de codage propre au plan, ce qui puise dans le quota de l'abonnement. Chaque niveau du plan inclut `glm-5.3` (texte uniquement) et `glm-5.3-flash` (lit aussi les images). Ces modèles raisonnent toujours : `/effort` propose `low`, `high` et `max`, et il n'y a aucun moyen de désactiver le raisonnement.

Les conditions du plan le limitent aux outils de codage que son fournisseur recense ([z.ai](https://docs.z.ai/devpack/tool/others)), et Crok ne figure pas sur cette liste. À vous de décider si vous utilisez votre abonnement ici ; le fournisseur peut restreindre un abonnement utilisé en dehors de ses outils répertoriés.

## Identifiants

Les identifiants des fournisseurs sont conservés dans `~/.crok/provider-auth/` (sous `$CROK_HOME` s'il est défini), avec des écritures atomiques et des permissions de fichier réservées au propriétaire sous Unix. Pour supprimer les identifiants enregistrés :

```bash
crok logout openrouter
crok logout openai-codex
crok logout anthropic
crok logout deepseek
crok logout meta
crok logout glm        # or glm-cn
```

Une clé présente dans l'environnement (`OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `META_API_KEY`, `MODEL_API_KEY`, `ZAI_API_KEY`, `ZHIPU_API_KEY`) est prioritaire sur celle qui est enregistrée, et `crok logout` ne la supprime pas ; supprimez-la aussi de l'environnement si vous voulez cesser de l'utiliser. Un simple `crok logout` vous déconnecte de tous les fournisseurs. Voir les [modèles personnalisés](11-custom-models.md#openrouter-model-discovery) pour l'actualisation du catalogue et la configuration des fournisseurs.

## Premier lancement

Au premier lancement interactif sans identifiant de fournisseur ni choix explicite de modèle, Crok demande à quel fournisseur se connecter : OpenAI Codex, OpenRouter, DeepSeek, un GLM Coding Plan de z.ai ou bigmodel.cn, l'API Claude ou la Meta Model API. Si vous l'ignorez, ou si vous démarrez la TUI sans identifiant utilisable, l'écran d'accueil vous invite à quitter et à exécuter `crok login` avec un fournisseur.

## Mode headless et CI

Définissez la clé du fournisseur dans l'environnement (`OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `DEEPSEEK_API_KEY`, `META_API_KEY`, `ZAI_API_KEY` ou `ZHIPU_API_KEY`), ou transmettez une fois une clé à `crok login <provider> --with-api-key` par un tube. La connexion Codex nécessite un navigateur : exécutez donc `crok login openai-codex` sur une machine qui en a un, puis copiez `~/.crok/provider-auth/` si besoin.

## Modèles personnalisés

Une entrée `[model.<id>]` avec sa propre `api_key` ou `env_key` s'authentifie d'elle-même et n'exige aucune connexion à un fournisseur. Voir les [modèles personnalisés](11-custom-models.md).

## Comptes xAI

La prise en charge des comptes xAI a été retirée de cette version :

- `crok login` exige un fournisseur ; `--oauth`, `--device-auth` et la connexion par navigateur à grok.com ont disparu, tout comme l'OIDC/SSO d'entreprise et les commandes de fournisseur d'authentification externe.
- Les sessions xAI enregistrées dans `~/.crok/auth.json` sont ignorées.
- Les commandes `/login`, `/logout` et `/privacy` ont disparu, ainsi que la facturation SuperGrok et le fournisseur vocal xAI.
- Les modèles servis par l'API propre à xAI sont masqués dans le sélecteur de modèle, sauf si `XAI_API_KEY` est défini dans l'environnement (une simple clé d'API, pas une connexion de compte). Les modèles Grok sont aussi disponibles via OpenRouter, par exemple `crok --model openrouter/x-ai/grok-4`.
