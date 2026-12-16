/*
 * ADR 0007 : contrastes minimaux des jetons visuels, MESURES sur portail/src/lib/styles/tokens.css (aucune valeur recopiee ici).
 *   - texte : 4,5:1 au moins (WCAG 1.4.3) ;
 *   - elements non textuels (contour de champ, indicateur de focus, bordure d'etat) : 3:1 au moins (WCAG 1.4.11).
 * Les paires sont celles que les pages utilisent reellement. Si un jeton est modifie et qu'une paire passe sous son seuil, ce test echoue
 * en nommant la paire et son rapport.
 *
 * Temoin : l'orange du logo (--et-accent) sur blanc fait ~2,2:1. Il DOIT etre refuse aux deux seuils, ce qui justifie qu'il reste decoratif
 * (ADR 0007, point 2) ; un controleur qui l'accepterait ne controlerait rien.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const CSS = readFileSync(join(process.cwd(), "portail", "src", "lib", "styles", "tokens.css"), "utf8");

/** Jetons de couleur en hexadecimal du bloc :root : { "--et-primary": "#18479E", ... }. */
const JETONS = Object.fromEntries([...CSS.matchAll(/(--et-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1], m[2].toUpperCase()]));

const hex = (nom) => {
  const v = JETONS[`--et-${nom}`];
  if (!v) throw new Error(`jeton --et-${nom} absent de tokens.css (ou pas en #RRGGBB)`);
  return v;
};

/** Luminance relative WCAG 2.x d'une couleur #RRGGBB. */
function luminance(couleur) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(couleur.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Rapport de contraste WCAG entre deux couleurs (1 a 21). */
function contraste(a, b) {
  const [clair, sombre] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (clair + 0.05) / (sombre + 0.05);
}

/** Paires « avant-plan / arriere-plan » qui ne tiennent pas leur seuil, sous forme lisible. */
function sousLeSeuil(paires, seuil) {
  return paires
    .map(([avant, arriere]) => ({ avant, arriere, rapport: contraste(hex(avant), hex(arriere)) }))
    .filter((p) => p.rapport < seuil)
    .map((p) => `${p.avant} sur ${p.arriere} : ${p.rapport.toFixed(2)}:1 (minimum ${seuil}:1)`);
}

// Texte : paires reellement utilisees par les pages.
const TEXTE = [
  ["on-background", "background"],
  ["on-surface", "surface-container-lowest"],
  ["on-surface-variant", "background"],
  ["on-surface-variant", "surface-container-low"],
  ["primary", "background"], // liens et titres
  ["on-primary", "primary"], // bouton principal (debut du degrade)
  ["on-primary", "primary-container"], // bouton principal (fin du degrade) et survol
  ["on-error-container", "error-container"],
  ["on-secondary-container", "secondary-container"],
  ["on-success-container", "success-container"],
  ["on-warning-container", "warning-container"],
  ["accent-text", "background"], // orange LISIBLE (l'orange du logo, lui, ne porte jamais de texte)
];

// Non textuel : contours de champs, anneau de focus, bordures des messages et pastilles d'etat.
const NON_TEXTE = [
  ["outline", "surface-bright"], // contour d'un champ sur sa carte
  ["outline", "background"],
  ["primary", "background"], // anneau de focus
  ["error", "background"],
  ["success", "background"],
  ["warning", "background"],
  ["secondary", "background"],
];

describe("calcul du contraste (temoins)", () => {
  it("noir sur blanc : 21:1 ; une couleur sur elle-meme : 1:1", () => {
    expect(contraste("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contraste("#18479E", "#18479E")).toBeCloseTo(1, 5);
  });
  it("le rapport est symetrique", () => {
    expect(contraste("#18479E", "#F4F7FC")).toBeCloseTo(contraste("#F4F7FC", "#18479E"), 10);
  });
});

describe("jetons de couleur (tokens.css)", () => {
  it("les jetons sont bien lus (sinon tout le reste passerait a vide)", () => {
    expect(Object.keys(JETONS).length).toBeGreaterThan(30);
    expect(JETONS["--et-primary"]).toBe("#18479E");
  });

  it("texte : chaque paire utilisee atteint 4,5:1", () => {
    expect(sousLeSeuil(TEXTE, 4.5)).toEqual([]);
  });

  it("elements non textuels : chaque paire atteint 3:1", () => {
    expect(sousLeSeuil(NON_TEXTE, 3)).toEqual([]);
  });

  it("temoin : l'orange du logo sur blanc (~2,2:1) est refuse aux DEUX seuils", () => {
    const rapport = contraste(hex("accent"), hex("surface-bright"));
    expect(rapport).toBeGreaterThan(2.1);
    expect(rapport).toBeLessThan(2.3);
    expect(sousLeSeuil([["accent", "surface-bright"]], 3)).toHaveLength(1);
    expect(sousLeSeuil([["accent", "surface-bright"]], 4.5)).toHaveLength(1);
  });

  it("l'orange lisible, lui, tient le seuil du texte", () => {
    expect(contraste(hex("accent-text"), hex("background"))).toBeGreaterThanOrEqual(4.5);
  });
});
