"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MAX_MESSAGE_LENGTH, parseEntries, recentEntries, type Entry, type Interpretation } from "@/domain/assistant";
import { aiConfig } from "../ai/config";
import { interpretWithAi, type AiFailure } from "../ai/interpret";
import { usageStore } from "../ai/usage";
import { requireSession } from "../auth/session";
import { projectRepository } from "../projects";

const messageSchema = z.object({
  projectId: z.uuid(),
  scenarioId: z.uuid(),
  text: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
  /** Les derniers échanges seulement : de quoi comprendre « plutôt 3 ». */
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().min(1).max(MAX_MESSAGE_LENGTH) }))
    .max(4),
});

export type InterpretResult =
  | { ok: true; interpretation: Interpretation }
  | { ok: false; reason: AiFailure | "not_configured" };

/**
 * Fait interpréter par l'IA un message que les règles gratuites n'ont pas compris.
 * Ne modifie rien : le résultat est une proposition que l'utilisateur validera.
 */
export async function interpretMessage(input: z.input<typeof messageSchema>): Promise<InterpretResult> {
  await requireSession();
  const parsed = messageSchema.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "unusable_answer" };
  const config = aiConfig();
  if (!config) return { ok: false, reason: "not_configured" };
  const { projectId, scenarioId, text, history } = parsed.data;
  try {
    const scenarios = await (await projectRepository()).scenarios(projectId);
    const active = scenarios.find((s) => s.id === scenarioId);
    if (!active) return { ok: false, reason: "forbidden" };
    return await interpretWithAi(
      { config, usage: await usageStore() },
      {
        projectId,
        program: active.revision.program,
        scenarios: scenarios.map(({ id, name, isMain }) => ({ name, isMain, isActive: id === scenarioId })),
        text,
        history,
      },
    );
  } catch (error) {
    console.error("[ia] interprétation impossible :", error);
    return { ok: false, reason: "unavailable" };
  }
}

/** Conserve la conversation. Renvoie faux si elle n'a pas pu être enregistrée. */
export async function saveConversation(projectId: string, entries: Entry[]): Promise<boolean> {
  await requireSession();
  if (!z.uuid().safeParse(projectId).success) return false;
  try {
    await (await projectRepository()).saveConversation(projectId, recentEntries(parseEntries(entries)));
    // Sans cela, le bouton « Précédent » du navigateur réafficherait l'ancienne conversation.
    revalidatePath(`/projets/${projectId}`);
    return true;
  } catch (error) {
    console.error("[assistant] conversation non enregistrée :", error);
    return false;
  }
}
