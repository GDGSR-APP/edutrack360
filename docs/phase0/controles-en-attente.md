# Controles de garde-fou en attente de demonstration reelle

Controles dont le MECANISME est en place (code, hook, config) mais dont le
comportement de BLOCAGE n'a jamais ete observe par execution reelle - a
distinguer d'un controle fonctionnel verifie. Visible pour la relecture
independante de la Phase 6.

| Controle | Mecanisme en place | Ce qui n'a pas ete demontre | Action requise |
|---|---|---|---|
| Blocage d'un commit contenant un secret (critere de validation de la Phase 0) | `.githooks/pre-commit` appelle `gitleaks protect --staged` et bloque le commit (exit 1) si un secret est detecte ; `.gitleaks.toml` configure. `gitleaks` 8.30.1 est desormais installe (WinGet). | **Diagnostique par execution (pas suppose)** : l'hypothese "`gitleaks protect` remplace par `gitleaks git` dans les versions recentes" a ete testee directement et REJETEE - les deux sous-commandes se comportent de maniere identique ici. La cause reelle, isolee en testant `gitleaks detect --no-git` sur un fichier isole, hors git, sans aucune configuration projet : le binaire installe via WinGet charge `github.com/wasilibs/go-re2` comme moteur de regex (visible en `-l debug` : "using github.com/wasilibs/go-re2 regex engine") au lieu du moteur regexp standard de Go. Ce moteur alternatif echoue a detecter une cle AWS canonique, textbook (`AKIAIOSFODNN7EXAMPLE`, l'exemple officiel de la documentation AWS) - aucune erreur, aucun avertissement, juste "no leaks found" sur un contenu qui aurait du etre detecte par la regle `aws-access-key` du jeu de regles par defaut. Reproduit 3 fois : via le hook (`protect --staged`), via `git --staged`, et via `detect --no-git` sur un fichier isole sans aucun lien avec git - memes resultats identiques dans les trois cas. **Le hook ne contourne donc RIEN volontairement - c'est la distribution WinGet du binaire gitleaks lui-meme qui ne detecte pas les secrets qu'il devrait detecter**, independamment de ce depot. Le crochet n'a pas ete modifie (instruction explicite du directeur de projet). | Installer gitleaks depuis une distribution utilisant le moteur de regex standard (binaire officiel GitHub Releases plutot que le paquet WinGet, ou verifier si une version plus recente de WinGet corrige ce choix de moteur) - decision du directeur de projet, pas de cette session. Une fois fait, rejouer le test avec une cle AWS textbook et confirmer la detection reelle avant de considerer ce controle comme demontre. |
| Authentification Google Workspace reelle (Phase 3) | `src/auth/google-oidc.ts` verifie emetteur/audience/expiration/signature/hd/email_verified ; matrice de refus complete (`tests/auth/google-oidc.test.js`, 12/12) | Jamais exerce contre un vrai compte Google Workspace ni un vrai tenant `hd`. Seul un faux fournisseur d'identite HTTP local (`tests/auth/fake-google-idp.js`) a servi de preuve, par construction - voir `docs/phase3/notes-phase3.md`. | A tester contre un vrai compte Google Workspace du reseau (identifiants de test reels, jamais commites) avant toute mise en situation reelle - Phase 8 ou plus tard. |
| Comportement SameSite des cookies de session/login (Phase 3) | `src/auth/session.ts` : cookie de session `sameSite=strict`, cookie de flux de login `sameSite=lax` - raisonnement documente sur la redirection cross-site depuis Google | Jamais verifie dans un navigateur reel : aucune route HTTP n'existe encore (framework non choisi, cablage reporte a la Phase 8). Le raisonnement est correct en theorie mais non observe par execution. | A verifier explicitement dans un navigateur reel des que les routes de login/callback existent (Phase 8), avant de considerer le login termine. |
| Approbation de l'Option A - administration des grants (ADR 0002, Phase 4) - INCIDENT CLOS SUR LE FOND, FAIT CONSERVE POUR RELECTURE | Code en place et fonctionnel (`grant_unit_access`/`revoke_unit_access`/`list_user_unit_grants`, role `grants_admin_owner`) ; initialement, l'outil `AskUserQuestion` avait retourne un resultat attribue au directeur de projet, formule en chat comme une approbation ferme ("Vous avez choisi l'option A") | Le directeur de projet a conteste cette attribution, n'ayant retrouve ni la question ni sa reponse - erreur signalee comme plus grave qu'une erreur d'architecture : un agent qui attribue une approbation non donnee retire au directeur de projet la possibilite de la contester. Le directeur de projet a ENSUITE confirme l'Option A sur le fond par un message de chat explicite et verifiable (cite dans `docs/architecture/adr-0002-administration-des-grants.md`, section "Confirmation explicite"), en precisant lui-meme : "Cette confirmation [...] ne rétablit pas l'attribution antérieure : au moment où tu l'as construite, elle n'était pas approuvée." Les deux faits sont distincts et aucun n'efface l'autre. | Aucune - les deux faits (construit sans approbation, puis confirme sur le fond) sont desormais consignes de maniere permanente dans l'ADR 0002 pour que la relecture independante de la Phase 6 les voie tous les deux. |
| **La "relecture independante n°1" de la Phase 6 n'est PAS independante** | Un rapport complet existe (`docs/phase6/rapport-relecture-phase6.md`), produit par un sous-agent de revue de securite (`ecc:security-reviewer`) lance sans memoire de la conversation de developpement, en lecture seule, ayant effectivement lu le code et les tests reels (pas seulement la documentation) et trouve des ecarts reels (notamment : la suite de tests n'est jamais executee par la CI). | Faute d'acces a un modele d'une autre famille au moment de cette Phase 6, la relecture a ete effectuee par un agent de la MEME famille de modeles que celle ayant ecrit le code - l'auteur relit son propre travail. Ce n'est pas une nuance mineure : un biais partage entre l'auteur et le relecteur (angles morts communs a la famille de modeles, conventions de raisonnement similaires) ne peut pas etre exclu, quelle que soit la rigueur du sous-agent pris isolement. | Une relecture reellement independante - par un modele d'une autre famille, ou par un humain qualifie en securite - reste a faire avant toute donnee reelle d'eleve. Ne pas considerer le rapport de Phase 6 comme suffisant pour cette seule raison, independamment de sa qualite propre. |
| CI branchee sur `tests/deny/*`/`tests/auth/*` - **DEMONTRE, controle retire de cette table** | `.github/workflows/ci.yml`, job `deny-and-auth-tests` | Historique conserve pour memoire : ce controle a ete bloque plusieurs tours de suite par un verrou de facturation au niveau du compte GitHub d'origine ("account is locked due to a billing issue"), confirme sans cause visible sur la page de facturation (GitHub Free, consommation nulle). Resolu par le deplacement du depot vers un autre compte/organisation (`GDGSR-APP/edutrack360`, public) - decision du directeur de projet, pas de cette session, pas une correction technique de ce depot. **Demontre ensuite par execution reelle** : push normal -> succes reel (33s, 91 tests executes) ; branche avec regression deliberee (controle `hd` neutralise dans `src/auth/google-oidc.ts`) -> echec reel observe (`tests/auth/google-oidc.test.js:169` et `:190`, "promise resolved... instead of rejecting", + echec secondaire du typecheck sur le retrecissement de type de `claims`) ; branche supprimee cote distant. | Aucune - demontre. Reste neanmoins a reconnecter ce depot a un compte dont la continuite est assuree (le deplacement d'organisation n'est pas, en soi, une garantie de stabilite a long terme) - decision du directeur de projet. |
| **Deux acces de lecture etendue preexistants sur la base source** (`powerbi_readonly`, `supabase_read_only_user` membre de `pg_read_all_data`) - trouves par le directeur de projet lors des pre-controles du jour 1 (26/11/2026) | Aucun - constat brut, consigne dans `docs/phase0/signalement-etat-source.md` (section du 26/11/2026). Ni l'un ni l'autre n'est touche par `etl_source_reader_role` ni par ce dossier. | Ces deux acces n'ont jamais ete assainis. Ils relativisent la minimisation colonne par colonne faite pour `etl_source_reader_role` - un role neuf est decoupe finement pendant que deux anciens lisent toute la base, y compris les donnees d'eleves. `powerbi_readonly` date d'un projet arrete depuis octobre 2026. | Assainissement (revocation ou restriction) de ces deux acces, par le responsable de la base source - **condition a part entiere avant toute mise a disposition de donnees reelles a un utilisateur** du module notes, pas seulement une observation de securite generale sur la source. Decision et execution hors de cette session. |
| 44 fonctions `SECURITY DEFINER` apparentes - **RESOLU PAR REJEU REEL, controle retire de cette table** | `004-post-check.sql` (controle 6) corrige pour separer heritage PUBLIC (ou `proacl` `NULL` par defaut) d'octroi NOMME au role - les deux etaient confondus dans la version qui a tourne le jour 2. Historique conserve pour memoire : le premier passage rapportait 44 fonctions, chiffre gonfle par cette confusion. **Rejoue reellement sur la production par le directeur de projet apres correction** : sur les 44, seules **10** ont EXECUTE visible pour `etl_source_reader_role` (toutes par heritage PUBLIC, zero octroi nomme) - 7 fonctions `pgsodium` (gestion de cles/masquage) et 2 fonctions `graphql` (version de schema). `dblink_connect_u` et `pgbouncer.get_auth` confirmes NON accessibles - pas de contradiction avec le releve du 26/11. Classement par risque revise dans `docs/phase0/signalement-etat-source.md`, section du 27/11/2026 : aucune des 10 ne renvoie de donnees d'eleves ou d'enseignants. | Aucune - demontre par execution reelle en production. A signaler au responsable de la base source (gestion de cles/masquage accordee par heritage PUBLIC, non par decision explicite), mais non bloquant pour ce dossier. |
| Test de connectivite negatif entre reseaux Docker (porte de la Phase 0) | Cahier des charges dans `docs/architecture/topologie-reseau.md` - revise le 27/11/2026 (base applicative separee du portail), puis le 01/12/2026 (changement de conception : **quatre reseaux**, le store de pseudonymisation sur son propre reseau interne `reseau-store` pour lui retirer toute sortie, voir ADR 0003). Noms Docker sur GDServer : `edutrack_portail_net`, `edutrack_app_net` (interne), `edutrack_etl_net`, `edutrack_store_net` (interne). Batterie de **8 tests**, chacun avec un temoin positif et l'etat ou il s'execute (hors run / pendant un run), jouee en deux phases : **phase A** avant deploiement, 11 executions contre des doublures ; **phase B** contre les conteneurs reels, 12 executions plus un inventaire. Le test 2 (portail -> source) est **non conforme par conception**, risque residuel assume avec controles compensatoires (topologie, section dediee). | Jamais execute - aucun des quatre reseaux Docker n'existe encore reellement, cette session n'a pas d'acces a GDServer. Commandes dans `infra/reseaux-docker/etape-1-reseaux-et-tests.md`, resume dans `docs/phase7/dossier-premier-chargement-reel.md`, section 2. | Le directeur de projet cree les quatre reseaux sur GDServer, execute la phase A puis la phase B, et archive le resultat brut de chacune (reussite ou echec) avant le premier chargement reel. |

