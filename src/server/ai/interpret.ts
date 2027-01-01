import "server-only";
import { z } from "zod";
import { interpretationSchema, type Interpretation, type KnownScenario, type Pointed } from "@/domain/assistant";
import type { Program } from "@/domain/program";
import { MAX_CALLS_PER_MINUTE, type AiConfig } from "./config";
import { OpenAiError, askOpenAi, type Message, type Usage } from "./openai";
import { INSTRUCTIONS, describeSituation } from "./prompt";
import type { UsageStore } from "./usage";

export type AiFailure = "forbidden" | "budget" | "rate" | "access" | "quota" | "unavailable" | "unusable_answer";
/** `usage` : ce que la réponse a coûté. `detail` : le refus d'OpenAI, pour le dépannage. */
export type AiResult = { ok: true; interpretation: Interpretation; usage: Usage } | { ok: false; reason: AiFailure; detail?: string };

/** La racine d'un schéma strict doit être un objet, d'où cette enveloppe. */
const answerSchema = z.object({ interpretation: interpretationSchema });

/**
 * Fait interpréter un message par l'IA, après contrôle des droits et du budget.
 * Chaque appel facturé est enregistré, même si la réponse est inutilisable.
 */
export async function interpretWithAi(
  { config, usage }: { config: AiConfig; usage: UsageStore },
  { projectId, program, scenarios, openUnit, pointed, text, history }: {
    projectId: string;
    /** Le programme du scénario affiché. */
    program: Program;
    scenarios?: readonly KnownScenario[];
    /** Le logement ouvert, décrit par `describeOpenUnit`. */
    openUnit?: string | null;
    /** Le logement choisi et le niveau affiché. */
    pointed?: Pick<Pointed, "unitId" | "floor">;
    text: string;
    history: Message[];
  },
): Promise<AiResult> {
  const status = await usage.status(projectId);
  if (!status.allowed) return { ok: false, reason: "forbidden" };
  if (status.monthCostUsd >= config.monthlyBudgetUsd) return { ok: false, reason: "budget" };
  if (status.recentCalls >= MAX_CALLS_PER_MINUTE) return { ok: false, reason: "rate" };

  try {
    const answer = await askOpenAi(config, {
      name: "interpretation",
      schema: answerSchema,
      instructions: INSTRUCTIONS,
      messages: [
        ...history,
        { role: "user", content: `${describeSituation(program, scenarios, openUnit, pointed)}\n\nMessage de l'utilisateur :\n${text}` },
      ],
    });
    await usage.record(projectId, answer.usage);
    return { ok: true, interpretation: answer.value.interpretation, usage: answer.usage };
  } catch (error) {
    if (!(error instanceof OpenAiError)) throw error;
    console.error(`[ia] ${error.message}`);
    if (error.usage) await usage.record(projectId, error.usage);
    return { ok: false, reason: error.reason, detail: error.message };
  }
}
