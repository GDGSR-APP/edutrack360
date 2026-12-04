<script lang="ts">
  import { onMount } from "svelte";
  import { resolve } from "$app/paths";
  import { evaluerFiche, verifier, type Evaluation, type Positionnement, type FaitsObserves, type Valeur, type IndicateurRef } from "#src/observation/calcul.ts";

  let { data } = $props();
  const ref = $derived(data.referentiel);
  const indicateurs = $derived(ref.indicateurs.slice().sort((a: IndicateurRef, b: IndicateurRef) => a.position - b.position));

  // ---- onglets
  const ETAPES = ["Préparation", "Observation", "Tâche de sortie", "Positionnement", "Synthèse"] as const;
  let etape = $state<(typeof ETAPES)[number]>("Préparation");

  // ---- état de la fiche (brouillon conservé dans la tablette)
  const CLE = "edutrack360.observation.brouillon.v0";
  type Chrono = { acc: number; since: number | null };
  const nouveau = () => ({
    contexte: { affectation: "", effectif: "", date: new Date().toISOString().slice(0, 10), horaire: "", duree: "", objet: "" },
    session: { acc: 0, since: null } as Chrono,
    actif: { acc: 0, since: null } as Chrono,
    mort: { acc: 0, since: null } as Chrono,
    compteurs: {} as Record<string, number>,
    engagement: [] as { a: number; ts: number }[],
    notes: [] as { id: number; ts: number; texte: string; indicateur: string }[],
    sortie: { reussites: "" },
    pos: {} as Positionnement,
    faits: {} as FaitsObserves,
  });
  let f = $state(nouveau());
  let maintenant = $state(Date.now());
  let charge = $state(false);

  // Compteurs a un geste : les six evenements denombrables du lexique de mesure (section 8) - a confirmer par le directeur.
  const COMPTEURS = [
    { id: "erreurs", libelle: "Erreur de contenu non corrigée" },
    { id: "verifications", libelle: "Moment de vérification" },
    { id: "retroactions", libelle: "Rétroaction spécifique" },
    { id: "ajustements", libelle: "Ajustement en cours de séance" },
    { id: "discipline", libelle: "Interruption pour discipline" },
    { id: "questions", libelle: "Question de haut niveau" },
  ];

  onMount(() => {
    try {
      const brut = localStorage.getItem(CLE);
      if (brut) f = { ...nouveau(), ...JSON.parse(brut) };
    } catch {
      /* brouillon illisible : on repart d'une fiche vide */
    }
    charge = true;
    const t = setInterval(() => (maintenant = Date.now()), 500);
    return () => clearInterval(t);
  });
  $effect(() => {
    const instantane = JSON.stringify(f);
    if (charge) localStorage.setItem(CLE, instantane);
  });

  const ecoule = (c: Chrono) => c.acc + (c.since ? maintenant - c.since : 0);
  const bascule = (c: Chrono) => {
    if (c.since) {
      c.acc += Date.now() - c.since;
      c.since = null;
    } else c.since = Date.now();
  };
  const mmss = (ms: number) => {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  };

  // ---- contexte
  const aff = $derived(data.affectations[Number(f.contexte.affectation)] ?? null);
  const effectif = $derived(Number.parseInt(f.contexte.effectif, 10));
  const effectifOk = $derived(Number.isInteger(effectif) && effectif > 0);
  const duree = $derived(Number.parseInt(f.contexte.duree, 10));

  // ---- releves d'engagement : rappel a 25 %, 50 % et 75 % de la duree prevue (a confirmer)
  const releveDu = $derived(
    f.session.since && Number.isInteger(duree) && duree > 0
      ? ([1, 2, 3].find((k) => f.engagement.length < k && ecoule(f.session) >= duree * 60000 * (k / 4)) ?? null)
      : null
  );
  let engagesSaisis = $state("");
  function releverEngagement() {
    const n = Number.parseInt(engagesSaisis, 10);
    if (!effectifOk || !Number.isInteger(n) || n < 0 || n > effectif) return;
    f.engagement.push({ a: n, ts: Date.now() });
    engagesSaisis = "";
  }
  const tauxEngagement = $derived(
    f.engagement.length && effectifOk ? Math.round((f.engagement.reduce((s, r) => s + r.a / effectif, 0) / f.engagement.length) * 1000) / 10 : null
  );

  // ---- faits observes en direct
  let noteOuverte = $state(false);
  let noteTexte = $state("");
  let noteIndicateur = $state("");
  function noterFait() {
    if (!noteTexte.trim()) return;
    f.notes.push({ id: Date.now(), ts: Date.now(), texte: noteTexte.trim(), indicateur: noteIndicateur });
    noteTexte = "";
    noteIndicateur = "";
    noteOuverte = false;
  }
  const hhmm = (ts: number) => new Date(ts).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

  // ---- tache de sortie
  const reussites = $derived(Number.parseInt(f.sortie.reussites, 10));
  const tauxSortie = $derived(effectifOk && Number.isInteger(reussites) && reussites >= 0 && reussites <= effectif ? Math.round((reussites / effectif) * 1000) / 10 : null);

  // ---- positionnement
  const nbNo = $derived(Object.values(f.pos).filter((v) => v === "NO").length);
  const maxNo = $derived(ref.parametres.max_no);
  function choisir(code: string, v: Valeur) {
    f.pos[code] = f.pos[code] === v ? undefined : v;
  }
  const erreurs = $derived(verifier(ref, f.pos, f.faits));
  const evaluation = $derived<Evaluation | null>(
    erreurs.length === 0
      ? (() => {
          try {
            return evaluerFiche(ref, f.pos, f.faits);
          } catch {
            return null;
          }
        })()
      : null
  );

  // ---- demonstration (developpement)
  let demoId = $state("");
  const demo = $derived(data.demos.find((x: { id: string }) => x.id === demoId) ?? null);
  function chargerDemo() {
    if (!demo) return;
    f.pos = { ...demo.positionnement };
    f.faits = { ...demo.faits };
    etape = "Synthèse";
  }
  function reinitialiser() {
    if (confirm("Effacer cette fiche (brouillon de la tablette) ?")) f = nouveau();
  }
  const mesuresRappel = $derived([
    ["Temps actif", mmss(ecoule(f.actif))],
    ["Temps mort", mmss(ecoule(f.mort))],
    ["Séance", mmss(ecoule(f.session))],
    ["Engagement (moyenne des relevés)", tauxEngagement === null ? "—" : `${tauxEngagement} % (${f.engagement.length}/3 relevés)`],
    ["Tâche de sortie", tauxSortie === null ? "—" : `${reussites}/${effectif} = ${tauxSortie} %`],
    ...COMPTEURS.map((c) => [c.libelle, String(f.compteurs[c.id] ?? 0)]),
  ]);
