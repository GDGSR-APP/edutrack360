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

<!-- Icones : SVG en ligne, decoratives (aria-hidden) ; le sens est toujours porte par le TEXTE a cote, jamais par l'icone ou la couleur seule. -->
{#snippet alerte()}
  <svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17v.5" /></svg>
{/snippet}

<svelte:head><title>Fiche d'observation — EduTrack360</title></svelte:head>

<div class="conteneur-page page et-body-lg">
  <p><a class="lien" href={resolve("/observations")}>← Observations</a></p>
  <h1 class="et-headline-lg">{o.enseignant ?? "Enseignant"} · {o.discipline} · {o.classe ?? "—"}</h1>
  <p class="note">
    Séance du {quand} · {o.mode === "direct" ? "saisie en direct" : "saisie en différé"} ·
    <b data-testid="statut">{o.statut === "valide" ? "Validée (lecture seule)" : "Brouillon"}</b>
    {#if o.hors_delai}<span class="badge et-label-md">hors délai 48 h</span>{/if}
  </p>

  {#if form?.message}
    <div class="erreur" role="alert">
      {@render alerte()}
      <div>
        <p>{form.message}</p>
        {#if form.details?.length}<ul>{#each form.details as d, i (i)}<li>{d}</li>{/each}</ul>{/if}
        {#if form.cause === "conflit"}<p><a class="lien" href={resolve("/observations/[id]", { id: o.id })} data-sveltekit-reload>Recharger la fiche</a></p>{/if}
      </div>
    </div>
  {/if}
  {#if form?.ok}<p class="ok" role="status">{form.ok}</p>{/if}

  {#if o.statut === "valide"}
    <section class="carte" data-testid="resultat">
      <h2 class="et-headline-md">Résultat</h2>
      <p class="score et-display-md">{o.resultat?.score} / 100 — classe {o.resultat?.classe} <Provisoire /></p>
      <p class="note">Calculé par le serveur à la validation.</p>
    </section>
    {#if data.mienne && !o.reouverture_demandee}
      <form method="POST" action="?/demander" use:enhance>
        <label class="et-label-lg">Motif de la demande de réouverture <textarea class="champ et-body-lg" name="motif" rows="3" required></textarea></label>
        <div class="actions"><button type="submit" class="bouton et-label-lg">Demander la réouverture</button></div>
      </form>
    {/if}
    {#if o.reouverture_demandee}<p class="note">Une demande de réouverture est en attente.</p>{/if}
    {#if data.peutDecider}
      <form method="POST" action="?/decider" use:enhance>
        <label class="et-label-lg">Commentaire (facultatif) <textarea class="champ et-body-lg" name="commentaire" rows="2"></textarea></label>
        <div class="actions">
          <button type="submit" class="bouton et-label-lg" name="decision" value="autoriser">Autoriser la réouverture</button>
          <button type="submit" class="et-label-lg" name="decision" value="refuser">Refuser</button>
        </div>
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
  /* Aucune couleur ni dimension en dur : tout vient des jetons --et-* (portail/src/lib/styles/tokens.css).
     Largeur et marges laterales : classe commune .conteneur-page (base.css). Les blocs collants de EditeurFiche exigent que cette page
     et ses ancetres ne posent NI overflow, NI transform, NI filter, NI contain. */
  .page { color: var(--et-on-background); padding-block: var(--et-space-xl) var(--et-space-section); }
  h1 { margin: var(--et-space-sm) 0 var(--et-space-md); color: var(--et-primary); }
  h2 { margin: 0 0 var(--et-space-md); color: var(--et-primary); }

  .lien { display: inline-flex; align-items: center; min-block-size: var(--et-touch-min); min-inline-size: var(--et-touch-min); }
  .note { color: var(--et-on-surface-variant); }
  .badge { display: inline-flex; align-items: center; padding: var(--et-space-xs) var(--et-space-sm); color: var(--et-on-warning-container); background: var(--et-warning-container); border: thin solid var(--et-warning); border-radius: var(--et-radius-field); }

  .icone { flex: none; inline-size: var(--et-space-xl); block-size: var(--et-space-xl); }

  /* Messages : icone + texte + bordure ; la couleur ne porte jamais seule l'information. */
  .erreur, .ok { margin: var(--et-space-lg) 0; padding: var(--et-space-md) var(--et-space-lg); border-radius: var(--et-radius-card); border-inline-start: thick solid; }
  .erreur { display: flex; gap: var(--et-space-md); align-items: flex-start; color: var(--et-on-error-container); background: var(--et-error-container); border-color: var(--et-error); }
  .erreur p, .erreur ul { margin: 0; }
  .erreur p + p, .erreur ul { margin-block-start: var(--et-space-sm); }
  .erreur ul { padding-inline-start: var(--et-space-xl); }
  .ok { color: var(--et-on-success-container); background: var(--et-success-container); border-color: var(--et-success); font-weight: 700; }

  .carte { margin-block: var(--et-space-lg); padding: var(--et-space-xl); background: var(--et-surface-container-lowest); border: thin solid transparent; border-radius: var(--et-radius-card); box-shadow: var(--et-shadow-card); }
  .carte .note { margin: 0; }
  .score { margin: 0 0 var(--et-space-sm); color: var(--et-on-surface); }

  form { display: grid; gap: var(--et-space-md); max-inline-size: calc(var(--et-content-max) / 2); margin-block: var(--et-space-lg); }
  label { display: block; color: var(--et-on-surface); }
  .champ {
    display: block;
    box-sizing: border-box;
    inline-size: 100%;
    margin-block-start: var(--et-space-xs);
    padding: var(--et-space-sm) var(--et-space-md);
    color: var(--et-on-surface);
    background: var(--et-surface-bright);
    border: medium solid var(--et-outline);
    border-radius: var(--et-radius-field);
    font: inherit;
    font-weight: 400;
  }
  .champ:hover { border-color: var(--et-primary-container); }
  .actions { display: flex; flex-wrap: wrap; gap: var(--et-space-md); }
  .bouton { min-block-size: var(--et-touch-field); padding-inline: var(--et-space-xl); color: var(--et-on-primary); background: var(--et-gradient-primary); border-color: var(--et-primary); }
  .bouton:hover { background: var(--et-primary-container); border-color: var(--et-primary-container); }
</style>
