<script lang="ts">
  // Logo servi par le portail lui-meme (fichier du depot, copie dans le build par Vite) : aucune ressource externe (ADR 0006 et 0007).
  import logo from "#lib/assets/logo-gdgsr.png";
</script>

<!-- Bandeau d'en-tete : logo a gauche, nom de l'application a droite, filet de marque dessous. Employe page par page, pas dans le layout. -->
<header class="entete">
  <img class="logo" src={logo} alt="GDGSR" />
  <span class="nom et-headline-md">EduTrack360</span>
</header>
<div class="filet" aria-hidden="true"></div>

<style>
  /* Aucune couleur ni dimension en dur : tout vient des jetons --et-* (portail/src/lib/styles/tokens.css). */
  .entete {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--et-space-lg);
    padding: var(--et-space-md) max(var(--et-space-page-margin), calc((100% - var(--et-content-max)) / 2));
    background: var(--et-surface-container-lowest);
  }

  /* 40 px de haut : 24 + 16, deux jetons d'espacement. La largeur suit les proportions du fichier. */
  .logo { display: block; block-size: calc(var(--et-space-xl) + var(--et-space-lg)); inline-size: auto; }
  .nom { color: var(--et-primary); }

  /*
   * Filet de marque sous le bandeau : 70 % bleu du logo, puis 30 % orange du logo. DECORATIF seulement (l'orange fait 2,2:1 sur blanc :
   * il ne porte ni texte, ni controle, ni information). L'epaisseur est le mot-cle CSS `medium` (3 px), portee par une bordure transparente
   * sous laquelle le degrade a arrets nets est peint (background-origin: border-box).
   */
  .filet {
    block-size: 0;
    border-block-start: medium solid transparent;
    background-image: linear-gradient(to right, var(--et-primary) 70%, var(--et-accent) 70%);
    background-origin: border-box;
  }
</style>
