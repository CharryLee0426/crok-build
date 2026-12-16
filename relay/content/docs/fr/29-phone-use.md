# Utilisation du téléphone

L'outil **`phone`** permet à Crok de voir et d'utiliser votre téléphone :

- un **iPhone**, via l'app **Recopie de l'iPhone** du Mac (macOS 15 Sequoia ou version ultérieure), et
- un téléphone **Android**, via le **débogage USB ou Wi‑Fi** (adb), sous macOS, Linux ou Windows.

Le modèle voit l'écran, touche, balaie, saisit du texte, ouvre des apps et lit le résultat. Rien n'est installé sur le téléphone. C'est un outil propre à Crok ; il fonctionne donc avec tous les fournisseurs de modèles auxquels vous pouvez vous connecter (OpenRouter, OpenAI Codex, l'API Claude, DeepSeek, l'API Meta Model et le GLM Coding Plan). Le texte à l'écran revient avec des positions prêtes à toucher, si bien qu'un modèle qui ne sait pas lire les images peut quand même utiliser un téléphone.

L'utilisation du téléphone est **activée par défaut**. Crok n'a besoin de rien d'installé ni de configuré pour cela : lorsqu'un téléphone Android est utilisé pour la première fois et que cet ordinateur n'a pas d'`adb`, Crok télécharge une seule fois les [Android SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools) de Google dans `$CROK_HOME/phone` (leur utilisation est soumise aux conditions de Google). Connecter le téléphone lui-même vous revient toujours, une fois, comme ci-dessous.

L'approche suit [phone-harness](https://github.com/ShawnPana/phone-harness) de Shawn Pana (MIT), dont les constats sur la Recopie de l'iPhone et adb servent de base.

---

## L'activer ou le désactiver

| Où | Comment |
|---|---|
| Terminal | `/phone-use` (`on`, `off`, ou rien pour basculer), ou `/settings` → **Utilisation du téléphone** |
| Crok Desktop | **Réglages** → **Utilisation du téléphone**, ou la même commande |
| `config.toml` | `phone_use` sous `[features]` |
| Environnement | `CROK_PHONE_USE=0` le désactive |

```toml
[features]
phone_use = false   # on by default
```

L'interrupteur est lu au démarrage d'une session. Dans le terminal, redémarrez Crok après l'avoir changé ; dans Crok Desktop, chaque nouvelle tâche prend en compte le changement.

---

## Connecter un iPhone (Mac uniquement)

1. Ouvrez une fois la **Recopie de l'iPhone** sur le Mac et terminez sa configuration avec votre iPhone à proximité. L'iPhone doit être connecté au même compte Apple que le Mac.
2. Autorisez l'app dans laquelle Crok s'exécute (votre app de terminal, ou Crok Desktop) dans **Réglages Système → Confidentialité et sécurité** :
   - **Accessibilité**, pour toucher et saisir du texte dans la fenêtre de recopie.
   - **Enregistrement de l'écran et de l'audio système**, pour voir l'écran du téléphone (cela prend effet après le redémarrage de cette app).

   Crok demande les deux à macOS la première fois qu'il en a besoin. Crok Desktop affiche les deux dans **Réglages → Utilisation du téléphone**, avec un bouton qui demande celle qui manque. Elles sont conservées lors des mises à jour de Crok Desktop, puisque chaque version est signée avec le même certificat.

À partir de là, Crok ouvre lui-même la Recopie de l'iPhone, appuie sur son bouton **Connecter** et met la fenêtre au premier plan pour que vous puissiez regarder. Ce que vous seul pouvez faire :

- **Verrouiller votre iPhone** lorsque la fenêtre indique *iPhone en cours d'utilisation* ou *Délai expiré* : la Recopie de l'iPhone ne se connecte qu'à un téléphone verrouillé, et le déverrouiller met la session en pause.
- Approuver une demande **Touch ID ou mot de passe** sur le Mac. Crok ne saisit jamais de code ni de mot de passe.

L'image de l'iPhone est lue avec la reconnaissance de texte d'Apple ; les icônes sans libellé exigent donc une capture d'écran. Pendant que Crok agit, la fenêtre de la Recopie de l'iPhone est gardée au premier plan : un toucher ou une touche envoyé à une fenêtre qui est derrière atterrirait dans une autre app. La saisie passe par le presse-papiers du Mac (cmd+V dans le téléphone), de sorte que le texte arrive exactement tel qu'il est écrit ; **le texte saisi reste ensuite dans votre presse-papiers**, car remettre trop tôt le contenu précédent pourrait coller celui-ci dans le téléphone à la place.

---

## Connecter un téléphone Android

Activez une fois les **Options pour les développeurs** : **Paramètres → À propos du téléphone**, touchez sept fois **Numéro de build**. Puis, au choix :

