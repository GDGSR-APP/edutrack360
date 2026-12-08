import type { LayoutServerLoad } from "./$types";

/** L'identifiant du compte connecte (jamais celui d'un autre) : le navigateur s'en sert pour purger les copies locales qui ne sont pas les siennes. */
export const load: LayoutServerLoad = ({ locals }) => ({ sessionUserId: locals.userId });
