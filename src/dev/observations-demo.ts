/*
 * Observations de DEMONSTRATION (FICTIVES) du generateur : cas de controle du referentiel GDGSR, avec leurs valeurs attendues
 * calculees A LA MAIN (jamais par le moteur). Appelant : src/dev/generer.ts (ecrit observations-demo.json) ; tests/dev/observations-demo.test.js
 * rejoue chaque cas dans src/observation/calcul.ts et compare. Ce sont des pieces de demonstration autant que des tests.
 * Aucune donnee reelle.
 */
import type { Positionnement, FaitsObserves } from "../observation/calcul";

export interface ObservationDemo {
  id: string;
  titre: string;
  /** a quoi sert ce cas (affiche a l'ecran de demonstration) */
  explication: string;
  positionnement: Positionnement;
  faits: FaitsObserves;
  /** vide ou absent = acceptee ; sinon codes d'erreur attendus (« code » ou « code:indicateur ») : la saisie doit etre REFUSEE */
  refus?: string[];
  attendu?: { score: number; classe: string; classeParScore: string; bloquante: boolean };
  /** calcul fait a la main */
  calcul: string;
  arbitrage_en_attente?: string;
}

const CODES = ["I1", "I2", "I3", "I4", "I5", "I6", "I7", "I8", "I9", "I10", "I11", "I12", "I13"];
const tous = (n: 1 | 2 | 3 | 4): Positionnement => Object.fromEntries(CODES.map((c) => [c, n]));
const avec = (b: Positionnement, o: Positionnement): Positionnement => ({ ...b, ...o });
const FAIT = "Fait observé fictif (démonstration).";
const faitsNiveau1 = (p: Positionnement): FaitsObserves =>
  Object.fromEntries(Object.entries(p).filter(([, v]) => v === 1).map(([k]) => [k, FAIT]));

const EXEMPLE: Positionnement = { I1: 3, I2: 2, I3: 3, I4: 3, I5: 2, I6: 2, I7: 3, I8: 2, I9: 2, I10: 3, I11: 3, I12: 3, I13: 2 };

type Saisie = Omit<ObservationDemo, "faits"> & { faits?: FaitsObserves };
const cas = (c: Saisie): ObservationDemo => ({ ...c, faits: c.faits ?? faitsNiveau1(c.positionnement) });

