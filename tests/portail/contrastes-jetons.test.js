/*
 * ADR 0007 et 0008 : contrastes minimaux des jetons visuels dans les DEUX themes, MESURES sur portail/src/lib/styles/tokens.css
 * (aucune valeur de couleur recopiee ici).
 *   - texte : 4,5:1 au moins (WCAG 1.4.3) ;
 *   - elements non textuels (contour de champ, indicateur de focus, bordure d'etat) : 3:1 au moins (WCAG 1.4.11).
 * Les paires sont celles que les pages utilisent reellement. Si un jeton est modifie et qu'une paire passe sous son seuil, ce test echoue
 * en nommant le theme, la paire et son rapport.
 *
 * Themes : clair = bloc `:root` ; sombre = bloc `:root[data-theme="dark"]` (choix explicite) ET bloc `@media (prefers-color-scheme: dark)`
 * (choix « Systeme »). Un jeton absent du bloc sombre garde sa valeur claire (heritage de :root). Les DEUX blocs sombres doivent porter exactement
 * les memes declarations : sinon « Systeme » et « Sombre » ne donneraient pas le meme theme.
 *
 * Temoin : l'orange du logo (--et-accent) sur le fond clair fait ~2,2:1. Il DOIT etre refuse aux deux seuils, ce qui justifie qu'il reste
 * decoratif (ADR 0007, point 2) ; un controleur qui l'accepterait ne controlerait rien.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const CSS = readFileSync(join(process.cwd(), "portail", "src", "lib", "styles", "tokens.css"), "utf8").replace(/\r\n/g, "\n");

/** Corps (entre accolades) du premier bloc qui commence par ce selecteur ; accolades equilibrees. */
function corpsDuBloc(selecteur) {
  const debut = CSS.indexOf(selecteur);
  if (debut < 0) throw new Error(`bloc « ${selecteur} » absent de tokens.css`);
  const ouvre = CSS.indexOf("{", debut);
  let profondeur = 0;
  for (let i = ouvre; i < CSS.length; i++) {
    if (CSS[i] === "{") profondeur++;
    else if (CSS[i] === "}" && --profondeur === 0) return CSS.slice(ouvre + 1, i);
  }
  throw new Error(`bloc « ${selecteur} » non ferme`);
}

