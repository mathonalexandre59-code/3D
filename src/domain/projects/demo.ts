import type { ProjectBrief } from "./brief";

/**
 * Projet fictif de démonstration : RÉSIDENCE HORIZON.
 * 40 logements (10 T2, 20 T3, 10 T4) sur 3 niveaux : RDC, R+1 et R+2.
 * Les surfaces sont des hypothèses d'exemple.
 */
export const HORIZON_BRIEF: ProjectBrief = {
  name: "Résidence Horizon",
  city: "Ville fictive",
  communeCode: null,
  brief:
    "Projet fictif de démonstration : 40 logements familiaux sur trois niveaux, " +
    "avec une majorité de T3 et des surfaces d'exemple.",
  floorCount: 3,
  mix: { T1: 0, T2: 10, T3: 20, T4: 10, T5: 0 },
  areas: { T1: 30, T2: 47, T3: 65, T4: 82, T5: 95 },
  commonArea: null,
  pricePerSqm: null,
  budget: null,
  site: null,
  requirements: [],
  toStudy: false,
};
