// @vitest-environment jsdom
/*
 * Lot 3 (issue #15) : deux etats d'ARRET explicites, avec texte, icone et invite, a la place du « nouvel essai en cours » sans fin.
 *   - SESSION EXPIREE : l'action du serveur redirige vers l'accueil (location « / ») -> arret immediat, « Se reconnecter » + « Réessayer » ;
 *   - SERVEUR INDISPONIBLE : reponse illisible (page HTML d'un 502, erreur serveur, redirection ailleurs) -> 3 essais espaces de 5 s, puis arret,
 *     « Réessayer » seulement.
 * Une coupure reseau (fetch qui echoue) reste un « nouvel essai en cours » SANS plafond (elle se repare toute seule). Une nouvelle modification
 * ou « Réessayer » relance une serie d'essais. Les textes de la barre et des avis sont PROVISOIRES (choix des mots : directeur de projet).
 * Donnees fictives.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installer, nettoyer, monter, racine, etat, aUnAvis, champEffectif, saisirEffectif, fetchSimule, succes, reponseNonJson, reponseInattendue, reponseSessionExpiree, reponseErreurServeur, boutons, cliquer, CLE_BROUILLON, vi, flushSync } from "./aides.js";

beforeEach(installer);
afterEach(nettoyer);

const avis = (e) => racine().querySelector(`[data-etat="${e}"]`);
const barre = () => racine().querySelector('[data-testid="etat-enregistrement"]');
const lien = () => [...racine().querySelectorAll("a")].find((a) => a.textContent.trim() === "Se reconnecter");
const avance = async (ms) => { await vi.advanceTimersByTimeAsync(ms); flushSync(); };

/** Monte la fiche, saisit une valeur et laisse partir le premier envoi (1,2 s apres la saisie). */
async function premierEnvoi(...reponses) {
  const f = fetchSimule(...reponses);
  monter();
  saisirEffectif("25");
  await avance(1200);
  return f;
}

