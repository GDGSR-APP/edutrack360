import adapter from "@sveltejs/adapter-node";
import { sveltekit } from "@sveltejs/kit/vite";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    // SvelteKit 3 : la configuration se passe au plugin (svelte.config.js n'est plus lu).
    // CSRF des actions de formulaire : toujours actif en v3 ; ne JAMAIS ajouter
    // d'origine a csrf.trustedOrigins sans decision explicite.
    sveltekit({
      adapter: adapter(),
      preprocess: vitePreprocess(),
      // Modules d'authentification et d'acces aux donnees du depot (src/), deja
      // testes : le portail les REUTILISE (import "#src/..." via package.json), il ne
      // les recopie pas. (L'option kit "alias" est obsolete en v3.)
    }),
  ],
  server: {
    host: "0.0.0.0", // dans le conteneur ; l'hote ne publie que 127.0.0.1:5173
    port: 5173,
    strictPort: true,
    // Les montages de volumes Docker (Windows/macOS) n'emettent pas
    // d'evenements de fichiers : sans polling, pas de rechargement a chaud.
    watch: { usePolling: true, interval: 300 },
    fs: { allow: [".", "../src"] },
  },
});
