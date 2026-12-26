Crok 2.4.0 réunit les questions, les demandes d’approbation et les travaux terminés dans une boîte de réception. Vous pouvez aussi piloter votre Mac en temps réel et changer plus facilement de modèle ou de branche sous Windows.

### Points forts

- Saisissez `/inbox` dans le terminal en plein écran ou ouvrez la boîte de réception dans Crok Desktop. Les demandes en attente précèdent les échecs et les résultats non lus. Le compteur exclut les sessions en cours. Ouvrez la session d’origine pour répondre ou donner votre accord.
- Si les sous-agents sont disponibles, saisissez `/coordinate` suivi de votre objectif pour répartir les tâches indépendantes. La commande `/coordinate status` affiche la progression enregistrée des sessions enfants sans appeler le modèle.
- Sur macOS, essayez `/computer-use mode guide` pour afficher des indications à l’écran. Par défaut, l’app de bureau agit en arrière-plan et le terminal simule les actions. Le contrôle direct de la souris et du clavier exige votre accord. Vous pouvez limiter la capture à une seule app.
- Avec Gemini Live ou OpenAI Realtime, parlez dans Crok Desktop ou écrivez dans le terminal. Le partage d’écran continue quand vous changez de session. Utilisez `/computer-use stop` pour l’arrêter. Les commandes courantes comme le défilement peuvent s’exécuter localement.
- Sous Windows, recherchez des modèles, changez de branche Git et ouvrez le graphe Git depuis la zone de saisie. La commande `/trace` affiche le déroulement d’une tâche. La vue d’ensemble actualise le coût de la tâche et de ses sous-agents pendant leur exécution. Les deux apps de bureau peuvent appliquer une mise à jour même si un autre ordinateur travaille encore.

### Installation sur Mac

1. Téléchargez l'image disque qui correspond à votre version de macOS et ouvrez-la. Le tableau de **Quelle image disque télécharger** indique laquelle.
2. Faites glisser **Crok Desktop** sur **Applications**.
3. Ouvrez Crok Desktop depuis Applications. Cette version n'est pas notarisée : la première fois, macOS indique qu'il ne peut pas vérifier l'app. Cliquez sur **OK**, ouvrez **Réglages Système › Confidentialité et sécurité**, cliquez sur **Ouvrir quand même** à côté du message de Crok Desktop, puis confirmez. Une seule fois suffit.
4. Connectez-vous dans **Réglages › Comptes** avec OpenRouter, OpenAI Codex, une clé d'API Anthropic, une clé d'API DeepSeek, une clé d'API Meta Model ou une clé GLM Coding Plan.

Nécessite macOS 14 Sonoma ou ultérieur sur Apple silicon (M1 ou ultérieur).

### Quelle image disque télécharger

Les deux images sont Crok Desktop 2.4.0 et offrent les mêmes fonctions. Elles ne diffèrent que par le SDK macOS utilisé pour les compiler, qui détermine si la fenêtre utilise le Liquid Glass d'Apple :

| Image disque | Compilée avec | À utiliser sur | Barre de titre |
| --- | --- | --- | --- |
| `Crok-Desktop-2.4.0-arm64-macOS26-SDK.dmg` | SDK macOS {{SDK26}} | macOS 26 et ultérieur | Liquid Glass |
| `Crok-Desktop-2.4.0-arm64-macOS15-SDK.dmg` | SDK macOS {{SDK15}} | macOS 14 et 15 | Flou dépoli dans la fenêtre |

Sur macOS 26 et ultérieur, préférez l'image du SDK macOS 26 pour la barre de titre Liquid Glass. Sur macOS 14 ou 15, prenez l'image du SDK macOS 15. Elle fonctionne aussi sur les versions ultérieures : si vous ne savez pas quel macOS vous avez, c'est le choix sûr.

`crok-2.4.0-aarch64-apple-darwin.tar.gz` est l'interface en terminal `crok` seule, pour un Mac sur lequel vous ne voulez pas l'app : décompressez-la et placez `crok` dans votre `PATH`. `SHA256SUMS.txt` liste le SHA-256 de chaque téléchargement, et `SHA256SUMS.txt.sig` est la signature de cette liste, que le programme de mise à jour vérifie.

### Installation sous Windows

Crok Desktop pour Windows fonctionne sous Windows 10 et 11 en 64 bits et existe sous deux formes :

- `Crok-Desktop-2.4.0-x64-Windows-Setup.exe` installe l'app pour l'utilisateur actuel, sans droits d'administrateur, ajoute des raccourcis dans le menu Démarrer et sur le bureau, et ouvre l'app à la fin.
- `Crok-Desktop-2.4.0-x64-Windows.zip` est la même app sans programme d'installation : décompressez-la où vous voulez et lancez `Crok Desktop.exe`.

L'app inclut `crok.exe`, il n'y a donc rien d'autre à installer. Connectez-vous dans **Réglages › Comptes**, comme sur Mac. L'app n'a pas de signature de code : Microsoft Defender SmartScreen peut bloquer le premier lancement avec **Windows a protégé votre ordinateur**. Cliquez sur **Informations complémentaires**, puis sur **Exécuter quand même**.

Elle reprend la conversation, les cartes, les commandes slash, les feuilles, la carte Vue d'ensemble, les réglages et le contrôle à distance de l'app macOS, dans les six langues de l'interface. Le terminal du panneau latéral utilise PowerShell 7 (`pwsh`) s'il est installé, sinon Windows PowerShell ; **Réglages › Crok › Shell du terminal** ou `CROK_SHELL` choisissent un autre shell. Pour utiliser crok aussi dans un terminal, cliquez sur **Installer** à côté de **Réglages › Crok › Outil en ligne de commande**, qui ajoute le `crok.exe` de l'app à votre `PATH` utilisateur. Quelques messages de commandes slash et certaines lignes du diagnostic et de l'utilisation restent en anglais.

