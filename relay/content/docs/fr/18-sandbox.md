# Mode sandbox

Le mode sandbox restreint ce que le processus de l'agent et les commandes qu'il lance peuvent atteindre sur votre système de fichiers et votre réseau, à l'aide de primitives du noyau au niveau de l'OS (Landlock sous Linux, Seatbelt sous macOS). Le noyau applique ces limites pendant toute la durée de vie du processus.

Le mode sandbox est désactivé par défaut.

---

## Démarrage rapide

```bash
# Run with workspace sandbox (read everywhere, write to CWD + temp dirs + ~/.crok/)
crok --sandbox workspace

# Read-only mode (read everywhere, write only to ~/.crok/ + temp dirs)
crok --sandbox read-only

# Most restrictive profile (read CWD + system paths + ~/.crok, write CWD + ~/.crok/sessions + temp dirs, no child network)
crok --sandbox strict
```

---

## Profils intégrés

| Profil               | Lecture FS                        | Écriture FS                                       | Réseau des enfants | Cas d'usage                          |
| --------------------- | ------------------------------ | ---------------------------------------------- | ------------- | --------------------------------- |
| `off` (par défaut)       | Sans restriction                   | Sans restriction                                   | Sans restriction  | Pas de sandbox                        |
| `workspace`           | Partout                     | CWD + `~/.crok/` + `/tmp` + `/var/tmp`         | Autorisé       | Développement normal                |
| `devbox`              | Partout                     | Tous les répertoires de premier niveau sauf `/data`              | Autorisé       | VM de développement jetables                |
| `read-only`           | Partout                     | `~/.crok/` + `/tmp` + `/var/tmp`               | Bloqué¹      | Exploration, revue de code          |
| `strict`              | CWD + chemins système + `~/.crok` | CWD + `~/.crok/sessions` + `/tmp` + `/var/tmp` | Bloqué¹      | Code non fiable                    |

¹ Le blocage du réseau des processus enfants n'est appliqué que sous **Linux** (via seccomp). Sous macOS, il n'a aucun effet — ces profils n'y restreignent pas le réseau des processus enfants.

