Crok Desktop 2.1.1 est l'app macOS native de ce fork. Elle intègre crok, l'environnement d'exécution de l'agent et l'interface terminal `crok`, il n'y a donc rien d'autre à installer. Elle suit la 2.1.0, qui a ajouté Meta Model API et un verre plus léger. La 2.1.1 porte sur les questions de l'agent : la carte de question de Crok Desktop affiche de nouveau chaque question et chaque choix, vous n'êtes donc plus obligé de la passer, et le web et les apps du téléphone peuvent désormais répondre à une question que l'agent pose sur n'importe lequel de vos ordinateurs. Le texte collé dans le terminal du panneau latéral redevient lisible en mode clair.

Comme la 2.1.0, cette version est compilée et publiée par GitHub Actions, dès la fusion de sa pull request.

### Installation

1. Téléchargez l'image disque qui correspond à votre version de macOS et ouvrez-la. Le tableau de **Quelle image disque télécharger** indique laquelle.
2. Glissez **Crok Desktop** sur **Applications**.
3. Ouvrez Crok Desktop depuis Applications. Cette version n'est pas notariée : la première fois, macOS indique donc qu'il ne peut pas vérifier l'app. Fermez le message, ouvrez **Réglages Système › Confidentialité et sécurité**, cliquez sur **Ouvrir quand même** à côté du message concernant Crok Desktop, puis confirmez. Cette opération n'est à faire qu'une fois.
4. Connectez-vous dans **Réglages › Comptes** avec OpenRouter, OpenAI Codex, une clé d'API Anthropic, une clé d'API DeepSeek, une clé de Meta Model API ou une clé GLM Coding Plan.

Nécessite macOS 14 Sonoma ou ultérieur sur Apple silicon (M1 ou ultérieur).

### Quelle image disque télécharger

Les deux images sont Crok Desktop 2.1.1 et contiennent les mêmes fonctions. Elles ne diffèrent que par le SDK macOS avec lequel elles ont été compilées, qui décide si le cadre de la fenêtre utilise le Liquid Glass d'Apple :

| Image disque | Compilée avec | À utiliser sur | Barre de titre |
| --- | --- | --- | --- |
| `Crok-Desktop-2.1.1-arm64-macOS26-SDK.dmg` | SDK macOS {{SDK26}} | macOS 26 et ultérieur | Liquid Glass |
| `Crok-Desktop-2.1.1-arm64-macOS15-SDK.dmg` | SDK macOS {{SDK15}} | macOS 14 et 15 | Flou dépoli dans la fenêtre |

Sur macOS 26 et ultérieur, préférez l'image du SDK macOS 26 pour la barre de titre Liquid Glass. Sur macOS 14 ou 15, prenez l'image du SDK macOS 15. Elle fonctionne aussi sur les versions ultérieures : si vous ne savez pas quelle version de macOS vous avez, c'est le choix sûr. La zone de saisie est dessinée de la même façon dans les deux images.

`crok-2.1.1-aarch64-apple-darwin.tar.gz` est l'interface terminal `crok` seule, pour un Mac où vous ne voulez pas l'app : décompressez-la et placez `crok` dans votre `PATH`. Les apps du téléphone sont décrites dans **Apps pour téléphone**. `SHA256SUMS.txt` liste le SHA-256 de chaque téléchargement, et `SHA256SUMS.txt.sig` est la signature de cette liste, que l'outil de mise à jour vérifie.

### Apps pour téléphone

L'app Crok pour iPhone et Android suit les sessions de vos ordinateurs, affiche leurs réponses et demandes d'autorisation, et permet de lancer ou de diriger des tâches depuis n'importe où. Les apps du téléphone de cette version sont nouvelles : quand l'agent pose une question, une carte de question au-dessus de la zone de saisie vous permet de choisir ses réponses ou d'écrire la vôtre, puis de les envoyer ou de passer la question. Installez-les par-dessus celles de la 2.1.0 pour en profiter. Les apps du téléphone de la 2.1.0 et antérieures continuent de fonctionner : elles affichent la question sous forme de texte avec un bouton **Skip**. Les trois fichiers se connectent au relais de production.

