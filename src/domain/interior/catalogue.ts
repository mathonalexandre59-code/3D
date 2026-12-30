import type { FixtureKind, FloorFinish, FurnitureType, Paint, RoomKind } from "./schema";

export interface FurnitureModel {
  label: string;
  /** Mots reconnus par l'assistant, sans accent et au singulier. */
  words: string[];
  group: "Séjour" | "Repas et cuisine" | "Chambre" | "Salle de bains" | "Rangement et entrée";
  /** Encombrement en mètres : largeur, profondeur, hauteur. */
  width: number;
  depth: number;
  height: number;
  /** Espace libre à garder devant, quand le moteur place le meuble lui-même. */
  front: number;
  /** Se pose sous les autres meubles. */
  flat?: boolean;
}

/** Dimensions courantes, arrondies. Ce ne sont pas des produits du commerce. */
export const FURNITURE: Record<FurnitureType, FurnitureModel> = {
  sofa: { label: "Canapé 3 places", words: ["canape", "sofa", "divan"], group: "Séjour", width: 2.2, depth: 0.95, height: 0.8, front: 0.4 },
  sofa_small: { label: "Canapé 2 places", words: ["petit canape", "canape 2 places"], group: "Séjour", width: 1.6, depth: 0.9, height: 0.8, front: 0.4 },
  armchair: { label: "Fauteuil", words: ["fauteuil"], group: "Séjour", width: 0.8, depth: 0.82, height: 0.8, front: 0.3 },
  coffee_table: { label: "Table basse", words: ["table basse"], group: "Séjour", width: 1, depth: 0.55, height: 0.38, front: 0 },
  tv: { label: "Meuble TV", words: ["meuble tv", "television", "tele", "tv"], group: "Séjour", width: 1.6, depth: 0.42, height: 1.2, front: 0.5 },
  rug: { label: "Tapis", words: ["tapis"], group: "Séjour", width: 2.2, depth: 1.5, height: 0.02, front: 0, flat: true },
  bookshelf: { label: "Bibliothèque", words: ["bibliotheque"], group: "Séjour", width: 0.9, depth: 0.32, height: 1.9, front: 0.4 },
  plant: { label: "Plante", words: ["plante"], group: "Séjour", width: 0.45, depth: 0.45, height: 1.3, front: 0 },
  lamp: { label: "Lampadaire", words: ["lampadaire", "lampe"], group: "Séjour", width: 0.4, depth: 0.4, height: 1.6, front: 0 },
  dining_2: { label: "Table, 2 chaises", words: ["petite table", "table pour 2"], group: "Repas et cuisine", width: 0.8, depth: 1.5, height: 0.8, front: 0 },
  dining_4: { label: "Table, 4 chaises", words: ["table a manger", "table", "table pour 4"], group: "Repas et cuisine", width: 1.3, depth: 1.7, height: 0.8, front: 0 },
  dining_6: { label: "Table, 6 chaises", words: ["grande table", "table pour 6"], group: "Repas et cuisine", width: 1.8, depth: 1.75, height: 0.8, front: 0 },
  kitchen_large: { label: "Cuisine 3 m", words: ["grande cuisine"], group: "Repas et cuisine", width: 3, depth: 0.62, height: 2.2, front: 0.85 },
  kitchen: { label: "Cuisine 2,40 m", words: ["cuisine equipee", "meuble de cuisine"], group: "Repas et cuisine", width: 2.4, depth: 0.62, height: 2.2, front: 0.85 },
  kitchen_small: { label: "Kitchenette 1,60 m", words: ["kitchenette"], group: "Repas et cuisine", width: 1.6, depth: 0.62, height: 2.2, front: 0.8 },
  fridge: { label: "Réfrigérateur", words: ["refrigerateur", "frigo"], group: "Repas et cuisine", width: 0.62, depth: 0.65, height: 1.85, front: 0.6 },
  island: { label: "Îlot central", words: ["ilot central", "ilot"], group: "Repas et cuisine", width: 1.6, depth: 0.85, height: 0.92, front: 0.6 },
  bed_double: { label: "Lit double", words: ["lit double", "grand lit", "lit"], group: "Chambre", width: 1.6, depth: 2.05, height: 0.85, front: 0.5 },
  bed_single: { label: "Lit simple", words: ["lit simple", "petit lit", "lit 1 place"], group: "Chambre", width: 0.95, depth: 2, height: 0.8, front: 0.3 },
  bunk_bed: { label: "Lits superposés", words: ["lit superpose"], group: "Chambre", width: 1, depth: 2.05, height: 1.65, front: 0.3 },
  crib: { label: "Lit bébé", words: ["lit bebe", "berceau"], group: "Chambre", width: 0.68, depth: 1.25, height: 0.9, front: 0.4 },
  nightstand: { label: "Table de chevet", words: ["table de chevet", "chevet"], group: "Chambre", width: 0.42, depth: 0.38, height: 0.5, front: 0 },
  wardrobe: { label: "Armoire 1,60 m", words: ["armoire", "penderie"], group: "Chambre", width: 1.6, depth: 0.6, height: 2.1, front: 0.6 },
  wardrobe_small: { label: "Armoire 1 m", words: ["petite armoire"], group: "Chambre", width: 1, depth: 0.6, height: 2.1, front: 0.55 },
  dresser: { label: "Commode", words: ["commode"], group: "Chambre", width: 1.1, depth: 0.48, height: 0.85, front: 0.5 },
  desk: { label: "Bureau et chaise", words: ["bureau", "table de travail"], group: "Chambre", width: 1.2, depth: 1.05, height: 0.76, front: 0.2 },
  bathtub: { label: "Baignoire", words: ["baignoire"], group: "Salle de bains", width: 1.7, depth: 0.72, height: 0.56, front: 0.5 },
  shower: { label: "Douche", words: ["douche"], group: "Salle de bains", width: 0.9, depth: 0.9, height: 2, front: 0.5 },
  washbasin: { label: "Vasque et miroir", words: ["vasque", "lavabo", "evier de salle de bain"], group: "Salle de bains", width: 0.8, depth: 0.46, height: 1.9, front: 0.55 },
  toilet: { label: "WC", words: ["wc", "toilette", "cuvette"], group: "Salle de bains", width: 0.38, depth: 0.66, height: 0.8, front: 0.45 },
  washer: { label: "Lave-linge", words: ["lave linge", "machine a laver"], group: "Salle de bains", width: 0.6, depth: 0.6, height: 0.86, front: 0.5 },
  console: { label: "Console d'entrée", words: ["console", "meuble d entree"], group: "Rangement et entrée", width: 0.9, depth: 0.32, height: 0.85, front: 0.4 },
  shelf: { label: "Étagère de rangement", words: ["etagere", "rangement"], group: "Rangement et entrée", width: 0.9, depth: 0.4, height: 1.95, front: 0.5 },
};

