<script lang="ts">
  import { resolve } from "$app/paths";
  import { enhance } from "$app/forms";
  import { formaterDate, formaterHoraire } from "#src/observation/libelles.ts";
  import EditeurFiche from "#lib/EditeurFiche.svelte";
  import Provisoire from "#lib/Provisoire.svelte";
  let { data, form } = $props();
  const o = $derived(data.o);
  // construit en script : une espace en tete de bloc {#if} serait supprimee par le compilateur (« 2026à 15 h 40 »)
  const quand = $derived(`${formaterDate(o.date_seance)}${formaterHoraire(o.horaire) ? ` à ${formaterHoraire(o.horaire)}` : ""}`);
</script>

<svelte:head><title>Fiche d'observation — EduTrack360</title></svelte:head>

<div class="page">
  <p><a href={resolve("/observations")}>← Observations</a></p>
  <h1>{o.enseignant ?? "Enseignant"} · {o.discipline} · {o.classe ?? "—"}</h1>
  <p class="note">
    Séance du {quand} · {o.mode === "direct" ? "saisie en direct" : "saisie en différé"} ·
    <b data-testid="statut">{o.statut === "valide" ? "Validée (lecture seule)" : "Brouillon"}</b>
    {#if o.hors_delai}<span class="badge">hors délai 48 h</span>{/if}
  </p>

  {#if form?.message}
    <div class="erreur" role="alert">
      <p>{form.message}</p>
      {#if form.details?.length}<ul>{#each form.details as d, i (i)}<li>{d}</li>{/each}</ul>{/if}
      {#if form.cause === "conflit"}<p><a href={resolve("/observations/[id]", { id: o.id })} data-sveltekit-reload>Recharger la fiche</a></p>{/if}
    </div>
  {/if}
  {#if form?.ok}<p class="ok" role="status">{form.ok}</p>{/if}

  {#if o.statut === "valide"}
    <section data-testid="resultat">
      <h2>Résultat</h2>
      <p class="score">{o.resultat?.score} / 100 — classe {o.resultat?.classe} <Provisoire /></p>
      <p class="note">Calculé par le serveur à la validation.</p>
    </section>
    {#if data.mienne && !o.reouverture_demandee}
      <form method="POST" action="?/demander" use:enhance>
        <label>Motif de la demande de réouverture <textarea name="motif" rows="3" required></textarea></label>
        <button type="submit">Demander la réouverture</button>
      </form>
    {/if}
    {#if o.reouverture_demandee}<p class="note">Une demande de réouverture est en attente.</p>{/if}
    {#if data.peutDecider}
      <form method="POST" action="?/decider" use:enhance>
        <label>Commentaire (facultatif) <textarea name="commentaire" rows="2"></textarea></label>
        <button type="submit" name="decision" value="autoriser">Autoriser la réouverture</button>
        <button type="submit" name="decision" value="refuser">Refuser</button>
      </form>
    {/if}
  {:else if !data.mienne}
    <p class="note">Brouillon d'un autre évaluateur : lecture seule.</p>
  {/if}

  <!-- la fiche en entier, en lecture seule si elle est validee ou n'est pas la sienne ; remontee a chaque changement d'etat reel -->
  {#key `${o.id}:${o.revision}:${o.statut}`}
    <EditeurFiche {o} referentiel={data.referentiel} userId={data.userId} editable={data.mienne && o.statut === "brouillon"} />
  {/key}
</div>

<style>
  .page { font-family: system-ui, sans-serif; max-width: 52rem; margin: 0 auto; padding: 0 1rem 4rem; }
  .note { color: #555; }
  .badge { background: #fff3cd; border: 1px solid #c90; border-radius: .3rem; padding: 0 .35rem; font-size: .85rem; }
  .erreur { border: 3px solid #a00; background: #fdeaea; padding: .6rem 1rem; border-radius: .5rem; }
  .ok { border: 2px solid #272; background: #eafbea; padding: .5rem 1rem; border-radius: .5rem; }
  .score { font-size: 2rem; font-weight: 700; }
  label { display: block; margin: .8rem 0; font-weight: 600; }
  textarea { display: block; width: 100%; box-sizing: border-box; font-size: 1.05rem; padding: .6rem; }
</style>
