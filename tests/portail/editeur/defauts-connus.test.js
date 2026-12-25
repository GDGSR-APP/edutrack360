// @vitest-environment jsdom
/*
 * Caracterisation de EditeurFiche (issue #13) : DEFAUTS CONNUS, figes TELS QUELS (decision du directeur de projet : on ne corrige rien ici).
 * Chaque test decrit le comportement ACTUEL, defaut compris. Quand l'issue liee corrige le defaut, c'est CE test qui passe au comportement
 * corrige : l'assertion a inverser est indiquee en commentaire « A LA CORRECTION ». Un test qui echoue apres une correction signale donc
 * que le defaut vise a bien change ; ne jamais l'affaiblir pour le faire passer, le reecrire en comportement corrige.
 *   - n°14 : CORRIGE par l'issue #14 (copie locale ecrasee des l'ouverture) ; les tests ont ete inverses (voir plus bas)
 *   - n°27 : un geste pendant que la banniere de copie locale est affichee reecrit encore la copie (reste de l'issue #14)
 *   - n°15 : CORRIGE par l'issue #15 (session expiree et serveur indisponible : etats d'arret explicites) ; le test a ete inverse (voir plus bas)
 *   - n°18 : defauts mineurs (a) message du serveur jamais affiche, (b) « Plus tard » = abandon, (c) chronometres locaux sans expiration,
 *            (d) vider() jusqu'a 50 envois sans delai, (e) quitterQuandMeme jamais remis a faux
 * Donnees fictives.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installer, nettoyer, monter, demonter, racine, etat, champEffectif, saisirEffectif, fetchSimule, succes, echec, reponseNonJson, reponseSessionExpiree, fiche, cliquer, champsDuree, chrono, brouillonEnStockage, chronosEnStockage, CLE_BROUILLON, CLE_CHRONO, MAINTENANT, vi, flushSync } from "./aides.js";

beforeEach(installer);
afterEach(nettoyer);

const copie = () => racine().querySelector('[data-testid="copie-locale"]');
const cliquerExiste = (texte) => [...racine().querySelectorAll("button")].some((b) => b.textContent.trim() === texte);

describe("Issue #14 (corrigee) : la copie locale proposee a l'ouverture n'est pas ecrasee avant le choix de l'evaluateur", () => {
  const ancienne = () => brouillonEnStockage({ effectif_present: 30 });
  const chronosLocaux = () => chronosEnStockage({ seance: { acc: 5000, depuis: null, touche: true } });

  // Ces deux tests etaient « DEFAUT CONNU n°14 » (issue #13) ; les assertions marquees « A LA CORRECTION » ont ete inversees par l'issue #14.
  it("des chronometres locaux relus a l'ouverture NE REECRIVENT PAS la copie locale proposee et ne passent pas l'etat a « Non enregistré »", () => {
    const avant = ancienne();
    localStorage.setItem(CLE_BROUILLON, avant);
    localStorage.setItem(CLE_CHRONO, chronosLocaux());
    monter();
    expect(copie()).not.toBeNull();
    expect(localStorage.getItem(CLE_BROUILLON)).toBe(avant); // avant : ecrase par la duree du chronometre et effectif_present remis a null
    expect(etat()).toBe("Aucune modification"); // avant : « Non enregistré » sans aucun geste
  });

  it("recharger sans choisir NE FAIT PLUS PERDRE la copie : « Reprendre » rend la saisie d'origine", () => {
    localStorage.setItem(CLE_BROUILLON, ancienne());
    localStorage.setItem(CLE_CHRONO, chronosLocaux());
    monter();
    demonter(); // rechargement de la page sans avoir choisi
    monter();
    expect(copie()).not.toBeNull();
    cliquer("Utiliser la copie de cet appareil");
    expect(champEffectif().value).toBe("30"); // avant : "" (l'effectif etait perdu)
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

describe("Issue #15 (corrigee) : reponse non JSON (502) ou session expiree : etat d'arret explicite, plus de nouvel essai sans fin", () => {
  // Ce test etait « DEFAUT CONNU n°15 » (issue #13) ; les assertions marquees « A LA CORRECTION » ont ete inversees par l'issue #15.
  it("reponse non JSON : 3 essais espaces de 5 s (et non 41 en 200 s), puis etat « serveur indisponible » avec invite a reessayer", async () => {
    const f = fetchSimule(reponseNonJson());
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    flushSync();
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000 * 40); // 200 s
    flushSync();
    expect(f).toHaveBeenCalledTimes(3); // plafonne : avant la correction, un essai toutes les 5 s sans fin (41 appels)
    expect(etat()).toBe("Non enregistré : serveur indisponible"); // avant : « nouvel essai en cours »
    expect(racine().querySelector('[data-etat="serveur-indisponible"]')).not.toBeNull();
    expect(cliquerExiste("Réessayer")).toBe(true);
  });
  it("redirection vers l'accueil (session expiree) : arret immediat, invite a se reconnecter", async () => {
    const f = fetchSimule(reponseSessionExpiree());
    monter();
    saisirEffectif("25");
    await vi.advanceTimersByTimeAsync(1200);
    flushSync();
    await vi.advanceTimersByTimeAsync(5000 * 40);
    flushSync();
    expect(f).toHaveBeenCalledTimes(1); // avant : 41 appels
    expect(etat()).toBe("Non enregistré : session expirée");
    expect(racine().textContent).toMatch(/session/i);
    expect(racine().querySelector("a[href='/'][target='_blank']")).not.toBeNull(); // avant : aucune invite a se reconnecter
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

describe("DEFAUT CONNU n°27 (issue #27) : un geste pendant que la bannière de copie locale est affichée réécrit la copie avant le choix", () => {
  const ancienne = () => brouillonEnStockage({ effectif_present: 30 });

  it("DEFAUT CONNU n°27 : une saisie dans un champ remplace la copie proposee (la saisie d'origine, 30, disparait du stockage)", () => {
    const avant = ancienne();
    localStorage.setItem(CLE_BROUILLON, avant);
    monter();
    expect(copie()).not.toBeNull();
    saisirEffectif("12");
    expect(localStorage.getItem(CLE_BROUILLON)).not.toBe(avant);
    expect(JSON.parse(localStorage.getItem(CLE_BROUILLON)).patch.effectif_present).toBe(12);
    // A LA CORRECTION (issue #27) : remplacer les deux assertions ci-dessus par  expect(localStorage.getItem(CLE_BROUILLON)).toBe(avant);
    //   (ou, si l'arbitrage prevoit une sauvegarde a part, verifier que la copie proposee reste intacte ET que la nouvelle saisie est conservee ailleurs).
  });

  it("DEFAUT CONNU n°27 : un geste sur un chronometre (reprise puis pause) remplace la copie proposee (effectif 30 remis a null)", () => {
    const avant = ancienne();
    localStorage.setItem(CLE_BROUILLON, avant);
    localStorage.setItem(CLE_CHRONO, chronosEnStockage({ seance: { acc: 5000, depuis: null, touche: true } }));
    monter();
    expect(copie()).not.toBeNull();
    expect(localStorage.getItem(CLE_BROUILLON)).toBe(avant); // intacte a l'ouverture (issue #14)
    cliquer("Reprendre la séance", { contient: false }); // relance la seance
    cliquer("Mettre en pause"); // l'arret reporte la duree dans la fiche
    expect(localStorage.getItem(CLE_BROUILLON)).not.toBe(avant);
    const apres = JSON.parse(localStorage.getItem(CLE_BROUILLON));
    expect(apres.patch.duree_seance_s).toBe(5);
    expect(apres.patch.effectif_present).toBeNull();
    // A LA CORRECTION (issue #27) : remplacer les assertions ci-dessus par  expect(localStorage.getItem(CLE_BROUILLON)).toBe(avant);  (meme arbitrage que ci-dessus)
  });
});
