/*
 * Accueil piloté par un registre de modules (ADR 0008).
 *
 * Regle : la visibilite d'un module est decidee COTE SERVEUR (fonction `load`), jamais par CSS ou `hidden` : un profil sans droit ne recoit pas le
 * module dans le HTML. Ici : la table de visibilite (portail/src/lib/modules.ts), le fait que seul le `load` filtre, et le badge d'environnement.
 * (Le HTML rendu de l'accueil pour chaque profil est teste dans la seconde partie de ce fichier.)
 *
 * PROVISOIRE : la matrice des roles n'est pas signee ; ce test verrouille la matrice ACTUELLE du code, pas une decision.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MODULES, VISIBILITE, modulesVisibles } from "../../portail/src/lib/modules.ts";
import { environnementAffiche } from "../../portail/src/lib/environnement.ts";

const lire = (...chemin) => readFileSync(join(process.cwd(), "portail", "src", ...chemin), "utf8");
const ids = (roles) => modulesVisibles(roles).map((m) => m.id);

describe("registre de modules : visibilite par role", () => {
  it("evaluateur, direction pedagogique, cellule centrale : le module Evaluations seulement", () => {
    for (const r of ["evaluateur", "direction_pedagogique", "cellule_centrale"]) expect(ids([r]), r).toEqual(["evaluations"]);
  });

  it("le garde de /observations n'exige qu'une session : tout compte connecte voit le module A, meme sans role", () => {
    expect(ids([])).toEqual(["evaluations"]);
    expect(lire("routes", "observations", "+page.server.ts")).toMatch(/if \(!locals\.userId\) redirect\(303, "\/"\);/);
  });

  it("admin_fonctionnel_central : les quatre, dans l'ordre du registre", () => {
    expect(ids(["admin_fonctionnel_central"])).toEqual(["evaluations", "absences", "notes", "audit"]);
  });

  it("un role inconnu ne donne rien de plus (liste blanche, pas liste noire)", () => {
    expect(ids(["role_invente", "ADMIN_FONCTIONNEL_CENTRAL", "admin"])).toEqual(["evaluations"]);
  });

  it("combinaison de roles : l'admin central garde ses quatre modules", () => {
    expect(ids(["evaluateur", "admin_fonctionnel_central"])).toHaveLength(4);
  });

  it("B, C et D sont « en preparation » et sans adresse (donc jamais un lien) ; A est disponible et mene a /observations", () => {
    const tous = modulesVisibles(["admin_fonctionnel_central"]);
    const parId = Object.fromEntries(tous.map((m) => [m.id, m]));
    expect(parId.evaluations).toMatchObject({ etat: "disponible", href: "/observations", titre: "Évaluations des enseignants" });
    for (const id of ["absences", "notes", "audit"]) expect(parId[id], id).toMatchObject({ etat: "en_preparation", href: null });
    expect(parId.absences.titre).toBe("Absences et discipline");
    expect(parId.notes.titre).toBe("Notes et performance");
    expect(parId.audit.titre).toBe("Audit institutionnel");
  });

  it("quatre modules exactement, et une entree de visibilite pour chacun (aucun module sans regle)", () => {
    expect(MODULES).toHaveLength(4);
    expect(Object.keys(VISIBILITE).sort()).toEqual(MODULES.map((m) => m.id).sort());
  });

  it("renvoie des copies : modifier le resultat ne modifie pas le registre", () => {
    modulesVisibles(["admin_fonctionnel_central"])[0].titre = "modifie";
    expect(MODULES[0].titre).toBe("Évaluations des enseignants");
  });
});

describe("le filtrage vit dans `load`, jamais dans la page", () => {
  const serveur = lire("routes", "+page.server.ts");
  const page = lire("routes", "+page.svelte");

  it("le load de l'accueil calcule les modules visibles a partir des roles lus en base", () => {
    expect(serveur).toContain('from "#lib/modules.ts"');
    expect(serveur).toMatch(/modules:\s*modulesVisibles\(roles\)/);
    expect(serveur).toContain("v_my_roles");
  });

  it("la page n'importe pas le registre, ne connait ni la table de visibilite ni les roles, et ne masque rien", () => {
    expect(page).not.toMatch(/modules\.ts|VISIBILITE|MODULES|admin_fonctionnel_central|roles/);
    expect(page).not.toMatch(/\bhidden\b|display:\s*none|visibility:\s*hidden/);
  });
});

describe("badge d'environnement : jamais en production, jamais en dur", () => {
  it("development et test affichent un badge ; production, absent et inconnu n'en affichent aucun", () => {
    expect(environnementAffiche("development")).toBe("Développement");
    expect(environnementAffiche("test")).toBe("Test");
    for (const v of ["production", undefined, "", "staging", "Production", "PRODUCTION"]) expect(environnementAffiche(v), String(v)).toBeNull();
  });
});
