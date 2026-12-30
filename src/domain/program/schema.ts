import { z } from "zod";
import { DEFAULT_DESIGN, designSettingsSchema } from "../design/settings";
import { MAX_PLANS, savedPlanSchema } from "../interior/schema";
import { requirementsSchema } from "../requirements/schema";
import { siteSchema } from "../site/schema";
import { TYPOLOGIES } from "./typology";

/** Limites techniques de l'application (et non des limites réglementaires). */
export const LIMITS = {
  maxFloors: 30,
  maxUnits: 600,
  maxUnitArea: 500,
  maxCommonArea: 100_000,
  maxPricePerSqm: 100_000,
  maxBudget: 10_000_000_000,
} as const;

/** Un logement. `floor` vaut 0 pour le rez-de-chaussée. */
export const unitSchema = z.object({
  id: z.string().min(1).max(64),
  floor: z.number().int().min(0),
  typology: z.enum(TYPOLOGIES),
  /** Surface habitable, en m². */
  area: z.number().positive().max(LIMITS.maxUnitArea),
  /**
   * Type pour lequel la façade est dessinée, quand il diffère : un T2 transformé en T3 sans toucher
   * à ses fenêtres garde la façade d'un T2. Toujours accompagné d'un plan enregistré.
   */
  envelope: z.enum(TYPOLOGIES).optional(),
  /**
   * Surface prévue avant que le logement soit redessiné sur un plan importé. Sa surface vient alors
   * du relevé ; celle-ci garde sa place dans la maquette du bâtiment, et revient avec le plan de départ.
   */
  plannedArea: z.number().positive().max(LIMITS.maxUnitArea).optional(),
});

/**
 * Le programme de logements : la SOURCE DE VÉRITÉ de l'application.
 *
 * Tout le reste (chiffres du tableau de bord, maquette 3D, comparaisons) est
 * recalculé à partir de cet objet. Il est enregistré tel quel dans chaque
 * version du projet, ce qui rend l'historique et l'annulation fiables.
 */
export const programSchema = z
  .object({
    schemaVersion: z.literal(1),
    /** Nombre de niveaux, rez-de-chaussée compris. */
    floorCount: z.number().int().min(1).max(LIMITS.maxFloors),
    units: z.array(unitSchema).min(1).max(LIMITS.maxUnits),
    /** Données facultatives : `null` signifie « non renseigné », jamais zéro. */
    commonArea: z.number().positive().max(LIMITS.maxCommonArea).nullable(),
    pricePerSqm: z.number().positive().max(LIMITS.maxPricePerSqm).nullable(),
    budget: z.number().positive().max(LIMITS.maxBudget).nullable(),
    /**
     * Contrainte « conserver N logements au total ». Tant qu'elle est posée, le
     * moteur refuse les demandes qui changeraient ce nombre.
     * `default(null)` : les programmes enregistrés avant son ajout restent lisibles.
     */
    lockedTotalUnits: z.number().int().positive().nullable().default(null),
    /**
     * Intérieurs modifiés par l'utilisateur. Un logement absent de cette liste a le plan de
     * départ, recalculé à l'identique à chaque fois (`src/domain/interior`).
     */
    plans: z.array(savedPlanSchema).max(MAX_PLANS).default([]),
    /** Règles de conception et prix unitaires propres au projet (`src/domain/design`). */
    design: designSettingsSchema.default(DEFAULT_DESIGN),
    /** Les consignes à respecter, programme et urbanisme ensemble (`src/domain/requirements`). */
    requirements: requirementsSchema.default([]),
    /** Le terrain et la place des bâtiments (`src/domain/site`). `null` : non renseigné. */
    site: siteSchema.nullable().default(null),
  })
  .superRefine((program, ctx) => {
    const seen = new Set<string>();
    program.units.forEach((unit, index) => {
      if (unit.floor >= program.floorCount) {
        ctx.addIssue({
          code: "custom",
          path: ["units", index, "floor"],
          message: `Le logement est placé au niveau ${unit.floor}, qui n'existe pas dans le bâtiment.`,
        });
      }
      if (seen.has(unit.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["units", index, "id"],
          message: "Deux logements portent le même identifiant.",
        });
      }
      seen.add(unit.id);
    });
    const furnished = program.plans.flatMap((p) => p.unitIds);
    if (new Set(furnished).size !== furnished.length || furnished.some((id) => !seen.has(id))) {
      ctx.addIssue({ code: "custom", path: ["plans"], message: "Un plan ne correspond à aucun logement, ou un logement a deux plans." });
    }
  });

export type Unit = z.infer<typeof unitSchema>;
export type Program = z.infer<typeof programSchema>;
