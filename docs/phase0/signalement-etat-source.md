# Signalement - etat mesure de la base source Supabase

**Statut : BROUILLON. Non envoye.** Redige a la demande du directeur de
projet ; son envoi au responsable de la base source est son action, pas
celle de cette session. Ce signalement est independant du projet EduTrack360
: il concerne la securite de la base source elle-meme, que ce projet y
accede ou non.

## Constats mesures le 23/11/2026 (lecture seule, aucune modification effectuee)

- **609** droits de table accordes aux roles `anon` et `authenticated` sur le
  schema `public`, dont **348** en ecriture (INSERT, UPDATE, DELETE,
  TRUNCATE).
- **33 tables sans aucune politique RLS active**, parmi lesquelles les notes,
  les moyennes officielles, les seuils de reussite, et les referentiels
  eleves.
- **14 fonctions `SECURITY DEFINER`** appartenant a un superutilisateur, dont
  **12** executables par le role `authenticated`.
- Le **service de metadonnees** de cette base repond **sans identification**
  depuis le reseau interne et **execute du SQL avec les privileges du
  superutilisateur**.
- Une **route d'administration de la passerelle** avait ete exposee sans
  protection ; elle est **desormais fermee**.

## Constats mesures le 26/11/2026 (pre-controles du jour 1, lecture seule) - acces de lecture etendue preexistants, a assainir

- **`powerbi_readonly`** : droit de lecture sur **pratiquement toutes les
  tables et vues du schema `public`**, y compris celles portant des
  donnees d'eleves - alors que **le projet Power BI est arrete depuis
  octobre 2026**. Un acces large, cree pour un usage qui n'existe plus,
  jamais retire.
- **`supabase_read_only_user`** : membre du role `pg_read_all_data` -
  **lecteur universel** sur toute la base, par heritage de ce role
  predefini, pas par une liste de GRANT explicite a auditer table par
  table.
- **Ni l'un ni l'autre n'est touche par ce signalement ni par le dossier
  `docs/phase7/dossier-role-lecture-production.md`** - leur assainissement
  est hors du perimetre de la creation de `etl_source_reader_role`, qui
  n'y change rien et ne depend pas d'eux.
- **Consequence a noter, pas a corriger ici** : ces deux acces relativisent
  la portee de l'effort de minimisation colonne par colonne mene pour
  `etl_source_reader_role` - un nouveau role est decoupe tres finement
  pendant que deux anciens lisent l'integralite de la base. Leur
  assainissement devient une **condition a part entiere avant toute mise
  a disposition de donnees reelles a un utilisateur** du module notes, pas
  seulement une observation de securite generale (voir
  `docs/phase0/controles-en-attente.md`).

## Constats mesures le 27/11/2026 (jour 2 reel, controle d'apres-grant) - mis a jour apres rejeu du controle corrige

**Premier passage (controle non corrige)** : EXECUTE rapporte sur 44
fonctions `SECURITY DEFINER` sur 44 trouvees - chiffre gonfle par la
confusion heritage-PUBLIC/octroi-nomme (voir Question 1).

**Rejeu reel sur la production, apres correction du controle 6**
(`004-post-check.sql`) : sur les 44 fonctions `SECURITY DEFINER`
trouvees, **10 seulement** ont `EXECUTE` visible pour
`etl_source_reader_role`, toutes les dix par heritage PUBLIC (aucun
octroi nomme au role - echec zero) :

- **7 `pgsodium`** : `create_key`, `get_key_by_id`, `get_key_by_name`,
  `get_named_keys`, `enable_security_label_trigger`/
  `disable_security_label_trigger`, `update_mask`, `mask_role`.
- **2 `graphql`** : `increment_schema_version`, `get_schema_version`.

Le reste du controle d'apres est passe : aucun `CREATE` herite sur
aucun schema, aucune appartenance de groupe dans les deux sens, aucun
acces a la liste d'exclusion explicite (controle 3bis).

