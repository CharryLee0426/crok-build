# crok clone

`crok clone` récupère un dépôt Git dans un magasin de contenu Grove et monte une arborescence de travail
projetée (NFS sur macOS, FUSE sur Linux). Chaque invocation lit `CROK_CLONE` / `GROVE_CLONE` dans ce processus, puis crok enable-all
(`CROK_GROVE` ou `[cli] grove` dans `~/.crok/config.toml`), puis `[clone] enabled` pour
autoriser l'IPC Clone.

Cela n'active **pas** Grove pour les worktrees de session / `-w`. Ceux-ci utilisent un
verrou distinct (`CROK_WORKTREE_TYPE` et `[cli] grove_worktree` dans
`~/.crok/config.toml` ; voir [Référence de configuration](26-config-reference.md)).
`CROK_WORKTREE_TYPE` et `[cli] grove_worktree` n'activent **pas** `crok clone`.
`CROK_CLONE` / `GROVE_CLONE` / `[clone] enabled` n'activent **pas** Grove pour les sessions /
`-w`.

Pour activer **les deux** sans toucher aux réglages spécifiques :

```bash
export CROK_GROVE=1
# or in ~/.crok/config.toml:
# [cli]
# grove = true
```

Les réglages spécifiques restent prioritaires : `CROK_WORKTREE_TYPE=copy` garde les worktrees de session en
copie tandis que clone peut rester activé ; `CROK_CLONE=0` garde `crok clone` désactivé tandis que
les worktrees peuvent rester activés.

```bash
crok clone <url> [dir] [--branch NAME] [--full-history]
```

## Historique

**Par défaut, c'est un amorçage en profondeur 1** de la branche choisie (`blob:none` +
`--depth=1`). Seule cette branche est annoncée comme référence de suivi distante.

Utilisez `--full-history` quand vous avez besoin de l'historique complet des commits, des tags ou de chaque
branche distante au moment du clone (l'ancien comportement par défaut).

Après un clone en profondeur 1, ces commandes approfondissent **uniquement la branche choisie** :

```bash
git fetch --deepen=N origin
git fetch --unshallow origin
```

Récupérer une autre branche nécessite un refspec explicite à profondeur limitée. Un simple
`git fetch origin` ou `git fetch origin other` ne récupérera pas l'historique complet de cette branche via le refspec par défaut :

```bash
git fetch --depth=1 origin refs/heads/NAME:refs/remotes/origin/NAME
```

RPC `clone_shallow`. Si le client refuse, redémarrez ou mettez à jour le démon (ou
passez `--full-history`) :

```bash
```

Sur macOS, vous pouvez aussi installer un agent KeepAlive :

```bash
```

## Authentification

Les deux sont des mondes séparés :

| Monde | Couvre | Commandes | Magasin |
|-------|--------|----------|-------|
| Crok | le modèle et l'API | `crok login`, `crok logout` | `~/.crok/provider-auth/` |

`crok clone` ne lit jamais les identifiants de modèle de Crok pour Git. Se connecter à Crok ne
donne pas au démon d'identifiant pour le dépôt distant, et `[clone] enabled = true` non plus :
cet indicateur est un **verrou produit** qui décide si
`crok clone` s'exécute, et non une autorisation pour GitHub.

Quand Grove classe un échec comme un problème d'identifiants, le clone affiche la
classe et les commandes qui en sont responsables, sans l'URL distante :

```
Grove Git credentials rejected (unavailable).
Check `grove status` then `grove reload-credentials`.
```

| Classe | Signification | Étape suivante |
|-------|---------|-----------|
| `unavailable` | le démon n'avait aucun identifiant utilisable, ou le dépôt distant l'a rejeté | `grove status` nomme le fournisseur actif ; corrigez cette source, puis `grove reload-credentials` |
| `expired-static` | le jeton a expiré et ce déploiement ne renouvelle pas les jetons | démarrez une nouvelle session, ou activez `GROVE_TOKEN_ROTATION=expected` |
| `carrier-stale` | le démon a attendu une réécriture du porteur et détient toujours le jeton rejeté | attendez la réécriture, ou `grove reload-credentials` |
| `other` | le fournisseur d'identifiants a échoué pour une autre raison | `grove status`, puis `grove reload-credentials` |

Seuls `expired-static` et `carrier-stale` ajoutent leur propre ligne au message. Le
conseil pour `unavailable` dépend du fournisseur que détient le démon, et le

Un rejet d'identifiants reste non classé : quand un jeton ne voit pas un dépôt
privé, GitHub répond comme si le dépôt n'existait pas. C'est
indiscernable d'une faute de frappe dans une URL publique, donc le clone le signale comme un
dépôt introuvable plutôt que de deviner un problème d'identifiants.

`grove status` affiche un bloc d'authentification au niveau du démon même sans montage :

```
  auth: mode=auto live=git-delegate health=ok last=- reload=supported
        hint=credentials look healthy
```

`mode` est l'`auth_mode` configuré ; `live` est le fournisseur que le démon détient réellement.
`mode` et `live` peuvent différer : c'est le cas que
`grove reload-credentials` sert à corriger. Par exemple, avec `auth_mode = auto`,
un démon démarré avant l'écriture d'un fichier de jeton reste sur `git-delegate`
jusqu'à la reconstruction de la cellule.

```bash
grove reload-credentials
# grove: credentials reloaded → token-file
```

Le rechargement reconstruit la cellule à partir de l'environnement et du disque et affiche le fournisseur obtenu ;
il n'affiche aucun secret. Il ne peut pas créer de connexion : avec `auto` ou `git` et sans
jeton porteur, configurez d'abord `git credential` ou `gh auth`, puis rechargez.

`auth.degraded`, `auth.unavailable`, `auth.daemon-down` ou `auth.old-daemon`.

## Démon

`crok` ne arrête pas le démon ni ses montages) et attend le socket.

Le binaire `grove` est résolu depuis le `PATH`, puis depuis le répertoire de
l'exécutable `crok` (par exemple `~/.crok/bin/grove` à côté de `crok`). Il n'y a
pas d'emplacement d'installation séparé. macOS n'a pas de paquet PATH pour grove ; compilez-le
depuis le monorepo :

```bash
cargo build -p grove --release
```

Sous Linux, clone a besoin d'un FUSE utilisable avant de démarrer un démon : `/dev/fuse` doit
exister, et soit cet utilisateur peut l'ouvrir, soit un `fusermount3` / `fusermount` setuid
erreur avec des commandes d'installation, pas un blocage. Quand un démon tourne déjà, la
vérification est ignorée, car ce démon peut détenir des privilèges que ce processus n'a pas.

Sous Windows, clone monte via ProjFS (Windows Projected File System),
s'il est activé. Les répertoires de sortie de build tels que `target` et
`node_modules` sont redirigés hors de l'arborescence projetée sous forme de jonctions NTFS
(`[redirects] windows_junction`, activé par défaut).
