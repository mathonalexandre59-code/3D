import { z } from "zod";

/*
 * L'intérieur d'un logement, tel qu'il est enregistré dans le programme.
 *
 * Repère, en mètres et vu de dessus : la façade principale est en haut (y = 0), le palier en
 * bas (y = depth) ; x va de gauche à droite. Ce fichier ne dépend de rien d'autre : le schéma
 * du programme s'appuie dessus.
 */

export const ROOM_KINDS = [
  "living", "kitchen", "bedroom", "bathroom", "toilet", "entrance",
  "office", "dressing", "laundry", "storage", "other",
] as const;
export type RoomKind = (typeof ROOM_KINDS)[number];

export const FLOORS = ["oak", "walnut", "tile", "stone", "carpet"] as const;
export type FloorFinish = (typeof FLOORS)[number];
export const PAINTS = ["white", "linen", "sage", "sky", "clay", "navy"] as const;
export type Paint = (typeof PAINTS)[number];

export const FURNITURE_TYPES = [
  "sofa", "sofa_small", "armchair", "coffee_table", "tv", "rug", "bookshelf", "plant", "lamp",
  "dining_2", "dining_4", "dining_6", "kitchen_large", "kitchen", "kitchen_small", "fridge", "island",
  "bed_double", "bed_single", "bunk_bed", "crib", "nightstand", "wardrobe", "wardrobe_small", "dresser", "desk",
  "bathtub", "shower", "washbasin", "toilet", "washer", "console", "shelf",
] as const;
export type FurnitureType = (typeof FURNITURE_TYPES)[number];

export const ROTATIONS = [0, 90, 180, 270] as const;
export type Rotation = (typeof ROTATIONS)[number];

const id = z.string().min(1).max(16);
const position = z.number().min(-5).max(500);

/**
 * D'où vient une information, et donc ce qu'elle vaut.
 * assumed : hypothèse de l'application · declared : indiquée par l'utilisateur, à confirmer ·
 * confirmed : relevée sur un plan sûr ou confirmée par un professionnel.
 */
export const CERTAINTIES = ["assumed", "declared", "confirmed"] as const;
export type Certainty = (typeof CERTAINTIES)[number];

/** Cloison, toujours parallèle ou perpendiculaire à la façade. */
export const wallSchema = z
  .object({
    id,
    x1: position,
    y1: position,
    x2: position,
    y2: position,
    /** Nature du mur. Absente : une cloison légère, supposée par l'application. */
    role: z.enum(["partition", "bearing"]).optional(),
    certainty: z.enum(["declared", "confirmed"]).optional(),
  })
  .refine((w) => (w.x1 === w.x2) !== (w.y1 === w.y2), "Une cloison doit être droite.");
export type Wall = z.infer<typeof wallSchema>;

export const doorSchema = z.object({
  id,
  wallId: id,
  /** Centre de la porte, mesuré depuis le début de la cloison. */
  at: position,
  width: z.number().min(0.6).max(4),
  /** hinged : battante · sliding : coulissante · opening : passage sans porte. */
  kind: z.enum(["hinged", "sliding", "opening"]),
  /** Côté des gonds, et côté vers lequel la porte s'ouvre. */
  hinge: z.enum(["start", "end"]),
  swing: z.union([z.literal(1), z.literal(-1)]),
});
export type Door = z.infer<typeof doorSchema>;

/**
 * Nom d'une pièce, posé sur le plan comme une étiquette. Les pièces elles-mêmes sont DÉDUITES
 * des cloisons : si l'on en supprime une, les deux étiquettes se retrouvent dans la même pièce.
 */
export const roomLabelSchema = z.object({
  id,
  kind: z.enum(ROOM_KINDS),
  /** Nom choisi par l'utilisateur, sinon le nom courant du type de pièce. */
  name: z.string().trim().min(1).max(40).nullable(),
  x: position,
  y: position,
  floor: z.enum(FLOORS).nullable(),
  paint: z.enum(PAINTS).nullable(),
});
export type RoomLabel = z.infer<typeof roomLabelSchema>;

export const itemSchema = z.object({
  id,
  type: z.enum(FURNITURE_TYPES),
  /** Centre du meuble. */
  x: position,
  y: position,
  /** Sens des aiguilles d'une montre. À 0, le dos est vers la façade. */
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
});
export type Item = z.infer<typeof itemSchema>;

export const FIXTURE_KINDS = ["column", "shaft"] as const;
export type FixtureKind = (typeof FIXTURE_KINDS)[number];
/**
 * Ce qui traverse le logement de bas en haut et ne se déplace pas comme un meuble : un poteau, ou
 * une gaine technique (eau, évacuations, ventilation). Toujours renseigné, jamais deviné.
 */
