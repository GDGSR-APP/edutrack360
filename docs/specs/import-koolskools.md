# Specification - Imports depuis Koolskools (absences, export des eleves)

**Statut** : Propose. A relire avant implementation.

Koolskools n'expose aucune API : les donnees entrent par **import de fichiers exportes**. L'import reutilise les
briques de `import-affectations` (lecteur de classeur, analyseur, garde contre les archives piegees).

## 1. Principes

1. Une seule source de verite pour les absences : Koolskools. EduTrack360 ne permet pas de saisir une absence.
2. Le fichier est une **donnee non fiable** : taille maximale, nombre de lignes maximal, aucune formule evaluee.
3. Un import est **atomique par fichier** pour les erreurs de structure (fichier rejete en entier) et **ligne par
   ligne** pour les erreurs de contenu (lignes rejetees listees avec un motif).
4. Rien n'est ecrit tant que l'apercu n'est pas confirme par la personne qui importe.
5. Aucune donnee d'eleve dans les journaux, les messages d'erreur ni les captures d'ecran.

## 2. Canevas des absences

Classeur a feuille visible et feuille masquee. En-tete de la zone de donnees : nom et prenom, code massar, classe,
jour et date, seance, enseignant, communication ecole, regul, justifiee, suivi, motif, retard. Au-dessus : ecole,
classe ("Tous les niveaux" possible), annee, periode.

Regles de lecture :

1. L'en-tete est **recherche par ses libelles**, pas par une position fixe. Libelles absents ou renommes : fichier non
   reconnu, rejet en entier.
2. Les dates sont du **texte francais** (jour et date) : les convertir explicitement, rejeter la ligne si invalide.
3. La seance associe une plage horaire et une matiere ; la matiere peut manquer ou la plage etre remplacee par un
   libelle court : ligne acceptee avec seance partielle, signalee.
4. La classe est comparee apres **normalisation des espaces**.
5. Cle d'unicite : (eleve, date, seance). Un doublon est ignore et compte dans le rapport.
6. **Periode reelle** : calculee depuis les dates presentes, comparee a la periode declaree en en-tete. Un ecart est
   affiche dans l'apercu ("periode partielle"), jamais corrige en silence.
7. Un niveau hors 1AP a 2BAC : ligne rejetee, motif "hors perimetre".
8. Un eleve ou une classe inconnus : ligne rejetee, motif "a rapprocher" ; la personne qui importe ou
   l'administrateur corrige, puis rejoue seulement les lignes rejetees.

Colonnes `justifiee`, `regul` et `motif` : conservees **telles quelles**, sans interpretation. Le motif melange des
causes d'absence et des resultats d'appel ; la colonne `justifiee` ne distingue pas ces cas. Aucun taux "d'absences
justifiees" n'est publie tant que la lecture du motif n'est pas definie.

Version du canevas : aucun numero lisible dans les cellules visibles. Calculer une **empreinte de structure**
(en-tetes + ordre des colonnes) et la stocker avec chaque import.

## 3. Export des eleves (contacts des parents)

Colonnes : code massar, nom et prenom, niveau, classe, redoublant, nom et prenom du parent 1, telephone du parent 1,
statut, nouveau. Le niveau peut sortir du perimetre (2AP, 3AP deviennent valides, cf. ADR 0005). Les formats de
telephone sont heterogenes : normaliser avant tout usage. La classe peut etre un chiffre seul : rapprochement a definir.

**Non tranche** : lieu de stockage des noms et telephones (base applicative pseudonymisee ou magasin separe lisible
par le seul service d'envoi). Ne rien implementer sur ce point avant decision.

## 4. Ecrans d'import (liste)

Depot ; fichier non reconnu ; fichier hors perimetre ; apercu (periode reelle/partielle) ; rejets par motif ;
fichier rejete ; echec ; termine ; correction des rejets ; consultation ; rapprochement.

## 5. Tests exiges

- Fichier valide, fichier tronque, en-tete renomme, feuille masquee absente, archive piegee.
- Dates invalides, doublon, classe avec espaces parasites, niveau hors perimetre.
- Rejeu apres correction : les lignes deja importees ne sont pas dupliquees.
- Aucune donnee d'eleve dans les journaux (test sur la sortie des logs).
