import { analyse, planChanges } from "../design";
import { roomsOf, type Interior } from "../interior";
import type { EditEntry } from "./conversation";
import type { InteriorReply, OpenUnit } from "./local-interior";

/** Ce que l'on écrit dans la conversation quand une demande a changé le plan : ses effets mesurés. */
export function describeEdit(
  open: OpenUnit,
  reply: Pick<Extract<InteriorReply, { kind: "edit" }>, "plan" | "text" | "base" | "suggestions">,
): Pick<EditEntry, "unit" | "text" | "rows" | "alerts" | "finishes" | "suggestions"> {
  const { shell, design, saved } = open;
  const before = { shell, plan: reply.base ?? open.plan };
  const after = { shell, plan: reply.plan };
  const changes = planChanges(before, after);
  const check = (plan: Interior) => analyse({ shell, plan }, design, saved).filter((f) => f.level !== "info").map((f) => f.message);
  const known = new Set(check(before.plan));
  return {
    unit: shell.label,
    text: reply.text,
    rows: changes.resized.slice(0, 30).map(({ label, before, after }) => ({ label, before, after })),
    alerts: check(reply.plan).filter((message) => !known.has(message)).slice(0, 3),
    finishes: changes.refinishedIds.length > 0 && changes.walls.length + changes.doorIds.length + changes.itemIds.length === 0,
    suggestions: (reply.suggestions ?? []).slice(0, 5),
  };
}

/** Le logement après une demande : ce que la suivante pourra reprendre. */
export const afterEdit = (open: OpenUnit, reply: Extract<InteriorReply, { kind: "edit" }>): OpenUnit => ({
  ...open,
  plan: reply.plan,
  rooms: roomsOf(reply.plan, open.shell),
  subject: reply.about === undefined ? open.subject : reply.about,
  again: reply.again ?? null,
  before: reply.base ?? open.plan,
});
