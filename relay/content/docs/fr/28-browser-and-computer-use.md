# Utilisation du navigateur et de l'ordinateur

Deux outils facultatifs permettent à Crok de travailler en dehors du terminal :

- **`browser`** travaille dans votre propre navigateur web, connecté à vos comptes, ou dans un navigateur propre à Crok : il ouvre des pages, les lit, clique, saisit du texte, remplit des formulaires et gère les onglets.
- **`computer`** voit votre écran et utilise la souris et le clavier, dans n'importe quelle app (macOS uniquement).

Les deux sont désactivés tant que vous ne les activez pas. Ce sont des outils propres à Crok ; ils fonctionnent donc avec tous les fournisseurs de modèles auxquels vous pouvez vous connecter (OpenRouter, OpenAI Codex, l'API Claude, DeepSeek, l'API Meta Model et le GLM Coding Plan), pas seulement avec l'API d'Anthropic. Leurs actions suivent les ensembles d'outils de navigateur et d'ordinateur d'Anthropic (`browser_toolset_20260801` et `computer_toolset_20260801`) ; un modèle qui les connaît y retrouve donc les mêmes noms, entrées et réponses.

---

## Les activer

| Où | Comment |
|---|---|
| Terminal | `/browser-use` et `/computer-use` (`on`, `off`, ou rien pour basculer), ou `/settings` → **Utilisation du navigateur** / **Utilisation de l'ordinateur** |
| Crok Desktop | **Réglages** → **Utilisation du navigateur et de l'ordinateur**, ou les deux mêmes commandes |
| `config.toml` | `browser_use` et `computer_use` sous `[features]` |
| Environnement | `CROK_BROWSER_USE=1`, `CROK_COMPUTER_USE=1` |

```toml
[features]
browser_use = true
computer_use = true     # macOS only
```

Les interrupteurs sont lus au démarrage d'une session. Dans le terminal, redémarrez Crok après en avoir changé un ; dans Crok Desktop, chaque nouvelle tâche prend en compte le changement.

---

## Le navigateur

Par défaut, Crok travaille dans **votre propre navigateur** : il ouvre une fenêtre à lui dans le Chrome que vous utilisez déjà, sur le profil que vous avez utilisé en dernier, de sorte que tous les sites auxquels vous êtes connecté le restent et que vous n'avez jamais à vous reconnecter pour Crok. Il utilise le premier navigateur basé sur Chromium qu'il trouve (Google Chrome, Chromium, Microsoft Edge ou Brave), ou celui nommé par `[toolset.browser] executable`. Crok ne voit et ne contrôle que les onglets qu'il ouvre ; vos propres onglets et fenêtres ne sont jamais montrés au modèle. Chaque session travaille dans ses propres onglets et les ferme à sa fin.

### Laisser entrer Crok

Chrome ne laisse une autre app entrer dans votre navigateur que lorsque vous le dites, en deux étapes :

1. **Une fois :** dans Chrome, ouvrez `chrome://inspect/#remote-debugging` et activez **Allow remote debugging for this browser instance** (Chrome 144 ou version ultérieure). Cela reste activé, d'un redémarrage à l'autre, jusqu'à ce que vous le désactiviez à cet endroit.
2. **À chaque session :** la première fois qu'une session Crok utilise le navigateur, Chrome demande **Allow remote debugging?** Cliquez sur **Allow**. C'est une fois par tâche Crok Desktop, ou une fois par exécution de `crok` dans un terminal ; Crok attend votre réponse pendant deux minutes.

Tant que Crok est connecté, Chrome affiche « Chrome is being controlled by automated test software » dans toutes ses fenêtres. Si Chrome ne tourne pas, Crok le démarre comme vous le feriez ; à la fin d'une session, Chrome continue de tourner. Les téléchargements vont là où les réglages de votre navigateur l'indiquent.

