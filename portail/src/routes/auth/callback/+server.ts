import { redirect } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { GoogleAuthError, verifyGoogleCallback } from "#src/auth/google-oidc.ts";
import { createSessionCookieValue, readLoginFlowCookieValue, sessionCookieOptions } from "#src/auth/session.ts";
import { findOrCreateUser } from "#src/data-access/users.ts";
import { config } from "#lib/server/env.ts";
import { oidcConfig } from "#lib/server/oidc.ts";

// Seule autre entree que la page : l'URI de redirection imposee par Google.
export const GET: RequestHandler = async ({ url, cookies }) => {
  const c = config();
  const flowName = `${c.cookieName}_flow`;
  const seal = cookies.get(flowName);
  cookies.delete(flowName, { path: "/" }); // usage unique
  const flow = seal ? await readLoginFlowCookieValue(seal, c.flowPassword).catch(() => null) : null;
  if (!flow) redirect(303, "/?connexion=refusee");

  // L'URL verifiee est reconstruite depuis l'origine CONFIGUREE, jamais depuis
  // l'en-tete Host de la requete.
  const callbackUrl = new URL(c.redirectUri);
  callbackUrl.search = url.search;

  let userId: string;
  try {
    const identite = await verifyGoogleCallback(
      await oidcConfig(),
      callbackUrl,
      { codeVerifier: flow.codeVerifier, expectedState: flow.state, expectedNonce: flow.nonce },
      c.allowedDomain
    );
    userId = await findOrCreateUser(identite.googleSubject, identite.email, identite.displayName);
  } catch (e) {
    // Le motif (ex. valeur hd recue) va dans le journal serveur, jamais au navigateur.
    console.error("[auth] connexion refusee :", e instanceof GoogleAuthError ? e.message : e);
    redirect(303, "/?connexion=refusee");
  }
  cookies.set(c.cookieName, await createSessionCookieValue({ userId }, c.sessionPassword), sessionCookieOptions(c.secure));
  redirect(303, "/");
};