/** Declarations « nom: valeur; » d'un corps, hors commentaires : { "--et-primary": "#18479E", "color-scheme": "dark", ... }. */
function declarations(corps) {
  const propre = corps.replace(/\/\*[\s\S]*?\*\//g, "");
  return Object.fromEntries([...propre.matchAll(/(--et-[a-z0-9-]+|color-scheme)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim().replace(/\s+/g, " ")]));
}

const CLAIR = declarations(corpsDuBloc(":root {"));
const SOMBRE_EXPLICITE = declarations(corpsDuBloc(':root[data-theme="dark"]'));
const SOMBRE_SYSTEME = declarations(corpsDuBloc(":root:not([data-theme=\"light\"]):not([data-theme=\"dark\"])"));
const THEMES = { clair: CLAIR, sombre: { ...CLAIR, ...SOMBRE_EXPLICITE } };

const hexe = (theme, nom) => {
  const v = THEMES[theme][`--et-${nom}`];
  if (!v || !/^#[0-9A-Fa-f]{6}$/.test(v)) throw new Error(`jeton --et-${nom} absent du theme ${theme} (ou pas en #RRGGBB)`);
  return v.toUpperCase();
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

/** Paires « avant-plan / arriere-plan » d'un theme qui ne tiennent pas leur seuil, sous forme lisible. */
function sousLeSeuil(theme, paires, seuil) {
  return paires
    .map(([avant, arriere]) => ({ avant, arriere, rapport: contraste(hexe(theme, avant), hexe(theme, arriere)) }))
    .filter((p) => p.rapport < seuil)
    .map((p) => `[${theme}] ${p.avant} sur ${p.arriere} : ${p.rapport.toFixed(2)}:1 (minimum ${seuil}:1)`);
}

// Texte (4,5:1) : paires reellement utilisees par les pages.
const TEXTE = [
  ["on-background", "background"],
  ["on-surface", "surface-container-lowest"],
  ["on-surface", "surface-bright"],
  ["on-surface-variant", "background"],
  ["on-surface-variant", "surface-container-low"],
  ["on-surface-variant", "surface-bright"],
  ["primary", "background"], // liens et titres
  ["primary", "surface-bright"],
  ["on-primary", "primary"], // bouton principal (debut du degrade), selecteur de theme actif
  ["on-primary-container", "primary-container"], // bouton principal (fin du degrade)
  ["on-secondary-container", "secondary-container"],
  ["on-error-container", "error-container"],
  ["on-success-container", "success-container"],
  ["on-warning-container", "warning-container"],
  ["accent-text", "background"], // orange LISIBLE (l'orange du logo, lui, ne porte jamais de texte)
  ["accent-text", "surface-bright"],
  ["on-marque", "marque-debut"], // panneau de connexion
  ["on-marque", "marque-fin"],
];

// Non textuel (3:1) : contours de champs, anneau de focus, bordures des messages et pastilles d'etat.
const NON_TEXTE = [
  ["outline", "surface-bright"], // contour d'un champ sur sa carte
  ["outline", "background"],
  ["primary", "background"], // anneau de focus
  ["primary", "surface-bright"],
  ["error", "background"],
  ["success", "background"],
  ["warning", "background"],
  ["secondary", "background"],
  ["warning", "warning-container"], // bordure d'un badge « hors delai » contre son propre fond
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

describe("lecture des themes (sinon tout le reste passerait a vide)", () => {
  it("le clair est le defaut, declare color-scheme: light, et le sombre declare color-scheme: dark", () => {
    expect(CLAIR["color-scheme"]).toBe("light");
    expect(SOMBRE_EXPLICITE["color-scheme"]).toBe("dark");
  });
  it("les themes sont lus (assez de jetons) et different", () => {
    expect(Object.keys(CLAIR).length).toBeGreaterThan(50);
    expect(Object.keys(SOMBRE_EXPLICITE).length).toBeGreaterThan(40);
    expect(THEMES.clair["--et-background"]).toBe("#F4F7FC");
    expect(THEMES.sombre["--et-background"]).toBe("#0F1729");
  });
  it("les jetons communs sont presents dans le clair", () => {
    for (const j of ["marque-debut", "marque-fin", "on-marque", "logo-plaque", "deco-1", "deco-2", "strip-height", "accent", "accent-text", "gradient-primary", "shadow-card"])
      expect(CLAIR[`--et-${j}`], j).toBeTruthy();
    expect(CLAIR["--et-strip-height"]).toBe("3px");
  });
});

describe("bloc sombre explicite = bloc @media (Systeme)", () => {
  it("memes jetons, memes valeurs, declaration par declaration", () => {
    const a = Object.keys(SOMBRE_EXPLICITE).sort();
    const b = Object.keys(SOMBRE_SYSTEME).sort();
    expect(b, "jetons presents dans un seul des deux blocs sombres").toEqual(a);
    const differences = a.filter((k) => SOMBRE_EXPLICITE[k] !== SOMBRE_SYSTEME[k]).map((k) => `${k} : « ${SOMBRE_EXPLICITE[k]} » (explicite) contre « ${SOMBRE_SYSTEME[k]} » (@media)`);
    expect(differences, `valeurs differentes entre les deux blocs sombres :\n${differences.join("\n")}`).toEqual([]);
  });
});

for (const theme of ["clair", "sombre"]) {
  describe(`contrastes du theme ${theme}`, () => {
    it("texte : chaque paire utilisee atteint 4,5:1", () => {
      expect(sousLeSeuil(theme, TEXTE, 4.5)).toEqual([]);
    });
    it("elements non textuels : chaque paire atteint 3:1", () => {
      expect(sousLeSeuil(theme, NON_TEXTE, 3)).toEqual([]);
    });
  });
}

describe("temoin : l'orange decoratif", () => {
  it("l'orange du logo sur le fond clair (~2,2:1) est refuse aux DEUX seuils", () => {
    // Sur le fond de page (#F4F7FC, legerement bleute) : ~2,06:1 ; sur blanc pur (surface-bright) : ~2,2:1.
    const surFond = contraste(hexe("clair", "accent"), hexe("clair", "background"));
    const surBlanc = contraste(hexe("clair", "accent"), hexe("clair", "surface-bright"));
    expect(surFond).toBeGreaterThan(2.0);
    expect(surFond).toBeLessThan(2.1);
    expect(surBlanc).toBeGreaterThan(2.1);
    expect(surBlanc).toBeLessThan(2.3);
    for (const arriere of ["background", "surface-bright"]) {
      expect(sousLeSeuil("clair", [["accent", arriere]], 3), arriere).toHaveLength(1);
      expect(sousLeSeuil("clair", [["accent", arriere]], 4.5), arriere).toHaveLength(1);
    }
  });
  it("l'orange du logo reste decoratif dans les deux themes : jamais une paire de texte ou de controle", () => {
    for (const [avant] of [...TEXTE, ...NON_TEXTE]) expect(avant, "l'orange decoratif ne doit servir a aucune paire controlee").not.toBe("accent");
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------
// Menu de theme (MenuTheme.svelte) : les couleurs de chaque ETAT sont LUES dans le composant (aucune paire recopiee ici), puis mesurees dans
// les deux themes. Etats : repos, survol, element courant ; declencheur (icone et bordure) ; cadre du menu.
// ---------------------------------------------------------------------------------------------------------------------------------------
const MENU = readFileSync(join(process.cwd(), "portail", "src", "lib", "MenuTheme.svelte"), "utf8").replace(/\r\n/g, "\n");
const STYLE_MENU = /<style[^>]*>([\s\S]*?)<\/style>/.exec(MENU)[1].replace(/\/\*[\s\S]*?\*\//g, "");

/** Jetons (--et-xxx) employes par une propriete d'une regle dont le selecteur est exactement `selecteur`. */
function jetonDe(selecteur, propriete) {
  for (const m of STYLE_MENU.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    if (m[1].trim() !== selecteur) continue;
    const d = new RegExp(`(?:^|[;\\s])${propriete}\\s*:\\s*([^;]+);`).exec(m[2]);
    const j = d && /var\(--et-([a-z0-9-]+)\)/.exec(d[1]);
    if (j) return j[1];
  }
  throw new Error(`MenuTheme.svelte : ${propriete} de « ${selecteur} » absent ou sans jeton --et-*`);
}
/** Couleur de bordure d'une regle : `border-color`, sinon le jeton de la propriete raccourcie `border`. */
const bordureDe = (selecteur) => {
  try { return jetonDe(selecteur, "border-color"); } catch { return jetonDe(selecteur, "border"); }
};

const ETATS_MENU = {
  "option au repos": [jetonDe(".option", "color"), jetonDe(".option", "background")],
  "option survolee": [jetonDe(".option:hover", "color"), jetonDe(".option:hover", "background")],
  "option courante": [jetonDe(".option.courant", "color"), jetonDe(".option.courant", "background")],
  "option courante survolee": [jetonDe(".option.courant:hover", "color"), jetonDe(".option.courant:hover", "background")],
  "cadre du menu": [jetonDe(".menu", "color"), jetonDe(".menu", "background")],
};

describe("menu de theme : etats lus dans le composant", () => {
  it("les etats sont bien lus (temoin contre une lecture vide)", () => {
    expect(ETATS_MENU["option survolee"]).toEqual(["on-secondary-container", "secondary-container"]);
    expect(ETATS_MENU["option courante"]).toEqual(["on-primary", "primary"]);
    expect(bordureDe(".declencheur")).toBe("outline");
  });
  for (const theme of ["clair", "sombre"]) {
    describe(`theme ${theme}`, () => {
      it("texte de chaque etat (repos, survol, courant, courant survole, cadre) : 4,5:1 au moins", () => {
        const paires = Object.values(ETATS_MENU);
        expect(sousLeSeuil(theme, paires, 4.5)).toEqual([]);
      });
      it("declencheur : icone et bordure >= 3:1 contre son propre fond et contre tout ce qui peut le porter (page, carte, panneau de marque)", () => {
        const icone = jetonDe(".declencheur", "color");
        const fond = jetonDe(".declencheur", "background");
        const bord = bordureDe(".declencheur");
        // Sur la page ou une carte, c'est la bordure qui delimite le bouton. Sur le panneau de marque (ecran etroit), c'est son FOND plein
        // (la bordure y disparait, ce qui est sans importance tant que le fond tranche : WCAG 1.4.11 demande un contour identifiable, pas deux).
        const paires = [[icone, fond], [bord, fond], [bord, "background"], [bord, "surface-bright"]];
        expect(sousLeSeuil(theme, paires, 3)).toEqual([]);
        // Sur le panneau : le fond OU la bordure doit trancher (clair : le fond blanc ; sombre : la bordure claire, le fond se confond avec le panneau).
        for (const p of ["marque-debut", "marque-fin"]) {
          const delimite = sousLeSeuil(theme, [[fond, p]], 3).length === 0 || sousLeSeuil(theme, [[bord, p]], 3).length === 0;
          expect(delimite, `[${theme}] ni le fond ni la bordure du declencheur ne tranche sur ${p}`).toBe(true);
        }
      });
      it("cadre du menu : bordure >= 3:1 contre son fond et contre la page", () => {
        const bord = bordureDe(".menu");
        expect(sousLeSeuil(theme, [[bord, jetonDe(".menu", "background")], [bord, "background"]], 3)).toEqual([]);
      });
      it("l'element courant se distingue du repos par le fond (en plus de la coche et d'aria-current)", () => {
        expect(ETATS_MENU["option courante"][1]).not.toBe(ETATS_MENU["option au repos"][1]);
        expect(contraste(hexe(theme, ETATS_MENU["option courante"][1]), hexe(theme, ETATS_MENU["option au repos"][1]))).toBeGreaterThan(1.5);
      });
    });
  }
});
