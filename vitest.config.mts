import { defineConfig } from "vitest/config";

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
export default defineConfig({
  test: {
    fileParallelism: false,
  },
});
