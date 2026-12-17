/*
 * Tests de RENDU de caracterisation : /observations/[id], /admin/import et EditeurFiche. Ils figent les textes ACTUELS (aucun restylage ne doit les
 * changer) et ne modifient aucun comportement.
 *
 * Methode (comme tests/portail/accueil-modules.test.js) : les VRAIS composants sont charges par Vite en rendu serveur avec les plugins du portail,
 * puis rendus avec des donnees FICTIVES (« Enseignant Test A », « Classe Test 1 »...). Aucune base, aucun navigateur, aucun Google.
 *
 * CE QUI N'EST PAS COUVERT (le rendu serveur ne l'atteint pas ; rien n'est simule pour faire semblant) :
 *   - EditeurFiche : tout ce qui depend du navigateur : copie locale (localStorage : « Des modifications de cet appareil n'ont pas ete
 *     enregistrees »), enregistrement continu (fetch : etats « Enregistrement... », « Enregistre a hh h mm », « conflit » et « erreur » de
 *     l'indicateur), chronometres du mode direct en marche, rappel de chronometre, blocage apres un echec de validation, reouverture par
 *     `location.reload()`. Seule la STRUCTURE statique du mode direct (la section des chronometres a l'arret) est figee ici.
 *   - Tout geste : saisie, clic, Tab, focus.
 *   - Le rendu visuel (couleurs, tailles, themes) : aucun navigateur ici.
 * Ces etats exigent un navigateur (essai manuel, ou un test de bout en bout a ecrire plus tard).
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const PORTAIL = join(process.cwd(), "portail");
let vite;

async function rendre(page, props) {
  const { default: Composant } = await vite.ssrLoadModule(page);
  const { render } = await vite.ssrLoadModule("svelte/server");
  return render(Composant, { props }).body;
}
const texte = (html) =>
  html
    .replace(/<!--.*?-->/gs, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&middot;/g, "·")
    .replace(/\s+/g, " ")
    .trim();
/** Bloc `<section|div ... data-testid="X">...</section|div>` (premier niveau suffit : pas d'imbrication de meme balise dans ces blocs). */
const bloc = (html, testid) => new RegExp(`<(section|div|p)\\b[^>]*data-testid="${testid}"[^>]*>[\\s\\S]*?</\\1>`).exec(html)?.[0] ?? null;

const REF = JSON.parse(readFileSync(join(process.cwd(), "docs", "referentiel", "referentiel-gdgsr-v1.json"), "utf8"));
const ID = "11111111-1111-4111-8111-111111111111";
const MOI = "00000000-0000-4000-8000-0000000000a1";
const AUTRE = "00000000-0000-4000-8000-0000000000b2";

/** Fiche fictive. `o` reunit la ligne de la vue et les colonnes de saisie (aucun nom reel). */
const fiche = (extra = {}) => ({
  id: ID,
  revision: 3,
  mode: "differe",
  statut: "brouillon",
  evaluateur_id: MOI,
  enseignant: "Enseignant Test A",
  discipline: "Mathématiques",
  classe: "Classe Test 1",
  date_seance: "2026-12-16",
  horaire: "09:30:00",
  hors_delai: false,
  reouverture_demandee: false,
  resultat: null,
  referentiel_version_id: "v-test",
  effectif_present: null, duree_prevue_s: null, objet: null, duree_seance_s: null, temps_actif_s: null, temps_mort_s: null,
  engages_1: null, engages_2: null, engages_3: null, reussites_sortie: null,
  mesures: {}, positionnement: {}, faits: {}, notes: [],
  ...extra,
});
const pageFiche = (o, extra = {}, form = null) => rendre("/src/routes/observations/[id]/+page.svelte", { data: { o, referentiel: REF, userId: MOI, mienne: true, peutDecider: false, ...extra }, form });
const VALIDEE = { statut: "valide", resultat: { score: 85, classe: "B" } };

