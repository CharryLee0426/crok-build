Crok 2.3.0 est la première version pour Windows et Linux en plus du Mac. Crok Desktop existe désormais aussi en app Windows, avec les fonctions de l'app macOS, l'interface en terminal `crok` fonctionne sous Linux et sous Windows avec PowerShell, et `crok upgrade` les met toutes à jour. Sur Mac, la réponse d'un sous-agent s'affiche en Markdown et s'ouvre immédiatement, le coût de la session avance pendant que les sous-agents travaillent, et une image web dans une carte A2UI attend un clic avant de se charger. L'app web propose une documentation en ligne en six langues, et tous les clients affichent l'agent par défaut sous le nom `crok-build`.

Cette version est compilée et publiée par GitHub Actions dès la fusion de sa pull request, comme 2.2.2.

### Installation sur Mac

1. Téléchargez l'image disque qui correspond à votre version de macOS et ouvrez-la. Le tableau de **Quelle image disque télécharger** indique laquelle.
2. Faites glisser **Crok Desktop** sur **Applications**.
3. Ouvrez Crok Desktop depuis Applications. Cette version n'est pas notarisée : la première fois, macOS indique qu'il ne peut pas vérifier l'app. Cliquez sur **OK**, ouvrez **Réglages Système › Confidentialité et sécurité**, cliquez sur **Ouvrir quand même** à côté du message de Crok Desktop, puis confirmez. Une seule fois suffit.
4. Connectez-vous dans **Réglages › Comptes** avec OpenRouter, OpenAI Codex, une clé d'API Anthropic, une clé d'API DeepSeek, une clé d'API Meta Model ou une clé GLM Coding Plan.

Nécessite macOS 14 Sonoma ou ultérieur sur Apple silicon (M1 ou ultérieur).

### Quelle image disque télécharger

Les deux images sont Crok Desktop 2.3.0 et offrent les mêmes fonctions. Elles ne diffèrent que par le SDK macOS utilisé pour les compiler, qui détermine si la fenêtre utilise le Liquid Glass d'Apple :

| Image disque | Compilée avec | À utiliser sur | Barre de titre |
| --- | --- | --- | --- |
| `Crok-Desktop-2.3.0-arm64-macOS26-SDK.dmg` | SDK macOS {{SDK26}} | macOS 26 et ultérieur | Liquid Glass |
| `Crok-Desktop-2.3.0-arm64-macOS15-SDK.dmg` | SDK macOS {{SDK15}} | macOS 14 et 15 | Flou dépoli dans la fenêtre |

Sur macOS 26 et ultérieur, préférez l'image du SDK macOS 26 pour la barre de titre Liquid Glass. Sur macOS 14 ou 15, prenez l'image du SDK macOS 15. Elle fonctionne aussi sur les versions ultérieures : si vous ne savez pas quel macOS vous avez, c'est le choix sûr.

`crok-2.3.0-aarch64-apple-darwin.tar.gz` est l'interface en terminal `crok` seule, pour un Mac sur lequel vous ne voulez pas l'app : décompressez-la et placez `crok` dans votre `PATH`. `SHA256SUMS.txt` liste le SHA-256 de chaque téléchargement, et `SHA256SUMS.txt.sig` est la signature de cette liste, que le programme de mise à jour vérifie.

### Installation sous Windows

Crok Desktop pour Windows fonctionne sous Windows 10 et 11 en 64 bits et existe sous deux formes :

- `Crok-Desktop-2.3.0-x64-Windows-Setup.exe` installe l'app pour l'utilisateur actuel, sans droits d'administrateur, ajoute des raccourcis dans le menu Démarrer et sur le bureau, et ouvre l'app à la fin.
- `Crok-Desktop-2.3.0-x64-Windows.zip` est la même app sans programme d'installation : décompressez-la où vous voulez et lancez `Crok Desktop.exe`.

L'app inclut `crok.exe`, il n'y a donc rien d'autre à installer. Connectez-vous dans **Réglages › Comptes**, comme sur Mac. L'app n'a pas de signature de code : Microsoft Defender SmartScreen peut bloquer le premier lancement avec **Windows a protégé votre ordinateur**. Cliquez sur **Informations complémentaires**, puis sur **Exécuter quand même**.

Elle reprend la conversation, les cartes, les commandes slash, les feuilles, la carte Vue d'ensemble, les réglages et le contrôle à distance de l'app macOS, dans les six langues de l'interface. Le terminal du panneau latéral utilise PowerShell 7 (`pwsh`) s'il est installé, sinon Windows PowerShell ; **Réglages › Crok › Shell du terminal** ou `CROK_SHELL` choisissent un autre shell. Pour utiliser crok aussi dans un terminal, cliquez sur **Installer** à côté de **Réglages › Crok › Outil en ligne de commande**, qui ajoute le `crok.exe` de l'app à votre `PATH` utilisateur. Quelques messages de commandes slash et certaines lignes du diagnostic et de l'utilisation restent en anglais.

