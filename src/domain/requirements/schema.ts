import { z } from "zod";
import { TYPOLOGIES } from "../program/typology";

/*
 * Les consignes d'un projet : ce que l'on s'est fixé au départ (brief, règlement, document importé,
 * décision du maître d'ouvrage) et que chaque modification doit ensuite respecter.
 *
 * Une seule liste pour le programme et pour l'urbanisme : un seul contrôle, un seul écran, et le
 * terrain ne porte que des faits. Elle est enregistrée dans le programme, donc dans chaque version :
 * on sait toujours avec quelles consignes un scénario a été étudié.
 *
 * Aucune consigne n'est inventée. Une valeur de travail proposée par l'application porte la source
 * « assumption », est présentée comme telle, et ne bloque jamais rien.
 */

/** Ce qui se mesure. `family` range la liste ; `unit` dit comment l'écrire. */
export const SUBJECTS = {
  units: { family: "program", label: "Nombre de logements", unit: "count", max: 600, whole: true },
  typology_units: { family: "program", label: "Nombre de {type}", unit: "count", max: 600, whole: true, byType: true },
  typology_share: { family: "program", label: "Part de {type}", unit: "percent", max: 100, byType: true },
  typology_area: { family: "program", label: "Surface des {type}", unit: "area", max: 500, byType: true },
  habitable_area: { family: "program", label: "Surface habitable totale", unit: "area", max: 300_000 },
  floors: { family: "planning", label: "Nombre de niveaux", unit: "floors", max: 30, whole: true },
  height: { family: "planning", label: "Hauteur des bâtiments", unit: "meters", max: 150 },
  footprint_share: { family: "planning", label: "Emprise au sol", unit: "percent", max: 100, site: true },
  footprint_area: { family: "planning", label: "Emprise au sol", unit: "area", max: 100_000, site: true },
  green_share: { family: "planning", label: "Espaces verts", unit: "percent", max: 100, site: true },
  street_setback: { family: "planning", label: "Retrait par rapport à la rue", unit: "meters", max: 100, site: true },
  boundary_setback: { family: "planning", label: "Retrait par rapport aux limites", unit: "meters", max: 100, site: true },
  /** « H/2 » : la distance à la limite, rapportée à la hauteur du bâtiment. */
  boundary_height: { family: "planning", label: "Retrait selon la hauteur", unit: "ratio", max: 5, site: true },
  building_gap: { family: "planning", label: "Distance entre bâtiments", unit: "meters", max: 100, site: true },
  parking_per_unit: { family: "planning", label: "Places de stationnement par logement", unit: "ratio", max: 5, site: true },
  parking_spaces: { family: "planning", label: "Places de stationnement", unit: "count", max: 3000, whole: true, site: true },
  /** Une consigne que l'application ne sait pas mesurer : elle reste affichée, à vérifier par l'utilisateur. */
  note: { family: "note", label: "À vérifier par vous", unit: "count", max: 0 },
} as const satisfies Record<string, SubjectInfo>;

interface SubjectInfo {
  family: "program" | "planning" | "note";
  label: string;
  unit: "count" | "percent" | "area" | "meters" | "floors" | "ratio";
  max: number;
  whole?: boolean;
  /** Porte sur une typologie. */
  byType?: boolean;
  /** Ne se mesure que sur un terrain renseigné. */
  site?: boolean;
}

export type Subject = keyof typeof SUBJECTS;
export const SUBJECT_NAMES = Object.keys(SUBJECTS) as [Subject, ...Subject[]];
export const subjectInfo = (subject: Subject): SubjectInfo => SUBJECTS[subject];

/** D'où vient une information : on doit toujours pouvoir remonter au texte de départ. */
export const sourceSchema = z.object({
  /** user : saisie · brief : texte de départ · document : fichier importé · chat : conversation · assumption : valeur de travail. */
  kind: z.enum(["user", "brief", "document", "chat", "assumption"]),
  /** « PLU de Lille, zone UB », ou le nom du document. */
  label: z.string().trim().max(200).default(""),
  /** La phrase dont la consigne a été tirée. */
  quote: z.string().trim().max(400).default(""),
  page: z.number().int().min(1).max(5000).nullable().default(null),
  /** Date de validité du texte, au format AAAA-MM-JJ. */
  date: z.iso.date().nullable().default(null),
});
export type Source = z.infer<typeof sourceSchema>;

