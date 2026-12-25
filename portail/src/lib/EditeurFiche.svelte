<script lang="ts">
  import { untrack, onMount, tick } from "svelte";
  import { enhance, deserialize } from "$app/forms";
  import { beforeNavigate, goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import type { Referentiel, IndicateurRef, Valeur } from "#src/observation/calcul.ts";
  import { verifier } from "#src/observation/calcul.ts";
  import { verifierMesures } from "#src/observation/mesures.ts";
  import {
    plan, depuisLigne, construirePatch, versMesuresFiche, parseEntier, parseDuree, decomposerDuree, basculerOption, aucuneOption,
    type EtatFiche, type Controle, type LigneFiche,
  } from "#src/observation/fiche.ts";
  import { demarrer, transition, peutEnvoyer, libelleAutosave, type Autosave, type Evenement } from "#src/observation/autosave.ts";
  import { expliquerRefus, formaterHeureMaroc } from "#src/observation/libelles.ts";
  import { cleBrouillon, emballer, deballer, etatDepuisBrouillon, apporteQuelqueChose, serveurPlusRecent, estPerimee, type BrouillonLocal } from "#src/observation/brouillon-local.ts";
  import {
    chronosVides, basculerSeance, basculerPartie, toutArreter, fixer, ecoule, secondes, enMarche, rappelDu, prochainReleveVide, chronosDepuisJson,
    type Chronos, type NomChrono,
  } from "#src/observation/chrono.ts";

  /*
   * Ecran de saisie d'une fiche (mode differe ; les chronometres du mode direct arrivent a l'etape suivante).
   * Regle : « absent n'est pas 0 ». Chaque controle a un etat NON RENSEIGNE (« — », aucune case cochee) et seul un geste de
   * l'evaluateur le quitte ; un champ vide n'envoie jamais 0. Les controles viennent du referentiel de la version de la fiche.
   * Enregistrement continu cote serveur (?/enregistrer) : une requete a la fois, « Enregistre a hh h mm » apres confirmation.
   */
  type Props = { o: LigneFiche & { id: string; revision: number; mode: string; statut: string }; referentiel: Referentiel; editable: boolean; userId: string };
  let { o, referentiel: ref, editable, userId }: Props = $props();

  const lignePlan = $derived(plan(ref));
  const indicateurs = $derived(ref.indicateurs.slice().sort((a: IndicateurRef, b: IndicateurRef) => a.position - b.position));

  let etat = $state<EtatFiche>(untrack(() => depuisLigne(o)));
  let brut = $state<Record<string, string>>({});
  let invalides = $state<Record<string, boolean>>({});
  let revisionPourValidation = $state(untrack(() => o.revision));

  // ------------------------------------------------------------------ saisie : entiers, durees, mesures (tri-etat)
  const texte = (cle: string, courant: number | null) => brut[cle] ?? (courant === null ? "" : String(courant));
  function entier(cle: string, v: string, appliquer: (n: number | null) => void) {
    brut[cle] = v;
    const p = parseEntier(v);
    invalides[cle] = !p.ok;
    if (p.ok) appliquer(p.valeur);
  }
  const partie = (cle: string, part: "min" | "sec", courant: number | null) => brut[`${cle}.${part}`] ?? decomposerDuree(courant)[part];
  function duree(cle: string, part: "min" | "sec", v: string, courant: number | null, appliquer: (n: number | null) => void) {
    const d = decomposerDuree(courant);
    const m = part === "min" ? v : (brut[`${cle}.min`] ?? d.min);
    const s = part === "sec" ? v : (brut[`${cle}.sec`] ?? d.sec);
    brut[`${cle}.min`] = m;
    brut[`${cle}.sec`] = s;
    const p = parseDuree(m, s);
    invalides[cle] = !p.ok;
    if (p.ok) appliquer(p.valeur);
  }
  function poser(code: string, v: unknown) {
    if (v === undefined || v === null) delete etat.mesures[code];
    else etat.mesures[code] = v;
  }
  const mesure = (code: string) => etat.mesures[code];
  const effectifOk = $derived(etat.effectif_present !== null && etat.effectif_present >= 1);

  // ------------------------------------------------------------------ controles de coherence et completude (memes que le serveur)
  const incoherences = $derived(verifierMesures(ref, versMesuresFiche(etat)));
  const erreursPositionnement = $derived(verifier(ref, etat.positionnement, etat.faits));
  const erreursSoumission = $derived(verifierMesures(ref, versMesuresFiche(etat), { soumission: true }));
  const vide = $derived(
    JSON.stringify(construirePatch(etat)) ===
      JSON.stringify({ effectif_present: null, duree_prevue_s: null, objet: null, duree_seance_s: null, temps_actif_s: null, temps_mort_s: null, engages_1: null, engages_2: null, engages_3: null, reussites_sortie: null, mesures: {}, positionnement: {}, faits: {}, notes: etat.notes })
  );
  const refusPrevu = $derived(expliquerRefus(ref, erreursSoumission, erreursPositionnement.map((e) => ({ code: e.code, message: e.message })), vide));
  const pretAValider = $derived(erreursSoumission.length === 0 && erreursPositionnement.length === 0);

  // ------------------------------------------------------------------ mode direct : chronometres et rappels d'engagement
  const direct = $derived(o.mode === "direct" && editable);
  const cleLocale = $derived(`edutrack.chrono.${userId}.${o.id}`);
  let chronos = $state<Chronos>(chronosVides());
  let maintenant = $state(Date.now());
  let rappelsIgnores = $state<Record<number, boolean>>({});

  /** Reporte dans la fiche les durees des chronometres deja touches ; ceux qui courent ne s'ecrivent qu'a l'arret. */
  function reporter(ch: Chronos) {
    const t = Date.now();
    const noms: [NomChrono, "duree_seance_s" | "temps_actif_s" | "temps_mort_s"][] = [["seance", "duree_seance_s"], ["actif", "temps_actif_s"], ["mort", "temps_mort_s"]];
    for (const [nom, champ] of noms) {
      if (!enMarche(ch[nom]) && ch[nom].touche) etat[champ] = secondes(ch[nom], t);
    }
  }
  function appliquerChronos(ch: Chronos) {
    chronos = ch;
    try { localStorage.setItem(cleLocale, JSON.stringify(ch)); } catch { /* stockage indisponible : la fiche reste enregistree cote serveur */ }
    reporter(ch);
  }
  const gesteSeance = () => appliquerChronos(basculerSeance(chronos, Date.now()));
  const gestePartie = (nom: "actif" | "mort") => appliquerChronos(basculerPartie(chronos, nom, Date.now()));
  /** En mode direct une correction manuelle d'une duree passe aussi par le chronometre (sinon le rechargement le ramenerait en arriere). */
  const corriger = (nom: NomChrono) => (n: number | null) => {
    if (direct && !enMarche(chronos[nom])) {
      chronos = fixer(chronos, nom, n);
      try { localStorage.setItem(cleLocale, JSON.stringify(chronos)); } catch { /* idem */ }
    }
  };
  const affichage = (nom: NomChrono) => {
    const v = ecoule(chronos[nom], maintenant);
    const sec = Math.floor(v / 1000);
    return `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
  };
  const rappel = $derived.by(() => {
    if (!direct) return null;
    const i = rappelDu(chronos, etat.duree_prevue_s, etat.engages, maintenant);
    return i !== null && !rappelsIgnores[i] ? i : null;
  });
  function allerAuReleve(i: number | null) {
    if (i === null) return;
    document.querySelectorAll<HTMLInputElement>('[data-testid="mesure-engagement"] input')[i]?.focus();
  }

  onMount(() => {
    window.addEventListener("pagehide", envoiDeDerniereChance);
    try {
      if (!editable) {
        // fiche validee ou d'un autre : plus rien a garder localement
        localStorage.removeItem(cleCopie);
        localStorage.removeItem(cleLocale);
      } else {
        const b = deballer(localStorage.getItem(cleCopie));
        if (b && !estPerimee(b, Date.now()) && apporteQuelqueChose(o, b)) copieProposee = b;
        else localStorage.removeItem(cleCopie);
      }
    } catch { /* idem */ }
    if (!direct) return () => window.removeEventListener("pagehide", envoiDeDerniereChance);
    try {
      const lu = chronosDepuisJson(localStorage.getItem(cleLocale));
      // une copie locale proposee n'est pas ecrasee avant le choix de l'evaluateur : le report attend « Utiliser la copie de cet appareil » ou « Garder la version du serveur » (issues #14 et #15)
      if (lu) { chronos = lu; if (!copieProposee) reporter(lu); }
    } catch { /* idem */ }
    // un autre onglet de la meme fiche a agi sur les chronometres : on adopte son etat (sinon le dernier qui ecrit ecraserait l'autre)
    const surStockage = (e: StorageEvent) => {
      if (e.key !== cleLocale) return;
      const autre = chronosDepuisJson(e.newValue);
      if (autre) chronos = autre; // pas de report dans la fiche : l'onglet qui a fait le geste l'enregistre ; un onglet qui regarde n'ecrit pas
    };
    window.addEventListener("storage", surStockage);
    const t = setInterval(() => (maintenant = Date.now()), 1000);
    return () => { clearInterval(t); window.removeEventListener("storage", surStockage); window.removeEventListener("pagehide", envoiDeDerniereChance); };
  });

  // ------------------------------------------------------------------ positionnement
  const nbNo = $derived(Object.values(etat.positionnement).filter((v) => v === "NO").length);
  const maxNo = $derived(ref.parametres.max_no);
  function choisir(code: string, v: Valeur) {
    if (etat.positionnement[code] === v) delete etat.positionnement[code];
    else etat.positionnement[code] = v;
  }

  // ------------------------------------------------------------------ enregistrement continu
  const DELAI_MS = 1200;
  const REESSAI_MS = 5000;
  let auto = $state<Autosave>(untrack(() => demarrer(o.revision, !editable)));
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  let dernierPatch = untrack(() => JSON.stringify(construirePatch(etat)));

  const appliquer = (e: Evenement) => {
    auto = transition(auto, e);
  };
  function planifier(ms = DELAI_MS) {
    clearTimeout(minuteur);
    minuteur = setTimeout(envoyer, ms);
  }
  /**
   * Classe la reponse du serveur (issue #15) : succes, echec metier (conflit, fiche validee), SESSION EXPIREE (l'action redirige vers l'accueil :
   * arret immediat), ou SERVEUR INDISPONIBLE (reponse illisible : page HTML d'un 502, erreur serveur, redirection ailleurs : 3 essais, puis arret).
   */
  function traiterReponse(texte: string, instantane: string) {
    let r: ReturnType<typeof deserialize>;
    try {
      r = deserialize(texte);
    } catch {
      appliquer({ type: "echec", cause: "serveur", message: "réponse illisible du serveur" });
      return;
    }
    if (r.type === "success" && r.data && typeof r.data === "object" && "enregistre" in r.data) {
      const e = r.data.enregistre as { revision: number; maj_le: string };
      revisionPourValidation = e.revision;
      appliquer({ type: "succes", revision: e.revision, majLe: e.maj_le });
      // le serveur a confirme EXACTEMENT ce contenu : la copie locale n'a plus lieu d'etre (sinon une saisie plus recente la garde)
      if (JSON.stringify(construirePatch(etat)) === instantane) effacerCopie();
    } else if (r.type === "failure") {
      const d = (r.data ?? {}) as { cause?: string; message?: string };
      appliquer({ type: "echec", cause: d.cause === "conflit" ? "conflit" : d.cause === "etat" ? "etat" : "autre", message: d.message });
    } else if (r.type === "redirect" && r.location === "/") {
      appliquer({ type: "echec", cause: "session", message: "redirection vers l'accueil" }); // seule une redirection vers « / » est une session expiree
    } else {
      appliquer({ type: "echec", cause: "serveur", message: "réponse inattendue du serveur" });
    }
  }
  async function envoyer() {
    if (!peutEnvoyer(auto)) return;
    const instantane = JSON.stringify(construirePatch(etat));
    const base = auto.revision;
    appliquer({ type: "envoi" });
    let texte: string | null = null;
    try {
      const fd = new FormData();
      fd.set("id", o.id);
      fd.set("revision", String(base));
      fd.set("patch", instantane);
      const rep = await fetch("?/enregistrer", { method: "POST", body: fd, headers: { "x-sveltekit-action": "true" } });
      texte = await rep.text();
    } catch {
      appliquer({ type: "echec", cause: "autre", message: "serveur injoignable" }); // coupure reseau : nouvel essai sans plafond
    }
    if (texte !== null) traiterReponse(texte, instantane);
    if (auto.etat === "erreur") planifier(REESSAI_MS);
    else if (peutEnvoyer(auto)) planifier(0);
  }

  // ------------------------------------------------------------------ filet local, sortie de page
  const cleCopie = $derived(cleBrouillon(userId, o.id));
  let copieProposee = $state<BrouillonLocal | null>(null);
  function ecrireCopie(patchJson: string) {
    try { localStorage.setItem(cleCopie, emballer(auto.revision, JSON.parse(patchJson), new Date().toISOString())); } catch { /* stockage plein ou interdit : le serveur reste la reference */ }
  }
  function effacerCopie() {
    try { localStorage.removeItem(cleCopie); } catch { /* idem */ }
  }
  function reprendreCopie() {
    if (!copieProposee) return;
    etat = etatDepuisBrouillon(o, copieProposee);
    brut = {};
    invalides = {};
    copieProposee = null; // la modification qui en resulte la recopie et l'enregistre normalement
    if (direct) reporter(chronos); // les chronometres arretes et touches l'emportent sur les durees de la copie (issue #14)
  }
  function abandonnerCopie() {
    copieProposee = null;
    effacerCopie();
    if (direct) reporter(chronos); // report des chronometres differe a l'ouverture (issue #14)
  }
  const dateCopie = (b: BrouillonLocal) => formaterHeureMaroc(b.at);

  let quitterQuandMeme = false;
  beforeNavigate((nav) => {
    if (!editable || quitterQuandMeme || (!auto.sale && !auto.enCours)) return;
    nav.cancel(); // fermeture ou adresse externe : le navigateur demande confirmation ; navigation interne : on enregistre d'abord
    if (nav.willUnload || !nav.to) return;
    const cible = nav.to.url;
    void vider().then((ok) => {
      if (ok || confirm("Les dernières modifications n'ont pas pu être enregistrées sur le serveur. Une copie reste sur cet appareil et vous sera proposée à la prochaine ouverture de la fiche.\n\nQuitter quand même ?")) {
        quitterQuandMeme = true;
        // eslint-disable-next-line svelte/no-navigation-without-resolve -- on rejoue la navigation annulee : l'adresse vient de SvelteKit, pas de l'utilisateur
        void goto(cible);
      }
    });
  });

  // dernier recours a la fermeture de la page : envoi qui survit au dddechargement (la copie locale couvre le reste)
  function envoiDeDerniereChance() {
    if (!editable || !auto.sale || !peutEnvoyer(auto)) return;
    const fd = new FormData();
    fd.set("id", o.id);
    fd.set("revision", String(auto.revision));
    fd.set("patch", JSON.stringify(construirePatch(etat)));
    void fetch("?/enregistrer", { method: "POST", body: fd, headers: { "x-sveltekit-action": "true" }, keepalive: true }).catch(() => {});
  }

  // toute modification de la fiche (quel que soit le controle) rend la fiche « non enregistree »
  $effect(() => {
    const p = JSON.stringify(construirePatch(etat));
    untrack(() => {
      if (p === dernierPatch) return;
      dernierPatch = p;
      if (editable) ecrireCopie(p);
      appliquer({ type: "modification" });
      if (peutEnvoyer(auto)) planifier();
    });
  });
  $effect(() => () => clearTimeout(minuteur));

  /** Attend que tout soit enregistre (ou que l'enregistrement soit bloque) avant la validation. */
  async function vider(): Promise<boolean> {
    clearTimeout(minuteur);
    for (let i = 0; i < 50; i++) {
      if (auto.etat === "conflit" || auto.etat === "lecture_seule" || auto.etat === "session_expiree" || auto.etat === "serveur_indisponible") return false; // arrets : inutile d'insister
      if (!auto.sale && !auto.enCours) return true;
      if (peutEnvoyer(auto)) await envoyer();
      else await new Promise((r) => setTimeout(r, 100));
    }
    return !auto.sale && !auto.enCours;
  }
  let blocage = $state("");
  const surValidation = async ({ formData, cancel }: { formData: FormData; cancel: () => void }) => {
    blocage = "";
    if (direct) { appliquerChronos(toutArreter(chronos, Date.now())); await tick(); }
    if (!(await vider())) {
      blocage = "La fiche n'a pas pu être enregistrée : elle n'est pas validée. Vérifiez la connexion, puis réessayez.";
      cancel();
      return;
    }
    // la revision VIVANTE (celle rendue par le dernier enregistrement), pas celle du chargement de la page
    formData.set("revision", String(auto.revision));
  };

  /** « Réessayer » : relance une serie d'essais depuis l'un des deux etats d'arret (issue #15). */
  function reessayer() {
    appliquer({ type: "reprise" });
    if (peutEnvoyer(auto)) planifier(0);
  }
  const statutAutosave = $derived(libelleAutosave(auto));
  const bloque = $derived(auto.etat === "conflit" || auto.etat === "lecture_seule");
  // une icone par etat de la barre : le sens est porte par l'icone ET par le texte, jamais par la couleur seule (issue #15)
  const ICONE_BARRE: Record<string, string> = { inactif: "cercle", modifie: "crayon", enregistrement: "synchro", enregistre: "coche", erreur: "alerte", conflit: "conflit", lecture_seule: "cadenas", session_expiree: "deconnexion", serveur_indisponible: "serveur" };
  const iconeBarre = $derived(ICONE_BARRE[auto.etat] ?? "cercle");
</script>

<!--
  Icones en ligne (aucune ressource externe), decoratives : aria-hidden, non focalisables ; le texte voisin porte le sens. Couleur = currentColor
  (celle du texte de l'avis : meme contraste que le texte). `data-icone` est un repere stable pour les tests.
-->
{#snippet icone(nom: string)}
  <svg class="icone" data-icone={nom} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    {#if nom === "cercle"}<circle cx="12" cy="12" r="8" />
    {:else if nom === "crayon"}<path d="M4 20l1-4L16 5l3 3L8 19z" /><path d="M14 7l3 3" />
    {:else if nom === "synchro"}<path d="M20 12a8 8 0 0 1-14 5M4 12a8 8 0 0 1 14-5" /><path d="M18 3v4h-4M6 21v-4h4" />
    {:else if nom === "coche"}<path d="M5 12l5 5 9-10" />
    {:else if nom === "alerte"}<path d="M12 4l9 16H3z" /><path d="M12 10v4M12 17v.5" />
    {:else if nom === "conflit"}<path d="M4 8h13l-3-3M20 16H7l3 3" />
    {:else if nom === "cadenas"}<rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" />
    {:else if nom === "appareil"}<rect x="6" y="3" width="12" height="18" rx="2" /><path d="M11 18h2" />
    {:else if nom === "question"}<circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17v.5" />
    {:else if nom === "horloge"}<circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
    {:else if nom === "deconnexion"}<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" />
    {:else if nom === "serveur"}<rect x="4" y="4" width="16" height="6" rx="1" /><rect x="4" y="14" width="16" height="6" rx="1" /><path d="M3 3l18 18" />
    {/if}
  </svg>
{/snippet}

{#snippet entierChamp(cle: string, courant: number | null, appliquerN: (n: number | null) => void, libelle: string, aide?: string)}
  <label class="champ">
    <span>{libelle}</span>
    <input type="text" inputmode="numeric" autocomplete="off" value={texte(cle, courant)} class:invalide={invalides[cle]} oninput={(e) => entier(cle, e.currentTarget.value, appliquerN)} />
    {#if invalides[cle]}<em class="erreur-champ">Nombre entier positif ou nul attendu : valeur non prise en compte.</em>{/if}
    {#if aide}<small class="note">{aide}</small>{/if}
  </label>
{/snippet}

{#snippet dureeChamp(cle: string, courant: number | null, appliquerN: (n: number | null) => void, libelle: string)}
  <fieldset class="champ duree">
    <legend>{libelle}</legend>
    <label>min <input type="text" inputmode="numeric" autocomplete="off" value={partie(cle, "min", courant)} class:invalide={invalides[cle]} oninput={(e) => duree(cle, "min", e.currentTarget.value, courant, appliquerN)} /></label>
    <label>s <input type="text" inputmode="numeric" autocomplete="off" value={partie(cle, "sec", courant)} class:invalide={invalides[cle]} oninput={(e) => duree(cle, "sec", e.currentTarget.value, courant, appliquerN)} /></label>
    {#if invalides[cle]}<em class="erreur-champ">Minutes entières, secondes de 0 à 59 : valeur non prise en compte.</em>{/if}
  </fieldset>
{/snippet}

{#snippet controle(c: Controle)}
  {@const d = c.def}
  <div class="mesure" data-testid={"mesure-" + d.code}>
    <h4>{d.libelle}</h4>
    {#if d.definition}<p class="note">{d.definition}</p>{/if}
    {#if d.a_confirmer}<p class="note arb">À confirmer : {d.a_confirmer}</p>{/if}

    {#if c.emplacement === "temps_actif_s"}
      {@render dureeChamp(d.code, etat.temps_actif_s, (n) => { etat.temps_actif_s = n; corriger("actif")(n); }, "Durée")}
    {:else if c.emplacement === "temps_mort_s"}
      {@render dureeChamp(d.code, etat.temps_mort_s, (n) => { etat.temps_mort_s = n; corriger("mort")(n); }, "Durée")}
      {#if direct}<button type="button" class="lien" onclick={() => { etat.temps_mort_s = 0; corriger("mort")(0); }}>Aucun temps mort (0)</button>{/if}
    {:else if c.emplacement === "engages"}
      <div class="releves">
        {#each [0, 1, 2] as i (i)}
          {@render entierChamp(`${d.code}.${i}`, etat.engages[i], (n) => (etat.engages[i] = n), `Relevé ${i + 1} (${["début", "milieu", "fin"][i]}) : apprenants engagés`, effectifOk ? `sur ${etat.effectif_present} présents` : "renseignez d'abord l'effectif présent")}
        {/each}
      </div>
    {:else if c.emplacement === "reussites_sortie"}
      {@render entierChamp(d.code, etat.reussites_sortie, (n) => (etat.reussites_sortie = n), "Apprenants ayant réussi", effectifOk ? `sur ${etat.effectif_present} présents` : "renseignez d'abord l'effectif présent")}
    {:else if d.type === "compteur"}
      <div class="compteur">
        <button type="button" onclick={() => { const n = Math.max(0, Number(mesure(d.code) ?? 0) - 1); brut[d.code] = String(n); invalides[d.code] = false; poser(d.code, n); }} aria-label={"Retirer un : " + d.libelle}>−</button>
        <input type="text" inputmode="numeric" autocomplete="off" placeholder="—" value={texte(d.code, mesure(d.code) === undefined ? null : Number(mesure(d.code)))} class:invalide={invalides[d.code]}
          oninput={(e) => entier(d.code, e.currentTarget.value, (n) => poser(d.code, n))} aria-label={d.libelle} />
        <button type="button" onclick={() => { const n = Number(mesure(d.code) ?? 0) + 1; brut[d.code] = String(n); invalides[d.code] = false; poser(d.code, n); }} aria-label={"Ajouter un : " + d.libelle}>+</button>
        <button type="button" class="lien" onclick={() => { brut[d.code] = "0"; invalides[d.code] = false; poser(d.code, 0); }}>Aucun (0)</button>
        <button type="button" class="lien" onclick={() => { brut[d.code] = ""; invalides[d.code] = false; poser(d.code, null); }}>Effacer</button>
      </div>
      {#if invalides[d.code]}<em class="erreur-champ">Nombre entier positif ou nul attendu : valeur non prise en compte.</em>{/if}
    {:else if d.type === "case"}
      <div class="oui-non" role="group" aria-label={d.libelle}>
        <button type="button" class:sel={mesure(d.code) === true} aria-pressed={mesure(d.code) === true} onclick={() => poser(d.code, mesure(d.code) === true ? null : true)}>Oui</button>
        <button type="button" class:sel={mesure(d.code) === false} aria-pressed={mesure(d.code) === false} onclick={() => poser(d.code, mesure(d.code) === false ? null : false)}>Non</button>
        {#if mesure(d.code) === undefined}<small class="note">non renseigné</small>{/if}
      </div>
    {:else if d.type === "liste"}
      <div class="liste" role="group" aria-label={d.libelle}>
        {#each d.options ?? [] as opt (opt.code)}
          <label class="opt"><input type="checkbox" checked={Array.isArray(mesure(d.code)) && (mesure(d.code) as string[]).includes(opt.code)} onchange={() => poser(d.code, basculerOption(mesure(d.code), opt.code))} /> {opt.libelle}</label>
        {/each}
        <button type="button" class:sel={Array.isArray(mesure(d.code)) && (mesure(d.code) as string[]).length === 0} aria-pressed={Array.isArray(mesure(d.code)) && (mesure(d.code) as string[]).length === 0} onclick={() => poser(d.code, aucuneOption())}>Aucune</button>
        {#if mesure(d.code) === undefined}<small class="note">non renseigné</small>{/if}
      </div>
    {:else if d.type === "ratio"}
      {@const b = (d.bornes as { interroges?: [number, number] } | undefined)?.interroges}
      {@const r = mesure(d.code) as { interroges: number; capables: number } | undefined}
      <div class="releves">
        {@render entierChamp(`${d.code}.i`, r?.interroges ?? null, (n) => {
          const cap = parseEntier(brut[`${d.code}.c`] ?? (r ? String(r.capables) : ""));
          poser(d.code, n !== null && cap.ok && cap.valeur !== null ? { interroges: n, capables: cap.valeur } : null);
        }, "Apprenants interrogés", b ? `entre ${b[0]} et ${b[1]}` : undefined)}
        {@render entierChamp(`${d.code}.c`, r?.capables ?? null, (n) => {
          const inter = parseEntier(brut[`${d.code}.i`] ?? (r ? String(r.interroges) : ""));
          poser(d.code, n !== null && inter.ok && inter.valeur !== null ? { interroges: inter.valeur, capables: n } : null);
        }, "dont capables de dire ce qu'ils doivent faire et pourquoi")}
      </div>
      {#if r === undefined}<small class="note">renseignez les deux nombres</small>{/if}
    {:else if d.type === "ratio_effectif"}
      {@render entierChamp(d.code, mesure(d.code) === undefined ? null : Number(mesure(d.code)), (n) => poser(d.code, n), "Nombre d'apprenants", effectifOk ? `sur ${etat.effectif_present} présents` : "renseignez d'abord l'effectif présent")}
    {:else}
      <p class="erreur" role="alert">Type de mesure non géré par l'écran : {d.type}</p>
    {/if}
  </div>
{/snippet}

<section class="editeur" data-testid="editeur">
  <!--
    Enveloppe UNIQUE (ordre du balisage inchange) : etat, avis eventuels, chronometres. Aucun decalage code en dur entre les blocs.
    Des qu'un AVIS est affiche (copie locale proposee, conflit, lecture seule, mesures inconnues, rappel de releve), elle porte la classe « avis » :
    plus rien n'est collant sauf la barre d'etat, et l'avis defile normalement, toujours en entier (jamais dans une zone a defilement interne).
  -->
  <div class="collant" class:avis={Boolean(copieProposee) || auto.etat === "conflit" || auto.etat === "session_expiree" || auto.etat === "serveur_indisponible" || (auto.etat === "lecture_seule" && editable) || lignePlan.inconnues.length > 0 || rappel !== null}>
  <div class="etat" class:alerte={auto.etat === "conflit" || auto.etat === "erreur" || auto.etat === "session_expiree" || auto.etat === "serveur_indisponible"} role="status" aria-live="polite" data-testid="etat-enregistrement"><span class="etat-ligne">{@render icone(iconeBarre)}<span>{statutAutosave}</span></span></div>

  {#if copieProposee}
    <div class="erreur attention avec-icone" data-etat="copie-locale" role="alert" data-testid="copie-locale">
      {@render icone("appareil")}
      <div class="avis-corps">
        <p><b>Des modifications de cet appareil n'ont pas été enregistrées</b> (copie de {dateCopie(copieProposee)}).</p>
        {#if serveurPlusRecent(o, copieProposee)}
          <p>La fiche a été modifiée ailleurs depuis cette copie : la reprendre <b>remplacera</b> ces changements.</p>
        {/if}
        <button type="button" class="grand" onclick={reprendreCopie}>Utiliser la copie de cet appareil</button>
        <button type="button" class="lien" onclick={abandonnerCopie}>Garder la version du serveur</button>
      </div>
    </div>
  {/if}
  {#if auto.etat === "conflit"}
    <div class="erreur avec-icone" data-etat="conflit" role="alert">
      {@render icone("conflit")}
      <div class="avis-corps">
        <p>Cette fiche a été modifiée ailleurs (un autre onglet ou appareil). Vos dernières modifications <b>ne sont pas enregistrées</b>.</p>
        <p><button type="button" class="grand" onclick={() => location.reload()}>Recharger la fiche</button> pour reprendre depuis la version enregistrée.</p>
      </div>
    </div>
  {:else if auto.etat === "session_expiree"}
    <!-- TEXTES PROVISOIRES (issue #15) : le choix des mots revient au directeur de projet. Le lien s'ouvre dans un NOUVEL onglet : la fiche et sa copie locale restent ici. -->
    <div class="erreur avec-icone" data-etat="session-expiree" role="alert">
      {@render icone("deconnexion")}
      <div class="avis-corps">
        <p><b>Votre session a expiré</b> : vos dernières modifications <b>ne sont pas enregistrées</b> sur le serveur. Une copie reste sur cet appareil.</p>
        <p>Reconnectez-vous, puis revenez ici et choisissez « Réessayer ».</p>
        <a href={resolve("/")} target="_blank" rel="noopener noreferrer" aria-label="Se reconnecter (s'ouvre dans un nouvel onglet)">Se reconnecter</a>
        <button type="button" class="grand" onclick={reessayer}>Réessayer</button>
      </div>
    </div>
  {:else if auto.etat === "serveur_indisponible"}
    <div class="erreur avec-icone" data-etat="serveur-indisponible" role="alert">
      {@render icone("serveur")}
      <div class="avis-corps">
        <p><b>Le serveur ne répond pas correctement</b> : vos dernières modifications <b>ne sont pas enregistrées</b>. Les essais automatiques sont arrêtés ; une copie reste sur cet appareil.</p>
        <p>Modifier la fiche relance les essais, ou choisissez « Réessayer ».</p>
        <button type="button" class="grand" onclick={reessayer}>Réessayer</button>
      </div>
    </div>
  {:else if auto.etat === "lecture_seule" && editable}
    <div class="erreur info avec-icone" data-etat="lecture-seule" role="status">
      {@render icone("cadenas")}
      <div class="avis-corps">Cette fiche vient d'être validée : elle est en lecture seule.</div>
    </div>
  {/if}
  {#if lignePlan.inconnues.length}
    <div class="erreur attention avec-icone" data-etat="mesure-inconnue" role="alert">
      {@render icone("question")}
      <div class="avis-corps">
        <b>Mesures que cet écran ne sait pas afficher :</b>
        <ul>{#each lignePlan.inconnues as u (u.code)}<li>{u.code} : {u.raison}</li>{/each}</ul>
      </div>
    </div>
  {/if}

  {#if direct}
    <section class="chronos" data-testid="chronos" aria-label="Chronomètres de la séance">
      <div class="ligne">
        <b>Séance</b> <output data-testid="chrono-seance">{affichage("seance")}</output>
        <button type="button" class="grand" onclick={gesteSeance}>{enMarche(chronos.seance) ? "Mettre en pause" : chronos.seance.touche ? "Reprendre la séance" : "Démarrer la séance"}</button>
      </div>
      <div class="ligne">
        <b>Temps actif</b> <output data-testid="chrono-actif">{affichage("actif")}</output>
        <button type="button" class="grand" class:sel={enMarche(chronos.actif)} disabled={!enMarche(chronos.seance)} onclick={() => gestePartie("actif")}>{enMarche(chronos.actif) ? "Arrêter" : "Démarrer"}</button>
      </div>
      <div class="ligne">
        <b>Temps mort</b> <output data-testid="chrono-mort">{affichage("mort")}</output>
        <button type="button" class="grand" class:sel={enMarche(chronos.mort)} disabled={!enMarche(chronos.seance)} onclick={() => gestePartie("mort")}>{enMarche(chronos.mort) ? "Arrêter" : "Démarrer"}</button>
      </div>
      <p class="note">Temps actif et temps mort ne courent jamais ensemble ; la pause de la séance arrête les deux. Les durées sont reportées dans la fiche à l'arrêt. Les chronomètres restent utilisables même si la fiche est en conflit : la mesure est locale, rien n'est perdu au rechargement.</p>
      {#if rappel !== null}
        <div class="erreur attention avec-icone" data-etat="rappel" role="alert" data-testid="rappel">
          {@render icone("horloge")}
          <div class="avis-corps">
            <p>Relevé d'engagement {rappel + 1} ({["début", "milieu", "fin"][rappel]} de séance) à saisir.</p>
            <button type="button" class="grand" onclick={() => allerAuReleve(rappel)}>Saisir maintenant</button>
            <button type="button" class="lien" onclick={() => (rappelsIgnores[rappel] = true)}>Plus tard</button>
          </div>
        </div>
      {/if}
      <button type="button" class="lien" data-testid="declencher-releve" onclick={() => allerAuReleve(prochainReleveVide(etat.engages))}>Déclencher un relevé d'engagement</button>
    </section>
  {/if}
  </div>

  <fieldset disabled={!editable || bloque} class="corps">
    <h2>La séance</h2>
    {@render entierChamp("effectif", etat.effectif_present, (n) => (etat.effectif_present = n), "Effectif présent")}
    {@render dureeChamp("dureePrevue", etat.duree_prevue_s, (n) => (etat.duree_prevue_s = n), "Durée prévue")}
    {@render dureeChamp("dureeSeance", etat.duree_seance_s, (n) => { etat.duree_seance_s = n; corriger("seance")(n); }, "Durée totale de la séance")}
    <label class="champ">
      <span>Objet de la séance</span>
      <textarea rows="2" value={etat.objet ?? ""} oninput={(e) => (etat.objet = e.currentTarget.value)}></textarea>
    </label>

    <h2>Mesures</h2>
    {#each lignePlan.groupes as g (g.indicateur)}
      <section class="groupe">
        <h3>{g.intitule}</h3>
        {#if g.mode_mesure}<p class="note">Mode de mesure : {g.mode_mesure}</p>{/if}
        {#each g.controles as c (c.def.code)}{@render controle(c)}{/each}
      </section>
    {/each}

    <h2>Positionnement</h2>
    <p class="note">Niveau 1 à 4 ou NO (non observé : {nbNo}/{maxNo} utilisés ; interdit sur les indicateurs critiques). Au niveau 1, les faits observés sont obligatoires.</p>
    {#each ref.domaines as dom (dom.code)}
      <h3>{dom.code} · {dom.libelle} ({dom.poids} %)</h3>
      {#each indicateurs.filter((i: IndicateurRef) => i.domaine === dom.code) as ind (ind.code)}
        {@const v = etat.positionnement[ind.code]}
        <article class="indic" class:crit={ind.critique} data-testid={"indicateur-" + ind.code}>
          <h4>{ind.code} — {ind.libelle} <small>poids {ind.poids}</small>{#if ind.critique} <span class="badge">CRITIQUE — NO interdit</span>{/if}</h4>
          <div class="niveaux">
            {#each ref.niveaux as n (n.niveau)}
              <button type="button" class="niv" class:sel={v === n.niveau} aria-pressed={v === n.niveau} onclick={() => choisir(ind.code, n.niveau as Valeur)}>
                <b>{n.niveau} — {n.libelle}</b>
                <span>{ind.descripteurs?.[String(n.niveau)] ?? ""}</span>
              </button>
            {/each}
            <button type="button" class="niv no" class:sel={v === "NO"} aria-pressed={v === "NO"} disabled={ind.critique || (nbNo >= maxNo && v !== "NO")} onclick={() => choisir(ind.code, "NO")}><b>NO — Non observé</b></button>
          </div>
          {#if v === 1}
            <label class="champ">
              <span>Faits observés (obligatoire au niveau 1)</span>
              <textarea rows="2" value={etat.faits[ind.code] ?? ""} class:invalide={!(etat.faits[ind.code] ?? "").trim()} oninput={(e) => (etat.faits[ind.code] = e.currentTarget.value)}></textarea>
            </label>
          {/if}
        </article>
      {/each}
    {/each}
  </fieldset>

  {#if editable}
    <section class="validation">
      <h2>Validation</h2>
      {#if incoherences.length}
        <div class="erreur" role="alert" data-testid="incoherences">
          <b>À corriger :</b>
          <ul>{#each incoherences as e, i (i)}<li>{e.message}</li>{/each}</ul>
        </div>
      {/if}
      {#if pretAValider && !incoherences.length}
        <p class="ok" data-testid="pret">La fiche est complète : elle peut être validée.</p>
      {:else}
        <p class="note" data-testid="refus-prevu">{refusPrevu.message}</p>
        {#if refusPrevu.details.length}
          <details><summary>Voir le détail</summary><ul>{#each refusPrevu.details as d, i (i)}<li>{d}</li>{/each}</ul></details>
        {/if}
      {/if}
      {#if blocage}<p class="erreur" role="alert">{blocage}</p>{/if}
      <form method="POST" action="?/soumettre" use:enhance={surValidation}>
        <input type="hidden" name="id" value={o.id} />
        <input type="hidden" name="revision" value={revisionPourValidation} />
        <button type="submit" class="grand" disabled={bloque}>Valider la fiche</button>
      </form>
      <p class="note">Une fois validée, la fiche est en lecture seule : le résultat est calculé par le serveur.</p>
    </section>
  {/if}
</section>

<style>
  .editeur { margin-top: var(--et-space-lg); }
  /*
   * Blocs collants. PETIT ECRAN (largeur < 48rem) OU FAIBLE HAUTEUR (hauteur < 42rem), zoom a 200 % compris : seule la barre d'etat est collante
   * (top: 0) ; `display: contents` rend l'enveloppe transparente pour que la barre colle a la section entiere, et les chronometres defilent.
   * GRAND ECRAN SANS AVIS : l'enveloppe entiere est collante, les deux blocs sont dans le meme flux, donc jamais d'espace ni de chevauchement quelle
   * que soit la hauteur de la barre d'etat ; elle ne depasse jamais 25 % de la hauteur de la fenetre, le reste defile DANS l'enveloppe.
   * AVEC UN AVIS (classe .avis) : comme sur petit ecran, seule la barre d'etat colle ; un avis n'est donc jamais dans une zone a defilement interne.
   * Fonds collants OPAQUES (jetons en #RRGGBB, jamais de transparence) : l'enveloppe prend --et-background (le fond de la page, elle s'y fond), la
   * barre d'etat --et-surface-container-high (ou --et-error-container en alerte), les chronometres --et-surface-container-lowest.
   * Couleurs, tailles, espacements et traits : uniquement des jetons --et-* (tokens.css). Page forcee en clair tant que la route n'est pas dans PAGES_THEMEES.
   */
  .collant { display: contents; }
  .etat { position: sticky; top: 0; background: var(--et-surface-container-high); color: var(--et-on-surface); border: var(--et-border-thin) solid var(--et-outline); padding: var(--et-space-sm) var(--et-space-lg); border-radius: var(--et-radius-field); z-index: 2; font-weight: 600; }
  .etat.alerte { background: var(--et-error-container); color: var(--et-on-error-container); border-color: var(--et-error); }
  .corps { border: 0; padding: 0; margin: 0; min-width: 0; }
  .champ { display: block; margin: var(--et-space-md) 0; font-weight: 600; }
  .champ span { display: block; }
  input[type="text"], textarea { color: var(--et-on-surface); background: var(--et-surface-bright); border: var(--et-border-thin) solid var(--et-outline); border-radius: var(--et-radius-field); font-family: inherit; }
  input[type="text"]::placeholder, textarea::placeholder { color: var(--et-on-surface-variant); }
  .champ input[type="text"], textarea { display: block; width: 100%; box-sizing: border-box; font-size: var(--et-text-lg); padding: var(--et-space-md); min-height: var(--et-touch-field); }
  fieldset.duree { border: 0; padding: 0; margin: var(--et-space-md) 0; }
  fieldset.duree legend { font-weight: 600; }
  fieldset.duree label { display: inline-block; margin-right: var(--et-space-lg); font-weight: 400; }
  fieldset.duree input { width: var(--et-field-narrow); font-size: var(--et-text-lg); padding: var(--et-space-md); min-height: var(--et-touch-field); }
  input.invalide, textarea.invalide { border: var(--et-border-medium) solid var(--et-error); background: var(--et-error-container); color: var(--et-on-error-container); }
  .erreur-champ { color: var(--et-error); display: block; }
  .groupe { border-top: var(--et-border-medium) solid var(--et-outline-variant); margin-top: var(--et-space-lg); }
  .mesure { margin: var(--et-space-md) 0; padding: var(--et-space-sm) var(--et-space-md); border-left: var(--et-border-thick) solid var(--et-outline); }
  .mesure h4 { margin: var(--et-space-xs) 0; }
  .compteur { display: flex; gap: var(--et-space-sm); align-items: center; flex-wrap: wrap; }
  .compteur input { width: var(--et-field-narrow); font-size: var(--et-text-xl); text-align: center; padding: var(--et-space-sm); min-height: var(--et-touch-field); }
  .compteur button, .oui-non button, .liste button { min-height: var(--et-touch-field); min-width: var(--et-touch-field); padding: 0 var(--et-space-lg); font-size: var(--et-text-lg); }
  .oui-non { display: flex; gap: var(--et-space-sm); align-items: center; }
  .sel { background: var(--et-secondary-container); color: var(--et-on-secondary-container); border: var(--et-border-thick) solid var(--et-primary); font-weight: 700; }
  .liste { display: flex; flex-direction: column; gap: var(--et-space-xs); align-items: flex-start; }
  .opt { font-weight: 400; display: flex; gap: var(--et-space-sm); align-items: center; min-height: var(--et-touch-min); }
  .opt input { width: var(--et-check-size); height: var(--et-check-size); }
  .releves { display: grid; grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr)); gap: var(--et-space-sm) var(--et-space-lg); align-items: start; }
  .indic { border: var(--et-border-medium) solid var(--et-outline); border-radius: var(--et-radius-card); padding: var(--et-space-sm) var(--et-space-lg); margin: var(--et-space-md) 0; }
  .indic.crit { border-color: var(--et-warning); border-width: var(--et-border-thick); }
  .niveaux { display: grid; grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr)); gap: var(--et-space-sm); }
  .niv { text-align: left; min-height: var(--et-touch-field-max); padding: var(--et-space-sm); display: flex; flex-direction: column; gap: var(--et-space-xs); font-size: var(--et-text-md); }
  .niv.no { justify-content: center; }
  .badge { background: var(--et-warning-container); color: var(--et-on-warning-container); border: var(--et-border-thin) solid var(--et-warning); border-radius: var(--et-radius-field); padding: 0 var(--et-space-xs); font-size: var(--et-text-sm); }
  .note { color: var(--et-on-surface-variant); }
  .arb { color: var(--et-warning); }
  .erreur { border: var(--et-border-thick) solid var(--et-error); background: var(--et-error-container); color: var(--et-on-error-container); padding: var(--et-space-md) var(--et-space-lg); border-radius: var(--et-radius-card); }
  /* lot 3 : familles d'avis. Meme gabarit (.erreur), couleurs par jetons existants ; le sens est porte par l'icone ET le texte, jamais par la couleur seule. */
  .erreur.attention { background: var(--et-warning-container); color: var(--et-on-warning-container); border-color: var(--et-warning); }
  .erreur.info { background: var(--et-secondary-container); color: var(--et-on-secondary-container); border-color: var(--et-secondary); }
  .avec-icone { display: flex; align-items: flex-start; gap: var(--et-space-md); }
  .avis-corps { flex: 1; min-width: 0; }
  .avis-corps a { display: inline-flex; align-items: center; min-block-size: var(--et-touch-min); margin-inline-end: var(--et-space-lg); }
  /* Icone = hauteur d'UNE ligne de texte (interligne 1,5 de base.css x 1 rem = 24 px = --et-space-xl) et alignee sur la PREMIERE ligne : elle est donc
     centree sur elle. Le premier paragraphe d'un avis n'a pas de marge haute, sinon le texte descendrait sous l'icone. */
  .etat-ligne { display: flex; align-items: flex-start; gap: var(--et-space-sm); }
  .icone { flex: none; inline-size: var(--et-space-xl); block-size: var(--et-space-xl); }
  .avis-corps > :first-child { margin-block-start: 0; }
  .avis-corps > :last-child { margin-block-end: 0; }
  .ok { border: var(--et-border-medium) solid var(--et-success); background: var(--et-success-container); color: var(--et-on-success-container); padding: var(--et-space-sm) var(--et-space-lg); border-radius: var(--et-radius-card); }
  .grand { min-height: var(--et-touch-field); padding: 0 var(--et-space-xl); font-size: var(--et-text-lg); }
  .lien { background: none; border: 0; color: var(--et-primary); text-decoration: underline; cursor: pointer; }
  .chronos { background: var(--et-surface-container-lowest); color: var(--et-on-surface); border: var(--et-border-medium) solid var(--et-outline); border-radius: var(--et-radius-card); padding: var(--et-space-md) var(--et-space-lg); margin: var(--et-space-md) 0; }
  .ligne { display: flex; align-items: center; gap: var(--et-space-lg); margin: var(--et-space-xs) 0; }
  .ligne b { min-width: var(--et-label-min); }
  .ligne output { font-size: var(--et-text-2xl); font-variant-numeric: tabular-nums; min-width: var(--et-value-min); }
  .validation { margin-top: var(--et-space-2xl); border-top: var(--et-border-thick) solid var(--et-outline); }
  @media (min-width: 48rem) and (min-height: 42rem) {
    .collant:not(.avis) { display: block; position: sticky; top: 0; z-index: 2; max-height: 25vh; overflow-y: auto; background: var(--et-background); }
    .collant:not(.avis) .etat { position: static; }
    /* les trois chronometres sur une ligne pour tenir dans 25 % de la hauteur ; la note passe dessous, pleine largeur */
    .collant:not(.avis) .chronos { display: flex; flex-wrap: wrap; gap: 0 var(--et-space-xl); }
    .collant:not(.avis) .chronos .ligne { flex: 1 1 18rem; }
    .collant:not(.avis) .chronos > :not(.ligne) { flex: 1 1 100%; }
  }
</style>