`crok-2.3.0-x86_64-pc-windows-msvc.zip` est l'interface en terminal seule : décompressez-la et placez `crok.exe` dans votre `PATH`. Sous Windows, son outil shell et ses terminaux utilisent PowerShell.

### Installation sous Linux

`crok-2.3.0-x86_64-unknown-linux-gnu.tar.gz` (compilé avec glibc {{LINUX_GLIBC_X86_64}}) et `crok-2.3.0-aarch64-unknown-linux-gnu.tar.gz` (glibc {{LINUX_GLIBC_AARCH64}}) contiennent l'interface en terminal `crok` pour Linux avec cette glibc ou une plus récente. Décompressez celui de votre machine et placez `crok` dans votre `PATH`.

### Apps pour téléphone

L'app Crok pour iPhone et Android n'apporte pas de nouveauté dans cette version ; les deux portent la version `2.3.0`, pour correspondre à vos ordinateurs. Installez-les par-dessus celles de 2.2.2 si vous le souhaitez ; sur Android, **Profil** peut aussi trouver et installer la mise à jour. Les trois fichiers se connectent au relais de production.

- **Android 8.0 ou ultérieur :** téléchargez `Crok-Android-2.3.0.apk` sur le téléphone et ouvrez-le, ou lancez `adb install -r Crok-Android-2.3.0.apk`. Il est signé avec la clé de publication introduite par 2.0.0 et s'installe donc par-dessus l'APK d'une version précédente. Un APK Crok que vous avez compilé vous-même bloque l'installation : supprimez-le d'abord avec `adb uninstall dev.chenli.crok.mobile`.
- **iPhone et iPad, iOS 17 ou ultérieur :** `Crok-iOS-2.3.0-unsigned.ipa` n'est pas signé, car une app pour appareils iOS est signée avec l'identifiant Apple de la personne qui l'installe. Installez-le avec un outil de sideloading comme AltStore ou Sideloadly.
- **Simulateur iOS :** `Crok-iOS-2.3.0-Simulator.zip` se décompresse en `Crok.app`, pour `xcrun simctl install booted Crok.app` sur un Mac avec Xcode.

Pour connecter le téléphone, touchez **Continuer avec GitHub ou Google**, connectez-vous sur la page qui s'ouvre à https://crok.chenli.dev et touchez **Approuver**. Associez ensuite chaque ordinateur : lancez `crok remote login` dessus et scannez le code QR qu'il affiche depuis **Réglages › Associer un ordinateur** dans l'app.

### Points forts

- **Crok Desktop pour Windows.** Un portage de l'app macOS, décrit dans **Installation sous Windows**. Depuis la dernière préversion, il affiche aussi les réponses des sous-agents en Markdown, compte leurs dépenses dans le coût, charge les images web A2UI sur un clic, vous salue en écriture manuscrite comme le Mac, et ses panneaux, feuilles, réglages et menus sont traduits.
- **L'interface en terminal sous Linux et Windows.** Sous Windows, l'outil shell et les terminaux de crok exécutent PowerShell 7 ou Windows PowerShell, et `CROK_SHELL` choisit n'importe quel shell sur tout système. `crok upgrade` connaît les archives Linux, le zip Windows et le dossier d'installation de l'app Windows.
- **Réponses des sous-agents en Markdown, ouvertes immédiatement.** La réponse d'un sous-agent terminé est dessinée comme une réponse ordinaire (titres, listes, tableaux, formules, code avec Copier) dans la carte Vue d'ensemble et le panneau Sous-agents, et une nouvelle feuille l'affiche en entier, aussi depuis la feuille Tâches. Ouvrir la ligne d'un sous-agent terminé montre sa réponse aussitôt, sans interroger crok. Une erreur ou un motif d'arrêt reste en texte brut.
- **Les dépenses des sous-agents comptent pendant leur travail.** Un sous-agent en cours signale ce qu'il a dépensé à son parent toutes les deux secondes : l'utilisation de la session, la ligne d'état et le coût de la carte Vue d'ensemble avancent pendant que les sous-agents travaillent au lieu de sauter à la fin. Quand la facture peut être incomplète, le coût affiche comme minimum ce que l'on sait avoir été dépensé. L'utilisation de la session indique combien de sous-agents ses totaux incluent.
- **Les images web A2UI attendent un clic.** Une image à une adresse web dans une carte A2UI ne se charge plus dès l'affichage de la carte, ce qui indiquait à ce serveur quand et d'où la carte était lue. Elle affiche un espace réservé qui nomme l'hôte et se charge sur un clic, comme les images des réponses. Les images intégrées à la carte ou présentes sur votre ordinateur s'affichent aussitôt, et une adresse illisible indique **Image indisponible**.
- **Documentation en ligne.** Tous les guides de Crok Build sont sur https://crok.chenli.dev/docs en anglais, 简体中文, 日本語, espagnol, français et allemand, avec recherche, captures d'écran de chaque client et changement de langue. **Documentation en ligne** dans la fenêtre des guides, `/docs web` dans la TUI et les deux apps de bureau l'ouvrent dans la langue de votre interface, au guide affiché.
- **L'agent par défaut s'affiche sous le nom `crok-build`.** Les agents Build gardent leurs identifiants (`grok-build`, `grok-build-plan`, etc.) dans `config.toml`, les sessions et le protocole, et s'affichent sous le nom `crok-build` dans la TUI, les deux apps de bureau, le tableau des tâches et les réponses. Les deux noms sont acceptés en saisie.

