// Doublure de `$app/forms` pour les tests de caracterisation de EditeurFiche (jsdom, hors SvelteKit).
// `deserialize` reproduit le code de SvelteKit (runtime/app/forms/shared.js) : JSON.parse, puis decodage du champ `data` par le VRAI
// decodeur `devalue` du portail (celui que SvelteKit emploie), jamais un simple JSON.parse. `enhance` memorise l'option passee a
// `use:enhance` pour que les tests puissent jouer la fonction de validation du composant.
import * as devalue from "../../../../portail/node_modules/devalue/index.js";

export function deserialize(texte) {
  const analyse = JSON.parse(texte);
  if (analyse.data) analyse.data = devalue.parse(analyse.data, {});
  return analyse;
}

export const enhance = (formulaire, soumission) => {
  globalThis.__enhanceSoumission = soumission;
  return { destroy() {} };
};