</script>

<svelte:head><title>Observation — EduTrack360</title></svelte:head>

<main>
  <header>
    <a href={resolve("/")}>← Accueil</a>
    <span class="prov">Résultats PROVISOIRES — aucune suite n'en découle</span>
    <span class="vers">Référentiel {ref.version.code}</span>
  </header>

  <nav aria-label="Étapes">
    {#each ETAPES as e (e)}
      <button type="button" class:on={etape === e} onclick={() => (etape = e)}>{e}</button>
    {/each}
  </nav>

  {#if data.demos.length}
    <section class="demo">
      <label>Cas de démonstration (fictif, développement)
        <select bind:value={demoId}>
          <option value="">—</option>
          {#each data.demos as d (d.id)}<option value={d.id}>{d.titre}</option>{/each}
        </select>
      </label>
      <button type="button" onclick={chargerDemo} disabled={!demo}>Charger le positionnement</button>
      {#if demo}
        <p class="note">{demo.explication}</p>
        {#if demo.arbitrage_en_attente}<p class="note arb">Arbitrage en attente : {demo.arbitrage_en_attente}</p>{/if}
      {/if}
    </section>
  {/if}

  {#if etape === "Préparation"}
    <section>
      <h1>Préparation de la séance</h1>
      <label>Enseignant · discipline · niveau · classe
        <select bind:value={f.contexte.affectation}>
          <option value="">— choisir —</option>
          {#each data.affectations as a, i (i)}
            <option value={String(i)}>{a.enseignant} · {a.discipline} · {a.niveau} · {a.classe}</option>
          {/each}
        </select>
      </label>
      {#if aff}<p class="note">Enseignant : {aff.enseignant} — Discipline : {aff.discipline} — Niveau : {aff.niveau} — Classe : {aff.classe}</p>{/if}
      <label>Effectif présent <input type="number" inputmode="numeric" min="1" bind:value={f.contexte.effectif} /></label>
      <label>Date <input type="date" bind:value={f.contexte.date} /></label>
      <label>Horaire <input type="time" bind:value={f.contexte.horaire} /></label>
      <label>Durée prévue (minutes) <input type="number" inputmode="numeric" min="1" bind:value={f.contexte.duree} /></label>
      <label>Objet de la séance <textarea rows="3" bind:value={f.contexte.objet}></textarea></label>
      <p><button type="button" class="grand" onclick={() => (etape = "Observation")}>Passer à l'observation →</button></p>
      <p><button type="button" class="lien" onclick={reinitialiser}>Effacer la fiche</button></p>
    </section>
  {:else if etape === "Observation"}
    <section>
      <h1>Observation en cours</h1>
      <div class="chronos">
        <div class="chrono">
          <div class="lab">Séance</div>
          <div class="val">{mmss(ecoule(f.session))}</div>
          <button type="button" class="grand" onclick={() => bascule(f.session)}>{f.session.since ? "Pause" : f.session.acc ? "Reprendre" : "Démarrer"}</button>
        </div>
        <div class="chrono">
          <div class="lab">Temps actif</div>
          <div class="val">{mmss(ecoule(f.actif))}</div>
          <button type="button" class="grand" class:run={f.actif.since} onclick={() => bascule(f.actif)}>{f.actif.since ? "Arrêter" : "Démarrer"}</button>
        </div>
        <div class="chrono">
          <div class="lab">Temps mort</div>
          <div class="val">{mmss(ecoule(f.mort))}</div>
          <button type="button" class="grand" class:run={f.mort.since} onclick={() => bascule(f.mort)}>{f.mort.since ? "Arrêter" : "Démarrer"}</button>
        </div>
      </div>

      {#if releveDu}
        <div class="rappel" role="alert">
          <strong>Relevé d'engagement n°{releveDu}/3 à faire maintenant.</strong>
          Nombre d'apprenants engagés sur {effectifOk ? effectif : "?"} présents :
          <input type="number" inputmode="numeric" min="0" bind:value={engagesSaisis} />
          <button type="button" class="grand" onclick={releverEngagement} disabled={!effectifOk}>Enregistrer le relevé</button>
          {#if !effectifOk}<em>Renseigner l'effectif présent (Préparation).</em>{/if}
        </div>
      {/if}

      <h2>Compteurs</h2>
      <div class="grille">
        {#each COMPTEURS as c (c.id)}
          <div class="compteur">
            <button type="button" class="tap" onclick={() => (f.compteurs[c.id] = (f.compteurs[c.id] ?? 0) + 1)}>
              <span>{c.libelle}</span><b>{f.compteurs[c.id] ?? 0}</b>
            </button>
            <button type="button" class="lien" onclick={() => (f.compteurs[c.id] = Math.max(0, (f.compteurs[c.id] ?? 0) - 1))} aria-label={"Retirer un : " + c.libelle}>−1</button>
          </div>
        {/each}
      </div>

      <h2>Engagement</h2>
      <p class="note">
        Relevés : {f.engagement.map((r) => `${r.a}/${effectifOk ? effectif : "?"} à ${hhmm(r.ts)}`).join(" ; ") || "aucun"}.
        {#if tauxEngagement !== null}Taux d'engagement (moyenne) : <b>{tauxEngagement} %</b>.{/if}
      </p>
      {#if !releveDu && f.engagement.length < 3}
        <p>
          Relevé libre : <input type="number" inputmode="numeric" min="0" bind:value={engagesSaisis} />
          <button type="button" onclick={releverEngagement} disabled={!effectifOk}>Ajouter un relevé</button>
        </p>
      {/if}

      <h2>Faits observés notés</h2>
      <ul>
        {#each f.notes as n (n.id)}<li>{hhmm(n.ts)}{n.indicateur ? ` · ${n.indicateur}` : ""} — {n.texte}</li>{/each}
        {#if !f.notes.length}<li class="note">Aucun fait noté.</li>{/if}
      </ul>
    </section>
  {:else if etape === "Tâche de sortie"}
    <section>
      <h1>Tâche de sortie</h1>
      <label>Apprenants ayant réussi la tâche, sur {effectifOk ? effectif : "?"} présents
        <input type="number" inputmode="numeric" min="0" bind:value={f.sortie.reussites} />
      </label>
      {#if tauxSortie !== null}
        <p class="resultat">Taux de réussite : <b>{tauxSortie} %</b> ({reussites}/{effectif})</p>
      {:else if f.sortie.reussites !== ""}
        <p class="erreur">Le nombre de réussites doit être compris entre 0 et l'effectif présent.</p>
      {/if}
    </section>
  {:else if etape === "Positionnement"}
    <section>
      <h1>Positionnement</h1>
      <details class="rappel-mesures" open>
        <summary>Rappel des mesures déjà prises</summary>
        <dl>{#each mesuresRappel as [k, v] (k)}<dt>{k}</dt><dd>{v}</dd>{/each}</dl>
      </details>
      <p class="note">Niveau 1 à 4 ou NO (non observé : {nbNo}/{maxNo} utilisés ; interdit sur les indicateurs critiques). Au niveau 1, les faits observés sont obligatoires.</p>

      {#each ref.domaines as dom (dom.code)}
        <h2>{dom.code} · {dom.libelle} ({dom.poids} %)</h2>
        {#each indicateurs.filter((i: IndicateurRef) => i.domaine === dom.code) as ind (ind.code)}
          {@const v = f.pos[ind.code]}
          <article class="indic" class:crit={ind.critique}>
            <h3>{ind.code} · {ind.libelle} <small>poids {ind.poids}</small>{#if ind.critique} <span class="badge">CRITIQUE — NO interdit</span>{/if}</h3>
            {#if ind.mode_mesure}<p class="note">Mode de mesure : {ind.mode_mesure}</p>{/if}
            <div class="niveaux">
              {#each ref.niveaux as n (n.niveau)}
                <button type="button" class="niv" class:sel={v === n.niveau} aria-pressed={v === n.niveau} onclick={() => choisir(ind.code, n.niveau as Valeur)}>
                  <b>{n.niveau} — {n.libelle}</b>
                  <span>{ind.descripteurs?.[String(n.niveau)] ?? ""}</span>
                </button>
              {/each}
              <button type="button" class="niv no" class:sel={v === "NO"} aria-pressed={v === "NO"} disabled={ind.critique || (nbNo >= maxNo && v !== "NO")} onclick={() => choisir(ind.code, "NO")}>
                <b>NO — Non observé</b>
              </button>
            </div>
            {#if f.notes.some((n) => n.indicateur === ind.code)}
              <p class="note">Notes en séance : {f.notes.filter((n) => n.indicateur === ind.code).map((n) => n.texte).join(" / ")}</p>
            {/if}
            {#if v === 1}
              <label>Faits observés (obligatoire au niveau 1)
                <textarea rows="2" bind:value={f.faits[ind.code]} class:vide={!(f.faits[ind.code] ?? "").trim()}></textarea>
              </label>
            {/if}
          </article>
        {/each}
      {/each}
    </section>
  {:else}
    <section>
      <h1>Synthèse</h1>
      {#if erreurs.length}
        <div class="erreur" role="alert">
          <b>Fiche non calculable :</b>
          <ul>{#each erreurs as e, i (i)}<li>{e.message}</li>{/each}</ul>
        </div>
      {:else if evaluation}
        <div class="synth">
          <div class="bandeau">PROVISOIRE — ne déclenche aucune suite</div>
          <div class="score">{evaluation.score.toLocaleString("fr-FR", { minimumFractionDigits: 1 })} <small>/ 100</small></div>
          <div class="classe">Classe {evaluation.classe} — {ref.classes.find((c: { code: string }) => c.code === evaluation.classe)?.libelle}</div>
          {#if evaluation.classe !== evaluation.classeParScore}
            <p class="note">
              Le score seul donnerait la classe {evaluation.classeParScore}.
              {#if evaluation.conditionBloquante.declenchee}Condition bloquante : {evaluation.conditionBloquante.raisons.join(" ; ")}.{:else}Une condition complémentaire n'est pas remplie (voir le détail).{/if}
            </p>
          {/if}
          {#if evaluation.nonObserves.length}<p class="note">Non observés : {evaluation.nonObserves.join(", ")} — score recalculé sur les indicateurs observés.</p>{/if}
          <details>
            <summary>Détail du calcul</summary>
            <p>{evaluation.detail.formule}</p>
            <table>
              <thead><tr><th>Indicateur</th><th>Poids</th><th>Niveau</th><th>Points</th></tr></thead>
              <tbody>
                {#each evaluation.detail.lignes as l (l.code)}
                  <tr><td>{l.code}{l.critique ? " (critique)" : ""}</td><td>{l.poids}</td><td>{l.niveau}</td><td>{l.points === null ? "—" : l.points}</td></tr>
                {/each}
              </tbody>
            </table>
            <p>Total : {evaluation.detail.pointsBruts} points sur {evaluation.detail.sommePoidsObserves}.</p>
            {#if evaluation.cascade.length}
              <h3>Règle de décision</h3>
              <ol>
                {#each evaluation.cascade as e (e.classe)}
                  <li>Classe {e.classe} : {e.retenue ? "retenue" : "écartée"} — {e.conditions.map((c) => `${c.libelle} : ${c.remplie ? "oui" : "non"}`).join(" ; ") || "aucune condition complémentaire"}</li>
                {/each}
              </ol>
            {/if}
          </details>
        </div>
      {/if}
    </section>
  {/if}

  {#if etape === "Observation"}
    <button type="button" class="flottant" onclick={() => (noteOuverte = true)}>✎ Noter un fait observé</button>
  {/if}

  {#if noteOuverte}
    <div class="modale" role="dialog" aria-label="Noter un fait observé">
      <div class="carte">
        <h2>Noter un fait observé</h2>
        <label>Indicateur concerné (facultatif)
          <select bind:value={noteIndicateur}>
            <option value="">—</option>
            {#each indicateurs as i (i.code)}<option value={i.code}>{i.code} · {i.libelle}</option>{/each}
          </select>
        </label>
        <label>Fait <textarea rows="4" bind:value={noteTexte}></textarea></label>
        <p>
          <button type="button" class="grand" onclick={noterFait} disabled={!noteTexte.trim()}>Enregistrer</button>
          <button type="button" class="grand" onclick={() => (noteOuverte = false)}>Annuler</button>
        </p>
      </div>
    </div>
  {/if}
</main>

<style>
  main { font-family: system-ui, sans-serif; max-width: 64rem; margin: 0 auto; padding: 0 1rem 6rem; font-size: 1.1rem; }
  header { display: flex; gap: 1rem; flex-wrap: wrap; align-items: center; padding: .6rem 0; }
  .prov { background: #fff3cd; border: 1px solid #c90; padding: .2rem .6rem; font-weight: 600; }
  .vers { color: #666; font-size: .85rem; margin-left: auto; }
  nav { display: flex; gap: .4rem; position: sticky; top: 0; background: #fff; padding: .4rem 0; z-index: 5; flex-wrap: wrap; }
  nav button { flex: 1; min-height: 3.2rem; font-size: 1rem; border: 2px solid #335; background: #fff; border-radius: .5rem; }
  nav button.on { background: #335; color: #fff; }
  label { display: block; margin: .8rem 0; font-weight: 600; }
  input, select, textarea { display: block; width: 100%; box-sizing: border-box; font-size: 1.1rem; padding: .6rem; margin-top: .25rem; min-height: 3rem; }
  button { font-size: 1.05rem; }
  .grand { min-height: 3.5rem; padding: 0 1.2rem; border-radius: .5rem; border: 2px solid #335; background: #eef; }
  .grand.run { background: #c33; color: #fff; border-color: #900; }
  .lien { background: none; border: none; text-decoration: underline; color: #335; min-height: 2.5rem; }
  .note { color: #555; font-size: .95rem; }
  .arb { color: #a50; }
  .demo { background: #eef6ff; border: 1px dashed #369; padding: .5rem 1rem; margin: .5rem 0; }
  .chronos { display: grid; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); gap: 1rem; }
  .chrono { border: 2px solid #335; border-radius: .6rem; padding: .6rem; text-align: center; }
  .chrono .val { font-size: 2.6rem; font-variant-numeric: tabular-nums; }
  .chrono button { width: 100%; }
  .grille { display: grid; grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); gap: .8rem; }
  .compteur { display: flex; flex-direction: column; align-items: stretch; }
  .tap { min-height: 5.5rem; display: flex; justify-content: space-between; align-items: center; gap: .5rem; padding: .6rem 1rem; border: 2px solid #335; border-radius: .6rem; background: #f4f4ff; text-align: left; }
  .tap b { font-size: 2.2rem; }
  .rappel { background: #ffe9b5; border: 3px solid #c80; padding: .8rem; margin: 1rem 0; border-radius: .5rem; }
  .rappel input { display: inline-block; width: 8rem; }
  .flottant { position: fixed; right: 1rem; bottom: 1rem; min-height: 4rem; padding: 0 1.4rem; font-size: 1.15rem; border-radius: 2rem; border: none; background: #335; color: #fff; box-shadow: 0 3px 10px #0006; z-index: 10; }
  .modale { position: fixed; inset: 0; background: #0008; display: flex; align-items: center; justify-content: center; z-index: 20; padding: 1rem; }
  .carte { background: #fff; padding: 1rem 1.4rem; border-radius: .6rem; width: min(36rem, 100%); }
  .indic { border: 2px solid #bbc; border-radius: .6rem; padding: .6rem .9rem; margin: .8rem 0; }
  .indic.crit { border-color: #a33; }
  .indic h3 { margin: .2rem 0; font-size: 1.1rem; }
  .badge { background: #a33; color: #fff; font-size: .8rem; padding: .1rem .4rem; border-radius: .3rem; }
  .niveaux { display: grid; grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr)); gap: .5rem; }
  .niv { text-align: left; min-height: 4rem; border: 2px solid #99a; background: #fff; border-radius: .5rem; padding: .5rem .7rem; display: flex; flex-direction: column; gap: .2rem; }
  .niv span { font-size: .9rem; color: #444; font-weight: 400; }
  .niv.sel { background: #dde; border-color: #335; border-width: 4px; }
  .niv.no { background: #f6f6f6; }
  .niv:disabled { opacity: .4; }
  textarea.vide { border: 3px solid #a00; }
  .rappel-mesures { background: #f6f6fa; padding: .5rem 1rem; border-radius: .5rem; }
  .rappel-mesures dl { display: grid; grid-template-columns: 1fr 1fr; gap: .2rem 1rem; margin: .4rem 0; }
  .rappel-mesures dt { font-weight: 600; }
  .rappel-mesures dd { margin: 0; }
  .erreur { border: 3px solid #a00; background: #fdeaea; padding: .6rem 1rem; border-radius: .5rem; }
  .resultat { font-size: 1.4rem; }
  .synth { border: 3px dashed #c90; border-radius: .8rem; padding: 1rem; background: #fffdf5; }
  .bandeau { background: #c90; color: #fff; font-weight: 700; padding: .3rem .8rem; display: inline-block; letter-spacing: .05em; }
  .score { font-size: 4rem; font-weight: 700; }
  .classe { font-size: 1.6rem; }
  table { border-collapse: collapse; }
  td, th { border: 1px solid #bbb; padding: .25rem .6rem; }
</style>
