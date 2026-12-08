Crok Desktop 2.2.0 est l'app macOS native de ce fork. Elle intègre crok, l'environnement d'exécution de l'agent et l'interface terminal `crok`, il n'y a donc rien d'autre à installer. Elle suit la 2.1.1, qui a apporté les questions de l'agent sur chaque appareil. La 2.2.0 est une version axée sur les performances, la fiabilité et les finitions sur le harnais terminal, Crok Desktop, le relais de contrôle à distance et les deux apps mobiles : les traces jusqu'à 500 000 entrées s'ouvrent en quelques secondes, les exécutions sans interface terminent sans attendre les écritures disque, les modèles OpenRouter dont le plafond de sortie affiché dépasse la limite réelle du fournisseur fonctionnent automatiquement, Crok Desktop ne charge plus d'images web distantes sans votre action et évite les blocages dans les formules, le code et les processus auxiliaires, et les deux apps mobiles portent désormais de vrais numéros de version avec des déconnexions, un chargement d'historique et une reprise sur erreur plus propres.

Comme la 2.1.1, cette version est compilée et publiée par GitHub Actions, dès la fusion de sa pull request.

### Installation

1. Téléchargez l'image disque qui correspond à votre version de macOS et ouvrez-la. Le tableau de **Quelle image disque télécharger** indique laquelle.
2. Glissez **Crok Desktop** sur **Applications**.
3. Ouvrez Crok Desktop depuis Applications. Cette version n'est pas notariée : la première fois, macOS indique donc qu'il ne peut pas vérifier l'app. Fermez le message, ouvrez **Réglages Système › Confidentialité et sécurité**, cliquez sur **Ouvrir quand même** à côté du message concernant Crok Desktop, puis confirmez. Cette opération n'est à faire qu'une fois.
4. Connectez-vous dans **Réglages › Comptes** avec OpenRouter, OpenAI Codex, une clé d'API Anthropic, une clé d'API DeepSeek, une clé de Meta Model API ou une clé GLM Coding Plan.

Nécessite macOS 14 Sonoma ou ultérieur sur Apple silicon (M1 ou ultérieur).

### Quelle image disque télécharger

Les deux images sont Crok Desktop 2.2.0 et contiennent les mêmes fonctions. Elles ne diffèrent que par le SDK macOS avec lequel elles ont été compilées, qui décide si le cadre de la fenêtre utilise le Liquid Glass d'Apple :

