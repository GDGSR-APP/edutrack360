import { createHash } from "node:crypto";

// UUID deterministe (forme v5) : meme entree -> meme identifiant, ce qui rend
// le generateur rejouable sans doublon. Aucune relation avec un identifiant reel.
export function detUuid(...parts: string[]): string {
  const h = createHash("sha1")
    .update("edutrack-dev-fictif|" + parts.join("|"))
    .digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

// mulberry32, graine derivee d'une chaine. Un flux par eleve : changer le
// volume ne decale pas les valeurs des autres eleves.
export function rngFrom(...parts: string[]): () => number {
  let a = createHash("sha1").update(parts.join("|")).digest().readUInt32LE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
