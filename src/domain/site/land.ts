import { z } from "zod";
import { pointSchema } from "./point";

/*
 * Ce que les services publics disent d'une parcelle : sa place sur la carte, ses voisins, et les
 * contraintes connues à cet endroit. Des FAITS relevés à une date, avec leur source : ils ne disent
 * pas ce qui est autorisé, et rien n'est vérifié à la place du service d'urbanisme.
 */
export const LAND_LIMITS = {
  parcels: 30,
  around: 90,
  constraints: 60,
  areas: 8,
  points: 60,
  existing: 40,
  /** Jusqu'où les voisins sont relevés autour du terrain, en mètres. */
  reach: 45,
} as const;

const ring = z.array(pointSchema).min(3).max(LAND_LIMITS.points);
const builtSchema = z.object({ outline: ring, /** `null` : hauteur inconnue. */ height: z.number().min(0).max(400).nullable() });
export type BuiltShape = z.infer<typeof builtSchema>;

export const CONSTRAINT_KINDS = ["zoning", "prescription", "information", "easement", "risk"] as const;
export type ConstraintKind = (typeof CONSTRAINT_KINDS)[number];

export const constraintSchema = z.object({
  id: z.string().min(1).max(80),
  kind: z.enum(CONSTRAINT_KINDS),
  /** « Zone UB », « Espace boisé classé », « Inondation ». */
  label: z.string().trim().min(1).max(200),
  detail: z.string().trim().max(600),
  /** Le nom court donné par le plan : « UB » pour une zone, « S0 » pour une règle de stationnement. */
  code: z.string().trim().max(60),
  /** Le document officiel, s'il est en ligne. */
  url: z.url({ protocol: /^https$/ }).max(600).nullable(),
  source: z.string().trim().min(1).max(200),
  /** Date du document ou de la donnée, quand elle est connue. */
  date: z.iso.date().nullable(),
  /** La partie du terrain concernée, en mètres. Vide : tout le terrain, ou aucun dessin disponible. */
  areas: z.array(ring).max(LAND_LIMITS.areas),
  /** Part du terrain concernée, de 0 à 1. `null` : non mesurée. */
  coverage: z.number().min(0).max(1).nullable(),
});
export type Constraint = z.infer<typeof constraintSchema>;

export const PARCEL_ID = /^[0-9][0-9AB][0-9]{3}[0-9]{3}[0-9A-Z]{2}[0-9]{4}$/;

export const landSchema = z.object({
  /** Le point de la carte où se trouve l'origine du plan. Le nord est alors en haut. */
  anchor: z.object({ lon: z.number().min(-180).max(180), lat: z.number().min(-85).max(85) }),
  parcels: z
    .array(z.object({ id: z.string().regex(PARCEL_ID), /** Contenance inscrite au cadastre, en m². */ area: z.number().min(0).max(10_000_000).nullable() }))
    .min(1)
    .max(LAND_LIMITS.parcels),
  address: z.string().trim().max(200),
  commune: z.object({ code: z.string().regex(/^[0-9][0-9AB][0-9]{3}$/), name: z.string().trim().max(100) }),
  /** Date de lecture des services publics. */
  readAt: z.iso.date(),
  around: z.object({
    parcels: z.array(ring).max(LAND_LIMITS.around),
    buildings: z.array(builtSchema).max(LAND_LIMITS.around),
  }),
  /** Ce qui est déjà construit sur le terrain. L'étude pose les nouveaux bâtiments sans en tenir compte. */
  existing: z.array(builtSchema).max(LAND_LIMITS.existing),
  /** Altitudes extrêmes relevées sur le terrain, en mètres. */
  altitudes: z.object({ low: z.number(), high: z.number() }).nullable(),
  constraints: z.array(constraintSchema).max(LAND_LIMITS.constraints),
  /** Ce qui n'a pas pu être lu : à dire, jamais à deviner. */
  missing: z.array(z.string().max(200)).max(12),
});
export type Land = z.infer<typeof landSchema>;

/** Une partie du terrain où l'on ne construit pas : ni bâtiment, ni stationnement. */
export const keepOutSchema = z.object({
  id: z.string().min(1).max(80),
  label: z.string().trim().min(1).max(120),
  outline: ring,
});
export type KeepOut = z.infer<typeof keepOutSchema>;
export const MAX_KEEP_OUTS = 12;

/** « AB 123 », ou « 012 AB 123 » quand la commune en a absorbé une autre. */
export function parcelName(id: string): string {
  const [prefix, section, number] = [id.slice(5, 8), id.slice(8, 10), id.slice(10)];
  return [prefix === "000" ? "" : prefix, section.replace(/^0/, ""), String(Number(number))].filter(Boolean).join(" ");
}
