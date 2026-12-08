# Observation : choix d'implémentation et points non arbitrés (04/12/2026)

Source : `R_f_rentiel_de_m_tier_denseignement_GDGSR_1.docx.docx` (direction générale, 01/12/2026), extrait en données par
`infra/referentiel/extraire-docx.mjs` -> `referentiel-gdgsr-v1.json` -> publié en base (migration 20, versions immuables).
Le calcul (`src/observation/calcul.ts`) lit ce référentiel : aucun poids, seuil, descripteur ni condition n'est codé en dur.
Tout résultat est PROVISOIRE et ne déclenche rien.

## Choix du code que le document ne dit pas (à confirmer)
1. **Arrondi** (validé 04/12) : moitié supérieure (65,25 -> 65,3), en ARITHMÉTIQUE EXACTE : numérateur et dénominateur entiers (`arrondirRationnel`), jamais de flottant. Test aux valeurs limites 84,95 / 69,95 / 49,95 (inatteignables avec des poids de somme 100, donc testées sur la fonction d'arrondi) et balayage de 20 000 positionnements contre une vérification BigInt.
2. **Classe sur le score arrondi** (les bandes du document sont à une décimale).
3. **NO** (validé) : un indicateur NO n'est ni « au niveau 1 » ni « sous le niveau 3 » ; il est ignoré par l'étape 1 et les conditions. CONSÉQUENCE CONSIGNÉE, NON CORRIGÉE : les conditions complémentaires portent alors sur moins d'indicateurs (jusqu'à onze), donc sont plus faciles à remplir ; le plafond de deux NO et l'interdiction sur les critiques bornent cette incitation.
4. **Cascade** (section 11) : on part de la classe du score ; condition non remplie -> classe immédiatement inférieure,
   condition re-vérifiée, jusqu'à une condition remplie.
5. **Faits observés** obligatoires au niveau 1 (consigne du directeur de projet).

## Points non arbitrés (non inventés)
- **I4 (et I7) : une seule erreur** : tombe entre les niveaux 1 (« au moins 2 ») et 2 (« aucune »). La règle de cumul la place au niveau 1
  ; I4 critique -> classe D. Démonstration : `i4-une-seule-erreur`.
- **Minimum d'observations annuelles** : 2 (section 10) ou 3 (section 12). Paramètre `observations_annuelles_minimum` laissé NULL.
- **Classe annuelle** : conditions complémentaires non précisées ; seul le score annuel (moyenne) est implémenté.
- **Cascade à 95,5** : un seul indicateur de poids 6 au niveau 1 fait passer de A à C. Démonstration : `cas-95-5`. Tranché le 04/12 : probablement pas l'intention, mais la cascade est la seule lecture cohérente (la lecture littérale donnerait B malgré un indicateur au niveau 1, ce que B interdit) ; la dureté vient du référentiel. Conservé comme pièce de démonstration. Classe annuelle : laissée non implémentée.

## Deux modes de saisie et persistance (directives du 04/12/2026, couche base livrée)
- **Un seul type d'observation, deux modes** (`direct`, `differe`), champ immuable. Mesures canoniques identiques : secondes et
  comptages entiers. Un mode n'est pas une version du formulaire : il qualifie la FIABILITÉ de la mesure (chronométrée / recopiée).
- **Cohérences** (dans les deux modes, `src/observation/mesures.ts`, re-contrôlées par la base à la validation) : temps actif + temps
  mort ≤ durée de la séance ; chacun des 3 relevés d'engagement ≤ effectif présent ; réussites ≤ effectif ; participation ≤ effectif ;
  reformulation 3 à 5 interrogés, capables ≤ interrogés ; questions de haut niveau ≤ questions posées. Un BROUILLON n'est jamais
  refusé pour incohérence (seuls les types sont contrôlés) : refuser une saisie à moitié tapée perdrait la donnée.
  « Durée » = durée TOTALE de la séance (lexique, section 8 : le temps actif est « rapporté à la durée totale de la séance »).
