import { z } from "zod";
import { changeRequestSchema } from "../changes";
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
  ]),
  /** Restreint la question à un type ou à un niveau (0 = rez-de-chaussée). */
  typology: z.enum(TYPOLOGIES).nullable(),
  floor: z.number().int().min(0).max(LIMITS.maxFloors).nullable(),
});
export type Query = z.infer<typeof querySchema>;

/** Sujets que l'application ne traite pas encore. Elle le dit au lieu d'improviser. */
export const UNSUPPORTED_TOPICS = [
  "variants",
  "single_unit",
  "regulation",
  "market",
  "documents",
  "other",
] as const;
export type UnsupportedTopic = (typeof UNSUPPORTED_TOPICS)[number];

/** Ce que l'assistant a compris d'un message, qu'il ait utilisé l'IA ou non. */
export const interpretationSchema = z.union([
  z.object({
    kind: z.literal("change"),
    request: changeRequestSchema,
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
  z.object({ kind: z.literal("unsupported"), topic: z.enum(UNSUPPORTED_TOPICS) }),
]);
export type Interpretation = z.infer<typeof interpretationSchema>;
export type HistoryCommand = Extract<Interpretation, { kind: "history" }>;
