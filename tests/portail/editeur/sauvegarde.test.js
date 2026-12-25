// @vitest-environment jsdom
/*
 * Caracterisation de EditeurFiche (issue #13) : enregistrement continu. Fige le comportement ACTUEL, sans rien corriger.
 * Donnees fictives. Horloge et reseau simules ; reponses du serveur au format reel (devalue), voir aides.js.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installer, nettoyer, monter, etat, saisirEffectif, fetchSimule, succes, echec, reponseNonJson, reponseInattendue, brouillonEnStockage, cleDeStockage, CLE_BROUILLON, FICHE_ID, vi, flushSync } from "./aides.js";

beforeEach(installer);
afterEach(nettoyer);

describe("EditeurFiche : enregistrement automatique", () => {
  it("a l'ouverture : « Aucune modification », aucun envoi, aucune copie locale", async () => {
    const f = fetchSimule(succes());
    monter();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(etat()).toBe("Aucune modification");
    expect(f).not.toHaveBeenCalled();
    expect(cleDeStockage("edutrack.brouillon.")).toEqual([]);
  });

  it("saisie : « Non enregistré », puis a 1200 ms un POST ?/enregistrer avec FormData id / revision / patch", async () => {
    const f = fetchSimule(succes());
    monter();
    saisirEffectif("25");
    expect(etat()).toBe("Non enregistré");
    await vi.advanceTimersByTimeAsync(1199);
    expect(f).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0];
    expect(url).toBe("?/enregistrer");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "x-sveltekit-action": "true" });
    expect(init.body).toBeInstanceOf(FormData);
    expect(init.body.get("id")).toBe(FICHE_ID);
    expect(init.body.get("revision")).toBe("1");
    expect(JSON.parse(init.body.get("patch")).effectif_present).toBe(25);
    expect(init.keepalive).toBeUndefined();
  });

  it("pendant l'envoi : « Enregistrement… » ; apres la reponse : « Enregistré à h min » (heure du serveur, fuseau du Maroc)", async () => {
    let rendre;
    const f = fetchSimule(() => new Promise((r) => (rendre = r)));
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    flushSync();
    expect(etat()).toBe("Enregistrement…");
    rendre(succes(2, "2026-12-16T09:31:00+01:00"));
    await vi.advanceTimersByTimeAsync(0);
    flushSync();
    // seules les minutes sont verifiees exactement : l'heure depend de la table des fuseaux de Node (Africa/Casablanca)
    expect(etat()).toMatch(/^Enregistré à \d{1,2} h 31$/);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("succes : la revision rendue devient la base de l'envoi suivant", async () => {
    const f = fetchSimule(succes(2), succes(3));
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    saisirEffectif("26");
    await vi.advanceTimersByTimeAsync(1200);
    expect(f).toHaveBeenCalledTimes(2);
    expect(f.mock.calls[0][1].body.get("revision")).toBe("1");
    expect(f.mock.calls[1][1].body.get("revision")).toBe("2");
    expect(etat()).toMatch(/^Enregistré à /);
  });

  it("succes : la copie locale est ecrite des la saisie, puis effacee si le serveur a confirme EXACTEMENT ce contenu", async () => {
    fetchSimule(succes());
    monter();
    saisirEffectif("25");
    expect(cleDeStockage("edutrack.brouillon.")).toEqual([CLE_BROUILLON]);
    const copie = JSON.parse(localStorage.getItem(CLE_BROUILLON));
    expect(copie.base).toBe(1);
    expect(copie.patch.effectif_present).toBe(25);
    await vi.advanceTimersByTimeAsync(1200);
    expect(localStorage.getItem(CLE_BROUILLON)).toBeNull();
  });

  it("succes : la copie locale est GARDEE si la saisie a change pendant l'envoi, et un second envoi suit sans delai", async () => {
    let rendre;
    const f = fetchSimule(() => new Promise((r) => (rendre = r)), () => new Promise(() => {}));
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    saisirEffectif("26"); // pendant l'envoi de « 25 »
    rendre(succes(2));
    await vi.advanceTimersByTimeAsync(0);
    expect(JSON.parse(localStorage.getItem(CLE_BROUILLON)).patch.effectif_present).toBe(26);
    await vi.advanceTimersByTimeAsync(0);
    expect(f).toHaveBeenCalledTimes(2);
    expect(JSON.parse(f.mock.calls[1][1].body.get("patch")).effectif_present).toBe(26);
    expect(f.mock.calls[1][1].body.get("revision")).toBe("2");
    expect(localStorage.getItem(CLE_BROUILLON)).not.toBeNull(); // le second envoi est en cours : rien n'est encore confirme
  });

  it("un champ vide n'envoie jamais 0 : l'effectif vide reste null", async () => {
    const f = fetchSimule(succes());
    monter();
    saisirEffectif("25");
    saisirEffectif("");
    await vi.advanceTimersByTimeAsync(1200);
    expect(JSON.parse(f.mock.calls[0][1].body.get("patch")).effectif_present).toBeNull();
  });

  it("saisie invalide : message sous le champ, valeur non prise en compte, rien d'envoye", async () => {
    const f = fetchSimule(succes());
    const racine = monter();
    saisirEffectif("abc");
    expect(racine.textContent).toContain("Nombre entier positif ou nul attendu : valeur non prise en compte.");
    await vi.advanceTimersByTimeAsync(5000);
    expect(f).not.toHaveBeenCalled();
    expect(etat()).toBe("Aucune modification");
  });
});

describe("EditeurFiche : erreurs d'enregistrement et nouvel essai", () => {
  it("erreur reseau : « Non enregistré : nouvel essai en cours », nouvel essai toutes les 5 s, copie locale conservee", async () => {
    const f = fetchSimule(() => { throw new Error("reseau coupe"); });
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    flushSync();
    expect(etat()).toBe("Non enregistré : nouvel essai en cours");
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4999);
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(f).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(f).toHaveBeenCalledTimes(3);
    expect(localStorage.getItem(CLE_BROUILLON)).not.toBeNull();
  });

  it("reponse non JSON (issue #15) : plus le meme comportement qu'une erreur reseau : 3 essais espaces de 5 s, puis etat « serveur indisponible »", async () => {
    // Ce test etait « reponse non JSON : meme comportement qu'une erreur reseau » (issue #13) ; son commentaire « A LA CORRECTION » prevoyait ce changement.
    const f = fetchSimule(reponseNonJson());
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    flushSync();
    expect(etat()).toBe("Non enregistré : nouvel essai en cours"); // la serie d'essais est en cours
    await vi.advanceTimersByTimeAsync(5000);
    expect(f).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5000);
    flushSync();
    expect(f).toHaveBeenCalledTimes(3);
    expect(etat()).toBe("Non enregistré : serveur indisponible"); // puis arret : plus d'essai sans fin
    await vi.advanceTimersByTimeAsync(60_000);
    expect(f).toHaveBeenCalledTimes(3);
    expect(localStorage.getItem(CLE_BROUILLON)).not.toBeNull(); // la copie locale reste
  });

  it("reponse JSON d'un type inattendu (redirection AILLEURS que vers « / ») : traitee comme un serveur indisponible, 3 essais puis arret", async () => {
    // Ce test figeait « meme etat d'erreur, nouvel essai toutes les 5 s » sans fin (issue #13). Une redirection vers « / » est, elle, une session expiree (session-serveur.test.js).
    const f = fetchSimule(reponseInattendue());
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    flushSync();
    expect(etat()).toBe("Non enregistré : nouvel essai en cours");
    await vi.advanceTimersByTimeAsync(5000);
    expect(f).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5000);
    flushSync();
    expect(f).toHaveBeenCalledTimes(3);
    expect(etat()).toBe("Non enregistré : serveur indisponible");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("apres une erreur, un nouvel essai reussi ramene « Enregistré à … » et efface la copie locale", async () => {
    const f = fetchSimule(() => { throw new Error("reseau coupe"); }, succes(2, "2026-12-16T09:32:00+01:00"));
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    await vi.advanceTimersByTimeAsync(5000);
    flushSync();
    expect(f).toHaveBeenCalledTimes(2);
    expect(etat()).toMatch(/^Enregistré à \d{1,2} h 32$/);
    expect(localStorage.getItem(CLE_BROUILLON)).toBeNull();
  });

  it("a l'ouverture, une copie identique a la fiche du serveur n'est pas proposee et sa cle est effacee", () => {
    localStorage.setItem(CLE_BROUILLON, brouillonEnStockage({}));
    monter();
    expect(localStorage.getItem(CLE_BROUILLON)).toBeNull();
  });
});

describe("EditeurFiche : echec connu du serveur : echec de type conflit ou etat", () => {
  it("une reponse « failure » de cause inconnue est traitee comme une erreur reessayable", async () => {
    const f = fetchSimule(echec("autre-chose", "x", 500));
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    flushSync();
    expect(etat()).toBe("Non enregistré : nouvel essai en cours");
    await vi.advanceTimersByTimeAsync(5000);
    expect(f).toHaveBeenCalledTimes(2);
  });
});
