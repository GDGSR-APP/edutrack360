// @vitest-environment jsdom
/*
 * Caracterisation de EditeurFiche (issue #13) : evenements du navigateur et de SvelteKit : autre onglet (StorageEvent), pagehide,
 * beforeNavigate (sortie de page), validation par use:enhance. Fige le comportement ACTUEL, sans rien corriger. Donnees fictives.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installer, nettoyer, monter, demonter, racine, etat, saisirEffectif, fetchSimule, succes, echec, fiche, boutons, cliquer, champsDuree, chrono, CLE_CHRONO, CLE_BROUILLON, FICHE_ID, vi, flushSync } from "./aides.js";

beforeEach(installer);
afterEach(nettoyer);

describe("EditeurFiche : autre onglet (StorageEvent sur les chronometres)", () => {
  const autre = (acc) => JSON.stringify({ seance: { acc, depuis: null, touche: true }, actif: { acc: 0, depuis: null, touche: false }, mort: { acc: 0, depuis: null, touche: false } });
  const evenement = (cle, valeur) => { window.dispatchEvent(new StorageEvent("storage", { key: cle, newValue: valeur })); flushSync(); };

  it("l'etat des chronometres ecrit par l'autre onglet est adopte, sans report dans la fiche ni reecriture locale", () => {
    monter();
    evenement(CLE_CHRONO, autre(12_000));
    expect(chrono("seance")).toBe("00:12");
    const d = champsDuree("Durée totale de la séance");
    expect([d.min.value, d.sec.value]).toEqual(["", ""]);
    expect(localStorage.getItem(CLE_CHRONO)).toBeNull();
    expect(etat()).toBe("Aucune modification");
  });

  it("une autre cle, ou une valeur illisible, est ignoree", () => {
    monter();
    evenement("edutrack.chrono.autre.fiche", autre(12_000));
    evenement(CLE_CHRONO, "{pas du json");
    evenement(CLE_CHRONO, null);
    expect(chrono("seance")).toBe("00:00");
  });

  it("mode differe : aucun ecouteur, l'evenement est sans effet", () => {
    monter(fiche("differe"));
    evenement(CLE_CHRONO, autre(12_000));
    expect(racine().querySelector('[data-testid="chronos"]')).toBeNull();
  });
});

describe("EditeurFiche : pagehide (envoi de derniere chance)", () => {
  const pagehide = () => window.dispatchEvent(new Event("pagehide"));

  it("fiche non modifiee : aucun envoi", () => {
    const f = fetchSimule(succes());
    monter();
    pagehide();
    expect(f).not.toHaveBeenCalled();
  });

  it("fiche modifiee : un fetch keepalive part tout de suite avec id / revision / patch", () => {
    const f = fetchSimule(succes());
    monter();
    saisirEffectif("25");
    pagehide();
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("?/enregistrer");
    expect(init.keepalive).toBe(true);
    expect(init.method).toBe("POST");
    expect(init.body.get("id")).toBe(FICHE_ID);
    expect(init.body.get("revision")).toBe("1");
    expect(JSON.parse(init.body.get("patch")).effectif_present).toBe(25);
  });

  it("l'echec de cet envoi est avale (aucune erreur non geree) et la copie locale reste", async () => {
    const f = fetchSimule(() => Promise.reject(new Error("coupe")));
    monter();
    saisirEffectif("25");
    pagehide();
    await vi.advanceTimersByTimeAsync(0);
    expect(f).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(CLE_BROUILLON)).not.toBeNull();
  });

  it("apres un conflit (envoi impossible) : aucun envoi", async () => {
    const f = fetchSimule(echec("conflit"));
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    expect(f).toHaveBeenCalledTimes(1);
    pagehide();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("fiche en lecture seule : aucun envoi", () => {
    const f = fetchSimule(succes());
    monter(fiche("differe", { statut: "validee" }), { editable: false });
    pagehide();
    expect(f).not.toHaveBeenCalled();
  });

  it("apres demontage du composant, l'ecouteur est retire", () => {
    const f = fetchSimule(succes());
    monter();
    saisirEffectif("25");
    demonter();
    pagehide();
    expect(f).not.toHaveBeenCalled();
  });
});

describe("EditeurFiche : beforeNavigate (sortie de page)", () => {
  const navigation = (surcharge = {}) => ({ cancel: vi.fn(), willUnload: false, to: { url: new URL("http://localhost/observations") }, ...surcharge });
  const naviguer = (nav) => globalThis.__avantNavigation(nav);

  it("fiche non modifiee : la navigation n'est ni annulee ni retardee", () => {
    monter();
    const nav = navigation();
    naviguer(nav);
    expect(nav.cancel).not.toHaveBeenCalled();
  });

  it("fiche modifiee, navigation interne : annulee, enregistrement d'abord, puis navigation rejouee (goto) vers la meme adresse", async () => {
    const f = fetchSimule(succes());
    globalThis.__goto = vi.fn();
    monter();
    saisirEffectif("25");
    const nav = navigation();
    naviguer(nav);
    expect(nav.cancel).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(f).toHaveBeenCalledTimes(1);
    expect(globalThis.__goto).toHaveBeenCalledTimes(1);
    expect(globalThis.__goto.mock.calls[0][0].href).toBe("http://localhost/observations");
  });

  it("fermeture de la page ou adresse externe (willUnload) : annulee pour que le navigateur demande confirmation, aucun envoi ni goto", async () => {
    const f = fetchSimule(succes());
    globalThis.__goto = vi.fn();
    monter();
    saisirEffectif("25");
    const nav = navigation({ willUnload: true });
    naviguer(nav);
    await vi.advanceTimersByTimeAsync(5000);
    expect(nav.cancel).toHaveBeenCalledTimes(1);
    expect(globalThis.__goto).not.toHaveBeenCalled();
    expect(f).toHaveBeenCalledTimes(1); // seulement l'enregistrement continu a 1200 ms
  });

  it("navigation sans destination : annulee, aucun goto", async () => {
    globalThis.__goto = vi.fn();
    fetchSimule(succes());
    monter();
    saisirEffectif("25");
    const nav = navigation({ to: null });
    naviguer(nav);
    await vi.advanceTimersByTimeAsync(0);
    expect(nav.cancel).toHaveBeenCalledTimes(1);
    expect(globalThis.__goto).not.toHaveBeenCalled();
  });

  it("enregistrement impossible (conflit) : confirmation demandee ; « Quitter quand même » accepte -> goto", async () => {
    fetchSimule(echec("conflit"));
    const confirmation = vi.fn(() => true);
    vi.stubGlobal("confirm", confirmation);
    globalThis.__goto = vi.fn();
    monter();
    saisirEffectif("25");
    naviguer(navigation());
    await vi.advanceTimersByTimeAsync(0);
    expect(confirmation).toHaveBeenCalledTimes(1);
    expect(confirmation.mock.calls[0][0]).toContain("Les dernières modifications n'ont pas pu être enregistrées sur le serveur.");
    expect(confirmation.mock.calls[0][0]).toContain("Quitter quand même ?");
    expect(globalThis.__goto).toHaveBeenCalledTimes(1);
  });

  it("enregistrement impossible (conflit) : confirmation refusee -> pas de goto, la fiche reste en conflit", async () => {
    fetchSimule(echec("conflit"));
    vi.stubGlobal("confirm", vi.fn(() => false));
    globalThis.__goto = vi.fn();
    monter();
    saisirEffectif("25");
    naviguer(navigation());
    await vi.advanceTimersByTimeAsync(0);
    flushSync();
    expect(globalThis.__goto).not.toHaveBeenCalled();
    expect(etat()).toBe("Non enregistré : la fiche a été modifiée ailleurs");
  });

  it("fiche en lecture seule : la navigation n'est pas retenue", () => {
    monter(fiche("differe", { statut: "validee" }), { editable: false });
    const nav = navigation();
    naviguer(nav);
    expect(nav.cancel).not.toHaveBeenCalled();
  });
});

describe("EditeurFiche : validation par use:enhance (« Valider la fiche »)", () => {
  const contexte = () => ({ formData: new FormData(), cancel: vi.fn() });

  it("le formulaire pointe vers ?/soumettre, avec id et revision en champs caches", () => {
    monter();
    const form = racine().querySelector("form");
    expect(form.getAttribute("action")).toBe("?/soumettre");
    expect(form.method).toBe("post");
    expect(form.querySelector('input[name="id"]').value).toBe(FICHE_ID);
    expect(form.querySelector('input[name="revision"]').value).toBe("1");
    expect(boutons("Valider la fiche")[0].disabled).toBe(false);
  });

  it("fiche deja enregistree : rien n'est envoye, la revision VIVANTE est posee dans le formulaire", async () => {
    const f = fetchSimule(succes());
    monter();
    const ctx = contexte();
    await globalThis.__enhanceSoumission(ctx);
    expect(f).not.toHaveBeenCalled();
    expect(ctx.cancel).not.toHaveBeenCalled();
    expect(ctx.formData.get("revision")).toBe("1");
  });

  it("fiche modifiee : enregistrement d'abord, puis la revision rendue par le serveur part avec la validation", async () => {
    const f = fetchSimule(succes(7));
    monter();
    saisirEffectif("25");
    const ctx = contexte();
    await globalThis.__enhanceSoumission(ctx);
    expect(f).toHaveBeenCalledTimes(1);
    expect(ctx.cancel).not.toHaveBeenCalled();
    expect(ctx.formData.get("revision")).toBe("7");
    expect(racine().querySelector('input[name="revision"]').value).toBe("7");
  });

  it("enregistrement impossible (conflit) : validation annulee et message « n'est pas validée »", async () => {
    fetchSimule(echec("conflit"));
    monter();
    saisirEffectif("25");
    const ctx = contexte();
    await globalThis.__enhanceSoumission(ctx);
    flushSync();
    expect(ctx.cancel).toHaveBeenCalledTimes(1);
    expect(racine().textContent).toContain("La fiche n'a pas pu être enregistrée : elle n'est pas validée. Vérifiez la connexion, puis réessayez.");
    expect(boutons("Valider la fiche")[0].disabled).toBe(true);
  });

  it("mode direct : tous les chronometres sont arretes avant la validation et leurs durees reportees", async () => {
    const f = fetchSimule(succes(2));
    monter();
    cliquer("Démarrer la séance");
    cliquer("Démarrer", { n: 0 });
    await vi.advanceTimersByTimeAsync(6000);
    const ctx = contexte();
    const attente = globalThis.__enhanceSoumission(ctx);
    await vi.advanceTimersByTimeAsync(0);
    await attente;
    flushSync();
    expect(boutons("Reprendre la séance")).toHaveLength(1);
    const d = champsDuree("Durée totale de la séance");
    expect([d.min.value, d.sec.value]).toEqual(["0", "6"]);
    expect(JSON.parse(f.mock.calls[0][1].body.get("patch")).duree_seance_s).toBe(6);
    expect(ctx.formData.get("revision")).toBe("2");
  });

  it("les messages de validation affichent « La fiche est complète » seulement si tout est renseigne (sinon le refus prevu)", () => {
    monter();
    expect(racine().querySelector('[data-testid="pret"]')).toBeNull();
    expect(racine().querySelector('[data-testid="refus-prevu"]')).not.toBeNull();
  });
});
