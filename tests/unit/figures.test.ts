import { describe, expect, it } from "vitest";
import { interpretLocally } from "@/domain/assistant";
import { applyChange, changedRows, describeChange, type ChangeRequest, type Operation } from "@/domain/changes";
import { computeMetrics } from "@/domain/program";
import { HORIZON_BRIEF, programFromBrief } from "@/domain/projects";
import { counterId } from "./helpers";

const horizon = programFromBrief(HORIZON_BRIEF, counterId());
type Figure = Extract<Operation, { action: "set_project_figure" }>["figure"];
const set = (figure: Figure, value: number | null): ChangeRequest => ({
  operations: [{ action: "set_project_figure", figure, value }],
  preserveTotalUnits: false,
});
const apply = (program: typeof horizon, request: ChangeRequest) => {
  const result = applyChange(program, request);
  if (!result.ok) throw new Error(result.message);
  return result.program;
};
/** Les nombres français contiennent des espaces insécables, différentes d'un symbole à l'autre. */
const plain = (text: string) => text.replace(/\s/g, " ");

describe("prix, budget et parties communes", () => {
  it.each([
    ["Le prix est de 3 200 € par m²", "price_per_sqm", 3200],
    ["Fixe le prix au m² à 3200 euros", "price_per_sqm", 3200],
    ["Prix de vente au m² : 3 450,50 €", "price_per_sqm", 3450.5],
    ["Le budget est de 8 millions d'euros", "budget", 8_000_000],
    ["Mets un budget de 8,5 M€", "budget", 8_500_000],
    ["Je veux un budget de 7 900 000 €", "budget", 7_900_000],
    ["Les parties communes font 410 m²", "common_area", null],
    ["Fixe la surface des parties communes à 410 m²", "common_area", 410],
    ["Efface le budget", "budget", null],
  ] as const)("%s", (text, figure, value) => {
    const result = interpretLocally(text, horizon);
    if (text.includes("font")) return expect(result?.kind).not.toBe("change");
    expect(result).toMatchObject({ kind: "change", request: set(figure, value) });
  });

  it("ne confond pas une question, un prix total ou un prix de marché avec une saisie", () => {
    expect(interpretLocally("Quel est le prix au m² ?", horizon)?.kind).toBe("question");
    expect(interpretLocally("Le prix est de 8 000 000 €", horizon)?.kind).not.toBe("change");
    expect(interpretLocally("Quel est le prix de l'immobilier à Lyon ?", horizon)).toEqual({ kind: "market", topics: ["sales"], place: "Lyon" });
  });

  it("calcule le montant, sans toucher aux logements", () => {
    const priced = apply(horizon, set("price_per_sqm", 3200));
    expect(priced.units).toEqual(horizon.units);
    expect(computeMetrics(priced).estimatedAmount).toBe(2590 * 3200);
    expect(plain(describeChange(horizon, priced))).toBe("Prix au m² : 3 200 €");
    expect(changedRows(horizon, priced).map((r) => [r.key, r.before, r.after])).toEqual([
      ["price", null, 3200],
      ["amount", null, 8_288_000],
    ]);
    // Le montant suit ensuite chaque modification du programme.
    const larger = apply(priced, { operations: [{ action: "set_typology_area", typology: "T2", area: 45 }], preserveTotalUnits: false });
    expect(computeMetrics(larger).estimatedAmount).toBe(2570 * 3200);
    expect(computeMetrics(apply(priced, set("price_per_sqm", null))).estimatedAmount).toBeNull();
  });

  it("refuse une valeur impossible ou identique", () => {
    expect(applyChange(horizon, set("price_per_sqm", 5_000_000))).toMatchObject({ ok: false, code: "limit" });
    expect(applyChange(horizon, set("budget", null))).toMatchObject({ ok: false, code: "no_change" });
  });
});
