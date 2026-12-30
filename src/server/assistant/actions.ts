"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MAX_MESSAGE_LENGTH, type Interpretation } from "@/domain/assistant";
import { applyChange, changeRequestSchema, describeChange, type ChangeRequest } from "@/domain/changes";
import type { ProgramRevision } from "@/domain/projects";
import { aiConfig } from "../ai/config";
import { interpretWithAi, type AiFailure } from "../ai/interpret";
import { usageStore } from "../ai/usage";
import { requireSession } from "../auth/session";
import { ReadOnlyStorageError, projectRepository } from "../projects";

const messageSchema = z.object({
  projectId: z.uuid(),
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
  const { projectId, text, history } = parsed.data;
  try {
    const project = await (await projectRepository()).get(projectId);
    if (!project) return { ok: false, reason: "forbidden" };
    const { program } = project.mainScenario.revision;
    return await interpretWithAi({ config, usage: await usageStore() }, { projectId, program, text, history });
  } catch (error) {
    console.error("[ia] interprétation impossible :", error);
    return { ok: false, reason: "unavailable" };
  }
}

const acceptSchema = z.object({
  projectId: z.uuid(),
  baseRevisionId: z.uuid(),
  request: changeRequestSchema,
  prompt: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH),
});

export type AcceptResult =
  | { status: "saved"; revision: ProgramRevision }
  /** Le programme a changé entre-temps : `revision` est la version à jour. */
  | { status: "conflict"; revision: ProgramRevision }
  | { status: "error"; message: string };

/**
 * Enregistre une modification validée par l'utilisateur.
 *
 * Le navigateur n'envoie que l'INSTRUCTION, jamais le programme obtenu : le serveur
 * refait le calcul à partir de la version enregistrée.
 */
export async function acceptChange(input: {
  projectId: string;
  baseRevisionId: string;
  request: ChangeRequest;
  prompt: string;
}): Promise<AcceptResult> {
  await requireSession();
  const parsed = acceptSchema.safeParse(input);
  if (!parsed.success) return { status: "error", message: "Cette demande n'est pas valide." };
  const { projectId, baseRevisionId, request, prompt } = parsed.data;
  try {
    const repository = await projectRepository();
    const project = await repository.get(projectId);
    if (!project) return { status: "error", message: "Ce projet n'existe plus ou vous n'y avez pas accès." };
    const { id: scenarioId, revision } = project.mainScenario;
    if (revision.id !== baseRevisionId) return { status: "conflict", revision };

    const result = applyChange(revision.program, request);
    if (!result.ok) return { status: "error", message: result.message };
    const saved = await repository.addRevision(projectId, scenarioId, {
      baseRevisionId,
      summary: describeChange(revision.program, result.program),
      prompt,
      program: result.program,
    });
    if (saved.status === "conflict") {
      const latest = await repository.get(projectId);
      return latest
        ? { status: "conflict", revision: latest.mainScenario.revision }
        : { status: "error", message: "Ce projet n'existe plus." };
    }
    if (saved.status === "forbidden") {
      return { status: "error", message: "Votre accès permet de consulter ce projet, pas de le modifier." };
    }
    revalidatePath("/");
    return saved;
  } catch (error) {
    if (error instanceof ReadOnlyStorageError) return { status: "error", message: error.message };
    console.error("[assistant] enregistrement impossible :", error);
    return { status: "error", message: "L'enregistrement a échoué. Rien n'a été modifié : réessayez." };
  }
}
