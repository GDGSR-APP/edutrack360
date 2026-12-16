<script lang="ts">
  import { resolve } from "$app/paths";
  import EnTete from "#lib/EnTete.svelte";
  import MenuTheme from "#lib/MenuTheme.svelte";
  import logo from "#lib/assets/logo-gdgsr.png";
  let { data } = $props();
  const dedans = $derived(data.connecte ? data.unites : []);
  const dehors = $derived(data.connecte ? data.total - data.unites.length : 0);
</script>

<!-- Icones : SVG en ligne, decoratives (aria-hidden) ; le sens est toujours porte par le TEXTE a cote, jamais par l'icone ou la couleur seule. -->
{#snippet icone(nom: "alerte" | "sablier")}
  <svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    {#if nom === "alerte"}<path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17v.5" />
    {:else}<path d="M6 3h12M6 21h12" /><path d="M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9" />{/if}
  </svg>
{/snippet}

<svelte:head><title>{data.connecte ? "Accueil" : "Connexion"} — EduTrack360</title></svelte:head>

{#if !data.connecte}
  <a class="evitement" href="#contenu">Aller au contenu</a>
  <div class="connexion">
    <!-- Menu de theme : en haut a droite de la page, au-dessus de la moitie droite, hors de la carte. -->
    <div class="coin-theme"><MenuTheme courant={data.theme} retour={data.retour} /></div>
    <!-- Panneau de marque : degrade du logo, decor par jetons. Le logo bleu reste lisible sur sa plaque blanche. -->
    <header class="panneau">
      <div class="marque">
        <span class="plaque"><img class="logo" src={logo} alt="GDGSR" /></span>
        <span class="nom et-title-md">EduTrack360</span>
      </div>
      <div class="slogan">
        <h1 class="et-display-md">Mieux suivre pour mieux accompagner.</h1>
        <p class="et-body-lg">La plateforme de pilotage pédagogique du réseau GDGSR.</p>
      </div>
    </header>

    <main id="contenu" class="zone-carte">
      <div class="carte">
        {#if data.environnement}<p class="env et-label-md" data-testid="environnement">{data.environnement}</p>{/if}
        <h2 class="et-headline-md">Connexion</h2>
        <p class="aide et-body-md">Utilisez votre compte Google Workspace professionnel.</p>
        {#if data.refuse}<p class="message erreur" role="alert">{@render icone("alerte")}<span>Connexion refusée.</span></p>{/if}
        <form method="POST" action="?/login"><button type="submit" class="bouton et-label-lg">Se connecter avec Google Workspace</button></form>
        <p class="note et-body-md"><span>Accès réservé au personnel autorisé.</span>{#if data.donneesFictives}<span class="fictives">Données fictives en développement.</span>{/if}</p>
      </div>
    </main>
  </div>
{:else}
  <EnTete email={data.email} connecte={true} environnement={data.environnement} theme={data.theme} retour={data.retour} />

  <main id="contenu" class="accueil">
    <h1 class="et-headline-lg">Accueil</h1>

    <section class="carte perimetre" aria-labelledby="titre-perimetre">
      <h2 id="titre-perimetre" class="et-display-md">Périmètre : {dedans.length} unité{dedans.length > 1 ? "s" : ""} sur {data.total}</h2>
      <ul class="unites">
        {#each dedans as u (u.code)}<li><strong>{u.code}</strong> — {u.name}</li>{/each}
      </ul>
      {#if dedans.length === 0}<p>Aucune unité : aucune donnée n'est visible.</p>{/if}

      <p data-testid="hors-perimetre" class="hors-perimetre">
        {#if dedans.length === 0}
          <strong>Les {dehors} unité{dehors > 1 ? "s" : ""} du réseau sont hors de votre périmètre.</strong><br />
          Aucune donnée, aucun nom, aucune classe d'aucune unité n'est visible pour ce compte.
        {:else}
          <strong>{dehors} autre{dehors > 1 ? "s" : ""} unité{dehors > 1 ? "s" : ""} du réseau : hors de votre périmètre.</strong><br />
          Aucune donnée, aucun nom, aucune classe de ces unités n'est visible pour ce compte.
        {/if}
      </p>
    </section>

    <section aria-labelledby="titre-modules">
      <h2 id="titre-modules" class="et-headline-md">Modules</h2>
      <ul class="modules" data-testid="modules">
        {#each data.modules as m (m.id)}
          <li class="module" class:preparation={m.etat !== "disponible"} data-testid={`module-${m.id}`}>
            {#if m.etat === "disponible" && m.href}
              <h3 class="et-title-md"><a class="lien-carte" href={resolve(m.href)}>{m.titre}</a></h3>
            {:else}
              <h3 class="et-title-md">{m.titre}</h3>
            {/if}
            <p class="et-body-md">{m.description}</p>
            {#if m.etat !== "disponible"}<p class="etat et-label-md">{@render icone("sablier")}<span>En préparation</span></p>{/if}
          </li>
        {/each}
      </ul>
    </section>
  </main>
{/if}

<style>
  /* Aucune couleur ni dimension en dur : tout vient des jetons --et-* (tokens.css). Seule exception, par necessite : les points de rupture
     des requetes de media, ou une variable CSS n'est pas utilisable. */
  .icone { flex: none; inline-size: var(--et-space-xl); block-size: var(--et-space-xl); }

  .carte {
    padding: var(--et-space-xl);
    color: var(--et-on-surface);
    background: var(--et-surface-container-lowest);
    border: thin solid transparent; /* la carte n'est pas un controle : l'ombre la detache ; la bordure reste visible en contraste eleve */
    border-radius: var(--et-radius-card);
    box-shadow: var(--et-shadow-card);
  }
  .message { display: flex; gap: var(--et-space-md); align-items: flex-start; margin: var(--et-space-lg) 0; padding: var(--et-space-md) var(--et-space-lg); border-radius: var(--et-radius-field); border-inline-start: thick solid; }
  .message.erreur { color: var(--et-on-error-container); background: var(--et-error-container); border-color: var(--et-error); }
  .bouton {
    min-block-size: var(--et-touch-field);
    padding: 0 var(--et-space-xl);
    color: var(--et-on-primary);
    background: var(--et-gradient-primary);
    border: medium solid var(--et-primary);
  }
  .bouton:hover { background: var(--et-primary-container); border-color: var(--et-primary-container); }

  /* ---------------------------------------------------------------- connexion : deux parties, une colonne sur ecran etroit */
  .connexion { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); min-block-size: 100dvh; }
  .panneau {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: var(--et-space-2xl);
    /* Ecran etroit : le bouton de theme (coin haut droit) surplombe le panneau ; on lui reserve sa place pour ne rien recouvrir. */
    padding: calc(var(--et-space-md) + var(--et-touch-min) + var(--et-space-md)) var(--et-space-page-margin) var(--et-space-2xl);
    color: var(--et-on-marque);
    background:
      radial-gradient(circle at 12% 8%, var(--et-deco-2), transparent 45%),
      radial-gradient(circle at 92% 88%, var(--et-deco-1), transparent 50%),
      linear-gradient(135deg, var(--et-marque-debut), var(--et-marque-fin));
  }
  .marque { display: flex; flex-wrap: wrap; align-items: center; gap: var(--et-space-md); }
  .plaque { display: inline-flex; padding: var(--et-space-xs) var(--et-space-sm); background: var(--et-logo-plaque); border-radius: var(--et-radius-field); }
  /* 40 px de haut = 24 + 16 (deux jetons d'espacement). */
  .logo { display: block; block-size: calc(var(--et-space-xl) + var(--et-space-lg)); inline-size: auto; }
  .nom { color: var(--et-on-marque); }
  .slogan h1 { margin: 0 0 var(--et-space-lg); color: var(--et-on-marque); }
  .slogan p { margin: 0; color: var(--et-on-marque); }

  .zone-carte { display: grid; place-items: center; padding: var(--et-space-2xl) var(--et-space-page-margin); }
  .zone-carte .carte { inline-size: 100%; max-inline-size: calc(var(--et-content-max) / 3); }
  .zone-carte h2 { margin: 0 0 var(--et-space-lg); color: var(--et-primary); }
  .env { display: inline-block; margin: 0 0 var(--et-space-md); padding: var(--et-space-xs) var(--et-space-sm); color: var(--et-on-warning-container); background: var(--et-warning-container); border: thin solid var(--et-warning); border-radius: var(--et-radius-field); }
  .aide { margin: 0 0 var(--et-space-lg); color: var(--et-on-surface-variant); }
  .note { margin: var(--et-space-lg) 0 0; color: var(--et-on-surface-variant); }
  .fictives { display: block; }
  /* Coin haut droit de la page : au-dessus de la moitie droite sur grand ecran, au-dessus du panneau sur ecran etroit (le bouton a son propre fond). */
  .coin-theme { position: absolute; inset-block-start: var(--et-space-md); inset-inline-end: var(--et-space-page-margin); z-index: 1; }
  @media (min-width: 60em) {
    .connexion { grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); }
    .panneau { padding: var(--et-space-2xl); }
  }

  /* ---------------------------------------------------------------- accueil */
  .accueil {
    box-sizing: border-box;
    padding: var(--et-space-xl) max(var(--et-space-page-margin), calc((100% - var(--et-content-max)) / 2)) var(--et-space-section);
  }
  .accueil h1, .accueil h2 { margin: var(--et-space-xl) 0 var(--et-space-md); color: var(--et-primary); }
  .accueil h1 { margin-block-start: var(--et-space-sm); }
  .perimetre h2 { margin-block-start: 0; }
  .unites { margin: 0 0 var(--et-space-lg); padding-inline-start: var(--et-space-xl); }
  .hors-perimetre { margin: 0; padding-inline-start: var(--et-space-md); color: var(--et-on-surface-variant); border-inline-start: thick solid var(--et-outline); }

  .modules { display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(var(--et-content-max) / 5), 1fr)); gap: var(--et-space-lg); margin: 0; padding: 0; list-style: none; }
  .module { position: relative; padding: var(--et-space-lg); color: var(--et-on-surface); background: var(--et-surface-container-lowest); border: thin solid transparent; border-radius: var(--et-radius-card); box-shadow: var(--et-shadow-card); }
  .module h3 { margin: 0 0 var(--et-space-sm); font-family: var(--et-font-title); color: var(--et-primary); }
  .module p { margin: 0; color: var(--et-on-surface-variant); }
  /* Toute la carte est cliquable : le lien du titre etend sa zone a la carte (cible tactile large). */
  .lien-carte::after { content: ""; position: absolute; inset: 0; border-radius: var(--et-radius-card); }
  /* « En preparation » : carte NON cliquable, distinguee par un fond different et un libelle avec icone (pas par la couleur seule). */
  .module.preparation { background: var(--et-surface-container-low); }
  .module .etat { display: flex; gap: var(--et-space-sm); align-items: center; margin-block-start: var(--et-space-md); color: var(--et-on-surface); }
  .etat .icone { inline-size: var(--et-space-lg); block-size: var(--et-space-lg); }
</style>