## Decisions metier en attente (aucune regle n'existe - ne pas en inventer)

### Eleve present dans deux unites : quel directeur le voit, et sur quelles notes ?

Mis au jour le 03/12/2026 par le cas limite « transfert entre unites » du
generateur de donnees fictives (`docs/dev/generateur-donnees-fictives.md`) :
un meme `student_code` avec des notes en S1 dans l'unite A et en S2 dans
l'unite B.

**Ce que le systeme fait aujourd'hui (fait mecanique, pas une decision)** :

- Le store de pseudonymisation associe un `code_massar` a un seul
  `student_code` pour tout le reseau (`student_code_mapping`, cle primaire
  `code_massar`) : un eleve present dans deux unites a donc **le meme code**
  dans les deux, des le chargement ETL. Ce n'est pas un artefact du
  generateur.
- La RLS filtre par `unit_id` de la ligne (`unit_isolation_select`). Chaque
  directeur voit donc uniquement les lignes de SON unite : l'unite A voit le
  S1, l'unite B voit le S2, **personne ne voit l'annee complete**. Aucune
  regle n'a ete choisie pour cela ; c'est la consequence de l'isolation par
  unite.
- La cle naturelle d'unicite (eleve x classe x matiere x periode x annee)
  n'est pas en conflit : les deux jeux de lignes coexistent.

