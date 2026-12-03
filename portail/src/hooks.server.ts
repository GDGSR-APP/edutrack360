import type { Handle } from "@sveltejs/kit/hooks";
import { readSessionCookieValue } from "#src/auth/session.ts";
import { config } from "#lib/server/env.ts";

export const handle: Handle = async ({ event, resolve }) => {
  event.locals.userId = null;
  const c = config();
  const seal = event.cookies.get(c.cookieName);
  if (seal) {
    // Un sceau invalide/expire = "pas de session", jamais une erreur.
    const session = await readSessionCookieValue(seal, c.sessionPassword).catch(() => null);
    event.locals.userId = session?.userId ?? null;
  }
  const response = await resolve(event);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "same-origin");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Cache-Control", "no-store");
  return response;
};
