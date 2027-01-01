import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { interpretationSchema, UNIT_FORMS, type KnownScenario } from "@/domain/assistant";
import { layoutBuilding } from "@/domain/building";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { aiConfig } from "@/server/ai/config";
import { interpretWithAi } from "@/server/ai/interpret";
import { strictJsonSchema, type Usage } from "@/server/ai/openai";
import { INSTRUCTIONS } from "@/server/ai/prompt";
import { runAiTest, testCases } from "@/server/ai/self-test";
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
    expect(openAi.requests[0].body.input.at(-1).content).toContain('"scenarios":[{"name":"Scénario A","main":true,"displayed":true}]');
  });

  it("décrit le logement ouvert, et reçoit des phrases simples à exécuter", async () => {
    const usage = { status: async () => ({ monthCalls: 0, monthCostUsd: 0, recentCalls: 0, allowed: true }), record: async () => {} };
    const config = { apiKey: "clé-de-test", baseUrl: openAi.baseUrl, monthlyBudgetUsd: 5 };
    const request = { projectId: "p", program, openUnit: "T3 de 65 m²\n- le séjour : 28 m²", text: "Rends le salon plus chaleureux", history: [] };
    expect(await interpretWithAi({ config, usage }, request)).toMatchObject({ ok: true, interpretation: { kind: "interior", steps: [{}, {}, {}].map(() => expect.any(String)) } });
    expect(openAi.requests[0].body.input.at(-1).content).toContain("Logement ouvert : T3 de 65 m²\n- le séjour : 28 m²");
  });

  it("sait quel logement est choisi sur la maquette, et le désigne par son numéro", async () => {
    const usage = { status: async () => ({ monthCalls: 0, monthCostUsd: 0, recentCalls: 0, allowed: true }), record: async () => {} };
    const config = { apiKey: "clé-de-test", baseUrl: openAi.baseUrl, monthlyBudgetUsd: 5 };
    const unit = layoutBuilding(program).units.find((u) => u.label === "A102")!;
    await interpretWithAi({ config, usage }, { projectId: "p", program, pointed: { unitId: unit.unitId, floor: 2 }, text: "Rends le programme un peu plus familial", history: [] });
    const { content } = openAi.requests[0].body.input.at(-1);
    expect(content).toMatch(/Choisi sur la maquette : .*A102/);
    expect(content).not.toContain(`"${unit.unitId}"`);
    // Les formes que l'IA peut écrire sont dans les consignes, toujours les mêmes.
    for (const form of UNIT_FORMS) expect(INSTRUCTIONS).toContain(form);
  });

  it("n'envoie que l'état chiffré du programme, sans conservation chez OpenAI", async () => {
    await ask("Rends le programme un peu plus familial");
    const [{ url, authorization, body }] = openAi.requests;
    expect(url).toBe("/v1/responses");
    expect(authorization).toBe("Bearer clé-de-test");
    expect(body.store).toBe(false);
    expect(body.max_output_tokens).toBeLessThanOrEqual(2000);
    expect(body.text.format).toMatchObject({ type: "json_schema", strict: true });
    expect(body.input).toHaveLength(3);
    expect(body.input[2].content).toContain('"totalUnits":40');
    expect(body.input[2].content).toContain("Logement ouvert : aucun");
    const sent = JSON.stringify(body.input);
    expect(sent).not.toMatch(/Horizon|Ville fictive/);
    for (const unit of program.units) expect(sent).not.toContain(`"${unit.id}"`);
  });

  it("ne met en mémoire chez OpenAI que les consignes, identiques à chaque appel", async () => {
    await ask("Rends le programme un peu plus familial");
    await ask("Propose deux variantes plus familiales");
    const [first, second] = openAi.requests.map((r) => r.body);
    expect(first.prompt_cache_options).toEqual({ mode: "explicit" });
    expect(first.input[0]).toMatchObject({ role: "developer", content: [{ type: "input_text", prompt_cache_breakpoint: { mode: "explicit" } }] });
    expect(second.input[0]).toEqual(first.input[0]);
    expect(second.text).toEqual(first.text);
    expect(JSON.stringify(first.input.slice(1))).not.toContain("prompt_cache_breakpoint");
  });

  it.each([
    ["hors schéma", "unusable_answer", 1],
    ["refus", "unusable_answer", 1],
    ["coupé", "unusable_answer", 1],
    ["clé refusée", "access", 0],
    ["modèle fermé", "access", 0],
    ["crédit épuisé", "quota", 0],
    ["plafond atteint", "quota", 0],
    ["trop de demandes", "unavailable", 0],
    ["panne", "unavailable", 0],
  ])("gère une réponse « %s » et compte ce qui est facturé", async (text, reason, billed) => {
    const { result, recorded } = await ask(text);
    expect(result).toMatchObject({ ok: false, reason });
    expect(recorded).toHaveLength(billed);
  });

  it("gère un service injoignable", async () => {
    expect((await ask("Bonjour", {}, "http://127.0.0.1:1/v1")).result).toMatchObject({ ok: false, reason: "unavailable" });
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

describe("« Tester l'IA »", () => {
  const services = (apiUrl = openAi.baseUrl, status: Partial<UsageStatus> = {}) => {
    const recorded: Usage[] = [];
    return {
      recorded,
      config: { apiKey: "clé-de-test", baseUrl: apiUrl, monthlyBudgetUsd: 5 },
      usage: {
        status: async () => ({ monthCalls: 0, monthCostUsd: 0, recentCalls: 0, allowed: true, ...status }),
        record: async (_projectId: string, entry: Usage) => void recorded.push(entry),
      },
    };
  };
  it("pose cinq vraies demandes, juge les réponses et compte la dépense", async () => {
    const { recorded, ...rest } = services();
    const result = await runAiTest(rest, "p");
    expect(result).toMatchObject({ ok: true, checks: [{ ok: true }, { ok: true }, { ok: true }, { ok: true }, { ok: true }] });
    expect(recorded).toHaveLength(5);
    const answers = result.ok ? result.checks.map((c) => c.answer) : [];
    expect(answers[0]).toContain("T4");
    expect(answers[1]).toContain("m²");
    expect(answers[2]).toContain("terre cuite");
    expect(answers[3]).toContain("données publiques");
    expect(answers[4]).toContain("logements");
  });
  it("juge sévèrement : une réponse à côté n'est pas une réussite", () => {
    for (const { text, judge } of testCases().cases) {
      expect(judge({ kind: "unsupported", topic: "other" }).ok, text).toBe(false);
      expect(judge({ kind: "history", action: "undo", versions: [] }).ok, text).toBe(false);
    }
    const [families] = testCases().cases;
    const change = (changes: Partial<Record<"T1" | "T2" | "T3" | "T4" | "T5", number>>) => ({
      kind: "change" as const,
      assumption: null,
      request: {
        operations: [{ action: "update_typology_distribution" as const, changes: { T1: 0, T2: 0, T3: 0, T4: 0, T5: 0, ...changes } }],
        preserveTotalUnits: false,
      },
    });
    expect(families.judge(change({ T3: -4, T4: 2, T5: 2 })).ok).toBe(true); // la première vraie réponse de GPT-6 Luna
    expect(families.judge(change({ T4: 6 })).ok).toBe(false); // des familles, oui, mais 6 logements de trop
    expect(families.judge(change({ T4: -4, T2: 4 })).ok).toBe(false); // plus petit
  });
  it("s'arrête à la première demande si le service est injoignable ou le budget atteint", async () => {
    const down = services("http://127.0.0.1:1/v1");
    expect(await runAiTest(down, "p")).toMatchObject({ ok: false, reason: "unavailable" });
    expect(await runAiTest(services(undefined, { monthCostUsd: 5 }), "p")).toMatchObject({ ok: false, reason: "budget" });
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
