<script lang="ts">
  import { onMount } from "svelte";
  import { clesAPurger } from "#src/observation/brouillon-local.ts";
  import EnTete from "#lib/EnTete.svelte";

  /*
   * Jetons visuels (ADR 0006) et polices AUTO-HEBERGEES, chargés ici UNE SEULE FOIS pour toutes les pages. Aucune ressource externe :
   * les fichiers de police sont copiés dans le build par Vite. Seules les graisses qu'utilisent les jetons sont importées
   * (sous-ensemble latin : le français).
   *   Schibsted Grotesk 600 / 700 : titres        PT Sans 400 / 700 : texte et libellés        Source Code Pro 600 / 700 : chiffres
   */
  import "#lib/styles/tokens.css";
  import "#lib/styles/base.css";
  import "@fontsource/schibsted-grotesk/latin-600.css";
  import "@fontsource/schibsted-grotesk/latin-700.css";
  import "@fontsource/pt-sans/latin-400.css";
  import "@fontsource/pt-sans/latin-700.css";
  import "@fontsource/source-code-pro/latin-600.css";
  import "@fontsource/source-code-pro/latin-700.css";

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

<!--
  Structure commune (ADR 0009) : UN lien d'evitement, l'en-tete SEULEMENT quand une session existe (la connexion garde son panneau de marque
  et son menu de theme), et UN seul <main id="contenu"> autour de toutes les pages. Les pages ne fournissent que leur <h1> et leur contenu.
  L'en-tete n'est pas collant : les blocs collants de EditeurFiche supposent le haut de la page.
  Les gardes de session et de role restent dans chaque load et chaque action : une action ne passe pas par le load du layout.
-->
<a class="evitement" href="#contenu">Aller au contenu</a>
{#if data.sessionUserId}
  <EnTete email={data.email} connecte={true} environnement={data.environnement} theme={data.theme} retour={data.retour} />
{/if}
<main id="contenu">
  {@render children()}
</main>