- **Android 8.0 ou ultérieur :** téléchargez `Crok-Android-2.1.1.apk` sur le téléphone et ouvrez-le, en autorisant votre navigateur à installer des apps quand Android le demande, ou exécutez `adb install -r Crok-Android-2.1.1.apk`. Il est signé par la clé de publication introduite par la 2.0.0, donc il s'installe par-dessus l'APK d'une version antérieure. Un APK Crok que vous avez compilé vous-même est signé par une autre clé et bloque l'installation : retirez-le d'abord avec `adb uninstall dev.chenli.crok.mobile`, ou depuis les réglages du téléphone.
- **iPhone et iPad, iOS 17 ou ultérieur :** `Crok-iOS-2.1.1-unsigned.ipa` n'est pas signé, car une app pour appareils iOS est signée avec l'Apple ID de la personne qui l'installe. Installez-le avec un outil de chargement latéral comme AltStore ou Sideloadly, qui le signe avec votre Apple ID. Avec un Apple ID gratuit, iOS cesse d'ouvrir l'app au bout de 7 jours jusqu'à ce que vous l'installiez de nouveau. Pour la compiler vous-même, utilisez la configuration **Release** : le bouton Run de Xcode compile Debug, qui se connecte au relais de test.
- **Simulateur iOS :** `Crok-iOS-2.1.1-Simulator.zip` se décompresse en `Crok.app`, pour `xcrun simctl install booted Crok.app` sur un Mac avec Xcode.

Pour connecter le téléphone, touchez **Continuer avec GitHub ou Google**, connectez-vous sur la page qui s'ouvre à l'adresse https://crok.chenli.dev, puis touchez **Approuver**. Associez ensuite chaque ordinateur : lancez `crok remote login` dessus et scannez le code QR qu'il affiche depuis **Réglages › Associer un ordinateur** dans l'app, ou approuvez l'ordinateur sur la page web qui s'ouvre.

### Points forts

- **Chaque question et chaque choix dans la carte de question de Crok Desktop.** Quand l'agent posait une question, la carte sous la conversation était écrasée à environ 40 points : seuls la première question et son premier choix s'affichaient, le champ pour vos propres mots était masqué et **Continuer** restait grisé, si bien que **Passer** était le seul moyen d'avancer. La carte prend désormais la hauteur dont elle a besoin, jusqu'à 320 points, et défile au-delà. Chaque choix est une ligne pleine largeur avec sa description sous le libellé, les questions qui acceptent plusieurs réponses utilisent des cases à cocher et indiquent **Choisissez toutes les réponses qui conviennent**, et un choix sélectionné peut être désélectionné. **Continuer** fonctionne dès qu'une question a une réponse et compte les questions répondues jusqu'ici (**Continuer (1 sur 2)**) ; les questions que vous laissez de côté sont omises de la réponse au lieu d'être envoyées vides. Les textes de la carte existent dans les six langues de l'interface.
- **Répondre aux questions de l'agent depuis n'importe quel appareil.** Une question que l'agent posait dans une session suivie à distance ne pouvait recevoir de réponse que sur l'ordinateur qui l'exécutait : le web et les téléphones affichaient une session en attente sans rien à répondre, et une session démarrée depuis un téléphone voyait ses questions refusées. Désormais, le web, iOS et Android affichent une carte de question au-dessus de la zone de saisie : un seul choix, ou plusieurs quand la question le permet, un champ **Autre réponse…** pour vos propres mots, **Passer** et **Envoyer**, qui compte les questions répondues jusqu'ici (**Envoyer (1 sur 2)**). La carte défile à l'intérieur d'elle-même, si bien que la zone de saisie reste visible. L'ordinateur pose la question en même temps, et la première réponse, quel que soit l'appareil, l'emporte : la carte disparaît de tous les autres appareils.
- **Les questions de vos autres ordinateurs.** Une session d'un autre ordinateur que vous ouvrez dans le terminal ou dans Crok Desktop y pose ses questions comme une session locale, et renvoie votre réponse. Le terminal et Crok Desktop ferment une carte de question à laquelle un autre appareil a répondu.
- **Des collages lisibles dans le terminal du panneau latéral.** zsh met en évidence le texte collé en vidéo inverse. Le terminal du panneau latéral a un fond transparent pour laisser voir le verre, et en mode clair le texte collé apparaissait en noir sur un bloc presque noir. Partout où le terminal doit peindre son fond comme une couleur (vidéo inverse, caractère sous un curseur en bloc, programme qui demande les couleurs du terminal), il utilise désormais le noir ou le blanc, celui qui ressort le mieux sur ce qui se trouve dessous. Un programme qui demande la couleur de fond en mode clair reçoit blanc au lieu de noir.

