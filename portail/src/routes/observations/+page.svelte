<script lang="ts">
  import { resolve } from "$app/paths";
  import { formaterDate, formaterHoraire } from "#src/observation/libelles.ts";
  let { data, form } = $props();
  // identifiant client : un double envoi du formulaire ne cree jamais deux fiches (creation idempotente cote base)
  const nouvelId = crypto.randomUUID();
  const MODE = { direct: "En direct", differe: "En différé" } as const;
  const STATUT = { brouillon: "Brouillon", valide: "Validée" } as const;

  /*
   * Suite du libelle du lien « Ouvrir », LUE par les lecteurs d'ecran seulement : sans elle, la liste de liens de la page est une suite de
   * « Ouvrir » identiques. Le nom accessible complet commence par le texte visible (« Ouvrir »), comme l'exige WCAG 2.5.3.
   * Il identifie la fiche par sa date, son heure, l'enseignant, la discipline et la classe.
   */
  const nomOuvrir = (o: { date_seance: string | null; horaire: string | null; enseignant: string | null; discipline: string; classe: string | null }) => {
    const heure = formaterHoraire(o.horaire);
    return ` la fiche du ${formaterDate(o.date_seance)}${heure ? ` à ${heure}` : ""}, ${o.enseignant ?? "enseignant non renseigné"}, ${o.discipline} · ${o.classe ?? "classe non renseignée"}`;
  };
</script>

