import { z } from "zod";
import { designSettingsSchema } from "../design/settings";
import { interiorSchema } from "../interior/schema";
import { LIMITS, TYPOLOGIES, type ByTypology } from "../program";
import { requirementsSchema } from "../requirements/schema";
import { LAYOUT_KINDS, SITE_LIMITS, placementSchema, siteSchema } from "../site/schema";

/**
 * Les instructions structurées : le seul langage par lequel une demande peut
 * modifier un programme. L'assistant (avec ou sans IA) traduit une phrase en
 * instructions ; le moteur (`applyChange`) les vérifie et fait les calculs.
 *
 * Exemple, « Remplace cinq T2 par cinq T3 » :
 * {
 *   "operations": [{
 *     "action": "update_typology_distribution",
 *     "changes": { "T1": 0, "T2": -5, "T3": 5, "T4": 0, "T5": 0 }
 *   }],
 *   "preserveTotalUnits": true
 * }
 */
const delta = z.number().int().min(-LIMITS.maxUnits).max(LIMITS.maxUnits);

const updateDistribution = z.object({
  action: z.literal("update_typology_distribution"),
  /** Logements à ajouter (positif) ou à retirer (négatif), par typologie. */
  changes: z.object(
    Object.fromEntries(TYPOLOGIES.map((t) => [t, delta])) as ByTypology<typeof delta>,
  ),
});

const setArea = z.object({
  action: z.literal("set_typology_area"),
  typology: z.enum(TYPOLOGIES),
  /** Nouvelle surface habitable des logements de ce type, en m². */
  area: z.number().positive().max(LIMITS.maxUnitArea),
});

/** Changement relatif (« 5 m² de moins », « + 10 % ») : le moteur fait le calcul. */
const adjustArea = z.object({
  action: z.literal("adjust_typology_area"),
  typology: z.enum(TYPOLOGIES),
  /** Positif pour agrandir, négatif pour réduire. */
  delta: z.number().min(-LIMITS.maxUnitArea).max(LIMITS.maxUnitArea),
  unit: z.enum(["m2", "percent"]),
});

const redistribute = z.object({ action: z.literal("redistribute_floors") });

const setFloorCount = z.object({
  action: z.literal("set_floor_count"),
  /** Nombre de niveaux, rez-de-chaussée compris. */
  floorCount: z.number().int().min(1).max(LIMITS.maxFloors),
});

const lockTotal = z.object({
  action: z.literal("lock_total_units"),
  /** Total à conserver ensuite, ou `null` pour lever la contrainte. */
  totalUnits: z.number().int().min(1).max(LIMITS.maxUnits).nullable(),
});

/** Donnée saisie par l'utilisateur, jamais estimée : l'application ne propose aucun prix. */
const setFigure = z.object({
  action: z.literal("set_project_figure"),
  figure: z.enum(["price_per_sqm", "budget", "common_area"]),
  /** En euros, ou en m² pour les parties communes. `null` pour l'effacer. */
  value: z.number().positive().max(LIMITS.maxBudget).nullable(),
});

/**
 * Enregistre le plan intérieur dessiné dans l'éditeur, ou revient au plan de départ (`null`).
 * Cette instruction vient de l'éditeur, jamais de l'IA : elle n'est pas dans `spokenRequestSchema`.
 */
const setPlan = z.object({
  action: z.literal("set_unit_plan"),
  /** Les logements qui reçoivent ce plan : un seul, ou tous ceux du même modèle. */
  unitIds: z.array(z.string().min(1).max(64)).min(1).max(LIMITS.maxUnits),
  plan: interiorSchema.nullable(),
  /** Nouveau type des logements, quand l'aménagement le change : un T2 qui devient T3. Sinon absent. */
  typology: z.enum(TYPOLOGIES).optional(),
  /** Avec `typology` : le type pour lequel la façade est dessinée. Absent : le nouveau type. */
  envelope: z.enum(TYPOLOGIES).optional(),
});

/**
 * Change des logements précis : ceux que l'utilisateur a choisis sur la maquette, ou désignés par leur
 * numéro ou leur niveau. Le reste du programme ne bouge pas. L'IA n'écrit jamais
 * d'identifiant : ses phrases passent par les règles gratuites (`local-units.ts`).
 */
const changeUnits = z.object({
  action: z.literal("change_units"),
  unitIds: z.array(z.string().min(1).max(64)).min(1).max(LIMITS.maxUnits),
  change: z.union([
    z.object({ type: z.literal("remove") }),
    /** Le logement prend la surface courante de son nouveau type. */
    z.object({ type: z.literal("typology"), typology: z.enum(TYPOLOGIES) }),
    z.object({ type: z.literal("area"), area: z.number().positive().max(LIMITS.maxUnitArea) }),
    z.object({ type: z.literal("floor"), floor: z.number().int().min(0).max(LIMITS.maxFloors - 1) }),
  ]),
});
export type UnitChange = z.infer<typeof changeUnits>["change"];

/** Ajoute des logements à un niveau précis. Sans niveau, `update_typology_distribution` choisit. */
const addUnits = z.object({
  action: z.literal("add_units"),
  typology: z.enum(TYPOLOGIES),
  count: z.number().int().min(1).max(LIMITS.maxUnits),
  floor: z.number().int().min(0).max(LIMITS.maxFloors - 1),
});

/** Règles de conception et prix unitaires. Elles se changent dans leur fenêtre, jamais par une phrase. */
const setDesign = z.object({ action: z.literal("set_design_rules"), design: designSettingsSchema });

/** La liste complète des consignes, après ajout, correction ou suppression. */
const setRequirements = z.object({ action: z.literal("set_requirements"), requirements: requirementsSchema });

/** Le terrain, ou `null` pour le retirer. Sa surface, son emprise et ses places sont toujours recalculées. */
const setSite = z.object({ action: z.literal("set_site"), site: siteSchema.nullable() });

/**
 * Pose une solution de l'étude de faisabilité sur le terrain : ses bâtiments, ses niveaux et son
 * nombre de logements. La répartition entre typologies garde les proportions du programme.
 */
const buildOnSite = z.object({
  action: z.literal("build_on_site"),
  kind: z.enum(LAYOUT_KINDS),
  floorCount: z.number().int().min(1).max(LIMITS.maxFloors),
  totalUnits: z.number().int().min(1).max(LIMITS.maxUnits),
  buildings: z.array(placementSchema).min(1).max(SITE_LIMITS.maxBuildings),
});

const spokenOperations = [
  updateDistribution,
  setArea,
  adjustArea,
  redistribute,
  setFloorCount,
  lockTotal,
  setFigure,
] as const;
export const operationSchema = z.union([...spokenOperations, changeUnits, addUnits, setPlan, setDesign, setRequirements, setSite, buildOnSite]);

/** La demande doit laisser le nombre total de logements inchangé. */
const preserveTotalUnits = z.boolean();

export const changeRequestSchema = z.object({ operations: z.array(operationSchema).min(1).max(8), preserveTotalUnits });
/** Ce qu'une phrase peut demander, à l'assistant ou à l'IA. */
export const spokenRequestSchema = z.object({
  operations: z.array(z.union(spokenOperations)).min(1).max(8),
  preserveTotalUnits,
});

export type Operation = z.infer<typeof operationSchema>;
export type ChangeRequest = z.infer<typeof changeRequestSchema>;
export type SpokenOperation = z.infer<(typeof spokenOperations)[number]>;
export type SpokenRequest = z.infer<typeof spokenRequestSchema>;