### Contrôle à distance

Tous les crok de cette version se connectent au relais de production à https://crok.chenli.dev, comme la 2.1.0, et conservent la connexion existante. Le relais de production sert les changements web de cette version lorsqu'elle est publiée ; ce qui se passe sur un ordinateur arrive avec crok 2.1.1 sur cet ordinateur.

- **Les questions sur le relais.** crok 2.1.1 place les questions de l'agent sur le relais comme un nouveau type de demande en attente, à côté des demandes d'autorisation, avec chaque question et ses choix. Le relais vérifie chaque réponse par rapport à ce qui a été demandé, et l'agent la reçoit comme si on lui avait répondu sur l'ordinateur : les choix retenus, avec vos propres mots en notes.
- **crok plus ancien.** Un ordinateur qui n'exécute que crok 2.1.0 ou antérieur garde ses questions pour lui, comme avant : répondez-y sur cet ordinateur. Mettez-le à jour vers crok 2.1.1 pour répondre depuis n'importe où.
- **Apps du téléphone plus anciennes.** Le web affiche la nouvelle carte dès la publication de cette version. Les apps du téléphone de la 2.1.0 et antérieures affichent une question sous forme de texte avec un bouton **Skip**, pour que l'agent puisse continuer ; installez les apps du téléphone de cette version, comme l'explique **Apps pour téléphone** ci-dessus, pour y répondre.

### Feedback et Agent Observability

Le rapport est inchangé par rapport à la 2.1.0 : chaque crok signale chaque appel de modèle qu'il fait, avec ses tours, exécutions d'outils, étapes et contrôles de garde, à [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) sur la stack Grafana Cloud du mainteneur, et `crok version --json` affiche l'hôte sous `agentObservability`. Un pouce levé ou baissé depuis Crok Desktop ou le terminal est enregistré sur la conversation de ce tour et comme la jauge `crok_feedback_rating` ; le retirer l'enregistre comme neutre.

Pour désactiver le rapport, ajoutez `agent_observability = false` sous `[features]` dans `~/.crok/config.toml`, ou définissez `CROK_AGENT_OBSERVABILITY=0`. Pour rapporter à votre propre stack, écrivez `~/.crok/agento11y.env` avec `crates/codegen/xai-grok-agento11y/setup.sh` du dépôt.

### Pour les développeurs

