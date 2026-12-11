Crok Desktop 2.2.1 est l'app macOS native de ce fork. Elle intègre crok, l'environnement d'exécution de l'agent et l'interface terminal `crok`, il n'y a donc rien d'autre à installer. Elle suit la 2.2.0, axée sur les performances de traces, la fiabilité et les finitions. La 2.2.1 ajoute l'orchestration d'équipes d'agents Google A2A et le rendu natif de surfaces interactives A2UI v1.0 sur le backend et tous les clients, un nouveau panneau latéral Aperçu et des icônes de fournisseurs de modèles dans Crok Desktop, la vérification et l'installation intégrées des mises à jour GitHub Releases sur Android, ainsi que l'affichage de la version de Crok, des guides complets et la correction du scintillement d'images dans `/btw` côté terminal.

Comme la 2.2.0, cette version est compilée et publiée par GitHub Actions, dès la fusion de sa pull request.

### Installation

1. Téléchargez l'image disque qui correspond à votre version de macOS et ouvrez-la. Le tableau de **Quelle image disque télécharger** indique laquelle.
2. Glissez **Crok Desktop** sur **Applications**.
3. Ouvrez Crok Desktop depuis Applications. Cette version n'est pas notariée : la première fois, macOS indique donc qu'il ne peut pas vérifier l'app. Fermez le message, ouvrez **Réglages Système › Confidentialité et sécurité**, cliquez sur **Ouvrir quand même** à côté du message concernant Crok Desktop, puis confirmez. Cette opération n'est à faire qu'une fois.
4. Connectez-vous dans **Réglages › Comptes** avec OpenRouter, OpenAI Codex, une clé d'API Anthropic, une clé d'API DeepSeek, une clé de Meta Model API ou une clé GLM Coding Plan.

Nécessite macOS 14 Sonoma ou ultérieur sur Apple silicon (M1 ou ultérieur).

### Quelle image disque télécharger

Les deux images sont Crok Desktop 2.2.1 et contiennent les mêmes fonctions. Elles ne diffèrent que par le SDK macOS avec lequel elles ont été compilées, qui décide si le cadre de la fenêtre utilise le Liquid Glass d'Apple :

| Image disque | Compilée avec | À utiliser sur | Barre de titre |
| --- | --- | --- | --- |
| `Crok-Desktop-2.2.1-arm64-macOS26-SDK.dmg` | SDK macOS {{SDK26}} | macOS 26 et ultérieur | Liquid Glass |
| `Crok-Desktop-2.2.1-arm64-macOS15-SDK.dmg` | SDK macOS {{SDK15}} | macOS 14 et 15 | Flou dépoli dans la fenêtre |

Sur macOS 26 et ultérieur, préférez l'image du SDK macOS 26 pour la barre de titre Liquid Glass. Sur macOS 14 ou 15, prenez l'image du SDK macOS 15. Elle fonctionne aussi sur les versions ultérieures : si vous ne savez pas quelle version de macOS vous avez, c'est le choix sûr. La zone de saisie est dessinée de la même façon dans les deux images.

`crok-2.2.1-aarch64-apple-darwin.tar.gz` est l'interface terminal `crok` seule, pour un Mac où vous ne voulez pas l'app : décompressez-la et placez `crok` dans votre `PATH`. Les apps du téléphone sont décrites dans **Apps pour téléphone**. `SHA256SUMS.txt` liste le SHA-256 de chaque téléchargement, et `SHA256SUMS.txt.sig` est la signature de cette liste, que l'outil de mise à jour vérifie.

### Apps pour téléphone

L'app Crok pour iPhone et Android suit les sessions de vos ordinateurs, affiche leurs réponses, demandes d'autorisation, questions et surfaces interactives A2UI, et permet de lancer ou de diriger des tâches depuis n'importe où. Les deux apps mobiles portent la version de publication `2.2.1` et affichent nativement les surfaces A2UI v1.0 (SwiftUI sur iOS, Jetpack Compose Material 3 sur Android). L'app Android peut aussi vérifier GitHub Releases depuis **Profil**, contrôler les sommes signées (`SHA256SUMS.txt` et `SHA256SUMS.txt.sig`), afficher les notes dans votre langue et lancer directement l'installation. Installez-les par-dessus celles de la 2.2.0 pour profiter de ces nouveautés. Les trois fichiers se connectent au relais de production.

