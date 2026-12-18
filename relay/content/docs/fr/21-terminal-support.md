# Prise en charge des terminaux et dépannage

Crok Build s'exécute comme un TUI plein écran. Il s'appuie sur la prise en charge, par le terminal, de la couleur,
du presse-papiers, de la saisie au clavier, de la souris et de l'affichage plein écran. Les terminaux,
les multiplexeurs, les conteneurs et les sessions SSH peuvent gérer ces fonctions différemment.

## Diagnostiquer et corriger les problèmes de terminal

Exécutez `/doctor` dans Crok pour vérifier la session en cours et voir les correctifs disponibles. Si
Crok ne peut pas démarrer, exécutez `crok doctor` dans votre shell. Utilisez `crok doctor --json`
pour obtenir un rapport lisible par une machine.

Doctor vérifie le terminal, le multiplexeur, la prise en charge des couleurs, le comportement du clavier et des
retours à la ligne, les routes du presse-papiers, et la disponibilité du microphone lorsque la capture audio est
incluse. La commande intégrée à l'app peut aussi vérifier des détails de la session en cours, comme
le suivi du focus pour les notifications et les conflits de profil de sandbox.

Un rapport peut contenir des problèmes ou des recommandations tout en se terminant avec succès.
`crok doctor --json` indique la même capacité de couleur lorsque la sortie est redirigée. Les vérifications du microphone
ne démarrent pas d'enregistrement : Doctor ne peut donc pas détecter les refus d'autorisation de macOS
qui ne se manifestent que par du silence pendant la capture.

`/terminal-setup`, `/terminal-check` et `/terminal-info` restent des alias de
`/doctor`.

Quand Doctor trouve un réglage tmux explicitement défaillant, `/doctor fix` liste les
correctifs automatiques disponibles. Appliquez un correctif nommé à la fois, par exemple
`/doctor fix tmux-clipboard` ou `crok doctor fix dcs-passthrough --yes`.
Doctor peut rendre persistantes ces quatre options tmux :

- `terminal.tmux-clipboard` — `set -g set-clipboard on`
- `terminal.dcs-passthrough` — `set -wg allow-passthrough on`
- `terminal.tmux-extended-keys` — `set -g extended-keys on`
- `terminal.tmux-truecolor` — `set -as terminal-features ",*:RGB"`

Un correctif tmux ne modifie que la configuration persistante de l'ordinateur qui héberge le
serveur tmux concerné, y compris pour les sessions distantes. Le tmux standard utilise le vrai
`$HOME/.tmux.conf` ; Byobu-tmux utilise son `BYOBU_CONFIG_DIR` effectif et refuse
de deviner si ce répertoire est indisponible ou dangereux. Crok préserve les fins de ligne et le mode
du fichier, crée une sauvegarde quand il modifie un fichier existant, et
refuse les affectations directes en conflit ou ambiguës.

Crok n'exécute volontairement **pas** `tmux source-file` et ne modifie pas le serveur tmux
en cours d'exécution. Rechargez avec la commande exacte affichée après l'application, ou détachez puis rattachez la session,
puis exécutez `/doctor` à nouveau. Jusqu'au rechargement, le constat en direct est censé persister.
L'analyse prudente de la configuration ne vérifie que les affectations globales directes ; examinez vous-même
les fichiers inclus, les conditions, les plugins et la configuration tmux générée.

---

## Terminaux détectés

Crok détecte ces émulateurs de terminal à partir des variables d'environnement :

- **Apple Terminal**
- **Ghostty**
- **iTerm2**
- **Warp**
- **WezTerm**
- **Kitty**
- **Alacritty**
- **Rio**
- **foot** (natif Wayland, Linux)
- Les terminaux intégrés de **VS Code**, **Cursor**, **Windsurf** et **Zed**
- Les terminaux des IDE **JetBrains**
- **Crok Desktop**
- Les terminaux basés sur **VTE** comme GNOME Terminal, GNOME Console et Tilix
- **Windows Terminal**

La détection a ces limites :

- Dans tmux, les variables qui identifient le terminal externe peuvent ne pas parvenir à Crok.
- Via SSH, beaucoup de variables de terminal ne sont pas transmises.
- L'environnement global de tmux reflète le premier client attaché au serveur,
  pas nécessairement le terminal actuel.

---

## Problèmes courants et correctifs

### Les couleurs semblent incorrectes ou le truecolor est absent

Exécutez `/doctor`. Une configuration entièrement prise en charge affiche `color truecolor` et `themes all`.
Sinon, Doctor affiche la limitation détectée et le correctif correspondant.

