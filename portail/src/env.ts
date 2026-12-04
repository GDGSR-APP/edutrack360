/*
 * Variables d'environnement du portail (SvelteKit 3 : $app/env/private).
 * Toutes PRIVEES et dynamiques (lues au demarrage du processus). Une valeur
 * invalide ou absente fait ECHOUER le demarrage : jamais de valeur par
 * defaut pour un secret, jamais de mode degrade.
 */
import { defineEnvVars } from "@sveltejs/kit/env";
import { verifierInstanceUnique } from "#src/import-affectations/instance-unique.ts";

const nonVide = (nom: string) => (value: string | undefined) => {
  if (!value || value.trim() === "") throw new Error(`${nom} est requis`);
  return value;
};
const motDePasse = (nom: string) => (value: string | undefined) => {
  if (!value || value.length < 32) throw new Error(`${nom} doit faire au moins 32 caracteres`);
  return value;
};

export const variables = defineEnvVars({
  GOOGLE_OAUTH_CLIENT_ID: { schema: nonVide("GOOGLE_OAUTH_CLIENT_ID") },
  GOOGLE_OAUTH_CLIENT_SECRET: { schema: nonVide("GOOGLE_OAUTH_CLIENT_SECRET") },
  GOOGLE_WORKSPACE_ALLOWED_DOMAIN: { schema: nonVide("GOOGLE_WORKSPACE_ALLOWED_DOMAIN") },
  SESSION_COOKIE_NAME: { schema: nonVide("SESSION_COOKIE_NAME") },
  SESSION_COOKIE_PASSWORD: { schema: motDePasse("SESSION_COOKIE_PASSWORD") },
  LOGIN_FLOW_COOKIE_PASSWORD: { schema: motDePasse("LOGIN_FLOW_COOKIE_PASSWORD") },
  PORTAIL_ORIGIN: {
    schema: (value: string | undefined) => {
      if (!value || !/^https?:\/\/[^/]+$/.test(value)) throw new Error("PORTAIL_ORIGIN doit etre une origine (http(s)://hote[:port], sans chemin)");
      return value;
    },
  },
  // INSTANCE UNIQUE obligatoire : le jeton d'application des imports vit en memoire (voir src/import-affectations/instance-unique.ts).
  PORTAIL_INSTANCES: {
    schema: (value: string | undefined) => {
      verifierInstanceUnique({ ...process.env, PORTAIL_INSTANCES: value });
      return value as string;
    },
  },
  // Lue par src/data-access/db.ts via process.env ; declaree ici pour echouer au demarrage si absente.
  APP_ROLE_DATABASE_URL: { schema: nonVide("APP_ROLE_DATABASE_URL") },
});