**Questions ouvertes - decision du directeur de projet, rien n'est implemente** :

1. Quel(s) directeur(s) voit(voient) cet eleve : celui de l'unite d'origine,
   celui de l'unite d'accueil, ou les deux ?
2. Sur quelles notes : seulement celles obtenues dans sa propre unite
   (comportement actuel), ou aussi celles de l'autre unite ?
3. Comment traiter les moyennes et la classe de l'eleve, calculees sur une
   annee morcelee entre deux unites (lien avec les arbitrages I4, I7 et la
   cascade, deja en attente) ?
4. Le meme cas existe-t-il dans le reseau reel (transferts entre ecoles du
   reseau en cours d'annee) ? A mesurer en lecture seule sur la source avant
   de trancher ; ne pas le supposer.

**Action requise** : decision du directeur de projet. Tant qu'elle n'est pas
rendue, le module A v0 ne doit afficher aucune vue « eleve » inter-unites et
doit laisser le comportement par unite tel quel.

### Trois (en fait quatre) orthographes d'une meme unite : l'import du canevas serait mis en quarantaine

Souleve par le directeur de projet le 03/12/2026. Pour la meme unite :

| Ou | Orthographe (exemple Laayoune primaire) |
|---|---|
| Canevas envoye aux directeurs | `ECOLE LAAYOUNE_PRIMAIRE` (donnee par le directeur de projet ; seules Laayoune et El Jadida sont confirmees) |
| Source `dim_classes.etablissement` | `ECOLE_LAAYOUNE_PRIMAIRE` |
| Source `dim_etablissement.code_etablissement` | `ÉCOLE LAAYOUNE_PRIMAIRE` (avec accent ; `LYCÉE` accentue) |
| Code applicatif `units.code` | `LAAYOUNE-PRIMAIRE` |

`source_unit_mappings` (propriete de `etl_loader_owner`, `source_unit_code UNIQUE`, lue par les
fonctions de chargement) ne couvre que la source -> applicatif. Rien ne couvre le canevas :
**toutes les lignes des fichiers de directeurs seraient mises en quarantaine.** Le generateur de
dev ne le reproduit pas : il ecrit le code applicatif dans la colonne unite.

**Proposition (non implementee ; `source_unit_mappings` n'est PAS elargie)** :

1. **Table propre au module A**, `import_unit_aliases (alias_key text UNIQUE, unit_id uuid)`,
   creee par la migration du module A, jamais accessible a l'ETL. Donnee explicite : une ligne
   par orthographe reconnue, jamais une deduction.
2. **Normalisation purement typographique** avant recherche : majuscules, accents retires,
   espaces/soulignes/tirets en un seul separateur. `ECOLE LAAYOUNE_PRIMAIRE`, `ÉCOLE
   LAAYOUNE_PRIMAIRE`, `ecole  laayoune_primaire` donnent la meme cle : une ligne couvre la
   famille. Elle ne rapproche PAS `ELJADIDA` de `EL_JADIDA` : celui-ci demande sa ligne explicite.
3. **Aucune correspondance approchee.** Un libelle absent de la table est mis en quarantaine
   avec le motif `unite_inconnue`, visible de l'importeur, jamais devine.
4. **Resolution dans le perimetre de l'importeur.** Un libelle qui designe une unite hors de son
   perimetre est refuse avec le MEME message qu'un libelle inconnu (sans confirmer que l'unite
   existe) : un directeur ne peut pas importer pour une autre unite ni sonder le reseau.
5. **Quarantaine propre a l'import** (distincte de `load_quarantine`, qui appartient a l'ETL).
6. **Controles automatiques** : chaque unite a au moins un alias canevas ; la normalisation est
   idempotente et sans collision sur les 13 ; un libelle inconnu et un libelle hors perimetre
   donnent la quarantaine ; le generateur de dev ecrit l'orthographe du canevas (plus le code
   applicatif) et inclut des variantes deliberees (accent, casse, doubles espaces, unite inconnue).

