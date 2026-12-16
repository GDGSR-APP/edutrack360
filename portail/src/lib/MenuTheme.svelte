<script lang="ts">
  type Choix = "system" | "light" | "dark";
  // `courant` : le choix en vigueur (cookie), « system » par defaut. `retour` : la page a laquelle revenir apres le choix (chemin interne).
  let { courant, retour }: { courant: Choix; retour: string } = $props();
  const OPTIONS: { valeur: Choix; libelle: string }[] = [
    { valeur: "system", libelle: "Système" },
    { valeur: "light", libelle: "Clair" },
    { valeur: "dark", libelle: "Sombre" },
  ];
  const libelleCourant = $derived(OPTIONS.find((o) => o.valeur === courant)?.libelle ?? "Système");
</script>

<!-- Icones : SVG en ligne, decoratives (aria-hidden) ; le sens est porte par le nom accessible du bouton et par le TEXTE des options. -->
{#snippet icone(nom: Choix)}
  <svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    {#if nom === "system"}<rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" />
    {:else if nom === "light"}<circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    {:else}<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />{/if}
  </svg>
{/snippet}

<!--
  Menu de choix du theme SANS JavaScript : l'attribut HTML natif `popover` (ouverture par `popovertarget`, fermeture par clic exterieur et Echap
  fournies par le navigateur). Le menu contient un formulaire POST vers /theme (cookie pose cote serveur, memes validations qu'avant) avec trois
  boutons de soumission ; le courant porte aria-current="true" ET une coche : il ne se distingue jamais par la couleur seule.
  Un seul menu par page (identifiant fixe). Aucune icone de langue : l'application n'a qu'une langue (ADR 0008).
-->
<button type="button" class="declencheur" popovertarget="menu-theme" aria-label={`Thème d'affichage : ${libelleCourant}`} data-testid="controle-theme">
  {@render icone(courant)}
</button>

<div id="menu-theme" class="menu" popover>
  <form method="POST" action="/theme">
    <input type="hidden" name="retour" value={retour} />
    <div role="group" aria-label="Thème d'affichage" class="options">
      {#each OPTIONS as o (o.valeur)}
        <button type="submit" name="theme" value={o.valeur} class="option et-label-lg" class:courant={courant === o.valeur} aria-current={courant === o.valeur ? "true" : undefined}>
          {@render icone(o.valeur)}
          <span class="libelle">{o.libelle}</span>
          {#if courant === o.valeur}<svg class="coche" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>{/if}
        </button>
      {/each}
    </div>
  </form>
</div>

<style>
  /* Aucune couleur ni dimension en dur : jetons --et-* seulement. */
  .icone { flex: none; inline-size: var(--et-space-xl); block-size: var(--et-space-xl); }
  .coche { flex: none; inline-size: var(--et-space-lg); block-size: var(--et-space-lg); }

  /* Bouton-icone rond : 44 px au moins (jeton tactile), bordure --et-outline (3:1), fond --et-surface-bright. */
  .declencheur {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    inline-size: var(--et-touch-min);
    block-size: var(--et-touch-min);
    color: var(--et-primary);
    background: var(--et-surface-bright);
    border: thin solid var(--et-outline);
    border-radius: var(--et-radius-pill);
    anchor-name: --menu-theme;
  }

  /*
   * Un popover est dans la couche superieure et se place par rapport a la FENETRE (marge automatique par defaut, centre) :
   * on annule la marge et on donne des decalages fixes — en haut a droite, sous le bouton (proprietes logiques, jetons d'espacement).
   * Le cas general : le bouton est en haut de page, a la marge de page.
   */
  .menu {
    margin: 0;
    inset: auto;
    inset-block-start: calc(var(--et-space-md) + var(--et-touch-min) + var(--et-space-xs));
    inset-inline-end: var(--et-space-page-margin);
    box-sizing: border-box;
    max-inline-size: calc(100vw - 2 * var(--et-space-page-margin));
    padding: var(--et-space-sm);
    color: var(--et-on-surface);
    background: var(--et-surface-bright);
    border: thin solid var(--et-outline);
    border-radius: var(--et-radius-card);
    box-shadow: var(--et-shadow-card);
  }
  /* Amelioration : si le navigateur sait ancrer, le menu suit le bouton (en-tete qui passe sur deux lignes, page defilee). Les decalages fixes ci-dessus restent le repli. */
  @supports (anchor-name: --menu-theme) {
    .menu {
      position-anchor: --menu-theme;
      inset-block-start: calc(anchor(end) + var(--et-space-xs));
      inset-inline-end: anchor(end);
    }
  }

  .options { display: flex; flex-direction: column; gap: var(--et-space-xs); }
  .option {
    display: flex;
    align-items: center;
    gap: var(--et-space-md);
    inline-size: 100%;
    min-inline-size: calc(var(--et-content-max) / 6);
    padding-inline: var(--et-space-md);
    font-family: var(--et-font-body);
    color: var(--et-on-surface);
    background: var(--et-surface-bright);
    border-color: transparent;
  }
  .libelle { flex: 1; text-align: start; }
  /* Survol : fond secondaire (texte et fond mesures par le test de contraste, dans les deux themes). */
  .option:hover { color: var(--et-on-secondary-container); background: var(--et-secondary-container); }
  /* Element courant : fond plein + coche + aria-current (jamais la couleur seule). */
  .option.courant { color: var(--et-on-primary); background: var(--et-primary); border-color: var(--et-primary); }
  .option.courant:hover { color: var(--et-on-primary); background: var(--et-primary); border-color: var(--et-primary); }
</style>
