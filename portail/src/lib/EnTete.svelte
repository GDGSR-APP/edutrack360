<script lang="ts">
  import { estCleBrouillon, aEffacerALaDeconnexion, deballer } from "#src/observation/brouillon-local.ts";
  // Logo servi par le portail lui-meme (fichier du depot, copie dans le build par Vite) : aucune ressource externe (ADR 0006 et 0007).
  import logo from "#lib/assets/logo-gdgsr.png";
  import SelecteurTheme from "#lib/SelecteurTheme.svelte";

  // Donnees du layout (voir routes/+layout.server.ts) : le badge d'environnement n'est jamais ecrit en dur, il vaut null en production.
  let { email, connecte, environnement, theme, retour }: { email: string | null; connecte: boolean; environnement: string | null; theme: "system" | "light" | "dark"; retour: string } = $props();

  /**
   * Deconnexion : les donnees d'evaluation gardees dans le navigateur (copies de fiches, chronometres) ne doivent pas rester sur
   * une tablette partagee. S'il reste des modifications que le serveur n'a jamais recues, on le dit AVANT de les effacer.
   */
  function avantDeconnexion(e: SubmitEvent) {
    try {
      const cles = Object.keys(localStorage);
      const enAttente = cles.filter((k) => estCleBrouillon(k) && deballer(localStorage.getItem(k)) !== null).length;
      if (enAttente > 0 && !confirm(`${enAttente} fiche(s) ont des modifications non enregistrées sur le serveur. Se déconnecter les supprimera de cet appareil.

Se déconnecter quand même ?`)) {
        e.preventDefault();
        return;
      }
      for (const k of cles) if (aEffacerALaDeconnexion(k)) localStorage.removeItem(k);
    } catch { /* stockage indisponible : rien a effacer */ }
  }
</script>

<!-- Lien d'evitement : premier arret de Tab, visible seulement au focus (voir base.css). Les <main> des pages portent id="contenu". -->
<a class="evitement" href="#contenu">Aller au contenu</a>

<!-- Le nom de l'application n'est PAS un titre : le titre de la page est son <h1>. -->
<header class="entete">
  <div class="marque">
    <span class="plaque"><img class="logo" src={logo} alt="GDGSR" /></span>
    <span class="nom et-title-md">EduTrack360</span>
    {#if environnement}<span class="env et-label-md" data-testid="environnement">{environnement}</span>{/if}
  </div>
  <div class="outils">
    {#if email}<span class="email et-body-md" data-testid="courriel">{email}</span>{/if}
    <SelecteurTheme courant={theme} {retour} />
    {#if connecte}
      <form method="POST" action="/?/logout" onsubmit={avantDeconnexion}><button type="submit" class="et-label-md">Se déconnecter</button></form>
    {/if}
  </div>
</header>
<div class="filet" aria-hidden="true"></div>

<style>
  /* Aucune couleur ni dimension en dur : tout vient des jetons --et-* (portail/src/lib/styles/tokens.css). */
  .entete {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--et-space-md) var(--et-space-xl);
    padding: var(--et-space-md) max(var(--et-space-page-margin), calc((100% - var(--et-content-max)) / 2));
    background: var(--et-surface-container-lowest);
    color: var(--et-on-surface);
  }
  .marque, .outils { display: flex; flex-wrap: wrap; align-items: center; gap: var(--et-space-md); }

  /* Le logo est bleu : il reste lisible sur sa plaque, y compris en theme sombre. 40 px de haut = 24 + 16 (deux jetons d'espacement). */
  .plaque { display: inline-flex; padding: var(--et-space-xs) var(--et-space-sm); background: var(--et-logo-plaque); border-radius: var(--et-radius-field); }
  .logo { display: block; block-size: calc(var(--et-space-xl) + var(--et-space-lg)); inline-size: auto; }
  .nom { color: var(--et-primary); }

  /* Badge d'environnement : texte + contour, jamais la couleur seule. Absent en production. */
  .env { padding: var(--et-space-xs) var(--et-space-sm); color: var(--et-on-warning-container); background: var(--et-warning-container); border: thin solid var(--et-warning); border-radius: var(--et-radius-field); }
  .email { color: var(--et-on-surface-variant); overflow-wrap: anywhere; }

  /*
   * Filet de marque sous le bandeau : 70 % bleu du logo, puis 30 % orange du logo. DECORATIF seulement (l'orange fait 2,2:1 sur blanc :
   * il ne porte ni texte, ni controle, ni information). Hauteur = --et-strip-height (3 px), sur une propriete de TAILLE.
   */
  .filet {
    block-size: var(--et-strip-height);
    background-image: linear-gradient(to right, var(--et-primary) 70%, var(--et-accent) 70%);
  }
</style>