Alternatives ecartees : elargir `source_unit_mappings` (appartient a l'ETL, purge/semantique
propres) ; normalisation seule sans table (devine, echoue sur `ELJADIDA`) ; deduire l'unite du
perimetre du directeur (faux des qu'il en a deux). **Complement** pour la prochaine campagne :
generer le canevas depuis l'application, avec une colonne unite validee par liste issue de
`units`, ce qui supprime le probleme a la source (ne corrige pas les canevas deja envoyes).

**Ce qu'il faut du directeur de projet avant d'ecrire l'import** : l'orthographe EXACTE de la
colonne unite dans le canevas pour les 13 unites (accent sur `LYCÉE` ? `ELJADIDA` colle ?), et si
une ligne ou l'en-tete du fichier porte l'unite.

**Statut (03/12/2026) : proposition VALIDEE par le directeur de projet, mise en oeuvre.**
Valeurs exactes du canevas fournies : `ECOLE <VILLE>_<CYCLE>`, sans accent (volontaire, ce sont des
codes), `ELJADIDA` en un mot, unite PAR LIGNE en colonne 2 (pas dans l'en-tete), un seul
etablissement par fichier. La colonne est une liste deroulante liee a l'onglet Listes : le mode de
defaillance reel est le **fichier reconstruit** (valeurs collees depuis un autre classeur, lignes
hors zone validee, fichier refait a la main), pas la saisie libre.

- Migration `20261203000018_import_unit_aliases.cjs` : `import_unit_aliases` (RLS forcee, aucun
  GRANT a app_role/etl), `normalize_unit_label` (interne), `resolve_import_unit` (SECURITY
  DEFINER, seule fonction exposee a app_role). `source_unit_mappings` n'est ni lue ni ecrite.
- Amorcage `infra/seeds/import-unit-aliases.sql` : 13 unites x 3 orthographes (canevas,
  dim_classes, dim_etablissement), 39 lignes explicites, idempotent, echoue si une unite manque.
  A jouer apres l'insertion des 13 unites (aucun jeu de donnees dans la migration).
- Regle 4 : hors perimetre == inconnu == `NULL`, y compris quand le contexte de perimetre est
  invalide (le perimetre est lu AVANT toute recherche, donc meme erreur pour tout libelle).
- Tests : `tests/deny/import-unit-aliases.test.js` (48), centres sur le fichier reconstruit.
- A faire avec l'import : la quarantaine propre a l'import (motif `unite_inconnue`) et le
  generateur de dev qui ecrit l'orthographe du canevas. Cible : canevas genere depuis l'application.


### Etape 4 - import du canevas d'affectations : decisions du directeur de projet (03/12/2026)

1. **Role : table de roles, distincte du perimetre.** Un directeur a 13 unites n'est pas un
   administrateur : le CDC separe role et perimetre. L'administrateur fonctionnel central a le role ET
   les 13 unites.
2. **Tout ou rien.** Une seule ligne en quarantaine et rien n'est applique : les directeurs renvoient le
   fichier complet corrige, un import partiel obligerait a reconcilier ensuite.
3. **Regle 4 implementee sans cas particulier** (hors perimetre == inconnu), meme si elle ne se declenche
   jamais pour l'administrateur central : pour le jour ou un directeur importera son propre fichier.
4. **En-tete reel** : `annee_scolaire;code_etablissement;matricule_enseignant;nom;prenom;discipline;niveau;code_classe;date_debut;date_fin`.
   Cle naturelle : matricule_enseignant + code_classe + discipline + annee_scolaire (matricule = ENSEIGNANT).
5. **Motifs de quarantaine (minimum)** : `unite_inconnue`, `matricule_vide`, `discipline_non_reconnue`,
   `classe_inexistante`, `niveau_incoherent_avec_le_cycle`, `dates_incoherentes`, `ligne_incomplete`,
   `doublon_dans_le_fichier`. Principe : chaque motif doit etre corrigeable par le directeur sans deviner.
6. **Pas de regle pour un fichier a plusieurs unites** : le controle de perimetre suffit. « Un
   etablissement par fichier » est une consigne aux directeurs, pas un invariant technique.

**Enseignants : option A retenue (03/12/2026).** Le referentiel officiel (matricule, nom, prenom, emploi, discipline,
code discipline, site, cycle) est charge d'abord ; l'import ne cree JAMAIS d'enseignant (l'option B aurait
fabrique une source de verite parallele, et une faute de matricule aurait cree un enseignant fantome).
- Nouveau motif `matricule_inconnu`. Message impose : « matricule absent du referentiel enseignants, faire
  mettre a jour le referentiel avant de relancer ».
- L'administrateur central doit pouvoir voir la table entiere des enseignants (c'est lui qui la tient) ; un
  enseignant sans affectation reste invisible des vues de perimetre. A prevoir : vue/fonction reservee au role.
