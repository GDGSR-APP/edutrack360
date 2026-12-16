/*
 * Piege CSS : `thin`, `medium` et `thick` sont des valeurs LEGALES de `border-width` (et de `outline-width`), mais pas de `width`, `height`,
 * `inline-size` ni `block-size`. Ecrites sur une propriete de taille, elles sont IGNOREES par le navigateur : la hauteur retombe a sa valeur
 * initiale (nulle pour un filet), l'element est invisible, et aucun outil ne signale rien. Ce test refuse ces valeurs-mots sur toute propriete de
 * taille, dans tous les composants Svelte et feuilles de style du portail.
 *
 * Perimetre : portail/src, fichiers .svelte et .css. Temoin positif : le detecteur est d'abord eprouve sur des exemples qu'il DOIT refuser et sur des
 * emplois valides qu'il DOIT laisser passer (border-width, border: medium solid, outline).
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const SRC = join(process.cwd(), "portail", "src");

/** Declarations « propriete de taille : mot-cle d'epaisseur ». `min-`/`max-` inclus ; `border-width`, `outline-width`... exclus (precedes d'un « - »). */
const MOT_SUR_TAILLE = /(?<![\w-])(?:min-|max-)?(?:block-size|inline-size|height|width)\s*:\s*(?:thin|medium|thick)\b/gi;

function declarationsInvalides(texte) {
  return [...texte.matchAll(MOT_SUR_TAILLE)].map((m) => m[0].replace(/\s+/g, " "));
}

function fichiers(dossier, extensions) {
  const sortie = [];
  for (const nom of readdirSync(dossier)) {
    if (nom === "node_modules") continue;
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) sortie.push(...fichiers(chemin, extensions));
    else if (extensions.some((e) => nom.endsWith(e))) sortie.push(chemin);
  }
  return sortie;
}

describe("detecteur de valeurs-mots sur une propriete de taille (temoin positif)", () => {
  it("refuse thin / medium / thick sur width, height, inline-size, block-size et leurs min- / max-", () => {
    for (const p of ["block-size", "inline-size", "height", "width", "min-height", "max-width", "min-inline-size", "max-block-size"])
      for (const mot of ["thin", "medium", "thick"]) expect(declarationsInvalides(`.x { ${p}: ${mot}; }`), `${p}: ${mot}`).toHaveLength(1);
    expect(declarationsInvalides(".x { BLOCK-SIZE : Medium }")).toHaveLength(1);
  });
  it("laisse passer les emplois valides des memes mots", () => {
    expect(declarationsInvalides(".x { border-width: medium; border: medium solid red; border-block-start: thin solid; outline: thick solid; outline-width: thin; border-block-end-width: thick; }")).toEqual([]);
    expect(declarationsInvalides(".x { block-size: var(--et-strip-height); height: 3px; width: 0; }")).toEqual([]);
  });
});

describe("sources du portail", () => {
  const cibles = fichiers(SRC, [".svelte", ".css"]);

  it("temoin : il y a bien des fichiers a controler", () => {
    expect(cibles.length).toBeGreaterThan(5);
  });

  it("aucune valeur-mot (thin / medium / thick) sur une propriete de taille", () => {
    const fautifs = [];
    for (const chemin of cibles) {
      const d = declarationsInvalides(readFileSync(chemin, "utf8"));
      if (d.length) fautifs.push(`${relative(process.cwd(), chemin)} : ${d.join(" ; ")}`);
    }
    expect(fautifs, `valeurs-mots invalides sur une propriete de taille (ignorees par le navigateur) :\n${fautifs.join("\n")}`).toEqual([]);
  });
});
