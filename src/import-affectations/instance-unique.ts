/*
 * CONTROLE DE DEMARRAGE : le portail ne demarre que declare en INSTANCE UNIQUE (decision du directeur de projet, 04/12/2026).
 *
 * Pourquoi : le jeton d'application d'un import (service.ts) vit dans la MEMOIRE du processus. Avec plus d'une instance,
 * l'apercu et l'application peuvent tomber sur deux processus : le jeton est alors INCONNU de la seconde instance et l'import
 * echoue, a tort. La SECURITE n'est pas en cause : un jeton emis par une instance et presente a une autre est simplement
 * refuse, il ne peut donc pas etre rejoue ailleurs ; "usage unique" et "lie a l'utilisateur" tiennent. Ce qui se degrade est la
 * DISPONIBILITE, et l'echec est visible. Le controle evite une panne incomprehensible (un import qui echoue une fois sur N
 * selon l'instance atteinte), pas une faille. (Correction du directeur de projet, 04/12/2026 : l'argument de securite avance
 * d'abord etait faux.)
 *
 * Une replication ne peut pas etre detectee de facon fiable depuis un processus : le controle repose donc d'abord sur une
 * DECLARATION OBLIGATOIRE (PORTAIL_INSTANCES=1, a poser dans la configuration de deploiement), completee par la detection
 * des signaux connus (cluster Node, WEB_CONCURRENCY, instance pm2 > 0). Absente, mal formee ou > 1 : le demarrage echoue.
 *
 * SOLUTION DURABLE le jour ou la replication est voulue : stocker les jetons d'application EN BASE (table dediee, jeton
 * hache, liee a l'utilisateur, expirante, supprimee a l'usage), puis retirer ce controle. Ce n'est pas fait aujourd'hui.
 */
import cluster from "node:cluster";

export type Environnement = Record<string, string | undefined>;

export function verifierInstanceUnique(env: Environnement, estWorkerCluster: boolean = cluster.isWorker): void {
  const declare = env.PORTAIL_INSTANCES;
  if (declare === undefined || declare.trim() === "") {
    throw new Error(
      "PORTAIL_INSTANCES est requis et doit valoir 1 : le jeton d'application des imports vit en memoire du processus " +
        "(une seule instance). Pour repliquer le portail, stocker ces jetons en base d'abord."
    );
  }
  if (declare.trim() !== "1") {
    throw new Error(
      `PORTAIL_INSTANCES=${declare} refuse : le portail ne tourne qu'en instance unique (jetons d'import en memoire). ` +
        "Stocker les jetons en base avant toute replication."
    );
  }
  const concurrence = env.WEB_CONCURRENCY;
  if (concurrence !== undefined && concurrence.trim() !== "" && !(Number.isInteger(Number(concurrence)) && Number(concurrence) <= 1)) {
    throw new Error(`WEB_CONCURRENCY=${concurrence} refuse : plusieurs processus partageraient une charge sans partager les jetons d'import.`);
  }
  const pm2 = env.NODE_APP_INSTANCE;
  if (pm2 !== undefined && pm2.trim() !== "" && pm2.trim() !== "0") {
    throw new Error(`NODE_APP_INSTANCE=${pm2} : ce processus est une instance supplementaire (pm2 cluster) ; refuse.`);
  }
  if (estWorkerCluster) throw new Error("processus worker du module cluster de Node : refuse (instance unique requise).");
}