Dans tmux, il y a deux questions distinctes : quelle couleur Crok émet, et quelle
couleur survit au multiplexeur. La ligne `color` répond à la première. Pour la
seconde, quand le client attaché n'est pas marqué `RGB`, tmux réécrit chaque couleur
24 bits vers la couleur la plus proche annoncée par le terminfo du terminal externe,
ce qui peut aller jusqu'à huit couleurs seulement. Les thèmes paraissent alors délavés même si `color`
indique `truecolor`. Doctor le signale sous `terminal.tmux-truecolor`. Rechargez
votre configuration tmux, puis détachez et rattachez la session : le serveur ne lit la nouvelle option
qu'au rechargement, et un client ne fixe sa profondeur de couleur qu'à l'attachement, donc aucune des deux
étapes ne change rien à elle seule.

### Problèmes de presse-papiers

Crok écrit par jusqu'à trois routes, affichées dans `/doctor` sous **Presse-papiers** :

- **native** — le presse-papiers du système d'exploitation local.
- **tmux** — le tampon de collage de tmux quand Crok s'exécute dans tmux.
- **OSC 52** — une séquence d'échappement qui peut traverser tmux, les conteneurs ou SSH.

#### Wayland

Les compositeurs Wayland modernes peuvent mettre à jour le presse-papiers sans que le
terminal garde le focus. Les compositeurs plus anciens peuvent exiger que Crok reste au premier plan jusqu'à ce que
le message de copie apparaisse. Crok affiche un avertissement au démarrage quand c'est le cas ; exécutez
`/doctor` pour connaître l'état détecté et les étapes à suivre.

`CROK_CLIPBOARD_NO_DATA_CONTROL=1` est une solution de repli avancée qui désactive la
route data-control. Les copies passent alors par des outils de presse-papiers en ligne de commande.

#### Interrupteur d'arrêt d'OSC 52

Crok émet OSC 52 sous Linux et à travers tmux, SSH ou les conteneurs sans affichage quand
cette route est activée. Un terminal qui n'implémente pas OSC 52 peut afficher la
charge utile encodée sous forme de texte. Définissez `CROK_CLIPBOARD_NO_OSC52=1` avant de démarrer Crok pour
désactiver cette route. `/doctor` affiche alors `osc 52 off` ; les routes native et tmux
restent inchangées.

#### Sélections X11 sous Linux

**PRIMARY** et **CLIPBOARD** de X11 sont distincts :

- Un clic du milieu sans modificateur ne lit PRIMARY que lorsque `DISPLAY` est défini. Sous
  XWayland, `xclip` ou `xsel` doit se trouver dans le `PATH`.
- `Ctrl+V` lit CLIPBOARD et ne se rabat jamais sur PRIMARY.
- `Shift+Insert` reste le collage du texte sélectionné propre au terminal.

#### SSH et texte sélectionné

Un processus Crok distant ne peut normalement pas lire la sélection du terminal local. Utilisez
`Shift+Insert` natif du terminal, ou maintenez `Shift` en cliquant avec le bouton du milieu quand le
terminal utilise ce geste pour contourner le suivi de la souris.

Quand Crok ne peut pas identifier le terminal externe via SSH, il prévoit que OSC 52
sera envoyé mais marque la route comme non vérifiée. La notification de copie nomme alors le
fichier de sauvegarde pour que vous puissiez récupérer le texte. Exécutez `/doctor` pour d'autres options de copie.

#### Apple Terminal via SSH

Apple Terminal ne prend pas en charge OSC 52 : une copie distante ne peut donc pas atteindre le
presse-papiers local. Chaque copie est tout de même enregistrée dans un fichier de sauvegarde (`~/.crok/last-copy.txt` par
défaut ; remplacez-le avec `CROK_COPY_FILE`) ; la notification indique ce chemin quand la livraison
n'est pas vérifiée ou que le presse-papiers est inaccessible. Vous pouvez aussi utiliser `/copy <file>` ou
`/minimal`.

Pour un transfert direct vers le presse-papiers, exécutez la commande SSH depuis l'ordinateur local
via `crok wrap`, par exemple `crok wrap ssh user@host`. La même commande peut
envelopper les shells de conteneurs et de pods. Elle rétablit aussi les modes du terminal après une
connexion interrompue.