- Le referentiel contient de vrais noms : donnee de production. En dev, un referentiel FICTIF est genere.

**Le canevas est un classeur .xlsx** (onglets Consignes/Affectations/Listes ; en-tete ligne 3 ; aide ligne 4 ;
exemples lignes 5-7 ; donnees ligne 8 ; listes deroulantes ; vraies dates ; `date_fin` vide = fin d'annee ;
annee = 2026-2027 seulement ; disciplines = Francais, Arabe, Mathematiques ; niveaux 4AP..2BAC). L'import le lit
directement.

**A TRANCHER pour l'import (les classeurs generes les couvrent, `motif_vise` = `a_decider`)** :
1. Lignes d'exemple non supprimees : IGNOREES silencieusement, ignorees avec mention au rapport, ou en
   quarantaine ? Proposition : reconnaitre les trois lignes d'exemple EXACTES (toutes les cellules identiques)
   et les ignorer en le disant ; toute ligne partiellement modifiee est une donnee.
2. Lignes d'exemple SUPPRIMEES (et non videes) : les donnees ne commencent plus ligne 8. Proposition : ne pas
   figer la ligne 8 ; retrouver l'en-tete par son contenu, ignorer la ligne d'aide, lire jusqu'a la fin.
3. Dates collees comme TEXTE : les accepter (JJ/MM/AAAA, AAAA-MM-JJ) ou les mettre en quarantaine ?
4. Annee hors liste (2025-2026) : motif propose `annee_scolaire_inconnue` (absent de la liste du directeur).
5. Onglet ou en-tete renomme : fichier entier rejete (structure invalide), pas ligne par ligne.
6. Lignes vides intercalees : ignorees.
7. Les autres disciplines du cycle (Physique-chimie, SVT...) n'ont pas d'affectation : la liste fermee a trois
   valeurs est-elle complete ?

