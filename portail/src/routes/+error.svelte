<script lang="ts">
  import { resolve } from "$app/paths";

  // SvelteKit 3 : l'objet d'erreur (App.Error : status, message) arrive en propriete. Son `message` n'est JAMAIS affiche (ni trace, ni detail technique).
  let { error }: { error: App.Error } = $props();

  /*
   * Textes imposes (ADR 0009). Le 404 ne distingue PAS « introuvable » de « refuse » : le portail cache volontairement cette difference
   * (une fiche hors perimetre est indiscernable d'une fiche inexistante). Le 403 est reserve aux refus explicites (ex. ecran d'administration).
   */
  const contenu = $derived(
    error.status === 403
      ? { titre: "Accès refusé", message: "Vous n'avez pas accès à cette page." }
      : error.status === 404
        ? { titre: "Page introuvable", message: "Cette page est introuvable, ou vous n'y avez pas accès." }
        : { titre: "Une erreur est survenue", message: "Une erreur est survenue. Réessayez ; si le problème continue, contactez la DSI." },
  );
</script>

<svelte:head><title>{contenu.titre} — EduTrack360</title></svelte:head>

<!-- L'en-tete (quand une session existe), le lien d'evitement et le conteneur principal viennent du layout racine. -->
<div class="erreur-page">
  <h1 class="et-headline-lg">{contenu.titre}</h1>
  <p class="et-body-lg" data-testid="message-erreur">{contenu.message}</p>
  <p><a href={resolve("/")}>Retour à l'accueil</a></p>
</div>

<style>
  .erreur-page { box-sizing: border-box; max-inline-size: var(--et-content-max); padding: var(--et-space-2xl) var(--et-space-page-margin); }
  h1 { margin: 0 0 var(--et-space-md); color: var(--et-primary); }
  p { margin: 0 0 var(--et-space-lg); }
</style>
