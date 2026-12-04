# ADR 0004 - Administration des roles applicatifs : un proprietaire dedie, sans BYPASSRLS

**Statut** : Accepte (decision du directeur de projet, 04/12/2026). Meme motif que l'ADR 0002 (`grants_admin_owner`),
avec une difference deliberee : pas de BYPASSRLS.

## Contexte

Le module A distingue le ROLE du PERIMETRE : l'administrateur fonctionnel central a le role
`admin_fonctionnel_central` (table `user_roles`) ET les treize unites. Les fonctions d'import ne s'executent que
pour ce role. Il faut donc des fonctions qui accordent et retirent un role (`grant_user_role`, `revoke_user_role`).

## Decision

Ces deux fonctions appartiennent a un role dedie, `roles_admin_owner`, de perimetre minimal :

- NOLOGIN, **sans BYPASSRLS**, sans aucun attribut dangereux ;
- possede exactement ces deux fonctions, aucune table ni vue ;
- SELECT/INSERT/DELETE sur `user_roles`, INSERT sur `role_audit_log`, rien d'autre ;
- ses droits sur les lignes passent par des **policies explicites** (`roles_admin_insert`, `roles_admin_delete`,
  `owner_append_only`) et par la clause de lecture de `roles_select` ;
- `edutrack_schema_owner` en est membre avec `INHERIT FALSE` : l'appartenance suffit pour `ALTER FUNCTION ... OWNER TO`,
  mais il n'en recoit ni les droits ni les policies. Un `INSERT` direct dans `user_roles` par le schema owner est
  donc refuse par la RLS (teste).

## Pourquoi pas `edutrack_schema_owner`

Il peut supprimer une table ; une fonction `SECURITY DEFINER` qui lui appartient s'execute avec ce pouvoir. Une faille
dans une fonction d'administration des roles deviendrait une faille de destruction de schema. Avec
`roles_admin_owner`, le pire qu'une telle faille permet est d'ecrire dans deux tables.

## Pourquoi pas `grants_admin_owner`

Il a BYPASSRLS et son perimetre est fige par un meta-test : y ajouter l'administration des roles elargirait un role
deja puissant pour un autre usage. Un role par besoin.

## Pourquoi sans BYPASSRLS

`user_roles` est lisible par son titulaire seulement (`app_current_user_id()`), et revoquer exige de voir la ligne.
Plutot que de contourner la RLS (comme `grants_admin_owner`, que `users` self_only imposait), on nomme le role dans
la policy. Consequence : `roles_admin_owner` n'entre PAS dans `meta-bypassrls-roles` (le nombre de roles BYPASSRLS ne
croit pas) ; un test verifie au contraire qu'il n'a pas cet attribut.

## Garde-fous

`tests/deny/meta-roles-admin-owner-perimeter.test.js` : detection par le catalogue (fonctions possedees, droits de
table, policies, appartenances, attributs, droits de schema), avec temoins montres en echec puis annules (fonction en
plus, droit en plus, BYPASSRLS ajoute). Creation du role : `infra/bootstrap-roles.sql`.

## Limite connue (non traitee ici)

`edutrack_schema_owner` reste capable de DDL (creer une policy, `SET ROLE roles_admin_owner`) : cette separation
reduit l'impact d'une faille de fonction, elle ne protege pas contre un schema owner malveillant. Corrige le 04/12/2026 : `edutrack_schema_owner` etait membre HERITANT de `grants_admin_owner` (meme defaut
que pour `roles_admin_owner`) ; il l'est desormais en `INHERIT FALSE`, verifie par `meta-grants-admin-owner-perimeter`.
Corrige aussi pour `auth_bootstrap_owner` et `etl_loader_owner` (04/12/2026). Comme le defaut est apparu quatre fois,
`meta-schema-owner-no-inheritance` l'interdit de facon GENERIQUE (catalogue, aucun proprietaire nomme) : le cinquieme
proprietaire sera couvert sans y penser ; un role temoin qui herite prouve que le test l'attrape.
