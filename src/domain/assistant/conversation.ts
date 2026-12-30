import { z } from "zod";
import type { RevisionInfo } from "../projects";
import { MAX_MESSAGE_LENGTH } from "./interpretation";
import { proposalSchema } from "./proposal";
import { comparisonTableSchema } from "./reply";

const id = z.number().int().min(0);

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
  z.object({
    id,
    kind: z.literal("proposal"),
    proposal: proposalSchema,
    /** La demande d'origine, et la version du programme sur laquelle elle a été calculée. */
    prompt: z.string().max(MAX_MESSAGE_LENGTH),
    baseRevisionId: z.uuid(),
    status: z.enum(["pending", "accepted", "refused", "replaced"]),
    /** La version devenue courante, si la proposition a été acceptée. */
    saved: z.object({ id: z.uuid(), number: z.number().int() }).nullable(),
    byAi: z.boolean(),
  }),
]);
export type Entry = z.infer<typeof entrySchema>;
export type ProposalEntry = Extract<Entry, { kind: "proposal" }>;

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
 * avoir été enregistrée sans que la conversation l'ait noté. L'historique fait foi.
 */
export function reconcileEntries(entries: Entry[], history: readonly RevisionInfo[]): Entry[] {
  return entries.map((entry) => {
    if (entry.kind !== "proposal" || entry.status !== "pending") return entry;
    const saved = history.find((r) => r.parentId === entry.baseRevisionId && r.prompt === entry.prompt);
    return saved ? { ...entry, status: "accepted", saved: { id: saved.id, number: saved.number } } : entry;
  });
}
