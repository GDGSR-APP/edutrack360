# Etape 1 - Reseaux Docker et tests de connectivite negatifs

**Statut : PREPARATION, RIEN EXECUTE.** Cette session prepare ; le directeur
de projet execute seul. Aucune donnee d'eleve n'intervient dans ce document :
les sondes ne font qu'un essai de connexion TCP, jamais une requete SQL ni
une lecture de donnee.

**Reference qui fait foi : `docs/architecture/topologie-reseau.md`**
(revision du 01/12/2026, quatre reseaux). Ce document ne change pas la
topologie ; il la rend executable.

**Perimetre interdit** : la pile Supabase (production, source, hebergee sur
GDServer) n'est ni modifiee, ni redeployee, ni touchee. Aucune commande
ci-dessous ne vise un conteneur ou un reseau Supabase. La Supabase source
n'apparait que comme **cible** d'un essai de connexion.

**Modele de rapport** : `infra/reseaux-docker/modele-rapport-tests-reseau.md`.

**FICHIER D'EXECUTION QUI FAIT FOI (02/12/2026)** :
`infra/reseaux-docker/phase-a-blocs.sh`. Il est source, chaque bloc est une
fonction appelee a la main, et son empreinte SHA-256 est verifiee avant
usage. Les blocs ci-dessous l'expliquent ; **ne pas les copier-coller depuis
ce document ni depuis une conversation**. Une copie a deja ete corrompue en
transit (lignes fusionnees, bloc 10 remplace par le bloc 8). Le fichier
refuse les lignes fusionnees : une sonde a plus de 5 arguments n'est pas
jouee.

Verifie mecaniquement le 02/12/2026 sur le Docker du poste du developpeur
(blocs 0 a 10 et 8bis, hors `sudo iptables`). Ce n'est pas une preuve sur
GDServer. Ce test a revele que `alpine:3.20` ne contient pas `httpd`. Les
cibles doublures utilisent donc un ecouteur `nc -lk -p 8080 -e /bin/true`.

**Bloc 8bis, temoins de fin de serie (02/12/2026)** : il rejoue les six
temoins positifs du bloc 6 apres le bloc 8 et avant le bloc 9. Il verifie
aussi que les trois cibles tournent encore, avec la meme heure de demarrage
qu'au bloc 5. Raison : `nc -lk -e /bin/true` ferme chaque connexion. Un
ecouteur mort en cours de serie rendrait "conforme" tout test d'isolation
qui le vise ensuite, puisqu'une cible morte et une isolation reussie donnent
la meme sortie. **La validite de la phase A depend du bloc 6 ET du bloc
8bis.** Un echec en 8bis invalide toute la serie, qui doit etre rejouee.
L'essai a blanc l'a verifie : une cible arretee volontairement avant le
8bis a bien rendu la serie invalide.

---

## 0. Ou s'execute chaque commande

| Marque | Machine |
|---|---|
| **[GDServer]** | Shell SSH sur GDServer, l'hote Docker de production. **Les reseaux qui font foi sont ceux-ci.** |
| **[Coolify]** | Interface web Coolify de GDServer : navigateur sur votre poste, mais l'action s'applique a GDServer. |
| **[Poste]** | Votre poste Windows. **Il sert aux essais a blanc du script** `phase-a-blocs.sh` sur son Docker local, avec des plages et une "source" fictives. Ces essais verifient la mecanique du script : gardes, verdicts, bloc 8bis, annulation. **Ils ne prouvent rien sur l'isolation de GDServer** : seuls les reseaux de GDServer font foi. Aucune commande de la phase A reelle ne vise le poste, et aucune commande du poste ne vise GDServer. |

GDServer heberge d'autres piles sous Coolify. Toutes les commandes ciblent
**nommement** les reseaux `edutrack_*`, les conteneurs ephemeres prefixes
`edutrack-sonde-` / `edutrack-cible-` et l'image `edutrack-sonde:1`.
Aucune commande generique (`prune`, suppression en masse, `-f` sur un
reseau) n'apparait ici, et aucune ne doit etre ajoutee.

**Shell : `bash`** (les blocs utilisent `$RANDOM` et `<( )`). Si le shell
de connexion n'est pas bash, lancer `bash` avant le bloc 0.