**Points « a trancher » : RESOLUS par le directeur de projet (04/12/2026)** :
1. Lignes d'exemple non supprimees : ignorees UNIQUEMENT si toutes les cellules sont identiques aux exemples ;
   le rapport affiche « 3 lignes d'exemple ignorees » ; une ligne partiellement modifiee est une donnee.
2. En-tete retrouve par son contenu, jamais par la position ; la ligne d'aide est sautee si elle ne s'analyse
   pas comme une donnee (pas parce qu'elle suit l'en-tete).
3. Dates collees en texte : acceptees en JJ/MM/AAAA et AAAA-MM-JJ ; le rapport dit « N dates lues comme texte ».
4. `annee_scolaire_inconnue` : conserve, au niveau de la ligne.
5. Onglet ou en-tete renomme : rejet du fichier entier.
6. Lignes vides : ignorees. 7. Liste fermee a trois disciplines : conservee pour l'instant (a rouvrir si besoin).
- Lecteur de production : PAS exceljs (dev seulement) ; limites de taille, protection XXE, aucune formule evaluee :
  a choisir a l'etape de l'import cote application.
- Le CSV provisoire du referentiel n'est PAS fige : le directeur fournira l'en-tete reel de la liste officielle ;
  le format est isole dans `src/referentiel/adaptateur.ts` (la fonction SQL ne voit que des cles normalisees).
- Textes reels du canevas integres au generateur (titre, consigne, en-tetes de l'onglet Listes, cellules bleues
  = liste deroulante, jaunes = saisie libre). Reste invente : le texte de l'onglet Consignes et les aides ligne 4.

### Couche base de donnees de l'etape 4 : migration 19 (04/12/2026)

`user_roles` + `role_audit_log`, `teachers` (referentiel), `teacher_assignments` (RLS forcee, cle naturelle
UNIQUE), `import_closed_values`, `assignment_import_log` (append-only), vues `v_my_roles`, `v_teachers`,
`v_teacher_assignments`, fonctions `preview_assignment_import`, `apply_assignment_import`,
`load_teacher_referentiel` (seules accordees a app_role ; chacune controle le role elle-meme).

