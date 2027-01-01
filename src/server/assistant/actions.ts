"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MAX_MESSAGE_LENGTH, MAX_UNIT_DESCRIPTION, parseEntries, recentEntries, type Entry, type Interpretation } from "@/domain/assistant";
import { aiConfig } from "../ai/config";
import { interpretWithAi, type AiFailure } from "../ai/interpret";
import { runAiTest, type AiTestResult } from "../ai/self-test";
import { usageStore } from "../ai/usage";
import { requireSession } from "../auth/session";
import { projectRepository } from "../projects";

const messageSchema = z.object({
  projectId: z.uuid(),
  scenarioId: z.uuid(),
  text: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
  /** Le logement ouvert à l'écran, brouillon compris : seul le navigateur le connaît. */
  openUnit: z.string().min(1).max(MAX_UNIT_DESCRIPTION).nullable(),
  /** Ce qui est choisi sur la maquette : « ce logement », « cet étage ». Décrit par le serveur. */
  pointed: z.object({ unitId: z.string().max(100).nullable(), floor: z.number().int().min(0).max(100).nullable() }).default({ unitId: null, floor: null }),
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
  const { projectId, scenarioId, openUnit, pointed, text, history } = parsed.data;
  try {
    const scenarios = await (await projectRepository()).scenarios(projectId);
    const active = scenarios.find((s) => s.id === scenarioId);
    if (!active) return { ok: false, reason: "forbidden" };
    const result = await interpretWithAi(
      { config, usage: await usageStore() },
      {
        projectId,
        program: active.revision.program,
        scenarios: scenarios.map(({ id, name, isMain }) => ({ name, isMain, isActive: id === scenarioId })),
        openUnit,
        pointed,
        text,
        history,
      },
    );
    return result.ok ? { ok: true, interpretation: result.interpretation } : { ok: false, reason: result.reason };
  } catch (error) {
    console.error("[ia] interprétation impossible :", error);
    return { ok: false, reason: "unavailable" };
  }
}

/** « Tester l'IA » : quelques vraies demandes, pour vérifier la clé, la qualité et le coût. */
export async function testAi(): Promise<AiTestResult | { ok: false; reason: "not_configured" | "no_project" }> {
  await requireSession();
  const config = aiConfig();
  if (!config) return { ok: false, reason: "not_configured" };
  try {
    const usage = await usageStore();
    // La dépense est rattachée à un projet que l'utilisateur peut modifier.
    for (const { id } of (await (await projectRepository()).list()).slice(0, 5)) {
      if (!(await usage.status(id)).allowed) continue;
      const result = await runAiTest({ config, usage }, id);
      revalidatePath("/parametres");
      return result;
    }
    return { ok: false, reason: "no_project" };
  } catch (error) {
    console.error("[ia] test impossible :", error);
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