<!-- Icones : SVG en ligne, decoratives (aria-hidden) ; le sens est toujours porte par le TEXTE a cote, jamais par l'icone ou la couleur seule. -->
{#snippet icone(nom: "horloge" | "rouvrir" | "valide" | "brouillon" | "alerte" | "info")}
  <svg class="icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    {#if nom === "horloge"}<circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
    {:else if nom === "rouvrir"}<path d="M4 12a8 8 0 1 0 3-6.2" /><path d="M4 4v5h5" />
    {:else if nom === "valide"}<path d="M5 12.5l4.5 4.5L19 7.5" />
    {:else if nom === "brouillon"}<path d="M4 20h4L19 9l-4-4L4 16z" />
    {:else if nom === "alerte"}<path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17v.5" />
    {:else}<circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8v.5" />{/if}
  </svg>
{/snippet}

<svelte:head><title>Observations — EduTrack360</title></svelte:head>

<div class="conteneur-page page et-body-lg">
  <p><a class="lien" href={resolve("/")}>← Accueil</a></p>
  <h1 class="et-headline-lg">Observations</h1>

  {#if form?.message}<p class="message erreur" role="alert">{@render icone("alerte")}<span>{form.message}</span></p>{/if}

  {#if data.peutCreer}
    <section class="carte creation" data-testid="creation">
      <h2 class="et-headline-md">Nouvelle observation</h2>
      <form method="POST" action="?/creer">
        <input type="hidden" name="id" value={nouvelId} />
        <label class="et-label-lg">Enseignant · discipline · niveau · classe
          <select class="champ et-body-lg" name="affectation" required>
            <option value="">— choisir —</option>
            {#each data.affectations as a (a.cle)}<option value={a.cle}>{a.libelle}</option>{/each}
          </select>
        </label>
        <label class="et-label-lg">Date de la séance <input class="champ et-body-lg" type="date" name="date" value={data.aujourdhui} max={data.aujourdhui} required /></label>
        <label class="et-label-lg">Heure de début de la séance <input class="champ et-body-lg" type="time" name="horaire" required />
          <span class="note et-body-md">Le délai de 48 h pour valider la fiche court depuis le début de la séance.</span></label>
        <fieldset>
          <legend class="et-label-lg">Mode de saisie (définitif : il ne pourra plus être changé)</legend>
          <label class="radio et-body-lg"><input type="radio" name="mode" value="direct" checked /> <span><b>En direct</b> — pendant la séance, avec chronomètres et compteurs</span></label>
          <label class="radio et-body-lg"><input type="radio" name="mode" value="differe" /> <span><b>En différé</b> — après la séance, à partir de vos notes (durées saisies en minutes et secondes)</span></label>
        </fieldset>
        <button type="submit" class="bouton et-label-lg">Créer la fiche</button>
      </form>
      {#if data.affectations.length === 0}<p class="message info et-body-md">{@render icone("info")}<span>Aucune affectation visible dans votre périmètre : rien à observer pour l'instant.</span></p>{/if}
    </section>
  {/if}

  <h2 class="et-headline-md">Fiches visibles ({data.observations.length})</h2>
  {#if data.observations.length === 0}
    <div class="carte vide">
      {@render icone("info")}
      <div>
        <p class="et-title-md vide-titre">Aucune observation.</p>
        <p class="note et-body-md">{data.peutCreer ? "Créez une première fiche avec le formulaire ci-dessus : elle apparaîtra ici." : "Aucune fiche n'est visible dans votre périmètre pour l'instant."}</p>
      </div>
    </div>
  {:else}
    <table data-testid="liste">
      <thead class="et-label-md"><tr><th>Séance</th><th>Enseignant</th><th>Discipline · classe</th><th>Mode</th><th>État</th><th aria-label="Actions"></th></tr></thead>
      <tbody class="et-body-md">
        {#each data.observations as o (o.id)}
          <tr>
            <td>{formaterDate(o.date_seance)}{#if formaterHoraire(o.horaire)}<br /><span class="note">{formaterHoraire(o.horaire)}</span>{/if}</td>
            <td>{o.enseignant ?? "—"}</td>
            <td>{o.discipline} · {o.classe ?? "—"}</td>
            <td>{MODE[o.mode as keyof typeof MODE]}</td>
            <td>
              <span class="badge et-label-md" class:valide={o.statut === "valide"} class:brouillon={o.statut !== "valide"}>{@render icone(o.statut === "valide" ? "valide" : "brouillon")}{STATUT[o.statut as keyof typeof STATUT]}</span>
              {#if o.hors_delai}<span class="badge alerte et-label-md">{@render icone("horloge")}hors délai 48 h</span>{/if}
              {#if o.reouverture_demandee}<span class="badge alerte et-label-md">{@render icone("rouvrir")}réouverture demandée</span>{/if}
              {#if !o.mienne}<span class="note">(autre évaluateur)</span>{/if}
            </td>
            <td><a class="lien action" href={resolve("/observations/[id]", { id: o.id })}>Ouvrir<span class="sr-only">{nomOuvrir(o)}</span></a></td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</div>

<style>
  /* Aucune couleur ni dimension en dur : tout vient des jetons --et-* (portail/src/lib/styles/tokens.css). */
  /* Largeur et marges laterales : classe commune .conteneur-page (base.css) ; ici seulement l'espacement vertical. */
  .page { color: var(--et-on-background); padding-block: var(--et-space-xl) var(--et-space-section); }
  h1, h2 { margin: var(--et-space-xl) 0 var(--et-space-md); color: var(--et-primary); }
  h1 { margin-block-start: var(--et-space-sm); color: var(--et-primary); }

  /* Focus clavier : visible sur TOUT controle (liens, boutons, champs, boutons radio). */
  :is(a, button, select, input):focus-visible {
    outline: thick solid var(--et-primary);
    outline-offset: var(--et-space-xs);
  }

  .lien { color: var(--et-primary); text-decoration: underline; }
  .lien:hover { color: var(--et-primary-container); }
  /* Cible tactile : 44 px minimum, liens compris (le lien « Accueil » et « Ouvrir »). */
  .lien { display: inline-flex; align-items: center; min-block-size: var(--et-touch-min); min-inline-size: var(--et-touch-min); }
  .action { justify-content: center; padding-inline: var(--et-space-sm); }

  /* Texte reserve aux lecteurs d'ecran : present dans l'arbre d'accessibilite, invisible et sans place a l'ecran. Ni couleur ni
     dimension ecrite en dur (la plus petite taille vient d'un jeton ; le rognage est assure par clip-path). */
  .sr-only {
    position: absolute;
    inline-size: var(--et-space-xs);
    block-size: var(--et-space-xs);
    margin: calc(var(--et-space-xs) * -1);
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }

  .carte {
    background: var(--et-surface-container-lowest);
    border: thin solid transparent; /* la carte n'est pas un controle : l'ombre la detache ; la bordure reste visible en contraste eleve */
    box-shadow: var(--et-shadow-card);
    border-radius: var(--et-radius-card);
    padding: var(--et-space-xl);
    margin-block-end: var(--et-space-xl);
  }
  .creation h2 { margin-block-start: 0; }
  /* Formulaire sur toute la largeur du conteneur : champs en colonnes (autant que la largeur le permet, au moins --et-content-max / 5 chacune),
     UNE colonne sur petit ecran. Le mode de saisie et le bouton occupent toute la ligne. Aucun point de rupture : la grille s'adapte seule. */
  form { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--et-content-max) / 5)), 1fr)); gap: var(--et-space-lg); }
  form fieldset, form .bouton { grid-column: 1 / -1; }
  label { display: block; color: var(--et-on-surface); }

  /* Champs : bordure --et-outline (jamais outline-variant, qui delimite mal), hauteur de saisie 48 px. */
  .champ {
    display: block;
    box-sizing: border-box;
    inline-size: 100%;
    min-block-size: var(--et-touch-field);
    margin-block-start: var(--et-space-xs);
    padding: var(--et-space-sm) var(--et-space-md);
    color: var(--et-on-surface);
    background: var(--et-surface-bright);
    border: medium solid var(--et-outline);
    border-radius: var(--et-radius-field);
  }
  .champ:hover { border-color: var(--et-primary-container); }

  fieldset {
    margin: 0;
    padding: var(--et-space-md) var(--et-space-lg);
    border: thin solid var(--et-outline-variant); /* regroupement decoratif ; les boutons radio portent leur propre bordure */
    border-radius: var(--et-radius-card);
  }
  legend { padding-inline: var(--et-space-sm); }
  /* Chaque option est une cible de 44 px au moins : toute la ligne est cliquable. */
  .radio { display: flex; gap: var(--et-space-md); align-items: flex-start; min-block-size: var(--et-touch-min); padding: var(--et-space-sm) 0; }
  .radio input { flex: none; inline-size: var(--et-space-xl); block-size: var(--et-space-xl); margin: 0; accent-color: var(--et-primary); }

  .bouton {
    justify-self: start;
    min-block-size: var(--et-touch-field);
    min-inline-size: var(--et-touch-min);
    padding: 0 var(--et-space-xl);
    color: var(--et-on-primary);
    background: var(--et-gradient-primary);
    border: medium solid var(--et-primary);
    border-radius: var(--et-radius-field);
    cursor: pointer;
  }
  .bouton:hover { background: var(--et-primary-container); border-color: var(--et-primary-container); }

  .note { color: var(--et-on-surface-variant); }
  label .note { display: block; margin-block-start: var(--et-space-xs); }

  /* Messages : icone + texte + bordure ; la couleur ne porte jamais seule l'information. */
  .message { display: flex; gap: var(--et-space-md); align-items: flex-start; margin: var(--et-space-lg) 0; padding: var(--et-space-md) var(--et-space-lg); border-radius: var(--et-radius-card); border-inline-start: thick solid; }
  .message.erreur { color: var(--et-on-error-container); background: var(--et-error-container); border-color: var(--et-error); }
  .message.info { color: var(--et-on-secondary-container); background: var(--et-secondary-container); border-color: var(--et-secondary); }
  .icone { flex: none; inline-size: var(--et-space-xl); block-size: var(--et-space-xl); }

  /* Etat vide : aussi soigne que la liste. */
  .vide { display: flex; gap: var(--et-space-lg); align-items: flex-start; color: var(--et-on-surface-variant); }
  .vide-titre { margin: 0 0 var(--et-space-xs); color: var(--et-on-surface); }
  .vide p { margin: 0; }

  table { inline-size: 100%; border-collapse: collapse; background: var(--et-surface-container-lowest); border-radius: var(--et-radius-card); }
  th, td { padding: var(--et-space-sm) var(--et-space-md); text-align: start; vertical-align: middle; border-block-end: thin solid var(--et-outline-variant); }
  th { color: var(--et-on-surface-variant); background: var(--et-surface-container-low); border-block-end-color: var(--et-outline); }
  td { block-size: var(--et-touch-min); }
  tbody tr:hover { background: var(--et-surface-container-low); }

  /* Pastilles d'etat : icone + TEXTE visibles ; couleurs d'accompagnement seulement. */
  .badge { display: inline-flex; gap: var(--et-space-xs); align-items: center; margin: var(--et-space-xs) var(--et-space-xs) var(--et-space-xs) 0; padding: var(--et-space-xs) var(--et-space-sm); border: thin solid; border-radius: var(--et-radius-field); white-space: nowrap; }
  .badge .icone { inline-size: var(--et-space-lg); block-size: var(--et-space-lg); }
  .badge.valide { color: var(--et-on-success-container); background: var(--et-success-container); border-color: var(--et-success); }
  .badge.brouillon { color: var(--et-on-secondary-container); background: var(--et-secondary-container); border-color: var(--et-secondary); }
  .badge.alerte { color: var(--et-on-warning-container); background: var(--et-warning-container); border-color: var(--et-warning); }
</style>
