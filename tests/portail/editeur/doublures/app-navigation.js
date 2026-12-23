// Doublure de `$app/navigation` pour les tests de caracterisation de EditeurFiche : memorise le rappel de `beforeNavigate` et
// redirige `goto` vers un espion que le test pose dans globalThis.
export const beforeNavigate = (rappel) => {
  globalThis.__avantNavigation = rappel;
};
export const goto = (...arguments_) => globalThis.__goto?.(...arguments_);
