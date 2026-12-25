import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { configDefaults, defineConfig } from "vitest/config";

// Plugin Svelte du portail (installe par `npm ci --prefix portail`, pas a la racine). Absent (job « tests/deny + tests/auth », qui
// n'installe que la racine) : le projet « editeur » est quand meme declare, SANS le plugin ; ses tests, s'ils etaient lances, echoueraient
// bruyamment a l'import du .svelte au lieu d'etre ignores en silence.
const chemin = (relatif: string) => fileURLToPath(new URL(relatif, import.meta.url));
let pluginsSvelte: unknown[] = [];
try {
  const requirePortail = createRequire(new URL("./portail/package.json", import.meta.url));
  const { svelte, vitePreprocess } = await import(pathToFileURL(requirePortail.resolve("@sveltejs/vite-plugin-svelte")).href);
  pluginsSvelte = [svelte({ preprocess: vitePreprocess(), compilerOptions: { runes: true } })];
} catch {
  /* portail non installe : voir le commentaire ci-dessus */
}

const DOSSIER_EDITEUR = "tests/portail/editeur/**";

// Trouvaille empirique (Phase 7, en ajoutant 4 fichiers de test de plus a
// tests/deny/) : tous les fichiers de tests/deny et tests/auth partagent
// le MEME conteneur Postgres et les MEMES tables globales (units,
// classes, grades, ...), sans isolation par fichier (pas de schema par
// test). Avec le parallelisme de fichiers par defaut de Vitest (chaque
// fichier dans son propre worker, tous actifs en meme temps), ceci est
// resté silencieusement correct par chance tant que peu de fichiers
// ecrivaient en meme temps - reproduit et confirme ici : la suite
// complete echouait de maniere repetable (5/119, toujours les memes
// assertions d'isolation par unite) sous parallelisme par defaut, et
// passait de maniere repetable (119/119) en execution sequentielle des
// fichiers (`--no-file-parallelism`). Ce n'est pas un defaut de RLS/des
// migrations (verifie : chaque fichier passe seul, dans n'importe quel
// ordre) - c'est l'etat partage entre fichiers qui n'a jamais ete pense
// pour un acces concurrent. Corrige en desactivant le parallelisme de
// fichiers plutot qu'en isolant chaque fichier (plus gros chantier, hors
// de la demande de cette phase) - documente ici, pas suppose resolu.
//
// Deux projets (Vitest 5) : « unitaire » = tout ce qui existait, dans l'environnement node par defaut, avec les memes regles qu'avant ;
// « editeur » = les tests de EditeurFiche en jsdom (composant Svelte monte dans un DOM). `fileParallelism: false` est pose a la racine
// ET dans chaque projet : les fichiers restent executes un par un, projets compris, comme avant l'ajout du second projet.
export default defineConfig({
  test: {
    fileParallelism: false,
    projects: [
      {
        test: {
          name: "unitaire",
          exclude: [...configDefaults.exclude, DOSSIER_EDITEUR],
          fileParallelism: false,
        },
      },
      {
        plugins: pluginsSvelte as never,
        resolve: {
          // « browser » : Svelte 5 charge son runtime client (mount), pas le runtime serveur.
          conditions: ["browser"],
          // Une seule copie du runtime Svelte (la racine et le portail en ont chacune une) : sinon mount/flushSync et le composant
          // ne partageraient pas la meme reactivite.
          dedupe: ["svelte"],
          alias: {
            "$app/forms": chemin("./tests/portail/editeur/doublures/app-forms.js"),
            "$app/navigation": chemin("./tests/portail/editeur/doublures/app-navigation.js"),
            "$app/paths": chemin("./tests/portail/editeur/doublures/app-paths.js"),
          },
        },
        test: {
          name: "editeur",
          include: [DOSSIER_EDITEUR.replace("**", "**/*.test.js")],
          environment: "jsdom",
          fileParallelism: false,
        },
      },
    ],
  },
});