Quand une session SSH n'utilise pas `crok wrap`, Crok affiche une seule fois l'astuce
« Exécutez `/doctor` pour les détails et les correctifs. » L'astuce cesse d'apparaître une fois la session
lancée via wrap. Désactivez-la avec `/settings` → **Afficher les astuces contextuelles** → **Wrap SSH**, ou définissez `ssh_wrap = false` sous
`[ui.contextual_hints]` dans `$CROK_HOME/config.toml`. Ce réglage ne masque pas
la recommandation de Doctor.

Pour un usage SSH répété, Doctor propose `crok doctor fix ssh-wrap`. Il affiche aussi
la commande ponctuelle, le fichier qui serait modifié et les cas où l'alias
doit être contourné. L'identifiant `terminal.ssh-wrap` reste accepté et apparaît dans
le JSON.

> **Avertissement** : `crok wrap` est expérimental et peut ne pas fonctionner dans toutes les configurations.

#### iTerm2

iTerm2 peut exiger une autorisation pour l'accès au presse-papiers via OSC 52. Exécutez `/doctor` ; la
recommandation `terminal.iterm2-clipboard-permission` indique le réglage à
vérifier.

### Le plein écran ou l'écran alternatif ne s'active pas

Zellij et le mode contrôle de tmux peuvent limiter l'écran alternatif. Crok utilise normalement
le mode en ligne dans ces environnements. Exécutez `/doctor` pour voir la condition détectée.
Vous pouvez configurer `[terminal] alt_screen` dans `~/.crok/pager.toml`, ou exécuter
`crok --no-alt-screen` pour confirmer que le mode en ligne fonctionne.

### Les raccourcis clavier de Zellij gênent Crok

Zellij peut intercepter les touches Ctrl/Alt avant qu'elles n'atteignent Crok. Avec Zellij 0.41 ou
ultérieur, utilisez le préréglage **Unlock-First (non-colliding)** :

1. Appuyez sur `Ctrl+o`, puis sur `c`.
2. Ouvrez **Change Mode Behavior**.
3. Sélectionnez **Unlock-First (non-colliding)**.
4. Appuyez sur `Enter` pour l'appliquer.

Appuyez sur `Ctrl+g` quand vous avez besoin des commandes propres à Zellij pour les panneaux ou les sessions. En mode
minimal, si `Ctrl+G` n'atteint toujours pas Crok, ouvrez la palette de commandes et sélectionnez
**Modifier l'invite dans un éditeur externe**. Cela préserve le brouillon en cours ; saisir
`/edit-prompt` démarre un brouillon d'éditeur vide, car la commande elle-même occupe
le champ de saisie.

### Ctrl+Enter n'interrompt pas dans WezTerm

WezTerm est livré avec le protocole clavier Kitty désactivé. Exécutez `/doctor` dans Crok.
Le constat `terminal.wezterm-kitty` indique le réglage et l'étape de redémarrage. Via
SSH, Doctor n'affiche que le contournement qui peut fonctionner dans la session en cours.
Apple Terminal utilise `Ctrl+O` pour l'interruption, car il ne peut pas distinguer
la combinaison Enter avec modificateur.

### Shift+Enter n'insère pas de retour à la ligne dans VS Code

Les terminaux de VS Code, Cursor, Windsurf et Zed utilisent xterm.js, qui n'implémente que partiellement le
protocole clavier Kitty et encode mal certaines touches imprimables avec Shift. Crok ne négocie donc pas
le protocole dans ces terminaux, et Shift+Enter peut arriver comme le même `CR` que Enter. Cela touche aussi VS Code atteint via SSH quand
`TERM_PROGRAM` n'est pas transmis. Utilisez `Alt+Enter` pour insérer un retour à la ligne ; `/doctor`
signale `terminal.newline-fallback` avec l'explication détectée et le contournement.

### Cmd+Enter n'est pas une combinaison annoncée d'envoi ou de retour à la ligne

`Cmd+Enter` n'est pas une combinaison annoncée d'envoi ou de retour à la ligne. Crok n'annonce
que `Shift+Enter` et `Alt+Enter` comme retour à la ligne. De nombreux terminaux lient
Cmd+Enter au plein écran ; `SUPER` est donc exclu de la détection du retour à la ligne,
et un `SUPER+Enter` effectivement reçu ne correspond pas au raccourci d'envoi de l'agent sur Enter seul. Quand Kitty (ou un autre protocole capable de transmettre `SUPER`)
transmet bien `SUPER+Enter`, le champ de saisie insère tout de même un retour à la ligne : la touche
manque l'envoi et atterrit dans la zone de texte, qui traite toute touche Enter comme un saut de
ligne. Apple Terminal est un chemin local à part : le secours CoreGraphics
traite Cmd maintenu comme un Enter avec modificateur et insère un retour à la ligne pour ce qui arrive
comme un Enter seul. Via SSH, le modificateur Cmd n'arrive jamais, donc la combinaison
ressemble à un Enter seul et envoie le message.