- **Dates** : `date_seance` (+ `horaire`) fournie par l'évaluateur ; `saisie_le`, `maj_le`, `valide_le` : horloge serveur.
  **Délai de 48 h** (section 12 : « dans les 48 heures, l'évaluateur positionne chaque indicateur, calcule le score… ») : calculé de
  la séance (date + horaire, heure du Maroc ; minuit si horaire absent) à la validation, enregistré (`delai_positionnement_h`,
  `hors_delai`). Le document ne dit pas que c'est bloquant : indicateur, pas refus. *Point de départ = début de séance : à confirmer.*
- **Persistance** : écriture continue dès la préparation (identifiant généré par le client : création idempotente ; chaque écriture
  porte la révision sur laquelle elle s'appuie, une écriture périmée est refusée, jamais écrasée). `localStorage` = filet hors ligne.
- **Visibilité** : l'auteur, plus (direction pédagogique OU cellule centrale) dans le périmètre d'unités de l'appelant ; jamais un
  autre évaluateur de la même unité ; l'administrateur fonctionnel central n'a AUCUN accès implicite. Colonnes explicites
  `evaluateur_id`, `unit_id`. Lecture par `v_observations` ; écritures par fonctions SECURITY DEFINER.
- **Validée = lecture seule.** Réouverture en deux temps : demande motivée de l'auteur, puis autorisation par un AUTRE utilisateur
  habilité (direction pédagogique / cellule centrale, unité dans son périmètre). États antérieurs conservés (brouillon avant
  soumission, validée avant réouverture) ; événements d'audit en ajout seul.
- **Le score n'est jamais accepté du client** : le serveur le recalcule avec le moteur ; l'instantané est enregistré avec la version
  du référentiel. Mesures et positionnement restent la source.

### À trancher (ne bloque pas)
1. **« Cellule centrale » = « administrateur fonctionnel central » ?** Ici deux rôles distincts (`cellule_centrale`,
   `admin_fonctionnel_central`) ; l'administrateur n'a pas accès aux observations par son seul rôle. Les rôles ajoutés :
   `evaluateur`, `direction_pedagogique`, `cellule_centrale` (`user_roles`, CHECK élargi).
2. **Qui autorise une réouverture ?** Implémenté : un autre utilisateur ayant le rôle direction pédagogique ou cellule centrale,
   dans le périmètre de l'unité. Le demandeur et l'autorisateur sont tous deux enregistrés.
3. **Qui peut créer une observation ?** Implémenté : le rôle `evaluateur`, pour une classe de son périmètre ayant une affectation
   (enseignant, classe, discipline).
4. **Propriétaire des fonctions** : `edutrack_schema_owner`, comme les fonctions d'import. Un propriétaire dédié (ADR 0004) reste possible.
5. **Mesures sans procédure de saisie** (jamais estimées, jamais saisies tant que non arbitrées) : séance menée à terme dans le temps
   imparti (I2) ; reprises de la même consigne (I3) ; part des activités de recherche ou de production, nombre et nature des supports
   (I5) ; part des apprenants dont la réponse est recueillie (I7) ; part des rétroactions suivies d'une reprise (I8) ; initiatives
   spontanées (I12). Le reste du « Mode de mesure » (alignement, démarche didactique, qualité des échanges…) est un JUGEMENT porté au
   positionnement, avec faits observés, pas une mesure.
6. **Deux mesures ajoutées, à confirmer** : `questions_total` (dénominateur de « part des questions de haut niveau », I10, absent du
   lexique) et `interruptions_discipline` (citée par I11, absente du lexique). Taux de reformulation (I3) et taux de participation
   (I10) sont définis par le lexique et saisis.

## Lot 2 (écran de saisie) — tâches consignées

- **FAIT (09/12/2026) — Supprimer l'écran v0 `/observation`** (saisie sans persistance, brouillon en localStorage) une fois l'écran de saisie persisté livré :
  deux chemins vers la même chose, c'est un de trop (décision du directeur de projet, 08/12/2026). `src/dev/observations-demo.ts` est CONSERVÉ : il garde un usage (le générateur écrit `observations-demo.json` et
  `tests/dev/observations-demo.test.js` rejoue ses cas, calculés à la main, contre le moteur). Aucun lien vers l'ancienne page n'existait. La clé
  `localStorage` de la v0 est effacée à la connexion et à la déconnexion (`src/observation/brouillon-local.ts`).

## Nettoyages à faire à la prochaine ouverture d'une fonction

- **`submit_observation` : retirer `coalesce(o.horaire, time '00:00')`** (calcul du délai de 48 h) la prochaine fois que la fonction est
  rouverte. Depuis la migration 26, `observations.horaire` est `NOT NULL` : le `coalesce` dit « si nul, minuit » là où la contrainte dit
  « jamais nul ». Ce n'est pas que du code mort : deux couches se contredisent, et le prochain lecteur ne saurait pas laquelle croire
  (décision du directeur de projet, 08/12/2026). Laissé en place pour ne pas réécrire la fonction pour ce seul point.

## Date et heure de séance : lecture seule dans l'écran de saisie

Décision du directeur de projet, 08/12/2026 : la date et l'heure de début de la séance fondent le calcul du délai de 48 h, qui est une mesure de conformité. Un champ modifiable permettrait à un inspecteur en retard de s'ajuster sans même y penser. Elles ne sont donc pas modifiables depuis l'écran de saisie (le serveur refuse les champs `date_seance` et `horaire` dans `?/enregistrer`). Une correction légitime passera par un **chemin tracé** (à concevoir : demande motivée, décision par un autre utilisateur habilité, événement conservé), comme la réouverture d'une fiche validée.
