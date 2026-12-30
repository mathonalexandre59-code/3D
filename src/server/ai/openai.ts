import "server-only";
import { z } from "zod";
import type { AiConfig } from "./config";

/**
 * Le modèle de texte le moins cher d'OpenAI : il suffit pour traduire une phrase en instruction.
 * Son prédécesseur `gpt-5-nano`, moins cher encore, est arrêté depuis le 11/12/2026.
 */
export const MODEL = "gpt-6-luna";

/**
 * Prix en dollars par million de jetons (un jeton ≈ trois quarts de mot).
 * Relevé le 30/12/2026 : https://developers.openai.com/api/docs/pricing
 * À mettre à jour en même temps que MODEL : le plafond de dépense en dépend.
 */
const PRICE_USD = { input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5 };

const TIMEOUT_MS = 25_000;
/** Borne le coût d'un appel, raisonnement du modèle compris. */
const MAX_OUTPUT_TOKENS = 2_000;

export interface Usage {
  model: string;
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  costUsd: number;
}

/** Échec d'un appel. `usage` est renseigné si OpenAI a facturé malgré tout. */
export class OpenAiError extends Error {
  constructor(
    /** access : clé refusée, ou modèle fermé à ce compte · quota : crédit ou plafond atteint. */
    readonly reason: "access" | "quota" | "unavailable" | "unusable_answer",
    message: string,
    readonly usage: Usage | null = null,
  ) {
    super(message);
    this.name = "OpenAiError";
  }
}

const responseSchema = z.object({
  status: z.string(),
  output: z.array(
    z.object({
      type: z.string(),
      content: z
        .array(z.object({ type: z.string(), text: z.string().optional(), refusal: z.string().optional() }))
        .optional(),
    }),
  ),
  usage: z.object({
    input_tokens: z.number(),
    input_tokens_details: z
      .object({ cached_tokens: z.number().default(0), cache_write_tokens: z.number().default(0) })
      .default({ cached_tokens: 0, cache_write_tokens: 0 }),
    output_tokens: z.number(),
  }),
});

function toUsage({ input_tokens, input_tokens_details: details, output_tokens }: z.infer<typeof responseSchema>["usage"]): Usage {
  const { cached_tokens: cached, cache_write_tokens: written } = details;
  const cost =
    (input_tokens - cached - written) * PRICE_USD.input +
    cached * PRICE_USD.cachedInput +
    written * PRICE_USD.cacheWrite +
    output_tokens * PRICE_USD.output;
  return {
    model: MODEL,
    inputTokens: input_tokens,
    cachedInputTokens: cached,
    outputTokens: output_tokens,
    costUsd: cost / 1_000_000,
  };
}

/**
 * Bornes que les « Structured Outputs » d'OpenAI n'acceptent pas toutes. On les
 * retire du schéma envoyé ; la réponse est de toute façon revérifiée avec zod.
 */
const UNSUPPORTED_KEYWORDS = new Set([
  "$schema", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "minItems", "maxItems",
]);

export function strictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const clean = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(clean);
    if (typeof value !== "object" || value === null) return value;
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !UNSUPPORTED_KEYWORDS.has(key))
        .map(([key, inner]) => [key, clean(inner)]),
    );
  };
  return clean(z.toJSONSchema(schema)) as Record<string, unknown>;
}

export interface Message {
  role: "user" | "assistant";
  content: string;
}

/** Pose une question à OpenAI et exige une réponse conforme au schéma donné. */
export async function askOpenAi<T>(
  config: Pick<AiConfig, "apiKey" | "baseUrl">,
  { name, schema, instructions, messages }: { name: string; schema: z.ZodType<T>; instructions: string; messages: Message[] },
): Promise<{ value: T; usage: Usage }> {
  let response: Response;
  let body: unknown;
  try {
    response = await fetch(`${config.baseUrl}/responses`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        model: MODEL,
        // Les consignes ne changent jamais : OpenAI les garde 30 minutes en mémoire et les relit
        // dix fois moins cher. La suite, toujours différente, n'est pas mise en mémoire :
        // l'écrire serait facturé 25 % de plus, pour rien.
        prompt_cache_options: { mode: "explicit" },
        input: [
          {
            role: "developer",
            content: [{ type: "input_text", text: instructions, prompt_cache_breakpoint: { mode: "explicit" } }],
          },
          ...messages,
        ],
        // Le raisonnement est facturé : le minimum utile pour une traduction.
        reasoning: { effort: "low" },
        max_output_tokens: MAX_OUTPUT_TOKENS,
        text: { format: { type: "json_schema", name, strict: true, schema: strictJsonSchema(schema) } },
        // OpenAI ne conserve pas l'échange dans son historique de réponses.
        store: false,
      }),
    });
    body = await response.json();
  } catch (error) {
    throw new OpenAiError("unavailable", `OpenAI ne répond pas : ${error instanceof Error ? error.message : error}`);
  }
  if (!response.ok) {
    const { data } = z
      .object({ error: z.object({ code: z.string().nullish(), message: z.string().nullish() }) })
      .safeParse(body);
    const code = data?.error.code ?? "";
    // Crédit épuisé ou plafond atteint chez OpenAI, à distinguer d'un simple « trop de demandes ».
    const quota = response.status === 429 && /quota|credit|limit_exceeded/.test(code) && !code.startsWith("rate");
    const access = [401, 403, 404].includes(response.status);
    throw new OpenAiError(quota ? "quota" : access ? "access" : "unavailable", `OpenAI a refusé l'appel (${response.status} ${code})`);
  }

  const parsed = responseSchema.safeParse(body);
  if (!parsed.success) throw new OpenAiError("unusable_answer", "Format de réponse d'OpenAI inattendu.");
  const usage = toUsage(parsed.data.usage);
  const text = parsed.data.output
    .flatMap((item) => (item.type === "message" ? (item.content ?? []) : []))
    .map((part) => (part.type === "output_text" ? (part.text ?? "") : ""))
    .join("");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new OpenAiError("unusable_answer", `Réponse d'OpenAI inexploitable (statut « ${parsed.data.status} »).`, usage);
  }
  const value = schema.safeParse(json);
  if (!value.success) throw new OpenAiError("unusable_answer", "La réponse d'OpenAI ne respecte pas le schéma.", usage);
  return { value: value.data, usage };
}