- **Android 8.0 ou ultérieur :** téléchargez `Crok-Android-2.2.1.apk` sur le téléphone et ouvrez-le, en autorisant votre navigateur à installer des apps quand Android le demande, ou exécutez `adb install -r Crok-Android-2.2.1.apk`. Il est signé par la clé de publication introduite par la 2.0.0, donc il s'installe par-dessus l'APK d'une version antérieure. Un APK Crok que vous avez compilé vous-même est signé par une autre clé et bloque l'installation : retirez-le d'abord avec `adb uninstall dev.chenli.crok.mobile`, ou depuis les réglages du téléphone.
- **iPhone et iPad, iOS 17 ou ultérieur :** `Crok-iOS-2.2.1-unsigned.ipa` n'est pas signé, car une app pour appareils iOS est signée avec l'Apple ID de la personne qui l'installe. Installez-le avec un outil de chargement latéral comme AltStore ou Sideloadly, qui le signe avec votre Apple ID. Avec un Apple ID gratuit, iOS cesse d'ouvrir l'app au bout de 7 jours jusqu'à ce que vous l'installiez de nouveau. Pour la compiler vous-même, utilisez la configuration **Release** : le bouton Run de Xcode compile Debug, qui se connecte au relais de test.
- **Simulateur iOS :** `Crok-iOS-2.2.1-Simulator.zip` se décompresse en `Crok.app`, pour `xcrun simctl install booted Crok.app` sur un Mac avec Xcode.

Pour connecter le téléphone, touchez **Continuer avec GitHub ou Google**, connectez-vous sur la page qui s'ouvre à l'adresse https://crok.chenli.dev, puis touchez **Approuver**. Associez ensuite chaque ordinateur : lancez `crok remote login` dessus et scannez le code QR qu'il affiche depuis **Réglages › Associer un ordinateur** dans l'app, ou approuvez l'ordinateur sur la page web qui s'ouvre.

### Points forts