/** required : une modification qui l'enfreint est refusée · wish : l'écart est signalé. */
export const REQUIREMENT_LEVELS = ["required", "wish"] as const;
export type RequirementLevel = (typeof REQUIREMENT_LEVELS)[number];

export const requirementSchema = z
  .object({
    id: z.string().min(1).max(64),
    subject: z.enum(SUBJECT_NAMES),
    typology: z.enum(TYPOLOGIES).nullable().default(null),
    min: z.number().min(0).max(1_000_000).nullable().default(null),
    max: z.number().min(0).max(1_000_000).nullable().default(null),
    /** Le texte d'une consigne libre. */
    text: z.string().trim().max(400).default(""),
    level: z.enum(REQUIREMENT_LEVELS),
    source: sourceSchema,
  })
  .superRefine((r, ctx) => {
    const problem = requirementProblem(r);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });
export type Requirement = z.infer<typeof requirementSchema>;

/** Ce qui empêche d'enregistrer une consigne, en clair, ou `null`. */
export function requirementProblem({ subject, typology, min, max, text }: Pick<Requirement, "subject" | "typology" | "min" | "max" | "text">): string | null {
  const info = subjectInfo(subject);
  if (subject === "note") return text === "" ? "Écrivez la consigne." : null;
  if (Boolean(info.byType) !== (typology !== null)) return "Choisissez le type de logement.";
  if (min === null && max === null) return "Indiquez un minimum, un maximum, ou les deux.";
  if (min !== null && max !== null && min > max) return "Le minimum dépasse le maximum.";
  const values = [min, max].filter((v) => v !== null);
  if (values.some((v) => v < 0)) return "Cette valeur ne peut pas être négative.";
  if (values.some((v) => v > info.max)) return "Cette valeur est trop élevée.";
  if (info.whole && values.some((v) => !Number.isInteger(v))) return "Indiquez un nombre entier.";
  return null;
}

/** Au-delà, la liste n'est plus lisible. */
export const MAX_REQUIREMENTS = 60;
export const requirementsSchema = z
  .array(requirementSchema)
  .max(MAX_REQUIREMENTS)
  .refine((list) => new Set(list.map((r) => r.id)).size === list.length, "Deux consignes portent le même identifiant.");

/** Toujours vérifiée dès qu'un terrain est renseigné : on ne construit pas chez le voisin. */
export const INSIDE: Requirement = {
  id: "inside",
  subject: "note",
  typology: null,
  min: null,
  max: null,
  text: "Bâtiments entièrement sur le terrain",
  level: "required",
  source: { kind: "user", label: "Règle de l'application", quote: "", page: null, date: null },
};

/** Vérifiée dès qu'une partie du terrain est réservée : espace boisé, servitude, zone inondable… */
export const KEEP_OUT: Requirement = {
  ...INSIDE,
  id: "keep-out",
  text: "Rien sur les zones à ne pas construire",
};
/** Les règles de l'application, qui ne se modifient pas dans la liste des consignes. */
export const isBuiltIn = ({ id }: Pick<Requirement, "id">) => id === INSIDE.id || id === KEEP_OUT.id;

/** Une seule consigne mesurable par sujet : deux maximums pour la même chose se contrediraient. */
export const requirementKey = ({ subject, typology, id }: Pick<Requirement, "subject" | "typology" | "id">) =>
  subject === "note" ? `note-${id}` : `${subject}-${typology ?? ""}`;

/** Ajoute des consignes ; une nouvelle remplace celle qui porte sur le même sujet. */
export function mergeRequirements(existing: readonly Requirement[], added: readonly Requirement[]): Requirement[] {
  const result = [...existing];
  for (const requirement of added) {
    const key = requirementKey(requirement);
    const index = result.findIndex((r) => requirementKey(r) === key);
    if (index >= 0) result[index] = { ...requirement, id: result[index].id };
    else if (!(requirement.subject === "note" && result.some((r) => r.subject === "note" && r.text === requirement.text))) result.push(requirement);
  }
  return result;
}

/** La consigne chiffrée sur un sujet, s'il y en a une. */
export const findRequirement = (list: readonly Requirement[], subject: Subject) => list.find((r) => r.subject === subject) ?? null;
