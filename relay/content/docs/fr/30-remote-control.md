# Contrôle à distance

Le contrôle à distance vous permet de suivre et de piloter les sessions qui tournent sur cet ordinateur depuis l'**app Crok** sur votre téléphone
(iOS et Android) ou depuis le **web** :

- voir toutes les sessions de tous les ordinateurs connectés, avec leur état (en cours, en attente d'approbation, inactive, hors ligne) ;
- lire la transcription au fil de l'eau : vos invites, les réponses, les appels d'outils, le plan ;
- envoyer une invite dans une session, comme si vous la saisissiez ici ;
- arrêter le tour en cours ;
- voir les informations de la session : modèle, niveau de réflexion, dossier, branche, tokens, coût et contexte.

Tout passe par un **relais** que vous hébergez vous-même : un déploiement Convex avec une petite application web sur Vercel (connexion avec GitHub ou
Google via Clerk). Son code se trouve dans [`relay/`](../../../../../relay) dans le
dépôt.

La connexion ici est **facultative** et **distincte de la connexion aux fournisseurs de modèles** : elle associe cet ordinateur à votre
compte de contrôle à distance et n'a rien à voir avec les clés de modèles. Tant que vous ne vous connectez pas, rien ne quitte cet ordinateur.

---

## Se connecter

| Où | Comment |
|---|---|
| Terminal | `crok remote login` |
| TUI | `/remote login` |
| Crok Desktop | **Réglages** → **Contrôle à distance** → **Se connecter…** |

Vous obtenez un code court (`BCDF-GHJK`), un lien et, dans le terminal, un QR code. Ouvrez le lien (Crok l'ouvre pour vous quand il
le peut), connectez-vous avec GitHub ou Google, vérifiez que la page nomme bien cet ordinateur, puis approuvez-le. Un téléphone déjà connecté
à l'app Crok peut aussi l'approuver : **Réglages** → **Associer un ordinateur**, puis scannez le QR code.

N'approuvez qu'une connexion que vous venez de lancer vous-même. Le code est valable dix minutes.

Il n'y a aucune adresse à saisir : crok embarque son relais. Le lien est conservé dans
`$CROK_HOME/remote/credentials.json`, lisible uniquement par vous. Les versions de test (crok-test, Crok Desktop Test) se connectent à
un relais de test distinct et conservent leur lien dans `credentials-dev.json` : elles ne touchent donc jamais à votre vraie connexion.

## Ce qui est partagé

Tant que cet ordinateur est connecté, chaque processus crok en cours d'exécution reflète ses sessions vers le relais : le TUI, et chaque tâche de
Crok Desktop. Une session apparaît sur votre téléphone dès qu'elle contient une invite (ou immédiatement, quand vous en reprenez une avec historique), avec
ses derniers tours.

Votre téléphone et le web listent aussi **toutes les autres sessions de cet ordinateur**, regroupées par projet (le dossier, ou le dépôt git
dans lequel il se trouve ; les sessions d'un worktree vont avec le dépôt dont il provient). Un crok en cours d'exécution envoie cette liste à sa
connexion, puis toutes les dix minutes, tant qu'un crok tourne ici ; il omet les sous-agents, les exécutions ponctuelles `crok -p` et les
sessions situées dans le dossier temporaire du système. Ouvrir une telle session sur le téléphone fait lire ses derniers
tours depuis le disque par un crok qui tourne ici. Les sessions qu'aucun crok n'exécute y sont en lecture seule : reprenez-en une ici pour continuer. Les projets et les sessions peuvent
être placés dans n'importe quel ordre sur le téléphone ou le web ; cet ordre est partagé entre les deux (la barre latérale de Crok Desktop garde le sien).

Les téléphones et le web peuvent ensuite y envoyer des invites. Une invite venant d'un téléphone s'exécute ici exactement comme celle que vous saisissez : le TUI
l'affiche avec une notification **Prompt de <phone>**, Crok Desktop avec une petite légende **depuis <phone>**. Si un tour est déjà en cours,
l'invite du téléphone attend et s'exécute à la fin de celui-ci. Les demandes d'autorisation s'affichent toujours ici, sur cet ordinateur ; le téléphone indique
**En attente d'approbation sur <computer>**.

Le pied de page affiche **● remote** tant que la liaison est active (**○ remote** pendant sa connexion).

## Le désactiver

| | |
|---|---|
| Arrêter le partage, rester connecté | `/remote off`, l'interrupteur **Partager les tâches avec mon téléphone** dans Crok Desktop, ou `[remote] enabled = false` |
| Déconnecter cet ordinateur | `crok remote logout`, `/remote logout`, ou **Se déconnecter** dans Crok Desktop |
| Le déconnecter depuis ailleurs | **Appareils** dans l'app Crok ou sur le web |

```toml
[remote]
enabled = true                                  # mirror sessions while signed in (default)
```

`CROK_REMOTE_CONTROL=0` le désactive pour une seule exécution. Uniquement pour faire tourner votre propre relais (`relay/`) : `[remote] url` ou
`CROK_REMOTE_URL` remplace le relais intégré.

## Vérifier

```sh
crok remote status          # signed in? as whom, which relay, is the link still valid
crok remote status --json
```

`/remote` dans le TUI affiche la même chose, ainsi que l'état actuel de la liaison.

## Limites

- Les sessions exécutées via le leader (`[cli] use_leader = true`), `crok agent serve` et `crok -p` en mode headless ne sont pas reflétées.
- Le relais conserve le texte de chaque élément jusqu'à 32 000 caractères (cet ordinateur le garde en entier) et supprime sa copie d'une
  session 30 jours après sa dernière activité.
- Répondre aux demandes d'autorisation depuis le téléphone, les notifications push et le lancement de nouvelles sessions depuis le téléphone ne sont pas
  encore disponibles.
