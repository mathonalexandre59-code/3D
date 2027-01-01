import { z } from "zod";
import { spokenRequestSchema, type ChangeRequest } from "../changes";
import { LIMITS, TYPOLOGIES } from "../program";

/** Longueur maximale d'un message, en caractères. Borne aussi le coût d'un appel à l'IA. */
export const MAX_MESSAGE_LENGTH = 1000;

/** Question dont la réponse est CALCULÉE par le moteur, jamais rédigée par l'IA. */
export const querySchema = z.object({
  topic: z.enum([
    "summary",
    "unit_count",
    "habitable_area",
    "average_area",
    "floors",
    "economics",
    "warnings",
    /** Le terrain : emprise, distances, places, espaces verts, soleil. */
    "site",
    /** Les consignes, et si elles sont respectées. */
    "requirements",
  ]),
  /** Restreint la question à un type ou à un niveau (0 = rez-de-chaussée). */
  typology: z.enum(TYPOLOGIES).nullable(),
  floor: z.number().int().min(0).max(LIMITS.maxFloors).nullable(),
});
export type Query = z.infer<typeof querySchema>;

/** Sujets de marché, traités avec les données publiques de la commune du projet. */
export const MARKET_TOPICS = ["overview", "program", "rents", "sales", "social", "households"] as const;
export type MarketTopic = (typeof MARKET_TOPICS)[number];

/** Sujets que l'application ne traite pas encore. Elle le dit au lieu d'improviser. */
export const UNSUPPORTED_TOPICS = [
  "single_unit",
  "regulation",
  "market",
  "documents",
  "building",
  "other",
] as const;
export type UnsupportedTopic = (typeof UNSUPPORTED_TOPICS)[number];

/** Ce que l'assistant a compris d'un message, qu'il ait utilisé l'IA ou non. */
export const interpretationSchema = z.union([
  z.object({
    kind: z.literal("change"),
    request: spokenRequestSchema,
    /** Choix fait pour préciser une demande vague, à montrer à l'utilisateur. */
    assumption: z.string().max(300).nullable(),
  }),
  z.object({ kind: z.literal("question"), queries: z.array(querySchema).min(1).max(5) }),
  z.object({
    kind: z.literal("clarify"),
    question: z.string().min(1).max(300),
    /** Demandes complètes que l'utilisateur peut choisir d'un clic. */
    suggestions: z.array(z.string().min(1).max(120)).max(3),
  }),
  z.object({
    kind: z.literal("history"),
    /** undo : annuler · redo : rétablir · restore : revenir à une version · list : lister. */
    action: z.enum(["undo", "redo", "restore", "compare", "list"]),
    /** restore : la version voulue. compare : une version (face à l'actuelle) ou deux ; vide = la dernière modification. */
    versions: z.array(z.number().int().min(1).max(99_999)).max(2),
  }),
  /** Créer un ou plusieurs scénarios à partir du programme affiché. */
  z.object({
    kind: z.literal("variants"),
    /** Nombre de pistes à chercher par le moteur, si `items` est vide. */
    count: z.number().int().min(1).max(4),
    /** Les variantes décrites par la demande. `request` vaut `null` pour une simple copie. */
    items: z.array(z.object({ title: z.string().max(60).nullable(), request: spokenRequestSchema.nullable() })).max(4),
  }),
  z.object({
    kind: z.literal("scenario"),
    /** open : afficher · compare : côte à côte · set_main : choisir le principal · manage : renommer ou supprimer. */
    action: z.enum(["open", "compare", "set_main", "manage"]),
    /** Les scénarios cités. Vide : tous pour une comparaison, sinon celui qui est affiché. */
    names: z.array(z.string().min(1).max(60)).max(8),
  }),
  /** L'intérieur du logement ouvert, en phrases simples que les règles gratuites exécutent. */
  z.object({
    kind: z.literal("interior"),
    steps: z.array(z.string().min(1).max(200)).min(1).max(8),
    /** Les choix faits pour préciser une demande vague, à montrer à l'utilisateur. */
    note: z.string().max(300).nullable(),
  }),
  /** Des logements désignés un par un, en phrases simples que les règles gratuites exécutent. */
  z.object({ kind: z.literal("units"), steps: z.array(z.string().min(1).max(200)).min(1).max(6) }),
  /** Le marché local. Les chiffres viennent des données publiques, jamais de l'IA. */
  z.object({
    kind: z.literal("market"),
    topics: z.array(z.enum(MARKET_TOPICS)).min(1).max(4),
    /** La ville citée dans la question. `null` : celle du projet. */
    place: z.string().max(80).nullable(),
  }),
  /** Le terrain et les consignes, en phrases simples que la lecture gratuite comprend. */
  z.object({
    kind: z.literal("brief"),
    lines: z.array(z.string().min(1).max(300)).min(1).max(12),
    /** Les choix faits pour préciser une demande vague, à montrer à l'utilisateur. */
    note: z.string().max(300).nullable(),
  }),
  z.object({ kind: z.literal("unsupported"), topic: z.enum(UNSUPPORTED_TOPICS) }),
]);
export type Interpretation = z.infer<typeof interpretationSchema>;
export type Clarify = Extract<Interpretation, { kind: "clarify" }>;
/**
 * Ce que les règles gratuites comprennent. Elles peuvent désigner un logement par son identifiant,
 * ce que l'IA ne fait jamais.
 */
export type Understood = Exclude<Interpretation, { kind: "change" }> | { kind: "change"; request: ChangeRequest; assumption: string | null };
export type VariantsRequest = Extract<Interpretation, { kind: "variants" }>;
export type ScenarioCommand = Extract<Interpretation, { kind: "scenario" }>;
export type InteriorSteps = Extract<Interpretation, { kind: "interior" }>;
export type UnitSteps = Extract<Interpretation, { kind: "units" }>;
export type BriefLines = Extract<Interpretation, { kind: "brief" }>;
export type MarketQuestion = Extract<Interpretation, { kind: "market" }>;
export type HistoryCommand = Extract<Interpretation, { kind: "history" }>;
