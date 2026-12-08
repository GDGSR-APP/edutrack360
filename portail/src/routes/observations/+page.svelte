<script lang="ts">
  import { resolve } from "$app/paths";
  import { formaterDate, formaterHoraire } from "#src/observation/libelles.ts";
  let { data, form } = $props();
  // identifiant client : un double envoi du formulaire ne cree jamais deux fiches (creation idempotente cote base)
  const nouvelId = crypto.randomUUID();
  const MODE = { direct: "En direct", differe: "En différé" } as const;
  const STATUT = { brouillon: "Brouillon", valide: "Validée" } as const;
</script>

<svelte:head><title>Observations — EduTrack360</title></svelte:head>

<main>
  <p><a href={resolve("/")}>← Accueil</a></p>
  <h1>Observations</h1>

  {#if form?.message}<p class="erreur" role="alert">{form.message}</p>{/if}

  {#if data.peutCreer}
    <section data-testid="creation">
      <h2>Nouvelle observation</h2>
      <form method="POST" action="?/creer">
        <input type="hidden" name="id" value={nouvelId} />
        <label>Enseignant · discipline · niveau · classe
          <select name="affectation" required>
            <option value="">— choisir —</option>
            {#each data.affectations as a (a.cle)}<option value={a.cle}>{a.libelle}</option>{/each}
          </select>
        </label>
        <label>Date de la séance <input type="date" name="date" value={data.aujourdhui} max={data.aujourdhui} required /></label>
        <label>Heure de début de la séance <input type="time" name="horaire" required />
          <span class="note">Le délai de 48 h pour valider la fiche court depuis le début de la séance.</span></label>
        <fieldset>
          <legend>Mode de saisie (définitif : il ne pourra plus être changé)</legend>
          <label class="radio"><input type="radio" name="mode" value="direct" checked /> <span><b>En direct</b> — pendant la séance, avec chronomètres et compteurs</span></label>
          <label class="radio"><input type="radio" name="mode" value="differe" /> <span><b>En différé</b> — après la séance, à partir de vos notes (durées saisies en minutes et secondes)</span></label>
        </fieldset>
        <button type="submit" class="grand">Créer la fiche</button>
      </form>
      {#if data.affectations.length === 0}<p class="note">Aucune affectation visible dans votre périmètre : rien à observer pour l'instant.</p>{/if}
    </section>
  {/if}

  <h2>Fiches visibles ({data.observations.length})</h2>
  {#if data.observations.length === 0}
    <p class="note">Aucune observation.</p>
  {:else}
    <table data-testid="liste">
      <thead><tr><th>Séance</th><th>Enseignant</th><th>Discipline · classe</th><th>Mode</th><th>État</th><th></th></tr></thead>
      <tbody>
        {#each data.observations as o (o.id)}
          <tr>
            <td>{formaterDate(o.date_seance)}{#if formaterHoraire(o.horaire)}<br /><span class="note">{formaterHoraire(o.horaire)}</span>{/if}</td>
            <td>{o.enseignant ?? "—"}</td>
            <td>{o.discipline} · {o.classe ?? "—"}</td>
            <td>{MODE[o.mode as keyof typeof MODE]}</td>
            <td>
              {STATUT[o.statut as keyof typeof STATUT]}
              {#if o.hors_delai}<span class="badge">hors délai 48 h</span>{/if}
              {#if o.reouverture_demandee}<span class="badge">réouverture demandée</span>{/if}
              {#if !o.mienne}<span class="note">(autre évaluateur)</span>{/if}
            </td>
            <td><a href={resolve("/observations/[id]", { id: o.id })}>Ouvrir</a></td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</main>

<style>
  main { font-family: system-ui, sans-serif; max-width: 64rem; margin: 0 auto; padding: 0 1rem 4rem; }
  label { display: block; margin: .8rem 0; font-weight: 600; }
  select, input[type="date"], input[type="time"] { display: block; width: 100%; box-sizing: border-box; font-size: 1.05rem; padding: .6rem; min-height: 3rem; }
  fieldset { border: 2px solid #99a; border-radius: .5rem; margin: 1rem 0; }
  .radio { display: flex; gap: .6rem; align-items: flex-start; font-weight: 400; }
  .radio input { margin-top: .35rem; }
  .grand { min-height: 3.2rem; padding: 0 1.2rem; font-size: 1.05rem; }
  .erreur { border: 3px solid #a00; background: #fdeaea; padding: .6rem 1rem; border-radius: .5rem; }
  .note { color: #555; }
  .badge { background: #fff3cd; border: 1px solid #c90; border-radius: .3rem; padding: 0 .35rem; font-size: .85rem; margin-left: .3rem; }
  table { border-collapse: collapse; width: 100%; }
  td, th { border: 1px solid #bbb; padding: .3rem .6rem; text-align: left; }
</style>
