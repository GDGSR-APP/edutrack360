/*
 * Chargement des 3 connexions du job ETL - AUCUN secret dans le code,
 * AUCUNE valeur par defaut : une variable manquante doit faire echouer
 * le job bruyamment, immediatement, avant toute connexion - jamais un
 * repli silencieux qui tenterait de se connecter avec une chaine vide ou
 * une valeur devinee.
 */

export interface EtlEnv {
  sourceUrl: string;
  pseudonymUrl: string;
  loaderUrl: string;
}

const REQUIRED_VARS: Record<keyof EtlEnv, string> = {
  sourceUrl: "ETL_SOURCE_READER_DATABASE_URL",
  pseudonymUrl: "PSEUDONYM_MAPPING_STORE_URL",
  loaderUrl: "ETL_LOADER_DATABASE_URL",
};

export function loadEtlEnv(env: NodeJS.ProcessEnv = process.env): EtlEnv {
  const missing: string[] = [];
  const result: Partial<EtlEnv> = {};

  for (const key of Object.keys(REQUIRED_VARS) as (keyof EtlEnv)[]) {
    const varName = REQUIRED_VARS[key];
    const value = env[varName];
    if (!value) {
      missing.push(varName);
    } else {
      result[key] = value;
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Variables d'environnement ETL manquantes, aucune valeur par defaut utilisee : ${missing.join(", ")}`
    );
  }

  return result as EtlEnv;
}
