// Doublure de `$app/paths` pour les tests de caracterisation de EditeurFiche : `resolve` du portail sans base (le portail n'en a pas),
// donc le chemin lui-meme, avec les parametres `[nom]` remplaces. Sert au lien « Se reconnecter » (issue #15).
export const resolve = (route, parametres = {}) => route.replace(/\[([^\]]+)\]/g, (_, nom) => parametres[nom]);
