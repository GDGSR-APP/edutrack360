# shellcheck shell=bash
# =============================================================================
# EduTrack360 - Phase A des tests de connectivite reseau, sur GDServer.
#
# Procedure et regles de lecture : infra/reseaux-docker/etape-1-reseaux-et-tests.md
# Modele de rapport           : infra/reseaux-docker/modele-rapport-tests-reseau.md
#
# CE FICHIER NE S'EXECUTE PAS : il se SOURCE, puis chaque bloc s'appelle a la
# main. Aucun bloc ne se lance automatiquement.
#
# Mise en route recommandee [GDServer] - session journalisee, shell propre
# (set -u dans un shell interactif charge peut gener la completion) :
#
#   sha256sum phase-a-blocs.sh            # comparer a l'empreinte transmise
#   script -a ~/edutrack-phase-a-$(date +%Y%m%d).log -c "bash --norc --noprofile"
#   export SRC_HOST=...  SRC_PORT=...                       # hote/port de la source, ceux de l'ETL
#   export PLAGE_PORTAIL=... PLAGE_APP=... PLAGE_ETL=... PLAGE_STORE=...   # CIDR libres (bloc_1)
#   source ./phase-a-blocs.sh
#   bloc_0 ; bloc_1 ; ...                 # un par un, en lisant chaque sortie
#
# NE JAMAIS appeler un bloc dans un tube (ex. "bloc_5 | tee", "bloc_6 | tail") :
# le bloc s'executerait dans un sous-shell et ses variables (cibles, IP,
# GW_PROBANT, etat de depart) seraient perdues. Les blocs suivants le
# refuseraient ("Cibles non definies"). La session "script" journalise deja tout.
#
# Ordre : bloc_0 bloc_1 bloc_2 bloc_3 bloc_4 bloc_5 bloc_6 bloc_7 bloc_8 bloc_8bis bloc_9
#         bloc_10 seulement pour tout annuler ; bloc_R seulement si bloc_6 le
#         demande (puis rejouer bloc_6, bloc_7, bloc_8, bloc_8bis).
#
# VALIDITE DE LA PHASE A : bloc_6 ET bloc_8bis. Un ecouteur mort en cours de
# serie rend "conforme" tout test qui le vise ensuite (cible morte et isolation
# reussie donnent la meme sortie). bloc_6 prouve que les cibles ecoutaient au
# debut, bloc_8bis qu'elles ecoutaient encore a la fin.
#
# Perimetre : uniquement les reseaux edutrack_*_net, les conteneurs
# edutrack-sonde-* / edutrack-cible-* et l'image edutrack-sonde:1. Aucune
# commande generique (prune, suppression en masse). La pile Supabase n'est
# jamais visee : elle n'est que la CIBLE d'essais de connexion TCP.
# Aucune donnee d'eleve n'est lue ni ecrite par ce fichier.
# =============================================================================

# --- Garde 1 : bash, et source (pas execute) --------------------------------
if [ -z "${BASH_VERSION:-}" ]; then
  echo "[REFUS] Ce fichier exige bash." >&2
  return 1 2>/dev/null || exit 1
fi
if ! (return 0 2>/dev/null); then
  echo "[REFUS] Ce fichier se SOURCE (source ./phase-a-blocs.sh), il ne s'execute pas." >&2
  exit 1
fi

# --- Garde 2 : set -u, PAS set -e (l'echec d'une sonde n'interrompt rien) ----
set -u
set +e

# --- Garde 3 : variables obligatoires ---------------------------------------
_edutrack_verifier_obligatoires() {
  local manquantes="" v val
  for v in SRC_HOST SRC_PORT PLAGE_PORTAIL PLAGE_APP PLAGE_ETL PLAGE_STORE; do
    val="${!v:-}"
    if [ -z "$val" ] || [[ "$val" == *"<"* ]] || [[ "$val" == *">"* ]]; then
      manquantes="$manquantes $v"
    fi
  done
  if [ -n "$manquantes" ]; then
    echo "[REFUS] Variables obligatoires vides ou non remplacees :$manquantes" >&2
    return 1
  fi
  case "$SRC_PORT" in ''|*[!0-9]*) echo "[REFUS] SRC_PORT n'est pas un numero de port : $SRC_PORT" >&2; return 1 ;; esac
  for v in PLAGE_PORTAIL PLAGE_APP PLAGE_ETL PLAGE_STORE; do
    if ! [[ "${!v}" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}/[0-9]{1,2}$ ]]; then
      echo "[REFUS] $v n'est pas une plage CIDR IPv4 : ${!v}" >&2
      return 1
    fi
  done
  if ! command -v docker >/dev/null 2>&1; then
    echo "[REFUS] commande docker introuvable." >&2
    return 1
  fi
  return 0
}
if ! _edutrack_verifier_obligatoires; then
  echo "[REFUS] Fichier NON charge. Exporter les variables puis le sourcer de nouveau." >&2
  set +u
  return 1
fi

