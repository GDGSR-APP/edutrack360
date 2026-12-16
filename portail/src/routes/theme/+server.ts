import { error, redirect } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { config } from "#lib/server/env.ts";
import { DUREE_COOKIE_THEME_S, NOM_COOKIE_THEME, lireChoixTheme, urlRetourSure } from "#lib/theme.ts";

/*
 * Choix du theme : formulaire POST, sans JavaScript. Valeurs : `system` (retire le cookie : le navigateur suit le systeme), `light`, `dark`.
 * Protegee par le controle d'Origin de SvelteKit (CSRF) comme toute action de formulaire. Ne demande pas de session : la page de connexion
 * a aussi son selecteur. Le cookie ne porte aucune donnee personnelle (une valeur d'une liste blanche).
 */
export const POST: RequestHandler = async ({ request, cookies }) => {
  const f = await request.formData();
  const choix = String(f.get("theme") ?? "");
  const retour = urlRetourSure(f.get("retour"));

  if (choix === "system") {
    cookies.delete(NOM_COOKIE_THEME, { path: "/" });
  } else {
    const theme = lireChoixTheme(choix);
    if (!theme) error(400, "Theme inconnu.");
    cookies.set(NOM_COOKIE_THEME, theme, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: config().secure,
      maxAge: DUREE_COOKIE_THEME_S,
    });
  }
  redirect(303, retour);
};
