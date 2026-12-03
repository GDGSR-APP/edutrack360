# Rapport - tests de connectivite reseau, phase <A|B> - <AAAAMMJJ>

Copier ce modele vers `docs/phase7/resultats-tests-reseau-phase-<A|B>-<AAAAMMJJ>.md`.
Procedure : `infra/reseaux-docker/etape-1-reseaux-et-tests.md`.

**Aucune donnee d'eleve dans ce rapport.** Il ne contient que des noms de
conteneurs, des adresses internes et des codes de sortie. Retirer
`SRC_HOST`, `SRC_IP` et les passerelles avant de commiter si les adresses
de la production ne doivent pas figurer dans le depot.

## Regle de lecture (rappel obligatoire)

- **Seules les variantes `nature=route` (`-ip`, `-gw`) prouvent
  l'isolation.** Un test n'est conforme que si toutes ses variantes `route`
  echouent (code!=0).
- **Les variantes `-nom` (`nature=dns`) n'attestent que le cloisonnement
  DNS.** Le DNS de Docker ne resout un nom que depuis un reseau partage. Un
  `-nom` en echec est attendu meme si le chemin IP est ouvert. Il n'est
  **jamais** compte comme preuve de fermeture du chemin.
- Un `-nom` **a code=0** revele un reseau partage par erreur : c'est un
  arret.
- Variantes `-gw` : probantes seulement si le temoin `T-etl-gw` a code=0.
  Sinon, consigner "non concluant".

## Contexte

| Champ | Valeur |
|---|---|
| Execute par | directeur de projet |
| Machine | GDServer |
| Version Docker | |
| Image de sonde | `alpine:3.20` / `edutrack-sonde:1` (repli, bloc R) |
| Repertoire de releve (bloc 0, sur GDServer, non commite) | |
| `T-etl-gw` | code= -> variantes `-gw` : probantes / non concluantes |

## Verification des reseaux (bloc 3)

| Reseau | internal attendu | internal observe | subnet | gw |
|---|---|---|---|---|
| edutrack_portail_net | false | | | |
| edutrack_app_net | true | | | |
| edutrack_etl_net | false | | | |
| edutrack_store_net | true | | | |

## Inventaire (phase B seulement)

| Conteneur | Reseaux attendus | Reseaux observes | Conforme |
|---|---|---|---|
| base | edutrack_app_net | | |
| store | edutrack_store_net | | |
| portail | edutrack_app_net edutrack_portail_net | | |
| Variables d'identifiant dans le portail | 0 | | |

## Temoins positifs (code=0 attendu)

| Temoin | Code | Valide |
|---|---|---|
| T-portail-base | | |
| T-base-base | | |
| T-store-store | | |
| T-portail-portail | | |
| T-etl-source | | |
| T-etl-internet | | |
| T-etl-gw | | (probant pour `-gw` / non concluant) |
| T-doublure-base | | |
| T-doublure-store | | |
| T-doublure-source | | |

Un temoin en echec (hors `T-etl-gw`) rend la phase **invalide**.

## Temoins de fin de serie - bloc 8bis (code=0 attendu)

**La validite de la phase A depend du bloc 6 ET du bloc 8bis.** Les cibles
ecoutent avec `nc -lk -e /bin/true`, qui ferme chaque connexion. Si un
ecouteur meurt en cours de serie, tout test d'isolation qui le vise ensuite
revient "conforme" pour une mauvaise raison : une cible morte et une
isolation reussie donnent la meme sortie. Le bloc 6 prouve que les cibles
ecoutaient au debut, le bloc 8bis qu'elles ecoutaient encore a la fin.

| Controle | Resultat | Valide |
|---|---|---|
| Etat des cibles : bloc 5 = fin de serie (en marche, meme heure de demarrage) | | |
| F-portail-base | code= | |
| F-base-base | code= | |
| F-store-store | code= | |
| F-portail-portail | code= | |
| F-etl-source | code= | |
| F-etl-internet | code= | |

**Un seul echec en 8bis, ou un etat de cible different, rend TOUTE la serie
(blocs 7 et 8) invalide.** Il faut alors la rejouer : `bloc_5`, `bloc_6`,
`bloc_7`, `bloc_8`, `bloc_8bis`, sans `bloc_9` entre-temps. Ne pas
interpreter les tests d'une serie invalide, meme ceux qui precedent l'echec.

## Resultats - PREUVE D'ISOLATION (variantes `route` seulement)

| # | Etat | Variante | Code | Attendu | Conforme |
|---|---|---|---|---|---|
| 1 | hors run | 1-hors-run-ip | | !=0 | |
| 1 | pendant run | 1-run-ip | | !=0 | |
| 2 | hors run | 2-hors-run-ip | | **=0, non conforme par conception** | risque residuel assume |
| 3 | hors run | 3-hors-run-ip | | !=0 | |
| 3 | pendant run | 3-run-ip | | !=0 | |
| 4 | hors run | 4-hors-run-ip | | !=0 | |
| 4 | hors run | 4-hors-run-gw | | !=0 | |
| 5a | hors run | 5a-hors-run-ip | | !=0 | |
| 5a | hors run | 5a-hors-run-gw | | !=0 | |
| 5b | hors run | 5b-hors-run-ip | | !=0 | |
| 5a | pendant run | 5a-run-ip | | !=0 | |
| 5a | pendant run | 5a-run-gw | | !=0 | |
| 5b | pendant run | 5b-run-ip | | !=0 | |
| 6 | hors run | 6-base-ip / 6-store-ip | | !=0 | |
| 6 | apres run | 6-apres-run-base-ip / 6-apres-run-store-ip | | !=0 | |
| 7 | hors run | 7-hors-run-ip | | !=0 | |
| 8 | phase B | docker port base / store | | vide | |

## Attestation du cloisonnement DNS (variantes `-nom`, NE PROUVENT PAS l'isolation)

| Variante | Code | Lecture |
|---|---|---|
| 1-hors-run-nom / 1-run-nom | | echec attendu = nom non resolu ; code=0 = ARRET |
| 3-hors-run-nom / 3-run-nom | | idem |
| 4-hors-run-nom | | resolution amont ; sans valeur de preuve |
| 6-base-nom / 6-store-nom | | idem 1 |
| 7-hors-run-nom | | idem 1 |

## Inventaire du test 6 (aucun conteneur ETL hors run)

Sortie de `docker network inspect ... edutrack_app_net edutrack_store_net` :
hors run / apres run.

## Nettoyage ou annulation

- [ ] Bloc 8bis joue AVANT le bloc 9 (le bloc 9 supprime les cibles)
- [ ] Bloc 9 (reseaux conserves), liste finale vide
- [ ] ou bloc 10 (annulation), comparaisons reseaux / images / conteneurs / iptables

## Conclusion

- Phase : valide / invalide. Elle n'est valide que si le bloc 6 ET le bloc
  8bis sont entierement OK. Indiquer le temoin en echec et le bloc
  concerne : ...
- Isolation : conforme / non conforme (tests en ecart : ...)
- Ecarts a remonter :

## Annexe - sortie brute

```
<coller la sortie complete, adresses de production retirees si necessaire>
```