**Les 34 fonctions restantes des 44 initiales** (dont
`dblink_connect_u`, `get_matrix_directeur`, `get_enseignant`,
`get_comportement`, `get_cohorte_matieres`, `get_excert`,
`get_progression_*`, `private.get_user_profil`, `pgbouncer.get_auth`)
**ne sont pas accessibles a `etl_source_reader_role`** - leur ACL
restreinte (visible dans le releve du catalogue du 26/11/2026) est
confirmee reelle, pas un artefact du test non corrige.

**Constat, pas bloquant : aucune des 10 fonctions restantes ne renvoie
de donnees d'eleves ou d'enseignants** (detail au Question 3).
**Phase 7 n'est plus bloquee par ce point.**

### Question 1 - le controle distinguait-il l'heritage PUBLIC d'un octroi nomme ?

**Non, pas dans sa version initiale - confirme et corrige.**
`has_function_privilege(signature, 'EXECUTE')`, appele sans argument de
role, teste le privilege EFFECTIF du role connecte : il ne dit pas SI ce
privilege vient d'un octroi nomme ou d'un heritage PUBLIC, il confirme
seulement qu'il existe. Le controle a ete corrige
(`infra/prod-etl-reader/004-post-check.sql`, controle 6) pour exploser
`proacl` directement et separer les deux cas, verifie par execution
locale (deux fixtures : l'une accordee a PUBLIC, l'autre nommement a un
role de test - la version precedente les rapportait de maniere
identique).

