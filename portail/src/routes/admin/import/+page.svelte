<script lang="ts">
  import { resolve } from "$app/paths";
  import { titrePage } from "#lib/environnement.ts";
  // `data` : donnees du layout (environnement). Le titre n'ecrit plus « (dev) » en dur (ADR 0008, point 6).
  let { data, form } = $props();
  const sortie = $derived(form?.sortie ?? null);
</script>

<svelte:head><title>{titrePage("Import des affectations", data.environnement)}</title></svelte:head>

<main style="font-family: system-ui, sans-serif; max-width: 52rem; margin: 2rem auto; padding: 0 1rem">
  <p><a href={resolve("/")}>← Accueil</a></p>
  <h1>Import des affectations enseignant – classe – matière</h1>

  <form method="POST" action="?/apercu" enctype="multipart/form-data">
    <p>
      <label>Canevas d'affectations (.xlsx)
        <input type="file" name="fichier" accept=".xlsx" required />
      </label>
    </p>
    <button type="submit">Vérifier le fichier</button>
    <p style="color: #555; font-size: .9rem">
      La vérification n'écrit rien. L'import n'est proposé que si le fichier ne contient aucune ligne à corriger.
    </p>
  </form>

  {#if sortie?.type === "refus_fichier"}
    <!-- REFUS DE FICHIER : le fichier lui-même est inutilisable ; aucune ligne n'a été examinée. -->
    <section data-testid="refus-fichier" role="alert" style="margin-top: 1.5rem; border: 3px solid #a00; background: #fdeaea; padding: 1rem">
      <h2 style="margin-top: 0; color: #a00">⛔ FICHIER REFUSÉ — {sortie.titre}</h2>
      <p><strong>Aucune ligne n'a été examinée.</strong> Le problème vient du fichier, pas de son contenu.</p>
      <p><strong>À faire :</strong> {sortie.consigne}</p>
      {#if sortie.detail}<p style="color: #555; font-size: .85rem">Détail technique : {sortie.detail} ({sortie.code})</p>{/if}
    </section>
  {:else if sortie?.type === "jeton_expire"}
    <section data-testid="jeton-expire" role="alert" style="margin-top: 1.5rem; border: 3px solid #a00; background: #fdeaea; padding: 1rem">
      <h2 style="margin-top: 0; color: #a00">⛔ Vérification expirée</h2>
      <p>La vérification n'est plus valable (délai dépassé ou déjà utilisée). <strong>À faire :</strong> renvoyer le fichier.</p>
    </section>
  {:else if sortie?.type === "rapport" || sortie?.type === "resultat"}
    {@const b = sortie.base}
    {#if sortie.type === "resultat"}
      {#if sortie.statut === "applique"}
        <section data-testid="import-applique" style="margin-top: 1.5rem; border: 3px solid #060; background: #eaf7ea; padding: 1rem">
          <h2 style="margin-top: 0; color: #060">✔ Import appliqué</h2>
          <p>{b.aCreer} créée{b.aCreer > 1 ? "s" : ""}, {b.aMettreAJour} mise{b.aMettreAJour > 1 ? "s" : ""} à jour, {b.inchangees} inchangée{b.inchangees > 1 ? "s" : ""}.</p>
        </section>
      {:else}
        <section data-testid="import-refuse" role="alert" style="margin-top: 1.5rem; border: 3px solid #c60; background: #fff3e0; padding: 1rem">
          <h2 style="margin-top: 0; color: #a50">⚠ Import non appliqué</h2>
          <p>La situation a changé depuis la vérification : <strong>rien n'a été importé</strong>. Voir les lignes à corriger ci-dessous, puis renvoyer le fichier.</p>
        </section>
      {/if}
    {:else}
      <section data-testid="rapport" style="margin-top: 1.5rem">
        <h2>Résultat de la vérification</h2>
        <ul>
          <li data-testid="decompte">
            <strong>{sortie.fichier.lignesZone} ligne{sortie.fichier.lignesZone > 1 ? "s" : ""} dans la zone de données
            · {sortie.fichier.exemplesIgnores} ignorée{sortie.fichier.exemplesIgnores > 1 ? "s" : ""} comme exemple{sortie.fichier.exemplesIgnores > 1 ? "s" : ""}
            · {b.lignes} lue{b.lignes > 1 ? "s" : ""}</strong>
          </li>
          <li>{sortie.fichier.datesLuesCommeTexte} date{sortie.fichier.datesLuesCommeTexte > 1 ? "s" : ""} lue{sortie.fichier.datesLuesCommeTexte > 1 ? "s" : ""} comme texte</li>
          {#if sortie.quarantaine.length === 0}
            <li>À créer : <strong>{b.aCreer}</strong> · à mettre à jour : <strong>{b.aMettreAJour}</strong> · inchangées : <strong>{b.inchangees}</strong></li>
          {/if}
        </ul>
        {#if b.raison}<p><em>{b.raison}.</em></p>{/if}
      </section>
    {/if}

    {#if sortie.quarantaine.length > 0}
      <!-- QUARANTAINE DE LIGNE : le fichier est lisible ; ces lignes sont à corriger. -->
      {#if sortie.signalConfiguration}
        <section data-testid="signal-configuration" role="alert" style="border: 3px solid #a00; background: #fdecea; padding: 1rem; margin-top: 1rem">
          <h2 style="margin-top: 0; color: #a00">Probable défaut de configuration, pas de fichier</h2>
          <p>{sortie.signalConfiguration}</p>
        </section>
      {/if}
      <section data-testid="quarantaine" role="alert" style="margin-top: 1rem; border: 3px solid #c60; background: #fff3e0; padding: 1rem">
        <h2 style="margin-top: 0; color: #a50">⚠ {sortie.quarantaine.length} ligne{sortie.quarantaine.length > 1 ? "s" : ""} à corriger — rien n'est importé</h2>
        <p><strong>À faire :</strong> corriger ces lignes dans le fichier (numéros de ligne Excel), puis le renvoyer. L'import est « tout ou rien ».</p>
        <table style="border-collapse: collapse; width: 100%">
          <thead><tr><th style="text-align: left">Ligne</th><th style="text-align: left">Motif</th><th style="text-align: left">Détail</th></tr></thead>
          <tbody>
            {#each sortie.quarantaine as q (q.ligne + q.motif)}
              <tr style="border-top: 1px solid #dba"><td>{q.ligne}</td><td>{q.libelle}</td><td>{q.detail}</td></tr>
            {/each}
          </tbody>
        </table>
      </section>
    {/if}

    {#if sortie.avertissements.length > 0}
      <!-- AVERTISSEMENTS : affichés AVANT le bouton d'application, jamais bloquants. -->
      <section data-testid="avertissements" style="margin-top: 1rem; border: 2px solid #b90; background: #fffbe0; padding: 1rem">
        <h2 style="margin-top: 0; color: #860">Avertissements ({sortie.avertissements.length}) — à lire avant d'appliquer</h2>
        <p>Ils ne bloquent pas l'import. Chaque ligne concernée est tout de même importée.</p>
        <table style="border-collapse: collapse; width: 100%">
          <thead><tr><th style="text-align: left">Ligne</th><th style="text-align: left">Motif</th><th style="text-align: left">Détail</th></tr></thead>
          <tbody>
            {#each sortie.avertissements as a (a.ligne + a.motif)}
              <tr style="border-top: 1px solid #dc8"><td>{a.ligne}</td><td>{a.libelle}</td><td>{a.detail}</td></tr>
            {/each}
          </tbody>
        </table>
      </section>
    {/if}

    {#if sortie.type === "rapport" && sortie.jeton}
      <form method="POST" action="?/appliquer" style="margin-top: 1rem">
        <input type="hidden" name="jeton" value={sortie.jeton} />
        <button type="submit" data-testid="appliquer">Appliquer l'import</button>
      </form>
    {/if}
  {/if}
</main>
