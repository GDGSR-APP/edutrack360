# ADR 0008 - Base de style commune, deux themes par cookie serveur, accueil par registre de modules

**Statut** : Accepte (decision du directeur de projet, 16/12/2026). Complete l'ADR 0006 (cadre front-end) et l'ADR 0007 (palette du logo) :
leurs decisions restent en vigueur (pas de Tailwind, pas de Carbon, aucune ressource externe, jetons `--et-*`, accessibilite).

## Contexte

Les jetons de l'ADR 0007 etaient appliques page par page : chaque page redefinissait fond, police, liens, boutons et focus. La page de connexion
et l'accueil dataient de la phase de demarrage (style en ligne, couleurs en dur). Le directeur de projet demande un accueil qui s'adapte au profil
(plusieurs modules, tous les profils ne les voient pas) et un theme sombre en plus du theme clair.

## Decision

1. **Base commune.** `portail/src/lib/styles/base.css` est charge UNE seule fois, par `+layout.svelte`, apres `tokens.css` : corps de page,
   police des titres, liens primaires soulignes, boutons natifs (44 px, contour plein), focus clavier epais, lien d'evitement, mouvement reduit.
   Aucune couleur ni dimension en dur : tout vient des jetons.
2. **Deux themes, clair et sombre, choix « Systeme » par defaut.** Les valeurs sombres vivent dans `tokens.css` (memes noms de variables) en
   DEUX blocs strictement identiques : `:root[data-theme="dark"]` (choix explicite) et `@media (prefers-color-scheme: dark)` (choix « Systeme »).
   Un test verifie leur egalite et les contrastes (texte 4,5:1 ; non textuel 3:1) dans les deux themes.
3. **Le choix du theme se fait cote serveur, sans JavaScript ni script en ligne** (la future CSP les interdira) : cookie `et-theme`
   (`light` ou `dark` ; absent = Systeme), pose par un formulaire POST vers `/theme` (liste blanche, retour limite a un chemin interne,
   `HttpOnly`, `SameSite=Lax`, `Path=/`, un an), lu par `hooks.server.ts` qui pose `data-theme` sur `<html>` des le premier rendu.
   Seules les routes migrees (`PAGES_THEMEES`) suivent le choix ; les autres restent en clair tant que leurs couleurs ecrites en dur ne sont pas
   remplacees par des jetons. Le choix se presente comme un **menu d'icone** (`MenuTheme.svelte`, attribut HTML natif `popover`, sans JavaScript) :
   en haut a droite de la connexion, et dans l'en-tete a gauche du courriel. L'icone montre le mode courant ; le menu porte le formulaire POST.
   **Pas d'icone de langue tant qu'aucune traduction n'existe** : un controle sans effet est interdit ; la langue fera l'objet d'un ADR separe.
4. **Accueil pilote par un registre de modules.** `portail/src/lib/modules.ts` decrit 4 modules (Evaluations des enseignants ; Absences et
   discipline ; Notes et performance ; Audit institutionnel) et porte la table `VISIBILITE`, **PROVISOIRE : matrice des roles non signee**.
   La visibilite est decidee dans `load` cote serveur : un profil sans droit ne recoit pas le module (ni dans le HTML, ni dans les donnees de la
   page), jamais par CSS ou `hidden`. Un module « en preparation » est une carte non cliquable (ni lien, ni adresse), avec icone et libelle.
5. **Slogan de la page de connexion** : « Mieux suivre pour mieux accompagner. » ; sous-titre : « La plateforme de pilotage pedagogique du reseau
   GDGSR. ».
6. **Badge d'environnement** dans l'en-tete, alimente par la variable `NODE_ENV` existante (`development` ou `test` seulement) ; aucun badge en
   production, et jamais de texte d'environnement ecrit en dur dans une page.

## Consequences

- Le garde de `/observations` n'exige qu'une session (aucun role) : le module « Evaluations des enseignants » est donc visible de tout compte
  connecte. La migration 21 note que `admin_fonctionnel_central` n'a aucun acces aux fiches par ce seul role (arbitrage en attente) : il voit le
  module et une liste vide, jusqu'a la decision sur la matrice des roles.
- Les pages `/observations/[id]` et `/admin/import` gardent leurs couleurs en dur et le theme clair ; leur migration vers les jetons est a faire,
  puis leur ajout a `PAGES_THEMEES`.
- La future CSP (`default-src 'self'`, ADR 0006) reste a ecrire ; cette decision n'ajoute aucun script en ligne.
- Le theme est reapplique a chaque navigation cote client : le layout racine repose `data-theme` sur `<html>` par `themeEffectif` (`theme.ts`), a partir
  du choix fourni par le load serveur racine (le cookie est HttpOnly). Le serveur reste seul a poser l'attribut au premier rendu ; aucun script en ligne.

## Non decide

Matrice des roles signee (qui voit quel module) ; role de `admin_fonctionnel_central` sur les observations ; variable d'environnement dediee au badge
(`NODE_ENV` ne distingue pas un environnement de recette lance en production) ; harmonisation des pages restantes.
