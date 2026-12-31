/*
 * Toutes les phrases écrites d'avance sur la page de présentation. Un test vérifie que le moteur les
 * comprend toujours (`tests/unit/landing.test.ts`).
 */

/** Ce que la page écrit toute seule, une fois, avant de laisser la main. */
export const DEMONSTRATION = ["Remplace cinq T2 par cinq T3", "Ajoute un étage"];
/** Les phrases proposées tant que le visiteur n'a rien écrit. */
export const FIRST_IDEAS = DEMONSTRATION;

/** L'étude d'un terrain, et l'étage refusé. */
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
  {
    said: "Adapte-le à un locataire âgé",
    note: "Je propose une douche à la place de la baignoire, et un sol dégagé.",
    steps: ["Enlève les baignoires dans la salle de bains", "Ajoute 1 douche dans la salle de bains", "Enlève les tapis dans le séjour"],
  },
  { said: "Ajoute des rangements" },
];
