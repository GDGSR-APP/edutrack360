# Déploiement des migrations 19 à 26 (module A) — consignes d'exploitation

Décisions du directeur de projet, 07/12/2026.

## 1. Avant la migration 22 : rejouer `infra/bootstrap-roles.sql`
Le script contient désormais `app_functions_owner` (propriétaire unique des fonctions d'écriture applicatives). La migration 22
l'utilise : **le bootstrap doit être rejoué, par un superutilisateur, AVANT `node-pg-migrate up`**, y compris en production.
Il est idempotent (« existe déjà, ignoré »). Sans lui, la migration 22 échoue (rôle inconnu) et rien n'est modifié.

## 2. Retour arrière : la restauration de la sauvegarde, jamais les `down`
Pour les migrations **19 à 25**, le retour arrière est **la restauration de la sauvegarde prise avant le déploiement**
(`infra/restore-database.sh`), pas l'exécution des `down`.
- `edutrack_schema_owner` n'est membre des rôles propriétaires que sans héritage : il ne peut ni rendre ni supprimer une fonction
  qui ne lui appartient plus. C'est le but de la migration 22, et ce qui rend son `down` impossible à rendre fidèle.
- Le `down` de la 22 **échoue volontairement** avec un message explicite (garde `EDUTRACK_DOWN_22_DESTRUCTIF`, réservée aux bases
  de test jetables). Un `down` qui réussirait supprimerait onze fonctions et laisserait 19 et 21 sans elles : une base cassée
  que l'on croirait ramenée en arrière.
- Prendre la sauvegarde (`infra/backup-database.sh`) et vérifier sa restauration (`docker-compose.restore-verify.yml`) avant toute
  migration de cette série.

## 3. Leçon : une base construite par incréments n'est pas une base construite à neuf
Les migrations 10 à 19 faisaient `ALTER FUNCTION … OWNER TO <propriétaire dédié>` puis `REVOKE`/`GRANT` en tant que
`edutrack_schema_owner`. Quand ce dernier est devenu membre de ces rôles **sans héritage** (commit `3ddf4d8`), ces `REVOKE`/`GRANT`
sont devenus des **no-op silencieux** : PostgreSQL n'émet qu'un avertissement. Sur une base **neuve**, `PUBLIC` gardait `EXECUTE` et
le vrai destinataire (`app_role`, `etl_loader_role`…) ne l'avait pas. Les bases existantes, construites avant, étaient correctes :
**rien ne le montrait**. Deux `DROP FUNCTION` des migrations 12 et 17 échouaient aussi sur base neuve.
Détecté en reconstruisant la base de test ; corrigé par la migration 23 (droits rejoués sous le rôle propriétaire, idempotente) et
`SET LOCAL ROLE` dans 12 et 17.

À retenir :
- **Toute modification de la mécanique de rôles ou de droits se vérifie sur une base reconstruite à neuf**, pas seulement sur la base
  de développement qui a accumulé les incréments.
- Un `REVOKE`/`GRANT` exécuté par un rôle qui n'est pas propriétaire ne signale pas d'erreur : seuls des **tests sur l'état final**
  (méta-tests des droits) le détectent, pas la lecture des migrations.
- La CI (`.github/workflows/ci.yml`) construit une base neuve à chaque exécution (conteneur Postgres vierge, bootstrap des rôles,
  `node-pg-migrate up`) puis joue `tests/deny` et `tests/auth`, méta-tests compris : c'est la configuration qui aurait échoué.

## Migration 24 — référentiel par identifiant, code distinct pour la révision périmée

- `get_observation_referentiel(p_version text, p_version_id uuid)` : la fiche porte l'**identifiant** de version (la clé) ; le code reste un
  libellé (« version la plus récente » par défaut). Code ET identifiant ensemble : refusé (22023).
- Une révision périmée émet **`EV001`** (code applicatif), plus `40001` : `40001` est l'échec de sérialisation de PostgreSQL, qui relève
  d'un rejeu silencieux, et ne doit jamais afficher « recharger ». L'application traduit `EV001` en conflit, rien d'autre.
- Rejouée sous `SET LOCAL ROLE app_functions_owner` (propriétaire inchangé). `down` refuse : retour arrière = restauration de la sauvegarde.
- Garantie de soumission : le résultat enregistré est calculé par le serveur (`src/observation/soumission.ts`). La fonction SQL
  `submit_observation` fait confiance à son appelant (`app_role`) pour cet instantané ; le test `tests/observation/soumission.test.js`
  verrouille que l'action n'en transmet jamais un champ du formulaire.

## Migration 25 — la base vérifie la cohérence arithmétique du score

`submit_observation` refuse (code **`EV002`**) un résultat dont le score ne vaut pas `25 × Σ(poids × niveau) ÷ Σ(poids observés)` arrondi
à `decimales` (NO renormalisés, poids de la version que la fiche référence), ou dont la classe n'existe pas dans cette version. Ce n'est
pas une défense contre un portail compromis : c'est qu'un score incohérent avec ses propres niveaux est un défaut quelle qu'en soit la cause
(mauvaise version lue, niveaux périmés, bogue du service). La **classe** n'est pas recalculée en SQL (conditions bloquantes et cascade restent
applicatives). Le test sur les appelants de `soumettreObservation` est conservé en plus. `down` refuse (restauration de la sauvegarde).

## Migration 26 — l'heure de début de la séance est obligatoire

`observations.horaire` devient `NOT NULL` et `create_observation` prend l'heure (7 paramètres ; l'ancienne signature est supprimée). Raison : le délai de 48 h est une mesure de conformité ; sans heure il se calculait depuis minuit, sur une autre base que les fiches datées d'une heure réelle, sans rien signaler.

**La migration refuse de s'appliquer s'il reste une fiche sans heure** (`migration 26 refusée : N fiche(s) sans heure de début…`) : elle n'invente jamais d'heure. Avant de migrer une base existante :

```sql
SELECT id, statut, date_seance FROM observations WHERE horaire IS NULL;
```

- fiche en **brouillon** : renseigner l'heure par le chemin normal (`save_observation(id, revision, '{"horaire":"HH:MM"}')`, sous l'identité de son auteur) ; la révision avance et la trace est conservée ;
- fiche **déjà validée** sans heure : elle est en lecture seule, l'heure ne peut plus être posée. À ce jour il n'en existe aucune ; s'il s'en présente une, c'est une décision du directeur de projet, pas un correctif de migration.

Test : `tests/deny/observation-heure-obligatoire.test.js` (contrainte au catalogue, refus de la migration avec une fiche sans heure, aucune heure écrite à sa place).