Choix soumis au directeur de projet : voir « Arbitrages du 04/12/2026 » ci-dessous (tous tranches).
- Piege decouvert : le droit EXECUTE d'une fonction est verifie pour l'APPELANT, pas pour le proprietaire d'une
  vue ; `v_teachers` inline donc le test de role au lieu d'exposer `app_is_central_admin()`.

### Arbitrages du directeur de projet sur la couche base de donnees (04/12/2026)

1. **Proprietaire des fonctions de roles** : `roles_admin_owner` dedie, perimetre minimal, avec meta-test
   (`meta-roles-admin-owner-perimeter`) et ADR 0004. Sans BYPASSRLS (policies explicites) ; `edutrack_schema_owner`
   en est membre en `INHERIT FALSE`. A trouver en route : avec l'heritage par defaut, le schema owner pouvait ecrire
   dans `user_roles` directement par les policies du role ; le test l'a revele.
2. **Cycle des unites** : colonne `units.cycle`, peuplee explicitement pour les treize unites par la migration,
   plus aucune deduction depuis le code. Une unite sans cycle declenche le motif `cycle_unite_non_renseigne`
   (l'import ne devine pas ; ce n'est pas une erreur du fichier mais de l'administration).
3. **Nom compare au referentiel** : AVERTISSEMENT (jamais un rejet) `nom_different_du_referentiel`, plus
   `nom_non_renseigne` quand le nom ou le prenom est vide (aucun signal de verification possible). Comparaison
   insensible a la casse et aux accents. Le rapport ne reproduit aucun nom. A l'ecran : les avertissements doivent
   etre affiches AVANT le bouton d'application.
4. **Niveau / classe** : motif `niveau_incoherent_avec_la_classe`, en plus de la coherence niveau/cycle. Hypothese a
   verifier avant la production : `levels.code` doit valoir le code de niveau du canevas (4AP, 5AP, 6AP, 1AC, 2AC,
   3AC, TC, 1BAC, 2BAC) ; si les niveaux issus de la source portent d'autres codes, TOUTES les lignes tomberont en
   quarantaine (bruyamment, pas en silence).
5. **Departs** : un enseignant est desactive avec une date de fin (`teachers.date_fin`, fonction
   `set_teacher_end_date`, reversible avec NULL, journal `teacher_status_log` append-only), jamais supprime :
   trigger qui refuse DELETE et TRUNCATE, y compris pour le superutilisateur. Ses affectations restent rattachees ;
   le rechargement du referentiel ne le reactive pas. Avertissement non bloquant `enseignant_desactive` quand une
   affectation commence apres la date de fin (REGLE NON DEMANDEE, ajoutee comme simple signal : a confirmer ou retirer).
6. Consignes et ligne d'aide : textes inventes conserves avec leur marquage ; l'analyseur les saute.
7. En attente : l'en-tete reel de la liste officielle des enseignants (l'adaptateur reste en place).

### Decisions du 04/12/2026 (tour 13) : lecteur .xlsx

- **Formules** : jamais evaluees ; la valeur en cache est lue telle quelle ; un fichier contenant des formules n'est pas
  rejete (aucune bibliotheque ne les evalue, une valeur en cache mensongere est indiscernable d'une valeur fausse
  saisie, et le danger reel est a la sortie). **Neutralisation a l'export** (`neutralisation.ts`) : tout texte commencant
  par =, +, - ou @ recoit une apostrophe en tete. Extension minimale (a confirmer) : tabulation / retour chariot en tete et
  blancs ou caracteres invisibles avant le signe. Aucun export n'existe encore : tout futur export DOIT passer par ce module.
- **Bibliotheque** : `read-excel-file` 9.3.20 (exacte), pas SheetJS : sur npm (notifications de vulnerabilite pour un
  mainteneur seul), la plus recemment maintenue, seule a conserver les numeros de ligne Excel (attribut `r` de chaque
  `<row>`). `exceljs` reste dev-only (generateur).
- **Garde amont** (`garde-archive.ts`) sur le repertoire central du zip, sans decompresser : taille du fichier (5 Mo),
  entrees (200), taille decompressee totale (50 Mo) et par entree (30 Mo), ratio (200:1 au-dela de 1 Mo), chiffrement,
  methode, zip64, noms douteux/dupliques, coherence en-tetes locaux, chevauchement. Valeurs a ajuster si un vrai canevas
  les approche (un canevas genere pese bien en dessous : test).
