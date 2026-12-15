Crok Desktop 2.2.2 est l'app macOS native de ce fork. Elle intègre crok, l'environnement d'exécution de l'agent et l'interface terminal `crok`, il n'y a donc rien d'autre à installer. Elle suit la 2.2.1, qui a ajouté les équipes d'agents Google A2A et les surfaces interactives A2UI v1.0. La 2.2.2 fait apparaître ces cartes interactives dans la conversation sans aucune configuration, sur chaque client, déplace l'Aperçu sur une carte au-dessus de la conversation qui affiche aussi ce que la session a coûté, applique `--permission-mode` à toute la session et corrige les bugs qu'une nouvelle suite de tests hors ligne a trouvés.

Comme la 2.2.1, cette version est compilée et publiée par GitHub Actions, dès la fusion de sa pull request.

### Installation

1. Téléchargez l'image disque qui correspond à votre version de macOS et ouvrez-la. Le tableau de **Quelle image disque télécharger** indique laquelle.
2. Glissez **Crok Desktop** sur **Applications**.
3. Ouvrez Crok Desktop depuis Applications. Cette version n'est pas notariée : la première fois, macOS indique donc qu'il ne peut pas vérifier l'app. Fermez le message, ouvrez **Réglages Système › Confidentialité et sécurité**, cliquez sur **Ouvrir quand même** à côté du message concernant Crok Desktop, puis confirmez. Cette opération n'est à faire qu'une fois.
4. Connectez-vous dans **Réglages › Comptes** avec OpenRouter, OpenAI Codex, une clé d'API Anthropic, une clé d'API DeepSeek, une clé de Meta Model API ou une clé GLM Coding Plan.

Nécessite macOS 14 Sonoma ou ultérieur sur Apple silicon (M1 ou ultérieur).

### Quelle image disque télécharger

Les deux images sont Crok Desktop 2.2.2 et contiennent les mêmes fonctions. Elles ne diffèrent que par le SDK macOS avec lequel elles ont été compilées, qui décide si le cadre de la fenêtre utilise le Liquid Glass d'Apple :