Le pied de page du champ de saisie affiche la combinaison de retour à la ligne qui fonctionne quand le brouillon n'est
pas vide. Via SSH, il privilégie `Alt+Enter`. Vous pouvez aussi saisir `\` puis
Enter, ou `/ml`. N'attendez pas de Cmd+Enter qu'il insère un retour à la ligne dans une session
distante.

### Le défilement à la souris ne fonctionne plus

Si Crok ne reçoit plus la saisie de la souris, réactivez le suivi de la souris dans le terminal :

- **Apple Terminal** : **View → Allow Mouse Reporting** (`Cmd+R`).
- **iTerm2** : **Settings → Profiles → Terminal → Enable mouse reporting**.

### La dictée vocale n'enregistre rien

Après environ 10 secondes sans transcription, Crok arrête la capture et affiche
**« No speech was detected. Voice stopped. »** avec les étapes de correction du microphone. Sous macOS,
un accès au microphone refusé peut ressembler à du silence, car l'autorisation appartient
au terminal qui héberge Crok. Ouvrez **System Settings → Privacy & Security →
Microphone**, activez le terminal, puis redémarrez-le. Si l'accès est déjà activé, vérifiez
le périphérique d'entrée et son niveau sous **System Settings → Sound → Input** et réessayez.

Exécutez `crok doctor`, ou `/doctor` pendant que le mode vocal est activé. La section **Voix**
indique le microphone que Crok utiliserait. Si aucun périphérique d'entrée n'est disponible, Doctor
affiche `voice.no-input-device` et les étapes suivantes. Doctor ne peut pas détecter passivement un
accès au microphone refusé sous macOS quand macOS fournit du silence.

Sous macOS, chaque dictée utilise un processus d'assistance de capture de courte durée afin que la mémoire de la pile
audio soit libérée à la fin de la capture. Si l'assistant lui-même est en cause,
définissez `CROK_VOICE_CAPTURE=inprocess` pour utiliser la solution de repli dans le processus
à titre de comparaison.

### Byobu avec GNU screen

Byobu sur GNU screen n'est que partiellement pris en charge. `/doctor` signale
`terminal.byobu-screen` et explique comment passer au backend tmux de Byobu.

### Texte arabe et persan (RTL)

De nombreux terminaux réordonnent déjà eux-mêmes le texte de droite à gauche (terminaux basés sur VTE,
Terminal.app, Konsole, mlterm, et d'autres). Crok Build **ne réordonne donc pas** le RTL par défaut.

Si l'arabe ou le persan dans l'**historique de défilement** (ou le contenu des listes) s'affiche à l'envers,
activez le réordonnancement côté app dans `~/.crok/pager.toml` (ou la configuration du projet) :

```toml
[scrollback.display]
rtl_bidi = true
```

Le réglage se recharge avec la configuration d'apparence (aucun redémarrage complet nécessaire). Si le texte
s'affiche correctement par défaut et devient incorrect après l'activation, désactivez-le
à nouveau — votre terminal gère déjà le bidi.

Une fois activé :

- Il réordonne les lignes de contenu complètes dans l'historique de défilement, le contenu des listes et le
  visualiseur de blocs plein écran (ainsi que l'aperçu du tableau de bord et la fenêtre contextuelle des hooks, qui reprennent
  l'historique de défilement). Le chrome, les menus déroulants et les fenêtres modales restent en ordre logique pour que leur détection
  des clics reste cohérente.
- Il laisse inchangées les colonnes des tableaux Markdown.
- Les surlignages de recherche, la sélection et la copie par glissement, la sélection d'un mot ou d'une URL par double-clic, et
  les cibles de clic des liens font tous la correspondance entre les cellules peintes (visuelles) et le texte
  logique de la même ligne : les surlignages à l'écran tombent ainsi sur les bons glyphes tandis que
  le collage dans le presse-papiers reste en ordre logique.
- La direction de base est déterminée par ligne affichée. Une continuation de ligne repliée
  qui commence par de l'anglais peut prendre une base différente de celle de la première ligne du paragraphe.

Ce n'est pas une interface RTL entièrement en miroir.

---

## Toujours bloqué ?

Exécutez `/feedback` pour le signaler.
