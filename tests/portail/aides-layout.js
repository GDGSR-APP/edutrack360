/*
 * Aide de rendu partagee par les tests de structure du portail (ADR 0009) : pose le HTML d'une page DANS le vrai layout racine
 * (portail/src/routes/+layout.svelte), tel que SvelteKit le fait, avec des donnees de layout FICTIVES.
 * Le corps de la page est passe comme extrait brut (createRawSnippet) : seul le HTML compte, aucun navigateur n'est necessaire.
 * Pas un fichier de test (pas de suffixe .test) : Vitest ne le collecte pas.
 */

/** Donnees de layout d'un compte connecte fictif (memes champs que +layout.server.ts : rien de plus). */
export const LAYOUT_CONNECTE = {
  sessionUserId: "00000000-0000-4000-8000-000000000001",
  email: "personne.fictive@exemple.invalid",
  theme: "system",
  environnement: null,
  retour: "/",
};
/** Sans session (page de connexion). */
export const LAYOUT_ANONYME = { ...LAYOUT_CONNECTE, sessionUserId: null, email: null };

/** Rend `corps` (HTML d'une page) dans le layout racine ; `data` = donnees du layout. */
export async function avecLayout(vite, corps, data) {
  const { default: Layout } = await vite.ssrLoadModule("/src/routes/+layout.svelte");
  const { render } = await vite.ssrLoadModule("svelte/server");
  const { createRawSnippet } = await vite.ssrLoadModule("svelte");
  const children = createRawSnippet(() => ({ render: () => `<div data-corps-de-page>${corps}</div>` }));
  return render(Layout, { props: { data, children } }).body;
}
