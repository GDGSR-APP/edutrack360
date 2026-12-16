<script lang="ts">
  type Choix = "system" | "light" | "dark";
  // `courant` : le choix en vigueur (cookie), « system » par defaut. `retour` : la page a laquelle revenir apres le choix (chemin interne).
  let { courant, retour }: { courant: Choix; retour: string } = $props();
  const OPTIONS: { valeur: Choix; libelle: string }[] = [
    { valeur: "system", libelle: "Système" },
    { valeur: "light", libelle: "Clair" },
    { valeur: "dark", libelle: "Sombre" },
  ];
</script>

<!--
  Choix du theme SANS JavaScript : un formulaire POST vers /theme (cookie pose cote serveur). Trois boutons de soumission ; le courant porte
  aria-pressed="true" ET une coche : il ne se distingue jamais par la couleur seule.
-->
<form class="theme" method="POST" action="/theme">
  <input type="hidden" name="retour" value={retour} />
  <div class="groupe" role="group" aria-label="Thème d'affichage">
    {#each OPTIONS as o (o.valeur)}
      <button type="submit" name="theme" value={o.valeur} aria-pressed={courant === o.valeur} class="et-label-md" class:actif={courant === o.valeur}>
        {#if courant === o.valeur}
          <svg class="coche" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        {/if}{o.libelle}
      </button>
    {/each}
  </div>
</form>

<style>
  /* Aucune couleur ni dimension en dur : jetons --et-* seulement. */
  .groupe { display: inline-flex; flex-wrap: wrap; gap: var(--et-space-xs); }
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--et-space-xs);
    padding-inline: var(--et-space-md);
    font-family: var(--et-font-body);
  }
  /* Le choix en vigueur : fond plein + coche (en plus d'aria-pressed). */
  button.actif { color: var(--et-on-primary); background: var(--et-primary); }
  .coche { inline-size: var(--et-space-lg); block-size: var(--et-space-lg); flex: none; }
</style>
