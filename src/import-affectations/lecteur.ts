/*
 * Lecteur de l'onglet Affectations (decision du directeur de projet, 04/12/2026) :
 *   1. GARDE AMONT sur le repertoire central du zip (garde-archive.ts) : la bombe n'atteint jamais la bibliotheque ;
 *   2. lecture par read-excel-file dans un worker_thread, sous resourceLimits (memoire) et delai : second rideau
 *      pour ce que la garde ne peut pas voir (flux qui mentent sur leur taille) ;
 *   3. onglet borne PAR NOM (readSheet) : les autres onglets ne sont jamais parses.
 * Les formules ne sont jamais evaluees : la valeur en cache est lue telle quelle (decision du 04/12/2026) ; le
 * danger est a la SORTIE (neutralisation.ts).
 */
import { Worker } from "node:worker_threads";
import * as path from "node:path";
import { MAX_LIGNES_ONGLET } from "./canevas";
import { ArchiveRefusee, LIMITES_PAR_DEFAUT, verifierArchive, type LimitesArchive } from "./garde-archive";

export type CelluleBrute = string | number | boolean | Date | null;
export type LigneBrute = CelluleBrute[];

export const ONGLET_AFFECTATIONS = "Affectations";

export type CodeRejet =
  | "archive_refusee"
  | "onglet_absent"
  | "xlsx_invalide"
  | "trop_de_lignes"
  | "delai_depasse"
  | "memoire_depassee"
  | "lecture";

/** Le fichier entier est rejete (jamais ligne par ligne). */
export class FichierRejete extends Error {
  constructor(public readonly code: CodeRejet | string, message: string) {
    super(message);
    this.name = "FichierRejete";
  }
}

export interface OptionsLecture {
  limites?: LimitesArchive;
  onglet?: string;
  delaiMs?: number;
  memoireMo?: number;
  maxLignes?: number;
  /** Chemin du worker. Par defaut : a cote de ce fichier (le portail, une fois empaquete, doit le passer explicitement). */
  cheminWorker?: string;
}

const DEFAUTS = { delaiMs: 15_000, memoireMo: 192, maxLignes: MAX_LIGNES_ONGLET };

export async function lireOnglet(octets: Uint8Array, options: OptionsLecture = {}): Promise<LigneBrute[]> {
  try {
    verifierArchive(octets, options.limites ?? LIMITES_PAR_DEFAUT);
  } catch (e) {
    if (e instanceof ArchiveRefusee) throw new FichierRejete("archive_refusee", e.message);
    throw e;
  }

  const delaiMs = options.delaiMs ?? DEFAUTS.delaiMs;
  // __dirname n'existe pas quand ce module est charge en ESM (portail, Vite SSR) : l'appelant DOIT alors passer cheminWorker.
  const chemin = options.cheminWorker ?? (typeof __dirname === "string" ? path.join(__dirname, "lecture-worker.mjs") : null);
  if (!chemin) throw new FichierRejete("lecture", "chemin du worker de lecture non fourni (cheminWorker)");
  return await new Promise<LigneBrute[]>((resolve, reject) => {
    // copie : le tampon de l'appelant n'est pas transfere ni partage avec le worker
    const copie = new Uint8Array(octets);
    const worker = new Worker(chemin, {
      workerData: {
        octets: copie,
        onglet: options.onglet ?? ONGLET_AFFECTATIONS,
        maxLignes: options.maxLignes ?? DEFAUTS.maxLignes,
      },
      resourceLimits: {
        maxOldGenerationSizeMb: options.memoireMo ?? DEFAUTS.memoireMo,
        maxYoungGenerationSizeMb: 32,
        stackSizeMb: 4,
      },
    });
    let fini = false;
    const clore = (fn: () => void) => {
      if (fini) return;
      fini = true;
      clearTimeout(minuterie);
      void worker.terminate();
      fn();
    };
    const minuterie = setTimeout(
      () => clore(() => reject(new FichierRejete("delai_depasse", `lecture interrompue apres ${delaiMs} ms`))),
      delaiMs
    );
    worker.on("message", (m: { rows?: LigneBrute[]; erreur?: { code: string; message: string } }) => {
      if (m.erreur) clore(() => reject(new FichierRejete(m.erreur!.code, m.erreur!.message)));
      else clore(() => resolve(m.rows ?? []));
    });
    worker.on("error", (e: Error & { code?: string }) =>
      clore(() =>
        reject(
          e.code === "ERR_WORKER_OUT_OF_MEMORY"
            ? new FichierRejete("memoire_depassee", "lecture interrompue : memoire depassee")
            : new FichierRejete("lecture", String(e.message).slice(0, 200))
        )
      )
    );
    worker.on("exit", (code) => clore(() => reject(new FichierRejete("lecture", `lecteur arrete (code ${code})`))));
  });
}