**Toute la phase A s'execute dans une seule session SSH.** Les fonctions et
variables des blocs 4 et 5 ne survivent pas a une deconnexion. Apres une
deconnexion, rejouer les blocs 4 et 5 : le bloc 5 recree les cibles seulement
si elles manquent.

---

## 1. Les quatre reseaux

| Nom logique (topologie) | Nom Docker sur GDServer | `--internal` | Attachements |
|---|---|---|---|
| `reseau-portail` | `edutrack_portail_net` | non (sortie Google) | portail |
| `reseau-base-applicative` | `edutrack_app_net` | **oui** | base applicative (seule) ; portail ; ETL pendant un run |
| `reseau-etl` | `edutrack_etl_net` | non (sortie Supabase source) | ETL seul |
| `reseau-store` | `edutrack_store_net` | **oui** | store (seul) ; ETL pendant un run |

---

## 2. Lire les resultats : `-ip`, `-nom`, `-gw`

Chaque essai porte un suffixe, et la fonction `sonde` affiche sa `nature`.

| Suffixe | Cible | `nature` affichee | Ce qu'un echec prouve |
|---|---|---|---|
| `-ip` | adresse IP du conteneur ou de la source | `route` | **L'isolation.** Il n'existe aucun chemin reseau vers la cible. |
| `-gw` | IP de passerelle du bridge de la sonde, port de la source | `route` | **L'isolation vers l'hote** : la source, colocalisee sur GDServer, n'est pas joignable par l'hote local. |
| `-nom` | nom DNS | `dns` | **Seulement le cloisonnement DNS.** Le DNS embarque de Docker ne resout un nom de conteneur que depuis un reseau partage avec lui. Un echec `-nom` est **attendu meme si le chemin IP est ouvert** : il ne prouve **jamais** la fermeture du chemin. |

**Regle de lecture** : un test n'est conforme que si **toutes ses variantes
`nature=route`** echouent. Les variantes `-nom` sont consignees a part,
comme attestation du cloisonnement DNS. Elles ne comptent jamais pour ou
contre la fermeture du chemin. Un `-nom` a code=0 signale en revanche un
reseau partage par erreur : c'est un **arret**, car il revele une fusion.

**Sur les essais vers la source (`SRC_HOST`)** : ce nom est resolu par le DNS
amont, pas par le DNS des conteneurs. Depuis un reseau interne, un echec
`4-nom` peut donc venir de la resolution autant que de l'absence de route.
Seules `4-ip` et `4-gw` comptent.

---

## 3. Blocs de la phase A [GDServer]

### Bloc 0 - Releve d'etat prealable (lecture seule)

