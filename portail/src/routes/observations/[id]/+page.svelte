<script lang="ts">
  import { resolve } from "$app/paths";
  import { enhance } from "$app/forms";
  import { formaterDate, formaterHoraire } from "#src/observation/libelles.ts";
  let { data, form } = $props();
  const o = $derived(data.o);
</script>

<svelte:head><title>Fiche d'observation — EduTrack360</title></svelte:head>

<main>
  <p><a href={resolve("/observations")}>← Observations</a></p>
  <h1>{o.enseignant ?? "Enseignant"} · {o.discipline} · {o.classe ?? "—"}</h1>
  <p class="note">
    Séance du {formaterDate(o.date_seance)}{#if formaterHoraire(o.horaire)} à {formaterHoraire(o.horaire)}{/if} · {o.mode === "direct" ? "saisie en direct" : "saisie en différé"} ·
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
      <p class="score">{o.resultat?.score} / 100 — classe {o.resultat?.classe}</p>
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
  {:else if data.mienne}
    <p class="note">L'écran de saisie (mesures, chronomètres, positionnement) arrive au lot suivant. La fiche enregistrée peut déjà être soumise : le serveur la contrôle et calcule le résultat.</p>
    <form method="POST" action="?/soumettre">
      <input type="hidden" name="id" value={o.id} />
      <input type="hidden" name="revision" value={o.revision} />
      <button type="submit" class="grand">Valider la fiche</button>
    </form>
  {:else}
    <p class="note">Brouillon d'un autre évaluateur : lecture seule.</p>
  {/if}
</main>

<style>
  main { font-family: system-ui, sans-serif; max-width: 52rem; margin: 0 auto; padding: 0 1rem 4rem; }
  .note { color: #555; }
  .badge { background: #fff3cd; border: 1px solid #c90; border-radius: .3rem; padding: 0 .35rem; font-size: .85rem; }
  .erreur { border: 3px solid #a00; background: #fdeaea; padding: .6rem 1rem; border-radius: .5rem; }
  .ok { border: 2px solid #272; background: #eafbea; padding: .5rem 1rem; border-radius: .5rem; }
  .score { font-size: 2rem; font-weight: 700; }
  label { display: block; margin: .8rem 0; font-weight: 600; }
  textarea { display: block; width: 100%; box-sizing: border-box; font-size: 1.05rem; padding: .6rem; }
  .grand { min-height: 3.2rem; padding: 0 1.2rem; font-size: 1.05rem; }
</style>
