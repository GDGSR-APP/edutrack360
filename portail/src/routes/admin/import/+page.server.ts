import { error, fail, redirect } from "@sveltejs/kit";
import { join } from "node:path";
import type { Actions, PageServerLoad } from "./$types";
import { estAdministrateurCentral } from "#src/data-access/imports.ts";
import { appliquer, previsualiser, refusFichier } from "#src/import-affectations/service.ts";

/*
 * Ecran reserve a l'administrateur fonctionnel central. L'autorisation est dans la BASE (preview/apply_assignment_import
 * refusent 42501 a tout autre) ; le controle de role ici n'est qu'un 403 propre avant d'afficher un formulaire.
 * Les actions sont des POST de formulaire : controle d'Origin de SvelteKit (CSRF), jamais d'origine de confiance ajoutee.
 */

// __dirname n'existe pas dans le portail (ESM) : chemin du worker explicite. Dans le conteneur de dev, le depot est monte
// en /app/src et le portail s'execute depuis /app/portail.
const CHEMIN_WORKER = process.env.IMPORT_WORKER_PATH ?? join(process.cwd(), "..", "src", "import-affectations", "lecture-worker.mjs");

async function exigerAdministrateur(userId: string | null): Promise<string> {
  if (!userId) redirect(303, "/");
  if (!(await estAdministrateurCentral(userId))) error(403, "Réservé à l'administrateur fonctionnel central.");
  return userId;
}

const estRefusDeDroit = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: string }).code === "42501";

export const load: PageServerLoad = async ({ locals }) => {
  await exigerAdministrateur(locals.userId);
  return {};
};

export const actions: Actions = {
  apercu: async ({ locals, request }) => {
    const userId = await exigerAdministrateur(locals.userId);
    const fd = await request.formData();
    const f = fd.get("fichier");
    if (!(f instanceof File) || f.size === 0) return fail(400, { sortie: refusFichier("aucun_fichier") });
    if (!f.name.toLowerCase().endsWith(".xlsx")) return fail(400, { sortie: refusFichier("mauvaise_extension") });
    try {
      const sortie = await previsualiser(userId, new Uint8Array(await f.arrayBuffer()), { cheminWorker: CHEMIN_WORKER });
      return { sortie };
    } catch (e) {
      if (estRefusDeDroit(e)) error(403, "Réservé à l'administrateur fonctionnel central.");
      throw e;
    }
  },
  appliquer: async ({ locals, request }) => {
    const userId = await exigerAdministrateur(locals.userId);
    const jeton = (await request.formData()).get("jeton");
    if (typeof jeton !== "string" || jeton === "") return fail(400, { sortie: { type: "jeton_expire" as const } });
    try {
      return { sortie: await appliquer(userId, jeton) };
    } catch (e) {
      if (estRefusDeDroit(e)) error(403, "Réservé à l'administrateur fonctionnel central.");
      throw e;
    }
  },
};
