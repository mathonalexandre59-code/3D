import { describe, expect, it } from "vitest";
import { interpretLocally, replyTo } from "@/domain/assistant";
import { applyChange } from "@/domain/changes";
import { programSchema, type Program } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { describeReview, reviewProgram } from "@/domain/review";
import { counterId } from "./helpers";

const horizon = programFromBrief(HORIZON_BRIEF, counterId());
const rules = (program: Program) => reviewProgram(program).warnings.map((w) => w.ruleId);
const withUnits = (T3: number): Program =>
  programFromBrief({ ...HORIZON_BRIEF, mix: { T1: 0, T2: 0, T3, T4: 0, T5: 0 } }, counterId());

describe("points de vigilance", () => {
  it("signale un montant qui dépasse le budget, et se tait sans les deux", () => {
    expect(rules({ ...horizon, pricePerSqm: 2000, budget: 4_000_000 })).toEqual(["over-budget"]);
    expect(rules({ ...horizon, pricePerSqm: 1500, budget: 4_000_000 })).toEqual([]);
    expect(rules({ ...horizon, pricePerSqm: 2000 })).toEqual([]);
    expect(rules({ ...horizon, budget: 1 })).toEqual([]);
  });

  it("signale une barre démesurée", () => {
    expect(rules(horizon)).toEqual([]);
    const { warnings } = reviewProgram(withUnits(300));
    expect(warnings.map((w) => w.ruleId)).toContain("long-facade");
    expect(warnings.find((w) => w.ruleId === "long-facade")!.message).toMatch(/s'étire sur .* m d'un seul tenant/);
  });

  it("l'assistant énonce exactement ce que l'écran compte", () => {
    const cases: Program[] = [horizon, { ...horizon, pricePerSqm: 2000, budget: 4_000_000 }, withUnits(300)];
    const larger = applyChange(horizon, { operations: [{ action: "set_typology_area", typology: "T5", area: 40 }, { action: "set_typology_area", typology: "T4", area: 45 }], preserveTotalUnits: false });
    if (larger.ok) cases.push(larger.program);
    for (const program of cases) {
      const { points } = reviewProgram(program);
      const reply = replyTo(interpretLocally("Quels sont les points de vigilance ?", program) as Parameters<typeof replyTo>[0], program);
      if (reply.kind !== "message") throw new Error(reply.kind);
      expect(reply.text.split("\n").filter((l) => l.startsWith("•"))).toHaveLength(points);
      expect(reply.text.startsWith("Aucune incohérence")).toBe(points === 0);
    }
  });

  it("compte aussi les logements à revoir : rien d'affiché n'est oublié", () => {
    const small = applyChange(horizon, { operations: [{ action: "set_typology_area", typology: "T4", area: 40 }], preserveTotalUnits: false });
    if (!small.ok) throw new Error(small.message);
    const review = reviewProgram(small.program);
    expect(review.alerts.length).toBeGreaterThan(0);
    expect(describeReview(small.program)).toMatch(/logements? à revoir \(/);
  });

  it("dit ce qui n'a pas été contrôlé, sans jamais parler de conformité", () => {
    const text = describeReview(horizon);
    expect(text).toContain("Non renseigné, donc non contrôlé : le terrain, les consignes et les règles du PLU, le prix au m², le budget.");
    expect(text).not.toMatch(/\bconforme/i);
    expect(programSchema.safeParse(horizon).success).toBe(true);
  });
});
