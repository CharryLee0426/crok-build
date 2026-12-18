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

L'outil `computer` prend des captures d'écran de l'affichage principal et déplace le pointeur, clique, fait défiler et saisit du texte avec la vraie souris et le vrai clavier. macOS demande deux autorisations, pour l'app dans laquelle Crok s'exécute (votre app de terminal, ou Crok Desktop) :

- **Enregistrement de l'écran**, pour prendre des captures d'écran.
- **Accessibilité**, pour déplacer le pointeur, cliquer et saisir du texte.

Accordez-les dans **Réglages Système → Confidentialité et sécurité**. Crok Desktop affiche les deux dans **Réglages → Utilisation du navigateur et de l'ordinateur**, avec un bouton qui demande à macOS celle qui manque.

Chaque version de Crok Desktop est signée avec le même certificat ; ces autorisations sont donc conservées lors d'une mise à jour. Dans un terminal, elles appartiennent à l'app de terminal, qu'une mise à jour de Crok ne touche pas.

Quelques points rendent le comportement prévisible :

- Les captures d'écran sont mises à l'échelle pour tenir en 1568 pixels sur le grand côté (environ 1,15 mégapixel). Le modèle pointe en pixels de capture d'écran, et Crok les ramène à l'écran.
- Une seule session à la fois contrôle la souris et le clavier. Une autre session qui essaie se voit dire que l'ordinateur est utilisé, jusqu'à ce que la première soit restée inactive pendant deux minutes ou ait quitté.
- Seul l'agent principal reçoit l'outil `computer` ; les sous-agents non.
- Les touches et boutons de souris que le modèle maintient enfoncés sont relâchés lorsque l'action se termine ou échoue. `hold_key` et `wait` durent 60 secondes au plus, et un `scroll` déplace 30 pas au plus.

Pour arrêter Crok en pleine action, arrêtez le tour : `Ctrl+C` dans le terminal, ou le bouton d'arrêt dans Crok Desktop.

---

## Permissions

Les deux outils passent par les mêmes approbations que tous les autres outils (voir [Permissions et sécurité](22-permissions-and-safety.md)) :

- **Regarder s'exécute sans demander** : les captures d'écran, la lecture d'une page, la recherche de texte, l'ouverture et le changement d'onglets, le défilement dans le navigateur, le déplacement du pointeur, et la lecture de la console ou des requêtes réseau sont traités comme la lecture d'un fichier.
- **Ouvrir une adresse est un web fetch** : `navigate` fait l'objet d'une demande par site, et les règles `WebFetch(domain:…)` et les domaines mémorisés s'y appliquent. Revenir en arrière, avancer ou recharger ne demande pas.
- **Agir demande d'abord** : cliquer, saisir du texte et les autres actions qui modifient une page ou l'écran. Répondez **Oui, autoriser les actions du navigateur pendant cette session** (ou **Oui, autoriser l'utilisation de l'ordinateur pendant cette session**) pour ne plus être sollicité jusqu'à la fin de la session.
- **Les scripts et les envois de fichiers demandent à chaque fois** : `javascript_exec` exécute du code dans la page, et `file_upload` envoie des fichiers du répertoire de travail de la session (jamais de l'extérieur). Désactivez l'un ou l'autre avec `[toolset.browser] javascript = false` ou `file_upload = false`.

Always-approve et Auto-review s'appliquent comme pour les autres outils. Pour cantonner le navigateur à certains sites, définissez `allowed_domains` ou `blocked_domains` sous `[toolset.browser]` ; `navigate` refuse les autres.

---

## Choisir un modèle

Tout modèle qui appelle des outils peut utiliser les deux. Les captures d'écran exigent un modèle qui lit les images : l'utilisation de l'ordinateur en dépend. Avec un modèle texte seul, le navigateur fonctionne quand même via `read_page`, `find` et `get_page_text`.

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
| Les clics et la saisie ne font rien | Accordez l'Accessibilité à l'app dans laquelle Crok s'exécute. |
| Réglages Système affiche Crok Desktop comme activé, mais Crok dit que ce n'est pas autorisé | L'autorisation a été donnée à une copie signée différemment (une version signée ad hoc avant la mise à jour). Retirez Crok Desktop de cette liste avec **−**, puis autorisez-le de nouveau. |
| « Computer use is in use by another Crok session » | Une autre session utilise l'ordinateur ; il se libère deux minutes après la dernière action de cette session, ou lorsqu'elle quitte. |
| Les outils sont absents après leur activation | Ils sont lus au démarrage d'une session : redémarrez Crok, ou démarrez une nouvelle tâche dans Crok Desktop. |
