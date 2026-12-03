import {
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_WORKSPACE_ALLOWED_DOMAIN,
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_PASSWORD,
  LOGIN_FLOW_COOKIE_PASSWORD,
  PORTAIL_ORIGIN,
} from "$app/env/private";

// Configuration du portail. Verifications croisees que le schema par variable ne couvre pas.
export function config() {
  if (SESSION_COOKIE_PASSWORD === LOGIN_FLOW_COOKIE_PASSWORD)
    throw new Error("SESSION_COOKIE_PASSWORD et LOGIN_FLOW_COOKIE_PASSWORD doivent etre DISTINCTS.");
  const origin = PORTAIL_ORIGIN.replace(/\/$/, "");
  return {
    clientId: GOOGLE_OAUTH_CLIENT_ID,
    clientSecret: GOOGLE_OAUTH_CLIENT_SECRET,
    allowedDomain: GOOGLE_WORKSPACE_ALLOWED_DOMAIN,
    sessionPassword: SESSION_COOKIE_PASSWORD,
    flowPassword: LOGIN_FLOW_COOKIE_PASSWORD,
    cookieName: SESSION_COOKIE_NAME,
    origin,
    redirectUri: `${origin}/auth/callback`,
    secure: origin.startsWith("https://"),
  };
}
