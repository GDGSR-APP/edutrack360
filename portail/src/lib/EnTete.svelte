<script lang="ts">
  import { estCleBrouillon, aEffacerALaDeconnexion, deballer } from "#src/observation/brouillon-local.ts";
  // Logo servi par le portail lui-meme (fichier du depot, copie dans le build par Vite) : aucune ressource externe (ADR 0006 et 0007).
  import logo from "#lib/assets/logo-gdgsr.png";
  import MenuTheme from "#lib/MenuTheme.svelte";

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

<!-- Le lien d'evitement et le <main id="contenu"> sont poses UNE fois par le layout racine (ADR 0009). Cet en-tete n'est PAS collant. -->
<!-- Le nom de l'application n'est PAS un titre : le titre de la page est son <h1>. -->
<header class="entete">
  <!-- Le fond occupe toute la largeur ; le contenu porte le conteneur commun (base.css), comme le contenu des pages : memes bords gauche et droit. -->
  <div class="conteneur-page contenu-entete">
  <div class="marque">
    <span class="plaque"><img class="logo" src={logo} alt="GDGSR" /></span>
    <span class="nom et-title-md">EduTrack360</span>
    {#if environnement}<span class="env et-label-md" data-testid="environnement">{environnement}</span>{/if}
  </div>
  <div class="outils">
    <MenuTheme courant={theme} {retour} />
    {#if email}<span class="email et-body-md" data-testid="courriel">{email}</span>{/if}
    {#if connecte}
      <form method="POST" action="/?/logout" onsubmit={avantDeconnexion}><button type="submit" class="et-label-md">Se déconnecter</button></form>
    {/if}
  </div>
  </div>
</header>
<div class="filet" aria-hidden="true"></div>

<style>
  /* Aucune couleur ni dimension en dur : tout vient des jetons --et-* (portail/src/lib/styles/tokens.css). */
  .entete {
    background: var(--et-surface-container-lowest);
    color: var(--et-on-surface);
  }
  .contenu-entete {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--et-space-md) var(--et-space-xl);
    padding-block: var(--et-space-md);
  }
  .marque, .outils { display: flex; flex-wrap: wrap; align-items: center; gap: var(--et-space-md); }

  /* Le logo est bleu : il reste lisible sur sa plaque, y compris en theme sombre. 40 px de haut = 24 + 16 (deux jetons d'espacement). */
  /* La plaque deborde de sa propre marge interne vers la marge de page : c'est le LOGO (pas la plaque) qui s'aligne sur le bord du contenu. */
  .plaque { display: inline-flex; padding: var(--et-space-xs) var(--et-space-sm); margin-inline-start: calc(var(--et-space-sm) * -1); background: var(--et-logo-plaque); border-radius: var(--et-radius-field); }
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
