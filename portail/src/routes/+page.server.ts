import { redirect } from "@sveltejs/kit";
import type { Actions, PageServerLoad } from "./$types";
import { buildLoginRedirect } from "#src/auth/google-oidc.ts";
import { createLoginFlowCookieValue, loginFlowCookieOptions, sessionCookieOptions } from "#src/auth/session.ts";
import { withAuthenticatedContext } from "#src/data-access/db.ts";
import { config } from "#lib/server/env.ts";
import { modulesVisibles } from "#lib/modules.ts";
import { oidcConfig } from "#lib/server/oidc.ts";

export const load: PageServerLoad = async ({ locals, url }) => {
  const refuse = url.searchParams.get("connexion") === "refusee";
  if (!locals.userId) return { connecte: false as const, refuse };

  // Roles ET perimetre lus depuis la base, avec le contexte de l'utilisateur
  // (RLS) : rien n'est lu du cookie hormis l'identifiant applicatif. Le courriel vient du layout.
  const { roles, unites } = await withAuthenticatedContext(locals.userId, async (client) => {
    const r = await client.query<{ role: string }>("SELECT role FROM v_my_roles");
    // Les unites hors perimetre ne quittent PAS le serveur : on ne renvoie que
    // celles du perimetre et le nombre total (v_units est un referentiel global).
    const u = await client.query<{ code: string; name: string; dans_perimetre: boolean }>(
      `SELECT u.code, u.name, (g.unit_id IS NOT NULL) AS dans_perimetre
         FROM v_units u LEFT JOIN v_my_unit_grants g ON g.unit_id = u.id
        ORDER BY u.code`
    );
    return { roles: r.rows.map((x) => x.role), unites: u.rows };
  });
  const total = unites.length;
  return {
    connecte: true as const,
    total,
    unites: unites.filter((u) => u.dans_perimetre),
    // Filtrage des modules ICI, cote serveur : un profil sans droit ne recoit pas le module (ni dans le HTML, ni dans les donnees de la page).
    modules: modulesVisibles(roles),
  };
};

export const actions: Actions = {
  // Formulaire POST : protege par le controle d'Origin de SvelteKit (CSRF).
  login: async ({ cookies }) => {
    const c = config();
    const flow = await buildLoginRedirect(await oidcConfig(), c.redirectUri);
    cookies.set(
      `${c.cookieName}_flow`,
      await createLoginFlowCookieValue(
        { codeVerifier: flow.codeVerifier, state: flow.state, nonce: flow.nonce, redirectUri: c.redirectUri },
        c.flowPassword
      ),
      loginFlowCookieOptions(c.secure)
    );
    // v3 : une redirection externe doit etre autorisee EXPLICITEMENT, par liste blanche (jamais external: true).
    redirect(303, flow.url.toString(), { external: ["https://accounts.google.com"] });
  },
  logout: async ({ cookies }) => {
    const c = config();
    cookies.delete(c.cookieName, { path: sessionCookieOptions(c.secure).path });
    redirect(303, "/");
  },
};