| Image disque | Compilée avec | À utiliser sur | Barre de titre |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.2-arm64-macOS26-SDK.dmg` | SDK macOS {{SDK26}} | macOS 26 et ultérieur | Liquid Glass |
| `Crok-Desktop-2.2.2-arm64-macOS15-SDK.dmg` | SDK macOS {{SDK15}} | macOS 14 et 15 | Flou dépoli dans la fenêtre |

Sur macOS 26 et ultérieur, préférez l'image du SDK macOS 26 pour la barre de titre Liquid Glass. Sur macOS 14 ou 15, prenez l'image du SDK macOS 15. Elle fonctionne aussi sur les versions ultérieures : si vous ne savez pas quelle version de macOS vous avez, c'est le choix sûr. La zone de saisie est dessinée de la même façon dans les deux images.

`crok-2.2.2-aarch64-apple-darwin.tar.gz` est l'interface terminal `crok` seule, pour un Mac où vous ne voulez pas l'app : décompressez-la et placez `crok` dans votre `PATH`. Les apps du téléphone sont décrites dans **Apps pour téléphone**. `SHA256SUMS.txt` liste le SHA-256 de chaque téléchargement, et `SHA256SUMS.txt.sig` est la signature de cette liste, que l'outil de mise à jour vérifie.

### Apps pour téléphone

L'app Crok pour iPhone et Android suit les sessions de vos ordinateurs, affiche leurs réponses, demandes d'autorisation, questions et surfaces interactives A2UI, et permet de lancer ou de diriger des tâches depuis n'importe où. Les deux apps mobiles portent la version de publication `2.2.2`. Leurs cartes A2UI se comportent désormais comme celles de Crok Desktop : elles acceptent les cartes aux anciens formats A2UI v0.8 et v0.9 en plus de la v1.0, affichent le Markdown dans le texte d'une carte, ouvrent les liens d'une carte et dessinent les boutons secondaires comme le fait la plateforme. Sur Android, un sélecteur à choix unique garde le choix fait, l'action d'une carte n'est envoyée qu'une fois les vérifications de la carte réussies, et une carte que l'agent a fermée laisse un court message au lieu de disparaître. Installez-les par-dessus celles de la 2.2.1 pour profiter de ces changements ; sur Android, **Profil** peut aussi trouver et installer la mise à jour, comme l'a ajouté la 2.2.1. Les trois fichiers se connectent au relais de production.

- **Android 8.0 ou ultérieur :** téléchargez `Crok-Android-2.2.2.apk` sur le téléphone et ouvrez-le, en autorisant votre navigateur à installer des apps quand Android le demande, ou exécutez `adb install -r Crok-Android-2.2.2.apk`. Il est signé par la clé de publication introduite par la 2.0.0, donc il s'installe par-dessus l'APK d'une version antérieure. Un APK Crok que vous avez compilé vous-même est signé par une autre clé et bloque l'installation : retirez-le d'abord avec `adb uninstall dev.chenli.crok.mobile`, ou depuis les réglages du téléphone.
- **iPhone et iPad, iOS 17 ou ultérieur :** `Crok-iOS-2.2.2-unsigned.ipa` n'est pas signé, car une app pour appareils iOS est signée avec l'Apple ID de la personne qui l'installe. Installez-le avec un outil de chargement latéral comme AltStore ou Sideloadly, qui le signe avec votre Apple ID. Avec un Apple ID gratuit, iOS cesse d'ouvrir l'app au bout de 7 jours jusqu'à ce que vous l'installiez de nouveau. Pour la compiler vous-même, utilisez la configuration **Release** : le bouton Run de Xcode compile Debug, qui se connecte au relais de test.
- **Simulateur iOS :** `Crok-iOS-2.2.2-Simulator.zip` se décompresse en `Crok.app`, pour `xcrun simctl install booted Crok.app` sur un Mac avec Xcode.

Pour connecter le téléphone, touchez **Continuer avec GitHub ou Google**, connectez-vous sur la page qui s'ouvre à l'adresse https://crok.chenli.dev, puis touchez **Approuver**. Associez ensuite chaque ordinateur : lancez `crok remote login` dessus et scannez le code QR qu'il affiche depuis **Réglages › Associer un ordinateur** dans l'app, ou approuvez l'ordinateur sur la page web qui s'ouvre.

### Points forts

- **Des cartes A2UI interactives dans la conversation, sans configuration.** Quand un agent construit une carte interactive, elle apparaît désormais dans la conversation dans Crok Desktop, l'app web, iOS et Android sans aucune configuration ; dans la 2.2.1, l'outil de cartes manquait dans les jeux d'outils par défaut et ses mises à jour en direct n'atteignaient jamais l'app. L'outil de cartes fait partie de chaque jeu d'outils par défaut, afficher une carte ne demande jamais d'autorisation et ne bloque jamais le mode plan ni le mode auto, et ce que vous saisissez ou choisissez dans une carte est conservé quand l'agent la met à jour. Dans Crok Desktop, une carte est une ligne de la transcription : elle garde toute sa hauteur, réapparaît quand vous rouvrez la conversation, est trouvée par la recherche et figure dans l'export Markdown. Les cartes aux anciens formats A2UI v0.8 et v0.9 fonctionnent à côté des cartes v1.0.
- **L'Aperçu devient une carte au-dessus de la conversation, avec le coût de la session.** L'Aperçu quitte le panneau latéral pour une carte dans le coin supérieur droit de la conversation. Affichez-le ou masquez-le depuis son bouton dans la barre d'outils ou avec ⌥⌘O, ou réduisez-le à un résumé d'une ligne ; Crok Desktop mémorise ce choix. La carte garde Revue, Pull requests et Sous-agents, et ajoute ce que la session a coûté jusqu'ici, d'après le propre relevé de crok. Un coût que crok n'a pas indiqué s'affiche comme inconnu, jamais comme $0.00, et un coût estimé ou partiel est signalé comme tel. Tant que la carte est ouverte, la transcription se décale vers la gauche pour que vos messages ne se retrouvent jamais dessous ; dans une fenêtre trop étroite pour cela, la carte se réduit à la place. Les liens vers Fichiers, Terminal, Aparté, Navigateur et Plugins restent dans le panneau latéral.
- **`--permission-mode` s'applique à toute la session.** `crok -p … --permission-mode acceptEdits` approuve désormais les modifications de lui-même, dans les exécutions sans interface comme dans l'interface terminal. Auparavant, l'option n'atteignait que les sous-agents. Le `defaultMode` géré par votre organisation l'emporte toujours sur l'option, et l'option l'emporte sur le `defaultMode` de vos propres réglages utilisateur, de projet et locaux.
- **Des bugs trouvés par une nouvelle suite de tests, et corrigés.** Chaque partie que ce fork ajoute a désormais des tests hors ligne, et ils ont trouvé ces bugs, tous corrigés :
  - A2A : une délégation échouée ne reste plus à l'état "working" ; une tâche qui attend votre saisie ou une connexion n'est plus marquée comme terminée, et met fin à son flux ; une tâche annulée reste annulée quand une mise à jour tardive arrive ; une requête mal formée reçoit une véritable erreur JSON-RPC ; et un agent d'équipe peut être désigné par son nom d'affichage aussi bien que par son identifiant.
  - A2UI : un lien qui cache un script derrière une tabulation ou un caractère de contrôle est refusé comme dangereux, et une mise à jour dans une liste à l'intérieur d'une carte n'est plus perdue.
  - App web : une ligne que l'on fait glisser peut être déposée à la dernière place, et un zoom par pincement dans la visionneuse de photos n'est plus annulé quand vous relâchez.
  - `crok upgrade` sur Linux n'échoue plus avec "text file busy".

### Contrôle à distance

Tous les crok de cette version se connectent au relais de production à https://crok.chenli.dev, comme la 2.2.1, et conservent la connexion existante. L'app web du relais affiche désormais le Markdown dans les titres et les légendes des cartes et accepte les anciens formats de cartes A2UI v0.8 et v0.9, et le relais ne réécrit plus les commandes, les questions en attente et les pièces jointes d'un ordinateur quand elles n'ont pas changé. Mettez chaque ordinateur à jour vers crok 2.2.2 et installez les apps mobiles de cette version pour profiter des correctifs A2UI partout.

### Feedback et Agent Observability

Le rapport est inchangé par rapport à la 2.2.1 : chaque crok signale chaque appel de modèle qu'il fait, avec ses tours, exécutions d'outils, étapes et contrôles de garde, à [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) sur la stack Grafana Cloud du mainteneur, et `crok version --json` affiche l'hôte sous `agentObservability`. Un pouce levé ou baissé depuis Crok Desktop ou le terminal est enregistré sur la conversation de ce tour et comme la jauge `crok_feedback_rating` ; le retirer l'enregistre comme neutre.

Pour désactiver le rapport, ajoutez `agent_observability = false` sous `[features]` dans `~/.crok/config.toml`, ou définissez `CROK_AGENT_OBSERVABILITY=0`. Pour rapporter à votre propre stack, écrivez `~/.crok/agento11y.env` avec `crates/codegen/xai-grok-agento11y/setup.sh` du dépôt.

### Pour les développeurs

- Tests : chaque suite s'exécute hors ligne, sans modèle, sans réseau et sans `~/.crok` connecté. `make test` lance les tests rapides et `make test-e2e` ceux qui compilent tout le binaire ou pilotent un navigateur ; la section **Testing** de `README.md` les liste. Ils couvrent les crates du fork, le binaire `crok` de bout en bout face à un modèle factice scripté (CLI, exécutions sans interface, ACP, la TUI dans un pseudo-terminal), le relais au niveau unitaire, ses composants React et ses fonctions Convex, le pont de télémétrie et les scripts.
- CI : `.github/workflows/a2ui-e2e.yml` fait le rendu de cartes A2UI sur macOS, le simulateur iOS et Android et conserve les captures d'écran, `.github/workflows/overview-e2e.yml` fait de même pour la carte Aperçu, et le job Checks exécute désormais les suites vitest du relais.
- Autorisations : `--permission-mode` est désormais un niveau de la résolution des autorisations, entre le `defaultMode` géré et le `defaultMode` des réglages utilisateur, de projet et locaux, enregistré comme provenant de la ligne de commande. `bypassPermissions` et `auto` viennent toujours des options de lancement, et le mode leader avertit que les autres modes n'y ont aucun effet.
- A2UI : `render_a2ui` fait partie du jeu d'outils par défaut et du jeu d'outils principal et compte comme lecture seule pour les autorisations, et sur `x.ai/a2ui/action` le modèle de données modifié de la carte est resynchronisé avant que l'agent reçoive le prompt.
- Les versions sont faites par `.github/workflows/release.yml` comme avant : quand une pull request qui monte `VERSION` est fusionnée dans `main`, il compile, vérifie et signe chaque fichier, exécute la porte d'évaluation et publie la version avec les notes de `release/notes/v2.2.2/`.

### Signature

La 2.2.2 est signée par le même certificat "Crok Code Signing" que la 2.2.1, la 2.2.0, la 2.1.1, la 2.1.0, la 2.0.4, la 2.0.3, la 2.0.2, la 2.0.1, la 2.0.0, la 1.5.2 et la 1.5.3. macOS lie les autorisations de confidentialité à la signature : ce que vous avez autorisé pour la 2.2.1 (Enregistrement de l'écran, Accessibilité, microphone, reconnaissance vocale) est donc conservé pour la 2.2.2. Cette compilation n'est pas notariée : une nouvelle installation nécessite donc une fois l'étape **Ouvrir quand même** ci-dessus.

L'app Android est signée avec la clé de publication que la 2.0.0 a introduite. L'app iOS n'est pas signée, comme l'explique **Apps pour téléphone**. La liste signée des sommes de contrôle est une chose distincte : elle permet à l'outil de mise à jour de vérifier un téléchargement et ne change pas la façon dont macOS traite l'app.

### Mise à jour depuis la 2.2.1

Utilisez **Crok Desktop › Rechercher des mises à jour…**, ou `crok upgrade` dans un terminal après avoir quitté Crok Desktop. Cette mise à jour est effectuée en place, dans le `Crok Desktop.app` installé : l'app garde donc sa place dans le Dock et le Finder, et aucune ancienne copie ne reste dans la Corbeille. La mise à jour prend l'image compilée avec le même SDK que l'app installée (macOS26-SDK ou macOS15-SDK), jamais l'autre.

La connexion à vos fournisseurs de modèles, les réglages, les tâches et le relais sont conservés : la 2.2.2 parle au même relais de production que la 2.2.1. Mettez à jour vers crok 2.2.2 chaque ordinateur que vous utilisez avec le relais et installez les apps du téléphone de cette version, comme l'explique **Apps pour téléphone** ci-dessus.

### Détails

- Intègre crok `{{CROK_VERSION}}`.
- Compilée par GitHub Actions à partir du tag `desktop-v2.2.2` sur `{{COMMIT}}` dans `main`. L'image du SDK macOS 26 a été compilée avec Xcode {{XCODE26}} et le SDK macOS {{SDK26}}, l'image du SDK macOS 15 avec Xcode {{XCODE15}} et le SDK macOS {{SDK15}}, et le `crok` autonome avec le SDK macOS {{TUI_SDK}}.
- Les deux images sont arm64, signées par le certificat Crok Code Signing et non notariées, et fonctionnent toutes deux sur macOS 14 Sonoma ou ultérieur.
- L'app iOS (`dev.chenli.crok.mobile`) est une compilation Release faite avec Xcode {{XCODE26}} ; l'app Android est une compilation release pour Android 8.0 ou ultérieur.
- Les sommes de contrôle SHA-256 sont à la fin de ces notes et dans `SHA256SUMS.txt`, qui couvre aussi les apps du téléphone. `release/README.md` dans le dépôt explique comment vérifier à la main la signature de la liste.