| Image disque | Compilée avec | À utiliser sur | Barre de titre |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.0-arm64-macOS26-SDK.dmg` | SDK macOS {{SDK26}} | macOS 26 et ultérieur | Liquid Glass |
| `Crok-Desktop-2.2.0-arm64-macOS15-SDK.dmg` | SDK macOS {{SDK15}} | macOS 14 et 15 | Flou dépoli dans la fenêtre |

Sur macOS 26 et ultérieur, préférez l'image du SDK macOS 26 pour la barre de titre Liquid Glass. Sur macOS 14 ou 15, prenez l'image du SDK macOS 15. Elle fonctionne aussi sur les versions ultérieures : si vous ne savez pas quelle version de macOS vous avez, c'est le choix sûr. La zone de saisie est dessinée de la même façon dans les deux images.

`crok-2.2.0-aarch64-apple-darwin.tar.gz` est l'interface terminal `crok` seule, pour un Mac où vous ne voulez pas l'app : décompressez-la et placez `crok` dans votre `PATH`. Les apps du téléphone sont décrites dans **Apps pour téléphone**. `SHA256SUMS.txt` liste le SHA-256 de chaque téléchargement, et `SHA256SUMS.txt.sig` est la signature de cette liste, que l'outil de mise à jour vérifie.

### Apps pour téléphone

L'app Crok pour iPhone et Android suit les sessions de vos ordinateurs, affiche leurs réponses, demandes d'autorisation et questions, et permet de lancer ou de diriger des tâches depuis n'importe où. Les deux apps mobiles portent désormais le vrai numéro de version (`2.2.0`) et de build au lieu de `1.0 (1)`, gardent l'historique plus ancien accessible lorsqu'une longue session est découpée en segments, permettent de réessayer une réponse d'autorisation ou de question en cas d'échec ou d'absence de prise en charge, et effacent les photos et fichiers en cache à la déconnexion. Installez-les par-dessus celles de la 2.1.1 pour profiter de ces correctifs. Les trois fichiers se connectent au relais de production.

- **Android 8.0 ou ultérieur :** téléchargez `Crok-Android-2.2.0.apk` sur le téléphone et ouvrez-le, en autorisant votre navigateur à installer des apps quand Android le demande, ou exécutez `adb install -r Crok-Android-2.2.0.apk`. Il est signé par la clé de publication introduite par la 2.0.0, donc il s'installe par-dessus l'APK d'une version antérieure. Un APK Crok que vous avez compilé vous-même est signé par une autre clé et bloque l'installation : retirez-le d'abord avec `adb uninstall dev.chenli.crok.mobile`, ou depuis les réglages du téléphone.
- **iPhone et iPad, iOS 17 ou ultérieur :** `Crok-iOS-2.2.0-unsigned.ipa` n'est pas signé, car une app pour appareils iOS est signée avec l'Apple ID de la personne qui l'installe. Installez-le avec un outil de chargement latéral comme AltStore ou Sideloadly, qui le signe avec votre Apple ID. Avec un Apple ID gratuit, iOS cesse d'ouvrir l'app au bout de 7 jours jusqu'à ce que vous l'installiez de nouveau. Pour la compiler vous-même, utilisez la configuration **Release** : le bouton Run de Xcode compile Debug, qui se connecte au relais de test.
- **Simulateur iOS :** `Crok-iOS-2.2.0-Simulator.zip` se décompresse en `Crok.app`, pour `xcrun simctl install booted Crok.app` sur un Mac avec Xcode.

Pour connecter le téléphone, touchez **Continuer avec GitHub ou Google**, connectez-vous sur la page qui s'ouvre à l'adresse https://crok.chenli.dev, puis touchez **Approuver**. Associez ensuite chaque ordinateur : lancez `crok remote login` dessus et scannez le code QR qu'il affiche depuis **Réglages › Associer un ordinateur** dans l'app, ou approuvez l'ordinateur sur la page web qui s'ouvre.

### Points forts

- **Traces jusqu'à 500 000 entrées, ouvertes en quelques secondes.** La visionneuse de traces relève sa limite de 100 000 à 500 000 entrées (256 Mio par fichier, 512 Mio au total, 1 Gio d'archive décompressée) afin que les longues sessions ne soient plus tronquées. Des recherches indexées dans la construction de la transcription et la préparation en arrière-plan de l'explorateur réduisent une trace d'environ 465 000 entrées de plusieurs minutes à quelques secondes, et le rechargement du graphe de commits n'interrompt plus une recherche en cours.
- **Persistance des sessions et démarrage plus rapides.** La persistance regroupe désormais les réécritures de compteurs dans `summary.json` par rafale et évite les appels `F_FULLFSYNC` redondants sur macOS, réduisant l'attente après la réponse finale sur les exécutions rapides d'environ 20 secondes à moins d'une demi-seconde. Au démarrage, les listes de modèles en cache sont utilisées tout de suite puis actualisées en arrière-plan sans bloquer sur le réseau.
- **Les modèles OpenRouter au plafond de sortie surestimé fonctionnent sans intervention.** La valeur par défaut de `max_tokens` sur OpenRouter est plafonnée à 131 072 (un `max_completion_tokens` explicite par modèle dans `config.toml` reste respecté), et lorsqu'un fournisseur refuse une limite de sortie, crok lit le maximum autorisé, relance aussitôt la requête et mémorise la limite dans `~/.crok/learned-output-limits.json` pendant 30 jours.
- **Confidentialité et stabilité du rendu dans Crok Desktop.** Les réponses et le chat latéral ne chargent plus d'images web distantes sans action de votre part (un lien ou un espace cliquable s'affiche à la place, limité à 32 Mio) ; les images locales suivent leur copie enregistrée et se mettent à jour lorsqu'elles sont redessinées ; l'enregistrement d'images est atomique ; et « Taille réelle » dans la visionneuse utilise les pixels réels de l'image sur écran Retina. Les formules LaTeX et blocs Dockerfile/Makefile en streaming ne peuvent plus figer ou faire planter l'app.
- **État bureau durable et processus auxiliaires réactifs.** Un fichier `state.json` illisible est désormais mis de côté avec ses transcriptions au lieu d'effacer l'historique au démarrage suivant ; les évaluations par pouce et les métadonnées distantes sont enregistrées sur disque ; les tâches importées conservent leurs horodatages à la fraction de seconde ; les mises à jour annulées ne s'affichent plus en échec ; les commandes CLI expirées et les processus terminés aux tubes ouverts sont nettoyés ; et le filtrage du panneau Fichiers s'exécute hors du fil principal.
- **Outils navigateur, ordinateur et terminal plus fiables.** L'utilisation de l'ordinateur ne laisse plus de touche modificatrice bloquée après un raccourci et ne coupe plus les emojis au milieu d'une unité UTF-16. L'outil navigateur ne prend plus un navigateur occupé pour un navigateur fermé et n'ouvre plus d'onglet dans la fenêtre de l'utilisateur après la fermeture de son dernier onglet. La détection de langue suit l'ordre POSIX (`LC_ALL`, `LC_MESSAGES`, `LANG`), et les commandes slash d'évaluation sont réservées pour éviter toute collision avec les compétences.
- **Contrôle à distance résilient sur le pont, le relais, le web et les téléphones.** Le pont côté ordinateur survit aux échecs temporaires de renouvellement de jeton sans se déconnecter, tronque proprement les diffs trop volumineux, ignore les mutations hors ligne périmées et resynchronise depuis le disque les écritures manquées. Le relais monte en charge au-delà de 500 sessions hors ligne par hôte et ajoute des délais d'expiration aux commandes d'historique et de configuration bloquées. Le web, iOS et Android réactivent les cartes d'autorisation et de question en cas d'échec ou après 20 secondes sans prise en charge, et les deux apps mobiles corrigent la pagination d'historique scindé, le nettoyage des pièces jointes à la déconnexion et l'affichage des erreurs.

### Contrôle à distance

Tous les crok de cette version se connectent au relais de production à https://crok.chenli.dev, comme la 2.1.1, et conservent la connexion existante. Mettez chaque ordinateur à jour vers crok 2.2.0 et installez les apps mobiles de cette version pour profiter des correctifs du pont, de l'historique et de la déconnexion.

### Feedback et Agent Observability

Le rapport fonctionne comme dans la 2.1.1 : chaque crok signale chaque appel de modèle qu'il fait, avec ses tours, exécutions d'outils, étapes et contrôles de garde, à [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) sur la stack Grafana Cloud du mainteneur, et `crok version --json` affiche l'hôte sous `agentObservability`. Un pouce levé ou baissé depuis Crok Desktop ou le terminal est enregistré sur la conversation de ce tour et comme la jauge `crok_feedback_rating` ; le retirer l'enregistre comme neutre. Dans la 2.2.0, un fichier de réglages d'observabilité illisible ne réactive plus silencieusement l'envoi, et des versions concurrentes de crok conservent intact le runtime du pont des autres pendant 30 jours.

Pour désactiver le rapport, ajoutez `agent_observability = false` sous `[features]` dans `~/.crok/config.toml`, ou définissez `CROK_AGENT_OBSERVABILITY=0`. Pour rapporter à votre propre stack, écrivez `~/.crok/agento11y.env` avec `crates/codegen/xai-grok-agento11y/setup.sh` du dépôt.

### Pour les développeurs

- CI et vérifications locales : `make check` et le job CI **Checks** vérifient `cargo fmt`, shellcheck sur les scripts du fork, la syntaxe Python, les tests unitaires d'évaluation et d'observabilité, la parité du tutoriel bureau, 96 constantes partagées entre clients, la parité des commandes bureau/TUI et les références documentaires ; le job **All builds** s'exécute toujours afin qu'une exécution annulée ne passe pas au vert.
- Publications : les apps mobiles reçoivent leur version depuis `VERSION` avec des numéros de build croissants, `release/publish.sh` vérifie les tags existants avant de compiler et compile avec `--locked`, et `release/notes/assemble.py` vérifie en amont la limite de taille des notes GitHub.
- Évaluations et observabilité : les vérifications de fixtures retirent les variables d'environnement secrètes, imposent un délai de 5 minutes et désactivent le cache bytecode Python ; le job d'évaluation de publication refuse les artefacts contenant la clé du fournisseur ; le rattrapage d'observabilité suit les identifiants exportés et préserve les alertes dont la métrique est temporairement silencieuse.
- Les versions sont faites par `.github/workflows/release.yml` comme avant : quand une pull request qui monte `VERSION` est fusionnée dans `main`, il compile, vérifie et signe chaque fichier, exécute la porte d'évaluation et publie la version avec les notes de `release/notes/v2.2.0/`.

### Signature

La 2.2.0 est signée par le même certificat "Crok Code Signing" que la 2.1.1, la 2.1.0, la 2.0.4, la 2.0.3, la 2.0.2, la 2.0.1, la 2.0.0, la 1.5.2 et la 1.5.3. macOS lie les autorisations de confidentialité à la signature : ce que vous avez autorisé pour la 2.1.1 (Enregistrement de l'écran, Accessibilité, microphone, reconnaissance vocale) est donc conservé pour la 2.2.0. Cette compilation n'est pas notariée : une nouvelle installation nécessite donc une fois l'étape **Ouvrir quand même** ci-dessus.

L'app Android est signée avec la clé de publication que la 2.0.0 a introduite. L'app iOS n'est pas signée, comme l'explique **Apps pour téléphone**. La liste signée des sommes de contrôle est une chose distincte : elle permet à l'outil de mise à jour de vérifier un téléchargement et ne change pas la façon dont macOS traite l'app.

### Mise à jour depuis la 2.1.1

Utilisez **Crok Desktop › Rechercher des mises à jour…**, ou `crok upgrade` dans un terminal après avoir quitté Crok Desktop. Cette mise à jour est effectuée en place, dans le `Crok Desktop.app` installé : l'app garde donc sa place dans le Dock et le Finder, et aucune ancienne copie ne reste dans la Corbeille. La mise à jour prend l'image compilée avec le même SDK que l'app installée (macOS26-SDK ou macOS15-SDK), jamais l'autre.

La connexion à vos fournisseurs de modèles, les réglages, les tâches et le relais sont conservés : la 2.2.0 parle au même relais de production que la 2.1.1. Mettez à jour vers crok 2.2.0 chaque ordinateur que vous utilisez avec le relais et installez les apps du téléphone de cette version, comme l'explique **Apps pour téléphone** ci-dessus.

### Détails

- Intègre crok `{{CROK_VERSION}}`.
- Compilée par GitHub Actions à partir du tag `desktop-v2.2.0` sur `{{COMMIT}}` dans `main`. L'image du SDK macOS 26 a été compilée avec Xcode {{XCODE26}} et le SDK macOS {{SDK26}}, l'image du SDK macOS 15 avec Xcode {{XCODE15}} et le SDK macOS {{SDK15}}, et le `crok` autonome avec le SDK macOS {{TUI_SDK}}.
- Les deux images sont arm64, signées par le certificat Crok Code Signing et non notariées, et fonctionnent toutes deux sur macOS 14 Sonoma ou ultérieur.
- L'app iOS (`dev.chenli.crok.mobile`) est une compilation Release faite avec Xcode {{XCODE26}} ; l'app Android est une compilation release pour Android 8.0 ou ultérieur.
- Les sommes de contrôle SHA-256 sont à la fin de ces notes et dans `SHA256SUMS.txt`, qui couvre aussi les apps du téléphone. `release/README.md` dans le dépôt explique comment vérifier à la main la signature de la liste.