- **Lecteur** (`lecteur.ts`) : `worker_thread` avec `resourceLimits` (192 Mo) et delai (15 s), lecture bornee a l'onglet
  `Affectations` par son nom. Limite assumee : la garde ne voit pas un flux qui ment sur sa taille ; le worker est le
  second rideau (teste avec une bombe menteuse de 300 Mo).
- Hypothese acceptee : `levels.code` = codes de niveau du canevas (echec bruyant de toutes les lignes sinon).
  Avertissement `enseignant_desactive` conserve.
- **Numerotation** : si un `<row>` (ou une `<c>`) de l'onglet n'a pas d'attribut `r`, le fichier est REFUSE
  (`numerotation_lignes_absente` / `numerotation_cellules_absente`) : un numero de ligne faux enverrait le directeur
  corriger la mauvaise ligne. Le controle vit dans le worker (il faut decompresser la feuille ; la garde amont ne le peut pas).
- **Limite de lignes** : autorite = `analyze_assignment_import` (> 20000 lignes de donnees). `MAX_LIGNES` (canevas.ts) en est
  le miroir ; un test lit la migration et echoue en cas de derive. Le worker plafonne l'onglet a MAX_LIGNES + 1000 (garde-fou memoire).
- **Heritage du schema owner** : corrige pour les quatre proprietaires d'administration ; meta-test generique
  `meta-schema-owner-no-inheritance` (voir ADR 0004).
- **Rapport** : un REFUS DE FICHIER (garde, onglet, en-tete, numerotation, delai...) et une LIGNE EN QUARANTAINE
  appellent deux actions differentes du directeur et doivent etre presentes de facon visuellement distincte.

### Validation du 04/12/2026 (ecran /admin/import) : trois points

- **Instance unique** (correction du directeur : ce n'est PAS une protection de securite, la securite tient sous replication ; c'est la
  disponibilite qui se degrade, visiblement) : le portail refuse de demarrer sans `PORTAIL_INSTANCES=1` (et si WEB_CONCURRENCY > 1, instance pm2 > 0, worker cluster).
  Le stockage des jetons en base reste la vraie solution le jour ou la replication est voulue. Voir `docs/architecture/deploiement-portail.md`.
- **Dette** : « l'administration n'a pas d'interface » (motif inscrit une fois dans `docs/dev/generateur-donnees-fictives.md`, « Dette consignee ») ;
  trois scripts : `rattacher-compte.sh`, `donner-role-admin.sh`, `charger-referentiel.sh`.
- **BODY_SIZE_LIMIT** : a regler a 5 Mo au deploiement (aligner l'adaptateur sur la garde) ; tant que ce n'est pas fait, un fichier > 512 Ko est
  rejete par l'adaptateur avec une erreur generique avant la garde. Dossier de deploiement : `docs/architecture/deploiement-portail.md`.
- **Prochaine etape (en attente des arbitrages du directeur de projet)** : formulaire de saisie d'observation, perimetre v0 (contexte, onze mesures
  brutes, treize niveaux, faits observes ; score et classe PROVISOIRES, sans suite declenchee). Non commence.

## Observation (04/12/2026) : couche de calcul

Référentiel GDGSR extrait en données, versionné en base (immuable), moteur pur testé contre les cas de contrôle ; cas de démonstration dans le générateur. Choix et points non arbitrés : `docs/referentiel/arbitrages-observation.md`. Écran de saisie `/observation` (tablette) livré le 04/12 : lecture seule (référentiel et affectations lus en base), brouillon conservé dans la tablette (localStorage), AUCUNE persistance serveur. À décider : persistance des observations (périmètre, qui voit quoi, immuabilité) ; liste des six compteurs (déduits du lexique : erreurs de contenu, vérifications, rétroactions, ajustements, interruptions de discipline, questions de haut niveau) ; cadence des relevés d'engagement (rappels à 25/50/75 % de la durée prévue, hypothèse) ; rappel des mesures affiché globalement (le rattachement mesure-indicateur n'est pas dans le référentiel).
