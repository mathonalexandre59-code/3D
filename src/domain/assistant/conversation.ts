import { z } from "zod";
import type { RevisionInfo, Scenario } from "../projects";
import { MAX_MESSAGE_LENGTH } from "./interpretation";
import { proposalSchema } from "./proposal";
import { comparisonTableSchema, variantItemSchema } from "./reply";

const id = z.number().int().min(0);

/** Commun à tout ce qui attend une validation. */
const decision = {
  id,
  /** La demande d'origine, le scénario et la version sur lesquels elle a été calculée. */
  prompt: z.string().max(MAX_MESSAGE_LENGTH),
  scenarioId: z.uuid().nullable().default(null),
  baseRevisionId: z.uuid(),
  /** `replaced` : une autre demande a pris sa place. `revised` : la suite l'a corrigée ou complétée. */
  status: z.enum(["pending", "accepted", "refused", "replaced", "revised"]),
  byAi: z.boolean(),
};

/** Un élément de la conversation, tel qu'il est affiché et enregistré. */
const entrySchema = z.discriminatedUnion("kind", [
  z.object({ id, kind: z.literal("user"), text: z.string().max(MAX_MESSAGE_LENGTH) }),
  z.object({
    id,
    kind: z.literal("message"),
    text: z.string().max(10_000),
    suggestions: z.array(z.string().max(200)).max(5),
    table: comparisonTableSchema.nullable(),
    byAi: z.boolean(),
  }),
  // Une demande exécutée dans un logement ouvert : le brouillon a déjà changé, et le geste s'annule.
  z.object({
    id,
    kind: z.literal("edit"),
    key: z.uuid(),
    /** Le numéro du logement, tel qu'il était alors. */
    unit: z.string().max(20),
    text: z.string().max(10_000),
    /** Les pièces dont la surface change, en m². */
    rows: z.array(z.object({ label: z.string().max(200), before: z.number().nullable(), after: z.number().nullable() })).max(30),
    /** Ce que le contrôle du plan signale de nouveau. */
    alerts: z.array(z.string().max(500)).max(10),
    /** Vrai si seuls les sols ou les murs changent : cela se voit mieux en 3D. */
    finishes: z.boolean(),
    suggestions: z.array(z.string().max(200)).max(5),
    /** draft : sur le plan, pas encore enregistré · undone : annulé · lost : abandonné avec le brouillon. */
    status: z.enum(["draft", "saved", "undone", "lost"]),
    byAi: z.boolean(),
  }),
  z.object({
    ...decision,
    kind: z.literal("proposal"),
    proposal: proposalSchema,
    /** La version devenue courante, si la proposition a été acceptée. */
    saved: z.object({ id: z.uuid(), number: z.number().int() }).nullable(),
    /** Le scénario créé, si la proposition a été gardée à part. */
    savedAs: z.string().max(60).nullable().default(null),
  }),
  z.object({
    ...decision,
    kind: z.literal("variants"),
    items: z.array(variantItemSchema).min(1).max(4),
    notes: z.array(z.string().max(500)).max(10),
    /** Les scénarios réellement créés, d'après leur identifiant. */
    created: z.array(z.uuid()).max(4),
    /** La variante appliquée au scénario de départ, au lieu d'en créer un nouveau. */
    applied: z.uuid().nullable().default(null),
  }),
]);
export type Entry = z.infer<typeof entrySchema>;
export type ProposalEntry = Extract<Entry, { kind: "proposal" }>;
export type EditEntry = Extract<Entry, { kind: "edit" }>;
export type VariantsEntry = Extract<Entry, { kind: "variants" }>;
/** Ce que l'utilisateur doit encore accepter ou refuser. */
export type DecisionEntry = ProposalEntry | VariantsEntry;
export const isDecision = (entry: Entry): entry is DecisionEntry => entry.kind === "proposal" || entry.kind === "variants";

/** Relit une conversation. Un élément illisible est ignoré : il ne doit pas bloquer le projet. */
export function parseEntries(value: unknown): Entry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => entrySchema.safeParse(item).data ?? []);
}

const MAX_ENTRIES = 60;
/** En octets. La base refuse au-delà de 300 000, espaces de mise en forme compris. */
const MAX_SIZE = 200_000;
const sizeOf = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/** Garde les échanges les plus récents, dans la limite de ce que la base accepte. */
export function recentEntries(entries: Entry[]): Entry[] {
  let kept = entries.slice(-MAX_ENTRIES);
  while (kept.length > 1 && sizeOf(kept) > MAX_SIZE) kept = kept.slice(1);
  return kept;
}

/**
 * À la réouverture : une proposition acceptée juste avant la fermeture de la page peut
 * avoir été enregistrée sans que la conversation l'ait noté. Ce qui est enregistré fait foi.
 */
export function reconcileEntries(
  entries: Entry[],
  history: readonly RevisionInfo[],
  scenarios: readonly Pick<Scenario, "id">[] = [],
): Entry[] {
  return entries.map((entry) => {
    // Un plan non enregistré ne survit pas à la fermeture de la page.
    if (entry.kind === "edit" && entry.status === "draft") return { ...entry, status: "lost" };
    if (!isDecision(entry) || entry.status !== "pending") return entry;
    if (entry.kind === "variants") {
      const created = entry.items.map((item) => item.id).filter((id) => scenarios.some((s) => s.id === id));
      return created.length > 0 ? { ...entry, status: "accepted", created } : entry;
    }
    const saved = history.find((r) => r.parentId === entry.baseRevisionId && r.prompt === entry.prompt);
    return saved ? { ...entry, status: "accepted", saved: { id: saved.id, number: saved.number } } : entry;
  });
}
