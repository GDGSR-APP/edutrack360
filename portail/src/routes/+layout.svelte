<script lang="ts">
  import { onMount } from "svelte";
  import { clesAPurger } from "#src/observation/brouillon-local.ts";

  let { data, children } = $props();

  /*
   * Des qu'un compte est connecte, le navigateur efface tout ce que l'application avait garde pour un AUTRE compte (copies de
   * fiches, chronometres), les copies perimees (fin de journee) ou illisibles, et la cle de l'ancienne page. Le stockage local
   * est lisible par n'importe qui ouvre la console : l'attachement a un compte ne protege que l'affichage.
   * Sans session (page de connexion), rien n'est efface : le meme evaluateur doit pouvoir se reconnecter et retrouver sa copie.
   */
  onMount(() => {
    const u = data.sessionUserId;
    if (!u) return;
    try {
      const entrees = Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)] as const);
      for (const k of clesAPurger(entrees, u, Date.now())) localStorage.removeItem(k);
    } catch { /* stockage indisponible : rien a purger */ }
  });
</script>

{@render children()}