**Deuxieme trouvaille en verifiant cette correction par execution** :
`proacl` est `NULL` par defaut tant qu'aucun `GRANT`/`REVOKE` n'a jamais
touche une fonction - `aclexplode(NULL)` ne renvoie AUCUNE ligne, alors
que `has_function_privilege()` renvoie bien `TRUE` pour n'importe quel
role dans ce cas (la regle par defaut de PostgreSQL, "PUBLIC a EXECUTE
sur les fonctions", s'applique sans jamais etre materialisee en ligne
d'ACL). Confirme par deux fonctions de test : l'une jamais touchee
(`proacl` `NULL`, `EXECUTE` visible pour un role quelconque) et l'autre
explicitement restreinte (`REVOKE ... FROM PUBLIC` puis `GRANT` a un
seul role nomme - `proacl` devient `{ce_role=X/...}`, `EXECUTE` invisible
pour un role quelconque). Le controle corrige traite donc `proacl IS
NULL` comme un heritage PUBLIC (c'est le cas reel), pas comme une
absence de droit.

Le controle corrige produit maintenant deux listes separees, chacune
avec son propre decompte : les fonctions ou `EXECUTE` vient de PUBLIC
(`NULL` ou aclitem explicite pour PUBLIC) - un **AVERTISSEMENT**, pas un
echec, l'etat de la source, hors perimetre de ce dossier ; et les
fonctions ou `EXECUTE` est accorde NOMMEMENT a `etl_source_reader_role` -
un **ECHEC** reel, qui viendrait de ce dossier ou d'une erreur de GRANT.
**Le directeur de projet doit rejouer `004-post-check.sql` (corrige) sur
la production pour obtenir la repartition reelle des 44 fonctions entre
les deux categories** - cette session n'a jamais eu et n'aura jamais de
connexion a la production, elle ne peut pas produire ce resultat
elle-meme.

**Point verifie par le rejeu reel sur production** : `dblink_connect_u`
n'apparait dans AUCUNE des deux listes du controle corrige - confirme
par execution reelle qu'elle reste reservee a `supabase_admin` seul,
sans contradiction avec le releve du catalogue du 26/11/2026. Meme
confirmation pour `pgbouncer.get_auth` : non accessible. Le chiffre de
44 du premier passage etait donc entierement un artefact de la
confusion heritage-PUBLIC/octroi-nomme du controle non corrige, pas une
sous-estimation du controle corrige a verifier davantage.

### Question 2 - un retrait cible sur `etl_source_reader_role` seul est-il possible ?

**Non, confirme par execution isolee (pas suppose) : un `REVOKE` cible
sur un role n'a AUCUN effet contre un privilege detenu par PUBLIC ou par
defaut.**

```sql
-- Verifie : avant et apres ce REVOKE, has_function_privilege reste TRUE
-- pour le role vise - le REVOKE ne retire rien qui lui appartienne en
-- propre, puisqu'il n'a jamais eu d'entree a lui dans l'ACL.
REVOKE EXECUTE ON FUNCTION f() FROM probe_role;
```

`REVOKE` ne supprime que les lignes d'ACL nommant explicitement le
grantee indique. Un role dont le privilege vient de PUBLIC (ou de la
regle par defaut, `proacl` `NULL`) n'a jamais eu de ligne a lui - le
`REVOKE` est donc un non-evenement pour lui, verifie par execution.

**La seule alternative qui retire reellement le privilege est `REVOKE
... FROM PUBLIC`** - verifie par execution que cela retire bien
`EXECUTE` pour TOUS les roles simultanement, pas seulement
`etl_source_reader_role` :

```sql
REVOKE EXECUTE ON FUNCTION f() FROM PUBLIC;
-- Confirme : has_function_privilege devient FALSE pour etl_source_reader_role
-- ET pour tout autre role non apparente - aucune portee ciblee possible.
```

PostgreSQL n'a pas de mecanisme de "refus" par role (pas de `DENY`,
seulement `GRANT`/`REVOKE` sur le privilege lui-meme, detenu
collectivement par PUBLIC). **Il n'existe donc aucune action ciblee sur
`etl_source_reader_role` seul.** `REVOKE ... FROM PUBLIC` sur l'une de
ces 44 fonctions modifierait un droit PREEXISTANT et PARTAGE de la base
source - exactement le type de changement que ce dossier s'interdit
(meme principe que pour `powerbi_readonly`/`supabase_read_only_user`
ci-dessus) : cela peut casser un usage legitime existant (par exemple
`pgbouncer.get_auth`, vraisemblablement utilise par le pooler de
connexions lui-meme pour authentifier CHAQUE connexion a cette base -
une revocation naive casserait potentiellement toutes les connexions,
pas seulement celle de ce role). **Une telle revocation, meme limitee a
une seule fonction, releve d'une decision et d'une autorisation
distinctes du responsable de la base source - pas de ce dossier.**

**Mitigation reellement sous notre controle, en attendant cette
decision** (nuance a la baisse apres le rejeu reel : 10 fonctions
confirmees, pas 44, et aucune ne renvoie de donnees d'eleves - voir
Question 3) : le job ETL (`src/etl/source.ts`) n'appelle et n'appellera
JAMAIS aucune de ces fonctions - verifiable par lecture directe du
code, qui n'emet que les requetes `SELECT` ecrites explicitement contre
`notes_matieres`/`moyennes_semestrielles_officielles`/`dim_classes`.
Le risque reel n'est donc pas que CE PIPELINE expose des donnees - c'est
qu'**une fuite future des identifiants de `etl_source_reader_role`**
donnerait a quiconque les detient une capacite de gestion de cles
pgsodium non prevue. Le perimetre reellement exploitable aujourd'hui est
donc celui d'un scenario de compromission d'identifiants, pas celui du
fonctionnement normal de ce pipeline, et sa portee reelle (confirmee) ne
touche pas aux donnees d'eleves/enseignants.

### Question 3 - portee reelle du risque, classee sans rien executer

**REVISE apres le rejeu reel sur production (remplace le classement
initial, fait sur la liste de 44 non corrigee).** Le classement qui
suit porte sur les 10 fonctions reellement accessibles, confirmees par
execution sur la production - toujours par convention de nom et usage
standard documente de l'extension/du composant, PAS par lecture du
corps des fonctions (cette session n'a jamais eu acces a la
production).

**Retrait confirme par l'execution reelle, pas suppose** :
`dblink_connect_u` et `pgbouncer.get_auth` - les deux items que le
classement initial jugeait les plus graves (capacite de pivot vers une
autre base ; fuite potentielle de hash de mot de passe) - **ne sont pas
accessibles a `etl_source_reader_role`**. Aucune fonction de capacite de
pivot, aucune fonction d'infrastructure d'authentification, et aucune
des fonctions nommees evoquant des donnees d'eleves/enseignants
(`get_matrix_directeur`, `get_enseignant`, `get_comportement`,
`get_cohorte_matieres`, `get_excert`, `get_progression_*`,
`private.get_user_profil`) ne figure parmi les 10 reelles. Le
classement initial, construit sur un chiffre gonfle par un test non
corrige, est retire - il ne decrit pas le risque reel de ce role.

**Niveau 1 - gestion de cles et de masquage, pgsodium (capacite, pas une donnee d'eleve)**

- **`create_key`, `get_key_by_id`, `get_key_by_name`,
  `get_named_keys`** : gestion du magasin de cles de l'extension
  cryptographique `pgsodium` (liaison libsodium, utilisee par Supabase
  pour Vault/le chiffrement transparent de colonnes). Le nom indique une
  capacite de CREER ou d'ENUMERER des cles de chiffrement, pas un retour
  direct de donnees d'eleves - mais cette capacite n'est pas neutre :
  selon la signature exacte (non visible sans acces a la production),
  `get_key_by_id`/`get_key_by_name` pourraient renvoyer des METADONNEES
  de cle ou la cle elle-meme. **Point non tranchable sans la signature
  reelle - signale comme residuel, pas suppose sans consequence.**
- **`enable_security_label_trigger`/`disable_security_label_trigger`,
  `update_mask`, `mask_role`** : configuration des vues de masquage de
  colonnes de `pgsodium` (quel role voit la valeur dechiffree plutot que
  masquee). Capacite de MODIFIER qui voit des donnees dechiffrees
  ailleurs dans le schema, pas un retour direct de donnees ici non plus
  - residuel, meme reserve que ci-dessus sur la portee exacte sans les
  signatures.

**Niveau 2 - plomberie interne, aucune donnee**

- **`increment_schema_version`, `get_schema_version`** (extension
  `graphql`/`pg_graphql`) : compteurs de version du cache de schema
  GraphQL - metadonnees internes a cette extension, aucune donnee
  d'eleve, d'enseignant ni de cle. Le niveau le plus bas des dix,
  genuinement sans enjeu pour le perimetre A5.

**Conclusion de ce classement revise** : conforme a la lecture du
directeur de projet - **aucune des 10 fonctions reellement accessibles
ne renvoie de donnees d'eleves ou d'enseignants.** A signaler au
responsable de la base source (capacite de gestion de cles/masquage
accordee par heritage PUBLIC, pas par une decision explicite), mais pas
bloquant pour ce dossier.

## Pourquoi ce signalement

Ces constats depassent le perimetre d'EduTrack360 (qui ne demande, via le
document d'autorisation separe, qu'un acces en lecture seule, colonne par
colonne, sur un perimetre tres etroit). Ils exposent la base source a un
risque independamment de ce projet : toute application ou tout utilisateur
disposant deja d'un compte `authenticated` herite potentiellement d'un acces
en ecriture sur 348 droits de table, et d'une execution possible de 12
fonctions a privileges superutilisateur. Le service de metadonnees non
authentifie est, de plus, atteignable sans meme un compte applicatif.

## Ce que ce signalement ne demande pas

- Il ne demande pas de changement immediat lie au projet EduTrack360.
- Il ne remplace pas une revue de securite complete de la base source, qui
  releve du responsable de cette base.

---

*Prochaine etape : revue et envoi par le directeur de projet, au responsable
de la base source. Cette session n'envoie rien.*
