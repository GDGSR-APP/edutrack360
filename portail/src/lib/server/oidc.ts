import { createGoogleOidcConfig } from "#src/auth/google-oidc.ts";
import { config } from "./env.ts";

// Decouverte OIDC reelle aupres de Google, une seule fois par processus.
// Aucun mode "insecure" : allowInsecureDiscoveryForTestsOnly n'est jamais passe.
let promesse: ReturnType<typeof createGoogleOidcConfig> | null = null;

export function oidcConfig() {
  if (!promesse) {
    const c = config();
    promesse = createGoogleOidcConfig({
      issuer: new URL("https://accounts.google.com"),
      clientId: c.clientId,
      clientSecret: c.clientSecret,
    });
    promesse.catch(() => (promesse = null)); // reessayer a la requete suivante
  }
  return promesse;
}