describe("session expiree : redirection vers « / »", () => {
  it("arret IMMEDIAT : un seul envoi, aucun nouvel essai meme apres longtemps", async () => {
    const f = await premierEnvoi(reponseSessionExpiree());
    expect(f).toHaveBeenCalledTimes(1);
    await avance(600_000);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("barre d'etat : texte, icone propre, style d'alerte ; l'avis porte data-etat et l'annonce en alerte", async () => {
    await premierEnvoi(reponseSessionExpiree());
    expect(etat()).toBe("Non enregistré : session expirée");
    expect(barre().classList.contains("alerte")).toBe(true);
    expect(barre().querySelector("svg.icone").getAttribute("data-icone")).toBe("deconnexion");
    expect(avis("session-expiree")).not.toBeNull();
    expect(avis("session-expiree").getAttribute("role")).toBe("alert");
    expect(avis("session-expiree").querySelector("svg.icone").getAttribute("data-icone")).toBe("deconnexion");
    expect(avis("session-expiree").textContent).toContain("Votre session a expiré");
    expect(aUnAvis()).toBe(true); // l'avis n'est jamais dans la zone a defilement interne (lot S)
  });

  it("« Se reconnecter » : lien vers l'accueil, ouvert dans un NOUVEL ONGLET, avec un nom accessible qui le dit", async () => {
    await premierEnvoi(reponseSessionExpiree());
    const a = lien();
    expect(a).toBeDefined();
    expect(a.getAttribute("href")).toBe("/");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toMatch(/noopener/);
    const nom = a.getAttribute("aria-label");
    expect(nom).toMatch(/^Se reconnecter/); // le texte visible est au debut du nom accessible
    expect(nom).toMatch(/nouvel onglet/);
    expect(a.getAttribute("tabindex")).toBeNull(); // atteignable au clavier
  });

  it("deux actions : « Se reconnecter » (lien) et « Réessayer » (bouton)", async () => {
    await premierEnvoi(reponseSessionExpiree());
    expect(boutons("Réessayer")).toHaveLength(1);
    expect(boutons("Réessayer")[0].getAttribute("type")).toBe("button");
    expect(lien()).toBeDefined();
  });

  it("la saisie reste possible et la copie locale est gardee (rien n'a ete enregistre)", async () => {
    await premierEnvoi(reponseSessionExpiree());
    expect(racine().querySelector("fieldset.corps").disabled).toBe(false);
    expect(localStorage.getItem(CLE_BROUILLON)).not.toBeNull();
  });

  it("une NOUVELLE MODIFICATION relance un envoi", async () => {
    const f = await premierEnvoi(reponseSessionExpiree());
    saisirEffectif("26");
    await avance(1200);
    expect(f).toHaveBeenCalledTimes(2);
    expect(etat()).toBe("Non enregistré : session expirée"); // la session est toujours expiree : arret de nouveau
    await avance(60_000);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("« Réessayer » relance l'envoi tout de suite ; une fois reconnecte, la fiche est enregistree et l'avis disparait", async () => {
    const f = await premierEnvoi(reponseSessionExpiree(), succes(2));
    cliquer("Réessayer");
    await avance(0);
    expect(f).toHaveBeenCalledTimes(2);
    expect(etat()).toMatch(/^Enregistré à /);
    expect(avis("session-expiree")).toBeNull();
    expect(aUnAvis()).toBe(false);
    expect(barre().classList.contains("alerte")).toBe(false);
  });

  it("« Réessayer » alors que la session est toujours expiree : l'avis reste, un seul envoi de plus", async () => {
    const f = await premierEnvoi(reponseSessionExpiree());
    cliquer("Réessayer");
    await avance(0);
    expect(f).toHaveBeenCalledTimes(2);
    expect(avis("session-expiree")).not.toBeNull();
    await avance(60_000);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("une redirection VERS AUTRE CHOSE que « / » n'est pas traitee comme une session expiree (serveur indisponible)", async () => {
    const f = await premierEnvoi(reponseInattendue()); // location « /connexion »
    expect(avis("session-expiree")).toBeNull();
    await avance(60_000);
    expect(f).toHaveBeenCalledTimes(3);
    expect(avis("serveur-indisponible")).not.toBeNull();
  });

  it("validation : refusee tout de suite (aucun nouvel envoi), avec le message habituel", async () => {
    const f = await premierEnvoi(reponseSessionExpiree());
    const ctx = { formData: new FormData(), cancel: vi.fn() };
    await globalThis.__enhanceSoumission(ctx);
    flushSync();
    expect(ctx.cancel).toHaveBeenCalledTimes(1);
    expect(f).toHaveBeenCalledTimes(1);
    expect(racine().textContent).toContain("La fiche n'a pas pu être enregistrée : elle n'est pas validée.");
  });
});

describe("serveur indisponible : reponse illisible", () => {
  for (const [nom, reponse] of [["page HTML (502, proxy)", reponseNonJson], ["erreur serveur JSON", reponseErreurServeur], ["redirection ailleurs", reponseInattendue]]) {
    it(`${nom} : 3 essais espaces de 5 s, puis ARRET`, async () => {
      const f = await premierEnvoi(reponse());
      expect(f).toHaveBeenCalledTimes(1);
      expect(etat()).toBe("Non enregistré : nouvel essai en cours"); // la serie est en cours : le texte reste vrai
      expect(avis("serveur-indisponible")).toBeNull();
      await avance(4999);
      expect(f).toHaveBeenCalledTimes(1);
      await avance(1);
      expect(f).toHaveBeenCalledTimes(2);
      await avance(5000);
      expect(f).toHaveBeenCalledTimes(3);
      expect(etat()).toBe("Non enregistré : serveur indisponible");
      await avance(600_000);
      expect(f).toHaveBeenCalledTimes(3); // plus aucun essai tout seul
    });
  }

  it("avis explicite : data-etat, annonce en alerte, icone propre, un seul bouton « Réessayer », PAS de lien de reconnexion", async () => {
    await premierEnvoi(reponseNonJson());
    await avance(10_000);
    expect(avis("serveur-indisponible").getAttribute("role")).toBe("alert");
    expect(avis("serveur-indisponible").querySelector("svg.icone").getAttribute("data-icone")).toBe("serveur");
    expect(barre().classList.contains("alerte")).toBe(true);
    expect(boutons("Réessayer")).toHaveLength(1);
    expect(lien()).toBeUndefined();
    expect(aUnAvis()).toBe(true);
  });

  it("les deux etats d'arret ont la meme famille de style (erreur) mais chacun sa propre icone", async () => {
    await premierEnvoi(reponseSessionExpiree());
    const session = avis("session-expiree");
    expect(session.classList.contains("erreur")).toBe(true);
    expect(session.classList.contains("attention") || session.classList.contains("info")).toBe(false);
    nettoyer();
    installer();
    await premierEnvoi(reponseNonJson());
    await avance(10_000);
    const serveur = avis("serveur-indisponible");
    expect(serveur.classList.contains("erreur")).toBe(true);
    expect(serveur.classList.contains("attention") || serveur.classList.contains("info")).toBe(false);
  });

  it("une NOUVELLE MODIFICATION relance une serie complete de 3 essais", async () => {
    const f = await premierEnvoi(reponseNonJson());
    await avance(10_000);
    expect(f).toHaveBeenCalledTimes(3);
    saisirEffectif("26");
    await avance(1200);
    expect(f).toHaveBeenCalledTimes(4);
    await avance(5000);
    expect(f).toHaveBeenCalledTimes(5);
    await avance(5000);
    expect(f).toHaveBeenCalledTimes(6);
    await avance(600_000);
    expect(f).toHaveBeenCalledTimes(6);
  });

  it("« Réessayer » relance aussi une serie complete, et un succes efface l'avis", async () => {
    const f = await premierEnvoi(reponseNonJson(), reponseNonJson(), reponseNonJson(), succes(2));
    await avance(10_000);
    expect(f).toHaveBeenCalledTimes(3);
    cliquer("Réessayer");
    await avance(0);
    expect(f).toHaveBeenCalledTimes(4);
    expect(etat()).toMatch(/^Enregistré à /);
    expect(avis("serveur-indisponible")).toBeNull();
  });

  it("serveur qui revient avant le plafond : la fiche est enregistree, pas d'avis, le compteur repart de zero", async () => {
    const f = await premierEnvoi(reponseNonJson(), succes(2), reponseNonJson());
    await avance(5000);
    expect(f).toHaveBeenCalledTimes(2);
    expect(etat()).toMatch(/^Enregistré à /);
    expect(avis("serveur-indisponible")).toBeNull();
    saisirEffectif("27"); // deux echecs de plus ne suffisent pas : la serie est neuve
    await avance(1200);
    await avance(5000);
    expect(f).toHaveBeenCalledTimes(4);
    expect(etat()).toBe("Non enregistré : nouvel essai en cours");
  });

  it("validation : refusee tout de suite des l'arret, sans 50 envois de suite", async () => {
    const f = await premierEnvoi(reponseNonJson());
    await avance(10_000);
    const avant = f.mock.calls.length;
    const ctx = { formData: new FormData(), cancel: vi.fn() };
    await globalThis.__enhanceSoumission(ctx);
    flushSync();
    expect(ctx.cancel).toHaveBeenCalledTimes(1);
    expect(f.mock.calls.length).toBe(avant);
  });
});

describe("coupure reseau : inchangee (nouvel essai sans plafond)", () => {
  it("fetch qui echoue : nouvel essai toutes les 5 s, sans fin, aucun avis d'arret", async () => {
    const f = await premierEnvoi(() => { throw new Error("reseau coupe"); });
    await avance(5000 * 40);
    expect(f).toHaveBeenCalledTimes(41);
    expect(etat()).toBe("Non enregistré : nouvel essai en cours");
    expect(avis("session-expiree")).toBeNull();
    expect(avis("serveur-indisponible")).toBeNull();
  });
  it("le reseau revient : la fiche est enregistree", async () => {
    let n = 0;
    await premierEnvoi(() => { if (++n < 4) throw new Error("reseau coupe"); return succes(2); });
    await avance(5000 * 5);
    expect(etat()).toMatch(/^Enregistré à /);
  });
  it("champ d'effectif intact apres un arret (rien n'est perdu a l'ecran)", async () => {
    await premierEnvoi(reponseSessionExpiree());
    expect(champEffectif().value).toBe("25");
  });
});