describe("rendu de caracterisation (vraies pages, donnees fictives)", () => {
  beforeAll(async () => {
    if (!existsSync(join(PORTAIL, "node_modules", "vite", "package.json"))) throw new Error("portail/node_modules absent : lancer `npm ci --prefix portail` avant cette suite.");
    const { createServer } = await import(pathToFileURL(join(PORTAIL, "node_modules", "vite", "dist", "node", "index.js")).href);
    vite = await createServer({ root: PORTAIL, appType: "custom", logLevel: "error", server: { middlewareMode: true, watch: null } });
  }, 120_000);
  afterAll(async () => {
    await vite?.close();
  });

  // ------------------------------------------------------------------------------------------------------------------ /observations/[id]
  describe("/observations/[id]", () => {
    it("brouillon de l'evaluateur : titre, mode, statut, lien retour, editeur, section Validation", async () => {
      const html = await pageFiche(fiche());
      const t = texte(html);
      expect(t).toContain("← Observations");
      expect(texte(/<h1\b[^>]*>[\s\S]*?<\/h1>/.exec(html)[0])).toBe("Enseignant Test A · Mathématiques · Classe Test 1");
      expect(t).toContain("saisie en différé");
      expect(html).toMatch(/data-testid="statut"[^>]*>Brouillon</);
      expect(html).toContain('data-testid="editeur"');
      expect(t).toContain("Valider la fiche");
      expect(bloc(html, "resultat")).toBeNull(); // pas de resultat tant que la fiche n'est pas validee
    });

    it("mode direct : « saisie en direct » et section des chronometres", async () => {
      const html = await pageFiche(fiche({ mode: "direct" }));
      expect(texte(html)).toContain("saisie en direct");
      expect(html).toContain('data-testid="chronos"');
    });

    it("hors delai : le badge « hors delai 48 h » est affiche (texte, pas la couleur seule)", async () => {
      expect(texte(await pageFiche(fiche({ hors_delai: true })))).toContain("hors délai 48 h");
      expect(texte(await pageFiche(fiche()))).not.toContain("hors délai 48 h");
    });

    it("validee en lecture seule : statut, resultat « X / 100 — classe Y », mention du calcul serveur, demande de reouverture", async () => {
      const html = await pageFiche(fiche(VALIDEE));
      const t = texte(html);
      expect(html).toMatch(/data-testid="statut"[^>]*>Validée \(lecture seule\)</);
      expect(texte(bloc(html, "resultat"))).toContain("85 / 100 — classe B");
      expect(texte(bloc(html, "resultat"))).toContain("Calculé par le serveur à la validation.");
      expect(t).toContain("Demander la réouverture");
      expect(t).toContain("Fiche validée : lecture seule"); // indicateur de l'editeur
      expect(t).not.toContain("Valider la fiche");
    });

    it("PROVISOIRE dans le MEME bloc que « / 100 » (regle 3 d'AGENTS.md)", async () => {
      const b = bloc(await pageFiche(fiche(VALIDEE)), "resultat");
      expect(b).toContain("/ 100");
      expect(texte(b)).toContain("PROVISOIRE");
      // le texte est lu par les lecteurs d'ecran ; l'icone est decorative
      expect(b).toMatch(/data-testid="provisoire"[\s\S]*<svg[^>]*aria-hidden="true"/);
      // temoin : sur un brouillon, aucun resultat ni aucune marque
      expect(texte(await pageFiche(fiche()))).not.toContain("PROVISOIRE");
    });

    it("brouillon d'un autre evaluateur : lecture seule, pas de section Validation", async () => {
      const html = await pageFiche(fiche({ evaluateur_id: AUTRE }), { mienne: false });
      const t = texte(html);
      expect(t).toContain("Brouillon d'un autre évaluateur : lecture seule.");
      expect(t).not.toContain("Valider la fiche");
      expect(t).toContain("Fiche validée : lecture seule"); // l'editeur est en lecture seule (meme indicateur)
    });

    it("reouverture demandee : message d'attente, pas de nouvelle demande ; la direction voit Autoriser / Refuser", async () => {
      const attente = texte(await pageFiche(fiche({ ...VALIDEE, reouverture_demandee: true })));
      expect(attente).toContain("Une demande de réouverture est en attente.");
      expect(attente).not.toContain("Demander la réouverture");
      expect(attente).not.toContain("Autoriser la réouverture");
      const decision = texte(await pageFiche(fiche({ ...VALIDEE, reouverture_demandee: true, evaluateur_id: AUTRE }), { mienne: false, peutDecider: true }));
      expect(decision).toContain("Autoriser la réouverture");
      expect(decision).toContain("Refuser");
    });

    it("erreur de formulaire : message en role alert, motifs en liste", async () => {
      const html = await pageFiche(fiche(), {}, { cause: "invalide", message: "Indiquez le motif de la réouverture.", details: ["Premier motif de test", "Second motif de test"] });
      expect(html).toMatch(/<div[^>]*class="erreur[ "][^>]*role="alert"/);
      const t = texte(html);
      expect(t).toContain("Indiquez le motif de la réouverture.");
      expect(t).toContain("Premier motif de test");
      expect(t).toContain("Second motif de test");
      expect(t).not.toContain("Recharger la fiche");
    });

    it("conflit de version : message du serveur et lien « Recharger la fiche » (rechargement complet)", async () => {
      const html = await pageFiche(fiche(), {}, { cause: "conflit", message: "La fiche a changé depuis votre dernière lecture : rechargez-la.", details: [] });
      expect(texte(html)).toContain("La fiche a changé depuis votre dernière lecture : rechargez-la.");
      expect(html).toMatch(/<a[^>]*href="[^"]*\/observations\/11111111-1111-4111-8111-111111111111"[^>]*data-sveltekit-reload[^>]*>Recharger la fiche<\/a>/);
    });

    it("succes : message en role status", async () => {
      const html = await pageFiche(fiche(VALIDEE), {}, { ok: "Fiche validée." });
      expect(html).toMatch(/<p[^>]*class="ok[ "][^>]*role="status"[^>]*>Fiche validée\.<\/p>/);
    });
  });

  // ------------------------------------------------------------------------------------------------------------------ /admin/import
  describe("/admin/import", () => {
    const page = (sortie, environnement = null) => rendre("/src/routes/admin/import/+page.svelte", { data: { environnement }, form: sortie ? { sortie } : null });
    const ligne = (n, motif, libelle, detail) => ({ ligne: n, motif, libelle, detail });
    const BASE = { lignes: 4, aCreer: 2, aMettreAJour: 1, inchangees: 1, raison: null };
    const FICHIER = { lignesZone: 6, exemplesIgnores: 2, datesLuesCommeTexte: 1, ligneEntete: 3 };
    const rapport = (extra = {}) => ({ type: "rapport", jeton: "jeton-de-test", fichier: FICHIER, base: BASE, quarantaine: [], avertissements: [], signalConfiguration: null, ...extra });

    it("formulaire seul : titre, champ fichier .xlsx, bouton de verification, aucun resultat", async () => {
      const html = await page(null);
      const t = texte(html);
      expect(t).toContain("← Accueil");
      expect(t).toContain("Import des affectations enseignant – classe – matière");
      expect(html).toMatch(/<form[^>]*method="POST"[^>]*action="\?\/apercu"[^>]*enctype="multipart\/form-data"/);
      expect(html).toMatch(/<input[^>]*type="file"[^>]*name="fichier"[^>]*accept="\.xlsx"/);
      expect(t).toContain("Vérifier le fichier");
      expect(t).toContain("La vérification n'écrit rien.");
      for (const id of ["refus-fichier", "jeton-expire", "rapport", "quarantaine", "avertissements", "signal-configuration", "import-applique", "import-refuse", "appliquer"]) expect(html, id).not.toContain(`data-testid="${id}"`);
    });

    it("fichier refuse : titre, consigne, detail technique, role alert", async () => {
      const html = await page({ type: "refus_fichier", code: "trop_de_lignes", titre: "Trop de lignes", consigne: "Scinder le fichier en plusieurs envois.", detail: "détail technique de test" });
      const b = bloc(html, "refus-fichier");
      expect(b).toMatch(/role="alert"/);
      const t = texte(b);
      expect(t).toContain("FICHIER REFUSÉ — Trop de lignes");
      expect(t).toContain("Aucune ligne n'a été examinée.");
      expect(t).toContain("À faire : Scinder le fichier en plusieurs envois.");
      expect(t).toContain("Détail technique : détail technique de test (trop_de_lignes)");
    });

    it("verification expiree : message et consigne, role alert", async () => {
      const b = bloc(await page({ type: "jeton_expire" }), "jeton-expire");
      expect(b).toMatch(/role="alert"/);
      expect(texte(b)).toContain("Vérification expirée");
      expect(texte(b)).toContain("La vérification n'est plus valable (délai dépassé ou déjà utilisée). À faire : renvoyer le fichier.");
    });

    it("rapport applicable : decompte, dates lues comme texte, a creer / mettre a jour / inchangees, bouton Appliquer", async () => {
      const html = await page(rapport());
      const t = texte(bloc(html, "rapport"));
      expect(t).toContain("Résultat de la vérification");
      expect(t).toContain("6 lignes dans la zone de données · 2 ignorées comme exemples · 4 lues");
      expect(t).toContain("1 date lue comme texte");
      expect(t).toContain("À créer : 2 · à mettre à jour : 1 · inchangées : 1");
      expect(html).toMatch(/<form[^>]*action="\?\/appliquer"/);
      expect(html).toMatch(/name="jeton" value="jeton-de-test"/);
      expect(html).toContain('data-testid="appliquer"');
      expect(texte(html)).toContain("Appliquer l'import");
    });

    it("quarantaine : « N lignes a corriger — rien n'est importe », tableau Ligne / Motif / Detail, pas de bouton Appliquer", async () => {
      const html = await page(rapport({ jeton: null, quarantaine: [ligne(5, "matricule_vide", "Matricule vide", "détail test 1"), ligne(7, "classe_inexistante", "Classe inexistante", "détail test 2")] }));
      const b = bloc(html, "quarantaine");
      expect(b).toMatch(/role="alert"/);
      const t = texte(b);
      expect(t).toContain("2 lignes à corriger — rien n'est importé");
      expect(t).toContain("L'import est « tout ou rien ».");
      expect(t).toMatch(/Ligne Motif Détail/);
      expect(t).toContain("5 Matricule vide détail test 1");
      expect(t).toContain("7 Classe inexistante détail test 2");
      expect(html).not.toContain('data-testid="appliquer"');
      expect(texte(html)).not.toContain("À créer :"); // le decompte de ce qui serait importe n'est pas affiche
    });

    it("une seule ligne en quarantaine : singulier", async () => {
      const t = texte(bloc(await page(rapport({ jeton: null, quarantaine: [ligne(5, "matricule_vide", "Matricule vide", "x")] })), "quarantaine"));
      expect(t).toContain("1 ligne à corriger — rien n'est importé");
    });

    it("avertissements : affiches avec leur nombre, non bloquants, avant le bouton Appliquer", async () => {
      const html = await page(rapport({ avertissements: [ligne(9, "nom_different_du_referentiel", "Nom différent du référentiel", "avertissement test")] }));
      const t = texte(bloc(html, "avertissements"));
      expect(t).toContain("Avertissements (1) — à lire avant d'appliquer");
      expect(t).toContain("Ils ne bloquent pas l'import.");
      expect(t).toContain("9 Nom différent du référentiel avertissement test");
      expect(html.indexOf('data-testid="avertissements"')).toBeLessThan(html.indexOf('data-testid="appliquer"'));
    });

    it("signal de configuration : bloc distinct, role alert, au-dessus de la quarantaine", async () => {
      const html = await page(rapport({ jeton: null, signalConfiguration: "Message de test sur la configuration.", quarantaine: [ligne(5, "unite_inconnue", "Établissement inconnu ou hors périmètre", "x")] }));
      const b = bloc(html, "signal-configuration");
      expect(b).toMatch(/role="alert"/);
      expect(texte(b)).toContain("Probable défaut de configuration, pas de fichier");
      expect(texte(b)).toContain("Message de test sur la configuration.");
      expect(html.indexOf('data-testid="signal-configuration"')).toBeLessThan(html.indexOf('data-testid="quarantaine"'));
    });

    it("import applique : « Import applique » et decomptes accordes ; pas de bouton Appliquer", async () => {
      const html = await page({ type: "resultat", statut: "applique", base: BASE, quarantaine: [], avertissements: [] });
      const t = texte(bloc(html, "import-applique"));
      expect(t).toContain("Import appliqué");
      expect(t).toContain("2 créées, 1 mise à jour, 1 inchangée.");
      expect(html).not.toContain('data-testid="appliquer"');
    });

    it("import non applique : « rien n'a ete importe », role alert, et les lignes a corriger sont reaffichees", async () => {
      const html = await page({ type: "resultat", statut: "refuse", base: BASE, quarantaine: [ligne(5, "matricule_vide", "Matricule vide", "détail test")], avertissements: [] });
      const b = bloc(html, "import-refuse");
      expect(b).toMatch(/role="alert"/);
      expect(texte(b)).toContain("Import non appliqué");
      expect(texte(b)).toContain("rien n'a été importé");
      expect(texte(bloc(html, "quarantaine"))).toContain("1 ligne à corriger — rien n'est importé");
    });
  });

  // ------------------------------------------------------------------------------------------------------------------ titres d'onglet
  describe("titres des pages : aucun environnement ecrit en dur", () => {
    const titre = (html) => /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "";
    // Le titre est pose dans <svelte:head> : le rendu serveur le renvoie dans `head`, pas dans `body`.
    async function enTete(page, props) {
      const { default: Composant } = await vite.ssrLoadModule(page);
      const { render } = await vite.ssrLoadModule("svelte/server");
      return render(Composant, { props }).head;
    }
    it("/admin/import : « Import des affectations — EduTrack360 », avec l'environnement seulement quand il existe (jamais « (dev) » en dur)", async () => {
      expect(titre(await enTete("/src/routes/admin/import/+page.svelte", { data: { environnement: null }, form: null }))).toBe("Import des affectations — EduTrack360");
      expect(titre(await enTete("/src/routes/admin/import/+page.svelte", { data: { environnement: "Développement" }, form: null }))).toBe("Import des affectations — EduTrack360 (Développement)");
    });
    it("aucun <title> du portail ne contient « (dev) » ecrit en dur", () => {
      const fichiers = [];
      (function parcourir(d) {
        for (const nom of readdirSync(d)) {
          if (nom === "node_modules") continue;
          const c = join(d, nom);
          if (statSync(c).isDirectory()) parcourir(c);
          else if (/\.(svelte|html|ts)$/.test(nom)) fichiers.push(c);
        }
      })(join(PORTAIL, "src"));
      expect(fichiers.length).toBeGreaterThan(10);
      const fautifs = fichiers.filter((f) => /<title>[^<]*\(dev\)[^<]*<\/title>/i.test(readFileSync(f, "utf8")));
      expect(fautifs, `titres avec « (dev) » en dur : ${fautifs.join(", ")}`).toEqual([]);
    });
  });

  // ------------------------------------------------------------------------------------------------------------------ EditeurFiche
  describe("EditeurFiche (etats rendables cote serveur)", () => {
    const editeur = (o, { editable = true, referentiel = REF } = {}) => rendre("/src/lib/EditeurFiche.svelte", { o, referentiel, editable, userId: MOI });

    it("brouillon vide modifiable : indicateur « Aucune modification », section Validation, refus prevu avec son message, bouton Valider", async () => {
      const html = await editeur(fiche());
      expect(texte(bloc(html, "etat-enregistrement"))).toBe("Aucune modification");
      expect(html).toMatch(/data-testid="etat-enregistrement"[^>]*role="status"|role="status"[^>]*data-testid="etat-enregistrement"/);
      const t = texte(html);
      expect(t).toContain("Validation");
      expect(t).toContain("La fiche est vide : renseignez les mesures de la séance et positionnez les 13 indicateurs, puis validez.");
      expect(t).toContain("Valider la fiche");
      expect(t).toContain("Une fois validée, la fiche est en lecture seule : le résultat est calculé par le serveur.");
      expect(html).not.toContain('data-testid="pret"');
    });

    it("lecture seule : indicateur « Fiche validee : lecture seule », champs desactives, aucune section Validation", async () => {
      const html = await editeur(fiche(VALIDEE), { editable: false });
      expect(texte(bloc(html, "etat-enregistrement"))).toBe("Fiche validée : lecture seule");
      expect(html).toMatch(/<fieldset[^>]*\sdisabled/);
      expect(texte(html)).not.toContain("Valider la fiche");
    });

    it("sections : « La seance », « Mesures », « Positionnement » avec les 13 indicateurs et leurs poids", async () => {
      const t = texte(await editeur(fiche()));
      for (const titre of ["La séance", "Mesures", "Positionnement"]) expect(t, titre).toContain(titre);
      for (const i of REF.indicateurs) expect(t, i.code).toContain(`${i.code} — ${i.libelle}`);
      expect(t).toContain("CRITIQUE — NO interdit");
      expect(t).toMatch(/\(15 %\)/); // poids du premier domaine
    });

    it("incoherences avant validation : « A corriger » en role alert (temps actif superieur a la duree totale)", async () => {
      const html = await editeur(fiche({ effectif_present: 20, duree_seance_s: 600, temps_actif_s: 1200 }));
      const b = bloc(html, "incoherences");
      expect(b).toMatch(/role="alert"/);
      expect(texte(b)).toContain("À corriger :");
      expect(texte(b)).toContain("temps actif supérieur à la durée de la séance");
      expect(html).not.toContain('data-testid="pret"');
    });

    it("pas d'incoherence sur une fiche vide : le bloc « A corriger » est absent (temoin du precedent)", async () => {
      expect(await editeur(fiche())).not.toContain('data-testid="incoherences"');
    });

    it("type de mesure inconnu : erreur explicite, jamais ignoree", async () => {
      const ref = { ...REF, mesures: [...REF.mesures, { code: "mesure_test", libelle: "Mesure Test", type: "type_inconnu_test", indicateur: "I1", stockage: "json", position: 99 }] };
      const t = texte(await editeur(fiche(), { referentiel: ref }));
      expect(t).toContain("Mesures que cet écran ne sait pas afficher :");
      expect(t).toContain("mesure_test : type de mesure inconnu : type_inconnu_test");
    });

    it("sans mesure inconnue, ce bloc est absent (temoin)", async () => {
      expect(texte(await editeur(fiche()))).not.toContain("Mesures que cet écran ne sait pas afficher");
    });

    it("mode direct modifiable : section des chronometres a l'arret ; absente en lecture seule", async () => {
      const html = await editeur(fiche({ mode: "direct" }));
      const b = bloc(html, "chronos");
      expect(b).toMatch(/aria-label="Chronomètres de la séance"/);
      expect(texte(html)).toContain("Temps actif et temps mort ne courent jamais ensemble");
      expect(await editeur(fiche({ mode: "direct" }), { editable: false })).not.toContain('data-testid="chronos"');
    });
  });
});