### Contrôle à distance

Chaque crok de cette version se connecte au relais de production à https://crok.chenli.dev et garde la connexion qu'il a déjà. Crok Desktop pour Windows s'associe au relais comme l'app Mac. L'app web ajoute la documentation en ligne et affiche sa version 2.3.0.

### Retours et Agent Observability

Les rapports sont inchangés depuis 2.2.2 : chaque crok, sur chaque système, signale chaque appel au modèle à [Grafana Agent Observability](https://grafana.com/docs/grafana-cloud/machine-learning/agent-observability/) sur la pile Grafana Cloud du mainteneur, et `crok version --json` affiche l'hôte sous `agentObservability`. Un pouce levé ou baissé est enregistré dans la jauge `crok_feedback_rating`.

Pour désactiver les rapports, ajoutez `agent_observability = false` sous `[features]` dans `~/.crok/config.toml`, ou définissez `CROK_AGENT_OBSERVABILITY=0`.

### Pour les développeurs

- La CI ajoute des tâches TUI sous Linux x86_64 et aarch64 et sous Windows avec PowerShell, ainsi qu'une tâche pour l'app de bureau Windows (vérification des types, tests unitaires, de composants, de bout en bout et d'empaquetage) ; **All builds** les exige.
- Crok Desktop pour Windows se trouve dans `desktop/windows` (Electron, React et TypeScript). Ses textes viennent du catalogue de l'app macOS, et `make test-desktop-windows` lance ses suites.
- `x.ai/session/usage` ajoute les rapports des sous-agents en cours aux totaux de la session et donne `costUsdTicksAtLeast` quand une facture risque d'être sous-estimée.
- `VERSION` est l'unique numéro de version : l'app web, iOS et Android le portent désormais aussi, et `release/set-version.sh` écrit chaque copie.
- Les versions sont créées par `.github/workflows/release.yml` comme avant, désormais avec les builds Linux et Windows, et avec les notes de `release/notes/v2.3.0/`.

### Signature

Les fichiers Mac de 2.3.0 sont signés par le même certificat « Crok Code Signing » que 2.2.2 et toutes les versions jusqu'à 1.5.2 : ce que vous avez autorisé pour 2.2.2 (enregistrement de l'écran, accessibilité, micro, reconnaissance vocale) est conservé. La version n'est pas notarisée : une nouvelle installation demande une fois l'étape **Ouvrir quand même** ci-dessus.

Les fichiers Windows et Linux n'ont pas de signature de code. Comme tous les autres fichiers, ils sont couverts par `SHA256SUMS.txt` et sa signature, que vérifie `crok upgrade`. L'app Android est signée avec la clé de publication introduite par 2.0.0, et l'app iOS n'est pas signée, comme l'explique **Apps pour téléphone**.

### Mise à jour depuis 2.2.2

Sur Mac, utilisez **Crok Desktop › Rechercher les mises à jour…**, ou `crok upgrade` dans un terminal, Crok Desktop fermé. La mise à jour se fait sur place et prend l'image compilée avec le même SDK que l'app installée. La connexion à vos fournisseurs de modèles, les réglages, les tâches et le relais sont conservés.

Sous Windows et Linux, il n'y a rien à mettre à jour : installez comme indiqué ci-dessus. Les versions suivantes se mettront à jour par **Aide › Rechercher les mises à jour…** dans l'app Windows, et par `crok upgrade` pour un `crok` seul.

### Détails

- Inclut crok `{{CROK_VERSION}}`.
- Compilé par GitHub Actions à partir de l'étiquette `desktop-v2.3.0` sur `{{COMMIT}}` de `main`. L'image du SDK macOS 26 a été compilée avec Xcode {{XCODE26}} et le SDK macOS {{SDK26}}, celle du SDK macOS 15 avec Xcode {{XCODE15}} et le SDK macOS {{SDK15}}, et le `crok` seul avec le SDK macOS {{TUI_SDK}}.
- Crok Desktop pour Windows fonctionne sur Electron {{WINDOWS_ELECTRON}} et est compilé pour x64.
- L'app iOS (`dev.chenli.crok.mobile`) est une version Release compilée avec Xcode {{XCODE26}} ; l'app Android est une version de publication pour Android 8.0 ou ultérieur.
- Les sommes SHA-256 figurent à la fin de ces notes et dans `SHA256SUMS.txt`. `release/README.md` dans le dépôt explique comment vérifier la signature de la liste à la main.