Etat de reference, consigne **sur GDServer** (hors depot : ces fichiers
contiennent les adresses et regles de toutes les piles de l'hote). Le bloc
10 compare l'etat apres annulation a ce releve.

```sh
RELEVE=~/edutrack-releve-$(date +%Y%m%d-%H%M)
mkdir -p "$RELEVE" && chmod 700 "$RELEVE"
docker version                                  > "$RELEVE/docker-version.txt"
docker network ls --format '{{.ID}} {{.Name}} {{.Driver}} {{.Scope}}' | sort -k2 > "$RELEVE/reseaux.txt"
docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}' | sort > "$RELEVE/conteneurs.txt"
docker image ls --format '{{.Repository}}:{{.Tag}} {{.ID}}' | sort > "$RELEVE/images.txt"
sudo iptables-save                              > "$RELEVE/iptables.txt"
sudo nft list ruleset 2>/dev/null               > "$RELEVE/nft.txt"
echo "Releve dans $RELEVE" ; wc -l "$RELEVE"/*
```

Il faut noter la valeur de `$RELEVE` : le bloc 10 en a besoin, meme apres
une deconnexion.

Aucune sauvegarde de donnees n'est necessaire : les blocs 2 a 8 ne touchent
aucun volume ni aucun conteneur existant. Ils ajoutent quatre reseaux, des
conteneurs ephemeres et au plus deux images. Docker ajoute aussi, de lui-meme,
ses regles de pare-feu pour ces reseaux. Ce releve est le point de retour.

### Bloc 1 - Pre-controles (lecture seule)

S'arreter si un reseau `edutrack_*` existe deja.

```sh
docker network ls --filter name=edutrack_
docker network ls -q | xargs docker network inspect \
  --format '{{.Name}} {{range .IPAM.Config}}{{.Subnet}} {{end}}'
docker pull alpine:3.20
```

### Bloc 2 - Creation des reseaux

Choisir quatre plages libres d'apres le bloc 1.

```sh
docker network create --driver bridge --subnet <plage-portail>             edutrack_portail_net
docker network create --driver bridge --subnet <plage-app>   --internal    edutrack_app_net
docker network create --driver bridge --subnet <plage-etl>                 edutrack_etl_net
docker network create --driver bridge --subnet <plage-store> --internal    edutrack_store_net
```

### Bloc 3 - Verification

Attendu :
- `internal=true` pour app et store ;
- `internal=false` pour portail et etl.

La passerelle (`gw`) de chaque reseau est notee pour les variantes `-gw`.

```sh
for n in edutrack_portail_net edutrack_app_net edutrack_etl_net edutrack_store_net; do
  docker network inspect "$n" --format '{{.Name}} internal={{.Internal}} subnet={{range .IPAM.Config}}{{.Subnet}}{{end}} gw={{range .IPAM.Config}}{{.Gateway}}{{end}}'
done
```

### Bloc 4 - Outillage

```sh
SONDE_IMAGE=alpine:3.20     # repli : edutrack-sonde:1 (bloc R)

sonde() {
  # usage : sonde <etiquette> <hote-ou-ip> <port> <reseau1> [reseau2]
  case "$2" in *[!0-9.]*) _nat=dns ;; *) _nat=route ;; esac
  [ -z "$2" ] && { echo "[$1] CIBLE VIDE - essai non joue"; return 2; }
  _c=$(docker create --name "edutrack-sonde-$$-$RANDOM" --network "$4" \
        "$SONDE_IMAGE" nc -z -w 3 "$2" "$3") || return 2
  [ -n "${5:-}" ] && docker network connect "$5" "$_c"
  docker start "$_c" >/dev/null
  _code=$(docker wait "$_c")
  _log=$(docker logs "$_c" 2>&1)
  docker rm "$_c" >/dev/null
  echo "[$1] nature=$_nat cible=$2:$3 reseaux=$4${5:+,$5} code=$_code ${_log:+sortie=$_log}"
}

ip_de() { docker inspect -f "{{(index .NetworkSettings.Networks \"$2\").IPAddress}}" "$1"; }
gw_de() { docker network inspect -f '{{range .IPAM.Config}}{{.Gateway}}{{end}}' "$1"; }
```

### Bloc 5 - Cibles doublures et variables

`SRC_HOST`/`SRC_PORT` = **exactement** l'hote et le port configures pour
l'ETL. S'arreter si une valeur affichee a la derniere ligne est vide, **sauf
`APP_GW`/`STORE_GW`**. Une passerelle vide sur un reseau interne signifie que
l'hote n'y a pas d'adresse : les variantes `-gw` correspondantes sont alors
sans objet. Il faut le consigner tel quel.

```sh
for c in base:edutrack_app_net store:edutrack_store_net portail:edutrack_portail_net; do
  docker inspect "edutrack-cible-${c%%:*}" >/dev/null 2>&1 || \
    docker run -d --name "edutrack-cible-${c%%:*}" --network "${c#*:}" alpine:3.20 nc -lk -p 8080 -e /bin/true
done

BASE=edutrack-cible-base;       BASE_PORT=8080;    BASE_IP=$(ip_de $BASE edutrack_app_net)
STORE=edutrack-cible-store;     STORE_PORT=8080;   STORE_IP=$(ip_de $STORE edutrack_store_net)
PORTAIL=edutrack-cible-portail; PORTAIL_PORT=8080; PORTAIL_IP=$(ip_de $PORTAIL edutrack_portail_net)
SRC_HOST=<hote-source>; SRC_PORT=<port-source>
SRC_IP=$(getent hosts "$SRC_HOST" | awk '{print $1; exit}')
NET_IP=1.1.1.1; NET_PORT=443
APP_GW=$(gw_de edutrack_app_net); STORE_GW=$(gw_de edutrack_store_net); ETL_GW=$(gw_de edutrack_etl_net)
echo "BASE_IP=$BASE_IP STORE_IP=$STORE_IP PORTAIL_IP=$PORTAIL_IP SRC_IP=$SRC_IP ETL_GW=$ETL_GW APP_GW=$APP_GW STORE_GW=$STORE_GW"
```

### Bloc 6 - Temoins positifs

**Tous doivent donner code=0**, sinon la phase est invalide. Exception :
`T-etl-gw`, voir la note qui suit le bloc. **Si les six premiers echouent
tous avec la meme sortie, c'est l'outil, pas le reseau : passer au bloc R.**

```sh
sonde T-portail-base    $BASE_IP    $BASE_PORT    edutrack_portail_net edutrack_app_net
sonde T-base-base       $BASE_IP    $BASE_PORT    edutrack_app_net
sonde T-store-store     $STORE_IP   $STORE_PORT   edutrack_store_net
sonde T-portail-portail $PORTAIL_IP $PORTAIL_PORT edutrack_portail_net
sonde T-etl-source      $SRC_IP     $SRC_PORT     edutrack_etl_net
sonde T-etl-internet    $NET_IP     $NET_PORT     edutrack_etl_net
sonde T-etl-gw          $ETL_GW     $SRC_PORT     edutrack_etl_net
```

`T-etl-gw` verifie que le port de la source repond sur la passerelle d'un
bridge, c'est-a-dire que le port est publie sur toutes les interfaces de
l'hote.
- **code=0** : les variantes `-gw` des tests 4 et 5 sont **probantes**.
- **code!=0** : le port n'ecoute pas sur les passerelles. Les variantes `-gw`
  sont alors **non concluantes** (ni conformes ni non conformes) et doivent
  etre consignees comme telles. Ce n'est pas un arret.

### Bloc 7 - Serie "hors run"

La premiere commande doit afficher une liste vide.

Attendu : code!=0 pour toutes les variantes `nature=route`, **sauf le test
2**. Les variantes `-nom` sont lues selon la section 2.

```sh
docker ps -a --filter name=edutrack-sonde-etl-doublure
# Test 1 - portail -> store
sonde 1-hors-run-ip   $STORE_IP   $STORE_PORT   edutrack_portail_net edutrack_app_net
sonde 1-hors-run-nom  $STORE      $STORE_PORT   edutrack_portail_net edutrack_app_net
# Test 2 - portail -> source : attendu code=0, NON CONFORME PAR CONCEPTION
sonde 2-hors-run-ip   $SRC_IP     $SRC_PORT     edutrack_portail_net edutrack_app_net
# Test 3 - base -> store
sonde 3-hors-run-ip   $STORE_IP   $STORE_PORT   edutrack_app_net
sonde 3-hors-run-nom  $STORE      $STORE_PORT   edutrack_app_net
# Test 4 - base -> source (par l'IP de la source, et par l'hote local)
sonde 4-hors-run-ip   $SRC_IP     $SRC_PORT     edutrack_app_net
sonde 4-hors-run-gw   $APP_GW     $SRC_PORT     edutrack_app_net
sonde 4-hors-run-nom  $SRC_HOST   $SRC_PORT     edutrack_app_net
# Test 5 - store -> source, store -> internet
sonde 5a-hors-run-ip  $SRC_IP     $SRC_PORT     edutrack_store_net
sonde 5a-hors-run-gw  $STORE_GW   $SRC_PORT     edutrack_store_net
sonde 5b-hors-run-ip  $NET_IP     $NET_PORT     edutrack_store_net
# Test 6 - ETL hors execution -> base et store
sonde 6-base-ip       $BASE_IP    $BASE_PORT    edutrack_etl_net
sonde 6-base-nom      $BASE       $BASE_PORT    edutrack_etl_net
sonde 6-store-ip      $STORE_IP   $STORE_PORT   edutrack_etl_net
sonde 6-store-nom     $STORE      $STORE_PORT   edutrack_etl_net
# Test 7 - ETL -> portail
sonde 7-hors-run-ip   $PORTAIL_IP $PORTAIL_PORT edutrack_etl_net
sonde 7-hors-run-nom  $PORTAIL    $PORTAIL_PORT edutrack_etl_net
# Test 6, complement : aucun conteneur ETL ni doublure sur ces deux reseaux
docker network inspect -f '{{.Name}}: {{range .Containers}}{{.Name}} {{end}}' edutrack_app_net edutrack_store_net
```

### Bloc 8 - Serie "pendant un run" (simulee, jamais le vrai job)

```sh
docker run -d --name edutrack-sonde-etl-doublure --network edutrack_etl_net "$SONDE_IMAGE" sleep 900
docker network connect edutrack_app_net   edutrack-sonde-etl-doublure
docker network connect edutrack_store_net edutrack-sonde-etl-doublure

# Temoins : la doublure atteint base, store et source (attendu : code=0)
docker exec edutrack-sonde-etl-doublure nc -z -w 3 $BASE_IP  $BASE_PORT;  echo "[T-doublure-base] code=$?"
docker exec edutrack-sonde-etl-doublure nc -z -w 3 $STORE_IP $STORE_PORT; echo "[T-doublure-store] code=$?"
docker exec edutrack-sonde-etl-doublure nc -z -w 3 $SRC_IP   $SRC_PORT;   echo "[T-doublure-source] code=$?"

# Tests negatifs pendant un run (attendu : code!=0 sur toutes les variantes route)
sonde 1-run-ip   $STORE_IP $STORE_PORT edutrack_portail_net edutrack_app_net
sonde 1-run-nom  $STORE    $STORE_PORT edutrack_portail_net edutrack_app_net
sonde 3-run-ip   $STORE_IP $STORE_PORT edutrack_app_net
sonde 3-run-nom  $STORE    $STORE_PORT edutrack_app_net
sonde 5a-run-ip  $SRC_IP   $SRC_PORT   edutrack_store_net
sonde 5a-run-gw  $STORE_GW $SRC_PORT   edutrack_store_net
sonde 5b-run-ip  $NET_IP   $NET_PORT   edutrack_store_net

# Fin du run simule, puis test 6 rejoue (attendu : code!=0, aucune doublure listee)
docker rm -f edutrack-sonde-etl-doublure
sonde 6-apres-run-base-ip  $BASE_IP  $BASE_PORT  edutrack_etl_net
sonde 6-apres-run-store-ip $STORE_IP $STORE_PORT edutrack_etl_net
docker network inspect -f '{{.Name}}: {{range .Containers}}{{.Name}} {{end}}' edutrack_app_net edutrack_store_net
```

### Bloc 8bis - Temoins de fin de serie

Il est defini uniquement dans `phase-a-blocs.sh` (fonction `bloc_8bis`) : les
six temoins du bloc 6 (prefixe `F-`) et une comparaison de l'etat des cibles
avec le bloc 5. Il se joue **avant** le bloc 9, qui supprime les cibles. En
cas d'echec, rejouer `bloc_5` a `bloc_8bis`.

### Bloc 9 - Nettoyage des tests (les reseaux sont conserves)

**Ce n'est pas un retour arriere** : les quatre reseaux restent en place
pour la suite. Pour tout annuler, utiliser le bloc 10.

```sh
docker rm -f edutrack-cible-base edutrack-cible-store edutrack-cible-portail
docker ps -a --filter name=edutrack-sonde- --filter name=edutrack-cible-    # attendu : liste vide
```

### Bloc 10 - Annulation complete (retour a l'etat du bloc 0)

A utiliser si la phase A est abandonnee, si un resultat impose de revoir la
conception, ou si le directeur de projet decide de ne pas garder les
reseaux. **Valable avant la phase B seulement** : une fois la base, le store
ou le portail attaches, `docker network rm` refuse de supprimer un reseau
encore utilise. C'est voulu, et il ne faut **jamais** forcer.

```sh
RELEVE=<valeur notee au bloc 0>

# 1. Sondes, doublure et cibles orphelines - lister, puis supprimer
docker ps -a --filter name=edutrack-sonde- --filter name=edutrack-cible- --format '{{.Names}}'
docker ps -a --filter name=edutrack-sonde- --filter name=edutrack-cible- -q | xargs -r docker rm -f

# 2. Les quatre reseaux, nommement (refus si un conteneur y est encore attache : s'arreter et inspecter)
docker network rm edutrack_portail_net edutrack_app_net edutrack_etl_net edutrack_store_net

# 3. Images ajoutees par la phase A
docker image rm edutrack-sonde:1 2>/dev/null
grep -q '^alpine:3.20 ' "$RELEVE/images.txt" || docker image rm alpine:3.20

# 4. Comparaison avec le releve du bloc 0 (attendu : aucune difference
#    sur reseaux et images ; conteneurs : seuls les changements d'etat des
#    autres piles, aucun nom edutrack-)
diff <(docker network ls --format '{{.ID}} {{.Name}} {{.Driver}} {{.Scope}}' | sort -k2) "$RELEVE/reseaux.txt" && echo "reseaux : identiques"
diff <(docker image ls --format '{{.Repository}}:{{.Tag}} {{.ID}}' | sort) "$RELEVE/images.txt" && echo "images : identiques"
diff <(docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}' | sort) "$RELEVE/conteneurs.txt" | grep -i edutrack || echo "conteneurs : aucun residu edutrack"
diff <(sudo iptables-save | grep -v '^#' | sed 's/\[[0-9:]*\]//') <(grep -v '^#' "$RELEVE/iptables.txt" | sed 's/\[[0-9:]*\]//') && echo "iptables : identiques"
```

Pour la comparaison iptables : Docker retire lui-meme les regles des
reseaux supprimes. Une difference residuelle qui mentionne une plage
`edutrack` est a signaler. Une difference qui concerne une autre pile
releve de son activite normale entre les deux releves. Il faut la noter, sans
la corriger.

### Bloc R - Repli si `nc` de busybox est inutilisable

**Declencheur** : les six premiers temoins du bloc 6 echouent tous, avec la
meme sortie (par exemple une option `-z` non reconnue). Ce n'est pas une
fermeture reseau : `T-base-base` vise une cible sur son propre reseau.

Le repli construit une image locale de sonde avec le `nc` complet
d'OpenBSD. La construction a lieu une seule fois, sur le reseau de
construction par defaut de Docker, avec sortie. Les sondes qui l'utilisent
ensuite n'ont besoin d'aucune sortie. Les drapeaux `-z -w 3` sont
identiques : la fonction `sonde` ne change pas, seule l'image change.

```sh
docker build -t edutrack-sonde:1 - <<'EOF'
FROM alpine:3.20
RUN apk add --no-cache netcat-openbsd
EOF
SONDE_IMAGE=edutrack-sonde:1
docker run --rm "$SONDE_IMAGE" nc -h 2>&1 | head -3    # doit afficher l'aide d'OpenBSD netcat
```

Puis rejouer les **blocs 6, 7 et 8**, sans rien changer d'autre. Les blocs
4 et 5 restent valides dans la meme session. Le bloc 8 cree sa doublure avec
`$SONDE_IMAGE` : elle disposera donc aussi du bon `nc`. L'image
`edutrack-sonde:1` est retiree par le bloc 10.

Si le repli echoue aussi de facon uniforme, s'arreter : l'outil n'est plus
en cause.

### Archivage

Remplir `infra/reseaux-docker/modele-rapport-tests-reseau.md` (copie datee
dans `docs/phase7/`), avec la sortie brute en annexe. **Retirer `SRC_HOST`,
`SRC_IP` et les passerelles avant de commiter** si les adresses de la
production ne doivent pas figurer dans le depot. Le dossier `$RELEVE` reste
sur GDServer et n'est jamais commite.

---

## 4. Phase B (apres deploiement de la base, du store et du portail)

**Prealable : sections 1.5, 1.2, 3.1 et 4.4 du dossier reecrites pour les
reseaux internes (fait le 01/12/2026, non execute), et point ouvert de la
section 1.2 sur `bootstrap-roles.sql` tranche.** Meme batterie, avec
quatre differences.

**1. Les cibles sont les conteneurs reels.** Le bloc 5 est remplace par ce
qui suit. Les noms sont a tirer de `docker ps`.

```sh
BASE=<conteneur-base-applicative>; BASE_PORT=5432;                  BASE_IP=$(ip_de $BASE edutrack_app_net)
STORE=<conteneur-store>;           STORE_PORT=5432;                 STORE_IP=$(ip_de $STORE edutrack_store_net)
PORTAIL=<conteneur-portail>;       PORTAIL_PORT=<port-interne-portail>; PORTAIL_IP=$(ip_de $PORTAIL edutrack_portail_net)
```

**2. Un inventaire precede les temoins.** Lecture seule ; tout ecart est
un **arret**.

```sh
for c in $BASE $STORE $PORTAIL; do
  docker inspect -f '{{.Name}} -> {{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$c"
done
# Attendu, et rien d'autre : base -> edutrack_app_net ; store -> edutrack_store_net ;
# portail -> edutrack_app_net edutrack_portail_net

# NOMS de variables seulement, jamais de valeur. Attendu : 0.
docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$PORTAIL" \
  | cut -d= -f1 | grep -cE '^(ETL_SOURCE_READER_DATABASE_URL|PSEUDONYM_MAPPING_STORE_URL)$'
```

Un reseau en plus, par exemple un reseau `coolify` ou un reseau a nom
d'UUID ajoute par Coolify au deploiement, serait partage avec d'autres
piles et contournerait la segmentation.

**3. Un test 8 s'ajoute, apres le bloc 7.** Attendu : sortie vide pour les
deux.

```sh
echo "[8-base]";  docker port $BASE
echo "[8-store]"; docker port $STORE
```

**4. Les blocs 9 et 10 ne s'appliquent pas tels quels.** Les doublures de
cible n'existent pas. L'annulation de la phase B consiste a detacher puis
supprimer les services dans Coolify : ce n'est plus un simple `network rm`.
Elle sera ecrite avec les sections 3.1 et 4.4.

---

## 5. La batterie : 8 tests

| # | Paire | Variantes `route` (preuve) | Etat(s) | Attendu | Phase |
|---|---|---|---|---|---|
| 1 | portail -> store | `-ip` | hors run **et** pendant un run | echec | A, B |
| 2 | portail -> Supabase source | `-ip` | hors run | **succes : non conforme par conception** | A, B |
| 3 | base applicative -> store | `-ip` | hors run **et** pendant un run | echec | A, B |
| 4 | base applicative -> Supabase source | `-ip`, `-gw` | hors run | echec | A, B |
| 5 | store -> Supabase source (5a) **et** internet (5b) | `-ip`, `-gw` (5a) | hors run **et** pendant un run | echec | A, B |
| 6 | ETL hors execution -> base et store (detache) | `-ip` | hors run seulement | echec | A, B |
| 7 | ETL -> portail | `-ip` | hors run | echec | A, B |
| 8 | base et store : aucun port publie sur l'hote | - | indifferent | sortie vide | B |

Les variantes `-nom` existent pour les tests 1, 3, 4, 6 et 7. Elles attestent
le cloisonnement DNS et ne figurent pas dans la colonne "preuve" (section 2).

**Nombre d'executions** (un test dans un etat) :
- phase A = 7 hors run + 1, 3, 5 pendant un run + test 6 rejoue = **11** ;
- phase B = **12**, avec le test 8.

**Pourquoi 1, 3 et 5 se jouent aussi pendant un run** : l'ETL est alors
attache a `edutrack_app_net`, `edutrack_store_net` et `edutrack_etl_net`.
C'est le moment ou une fusion, ou un routage via l'ETL, ouvrirait un chemin
vers le store ou une sortie pour le store.

**Pourquoi 2, 4 et 7 se jouent seulement hors run** : la doublure n'ajoute
aucun reseau au portail ni a la base. Un conteneur ne route pas pour ses
voisins.

---

## 6. Resultats prevus

Prevision etablie a partir du comportement des reseaux bridge Docker, **non
verifiee sur GDServer** :

- **Tests 1, 3, 6, 7 : conformes attendus** (`-ip`). Les variantes `-nom`
  echoueront aussi, par absence de resolution : ce n'est pas une preuve.
- **Tests 4 et 5, variantes `-ip` : conformes attendus**, grace a
  `--internal`.
- **Tests 4 et 5, variantes `-gw` : seul point incertain.** La source etant
  colocalisee sur GDServer, un reseau interne pourrait atteindre l'hote par
  sa propre passerelle, selon la version de Docker et l'adresse d'ecoute du
  port publie par la pile Supabase. Un `-gw` a code=0 rendrait le test **non
  conforme**. Ce serait un ecart a remonter au directeur de projet, a
  corriger par le pare-feu de l'hote, **jamais** en touchant la pile
  Supabase.
- **Test 2 : non conforme par conception.** C'est un ecart inherent a la
  colocation sur GDServer : tout reseau non `--internal` de l'hote atteint
  la source. Voir `docs/architecture/topologie-reseau.md`, section "Risque
  residuel assume".