export const OBSERVATIONS_DEMO: ObservationDemo[] = [
  cas({ id: "tous-niveau-1", titre: "Tous les indicateurs au niveau 1", explication: "Repère : 25 exactement. Condition bloquante (critique au niveau 1) : classe D.",
    positionnement: tous(1), calcul: "Σ poids×niveau = 100 ; 100 ÷ 4 = 25",
    attendu: { score: 25, classe: "D", classeParScore: "D", bloquante: true } }),
  cas({ id: "tous-niveau-2", titre: "Tous les indicateurs au niveau 2", explication: "Repère : 50 exactement. Classe C (seuil 50, aucun niveau 1).",
    positionnement: tous(2), calcul: "Σ poids×niveau = 200 ; 200 ÷ 4 = 50",
    attendu: { score: 50, classe: "C", classeParScore: "C", bloquante: false } }),
  cas({ id: "tous-niveau-3", titre: "Tous les indicateurs au niveau 3", explication: "Repère : 75 exactement. Classe B.",
    positionnement: tous(3), calcul: "Σ poids×niveau = 300 ; 300 ÷ 4 = 75",
    attendu: { score: 75, classe: "B", classeParScore: "B", bloquante: false } }),
  cas({ id: "tous-niveau-4", titre: "Tous les indicateurs au niveau 4", explication: "Repère : 100 exactement. Classe A.",
    positionnement: tous(4), calcul: "Σ poids×niveau = 400 ; 400 ÷ 4 = 100",
    attendu: { score: 100, classe: "A", classeParScore: "A", bloquante: false } }),
  cas({ id: "exemple-referentiel", titre: "Exemple du référentiel (section 10)", explication: "63,5 et classe C, tels que donnés par le document.",
    positionnement: EXEMPLE, calcul: "7×3+8×2+7×3+9×3+8×2+6×2+9×3+8×2+8×2+8×3+7×3+7×3+8×2 = 254 ; 254 ÷ 4 = 63,5",
    attendu: { score: 63.5, classe: "C", classeParScore: "C", bloquante: false } }),
  cas({ id: "deux-no", titre: "Deux indicateurs non observés (I6, I9)", explication: "Le score est recalculé sur les seuls indicateurs observés.",
    positionnement: avec(EXEMPLE, { I6: "NO", I9: "NO" }), calcul: "Σ poids×niveau = 254−12−16 = 226 ; Σ poids observés = 86 ; 226×100 ÷ (4×86) = 65,70 → 65,7",
    attendu: { score: 65.7, classe: "C", classeParScore: "C", bloquante: false } }),
  cas({ id: "trois-no-refuse", titre: "Tentative de trois NO (I1, I2, I3)", explication: "Au plus deux NO ; au-delà, une nouvelle observation. La saisie est REFUSÉE.",
    positionnement: avec(EXEMPLE, { I1: "NO", I2: "NO", I3: "NO" }), refus: ["trop_de_no"], calcul: "refusé" }),
  cas({ id: "no-i4-refuse", titre: "Tentative de NO sur I4 (critique)", explication: "Un indicateur critique ne peut pas être non observé. REFUSÉ.",
    positionnement: avec(EXEMPLE, { I4: "NO" }), refus: ["no_interdit_sur_critique:I4"], calcul: "refusé" }),
  cas({ id: "no-i11-refuse", titre: "Tentative de NO sur I11 (critique)", explication: "Idem. REFUSÉ.",
    positionnement: avec(EXEMPLE, { I11: "NO" }), refus: ["no_interdit_sur_critique:I11"], calcul: "refusé" }),
  cas({ id: "no-i13-refuse", titre: "Tentative de NO sur I13 (critique)", explication: "Idem. REFUSÉ.",
    positionnement: avec(EXEMPLE, { I13: "NO" }), refus: ["no_interdit_sur_critique:I13"], calcul: "refusé" }),
  cas({ id: "critique-niveau-1", titre: "Un indicateur critique (I11) au niveau 1, tout le reste au niveau 4", explication: "Le score est élevé mais la condition bloquante impose D.",
    positionnement: avec(tous(4), { I11: 1 }), calcul: "4×93+7 = 379 ; 379 ÷ 4 = 94,75 → 94,8 ; critique au niveau 1 : D",
    attendu: { score: 94.8, classe: "D", classeParScore: "A", bloquante: true } }),
  cas({ id: "cas-95-5", titre: "95,5 : tout au niveau 4 sauf I6 au niveau 1", explication: "PIÈCE DE DÉMONSTRATION : le score est quasi maximal, la classe est C. Un seul indicateur de poids 6 fait chuter de A à C par la cascade (A : rien sous le niveau 3 ; B : aucun niveau 1 ; C : au plus 2 non critiques au niveau 1). Révèle le défaut de la règle de rétrogradation.",
    positionnement: avec(tous(4), { I6: 1 }), calcul: "4×94+6 = 382 ; 382 ÷ 4 = 95,5 ; A ko, B ko, C ok",
    attendu: { score: 95.5, classe: "C", classeParScore: "A", bloquante: false },
    arbitrage_en_attente: "La rétrogradation en cascade fait passer un score de 95,5 en classe C. À confirmer par le directeur : est-ce l'intention de la règle ?" }),
  cas({ id: "i4-une-seule-erreur", titre: "I4 au niveau 1 pour UNE SEULE erreur de contenu non corrigée, tout le reste au niveau 3", explication: "PIÈCE DE DÉMONSTRATION : le descripteur du niveau 1 dit « au moins 2 erreurs », celui du niveau 2 « aucune » : une seule erreur n'a pas de niveau. Aujourd'hui, la règle de cumul la place au niveau 1 ; I4 étant critique, la classe est D malgré 70,5.",
    positionnement: avec(tous(3), { I4: 1 }), faits: { I4: "Une erreur de contenu non corrigée (démonstration)." },
    calcul: "3×91+9 = 282 ; 282 ÷ 4 = 70,5 ; I4 critique au niveau 1 : D",
    attendu: { score: 70.5, classe: "D", classeParScore: "B", bloquante: true },
    arbitrage_en_attente: "Une erreur unique n'a pas de niveau dans le descripteur. Ce cas montre ce que produit la règle de cumul en l'absence d'arbitrage. Le même écart existe sur I7." }),
  cas({ id: "arrondi-65-25", titre: "Cas d'arrondi : 65,25", explication: "Moitié supérieure retenue (choix à confirmer) : 65,3.",
    positionnement: avec(EXEMPLE, { I1: 4 }), calcul: "254+7 = 261 ; 261 ÷ 4 = 65,25 → 65,3",
    attendu: { score: 65.3, classe: "C", classeParScore: "C", bloquante: false },
    arbitrage_en_attente: "Le document dit « arrondie à une décimale » sans règle de départage des moitiés." }),
  cas({ id: "faits-manquants-refuse", titre: "Indicateur au niveau 1 sans fait observé", explication: "Au niveau 1, les faits observés sont obligatoires. REFUSÉ.",
    positionnement: avec(tous(3), { I6: 1 }), faits: {}, refus: ["faits_observes_requis:I6"], calcul: "refusé" }),
];
