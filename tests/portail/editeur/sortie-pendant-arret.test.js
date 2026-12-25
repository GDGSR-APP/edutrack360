// @vitest-environment jsdom
/*
 * Lot 3 (issue #15) : quitter ou fermer la page pendant « session expirée » ou « serveur indisponible ».
 * L'avertissement de modifications non enregistrées EXISTANT (beforeNavigate) doit rester declenche dans ces deux etats d'arret, et la copie
 * locale doit etre A JOUR (derniere saisie comprise). Limite de ces tests : jsdom n'a pas de boite de dialogue du navigateur ; on verifie que
 * le composant ANNULE la navigation (nav.cancel, ce qui fait afficher la confirmation du navigateur a la fermeture) et, pour une navigation
 * interne, qu'il demande lui-meme confirmation (confirm) avant de quitter. Donnees fictives.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installer, nettoyer, monter, etat, saisirEffectif, fetchSimule, reponseSessionExpiree, reponseNonJson, CLE_BROUILLON, vi, flushSync } from "./aides.js";

beforeEach(installer);
afterEach(nettoyer);

const navigation = (surcharge = {}) => ({ cancel: vi.fn(), willUnload: false, to: { url: new URL("http://localhost/observations") }, ...surcharge });
const naviguer = (nav) => globalThis.__avantNavigation(nav);
const pagehide = () => window.dispatchEvent(new Event("pagehide"));
const copie = () => JSON.parse(localStorage.getItem(CLE_BROUILLON));

const ARRETS = [
  ["session expirée", reponseSessionExpiree, "Non enregistré : session expirée", async () => {}],
  ["serveur indisponible", reponseNonJson, "Non enregistré : serveur indisponible", async () => { await vi.advanceTimersByTimeAsync(10_000); flushSync(); }],
];

for (const [nom, reponse, texte, attendre] of ARRETS) {
  describe(`EditeurFiche : sortie de page pendant « ${nom} »`, () => {
    async function arreter() {
      const f = fetchSimule(reponse());
      monter();
      saisirEffectif("25");
      await vi.advanceTimersByTimeAsync(1200);
      flushSync();
      await attendre();
      expect(etat()).toBe(texte);
      return f;
    }

    it("fermeture de la page ou adresse externe (willUnload) : la navigation est ANNULEE (le navigateur demande confirmation), aucun envoi ni goto", async () => {
      const f = await arreter();
      const avant = f.mock.calls.length;
      globalThis.__goto = vi.fn();
      const nav = navigation({ willUnload: true });
      naviguer(nav);
      await vi.advanceTimersByTimeAsync(0);
      expect(nav.cancel).toHaveBeenCalledTimes(1);
      expect(globalThis.__goto).not.toHaveBeenCalled();
      expect(f.mock.calls.length).toBe(avant);
    });

    it("navigation interne : annulee, puis confirmation demandee avec le message existant ; « Quitter quand même » -> goto vers la meme adresse", async () => {
      await arreter();
      const confirmation = vi.fn(() => true);
      vi.stubGlobal("confirm", confirmation);
      globalThis.__goto = vi.fn();
      const nav = navigation();
      naviguer(nav);
      await vi.advanceTimersByTimeAsync(0);
      expect(nav.cancel).toHaveBeenCalledTimes(1);
      expect(confirmation).toHaveBeenCalledTimes(1);
      expect(confirmation.mock.calls[0][0]).toContain("Les dernières modifications n'ont pas pu être enregistrées sur le serveur.");
      expect(confirmation.mock.calls[0][0]).toContain("Une copie reste sur cet appareil");
      expect(confirmation.mock.calls[0][0]).toContain("Quitter quand même ?");
      expect(globalThis.__goto).toHaveBeenCalledTimes(1);
      expect(globalThis.__goto.mock.calls[0][0].href).toBe("http://localhost/observations");
    });

    it("navigation interne, confirmation REFUSEE : on reste sur la fiche, l'etat d'arret est conserve", async () => {
      await arreter();
      vi.stubGlobal("confirm", vi.fn(() => false));
      globalThis.__goto = vi.fn();
      naviguer(navigation());
      await vi.advanceTimersByTimeAsync(0);
      flushSync();
      expect(globalThis.__goto).not.toHaveBeenCalled();
      expect(etat()).toBe(texte);
    });

    it("la demande de confirmation n'enchaine AUCUN envoi (vider() refuse tout de suite)", async () => {
      const f = await arreter();
      const avant = f.mock.calls.length;
      vi.stubGlobal("confirm", vi.fn(() => false));
      naviguer(navigation());
      await vi.advanceTimersByTimeAsync(10_000);
      expect(f.mock.calls.length).toBe(avant);
    });

    it("la copie locale est A JOUR : elle porte la derniere saisie, sur la revision connue", async () => {
      await arreter();
      expect(copie().patch.effectif_present).toBe(25);
      expect(copie().base).toBe(1);
    });

    it("une saisie faite PENDANT l'arret met la copie locale a jour tout de suite (avant tout nouvel envoi)", async () => {
      await arreter();
      saisirEffectif("26");
      expect(copie().patch.effectif_present).toBe(26);
      expect(copie().base).toBe(1);
    });

    it("pagehide : aucun envoi de derniere chance (il echouerait de la meme facon) ; la copie locale reste la garantie", async () => {
      const f = await arreter();
      const avant = f.mock.calls.length;
      pagehide();
      expect(f.mock.calls.length).toBe(avant);
      expect(copie().patch.effectif_present).toBe(25);
    });
  });
}
