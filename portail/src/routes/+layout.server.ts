import type { LayoutServerLoad } from "./$types";
import { withAuthenticatedContext } from "#src/data-access/db.ts";
import { donneesFictivesAnnoncees, environnementAffiche } from "#lib/environnement.ts";
import { NOM_COOKIE_THEME, lireChoixTheme } from "#lib/theme.ts";

/*
 * Donnees communes a toutes les pages.
 *  - sessionUserId : l'identifiant du compte connecte (jamais celui d'un autre) ; le navigateur s'en sert pour purger les copies locales
 *    qui ne sont pas les siennes.
 *  - email : lu en base avec le contexte de l'utilisateur (RLS), SEULEMENT s'il y a une session ; rien n'est lu du cookie hormis l'identifiant.
 *  - theme : le choix de l'utilisateur (cookie valide contre une liste blanche), « system » par defaut.
 *  - environnement : le badge de l'en-tete, null en production (voir environnement.ts) ; donneesFictives : la note de la page de connexion.
 */
export const load: LayoutServerLoad = async ({ locals, cookies, url }) => {
  let email: string | null = null;
  if (locals.userId) {
    email = await withAuthenticatedContext(locals.userId, async (client) => {
      const p = await client.query<{ email: string }>("SELECT email FROM v_my_profile");
      return p.rows[0]?.email ?? null;
    });
  }
  return {
    sessionUserId: locals.userId,
    email,
    theme: lireChoixTheme(cookies.get(NOM_COOKIE_THEME)) ?? ("system" as const),
    environnement: environnementAffiche(process.env.NODE_ENV),
    donneesFictives: donneesFictivesAnnoncees(process.env.NODE_ENV),
    // Page courante, pour que le selecteur de theme y revienne (chemin interne ; revalide cote serveur par urlRetourSure dans POST /theme).
    retour: url.pathname + url.search,
  };
};
