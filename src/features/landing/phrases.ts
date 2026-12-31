/*
 * Toutes les phrases écrites d'avance sur la page de présentation. Un test vérifie que le moteur les
 * comprend toujours (`tests/unit/landing.test.ts`).
 */

/** Ce que la page écrit toute seule, une fois, avant de laisser la main. */
export const DEMONSTRATION = ["Remplace cinq T2 par cinq T3", "Ajoute un étage"];
/** Les phrases proposées tant que le visiteur n'a rien écrit. */
export const FIRST_IDEAS = ["Remplace cinq T2 par cinq T3", "La hauteur maximale est de 10 m", "Je dispose d'un terrain de 2 500 m². Propose-moi trois scénarios"];

/** L'étude d'un terrain, et le refus. */
export const LAND_REQUEST = "Je dispose d'un terrain de 2 500 m², rue au sud. Propose-moi trois scénarios de construction.";
export const LIMIT_REQUEST = "La hauteur maximale est de 13 m";
export const REFUSED_REQUEST = "Ajoute un étage";

/** Une phrase à essayer. `steps` : la traduction qu'en donne l'IA, préparée d'avance pour cette page. */
export interface InsidePhrase {
  said: string;
  steps?: string[];
  note?: string;
}
/** Les phrases de l'atelier de plan. */
export const INSIDE_PHRASES: InsidePhrase[] = [
  { said: "Transforme ce T2 en T3" },
  { said: "Optimise cet appartement" },
  { said: "Ferme la cuisine" },
  {
    said: "Rends le salon plus chaleureux",
    note: "Je propose des tons chauds et une lumière douce.",
    steps: ["Peins le séjour en terre cuite", "Mets parquet foncé dans le séjour", "Ajoute 1 lampadaire dans le séjour"],
  },
  { said: "Ajoute des rangements" },
];
