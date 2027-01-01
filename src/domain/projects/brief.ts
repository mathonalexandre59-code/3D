import { z } from "zod";
import { COMMUNE_CODE } from "../market";
import { LIMITS, TYPOLOGIES, buildProgram, type ByTypology, type Program } from "../program";
import { requirementsSchema } from "../requirements/schema";
import { siteSchema } from "../site/schema";

const requiredNumber = "Indiquez un nombre.";
const count = z
  .number({ error: requiredNumber })
  .int("Indiquez un nombre entier.")
  .min(0, "Ce nombre ne peut pas être négatif.");
const unitArea = z
  .number({ error: requiredNumber })
  .positive("La surface doit être supérieure à 0.")
  .max(LIMITS.maxUnitArea, `La surface ne peut pas dépasser ${LIMITS.maxUnitArea} m².`);
const optionalAmount = (max: number) =>
  z
    .number({ error: requiredNumber })
    .positive("Indiquez une valeur supérieure à 0, ou laissez vide.")
    .max(max, "Cette valeur est trop élevée.")
    .nullable();

const perTypology = <S extends z.ZodType>(schema: S) =>
  z.object(
    Object.fromEntries(TYPOLOGIES.map((t) => [t, schema])) as ByTypology<S>,
  );

/** Le nom et la ville : saisis à la création, modifiables ensuite. */
export const projectDetailsSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Donnez un nom au projet.")
    .max(120, "Le nom est trop long (120 caractères maximum)."),
  city: z
    .string()
    .trim()
    .min(1, "Indiquez la ville.")
    .max(120, "Le nom de la ville est trop long (120 caractères maximum)."),
  /** Le code officiel, si la ville a été choisie dans la liste. */
  communeCode: z.string().regex(COMMUNE_CODE, "Choisissez la commune dans la liste.").nullable().default(null),
});
export type ProjectDetails = z.infer<typeof projectDetailsSchema>;
export const projectTextSchema = z.string().trim().max(4000, "Le brief est trop long (4 000 caractères maximum).");

/** Formulaire « Nouveau projet ». Vérifié dans le navigateur PUIS à nouveau sur le serveur. */
export const projectBriefSchema = projectDetailsSchema
  .extend({
    brief: projectTextSchema,
    floorCount: z
      .number({ error: requiredNumber })
      .int("Indiquez un nombre entier.")
      .min(1, "Il faut au moins un niveau.")
      .max(LIMITS.maxFloors, `${LIMITS.maxFloors} niveaux maximum.`),
    mix: perTypology(count),
    areas: perTypology(unitArea),
    commonArea: optionalAmount(LIMITS.maxCommonArea),
    pricePerSqm: optionalAmount(LIMITS.maxPricePerSqm),
    budget: optionalAmount(LIMITS.maxBudget),
    site: siteSchema.nullable().default(null),
    requirements: requirementsSchema.default([]),
    /** Vrai si le programme est à chercher : `mix` ne donne alors que la part de chaque typologie. */
    toStudy: z.boolean().default(false),
  })
  .superRefine((brief, ctx) => {
    const total = TYPOLOGIES.reduce((sum, t) => sum + brief.mix[t], 0);
    const report = (message: string) => ctx.addIssue({ code: "custom", path: ["mix"], message });
    if (brief.toStudy) {
      if (!brief.site) ctx.addIssue({ code: "custom", path: ["site"], message: "Indiquez la surface ou les dimensions du terrain." });
      if (total === 0) report("Indiquez la part d'au moins une typologie.");
      if (total > LIMITS.maxUnits) report("Indiquez des parts en pourcentage.");
      return;
    }
    if (total === 0) report("Ajoutez au moins un logement.");
    // Un nombre négatif est déjà signalé dans sa case.
    else if (total > 0 && total < brief.floorCount)
      report(`Il faut au moins un logement par niveau : ${total} pour ${brief.floorCount} niveaux.`);
    if (total > LIMITS.maxUnits) report(`${LIMITS.maxUnits} logements maximum par projet.`);
  });

export type ProjectBrief = z.infer<typeof projectBriefSchema>;

/** À étudier, le programme n'est qu'une base de calcul : cent logements répartis selon les parts données. */
export function programFromBrief(brief: ProjectBrief, createId?: () => string): Program {
  const { site, requirements } = brief;
  return { ...buildProgram(brief.toStudy ? { ...brief, floorCount: 1 } : brief, createId), site, requirements };
}

/** Associe chaque champ en erreur à son premier message : `{ "areas.T2": "…" }`. */
export function briefErrors(error: z.ZodError): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) errors[issue.path.join(".")] ??= issue.message;
  return errors;
}