- Relais : une demande en attente peut être `kind: "question"` avec `questions: [{question, multiSelect, options: [{label, description?}]}]` (au plus 8 questions d'au plus 12 choix). `commands:answer` accepte `optionId: "answer"` avec `answers: [{question, selected, text?}]`, ou `optionId: "skip"`, et lève `INVALID` pour une réponse qui ne correspond pas à la demande. Pour les clients antérieurs aux questions, `detail` liste chaque question et `options` se réduit à un seul Skip. `relay/DESIGN.md` §2, "Questions from any device", et `mobile/DESIGN.md` décrivent le contrat.
- Bridge : dans une session reflétée, `x.ai/ask_user_question` est proposé sur le relais pendant que l'interface pose aussi la question ; la première réponse l'emporte et la carte de l'autre côté est retirée avec `x.ai/remote/permission_resolved`. Une session que seul le bridge exécute pose la question sur le relais au lieu de la refuser. Les demandes d'autorisation partagent la même course (`first_answer`).
- `relay/scripts/questions-e2e.mjs` (28 vérifications) exécute tout le parcours contre un relais local, et `mock-llm.py` a un mode « ask me » pour lui.
- Bureau : la liste de questions de `ConversationView.swift` mesure sa propre hauteur, jusqu'à 320 points, et les réponses partielles omettent les questions sans réponse (`QuestionResponseTests`). Le SwiftTerm intégré au dépôt (`third_party/SwiftTerm`) remplace par du noir ou du blanc un fond par défaut entièrement transparent en vidéo inverse, en mode écran inversé, pour le curseur en bloc et dans les réponses de couleur OSC 10/11 (`TerminalColorTests`).
- Les versions sont faites par `.github/workflows/release.yml` comme avant : quand une pull request qui monte `VERSION` est fusionnée dans `main`, il compile, vérifie et signe chaque fichier, exécute la porte d'évaluation et publie la version avec les notes de `release/notes/v2.1.1/`.

### Signature

La 2.1.1 est signée par le même certificat "Crok Code Signing" que la 2.1.0, la 2.0.4, la 2.0.3, la 2.0.2, la 2.0.1, la 2.0.0, la 1.5.2 et la 1.5.3. macOS lie les autorisations de confidentialité à la signature : ce que vous avez autorisé pour la 2.1.0 (Enregistrement de l'écran, Accessibilité, microphone, reconnaissance vocale) est donc conservé pour la 2.1.1. Cette compilation n'est pas notariée : une nouvelle installation nécessite donc une fois l'étape **Ouvrir quand même** ci-dessus.

L'app Android est signée avec la clé de publication que la 2.0.0 a introduite. L'app iOS n'est pas signée, comme l'explique **Apps pour téléphone**. La liste signée des sommes de contrôle est une chose distincte : elle permet à l'outil de mise à jour de vérifier un téléchargement et ne change pas la façon dont macOS traite l'app.

### Mise à jour depuis la 2.1.0

Utilisez **Crok Desktop › Rechercher des mises à jour…**, ou `crok upgrade` dans un terminal après avoir quitté Crok Desktop. Cette mise à jour est effectuée en place, dans le `Crok Desktop.app` installé : l'app garde donc sa place dans le Dock et le Finder, et aucune ancienne copie ne reste dans la Corbeille. La mise à jour prend l'image compilée avec le même SDK que l'app installée (macOS26-SDK ou macOS15-SDK), jamais l'autre.

La connexion à vos fournisseurs de modèles, les réglages, les tâches et le relais sont conservés : la 2.1.1 parle au même relais de production que la 2.1.0. Mettez à jour vers crok 2.1.1 chaque ordinateur que vous utilisez avec le relais, pour que ses questions puissent recevoir une réponse depuis n'importe où, et installez les apps du téléphone de cette version, comme l'explique **Apps pour téléphone** ci-dessus.

### Détails

- Intègre crok `{{CROK_VERSION}}`.
- Compilée par GitHub Actions à partir du tag `desktop-v2.1.1` sur `{{COMMIT}}` dans `main`. L'image du SDK macOS 26 a été compilée avec Xcode {{XCODE26}} et le SDK macOS {{SDK26}}, l'image du SDK macOS 15 avec Xcode {{XCODE15}} et le SDK macOS {{SDK15}}, et le `crok` autonome avec le SDK macOS {{TUI_SDK}}.
- Les deux images sont arm64, signées par le certificat Crok Code Signing et non notariées, et fonctionnent toutes deux sur macOS 14 Sonoma ou ultérieur.
- L'app iOS (`dev.chenli.crok.mobile`) est une compilation Release faite avec Xcode {{XCODE26}} ; l'app Android est une compilation release pour Android 8.0 ou ultérieur.
- Les sommes de contrôle SHA-256 sont à la fin de ces notes et dans `SHA256SUMS.txt`, qui couvre aussi les apps du téléphone. `release/README.md` dans le dépôt explique comment vérifier à la main la signature de la liste.