Pour bloquer des fichiers précis (par ex. `.env` ou des chemins d'identifiants) en plus d'un profil, définissez un [profil personnalisé](#custom-profiles) avec une liste `deny` — elle est appliquée par le noyau (lecture + écriture/renommage) et prend en charge les motifs glob comme `**/*.pem`.

### Détails des profils

**workspace** -- Le profil recommandé pour le développement de tous les jours. L'agent peut lire n'importe quel fichier du système (pour comprendre les dépendances, les bibliothèques système, etc.) mais ne peut écrire que dans le répertoire de travail courant, `~/.crok/` et les répertoires temporaires (`/tmp`, `/var/tmp`, plus les répertoires temporaires de macOS). L'accès réseau est autorisé pour des outils comme `web_search` et les serveurs MCP.

**devbox** -- Un profil intégré réservé aux VM de développement jetables. L'agent peut lire partout et écrire dans tous les répertoires de premier niveau sauf `/data` et les systèmes de fichiers virtuels (`/proc`, `/sys`, `/dev`), y compris le répertoire personnel. L'accès réseau est autorisé. `--sandbox devbox` exécute le profil intégré, qui masque tout `[profiles.devbox]` que vous définiriez dans `sandbox.toml`.

**read-only** -- À utiliser lorsque vous voulez que l'agent analyse du code sans modifier les fichiers de votre projet. L'agent peut tout lire mais ne peut écrire que dans `~/.crok/` (nécessaire à la persistance des sessions) et les répertoires temporaires. L'accès réseau des processus enfants est bloqué sous Linux (sans effet sous macOS).

**strict** -- Le profil le plus restrictif, pour examiner du code non fiable. L'agent peut lire le répertoire de travail courant, les chemins système essentiels et `~/.crok`. Les écritures sont limitées au CWD, à `~/.crok/sessions` et aux répertoires temporaires — pas à tout l'arbre `~/.crok`. L'accès réseau des processus enfants est bloqué sous Linux (sans effet sous macOS).

### Protection en écriture des chemins globaux directs

Sous `workspace`, `read-only` et `strict` (et les profils personnalisés qui étendent ces bases), le noyau **refuse l'écriture** sur les chemins disque directs propres à Crok utilisés comme sources de hooks globales de l'utilisateur, ainsi que sur ses fichiers de configuration et de confiance (ils restent lisibles lorsqu'ils sont accordés). Le profil intégré `strict` peut lire `~/.crok` (ils restent lisibles) ; les écritures se limitent au CWD + `~/.crok/sessions` + temp, pas à tout l'arbre. Le refus d'écriture s'applique toujours là où le profil accorde l'écriture :

- `~/.crok/hooks/` (répertoire des hooks)
- `~/.crok/hooks-paths` (fichier de registre ; non chargé comme JSON de hook — seules ses cibles absolues le sont)
- Les cibles absolues listées dans `hooks-paths` (les lignes relatives sont ignorées ; des cibles manquantes empêchent le démarrage du sandbox)
- `~/.crok/config.toml`, `~/.crok/trusted_folders.toml`, `~/.crok/managed_config.toml`, `~/.crok/requirements.toml`, `~/.crok/sandbox.toml` (réglages, confiance des dossiers, politique gérée, exigences et profils de sandbox)

Comme ces fichiers sont en lecture seule sous ces profils, un changement qui devrait y être enregistré ne s'applique qu'à la session en cours. Accepter une demande de confiance de dossier, changer de modèle avec `/model` et changer le mode de permission (`/auto` ou Shift+Tab) prennent effet pour la session mais ne sont pas enregistrés. Pour enregistrer la confiance d'un dossier, exécutez `crok --trust` dans le répertoire avant de démarrer le sandbox. Pour changer le modèle ou le mode de permission par défaut, modifiez directement `~/.crok/config.toml`.

Au premier lancement sous ces profils, Crok crée un vrai répertoire `hooks/` vide et un fichier `hooks-paths` vide lorsqu'ils sont absents (jamais de liens symboliques ni de mauvais types). Les réglages globaux de Claude/Cursor ne sont **pas** couverts par ce refus d'écriture ; la découverte de ces éditeurs reste soumise séparément aux réglages de compatibilité.

Un `$CROK_HOME` en lien symbolique ou une entrée de `hooks-paths` avec un composant en lien symbolique est refusé au démarrage du sandbox (empêche le reciblage). Les répertoires parents existants des chemins protégés sont épinglés afin de ne pas pouvoir être renommés sous le refus (les voisins restent inscriptibles). Sous Linux, les espaces de noms utilisateur imbriqués sont désactivés dans bubblewrap afin que les montages bind ne puissent pas être réorganisés. Les hooks de projet restent soumis à la confiance du dossier. Le profil `devbox` n'applique pas cette protection (VM jetables). Les profils qui l'exigent refusent de démarrer si la politique du noyau ne peut pas être appliquée (y compris sous Linux sans montages en lecture seule vérifiés).

---

## Profils personnalisés

Créez des profils de sandbox personnalisés dans `~/.crok/sandbox.toml` (global) ou `.grok/sandbox.toml` (par projet) :

```toml
[profiles.project]
# Start from a built-in profile, then add overrides
extends = "workspace"
restrict_network = true

# Paths the agent can read but NOT write/delete
read_only = ["/data"]

# Additional writable paths
read_write = ["/tmp/scratch"]

# Paths or globs to kernel-deny (read + write/rename, enforced; see notes below)
deny = ["/data/shared-secrets", "**/.env", "**/*.pem"]
```

Utilisez le profil personnalisé :

```bash
crok --sandbox project
```

Un profil personnalisé ne peut pas réutiliser le nom d'un profil intégré. `--sandbox devbox` exécute toujours le profil intégré `devbox`, en masquant tout `[profiles.devbox]` que vous définiriez.

Si les fichiers utilisateur et projet définissent différemment le même profil personnalisé, Crok utilise le profil utilisateur et affiche un avertissement au démarrage. Exécutez `/doctor` pour voir les deux emplacements de fichiers et comment résoudre le conflit. Les définitions identiques ne produisent pas d'avertissement.

### Champs d'un profil personnalisé

| Champ              | Type     | Description                                          |
| ------------------ | -------- | ---------------------------------------------------- |
| `extends`          | String   | Profil intégré de base dont hériter (`workspace`, `devbox`, `read-only`, `strict`). Vaut `workspace` par défaut lorsqu'il est omis |
| `restrict_network` | Boolean  | Bloquer l'accès réseau des processus enfants             |
| `read_only`        | String[] | Chemins supplémentaires en lecture seule                           |
| `read_write`       | String[] | Chemins supplémentaires en lecture-écriture                          |
| `deny`             | String[] | Chemins ou globs à refuser au niveau du noyau (lecture + écriture/renommage ; voir les remarques). Une entrée avec `*`, `?` ou `[` est un glob |

> **Remarque sur `read_only` / `read_write` :** ce sont des **autorisations littérales de
> répertoires**, pas des globs. Un `/**` (ou `/*`) final est traité comme le répertoire parent, de sorte que
> `…/cache/**` accorde `…/cache` (et un simple `/**` accorde `/`). Toute entrée qui
> contient encore `*`, `?` ou `[` après cela (par ex. `/home/**/cache`, ou un
> répertoire littéralement nommé `dir[1]`) est ignorée avec un avertissement — listez les
> répertoires concrets dont vous avez besoin, ou placez les globs sous `deny`. Les entrées avec
> des espaces au début ou à la fin sont aussi ignorées avec un avertissement : les espaces
> comptent dans les chemins littéraux, corrigez donc l'entrée plutôt que de compter sur
> le rognage.

> **Remarque sur `deny` :** une liste `deny` non vide est **appliquée par le noyau**. Les chemins refusés
> sont **interdits en lecture et en écriture/renommage** via Seatbelt sous macOS et un
> bind-over bwrap sous Linux, de sorte qu'un chemin refusé ne peut ni être lu (via `bash`, `grep` ou
> les sous-agents) ni être déplacé hors de l'ensemble refusé puis lu ailleurs (le
> contournement `mv secret x && cat x` est fermé). Sous **Linux**, le refus de lecture exige
> `bubblewrap` : s'il est absent (ou si un seul chemin refusé ne peut pas être lié), Crok
> refuse de démarrer plutôt que de s'exécuter avec des chemins refusés exposés (`devbox`, qui
> n'interdit en écriture que `/data`, retombe quand même sur Landlock). Les écritures sur des chemins **absents** de
> `deny` sont contrôlées par ce que vous accordez dans `read_write`.

> **Globs dans `deny` :** une entrée est un **glob** si elle contient `*`, `?` ou `[`.
> Ces caractères signifient **toujours** glob — pour refuser un fichier littéral dont le nom
> les contient, nommez plutôt un répertoire parent. Le sous-ensemble pris en charge, de style gitignore,
> est :
>
> - `*` — toute suite de caractères au sein d'un segment de chemin (s'arrête à `/`)
> - `?` — exactement un caractère au sein d'un segment
> - `**` — traverse les répertoires (comme segment de chemin entier, par ex. `**/`, `a/**`) ; `**/`
>   correspond aussi à zéro répertoire, de sorte que `**/.env` correspond à `.env` et à `sub/.env`
> - `[abc]` / `[a-z]` — classes de caractères ; un `!` **ou** `^` initial les nie
>   (`[!a]` et `[^a]` signifient tous deux « pas `a` »)
>
> L'alternance par accolades (`{a,b}`), les échappements par antislash, les segments de chemin vides (un
> `//` doublé ou un `/` final), les segments `.` ou `..`, et les formes de classes inhabituelles
> `[]…]` (`]` littéral en premier) et POSIX `[[:…:]]` ne sont **pas** pris en charge,
> afin que les deux plateformes
> ne puissent jamais interpréter un glob différemment. Un glob qui utilise un
> métacaractère non pris en charge, ou qui est mal formé, fait que Crok **refuse de démarrer** (échec
> en mode fermé) sur **les deux** plateformes — écrivez `*.pem` et `*.key` comme entrées séparées
> plutôt que `*.{pem,key}`.
>
> Les globs relatifs sont ancrés à l'espace de travail ; les globs absolus (par ex.
> `/home/**/.ssh`) à leur préfixe littéral. Les entrées qui ne sont pas des globs gardent
> une correspondance de chemin exacte. Un glob relatif ne correspond **qu'à l'intérieur de l'espace de travail**. Pour refuser
> des fichiers ailleurs, écrivez l'entrée sous forme de chemin absolu. Pour le reste, l'application
> diffère selon la plateforme :
>
> - **macOS est étanche :** chaque glob devient une regex Seatbelt appliquée à l'exécution,
>   si bien que les fichiers correspondants sont refusés **même s'ils sont créés après le démarrage de Crok**.
> - **Linux fait de son mieux :** un espace de noms de montage ne peut pas appliquer de glob à l'exécution ; chaque
>   glob est donc développé en les fichiers qui **existent au lancement** et ceux-ci sont liés
>   par-dessus. Les fichiers créés **plus tard** qui correspondent à un glob ne sont **pas** couverts —
>   nommez des chemins exacts pour tout ce qui doit être étanche sous Linux. Un lien symbolique
>   correspondant est masqué avec sa cible résolue. Un glob qui correspond à trop de
>   fichiers, ou dont l'arborescence est trop profonde ou trop large pour être analysée, fait que Crok **refuse de
>   démarrer** plutôt que d'appliquer trop peu ; l'erreur nomme les globs et le
>   répertoire où l'analyse s'est arrêtée. L'analyse au lancement part du
>   préfixe littéral de chaque glob et inclut les fichiers ignorés par git et les fichiers cachés ; sur de très grands
>   espaces de travail, préférez donc les globs ancrés (`certs/**/*.pem` n'analyse que `certs/`)
>   aux motifs `**` nus.

---

## Comment ça fonctionne

Le sandbox est appliqué à **tout le processus crok** au démarrage à l'aide de primitives du noyau -- pas par enveloppement de chaque commande. Cela signifie que toutes les opérations des outils sont couvertes :

- `read_file`, `search_replace`, `list_dir` -- restreints par Landlock/Seatbelt dans le processus
- Les commandes `bash`, `grep` (rg) -- les processus enfants héritent automatiquement des restrictions du système de fichiers
- Réseau -- sous Linux, les processus enfants peuvent être bloqués via seccomp ; sous macOS, cela n'a aucun effet

Lorsqu'un profil de sandbox autre que `off` est **demandé** (CLI, `CROK_SANDBOX`, configuration ou exigence gérée) :

- L'agent s'exécute **dans le processus**, pas via le leader partagé, de sorte que les appels d'outils restent dans ce processus lorsque le profil est appliqué. Si le mode leader avait sinon été activé, une note d'une ligne au démarrage l'indique
- Si un profil intégré ne s'applique pas, Crok avertit et continue sans application (voir [Prise en charge des plateformes](#platform-support)), mais refuse quand même le leader afin que les outils ne soient pas délégués ailleurs
- `crok workspace start`, `restart` et `resume` sont indisponibles ; `pause`, `stop` et `status` fonctionnent toujours

Désactivez le profil à la source qui l'a sélectionné pour utiliser les commandes refusées.

Le sandbox est **irréversible** une fois appliqué. L'agent ne peut pas assouplir les restrictions à l'exécution.

---

## Reprendre des sessions

Le profil avec lequel une session a démarré est enregistré avec la session et est **fixe
pour toute la durée de vie de la session**. Lorsque vous la reprenez (`crok --resume <id>`,
`crok --continue` ou `crok -r`), Crok restaure automatiquement ce même profil —
si bien qu'une session démarrée avec `--sandbox workspace` ne revient pas silencieusement sous une
valeur par défaut plus stricte et ne casse pas des commandes qui fonctionnaient auparavant.

Reprendre ne change **pas** le sandbox d'une session :

- Omettre `--sandbox` à la reprise utilise le profil enregistré de la session.
- Passer `--sandbox <profile>` qui **correspond** au profil enregistré est autorisé.
- Passer `--sandbox <profile>` qui **diffère** du profil enregistré est
  **refusé avec une erreur** — changer le sandbox d'une session reprise est un piège pour la
  sécurité (cela pourrait élargir l'accès auquel la session devait être confinée, ou
  casser une session qui reposait sur un accès plus large). Démarrez une nouvelle session pour utiliser un
  autre profil.

Ordre de résolution du profil pour une **nouvelle** session :

1. Une option explicite `--sandbox <profile>` ou la variable d'environnement `CROK_SANDBOX`
2. Le `[sandbox] profile` de votre configuration
3. `off` (pas de sandbox)

---

## Prise en charge des plateformes

| Plateforme | Mécanisme | Version minimale        |
| -------- | --------- | ---------------------- |
| Linux    | Landlock  | Noyau 5.13 ou ultérieur   |
| macOS    | Seatbelt  | macOS (toutes versions)   |

Si le sandbox ne peut pas être appliqué (par ex. noyau non pris en charge, entitlements manquants), Crok consigne un avertissement et continue sans application. L'exception est un **profil personnalisé** explicitement demandé : sous **macOS comme sous Linux**, s'il ne peut pas être appliqué (profil inconnu, `sandbox.toml` mal formé, ou — sous Linux — `bubblewrap` indisponible pour un `deny` non vide), Crok refuse de démarrer plutôt que de s'exécuter avec ses chemins refusés exposés.

---

## Restrictions réseau

Sous Linux, les profils avec `restrict_network` bloquent l'accès réseau dans les **processus enfants** (commandes bash, scripts) via seccomp. Sous macOS, le blocage réseau n'a aucun effet. Les outils intégrés qui font des requêtes HTTP dans le processus (recherche web, appels à l'API du LLM) ne sont jamais affectés -- l'agent a besoin de l'accès réseau pour fonctionner.

En pratique, sous Linux, cela signifie :

- `web_search`, `web_fetch` et l'API du LLM ont toujours accès au réseau
- Les commandes `bash` comme `curl`, `wget` et `npm install` sont bloquées lorsque `restrict_network` est activé

---

## Politique d'environnement du shell

Le sandbox contrôle les fichiers et le réseau qu'un sous-processus peut atteindre. La table de premier niveau `[shell_environment_policy]` contrôle les variables d'environnement qu'il hérite, afin qu'une commande d'outil lancée par le modèle ne puisse pas lire un secret qui se trouverait dans l'environnement de votre shell.

```toml
[shell_environment_policy]
inherit = "core"                 # all (default) | core | none
ignore_default_excludes = false  # also drop *KEY* / *SECRET* / *TOKEN*
exclude = ["ACME_*", "CI_*"]     # drop these names
include_only = ["PATH", "HOME"]  # if set, keep only these names
set = { MY_FLAG = "1" }          # force these values
```

Crok construit l'environnement enfant dans cet ordre : il part de `inherit` (`all` garde tout, `core` garde un petit ensemble de plateforme comme `PATH` et `HOME`, `none` part vide) ; retire les motifs de secrets intégrés `*KEY*`, `*SECRET*` et `*TOKEN*` sauf si `ignore_default_excludes = true` ; retire toute correspondance de `exclude` ; applique `set` ; et, lorsque `include_only` n'est pas vide, ne garde que les noms correspondants. Les motifs sont des globs insensibles à la casse (`*`, `?`).

La valeur par défaut (`inherit = "all"`, `ignore_default_excludes = true`) laisse l'environnement intact ; rien ne change donc tant que vous ne configurez pas de politique. Sur le backend non persistant, la politique filtre aussi les variables capturées depuis votre shell de connexion, si bien qu'un export dans un fichier `.rc` ne peut pas faire passer un secret au travers de `exclude` ou `include_only`. Le shell persistant est une exception : il applique la politique à son environnement de base, mais les variables qu'un fichier `.rc` exporte pendant la connexion sont rejouées depuis un instantané et ne sont pas refiltrées ; gardez donc les secrets hors des fichiers de démarrage du shell dans ce cas. L'application couvre l'outil bash et les terminaux sous macOS, Linux et Windows.

---

## Journalisation des événements

Les événements du sandbox sont consignés dans `~/.crok/sessions` pour le débogage. Les événements incluent :

- Profil appliqué (quel profil, horodatage)
- Violations (tentatives d'accès à des chemins refusés)

---

## Quand utiliser le mode sandbox

**Utilisez `workspace` lorsque :**

- Vous travaillez sur vos propres projets et voulez une protection de base en écriture
- Vous travaillez dans des environnements partagés où vous voulez limiter la portée des changements

**Définissez un profil personnalisé avec une liste `deny` lorsque :**

- Vous devez bloquer des fichiers précis (par ex. `.env` ou des chemins d'identifiants) en plus d'un profil de base
- Vous avez besoin d'une application par le noyau qui couvre `bash`, `grep` et les sous-agents — pas seulement l'outil `read_file`

**Utilisez `read-only` lorsque :**

- Vous relisez du code auquel vous ne faites pas confiance
- Vous explorez une base de code sans risque de modification accidentelle
- Vous exécutez des analyses ou des audits de code

**Utilisez `strict` lorsque :**

- Vous analysez du code non fiable ou tiers
- Vous travaillez dans des environnements sensibles du point de vue de la sécurité
- Vous voulez une isolation maximale

**Évitez le sandbox lorsque :**

- L'agent doit installer des dépendances (`npm install`, `pip install`)
- L'agent doit modifier des fichiers en dehors du répertoire de travail
- Vous travaillez dans un environnement de confiance et voulez une flexibilité maximale

---

## Compromis

| Aspect      | Sans sandbox            | Avec sandbox                    |
| ----------- | -------------------------- | ------------------------------- |
| Sécurité      | L'agent a un accès complet au système | L'agent est restreint aux règles du profil |
| Capacités  | Peut tout faire            | Limité par le profil              |
| Performances | Aucune surcharge                | Surcharge négligeable             |
| Récupération    | Il faut faire confiance à l'agent       | Le noyau applique les limites      |

Le sandbox applique les limites au niveau de l'OS -- via Landlock ou un espace de noms de montage sous Linux, et Seatbelt sous macOS -- et non via une VM distincte.
