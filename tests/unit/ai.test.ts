import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { interpretationSchema, type KnownScenario } from "@/domain/assistant";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { aiConfig } from "@/server/ai/config";
import { interpretWithAi } from "@/server/ai/interpret";
import { strictJsonSchema, type Usage } from "@/server/ai/openai";
import type { UsageStatus } from "@/server/ai/usage";
import { startFakeOpenAi } from "../fake-openai.mjs";
import { counterId } from "./helpers";

const program = programFromBrief(HORIZON_BRIEF, counterId());
let openAi: Awaited<ReturnType<typeof startFakeOpenAi>>;
beforeAll(async () => {
  openAi = await startFakeOpenAi();
});
afterAll(() => openAi.close());
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  openAi.requests.length = 0;
});

async function ask(text: string, status: Partial<UsageStatus> = {}, baseUrl = openAi.baseUrl, scenarios: KnownScenario[] = []) {
  const recorded: Usage[] = [];
  const usage = {
    status: async () => ({ monthCalls: 0, monthCostUsd: 0, recentCalls: 0, allowed: true, ...status }),
    record: async (_projectId: string, entry: Usage) => void recorded.push(entry),
  };
  const config = { apiKey: "clé-de-test", baseUrl, monthlyBudgetUsd: 5 };
  const history = [{ role: "user" as const, content: "Combien de T2 ?" }];
  const result = await interpretWithAi({ config, usage }, { projectId: "p", program, scenarios, text, history });
  return { result, recorded };
}

describe("appel à OpenAI (faux serveur)", () => {
  it("renvoie une instruction structurée et compte le coût", async () => {
    const { result, recorded } = await ask("Rends le programme un peu plus familial");
    expect(result).toMatchObject({
      ok: true,
      interpretation: { kind: "change", request: { operations: [{ changes: { T2: -5, T3: 5 } }] } },
    });
    // 1 000 jetons à 0,10 $ + 1 000 en cache à 0,01 $ + 300 en sortie à 0,50 $, par million.
    expect(recorded).toHaveLength(1);
    expect(recorded[0].costUsd).toBeCloseTo(0.00026, 10);
  });

  it("décrit des variantes orientées, et connaît les scénarios du projet", async () => {
    const scenarios = [{ name: "Scénario A", isMain: true, isActive: true }];
    const { result } = await ask("Propose deux variantes plus familiales", {}, undefined, scenarios);
    expect(result).toMatchObject({ ok: true, interpretation: { kind: "variants", items: [{ title: "Grands logements" }, {}] } });
    expect(openAi.requests[0].body.input[1].content).toContain('"scenarios":[{"name":"Scénario A","main":true,"displayed":true}]');
  });

  it("n'envoie que l'état chiffré du programme, sans conservation chez OpenAI", async () => {
    await ask("Rends le programme un peu plus familial");
    const [{ url, authorization, body }] = openAi.requests;
    expect(url).toBe("/v1/responses");
    expect(authorization).toBe("Bearer clé-de-test");
    expect(body.store).toBe(false);
    expect(body.max_output_tokens).toBeLessThanOrEqual(2000);
    expect(body.text.format).toMatchObject({ type: "json_schema", strict: true });
    expect(body.input).toHaveLength(2);
    expect(body.input[1].content).toContain('"totalUnits":40');
    const sent = JSON.stringify(body.input);
    expect(sent).not.toMatch(/Horizon|Ville fictive/);
    for (const unit of program.units) expect(sent).not.toContain(`"${unit.id}"`);
  });

  it.each([
    ["hors schéma", "unusable_answer", 1],
    ["refus", "unusable_answer", 1],
    ["coupé", "unusable_answer", 1],
    ["crédit épuisé", "quota", 0],
    ["plafond atteint", "quota", 0],
    ["trop de demandes", "unavailable", 0],
    ["panne", "unavailable", 0],
  ])("gère une réponse « %s » et compte ce qui est facturé", async (text, reason, billed) => {
    const { result, recorded } = await ask(text);
    expect(result).toEqual({ ok: false, reason });
    expect(recorded).toHaveLength(billed);
  });

  it("gère un service injoignable", async () => {
    expect((await ask("Bonjour", {}, "http://127.0.0.1:1/v1")).result).toEqual({ ok: false, reason: "unavailable" });
  });

  it.each([
    ["budget", { monthCostUsd: 5 }],
    ["rate", { recentCalls: 10 }],
    ["forbidden", { allowed: false }],
  ] as const)("n'appelle pas OpenAI quand la limite « %s » est atteinte", async (reason, status) => {
    expect((await ask("Rends le programme un peu plus familial", status)).result).toEqual({ ok: false, reason });
    expect(openAi.requests).toEqual([]);
  });
});

it("produit un schéma accepté par le mode strict d'OpenAI", () => {
  const schema = strictJsonSchema(z.object({ interpretation: interpretationSchema }));
  expect(schema.type).toBe("object");
  const allowed = new Set(["type", "properties", "required", "additionalProperties", "anyOf", "enum", "const", "items"]);
  const visit = (node: Record<string, unknown>) => {
    for (const key of Object.keys(node)) expect(allowed).toContain(key);
    if (node.type === "object") {
      const properties = node.properties as Record<string, Record<string, unknown>>;
      expect(node.additionalProperties).toBe(false);
      expect(node.required).toEqual(Object.keys(properties));
      Object.values(properties).forEach(visit);
    }
    if (node.items) visit(node.items as Record<string, unknown>);
    (node.anyOf as Record<string, unknown>[] | undefined)?.forEach(visit);
  };
  visit(schema);
});

describe("activation de l'IA", () => {
  beforeEach(() => {
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("OPENAI_API_KEY", "clé");
  });
  it("demande une clé, et un endroit où compter les dépenses", () => {
    expect(aiConfig()?.monthlyBudgetUsd).toBe(5);
    vi.stubEnv("NODE_ENV", "production"); // en ligne sans base : mode démonstration
    expect(aiConfig()).toBeNull();
    vi.stubEnv("ARCHI_STORAGE", "local");
    expect(aiConfig()).not.toBeNull();
    vi.stubEnv("OPENAI_API_KEY", " ");
    expect(aiConfig()).toBeNull();
  });
  it("se coupe si le plafond est illisible, au lieu de l'ignorer", () => {
    vi.stubEnv("AI_MONTHLY_BUDGET_USD", "2,5");
    expect(aiConfig()?.monthlyBudgetUsd).toBe(2.5);
    vi.stubEnv("AI_MONTHLY_BUDGET_USD", "cinq");
    expect(aiConfig()).toBeNull();
  });
});