`crok-2.4.0-x86_64-pc-windows-msvc.zip` est l'interface en terminal seule : décompressez-la et placez `crok.exe` dans votre `PATH`. Sous Windows, son outil shell et ses terminaux utilisent PowerShell.

### Installation sous Linux

`crok-2.4.0-x86_64-unknown-linux-gnu.tar.gz` (compilé avec glibc {{LINUX_GLIBC_X86_64}}) et `crok-2.4.0-aarch64-unknown-linux-gnu.tar.gz` (glibc {{LINUX_GLIBC_AARCH64}}) contiennent l'interface en terminal `crok` pour Linux avec cette glibc ou une plus récente. Décompressez celui de votre machine et placez `crok` dans votre `PATH`.

### Apps pour téléphone

Sur iOS, Android et le web, ouvrez la boîte de réception depuis les sessions pour voir le travail de tous les ordinateurs associés. L’action de passer à l’élément suivant ouvre la session la plus urgente.

- **Android 8.0 ou ultérieur :** téléchargez `Crok-Android-2.4.0.apk` sur le téléphone et ouvrez-le, ou lancez `adb install -r Crok-Android-2.4.0.apk`. Il est signé avec la clé de publication introduite par 2.0.0 et s'installe donc par-dessus l'APK d'une version précédente. Un APK Crok que vous avez compilé vous-même bloque l'installation : supprimez-le d'abord avec `adb uninstall dev.chenli.crok.mobile`.
- **iPhone et iPad, iOS 17 ou ultérieur :** `Crok-iOS-2.4.0-unsigned.ipa` n'est pas signé, car une app pour appareils iOS est signée avec l'identifiant Apple de la personne qui l'installe. Installez-le avec un outil de sideloading comme AltStore ou Sideloadly.
- **Simulateur iOS :** `Crok-iOS-2.4.0-Simulator.zip` se décompresse en `Crok.app`, pour `xcrun simctl install booted Crok.app` sur un Mac avec Xcode.

Pour connecter le téléphone, touchez **Continuer avec GitHub ou Google**, connectez-vous sur la page qui s'ouvre à https://crok.chenli.dev et touchez **Approuver**. Associez ensuite chaque ordinateur : lancez `crok remote login` dessus et scannez le code QR qu'il affiche depuis **Réglages › Associer un ordinateur** dans l'app.

### Retours et Agent Observability

Windows transmet désormais l’utilisation des modèles au service [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) du responsable du projet même si Node ne figure pas dans le chemin du système. La commande `crok version --json` affiche l’hôte sous `agentObservability`. Les évaluations sont enregistrées dans `crok_feedback_rating`.

Pour désactiver les rapports, ajoutez `agent_observability = false` sous `[features]` dans `~/.crok/config.toml`, ou définissez `CROK_AGENT_OBSERVABILITY=0`.

### Signature

Les fichiers Mac de 2.4.0 sont signés par le même certificat « Crok Code Signing » que 2.3.0 et toutes les versions jusqu'à 1.5.2 : ce que vous avez autorisé pour 2.3.0 (enregistrement de l'écran, accessibilité, micro, reconnaissance vocale) est conservé. La version n'est pas notarisée : une nouvelle installation demande une fois l'étape **Ouvrir quand même** ci-dessus.

Les fichiers Windows et Linux n'ont pas de signature de code. Comme tous les autres fichiers, ils sont couverts par `SHA256SUMS.txt` et sa signature, que vérifie `crok upgrade`. L'app Android est signée avec la clé de publication introduite par 2.0.0, et l'app iOS n'est pas signée, comme l'explique **Apps pour téléphone**.

### Mise à jour depuis 2.3.0

Sur Mac, utilisez **Crok Desktop › Rechercher les mises à jour…**, ou `crok upgrade` dans un terminal, Crok Desktop fermé. La mise à jour se fait sur place et prend l'image compilée avec le même SDK que l'app installée. La connexion à vos fournisseurs de modèles, les réglages, les tâches et le relais sont conservés.

Sous Windows, choisissez **Aide › Rechercher les mises à jour…**. Pour le terminal autonome sous Windows ou Linux, exécutez `crok upgrade`.

### Détails

- Inclut crok `{{CROK_VERSION}}`.
- Compilé par GitHub Actions à partir de l'étiquette `desktop-v2.4.0` sur `{{COMMIT}}` de `main`. L'image du SDK macOS 26 a été compilée avec Xcode {{XCODE26}} et le SDK macOS {{SDK26}}, celle du SDK macOS 15 avec Xcode {{XCODE15}} et le SDK macOS {{SDK15}}, et le `crok` seul avec le SDK macOS {{TUI_SDK}}.
- Crok Desktop pour Windows fonctionne sur Electron {{WINDOWS_ELECTRON}} et est compilé pour x64.
- L'app iOS (`dev.chenli.crok.mobile`) est une version Release compilée avec Xcode {{XCODE26}} ; l'app Android est une version de publication pour Android 8.0 ou ultérieur.
- Les sommes SHA-256 figurent à la fin de ces notes et dans `SHA256SUMS.txt`. `release/README.md` dans le dépôt explique comment vérifier la signature de la liste à la main.
