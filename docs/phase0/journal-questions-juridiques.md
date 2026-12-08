# Journal des questions juridiques ouvertes (loi 09-08)

Ces questions bloquent la mise en production, pas le developpement du socle.
A trancher par le directeur de projet et un juriste, pas par cette session.

| Question | Statut | Notes |
|---|---|---|
| Type de declaration/autorisation CNDP requise (donnees d'eleves, potentiellement mineurs) | Ouverte | A qualifier : declaration normale ou autorisation prealable selon la sensibilite retenue |
| Region d'hebergement et transferts transfrontaliers - base source | Ouverte | Depend de l'hebergeur actuel de la Supabase source |
| Region d'hebergement et transferts transfrontaliers - base applicative et VPS Coolify | Ouverte | Le VPS existant (point 8) est suppose sous controle direct ; a confirmer sa localisation |
| Base legale du traitement (interet legitime / contrat avec les familles via l'inscription / autre) | Ouverte | Ne pas presumer ; formulation a valider par le directeur de projet |
| Procedure d'exercice des droits d'acces/rectification | Ouverte, mais design technique deja contraint (A5) | La base applicative ne contient pas de nom - la procedure passera par la table de correspondance, detenue par l'ETL, hors base applicative |
| Donnees d'evaluation nominatives sur les appareils des evaluateurs, HORS de l'application (module observation, 08/12/2026) | Ouverte - a faire figurer dans l'analyse 09-08 | L'ecran de saisie garde dans le navigateur (localStorage) une copie de la fiche en cours : mesures, positionnement, faits observes et notes libres (qui peuvent nommer des personnes), rattachees par identifiant a une fiche donc a un enseignant identifie ; plus l'etat des chronometres. Ce stockage est lisible par quiconque ouvre la console de l'appareil : le rattachement a un compte ne protege que l'affichage. Mesures en place : copie supprimee des que le serveur confirme exactement son contenu, a la validation, a la deconnexion, en fin de journee (heure du Maroc) et a la connexion de tout AUTRE compte sur l'appareil (`src/observation/brouillon-local.ts`). Reste a arbitrer : duree et finalite de conservation de cette copie, chiffrement du stockage local ou non, appareils partages ou personnels, et prise en compte au registre des traitements. |
