<script lang="ts">
  import { RESULTAT_PROVISOIRE } from "#lib/provisoire.ts";
</script>

<!--
  Marque d'un résultat calculé non validé par un humain (AGENTS.md, règle 3). À poser À CÔTÉ de chaque valeur calculée affichée.
  Le sens est porté par le TEXTE, lu par les lecteurs d'écran ; l'icône est décorative (aria-hidden). Jetons --et-warning* seulement.
-->
{#if RESULTAT_PROVISOIRE}
  <span class="provisoire et-label-md" data-testid="provisoire">
    <svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17v.5" /></svg>
    <span>PROVISOIRE</span>
  </span>
{/if}

<style>
  .provisoire {
    display: inline-flex;
    gap: var(--et-space-xs);
    align-items: center;
    padding: var(--et-space-xs) var(--et-space-sm);
    color: var(--et-on-warning-container);
    background: var(--et-warning-container);
    border: thin solid var(--et-warning);
    border-radius: var(--et-radius-field);
    vertical-align: middle;
  }
  .icone { flex: none; inline-size: var(--et-space-lg); block-size: var(--et-space-lg); }
</style>