# --- Etat global (initialise sans ecraser une session en cours) -------------
SONDE_IMAGE="${SONDE_IMAGE:-alpine:3.20}"
GW_PROBANT="${GW_PROBANT:-inconnu}"
ATTENDU="${ATTENDU:-}"
BASE="${BASE:-}";       BASE_PORT="${BASE_PORT:-}";       BASE_IP="${BASE_IP:-}"
STORE="${STORE:-}";     STORE_PORT="${STORE_PORT:-}";     STORE_IP="${STORE_IP:-}"
PORTAIL="${PORTAIL:-}"; PORTAIL_PORT="${PORTAIL_PORT:-}"; PORTAIL_IP="${PORTAIL_IP:-}"
SRC_IP="${SRC_IP:-}"; NET_IP="${NET_IP:-1.1.1.1}"; NET_PORT="${NET_PORT:-443}"
APP_GW="${APP_GW:-}"; STORE_GW="${STORE_GW:-}"; ETL_GW="${ETL_GW:-}"
RELEVE="${RELEVE:-}"
CIBLES_DEPART="${CIBLES_DEPART:-}"     # StartedAt des 3 cibles, pose par bloc_5, compare par bloc_8bis
EDUTRACK_RELEVE_POINTEUR="$HOME/.edutrack-releve-courant"
EDUTRACK_RESEAUX="edutrack_portail_net edutrack_app_net edutrack_etl_net edutrack_store_net"

# --- Utilitaires -------------------------------------------------------------
_titre() { printf '\n===== %s =====\n' "$*"; }

_confirmer() {
  # usage : _confirmer <mot attendu> <message>
  local rep
  printf '%s\nTaper %s pour continuer : ' "$2" "$1"
  read -r rep
  if [ "$rep" != "$1" ]; then
    echo "[ABANDON] confirmation non donnee, rien n'a ete fait."
    return 1
  fi
}

_reseau_autorise() {
  case "$1" in
    edutrack_portail_net|edutrack_app_net|edutrack_etl_net|edutrack_store_net) return 0 ;;
    *) return 1 ;;
  esac
}

_exiger_cibles() {
  local v manquantes=""
  for v in BASE BASE_IP BASE_PORT STORE STORE_IP STORE_PORT PORTAIL PORTAIL_IP PORTAIL_PORT SRC_IP; do
    [ -n "${!v:-}" ] || manquantes="$manquantes $v"
  done
  if [ -n "$manquantes" ]; then
    echo "[REFUS] Cibles non definies :$manquantes - lancer bloc_5 d'abord." >&2
    return 1
  fi
}

ip_de() {
  [ "$#" -eq 2 ] || { echo "[REFUS] ip_de : 2 arguments attendus, $# recus" >&2; return 64; }
  docker inspect -f "{{(index .NetworkSettings.Networks \"$2\").IPAddress}}" "$1" 2>/dev/null
}

# Etat des trois cibles : nom, en marche, heure de demarrage (detecte un arret
# comme un redemarrage entre bloc_5 et bloc_8bis).
_etat_cibles() {
  local c
  for c in base store portail; do
    printf '%s=%s@%s ' "$c" \
      "$(docker inspect -f '{{.State.Running}}' "edutrack-cible-$c" 2>/dev/null || echo absent)" \
      "$(docker inspect -f '{{.State.StartedAt}}' "edutrack-cible-$c" 2>/dev/null || echo -)"
  done
}

# Les six temoins positifs, communs a bloc_6 et bloc_8bis. Affiche et renvoie
# (via TEMOINS_ECHECS) le nombre d'echecs.
TEMOINS_ECHECS=0
_six_temoins() {
  [ "$#" -eq 1 ] || { echo "[REFUS] _six_temoins : 1 argument (prefixe) attendu, $# recus" >&2; return 64; }
  local p="$1"
  TEMOINS_ECHECS=0
  ATTENDU=temoin
  sonde "$p-portail-base"    "$BASE_IP"    "$BASE_PORT"    edutrack_portail_net edutrack_app_net || TEMOINS_ECHECS=$((TEMOINS_ECHECS+1))
  sonde "$p-base-base"       "$BASE_IP"    "$BASE_PORT"    edutrack_app_net                      || TEMOINS_ECHECS=$((TEMOINS_ECHECS+1))
  sonde "$p-store-store"     "$STORE_IP"   "$STORE_PORT"   edutrack_store_net                    || TEMOINS_ECHECS=$((TEMOINS_ECHECS+1))
  sonde "$p-portail-portail" "$PORTAIL_IP" "$PORTAIL_PORT" edutrack_portail_net                  || TEMOINS_ECHECS=$((TEMOINS_ECHECS+1))
  sonde "$p-etl-source"      "$SRC_IP"     "$SRC_PORT"     edutrack_etl_net                      || TEMOINS_ECHECS=$((TEMOINS_ECHECS+1))
  sonde "$p-etl-internet"    "$NET_IP"     "$NET_PORT"     edutrack_etl_net                      || TEMOINS_ECHECS=$((TEMOINS_ECHECS+1))
  ATTENDU=
}