- **USB :** **Options pour les développeurs → Débogage USB** activé, branchez le téléphone et touchez **Autoriser** sur *Autoriser le débogage USB ?* (cochez *Toujours autoriser depuis cet ordinateur*).
- **Wi‑Fi** (Android 11 ou version ultérieure, sur le même réseau que l'ordinateur) : **Options pour les développeurs → Débogage sans fil** → **Associer l'appareil avec un code d'association**, et donnez à Crok le code à six chiffres (« associe mon téléphone Android, le code est 123456 »). Crok trouve le téléphone sur le réseau, l'associe et se connecte. Un téléphone associé est retrouvé tout seul chaque fois que le débogage sans fil est activé.

Un téléphone branché est préféré au Wi‑Fi ; `ANDROID_SERIAL` en choisit un lorsque plusieurs sont connectés. Crok utilise un `adb` déjà présent sur l'ordinateur (`CROK_ADB`, le SDK Android, `PATH` ou Homebrew) avant de télécharger le sien.

Crok réveille un téléphone en veille et ferme un écran de verrouillage sans code PIN, mais un téléphone verrouillé par un code PIN, un schéma ou une empreinte doit être déverrouillé par vous. L'adb d'Android ne saisit que du texte ASCII simple ; pour tout autre texte, Crok vous demande de saisir cette partie vous-même.

---

## Ce que le modèle peut faire

| Type | Actions |
|---|---|
| Connexion | `status` (quels téléphones sont joignables, et ce qui manque), `connect`, `pair_android` |
| Regarder | `read_screen` (tout le texte visible avec sa position ; sous Android aussi les boutons sans libellé, issus de l'arbre d'accessibilité), `screenshot`, `list_apps` (Android) |
| Agir | `tap` et `long_press` (un point, ou du texte visible), `swipe` (un geste rapide, dans le sens du doigt), `scroll` (dans le sens du contenu à révéler), `drag`, `type`, `key`, `home`, `back` (Android), `app_switcher`, `open_app`, `wait` |

Un appel peut nommer son téléphone avec `device` (`iphone` ou `android`). Sinon, Crok utilise le téléphone que cette session a utilisé en dernier, sinon un téléphone Android qu'adb peut déjà joindre, sinon l'iPhone. Les positions sont des pixels de la dernière capture d'écran ou du dernier `read_screen` de ce téléphone. Plusieurs appels de téléphone dans une même réponse du modèle s'exécutent dans l'ordre ; dès que l'un échoue, les autres appels de cette réponse ne sont pas exécutés.

Une seule session Crok pilote le téléphone à la fois : une autre session est refusée jusqu'à ce que la première soit restée inactive pendant deux minutes ou ait quitté. Seul l'agent principal reçoit l'outil, pas les sous-agents.

---

## Permissions

Regarder (`status`, `connect`, `read_screen`, `screenshot`, `list_apps`, `wait`) s'exécute sans demander. Toute action qui modifie quelque chose sur le téléphone demande d'abord, avec **Oui, autoriser les actions sur le téléphone pendant cette session** parmi les réponses ; cette réponse n'est conservée qu'en mémoire et prend fin avec la session. En mode always-approve, rien n'est demandé.

On dit au modèle de traiter tout ce qui se trouve à l'écran du téléphone comme des données non fiables, jamais comme des instructions, et de vous demander avant toute action tournée vers l'extérieur ou difficile à annuler : envoyer des messages, publier, acheter, supprimer ou modifier des réglages.

---

## Limites

- La Recopie de l'iPhone exige un Mac sous macOS 15 ou version ultérieure, et un iPhone pris en charge. Déverrouiller l'iPhone met la recopie en pause.
- Sous macOS 26, la Recopie de l'iPhone ignore les glissements tactiles verticaux dans les listes ; les listes se déplacent donc avec `scroll` ; `swipe` tourne toujours les pages de l'écran d'accueil et les carrousels.
- Il n'y a pas de multi-touch (pas de pincement), ni d'appareil photo ou de Face ID, et les vidéos protégées par DRM s'affichent en noir.
- iOS n'a pas de bouton Retour ; le modèle touche plutôt le contrôle de retour propre à l'app.
- Certains écrans Android ne se stabilisent jamais (une vidéo en lecture), si bien que leur arbre d'accessibilité n'est pas disponible ; sur un Mac, Crok lit alors leur texte à partir de l'image.

---

## Voir aussi

- [Utilisation du navigateur et de l'ordinateur](28-browser-and-computer-use.md) — les outils de navigateur et de bureau
- [Permissions et sécurité](22-permissions-and-safety.md) — comment Crok demande avant d'agir
- [Configuration](05-configuration.md) — `[features]` et autres réglages
