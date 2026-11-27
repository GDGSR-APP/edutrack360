/*
 * Seul fichier du job ETL autorise a importer "pg" directement - meme
 * esprit que src/data-access/db.ts pour app_role, mais ce job n'EST pas
 * app_role : il se connecte a 3 bases distinctes (source, store de
 * pseudonymisation, base applicative) avec 3 roles dedies
 * (etl_source_reader_role, pseudonym_store_role, etl_loader_role),
 * aucun chemin via la couche d'acces applicative n'a de sens ici. A1
 * (restreindre "pg" a src/data-access) vise le code qui sert des
 * requetes APPLICATIVES - ce point d'entree unique en est l'equivalent
 * pour le job ETL, pas une exception a sa discipline.
 */
// eslint-disable-next-line no-restricted-imports
import { Client } from "pg";
import type { EtlEnv } from "./config";

export interface EtlClients {
  source: Client;
  pseudonym: Client;
  loader: Client;
}

export async function connectEtlClients(env: EtlEnv): Promise<EtlClients> {
  const source = new Client({ connectionString: env.sourceUrl });
  const pseudonym = new Client({ connectionString: env.pseudonymUrl });
  const loader = new Client({ connectionString: env.loaderUrl });
  await source.connect();
  await pseudonym.connect();
  await loader.connect();
  return { source, pseudonym, loader };
}

export async function closeEtlClients(clients: EtlClients): Promise<void> {
  await Promise.allSettled([clients.source.end(), clients.pseudonym.end(), clients.loader.end()]);
}