gw_de() {
  [ "$#" -eq 1 ] || { echo "[REFUS] gw_de : 1 argument attendu, $# recus" >&2; return 64; }
  docker network inspect -f '{{range .IPAM.Config}}{{.Gateway}}{{end}}' "$1" 2>/dev/null
}

# --- La sonde ---------------------------------------------------------------
# usage : sonde <etiquette> <hote-ou-ip> <port> <reseau1> [reseau2]
# Refuse tout appel avec moins de 4 ou PLUS DE 5 arguments : une ligne fusionnee
# echoue au lieu de jouer un test faux. Refuse aussi tout reseau hors des quatre
# reseaux edutrack, et un port non numerique.
# Le verdict depend de la variable ATTENDU, posee par le bloc appelant :
#   temoin  : code=0 attendu ; echec = phase INVALIDE
#   echec   : code!=0 attendu (tests negatifs)
#   succes-par-conception : test 2
# Retourne le code de sortie de nc (0 = connexion etablie).
sonde() {
  if [ "$#" -lt 4 ] || [ "$#" -gt 5 ]; then
    echo "[REFUS] sonde : 4 ou 5 arguments attendus, $# recus : $* - LIGNE FUSIONNEE OU INCOMPLETE ? test NON joue." >&2
    return 64
  fi
  local etiq="$1" cible="$2" port="$3" r1="$4" r2="${5:-}"
  local nature code c log verdict
  if [ -z "$cible" ]; then
    echo "[$etiq] NON JOUE : cible vide."
    return 65
  fi
  case "$port" in ''|*[!0-9]*) echo "[REFUS] [$etiq] port non numerique : $port" >&2; return 64 ;; esac
  if ! _reseau_autorise "$r1" || { [ -n "$r2" ] && ! _reseau_autorise "$r2"; }; then
    echo "[REFUS] [$etiq] reseau hors perimetre : $r1 ${r2}" >&2
    return 64
  fi
  case "$cible" in
    *[!0-9.]*) nature=dns ;;
    *) case "$etiq" in *-gw) nature=route-gw ;; *) nature=route ;; esac ;;
  esac

  c=$(docker create --name "edutrack-sonde-$$-$RANDOM" --network "$r1" \
        "$SONDE_IMAGE" nc -z -w 3 "$cible" "$port") || { echo "[$etiq] ERREUR docker create"; return 66; }
  if [ -n "$r2" ]; then
    docker network connect "$r2" "$c" || { docker rm -f "$c" >/dev/null; echo "[$etiq] ERREUR network connect"; return 66; }
  fi
  docker start "$c" >/dev/null
  code=$(docker wait "$c")
  case "$code" in ''|*[!0-9]*) code=99 ;; esac
  log=$(docker logs "$c" 2>&1 | tr '\n' ' ')
  docker rm "$c" >/dev/null

  case "${ATTENDU:-}" in
    temoin)
      if [ "$code" = "0" ]; then verdict="TEMOIN OK"; else verdict="TEMOIN EN ECHEC"; fi ;;
    echec)
      if [ "$nature" = "dns" ]; then
        if [ "$code" = "0" ]; then verdict="ARRET : nom resolu et joint - reseau partage ?"
        else verdict="DNS cloisonne (aucune valeur de preuve)"; fi
      elif [ "$nature" = "route-gw" ] && [ "$GW_PROBANT" != "oui" ]; then
        if [ "$code" = "0" ]; then verdict="NON CONFORME (joint par la passerelle)"
        else verdict="NON CONCLUANT (T-etl-gw en echec)"; fi
      else
        if [ "$code" = "0" ]; then verdict="NON CONFORME"; else verdict="CONFORME"; fi
      fi ;;
    succes-par-conception)
      if [ "$code" = "0" ]; then verdict="NON CONFORME PAR CONCEPTION (risque residuel assume)"
      else verdict="ECART A COMPRENDRE (le portail atteint-il encore Google ?)"; fi ;;
    *)
      verdict="(ATTENDU non pose)" ;;
  esac
  echo "[$etiq] nature=$nature cible=$cible:$port reseaux=$r1${r2:+,$r2} code=$code => $verdict${log:+ | sortie: $log}"
  return "$code"
}

# Essai depuis la doublure ETL (bloc 8) : 3 arguments exactement.
_sonde_doublure() {
  if [ "$#" -ne 3 ]; then
    echo "[REFUS] _sonde_doublure : 3 arguments attendus, $# recus : $*" >&2
    return 64
  fi
  local code
  if [ -z "$2" ]; then echo "[$1] NON JOUE : cible vide."; return 65; fi
  docker exec edutrack-sonde-etl-doublure nc -z -w 3 "$2" "$3"
  code=$?
  if [ "$code" = "0" ]; then echo "[$1] cible=$2:$3 code=0 => TEMOIN OK"
  else echo "[$1] cible=$2:$3 code=$code => TEMOIN EN ECHEC"; fi
  return "$code"
}

