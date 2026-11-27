# EduTrack360

Plateforme pour un reseau de 13 unites ecole-cycle privees au Maroc
(Benguerir, Safi et Youssoufia avec primaire/college/lycee ; Khouribga
avec college/lycee ; El Jadida et Laayoune avec le primaire seul). Base
applicative
PostgreSQL alimentee en lecture seule depuis une Supabase de production
existante, jamais modifiee par l'application. Portail pour directeurs
d'unite et direction generale. Premier livrable : le socle (identites,
perimetres, referentiels) et le module notes en lecture seule.

**Statut : Phase 7 en cours.** Lecture depuis la source : jour 1 execute
en production (26/11/2026, `etl_source_reader_role` cree, conforme),
jour 2 prevu le 27/11/2026. Volet applicatif (store de pseudonymisation,
quarantaine, structure de chargement) construit et verifie localement -
voir `docs/phase7/`. **Phase 6 - relecture de securite effectuee mais
PAS independante** (meme famille de modeles que l'auteur du code, faute
d'acces a un autre modele - voir `docs/phase6/rapport-relecture-phase6.md`
et `docs/phase0/controles-en-attente.md`). Une relecture reellement
independante reste requise avant toute donnee reelle. Phases 0-5
terminees et documentees (`docs/phase0/` a `docs/phase5/`).

## Documentation

- [`docs/plan/plan-v2-edutrack360.md`](docs/plan/plan-v2-edutrack360.md) -
  plan approuve, version durable.
- [`docs/architecture/topologie-reseau.md`](docs/architecture/topologie-reseau.md) -
  isolation reseau Docker, role de l'ETL.
- [`docs/architecture/authentification-google.md`](docs/architecture/authentification-google.md) -
  verification du domaine via la revendication `hd`.
- [`docs/architecture/signal-accompagnement-et-fraicheur.md`](docs/architecture/signal-accompagnement-et-fraicheur.md) -
  seuils non codes en dur, date de fraicheur obligatoire.
- [`docs/architecture/adr-0001-resolution-identite-premier-login.md`](docs/architecture/adr-0001-resolution-identite-premier-login.md) -
  la decision approuvee (fonction possedee par edutrack_schema_owner)
  s'est revelee impossible par execution ; ce qui la remplace et pourquoi.
- [`docs/architecture/adr-0002-administration-des-grants.md`](docs/architecture/adr-0002-administration-des-grants.md) -
  meme cause mecanique que l'ADR 0001 ; grant_unit_access/revoke_unit_access,
  avec journal d'audit append-only (grant_audit_log). Confirme sur le fond
  par le directeur de projet - l'attribution initiale non verifiee reste
  consignee separement (section "Confirmation explicite").
- [`docs/phase0/journal-questions-juridiques.md`](docs/phase0/journal-questions-juridiques.md) -
  questions loi 09-08 ouvertes, bloquent la production, pas le developpement.
- [`docs/phase0/autorisation-etl-source-lecture.md`](docs/phase0/autorisation-etl-source-lecture.md) -
  **brouillon**, non envoye.
- [`docs/phase0/signalement-etat-source.md`](docs/phase0/signalement-etat-source.md) -
  **brouillon**, non envoye.
- [`docs/phase0/controles-en-attente.md`](docs/phase0/controles-en-attente.md) -
  blocage de commit par gitleaks jamais declenche reellement (gitleaks non
  installe) - controle en attente, pas invente comme demontre.
- [`docs/phase1/notes-phase1.md`](docs/phase1/notes-phase1.md) - ecart de
  sequence TDD signale pour la relecture Phase 6, non corrige retroactivement.
- [`docs/phase2/notes-phase2.md`](docs/phase2/notes-phase2.md) - repli
  TypeScript 5.x verifie, vues DEFINER-style (pas security_invoker, trouve
  empiriquement), fuite RLS trouvee et corrigee, preuve d'execution de la
  regle de lint.
- [`docs/phase4/notes-phase4.md`](docs/phase4/notes-phase4.md) - matrice de
  refus par etat de perimetre livree ; A4 ("administre a la main") dote
  d'un chemin d'execution reel et d'un journal d'audit append-only
  (ADR 0002, confirme sur le fond).
- [`docs/phase3/notes-phase3.md`](docs/phase3/notes-phase3.md) - resolution
  d'identite au premier login (find_or_create_user), trois echecs reels
  empiles (self_only/BYPASSRLS, ALTER OWNER, grant table) corriges et
  verifies par execution ; openid-client ne verifie pas la signature du
  jeton par defaut (TLS seul) - corrige par enableNonRepudiationChecks.
- [`docs/phase5/notes-phase5.md`](docs/phase5/notes-phase5.md) - sauvegarde
  echoue bruyamment sans superutilisateur/BYPASSRLS ; restauration hors
  production testee (roles absents du dump, procedure corrigee, 90/90
  rejoue contre la base restauree) ; les 12 migrations annulees une par
  une sans erreur puis reconstruites.
- [`docs/phase6/dossier-relecture-independante.md`](docs/phase6/dossier-relecture-independante.md) -
  dossier prepare pour le relecteur (liste des fichiers avec points de
  verification, trois points d'attention, controles en attente, deux
  incidents de comportement, interdictions pour le relecteur).
- [`docs/phase6/rapport-relecture-phase6.md`](docs/phase6/rapport-relecture-phase6.md) -
  **PAS une relecture independante** (meme famille de modeles que
  l'auteur, faute d'acces a un autre modele). Constats reels trouves par
  lecture du code et des tests (notamment : la suite de tests n'est
  jamais executee par la CI). Verdict et conditions avant toute donnee
  reelle.
- [`docs/phase7/dossier-role-lecture-production.md`](docs/phase7/dossier-role-lecture-production.md) -
  volet lecture depuis la source : role dedie colonne par colonne,
  execute un jour a la fois par le directeur de projet (jour 1 fait,
  26/11/2026).
- [`docs/phase7/notes-phase7.md`](docs/phase7/notes-phase7.md) - volet
  applicatif : store de correspondance pseudonymisation (conteneur
  separe), quarantaine des lignes sans unite mappable, structure de
  chargement avec rechargement complet idempotent.
- [`docs/architecture/adr-0003-structure-de-chargement-etl.md`](docs/architecture/adr-0003-structure-de-chargement-etl.md) -
  `etl_loader_owner` (BYPASSRLS), meme necessite mecanique que les ADR
  0001/0002 ; regression `FOR ALL` trouvee et corrigee par execution.

## Garde-fous

- `.gitleaks.toml` + `.githooks/pre-commit` : scan de secrets local (active
  par `git config core.hooksPath .githooks`).
- `.github/workflows/secret-scan.yml` : scan de secrets en CI.
- `.env.example` : noms de variables uniquement, aucune valeur.
