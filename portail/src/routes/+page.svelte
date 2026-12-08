<script lang="ts">
  import { resolve } from "$app/paths";
  let { data } = $props();
  const dedans = $derived(data.connecte ? data.unites : []);
  const dehors = $derived(data.connecte ? data.total - data.unites.length : 0);
</script>

<svelte:head><title>EduTrack360 (dev)</title></svelte:head>

<main style="font-family: system-ui, sans-serif; max-width: 42rem; margin: 2rem auto; padding: 0 1rem">
  <h1>EduTrack360 <small style="color: #a60">environnement de développement</small></h1>

  {#if !data.connecte}
    {#if data.refuse}<p role="alert" style="color: #a00">Connexion refusée.</p>{/if}
    <form method="POST" action="?/login"><button type="submit">Se connecter avec Google Workspace</button></form>
  {:else}
    <p>Connecté : <strong>{data.email}</strong></p>

    <h2>Périmètre : {dedans.length} unité{dedans.length > 1 ? "s" : ""} sur {data.total}</h2>
    <ul>
      {#each dedans as u (u.code)}<li><strong>{u.code}</strong> — {u.name}</li>{/each}
    </ul>
    {#if dedans.length === 0}<p>Aucune unité : aucune donnée n'est visible.</p>{/if}

    <p data-testid="hors-perimetre" style="color: #666; border-left: 4px solid #bbb; padding-left: .75rem">
      {#if dedans.length === 0}
        <strong>Les {dehors} unité{dehors > 1 ? "s" : ""} du réseau sont hors de votre périmètre.</strong><br />
        Aucune donnée, aucun nom, aucune classe d'aucune unité n'est visible pour ce compte.
      {:else}
        <strong>{dehors} autre{dehors > 1 ? "s" : ""} unité{dehors > 1 ? "s" : ""} du réseau : hors de votre périmètre.</strong><br />
        Aucune donnée, aucun nom, aucune classe de ces unités n'est visible pour ce compte.
      {/if}
    </p>

    <p><a href={resolve("/observations")}>Observations</a></p>

    <form method="POST" action="?/logout"><button type="submit">Se déconnecter</button></form>
  {/if}
</main>