export const FURNITURE_GROUPS = [
  "Séjour", "Repas et cuisine", "Chambre", "Salle de bains", "Rangement et entrée",
] as const satisfies readonly FurnitureModel["group"][];

export const ROOMS: Record<RoomKind, { label: string; words: string[]; floor: FloorFinish }> = {
  living: { label: "Séjour", words: ["sejour", "salon", "piece de vie", "piece a vivre"], floor: "oak" },
  kitchen: { label: "Cuisine", words: ["cuisine"], floor: "oak" },
  bedroom: { label: "Chambre", words: ["chambre"], floor: "oak" },
  bathroom: { label: "Salle de bains", words: ["salle de bain", "salle d eau", "sdb"], floor: "tile" },
  toilet: { label: "WC", words: ["wc", "toilette"], floor: "tile" },
  entrance: { label: "Entrée", words: ["entree", "couloir", "degagement", "hall"], floor: "oak" },
  office: { label: "Bureau", words: ["bureau"], floor: "oak" },
  dressing: { label: "Dressing", words: ["dressing"], floor: "oak" },
  laundry: { label: "Buanderie", words: ["buanderie"], floor: "tile" },
  storage: { label: "Rangement", words: ["rangement", "cellier", "placard", "debarras"], floor: "oak" },
  other: { label: "Pièce", words: ["piece"], floor: "oak" },
};

/** Ce qui traverse le logement : un poteau, une gaine. */
export const FIXTURE_LABELS: Record<FixtureKind, string> = { column: "Poteau", shaft: "Gaine technique" };

export const FLOOR_LABELS: Record<FloorFinish, string> = {
  oak: "Parquet chêne", walnut: "Parquet foncé", tile: "Carrelage clair", stone: "Pierre grise", carpet: "Moquette",
};
export const PAINT_LABELS: Record<Paint, string> = {
  white: "Blanc", linen: "Lin", sage: "Vert sauge", sky: "Bleu clair", clay: "Terre cuite", navy: "Bleu nuit",
};
