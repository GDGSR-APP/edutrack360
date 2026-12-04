/*
 * Controle de demarrage "instance unique" (src/import-affectations/instance-unique.ts) : le jeton d'application des imports
 * vit en memoire, donc la replication desactiverait SILENCIEUSEMENT une protection. Le refus est teste ici (logique pure) et
 * sur le portail construit (tests/portail/csrf-production.test.js).
 */
import { describe, it, expect } from "vitest";
import { verifierInstanceUnique } from "../../src/import-affectations/instance-unique.ts";

const ok = (env, worker = false) => {
  try {
    verifierInstanceUnique(env, worker);
    return null;
  } catch (e) {
    return e.message;
  }
};

describe("verifierInstanceUnique", () => {
  it("accepte la declaration explicite d'une instance", () => {
    expect(ok({ PORTAIL_INSTANCES: "1" })).toBeNull();
    expect(ok({ PORTAIL_INSTANCES: " 1 ", WEB_CONCURRENCY: "1", NODE_APP_INSTANCE: "0" })).toBeNull();
  });
  it("refuse l'absence de declaration (jamais de valeur par defaut silencieuse)", () => {
    for (const v of [undefined, "", "  "]) expect(ok({ PORTAIL_INSTANCES: v })).toMatch(/requis/);
  });
  it("refuse plus d'une instance et toute valeur qui n'est pas exactement 1", () => {
    for (const v of ["2", "3", "0", "01", "un", "1.5", "-1"]) expect(ok({ PORTAIL_INSTANCES: v }), v).toMatch(/refuse/);
  });
  it("refuse les signaux de replication connus, meme avec la declaration", () => {
    expect(ok({ PORTAIL_INSTANCES: "1", WEB_CONCURRENCY: "4" })).toMatch(/WEB_CONCURRENCY/);
    expect(ok({ PORTAIL_INSTANCES: "1", WEB_CONCURRENCY: "abc" })).toMatch(/WEB_CONCURRENCY/);
    expect(ok({ PORTAIL_INSTANCES: "1", NODE_APP_INSTANCE: "2" })).toMatch(/NODE_APP_INSTANCE/);
    expect(ok({ PORTAIL_INSTANCES: "1" }, true)).toMatch(/cluster/);
  });
  it("le message dit ou est la solution durable (jetons en base)", () => {
    expect(ok({ PORTAIL_INSTANCES: "2" })).toMatch(/en base/);
  });
});