L'avertissement propre à Chrome s'applique : une app que vous autorisez obtient le même contrôle du navigateur que vous, y compris sur vos sites connectés. Crok demande toujours avant d'agir dans une page et avant d'ouvrir chaque nouveau site (voir [Permissions](#permissions)), et l'interrupteur ne fait que permettre aux apps de *demander* : rien n'entre sans votre **Allow**. Les autres navigateurs basés sur Chromium fonctionnent de la même façon lorsque leur page d'inspection a le même interrupteur.

### Un profil propre à Crok

Pour tenir Crok à l'écart de votre propre navigation, donnez-lui un profil de navigateur à lui :

```toml
[toolset.browser]
profile = "crok"
```

Crok exécute alors un navigateur avec le profil `$CROK_HOME/browser/profile` (ou `profile_dir`) : les sites auxquels Crok doit être connecté, vous vous y connectez une fois dans cette fenêtre. Rien n'a besoin d'être autorisé, le navigateur peut s'exécuter sans fenêtre (`headless = true`), et les téléchargements vont dans `$CROK_HOME/browser/downloads`. Le navigateur démarre à la première action de navigateur, ou Crok se connecte à celui qui tourne déjà avec ce profil, et Crok le quitte lorsque la dernière session le laisse sans onglets. Dans Crok Desktop, choisissez-le sous **Réglages** → **Utilisation du navigateur et de l'ordinateur** → **Profil du navigateur**.

### Ce que le modèle peut faire

| Type | Actions |
|---|---|
| Regarder | `screenshot`, `zoom`, `read_page` (les éléments de la page, chacun avec une référence comme `ref_12`), `find`, `get_page_text` |
| Agir | `navigate` (une adresse, `back`, `forward` ou `reload`), `left_click`, `right_click`, `middle_click`, `double_click`, `triple_click`, `hover`, `left_click_drag`, `left_mouse_down`, `left_mouse_up`, `mouse_move`, `scroll`, `scroll_to`, `type`, `key`, `hold_key`, `form_input`, `file_upload`, `wait` |
| Onglets | `new_tab`, `list_tabs`, `switch_tab`, `close_tab` |
| Débogage | `read_console`, `read_network`, `javascript_exec` |

Les clics et autres actions du pointeur prennent soit une référence d'élément issue de `read_page` ou `find`, soit un point de la dernière capture d'écran. Chaque réponse se termine par les onglets de la session et celui qui est actif. Plusieurs appels de navigateur dans une même réponse du modèle s'exécutent dans l'ordre ; dès que l'un échoue, les autres appels de cette réponse ne sont pas exécutés, de sorte que le modèle regarde de nouveau avant de continuer.

Les pages ne peuvent pas interrompre le travail avec une boîte de dialogue : les alertes sont acceptées, les confirmations et les invites sont rejetées, et la réponse indique quelles boîtes de dialogue sont apparues. Les téléchargements sont signalés aussi.

---

## L'ordinateur (macOS)

Sur macOS, l’outil `computer` ajoute un compagnon de bureau et un moteur d’automatisation de type Skydive / Freefall à **Crok Desktop** et à la **TUI du terminal**. Il lit l’écran en direct et la table des éléments `#N` d’Accessibilité, exécute des commandes locales sans modèle et affiche un curseur flottant à 60 Hz avec des annotations. **Esc × 2** vous rend la main depuis n’importe quelle app.

### Quatre modes d’exécution

| Mode | Fonction |
|---|---|
| `background` | **Par défaut dans Crok Desktop.** Envoie des événements en arrière-plan à l’app cible via Accessibilité (`press_element`, `type_element`, `focus_element`). Le pointeur reste en place et vous pouvez travailler dans d’autres apps. |
| `dry-run` | **Par défaut dans le terminal.** Prépare les actions et indique où le compagnon interviendrait sans envoyer de saisie au système. |
| `drive` | Utilise votre souris et votre clavier (`CGEventPost`) avec votre accord explicite (`drive_consent = true`). L’agent se met en pause dès que vous y touchez. |
| `guide` | Guide en lecture seule avec pointeurs, cercles, flèches, surlignages et cartes de réponse en Markdown. Le filtre de sécurité et le moteur d’exécution refusent les clics, la saisie et les frappes. |

### Compagnon, Live et Fast Stream

Dans la TUI, la connexion Live appartient à la session qui l’a lancée. Ouvrez `/inbox` pour consulter les autres sessions pendant son fonctionnement. Revenez à la session d’origine pour envoyer une demande ou lire les réponses. Lancez `/computer-use stop` depuis n’importe quelle session de cette TUI pour interrompre Live, même pendant la connexion. **Le partage d’écran reste actif quand vous changez de session.**

Une fois l’utilisation de l’ordinateur activée dans Crok Desktop ou le terminal, vous disposez des fonctions suivantes.

- **Barre des menus et fenêtre de commande flottante.** Cliquez sur le curseur dans la barre des menus de macOS, appuyez sur **`⇧⌘Space`** ou choisissez **Tâche → Compagnon d'utilisation de l'ordinateur**. Ouvrir la fenêtre ou maintenir **`⌃Space`** prépare ScreenCaptureKit et la table `#N` d’Accessibilité pour éviter l’attente au premier tour.
- Cliquez sur **Live** dans la fenêtre ou lancez `/computer-use live start` dans la TUI pour maintenir une connexion WebSocket avec Gemini Live ou OpenAI Realtime. Les deux reçoivent les images de l’écran et peuvent appeler les outils (`act`, `find`, `draw`, `say`, `stop`). Les échanges dans le terminal se font par écrit. Crok Desktop propose aussi la voix.
- **Flux SSE ligne par ligne pour tous les fournisseurs.** Même sans clé Gemini Live ou OpenAI Realtime et **sans projet ouvert** dans Crok Desktop, Fast Stream (`live_backend = "fast"` ou repli automatique) reçoit des commandes Freefall en texte brut par SSE depuis OpenRouter, Anthropic, OpenAI ou Gemini. Dès réception de `\n`, la première ligne s’exécute pendant que le modèle génère la deuxième.
- **Commandes instantanées en moins de 10 ms.** Ces commandes s’exécutent localement sans appel au modèle — `scroll down`, `scroll up`, `page down`, `page up`, `again`, `undo`, `redo`, `copy`, `paste`, `next tab`, `zoom in`, `open Safari`, `open github.com`, `stop`. Si un navigateur est au premier plan, vous pouvez aussi utiliser `reload`, `back`, `forward`, `new tab`, `find`.
- **Ciblage par sens `@"target"` ou par numéro `#N`.** Les modèles et les outils Live peuvent désigner des contrôles avec `click @"Send button"`, `scroll @"second tab" 0 -5` ou `action: "find"` (qui renvoie `@t1`). La recherche locale dans l’arbre d’accessibilité prend `< 2 ms`, privilégie les menus et dialogues ouverts et reconnaît les rôles, les ordinaux et les textes chinois, japonais et coréens.
- **Prompt système `<computer_use>`.** Avec `[features].computer_use = true` sur macOS, l’agent principal reçoit automatiquement un bloc dynamique `<computer_use>` adapté au mode courant (`background` / `guide` / `drive` / `dry-run`), à la restriction à une app, au ciblage `#N` / `@"target"`, aux lots `command_lines` de six étapes au maximum, à l’observation automatique et à la protection contre le texte non fiable à l’écran. Les notes par app y sont délimitées.
- **Latence réduite.** Le pont garde une connexion locale `TCP_NODELAY` et `wait_change` relance le traitement dès que l’écran se stabilise. L’observation après action (`auto_observe_after_act = true`) divise par deux les allers-retours avec le modèle. Chaque `CGEvent` saisit jusqu’à 20 unités de code UTF-16. Les délais des clics, glissements et combinaisons sont raccourcis et le compagnon se déplace vite (`companion_speed = "fast"`).
- **Compagnon flottant à 60 Hz et guide.** Un curseur en forme de goutte suit des courbes de Bézier jusqu’au point visé. Il affiche les ondes des clics, le signal du micro, la latence, l’état et les confirmations qui se mettent en pause au survol. Une protection de 0,5 s ignore les entrées simulées pour éviter les clics involontaires. Le guide trace 15 formes, dont `circle`, `box`, `arrow`, `highlight`, `step`, `card`, `answer`.
- **Pont entre terminal et bureau.** Quand Crok Desktop est ouvert, `crok` se connecte automatiquement à un pont local authentifié et persistant (`127.0.0.1`, port éphémère et jeton aléatoire de 32 octets dans `$CROK_HOME/computer-bridge.json`, mode `0600`). Les sessions du terminal partagent la capture ScreenCaptureKit, `wait_change`, les éléments d’accessibilité et le compagnon flottant.

### Confidentialité et sécurité

- **Capture d’une seule app.** Choisissez **Privé (une seule app)** (`capture_mode = "app"`, `target_app = "Safari"`) pour limiter la capture, la table d’accessibilité et les clics à une instance précise (`pid + launch time`). Si l’app se ferme ou n’a plus de fenêtre, aucune image n’est partagée.
- **Protection des mots de passe.** Avec `hide_password_managers = true` (par défaut), Crok masque les fenêtres des gestionnaires connus comme 1Password, Bitwarden, Trousseaux d’accès, KeePassXC et Dashlane avant l’envoi des images depuis le Mac. La capture s’interrompt dès qu’un champ de mot de passe a le focus.
- **Contrôles obligatoires.** Crok refuse les commandes shell dangereuses ou obscurcies et les raccourcis de verrouillage, de déconnexion et de fermeture forcée. Il refuse aussi les raccourcis globaux en mode privé ou en arrière-plan. Quitter une app (`⌘Q`), fermer une fenêtre ou un onglet (`⌘W`) et saisir des identifiants ou un mot de passe exigent toujours confirmation, même avec `confirmations = false` ou une autorisation pour la session.
- **Arrêt et reprise en main.** Dans tous les modes, appuyez **deux fois sur Esc** en une seconde pour arrêter le tour et relâcher les touches et boutons. En `drive` et `dry-run`, bouger la souris ou taper au clavier met aussitôt l’agent en pause. La sensibilité se règle sur `sensitive`, `standard` ou `assistive` pour les pointeurs pilotés par la tête ou une manette.
- **Notes par app et six mesures de durée.** Enregistrez de brèves indications dans `$CROK_HOME/computer-app-notes.json`. Elles ne sont envoyées que lorsque l’app est active, sans marqueurs de structure du prompt et délimitées comme données non fiables. Consultez les durées avec `/computer-use replay`.

### Autorisations de macOS

macOS demande les autorisations pour l’app qui exécute Crok, soit Crok Desktop ou votre terminal.

- **Enregistrement de l’écran** pour capturer l’écran en direct.
- **Accessibilité** pour lire la liste `#N`, cliquer en arrière-plan et envoyer des saisies.
- **Surveillance de l’entrée** pour détecter Esc × 2 et vous rendre la main dès que vous utilisez la souris ou le clavier.
- **Microphone** (facultatif) pour parler en maintenant une touche ou utiliser la voix en continu dans Live sur Crok Desktop.

Accordez ces droits dans **Réglages Système → Confidentialité et sécurité**. Les quatre figurent dans **Réglages → Utilisation du navigateur et de l'ordinateur** de Crok Desktop avec un bouton **Autoriser…** pour chaque droit manquant.

Chaque version de Crok Desktop est signée avec le même certificat ; ces autorisations sont donc conservées lors d'une mise à jour. Dans un terminal, elles appartiennent à l'app de terminal, qu'une mise à jour de Crok ne touche pas.

### Commandes slash `/computer-use`

| Commande | Fonction |
|---|---|
| `/computer-use [on\|off]` | Active, désactive ou définit `[features].computer_use` |
| `/computer-use mode <dry-run\|background\|drive\|guide>` | Change de mode d’exécution |
| `/computer-use live [start\|stop\|status\|backend <auto\|gemini\|openai\|fast>]` | Contrôle la connexion WebSocket Live ou le flux SSE rapide ligne par ligne |
| `/computer-use speed <slow\|normal\|fast>` | Règle la vitesse du curseur (par défaut `fast`) |
| `/computer-use auto-observe <on\|off>` | Active ou désactive l’observation automatique après action (par défaut `on`) |
| `/computer-use capture <screen\|app> [AppName]` | Passe de la capture de l’écran entier à celle d’une seule app et inversement |
| `/computer-use target <AppName\|clear>` | Désigne ou efface l’app cible |
| `/computer-use drive-consent <on\|off>` | Autorise ou interdit le contrôle réel de la souris et du clavier en `drive` |
| `/computer-use tolerance <sensitive\|standard\|assistive>` | Règle la sensibilité de détection de la reprise en main |
| `/computer-use confirm <on\|off>` | Change les confirmations générales (quitter, fermer ou saisir des identifiants exigent toujours confirmation) |
| `/computer-use privacy <on\|off>` | Active ou désactive le masquage des gestionnaires de mots de passe et des champs protégés |
| `/computer-use notes [list\|add <App> <note>\|rm <App> [idx]]` | Gère les notes par app dans `$CROK_HOME/computer-app-notes.json` |
| `/computer-use do <request>` | Exécute une action locale sans modèle, la transmet à Live ou utilise le flux SSE ligne par ligne |
| `/computer-use prompt` | Affiche le bloc `<computer_use>` du prompt système actif |
| `/computer-use status` / `doctor` | Vérifie le mode, les autorisations, le pont et la télémétrie récente |
| `/computer-use replay` | Affiche les six mesures de durée de la dernière exécution (`$CROK_HOME/computer-runs/`) |
| `/computer-use stop` | Déclenche l’arrêt d’urgence, termine Live et relâche les touches et boutons |

Quelques points rendent le comportement prévisible :

- Le grand côté d’une capture est limité à 1568 pixels (environ 1,15 mégapixel). Une comparaison de luminance à 256 × 160 élimine les images inchangées. Avant le clic, Crok refuse une action si l’image date de plus de 1,5 s avec des pixels modifiés localement, ou si l’élément a bougé de plus d’un point.
- Une seule session à la fois contrôle la souris et le clavier. Une autre session qui essaie se voit dire que l'ordinateur est utilisé, jusqu'à ce que la première soit restée inactive pendant deux minutes ou ait quitté.
- Seul l'agent principal reçoit l'outil `computer` ; les sous-agents non.
- Touches et boutons sont relâchés à la fin, à l’échec ou à l’arrêt de l’action. `hold_key` et `wait` durent au plus 60 secondes. Un `scroll` avance au maximum de 30 pas.

Pour arrêter Crok en cours d’action, appuyez **deux fois sur Esc**, utilisez la souris ou le clavier en `drive`, appuyez sur `Ctrl+C` dans le terminal ou cliquez sur le bouton d’arrêt du compagnon.

---

## Permissions

Les deux outils passent par les mêmes approbations que tous les autres outils (voir [Permissions et sécurité](22-permissions-and-safety.md)) :

- **La consultation ne demande pas de confirmation.** Les captures, `observe`, `find`, la lecture de pages, la recherche de texte, l’ouverture et le changement d’onglet, le défilement dans le navigateur, le déplacement du pointeur, `point`/`draw`/`clear_drawings`/`say` en mode guide et la consultation de la console ou des requêtes réseau sont traités comme la lecture d’un fichier.
- **Ouvrir une adresse est un web fetch** : `navigate` fait l'objet d'une demande par site, et les règles `WebFetch(domain:…)` et les domaines mémorisés s'y appliquent. Revenir en arrière, avancer ou recharger ne demande pas.
- **Agir demande d'abord** : cliquer, appuyer sur des éléments `#N`, saisir du texte et les autres actions qui modifient une page ou l'écran. Répondez **Oui, autoriser les actions du navigateur pendant cette session** (ou **Oui, autoriser l'utilisation de l'ordinateur pendant cette session**) pour ne plus être sollicité jusqu'à la fin de la session.
- **Les actions sensibles exigent toujours confirmation.** `javascript_exec`, `file_upload`, quitter une app (`⌘Q`), fermer une fenêtre ou un onglet (`⌘W`), les raccourcis destructifs et la saisie de mots de passe ou d’identifiants ne sont jamais couverts par une autorisation de session. Désactivez les scripts ou les envois de fichiers avec `[toolset.browser] javascript = false` ou `file_upload = false`.

Always-approve et Auto-review s'appliquent comme pour les autres outils. Pour cantonner le navigateur à certains sites, définissez `allowed_domains` ou `blocked_domains` sous `[toolset.browser]` ; `navigate` refuse les autres.

---

## Choisir un modèle

Tout modèle capable d’appeler des outils peut utiliser les deux. Les captures nécessitent un modèle qui lit les images. Un modèle texte peut utiliser `read_page`, `find` et `get_page_text` dans le navigateur et consulter la table `#N` d’Accessibilité de l’ordinateur via `observe`.

---

## Configuration

```toml
[toolset.browser]
profile = "user"                       # "user": your own browser, signed in as you; "crok": a profile of Crok's own
# executable = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"
headless = false                       # true = no window (profile = "crok" only)
# profile_dir = "/Users/me/crok-browser"   # absolute path; "crok": its profile (default: $CROK_HOME/browser/profile)
                                       # "user": the browser's user data folder, when it is not the usual one
# allowed_domains = ["example.com"]    # hosts navigate may open, subdomains included (default: any)
blocked_domains = []                   # hosts navigate refuses, subdomains included
javascript = true                      # offer javascript_exec
file_upload = true                     # offer file_upload

[toolset.computer]
mode = "dry-run"                       # "dry-run" | "background" (Desktop default) | "drive" | "guide"
drive_consent = false                  # required before "drive" mode can move the real mouse/keyboard
capture_mode = "screen"                # "screen" (whole display) | "app" (Private: single app only)
# target_app = "Safari"                # app name or bundle ID (required when capture_mode = "app")
confirmations = true                   # ask before send/delete/pay/credentials (quit & close always ask)
hide_password_managers = true          # black out password managers and pause on focused secure fields
pointer_tolerance = "standard"         # "sensitive" | "standard" | "assistive"
auto_observe_after_act = true          # reactively wait for screen settle and attach fresh frame after acting
companion_speed = "fast"               # "slow" | "normal" | "fast" (companion cursor flight speed)
live_backend = "auto"                  # "auto" | "gemini" | "openai" | "fast" (Live WebSocket or SSE Fast Stream)
# live_model = "gemini-2.5-flash-native-audio-preview-12-2025"  # optional override for Live WebSocket model
# fast_stream_model = "google/gemini-2.5-flash"                 # optional override for Fast SSE Stream model
live_audio_out = true                  # play native voice replies during Live WebSocket sessions with barge-in
speak_replies = false                  # opt-in macOS on-device speech for companion replies
drawings_visible = true                # let the model see its own guide drawings in full-screen frames
stale_ms = 1500                        # drop actions on frames older than this when local pixels changed
app_notes = true                       # include per-app hints from $CROK_HOME/computer-app-notes.json
show_companion = true                  # floating Skydive teardrop companion overlay (Crok Desktop)
follow_cursor = true                   # companion rests near pointer when idle (Crok Desktop)
menu_bar_companion = true              # menu bar icon and quick command popover (Crok Desktop)
```

Toutes les clés sont listées dans la [Référence de configuration](26-config-reference.md).

---

## Dépannage

| Ce que vous voyez | Que faire |
|---|---|
| « No Chromium-based browser was found » | Installez Chrome, Chromium, Edge ou Brave, ou définissez `[toolset.browser] executable`. |
| « Google Chrome is running, but it does not let Crok connect » | Activez **Allow remote debugging for this browser instance** sur `chrome://inspect/#remote-debugging` (Chrome 144 ou version ultérieure). Si votre navigateur n'a pas un tel interrupteur, définissez `[toolset.browser] profile = "crok"`. |
| « Google Chrome refused the connection » | Cliquez sur **Allow** lorsque Chrome le demande. **Cancel**, la fermeture de la boîte de dialogue et **Turn off in settings** refusent tous ; la prochaine action de navigateur redemande. |
| « refused the connection without asking » | Chrome demande dans l'une de ses fenêtres et aucune n'était ouverte. Ouvrez une fenêtre de Chrome et réessayez. |
| « No one answered … within 120 s » | La boîte de dialogue est peut-être derrière d'autres fenêtres ou sur un autre bureau. Réessayez et cherchez-la dans Chrome. |
| Le navigateur vous demande de vous reconnecter | Avec `profile = "crok"`, le navigateur de Crok a son propre profil : connectez-vous une fois dans sa fenêtre, ou utilisez `profile = "user"` pour travailler dans votre propre navigateur. |
| Les captures d'écran de l'ordinateur échouent ou n'affichent que le bureau | Accordez l'Enregistrement de l'écran à l'app dans laquelle Crok s'exécute, puis quittez et rouvrez cette app. |
| Les clics et la saisie restent sans effet | Accordez l’autorisation Accessibilité à l’app qui exécute Crok et vérifiez si `[toolset.computer] mode` vaut `dry-run` ou `guide`. |
| « drive_consent_required » en mode Drive | Activez **Autoriser le mode Drive** dans les réglages de Crok Desktop ou lancez `/computer-use drive-consent on`. |
| Esc × 2 ou la souris ne permettent pas l’arrêt | Accordez **Surveillance de l’entrée** à Crok Desktop ou au terminal dans **Réglages Système → Confidentialité et sécurité**. |
| « Screen paused: a password field is focused » | La protection de la vie privée est active. Quittez le champ de mot de passe ou terminez vous-même la connexion pour reprendre le partage. |
| Réglages Système affiche Crok Desktop comme activé, mais Crok dit que ce n'est pas autorisé | L'autorisation a été donnée à une copie signée différemment (une version signée ad hoc avant la mise à jour). Retirez Crok Desktop de cette liste avec **−**, puis autorisez-le de nouveau. |
| « Computer use is in use by another Crok session » | Une autre session utilise l'ordinateur ; il se libère deux minutes après la dernière action de cette session, ou lorsqu'elle quitte. |
| Les outils sont absents après leur activation | Ils sont lus au démarrage d'une session : redémarrez Crok, ou démarrez une nouvelle tâche dans Crok Desktop. |