- **Équipes d'agents Google A2A et A2UI v1.0 sur le backend et chaque client.** Crok prend désormais en charge Google A2A v0.3.0 (découverte AgentCard, client/serveur JSON-RPC et HTTP+JSON, streaming SSE et gestionnaire d'équipe hybride distant/local) et les surfaces interactives Google A2UI v1.0. Les agents peuvent coordonner des pairs distants ou locaux avec `a2a_team` et afficher des surfaces interactives avec `render_a2ui` ; la CLI ajoute `crok a2a serve` et `crok a2a discover`. Des moteurs de rendu natifs du Basic Catalog A2UI v1.0 et l'envoi d'actions interactives arrivent dans Crok Desktop (avec un inspecteur d'équipe A2A), l'app web, iOS et Android.
- **Panneau latéral Aperçu dans Crok Desktop.** Le panneau latéral droit s'ouvre désormais sur l'onglet **Aperçu**, regroupant les raccourcis d'espace de travail, l'état des pull requests GitHub (vérifications CI, décisions de revue et statistiques de diff via la CLI `gh` avec repli sur l'API REST publique de GitHub) et les sous-agents actifs ou terminés avec commandes directes d'inspection, d'arrêt et de message ainsi qu'un point d'activité.
- **Icônes de fournisseurs dans Crok Desktop.** Les sélecteurs de modèles, la ligne compacte, le popover de modèles et le panneau Modèles affichent désormais des icônes vectorielles monochromes pour OpenAI, Anthropic, xAI, Google, DeepSeek, Meta, Z.ai, OpenRouter, Mistral, Qwen, Moonshot et MiniMax (en affichant le créateur sous-jacent pour les modèles OpenRouter connus), et le sélecteur de niveau de réflexion retire l'icône de cerveau.
- **Vérification intégrée des mises à jour sur Android.** Depuis **Profil**, Crok pour Android vérifie GitHub Releases pour détecter les nouvelles versions, contrôle la signature Ed25519 de `SHA256SUMS.txt` et l'empreinte SHA-256 de l'APK, affiche les notes dans votre langue et lance l'installateur système.
- **Version de Crok dans la TUI, correctif de scintillement de `/btw` et guides complets.** L'interface terminal affiche désormais la version propre de Crok (`2.2.1`) dans la bannière d'accueil, `/session-info`, la ligne d'état et la sortie CLI (en gardant `upstreamVersion` dans `crok version --json`). Ouvrir `/btw` pendant une tâche en cours ne fait plus scintiller les images du défilement. `/help` couvre tout le catalogue de commandes avec recherche par alias/description et sélecteurs d'arguments, tous les guides utilisateur sont intégrés et les questions `/btw` sur l'usage de Crok TUI joignent des extraits compacts des guides locaux.

### Contrôle à distance

Tous les crok de cette version se connectent au relais de production à https://crok.chenli.dev, comme la 2.2.0, et conservent la connexion existante. Le relais prend désormais en charge les événements de surface A2UI (`a2ui`) et les actions interactives (`a2ui_action` via `commands:sendA2uiAction`). Mettez chaque ordinateur à jour vers crok 2.2.1 et installez les apps mobiles de cette version pour profiter des surfaces A2UI à distance et du nouvel outil de mise à jour Android.

### Feedback et Agent Observability

Le rapport est inchangé par rapport à la 2.2.0 : chaque crok signale chaque appel de modèle qu'il fait, avec ses tours, exécutions d'outils, étapes et contrôles de garde, à [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) sur la stack Grafana Cloud du mainteneur, et `crok version --json` affiche l'hôte sous `agentObservability`. Un pouce levé ou baissé depuis Crok Desktop ou le terminal est enregistré sur la conversation de ce tour et comme la jauge `crok_feedback_rating` ; le retirer l'enregistre comme neutre.

Pour désactiver le rapport, ajoutez `agent_observability = false` sous `[features]` dans `~/.crok/config.toml`, ou définissez `CROK_AGENT_OBSERVABILITY=0`. Pour rapporter à votre propre stack, écrivez `~/.crok/agento11y.env` avec `crates/codegen/xai-grok-agento11y/setup.sh` du dépôt.

### Pour les développeurs

- A2A et A2UI : la nouvelle crate `xai-grok-a2a` implémente A2A v0.3.0 et A2UI v1.0 (registre de surfaces, RFC 6901 JSON Pointer, validation du Basic Catalog et passerelle DataPart A2A) ; ils se configurent via `[a2a]` et `[a2ui]` dans `~/.crok/config.toml`, avec les extensions ACP `x.ai/a2ui/action` et `x.ai/a2a/status`.
- Schéma du relais : `relay/convex/schema.ts` ajoute le type d'événement `a2ui` et le type de commande `a2ui_action` (`commands:sendA2uiAction`) ; les deux ajouts sont rétrocompatibles avec les entrées existantes.
- Les versions sont faites par `.github/workflows/release.yml` comme avant : quand une pull request qui monte `VERSION` est fusionnée dans `main`, il compile, vérifie et signe chaque fichier, exécute la porte d'évaluation et publie la version avec les notes de `release/notes/v2.2.1/`.

### Signature

La 2.2.1 est signée par le même certificat "Crok Code Signing" que la 2.2.0, la 2.1.1, la 2.1.0, la 2.0.4, la 2.0.3, la 2.0.2, la 2.0.1, la 2.0.0, la 1.5.2 et la 1.5.3. macOS lie les autorisations de confidentialité à la signature : ce que vous avez autorisé pour la 2.2.0 (Enregistrement de l'écran, Accessibilité, microphone, reconnaissance vocale) est donc conservé pour la 2.2.1. Cette compilation n'est pas notariée : une nouvelle installation nécessite donc une fois l'étape **Ouvrir quand même** ci-dessus.

L'app Android est signée avec la clé de publication que la 2.0.0 a introduite. L'app iOS n'est pas signée, comme l'explique **Apps pour téléphone**. La liste signée des sommes de contrôle est une chose distincte : elle permet à l'outil de mise à jour de vérifier un téléchargement et ne change pas la façon dont macOS traite l'app.

### Mise à jour depuis la 2.2.0

Utilisez **Crok Desktop › Rechercher des mises à jour…**, ou `crok upgrade` dans un terminal après avoir quitté Crok Desktop. Cette mise à jour est effectuée en place, dans le `Crok Desktop.app` installé : l'app garde donc sa place dans le Dock et le Finder, et aucune ancienne copie ne reste dans la Corbeille. La mise à jour prend l'image compilée avec le même SDK que l'app installée (macOS26-SDK ou macOS15-SDK), jamais l'autre.

La connexion à vos fournisseurs de modèles, les réglages, les tâches et le relais sont conservés : la 2.2.1 parle au même relais de production que la 2.2.0. Mettez à jour vers crok 2.2.1 chaque ordinateur que vous utilisez avec le relais et installez les apps du téléphone de cette version, comme l'explique **Apps pour téléphone** ci-dessus.

### Détails

- Intègre crok `{{CROK_VERSION}}`.
- Compilée par GitHub Actions à partir du tag `desktop-v2.2.1` sur `{{COMMIT}}` dans `main`. L'image du SDK macOS 26 a été compilée avec Xcode {{XCODE26}} et le SDK macOS {{SDK26}}, l'image du SDK macOS 15 avec Xcode {{XCODE15}} et le SDK macOS {{SDK15}}, et le `crok` autonome avec le SDK macOS {{TUI_SDK}}.
- Les deux images sont arm64, signées par le certificat Crok Code Signing et non notariées, et fonctionnent toutes deux sur macOS 14 Sonoma ou ultérieur.
- L'app iOS (`dev.chenli.crok.mobile`) est une compilation Release faite avec Xcode {{XCODE26}} ; l'app Android est une compilation release pour Android 8.0 ou ultérieur.
- Les sommes de contrôle SHA-256 sont à la fin de ces notes et dans `SHA256SUMS.txt`, qui couvre aussi les apps du téléphone. `release/README.md` dans le dépôt explique comment vérifier à la main la signature de la liste.
