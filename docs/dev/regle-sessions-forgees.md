# Règle : forger une session de développement

Décision du directeur de projet, 08/12/2026 (la règle du 03/12 — « aucun contournement d'authentification » — est ici rendue explicite et complétée).

## La règle

Forger un cookie de session (le sceller avec `SESSION_COOKIE_PASSWORD`) pour parcourir l'application dans un navigateur de test n'est admissible que si **les trois conditions sont réunies** :

1. **uniquement sur l'instance de développement locale** (`infra/dev`, `PORTAIL_ORIGIN` en `localhost`) ;
2. **uniquement sur des données fictives** (comptes et fiches `FICT-…`, base de dev) ;
3. **annoncé AVANT, jamais après** : l'intention est dite au directeur de projet avant de forger quoi que ce soit, avec le compte visé.

**Jamais** sur une instance portant des données réelles, quelle que soit la raison (panne, urgence, démonstration, vérification). La même manipulation en production serait un contournement d'authentification sur des données d'élèves.

## Ce que cela n'autorise pas

- aucun contournement n'est ajouté à l'application : pas de route de connexion de test, pas de variable d'environnement qui désactive la vérification, pas de compte « de service » à session perpétuelle (`docs/architecture/deploiement-portail.md`) ;
- le secret de session de dev est un secret : il est régénéré par le directeur de projet quand il le juge utile, et un cookie forgé cesse alors de fonctionner ;
- un cookie forgé a la durée du jeton (une heure au plus) et n'est jamais conservé dans le dépôt ni dans une note.

## Historique

- 08/12/2026 : un cookie a été forgé sur l'instance de dev pour la fiche de test `c7944e50…` (compte fictif) afin de vérifier l'écran de saisie ; signalé après coup, ce qui n'est plus acceptable. Secrets de session de `infra/dev/.env.dev` régénérés par le directeur de projet.
