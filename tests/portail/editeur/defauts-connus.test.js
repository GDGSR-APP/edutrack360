// @vitest-environment jsdom
/*
 * Caracterisation de EditeurFiche (issue #13) : DEFAUTS CONNUS, figes TELS QUELS (decision du directeur de projet : on ne corrige rien ici).
 * Chaque test decrit le comportement ACTUEL, defaut compris. Quand l'issue liee corrige le defaut, c'est CE test qui passe au comportement
 * corrige : l'assertion a inverser est indiquee en commentaire « A LA CORRECTION ». Un test qui echoue apres une correction signale donc
 * que le defaut vise a bien change ; ne jamais l'affaiblir pour le faire passer, le reecrire en comportement corrige.
 *   - n°14 : copie locale ecrasee des l'ouverture (perte de donnees)
 *   - n°15 : reponse non JSON (session expiree, 502) : nouvel essai sans fin, sans invite a se reconnecter
 *   - n°18 : defauts mineurs (a) message du serveur jamais affiche, (b) « Plus tard » = abandon, (c) chronometres locaux sans expiration,
 *            (d) vider() jusqu'a 50 envois sans delai, (e) quitterQuandMeme jamais remis a faux
 * Donnees fictives.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installer, nettoyer, monter, demonter, racine, etat, champEffectif, saisirEffectif, fetchSimule, succes, echec, reponseNonJson, fiche, cliquer, champsDuree, chrono, brouillonEnStockage, chronosEnStockage, CLE_BROUILLON, CLE_CHRONO, MAINTENANT, vi, flushSync } from "./aides.js";

beforeEach(installer);
afterEach(nettoyer);

const copie = () => racine().querySelector('[data-testid="copie-locale"]');

describe("DEFAUT CONNU n°14 (issue #14) : copie locale en attente ecrasee des l'ouverture", () => {
  const ancienne = () => brouillonEnStockage({ effectif_present: 30 });
  const chronosLocaux = () => chronosEnStockage({ seance: { acc: 5000, depuis: null, touche: true } });

  it("DEFAUT CONNU n°14 : des chronometres locaux relus a l'ouverture REECRIVENT la copie locale proposee et passent l'etat a « Non enregistré »", () => {
    const avant = ancienne();
    localStorage.setItem(CLE_BROUILLON, avant);
    localStorage.setItem(CLE_CHRONO, chronosLocaux());
    monter();
    expect(copie()).not.toBeNull(); // la copie est bien proposee a l'ecran...
    // ... mais le stockage a deja ete ecrase, avant tout choix de l'evaluateur
    expect(localStorage.getItem(CLE_BROUILLON)).not.toBe(avant);
    const apres = JSON.parse(localStorage.getItem(CLE_BROUILLON));
    expect(apres.patch.duree_seance_s).toBe(5); // la duree du chronometre
    expect(apres.patch.effectif_present).toBeNull(); // la saisie d'origine (30) a disparu du stockage
    // la simple ouverture marque la fiche comme modifiee, sans aucun geste
    expect(etat()).toBe("Non enregistré");
    // A LA CORRECTION (issue #14) : remplacer les trois assertions ci-dessus par
    //   expect(localStorage.getItem(CLE_BROUILLON)).toBe(avant);  et  expect(etat()).toBe("Aucune modification");
  });

  it("DEFAUT CONNU n°14 : recharger sans choisir fait PERDRE la copie : la nouvelle copie proposee n'a plus la saisie d'origine", () => {
    localStorage.setItem(CLE_BROUILLON, ancienne());
    localStorage.setItem(CLE_CHRONO, chronosLocaux());
    monter();
    demonter(); // rechargement de la page sans avoir choisi
    monter();
    expect(copie()).not.toBeNull();
    cliquer("Reprendre ces modifications");
    expect(champEffectif().value).toBe(""); // l'effectif « 30 » est perdu
    // A LA CORRECTION (issue #14) : expect(champEffectif().value).toBe("30");
  });

  it("sans chronometres locaux (mode differe), la copie proposee reste intacte en stockage : seul le mode direct est touche", () => {
    const avant = ancienne();
    localStorage.setItem(CLE_BROUILLON, avant);
    monter(fiche("differe"));
    expect(copie()).not.toBeNull();
    expect(localStorage.getItem(CLE_BROUILLON)).toBe(avant);
    expect(etat()).toBe("Aucune modification");
  });
});

describe("DEFAUT CONNU n°15 (issue #15) : reponse non JSON (session expiree, erreur 502)", () => {
  it("DEFAUT CONNU n°15 : libelle « nouvel essai en cours », nouvel essai toutes les 5 s SANS FIN, aucune invite a se reconnecter", async () => {
    const f = fetchSimule(reponseNonJson());
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    flushSync();
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000 * 40); // 200 s
    flushSync();
    expect(f).toHaveBeenCalledTimes(41); // un essai toutes les 5 s, sans plafond
    expect(etat()).toBe("Non enregistré : nouvel essai en cours");
    expect(racine().textContent).not.toMatch(/reconnect|session|connexion expir/i);
    expect(racine().querySelector("a[href*='connexion']")).toBeNull();
    // A LA CORRECTION (issue #15) : un etat explicite « session expiree » (texte + icone + invite a se reconnecter) remplace le libelle
    // « nouvel essai en cours », et le nombre d'appels cesse de croitre : remplacer ces assertions.
  });
});

describe("DEFAUT CONNU n°18 (issue #18) : defauts mineurs", () => {
  it("DEFAUT CONNU n°18 (a) : le message du serveur est stocke mais JAMAIS affiche (echec reessayable comme conflit)", async () => {
    fetchSimule(echec("autre", "MESSAGE-SERVEUR-FICTIF", 500));
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    flushSync();
    expect(racine().textContent).not.toContain("MESSAGE-SERVEUR-FICTIF");
    demonter();
    localStorage.clear();
    fetchSimule(echec("conflit", "MESSAGE-CONFLIT-FICTIF"));
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    flushSync();
    expect(racine().textContent).not.toContain("MESSAGE-CONFLIT-FICTIF");
    // A LA CORRECTION (issue #18, si retenue) : expect(...).toContain(<message du serveur>) dans l'avis.
  });

  it("DEFAUT CONNU n°18 (b) : « Plus tard » est un ABANDON jusqu'au rechargement (pas un report), et masque aussi les rappels suivants", async () => {
    monter(fiche("direct", { duree_prevue_s: 100 }));
    cliquer("Démarrer la séance");
    await vi.advanceTimersByTimeAsync(10_000);
    flushSync();
    expect(racine().querySelector('[data-testid="rappel"]')).not.toBeNull();
    cliquer("Plus tard");
    await vi.advanceTimersByTimeAsync(600_000); // bien au-dela des seuils de 50 % et 90 %
    flushSync();
    expect(racine().querySelector('[data-testid="rappel"]')).toBeNull();
    // le releve 1 n'est toujours pas saisi : les rappels 2 et 3 ne viennent jamais tant qu'il est vide et masque
    demonter();
    monter(fiche("direct", { duree_prevue_s: 100 }));
    await vi.advanceTimersByTimeAsync(1000);
    flushSync();
    expect(racine().querySelector('[data-testid="rappel"]')).not.toBeNull(); // il ne revient qu'au rechargement
    // A LA CORRECTION (issue #18, si retenue) : le rappel masque doit revenir apres un delai, sans rechargement.
  });

  it("DEFAUT CONNU n°18 (c) : un chronometre local de la veille n'expire jamais (aucune date stockee) : il est relu tel quel", () => {
    const il_y_a_deux_jours = new Date(MAINTENANT).getTime() - 2 * 24 * 3600 * 1000;
    // chronometre reste en marche depuis deux jours
    localStorage.setItem(CLE_CHRONO, chronosEnStockage({ seance: { acc: 0, depuis: il_y_a_deux_jours, touche: true } }));
    monter();
    expect(chrono("seance")).toBe("2880:00");
    demonter();
    // chronometre arrete d'une ancienne seance : il ECRASE la duree que le serveur donne pour cette fiche
    localStorage.setItem(CLE_CHRONO, chronosEnStockage({ seance: { acc: 5000, depuis: null, touche: true } }));
    monter(fiche("direct", { duree_seance_s: 3600 })); // le serveur dit 60 min
    expect(chrono("seance")).toBe("00:05");
    const d = champsDuree("Durée totale de la séance");
    expect([d.min.value, d.sec.value]).toEqual(["0", "5"]);
    // A LA CORRECTION (issue #18, si retenue) : le stockage devra porter une date (elle n'existe pas aujourd'hui : acc / depuis / touche seulement) ;
    // un chronometre perime sera ignore : premier cas expect(chrono("seance")).toBe("00:00") ; second cas expect([d.min.value, d.sec.value]).toEqual(["60", "0"]).
  });

  it("DEFAUT CONNU n°18 (d) : vider() enchaine jusqu'a 50 envois SANS DELAI quand le reseau est coupe", async () => {
    const f = fetchSimule(() => Promise.reject(new Error("reseau coupe")));
    const confirmation = vi.fn(() => false);
    vi.stubGlobal("confirm", confirmation);
    globalThis.__goto = vi.fn();
    monter();
    saisirEffectif("25");
    globalThis.__avantNavigation({ cancel: vi.fn(), willUnload: false, to: { url: new URL("http://localhost/observations") } });
    await vi.advanceTimersByTimeAsync(0); // l'horloge n'avance pas : aucun delai entre les envois
    expect(f).toHaveBeenCalledTimes(50);
    expect(confirmation).toHaveBeenCalledTimes(1);
    // A LA CORRECTION (issue #18, si retenue) : un delai (ou un plafond plus bas) entre les essais : expect(f.mock.calls.length).toBeLessThan(50).
  });

  it("DEFAUT CONNU n°18 (e) : quitterQuandMeme n'est jamais remis a faux : une fois la sortie acceptee, plus aucune navigation n'est retenue", async () => {
    fetchSimule(succes(2), succes(3));
    globalThis.__goto = vi.fn(); // la navigation rejouee n'aboutit pas : la page reste ouverte
    monter();
    saisirEffectif("25");
    const premiere = { cancel: vi.fn(), willUnload: false, to: { url: new URL("http://localhost/observations") } };
    globalThis.__avantNavigation(premiere);
    await vi.advanceTimersByTimeAsync(0);
    expect(premiere.cancel).toHaveBeenCalledTimes(1);
    expect(globalThis.__goto).toHaveBeenCalledTimes(1);
    saisirEffectif("26"); // nouvelle modification non enregistree
    const seconde = { cancel: vi.fn(), willUnload: false, to: { url: new URL("http://localhost/observations") } };
    globalThis.__avantNavigation(seconde);
    expect(seconde.cancel).not.toHaveBeenCalled(); // la fiche est « sale » mais la navigation passe
    // A LA CORRECTION (issue #18, si retenue) : expect(seconde.cancel).toHaveBeenCalledTimes(1);
  });
});