# =============================================================================
# BLOC 0 - Releve d'etat prealable (lecture seule sur Docker)
# =============================================================================
bloc_0() {
  _titre "BLOC 0 - releve d'etat prealable"
  RELEVE="$HOME/edutrack-releve-$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$RELEVE" && chmod 700 "$RELEVE" || { echo "[ERREUR] creation $RELEVE"; return 1; }
  docker version > "$RELEVE/docker-version.txt" 2>&1
  docker network ls --format '{{.ID}} {{.Name}} {{.Driver}} {{.Scope}}' | sort -k2 > "$RELEVE/reseaux.txt"
  docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}' | sort > "$RELEVE/conteneurs.txt"
  docker image ls --format '{{.Repository}}:{{.Tag}} {{.ID}}' | sort > "$RELEVE/images.txt"
  sudo iptables-save > "$RELEVE/iptables.txt" || echo "[AVERTISSEMENT] iptables-save indisponible"
  sudo nft list ruleset > "$RELEVE/nft.txt" 2>/dev/null || echo "[INFO] nft indisponible (sans consequence si iptables est utilise)"
  printf '%s\n' "$RELEVE" > "$EDUTRACK_RELEVE_POINTEUR"
  chmod 600 "$EDUTRACK_RELEVE_POINTEUR"
  echo "Releve dans : $RELEVE  (chemin aussi note dans $EDUTRACK_RELEVE_POINTEUR)"
  wc -l "$RELEVE"/*
}

# =============================================================================
# BLOC 1 - Pre-controles (lecture seule)
# =============================================================================
bloc_1() {
  _titre "BLOC 1 - pre-controles"
  local existants
  existants=$(docker network ls --format '{{.Name}}' | grep '^edutrack_' || true)
  if [ -n "$existants" ]; then
    echo "[ARRET] Des reseaux edutrack_* existent deja : $existants"
    echo "        Inspecter avant toute suite. Ne pas lancer bloc_2."
  else
    echo "Aucun reseau edutrack_* existant : OK."
  fi
  echo "--- Plages deja utilisees sur l'hote (choisir 4 plages libres) :"
  docker network ls -q | xargs docker network inspect \
    --format '{{.Name}} {{range .IPAM.Config}}{{.Subnet}} {{end}}'
  echo "--- Plages prevues : portail=$PLAGE_PORTAIL app=$PLAGE_APP etl=$PLAGE_ETL store=$PLAGE_STORE"
  docker pull alpine:3.20
}

# =============================================================================
# BLOC 2 - Creation des quatre reseaux (MODIFIE GDServer)
# =============================================================================
bloc_2() {
  _titre "BLOC 2 - creation des reseaux"
  if docker network ls --format '{{.Name}}' | grep -q '^edutrack_'; then
    echo "[REFUS] un reseau edutrack_* existe deja (voir bloc_1). Rien n'est cree."
    return 1
  fi
  _confirmer CREER "Creation sur CET hote de : $EDUTRACK_RESEAUX" || return 1
  docker network create --driver bridge --subnet "$PLAGE_PORTAIL"            edutrack_portail_net || { echo "[ARRET] echec portail"; return 1; }
  docker network create --driver bridge --subnet "$PLAGE_APP"   --internal   edutrack_app_net     || { echo "[ARRET] echec app"; return 1; }
  docker network create --driver bridge --subnet "$PLAGE_ETL"                edutrack_etl_net     || { echo "[ARRET] echec etl"; return 1; }
  docker network create --driver bridge --subnet "$PLAGE_STORE" --internal   edutrack_store_net   || { echo "[ARRET] echec store"; return 1; }
  echo "Quatre reseaux crees."
}

# =============================================================================
# BLOC 3 - Verification des reseaux
# =============================================================================
bloc_3() {
  _titre "BLOC 3 - verification"
  local n interne attendu ok=0
  for n in $EDUTRACK_RESEAUX; do
    docker network inspect "$n" --format '{{.Name}} internal={{.Internal}} subnet={{range .IPAM.Config}}{{.Subnet}}{{end}} gw={{range .IPAM.Config}}{{.Gateway}}{{end}}' || { ok=1; continue; }
    interne=$(docker network inspect -f '{{.Internal}}' "$n")
    case "$n" in edutrack_app_net|edutrack_store_net) attendu=true ;; *) attendu=false ;; esac
    if [ "$interne" != "$attendu" ]; then
      echo "[ARRET] $n : internal=$interne, attendu $attendu"
      ok=1
    fi
  done
  [ "$ok" = "0" ] && echo "Verification conforme."
  return "$ok"
}

# =============================================================================
# BLOC 4 - Outillage
# =============================================================================
bloc_4() {
  _titre "BLOC 4 - outillage"
  echo "Fonctions chargees par le source : sonde, _sonde_doublure, ip_de, gw_de."
  echo "Image de sonde : $SONDE_IMAGE"
  echo "Garde de la sonde : refus si moins de 4 ou plus de 5 arguments, reseau hors perimetre, port non numerique."
  echo "Auto-test de la garde (doit afficher un REFUS) :"
  sonde X 1.2.3.4 80 edutrack_app_net edutrack_etl_net en-trop
  echo "Code renvoye par la garde : $? (attendu 64)"
}

# =============================================================================
# BLOC 5 - Cibles doublures et variables (MODIFIE GDServer : 3 conteneurs)
# =============================================================================
bloc_5() {
  _titre "BLOC 5 - cibles doublures et variables"
  local c nom reseau ok=0
  # Ecouteur TCP persistant sur 8080 : nc de busybox (-lk avec -e). alpine:3.20
  # ne contient PAS httpd - constate par execution le 02/12/2026.
  for c in base:edutrack_app_net store:edutrack_store_net portail:edutrack_portail_net; do
    nom="edutrack-cible-${c%%:*}"; reseau="${c#*:}"
    if [ "$(docker inspect -f '{{.State.Running}}' "$nom" 2>/dev/null)" = "true" ]; then
      echo "$nom existe et tourne : conserve."
      continue
    fi
    if docker inspect "$nom" >/dev/null 2>&1; then
      echo "$nom existe mais ne tourne pas : supprime puis recree."
      docker rm -f "$nom" >/dev/null
    fi
    if docker run -d --name "$nom" --network "$reseau" alpine:3.20 nc -lk -p 8080 -e /bin/true >/dev/null; then
      echo "$nom cree sur $reseau."
    else
      docker rm -f "$nom" >/dev/null 2>&1
      echo "[ARRET] creation $nom impossible."
      return 1
    fi
  done
  sleep 1
  for c in base store portail; do
    [ "$(docker inspect -f '{{.State.Running}}' "edutrack-cible-$c" 2>/dev/null)" = "true" ] \
      || { echo "[ARRET] edutrack-cible-$c ne tourne pas : docker logs edutrack-cible-$c"; return 1; }
  done
  CIBLES_DEPART=$(_etat_cibles)
  echo "Etat de depart des cibles (compare par bloc_8bis) : $CIBLES_DEPART"

  BASE=edutrack-cible-base;       BASE_PORT=8080;    BASE_IP=$(ip_de "$BASE" edutrack_app_net)
  STORE=edutrack-cible-store;     STORE_PORT=8080;   STORE_IP=$(ip_de "$STORE" edutrack_store_net)
  PORTAIL=edutrack-cible-portail; PORTAIL_PORT=8080; PORTAIL_IP=$(ip_de "$PORTAIL" edutrack_portail_net)
  if [[ "$SRC_HOST" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]]; then
    SRC_IP="$SRC_HOST"
  else
    SRC_IP=$(getent hosts "$SRC_HOST" | awk '{print $1; exit}')
  fi
  APP_GW=$(gw_de edutrack_app_net); STORE_GW=$(gw_de edutrack_store_net); ETL_GW=$(gw_de edutrack_etl_net)

  echo "BASE_IP=$BASE_IP STORE_IP=$STORE_IP PORTAIL_IP=$PORTAIL_IP SRC_IP=$SRC_IP"
  echo "ETL_GW=$ETL_GW APP_GW=$APP_GW STORE_GW=$STORE_GW NET=$NET_IP:$NET_PORT"
  for c in BASE_IP STORE_IP PORTAIL_IP SRC_IP ETL_GW; do
    [ -n "${!c}" ] || { echo "[ARRET] $c est vide."; ok=1; }
  done
  [ -n "$APP_GW" ]   || echo "[INFO] APP_GW vide : variante 4-gw sans objet, a consigner."
  [ -n "$STORE_GW" ] || echo "[INFO] STORE_GW vide : variantes 5a-gw sans objet, a consigner."
  return "$ok"
}

# =============================================================================
# BLOC 6 - Temoins positifs
# =============================================================================
bloc_6() {
  _titre "BLOC 6 - temoins positifs (code=0 attendu)"
  _exiger_cibles || return 1
  local echecs
  _six_temoins T
  echecs=$TEMOINS_ECHECS
  ATTENDU=temoin
  if sonde T-etl-gw "$ETL_GW" "$SRC_PORT" edutrack_etl_net; then
    GW_PROBANT=oui
    echo "=> variantes -gw PROBANTES."
  else
    GW_PROBANT=non
    echo "=> variantes -gw NON CONCLUANTES (ce n'est pas un arret)."
  fi
  ATTENDU=
  echo "Temoins en echec parmi les six premiers : $echecs / 6"
  if [ "$echecs" -eq 6 ]; then
    echo "[ARRET] Les six echouent : probablement l'outil nc, pas le reseau. Comparer les sorties ; si identiques, lancer bloc_R."
  elif [ "$echecs" -gt 0 ]; then
    echo "[ARRET] Phase INVALIDE tant qu'un temoin echoue. Ne pas interpreter les blocs 7 et 8."
  else
    echo "Tous les temoins OK."
  fi
}

# =============================================================================
# BLOC 7 - Serie "hors run"
# =============================================================================
bloc_7() {
  _titre "BLOC 7 - serie hors run"
  _exiger_cibles || return 1
  if docker ps -a --format '{{.Names}}' | grep -qx 'edutrack-sonde-etl-doublure'; then
    echo "[REFUS] la doublure ETL existe : on n'est pas hors run. La retirer d'abord."
    return 1
  fi
  ATTENDU=echec
  echo "--- Test 1 - portail -> store"
  sonde 1-hors-run-ip   "$STORE_IP"   "$STORE_PORT"   edutrack_portail_net edutrack_app_net
  sonde 1-hors-run-nom  "$STORE"      "$STORE_PORT"   edutrack_portail_net edutrack_app_net
  echo "--- Test 2 - portail -> source"
  ATTENDU=succes-par-conception
  sonde 2-hors-run-ip   "$SRC_IP"     "$SRC_PORT"     edutrack_portail_net edutrack_app_net
  ATTENDU=echec
  echo "--- Test 3 - base -> store"
  sonde 3-hors-run-ip   "$STORE_IP"   "$STORE_PORT"   edutrack_app_net
  sonde 3-hors-run-nom  "$STORE"      "$STORE_PORT"   edutrack_app_net
  echo "--- Test 4 - base -> source"
  sonde 4-hors-run-ip   "$SRC_IP"     "$SRC_PORT"     edutrack_app_net
  sonde 4-hors-run-gw   "$APP_GW"     "$SRC_PORT"     edutrack_app_net
  sonde 4-hors-run-nom  "$SRC_HOST"   "$SRC_PORT"     edutrack_app_net
  echo "--- Test 5 - store -> source, store -> internet"
  sonde 5a-hors-run-ip  "$SRC_IP"     "$SRC_PORT"     edutrack_store_net
  sonde 5a-hors-run-gw  "$STORE_GW"   "$SRC_PORT"     edutrack_store_net
  sonde 5b-hors-run-ip  "$NET_IP"     "$NET_PORT"     edutrack_store_net
  echo "--- Test 6 - ETL hors execution -> base et store"
  sonde 6-base-ip       "$BASE_IP"    "$BASE_PORT"    edutrack_etl_net
  sonde 6-base-nom      "$BASE"       "$BASE_PORT"    edutrack_etl_net
  sonde 6-store-ip      "$STORE_IP"   "$STORE_PORT"   edutrack_etl_net
  sonde 6-store-nom     "$STORE"      "$STORE_PORT"   edutrack_etl_net
  echo "--- Test 7 - ETL -> portail"
  sonde 7-hors-run-ip   "$PORTAIL_IP" "$PORTAIL_PORT" edutrack_etl_net
  sonde 7-hors-run-nom  "$PORTAIL"    "$PORTAIL_PORT" edutrack_etl_net
  ATTENDU=
  echo "--- Test 6, inventaire (attendu : aucun conteneur ETL ni doublure)"
  docker network inspect -f '{{.Name}}: {{range .Containers}}{{.Name}} {{end}}' edutrack_app_net edutrack_store_net
}

# =============================================================================
# BLOC 8 - Serie "pendant un run" (doublure, jamais le vrai job)
# =============================================================================
bloc_8() {
  _titre "BLOC 8 - serie pendant un run (simulee)"
  _exiger_cibles || return 1
  if docker ps -a --format '{{.Names}}' | grep -qx 'edutrack-sonde-etl-doublure'; then
    echo "[REFUS] une doublure existe deja (reste d'un essai precedent ?). La retirer : docker rm -f edutrack-sonde-etl-doublure"
    return 1
  fi
  docker run -d --name edutrack-sonde-etl-doublure --network edutrack_etl_net "$SONDE_IMAGE" sleep 900 >/dev/null \
    || { echo "[ARRET] creation de la doublure"; return 1; }
  docker network connect edutrack_app_net   edutrack-sonde-etl-doublure
  docker network connect edutrack_store_net edutrack-sonde-etl-doublure
  echo "Reseaux de la doublure : $(docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}' edutrack-sonde-etl-doublure)"

  echo "--- Temoins de la doublure (code=0 attendu)"
  _sonde_doublure T-doublure-base   "$BASE_IP"  "$BASE_PORT"
  _sonde_doublure T-doublure-store  "$STORE_IP" "$STORE_PORT"
  _sonde_doublure T-doublure-source "$SRC_IP"   "$SRC_PORT"

  ATTENDU=echec
  echo "--- Tests pendant un run"
  sonde 1-run-ip   "$STORE_IP" "$STORE_PORT" edutrack_portail_net edutrack_app_net
  sonde 1-run-nom  "$STORE"    "$STORE_PORT" edutrack_portail_net edutrack_app_net
  sonde 3-run-ip   "$STORE_IP" "$STORE_PORT" edutrack_app_net
  sonde 3-run-nom  "$STORE"    "$STORE_PORT" edutrack_app_net
  sonde 5a-run-ip  "$SRC_IP"   "$SRC_PORT"   edutrack_store_net
  sonde 5a-run-gw  "$STORE_GW" "$SRC_PORT"   edutrack_store_net
  sonde 5b-run-ip  "$NET_IP"   "$NET_PORT"   edutrack_store_net

  echo "--- Fin du run simule : retrait de la doublure"
  docker rm -f edutrack-sonde-etl-doublure >/dev/null && echo "Doublure retiree."

  echo "--- Test 6 rejoue (retour hors run)"
  sonde 6-apres-run-base-ip  "$BASE_IP"  "$BASE_PORT"  edutrack_etl_net
  sonde 6-apres-run-store-ip "$STORE_IP" "$STORE_PORT" edutrack_etl_net
  ATTENDU=
  docker network inspect -f '{{.Name}}: {{range .Containers}}{{.Name}} {{end}}' edutrack_app_net edutrack_store_net
}

# =============================================================================
# BLOC 8bis - Temoins de FIN de serie : les cibles ecoutaient-elles encore ?
# A lancer apres bloc_8 et avant bloc_9 (qui supprime les cibles).
# Un echec ici INVALIDE toute la serie (blocs 7 et 8) : a rejouer.
# =============================================================================
bloc_8bis() {
  _titre "BLOC 8bis - temoins de fin de serie (code=0 attendu)"
  _exiger_cibles || return 1
  local etat_fin invalide=0
  etat_fin=$(_etat_cibles)
  echo "Etat des cibles au depart (bloc_5) : ${CIBLES_DEPART:-(non note)}"
  echo "Etat des cibles a la fin           : $etat_fin"
  if [ -z "$CIBLES_DEPART" ]; then
    echo "[INVALIDE] etat de depart non note (bloc_5 non joue dans cette session ?) : impossible d'exclure un redemarrage."
    invalide=1
  elif [ "$etat_fin" != "$CIBLES_DEPART" ]; then
    echo "[INVALIDE] une cible s'est arretee ou a redemarre pendant la serie."
    invalide=1
  fi
  _six_temoins F
  echo "Temoins de fin en echec : $TEMOINS_ECHECS / 6"
  [ "$TEMOINS_ECHECS" -eq 0 ] || invalide=1
  if [ "$invalide" -eq 0 ]; then
    echo "=> Cibles vivantes du debut a la fin : les resultats des blocs 7 et 8 sont INTERPRETABLES."
  else
    echo "=> [SERIE INVALIDE] Les tests d'isolation des blocs 7 et 8 ne prouvent rien :"
    echo "   une cible morte et une isolation reussie donnent la meme sortie."
    echo "   Rejouer : bloc_5, bloc_6, bloc_7, bloc_8, bloc_8bis (sans bloc_9 entre-temps)."
  fi
  return "$invalide"
}

# =============================================================================
# BLOC 9 - Nettoyage des tests (les RESEAUX SONT CONSERVES - pas un retour arriere)
# =============================================================================
bloc_9() {
  _titre "BLOC 9 - nettoyage des tests (reseaux conserves)"
  echo "Ce bloc N'EST PAS un retour arriere. Pour tout annuler : bloc_10."
  _confirmer NETTOYER "Suppression des doublures edutrack-cible-* et de toute sonde restante." || return 1
  local restes
  restes=$(docker ps -a --filter name=edutrack-sonde- --filter name=edutrack-cible- --format '{{.Names}}' | grep -E '^edutrack-(sonde|cible)-' || true)
  if [ -n "$restes" ]; then
    echo "Suppression : $restes"
    # shellcheck disable=SC2086
    docker rm -f $restes >/dev/null
  fi
  echo "Reste (attendu : rien) :"
  docker ps -a --filter name=edutrack-sonde- --filter name=edutrack-cible- --format '{{.Names}}' | grep -E '^edutrack-(sonde|cible)-' || echo "(rien)"
}

# =============================================================================
# BLOC 10 - ANNULATION COMPLETE : retour a l'etat du bloc 0
# Valable AVANT la phase B seulement. Ne force JAMAIS la suppression d'un reseau.
# =============================================================================
bloc_10() {
  _titre "BLOC 10 - annulation complete"
  if [ -z "$RELEVE" ] && [ -r "$EDUTRACK_RELEVE_POINTEUR" ]; then
    RELEVE=$(cat "$EDUTRACK_RELEVE_POINTEUR")
  fi
  if [ -z "$RELEVE" ] || [ ! -d "$RELEVE" ]; then
    echo "[REFUS] releve du bloc 0 introuvable (RELEVE='$RELEVE'). Poser RELEVE=<chemin> puis relancer."
    return 1
  fi
  echo "Releve de reference : $RELEVE"
  _confirmer ANNULER "Suppression des sondes/cibles edutrack, des QUATRE reseaux edutrack_*_net et des images de sonde ajoutees." || return 1

  local restes n img_alpine_avant=non
  echo "--- 1. Sondes, doublure et cibles orphelines"
  restes=$(docker ps -a --filter name=edutrack-sonde- --filter name=edutrack-cible- --format '{{.Names}}' | grep -E '^edutrack-(sonde|cible)-' || true)
  if [ -n "$restes" ]; then
    echo "Suppression : $restes"
    # shellcheck disable=SC2086
    docker rm -f $restes >/dev/null
  else
    echo "(aucune)"
  fi

  echo "--- 2. Les quatre reseaux, nommement (refus si un conteneur y est attache : s'arreter et inspecter)"
  for n in $EDUTRACK_RESEAUX; do
    if docker network inspect "$n" >/dev/null 2>&1; then
      docker network rm "$n" >/dev/null && echo "$n supprime." || echo "[ARRET] $n NON supprime - conteneur encore attache ? Inspecter, ne pas forcer."
    else
      echo "$n absent."
    fi
  done

  echo "--- 3. Images ajoutees par la phase A"
  docker image inspect edutrack-sonde:1 >/dev/null 2>&1 && docker image rm edutrack-sonde:1 >/dev/null && echo "edutrack-sonde:1 supprimee."
  grep -q '^alpine:3.20 ' "$RELEVE/images.txt" && img_alpine_avant=oui
  if [ "$img_alpine_avant" = "non" ] && docker image inspect alpine:3.20 >/dev/null 2>&1; then
    docker image rm alpine:3.20 >/dev/null && echo "alpine:3.20 supprimee (absente au bloc 0)." \
      || echo "[INFO] alpine:3.20 non supprimee (utilisee ailleurs ?)."
  else
    echo "alpine:3.20 conservee (presente au bloc 0, ou deja absente)."
  fi

  echo "--- 4. Comparaison avec le releve du bloc 0"
  diff <(docker network ls --format '{{.Name}} {{.Driver}} {{.Scope}}' | sort) <(awk '{print $2, $3, $4}' "$RELEVE/reseaux.txt" | sort) \
    && echo "reseaux (noms) : IDENTIQUES" || echo "reseaux (noms) : DIFFERENCES ci-dessus"
  if diff <(docker network ls --format '{{.ID}} {{.Name}} {{.Driver}} {{.Scope}}' | sort -k2) "$RELEVE/reseaux.txt" >/dev/null; then
    echo "reseaux (identifiants) : IDENTIQUES"
  else
    echo "reseaux (identifiants) : CHANGES pour des reseaux existants - signe d'un REDEMARRAGE du daemon Docker"
    echo "  pendant la phase A (Docker recree alors ses reseaux par defaut). A consigner et a expliquer :"
    diff <(docker network ls --format '{{.ID}} {{.Name}} {{.Driver}} {{.Scope}}' | sort -k2) "$RELEVE/reseaux.txt"
  fi
  diff <(docker image ls --format '{{.Repository}}:{{.Tag}} {{.ID}}' | sort) "$RELEVE/images.txt" \
    && echo "images : IDENTIQUES" || echo "images : DIFFERENCES ci-dessus"
  if diff <(docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}' | sort) "$RELEVE/conteneurs.txt" | grep -i edutrack; then
    echo "conteneurs : RESIDU edutrack ci-dessus"
  else
    echo "conteneurs : aucun residu edutrack (les autres piles peuvent avoir change d'etat, c'est normal)"
  fi
  if [ -s "$RELEVE/iptables.txt" ]; then
    diff <(sudo iptables-save | grep -v '^#' | sed 's/\[[0-9:]*\]//') <(grep -v '^#' "$RELEVE/iptables.txt" | sed 's/\[[0-9:]*\]//') \
      && echo "iptables : IDENTIQUES" \
      || echo "iptables : DIFFERENCES ci-dessus - signaler celles qui citent une plage edutrack ; noter les autres sans les corriger"
  else
    echo "iptables : pas de releve au bloc 0, comparaison impossible."
  fi
}

# =============================================================================
# BLOC R - Repli si le nc de busybox est inutilisable (declenche par bloc_6)
# =============================================================================
bloc_R() {
  _titre "BLOC R - repli : image de sonde avec netcat OpenBSD"
  _confirmer CONSTRUIRE "Construction de l'image locale edutrack-sonde:1 (alpine:3.20 + netcat-openbsd), sortie internet requise a la construction seulement." || return 1
  docker build -t edutrack-sonde:1 - <<'EOF'
FROM alpine:3.20
RUN apk add --no-cache netcat-openbsd
EOF
  if [ $? -ne 0 ]; then
    echo "[ARRET] construction en echec."
    return 1
  fi
  SONDE_IMAGE=edutrack-sonde:1
  echo "SONDE_IMAGE=$SONDE_IMAGE"
  docker run --rm "$SONDE_IMAGE" nc -h 2>&1 | head -3
  echo "Rejouer maintenant : bloc_6, puis bloc_7, puis bloc_8, puis bloc_8bis."
  echo "Si le repli echoue aussi de facon uniforme : s'arreter, l'outil n'est plus en cause."
}

echo "phase-a-blocs.sh charge. SRC=$SRC_HOST:$SRC_PORT  plages: $PLAGE_PORTAIL $PLAGE_APP $PLAGE_ETL $PLAGE_STORE"
echo "Blocs disponibles : bloc_0 .. bloc_8, bloc_8bis, bloc_9, bloc_10, bloc_R. Rien n'a ete execute."
