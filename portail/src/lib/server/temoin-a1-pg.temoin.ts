// FICHIER TEMOIN - NE PAS "CORRIGER". Il viole A1 a dessein : le portail ne doit
// JAMAIS importer "pg" (acces DB hors src/data-access). Il est exclu de `npm run lint`
// par son chemin exact (eslint.config.js) ; tests/portail/garde-fou-a1.test.js le lint
// explicitement et exige que le lint ECHOUE dessus. Si ce fichier passe le lint, le
// garde-fou A1 est casse.
import { Pool } from "pg";

export const temoin = Pool;
