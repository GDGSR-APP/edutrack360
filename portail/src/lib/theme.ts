/*
 * Choix du theme (ADR 0008). Logique PURE, sans acces au serveur : testable sans navigateur ni base.
 *
 * Le choix vit dans le cookie `et-theme` (valeurs `light` ou `dark` ; absent = « Systeme », le navigateur suit le systeme), pose cote serveur par la
 * route POST /theme, puis lu par hooks.server.ts qui pose `data-theme` sur <html> des le premier rendu : aucun JavaScript, aucun script en ligne
 * (la future CSP les interdira), aucun « flash » de mauvais theme.
 */

export type ChoixTheme = "light" | "dark";

export const NOM_COOKIE_THEME = "et-theme";
/** Un an, en secondes. */
export const DUREE_COOKIE_THEME_S = 60 * 60 * 24 * 365;

/**
 * Routes dont le style est migre vers les jetons : seules elles suivent le choix de theme. Les autres pages ont encore des couleurs ecrites en dur
 * (texte gris, fonds clairs...) : en theme sombre leur texte deviendrait illisible. Elles restent donc en theme CLAIR tant qu'elles ne sont pas
 * migrees ; l'ajout d'une route a cette liste est la derniere etape de sa migration.
 */
export const PAGES_THEMEES: readonly string[] = ["/", "/observations", "/observations/[id]"];

/** Valeur du cookie -> choix valide, ou null (absent ou inconnu = Systeme). Liste blanche : toute autre valeur est ignoree. */
export function lireChoixTheme(valeur: unknown): ChoixTheme | null {
  return valeur === "light" || valeur === "dark" ? valeur : null;
}

/** Theme pose sur <html> pour cette route : le choix de l'utilisateur sur une page migree, sinon le clair. null = « Systeme ». */
export function themeEffectif(choix: ChoixTheme | null, routeId: string | null): ChoixTheme | null {
  if (routeId === null || !PAGES_THEMEES.includes(routeId)) return "light";
  return choix;
}

/** Attribut a injecter dans <html> a la place de `%et.theme%` (avec son espace initial), ou chaine vide pour « Systeme ». */
export function attributTheme(theme: ChoixTheme | null): string {
  return theme ? ` data-theme="${theme}"` : "";
}

/**
 * URL de retour apres le choix : un CHEMIN RELATIF INTERNE seulement (jamais « //hote », « https://... », « /\\hote », ni caractere de controle),
 * sans fragment. Toute autre valeur retombe sur l'accueil. Evite la redirection ouverte.
 */
export function urlRetourSure(retour: unknown): string {
  if (typeof retour !== "string" || retour.length === 0 || retour.length > 512) return "/";
  if (!retour.startsWith("/") || retour.startsWith("//")) return "/";
  if ([...retour].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 || c === "\\")) return "/";
  let u: URL;
  try {
    u = new URL(retour, "http://interne.invalid");
  } catch {
    return "/";
  }
  if (u.origin !== "http://interne.invalid") return "/";
  if (u.pathname === "/theme") return "/"; // jamais de boucle sur la route de choix elle-meme
  return u.pathname + u.search;
}