export const fixtureSchema = z.object({
  id,
  kind: z.enum(FIXTURE_KINDS),
  /** Centre, et emprise au sol. */
  x: position,
  y: position,
  width: z.number().min(0.1).max(3),
  depth: z.number().min(0.1).max(3),
  certainty: z.enum(CERTAINTIES),
});
export type Fixture = z.infer<typeof fixtureSchema>;

const pagePoint = z.object({ x: z.number().min(-50_000).max(50_000), y: z.number().min(-50_000).max(50_000) });
/** La plus petite partie que l'on puisse retirer du contour. */
export const MIN_VOID = 0.1;
/** La plus petite largeur d'une ouverture. */
export const MIN_OPENING = 0.3;

/** Une ouverture relevée sur le plan importé : sa place et sa largeur viennent du tracé. */
export const surveyOpeningSchema = z.object({
  id,
  kind: z.enum(["window", "french", "entrance"]),
  /** Le côté vers lequel elle s'ouvre, dehors : front en haut du plan, back en bas. */
  side: z.enum(["front", "back", "left", "right"]),
  /** Retrait du mur qui la porte, par rapport au bord du logement. 0 sauf dans un décrochement. */
  inset: position,
  /** Centre, le long du mur. */
  at: position,
  width: z.number().min(MIN_OPENING).max(20),
  /** Hauteurs du bas et de l'ouverture. Un plan vu de dessus ne les donne pas. */
  bottom: z.number().min(0).max(3),
  height: z.number().min(MIN_OPENING).max(4),
  /** Faux tant que les hauteurs sont celles, supposées, de l'application. */
  heightGiven: z.boolean(),
});
export type SurveyOpening = z.infer<typeof surveyOpeningSchema>;

/**
 * Le relevé d'un logement sur un plan importé. L'application n'y lit rien : l'échelle vient de deux
 * points et de la distance donnés par l'utilisateur, tout le reste de ses tracés.
 *
 * Les points `a`, `b` et `origin` sont en unités de la page affichée (`rotation` comprise).
 */
export const surveySchema = z.object({
  document: z.object({ id: z.string().min(1).max(64), name: z.string().min(1).max(120) }),
  page: z.number().int().min(1).max(5000),
  /** Quarts de tour donnés à la page pour la lire. */
  rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  scale: z.object({ a: pagePoint, b: pagePoint, meters: z.number().min(0.5).max(500) }),
  /** Inclinaison des murs sur la page, en degrés : un plan numérisé est rarement droit. */
  angle: z.number().min(-45).max(45),
  /** Le coin haut gauche du logement, sur la page redressée. */
  origin: pagePoint,
  /** Parties du rectangle qui ne sont pas dans le logement : palier, gaine, loggia, voisin. */
  voids: z.array(z.object({ x0: position, y0: position, x1: position, y1: position })).max(8),
  openings: z.array(surveyOpeningSchema).max(40),
  /**
   * Vrai quand l'utilisateur a fini de relever l'existant. Avant, un changement corrige le relevé ;
   * après, c'est un projet, que les règles contrôlent et dont les travaux se comptent.
   */
  finished: z.boolean(),
});
export type Survey = z.infer<typeof surveySchema>;

export const interiorSchema = z.object({
  /** Dimensions du logement pour lequel le plan a été dessiné. Il est adapté si elles changent. */
  width: z.number().positive().max(500),
  depth: z.number().positive().max(100),
  /** Vrai si le séjour est à gauche. */
  flipped: z.boolean(),
  walls: z.array(wallSchema).max(60),
  doors: z.array(doorSchema).max(60),
  rooms: z.array(roomLabelSchema).max(40),
  items: z.array(itemSchema).max(150),
  /** Poteaux et gaines. `default([])` : les plans enregistrés avant leur arrivée restent lisibles. */
  fixtures: z.array(fixtureSchema).max(20).default([]),
  /** Présent si le logement a été redessiné sur un plan importé : son enveloppe est alors la sienne. */
  survey: surveySchema.optional(),
});
export type Interior = z.infer<typeof interiorSchema>;

export const MAX_PLANS = 80;
/** Un plan enregistré, et les logements qui le partagent. */
export const savedPlanSchema = z.object({
  unitIds: z.array(z.string().min(1).max(64)).min(1).max(600),
  plan: interiorSchema,
});
export type SavedPlan = z.infer<typeof savedPlanSchema>;
